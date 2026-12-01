// @ts-check
// Where each of a Vercel team's tokens belongs (ADR 0077, ADR 0084): the numbered tokens the setup
// and "sort my tokens" ask about, saving what the person said of them, and a project's tokens from
// the panel's Choose keys. It works on what this computer keeps (`local.mjs`) and sends only through
// `stackwarden.mjs`. It runs no CLI, and never sees a token's value: Vercel gives the CLI none.

import { join } from 'node:path';

import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';
import { step } from './setup.mjs';
import * as stackwarden from './stackwarden.mjs';

/** The numbers `keys sort` last gave, so `keys save` takes them back and the session never handles an ID. */
const NUMBERS = 'key-numbers.json';
const ENDED = /** @type {Record<string, string>} */ ({
  expired: 'expired',
  revoked: 'was revoked',
  inactive: 'went inactive',
  removed: 'is gone',
});

/** Why Stackwarden proposed a home, in words; null for one a person chose. @param {any} reason */
export function because(reason) {
  switch (reason?.kind) {
    case 'successor':
      return `a token of the same name ${ENDED[reason.ended] ?? 'ended'}, and this was its home`;
    case 'name':
      return `its name holds ${shown(reason.match)}`;
    case 'only_project':
      return 'it reaches only this team, which has one project';
    case 'no_link':
      return 'nothing links it to one project';
    case 'guess':
      return "Claude's guess";
    default:
      return null;
  }
}

/**
 * A token's home: the whole team, or its projects by their Vercel IDs.
 * @typedef {'team' | { projects: string[] }} Home
 * @typedef {{ id: string, name: string, expiresAt: string | null, home: Home | null, note: string | null,
 *   noteBy: string | null, proposal: { home: Home, reason: any, note: string | null } | null }} KeyToken
 */

/**
 * The team's live tokens, numbered: those with no home first, each with Stackwarden's proposal, then
 * those with one. Null before a reading whose answer gave homes (a Stackwarden before ADR 0084).
 * @param {any} summary the last reading's summary @param {any} answer what Stackwarden answered it, as kept
 */
export function keyLines(summary, answer) {
  if (!summary?.tokens || answer?.account !== summary.account.id || !answer.keys) return null;
  const homes = new Map(answer.keys.keys.map((/** @type {any} */ each) => [each.id, each]));
  const proposals = new Map(answer.keys.proposals.map((/** @type {any} */ each) => [each.key, each]));
  /** @type {KeyToken[]} */
  const tokens = summary.tokens.map((/** @type {any} */ token) => {
    const kept = homes.get(token.id);
    const proposal = proposals.get(token.id);
    return {
      id: String(token.id),
      name: String(token.name),
      expiresAt: token.expiresAt ?? null,
      home: kept?.home ?? null,
      note: kept?.note ?? null,
      noteBy: kept?.noteBy ?? null,
      proposal: kept?.home || !proposal ? null : { home: proposal.home, reason: proposal.reason, note: proposal.note },
    };
  });
  const ordered = [...tokens.filter((token) => !token.home), ...tokens.filter((token) => token.home)];
  // The Stackwarden project each Vercel project is in, if any: a home is a Vercel project, which a
  // person may never have scanned (ADR 0088).
  const inStackwarden = new Map(
    (answer.resources ?? []).map((/** @type {any} */ resource) => [
      resource.externalId,
      resource.project?.name ?? null,
    ]),
  );
  /** @type {{ number: number, id: string, name: string, stackwarden: string | null }[]} */
  const projects = summary.projects.map((/** @type {any} */ project, /** @type {number} */ index) => ({
    number: index + 1,
    id: String(project.id),
    name: String(project.name),
    stackwarden: inStackwarden.get(project.id) ?? null,
  }));
  return {
    account: String(summary.account.id),
    tokens: ordered.map((token, index) => ({ line: index + 1, ...token })),
    projects,
  };
}

/**
 * A home in words: the whole team, or its Vercel projects' names in quotes, said as Vercel projects
 * so none reads as a Stackwarden project (ADR 0088).
 * @param {any} home @param {Map<string, string>} names
 */
const homeWords = (home, names) =>
  home === 'team'
    ? 'the whole team'
    : `the Vercel project${home.projects.length > 1 ? 's' : ''} ${list(home.projects.map((/** @type {string} */ id) => shown(names.get(id) ?? id)))}`;

