// @ts-check
// Whose move a failure is, and what the person reads (ADR 0083). Stackwarden answers a refusal with a
// code and its class; the words are this plugin's own, never Stackwarden's or Vercel's. The classes
// are core's (`packages/core/src/domain/problems.ts`), and a test holds these tables to them.

/**
 * @typedef {'sign_in' | 'access' | 'plan' | 'try_later' | 'offline' | 'connect' | 'elsewhere' | 'on_us'} ProblemClass
 * @typedef {'provider' | 'stackwarden' | 'computer'} Domain whose code `reason` is: the connector's,
 *   Stackwarden's refusal, or what this computer found before Stackwarden answered
 * @typedef {{ class: ProblemClass, reason: string, domain: Domain }} Problem
 */

/** The classes the person can act on: said at once. The others are retried, and said once the data is stale. */
export const ACTING = ['sign_in', 'access', 'plan', 'connect'];

/** After this many days without a reading that arrived, any problem is said. */
export const STALE_DAYS = 3;

/** @type {Record<string, ProblemClass>} A provider failure's class, by the connector's code. */
export const PROVIDER = {
  auth_invalid: 'sign_in',
  permission_missing: 'access',
  not_on_plan: 'plan',
  rate_limited: 'try_later',
  provider_down: 'try_later',
  time_limit: 'try_later',
  unexpected_shape: 'on_us',
};

/** @type {Record<string, ProblemClass>} Stackwarden's refusals of a reading or of this computer's key. */
export const REFUSALS = {
  invalid_key: 'connect',
  not_member: 'access',
  not_admin: 'access',
  signed_out: 'sign_in',
  rate_limited: 'try_later',
  busy: 'try_later',
  connected_otherwise: 'elsewhere',
  read_by_another: 'elsewhere',
  other_login: 'elsewhere',
  older_reading: 'elsewhere',
  invalid_reading: 'on_us',
  invalid_json: 'on_us',
  too_large: 'on_us',
  read_in_future: 'on_us',
  not_session: 'on_us',
  unknown_account: 'on_us',
  checksum_mismatch: 'on_us',
  forbidden_origin: 'on_us',
};

const ON_US = "Stackwarden couldn't take this reading. That's on Stackwarden's side, not yours.";

/** @type {Record<string, (provider: string) => string>} */
const PROVIDER_WORDS = {
  auth_invalid: (provider) => `Your ${provider} CLI here is signed out.`,
  permission_missing: (provider) =>
    `Your ${provider} login can't read all of this team. The team's owner can give your login a role that can.`,
  not_on_plan: (provider) => `Your ${provider} plan doesn't include all of what Stackwarden reads.`,
  rate_limited: (provider) => `${provider} asked to slow down.`,
  provider_down: (provider) => `${provider} didn't answer.`,
  time_limit: (provider) => `${provider} took too long to answer.`,
  unexpected_shape: (provider) =>
    `${provider} answered in a way Stackwarden can't read yet. That's on Stackwarden's side, not yours.`,
};

/** @type {Record<string, (provider: string) => string>} */
const REFUSAL_WORDS = {
  invalid_key: () => "This computer isn't connected to Stackwarden any more: connect it again, it's one click.",
  not_member: () => 'Your role in the organization is viewer, so this computer cannot send to it.',
  not_admin: () => 'Only an admin of the organization can connect a new account.',
  signed_out: (provider) => `Your ${provider} CLI here is signed out.`,
  rate_limited: () => 'Stackwarden asked to wait a little before sending again.',
  busy: () => 'Stackwarden was storing another reading of this account.',
  connected_otherwise: (provider) =>
    `This ${provider} account is connected to Stackwarden another way, with a token or the integration.`,
  read_by_another: (provider) => `Another member reads this ${provider} account through their own CLI.`,
  other_login: (provider) => `This ${provider} account was connected through another ${provider} CLI login.`,
  older_reading: () => 'A newer reading of this account is stored already.',
  invalid_reading: () =>
    "Part of this reading didn't pass Stackwarden's checks. That's on Stackwarden's side, not yours.",
  too_large: () => "The reading was too large for Stackwarden to store. That's on Stackwarden's side, not yours.",
  read_in_future: () => "This computer's clock is ahead, so Stackwarden refused a reading dated later than now.",
};

