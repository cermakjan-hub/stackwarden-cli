// @ts-check
// The setup's steps, as the panel shows them while it runs (ADR 0088): each one done, under way or
// still to come, with a line of what happened; and the scan's answer, with what it found as rows and
// the one question before anything leaves. It keeps them in the panel's file and sends nothing.

import { detect } from './detect.mjs';
import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';

/** The steps in the order the person meets them; `vercel` only when the repo uses Vercel. */
const STEPS = /** @type {const} */ (['connect', 'scan', 'answer', 'vercel', 'send', 'tokens']);
/** @typedef {typeof STEPS[number]} StepId */
/** @typedef {'done' | 'now' | 'next'} StepState */

/** What a step still to come says. */
const TO_COME = /** @type {Record<StepId, string>} */ ({
  connect: 'Connect this computer to Stackwarden',
  scan: 'Look through this repo here',
  answer: 'Your yes or no in the chat',
  vercel: 'Sign in your Vercel CLI',
  send: 'Read and send',
  tokens: 'Where each Vercel token belongs',
});
/** A finished setup stays in the panel this long, then the panel shows the organization alone. */
const SHOWN_AFTER_MS = 10 * 60_000;
/** One that stopped half way is let go after this long. */
const KEPT_MS = 2 * 3600_000;

/**
 * Sets one step, and marks the steps before it done. Only `start` and `connect` begin a setup; any
 * other step changes one under way and leaves the panel alone otherwise.
 * @param {string} data @param {StepId} id @param {StepState} state @param {string} text
 * @param {{ begin?: boolean, rows?: unknown[], vercel?: boolean }} [extra]
 */
export function step(data, id, state, text, extra = {}) {
  local.updatePanelFile(data, (file) => {
    const running = file.setup && !file.setup.finished ? file.setup : null;
    if (!running && !extra.begin) return file;
    /** @type {Record<string, any>} */
    const steps = { ...(running?.steps ?? {}) };
    for (const earlier of STEPS.slice(0, STEPS.indexOf(id)))
      if (steps[earlier]?.state !== 'done') steps[earlier] = { state: 'done', text: steps[earlier]?.text ?? null };
    steps[id] = { state, text, ...(extra.rows ? { rows: extra.rows } : {}) };
    const vercel = extra.vercel ?? running?.vercel ?? true;
    return { ...file, setup: { at: new Date().toISOString(), vercel, steps } };
  });
}

/** The setup is done: every step checked, shown a little longer. @param {string} data */
export function finish(data) {
  local.updatePanelFile(data, (file) => {
    if (!file.setup || file.setup.finished) return file;
    /** @type {Record<string, any>} */
    const steps = {};
    for (const id of STEPS) steps[id] = { state: 'done', text: file.setup.steps?.[id]?.text ?? null };
    return { ...file, setup: { ...file.setup, steps, finished: new Date().toISOString() } };
  });
}

/** No setup: connecting from the panel, or one cancelled. @param {string} data */
export const clear = (data) => local.updatePanelFile(data, (file) => ({ ...file, setup: null }));

/**
 * The setup as the panel draws it: each step in order, or null when none runs or it is long done.
 * @param {Record<string, any>} file the panel's file
 */
export function setupView(file, now = Date.now()) {
  const setup = file.setup;
  if (!setup) return null;
  const since = now - Date.parse(String(setup.finished ?? setup.at));
  if (since > (setup.finished ? SHOWN_AFTER_MS : KEPT_MS)) return null;
  return {
    finished: Boolean(setup.finished),
    steps: STEPS.filter((id) => id !== 'vercel' || setup.vercel !== false).map((id) => {
      const kept = setup.steps?.[id];
      return {
        id,
        state: kept?.state ?? 'next',
        text: String(kept?.text ?? TO_COME[id]),
        ...(Array.isArray(kept?.rows) ? { rows: kept.rows } : {}),
      };
    }),
  };
}

