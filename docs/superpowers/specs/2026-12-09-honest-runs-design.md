# The test tools spend no call for nothing and say what happened

Status: **approved by the operator, 2026-12-09** («Да и го»), after the advisor's read of the first draft (`.omelette/reports/honest-runs-advisor.md`, 23 findings) and with its split: the sweep of old runs and Vibe's session log are out of this release. Wave 2's second release under the feature freeze (1.14.6): defects and wording in `gemini_test` and `mistral_security_repro`, the wave's security item, and one defect of the guard's start print. No new tool, option or surface.

| Section | Answers |
|---|---|
| [Why](#why) | What is wrong today, one line per item, with its pointer |
| [Goals and what stays out](#goals-and-what-stays-out) | What the release must do, what left it and where it went |
| [Design](#design) | A: budget and rounds · B: what a refusal says · C: a toolchain under a denied place · D: Mistral's wrapper · E: the start print after a sweep |
| [What was probed](#what-was-probed) | What rests on a run, what on a reading, what the plan still has to measure |
| [Tests and acceptance](#tests-and-acceptance) | What is pinned, the reviews, the live gate |
| [The session's calls](#the-sessions-calls) | Six decisions, each with its cost if wrong |

## Why

Backlog items are named as in `.omelette/backlog.md` (line of the old file · letter).

| Item | What happens today | Pointer |
|---|---|---|
| 237 (с)(2) | `doctor` adds every bound of the steps after the budget: 1080 s on top of `gemini.testTimeoutS` | `bin/omelette-fleet.mjs:879` · `const TEST_TAIL_S = 1080;` |
| 237 (с)(6) | A round starts with one second of budget left; agy's own time is what is left less the 60 s kill grace, so the call it spends cannot finish | `units/gemini/test.mjs:659` · `if (left < 1000) { ended = BUDGET_SPENT; break; }`; `:660`; `units/gemini/agy.mjs:21` · `HARD_KILL_GRACE_MS = 60000` |
| 237 (с)(4) | The shared clone says «repro» under the gemini unit | `core/clone.mjs:171` · `repro clones its HEAD`; `:202`, `:431` |
| 237 (с)(5) | `deps` reached through a link in a parent directory inside the tree is refused as «outside the work tree» | `units/gemini/test-run.mjs:346` · `throw refused('resolves outside the work tree')` |
| 240 (ф)(1)(2) | One text for all five kinds of link the check finds; it names the run's directory when the link leads to an ancestor of it, to `/.vol`, or somewhere that cannot be placed (`/dev/fd`) | `units/gemini/test.mjs:549` · `a link in the copy leads into the run's directory outside the copy`; `:550`; `units/gemini/test-run.mjs:1208` |
| 238 (т) | The test output's tail prints the copy's absolute path where the runner prints it itself (`location:`) | `units/gemini/test.mjs:159` · `function last40(tail)` |
| 251 (ю)(2) | A test program or second toolchain outside the home, under a denied place, fails inside the sandbox with no explanation | `units/gemini/test-run.mjs:1036` · `if (!within(real, realHome) \|\| real === realHome) continue;` |
| 251 (ю)(3) | An inherited `PATH` entry under a denied place stays on the test command's `PATH`: a same-named file there shadows the working one and fails `Operation not permitted` | `units/gemini/test-run.mjs:596` (`testPath` filters the home only) |
| 251 (ю)(4) | A node under `<temp root>/omelette-*` passes the reach check and runs a script, but cannot read its own prefix: `npm` cannot start | `units/mistral/repro.sb:74` — the deny follows the `NODE` allow at `:52` |
| 251 (ю)(7) | `ensureHome` writes the new wrapper before the new profile | `units/mistral/home.mjs:295` · `['shell.sh'` before `:297` · `['repro.sb'` |
| wave 2, security | The wrapper's check, `chmod` and `rm` run with the server's whole environment, `MISTRAL_API_KEY` included — the one place a child of the unit gets it; and with `SHELLOPTS=xtrace`, `BASH_ENV` or an exported function named `exec` there, the check's first stderr line is not `sandbox-exec:` (or `sandbox-exec` is never reached), so a profile that did not load passes | `units/mistral/adapter.mjs:693` · `const childEnv = { ...process.env, ...extraEnv };`; `units/mistral/home.mjs:216` · `'#!/bin/bash',` |
| 2026-12-09 | After the start's sweep archived two ledgers, the print showed the standing ledger's handoff of 15:00 and said nothing of the newer one (21:03) in `archive/`: the root is listed again after the sweep and closed ledgers are filtered, by design | `hooks/omelette-guard.mjs:3934` · `const handoffs = ledgerSections(found.dir, ledgerNames(found.dir), swept);`; `:3765` |

## Goals and what stays out

- A call never spends a model turn it cannot use, and `doctor`'s worst case for `gemini_test` is a bound the code keeps.
- Every refusal names the real cause in words the operator can act on.
- The wrapper's own commands get no more than they need, and the wrapper cannot be steered by what it inherits.
- A session started after a release is pointed at the release's last handoff.

**Left this release, with where it went:**

| What | Why | Where |
|---|---|---|
| 237 (с)(3), the sweep of old `run-*`; `review-*` spools left by a killed server | Whether a run is live is known only to the server that made it, and a gone call's removal cannot be replayed (`core/clone.mjs:405` removes `out`, and profile A with it, first): an owner file and a removal profile, `hard`-bucket work | wave 3 (orphans, `core`) |
| 251 (ю)(12), Vibe's session log for repro | Logging on leaves a second copy of the prompt and every command's output in the unit's home (`units/mistral/adapter.mjs:561`), the exposure closed on 2026-11-06 | the operator's ruling, after a probe on a scratch `OMELETTE_HOME` |
| A `doctor` line for `mistral_security_repro`'s worst case | No line of `bin/omelette-fleet.mjs` reads `reproTimeoutS`; its tail is unmeasured | wave 3, with the removal |
| 251 (ю)(1), (5), (6), (8)–(11), (13), (14); the mod's items | as before | waves 5 and 6, the operator |

**A failure would be:** a refusal for a toolchain that works today; a round that starts and cannot finish; a key any child of the unit can still read.

## Design

### A. Budget and rounds (`gemini_test`)

- **A round needs its grace and thirty seconds.** `MIN_ROUND_MS = HARD_KILL_GRACE_MS + 30 000` (90 s). A round — the first included — is not started with less of the budget left; the call ends as `the call's budget (gemini.testTimeoutS) was spent`, as today. The check stands in both places of the loop (`:646`, before the `chmod -R` and the link walk, and `:659`).
- **A budget below the floor is refused before the clone**, in the words Mistral's has (`units/mistral/adapter.mjs:867`): `gemini.testTimeoutS must be at least 90`. The tests that run a round on a smaller budget get a seam of the test world's, not a config key; the plan names it.
- **One deadline after the budget.** Everything that runs after `min(the rounds' end, the budget's end)` — a `testKeep` diff, the diff, the changed list, the guards, the ignored list, the removal — shares `TEST_TAIL_S = 300` from that moment. Each step keeps its own bound and gets no more than what is left; 120 s of the 300 are the removal's, so the four git groups together get at most 180 s. A cut in any git group makes all four unavailable, as a failed git call does today (`:767`), in the same one line naming the step. A cut removal is one log line and the run stays (wave 3's item). `doctor` prints `gemini.testTimeoutS + 300`.

### B. What a refusal says

Words only: no refusal becomes a pass and no pass a refusal in this section.

| Case | Text today | Text after |
|---|---|---|
| the clone's messages (`core/clone.mjs:171`, `:202`, `:431`) | `repro clones its HEAD`, `repro clone of`, `repro run dir not removed` | the calling tool's name (`gemini_test`, `mistral_security_repro`) in place of `repro`, passed by the caller |
| `deps` through a linked parent, resolving **inside** the tree | `resolves outside the work tree` | `is reached through a link — name the directory itself` |
| the same, resolving outside | `resolves outside the work tree` | unchanged |
| the copy's path in a test tail | printed whole | cut by `cutCopyPath`, the function the model's message already goes through |

The link check's one text becomes one per kind. `findRunLink` returns the kind beside the link; a target is printed through `nameList`. Round 1's text ends `— HEAD, the patch or a dependency copy holds it; agy is not run`, a later round's `— agy is not run again`, as today.

| Kind (`units/gemini/test-run.mjs:1208`) | Text after |
|---|---|
| a landing in the run, outside the copy | `a link in the copy leads into the run's directory outside the copy: <link>` (today's) |
| a landing that is an ancestor of the run directory | `a link in the copy leads to a directory that holds the run's directory: <link>` |
| a landing in `/.vol` | `a link in the copy leads into /.vol, which reaches any file by its id: <link>` |
| a landing that cannot be placed, or a stat that fails on the way | `a link in the copy leads where the check cannot follow (its target or a parent of it cannot be read): <link> — remove the link` |

### C. A toolchain under a denied place

The profiles deny reading the places `readDenied` lists (`core/seatbelt.mjs:140`): the temp read root, `/private/tmp`, `/private/var/tmp`, `/Volumes`, `/Users/Shared`. Denied stays denied; the tools say so before a turn is spent.

- **`gemini_test`, the program.** `toolchainReach` refuses a test program, interpreter or venv binary whose resolved path lies under one of those places, in the sentence the shared places already get (`the test command needs <path>, which lives <where> — the test profile does not read it; install the toolchain elsewhere`). **Two exemptions, both passes today:** a path inside this run's copy (a runner named through `deps`, the profile re-allows the copy after the deny); a path the base `NODE` regex re-allows (the server's own node prefix).
- **`gemini_test`, the `PATH`.** `testPath` drops an inherited entry whose spelling or real path is under a denied place, as it drops one under the home; the program is resolved with the same filtered `PATH`. Neither left nor refused.
- **`mistral_security_repro`.** `assertNodeReach` refuses the adapter's node when its prefix lies under `<temp root>/omelette-` — the one place the profile denies after the `NODE` allow — on the ground that the prefix cannot be read. A node elsewhere under the temp root runs whole today and is not refused.

### D. Mistral's wrapper

- **The helpers' environment.** `profileCheck`, `fixModes` and `clearRun` get `{ PATH: '/usr/bin:/bin', ...extraEnv }` — the run's variables the wrapper reads (`HOME`, `OMELETTE_REPRO_*`) and nothing of the server's, as `gemini_test`'s helpers do (`units/gemini/test.mjs:491`). `MISTRAL_API_KEY` then reaches no child of the unit: Vibe's environment has been scrubbed of it all along (`core/spawn.mjs:150`).
- **A wrapper that cannot be steered.** The rendered `shell.sh` of both profiles opens `#!/bin/bash -p`: no `BASH_ENV`, no `SHELLOPTS`, no functions from the environment. No list of names.
- **The profile first.** `ensureHome` writes `repro.sb` before `shell.sh`. For one writer an old wrapper with a new profile fails closed; two servers of different versions on one home stay covered by the profile check's refusal, not by this order.

### E. The start print after a sweep

When a `ledger-*.md` directly in `.omelette/archive/` has a last handoff later than **the handoff the print shows**, the print adds one line: `newer handoff: .omelette/archive/<ledger> (<the heading's date, time and title>)`.

- **Later:** by the heading's date, then its `HH:MM`. A heading without a time counts as 00:00 on the shown side and 23:59 on the archived side; a tie shows the line.
- **No handoff shown** (no open ledger has one): the line prints on its own, for the latest archived handoff.
- **Cost:** the line is counted inside the reserved first slot, so a full print cannot drop it. The title goes through the print's `clean()` and is capped at 120 characters.
- **Reach:** the newest twenty archive ledgers by modification time, each under the size limit the open ledgers have, `archive/` checked by `lstat` as the ledger directory is. The reading lives in `core/ledger.mjs`; a guard beside an older core (no such function) prints nothing more than today.
- The line appears at every start until an open ledger has a later handoff.

## What was probed

| Claim | How | By |
|---|---|---|
| `SHELLOPTS=xtrace`, `BASH_ENV` and `BASH_FUNC_exec%%` each change what a `#!/bin/bash` wrapper of `renderWrapper`'s shape prints first or runs; with `-p` all three print `sandbox-exec: …` first | run, bash 3.2.57 | the advisor, repeated by the session |
| A node under `<temp root>/omelette-x/` runs a script and cannot read its prefix; a node elsewhere under the temp root runs whole under `repro.sb` | run | the advisor |
| A `PATH` entry under a denied directory: a same-named file shadows (exit 126), a symlinked spelling gives `EPERM`, a plain directory without the name is skipped | run | the advisor |
| Why the start print showed the older handoff | read (`hooks/omelette-guard.mjs:3934`, `:3765`; `core/ledger.mjs:1007`) | the advisor, pointers opened by the session |
| `extraEnv` carries every variable the wrapper reads | read (`units/mistral/adapter.mjs:672`, `units/mistral/home.mjs:207`) | the session |

**Left to the plan's first task, by a run:** each bound of `gemini_test`'s tail on this repository against the 180 s and 120 s shares; `Vibe`'s spawn of the `-p` wrapper under the real profile (one `mistral_security_repro` on a worktree server under a scratch `OMELETTE_HOME`).

## Tests and acceptance

- A test per behaviour change (A, C, D, E) and per new text in B, by the test rule: a test stays where it pins a spec line or kills a mutant. The tests that pin today's texts and the 1080 are updated in the task that changes them (`test/doctor-timeouts.test.mjs` among eight files).
- Named by the advisor as untested classes, each owed a test: a round with 61 to 89 s left spawns nothing; a `deps` program inside the copy is not refused; a `PATH` entry that shadows; the wrapper run with each of the three variables; three fixtures for E (same day with and without times, an open ledger without a handoff, an empty root with an archive).
- D touches what a child of the unit inherits: `mistral_security_review` on the branch (a clean copy); the whole-branch reviews are Grok, an Opus review and Gemini 4 Neon (High) in Codex's place.
- Bucket: no task is `hard` — the plan prints the rules found here.
- Live gate, on a worktree server under a scratch `OMELETTE_HOME`: a `gemini_test` call with 70 s left before round 2 ends without the round; the `.venv/bin/pytest` call of `docs/MEASUREMENTS.md:836` still runs; `mistral_security_repro` with `BASH_ENV` set in the server's environment and a profile that cannot load is refused; `doctor` prints the new sum.

## The session's calls

1. **The split** — A to E here, the sweep to wave 3, Vibe's log to the operator; cost if wrong: a crashed run's directory stays in the temp directory one release longer.
2. **90 s is the least a round needs** — the kill grace plus thirty seconds, above the longest measured DONE round (21 s of agy); cost if wrong: a round that would have finished in under 30 s of agy is not run, and a `testTimeoutS` below 90 that worked for a trivial test is refused.
3. **300 s after the budget, 120 of them the removal's** — cost if wrong: a slow diff on a very large tree comes back unavailable where the summed bounds would have let it finish.
4. **Refused, not re-allowed**, with the copy and the server's node exempt, and `PATH` entries dropped — cost if wrong: a project whose runner lives in `/private/tmp` must move it.
5. **`-p` and a minimal environment, not core's builder** — nothing in core changes and nothing can drift; cost if wrong: a helper that needed a variable of the server's fails, and the profile check says so on the first call.
6. **A one-line pointer, not the block** — cost if wrong: a model that does not open the pointer starts from the older handoff, as today.
