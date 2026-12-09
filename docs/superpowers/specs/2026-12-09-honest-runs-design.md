# The test tools spend no call for nothing and say what happened

Status: **draft, waits for the operator**. Wave 2's second release under the feature freeze (1.14.6): defects and wording in `gemini_test` and `mistral_security_repro`, the wave's security item, and one defect of the guard's start print the operator added on 2026-12-09. No new tool, option or surface.

| Section | Answers |
|---|---|
| [Why](#why) | What is wrong today, one line per item, with its pointer |
| [Goals and what stays out](#goals-and-what-stays-out) | What the release must do, what it leaves to other waves |
| [Design](#design) | A: budget and rounds · B: what a refusal says · C: runs nobody removed · D: a toolchain under a denied place · E: Mistral's wrapper · F: the start print after a sweep |
| [Probes before the plan](#probes-before-the-plan) | What the session must see in a run before a task is written |
| [Tests and acceptance](#tests-and-acceptance) | What is pinned, the reviews, the live gate |
| [The session's calls](#the-sessions-calls) | Seven decisions the operator may overturn |

## Why

Backlog items are named as in `.omelette/backlog.md` (line of the old file · letter).

| Item | What happens today | Pointer |
|---|---|---|
| 237 (с)(2) | `doctor` adds every bound of the steps after the budget: 1080 s on top of `gemini.testTimeoutS` | `bin/omelette-fleet.mjs:879` · `const TEST_TAIL_S = 1080;` |
| 237 (с)(6) | A round starts with one second of budget left and spends a Gemini call that cannot finish | `units/gemini/test.mjs:659` · `if (left < 1000) { ended = BUDGET_SPENT; break; }` |
| 237 (с)(3) | A run directory left by a removal that ran out of time, or by a server that died, is never removed. A round stopped on exit 65 leaves one too (plan cannot-start, open question 3) | no sweep in `units/gemini/test*.mjs`, `units/mistral/repro.mjs`, `core/clone.mjs` |
| 237 (с)(4) | The shared clone says «repro» under the gemini unit | `core/clone.mjs:171` · `repro clones its HEAD`; `:202`, `:431` |
| 237 (с)(5) | `deps` reached through a link in a parent directory inside the tree is refused as «outside the work tree» | `units/gemini/test-run.mjs:346` · `throw refused('resolves outside the work tree')` |
| 240 (ф)(1) | The link refusal names the run's directory when the link leads to an ancestor of it (`/`, `/System/Volumes`) or to `/.vol` | `units/gemini/test.mjs:549` · `a link in the copy leads into the run's directory outside the copy` |
| 240 (ф)(2) | A link to `/dev/fd` is refused with words that do not say why | same function, the `null` chain |
| 238 (т) | The test output's tail prints the copy's absolute path where the runner prints it itself (`location:`) | `units/gemini/test.mjs:159` · `function last40(tail)` |
| 251 (ю)(2) | A test program or second toolchain outside the home, under a denied place, gets no metadata chain and fails inside the sandbox with no explanation | `units/gemini/test-run.mjs:1036` · `if (!within(real, realHome) \|\| real === realHome) continue;` |
| 251 (ю)(3) | `PATH` entries under denied places: what the command sees was never ruled | review question, 1.14.1 |
| 251 (ю)(4) | A node installed under `<temp root>/omelette-*` cannot run under `repro.sb` (read, not run) | `units/mistral/repro.sb:74` — the deny follows the `NODE` allow at `:52` |
| 251 (ю)(7) | `ensureHome` writes the new wrapper before the new profile: a window with a new `shell.sh` and an old `repro.sb` | `units/mistral/home.mjs:295` · `['shell.sh'` before `:297` · `['repro.sb'` |
| 251 (ю)(12) | Vibe's session log is off, so a repro command's output is known only from the model's answer; the rule «evidence from the run's own record» cannot be met | `units/mistral/home.mjs:20` · `session logging off` |
| wave 2, security | The wrapper's check, `chmod` and `rm` run with the server's whole environment, `MISTRAL_API_KEY` included; with `SHELLOPTS=xtrace` or `BASH_ENV` there the check's first stderr line is not `sandbox-exec:` and a profile that did not load passes | `units/mistral/adapter.mjs:693` · `const childEnv = { ...process.env, ...extraEnv };` |
| 2026-12-09 | After the start's sweep archived two ledgers, the print showed the standing ledger's handoff of 15:00 and said nothing of the newer one (21:03) now in `archive/` | `hooks/omelette-guard.mjs:3934` · `const handoffs = ledgerSections(found.dir, ledgerNames(found.dir), swept);` |

## Goals and what stays out

- A call never spends a model turn it cannot use, and `doctor`'s worst case is a bound somebody could meet.
- Every refusal names the real cause in words the operator can act on.
- Nothing the tools made stays in the OS temp directory past the next call, save what a keep option asked for.
- The wrapper's own commands get the environment the real command gets, and nothing else.
- A session started after a release reads the release's last handoff.

**Stays out:** 251 (ю)(1) (the operator's ruling of 2026-11-28); (ю)(5), (6), (8)–(11), (13), (14) and the mod's items (wave 5 and 6); `FRESH_MS` (field report of 2026-12-09: noise, not harm). **A failure would be:** a sweep that removes a kept run or a run still in use; a refusal for a toolchain that works today; a key any child of the unit can still read.

## Design

### A. Budget and rounds (`gemini_test`)

- **A round needs a minute.** A round is not started with less than `MIN_ROUND_MS = 60 000` of the budget left; the call ends as `the call's budget (gemini.testTimeoutS) was spent`, as today. The one-second check before the link check stays.
- **One deadline after the budget.** The steps after the last round (the diff, the guards, the removal) share one deadline of `TEST_TAIL_S = 300` from the moment the rounds end, each step still capped by its own bound. A step the deadline cuts ends the call with what was gathered and a line naming the step; a removal it cuts leaves the run to section C. `doctor` prints `gemini.testTimeoutS + 300`.

### B. What a refusal says

| Case | Text today | Text after |
|---|---|---|
| the clone's messages | `repro clones its HEAD`, `repro clone of`, `repro run dir not removed` | the calling tool's name (`gemini_test`, `mistral_security_repro`), passed by the caller |
| `deps` through a linked parent | `resolves outside the work tree` | `is reached through a link (<the linked directory>) — name the directory itself` when the resolved path is inside the tree; the old text when it is outside |
| link to an ancestor of the run directory, or `/.vol` | `leads into the run's directory outside the copy` | `leads to <target>, which holds the run's directory` · for `/.vol`: `leads to /.vol, which reaches every file by id` |
| link to `/dev/fd` | the «cannot place» text | `leads to /dev/fd, whose parent cannot be read — remove the link or name it in the ignore rules` |
| the copy's path in a test tail | printed whole | the copy's root replaced by `<copy>`, as the model's message already does, in `last40` |

No refusal becomes a pass and no pass a refusal in this section: words only.

### C. Runs nobody removed

At the start of a call each tool looks once at its own runs root (`<OS temp>/omelette-gemini-test`, `<OS temp>/omelette-mistral-repro`) and removes `run-*` directories that are **older than 24 hours** and hold **no `kept` file**. A run a keep option kept (`gemini.testKeep`, `mistral.reproKeep`) gets an empty `kept` file in its run directory when the tool prints `run kept:`. The removal goes the way the call's own removal goes (under the profiles, never a plain `rm` by the server on a tree a sandboxed command wrote), three runs a call at most, inside one 30 s bound, and never fails the call: what it could not remove is one log line.

### D. A toolchain under a denied place

The profiles deny reading the temp root, `/private/tmp`, `/private/var/tmp`, mounted volumes and `/Users/Shared`. Denied stays denied; the tools say so before a turn is spent.

- **`gemini_test`:** a test program, interpreter or venv whose resolved path lies under the temp root, `/private/tmp` or `/private/var/tmp` is refused by `toolchainReach` with the sentence the shared places already get (`the test command needs <path>, which lives under <place> — the test profile does not read it; install the toolchain elsewhere`).
- **`mistral_security_repro`:** the adapter's node under `<temp root>/omelette-*` is refused by `assertNodeReach` the same way — if probe 3 shows it does not run.
- **`PATH` (ю)(3):** entries under a denied place are left in `PATH` and not refused: a command found only there fails with the shell's own «not found», and the docs' line on what a command sees says so. A refusal would stop calls whose test never touches that entry.

### E. Mistral's wrapper

- **One environment.** `profileCheck`, `fixModes` and `clearRun` get the environment the Vibe spawn gets (core's allowlist and billing scrub, plus the run's variables), built by the same function, exported from core so the two cannot drift. `MISTRAL_API_KEY` reaches Vibe only, as today.
- **A shell that cannot be steered.** That environment carries no `SHELLOPTS`, `BASHOPTS`, `BASH_ENV`, `ENV` or `PS4`; if the allowlist admits one today, it is dropped for the unit's children.
- **The profile first.** `ensureHome` writes `repro.sb` before `shell.sh`: an old wrapper with a new profile is the safe half of the window.
- **The run's record.** For the `repro` profile Vibe's session log is on and written into the run's `out` directory, which `repro.sb` already denies to every command. It lives and dies with the run: `mistral.reproKeep` keeps it. The review profile stays as it is.

### F. The start print after a sweep

When a ledger in `.omelette/archive/` has a last handoff dated later than the newest open ledger's, the print adds one line under the handoff it shows: `newer handoff: .omelette/archive/<ledger> (<date HH:MM — title>)`. A pointer, not the block: the budget of the print is unchanged, and the line appears at every start until an open ledger has a later handoff, not only at the start that swept. Only `ledger-*.md` directly in `archive/` are read, the newest twenty by modification time, each under the size limit the open ledgers have.

## Probes before the plan

1. What `ledgerSections` does with `swept` today, and why this start printed nothing of the two ledgers it closed (run the hook on a copy of `.omelette/` from before the sweep).
2. The environment `ctx.spawn` builds for Vibe: its function, whether `SHELLOPTS`/`BASH_ENV` pass the allowlist, and whether `/bin/chmod` and `/bin/rm` under the wrapper need anything it drops.
3. A node under `<temp root>/omelette-x/` under `repro.sb`: does it run (ю)(4), by `sandbox-exec` on this machine.
4. Vibe 3.2's session log: the config key, where it can be pointed, and whether it holds a bash command's output — from a run's files, not from an answer.
5. Each bound of the tail measured on this repository: what 300 s leaves as margin.
6. A `deps` path through a linked parent inside the tree, and links to `/`, `/.vol`, `/dev/fd`: the text each gets today, by a run.

## Tests and acceptance

- A test per behaviour change (A, C, D, E, F) and per new text in B, by the test rule: a test stays where it pins a spec line or kills a mutant.
- E touches the scrub's reach: `mistral_security_review` on the branch (clean copy), and the whole-branch reviews are Grok, an Opus review and Gemini 4 Neon (High) in Codex's place.
- `hard` bucket: none expected — the plan prints the rules the probes found; D and E go to `omelette-coder`.
- Live gate: a `gemini_test` call with 50 s of budget left before round 2 ends without the round; a kept and an unkept day-old run directory, one removed and one not; `mistral_security_repro` with `BASH_ENV` set in the server's environment and a profile that cannot load — refused; a `doctor` line with the new sum.

## The session's calls

1. **One release for all of it** — fifteen items, six sections; cost if wrong: a longer review than two patch releases would have had.
2. **A minute is the least a round needs** (`MIN_ROUND_MS`) — cost if wrong: a test that would have finished in 50 s is not run.
3. **300 s for everything after the rounds** — the longest single group of today's bounds; cost if wrong: a very large tree's removal is cut and waits a day for the sweep.
4. **A day, and a `kept` file** for the sweep — cost if wrong: a crashed run's directory stays in temp for up to 24 hours.
5. **A toolchain under a denied place is refused, not re-allowed** — cost if wrong: a project whose runner lives in `/private/tmp` must move it.
6. **Vibe's log on for repro, inside `out`** — cost if wrong: command output of the audited code on disk until the run is removed.
7. **The print names a newer archived handoff in one line** — cost if wrong: a line at every start for a release whose handoff the operator no longer needs.
