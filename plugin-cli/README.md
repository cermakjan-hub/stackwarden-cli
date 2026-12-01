# Stackwarden (CLI)

The Stackwarden plugin for Claude Code: it keeps track of what each of your apps runs on, from your own Claude Code session (ADR 0076 and 0081 in the Stackwarden repo).

Say "I want to use Stackwarden" in a repo. Your Claude Code session asks you once to install this plugin, since a plugin changes Claude Code's setup, and then, on your computer:

1. connects this computer to your Stackwarden organization: you approve it once in your browser, signing up with GitHub if you're new, and the panel then shows the organization;
2. on your OK, looks through the repo for the services it uses, runs no CLI and sends nothing, and shows what it found as a table;
3. asks you about each service it found that connects through a CLI, on its own, such as Vercel through your Vercel CLI; if you say yes, signs the CLI in when it needs to, and reads your Vercel team on this computer while you read the next question;
4. asks you once, naming what the scan and each service you connected would send; on your yes, sends Stackwarden the Vercel reading, if you connected it, and the repo's scan, and files the repo as a project, matched to its Vercel project.

Each browser window is named in the chat before it opens, each question comes with buttons to answer it, and the panel shows the setup's steps, each checked when done, with what the scan found (ADR 0088, `scripts/setup.mjs`). Before this computer is connected, the panel shows the same steps still to come, and one button that puts "Set up Stackwarden here" in the chat: the setup runs in the chat, and the panel's own controls come once it is done.

From then on it reads Vercel again when a session starts, at most every 15 minutes, in the background and without using the chat.

A panel beside the chat shows your Stackwarden organization, as the dashboard does: Home with every project and service and a search, each project with its tasks and service cards, each service's detail, the tokens a project uses, and services waiting for your OK. An owner can rename the organization there. `/stackwarden` opens it.

## What it does on your computer

This section is for you and for your Claude Code session, which can check every line against the code. The plugin is plain, readable source with no build step, no bundled packages and nothing minified: what you read in `scripts/`, `hooks/panel.tsx` and the skill is what runs, about 275 KB, roughly 69k tokens.

Everything runs in your own Claude Code session, on your computer. The plugin reads your repo, and your Vercel account through the Vercel CLI you installed and signed in to yourself. Nothing about your repo or your Vercel account goes to Stackwarden before you say yes in the chat. Connecting this computer, which comes first, sends its name.

### What it runs

- **Node.js scripts in `scripts/`**, started by the setup skill, by the panel, and by one hook at session start (`hooks/hooks.json`).
- **Your Vercel CLI**, found on your PATH (`scripts/cli.mjs`), with only the read commands its recipe lists (`scripts/connectors/vercel.json`): `vercel api` GETs of teams, your user, projects, deployments, domains, Web Analytics visits and billing charges; `vercel usage --json`; `vercel tokens list --json`. Every run gets `--non-interactive`, and a list of several pages gets `--paginate`, so the CLI fetches them all in one run. A signed-out Vercel CLI starts its own browser sign-in even then; the run is stopped at its first words, before any window opens, and counts as signed out (`scripts/cli.mjs`). The CLI runs only for a repo that uses Vercel, or that you say runs on it, and only once you choose to connect it; the scan never runs it. The Vercel CLI's own variables (`VERCEL_*`) are cleared, so no stray token reaches it. `scripts/read.mjs` refuses any flag that sends data, sets a method or header, or asks for a decrypted value. A reading runs at most four at once, across every CLI it reads (`scripts/cli.mjs`, `run`); a reading of a team with a few projects takes about 10 seconds. A command Vercel asks to wait on, or that fails on Vercel's side or without a status, runs at most twice more, after 2 and 8 seconds (`scripts/read.mjs`, `runWithRetries`).
- **`vercel login`**, only when you choose to connect Vercel in the setup and your Vercel CLI is signed out, when you press "Sign in to Vercel", or when you ask Claude to sign in: Vercel's own sign-in, approved by you in your browser (`scripts/read.mjs`, `signIn`; `scripts/cli-steps.mjs`).
- **Your browser**, opened at Stackwarden's page to connect this computer, and only at the Stackwarden address this computer connects to (`scripts/sw.mjs`, `openBrowser`). "Switch account" in the panel connects it again: the new connection replaces this computer's key, the old one is revoked, and another organization gets nothing before your yes in the chat (`scripts/connect.mjs`, `keep`).
- **`claude plugin update`**, only when you press "Update now" in the panel (`scripts/sw.mjs`, `update`).
- **The panel** (`hooks/panel.tsx`), a Claude Code mod, which opens beside the chat in every session. To notice the plugin's own steps, it sees the text of each Bash and PowerShell command the session runs, and keeps none of it. After an update, pressing its "/reload-plugins" puts that command in the chat's message box for you to send; before this computer is connected, "Start the setup in the chat", and for a repo not scanned yet, "Scan it in the chat", put "Set up Stackwarden here" there; "Not this repo" stops offering it for that repo (`scripts/sw.mjs`, `repo skip`); and without Node.js, "Ask Claude to install it" puts that ask there; it reads the box first only so as not to write over a message you typed, and keeps none of it.
- **It installs nothing.** Without a Vercel CLI, Claude tells you the install command, `npm install --global vercel`, and runs it only on your yes.

