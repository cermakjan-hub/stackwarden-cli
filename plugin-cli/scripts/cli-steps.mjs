// @ts-check
// The Vercel CLI's steps, in the setup once the person chose to connect it (ADR 0088), and on their
// own as `install` and `login`: whether it is installed and signed in, its own sign-in in the browser,
// waited for in the same run in the setup (round 6), and the team to read. It asks the CLI only who
// it is signed in as and which teams it sees, and sends nothing. Reading the team is `read.mjs`.

import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';
import { accounts, Failure, findCli, recipe, signedIn, signIn } from './read.mjs';
import { step } from './setup.mjs';

const VERCEL = recipe('vercel');

/** The teams the CLI sees, as the person chooses among them. @param {{ id: string, name: string }[]} seen */
export const plainTeams = (seen) => seen.map((each) => ({ id: each.id, name: plain(each.name) }));

/**
 * How far the Vercel CLI here is, without setting anything up: a signed-out CLI's own sign-in is
 * stopped before it opens a window (`cli.mjs`).
 * @param {string} data
 */
async function vercelHere(data) {
  const cli = await findCli(VERCEL, data);
  if ('problem' in cli) return { state: 'not_set_up', problem: cli.problem, seen: null };
  try {
    return { state: 'signed_in', problem: null, seen: await accounts(cli) };
  } catch (error) {
    return {
      state: error instanceof Failure && error.status === 401 ? 'signed_out' : 'unchecked',
      problem: null,
      seen: null,
    };
  }
}

/**
 * The CLI's next step for this repo, or `send` once Vercel can be read, with the team's name. Vercel
 * counts only when the scan found it in the repo, or the person said the app runs on it, and they
 * chose to connect it.
 * @param {{ data: string, config: import('./local.mjs').Config | null, key: string, connected: string }} at
 *   `connected`: what the answer says once nothing is left to do, as "Connected to “Kancl”."
 */
export async function cliStep({ data, config, key, connected }) {
  if (!local.panelFile(data).scanned[key]?.usesVercel) return { say: connected, next: 'send', team: null };
  const here = await vercelHere(data);
  if (here.state === 'not_set_up') return { say: here.problem ?? '', next: 'install_cli', install: VERCEL.install };
  if (here.state === 'signed_out') return { say: 'Your Vercel CLI here is signed out.', next: 'login' };
  const chosen = Object.keys(config?.accounts.vercel ?? {});
  const seen = here.seen ?? [];
  if (chosen.length === 0 && seen.length > 1) {
    return { say: 'Your Vercel CLI sees several teams.', next: 'team', teams: plainTeams(seen) };
  }
  const team = seen.find((each) => each.id === chosen[0]) ?? (chosen.length === 0 ? seen[0] : undefined);
  return { say: connected, next: 'send', team: team ? shown(team.name) : null };
}

/** Whether the Vercel CLI here is ready, or how to install it. @param {string} data */
export async function installStep(data) {
  const cli = await findCli(VERCEL, data);
  return 'problem' in cli
    ? {
        say: `${cli.problem} Tell me once it's installed, or say yes and I'll run that for you.`,
        next: 'install_cli',
        install: VERCEL.install,
      }
    : { say: `Your Vercel CLI ${cli.version} is ready.`, next: 'status' };
}

/**
 * Opens the CLI's own sign-in, which opens the browser, and says so in the panel, with the page for
 * when the browser didn't open. @param {string} data @param {import('./read.mjs').Cli} cli
 */
async function startSignIn(data, cli) {
  const started = await signIn(cli);
  const code = started.code ? `, checking the code is ${started.code}` : '';
  step(data, 'vercel', 'now', `Vercel is open in your browser: approve the Vercel CLI's sign-in there${code}`, {
    url: started.url,
  });
  return { ...started, checking: code };
}

/**
 * The Vercel CLI's sign-in on its own, as "sign in to Vercel" or the panel asks: opened, or with
 * `wait`, waited for up to 90 seconds.
 * @param {string} data @param {boolean} wait
 */
export async function loginStep(data, wait) {
  const cli = await findCli(VERCEL, data);
  if ('problem' in cli) return { say: cli.problem, next: 'install_cli', install: VERCEL.install };
  if (wait) {
    const seen = await signedIn(cli);
    if (seen)
      return { say: `Your Vercel CLI is signed in (${list(seen.map((each) => shown(each.name)))}).`, next: 'status' };
    return seen === null
      ? { say: 'The sign-in ended without signing in. It can be started again.', next: 'login' }
      : { say: 'Not signed in yet.', next: 'login_wait' };
  }
  const started = await startSignIn(data, cli);
  return {
    say: started.url
      ? `Your browser opens at Vercel: approve the Vercel CLI's sign-in there${started.checking}. If it doesn't open: ${started.url}`
      : "Your browser opens at Vercel: approve the Vercel CLI's sign-in there.",
    next: 'login_wait',
    url: started.url,
    code: started.code,
  };
}

/**
 * The Vercel CLI's own sign-in, which opens the browser as the question about connecting Vercel said,
 * waited for in the same run, then the CLI's next step: one run where there were four (round 6).
 * @param {Parameters<typeof cliStep>[0]} at
 */
export async function signInHere(at) {
  const cli = await findCli(VERCEL, at.data);
  if ('problem' in cli) return { say: cli.problem, next: 'install_cli', install: VERCEL.install };
  const started = await startSignIn(at.data, cli);
  const code = started.checking;
  // `signedIn` waits up to 90 seconds a time.
  for (let tries = 0; tries < 3; tries += 1) {
    const seen = await signedIn(cli);
    if (seen) return cliStep(at);
    if (seen === null) return { say: 'The sign-in ended without signing in. It can be started again.', next: 'login' };
  }
  return {
    say: `Not signed in yet: approve the Vercel CLI's sign-in in your browser${code}.${started.url ? ` If it didn't open: ${started.url}` : ''}`,
    next: 'login_wait',
    url: started.url,
    code: started.code,
  };
}