/**
 * Looks through the repo here and answers what it found, as rows, and the one question before
 * anything leaves: the scan, and the reading of each service found that connects (ADR 0081, ADR 0088).
 * It runs no CLI and sends nothing. `said` keeps Vercel when the person said the app runs on it.
 * @param {{ data: string, root: string, key: string, connected: boolean, said?: boolean }} options
 */
export function scanAnswer({ data, root, key, connected, said = false }) {
  const report = detect(root);
  const found = report.findings.some((finding) => finding.service === 'vercel');
  const usesVercel = found || said || Boolean(local.panelFile(data).scanned[key]?.saidVercel);
  local.updatePanelFile(data, (file) => ({
    ...file,
    scanned: {
      ...file.scanned,
      [key]: { usesVercel, saidVercel: !found && usesVercel, at: new Date().toISOString(), vercelTokens: [] },
    },
  }));
  // One row a service: where the repo shows it most surely, the file quoted and cut short, and how it
  // joins. A link to the provider's project or a config file says more than a package or a setting.
  const rows = report.findings.map((finding) => {
    const first = [...finding.evidence].sort((a, b) => strength(a.signal) - strength(b.signal))[0];
    return {
      name: plain(finding.name),
      kind: finding.kind,
      file: first ? shown(first.path, 60) : null,
      line: first?.line ?? null,
      joins: finding.service === 'vercel' ? 'cli' : 'card',
    };
  });
  if (!found && usesVercel) rows.unshift({ name: 'Vercel', kind: 'hosting', file: null, line: null, joins: 'cli' });
  const names = rows.map((row) => row.name);
  step(data, 'scan', 'done', rows.length > 0 ? `Found ${list(names)}` : 'Found no services', {
    rows,
    vercel: usesVercel,
  });
  step(data, 'answer', 'now', 'Waiting for your yes or no in the chat');
  const sends = [
    "The repo's scan: its name, Git address and commit, each service above with the file and line that show it, and the names of its settings.",
    ...(usesVercel
      ? [
          "Your Vercel team, read through your Vercel CLI: all of its projects, not only this repo's, with their deploys, domains, visitors, usage and costs, and its tokens' names, scopes and dates. If the CLI is signed out, its sign-in opens in your browser first.",
        ]
      : []),
  ];
  const which = rows.length > 0 ? ` (${list(names)})` : '';
  return {
    say: [
      'I looked through this repo on this computer, and sent nothing.',
      usesVercel
        ? found
          ? 'Vercel connects through your Vercel CLI, after your yes.'
          : 'Vercel, as you said, connects through your Vercel CLI, after your yes.'
        : "Vercel isn't in this repo, so nothing connects from this computer. If this app runs on Vercel, say so.",
    ].join('\n'),
    next: connected ? 'confirm_send' : 'connect',
    // `joins`: `cli` connects through the provider's CLI here; `card` gets a card of its own.
    services: rows,
    confirm: usesVercel
      ? `Send Stackwarden this repo's scan${which} and your Vercel team?`
      : `Send Stackwarden this repo's scan${which}?`,
    sends,
    // The prompt's own table, drawn the same every time: a session may ask without a message before it.
    preview: [
      '| Service | What it is | Where in the repo | How it joins |',
      '| --- | --- | --- | --- |',
      ...rows.map(
        (row) =>
          `| ${row.name} | ${row.kind} | ${row.file ? `${plain(row.file, 60)}${row.line ? `:${String(row.line)}` : ''}` : 'as you said'} | ${row.joins === 'cli' ? 'through your CLI, after your yes' : 'a card of its own'} |`,
      ),
      '',
      '**What goes, on your yes:**',
      ...sends.map((line) => `- ${line}`),
    ].join('\n'),
  };
}

/** How surely a kind of evidence shows a service, surest first. @param {string} signal */
const strength = (signal) => {
  const order = ['linked_id', 'config_file', 'git_remote', 'package', 'env_var'];
  return order.includes(signal) ? order.indexOf(signal) : order.length;
};
