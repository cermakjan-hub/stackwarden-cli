// @ts-check
// What the plugin does when a Claude Code session starts (`hooks/hooks.json`, through `sw.mjs hook`):
// it says a problem from the last background reading once, then reads and sends Vercel again in the
// background, without the model, when the last reading is 15 minutes old. Only once the person said
// yes to a first send in the setup: before that, nothing leaves by itself. It reads nothing itself; the
// reading is `sw.mjs read --stale`, started here.

import { spawn } from 'node:child_process';

import * as local from './local.mjs';

const FRESH_MS = 15 * 60_000;

/**
 * @param {string} data the plugin's data folder @param {local.Config | null} config
 * @param {string} self `sw.mjs`'s path, which runs the reading @param {(value: unknown) => void} print
 */
export function sessionHook(data, config, self, print) {
  if (!config?.organizations[0]) return;
  const state = local.state(data);
  const problems = Object.values(state.providers).flatMap((each) => (each.problem ? [each.problem] : []));
  if (problems.length > 0) {
    print({ systemMessage: `Stackwarden: ${problems.join(' ')}` });
    local.saveState(data, {
      providers: Object.fromEntries(
        Object.entries(state.providers).map(([id, each]) => [id, { ...each, problem: null }]),
      ),
    });
  }
  const last = state.providers.vercel;
  const due = (/** @type {string | null | undefined} */ at) => !at || Date.now() - Date.parse(at) >= FRESH_MS;
  if (!last?.sentAt || !due(last.sentAt) || !due(last.triedAt)) return;
  const owner = `${String(process.pid)}-${String(Date.now())}`;
  if (!local.takeLock(data, owner)) return;
  local.saveState(data, {
    providers: {
      ...local.state(data).providers,
      vercel: { sentAt: last?.sentAt ?? null, triedAt: new Date().toISOString(), problem: null },
    },
  });
  spawn(process.execPath, [self, 'read', '--stale', owner, '--data', data], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    cwd: data,
  }).unref();
}
