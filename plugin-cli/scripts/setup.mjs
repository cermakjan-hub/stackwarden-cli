// @ts-check
// The setup's steps, as the panel shows them while it runs (ADR 0088): each one done, under way or
// still to come, with a line of what happened; and the scan's answer, with what it found as rows and
// the one question before anything leaves. It keeps them in the panel's file and sends nothing.

import { detect } from './detect.mjs';
import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';

/**
 * The steps in the order the person meets them (round 5): each service found that connects through a
 * CLI is asked about on its own, before the one question that sends; `vercel` only when the repo uses
 * Vercel.
 */
const STEPS = /** @type {const} */ (['connect', 'scan', 'vercel', 'answer', 'send', 'tokens']);
/** @typedef {typeof STEPS[number]} StepId */
/** @typedef {'done' | 'now' | 'next'} StepState */

/** What a step still to come says. */
const TO_COME = /** @type {Record<StepId, string>} */ ({
  connect: 'Connect this computer to Stackwarden',
  scan: 'Look through this repo here',
  vercel: 'Connect Vercel through your Vercel CLI, if you want',
  answer: 'Your yes or no to sending',
  send: 'Read and send',
  tokens: 'Where each Vercel token belongs',
});
/** A finished setup stays in the panel this long, then the panel shows the organization alone. */
const SHOWN_AFTER_MS = 10 * 60_000;
/**
 * One that stopped half way is let go after this long. While a setup runs, the panel shows its steps
 * alone (round 6), so one the person left goes before long.
 */
const KEPT_MS = 30 * 60_000;

/**
 * Sets one step, and marks the steps before it done. Only `start` and `connect` begin a setup; any
 * other step changes one under way and leaves the panel alone otherwise. `url` is the page a window
 * opened at, for the panel to offer when it didn't open.
 * @param {string} data @param {StepId} id @param {StepState} state @param {string} text
 * @param {{ begin?: boolean, rows?: unknown[], vercel?: boolean, url?: string | null }} [extra]
 */
