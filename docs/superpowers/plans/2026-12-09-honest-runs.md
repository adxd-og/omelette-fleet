# Plan: honest runs — the test tools spend no call for nothing and say what happened (1.14.6)

**Goal.** `gemini_test` never starts a round it cannot finish and its worst case is a bound the code keeps (A); every refusal and cut names its real cause (B); a toolchain or `PATH` entry under a place the profile denies is refused or left off before a turn is spent (C); `mistral_security_repro`'s wrapper gets nothing of the server's environment and cannot be steered by it (D); a session started after a release is pointed at the release's last handoff (E).

**Architecture.** A, B and C live in `units/gemini/test.mjs` (the tool), `units/gemini/test-run.mjs` (the run, the link walk, the reach, the `PATH`), `core/clone.mjs` (the clone's messages, a deadline for the diff's git calls), `core/seatbelt.mjs` (`assertNodeReach`) and `bin/omelette-fleet.mjs` (`TEST_TAIL_S`). D lives in `units/mistral/adapter.mjs`, `units/mistral/home.mjs` and `units/mistral/repro.mjs`. E is one reading in `core/ledger.mjs` and one line in the guard template `hooks/omelette-guard.mjs` (rendered, not hand-written: the session re-renders this checkout's copy after the release, not committed).

**Tech stack.** Node >= 20, zero runtime dependencies, `node:test` through `npm test` / `npm run test:file`; macOS Seatbelt (`sandbox-exec`) and bash 3.2.57 for the kernel and wrapper rows.

**Spec:** `docs/superpowers/specs/2026-12-09-honest-runs-design.md` (whole; approved 2026-12-09). Sections A–E are this plan; «Left this release» is not planned. BASE `bd162f9` on `feat/honest-runs` (code equals main `44caae1`).

**Read for this plan, at BASE:** the spec, whole; the advisor's report on the first draft (`.omelette/reports/honest-runs-advisor.md` of the live checkout, read only), whole; `docs/superpowers/plans/2026-12-05-gate-tells.md` (shape: header, tasks 1–2, 6–8, open questions, self-review); `units/gemini/test.mjs` 1–792 (whole); `units/gemini/test-run.mjs` 1–1412 (whole); `units/gemini/agy.mjs` (whole); `units/gemini/adapter.mjs` 600–625, 833–877; `core/clone.mjs` 1–546 (whole); `core/seatbelt.mjs` (whole); `units/mistral/adapter.mjs` 1–130, 540–887; `units/mistral/home.mjs` (whole); `units/mistral/repro.sb` (whole); `units/mistral/repro.mjs` (whole); `bin/omelette-fleet.mjs` 855–880, 1060–1169; `hooks/omelette-guard.mjs` 3230–3470, 3560–3963; `core/ledger.mjs` 1–170, 370–480, 665–775, 885–1089; `core/unit.mjs` 40–70, 600–650; `core/log.mjs` 34–50; `core/rules.mjs` 530–542; `mods/omelette-fleet/hooks/register.tsx` 730–752. Tests: `test/gemini-test.test.mjs` 1–40, 270–420, 560–630, 676–915, 1020–1287; `test/tester-neon-t11-12.test.mjs` 28–155, 179, 229–231, 360–395, 500–545, 700–730, 835–900; `test/tester-neon-fixround.test.mjs` 1–130, 180–275, 405–640; `test/gemini-test-run.test.mjs` 1–110, 200–262, 630–750, 775–790, 815–825, 895–1060; `test/gemini-test-kernel.test.mjs` 10–35, 240–375; `test/tester-neon-t7-8.test.mjs` 1–35, 230–250, 340–380, 420–435, 550–580, 700–810; `test/clone.test.mjs` 1–60, 190–200; `test/tester-neon-t4.test.mjs` 1–50, 190–215, 325–370; `test/mistral-repro.test.mjs` 1–225, 1180–1210, 1400–1416; `test/mistral-repro-tester.test.mjs` 405–460; `test/mistral-repro-tester2.test.mjs` 1–20, 285–312; `test/review-fix-tester.test.mjs` 1–20, 215–240; `test/mistral-home.test.mjs` 1–30, 255–345, 370–374; `test/mistral-home-tester.test.mjs` 1–130; `test/doctor-timeouts.test.mjs` 316–420; `test/seatbelt-read.test.mjs` 80–115; `test/tester-repro-read-fix.test.mjs` 25–70; `test/hooks-print-1.7.3.test.mjs` 1–139; `test/hooks-handoff-1.8.0.test.mjs` 70–110; `test/keep-clean-lane.test.mjs` 1–30, 240–277; `test/keep-clean-lane-tester.test.mjs` 1–135; `test/fixtures/ledger-1.7.3.mjs` 1–76; `test/tmp-preload.mjs` 1–40. Docs: `docs/CONFIG.md` 286–300, 480–533, 755–781; `docs/SECURITY.md` 154, 265–290, 318–340, 431; `docs/ORCHESTRATION.md` 238; `docs/MEASUREMENTS.md` 825–842; `CHANGELOG.md` 1–30; `package.json`; `.gitignore`.

No scout map. Grepped across `test/`, `units/`, `core/`, `bin/` and `docs/` for every text and number this release changes (`1080`, `2580`, `repro clones its HEAD`, `repro clone of`, `repro run dir not removed`, `resolves outside the work tree`, `a link out of the copy into the run`, `findRunLink(`, `made readable in 30 s`, `did not finish in 60 s`, `testTimeoutS`, `toolchainReach(`, `testPath(`, `assertNodeReach(`, `#!/bin/bash`, `prepareClone(`, `Handoff (20`): every hit is named in the task that changes it.

**Bucket.** No task is `hard`: every task below prints its code, its tests and its expected numbers, so each goes to `omelette-coder-medium`; the probes are the session's, the docs a cheaper model's.

| Task | What | Spec | Files | Coder |
|---|---|---|---|---|
| [1](#task-1--the-two-measurements-the-session-runs-them) | The two measurements left to the plan | What was probed | probes in `.omelette/reports/` (gitignored) | the session |
| [2](#task-2--a-round-needs-its-grace-and-thirty-seconds) | A round needs 90 s; a budget below 90 is refused | A 1–2 | `test.mjs`, two test files | medium — code, tests, numbers printed |
| [3](#task-3--the-clones-messages-name-the-calling-tool) | The clone's messages name the calling tool | B row 1 | `core/clone.mjs`, `test-run.mjs`, `test.mjs`, `repro.mjs`, seven test files | medium — exact diff and texts printed |
| [4](#task-4--the-diffs-git-calls-take-a-deadline) | The diff's git calls take a deadline | A 3 (plumbing) | `core/clone.mjs`, `test-run.mjs`, new test file | medium — exact diff printed |
| [5](#task-5--one-deadline-after-the-budget) | One deadline after the budget: 180 s for the diff, 120 for the removal | A 3 | `test.mjs`, three test files | medium — exact diff, tests, skews printed |
| [6](#task-6--doctor-prints-the-new-sum) | `doctor` prints `testTimeoutS + 300` | A 3 | `bin/omelette-fleet.mjs`, two test files | medium — two strings and five lines |
| [7](#task-7--the-link-check-names-the-kind-it-found) | The link check's one text becomes one per kind | B table 2 | `test-run.mjs`, `test.mjs`, three test files | medium — every assertion's new value printed |
| [8](#task-8--a-dependency-reached-through-a-link-inside-the-tree) | `deps` through a linked parent inside the tree | B row 2 | `test-run.mjs`, one test file | medium — three lines |
| [9](#task-9--the-copys-path-cut-from-a-test-tail) | The copy's path cut from a test tail | B row 4 | `test.mjs`, one test file | medium — two lines |
| [10](#task-10--a-toolchain-under-a-denied-place-is-refused) | A program, interpreter or venv binary under a denied place is refused | C 1 | `test-run.mjs`, `test.mjs`, new test file, two test files | medium — code and rows printed |
| [11](#task-11--a-path-entry-under-a-denied-place-is-left-off) | A `PATH` entry under a denied place is left off, the program looked up without it | C 2 | `test-run.mjs`, `test.mjs`, new test file, four test files | medium — code and rows printed |
| [12](#task-12--a-node-under-temp-rootomelette--is-refused) | A node under `<temp root>/omelette-` is refused | C 3 | `core/seatbelt.mjs`, one test file | medium — six lines |
| [13](#task-13--the-wrappers-helpers-get-path-and-the-runs-variables-only) | The wrapper's helpers get `PATH` and the run's variables only | D 1 | `units/mistral/adapter.mjs`, `repro.mjs`, one test file | medium — one line and a row |
| [14](#task-14--the-wrapper-opens-binbash--p) | The wrapper opens `#!/bin/bash -p` | D 2 | `units/mistral/home.mjs`, one test file | medium — one word and a row |
| [15](#task-15--the-profile-before-the-wrapper) | `repro.sb` written before `shell.sh` | D 3 | `units/mistral/home.mjs`, one test file | medium — four lines and a row |
| [16](#task-16--the-reading-of-the-newest-archived-handoff) | The reading of the newest archived handoff | E | `core/ledger.mjs`, new test file | medium — code and rows printed |
| [17](#task-17--the-start-print-points-at-it) | The start print's `newer handoff:` line | E | `hooks/omelette-guard.mjs`, new test file | medium — code and rows printed |
| [18](#task-18--the-docs) | CONFIG and SECURITY | all | docs | a cheaper model, after 2–17 |
| [19](#task-19--changelog-and-version) | CHANGELOG and 1.14.6 | — | `CHANGELOG.md`, `package.json`, `plugin.json` | the docs dispatch (entry); the session (bump) |

**Order and dispatch.** Tasks 2–12 touch `units/gemini/test.mjs`, `test-run.mjs`, `core/clone.mjs` and the gemini test files: they run in order, one after another. Tasks 13–15 (D) and 16–17 (E) touch nothing of A–C and may be dispatched beside them, each group in its own order. Line numbers are BASE's; from the second task that edits a file on, an edit finds its place by the old text quoted beside the number. Each task is one commit, by the session after review; a coder never commits — every task's last step is «report the diff». The commit commands end in `-m "$TRAILERS"`: the committing session's own attribution lines.

**Run rules for every coder and tester brief.** One test file: `npm run test:file -- test/<name>.test.mjs` (several may follow `--`), never a bare `node --test` (it leaves its scratch in the OS temp directory). The full suite (`npm test`) is the session's alone. A probe a coder runs: no shell loop of any kind, every child process under a timeout of 5 s at most.

## Global constraints

The spec's values, verbatim:

- «`MIN_ROUND_MS = HARD_KILL_GRACE_MS + 30 000` (90 s). A round — the first included — is not started with less of the budget left; the call ends as `the call's budget (gemini.testTimeoutS) was spent`, as today. The check stands in both places of the loop (`:646`, before the `chmod -R` and the link walk, and `:659`).»
- «A budget below the floor is refused before the clone, in the words Mistral's has (`units/mistral/adapter.mjs:867`): `gemini.testTimeoutS must be at least 90`. The tests that run a round on a smaller budget get a seam of the test world's, not a config key; the plan names it.»
- «Everything that runs after `min(the rounds' end, the budget's end)` — a `testKeep` diff, the diff, the changed list, the guards, the ignored list, the removal — shares `TEST_TAIL_S = 300` from that moment. Each step keeps its own bound and gets no more than what is left; 120 s of the 300 are the removal's, so the four git groups together get at most 180 s. A cut in any git group makes all four unavailable, as a failed git call does today (`:767`), in the same one line naming the step. A cut removal is one log line and the run stays (wave 3's item). `doctor` prints `gemini.testTimeoutS + 300`.»
- B, «Words only: no refusal becomes a pass and no pass a refusal in this section.» Every new text, character for character:
  - the clone's messages (`core/clone.mjs:171`, `:202`, `:431`): `repro clones its HEAD`, `repro clone of`, `repro run dir not removed` → «the calling tool's name (`gemini_test`, `mistral_security_repro`) in place of `repro`, passed by the caller»;
  - `deps` through a linked parent, resolving inside the tree: `is reached through a link — name the directory itself`; resolving outside: `resolves outside the work tree` (unchanged);
  - the copy's path in a test tail: «cut by `cutCopyPath`, the function the model's message already goes through»;
  - «`findRunLink` returns the kind beside the link; a target is printed through `nameList`. Round 1's text ends `— HEAD, the patch or a dependency copy holds it; agy is not run`, a later round's `— agy is not run again`, as today.» The kinds: `a link in the copy leads into the run's directory outside the copy: <link>`; `a link in the copy leads to a directory that holds the run's directory: <link>`; `a link in the copy leads into /.vol, which reaches any file by its id: <link>`; `a link in the copy leads where the check cannot follow (its target or a parent of it cannot be read): <link> — remove the link`.
- C: «`toolchainReach` refuses a test program, interpreter or venv binary whose resolved path lies under one of those places, in the sentence the shared places already get (`the test command needs <path>, which lives <where> — the test profile does not read it; install the toolchain elsewhere`). Two exemptions, both passes today: a path inside this run's copy […]; a path the base `NODE` regex re-allows (the server's own node prefix).» «`testPath` drops an inherited entry whose spelling or real path is under a denied place, as it drops one under the home; the program is resolved with the same filtered `PATH`. Neither left nor refused.» «`assertNodeReach` refuses the adapter's node when its prefix lies under `<temp root>/omelette-` […] on the ground that the prefix cannot be read. A node elsewhere under the temp root runs whole today and is not refused.»
- D: «`profileCheck`, `fixModes` and `clearRun` get `{ PATH: '/usr/bin:/bin', ...extraEnv }`»; «The rendered `shell.sh` of both profiles opens `#!/bin/bash -p` […] No list of names.»; «`ensureHome` writes `repro.sb` before `shell.sh`.»
- E: «`newer handoff: .omelette/archive/<ledger> (<the heading's date, time and title>)`»; «Later: by the heading's date, then its `HH:MM`. A heading without a time counts as 00:00 on the shown side and 23:59 on the archived side; a tie shows the line.»; «No handoff shown (no open ledger has one): the line prints on its own, for the latest archived handoff.»; «the line is counted inside the reserved first slot […]. The title goes through the print's `clean()` and is capped at 120 characters.»; «the newest twenty archive ledgers by modification time, each under the size limit the open ledgers have, `archive/` checked by `lstat` as the ledger directory is. The reading lives in `core/ledger.mjs`; a guard beside an older core (no such function) prints nothing more than today.»
- «A failure would be: a refusal for a toolchain that works today; a round that starts and cannot finish; a key any child of the unit can still read.»

The session's, binding on every task: no new tool, option, config key or surface; the env allowlist and the billing scrub stay as they are; never a `--dangerously-*` flag; no test reads a source file or a doc; no absolute home path and no personal data in a committed file.

## Review focus

Input classes no task's tests cover, each with the task that should answer for it:

- **The second floor check (`:659`), after the chmod and the link walk.** Only the first (`:646`) is reached by a test (round 1 with 90 s, round 2 with about 75 s left): nothing can make time pass between the two inside a test. A mutant that drops the `:659` check survives. → Task 2.
- **A git call killed by its own spawn timeout set to the share's remainder** (as opposed to one not started because the deadline had passed). The rows skew the clock past the share before a step; the `Math.min(60 s, left)` itself is printed code, not a row. → Tasks 4, 5.
- **A middle round's kept diff that ends before the budget's end** is not counted in the 300 s: the tail starts at the loop's exit or the budget's end, whichever is first, so `testTimeoutS + 300` still holds by construction. → Task 5.
- **Setup longer than the budget** (the clone's 300 s, `cp -c` 120 s per dependency): the tail starts at the budget's end and has already run while setup ran; a sandboxed run reached that late may have its diff cut. A run where nothing sandboxed ran goes through `discardRun`, unbounded in time as today. → Task 5.
- **A `PATH` entry under a per-user temp area that is not the server's temp root** (a server started with another `TMPDIR`): `repro.sb` denies every per-user area by a static regex, `readDenied` lists only the server's, so such an entry is kept and can still shadow. → Task 11.
- **A program under the home where the home lies under a denied place** (only in tests): it is re-allowed by the reach, not refused. → Task 10.
- **`fixModes` and `clearRun`'s environment** is the same `childEnv` the check gets; only the check's is observed by a row. → Task 13.
- **Vibe's own spawn of the `-p` wrapper** is probed by a replica (Task 1, P2), not by Vibe; the live call is at the live gate. → Task 1, Task 14.
- **Two servers of different versions on one Vibe home**: the profile-first order covers one writer; the profile check's refusal covers two (spec D 3). → Task 15.
- **A later handoff in a ledger shown below the reserved one** (an untracked ledger, an other open one): the line compares with the reserved one only. → Task 17.
- **`HH:MMZ` on one side and a local time on the other**: compared as written. **An archived ledger over 1 MiB whose last handoff lies above its last MiB**: not seen. → Task 16.
- **The kernel rows in a sandboxed shell** (`sandbox-exec` cannot nest): Task 14's row is gated like its neighbours and skips there. → Task 14.

## Rulings this plan makes

Each resolves a sentence of the spec that admits two readings; the session may overturn any.

1. **The seam.** Both test worlds already hand `gemini_test` a `ctx` of their own (`test/gemini-test.test.mjs:381` · `run: (a, ctx) => t.run(a, {`; `test/tester-neon-t11-12.test.mjs:134`), and the runtime never sets `ctx.spawnSync`, which the worlds use as a seam (`units/gemini/test.mjs:629`). The floor gets the same kind of seam: **`ctx.minRoundMs`**, read as `ctx.minRoundMs ?? MIN_ROUND_MS` for both the refusal and the two loop checks. Only two rows use it (`gemini-test:807`, `t11-12:387`): each holds a round until a 2–3 s budget runs out. Three more rows move to a budget of 90 or more instead (`gemini-test:825` → 100, `:879` → 120, `t11-12:381` → 90).
2. **The refusal's words.** Mistral's shape is `Error: <key> must be above 15 — <why> (configured: <n>)`; this one reads `Error: gemini.testTimeoutS must be at least 90 — a round needs agy's kill grace and 30 s more (configured: <n>)`.
3. **Where the tail starts.** `tailFrom = Math.min(Date.now() at the loop's exit, deadline)`; the diff's chmod and four git steps get `tailFrom + 180 s`, the removal `tailFrom + 300 s`; a kept round's diff inside the loop gets `deadline + 180 s` at most, so one that runs past the budget shares the diff's 180 s. The doctor's sum holds by construction.
4. **The cut texts A needs and B's table does not give.** Today's `the copy could not be made readable in 30 s` and `git did not finish in 60 s …` turn false under a shared deadline (advisor 8(b)). New: `the copy could not be made readable for the diff in the time it had (30 s, inside the 180 s of the whole diff once the rounds end)` and `git did not finish <step> in the time it had (60 s a call, 180 s for the whole diff once the rounds end) — set gemini.testKeep=true and call again to read the run, or ask for fewer and smaller files`, the step one of `taking the diff`, `listing the changed files`, `listing the ignore and attributes files`, `listing the ignored files`.
5. **`tool` in core.** `prepareClone` requires `tool` (refused before anything is made, as a bad `dirs` is); `removeRun`'s is optional and its absence drops the word (`run dir not removed: …`) — it never throws and its callers without a log name nothing. Mistral's `repro.mjs` wraps `removeRun` under its tool's name, as it wraps `prepareClone`.
6. **A later round's link text.** «The link check's one text becomes one per kind», each followed by the round's ending: a later round's text for a link into the run is `a link in the copy leads into the run's directory outside the copy: <link> — agy is not run again`, where today's head was `a link out of the copy into the run's directory was found`. Five assertions change with it (Task 7).
7. **The kinds.** `findRunLink` returns `kind` ∈ `run`, `ancestor`, `vol`, `unplaced`, checked in today's order: a landing it cannot place or a `..` chain that cannot be read → `unplaced`; a chain whose root is `/.vol` → `vol`; a chain through the run dir and not the copy → `run`; no tail and an ancestor of the run dir → `ancestor`.
8. **«The same filtered `PATH`» for the lookup** drops the denied places only, not the home: a bare name found under the home (nvm's `npm`) is the case the reach exists for. `pathWithoutDenied` is the one filter; `testPath` applies it beside its home filter.
9. **«The handoff the print shows»** is the one it reserves: the newest open ledger's last handoff. With none (no open ledger has one, or there is no sweep), the line stands alone.
10. **A shown heading with no date** gives no line: nothing to compare. Why it matters: `test/keep-clean-lane-tester.test.mjs:107` pins the print after a lane cut equal to the print before it, and two of its cases leave an undated last heading beside an archived dated one. **An archived last heading with no date** never counts.
11. **The title's cap**: after `clean()`, at most 120 characters, a longer one cut to 119 and `…`.
12. **«Each under the size limit the open ledgers have»**: read at most the last 1 MiB, as the print reads an open ledger (`hooks/omelette-guard.mjs:3639` · `const LEDGER_READ_MAX = 1024 * 1024;`), opening on a whole line.
13. **The guard and core share the comparison**: `core/ledger.mjs` takes the shown heading's text and answers the archived handoff or null; the guard only renders the line.

## Open questions

1. **P2, the live Vibe call.** The spec leaves «`Vibe`'s spawn of the `-p` wrapper under the real profile (one `mistral_security_repro` on a worktree server under a scratch `OMELETTE_HOME`)» to Task 1. A live call cannot meet the probe rule (every child under 5 s), and the `-p` wrapper does not exist before Task 14. Task 1 runs a replica of the two ways Vibe calls the wrapper (each child under 5 s); the live call moves to the live gate below. The session decides whether that is enough before Task 14 is dispatched.
2. **`gemini.testTimeoutS = 90` is accepted and starts no round**: setup (the clone, the copy, the profile check) always takes some of it, so 90 is never left at round 1 (`test/tester-neon-t11-12.test.mjs:380` pins exactly that after Task 2). The spec's floor, read literally; a floor of 90 plus setup would need a number nobody measured.

## Task 1 — the two measurements (the session runs them)

Not a coder's task. Run in the worktree root, before Task 2. Each probe file goes under `.omelette/reports/` (gitignored; `mkdir -p .omelette/reports` first); no shell loop; every child each probe starts has a 5 s timeout.

**P1 — each bound of the tail on this repository.** Save as `.omelette/reports/honest-runs-probe-tail.mjs`:

```js
// honest-runs Task 1, P1: what each step of gemini_test's tail takes on this repository. Every child gets a 5 s timeout;
// a step that reaches it prints `>= 5000 ms (cut)`. Run from the worktree root.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const { CLONE_CONFIG, cloneGitEnv, isolatedGitEnv } = await import(pathToFileURL(join(ROOT, 'core', 'clone.mjs')).href);
const LIMIT = 5_000;
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'honest-runs-probe-')));
const clone = join(dir, 'clone');
const gitDir = join(dir, 'out', 'git');
const rows = [];
const step = (name, file, args, opts = {}) => {
  const t0 = Date.now();
  const r = spawnSync(file, args, { timeout: LIMIT, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...opts });
  const ms = Date.now() - t0;
  const cut = !!r.error && r.error.code === 'ETIMEDOUT';
  rows.push(`${name.padEnd(40)} ${cut ? `>= ${LIMIT} ms (cut)` : `${ms} ms, exit ${r.status}`}`);
  return r;
};
try {
  step('clone (setup, not in the tail)', 'git', [...CLONE_CONFIG, 'clone', '--no-hardlinks', '--depth', '1', '--quiet', `file://${ROOT}`, clone], { env: cloneGitEnv() });
  mkdirSync(join(clone, 'test'), { recursive: true });
  writeFileSync(join(clone, 'test', 'probe.test.mjs'), 'import test from "node:test";\ntest("probe", () => {});\n');
  cpSync(join(clone, '.git'), gitDir, { recursive: true });
  const env = { ...isolatedGitEnv(), GIT_INDEX_FILE: join(dir, 'out', 'diff.index') };
  cpSync(join(gitDir, 'index'), env.GIT_INDEX_FILE);
  const base = ['--git-dir', gitDir, '--work-tree', clone, '-c', 'core.fsmonitor=false', '-c', 'diff.ignoreSubmodules=all'];
  const g = (name, args, input) => step(name, 'git', [...base, ...args], { cwd: clone, env, ...(input === undefined ? {} : { input }) });
  step('chmod -R u+rwX (before the diff)', '/bin/chmod', ['-R', 'u+rwX', clone]);
  const others = g('ls-files --others (diff, changed)', ['ls-files', '--others', '--exclude-standard', '-z']).stdout.toString().split('\0').filter(Boolean);
  if (others.length) g('add --intent-to-add (diff, changed)', ['add', '--intent-to-add', '--pathspec-from-file=-', '--pathspec-file-nul'], others.join('\0'));
  g('diff (diff)', ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=all']);
  g('diff --name-only (changed)', ['--literal-pathspecs', 'diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all']);
  g('ls-files --others (guards)', ['ls-files', '--others', '-z']);
  g('check-ignore (guards)', ['check-ignore', '-v', '-z', '--stdin'], './test\0');
  g('ls-files --ignored (ignored)', ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z']);
  step('chmod -R u+rwX (the removal)', '/bin/chmod', ['-R', 'u+rwX', clone]);
  step('rm -rf (the removal)', '/bin/rm', ['-rf', clone]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(rows.join('\n'));
```

Run: `node .omelette/reports/honest-runs-probe-tail.mjs`. It runs the chmod and the rm without profile B, so its numbers leave out what the profile adds. Expected: eleven rows, each well under a second. Against the shares: the chmod (30 s bound) and the git calls of the four groups — the diff three calls, the changed list three, the guards five, the ignored list one, each at most 60 s — inside 180 s; the removal's chmod and rm inside 120 s.

**What would change a task:** any row `>= 5000 ms (cut)` stops the plan before Task 5: the session measures that step with no cap as a live check and takes the number to the operator, because the 300 s and its 120 s are the operator's call 3. All rows under 5 s: Tasks 5 and 6 as written.

**P2 — the `-p` wrapper under the real profile, called the two ways Vibe calls it.** Save as `.omelette/reports/honest-runs-probe-wrapper.mjs`:

```js
// honest-runs Task 1, P2: the repro wrapper with `#!/bin/bash -p` under the real repro.sb, with a run's variables, called as
// Vibe calls it — the login-env probe, then `-c <command>` — and the plain wrapper once as a baseline. Every child gets a
// 5 s timeout. Run from the worktree root.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const load = (p) => import(pathToFileURL(join(ROOT, p)).href);
const { ensureHome } = await load('units/mistral/home.mjs');
const { nodeEnv, readEnv, regexLiteral } = await load('core/seatbelt.mjs');
const LIMIT = 5_000;
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'honest-runs-probe-')));
try {
  const fleet = join(dir, 'fleet');
  const { dir: vibeHome } = ensureHome({ home: fleet, profile: 'repro' });
  const plain = join(vibeHome, 'shell.sh');
  const wrapper = join(dir, 'shell-p.sh');
  writeFileSync(wrapper, readFileSync(plain, 'utf8').replace(/^#!\/bin\/bash\n/, '#!/bin/bash -p\n'));
  chmodSync(wrapper, 0o700);
  const runs = join(dir, 'runs');
  const run = join(runs, 'run-probe');
  for (const d of ['clone', 'tmp', 'out']) mkdirSync(join(run, d), { recursive: true });
  const home = realpathSync(process.env.HOME || homedir());
  const tmproot = realpathSync(tmpdir());
  const env = {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, OMELETTE_FLEET_HOME: fleet,
    OMELETTE_REPRO_CLONE: join(run, 'clone'), OMELETTE_REPRO_TMP: join(run, 'tmp'), OMELETTE_REPRO_OUT: join(run, 'out'),
    OMELETTE_REPRO_RUNS: runs, OMELETTE_REPRO_RUN: run, OMELETTE_REPRO_SRC: ROOT, OMELETTE_REPRO_TMPROOT: regexLiteral(tmproot),
    ...nodeEnv({ home }), ...readEnv({ tmproot, run }),
  };
  const call = (file, args) => spawnSync(file, args, { cwd: join(run, 'clone'), env, timeout: LIMIT });
  const show = (label, r) => console.log(`${label}: exit ${r.status}${r.error ? ` (${r.error.code})` : ''}, stdout ${JSON.stringify(String(r.stdout).trim().slice(0, 80))}, stderr ${JSON.stringify(String(r.stderr).split('\n')[0])}`);
  show('baseline, plain wrapper, -c exec /usr/bin/true', call(plain, ['-c', 'exec /usr/bin/true']));
  const marker = 'mistralai-vibe-login-env-probe01';
  const login = call(wrapper, ['-lc', `printf '%s' ${marker}; exec env -0`]);
  console.log(`-p, login-env probe: exit ${login.status}, opens with the marker: ${String(login.stdout).startsWith(marker)}`);
  show('-p, -c exec /usr/bin/true', call(wrapper, ['-c', 'exec /usr/bin/true']));
  show('-p, -c node --version', call(wrapper, ['-c', 'node --version']));
  show('-p, -c write and read in the clone', call(wrapper, ['-c', 'echo ok > "$OMELETTE_REPRO_CLONE/written" && cat "$OMELETTE_REPRO_CLONE/written"']));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
```

Run: `node .omelette/reports/honest-runs-probe-wrapper.mjs`. Expected: the baseline `exit 0`; the login-env probe `exit 0` and `opens with the marker: true`; the three `-c` rows `exit 0`, the second printing node's version, the third `ok`.

**What would change a task:** the baseline not `exit 0` means this shell is itself sandboxed (`sandbox-exec` cannot nest): run the probe from an unsandboxed shell, no task changes. The baseline `exit 0` and any `-p` row not as expected: Task 14 goes to the operator before it is dispatched. All as expected: Task 14 as written; the live call is at the live gate.

Ledger lines (the session): one `tried:` line per probe with its result, then `Ruling:` lines if a result changed a task.

## Task 2 — a round needs its grace and thirty seconds

Coder: `omelette-coder-medium` — the diff, the rows and the expected counts are printed.

**Consumes:** `HARD_KILL_GRACE_MS` (`units/gemini/agy.mjs:21`, 60 000); `BUDGET_SPENT` (`units/gemini/test.mjs:229`); `refuse` (`:560`); the test worlds `toolWorld` (`test/gemini-test.test.mjs:349`) and `world` (`test/tester-neon-t11-12.test.mjs:102`), `scripted`, `NO_DONE`, `headerOf`, `isAgy`, `runs`.
**Produces:** `export const MIN_ROUND_MS = HARD_KILL_GRACE_MS + 30_000;` in `units/gemini/test.mjs`; the seam `ctx.minRoundMs: number | undefined` (a test world's; the runtime never sets it); `toolWorld({ …, minRoundMs })` and `world({ …, minRoundMs })`; `withSkew(fn: (skew: { ms: number }) => Promise<T>): Promise<T>` at the end of `test/gemini-test.test.mjs` (used again by Task 5).

**Files:**
- Modify `units/gemini/test.mjs`: header 43–44; after 229; after 590; 646; 659.
- Modify `test/gemini-test.test.mjs`: 349 (signature), 384–386 (the run wrapper), 811, 825, 828, 879; append two rows and `withSkew` at the end.
- Modify `test/tester-neon-t11-12.test.mjs`: 102, 136–137, 380–381, 386–387.

- [ ] **Step 1: the existing rows.** In `test/gemini-test.test.mjs`, line 349, old:

```js
function toolWorld({ files = {}, ignored = [], untracked = {}, config = {}, stub = null, signal, spool = false, syncStub = null } = {}) {
```
new:
```js
function toolWorld({ files = {}, ignored = [], untracked = {}, config = {}, stub = null, signal, spool = false, syncStub = null, minRoundMs } = {}) {
```
Lines 385–386, old:
```js
        ...(syncStub ? { spawnSync: syncStub } : {}),
        ...(stub ? { spawn: async (o) => { spawns.push(o); return stub(o, spawns.length); } } : {}),
```
new:
```js
        ...(syncStub ? { spawnSync: syncStub } : {}),
        // The floor's seam (units/gemini/test.mjs, MIN_ROUND_MS): a row whose budget is a few seconds names 1 000 ms.
        ...(minRoundMs !== undefined ? { minRoundMs } : {}),
        ...(stub ? { spawn: async (o) => { spawns.push(o); return stub(o, spawns.length); } } : {}),
```
Line 811, old: `  const w = toolWorld({ config: { testTimeoutS: 3 }, stub: scripted({ agy: [NO_DONE], delayMs: (o) => o.hardKillMs - 500, seen }) });`
new: `  const w = toolWorld({ config: { testTimeoutS: 3 }, minRoundMs: 1_000, stub: scripted({ agy: [NO_DONE], delayMs: (o) => o.hardKillMs - 500, seen }) });`

Line 825, old: `  const w = toolWorld({ config: { testTimeoutS: 5 }, stub: scripted({ agy: [killed] }) });`
new: `  const w = toolWorld({ config: { testTimeoutS: 100 }, stub: scripted({ agy: [killed] }) });`

Line 828, old: `  assert.ok(r.text.endsWith('[gemini: hard-killed after 5s — treat the answer as partial; raise gemini.testTimeoutS in the fleet config]'), r.text.slice(-200));`
new: `  assert.ok(r.text.endsWith('[gemini: hard-killed after 100s — treat the answer as partial; raise gemini.testTimeoutS in the fleet config]'), r.text.slice(-200));`

Line 879, old: `  const w = toolWorld({ config: { testTimeoutS: 60, testRunTimeoutS: 300 }, stub: …` (the rest of the line unchanged) → `testTimeoutS: 120`.

In `test/tester-neon-t11-12.test.mjs`, line 102, old:
```js
function world({ files = {}, ignored = [], untracked = {}, config = {}, stub = null, signal, env = {} } = {}) {
```
new:
```js
function world({ files = {}, ignored = [], untracked = {}, config = {}, stub = null, signal, env = {}, minRoundMs } = {}) {
```
Lines 136–137, old:
```js
        ...(signal ? { signal } : {}),
        ...(stub ? { spawn: async (o) => { spawns.push(o); return stub(o, spawns.length); } } : {}),
```
new:
```js
        ...(signal ? { signal } : {}),
        ...(minRoundMs !== undefined ? { minRoundMs } : {}),
        ...(stub ? { spawn: async (o) => { spawns.push(o); return stub(o, spawns.length); } } : {}),
```
Lines 380–381, old:
```js
  // 1 s of budget is gone by the time the run is made: no round starts, and the answer says so
  const spent = world({ config: { testTimeoutS: 1 }, stub: noSpawn });
```
new:
```js
  // a budget of 90 s has less than 90 s left once the run is made: no round starts, and the answer says so
  const spent = world({ config: { testTimeoutS: 90 }, stub: noSpawn });
```
Lines 386–387, old:
```js
  // an agy round that outlives the whole budget: its test command is not run
  const late = world({ config: { testTimeoutS: 2 }, stub: scripted({ agy: [agyOk({ response: 'wrote a test' })], delayMs: 2_300 }) });
```
new:
```js
  // an agy round that outlives the whole budget: its test command is not run (a 2 s budget, through the test world's seam)
  const late = world({ config: { testTimeoutS: 2 }, minRoundMs: 1_000, stub: scripted({ agy: [agyOk({ response: 'wrote a test' })], delayMs: 2_300 }) });
```

- [ ] **Step 2: the new rows.** Append to `test/gemini-test.test.mjs`:

```js

// ─── honest-runs A (spec docs/superpowers/specs/2026-12-09-honest-runs-design.md) ───────────────────────────
// A round needs agy's kill grace and thirty seconds (MIN_ROUND_MS, 90 s); a budget below it is refused before the copy.

/** Runs `fn(skew)` with Date.now moved forward by `skew.ms`, which `fn` may raise as it goes; Date.now put back after. */
async function withSkew(fn) {
  const realNow = Date.now;
  const skew = { ms: 0 };
  Date.now = () => realNow() + skew.ms;
  try { return await fn(skew); } finally { Date.now = realNow; }
}

test('a gemini.testTimeoutS below 90 is refused before the copy is made, in the words Mistral\'s budget refusal has', STUB_ROW, async () => {
  const before = runs();
  const w = toolWorld({ config: { testTimeoutS: 89 }, stub: () => { throw new Error('no spawn may happen'); } });
  const r = await w.call();
  assert.equal(r.isError, true, r.text);
  assert.equal(r.text, 'Error: gemini.testTimeoutS must be at least 90 — a round needs agy\'s kill grace and 30 s more (configured: 89)');
  assert.equal(w.spawns.length, 0);
  assert.deepEqual(runs(), before, 'nothing was made');
});

test('a round with 61 to 89 s of the budget left is not started: a round 1 that leaves 75 s ends the call there, its test run done', STUB_ROW, async () => {
  await withSkew(async (skew) => {
    const w = toolWorld({ config: { testTimeoutS: 150 }, stub: scripted({ agy: [() => { skew.ms += 75_000; return NO_DONE; }] }) });
    const r = await w.call();
    assert.equal(r.isError, undefined, r.text);
    assert.equal(w.spawns.filter(isAgy).length, 1, 'no round 2');
    assert.equal(w.spawns.filter((o) => !isAgy(o)).length, 1, 'round 1\'s test command ran');
    assert.ok(headerOf(r.text).includes(' · 1 of at most 3 rounds · ended: the call\'s budget (gemini.testTimeoutS) was spent · '), headerOf(r.text));
  });
});
```

- [ ] **Step 3: run, expect failures.** `npm run test:file -- test/gemini-test.test.mjs test/tester-neon-t11-12.test.mjs` — `# fail 3`: the two new rows (today's code runs a 89 s call and starts round 2 with 74 s left) and `the budget: a window shorter than agy's own bound …` (today a 90 s budget starts round 1, whose spawn the stub refuses).

- [ ] **Step 4: implement.** `units/gemini/test.mjs` lines 43–44, old:
```
 * gemini.testTimeoutS: no round starts with less than a second left, and no
 * spawn's kill bound passes what is left. A round killed or cancelled marks
```
new:
```
 * gemini.testTimeoutS, at least MIN_ROUND_MS (a smaller one is refused before
 * the clone): no round, the first included, starts with less than MIN_ROUND_MS
 * left — agy's kill grace and thirty seconds of its own — and no spawn's kill
 * bound passes what is left (`ctx.minRoundMs`, a test world's seam the runtime
 * never sets, stands in for it). A round killed or cancelled marks
```
After line 229 (`const BUDGET_SPENT = …;`), insert:
```js

/** The least of the budget a round is started with: agy's kill grace and thirty seconds of its own (spec A). */
export const MIN_ROUND_MS = HARD_KILL_GRACE_MS + 30_000;
```
After line 590 (`if (args.deps !== undefined && !Array.isArray(args.deps)) return refuse(…);`), insert:
```js
  // A budget below one round's floor would clone, copy and check the profile only to spend nothing: refused first.
  const minRoundMs = ctx.minRoundMs ?? MIN_ROUND_MS;
  if (ctx.cfg.testTimeoutS * 1000 < minRoundMs) return refuse(`Error: gemini.testTimeoutS must be at least ${minRoundMs / 1000} — a round needs agy's kill grace and 30 s more (configured: ${ctx.cfg.testTimeoutS})`);
```
Line 646, old: `      if (deadline - Date.now() < 1000) { ended = BUDGET_SPENT; break; }` — new: `      if (deadline - Date.now() < minRoundMs) { ended = BUDGET_SPENT; break; }`
Line 659, old: `      if (left < 1000) { ended = BUDGET_SPENT; break; }` — new: `      if (left < minRoundMs) { ended = BUDGET_SPENT; break; }`

- [ ] **Step 5: run, expect green.** The same command: `# fail 0`; the file's test count is today's plus 2.
- [ ] **Step 6: report the diff.**

The session's commit: `git commit -m "fix: gemini_test starts no round with less than 90 s of its budget left, and refuses a budget below 90" -m "A round started with one second left, and agy's own time is what is left less its 60 s kill grace: the call it spent could not finish. 90 s is the grace and thirty seconds; a smaller budget would clone and copy only to spend nothing." -m "$TRAILERS"`

## Task 3 — the clone's messages name the calling tool

Coder: `omelette-coder-medium` — the diff and every changed assertion are printed.

**Consumes:** core's `prepareClone` (`core/clone.mjs:155`) and `removeRun` (`:423`); `prepareTestRun` (`units/gemini/test-run.mjs:138`); `removeSandboxedRun` (`units/gemini/test.mjs:510`); Mistral's `prepareClone` and the re-export of `removeRun` (`units/mistral/repro.mjs:52`, `:118`).
**Produces:** `prepareClone({ cwd, log, unit, tool, root, drop, dirs, setup })` with `tool: string` required; `removeRun(runDir, { log, fix, clear, dirs, tool })` with `tool?: string`; Mistral's `removeRun(runDir, opts = {})`, a wrapper passing `tool: 'mistral_security_repro'`.

**Files:**
- Modify `core/clone.mjs`: 155–161, 171, 202, 410–434 (doc and body).
- Modify `units/gemini/test-run.mjs:154`; `units/gemini/test.mjs:521`; `units/mistral/repro.mjs:52`, `:118–120`.
- Modify `test/clone.test.mjs:49`, `:197`; append one row. `test/tester-neon-t4.test.mjs:37`, `:45`, `:211`, `:338`, `:366`, `:368`. `test/mistral-repro-tester2.test.mjs:307`. `test/mistral-repro.test.mjs:1206`; append one row. `test/review-fix-tester.test.mjs:236`. `test/gemini-test-run.test.mjs`: append one row.

- [ ] **Step 1: the tests.** Changed lines, old → new:
  - `test/clone.test.mjs:49`: `const open = (cwd, extra = {}) => core.prepareClone({ cwd, unit: 'gemini', root: ROOT, ...extra });` → `const open = (cwd, extra = {}) => core.prepareClone({ cwd, unit: 'gemini', tool: 'gemini_test', root: ROOT, ...extra });`
  - `test/clone.test.mjs:197`: `const run = core.prepareClone({ cwd: src, unit: 'gemini', root: base });` → `const run = core.prepareClone({ cwd: src, unit: 'gemini', tool: 'gemini_test', root: base });`
  - `test/tester-neon-t4.test.mjs:37`: `prepareClone({ cwd, unit: 'gemini', root: runsRootAt(NAME, 'gemini'), ...extra })` → `prepareClone({ cwd, unit: 'gemini', tool: 'gemini_test', root: runsRootAt(NAME, 'gemini'), ...extra })`
  - `:45`: `prepareClone({ cwd: plain, unit: 'gemini', root })` → `prepareClone({ cwd: plain, unit: 'gemini', tool: 'gemini_test', root })`
  - `:211`: `assert.match(logs[0], /^repro run dir not removed: /);` → `assert.match(logs[0], /^run dir not removed: /);`
  - `:338`: `e.message.endsWith(' — repro clones its HEAD, so it needs one')` → `e.message.endsWith(' — mistral_security_repro clones its HEAD, so it needs one')`
  - `:366`: `prepareClone({ cwd: plain, unit: 'gemini', root: () => {` → `prepareClone({ cwd: plain, unit: 'gemini', tool: 'gemini_test', root: () => {`
  - `:368`: `prepareClone({ cwd: repo(), unit: 'gemini', root: () => {` → `prepareClone({ cwd: repo(), unit: 'gemini', tool: 'gemini_test', root: () => {`
  - `test/mistral-repro-tester2.test.mjs:307`: `` logs[0].startsWith(`repro run dir not removed: ${runDir} — `) `` → `` logs[0].startsWith(`mistral_security_repro run dir not removed: ${runDir} — `) ``
  - `test/mistral-repro.test.mjs:1206`: `assert.match(logs[0], /^repro run dir not removed: /);` → `assert.match(logs[0], /^mistral_security_repro run dir not removed: /);`
  - `test/review-fix-tester.test.mjs:236`: `` new RegExp(`^repro run dir not removed: ${regexLiteral(s.run.runDir)} — `) `` → `` new RegExp(`^mistral_security_repro run dir not removed: ${regexLiteral(s.run.runDir)} — `) ``

Append to `test/clone.test.mjs`:
```js

// honest-runs B: the clone's messages name the tool that called it, never «repro» under gemini_test.
test('prepareClone names the calling tool in its refusal and its log line and refuses a call that names none; removeRun names it when given', () => {
  const plain = join(BASE, `plain-${n++}`);
  mkdirSync(plain);
  assert.throws(() => core.prepareClone({ cwd: plain, unit: 'gemini', root: ROOT }), { message: 'prepareClone: tool must name the calling tool (gemini_test, mistral_security_repro)' });
  assert.throws(() => core.prepareClone({ cwd: plain, unit: 'gemini', tool: 'gemini_test', root: ROOT }),
    (e) => e.message.startsWith(`gemini: ${plain} is not a git work tree (`) && e.message.endsWith(' — gemini_test clones its HEAD, so it needs one'));
  const src = committed();
  const logs = [];
  const run = core.prepareClone({ cwd: src, unit: 'gemini', tool: 'gemini_test', root: ROOT, log: (l) => logs.push(l) });
  assert.ok(logs.some((l) => l.startsWith(`gemini_test clone of ${realpathSync(src)} at `)), logs.join('\n'));
  const removal = [];
  assert.equal(core.removeRun(run.runDir, { log: (l) => removal.push(l), clear: () => {}, tool: 'gemini_test' }), false, 'the clone is not empty');
  assert.ok(removal[0].startsWith(`gemini_test run dir not removed: ${run.runDir} — `), removal[0]);
  assert.equal(core.removeRun(run.runDir), true);
});
```
Append to `test/gemini-test-run.test.mjs`:
```js

// honest-runs B: gemini_test's clone is logged under its own name.
test('the clone gemini_test makes is logged under gemini_test\'s name, never repro\'s', MADE, () => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const logs = [];
  const run = prepareTestRun({ cwd: work, patch: patchOf(work), home: OPERATOR, log: (l) => logs.push(l) });
  try {
    assert.ok(logs.some((l) => l.startsWith(`gemini_test clone of ${realpathSync(work)} at `)), logs.join('\n'));
    assert.equal(logs.some((l) => /\brepro\b/.test(l)), false, logs.join('\n'));
  } finally { removeRun(run.runDir); }
});
```
Append to `test/mistral-repro.test.mjs`:
```js

// honest-runs B: the repro clone is logged under the tool's name.
test('the clone mistral_security_repro makes is logged under its own name', () => {
  const d = join(BASE, `named-${++n}`);
  gitRepo(d);
  const logs = [];
  const run = prepareClone({ cwd: d, log: (l) => logs.push(l) });
  try {
    assert.ok(logs.some((l) => l.startsWith(`mistral_security_repro clone of ${realpathSync(d)} at `)), logs.join('\n'));
  } finally { removeRun(run.runDir); }
});
```

- [ ] **Step 2: run, expect failures.** `npm run test:file -- test/clone.test.mjs test/tester-neon-t4.test.mjs test/mistral-repro-tester2.test.mjs test/mistral-repro.test.mjs test/review-fix-tester.test.mjs test/gemini-test-run.test.mjs` — failing: the three new rows; `removeRun: dirs names the directories taken once emptied …` and `the Mistral wrapper keeps Mistral's own prefix …` (t4); `removeRun never throws: …` (tester2, macOS); `removeRun with clear removes the clone only once empty …` (mistral-repro); `removeRun: a 000 directory and a deny-delete ACL file …` (review-fix-tester, where the kernel rows run).

- [ ] **Step 3: implement.** `core/clone.mjs`, the end of the doc above `prepareClone` (line 152–153), old:
```
 * Throws, before making anything, when `cwd` is not inside a git work tree (the
 * refusal opening with `<unit>:`); any later failure removes the run dir.
```
new:
```
 * Throws, before making anything, when `cwd` is not inside a git work tree (the
 * refusal opening with `<unit>:`); any later failure removes the run dir.
 * `tool` is the calling tool's name (`gemini_test`, `mistral_security_repro`),
 * which the refusal and the log line name; a call that names none is refused
 * before anything else.
```
Line 155, old: `export function prepareClone({ cwd, log = () => {}, unit, root, drop = [], dirs = ['tmp', 'out'], setup = null }) {`
new: `export function prepareClone({ cwd, log = () => {}, unit, tool, root, drop = [], dirs = ['tmp', 'out'], setup = null }) {`
After line 155 (before `if (!Array.isArray(dirs))`), insert:
```js
  if (typeof tool !== 'string' || !tool) throw new Error('prepareClone: tool must name the calling tool (gemini_test, mistral_security_repro)');
```
Line 171, old: ``    throw new Error(`${unit}: ${cwd} is not a git work tree (git rev-parse --is-inside-work-tree: ${inside}) — repro clones its HEAD, so it needs one`);``
new: ``    throw new Error(`${unit}: ${cwd} is not a git work tree (git rev-parse --is-inside-work-tree: ${inside}) — ${tool} clones its HEAD, so it needs one`);``
Line 202, old: ``    log(`repro clone of ${top} at ${head}${dirty ? …``  → new: ``    log(`${tool} clone of ${top} at ${head}${dirty ? …`` (the rest of the line unchanged).
Lines 420–423, old:
```
 * @param {string} runDir
 * @param {{log?: (line: string) => void, fix?: (() => void) | null, clear?: (() => void) | null, dirs?: string[]}} [opts]
 * @returns {boolean} true when the directory is gone
 */
export function removeRun(runDir, { log = () => {}, fix = null, clear = null, dirs = ['clone', 'tmp'] } = {}) {
```
new:
```
 * `tool`, the calling tool's name, opens that line; without one the line opens
 * `run dir not removed:`.
 * @param {string} runDir
 * @param {{log?: (line: string) => void, fix?: (() => void) | null, clear?: (() => void) | null, dirs?: string[], tool?: string}} [opts]
 * @returns {boolean} true when the directory is gone
 */
export function removeRun(runDir, { log = () => {}, fix = null, clear = null, dirs = ['clone', 'tmp'], tool = '' } = {}) {
```
Line 431, old: ``    log(`repro run dir not removed: ${runDir} — ${(e && e.message) || e}`);``
new: ``    log(`${tool ? `${tool} ` : ''}run dir not removed: ${runDir} — ${(e && e.message) || e}`);``

`units/gemini/test-run.mjs:154`, old: `  const run = prepareClone({ cwd: top, log, unit: 'gemini', root: testRunsRoot, drop: DROP, dirs: ['tmp', 'home', 'out'], setup });`
new: `  const run = prepareClone({ cwd: top, log, unit: 'gemini', tool: 'gemini_test', root: testRunsRoot, drop: DROP, dirs: ['tmp', 'home', 'out'], setup });`

`units/gemini/test.mjs:521`, old: `  return removeRun(run.runDir, { log, dirs: ['clone', 'tmp', 'home'], clear, fix: chmodAll });`
new: `  return removeRun(run.runDir, { log, dirs: ['clone', 'tmp', 'home'], clear, fix: chmodAll, tool: 'gemini_test' });`

`units/mistral/repro.mjs:52`, old: `export { DIFF_CAP, cloneDiff, removeRun } from '../../core/clone.mjs';`
new:
```js
export { DIFF_CAP, cloneDiff } from '../../core/clone.mjs';

/** core's removeRun under this tool's name: what it could not remove is one log line opening `mistral_security_repro run dir not removed:`. */
export const removeRun = (runDir, opts = {}) => shared.removeRun(runDir, { ...opts, tool: 'mistral_security_repro' });
```
Line 119, old: `  return shared.prepareClone({ cwd, log, unit: 'mistral', root: runsRoot, drop: ['.vibe'] });`
new: `  return shared.prepareClone({ cwd, log, unit: 'mistral', tool: 'mistral_security_repro', root: runsRoot, drop: ['.vibe'] });`

- [ ] **Step 4: run, expect green.** The same command: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: the clone's refusal, log line and removal line name the tool that made it" -m "Under gemini_test the shared clone said «repro clones its HEAD» and «repro run dir not removed». The caller now passes its tool's name; core refuses a clone that names none." -m "$TRAILERS"`

## Task 4 — the diff's git calls take a deadline

Coder: `omelette-coder-medium` — the diff and the rows are printed. After Task 3 (its rows call `prepareClone` with `tool`).

**Consumes:** `gitRun` (`core/clone.mjs:72`), `diffSetup` (`:362`), `markUntracked` (`:385`); `testDiff`, `testChangedPaths`, `testGuards`, `testIgnored` (`units/gemini/test-run.mjs:195–266`).
**Produces:** in `core/clone.mjs`, `cloneDiff(clone, gitDir, { keepKey, indexFile, exclude, deadline })`, `changedPaths(clone, gitDir, { indexFile, exclude, deadline })`, `untrackedPast(clone, gitDir, { indexFile, exclude, deadline })`, `ignoredPast(clone, gitDir, { indexFile, exclude, deadline })`, `ignoreRules(clone, gitDir, { indexFile, paths, deadline })`, `deadline?: number` (ms since the epoch): each git call gets `min(60 s, deadline − now)`, and one that would start at or past it throws an `Error` with `code: 'ETIMEDOUT'` and starts no git. In `test-run.mjs`, `testDiff(run, { deadline } = {})`, `testChangedPaths(run, { deadline } = {})`, `testGuards(run, { deadline } = {})`, `testIgnored(run, { deadline } = {})`. No caller passes a deadline yet (Task 5 does).

**Files:** modify `core/clone.mjs` 230–392; `units/gemini/test-run.mjs` 186–266; create `test/clone-deadline.test.mjs`; append one row to `test/gemini-test-run.test.mjs`.

- [ ] **Step 1: the rows.** Create `test/clone-deadline.test.mjs`:

```js
/**
 * omelette-fleet :: test/clone-deadline.test.mjs
 * honest-runs A: the diff's git calls take a deadline. One already passed starts no git and throws ETIMEDOUT, as a
 * call killed at its bound does; one ahead changes nothing; none, nothing either.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as core from '../core/clone.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'clone-deadline-')));
const ROOT = join(BASE, 'runs');
mkdirSync(ROOT);
after(() => rmSync(BASE, { recursive: true, force: true }));
const GENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: GENV, timeout: 5_000 }).toString();

let n = 0;
/** A run of a one-commit repository with one untracked file written in its clone, its out-dir git and a scratch index path. */
function opened() {
  const work = join(BASE, `w${++n}`);
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  const run = core.prepareClone({ cwd: work, unit: 'gemini', tool: 'gemini_test', root: ROOT });
  writeFileSync(join(run.clone, 'new.txt'), 'new\n');
  return { run, gitDir: join(run.runDir, 'out', 'git'), indexFile: join(BASE, `index-${n}`) };
}
const timedOut = (e) => !!e && e.code === 'ETIMEDOUT';

test('a deadline already passed: each of the diff\'s git functions throws ETIMEDOUT and starts no git', { timeout: 10_000 }, () => {
  const { run, gitDir, indexFile } = opened();
  // A `git` first on PATH that logs its argv and runs the real one: no call may reach it.
  const real = spawnSync('/usr/bin/which', ['git'], { timeout: 5_000 }).stdout.toString().trim();
  const bin = mkdtempSync(join(BASE, 'gitlog-'));
  const log = join(bin, 'calls');
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const saved = process.env.PATH;
  process.env.PATH = `${bin}:${saved}`;
  try {
    const past = Date.now() - 1;
    assert.throws(() => core.cloneDiff(run.clone, gitDir, { indexFile, deadline: past }), timedOut);
    assert.throws(() => core.changedPaths(run.clone, gitDir, { indexFile, deadline: past }), timedOut);
    assert.throws(() => core.untrackedPast(run.clone, gitDir, { indexFile, deadline: past }), timedOut);
    assert.throws(() => core.ignoredPast(run.clone, gitDir, { indexFile, deadline: past }), timedOut);
    assert.throws(() => core.ignoreRules(run.clone, gitDir, { indexFile, paths: ['new.txt'], deadline: past }), timedOut);
  } finally { process.env.PATH = saved; }
  let calls = '';
  try { calls = readFileSync(log, 'utf8'); } catch { /* no call made */ }
  assert.equal(calls, '', calls);
});

test('a deadline ahead: the same diff and names as without one', { timeout: 10_000 }, () => {
  const { run, gitDir, indexFile } = opened();
  const ahead = Date.now() + 60_000;
  assert.equal(core.cloneDiff(run.clone, gitDir, { indexFile, deadline: ahead }), core.cloneDiff(run.clone, gitDir, { indexFile }));
  assert.deepEqual(core.changedPaths(run.clone, gitDir, { indexFile, deadline: ahead }), ['new.txt']);
  assert.deepEqual(core.untrackedPast(run.clone, gitDir, { indexFile, deadline: ahead }), ['new.txt']);
  assert.deepEqual(core.ignoredPast(run.clone, gitDir, { indexFile, deadline: ahead }), []);
  assert.deepEqual([...core.ignoreRules(run.clone, gitDir, { indexFile, paths: ['new.txt'], deadline: ahead })], []);
});
```
Append to `test/gemini-test-run.test.mjs`:
```js

// honest-runs A: gemini_test's four diff steps hand their deadline to every git call.
test('testDiff, testChangedPaths, testGuards and testIgnored hand their deadline on: one already passed starts no git', MADE, () => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    const past = Date.now() - 1;
    for (const f of [testDiff, testChangedPaths, testGuards, testIgnored]) {
      assert.throws(() => f(run, { deadline: past }), (e) => !!e && e.code === 'ETIMEDOUT', f.name);
    }
    assert.equal(testDiff(run, { deadline: Date.now() + 60_000 }), testDiff(run));
  } finally { removeRun(run.runDir); }
});
```

- [ ] **Step 2: run, expect failures.** `npm run test:file -- test/clone-deadline.test.mjs test/gemini-test-run.test.mjs` — `# fail 2`: the passed-deadline rows (today a deadline is ignored); the row with a deadline ahead passes already.

- [ ] **Step 3: implement.** `core/clone.mjs`: before `cloneDiff`'s doc (line 230), insert:
```js
/**
 * A git call's bound in the diff: 60 s, or what is left before `deadline` (ms since the epoch) when that is less. A
 * deadline already reached starts no git: it throws, code ETIMEDOUT, as a call killed at its bound does. No deadline:
 * 60 s, as before.
 */
function callBound(deadline) {
  if (deadline === undefined || deadline === null) return 60_000;
  const left = deadline - Date.now();
  if (left <= 0) throw Object.assign(new Error('git: the deadline after the budget passed before the call'), { code: 'ETIMEDOUT' });
  return Math.min(60_000, left);
}

```
In `cloneDiff`'s doc, after the sentence ending `whatever any ignore file in the clone says (the model can write `.gitignore`).` (line 246), add a line: ` * \`deadline\`, when given, bounds every git call it makes (callBound).` Then line 255–257, old:
```js
export function cloneDiff(clone, gitDir = join(dirname(clone), 'out', 'git'), { keepKey = 'mistral.reproKeep', indexFile, exclude = [] } = {}) {
  const { base, opts, nested } = markUntracked(clone, gitDir, { indexFile, exclude });
  const diff = gitRun([...base, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=all'], { ...opts, cap: DIFF_CAP });
```
new:
```js
export function cloneDiff(clone, gitDir = join(dirname(clone), 'out', 'git'), { keepKey = 'mistral.reproKeep', indexFile, exclude = [], deadline } = {}) {
  const { base, opts, nested } = markUntracked(clone, gitDir, { indexFile, exclude, deadline });
  const diff = gitRun([...base, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=all'], { ...opts, cap: DIFF_CAP, timeout: callBound(deadline) });
```
Lines 275–277, old:
```js
export function changedPaths(clone, gitDir, { indexFile, exclude = [] } = {}) {
  const { base, opts } = markUntracked(clone, gitDir, { indexFile, exclude });
  return git([...base, 'diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all'], opts).split('\0').filter(Boolean);
```
new:
```js
export function changedPaths(clone, gitDir, { indexFile, exclude = [], deadline } = {}) {
  const { base, opts } = markUntracked(clone, gitDir, { indexFile, exclude, deadline });
  return git([...base, 'diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all'], { ...opts, timeout: callBound(deadline) }).split('\0').filter(Boolean);
```
Lines 289–291, old:
```js
export function untrackedPast(clone, gitDir, { indexFile, exclude = [] } = {}) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  return git([...base, 'ls-files', '--others', '-z'], opts).split('\0').filter((p) => p && !underAny(p, exclude));
```
new:
```js
export function untrackedPast(clone, gitDir, { indexFile, exclude = [], deadline } = {}) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  return git([...base, 'ls-files', '--others', '-z'], { ...opts, timeout: callBound(deadline) }).split('\0').filter((p) => p && !underAny(p, exclude));
```
Lines 305–307, old:
```js
export function ignoredPast(clone, gitDir, { indexFile, exclude = [] } = {}) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  const listed = git([...base, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], opts).split('\0').filter(Boolean);
```
new:
```js
export function ignoredPast(clone, gitDir, { indexFile, exclude = [], deadline } = {}) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  const listed = git([...base, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], { ...opts, timeout: callBound(deadline) }).split('\0').filter(Boolean);
```
Line 334, old: `export function ignoreRules(clone, gitDir, { indexFile, paths }) {` → new: `export function ignoreRules(clone, gitDir, { indexFile, paths, deadline }) {`
Line 339, old: `  const r = spawnSync('git', args, { ...opts, input: paths.map((p) => `./${p}`).join('\0'), timeout: 60_000, maxBuffer: 64 * MB });`
new: `  const r = spawnSync('git', args, { ...opts, input: paths.map((p) => `./${p}`).join('\0'), timeout: callBound(deadline), maxBuffer: 64 * MB });`
Lines 385–390, old:
```js
function markUntracked(clone, gitDir, { indexFile, exclude }) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  const untracked = git([...base, 'ls-files', '--others', '--exclude-standard', '-z'], opts).split('\0').filter((p) => p && !underAny(p, exclude));
  const nested = untracked.filter((p) => inNestedRepo(clone, p));
  const plain = untracked.filter((p) => !nested.includes(p));
  if (plain.length) git([...base, 'add', '--intent-to-add', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...opts, input: plain.join('\0') });
```
new:
```js
function markUntracked(clone, gitDir, { indexFile, exclude, deadline }) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  const untracked = git([...base, 'ls-files', '--others', '--exclude-standard', '-z'], { ...opts, timeout: callBound(deadline) }).split('\0').filter((p) => p && !underAny(p, exclude));
  const nested = untracked.filter((p) => inNestedRepo(clone, p));
  const plain = untracked.filter((p) => !nested.includes(p));
  if (plain.length) git([...base, 'add', '--intent-to-add', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...opts, input: plain.join('\0'), timeout: callBound(deadline) });
```
In the docs of `changedPaths`, `untrackedPast`, `ignoredPast` and `ignoreRules`, add the same line before `@returns`: ` * \`deadline\`, when given, bounds every git call it makes (callBound).`

`units/gemini/test-run.mjs`, the four functions (lines 195–197, 207–209, 233–252, 264–266), each with a `{ deadline } = {}` second parameter passed to every core call; the docs gain ` * @param {{deadline?: number}} [o] every git call ends by it (core's callBound); one already reached starts none` before `@returns`. New bodies:
```js
export function testDiff(run, { deadline } = {}) {
  return cloneDiff(run.clone, join(run.out, 'git'), { keepKey: 'gemini.testKeep', indexFile: join(run.out, 'diff.index'), exclude: run.deps.map((d) => d.rel), deadline });
}
```
```js
export function testChangedPaths(run, { deadline } = {}) {
  return changedPaths(run.clone, join(run.out, 'git'), { indexFile: join(run.out, 'diff.index'), exclude: run.deps.map((d) => d.rel), deadline });
}
```
In `testGuards` (line 233), the signature becomes `export function testGuards(run, { deadline } = {}) {`, and three lines change, old → new:
- `  const others = untrackedPast(run.clone, gitDir, { indexFile, exclude });` → `  const others = untrackedPast(run.clone, gitDir, { indexFile, exclude, deadline });`
- `  const changed = testChangedPaths(run);` → `  const changed = testChangedPaths(run, { deadline });`
- `  const rules = ignoreRules(run.clone, gitDir, { indexFile, paths: dirs });` → `  const rules = ignoreRules(run.clone, gitDir, { indexFile, paths: dirs, deadline });`
```js
export function testIgnored(run, { deadline } = {}) {
  return ignoredPast(run.clone, join(run.out, 'git'), { indexFile: join(run.out, 'diff.index'), exclude: run.deps.map((d) => d.rel), deadline });
}
```

- [ ] **Step 4: run, expect green.** The same command: `# fail 0`. Then `npm run test:file -- test/clone.test.mjs test/tester-neon-t4.test.mjs test/gemini-test.test.mjs`: `# fail 0` (no caller changed).
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "feat: the clone's diff calls take a deadline and start no git past it" -m "gemini_test's tail is to share one deadline after the budget; each git call of the diff now gets what is left of it, 60 s at most, and one that would start past it throws ETIMEDOUT as a timed-out call does. No caller passes one yet." -m "$TRAILERS"`

## Task 5 — one deadline after the budget

Coder: `omelette-coder-medium` — the diff, the four rows, the skews and the changed assertions are printed. After Tasks 2–4.

**Consumes:** `CHMOD_RM_MS`, `underB`, `underA`, `removeSandboxedRun`, `UNREADABLE_COPY`, `unavailableOf` (`units/gemini/test.mjs:255–268`, `:481–522`); Task 4's `{ deadline }`; Task 3's `tool`; Task 2's `withSkew`.
**Produces:** in `units/gemini/test.mjs`, `const TAIL_MS = 300_000`, `const REMOVAL_MS = 120_000`, `boundBy(own: number, by: number): number | null`, `cutResult()`; `underB(run, o, cmd, spawn = spawnSync, stdio = 'ignore', timeout = CHMOD_RM_MS)` (a `timeout` of `null` returns `cutResult()` and spawns nothing); `underA(run, cmd, timeout = CHMOD_RM_MS)`; `removeSandboxedRun(run, o, log, endBy: number)`; `unavailableOf(e, step = 'taking the diff')`; the new `UNREADABLE_COPY`. `toolWorld` returns `logs: string[]`.

**Files:**
- Modify `units/gemini/test.mjs`: header 52–63; 255–268; 481–522; 603 (`let reach = null;`); 719–728; 750–769; 786–790; 494–495.
- Modify `test/gemini-test.test.mjs`: `toolWorld` (the `const records = [];` line 374 and the run wrapper), 1043, 1220; append four rows.
- Modify `test/tester-neon-t11-12.test.mjs:841`; `test/tester-neon-fixround.test.mjs:23`, `:600`, `:612`.

- [ ] **Step 1: the world's log.** In `test/gemini-test.test.mjs`, after line 374 (`  const records = [];`) insert `  const logs = [];`; in the run wrapper, after `        ...ctx,` insert `        log: (l) => { logs.push(String(l)); ctx.log(l); },`; line 392, old: `  return { home, fleet, work, patch, rt, call, records, spawns, retries: () => retries };` → new: `  return { home, fleet, work, patch, rt, call, records, spawns, logs, retries: () => retries };`. In the doc above `toolWorld` add `` `logs` holds what the tool logged. ``

- [ ] **Step 2: the changed assertions.**
  - `test/gemini-test.test.mjs:1043`, old: `  assert.equal(unavailableOf(timedOut), 'git did not finish in 60 s on what the run left in the copy — set gemini.testKeep=true and call again to read the run, or ask for fewer and smaller files');` new: `  assert.equal(unavailableOf(timedOut, 'listing the ignored files'), 'git did not finish listing the ignored files in the time it had (60 s a call, 180 s for the whole diff once the rounds end) — set gemini.testKeep=true and call again to read the run, or ask for fewer and smaller files');`
  - `:1220`, old: `  assert.match(r.text, /^_\(diff unavailable: the copy could not be made readable in 30 s\)_$/m);` new: `` assert.ok(r.text.split('\n').includes(`_(diff unavailable: ${UNREADABLE_COPY})_`), r.text); ``
  - `test/tester-neon-t11-12.test.mjs:841`, old: `  const timeout = 'git did not finish in 60 s on what the run left in the copy \u{2014} set gemini.testKeep=true and call again to read the run, or ask for fewer and smaller files';` new: `  const timeout = 'git did not finish taking the diff in the time it had (60 s a call, 180 s for the whole diff once the rounds end) \u{2014} set gemini.testKeep=true and call again to read the run, or ask for fewer and smaller files';` (lines 842–843 unchanged: they pass no step, so the default is named).
  - `test/tester-neon-fixround.test.mjs:23`, old: `import { assembleAnswer, cutCopyPath, readRound } from '../units/gemini/test.mjs';` new: `import { UNREADABLE_COPY, assembleAnswer, cutCopyPath, readRound } from '../units/gemini/test.mjs';`
  - `:600` and `:612`, each old: `  assert.match(r.text, /^_\(diff unavailable: the copy could not be made readable in 30 s\)_$/m);` new: `` assert.ok(r.text.split('\n').includes(`_(diff unavailable: ${UNREADABLE_COPY})_`), r.text); ``

- [ ] **Step 3: the new rows.** Append to `test/gemini-test.test.mjs`:

```js

// honest-runs A: from the rounds' end or the budget's, the chmod and four git steps of the diff share 180 s and the
// removal ends 300 s after it. The clock is moved with withSkew; the default budget is 1500 s.
import { UNREADABLE_COPY } from '../units/gemini/test.mjs';

test('past the diff\'s 180 s after the budget the diff is unavailable in one line, and the removal still runs in its 120 s', STUB_ROW, async () => {
  assert.equal(UNREADABLE_COPY, 'the copy could not be made readable for the diff in the time it had (30 s, inside the 180 s of the whole diff once the rounds end)');
  const before = runs();
  await withSkew(async (skew) => {
    const w = toolWorld({ stub: scripted({ agy: [agyOk()], test: [() => { skew.ms += (1500 + 200) * 1000; return { code: 0 }; }] }) });
    const r = await w.call();
    assert.equal(r.isError, undefined, r.text);
    assert.ok(r.text.split('\n').includes(`_(diff unavailable: ${UNREADABLE_COPY})_`), r.text);
    assert.equal(r.text.includes(TEST_HEADING), false);
    assert.deepEqual(runs(), before, 'the run is removed');
  });
});

test('a git step the deadline cuts makes all four unavailable in one line naming the step', STUB_ROW, async () => {
  const before = runs();
  await withSkew(async (skew) => {
    // The chmod before the diff runs for real, then 181 s pass: the diff's first git call has nothing left.
    const syncStub = (bin, args, opts) => {
      const r = spawnSync(bin, args, opts);
      if (args.includes('/bin/chmod')) skew.ms += 181_000;
      return r;
    };
    const w = toolWorld({ stub: scripted({ agy: [agyOk()] }), syncStub });
    const r = await w.call();
    assert.equal(r.isError, undefined, r.text);
    assert.equal(r.text.split('\n').find((l) => l.startsWith('_(diff unavailable: ')),
      '_(diff unavailable: git did not finish taking the diff in the time it had (60 s a call, 180 s for the whole diff once the rounds end) — set gemini.testKeep=true and call again to read the run, or ask for fewer and smaller files)_');
    for (const gone of ['_(changed outside', '_(no file outside', TEST_HEADING]) assert.equal(r.text.includes(gone), false, gone);
    assert.deepEqual(runs(), before, 'the removal still had its 120 s');
  });
});

test('a removal the deadline 300 s after the budget cuts is one log line, and the run stays', STUB_ROW, async () => {
  const before = runs();
  await withSkew(async (skew) => {
    const w = toolWorld({ stub: scripted({ agy: [agyOk()], test: [() => { skew.ms += (1500 + 310) * 1000; return { code: 0 }; }] }) });
    const r = await w.call();
    const left = runs().filter((d) => !before.includes(d));
    try {
      assert.equal(r.isError, undefined, r.text);
      assert.equal(left.length, 1, 'the run stays');
      const lines = w.logs.filter((l) => l.startsWith('gemini_test run dir not removed: '));
      assert.equal(lines.length, 1, w.logs.join('\n'));
      assert.ok(lines[0].startsWith(`gemini_test run dir not removed: ${join(RUNS, left[0])} — `), lines[0]);
    } finally {
      for (const d of left) {
        execFileSync('/bin/chmod', ['-R', 'u+rwX', join(RUNS, d)], { timeout: 5_000 });
        rmSync(join(RUNS, d), { recursive: true, force: true });
      }
    }
  });
});

test('a kept round\'s diff past the budget shares the diff\'s 180 s: past them it is not kept, and says so in the log', STUB_ROW, async () => {
  await withSkew(async (skew) => {
    const w = toolWorld({ config: { testKeep: true }, stub: scripted({ agy: [agyOk()], test: [() => { skew.ms += (1500 + 200) * 1000; return { code: 0 }; }] }) });
    const r = await w.call();
    try {
      assert.equal(r.isError, undefined, r.text);
      const runDir = /^_\(run kept: (.+)\)_$/m.exec(r.text)[1];
      assert.equal(existsSync(join(runDir, 'out', 'round-1.diff')), false);
      assert.ok(w.logs.some((l) => l.startsWith('gemini_test · round 1 diff not kept: ')), w.logs.join('\n'));
    } finally { dropKept(r.text); }
  });
});
```

- [ ] **Step 4: run, expect failures.** `npm run test:file -- test/gemini-test.test.mjs test/tester-neon-t11-12.test.mjs test/tester-neon-fixround.test.mjs` — failing: the four new rows; `the diff-unavailable line names no git arguments` and `a chmod before the diff that did not finish makes the diff unavailable …` (gemini-test); `unavailableOf names the timeout …` (t11-12); the two `11: a chmod before the diff …` rows (fixround).

- [ ] **Step 5: implement.** `units/gemini/test.mjs`:

Header lines 52–63 (THE DIFF and THE CLEANUP), old:
```
 * THE DIFF — taken only through testDiff, testChangedPaths, testGuards and
 * testIgnored, after `chmod -R u+rwX` over the clone under profile B (git skips
 * a mode-000 directory silently; a chmod killed at its bound makes the diff
 * unavailable); the first that fails stops the others, and is one line
 * of the answer (unavailableOf), never the answer's loss. Every chmod and rm
 * the tool runs is bounded at 30 s.
```
new:
```
 * THE DIFF — taken only through testDiff, testChangedPaths, testGuards and
 * testIgnored, after `chmod -R u+rwX` over the clone under profile B (git skips
 * a mode-000 directory silently; a chmod killed at its bound makes the diff
 * unavailable); the first that fails stops the others, and is one line
 * of the answer (unavailableOf, naming the step), never the answer's loss.
 * Every chmod and rm the tool runs is bounded at 30 s, every git call at 60 s.
 * ONE DEADLINE AFTER THE BUDGET (spec A): from the rounds' end or the budget's,
 * whichever is first, a kept round's diff, the chmod and the four steps of the
 * diff share its first 180 s (TAIL_MS − REMOVAL_MS) and the cleanup ends by
 * its 300 s (TAIL_MS, doctor's TEST_TAIL_S); each step gets no more than what
 * is left, and one with nothing left is not run (boundBy).
```
and old:
```
 * removes the emptied directories. `gemini.testKeep` keeps the run.
```
new:
```
 * removes the emptied directories, each step within the tail's deadline: a
 * removal it cuts leaves the run, in one log line. `gemini.testKeep` keeps the run.
```
Lines 255–268 (`unavailableOf` and its doc), old: from `/**` above `export function unavailableOf(e) {` through its closing `}`. New:
```js
/**
 * The `diff unavailable` line's text for a git call that failed: when it timed
 * out (its own 60 s, or the diff's share of the deadline after the budget), the
 * step it was taking and what to do; otherwise the error's first line made safe
 * (cliSafe), its `git --git-dir …` argument list cut, from git's own `fatal:` or
 * `error:` when there is one.
 * @param {unknown} e
 * @param {string} [step] one of `taking the diff`, `listing the changed files`, `listing the ignore and attributes files`, `listing the ignored files`
 */
export function unavailableOf(e, step = 'taking the diff') {
  if ((e && e.code === 'ETIMEDOUT') || /\bETIMEDOUT\b/.test(messageOf(e))) {
    return `git did not finish ${step} in the time it had (60 s a call, 180 s for the whole diff once the rounds end) — set gemini.testKeep=true and call again to read the run, or ask for fewer and smaller files`;
  }
  const rest = oneSafeLine(cliSafe(messageOf(e))).replace(/^git --git-dir .*?: /, 'git: ');
  const at = rest.search(/\b(?:fatal|error):/);
  return at >= 0 ? rest.slice(at) : rest;
}
```
Lines 481–500, old (from `/** The bound on every chmod and rm …` through `underA`'s closing `}`):
```js
/** The bound on every chmod and rm the tool runs (doctor's TEST_TAIL_S counts it). */
const CHMOD_RM_MS = 30_000;

/**
 * `cmd` under profile B over the run (the clone and tmp writable), no shell,
 * 30 s; spawnSync's result, which every caller but the diff's and the profile
 * check's ignores. `spawn` is spawnSync's seam for a test; `stdio` is
 * spawnSync's (the check pipes stderr to read sandbox-exec's line).
 */
function underB(run, { home, fleet, reach }, cmd, spawn = spawnSync, stdio = 'ignore') {
  return spawn(SANDBOX_EXEC, [...profileBArgs(run, { home, fleet, reach }), ...cmd], { cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: run.tmp }, stdio, timeout: CHMOD_RM_MS });
}

/** The diff's refusal when the copy could not be made readable before it. */
export const UNREADABLE_COPY = 'the copy could not be made readable in 30 s';

/** `cmd` under the run's profile A (the scratch home writable), no shell, 30 s, its exit ignored. */
function underA(run, cmd) {
  spawnSync(SANDBOX_EXEC, ['-f', run.profileA.profile, ...cmd], { cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: run.home }, stdio: 'ignore', timeout: CHMOD_RM_MS });
}
```
new:
```js
/** The bound on every chmod and rm the tool runs. */
const CHMOD_RM_MS = 30_000;
/** From the rounds' end or the budget's, whichever is first, everything after them ends within this (doctor's TEST_TAIL_S, spec A). */
const TAIL_MS = 300_000;
/** …and the removal keeps this much of it: a kept round's diff, the chmod before the diff and its four git steps share the rest, 180 s. */
const REMOVAL_MS = 120_000;

/** A step's bound: its own, or what is left before `by` when that is less; null when nothing is left — the step is cut, not run. */
const boundBy = (own, by) => {
  const left = by - Date.now();
  return left > 0 ? Math.min(own, left) : null;
};

/** spawnSync's result for a step the deadline cut before it ran: what a spawn killed at its bound returns. */
const cutResult = () => ({ status: null, signal: null, error: Object.assign(new Error('cut by the deadline after the budget'), { code: 'ETIMEDOUT' }) });

/**
 * `cmd` under profile B over the run (the clone and tmp writable), no shell,
 * `timeout` ms (30 s unless the tail's deadline leaves less; null: not run,
 * cutResult); spawnSync's result, which every caller but the diff's and the
 * profile check's ignores. `spawn` is spawnSync's seam for a test; `stdio` is
 * spawnSync's (the check pipes stderr to read sandbox-exec's line).
 */
function underB(run, { home, fleet, reach }, cmd, spawn = spawnSync, stdio = 'ignore', timeout = CHMOD_RM_MS) {
  if (timeout === null) return cutResult();
  return spawn(SANDBOX_EXEC, [...profileBArgs(run, { home, fleet, reach }), ...cmd], { cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: run.tmp }, stdio, timeout });
}

/** The diff's refusal when the copy could not be made readable before it. */
export const UNREADABLE_COPY = 'the copy could not be made readable for the diff in the time it had (30 s, inside the 180 s of the whole diff once the rounds end)';

/** `cmd` under the run's profile A (the scratch home writable), no shell, `timeout` ms (null: not run), its exit ignored. */
function underA(run, cmd, timeout = CHMOD_RM_MS) {
  if (timeout === null) return;
  spawnSync(SANDBOX_EXEC, ['-f', run.profileA.profile, ...cmd], { cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: run.home }, stdio: 'ignore', timeout });
}
```
Lines 502–522 (`removeSandboxedRun` and its doc, after Task 3), replaced by:
```js
/**
 * The run removed after a sandboxed spawn: `chmod -R u+rwX` then `rm -rf` over
 * the clone and tmp under profile B and over the scratch home under profile A
 * (plainly, when no profile A was written: nothing sandboxed ran agy there);
 * rm exits 1 on each directory itself, whose unlink the profile denies — the
 * directories are emptied, and removeRun removes them outside the sandbox. A
 * profile that cannot be built leaves its directories as they are, logged.
 * Every step ends by `endBy`, the tail's deadline: one with nothing left is not
 * run, and what it would have removed stays, in removeRun's one log line.
 */
function removeSandboxedRun(run, o, log, endBy) {
  const chmodAll = () => {
    try { underB(run, o, ['/bin/chmod', '-R', 'u+rwX', run.clone, run.tmp], spawnSync, 'ignore', boundBy(CHMOD_RM_MS, endBy)); } catch (e) { log(`gemini_test: profile B for the cleanup: ${messageOf(e)}`); }
    if (run.profileA) underA(run, ['/bin/chmod', '-R', 'u+rwX', run.home], boundBy(CHMOD_RM_MS, endBy));
  };
  const clear = () => {
    chmodAll();
    try { underB(run, o, ['/bin/rm', '-rf', run.clone, run.tmp], spawnSync, 'ignore', boundBy(CHMOD_RM_MS, endBy)); } catch { /* logged by chmodAll */ }
    if (run.profileA) underA(run, ['/bin/rm', '-rf', run.home], boundBy(CHMOD_RM_MS, endBy));
    else {
      const ms = boundBy(CHMOD_RM_MS, endBy);
      if (ms !== null) spawnSync('/bin/rm', ['-rf', run.home], { stdio: 'ignore', timeout: ms });
    }
  };
  return removeRun(run.runDir, { log, dirs: ['clone', 'tmp', 'home'], clear, fix: chmodAll, tool: 'gemini_test' });
}
```
Line 603, old: `  let reach = null;` → new:
```js
  let reach = null;
  // The tail's end (ONE DEADLINE AFTER THE BUDGET): set once the rounds end; the removal in `finally` keeps to it.
  let tailEnd = null;
```
Lines 719–728 (the `if (keep)` block), old:
```js
      if (keep) {
        try {
          assertRun(run, WITHHELD);
          underB(run, { home, fleet, reach }, ['/bin/chmod', '-R', 'u+rwX', run.clone]);
          writeFileSync(join(run.out, `round-${k}.diff`), testDiff(run), { flag: 'wx', mode: 0o600 });
```
new:
```js
      if (keep) {
        try {
          assertRun(run, WITHHELD);
          // A kept round's diff that runs past the budget shares the diff's 180 s after it.
          const keepBy = deadline + TAIL_MS - REMOVAL_MS;
          underB(run, { home, fleet, reach }, ['/bin/chmod', '-R', 'u+rwX', run.clone], spawnSync, 'ignore', boundBy(CHMOD_RM_MS, keepBy));
          writeFileSync(join(run.out, `round-${k}.diff`), testDiff(run, { deadline: keepBy }), { flag: 'wx', mode: 0o600 });
```
Lines 750–769, old:
```js
    assertRun(run, WITHHELD);
    let diff = '';
    let changed = [];
    let guards = [];
    let ignored = [];
    let unavailable = null;
    try {
      // git skips a directory the test left mode 000 silently: the clone is made readable first, under profile B — and a
      // chmod that did not finish makes the diff unavailable rather than silently short.
      const made = underB(run, { home, fleet, reach }, ['/bin/chmod', '-R', 'u+rwX', run.clone], ctx.spawnSync);
      if (made.error || made.signal) throw new Error(UNREADABLE_COPY);
      if (made.status !== 0) ctx.log(`gemini_test: chmod -R u+rwX over the copy exited ${made.status} before the diff — what it could not reach may be missing from it`);
      diff = testDiff(run);
      changed = testChangedPaths(run);
      guards = testGuards(run);
      ignored = testIgnored(run);
    } catch (e) {
      // The first git call that fails stops the others: one line says why.
      unavailable = e && e.message === UNREADABLE_COPY ? UNREADABLE_COPY : unavailableOf(e);
    }
```
new:
```js
    // ONE DEADLINE AFTER THE BUDGET: from the rounds' end or the budget's, whichever is first, the chmod and the four
    // git steps of the diff get its first 180 s and the removal ends by its 300 s.
    const tailFrom = Math.min(Date.now(), deadline);
    const gitBy = tailFrom + TAIL_MS - REMOVAL_MS;
    tailEnd = tailFrom + TAIL_MS;
    assertRun(run, WITHHELD);
    let diff = '';
    let changed = [];
    let guards = [];
    let ignored = [];
    let unavailable = null;
    let step = 'taking the diff';
    try {
      // git skips a directory the test left mode 000 silently: the clone is made readable first, under profile B — and a
      // chmod that did not finish makes the diff unavailable rather than silently short.
      const made = underB(run, { home, fleet, reach }, ['/bin/chmod', '-R', 'u+rwX', run.clone], ctx.spawnSync, 'ignore', boundBy(CHMOD_RM_MS, gitBy));
      if (made.error || made.signal) throw new Error(UNREADABLE_COPY);
      if (made.status !== 0) ctx.log(`gemini_test: chmod -R u+rwX over the copy exited ${made.status} before the diff — what it could not reach may be missing from it`);
      diff = testDiff(run, { deadline: gitBy });
      step = 'listing the changed files';
      changed = testChangedPaths(run, { deadline: gitBy });
      step = 'listing the ignore and attributes files';
      guards = testGuards(run, { deadline: gitBy });
      step = 'listing the ignored files';
      ignored = testIgnored(run, { deadline: gitBy });
    } catch (e) {
      // The first git call that fails, or that the deadline cuts, stops the others: one line says why, naming the step.
      unavailable = e && e.message === UNREADABLE_COPY ? UNREADABLE_COPY : unavailableOf(e, step);
    }
```
Lines 786–790, old:
```js
  } finally {
    if (!keep) {
      if (run.sandboxed) removeSandboxedRun(run, { home, fleet, reach: reach || toolchainReach({ home, binaries: [] }) }, ctx.log);
      else discardRun(run);
    }
```
new:
```js
  } finally {
    if (!keep) {
      // A call that threw before the rounds ended still keeps to a tail counted from now or the budget's end.
      const endBy = tailEnd ?? Math.min(Date.now(), deadline) + TAIL_MS;
      if (run.sandboxed) removeSandboxedRun(run, { home, fleet, reach: reach || toolchainReach({ home, binaries: [] }) }, ctx.log, endBy);
      else discardRun(run);
    }
```

- [ ] **Step 6: run, expect green.** The same command: `# fail 0`; `test/gemini-test.test.mjs` has 4 tests more than after Task 2.
- [ ] **Step 7: report the diff.**

The session's commit: `git commit -m "fix: gemini_test's diff and removal share one deadline 300 s after the budget, 120 s of it the removal's" -m "Each step after the budget kept its own bound and they summed to 1080 s. Now everything after the rounds or the budget ends within 300 s: the diff's chmod and git steps in the first 180, the removal by the end; a cut step makes the diff unavailable naming the step, or leaves the run in one log line." -m "$TRAILERS"`

## Task 6 — `doctor` prints the new sum

Coder: `omelette-coder-medium` — one constant, its comment and seven expected strings. After Task 5.

**Consumes:** `TEST_TAIL_S` (`bin/omelette-fleet.mjs:879`) and the line built at `:1142–1145`; `TAIL_MS` and `REMOVAL_MS` (Task 5).
**Produces:** `const TEST_TAIL_S = 300;`.

**Files:** modify `bin/omelette-fleet.mjs:864–879`; `test/doctor-timeouts.test.mjs:320`, `:326`, `:333`, `:406`, `:415`; `test/tester-neon-t11-12.test.mjs:883`, `:885`, `:886`, `:887`.

- [ ] **Step 1: the tests.** In `test/doctor-timeouts.test.mjs`: line 320, old `test('doctor: the gemini_test worst case is testTimeoutS + 1080 s, within and above the wall', () => {` → new `test('doctor: the gemini_test worst case is testTimeoutS + 300 s, within and above the wall', () => {`; on lines 326, 333, 406 and 415, `1500 s + 1080 s for the diff and the cleanup = 2580 s` → `1500 s + 300 s for the diff and the cleanup = 1800 s` (the rest of each line unchanged: 1 800 000 ms is still above both 1 000 000 and 900 000). In `test/tester-neon-t11-12.test.mjs`: line 883 `MCP_TOOL_TIMEOUT: '2580000'` → `MCP_TOOL_TIMEOUT: '1800000'`; line 885 `1500 s \+ 1080 s for the diff and the cleanup = 2580 s` → `1500 s \+ 300 s for the diff and the cleanup = 1800 s`; line 886 `MCP_TOOL_TIMEOUT: '2579999'` → `MCP_TOOL_TIMEOUT: '1799999'`; line 887 `\(2579999 ms\)` → `\(1799999 ms\)`. The title of the test at t11-12:880 stays.

- [ ] **Step 2: run, expect failures.** `npm run test:file -- test/doctor-timeouts.test.mjs test/tester-neon-t11-12.test.mjs` — `# fail 3`: the two doctor-timeouts rows and t11-12's `doctor: the gemini test line says sandbox-exec found …` (macOS).

- [ ] **Step 3: implement.** `bin/omelette-fleet.mjs` lines 864–879, old: from `/**` above `const TEST_TAIL_S` through `const TEST_TAIL_S = 1080;`. New:
```js
/**
 * gemini_test: what can run past its budget (gemini.testTimeoutS). From the
 * rounds' end or the budget's, whichever is first, everything after them —
 * a kept round's diff, the chmod before the diff and its four git steps, the
 * removal (chmod and rm under profiles B and A) — ends within one deadline
 * TEST_TAIL_S later (units/gemini/test.mjs, TAIL_MS): the diff's steps within
 * its first 180 s, the removal by its end. Each step keeps its own bound (a
 * chmod or rm 30 s, a git call 60 s) and gets no more than what is left; one
 * with nothing left is not run. The link walk before a round (findRunLink) is
 * bounded by entries, not time.
 */
const TEST_TAIL_S = 300;
```
- [ ] **Step 4: run, expect green.** The same command: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: doctor's gemini_test worst case is testTimeoutS + 300 s, a bound the tool keeps" -m "It added every bound of the steps after the budget, 1080 s, which nothing enforced; since the one deadline after the budget the code keeps 300 s." -m "$TRAILERS"`

## Task 7 — the link check names the kind it found

Coder: `omelette-coder-medium` — the code and every changed assertion with its new value are printed.

**Consumes:** `findRunLink` (`units/gemini/test-run.mjs:1190`), `linkLanding`, `up`; `linkStop` (`units/gemini/test.mjs:545`), `nameList`.
**Produces:** `findRunLink(run, { max }) → { link: string, kind: 'run' | 'ancestor' | 'vol' | 'unplaced' } | { tooMany: true } | { unreadable: string } | {}`; `LINK_KINDS` (not exported) in `test.mjs`.

**Files:** modify `units/gemini/test-run.mjs:1162–1220`; `units/gemini/test.mjs:539–555`; `test/gemini-test-run.test.mjs` 921, 924, 932, 946, 953, 958, 974, 996, 1015, 1034, 1047, 1055; `test/tester-neon-fixround.test.mjs` 197, 201, 232, 243, 267, 554, 591; `test/gemini-test.test.mjs` 1126, 1132, 1153; append one row to `test/gemini-test.test.mjs`.

- [ ] **Step 1: the changed assertions.** `test/gemini-test-run.test.mjs`, each `assert.deepEqual(findRunLink(run), { link: … }…)` gains the kind:

| Line | New expected value |
|---|---|
| 921 | `{ link: 'a/b/cfg', kind: 'run' }` |
| 924 | `{ link: 'a/o', kind: 'run' }` |
| 932 | `{ link: 'shut/t', kind: 'run' }` |
| 946 | `{ link: 'lnk', kind: 'run' }` |
| 953 | `{ link: 'past', kind: 'unplaced' }` |
| 958 | `{ link: 'caps', kind: 'run' }` |
| 974 | `{ link: 'z/up', kind: 'ancestor' }` |
| 996 | `{ link: 'file', kind: 'run' }` |
| 1015 | `{ link: 'x', kind: target === DATA ? 'ancestor' : 'run' }` |
| 1034 | `{ link: 'x', kind: 'vol' }` |
| 1047 | `{ link: at, kind: 'run' }` |
| 1055 | `{ link: 'chain/c00', kind: 'unplaced' }` |

`test/tester-neon-fixround.test.mjs`:

| Line | Old | New |
|---|---|---|
| 197 | `{ link: '.git/planted' }` | `{ link: '.git/planted', kind: 'run' }` |
| 201 | `` { link: `z/${name}` } `` | `` { link: `z/${name}`, kind: 'run' } `` |
| 232 | `{ link: 'lnk' }` | `{ link: 'lnk', kind: 'run' }` |
| 243 | `{ link: name }` | `{ link: name, kind: 'ancestor' }` |
| 267 | `{ link: 'v' }` | `{ link: 'v', kind: /^\/system/i.test(text) ? 'ancestor' : 'vol' }` |
| 554 | `'ended: a link out of the copy into the run\'s directory was found: .git/planted \u{2014} agy is not run again'` | `'ended: a link in the copy leads into the run\'s directory outside the copy: .git/planted \u{2014} agy is not run again'` |
| 591 | `'ended: a link out of the copy into the run\'s directory was found: test/shut/h \u{2014} agy is not run again'` | `'ended: a link in the copy leads into the run\'s directory outside the copy: test/shut/h \u{2014} agy is not run again'` |

`test/gemini-test.test.mjs`: in lines 1126, 1132 and 1153, `a link out of the copy into the run\'s directory was found:` (1153: `a link out of the copy into the run's directory was found:` inside a template literal) → `a link in the copy leads into the run\'s directory outside the copy:` (1153: `a link in the copy leads into the run's directory outside the copy:`); the rest of each line unchanged. Lines 1119, 1168 and fixround 547, 559 stay: a round-1 link into the run keeps today's text.

- [ ] **Step 2: the new row.** Append to `test/gemini-test.test.mjs`:

```js

// honest-runs B: one text per kind of link the check finds, the round's ending after it.
test('the link check names what it found: a directory that holds the run, /.vol, a link it cannot follow — before round 1 and after it', STUB_ROW, async () => {
  const { symlinkSync } = await import('node:fs');
  const refusedFor = async (target) => {
    const w = toolWorld({ stub: () => { throw new Error('no spawn may happen'); } });
    symlinkSync(target, join(w.work, 'lnk'));
    gitIn(w.work, 'add', 'lnk');
    gitIn(w.work, 'commit', '-qm', 'link');
    const r = await w.call();
    assert.equal(r.isError, true, r.text);
    assert.equal(w.spawns.length, 0);
    return r.text;
  };
  assert.equal(await refusedFor('/'), 'Error: gemini_test: a link in the copy leads to a directory that holds the run\'s directory: lnk — HEAD, the patch or a dependency copy holds it; agy is not run');
  assert.equal(await refusedFor('missing/../README.md'), 'Error: gemini_test: a link in the copy leads where the check cannot follow (its target or a parent of it cannot be read): lnk — remove the link — HEAD, the patch or a dependency copy holds it; agy is not run');
  if (existsSync('/.vol')) {
    assert.equal(await refusedFor('/.vol'), 'Error: gemini_test: a link in the copy leads into /.vol, which reaches any file by its id: lnk — HEAD, the patch or a dependency copy holds it; agy is not run');
  }
  const made = toolWorld({ stub: scripted({ agy: [NO_DONE], test: [(o) => { symlinkSync('/', join(o.cwd, 'test', 'up')); return { code: 0 }; }] }) });
  const m = await made.call();
  assert.equal(made.spawns.filter(isAgy).length, 1, 'no round 2');
  assert.ok(headerOf(m.text).includes(' · ended: a link in the copy leads to a directory that holds the run\'s directory: test/up — agy is not run again · '), headerOf(m.text));
});
```

- [ ] **Step 3: run, expect failures.** `npm run test:file -- test/gemini-test-run.test.mjs test/tester-neon-fixround.test.mjs test/gemini-test.test.mjs` — failing: every test holding a changed line that runs on this platform (the Data-volume and `/.vol` rows skip where those do not exist) and the new row.

- [ ] **Step 4: implement.** `units/gemini/test-run.mjs`, `findRunLink`'s doc (1162–1189): the sentence `The finding: a link linkLanding cannot place; …` becomes `The finding and its kind: a link linkLanding cannot place, or a stat that fails on the way (unplaced); a landing in /.vol (vol: volfs names a directory by device and inode, and no component under it can be looked up to place it); a landing whose chain of .. (up) holds the run dir and not the copy, whatever the tail (run); a landing with no tail that is an ancestor of the run dir (ancestor: through it agy's own path reaches …/run-X/home/…) — the run dir's .. chain, plus /System/Volumes/Data and its own .. chain (/System/Volumes, /System) when that spelling of the run dir is the run dir. Checked in that order.` (the rest of the paragraph stays), and the `@returns` becomes `@returns {{link?: string, kind?: 'run'|'ancestor'|'vol'|'unplaced', tooMany?: true, unreadable?: string}} the link relative to the copy and what it is, or why the walk stopped; \`{}\` when none`. Lines 1207–1219, old:
```js
  const chains = new Map();
  const into = (link) => {
    const landing = linkLanding(link);
    if (landing === null) return true;
    if (!chains.has(landing.dir)) chains.set(landing.dir, up(landing.dir));
    const chain = chains.get(landing.dir);
    if (chain === null) return true;
    if (chain[0] === volId) return true;
    if (chain.includes(runId) && !chain.includes(cloneId)) return true;
    return !landing.tail && above.has(chain[0]);
  };
  const found = walkCopy(clone, (_name, path, d) => d.isSymbolicLink() && into(join(clone, path)), { max });
  return found.hit !== undefined ? { link: found.hit } : found;
```
new:
```js
  const chains = new Map();
  /** The kind of finding `link` is, or null when it is none. */
  const kindOf = (link) => {
    const landing = linkLanding(link);
    if (landing === null) return 'unplaced';
    if (!chains.has(landing.dir)) chains.set(landing.dir, up(landing.dir));
    const chain = chains.get(landing.dir);
    if (chain === null) return 'unplaced';
    if (chain[0] === volId) return 'vol';
    if (chain.includes(runId) && !chain.includes(cloneId)) return 'run';
    return !landing.tail && above.has(chain[0]) ? 'ancestor' : null;
  };
  let kind = null;
  const found = walkCopy(clone, (_name, path, d) => d.isSymbolicLink() && (kind = kindOf(join(clone, path))) !== null, { max });
  return found.hit !== undefined ? { link: found.hit, kind } : found;
```
`units/gemini/test.mjs` lines 539–555, old: from the doc `/**\n * Before agy's round \`k\`: …` through `linkStop`'s closing `}`. New:
```js
/** What a link findRunLink found is, by its kind (spec B); the link follows through nameList. */
const LINK_KINDS = {
  run: 'a link in the copy leads into the run\'s directory outside the copy',
  ancestor: 'a link in the copy leads to a directory that holds the run\'s directory',
  vol: 'a link in the copy leads into /.vol, which reaches any file by its id',
  unplaced: 'a link in the copy leads where the check cannot follow (its target or a parent of it cannot be read)',
};

/**
 * Before agy's round `k`: why it may not run, or null — a link in the copy
 * findRunLink found, in its kind's words (LINK_KINDS; one it cannot follow
 * adds `— remove the link`), or a walk that could not finish. Round 1's text
 * is a refusal (the link came with HEAD, the patch or a dependency copy); a
 * later round's ends the loop.
 */
function linkStop(run, k) {
  const found = findRunLink(run);
  if (found.link !== undefined) {
    const said = `${LINK_KINDS[found.kind]}: ${nameList([found.link])}${found.kind === 'unplaced' ? ' — remove the link' : ''}`;
    return k === 1 ? `${said} — HEAD, the patch or a dependency copy holds it; agy is not run` : `${said} — agy is not run again`;
  }
  if (found.tooMany) return `the copy holds more than ${WALK_MAX} entries — the link check before each agy round reads at most that many; agy is not run`;
  if (found.unreadable !== undefined) return `a directory in the copy could not be read for the link check: ${nameList([found.unreadable])} — agy is not run`;
  return null;
}
```
- [ ] **Step 5: run, expect green.** The same command: `# fail 0`.
- [ ] **Step 6: report the diff.**

The session's commit: `git commit -m "fix: gemini_test's link check says which kind of link it found" -m "One text covered five findings and named the run's directory for a link to an ancestor of it, to /.vol, or to a place it cannot follow. Each kind now has its own words, and one the check cannot follow says to remove it." -m "$TRAILERS"`

## Task 8 — a dependency reached through a link inside the tree

Coder: `omelette-coder-medium` — three lines and one row. After Task 7 (same file).

**Consumes:** `checkDeps` (`units/gemini/test-run.mjs:326`), `within` (`:900`).
**Produces:** the refusal `gemini: deps entry "<entry>" is reached through a link — name the directory itself`.

**Files:** modify `units/gemini/test-run.mjs:346` and the doc at `:308–325`; append one row to `test/gemini-test-run.test.mjs` (the existing row at `:251–256`, a link leaving the tree, stays).

- [ ] **Step 1: the row.** Append to `test/gemini-test-run.test.mjs`:
```js

// honest-runs B: a dependency reached through a link that stays in the work tree is named for what it is.
test('checkDeps refuses an entry under a symlinked parent that stays inside the work tree: it is reached through a link', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\nnm\n' }), { 'node_modules/m/i.js': '1\n', nm: { link: 'node_modules' } });
  assert.throws(() => check(work, ['nm/m']), refusal('nm/m', 'is reached through a link — name the directory itself'));
});
```
- [ ] **Step 2: run, expect failure.** `npm run test:file -- test/gemini-test-run.test.mjs` — `# fail 1`: the new row (today: `resolves outside the work tree`).
- [ ] **Step 3: implement.** Line 346, old: `    if (realpathSync(abs) !== abs) throw refused('resolves outside the work tree');` new:
```js
    const real = realpathSync(abs);
    // A parent directory that is a link: one that stays in the tree is named as a link, one that leaves it as outside.
    if (real !== abs) throw refused(within(real, realTop) ? 'is reached through a link — name the directory itself' : 'resolves outside the work tree');
```
In the doc (`:315`), the clause `a directory (lstat: a link is not followed) whose real path is the top's real path joined with it;` becomes `a directory (lstat: a link is not followed) whose real path is the top's real path joined with it — one reached through a linked parent is refused, as \`is reached through a link\` when the link stays in the tree and \`resolves outside the work tree\` when it leaves it;`.
- [ ] **Step 4: run, expect green.** The same command: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: a deps entry reached through a link inside the work tree is named as such" -m "A link in a parent directory that stays inside the tree was refused as «outside the work tree»; it now says to name the directory itself." -m "$TRAILERS"`

## Task 9 — the copy's path cut from a test tail

Coder: `omelette-coder-medium` — one change and one row.

**Consumes:** `cutCopyPath(text, clone)` (`units/gemini/test.mjs:532`), `assembleAnswer` (`:191`).
**Produces:** each round's `tail` passed to `assembleAnswer` through `cutCopyPath`.

**Files:** modify `units/gemini/test.mjs:778–781` (the `assembleAnswer` call); append one row to `test/gemini-test.test.mjs`.

- [ ] **Step 1: the row.** Append to `test/gemini-test.test.mjs`:
```js

// honest-runs B: a test run's output is cut as Neon's message is: the copy's path reads relative.
test('the copy\'s path in a round\'s test output is cut: the runner\'s own location line reads relative, the bare path reads .', STUB_ROW, async () => {
  const w = toolWorld({ stub: scripted({ agy: [agyOk()], test: [(o) => ({ out: `not ok 1 - x\n  location: '${o.cwd}/test/r1.test.mjs:1:1'\nin ${o.cwd}\n`, code: 1 })] }) });
  const r = await w.call();
  assert.equal(r.isError, undefined, r.text);
  assert.ok(r.text.includes("\n  location: 'test/r1.test.mjs:1:1'\nin .\n"), r.text);
  assert.equal(r.text.includes('omelette-gemini-test/run-'), false, r.text);
});
```
- [ ] **Step 2: run, expect failure.** `npm run test:file -- test/gemini-test.test.mjs` — `# fail 1`: the new row.
- [ ] **Step 3: implement.** Lines 778–781, old:
```js
    const text = assembleAnswer({
      model: ctx.model, argv, rounds, maxRounds, ended, totalMs: Date.now() - start, lastMessage: cutCopyPath(lastMessage, run.clone), lastFrom,
```
new:
```js
    // The copy's path is cut from each test tail as from Neon's message: the run is gone when the answer is read.
    const shown = rounds.map((r) => (r.tail === null || r.tail === undefined ? r : { ...r, tail: cutCopyPath(r.tail, run.clone) }));
    const text = assembleAnswer({
      model: ctx.model, argv, rounds: shown, maxRounds, ended, totalMs: Date.now() - start, lastMessage: cutCopyPath(lastMessage, run.clone), lastFrom,
```
- [ ] **Step 4: run, expect green.** The same command: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: gemini_test cuts the copy's path from the test output it shows" -m "Neon's message already went through cutCopyPath; the test tail printed the run's absolute path where the runner prints its own location line." -m "$TRAILERS"`

## Task 10 — a toolchain under a denied place is refused

Coder: `omelette-coder-medium` — the code and the rows are printed.

**Consumes:** `toolchainReach` (`units/gemini/test-run.mjs:1018`), `readDenied` and `SHARED_DENIED` (`core/seatbelt.mjs:128`, `:140`), `within` (`test-run.mjs:900`), `nodeEnv`, `tempReadRoot`.
**Produces:** `toolchainReach({ home, binaries, base = nodeEnv({ home }), copy = null, tmproot = realpathSync(tmpdir()) })`: a binary that resolves outside the home under a place of `readDenied(tmproot)` is refused (`gemini: the test command needs "<real>", which lives under <place> — the test profile does not read it; install the toolchain elsewhere`) unless it lies in `copy` or the base `NODE` regex matches it; the call site passes `copy: run.clone`.

**Files:** modify `units/gemini/test-run.mjs:989–1053`; `units/gemini/test.mjs:616`; create `test/honest-runs-reach.test.mjs`; modify `test/tester-neon-t7-8.test.mjs:726`; append one row to `test/gemini-test.test.mjs`.

- [ ] **Step 1: the rows.** Create `test/honest-runs-reach.test.mjs`:
```js
/**
 * omelette-fleet :: test/honest-runs-reach.test.mjs
 * honest-runs C: a toolchain under a place the test profile denies reading is refused before a turn is spent, but for
 * what the profile re-allows after its deny (this run's copy, the server's own node prefix); a program under the home
 * is the reach's to re-allow, wherever the home lies.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { nodeEnv, tempReadRoot } from '../core/seatbelt.mjs';
import { toolchainReach } from '../units/gemini/test-run.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'honest-reach-')));
after(() => rmSync(BASE, { recursive: true, force: true }));
const TMPROOT = realpathSync(tmpdir());
const HOME = join(BASE, 'home');
mkdirSync(HOME);
/** An executable file at `rel` under BASE, its parents made; its path. */
const file = (rel) => {
  const p = join(BASE, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, '#!/bin/sh\n', { mode: 0o755 });
  return p;
};
const FLEET_NODE = nodeEnv({ home: HOME, prefix: '/opt/fleet-node', binary: '/opt/fleet-node/bin/node' });
const SAME = { node: FLEET_NODE.OMELETTE_REPRO_NODE, up: FLEET_NODE.OMELETTE_REPRO_NODEUP };
const needs = (real, place) => `gemini: the test command needs ${JSON.stringify(real)}, which lives under ${place} — the test profile does not read it; install the toolchain elsewhere`;

test('toolchainReach refuses a program outside the home under the temp read root, naming it and the place', () => {
  const prog = file('tools/run');
  assert.throws(() => toolchainReach({ home: HOME, binaries: [prog], base: FLEET_NODE, tmproot: TMPROOT }), { message: needs(prog, tempReadRoot(TMPROOT)) });
});

test('toolchainReach refuses one under /private/tmp, naming /private/tmp', { skip: process.platform !== 'darwin' }, () => {
  const dir = realpathSync(mkdtempSync('/private/tmp/honest-reach-'));
  try {
    const prog = join(dir, 'run');
    writeFileSync(prog, '#!/bin/sh\n', { mode: 0o755 });
    assert.throws(() => toolchainReach({ home: HOME, binaries: [prog], base: FLEET_NODE, tmproot: TMPROOT }), { message: needs(prog, '/private/tmp') });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('toolchainReach passes what the profile re-allows after its deny: a program in this run\'s copy, and one in the server\'s own node prefix', () => {
  const copy = join(BASE, 'run-x', 'clone');
  const runner = file('run-x/clone/node_modules/.bin/runner');
  assert.deepEqual(toolchainReach({ home: HOME, binaries: [runner], base: FLEET_NODE, copy, tmproot: TMPROOT }), SAME);
  assert.throws(() => toolchainReach({ home: HOME, binaries: [runner], base: FLEET_NODE, tmproot: TMPROOT }), { message: needs(runner, tempReadRoot(TMPROOT)) }, 'the exemption is the copy\'s, not the temp root\'s');
  const prefix = join(BASE, 'fleet-node');
  const node = file('fleet-node/bin/node');
  const own = nodeEnv({ home: HOME, prefix, binary: node });
  assert.deepEqual(toolchainReach({ home: HOME, binaries: [node], base: own, tmproot: TMPROOT }), { node: own.OMELETTE_REPRO_NODE, up: own.OMELETTE_REPRO_NODEUP });
});

test('toolchainReach leaves a program under the home to the reach, wherever the home lies', () => {
  const tool = file('home/.local/share/t/bin/tool');
  const reach = toolchainReach({ home: HOME, binaries: [tool], base: FLEET_NODE, tmproot: TMPROOT });
  assert.ok(new RegExp(reach.node).test(tool), reach.node);
});
```
`test/tester-neon-t7-8.test.mjs:726`, old: `  assert.deepEqual(toolchainReach({ home, binaries: [join(home, 'bin', 'leaves'), join(root, 'outside', 'plain'), join(home, 'missing'), null, undefined], base }), same);`
new: `  assert.deepEqual(toolchainReach({ home, binaries: [join(home, 'bin', 'leaves'), '/usr/bin/true', join(home, 'missing'), null, undefined], base }), same);` — `root` lies under the temp root, where a binary outside the home is now refused (this file's own rows above); `/usr/bin/true` keeps the class «a binary outside the home adds nothing». The `outside/plain` file the row writes stays unused.

Append to `test/gemini-test.test.mjs`:
```js

// honest-runs C: the runner a call names through deps lives in the copy, under the temp root, and the profile re-allows it.
test('a test program named through deps lives in the copy, under the temp root, and is not refused', STUB_ROW, async () => {
  const w = toolWorld({ ignored: ['tools'], untracked: { 'tools/run.sh': '#!/bin/sh\necho ran\n' }, stub: scripted({ agy: [agyOk()] }) });
  const r = await w.call({ deps: ['tools'], testCommand: ['tools/run.sh'] });
  assert.equal(r.isError, undefined, r.text);
  const [run] = w.spawns.filter((o) => !isAgy(o));
  assert.equal(run.args[0], join(run.cwd, 'tools', 'run.sh'));
});
```
- [ ] **Step 2: run, expect failures.** `npm run test:file -- test/honest-runs-reach.test.mjs test/tester-neon-t7-8.test.mjs test/gemini-test.test.mjs` — failing: the refusal rows of the new file (the first, the second on macOS, and the third, whose second assertion expects a refusal). The t7-8 row and the gemini-test row pass before and after: they pin the classes the change must not touch.
- [ ] **Step 3: implement.** `units/gemini/test-run.mjs`, `toolchainReach`'s doc (1005–1008), old:
```
 * A binary that does not resolve, or resolves outside the home, adds nothing;
 * one that resolves under `/Volumes` or `/Users/Shared`, which profile B denies
 * reading, is refused — the one place every binary of the test command passes.
```
new:
```
 * A binary that does not resolve, or resolves outside the home, adds nothing;
 * one that resolves under `/Volumes` or `/Users/Shared`, which profile B denies
 * reading, is refused — the one place every binary of the test command passes —
 * and so is one outside the home under any other place readDenied(`tmproot`)
 * lists (the temp read root, `/private/tmp`, `/private/var/tmp`), but for one in
 * `copy` (this run's copy, which the profile re-allows after its deny: a runner
 * named through `deps`) and one the base NODE regex matches (the server's own
 * node prefix, re-allowed by NODE) (spec C).
```
and in the `@param`, `{{home: string, binaries: string[], base?: …}}` gains `, copy?: string|null, tmproot?: string`. Lines 1018–1036, old:
```js
export function toolchainReach({ home, binaries, base = nodeEnv({ home }) }) {
  const realHome = realpathSync(home);
```
new:
```js
export function toolchainReach({ home, binaries, base = nodeEnv({ home }), copy = null, tmproot = realpathSync(tmpdir()) }) {
  const realHome = realpathSync(home);
  const realCopy = copy === null ? null : realpathSync(copy);
  const baseNode = new RegExp(base.OMELETTE_REPRO_NODE);
  const denied = readDenied(tmproot);
```
and old:
```js
    if (!within(real, realHome) || real === realHome) continue;
```
new:
```js
    if (real === realHome) continue;
    if (!within(real, realHome)) {
      const place = denied.find((d) => within(real, d));
      if (place !== undefined && !(realCopy !== null && within(real, realCopy)) && !baseNode.test(real)) {
        throw new Error(`gemini: the test command needs ${JSON.stringify(real)}, which lives under ${place} — the test profile does not read it; install the toolchain elsewhere`);
      }
      continue;
    }
```
`units/gemini/test.mjs:616`, old: `    reach = toolchainReach({ home, binaries: [program, ...(needs.interpreter ? [needs.interpreter] : []), ...venvs] });`
new: `    reach = toolchainReach({ home, binaries: [program, ...(needs.interpreter ? [needs.interpreter] : []), ...venvs], copy: run.clone });`
- [ ] **Step 4: run, expect green.** The same command: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: gemini_test refuses a test toolchain under a place its profile does not read" -m "A program, interpreter or venv binary outside the home under the temp root, /private/tmp or /private/var/tmp failed inside the sandbox with no explanation. It is refused before a turn is spent, in the sentence the shared places get; this run's copy and the server's own node prefix stay readable and are not refused." -m "$TRAILERS"`

## Task 11 — a `PATH` entry under a denied place is left off

Coder: `omelette-coder-medium` — the code, the new rows and the two rewritten rows are printed. After Task 10.

**Consumes:** `testPath` (`units/gemini/test-run.mjs:608`), `readDenied`, `within`, `isAbsolute`; the lookup in `runGeminiTest` (`units/gemini/test.mjs:607`).
**Produces:** `export function pathWithoutDenied(inherited: string, { tmproot = realpathSync(tmpdir()) } = {}): string`; `testPath({ program, home, inherited, extra, tmproot = realpathSync(tmpdir()) })`; `runGeminiTest` resolves the program and its needs with `{ ...process.env, PATH: pathWithoutDenied(process.env.PATH || '') }`.

**Files:** modify `units/gemini/test-run.mjs:594–626`; `units/gemini/test.mjs:81–83`, `:607`; create `test/honest-runs-path.test.mjs`; modify `test/gemini-test-kernel.test.mjs:302`, `:304`; `test/tester-neon-t7-8.test.mjs:564`, `:565`, `:568`, `:574`, `:576`; rewrite `test/tester-neon-fixround.test.mjs:619–630` and `test/tester-neon-t11-12.test.mjs:715–725`.

- [ ] **Step 1: the new rows.** Create `test/honest-runs-path.test.mjs`:
```js
/**
 * omelette-fleet :: test/honest-runs-path.test.mjs
 * honest-runs C: an inherited PATH entry under a place the test profile denies reading is dropped by its spelling or
 * its real path — from the program's lookup (pathWithoutDenied) and from the test command's PATH (testPath) — neither
 * left nor refused. A temp root of the rows' own stands in for the server's.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathWithoutDenied, testPath } from '../units/gemini/test-run.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'honest-path-')));
after(() => rmSync(BASE, { recursive: true, force: true }));

// The kept entries are system directories, never BASE's: BASE lies under the OS temp root, itself a denied place.
test('pathWithoutDenied drops an entry under a denied place by its spelling, and keeps every other as given', () => {
  const T = join(BASE, 'p-T');
  mkdirSync(join(T, 'bin'), { recursive: true });
  const outOfDenied = join(T, 'to-sbin');
  symlinkSync('/usr/sbin', outOfDenied);
  const inherited = [join(T, 'bin'), outOfDenied, '/usr/sbin', 'relative/bin', join(T, 'missing')].join(':');
  assert.equal(pathWithoutDenied(inherited, { tmproot: T }), ['/usr/sbin', 'relative/bin'].join(':'));
});

test('pathWithoutDenied drops an entry whose spelling is no denied place and whose real path is one: /tmp is /private/tmp', { skip: process.platform !== 'darwin' }, () => {
  assert.equal(pathWithoutDenied(['/tmp', '/usr/sbin'].join(':'), { tmproot: join(BASE, 'p-T2') }), '/usr/sbin');
});

test('testPath leaves an inherited entry under a denied place off the test command\'s PATH; the program\'s own directory and the ones it needs stay', () => {
  const T = join(BASE, 'tp-T');
  const home = join(BASE, 'tp-home');
  for (const d of [join(T, 'bin'), join(T, 'prog'), join(home, 'bin')]) mkdirSync(d, { recursive: true });
  const inherited = [join(T, 'bin'), join(home, 'bin'), '/usr/sbin'].join(':');
  assert.equal(testPath({ program: join(T, 'prog', 'run'), home, inherited, extra: [join(T, 'needs')], tmproot: T }),
    [join(T, 'prog'), join(T, 'needs'), '/usr/sbin', '/usr/bin', '/bin'].join(':'));
});
```
- [ ] **Step 2: the existing rows.** `test/gemini-test-kernel.test.mjs`: line 302 `testPath({ program, home, inherited })` → `testPath({ program, home, inherited, tmproot: '/nonexistent-temp-root' })`; line 304 `testPath({ program, home: homeLink, inherited: … })` → the same object with `, tmproot: '/nonexistent-temp-root'` added before its closing `}`. `test/tester-neon-t7-8.test.mjs`: on lines 564, 565, 568, 574 and 576, each `testPath({ … })` gains `, tmproot: '/nonexistent-temp-root'` before its closing `}` (line 575, `inherited: ''`, stays). Why: these rows' roots lie under this file's temp root (`TMPDIR` is its own base), whose entries are now dropped; a temp root elsewhere keeps the home rule they pin on its own (true while the OS temp root is not under `/private/tmp`, as on macOS's per-user layout — this harness's `TMPDIR` — and Linux's `/tmp`).

`test/tester-neon-fixround.test.mjs`, lines 619–630 (the title and the first half of the row, up to `  assert.deepEqual(runs(), before);` before `// agy itself`), old:
```js
test('1/2: a test program or an agy binary that lives under /Users/Shared is refused before any agy spawn, naming where it lives, and the run is removed', STUB_ROW, async () => {
  const shared = keep(realpathSync(mkdtempSync('/Users/Shared/neon-test-fix-')));
  const fakeNode = join(shared, 'node');
  writeFileSync(fakeNode, '#!/bin/sh\n');
  chmodSync(fakeNode, 0o755);
  const before = runs();
  const w = toolWorld({ stub: () => { throw new Error('no spawn may happen'); } });
  const r = await withEnv({ PATH: `${shared}:${process.env.PATH}` }, () => w.call());
  assert.equal(r.isError, true, r.text);
  assert.ok(r.text.includes(`which lives under /Users/Shared`) && r.text.includes(JSON.stringify(fakeNode)), r.text);
  assert.equal(w.spawns.length, 0);
  assert.deepEqual(runs(), before);
```
new:
```js
test('1/2: a node under /Users/Shared first on PATH shadows nothing: the entry is left off the lookup and the test command\'s PATH, and the call goes on; an agy binary there is refused before any agy spawn, naming where it lives, and the run is removed', STUB_ROW, async () => {
  const shared = keep(realpathSync(mkdtempSync('/Users/Shared/neon-test-fix-')));
  const fakeNode = join(shared, 'node');
  writeFileSync(fakeNode, '#!/bin/sh\n');
  chmodSync(fakeNode, 0o755);
  const before = runs();
  const w = toolWorld({ stub: rounds({ agy: [() => agyOk({ response: 'wrote a test\nDONE' })] }) });
  const r = await withEnv({ PATH: `${shared}:${process.env.PATH}` }, () => w.call());
  assert.equal(r.isError, undefined, r.text);
  const [run] = w.spawns.filter((o) => !isAgy(o));
  assert.notEqual(run.args[0], fakeNode, 'the shadowing node is not the program');
  assert.equal(run.extraEnv.PATH.split(':').includes(shared), false, run.extraEnv.PATH);
  assert.deepEqual(runs(), before);
```
(the agy half after it stays as it is).

`test/tester-neon-t11-12.test.mjs`, lines 715–725 (the whole row), old:
```js
test('a PATH directory of the work tree that holds the program\'s link is refused like a program in the work tree, before any spawn', STUB_ROW, async () => {
  const w = world({ stub: noSpawn });
  const bin = join(w.work, 'pathbin');
  mkdirSync(bin);
  symlinkSync(realpathSync(process.execPath), join(bin, 'node'));
  const r = await w.call({}, { PATH: `${bin}:${process.env.PATH}` });
  assert.equal(r.isError, true);
  assert.ok(r.text.includes(`needs ${JSON.stringify(bin)}, which is in the work tree`), r.text);
  assert.equal(w.spawns.length, 0);
  assert.deepEqual(runs(), []);
});
```
new:
```js
// honest-runs C: this file's work trees lie under its temp root, a place the profile denies; a PATH directory there is
// dropped before the lookup, so the work-tree refusal (resolveProgram's, pinned in its own rows) is not reached.
test('a PATH directory of a work tree under the temp root that holds a node link is dropped: the program is the next node, the test command\'s PATH does not name it', STUB_ROW, async () => {
  const w = world({ stub: scripted({ agy: [agyOk()] }) });
  const bin = join(w.work, 'pathbin');
  mkdirSync(bin);
  symlinkSync(realpathSync(process.execPath), join(bin, 'node'));
  const r = await w.call({}, { PATH: `${bin}:${process.env.PATH}` });
  assert.equal(r.isError, undefined, r.text);
  const [run] = w.spawns.filter((o) => !isAgy(o));
  assert.equal(run.extraEnv.PATH.split(':').includes(bin), false, run.extraEnv.PATH);
  assert.deepEqual(runs(), []);
});
```
- [ ] **Step 3: run, expect failures.** `npm run test:file -- test/honest-runs-path.test.mjs test/gemini-test-kernel.test.mjs test/tester-neon-t7-8.test.mjs test/tester-neon-fixround.test.mjs test/tester-neon-t11-12.test.mjs` — `test/honest-runs-path.test.mjs` does not load (`pathWithoutDenied` is not exported yet); the two rewritten rows fail (today the shared node is resolved and refused, and the work tree's `pathbin` refused); the `tmproot` rows pass already (today's code ignores the key).
- [ ] **Step 4: implement.** `units/gemini/test-run.mjs`, before `testPath`'s doc (line 594), insert:
```js
/**
 * An inherited PATH without its entries under a place the test profile denies
 * reading (readDenied(`tmproot`): the temp read root, `/private/tmp`,
 * `/private/var/tmp`, `/Volumes`, `/Users/Shared`), by spelling or by real path
 * — under repro.sb a same-named file there shadows the one after it and fails
 * `Operation not permitted`, and a spelling through a link there ends node's
 * search with EPERM (spec C). The lookup of a bare program name uses it, so the
 * program the test command runs is one the profile reads. An entry that is not
 * absolute, or does not resolve, is kept as given: locateBin reads absolute
 * entries only.
 * @returns {string}
 */
export function pathWithoutDenied(inherited, { tmproot = realpathSync(tmpdir()) } = {}) {
  const places = readDenied(tmproot);
  const under = (p) => places.some((d) => within(p, d));
  return String(inherited ?? '').split(':').filter((entry) => {
    if (!entry || !isAbsolute(entry)) return true;
    if (under(entry)) return false;
    try { return !under(realpathSync(entry)); } catch { return true; }
  }).join(':');
}

```
`testPath`'s doc: the clause `each entry of \`inherited\` that is absolute and resolves, kept only when neither its spelling nor its real path is the home or under it (the home as given and resolved);` becomes `each entry of \`inherited\` that is absolute and resolves, kept only when neither its spelling nor its real path is the home or under it (the home as given and resolved), nor under a place readDenied(\`tmproot\`) lists (pathWithoutDenied's rule);`, and the `@param` gains `tmproot?: string`. Lines 608–622, old:
```js
export function testPath({ program, home, inherited = process.env.PATH || '', extra = [] }) {
  const homes = [home];
  try { homes.push(realpathSync(home)); } catch { /* the spelling alone */ }
  const under = (p) => homes.some((h) => p === h || p.startsWith(h.endsWith('/') ? h : `${h}/`));
```
new:
```js
export function testPath({ program, home, inherited = process.env.PATH || '', extra = [], tmproot = realpathSync(tmpdir()) }) {
  const homes = [home];
  try { homes.push(realpathSync(home)); } catch { /* the spelling alone */ }
  const under = (p) => homes.some((h) => p === h || p.startsWith(h.endsWith('/') ? h : `${h}/`));
  const places = readDenied(tmproot);
  const denied = (p) => places.some((d) => within(p, d));
```
and old: `    if (under(entry) || under(real)) continue;` new: `    if (under(entry) || under(real) || denied(entry) || denied(real)) continue;`

`units/gemini/test.mjs`, the import from `./test-run.mjs` (lines 80–83): add `pathWithoutDenied` after `parsePrograms` (`WALK_MAX, checkDeps, checkTestCommand, copyDeps, discardRun, findRunLink, parsePrograms, pathWithoutDenied, prepareTestRun, …`). Line 607, old: `    const env = process.env;` new:
```js
    // The lookup leaves out what the test profile cannot read: a same-named program there would shadow the one after it.
    const env = { ...process.env, PATH: pathWithoutDenied(process.env.PATH || '') };
```
- [ ] **Step 5: run, expect green.** The same command: `# fail 0` (the kernel rows run where `sandbox-exec` can).
- [ ] **Step 6: report the diff.**

The session's commit: `git commit -m "fix: gemini_test leaves a PATH entry under a denied place off the lookup and the test command's PATH" -m "An inherited entry under the temp root, /private/tmp, /Volumes or /Users/Shared stayed on the PATH: a same-named file there shadowed the working one and failed with Operation not permitted. It is now dropped, as one under the home is, and the program is looked up without it." -m "$TRAILERS"`

## Task 12 — a node under `<temp root>/omelette-` is refused

Coder: `omelette-coder-medium` — six lines and one row.

**Consumes:** `assertNodeReach({ home, prefix, binary, tmproot })` (`core/seatbelt.mjs:167`); `repro.sb:74` · `(deny file-read* (regex (string-append "^" (param "TMPROOT") "/omelette-")))`, which follows the `NODE` allow at `:52`.
**Produces:** `assertNodeReach` refuses a prefix or binary that starts with `<tmproot>/omelette-`.

**Files:** modify `core/seatbelt.mjs:156–176`; append one row to `test/honest-runs-reach.test.mjs`.

- [ ] **Step 1: the row.** Append to `test/honest-runs-reach.test.mjs`:
```js

// honest-runs C: the one place the repro profile denies after its NODE allow.
import { assertNodeReach } from '../core/seatbelt.mjs';

test('assertNodeReach refuses a node whose prefix lies under <temp root>/omelette-: the profile denies it there after allowing node\'s own; elsewhere under the temp root it passes', () => {
  const home = '/Users/x';
  const T = '/private/var/folders/ab/cd0/T';
  for (const prefix of [`${T}/omelette-x`, `${T}/omelette-gemini-test/node/v20`]) {
    assert.throws(() => assertNodeReach({ home, prefix, binary: `${prefix}/bin/node`, tmproot: T }), {
      message: `the node this server runs on has its prefix at ${JSON.stringify(prefix)}, under ${T}/omelette-* — the sandbox profile denies reading every omelette-* directory of the temp root after it allows node's own, so node cannot read its prefix and npm does not start; run the fleet on a node installed elsewhere`,
    }, prefix);
  }
  for (const prefix of [`${T}/node`, `${T}/omelettex`, `${T}/x/omelette-y`]) {
    assert.equal(assertNodeReach({ home, prefix, binary: `${prefix}/bin/node`, tmproot: T }), undefined, prefix);
  }
});
```
- [ ] **Step 2: run, expect failure.** `npm run test:file -- test/honest-runs-reach.test.mjs` — `# fail 1`: the new row (today such a prefix passes).
- [ ] **Step 3: implement.** In `assertNodeReach`'s doc (156–166), before `The message names the prefix and the place.` insert `A prefix (or binary) under \`<tmproot>/omelette-\` is refused too: repro.sb denies every omelette-* directory of the temp root after its NODE allow, so node runs a script there but cannot read its prefix, and npm does not start (measured, spec C).` After line 167 (the signature), insert:
```js
  const omelette = `${tmproot}/omelette-`;
  if (prefix.startsWith(omelette) || binary.startsWith(omelette)) {
    throw new Error(`the node this server runs on has its prefix at ${JSON.stringify(prefix)}, under ${tmproot}/omelette-* — the sandbox profile denies reading every omelette-* directory of the temp root after it allows node's own, so node cannot read its prefix and npm does not start; run the fleet on a node installed elsewhere`);
  }
```
- [ ] **Step 4: run, expect green.** `npm run test:file -- test/honest-runs-reach.test.mjs test/seatbelt-read.test.mjs test/tester-repro-read-fix.test.mjs test/gemini-test.test.mjs`: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: a server node under <temp root>/omelette- is refused before the run is made" -m "The repro profile denies every omelette-* directory of the temp root after it allows the node's own directories: such a node passed the reach check, ran a script, and could not read its prefix, so npm could not start." -m "$TRAILERS"`

## Task 13 — the wrapper's helpers get `PATH` and the run's variables only

Coder: `omelette-coder-medium` — one line, two doc sentences and one row. Independent of Tasks 2–12.

**Consumes:** `extraEnv` and `childEnv` in `reproOnce` (`units/mistral/adapter.mjs:672–693`); `profileCheck`, `fixModes`, `clearRun` (`units/mistral/repro.mjs:141–167`); the mistral test world's `syncStub` (`test/mistral-repro.test.mjs:127`).
**Produces:** `const childEnv = { PATH: '/usr/bin:/bin', ...extraEnv };`.

**Files:** modify `units/mistral/adapter.mjs:637–639`, `:692–693`; `units/mistral/repro.mjs:158–164`; append one row to `test/mistral-repro.test.mjs`.

- [ ] **Step 1: the row.** Append to `test/mistral-repro.test.mjs`:
```js

// honest-runs D: the wrapper's check, chmod and rm get PATH and the run's variables only — nothing of the server's.
test('the wrapper\'s helpers get PATH and the run\'s variables only: no MISTRAL_API_KEY, nothing else of the server\'s', { skip: !DARWIN }, async () => {
  const seen = [];
  const w = world({ syncStub: (_bin, _args, opts) => { seen.push(opts.env); return { status: 0, signal: null, stderr: Buffer.from('') }; } });
  const r = await withEnv({ OMELETTE_ALLOW_REPRO: '1', HOME: w.home, MISTRAL_API_KEY: 'sk-server-key', OMELETTE_SERVER_ONLY: 'x' }, () => w.call());
  assert.equal(r.isError, undefined, r.text);
  assert.equal(seen.length, 1, 'the profile check, once');
  const env = seen[0];
  assert.equal(env.PATH, '/usr/bin:/bin');
  assert.equal('MISTRAL_API_KEY' in env, false);
  assert.equal('OMELETTE_SERVER_ONLY' in env, false);
  assert.deepEqual(Object.keys(env).sort(), [
    'HOME', 'OMELETTE_FLEET_HOME', 'OMELETTE_REPRO_CLONE', 'OMELETTE_REPRO_NODE', 'OMELETTE_REPRO_NODEUP', 'OMELETTE_REPRO_OUT', 'OMELETTE_REPRO_RUN',
    'OMELETTE_REPRO_RUNS', 'OMELETTE_REPRO_RUNUP', 'OMELETTE_REPRO_SRC', 'OMELETTE_REPRO_TMP', 'OMELETTE_REPRO_TMPREAD', 'OMELETTE_REPRO_TMPROOT', 'PATH', 'TMPDIR', 'VIBE_HOME',
  ].sort());
});
```
- [ ] **Step 2: run, expect failure.** `npm run test:file -- test/mistral-repro.test.mjs` — `# fail 1` on macOS: the new row (today the check's env is the server's whole env).
- [ ] **Step 3: implement.** `units/mistral/adapter.mjs` lines 692–693, old:
```js
    // The env of the wrapper's check, chmod -R and rm -rf: the spawn's (HOME is the operator's), so the same profile stands.
    const childEnv = { ...process.env, ...extraEnv };
```
new:
```js
    // The env of the wrapper's check, chmod -R and rm -rf: PATH and the run's variables, nothing of the server's (spec D),
    // as gemini_test's helpers get — the wrapper reads HOME and OMELETTE_*; MISTRAL_API_KEY then reaches no child of the unit.
    const childEnv = { PATH: '/usr/bin:/bin', ...extraEnv };
```
Lines 637–639 of `reproOnce`'s doc, old: `` * exits. Before Vibe, `/usr/bin/true` runs once through the wrapper with the`` / `` * server's env and the run's variables (profileCheck): a profile that does not load refuses the call, and the`` → new: `` * exits. Before Vibe, `/usr/bin/true` runs once through the wrapper with`` / `` * PATH=/usr/bin:/bin and the run's variables (profileCheck): a profile that does not load refuses the call, and the``. `units/mistral/repro.mjs` lines 159–160, old: `` * environment fixModes hands it (the server's own plus the run's variables), so the wrapper hands sandbox-exec the very parameters and`` → new: `` * environment fixModes hands it (PATH=/usr/bin:/bin and the run's variables, nothing of the server's), so the wrapper hands sandbox-exec the very parameters and``.
- [ ] **Step 4: run, expect green.** `npm run test:file -- test/mistral-repro.test.mjs test/mistral-repro-tester.test.mjs test/review-fix-tester.test.mjs test/billing-scrub-1.7.2.test.mjs`: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: mistral_security_repro's wrapper helpers get PATH and the run's variables, not the server's environment" -m "The profile check, chmod and rm ran with the server's whole environment, MISTRAL_API_KEY included: the one place a child of the unit got it. They need only what the wrapper reads." -m "$TRAILERS"`

## Task 14 — the wrapper opens `#!/bin/bash -p`

Coder: `omelette-coder-medium` — one word, one header sentence and one row. After Task 1's P2. Independent of Tasks 2–12.

**Consumes:** `renderWrapper({ profile, home })` (`units/mistral/home.mjs:203`); the wrapper's env shape (`test/mistral-home.test.mjs:330–340`).
**Produces:** the first line of both rendered wrappers, `#!/bin/bash -p`.

**Files:** modify `units/mistral/home.mjs:216` and the header at `:26`; append one row to `test/mistral-home.test.mjs`.

- [ ] **Step 1: the row.** Append to `test/mistral-home.test.mjs`:
```js

// honest-runs D: the wrapper cannot be steered by what it inherits. Probed with bash 3.2.57 (spec, What was probed): without
// -p, SHELLOPTS=xtrace and BASH_ENV each print another first line, and an exported function named exec never reaches
// sandbox-exec; with -p all three print sandbox-exec's own line first. The profile is never written, so it cannot load.
test('both wrappers open #!/bin/bash -p; with SHELLOPTS, BASH_ENV or an exported function named exec, a profile that cannot load still answers sandbox-exec\'s own line first, exit 65', { skip: process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec') }, () => {
  for (const profile of ['review', 'repro']) assert.equal(renderWrapper({ profile, home: '/x' }).split('\n')[0], '#!/bin/bash -p', profile);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-p-')));
  const [clone, tmpd, fleet, out, home] = ['clone', 'tmp', 'fleet', 'out', 'home'].map((n) => join(dir, n));
  for (const d of [clone, tmpd, fleet, out, home]) mkdirSync(d);
  const wrapper = join(dir, 'shell.sh');
  writeFileSync(wrapper, renderWrapper({ profile: 'repro', home: fleet }));
  chmodSync(wrapper, 0o700);
  const benv = join(dir, 'benv.sh');
  writeFileSync(benv, 'echo steered-by-BASH_ENV >&2\n');
  const full = {
    PATH: '/usr/bin:/bin', HOME: home, OMELETTE_REPRO_CLONE: clone, OMELETTE_REPRO_TMP: tmpd, OMELETTE_FLEET_HOME: fleet, OMELETTE_REPRO_OUT: out,
    OMELETTE_REPRO_RUNS: dir, OMELETTE_REPRO_RUN: dir, OMELETTE_REPRO_TMPROOT: dir, OMELETTE_REPRO_SRC: join(dir, 'src'), OMELETTE_REPRO_NODE: join(dir, 'node'),
    OMELETTE_REPRO_NODEUP: NODEUP_NONE, OMELETTE_REPRO_TMPREAD: dir, OMELETTE_REPRO_RUNUP: RUNUP_NONE,
  };
  for (const [name, value] of [['SHELLOPTS', 'xtrace'], ['BASH_ENV', benv], ['BASH_FUNC_exec%%', '() { echo steered-by-a-function >&2; }']]) {
    const r = spawnSync(wrapper, ['-c', 'exec /usr/bin/true'], { env: { ...full, [name]: value }, timeout: 5_000 });
    assert.equal(r.status, 65, `${name}: ${r.stderr}`);
    assert.match(r.stderr.toString().split('\n')[0], /^sandbox-exec: /, name);
  }
});
```
- [ ] **Step 2: run, expect failure.** `npm run test:file -- test/mistral-home.test.mjs` — `# fail 1` on macOS: the new row (today's first line is `#!/bin/bash`, and the three variables steer it).
- [ ] **Step 3: implement.** `units/mistral/home.mjs:216`, old: `    '#!/bin/bash',` new: `    '#!/bin/bash -p',`. In the header's `shell.sh` paragraph (line 26), after `the shell every \`bash\` command runs through.` insert ` It opens \`#!/bin/bash -p\`: bash reads no \`BASH_ENV\`, honours no \`SHELLOPTS\` and imports no function from its environment, so nothing it inherits changes what reaches \`sandbox-exec\` (spec D).`
- [ ] **Step 4: run, expect green.** `npm run test:file -- test/mistral-home.test.mjs test/mistral-home-tester.test.mjs test/mistral-repro.test.mjs`: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: the Mistral wrappers open #!/bin/bash -p, so nothing they inherit steers them" -m "With SHELLOPTS=xtrace or BASH_ENV in its environment the wrapper's first stderr line was not sandbox-exec's, and with an exported function named exec sandbox-exec was never reached: a profile that did not load passed the check. -p ignores all three; no list of names." -m "$TRAILERS"`

## Task 15 — the profile before the wrapper

Coder: `omelette-coder-medium` — four lines and one row. After Task 14 (same file).

**Consumes:** `ensureHome` (`units/mistral/home.mjs:287–315`).
**Produces:** the repro home's files written in the order `config.toml`, `repro.sb`, `shell.sh`.

**Files:** modify `units/mistral/home.mjs:87–92` (header), `:293–297`; append one row to `test/mistral-home-tester.test.mjs`.

- [ ] **Step 1: the row.** Append to `test/mistral-home-tester.test.mjs`:
```js

// honest-runs D: a new wrapper never stands beside an old profile; for one writer an old wrapper beside a new profile fails closed.
test('ensureHome writes the repro profile before the wrapper: a profile it cannot write leaves the older wrapper in place', () => {
  const home = tmp('omelette-mistral-order-');
  const lines = [];
  const { dir } = ensureHome({ home, profile: 'repro', log: (l) => lines.push(l) });
  assert.deepEqual(lines, ['config.toml', 'repro.sb', 'shell.sh'].map((n) => `mistral: rendered ${join(dir, n)}`));
  writeFileSync(join(dir, 'shell.sh'), '#!/bin/bash\n# an older wrapper\n');
  rmSync(join(dir, 'repro.sb'));
  mkdirSync(join(dir, 'repro.sb'));
  assert.throws(() => ensureHome({ home, profile: 'repro' }), (e) => e.message.includes('repro.sb'));
  assert.equal(readFileSync(join(dir, 'shell.sh'), 'utf8'), '#!/bin/bash\n# an older wrapper\n');
});
```
- [ ] **Step 2: run, expect failure.** `npm run test:file -- test/mistral-home-tester.test.mjs` — `# fail 1`: the new row.
- [ ] **Step 3: implement.** Lines 293–297, old:
```js
  const files = [
    ['config.toml', Buffer.from(renderVibeConfig({ models, profile, home, version })), 0o600],
    ['shell.sh', Buffer.from(renderWrapper({ profile, home })), 0o700],
  ];
  if (profile === 'repro') files.push(['repro.sb', Buffer.from(REPRO_PROFILE, 'utf8'), 0o600]);
```
new:
```js
  const files = [['config.toml', Buffer.from(renderVibeConfig({ models, profile, home, version })), 0o600]];
  // The profile before the wrapper (spec D): a new wrapper never stands beside an old profile, and for one writer an
  // old wrapper beside a new profile fails closed. Two servers of different versions on one home rest on the check.
  if (profile === 'repro') files.push(['repro.sb', Buffer.from(REPRO_PROFILE, 'utf8'), 0o600]);
  files.push(['shell.sh', Buffer.from(renderWrapper({ profile, home })), 0o700]);
```
In the header (line 87), `Rendering is \`ensureHome\`: before every spawn, a file whose bytes differ (a` becomes `Rendering is \`ensureHome\`: before every spawn, in the order config, profile, wrapper, a file whose bytes differ (a`.
- [ ] **Step 4: run, expect green.** `npm run test:file -- test/mistral-home-tester.test.mjs test/mistral-home.test.mjs`: `# fail 0`.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: the repro home's profile is written before its wrapper" -m "ensureHome wrote the new wrapper first: a failure between the two left a new wrapper beside an old profile. In this order an old wrapper beside a new profile fails closed." -m "$TRAILERS"`

## Task 16 — the reading of the newest archived handoff

Coder: `omelette-coder-medium` — the code and the rows are printed. Independent of Tasks 2–15.

**Consumes:** `handoffOffsets(text)` (`core/ledger.mjs:688`), `LEDGER_FILE` (`:20`), `isFleetHome` (`:79`), `READ_FLAGS` (`:382`); the fixture `project`, `ledger` (`test/fixtures/ledger-1.7.3.mjs`).
**Produces:** `export function handoffStamp(line: string): { date: string, time: string | null, title: string } | null`; `export function newerArchivedHandoff(projectDir: string, { shown = null, env = process.env } = {}): { name: string, date: string, time: string | null, title: string } | null`; `export const ARCHIVE_LEDGERS_READ = 20`.

**Files:** modify `core/ledger.mjs` (insert after `handoffOffsets`, line 706); create `test/ledger-newer-handoff.test.mjs`.

- [ ] **Step 1: the rows.** Create `test/ledger-newer-handoff.test.mjs`:
```js
/**
 * omelette-fleet :: test/ledger-newer-handoff.test.mjs
 * honest-runs E, the reading: the last handoff of the archived ledgers, later than the handoff the print shows — by
 * date, then HH:MM; a missing time 00:00 on the shown side and 23:59 on the archived side; a tie counts — read from the
 * newest twenty archived ledgers by modification time, each from its last MiB, archive/ by lstat.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { handoffStamp, newerArchivedHandoff } from '../core/ledger.mjs';
import { ledger, project } from './fixtures/ledger-1.7.3.mjs';

/** An archived ledger whose last handoff heading is `heading`, its mtime `at` when given. */
const archived = (p, name, heading, at) => {
  const path = p.write(`.omelette/archive/${name}`, ledger('feat/gone', heading, 'state', 'closed 2026-12-05T21:10:00.000Z by sweep — 0 binding rulings → .omelette/decisions.md'));
  if (at) utimesSync(path, at, at);
  return path;
};
const day = (n) => new Date(Date.UTC(2026, 11, 1) + n * 86_400_000);

test('handoffStamp reads the heading\'s date, time and title; a heading with no date is none', () => {
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05 21:03 — release out)'), { date: '2026-12-05', time: '21:03', title: 'release out' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05 — no time)'), { date: '2026-12-05', time: null, title: 'no time' });
  assert.deepEqual(handoffStamp('## handoff (2026-12-05 21:03Z - utc (with parens))'), { date: '2026-12-05', time: '21:03Z', title: 'utc (with parens)' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05)'), { date: '2026-12-05', time: null, title: '' });
  for (const none of ['## Handoff', '## Handoff (2026-12-051 - x)', '## Handoffs (2026-12-05)', 'text']) assert.equal(handoffStamp(none), null, none);
});

test('the spec\'s first fixture, same day: by HH:MM; with no times the shown counts 00:00 and the archived 23:59; a tie counts', () => {
  const p = project({ git: false });
  archived(p, 'ledger-gate.md', '## Handoff (2026-12-05 21:03 — gate-tells merged)');
  const found = { name: 'ledger-gate.md', date: '2026-12-05', time: '21:03', title: 'gate-tells merged' };
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 15:00 — lane)' }), found);
  assert.equal(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 21:30 — lane)' }), null);
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 21:03 — lane)' }), found, 'a tie');
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 — lane)' }), found, 'the shown date alone is 00:00');
  const q = project({ git: false });
  archived(q, 'ledger-gate.md', '## Handoff (2026-12-05 — no time)');
  assert.deepEqual(newerArchivedHandoff(q.dir, { shown: '## Handoff (2026-12-05 23:58 — lane)' }), { name: 'ledger-gate.md', date: '2026-12-05', time: null, title: 'no time' }, 'the archived date alone is 23:59');
  assert.equal(newerArchivedHandoff(q.dir, { shown: '## Handoff (2026-12-06 — next day)' }), null);
  assert.equal(newerArchivedHandoff(q.dir, { shown: '## Handoff' }), null, 'a shown heading with no date: nothing to compare');
});

test('no handoff shown: the latest archived handoff by its stamp, whatever the files\' order', () => {
  const p = project({ git: false });
  archived(p, 'ledger-a.md', '## Handoff (2026-12-04 09:00 — a)', day(10));
  archived(p, 'ledger-b.md', '## Handoff (2026-12-05 08:00 — b)', day(1));
  archived(p, 'ledger-c.md', '## Handoff', day(20));
  assert.deepEqual(newerArchivedHandoff(p.dir), { name: 'ledger-b.md', date: '2026-12-05', time: '08:00', title: 'b' });
});

test('only the newest twenty archived ledgers by modification time are read', () => {
  const p = project({ git: false });
  archived(p, 'ledger-a00.md', '## Handoff (2026-12-31 — oldest file, latest stamp)', day(0));
  for (let i = 1; i <= 20; i++) archived(p, `ledger-a${String(i).padStart(2, '0')}.md`, `## Handoff (2026-12-${String(i).padStart(2, '0')} — ${i})`, day(i));
  assert.equal(newerArchivedHandoff(p.dir).name, 'ledger-a20.md');
  const path = join(p.dir, '.omelette', 'archive', 'ledger-a00.md');
  utimesSync(path, day(30), day(30));
  assert.equal(newerArchivedHandoff(p.dir).name, 'ledger-a00.md');
});

test('each archived ledger is read from its last MiB, its last handoff the one outside a fence', () => {
  const p = project({ git: false });
  const filler = Array.from({ length: 12_000 }, (_, i) => `- line ${i} ${'x'.repeat(90)}`);
  p.write('.omelette/archive/ledger-head.md', ledger('feat/gone', '## Handoff (2026-12-30 — above the last MiB)', ...filler));
  p.write('.omelette/archive/ledger-tail.md', ledger('feat/gone', ...filler, '## Handoff (2026-12-10 — at the end)', 'state'));
  p.write('.omelette/archive/ledger-fenced.md', ledger('feat/gone', '## Handoff (2026-12-09 — real)', 'state', '```', '## Handoff (2026-12-29 — quoted)', '```'));
  assert.deepEqual(newerArchivedHandoff(p.dir), { name: 'ledger-tail.md', date: '2026-12-10', time: null, title: 'at the end' });
});

test('archive/ and .omelette are taken by lstat: a link is not followed; a directory named like a ledger, or another name, is no ledger', () => {
  const p = project({ git: false });
  const elsewhere = project({ git: false });
  archived(elsewhere, 'ledger-x.md', '## Handoff (2026-12-05 21:03 — elsewhere)');
  symlinkSync(join(elsewhere.dir, '.omelette', 'archive'), join(p.dir, '.omelette', 'archive'));
  assert.equal(newerArchivedHandoff(p.dir), null);
  const q = project({ git: false });
  mkdirSync(join(q.dir, '.omelette', 'archive', 'ledger-dir.md'), { recursive: true });
  q.write('.omelette/archive/notes.md', '## Handoff (2026-12-05 — not a ledger name)\n');
  assert.equal(newerArchivedHandoff(q.dir), null);
});
```
- [ ] **Step 2: run, expect failure.** `npm run test:file -- test/ledger-newer-handoff.test.mjs` — the file does not load (`handoffStamp` is not exported yet).
- [ ] **Step 3: implement.** In `core/ledger.mjs`, after `handoffOffsets` (line 706), insert:
```js

/** The archived ledgers newerArchivedHandoff reads at most: the newest by modification time (spec E). */
export const ARCHIVE_LEDGERS_READ = 20;
/** One archived ledger is read at most this far, from its tail: the guard's print reads an open one so (LEDGER_READ_MAX). */
const ARCHIVE_TAIL_MAX = 1024 * 1024;
/** A handoff heading's stamp: its date, its HH:MM (a `Z` after it kept), and the rest of the line, which holds the title. */
const HANDOFF_STAMP = /^##[ \t]+handoff[ \t]*\([ \t]*(\d{4}-\d{2}-\d{2})(?:[ \t]+(\d{2}:\d{2}Z?))?(?![\d:])(.*)$/i;

/**
 * A handoff heading's date, time and title — `## Handoff (2026-12-05 21:03 — release out)` reads
 * `{ date: '2026-12-05', time: '21:03', title: 'release out' }` — or null for a heading with no date (as HANDOFF_DATE:
 * a date followed by a digit is none). `time` is null when the heading has none; the title is what follows the stamp,
 * a leading dash and the closing parenthesis taken off, '' when nothing is left.
 * @returns {{date:string, time:string|null, title:string}|null}
 */
export function handoffStamp(line) {
  const m = HANDOFF_STAMP.exec(String(line ?? ''));
  if (!m) return null;
  const title = m[3].replace(/^[ \t]*[—–-]+[ \t]*/, '').replace(/[ \t]*\)[ \t]*$/, '').trim();
  return { date: m[1], time: m[2] ?? null, title };
}

/** The key two stamps compare by: the date, then HH:MM, `missing` standing in for an absent time. */
const stampKey = (s, missing) => `${s.date} ${(s.time ?? missing).slice(0, 5)}`;

/** The last `max` bytes of a regular file as UTF-8, opening on a whole line (the guard's readTail) — or null. */
function readTailText(path, max) {
  try {
    if (!lstatSync(path).isFile()) return null;
    const fd = openSync(path, READ_FLAGS);
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) return null;
      const offset = Math.max(0, st.size - max);
      // One byte early: a tail that opens mid-line drops that line, the newline kept so the next one starts a line.
      const from = offset > 0 ? offset - 1 : 0;
      const length = st.size - from;
      if (!length) return '';
      const buf = Buffer.alloc(length);
      let text = buf.subarray(0, readSync(fd, buf, 0, length, from)).toString('utf8');
      if (offset > 0 && text[0] !== '\n') {
        const nl = text.indexOf('\n');
        text = nl < 0 ? '' : text.slice(nl);
      }
      return text;
    } finally { closeSync(fd); }
  } catch { return null; }
}

/**
 * Spec E: after a sweep moved a just-merged plan's ledger to `.omelette/archive/`, the start print no longer shows its
 * handoff. This names the latest last handoff among the archived ledgers — `ledger-*.md` directly in archive/, regular
 * files, the newest ARCHIVE_LEDGERS_READ by modification time, each read from its last MiB, its last heading read as
 * handoffOffsets reads it (a fenced one is text) — when it is later than `shown`, the heading of the handoff the print
 * shows: by date, then HH:MM, a missing time 00:00 for `shown` and 23:59 for the archived one, a tie counting as later.
 * `shown` null (the print shows none): the latest archived one. A `shown` with no date, an archived last heading with
 * no date, `.omelette` or archive/ not a directory by lstat (a link is not followed), the fleet home: nothing.
 * @param {string} projectDir
 * @param {{shown?: string|null, env?: object}} [o]
 * @returns {{name:string, date:string, time:string|null, title:string}|null}
 */
export function newerArchivedHandoff(projectDir, { shown = null, env = process.env } = {}) {
  const dir = join(projectDir, '.omelette');
  const archive = join(dir, 'archive');
  for (const d of [dir, archive]) {
    try {
      const st = lstatSync(d);
      if (st.isSymbolicLink() || !st.isDirectory()) return null;
    } catch { return null; }
  }
  if (isFleetHome(dir, env)) return null;
  let names;
  try { names = readdirSync(archive).filter((n) => LEDGER_FILE.test(n)); } catch { return null; }
  const files = [];
  for (const name of names) {
    try {
      const st = lstatSync(join(archive, name));
      if (st.isFile()) files.push({ name, mtimeMs: st.mtimeMs });
    } catch { /* gone since the listing */ }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  let best = null;
  for (const { name } of files.slice(0, ARCHIVE_LEDGERS_READ)) {
    const text = readTailText(join(archive, name), ARCHIVE_TAIL_MAX);
    if (!text) continue;
    const at = handoffOffsets(text).pop();
    if (at === undefined) continue;
    const stamp = handoffStamp(text.slice(at).split(/\r\n|[\n\r  ]/, 1)[0]);
    if (!stamp) continue;
    const key = stampKey(stamp, '23:59');
    if (!best || key > best.key) best = { name, ...stamp, key };
  }
  if (!best) return null;
  if (shown !== null) {
    const seen = handoffStamp(shown);
    if (!seen || best.key < stampKey(seen, '00:00')) return null;
  }
  return { name: best.name, date: best.date, time: best.time, title: best.title };
}
```
- [ ] **Step 4: run, expect green.** `npm run test:file -- test/ledger-newer-handoff.test.mjs test/ledger-sweep-1.7.3.test.mjs test/keep-clean-lane.test.mjs`: `# fail 0`; the new file's 7 tests pass.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "feat: core reads the latest handoff of the archived ledgers, later than the one shown" -m "A sweep at session start can archive the plan just merged, whose handoff is often the newest; the print lists the root again after it. This reading lets the guard point at it." -m "$TRAILERS"`

## Task 17 — the start print points at it

Coder: `omelette-coder-medium` — the code and the rows are printed. After Task 16. A template: after the merge the session re-renders this checkout's copy (`node bin/omelette-fleet.mjs rules --hooks`), not committed.

**Consumes:** `newerArchivedHandoff(cwd, { shown })` (Task 16); `ledgerSections` (`hooks/omelette-guard.mjs:3758`), `sessionStart` (`:3908`), `clean` (`:3260`), `isObject`; the rendered guard (`renderHookFile(HOOK_FILES[0], version, handoff, pkg)`, `core/rules.mjs:530`); `printed`, `project`, `ledger`, `PRINT_MARKER` (the fixture).
**Produces:** `NEWER_TITLE_MAX = 120`; `newerHandoffLine(mod, cwd, shown): string` (the line with its newline, or `''`); each `ledgerSections` entry gains `heading: string`.

**Files:** modify `hooks/omelette-guard.mjs`: 3746–3784 (`ledgerSections`), after 3848 (new function), 3850–3907 (doc), 3934–3938, 3956–3958; create `test/hooks-newer-handoff.test.mjs`.

- [ ] **Step 1: the rows.** Create `test/hooks-newer-handoff.test.mjs`:
```js
/**
 * omelette-fleet :: test/hooks-newer-handoff.test.mjs
 * honest-runs E, the print: after a sweep archived the plan just merged, the start print names a later handoff in
 * .omelette/archive/ in one line, first and inside the reserved slot; it stands alone when no open ledger has a
 * handoff; a guard beside a core without the reading prints nothing more than before.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { PRINT_MARKER, ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-newer-'));
after(() => rmSync(HOME, { recursive: true, force: true }));

function guard(pkg = ROOT) {
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-guard-newer-')), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.14.6', { enabled: true }, pkg));
  return path;
}
/** The guard's print on `clear` for the project at `dir`, less its marker line. */
function print(path, dir) {
  const r = spawnSync(process.execPath, [path], {
    input: JSON.stringify({ cwd: dir, hook_event_name: 'SessionStart', source: 'clear' }), encoding: 'utf8', cwd: dir, timeout: 20_000,
    env: { PATH: process.env.PATH, HOME },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return printed(r.stdout);
}
const LANE = (heading) => ledger('main', heading, 'state lane');
const GATE = (heading) => ledger('feat/gate', heading, 'state gate', 'closed 2026-12-05T21:10:00.000Z by sweep — 0 binding rulings → .omelette/decisions.md');
const lane = (heading) => `--- ledger-lane.md · last handoff ---\n${heading}\nstate lane\n`;
const LINE = 'newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 21:03 — gate-tells merged)\n';

test('a later archived handoff is named first, in one line, before the handoff the print reserves; an earlier one is not', () => {
  const g = guard();
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 15:00 — lane)'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(g, p.dir), `${LINE}\n${lane('## Handoff (2026-12-05 15:00 — lane)')}`);
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 21:30 — lane)'));
  assert.equal(print(g, p.dir), lane('## Handoff (2026-12-05 21:30 — lane)'));
});

test('the same day without times: the shown counts 00:00 and the archived 23:59, so the line shows; a tie shows it too', () => {
  const g = guard();
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 — lane)'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 — gate)'));
  assert.equal(print(g, p.dir), `newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 — gate)\n\n${lane('## Handoff (2026-12-05 — lane)')}`);
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 21:03 — lane)'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(g, p.dir), `${LINE}\n${lane('## Handoff (2026-12-05 21:03 — lane)')}`);
});

test('an open ledger without a handoff, and a root with no ledger at all: the line stands alone', () => {
  const g = guard();
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', '- 2026-12-05 tried: x — failed — y'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(g, p.dir), LINE);
  const empty = project({ git: false });
  empty.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(g, empty.dir), LINE);
});

test('the line is paid for inside the reserved slot: a print at its 12 KB keeps it, the newest handoff after it', () => {
  const p = project({ git: false });
  const block = (tag) => [`## Handoff (2026-11-04 — ${tag})`, ...Array.from({ length: 39 }, (_, i) => `${tag[0].repeat(99)}${i % 10}`)];
  const a = p.write('.omelette/ledger-a.md', ledger('main', ...block('alpha')));
  const b = p.write('.omelette/ledger-b.md', ledger('main', ...block('beta')));
  utimesSync(b, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
  utimesSync(a, new Date('2026-11-02T00:00:00Z'), new Date('2026-11-02T00:00:00Z'));
  p.write('.omelette/decisions.md', `${Array.from({ length: 80 }, (_, i) => `- 2026-11-01 · p · Ruling(binding): ${String(i).padStart(2, '0')} ${'r'.repeat(80)}`).join('\n')}\n`);
  p.write('.omelette/backlog.md', ['| # | What |', '|---|---|', ...Array.from({ length: 60 }, (_, i) => `| ${i} | ${'y'.repeat(60)} |`), ''].join('\n'));
  p.write('.omelette/archive/ledger-old.md', GATE('## Handoff (2026-11-05 — release out)'));
  const out = print(guard(), p.dir);
  assert.ok(Buffer.byteLength(PRINT_MARKER + out, 'utf8') <= 12 * 1024, `${Buffer.byteLength(PRINT_MARKER + out, 'utf8')} bytes`);
  assert.ok(out.startsWith(`newer handoff: .omelette/archive/ledger-old.md (2026-11-05 — release out)\n\n--- ledger-a.md · last handoff ---\n${block('alpha').join('\n')}\n`), out.slice(0, 300));
});

test('the title goes through clean() and is cut to 120 characters', () => {
  const p = project({ git: false });
  p.write('.omelette/archive/ledger-gate.md', GATE(`## Handoff (2026-12-05 — a\u0007${'b'.repeat(200)})`));
  assert.equal(print(guard(), p.dir), `newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 — a\\x07${'b'.repeat(114)}…)\n`);
});

test('a guard beside a core without the reading prints nothing more than before', () => {
  const pkg = mkdtempSync(join(tmpdir(), 'omelette-oldcore-'));
  mkdirSync(join(pkg, 'core'));
  writeFileSync(join(pkg, 'core', 'ledger.mjs'), `export { readRegisterPath, sweepLedgers } from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'ledger.mjs')).href)};\n`);
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 15:00 — lane)'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(guard(pkg), p.dir), lane('## Handoff (2026-12-05 15:00 — lane)'));
});
```
- [ ] **Step 2: run, expect failures.** `npm run test:file -- test/hooks-newer-handoff.test.mjs` — `# fail 5`: every row but the older core's.
- [ ] **Step 3: implement.** `hooks/omelette-guard.mjs`:

`ledgerSections`' doc (3754–3756): `Each as \`{ section, open, mtime }\`:` becomes `Each as \`{ section, open, mtime, heading }\`:` and, after `the print reserves first (sessionStart).`, add `\`heading\` is the block's first line, the one newerHandoffLine compares.` Lines 3777–3781, old:
```js
    sections.push({
      section: `--- ${clean(name)} · last handoff ---\n${read.tailed ? `${TAIL_NOTE}\n` : ''}${block}\n`,
      open: !!swept && states.get(name) !== 'untracked',
      mtime,
    });
```
new:
```js
    sections.push({
      section: `--- ${clean(name)} · last handoff ---\n${read.tailed ? `${TAIL_NOTE}\n` : ''}${block}\n`,
      open: !!swept && states.get(name) !== 'untracked',
      mtime,
      heading: block.split('\n', 1)[0],
    });
```
After `backlogSection` (line 3848), insert:
```js

/** The newer-handoff line's title, after clean(), is cut to this many characters. */
const NEWER_TITLE_MAX = 120;

/**
 * A NEWER HANDOFF IN THE ARCHIVE (1.14.6): one line, `newer handoff: .omelette/archive/<ledger> (<date> <time> —
 * <title>)\n`, when core/ledger.mjs's newerArchivedHandoff finds an archived ledger whose last handoff is later than
 * `shown` (the heading of the handoff the print reserves; null when it reserves none) — '' otherwise, and '' when the
 * module is missing or has no such function (an older core): the print is then what it was. The name and the title go
 * through clean(); the title is cut to NEWER_TITLE_MAX characters, the last of them an ellipsis.
 */
function newerHandoffLine(mod, cwd, shown) {
  if (!mod || typeof mod.newerArchivedHandoff !== 'function') return '';
  let found;
  try { found = mod.newerArchivedHandoff(cwd, { shown }); } catch { return ''; }
  if (!isObject(found) || typeof found.name !== 'string' || typeof found.date !== 'string') return '';
  const chars = [...clean(String(found.title ?? ''))];
  const title = chars.length > NEWER_TITLE_MAX ? `${chars.slice(0, NEWER_TITLE_MAX - 1).join('')}…` : chars.join('');
  const stamp = `${clean(found.date)}${found.time ? ` ${clean(String(found.time))}` : ''}${title ? ` — ${title}` : ''}`;
  return `newer handoff: .omelette/archive/${clean(found.name)} (${stamp})\n`;
}
```
In `sessionStart`'s doc, after the `THREE SECTIONS …` paragraph (ending `whole lines (backlogSection).`) and before `Each opens on a one-line heading …`, insert:
```
 * Above them, when a sweep has just moved a plan's ledger to archive/ and its
 * last handoff is later than the one reserved below, one line names it
 * (newerHandoffLine: by date, then HH:MM, a missing time 00:00 for the reserved
 * one and 23:59 for the archived one, a tie counted), paid for inside the
 * reserved slot; with no handoff reserved, the line stands alone.
```
Lines 3934–3938, old:
```js
  const handoffs = ledgerSections(found.dir, ledgerNames(found.dir), swept);
  const newest = handoffs.reduce((at, h, k) => (h.open && (at < 0 || h.mtime > handoffs[at].mtime) ? k : at), -1);
  const others = handoffs.map((_, k) => k).filter((k) => k !== newest); // indexes into handoffs, in ledger order
  const backlog = backlogSection(found.dir);
  let left = room - (newest < 0 ? 0 : cost(handoffs[newest].section)) - cost(backlog);
```
new:
```js
  const handoffs = ledgerSections(found.dir, ledgerNames(found.dir), swept);
  const newest = handoffs.reduce((at, h, k) => (h.open && (at < 0 || h.mtime > handoffs[at].mtime) ? k : at), -1);
  const others = handoffs.map((_, k) => k).filter((k) => k !== newest); // indexes into handoffs, in ledger order
  // A later handoff in archive/ (a plan the sweep just archived): one line, paid for inside the first reserved slot.
  const newer = newerHandoffLine(mod, cwd, newest < 0 ? null : handoffs[newest].heading);
  const backlog = backlogSection(found.dir);
  let left = room - cost(newer) - (newest < 0 ? 0 : cost(handoffs[newest].section)) - cost(backlog);
```
Lines 3956–3958, old:
```js
  const kept = new Set([...others.slice(0, admitted), newest]);
  const parts = [];
```
new:
```js
  const kept = new Set([...others.slice(0, admitted), newest]);
  const parts = newer ? [newer] : [];
```
- [ ] **Step 4: run, expect green.** `npm run test:file -- test/hooks-newer-handoff.test.mjs test/hooks-print-1.7.3.test.mjs test/hooks-handoff-1.8.0.test.mjs test/keep-clean-lane.test.mjs test/keep-clean-lane-tester.test.mjs test/tester-1.8.0-task9.test.mjs`: `# fail 0` — the existing print rows hold: none has a dated archived handoff later than the one shown, and the lane-cut rows leave an undated or an earlier one.
- [ ] **Step 5: report the diff.**

The session's commit: `git commit -m "fix: the start print points at a later handoff the sweep just archived" -m "After a release the start's sweep archived the merged plan's ledger and the print showed the standing ledger's older handoff with no word of the newer one. One line now names it, inside the reserved slot; a guard beside an older core prints as before." -m "$TRAILERS"`

## Task 18 — the docs

After Tasks 2–17 are committed. Docs dispatch (a cheaper model), its own commit. Each edit replaces one quoted fragment, unique in its file. `docs/MEASUREMENTS.md` states none of the changed numbers or texts: no edit (the session adds the release's rows at the live gate).

**`docs/CONFIG.md`:**

1. Line 294, the `SessionStart` row. After `(\`--- .omelette/backlog.md · first table ---\`).` insert:
   ```
    When a ledger in `.omelette/archive/` has a last handoff later than the one the print reserves — by date, then `HH:MM`, a missing time counting 00:00 for the reserved one and 23:59 for the archived one, a tie counting as later — one line comes first: `newer handoff: .omelette/archive/<ledger> (<date> <time> — <title>)`; with no open ledger's handoff to compare, the line prints alone.
   ```
   In the same row's bounds cell, `the newest open ledger's last handoff is reserved first, then the backlog` becomes `the newest open ledger's last handoff is reserved first (the newer-handoff line inside its slot: the newest 20 archived ledgers by modification time, each read 1 MiB from its tail, the title cut to 120 characters), then the backlog`.
2. Line 502, the `testTimeoutS` row, whole, new:
   ```
   | `testTimeoutS` | `1500` | The whole call, at least 90 (a smaller value is refused before the copy is made: `gemini.testTimeoutS must be at least 90`): no round, the first included, starts with less than 90 s of it left — agy's 60 s kill grace and 30 s of its own — a round that outlives it is ended, and the diff of what is there is taken. An agy round killed at it marks the answer partial and names this key. Within it, each agy round is also bounded by `gemini.timeoutS` |
   ```
3. Line 521, `So is a program, or its interpreter, that resolves under \`/Volumes\` or \`/Users/Shared\`: the test profile reads neither` → `So is a program, or its interpreter, that resolves outside the home under a place the test profile does not read — the temp root, \`/private/tmp\`, \`/private/var/tmp\`, \`/Volumes\`, \`/Users/Shared\` — unless it lies in this run's copy (a runner named through \`deps\`) or in the server's own node prefix. A bare name is looked up in the server's \`PATH\` without the entries under those places, and the test command's \`PATH\` leaves them out`.
4. Line 522, before the row's closing ` |` (after `Nothing else of the work tree enters the copy: no \`.env\`, no other ignored file`), insert `. A path through a linked parent directory is refused: \`is reached through a link — name the directory itself\` when the link stays in the work tree, \`resolves outside the work tree\` when it leaves it`.
5. Line 766, `1500 s + 1080 s for the diff and the cleanup = 2580 s` → `1500 s + 300 s for the diff and the cleanup = 1800 s`.
6. Line 780, `the worst case is \`gemini.testTimeoutS + 1080 s\`, 2580 s by default: the diff, the lists and the cleanup run after the budget, each step at its own bound (a chmod 30 s, a git call 60 s, the removal 300 s), and 1080 s is their sum — a run where every one of them stalls; a usual run spends a few seconds there.` → `the worst case is \`gemini.testTimeoutS + 300 s\`, 1800 s by default: from the end of the rounds or of the budget, whichever comes first, everything after them — a kept round's diff, the diff and its lists, the removal — shares one deadline 300 s later, each step at its own bound (a chmod or rm 30 s, a git call 60 s) and none past what is left; the diff's steps have the first 180 s, the removal the rest. A diff step the deadline cuts makes the diff unavailable in one line naming the step; a removal it cuts leaves the run, in one log line. A usual run spends a few seconds there.`

**`docs/SECURITY.md`:**

1. Line 268, `with the server's own environment and the run's variables (what the wrapper's chmod and removal get)` → `with \`PATH=/usr/bin:/bin\` and the run's variables only (what the wrapper's chmod and removal get too: nothing of the server's environment, \`MISTRAL_API_KEY\` included, reaches them)`; and after `Children inherit the profile.` insert ` The wrapper opens \`#!/bin/bash -p\`: it reads no \`BASH_ENV\`, honours no \`SHELLOPTS\` and imports no function from its environment, so nothing it inherits changes what reaches \`sandbox-exec\`. The home's profile is written before its wrapper.`
2. Line 289, `because re-allowing the node's directories there would void the deny;` → `because re-allowing the node's directories there would void the deny; so is a node whose prefix lies under \`<temp root>/omelette-*\`, which the profile denies after it allows node's own directories (measured 2026-12-09: such a node runs a script but cannot read its prefix, and npm does not start);`
3. Line 326, `A program or interpreter that resolves under \`/Volumes\` or \`/Users/Shared\` is refused before any agy run, and so is a node whose prefix is or holds a denied place (\`assertNodeReach\`: refused before the run is made and before any spawn).` → `A program or interpreter that resolves, outside the home, under a place the profile denies — the temp root (on the per-user layout its parent), \`/private/tmp\`, \`/private/var/tmp\`, \`/Volumes\`, \`/Users/Shared\` — is refused before any agy run, but for one in this run's copy (a runner named through \`deps\`, which the profile re-allows after the deny) and one in the server's own node prefix (re-allowed by \`NODE\`); so is a node whose prefix is or holds a denied place, or lies under \`<temp root>/omelette-*\` (\`assertNodeReach\`: refused before the run is made and before any spawn).`; and in the same line, `the absolute entries of the server's \`PATH\`, as spelled, that neither are nor resolve under the home; \`/usr/bin\`, \`/bin\`.` → `the absolute entries of the server's \`PATH\`, as spelled, that neither are nor resolve under the home or under a place the profile denies (an entry there would shadow a later one with a file the profile cannot read, \`Operation not permitted\`, or end the search with \`EPERM\`); \`/usr/bin\`, \`/bin\`. A bare program name is looked up in the server's \`PATH\` without those denied entries.`
4. Line 339, after `or lands in \`/.vol\` (before round 1, a refusal before any spawn).` insert ` Each kind says what it found: \`a link in the copy leads into the run's directory outside the copy\`, \`… leads to a directory that holds the run's directory\`, \`… leads into /.vol, which reaches any file by its id\`, and, for a link whose target or a parent of it cannot be read, \`… leads where the check cannot follow (its target or a parent of it cannot be read): <link> — remove the link\`.`
5. Line 431, after `the first table of \`.omelette/backlog.md\`.` insert ` Above them, when a ledger in \`.omelette/archive/\` has a last handoff later than the one reserved (by date, then \`HH:MM\`; a tie counts), one line: \`newer handoff: .omelette/archive/<ledger> (<date> <time> — <title>)\`, read by \`core/ledger.mjs\` from the newest 20 archived ledgers (\`archive/\` by \`lstat\`, no link followed; each a regular file read 1 MiB from its tail through \`O_NOFOLLOW | O_NONBLOCK\`), its title escaped and cut to 120 characters.`

- [ ] `npm run test:file -- test/rules-size.test.mjs`: `# fail 0` (no test reads these docs).
- [ ] Report the diff.

The session's commit: `git commit -m "docs: CONFIG and SECURITY — the 90 s floor, the 300 s tail, the denied toolchain and PATH rules, the wrapper's env and -p, the newer-handoff line" -m "Every place stated today's bounds and texts." -m "$TRAILERS"`

## Task 19 — CHANGELOG and version

The docs dispatch writes the entry; the session fills the date at the release and bumps `package.json:3` and `mods/omelette-fleet/.claude-plugin/plugin.json:3` (`"version": "1.14.6"`; `test/mod-skeleton.test.mjs:66` pins the two equal). At the live gate the session adds the release's rows to `docs/MEASUREMENTS.md` (the vendor CLI matrix, the units line).

The entry, at the top of `CHANGELOG.md` under `# Changelog` (`<YYYY-MM-DD>` the session's):

```
## 1.14.6 — <YYYY-MM-DD>

`gemini_test` spends no model turn it cannot use and says what happened in words you can act on; `mistral_security_repro`'s wrapper gets nothing of the server's environment and cannot be steered by it; a session started after a release is pointed at the release's last handoff. Map: [CONFIG, the `gemini_test` keys](docs/CONFIG.md#the-gemini-unit-gemini_test-keys-and-the-call) and [Client timeouts](docs/CONFIG.md#client-timeouts) for the budget and the tail; [SECURITY, `gemini_test`'s posture](docs/SECURITY.md#gemini-test-posture) for the toolchain and `PATH` rules; [SECURITY, Mistral's posture](docs/SECURITY.md#mistral-posture) for the wrapper; [CONFIG, The handoff hooks](docs/CONFIG.md#the-handoff-hooks) for the print.

- **A round needs 90 s.** A round started with a second of the budget left, though agy's own time is what is left less its 60 s kill grace: the call it spent could not finish. No round starts with less than 90 s left, and a `gemini.testTimeoutS` below 90 is refused before the copy is made.
- **300 s after the budget, kept.** `doctor` added every step's bound after the budget, 1080 s, which nothing enforced. From the end of the rounds or the budget, the diff's steps now share 180 s and the removal ends by 300 s; a cut diff step is one `diff unavailable` line naming it, a cut removal leaves the run and logs one line. `doctor` prints `gemini.testTimeoutS + 300`.
- **Refusals name the cause.** The clone's messages name the tool (`gemini_test`, `mistral_security_repro`), never «repro»; the link check names what it found (into the run, a directory holding the run, `/.vol`, a link it cannot follow); a `deps` entry reached through a link inside the tree says so; the test output no longer prints the copy's absolute path.
- **A toolchain the profile cannot read is refused first.** A test program, interpreter or venv binary outside the home under the temp root, `/private/tmp` or `/private/var/tmp` is refused before a turn is spent (this run's copy and the server's node prefix excepted); a `PATH` entry under a denied place is left off the lookup and the test command's `PATH` instead of shadowing a working program; a server node under `<temp root>/omelette-*`, which could run a script but not npm, is refused.
- **Mistral's wrapper.** Its check, `chmod` and `rm` get `PATH=/usr/bin:/bin` and the run's variables only — `MISTRAL_API_KEY` now reaches no child of the unit; both wrappers open `#!/bin/bash -p`, so `BASH_ENV`, `SHELLOPTS` or an exported function cannot steer the check; the profile is written before the wrapper.
- **The start print after a release.** When the start's sweep archives the plan just merged, the print adds one line, `newer handoff: .omelette/archive/<ledger> (<date> <time> — <title>)`, while that handoff is later than the one it shows.
- **Upgrading.** Re-render the hooks (`omelette-fleet rules --hooks`) for the print's line; restart sessions whose unit servers were running, so they load the new code and render the new wrapper.
```

- [ ] The session, at the release: fill the date, set `"version": "1.14.6"` in both files; `npm test`: `# fail 0`.
- [ ] Commit (the session): `git add CHANGELOG.md package.json mods/omelette-fleet/.claude-plugin/plugin.json && git commit -m "chore: 1.14.6 — version and CHANGELOG" -m "$TRAILERS"`.

## Live gate (the session's)

On a worktree server under a scratch `OMELETTE_HOME`, after the merge's suite is green: a `gemini_test` call with about 70 s left before round 2 ends without the round; the `.venv/bin/pytest` call of `docs/MEASUREMENTS.md:836` still runs (a `deps` runner in the copy); `mistral_security_repro` with `BASH_ENV` set in the server's environment and a profile that cannot load is refused; `doctor` prints `1500 s + 300 s … = 1800 s`; and (open question 1) one ordinary `mistral_security_repro` call whose Vibe runs a command through the `-p` wrapper under the real profile. Before the merge: `mistral_security_review` on the branch (a clean copy, D touches what a child inherits); the whole-branch reviews by Grok, an Opus review and Gemini 4 Neon (High) in Codex's place.

## Self-review

**Spec coverage.**

| Spec line | Task |
|---|---|
| Why 237 (с)(6): a round with one second left | 2 (`MIN_ROUND_MS`, both loop checks, the 75 s row) |
| A: refused below 90, in Mistral's words; the seam | 2 (the 89 row; `ctx.minRoundMs`; ruling 1) |
| Why 237 (с)(2); A: one deadline, 180 / 120, a cut git group in one line naming the step, a cut removal one log line | 4 (the deadline in core), 5 (four rows) |
| A: `doctor` prints `gemini.testTimeoutS + 300` | 6 |
| Why 237 (с)(4); B row 1: the clone's messages | 3 |
| Why 237 (с)(5); B rows 2–3: `deps` through a linked parent | 8 (row 3 unchanged: `test/gemini-test-run.test.mjs:251`) |
| Why 238 (т); B row 4: the copy's path in a test tail | 9 |
| Why 240 (ф)(1)(2); B's kinds and endings | 7 |
| Why 251 (ю)(2); C 1 with its two exemptions | 10 |
| Why 251 (ю)(3); C 2 | 11 |
| Why 251 (ю)(4); C 3 | 12 |
| Wave 2 security; D 1 | 13 |
| D 2 | 14 (after Task 1's P2) |
| Why 251 (ю)(7); D 3 | 15 |
| Why 2026-12-09; E, every bullet | 16 (comparison, reach, lstat, tail read), 17 (the line, the slot, `clean()` and 120, an older core) |
| What was probed, left to the first task | 1 (P1, P2; open question 1 for the live Vibe call) |
| Tests and acceptance: a test per behaviour change and per new text | 2, 3, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17 |
| …the tests that pin today's texts and the 1080, updated in the task that changes them (eight files) | 3 (clone, t4, tester2, mistral-repro, review-fix-tester), 5 (gemini-test, t11-12, fixround), 6 (doctor-timeouts, t11-12), 7 (gemini-test-run, fixround, gemini-test), 10 (t7-8), 11 (kernel, t7-8, fixround, t11-12) |
| …owed: 61–89 s spawns nothing | 2 (round 2 with about 75 s; round 1 with 90 s at t11-12:380) |
| …owed: a `deps` program inside the copy is not refused | 10 (the tool row; the copy exemption row) |
| …owed: a `PATH` entry that shadows | 11 (fixround 1/2 rewritten; t11-12 rewritten; `pathWithoutDenied`, `testPath` rows) |
| …owed: the wrapper with each of the three variables | 14 |
| …owed: three fixtures for E | 16 and 17 (same day with and without times, an open ledger without a handoff, an empty root with an archive) |
| D: `mistral_security_review` on the branch; the three whole-branch reviews | the session (Live gate) |
| Bucket: no `hard` | header |
| Live gate | the Live gate section |

Not planned, as the spec's «Left this release» says: the sweep of old runs, Vibe's session log, a `doctor` line for `mistral_security_repro`, the other (ю) items.

**Placeholder scan.** The only placeholders are `<YYYY-MM-DD>` in Task 19's entry (the session's at the release) and `$TRAILERS` (defined under «Order and dispatch»). Every code step prints its code; every edit names its old text or its line range at BASE and the text that finds it after earlier tasks.

**Type and name consistency across tasks.** `MIN_ROUND_MS` and `ctx.minRoundMs` (2) are read only in `runGeminiTest`. `withSkew` (2) is used by Task 5's rows in the same file, after it. `prepareClone`'s `tool` (3) is passed by every caller in `units/` and every direct test caller before Task 4's new file uses it; `removeRun`'s `tool` (3) is passed by `removeSandboxedRun`, kept in Task 5's rewrite. `{ deadline }` (4) is consumed by Task 5's `testDiff`, `testChangedPaths`, `testGuards`, `testIgnored` calls with `gitBy` and `keepBy`. `underB(run, o, cmd, spawn, stdio, timeout)` (5): the profile check and the pre-round chmod pass no timeout (30 s, as today). `unavailableOf(e, step)` (5) keeps its one-argument form for t11-12's rows. `UNREADABLE_COPY` (5) is imported by gemini-test (Task 5's block) and fixround. `findRunLink`'s `kind` (7) is read only by `linkStop`. `toolchainReach`'s `copy` and `tmproot` (10) and `testPath`'s `tmproot` (11) default to today's behaviour plus the new rule; `pathWithoutDenied` (11) is exported for its rows and used once in `runGeminiTest`. `handoffStamp` and `newerArchivedHandoff` (16) are what `newerHandoffLine` (17) calls through `mod`; `heading` (17) is added to every `ledgerSections` entry and read only for the reserved one. No new name clashes with one already in its file: `boundBy` and `cutResult` live in `test.mjs`, core's helper is `callBound`.

**Tests, each earning its place.** Every new row pins a spec line or a ruling above, or kills a named mutant: the 75 s row the floor (`1 000` or `60 000` would start round 2); the four tail rows the 180 s and the 300 s (a share above 200 s, a tail above 310 s, a step not named, a kept diff not bounded); the passed-deadline rows a deadline read after the spawn; the kind rows each kind's words; the reach rows each exemption and its absence; the `PATH` rows the spelling and the real path; the wrapper row `-p`; the order row the swapped order; the E rows the comparison, the twenty, the tail read, the slot, the cap and the older core. No row reads a source file or a doc. Existing rows change only where they pin a text or number this release changes, or where the new rule reaches their fixture (named in Tasks 10 and 11, each with why).