/**
 * The one question about the team's tokens, at the end of the setup or on "sort my tokens": every
 * token by its number, with its home or Stackwarden's proposal and why, and its note; and the team's
 * projects by number. Null when there are no tokens to sort.
 * @param {string} data
 */
export function sortQuestion(data, args = /** @type {string[]} */ ([])) {
  const file = local.panelFile(data);
  const sorted = keyLines(file.summaries.vercel, file.answers.vercel);
  if (!sorted || sorted.tokens.length === 0) return null;
  // Claude's guessed notes, `--guess <line> "<note>"`, kept here by token so the prompt's table and the
  // panel show them before the person answers, and `keys save` saves them on that yes (round 4).
  const before = local.readJson(join(data, NUMBERS));
  /** @type {Record<string, string>} */
  const guesses = before?.account === sorted.account && before?.guesses ? { ...before.guesses } : {};
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== '--guess') continue;
    const token = sorted.tokens.find((each) => each.line === Number(args[index + 1]));
    const text = String(args[index + 2] ?? '').trim();
    index += 2;
    if (!token || !text) continue;
    if (text.length > 200) return { say: 'A note can be 200 characters at most.', next: 'stop' };
    if (stackwarden.looksSecret(text))
      return { say: 'That note looks like it holds a key, so nothing was kept.', next: 'stop' };
    guesses[token.id] = text;
  }
  local.writeJson(join(data, NUMBERS), {
    account: sorted.account,
    tokens: sorted.tokens.map((token) => [token.line, token.id]),
    projects: sorted.projects.map((project) => [project.number, project.id]),
    guesses,
  });
  const names = new Map(sorted.projects.map((project) => [project.id, project.name]));
  const open = sorted.tokens.filter((token) => !token.home).length;
  const short = (/** @type {any} */ home) =>
    home === 'team'
      ? 'whole team'
      : home.projects.map((/** @type {string} */ id) => plain(names.get(id) ?? id)).join(', ');
  const unsorted = sorted.tokens.filter((token) => !token.home);
  // A row a token without a home, for the panel's tokens step and the prompt's table.
  const rows = unsorted.map((token) => ({
    line: token.line,
    name: plain(token.name),
    home: token.proposal ? short(token.proposal.home) : '?',
    because: token.proposal ? because(token.proposal.reason) : null,
    note: token.note ? plain(token.note, 100) : guesses[token.id] ? plain(guesses[token.id], 100) : null,
    guess: !token.note && Boolean(guesses[token.id]),
  }));
  if (open > 0) step(data, 'tokens', 'now', 'Waiting for your answer about the tokens in the chat', { rows });
  return {
    // The prompt's own table, drawn the same every time (round 4).
    preview: [
      '| # | Token | Vercel project | Why | Note |',
      '| --- | --- | --- | --- | --- |',
      ...rows.map(
        (row) =>
          `| ${String(row.line)} | ${row.name} | ${row.home} | ${row.because ?? ''} | ${row.note ? `${row.note}${row.guess ? " (Claude's guess)" : ''}` : ''} |`,
      ),
      '',
      `The team's Vercel projects: ${sorted.projects.map((project) => `${String(project.number)} ${plain(project.name)}`).join(' · ')}`,
      'To change a line, answer with Other, such as "2 = whole team" or "3 = 1,4".',
    ].join('\n'),
    say:
      open > 0
        ? `${String(open)} of the team's ${String(sorted.tokens.length)} Vercel tokens have no home yet. A home is one or more of the team's Vercel projects, or the whole team.`
        : `Each of the team's ${String(sorted.tokens.length)} Vercel tokens has a home.`,
    next: open > 0 ? 'confirm_keys' : 'keys_sorted',
    tokens: sorted.tokens.map((token) => ({
      line: token.line,
      name: plain(token.name),
      ...(token.home ? { home: homeWords(token.home, names) } : {}),
      ...(token.proposal
        ? {
            proposed: homeWords(token.proposal.home, names),
            because: because(token.proposal.reason),
            ...(token.proposal.note ? { proposedNote: shown(token.proposal.note, 100) } : {}),
          }
        : {}),
      note: token.note ? shown(token.note, 100) : null,
      ...(token.note ? { noteBy: token.noteBy } : {}),
    })),
    // Each Vercel project, and the Stackwarden project it's in, or null when it's in none yet.
    projects: sorted.projects.map((project) => ({
      number: project.number,
      name: plain(project.name),
      stackwarden: project.stackwarden === null ? null : plain(project.stackwarden),
    })),
  };
}

