# The repro read denials — implementation plan

**Goal:** a command under `units/mistral/repro.sb` can no longer read or list the OS temp root, `/private/tmp`, `/private/var/tmp`, `/Volumes` or `/Users/Shared`, for `mistral_security_repro` and `gemini_test` alike, from one profile text.

**Spec:** [docs/superpowers/specs/2026-11-28-repro-read-denials-design.md](../specs/2026-11-28-repro-read-denials-design.md), approved 2026-11-28.

**How it is executed:** by the rules file, not by a superpowers execution skill. One coder per task, never committing; the tester after each coder result, two passes; the session rules, commits per task and writes the ledger (`.omelette/ledger-repro-read-denials.md`, BASE `43b6c11`).

| Section | Answers |
|---|---|
| [What the session read](#what-the-session-read) | The files this plan was written from |
| [Global constraints](#global-constraints) | The spec's values every task carries |
| [Review focus](#review-focus) | The inputs most likely to bite, and the task that pins each |
| [Task 1](#task-1-the-profile-its-two-parameters-and-both-callers) | The profile, the helpers in core, Mistral's wiring, `gemini_test` passing the two values |
| [Task 2](#task-2-gemini_test-runs-under-reprosb-as-it-is) | `gemini_test` drops its appendix |
| [Task 3](#task-3-docs-and-version) | SECURITY, CHANGELOG, 1.14.1 |
| [After the tasks](#after-the-tasks) | CI, reviews, live gate, release |

## What the session read

`units/mistral/repro.sb` whole; `units/mistral/home.mjs:158-180, 236-270`; `units/mistral/adapter.mjs:478-512`; `units/gemini/test-run.mjs:464-560, 1285-1298`; `core/seatbelt.mjs:1-81` (exports); `test/gemini-test-kernel.test.mjs:1013-1040`; `test/mistral-repro.test.mjs:269-292` and its row names; `docs/SECURITY.md:287, 321`. Two probes run by the session on 2026-11-28 (ledger): the five reads succeed today and are refused under the rules below; a profile that reads a parameter nobody passed is refused by `sandbox-exec` («invalid data type of path filter») and the command does not run.

## Global constraints

- The denied places, exactly: the OS temp root resolved — on the layout `/private/var/folders/<a>/<b>/T`, its parent — then `/private/tmp`, `/private/var/tmp`, `/Volumes`, `/Users/Shared`.
- What `NODE` and `NODEUP` re-allow stays readable wherever it lies. The clone and tmp re-allow stays the profile's last word on reading. No write rule changes.
- Every path that reaches the profile is resolved; a path inside a regex goes through `regexLiteral`.
- The metadata allow names each directory from the outermost denied place down to the run's directory and nothing else. None of them becomes listable.
- macOS only; on Linux the kernel rows skip and the rest run. Node >= 20, zero dependencies.
- One test file is run with `npm run test:file -- test/x.test.mjs`, never a bare `node --test`. A probe runs no shell loop, gives every child a timeout of 5 s at most, and reads `ps` before it reports.
- No absolute home path and no machine-specific temp path in a committed file.

## Review focus

| # | The input | What a reasonable person expects | Pinned in |
|---|---|---|---|
| 1 | A fleet home rendered by 1.14.0: the old wrapper beside the old profile | The first call rewrites both; no call runs a new profile through an old wrapper | Task 1, step 3 |
| 2 | A wrapper started with one of the two new variables unset | It refuses before `sandbox-exec`, naming the variable, and runs nothing | Task 1, step 3 |
| 3 | `TMPDIR` under `/private/tmp`, and a temp root reached through a symlink | The clone is reached, `/private/tmp` is not listable, both values are resolved | Task 1, steps 1, 3, 4 |
| 4 | A temp root whose name holds `+` or `.` | The regex matches those directories literally and no others | Task 1, step 1; the existing «temp root holding a +» row |
| 5 | A run directory outside every denied place | The metadata regex matches no path; the profile still loads | Task 1, step 1 |

---

## Task 1: the profile, its two parameters and both callers

**Coder:** `omelette-coder-hard` (bucket `hard`: a sandbox profile).

**Files:**
- Modify: `core/seatbelt.mjs`, `units/mistral/repro.sb`, `units/mistral/repro.mjs` (re-exports), `units/mistral/adapter.mjs:489-506`, `units/mistral/home.mjs:164-166`, `units/gemini/test-run.mjs:464-480, 544-559`
- Test: `test/mistral-repro.test.mjs`, `test/mistral-home.test.mjs`, a new `test/seatbelt-read.test.mjs`; `test/tester-neon-t7-8.test.mjs:446` (the `-D` list grows by two)

**Interfaces:**
- Consumes: `regexLiteral`, `NODEUP_NONE` (`core/seatbelt.mjs`).
- Produces, all exported from `core/seatbelt.mjs`:
  - `SHARED_DENIED: string[]` — `['/Volumes', '/Users/Shared']`
  - `tempReadRoot(tmproot: string): string` and `readDenied(tmproot: string): string[]` — moved from `units/gemini/test-run.mjs` unchanged; that module imports them and keeps exporting both names
  - `RUNUP_NONE = '^$'`
  - `runUp({ tmproot: string, run: string }): string` — `^(d1|d2|…)$` over the `regexLiteral` of every directory from the outermost of `readDenied(tmproot)` that holds `run` down to `run` itself; `RUNUP_NONE` when none holds it; throws on a path that is not absolute
  - `readEnv({ tmproot: string, run: string }): { OMELETTE_REPRO_TMPREAD: string, OMELETTE_REPRO_RUNUP: string }` — `tempReadRoot(tmproot)` and `runUp(…)`
  - Profile parameters `TMPREAD` (a path) and `RUNUP` (a regex), read by `repro.sb`

- [ ] **Step 1: the pure rows, failing.** `test/seatbelt-read.test.mjs`:

```js
test('runUp: every directory from the outermost denied place down to the run, anchored, literal', () => {
  assert.equal(runUp({ tmproot: '/private/var/folders/ab/cd0/T', run: '/private/var/folders/ab/cd0/T/omelette-mistral-repro/run-1' }),
    '^(/private/var/folders/ab/cd0|/private/var/folders/ab/cd0/T|/private/var/folders/ab/cd0/T/omelette-mistral-repro|/private/var/folders/ab/cd0/T/omelette-mistral-repro/run-1)$');
  // a temp root under /private/tmp: the chain starts at /private/tmp
  assert.equal(runUp({ tmproot: '/private/tmp/x', run: '/private/tmp/x/r/run-1' }), '^(/private/tmp|/private/tmp/x|/private/tmp/x/r|/private/tmp/x/r/run-1)$');
  // regex characters reach the profile escaped
  assert.equal(runUp({ tmproot: '/t+a.b', run: '/t+a.b/run-1' }), '^(/t\\+a\\.b|/t\\+a\\.b/run-1)$');
  // a run under no denied place: a regex no path matches
  assert.equal(runUp({ tmproot: '/t', run: '/r/run-1' }), '^$');
  assert.throws(() => runUp({ tmproot: 't', run: '/r' }), /absolute/);
});
test('readEnv: the denied part of the temp root as a path, the chain as a regex', () => {
  assert.deepEqual(readEnv({ tmproot: '/private/var/folders/ab/cd0/T', run: '/private/var/folders/ab/cd0/T/o/run-1' }), {
    OMELETTE_REPRO_TMPREAD: '/private/var/folders/ab/cd0',
    OMELETTE_REPRO_RUNUP: '^(/private/var/folders/ab/cd0|/private/var/folders/ab/cd0/T|/private/var/folders/ab/cd0/T/o|/private/var/folders/ab/cd0/T/o/run-1)$',
  });
});
```

Run: `npm run test:file -- test/seatbelt-read.test.mjs`. Expected: fails, `runUp` is not exported.

- [ ] **Step 2: the helpers in `core/seatbelt.mjs`**, as the Interfaces block says; `units/gemini/test-run.mjs` imports `SHARED_DENIED`, `tempReadRoot`, `readDenied` from core and re-exports the last two; `units/mistral/repro.mjs` adds `readEnv` to its re-exports. Run step 1's file: passes. Run `npm run test:file -- test/gemini-test-kernel.test.mjs`: passes unchanged.

- [ ] **Step 3: the wrapper and the environment, failing rows first.**
  - `test/mistral-home.test.mjs`: the repro wrapper's text holds `-D TMPREAD="${OMELETTE_REPRO_TMPREAD:?}"` and `-D RUNUP="${OMELETTE_REPRO_RUNUP:?}"`, before `-f`. A home whose `shell.sh` and `repro.sb` hold other bytes is rewritten by `ensureHome` on the next call: both files equal the rendered ones, `rendered` is true. The wrapper run with `OMELETTE_REPRO_RUNUP` unset exits non-zero, its stderr names `OMELETTE_REPRO_RUNUP`, and the command it was given leaves no trace (macOS; a marker file the command would have written is absent).
  - `test/mistral-repro.test.mjs`, the row «every path in the child's env is resolved» (line 269): add that `s.env.OMELETTE_REPRO_TMPREAD` and `s.env.OMELETTE_REPRO_RUNUP` deep-equal `readEnv({ tmproot: <BASE>/real.tmp, run: realpathSync of the run dir })`, with `TMPDIR` given through the link.
  - Implement: `units/mistral/adapter.mjs` spreads `readEnv({ tmproot: realpathSync(tmpdir()), run: realpathSync(run.runDir) })` into `extraEnv`, beside `nodeEnv`; `units/mistral/home.mjs` adds the two `-D` to the wrapper.

- [ ] **Step 4: the profile, kernel rows first.** In `test/mistral-repro.test.mjs`, `{ skip: !KERNEL }`, through the real wrapper as the row «RUNS: a command reads and writes its own clone…» does:
  - *«the temp places and the shared ones are neither read nor listed»*: a file another program left in the OS temp root, a file in `/private/tmp`, `ls` of `/Volumes`, of `/Users/Shared`, of the temp root and of the cache dir beside it (`<parent>/C`, per-user layout only) each fail with `Operation not permitted`; a file in the clone is read; a file written in tmp is read back; `stat` of the run's own directory succeeds and `ls` of it fails; `stat` of a sibling run fails.
  - *«a temp root under /private/tmp»* (as `withTmpRoot` varies it): `node --test` and `git status` run in the clone; `ls /private/tmp` fails; `stat` of the temp root succeeds.
  - *«a node under a denied place still runs»*: with `NODE` naming a prefix under the temp root, the binary there runs and a file beside the prefix is unreadable.

  Run: each fails on the first read that still succeeds.

  Then `units/mistral/repro.sb`, before `(deny file-read* (subpath (param "RUNS")))`:

```scheme
; other programs' temp files and the shared places are no command's to read: its output goes to a model with the network — but what NODE and NODEUP re-allow
(deny file-read* (require-all
  (require-any (subpath (param "TMPREAD")) (subpath "/private/tmp") (subpath "/private/var/tmp") (subpath "/Volumes") (subpath "/Users/Shared"))
  (require-not (regex (param "NODE"))) (require-not (regex (param "NODEUP")))))
```

  and, after the existing `(allow file-read-metadata (literal (param "RUNS")) (literal (param "RUN")))`:

```scheme
; the way from the outermost denied place down to the run stays walkable, metadata only: none of it is listable
(allow file-read-metadata (regex (param "RUNUP")))
```

  The header comment gains one item naming the five places and the two parameters.

- [ ] **Step 5: `gemini_test` passes the two.** `profileBArgs` (`units/gemini/test-run.mjs:544`) adds `['TMPREAD', …]` and `['RUNUP', …]` from `readEnv`'s values for its run. `renderProfileB` stays in this task. `test/tester-neon-t7-8.test.mjs:446`: the expected `-D` list grows by the two.

- [ ] **Step 6: the suite.** `npm test`. Expected: 0 failed; the existing Mistral kernel rows and `gemini_test`'s kernel rows unchanged and green.

## Task 2: `gemini_test` runs under `repro.sb` as it is

**Coder:** `omelette-coder` (no profile text changes; a removal with its tests).

**Files:**
- Modify: `units/gemini/test-run.mjs:49-54` (header), `:482-530` (`renderProfileB`, `writeProfileB` removed), `:544-559`
- Test: `test/gemini-test-kernel.test.mjs:1013-1040`, `test/tester-neon-t7-8.test.mjs:446-455`, `test/tester-neon-fixround.test.mjs:378`

**Interfaces:**
- Consumes: Task 1's `readEnv`, and `repro.sb` with the rules in it.
- Produces: `profileBArgs(run, { home, fleet, reach }): string[]` — the same `-D` list, ending `'-f', PROFILE_B`. `renderProfileB`, `writeProfileB` and `run.profileB` no longer exist; no `b.sb` is written.

- [ ] **Step 1: the rows to the new shape, failing.**
  - `test/gemini-test-kernel.test.mjs:1013` becomes *«profile B is the package's repro.sb, nothing written per run»*: `profileBArgs(…).at(-1) === PROFILE_B`; `<run>/out/b.sb` does not exist after the call.
  - `:1029` (`renderProfileB: …`) goes; its `readDenied` assertion moves to `test/seatbelt-read.test.mjs`. The chain is pinned there by Task 1.
  - `test/tester-neon-t7-8.test.mjs:446-455`: `-f` names `PROFILE_B`.
  - `test/tester-neon-fixround.test.mjs:378`: the `['read', join(w.run.out, 'b.sb')]` probe reads another file of `out` instead (the denial of `out` is what the row pins).
- [ ] **Step 2: remove the appendix.** `profileBArgs` ends with `'-f', PROFILE_B`; `renderProfileB` and `writeProfileB` go, with their imports if nothing else uses them; the module header (lines 49-54) says profile B is `repro.sb`'s text.
- [ ] **Step 3: the kernel rows are the proof.** `npm run test:file -- test/tester-neon-fixround.test.mjs`, then `test/gemini-test-kernel.test.mjs` and `test/tester-neon-t7-8.test.mjs`. Expected: the rows «profile B derived: … the temp places and the shared ones are neither read nor listed» and «… what the reach re-allows under a denied place is exactly it» pass with their assertions on behaviour unedited. Every row edited or dropped is named in the report.
- [ ] **Step 4: the suite.** `npm test`, 0 failed.

## Task 3: docs and version

**Who:** a cheaper model (`claude`, Sonnet), docs only; no tester.

**Files:** `docs/SECURITY.md:287, 321`, `CHANGELOG.md`, `package.json`.

- [ ] `docs/SECURITY.md:287`, «Reads denied»: add the five places with the reason (the output goes to a model with the network) and the two parameters' names. Line 321, profile B: the text is `repro.sb`'s, nothing appended, no `b.sb`; the sentence that `mistral_security_repro` still runs without the denials goes. The «How to confirm» paragraph (line 307) names the new kernel row.
- [ ] `CHANGELOG.md`: `## 1.14.1 — <release date>`, a security patch: what a repro command could read, what it reads now, upgrading (nothing to do: the home is re-rendered on the first call), and the lane commits `31d7ff7`, `00b232f`, `43b6c11`.
- [ ] `package.json`: `1.14.1`. `npm test`: 0 failed.

## After the tasks

1. Push the branch; CI green on all four jobs before the merge.
2. Reviews, first pass clean-context: `codex_code_review` (absolute `cwd`), Grok `grok_code_review`, `omelette-reviewer` on `43b6c11..HEAD`, `mistral_security_review` on a clean copy. The reviewers are told the three lane commits. One fix dispatch for all findings; a finding in Task 1's code goes to the operator.
3. Live gate: one `mistral_security_repro` call and one `gemini_test` call on a small repository that is not an eval task's project; the evidence is the run's trace of refused reads.
4. Merge, tag `v1.14.1`, `gh release create`, MEASUREMENTS rows, `rules --agents --hooks` re-rendered here.

## Self-review

- **Spec coverage.** Goals 1 and 2: Task 1, steps 3-4. Goal 3 (one text, `gemini_test` under it): Tasks 1 step 5 and 2. Docs: Task 3. Acceptance: «After the tasks».
- **Names.** `readEnv`, `runUp`, `RUNUP_NONE`, `TMPREAD`, `RUNUP`, `OMELETTE_REPRO_TMPREAD`, `OMELETTE_REPRO_RUNUP` are spelled the same in every task.
- **Between the tasks the suite is green**: Task 1 already passes the two values from `gemini_test`, because a profile that reads a parameter nobody passed does not load.
- **Not covered by a test**: a tool that keeps a cache in the denied cache dir (`xcrun`, a compiler's module cache). `node`, `git` and `python3` are pinned by existing rows; the rest is the live gate's.