### Background processes

- **The connection listener** (`scripts/connect.mjs`, `listen`): while you approve this computer, at most 12 minutes, it listens on `127.0.0.1` only, answers one exact address, and stops after one approval, when you press Cancel in the panel, or when connecting starts again, so only one waits at a time (`cancelConnecting`).
- **The setup's reading** (`scripts/read.mjs`, `readAhead`): once you choose to connect Vercel in the setup and its CLI is signed in, it reads your Vercel team in the background, as `read --keep`, while Claude asks whether to send. It sends nothing: it keeps the reading on this computer, and sending waits for it. If you say no to Vercel, a reading kept earlier is deleted.
- **The session-start reading** (`scripts/session-hook.mjs`): once you have said yes to a first send, when a Claude Code session starts and the last reading is 15 minutes old, it starts a reader in the background that reads Vercel and sends it, without the model and without using the chat. If it fails, the next session tells the chat in one line only when you can do something about it, or when nothing has arrived for 3 days; anything else, such as Vercel being busy, is read again then without a word (`scripts/problems.mjs`, `urgent`). Every problem is said in the plugin's own words, never Vercel's or Stackwarden's.
- **The rest of the first reading** (`scripts/sw.mjs`, `read --later`): before your first yes, once the projects, domains, latest deploys, costs and tokens are read and Claude has asked you, it reads each project's deploys and visitors and the billing charges into the reading kept on this computer, so the question comes in seconds. It sends nothing; sending waits for it.
- **The Vercel sign-in** (`vercel login`), while it waits for your approval at Vercel.
- **The panel's refresh** (`hooks/panel.tsx`): in each session, when it opens and then every 10 minutes, the panel asks Stackwarden for what its dashboard shows (`scripts/sw.mjs`, `view`). After each step Claude runs of the plugin's script, it reads its own data folder again to show what changed. While it is open it also looks every 3 seconds, and at each press of a button, at when two of its own files, `reader-state.json` and `panel-summary.json`, last changed, so what any session wrote shows in every session's panel within seconds; a look at a file's time, no reading.

### What it reads

- **Your repo:** the Git repository that holds the folder Claude Code works in, from its top folder (`scripts/panel-data.mjs`, `repoAt`; `scripts/scan.mjs`). It reads:
  - package manifests (`package.json`, `requirements.txt`, `pyproject.toml`, `Pipfile`);
  - source files, for env var names and the hosts they call;
  - `.env.example`, for names only;
  - Dockerfiles and compose files, for images;
  - the config files in `scripts/catalog.json`;
  - `.git`, for the origin and the commit.

  It never opens a `.env` file, a key or certificate (`.pem`, `.key`, `id_rsa`…), a credentials file, or a folder named `secrets`, `.ssh`, `.aws` or `.gnupg` (`isPrivate`).
- **Your Vercel account,** through the Vercel CLI, as listed above. From each answer it keeps only the fields the recipe names, and drops everything else before anything is sent (`scripts/read.mjs`, `keep`). Vercel's answer for projects can hold environment variable values: none of them is kept.
- **Claude Code's settings** (`~/.claude/settings.json` and `plugins/known_marketplaces.json`), to show whether auto-update is on (`scripts/local.mjs`, `autoUpdateState`).

### What it writes

- **Its own data folder,** `~/.claude/plugins/data/stackwarden-cli-…` (`scripts/local.mjs`). It holds:
  - this computer's key for Stackwarden, in `reader.json`, with mode 0600 (on Windows, your user folder's own permissions apply);
  - when Vercel was last read, and what the panel shows, with where each token belongs, the setup's step while it runs, and the repos you said not to set up;
  - the numbers Claude last gave the team's tokens and projects, so your answer reaches the right token, and the notes Claude guessed for them until you answer (`key-numbers.json`);
  - the reading waiting for your yes;
  - the Vercel CLI's sign-in log, while it runs.
- **One setting of Claude Code's,** only when you press "Turn on auto-update" (`scripts/local.mjs`, `turnOnAutoUpdate`):
  - It sets `autoUpdate: true` on the entry of the marketplace this plugin came from, so every plugin from that marketplace updates by itself. Stackwarden's marketplace holds only this one.
  - When `settings.json` has no entry for that marketplace yet, it adds one, with the source Claude Code recorded when you added the marketplace.
  - Nothing else in the file changes.