/**
 * `keys save`: what the person said, by the numbers `keys sort` gave, or by IDs after `--ids`, as the
 * panel names them. `all` saves every proposal; `3` saves line 3's; `3=team` makes it the whole team's;
 * `3=1,4` gives it projects 1 and 4. `--note 3 <text>` is the person's note on it; `--guess 3 <text>`
 * the session's, which the person said yes to. An empty text clears a note.
 * @param {string} data @param {local.Config | null} config @param {string} base @param {string[]} args @param {() => Promise<void>} keepView
 */
export async function saveKeys(data, config, base, args, keepView) {
  const organization = config?.organizations[0];
  const file = local.panelFile(data);
  const sorted = keyLines(file.summaries.vercel, file.answers.vercel);
  if (!organization || !sorted) return { say: 'Read Vercel first, then sort its tokens.', next: 'read' };
  const byId = args.includes('--ids');
  const numbers = byId ? null : local.readJson(join(data, NUMBERS));
  if (!byId && numbers?.account !== sorted.account)
    return { say: 'The numbers are from another reading: sort the tokens again.', next: 'sort_keys' };
  const live = new Map(sorted.tokens.map((token) => [token.id, token]));
  const ids = new Set(sorted.projects.map((project) => project.id));
  const lookup = (/** @type {[number, string][]} */ pairs, /** @type {string} */ ref) =>
    byId ? ref : (new Map(pairs).get(Number(ref)) ?? '');
  const tokenOf = (/** @type {string} */ ref) => live.get(lookup(numbers?.tokens ?? [], ref));

  /** @type {Map<string, Record<string, unknown>>} */
  const choices = new Map();
  const choose = (/** @type {string} */ id, /** @type {Record<string, unknown>} */ choice) =>
    choices.set(id, { ...choices.get(id), key: id, ...choice });
  const proposed = (/** @type {any} */ token) =>
    choose(token.id, {
      home: token.proposal.home,
      reason: token.proposal.reason,
      // An earlier token's note comes with its home, unless this one has a note of its own.
      ...(token.proposal.note && !token.note ? { note: token.proposal.note, noteBy: 'person' } : {}),
    });
  const wrong = (/** @type {string} */ ref) => ({
    say: `There's no ${byId ? 'token' : 'line'} ${shown(ref)}: sort the tokens again, then say which.`,
    next: 'sort_keys',
  });

  for (let index = 0; index < args.length; index += 1) {
    const part = String(args[index]);
    if (part === '--ids') continue;
    if (part === '--note' || part === '--guess') {
      const token = tokenOf(String(args[index + 1]));
      const text = String(args[index + 2] ?? '').trim();
      index += 2;
      if (!token) return wrong(String(args[index - 1]));
      if (text.length > 200) return { say: 'A note can be 200 characters at most.', next: 'stop' };
      if (stackwarden.looksSecret(text))
        return { say: 'That note looks like it holds a key, so nothing was saved.', next: 'stop' };
      choose(token.id, text ? { note: text, noteBy: part === '--guess' ? 'claude' : 'person' } : { note: null });
    } else if (part === 'all') {
      for (const token of sorted.tokens) if (token.proposal) proposed(token);
    } else {
      const [ref = '', home] = part.split('=');
      const token = tokenOf(ref);
      if (!token) return wrong(ref);
      if (home === undefined) {
        if (!token.proposal)
          return { say: `${shown(token.name)} has no proposal: say where it belongs.`, next: 'stop' };
        proposed(token);
      } else if (home === 'team') {
        choose(token.id, { home: 'team', reason: null });
      } else {
        const projects = home.split(',').map((each) => lookup(numbers?.projects ?? [], each));
        if (projects.some((id) => !ids.has(id))) return wrong(home);
        choose(token.id, { home: { projects: [...new Set(projects)] }, reason: null });
      }
    }
  }
  // Claude's guessed notes the prompt showed, for tokens the person gave none of their own.
  for (const [id, text] of Object.entries(numbers?.guesses ?? {})) {
    const choice = choices.get(id);
    if (choice && !('note' in choice) && !live.get(id)?.note) choose(id, { note: text, noteBy: 'claude' });
  }
  if (choices.size === 0) return { say: 'Nothing to save.', next: 'done' };

  /** @type {any} */
  let saved = null;
  const all = [...choices.values()];
  for (let start = 0; start < all.length; start += 100) {
    saved = await stackwarden.sendKeyChoices(base, organization.key, {
      provider: 'vercel',
      account: sorted.account,
      choices: all.slice(start, start + 100),
    });
  }
  local.updatePanelFile(data, (kept) =>
    kept.answers.vercel?.account === sorted.account
      ? {
          ...kept,
          answers: {
            ...kept.answers,
            vercel: { ...kept.answers.vercel, keys: saved.keys, resources: saved.resources },
          },
        }
      : kept,
  );
  await keepView();
  const names = new Map(sorted.projects.map((project) => [project.id, project.name]));
  const homes = all
    .filter((choice) => choice.home)
    .map((choice) => {
      const token = live.get(String(choice.key));
      return `${shown(token?.name)} to ${homeWords(choice.home, names)}`;
    });
  const notes = all.filter((choice) => choice.note !== undefined).length;
  return {
    say: [
      homes.length > 0 ? `Saved: ${list(homes)}.` : '',
      notes > 0 ? `${notes === 1 ? 'One note' : `${String(notes)} notes`} saved.` : '',
    ]
      .filter(Boolean)
      .join(' '),
    next: 'done',
  };
}