export function step(data, id, state, text, extra = {}) {
  local.updatePanelFile(data, (file) => {
    const running = file.setup && !file.setup.finished ? file.setup : null;
    if (!running && !extra.begin) return file;
    /** @type {Record<string, any>} */
    const steps = { ...(running?.steps ?? {}) };
    for (const earlier of STEPS.slice(0, STEPS.indexOf(id)))
      if (steps[earlier]?.state !== 'done') steps[earlier] = { state: 'done', text: steps[earlier]?.text ?? null };
    steps[id] = { state, text, ...(extra.rows ? { rows: extra.rows } : {}), ...(extra.url ? { url: extra.url } : {}) };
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
    started: true,
    finished: Boolean(setup.finished),
    steps: STEPS.filter((id) => id !== 'vercel' || setup.vercel !== false).map((id) => {
      const kept = setup.steps?.[id];
      return {
        id,
        state: kept?.state ?? 'next',
        text: String(kept?.text ?? TO_COME[id]),
        ...(Array.isArray(kept?.rows) ? { rows: kept.rows } : {}),
        ...(kept?.state === 'now' && typeof kept.url === 'string' ? { url: kept.url } : {}),
      };
    }),
  };
}

/**
 * The setup's steps before it starts, every one still to come: what the panel shows on a computer
 * not yet connected, so the steps the chat will take are there from the install (round 6).
 */
export const toCome = () => ({
  started: false,
  finished: false,
  steps: STEPS.map((id) => ({ id, state: /** @type {StepState} */ ('next'), text: TO_COME[id] })),
});

/**
 * Looks through the repo here and answers what it found, as rows. It runs no CLI and sends nothing.
 * A service found that connects through a CLI is asked about next, on its own (`connect_cli`, round
 * 5); without one, the one question before anything leaves comes straight away (ADR 0081, ADR 0088).
 * `said` keeps Vercel when the person said the app runs on it.
 * @param {{ data: string, root: string, key: string, connected: boolean, said?: boolean }} options
 */
export function scanAnswer({ data, root, key, connected, said = false }) {
  const report = detect(root);
  const found = report.findings.some((finding) => finding.service === 'vercel');
  const connectable = found || said || Boolean(local.panelFile(data).scanned[key]?.saidVercel);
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
  if (!found && connectable) rows.unshift({ name: 'Vercel', kind: 'hosting', file: null, line: null, joins: 'cli' });
  // Vercel is read only once the person chooses to connect it (`usesVercel`), on its own prompt.
  local.updatePanelFile(data, (file) => ({
    ...file,
    scanned: {
      ...file.scanned,
      [key]: {
        usesVercel: false,
        connectable,
        saidVercel: !found && connectable,
        rows,
        at: new Date().toISOString(),
        vercelTokens: [],
      },
    },
  }));
  const names = rows.map((row) => row.name);
  step(data, 'scan', 'done', rows.length > 0 ? `Found ${list(names)}` : 'Found no services', {
    rows,
    vercel: connectable,
  });
  const say = [
    'I looked through this repo on this computer, and sent nothing.',
    connectable
      ? found
        ? 'Vercel can connect through your Vercel CLI, if you want.'
        : 'Vercel, as you said, can connect through your Vercel CLI, if you want.'
      : "Vercel isn't in this repo, so nothing connects from this computer. If this app runs on Vercel, say so.",
  ].join('\n');
  // `joins`: `cli` connects through the provider's CLI here; `card` gets a card of its own.
  if (!connected) return { say, next: 'connect', services: rows };
  if (!connectable) return { say, services: rows, ...sendQuestion(data, key) };
  step(data, 'vercel', 'now', 'Connect Vercel? Waiting for your answer in the chat');
  return {
    say,
    next: 'connect_cli',
    services: rows,
    // Each service that connects through a CLI, asked about on its own (round 5).
    connectable: [
      {
        id: 'vercel',
        name: 'Vercel',
        ask: "Connect Vercel through your Vercel CLI? It reads your Vercel team on this computer, and nothing goes before your yes to sending. If the CLI is signed out, Vercel's sign-in opens in your browser first.",
      },
    ],
  };
}

/**
 * The one question before anything leaves (ADR 0081): what the scan sends, and the reading of each
 * service the person chose to connect, with the prompt's own table, drawn the same every time.
 * @param {string} data @param {string} key
 */
export function sendQuestion(data, key) {
  const scanned = local.panelFile(data).scanned[key];
  const usesVercel = Boolean(scanned?.usesVercel);
  const rows =
    /** @type {{ name: string, kind: string, file: string | null, line: number | null, joins: string }[]} */ (
      Array.isArray(scanned?.rows) ? scanned.rows : []
    );
  const names = rows.map((row) => row.name);
  step(data, 'answer', 'now', 'Waiting for your yes or no in the chat');
  const sends = [
    "The repo's scan: its name, Git address and commit, each service above with the file and line that show it, and the names of its settings.",
    ...(usesVercel
      ? [
          "Your Vercel team, read through your Vercel CLI: all of its projects, not only this repo's, with their deploys, domains, visitors, usage and costs, and its tokens' names, scopes and dates.",
        ]
      : []),
  ];
  const which = names.length > 0 ? ` (${list(names)})` : '';
  return {
    next: 'confirm_send',
    confirm: usesVercel
      ? `Send Stackwarden this repo's scan${which} and your Vercel team?`
      : `Send Stackwarden this repo's scan${which}?`,
    sends,
    preview: [
      '| Service | What it is | Where in the repo | How it joins |',
      '| --- | --- | --- | --- |',
      ...rows.map(
        (row) =>
          `| ${row.name} | ${row.kind} | ${row.file ? `${plain(row.file, 60)}${row.line ? `:${String(row.line)}` : ''}` : 'as you said'} | ${row.joins === 'cli' ? (usesVercel ? 'through your CLI' : 'not connected') : 'a card of its own'} |`,
      ),
      '',
      '**What goes, on your yes:**',
      ...sends.map((line) => `- ${line}`),
    ].join('\n'),
  };
}

/**
 * The person's answer about connecting a service's CLI: `connect` keeps it in what the send reads, and
 * `skip` leaves it out. Today Vercel is the only one.
 * @param {string} data @param {string} key @param {boolean} chosen
 */
export function chooseCli(data, key, chosen) {
  local.updatePanelFile(data, (file) =>
    file.scanned[key]
      ? { ...file, scanned: { ...file.scanned, [key]: { ...file.scanned[key], usesVercel: chosen } } }
      : file,
  );
  if (!chosen) step(data, 'vercel', 'done', 'Skipped: Vercel is not read');
}

/** How surely a kind of evidence shows a service, surest first. @param {string} signal */
const strength = (signal) => {
  const order = ['linked_id', 'config_file', 'git_remote', 'package', 'env_var'];
  return order.includes(signal) ? order.indexOf(signal) : order.length;
};
