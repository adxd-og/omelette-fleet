# A server that lost its client goes away, and what it left is seen

Status: **approved by the operator, 2026-12-09** («Остальное по рекам и хорошо»; call 5 asked about and kept). Wave 3's first release under the feature freeze (1.14.7): defects of the unit servers' exit paths, two `doctor` lines the backlog approved, and the security item on git's environment. No new tool, option or command. The sweep of old `run-*` directories is wave 3's second release.

| Section | Answers |
|---|---|
| [Why](#why) | What is wrong today, one line per item, with its pointer |
| [Goals and what stays out](#goals-and-what-stays-out) | What the release must do, what waits for the second release |
| [Design](#design) | A: a dead stdout · B: work directories on a signal · C: probes that settle on exit · D: stragglers · E: a CLI newer than measured · F: git's environment |
| [What was probed](#what-was-probed) | What rests on a run, what on a reading, what the plan still has to run |
| [Tests and acceptance](#tests-and-acceptance) | What is pinned, the reviews, the live gate |
| [The session's calls](#the-sessions-calls) | Seven decisions, each with its cost if wrong |

## Why

Backlog items are named as in `.omelette/backlog.md` (line of the old file · letter).

| Item | What happens today | Pointer |
|---|---|---|
| 47 | A server whose client stopped reading spins for ever: a write to the dead stdout or stderr raises EPIPE asynchronously, the `uncaughtException` handler logs it to stderr, which raises the next one. Found in the field: `servers/gemini.mjs`, six days at about 44 % CPU | `core/jsonrpc.mjs:224` · `process.on('uncaughtException', (e) => log('uncaught: '`; `:222` · `const send = (m) => { process.stdout.write(` |
| 243 (ч) | A server stopped by SIGTERM or SIGHUP during a call kills the vendor groups and exits before the call's `finally`: the call's work directory stays, one per call a client abandoned | `core/unit.mjs:661` · `function shutdown() {`; `units/gemini/adapter.mjs:672`, `:713`, `:821`; `units/codex/adapter.mjs:479`, `:562`; `units/grok/adapter.mjs:793`; `units/mistral/adapter.mjs:612` |
| 153 | A probe settles on `close`: a CLI that left a detached child holding its pipes keeps `doctor` waiting for the 10 s kill although the answer arrived | `core/spawn.mjs:368` · `child.on('close', (code, sig) => {`; `bin/omelette-fleet.mjs:441` |
| 46 | Nothing shows a process the fleet or its tests left behind: nine test orphans ran 8 h at 80–90 % CPU, six tester loops 7 h at a load of 130–250 | no `stragglers` in `bin/omelette-fleet.mjs` or `hooks/omelette-guard.mjs`; the runner's own scan is `scripts/mutants.mjs:10` |
| 276 (4), 208 (д) | `doctor` prints the vendor CLI's version and says nothing when it is newer than the one the release was measured on, or older than the one a unit's flags need. agy's update to 1.5.7 changed a default under the unit | `bin/omelette-fleet.mjs:3184` · ``out(`  version     ${await probeVersion(unit, binPath)}`);`` |
| security, 2026-12-09 | The units' git inherits `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n`, `GIT_CONFIG_PARAMETERS`, `GIT_ATTRIBUTES_FILE`, `GIT_INDEX_FILE`, `GIT_DIR` from the server's environment: with a foreign repository's `.gitattributes` a clean filter runs in the diff, outside the sandbox | `core/clone.mjs:49` · `export const isolatedGitEnv = () => {` |
| security, same review | Three helpers of `gemini_test` run with the server's whole environment | `units/gemini/test-run.mjs:181` · `execFileSync('/bin/chmod'`; `:419` · `execFileSync('/bin/cp'`; `units/gemini/test.mjs:554` · `spawnSync('/bin/rm'` |

## Goals and what stays out

- A unit server never outlives a client that is gone by more than the calls it still owes, and never spins.
- A server told to stop leaves no work directory of a call it was running.
- A process the fleet or its tests left behind is named where the operator and the session look: `doctor` and the session's start.
- `doctor` says when the vendor CLI moved past what the release was measured on.
- The units' git and the test tool's helpers get no variable that steers them.

**Waits for wave 3's second release:**

| What | Why |
|---|---|
| The sweep of old `run-*` and of `review-*` left by a killed server (237 (с)(3)) | An owner file, a retry list and a removal profile per run directory: `hard`-bucket work with its own spec |
| A run directory left when preparation outlasted the budget + 300 s; `gemini_test`'s tail counted by the wall clock; an aborted removal logged as ENOTEMPTY | They change the same removal code as the sweep |
| `doctor`'s worst-case line for `mistral_security_repro` | It states the bounds the second release moves |

## Design

### A. A dead stdout

- `serve` listens for `error` on `process.stdout`. The first one means the client is gone: the server stops reading stdin, lets the calls in flight finish (each is bounded by its unit's `timeoutS`, and its answer is spooled before the response is written, so `<unit>_result` still serves it), runs `onShutdown` and exits 0. It is the stdin-closed path, minus the flush: nothing more is written to stdout.
- After that first error `send` writes nothing.
- `error` on `process.stderr` is swallowed, and the log stops writing to it for the rest of the process.
- The `uncaughtException` handler exits through the same path when the error's `code` is `EPIPE` or `ERR_STREAM_DESTROYED` and it came from stdout or stderr; any other error is logged as today.
- One log line when it happens (to the log file where one is configured): `stdout closed by the client — finishing N call(s), then exit`.

### B. Work directories on a signal

- `core` keeps a set of live work directories beside the live process groups. An adapter takes its directory through one helper (prefix in, path out, registered) and releases it in its `finally` as today (removed, unregistered).
- `shutdown` removes every registered directory after `killLiveGroups()`, each `rmSync(recursive, force)` in its own `try`; the log line counts them.
- It covers the seven `mkdtemp` sites in the table above, Mistral's `review-*` included. A directory the caller passed (`c.cwd`) is never registered. `run-*` directories are not registered: removing one needs its profile (second release).
- SIGKILL and a crash still leave the directory; that is the second release's sweep and, for tests, `scripts/tmp-sweep.mjs`.

### C. Probes that settle on exit

- `runProcess` takes `settle: 'exit'`: it resolves on the child's `exit`, after waiting at most 1 s for the pipes to close, then destroys them. The default stays `close`.
- `doctor`'s version and login probes pass it. A unit's calls do not: a call's output is the answer, and its group is killed at the bound anyway.

### D. Stragglers

- One function in `core`, one `ps -axo pid=,ppid=,etime=,command=` with a 5 s bound, no shell. It reports two classes and kills nothing:
  1. **a unit server with no parent**: the command names `servers/<unit>.mjs` of this package and the parent is pid 1;
  2. **a node process under a fleet scratch**, older than 10 minutes: the command line names a path under the temp root's `omelette-*` (the pattern `scripts/mutants.mjs --stragglers` already uses; the plan lifts it into the shared function).
- `doctor` prints `stragglers  none`, or one line per process: pid, age, class, the path. It is a note: `doctor`'s exit code does not change.
- The guard's SessionStart print carries one line when the scan finds any (`stragglers: N — <pid> <age> <what>; …`, three at most, then the count), and PreCompact writes the same line to stderr. Nothing is printed when there are none, when `ps` fails or passes 2 s.
- The scan sees what `ps` shows it: under a sandbox that hides other processes it finds nothing and says nothing. Docs say so.

### E. A CLI newer than measured

- Each unit's descriptor states `measured` (the version in MEASUREMENTS' vendor CLI matrix for this release) and, where a flag the unit passes needs one, `floor` (agy: 1.5.7, the permission mode pin).
- `doctor`'s `version` line appends ` · newer than measured <v>: read its changelog for changed defaults` when the installed version is above `measured`, and adds a problem `<cli> older than <floor>: <what the unit needs it for>` when below `floor`. A version it cannot parse changes nothing.
- Newer is a note, not a problem: the CLIs update themselves by policy.
- The release step that adds the matrix row also sets `measured`; a test compares the descriptors with the matrix's last row.

### F. Git's environment

- `isolatedGitEnv` copies the server's environment without any name that starts with `GIT_`, without the billing names (as today), and sets its two: `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`. `cloneGitEnv` adds `GIT_LFS_SKIP_SMUDGE=1` as today.
- `gemini_test`'s three helpers (`/bin/chmod`, `/bin/cp`, the last `/bin/rm`) get `{ PATH: '/usr/bin:/bin' }`, as the helpers under the profiles already do (`units/gemini/test.mjs:519`).
- The plan lists every other git spawn of the units and the CLI's own (`check-ignore` in `gemini_test`, `doctor`, `ledger`) and states for each whether it takes `isolatedGitEnv`; one that reads the operator's own repository on his behalf (the ledger's `git show-ref`) keeps his environment.

## What was probed

| Claim | Rests on |
|---|---|
| The EPIPE loop is in today's code | Run, 2026-12-09: the spike's repro on a scratch `OMELETTE_HOME` — the server was alive 4 s after its readers closed |
| `ps -axo pid=,ppid=,etime=,command=` is accepted on macOS | Run, 2026-12-09 (31 lines under the session's sandbox, which hides other users' and the parents' processes) |
| The clean filter runs in the unit's diff under `GIT_CONFIG_COUNT` | Mistral's review of 1.14.6, marked run in the backlog; not re-run by this session |
| `underA` / `underB` already pass a two-name environment | Reading, `units/gemini/test.mjs:519`–`:531` |
| The other pointers | Reading, each line opened 2026-12-09 |

**The plan still has to run:** the same `ps` line on Linux (procps and busybox); the filter probe by argv on both gits before F's test is written; whether a write to a destroyed stderr raises through `uncaughtException` or the stream's `error` on Node 20 and 22; which `mkdtemp` sites sit inside a `finally` today.

## Tests and acceptance

- **A:** the spike's repro as a test: readers closed, one `initialize` and `tools/list`, the server exits by its `exit` event (no sleep); a second case with a call in flight (fake CLI) exits after the call and leaves its spool record.
- **B:** SIGTERM during a call of each unit's research tool: the work directory is gone when the server has exited; a caller's `cwd` stays.
- **C:** a fake CLI that prints its version and leaves a detached child on the pipes: the probe answers in under 3 s.
- **D:** the parser on recorded `ps` lines of both forms; the scan against a live orphan made by the test (a fixture with its own bound of 5 s, no shell loop); the hook's line present with one, absent with none.
- **E:** above, equal, below the floor, unparsable; descriptors against the matrix.
- **F:** a repository with `.gitattributes` naming a filter and a server environment that defines it through `GIT_CONFIG_COUNT`: the marker file the filter would write does not appear; the three helpers' environment through the injected spawn.
- Tester flow on every coder result; Gemini's `gemini_test` beside it. Release reviews: Grok, Opus whole-branch, Neon as the third (Codex stays uncalled), Mistral's security review on A, B and F.
- Live gate: `doctor` on the operator's install shows the two new lines; a `call` cut by SIGTERM leaves no work directory; the matrix row and `measured` for 1.14.7.

## The session's calls

1. **A dead stdout drains, it does not kill** — the same choice as stdin closing; the answer is spooled and a new session can fetch it — cost if wrong: an orphan runs a vendor CLI for up to `timeoutS` with nobody waiting.
2. **The scan never kills** — a pid's command line is not proof of ownership — cost if wrong: the operator types one `kill`.
3. **The hook scans at SessionStart and PreCompact, not at Stop** — the guard has no Stop handler, and one `ps` per turn is a cost on every turn — cost if wrong: an orphan made mid-session is named at the next compaction or start.
4. **Newer than measured is a note** — auto-updates are the operator's policy — cost if wrong: a changed default goes unread until something breaks.
5. **Every `GIT_*` goes, not a list** — a list misses the next variable — cost if wrong: a git that needs `GIT_EXEC_PATH` from the environment stops working in the units.
6. **`run-*` stays out of B** — its removal needs the profile, and half a removal is worse than a directory left — cost if wrong: one more release with run directories after a signal.
7. **Two releases, this one without `hard` work** — every item here has a written shape — cost if wrong: a second release cycle for work that might have fitted one.