/**
 * `keys <project> [<token>…]`: exactly the tokens a Vercel project uses, as the panel's Choose keys
 * names them (ADR 0077). What this computer keeps of each token's home follows, until the next reading.
 * @param {string} data @param {local.Config | null} config @param {string} base @param {string[]} args @param {() => Promise<void>} keepView
 */
export async function chooseKeys(data, config, base, args, keepView) {
  const [first, ...chosen] = args;
  const summary = local.panelFile(data).summaries.vercel;
  const organization = config?.organizations[0];
  const project = summary?.projects.find((/** @type {any} */ each) => each.id === first);
  if (!organization || !summary || !project)
    return { say: 'Read Vercel first, then choose the tokens of one of its projects.', next: 'read' };
  const names = new Map((summary.tokens ?? []).map((/** @type {any} */ token) => [token.id, token.name]));
  const set = await stackwarden.sendKeys(base, organization.key, {
    provider: 'vercel',
    account: summary.account.id,
    project: project.id,
    keys: chosen.filter((id) => names.has(id)),
  });
  local.updatePanelFile(data, (kept) => {
    const known = kept.answers.vercel;
    if (known?.account !== summary.account.id) return kept;
    const resources = known.resources.some((/** @type {any} */ each) => each.externalId === set.resource.externalId)
      ? known.resources.map((/** @type {any} */ each) =>
          each.externalId === set.resource.externalId ? set.resource : each,
        )
      : [...known.resources, set.resource];
    return { ...kept, answers: { ...kept.answers, vercel: { ...known, resources, keys: withProject(known.keys) } } };
  });
  await keepView();
  const used = set.resource.keys.map((/** @type {string} */ id) => shown(names.get(id) ?? id));
  return {
    say:
      used.length > 0
        ? `${shown(project.name)} uses ${list(used)}.`
        : `${shown(project.name)} uses none of the team's tokens.`,
    next: 'done',
    keys: set.resource.keys,
  };

  /**
   * Each token's home with this project's choice in it: a token chosen here has its projects, never
   * the whole team, and no reason; one taken off it keeps its other projects, or has none.
   * @param {any} keys
   */
  function withProject(keys) {
    if (!keys) return keys;
    const uses = new Set(set.resource.keys);
    const homes = keys.keys.map((/** @type {any} */ each) => {
      const others = (each.home?.projects ?? []).filter((/** @type {string} */ id) => id !== project.id);
      const projects = uses.has(each.id) ? [...others, project.id] : others;
      if (!uses.has(each.id) && others.length === (each.home?.projects ?? []).length) return each;
      return { ...each, home: projects.length > 0 ? { projects } : null, reason: null };
    });
    const sorted = new Set(
      homes.filter((/** @type {any} */ each) => each.home).map((/** @type {any} */ each) => each.id),
    );
    return { keys: homes, proposals: keys.proposals.filter((/** @type {any} */ each) => !sorted.has(each.key)) };
  }
}