/** @type {Record<string, () => string>} What this computer finds itself, before Stackwarden answers. */
const COMPUTER_WORDS = {
  unreachable: () => "Stackwarden couldn't be reached from this computer.",
  server_error: () => "Stackwarden didn't answer.",
};

const WORDS = { provider: PROVIDER_WORDS, stackwarden: REFUSAL_WORDS, computer: COMPUTER_WORDS };

/** Problems this computer finds itself. */
export const UNREACHABLE = /** @type {Problem} */ ({ class: 'offline', reason: 'unreachable', domain: 'computer' });
const SERVER_ERROR = /** @type {Problem} */ ({ class: 'offline', reason: 'server_error', domain: 'computer' });

/** What happens next, by class, said after a reading's problem. */
const NEXT = /** @type {Record<ProblemClass, string>} */ ({
  sign_in: 'Sign in, then read again.',
  access: 'Read again once that has changed.',
  plan: 'Stackwarden shows the rest.',
  try_later: 'The next reading tries again by itself.',
  offline: 'The next reading tries again by itself.',
  connect: '',
  elsewhere: '',
  on_us: 'The next reading tries again by itself.',
});

/**
 * A refusal Stackwarden answered, as a problem: its class and its code, or for a provider failure the
 * connector's code. Null for a refusal of a step of the person's own, such as a pick.
 * @param {number} status @param {any} json
 * @returns {Problem | null}
 */
export function problemOf(status, json) {
  const code = typeof json?.error === 'string' ? json.error : '';
  const reason = typeof json?.reason === 'string' ? json.reason : '';
  // Own keys only, so a code such as `constructor` is no class.
  const providerClass = Object.hasOwn(PROVIDER, reason) ? PROVIDER[reason] : undefined;
  const refusalClass = Object.hasOwn(REFUSALS, code) ? REFUSALS[code] : undefined;
  // A connector code this plugin doesn't know yet is Stackwarden's to read.
  if (code === 'provider_failed') return { class: providerClass ?? 'on_us', reason, domain: 'provider' };
  if (refusalClass) return { class: refusalClass, reason: code, domain: 'stackwarden' };
  if (status >= 500) return SERVER_ERROR;
  return null;
}

/** What the person reads for a problem, with the provider's name. @param {Problem} problem */
export function said(problem, provider = 'Vercel') {
  const words = WORDS[problem.domain][problem.reason];
  return words ? words(provider) : ON_US;
}

/** A problem's words and what happens next, as a reading's status says them. @param {Problem} problem */
export function saidWithNext(problem, provider = 'Vercel') {
  return [said(problem, provider), NEXT[problem.class]].filter(Boolean).join(' ');
}

/**
 * Whether to tell the person now: they can act on it, or nothing has arrived for `STALE_DAYS`.
 * @param {{ class: string }} problem @param {string | null | undefined} sentAt @param {number} [now]
 */
export function urgent(problem, sentAt, now = Date.now()) {
  if (ACTING.includes(problem.class)) return true;
  return !sentAt || now - Date.parse(sentAt) >= STALE_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * A reading that failed, as its problem and the words its status says. A failure of this plugin's own,
 * such as a CLI answer it can't read, is on Stackwarden's side too, and is tried again.
 * @param {unknown} error
 * @returns {{ problem: Problem, message: string }}
 */
export function failure(error) {
  if (error instanceof Refusal) return { problem: error.problem, message: saidWithNext(error.problem) };
  const words = error instanceof Error ? error.message : 'The reading stopped.';
  return { problem: { class: 'on_us', reason: 'reader', domain: 'computer' }, message: `${words} ${NEXT.on_us}` };
}

/** A failure with its problem, thrown where Stackwarden refused or couldn't be reached. */
export class Refusal extends Error {
  /** @param {Problem} problem */
  constructor(problem) {
    super(said(problem));
    this.name = 'Refusal';
    this.problem = problem;
  }
}