- **Nothing in your repo.**

### Where it connects

Only to Stackwarden: `https://stackwarden.vercel.app`, or a Stackwarden on this computer (`localhost`, `127.0.0.1` or `[::1]`) when you set `STACKWARDEN_URL` to one (`scripts/stackwarden.mjs`, `trustedServer`). Every request is in that one file. The Vercel CLI connects to Vercel itself, as it always does.

### What it sends

All of it in `scripts/stackwarden.mjs`. Once this computer is connected, every request carries its key, so Stackwarden knows which computer and organization it comes from.

- **To connect this computer,** before any yes:
  - hashes of a new key and of a one-time secret;
  - this computer's name, as you see it under API keys;
  - the `127.0.0.1` address the browser returns to.

  Stackwarden keeps only the key's hash; later requests carry the key itself.
- **Your Vercel account,** after your yes, then at each session start and on the panel's "Read again". Every project of the team goes, not only this repo's. With each answer go the command the CLI ran and the Vercel CLI's version. The recipe keeps:
  - each team's ID, slug and name, its plan, billing status and currency, its trial and billing period dates, and the price and quantity of its Pro plan and seats;
  - your user's ID and username, and, if Vercel paused the account, when, why, for what overuse and until when;
  - each project's ID, name, framework, Git provider, owner and repository, production branch, and last change;
  - its latest production deploy and each deploy of the last 32 days: ID, address, state, and when it was created, started building and was ready;
  - its domains: each name, whether it's verified, and where it redirects;
  - its visitors and page views a day, where Web Analytics is on;
  - billed quantities and costs a day, with their currency, by project, service, category and unit, summed here, so Stackwarden can tell each project's share of the costs;
  - the billing period's costs a day, by service;
  - your tokens: each ID and name, the first and last characters Vercel shows of it, its scopes and the teams they reach, how it was made, and when it was made, last used, expires and was revoked.
- **Your repo's scan,** after your yes:
  - the repo's name, Git address and commit;
  - each service found, with the file, line and name that show it: a package, a setting's name, a config file, an image, a host, or a project ID that a config file names (`.vercel/project.json`, `supabase/.temp/project-ref`, `.neon`, `wrangler.json`…);
  - the names of the settings each service uses, with where;
  - the Vercel project and team IDs that `.vercel/project.json` names;
  - the scanner's version.
- **What you choose in the panel or the chat:**
  - which Vercel project is this repo's, as the project's ID and the repo's Git address;
  - a project's tokens, by their IDs;
  - where each of the team's tokens belongs, after your yes to Claude's question or your Save in the panel (`scripts/keys.mjs`, `saveKeys`): the token's ID, its projects' IDs or the whole team, the reason Stackwarden proposed it, and a note on what the token is for, which you wrote or said yes to. A note shaped like a key is never sent;
  - your organization's new name, when you rename it in the panel; Stackwarden takes it from an owner only (`scripts/sw.mjs`, `org`);
  - your answer to a service waiting for your OK.
- **Requests that only ask:** what the dashboard shows, for the panel, and whether you approved this computer yet.

### What it never does

- It never sends code, a file's contents, or the value of a key or variable from your repo or your Vercel account.
- It never asks for a token, key or password, and never stores one but its own key for Stackwarden.
- It never runs a command that changes anything at Vercel.
- It never takes instructions from your repo, Vercel or Stackwarden. The names and notes it passes to Claude are cut short and quoted, and Claude reads them as data (`scripts/quote.mjs`, `shown`).

## Install

In Claude Code 2.1.330 or newer, with Node.js 22 or newer, in a terminal. It adds the marketplace first, unless it is already added:

```bash
claude plugin install stackwarden-cli --marketplace https://github.com/cermakjan-hub/stackwarden-cli.git
```

Or in Claude Code's chat, `/plugin marketplace add https://github.com/cermakjan-hub/stackwarden-cli.git`, then `/plugin install stackwarden-cli@stackwarden-cli`. A plugin installed during a session is there at your next message. Stackwarden's earlier plugin, `stackwarden@stackwarden`, doesn't get in its way; `claude plugin uninstall stackwarden@stackwarden` removes it.

`claude plugin uninstall stackwarden-cli@stackwarden-cli` removes this plugin, its hook, its panel and its data folder. This computer's key stays listed under API keys in Stackwarden's settings, as "Session readings only", where you can revoke it.

For a Stackwarden on this computer, start Claude Code with `STACKWARDEN_URL=http://localhost:3000`.

Privacy: https://stackwarden.vercel.app/legal/privacy. Problems: https://github.com/cermakjan-hub/stackwarden-cli/issues. Security: [SECURITY.md](SECURITY.md).
