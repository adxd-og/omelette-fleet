# Plan: a test command that cannot start costs no round (1.14.4)

Spec: `docs/superpowers/specs/2026-11-28-cannot-start-design.md` (approved 2026-12-05, the three calls of its last section as written). No scout map was handed over: every file the package touches was read, and every construction site of what it changes was grepped across `core/ units/ servers/ bin/ test/` (`PROFILE_B`, `profileBArgs`, `repro.sb`, `ctx.spawnSync`/`syncStub`, scripted exits 65 and 71, `relocateVenv`, the version fields). Read for this plan, at `693cf3c`: the spec (1–100); `docs/superpowers/plans/2026-12-04-vibe-approval.md` (1–78, the format); `units/gemini/test-run.mjs` 1–940; `units/gemini/test.mjs` 1–760; `units/mistral/home.mjs` 1–315; `units/mistral/repro.mjs` 1–185; `units/mistral/adapter.mjs` 1–112, 270–310, 633–712, 820–858; `core/seatbelt.mjs` 1–193; `core/clone.mjs` 100–115, 404–434; `core/unit.mjs` 205–234, 377–411; `bin/omelette-fleet.mjs` 860–880 (TEST_TAIL_S); `test/gemini-test.test.mjs` 1–30, 270–410, 680–750, 872–890, 1190–1225; `test/gemini-test-run.test.mjs` 1–80, 200–232, 290–370, 455–480; `test/gemini-test-kernel.test.mjs` 1–145, 960–1024; `test/mistral-repro.test.mjs` 1–200, 375–404, 555–600; `test/tester-neon-t7-8.test.mjs` 6–24, 420–489; `test/tester-repro-read-t2.test.mjs` 1–88; `test/tester-neon-t11-12.test.mjs` 690–728; `test/tester-neon-fixround.test.mjs` 299–330, 466–491, 594–618; `test/mistral-home.test.mjs` 1–40, 181, 305–308; `test/review-fix-1.10.0-tester.test.mjs` 1–135; `test/mod-skeleton.test.mjs` 63–66; `docs/SECURITY.md` 177, 265–273, 312, 318–359; `docs/ADAPTERS.md` 364; `docs/CONFIG.md` 484, 500–528; `CHANGELOG.md` 1–15; `package.json`; `mods/omelette-fleet/.claude-plugin/plugin.json`.

Line numbers below are at `693cf3c` (BASE for every coder) unless a step says «after Task N»; each edit also names its old text, which wins over a number.

| Task | What | Files | Coder |
|---|---|---|---|
| [1](#task-1--the-profile-is-read-once-at-load) | A: `repro.sb` read once at module load, `-p` in place of `-f` | `units/mistral/profile.mjs` (new), `units/mistral/home.mjs`, `units/gemini/test-run.mjs`, four test files | `omelette-coder-medium` |
| [2](#task-2--gemini_test-checks-the-profile-before-round-1) | B: the shared test of a result, the refusal text, `gemini_test`'s check before round 1 | `core/seatbelt.mjs`, `units/gemini/test.mjs`, `test/gemini-test.test.mjs` | `omelette-coder-medium` |
| [3](#task-3--mistral_security_repro-checks-the-profile-before-vibe) | B: `mistral_security_repro`'s check through the wrapper before Vibe | `units/mistral/repro.mjs`, `units/mistral/adapter.mjs`, `test/mistral-repro.test.mjs` | `omelette-coder-medium` |
| [4](#task-4--a-round-that-ends-exit-65-ends-the-call) | B: a round whose test command ends exit 65 with sandbox-exec's line ends the call | `units/gemini/test.mjs`, `test/gemini-test.test.mjs`, `test/tester-neon-t11-12.test.mjs` | `omelette-coder-medium` |
| [5](#task-5--the-venv-scripts-second-form) | C: `relocateVenv` reads and writes both of pip's forms | `units/gemini/test-run.mjs`, `test/gemini-test-run.test.mjs`, `test/gemini-test-kernel.test.mjs` | `omelette-coder-medium` |
| [6](#task-6--docs-and-comments) | SECURITY, ADAPTERS, CONFIG and three module headers | docs, three code comments | a cheaper model, after 1–5 are committed |
| [7](#task-7--the-release-lines) | 1.14.4: version (two files) and CHANGELOG | `package.json`, `mods/omelette-fleet/.claude-plugin/plugin.json`, `CHANGELOG.md` | the same docs dispatch, its second commit |

Order: 1 → 2 → 3 → 4 → 5 → 6 → 7. Task 3 and Task 4 need Task 2 (core's functions, `LOAD_LINE` in the gemini test file); Task 5 needs none of them. Every task leaves `npm test` green on its own.

**Every coder's and tester's brief says:** run one file with `npm run test:file -- test/x.test.mjs` (several files: `npm run test:file -- test/a.test.mjs test/b.test.mjs`), the suite with `npm test` — never a bare `node --test`, which leaves its scratch in the OS temp directory. Probes: no real-shell loops, every child process with a timeout of 5 s at most, `ps` read before reporting. Build only in the worktree `omelette-fleet-cannot-start`. Coders never commit; the session commits each task with the command printed at its end.

## Global constraints (the spec's values, verbatim)

- «A server stays consistent with itself until it is restarted: the profile it hands `sandbox-exec` is the text that was on disk when the server started, the same for `gemini_test` and `mistral_security_repro`.»
- «When the profile does not load, `gemini_test` spends no agy run and `mistral_security_repro` starts no Vibe: the call is refused before the first spawn, with `sandbox-exec`'s own line and what to do.»
- «A copied venv's console script in the `#!/bin/sh` form runs the copy's interpreter, with a space in the source path, in the copy's path, or in both.»
- «A failure even if it works. A profile read lazily, so that «at start» is in fact the first call. A check before the spawn that passes on a server where the real command would still get exit 65 (other parameters than the real ones). A rewritten script whose second line a path with `"`, `$`, a backtick or `\` turns into something the shell evaluates.»
- A: «`units/mistral/repro.sb` is read when the unit's modules load — the server's start, every import on the way static — into one exported value, and both units take it from there»; `ensureHome` «renders the home's `repro.sb` from that value, not from the file»; `profileBArgs` «hands the text with `-p <text>` in place of `-f <path>`»; «one text, the same bytes for both tools, never edited or appended to».
- B: «Each tool runs `/usr/bin/true` under the profile once, with the very arguments and environment its real commands get, after the run's directories exist and before the model is started». `gemini_test`: «through `underB` (`units/gemini/test.mjs:471`), before round 1. Exit 65 with a first line opening `sandbox-exec:` refuses the call.» `mistral_security_repro`: «through the home's wrapper with the child environment Vibe will get (the way `fixModes` calls it), before Vibe. The same test of the result.»
- The refusal: `Error: <tool>: the sandbox profile did not load — <sandbox-exec's line, made safe>; nothing was run. If omelette-fleet was updated while this session was open, restart the session.` «The run's directory is discarded as on any refusal.»
- «In `gemini_test`'s loop a round whose test command still ends exit 65 with that line ends the call there (`ended: the sandbox profile did not load — …`), not at `rounds`. Any other result of the check — a timeout, another exit — is not a refusal: the call goes on and the real command says what is wrong.»
- C: recognised are `#!<src>/bin/<name>` («as today») and `#!/bin/sh` `\n` `'''exec' "<src>/bin/<name>" "$0" "$@"` `\n` `' '''` («line 2 names an interpreter under `<src>/bin/`, quoted or not»). «Written back: the plain `#!<copy>/bin/<name>` line when that path has no whitespace and the line fits 512 bytes (…`max_shebang_length`…); else the `/bin/sh` form with the path in double quotes, `\`, `"`, `$` and the backtick escaped. `<name>`, whatever follows it on its line (interpreter arguments) and the rest of the file are kept byte for byte, the mode as today. A script in neither form is left alone, as today, and the log line's count covers both forms.»
- Stays out: the shared Vibe home `<fleet home>/vibe/repro/`; exit 71 and every other way a test command fails («the rounds go on as today»); Linux.
- Calls: read at start, not compared at run time; only exit 65 stops the rounds; the shared Vibe home stays out.
- From the brief: zero runtime dependencies, Node >= 20; no new tool, no schema change, no new config key; the env allowlist and the billing-key scrub are not touched; no `--dangerously-*` flag; release 1.14.4, dated 2026-12-05.

## Review focus (input classes no single task's tests cover)

- The case itself: a server holding old code against a newer profile on disk. No test runs two package versions; Task 1's rows replace the file under one loaded copy, and the live gate («`repro.sb` touched on disk under a running server and both tools called again») is the end-to-end check. → Tasks 1–3, live gate.
- `gemini_test`'s check runs with `underB`'s env (`PATH=/usr/bin:/bin`, `HOME=<run tmp>`), the test command with the allowlisted env. Whether anything profile B reads comes from the environment rather than a `-D` (it should not: every parameter is computed in-process by `profileBArgs`, `tmpdir()` in the same process for both). Task 2's row compares the arguments only. → Task 2.
- The mistral wrapper failing before `sandbox-exec` (a `${VAR:?}` with bash's own line, exit 1) or bash printing a line ahead of sandbox-exec's: not a refusal, the real command fails the same way. → Task 3.
- A model-written test that prints a `sandbox-exec:` first line and exits 65 ends the loop with «the sandbox profile did not load». The model controls its test's output; the cost is its own rounds. → Task 4.
- Interpreter arguments of a plain `#!` line (`#!<src>/bin/python -E`) are read by sh once written in the `/bin/sh` form. They come byte for byte from the work tree's own venv, as pip itself writes them; nothing model-written is in the copy when `copyDeps` runs. → Task 5.
- Bytes in a venv path or script that are not ASCII: the latin1 view keeps them byte for byte; the rows cover ASCII and one two-byte UTF-8 letter. → Task 5.
- `gemini.testKeep` / `mistral.reproKeep` with a refusal: the kept run is named as on every other refusal of the unit; no row. → Tasks 2, 3.
- Task 5's unit rows run on Linux CI too (dash as `/bin/sh`): their sh behaviour was probed on macOS only. → Task 5.

## Task 1 — the profile is read once, at load

Coder: `omelette-coder-medium` (every edit and test printed).

Consumes: `units/mistral/repro.sb`; `ensureHome` (`units/mistral/home.mjs:280–315`); `profileBArgs` (`units/gemini/test-run.mjs:483–503`).
Produces: `export const REPRO_PROFILE: string` in `units/mistral/profile.mjs`; `profileBArgs(run, { home, fleet, reach }): string[]` ending `'-p', REPRO_PROFILE`; `PROFILE_B` removed from `units/gemini/test-run.mjs`.

Why a string: `-p` takes text, a string is immutable, and `repro.sb` (7 065 bytes, non-ASCII in its comments, no NUL) round-trips — probed: `Buffer.from(readFileSync(f).toString('utf8'), 'utf8').equals(readFileSync(f))` is `true`.

### Step 1.1 — the failing tests

Create `test/profile-at-start.test.mjs`:

```js
// cannot-start, Task 1 (plan docs/superpowers/plans/2026-12-05-cannot-start.md; spec
// docs/superpowers/specs/2026-11-28-cannot-start-design.md, A): units/mistral/repro.sb is read once, when the unit's
// modules load. A copy of the package is imported, then its repro.sb is replaced on disk BEFORE the first call of
// either tool — an update landing under a running server — and what ensureHome renders and what profileBArgs returns
// are still the text that was there at load. A lazy read, a read at call time and `-f` all fail here.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'profile-at-start-')));
after(() => rmSync(BASE, { recursive: true, force: true }));

// The package as a server holds it: core, units, and package.json (core/update.mjs reads the version at load).
const PKG = join(BASE, 'pkg');
for (const d of ['core', 'units']) cpSync(join(ROOT, d), join(PKG, d), { recursive: true });
cpSync(join(ROOT, 'package.json'), join(PKG, 'package.json'));
const SB = join(PKG, 'units', 'mistral', 'repro.sb');
const AT_LOAD = readFileSync(SB, 'utf8');
const { ensureHome } = await import(pathToFileURL(join(PKG, 'units', 'mistral', 'home.mjs')).href);
const { profileBArgs } = await import(pathToFileURL(join(PKG, 'units', 'gemini', 'test-run.mjs')).href);
// The update lands after the modules loaded and before either tool is first called.
const LATER = '(version 1)\n(allow default)\n';
writeFileSync(SB, LATER);

test('ensureHome renders the repro home\'s repro.sb from the text read at load, not from the file as it is now', () => {
  assert.notEqual(AT_LOAD, LATER);
  const { dir } = ensureHome({ home: join(BASE, 'fleet'), profile: 'repro' });
  assert.equal(readFileSync(join(dir, 'repro.sb'), 'utf8'), AT_LOAD);
});

test('profileBArgs hands the text read at load with -p, and names no file', () => {
  const runDir = join(BASE, 'runs', 'run-1');
  const run = { runDir, clone: join(runDir, 'clone'), tmp: join(runDir, 'tmp'), out: join(runDir, 'out'), top: join(BASE, 'work') };
  for (const d of [run.clone, run.tmp, run.out, run.top]) mkdirSync(d, { recursive: true });
  const home = join(BASE, 'home');
  mkdirSync(join(home, '.fleet'), { recursive: true });
  const args = profileBArgs(run, { home, fleet: join(home, '.fleet'), reach: { node: '^(/n)(/|$)', up: '^$' } });
  assert.equal(args.at(-2), '-p');
  assert.equal(args.at(-1), AT_LOAD);
  assert.equal(args.includes('-f'), false);
});
```

Edit the three rows that pinned `-f`:

`test/tester-neon-t7-8.test.mjs` 18–21, the import: line 19 loses `PROFILE_B, ` (it reads `  assertDeps, checkTestCommand, discardRun, parsePrograms, prepareTestRun, profileBArgs, programNeeds, readTail,`), and after line 21 (`} from '../units/gemini/test-run.mjs';`) add:

```js
import { REPRO_PROFILE } from '../units/mistral/profile.mjs';
```

`test/tester-neon-t7-8.test.mjs` 446–456, old:

```js
test('profileBArgs: a -D for each parameter profile B reads, every path resolved, then -f the package\'s repro.sb', () => {
  const w = pureWorld();
  try {
    const link = join(BASE, `home-link-${++n}`);
    symlinkSync(w.home, link);
    const a = profileBArgs(w.run, { home: link, fleet: join(link, '.omelette'), reach: { node: '^(/n)(/|$)', up: '^$' } });
    assert.equal(a.at(-2), '-f');
    // the repro read denials, Task 2 (2026-11-28): -f names repro.sb itself; the rules once appended per run are its own
    assert.equal(a.at(-1), PROFILE_B);
    assert.equal(existsSync(PROFILE_B), true);
    const params = a.slice(0, -2);
```

new:

```js
test('profileBArgs: a -D for each parameter profile B reads, every path resolved, then -p the text of repro.sb read at start', () => {
  const w = pureWorld();
  try {
    const link = join(BASE, `home-link-${++n}`);
    symlinkSync(w.home, link);
    const a = profileBArgs(w.run, { home: link, fleet: join(link, '.omelette'), reach: { node: '^(/n)(/|$)', up: '^$' } });
    assert.equal(a.at(-2), '-p');
    // cannot-start, Task 1 (2026-12-05): -p hands repro.sb's text as the modules read it; no file is named
    assert.equal(a.at(-1), REPRO_PROFILE);
    const params = a.slice(0, -2);
```

`test/tester-repro-read-t2.test.mjs`: line 5 `// profileBArgs over a hand-made run under the real OS temp root, the package's repro.sb as -f, a probe under sandbox-exec.` becomes `// profileBArgs over a hand-made run under the real OS temp root, repro.sb's text as -p, a probe under sandbox-exec.`; line 13 `import { PROFILE_B, profileBArgs } from '../units/gemini/test-run.mjs';` becomes the two lines

```js
import { profileBArgs } from '../units/gemini/test-run.mjs';
import { REPRO_PROFILE } from '../units/mistral/profile.mjs';
```

and `    assert.equal(args.at(-1), PROFILE_B);` (line 76, 77 after the import) becomes `    assert.equal(args.at(-1), REPRO_PROFILE);`.

`test/gemini-test-kernel.test.mjs`: line 970 `import { PROFILE_B, profileBArgs } from '../units/gemini/test-run.mjs';` becomes

```js
import { profileBArgs } from '../units/gemini/test-run.mjs';
import { REPRO_PROFILE } from '../units/mistral/profile.mjs';
```

and the row at 1013–1021 becomes (the title is quoted in SECURITY, Task 6 follows it):

```js
test('profile B is the text of repro.sb read at start, handed with -p, nothing written per run', PURE_RUN, () => {
  const w = world();
  try {
    const args = profileBArgs(w.run, { home: w.home, fleet: w.fleet, reach: w.reach });
    assert.equal(args.at(-2), '-p');
    assert.equal(args.at(-1), REPRO_PROFILE);
    assert.equal(existsSync(join(w.run.out, 'b.sb')), false, 'no per-run profile in out/');
  } finally { w.done(); }
});
```

### Step 1.2 — run, expect failure

`npm run test:file -- test/profile-at-start.test.mjs test/tester-neon-t7-8.test.mjs test/tester-repro-read-t2.test.mjs test/gemini-test-kernel.test.mjs`

Expected: `profile-at-start` 2 tests, 2 fail (the rendered `repro.sb` is `LATER`; `args.at(-2)` is `'-f'`); the other three files fail to load with `ERR_MODULE_NOT_FOUND` naming `units/mistral/profile.mjs`.

### Step 1.3 — implement

Create `units/mistral/profile.mjs`:

```js
/**
 * omelette-fleet :: units/mistral/profile.mjs
 * The repro profile, which is gemini_test's profile B too: units/mistral/repro.sb
 * read ONCE, when this module loads — the server's start, every import on the
 * way static — into REPRO_PROFILE. mistral_security_repro renders its home's
 * repro.sb from it (home.mjs, ensureHome) and gemini_test hands it to
 * sandbox-exec with `-p` (units/gemini/test-run.mjs, profileBArgs). One text,
 * the same bytes for both tools, never edited or appended to. What changes on
 * disk after the start — the package updated under a running session — reaches
 * neither tool until the server restarts, so the parameters a server passes and
 * the profile that reads them are of one age (spec
 * docs/superpowers/specs/2026-11-28-cannot-start-design.md, A). A repro.sb that
 * cannot be read stops the module, and the server, from loading.
 *
 * Zero deps.
 */
import { readFileSync } from 'node:fs';

/** units/mistral/repro.sb as it was when this module loaded, as text (it is UTF-8: Buffer.from(REPRO_PROFILE) gives its bytes back). */
export const REPRO_PROFILE = readFileSync(new URL('./repro.sb', import.meta.url), 'utf8');
```

`units/mistral/home.mjs`:
- lines 97–98 `import { dirname, join } from 'node:path';` / `import { fileURLToPath } from 'node:url';` become the one line `import { join } from 'node:path';` (`readFileSync` on line 96 stays: `current()` at 242 uses it).
- after line 101 `import { MISTRAL_MODELS } from './models.js';` add `import { REPRO_PROFILE } from './profile.mjs';`
- line 103 `const HERE = dirname(fileURLToPath(import.meta.url));` is removed (the blank line above it stays, before `const PROFILES`).
- line 297 `  if (profile === 'repro') files.push(['repro.sb', readFileSync(join(HERE, 'repro.sb')), 0o600]);` becomes:

```js
  if (profile === 'repro') files.push(['repro.sb', Buffer.from(REPRO_PROFILE, 'utf8'), 0o600]);
```

`units/gemini/test-run.mjs`:
- line 79 `import { fileURLToPath } from 'node:url';` is removed (its only use is `PROFILE_B`).
- after line 83 `import { locateBin } from '../../core/unit.mjs';` add `import { REPRO_PROFILE } from '../mistral/profile.mjs';`
- lines 459–466 (the `PROFILE_B` comment, `export const PROFILE_B = …` and the blank line after it) are removed.
- the doc comment 467–482 becomes:

```js
/**
 * sandbox-exec's arguments for profile B over this run: a `-D` for every param
 * repro.sb reads, then `-p` and the profile's text as the server read it when
 * its modules loaded (REPRO_PROFILE, units/mistral/profile.mjs) — no file is
 * named, so an update on disk cannot change the profile under a running
 * server, and the parameters below and the text that reads them are of one
 * age. Every path is resolved (Seatbelt matches real paths; a spelling through
 * a link would deny nothing): CLONE, TMP, OUT and RUN from the run, RUNS the
 * run dir's parent, HOME the operator's, FLEET the fleet home, SRC the work
 * tree's top, TMPROOT the OS temp root as a regex literal; NODE and NODEUP are
 * `reach`'s regexes (`{ node, up }`); TMPREAD and RUNUP are core's readEnv for
 * this run: the part of the temp root repro.sb denies reading, and the
 * directories stat-able down to the run and down to the lib/node_modules of
 * the prefix of the node this server runs on (readEnv's default) — the node of
 * toolchainReach's default `base`; a `reach` built on another base does not
 * move this chain.
 * @param {{clone: string, tmp: string, out: string, runDir: string, top: string}} run
 * @param {{home: string, fleet: string, reach: {node: string, up: string}}} o
 * @returns {string[]}
 */
```

- line 502 `  return [...params.flatMap(([k, v]) => ['-D', `${k}=${v}`]), '-f', PROFILE_B];` becomes:

```js
  return [...params.flatMap(([k, v]) => ['-D', `${k}=${v}`]), '-p', REPRO_PROFILE];
```

- `runTestCommand`'s doc, lines 597–600, old:

```
 * home) — so a refusal leaves no file in tmp/ and `run.sandboxed` as it was. A
 * missing repro.sb is not among them: profileBArgs names it without reading
 * it, and sandbox-exec refuses it at the spawn (exit 65; the command does not
 * run).
```

new:

```
 * home) — so a refusal leaves no file in tmp/ and `run.sandboxed` as it was. A
 * profile that does not load is not among them: profileBArgs hands the text
 * read at the server's start (REPRO_PROFILE), and sandbox-exec refuses it at
 * the spawn (exit 65; the command does not run).
```

### Step 1.4 — run, expect pass

`npm run test:file -- test/profile-at-start.test.mjs test/tester-neon-t7-8.test.mjs test/tester-repro-read-t2.test.mjs test/gemini-test-kernel.test.mjs test/mistral-home.test.mjs test/mistral-home-tester.test.mjs` — all pass (kernel rows skip where `sandbox-exec` cannot apply a profile). Then `npm test`: pristine.

### Step 1.5 — commit (the session)

```
git add units/mistral/profile.mjs units/mistral/home.mjs units/gemini/test-run.mjs test/profile-at-start.test.mjs test/tester-neon-t7-8.test.mjs test/tester-repro-read-t2.test.mjs test/gemini-test-kernel.test.mjs && git commit -F - <<'EOF'
fix: a running server keeps the sandbox profile it started with

A server kept its code from its start but read units/mistral/repro.sb at
every run: after an update the old code passed eleven parameters to a
profile that reads thirteen, and both repro tools failed with exit 65.
The profile is now read once when the modules load (profile.mjs); the
repro home renders it from that text and gemini_test hands it with -p.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

## Task 2 — `gemini_test` checks the profile before round 1

Coder: `omelette-coder-medium`.

Consumes: `underB` (`units/gemini/test.mjs:466–473`), `profileBArgs`, `safeLine` (359), `refuse` (541), `messageOf`, `ctx.spawnSync` (the seam the diff's chmod already reads at 727; the runtime leaves it unset, so the default `spawnSync` runs).
Produces, in `core/seatbelt.mjs`: `export const PROFILE_NOT_LOADED = 65`; `export function profileNotLoaded(r): string|null`; `export const profileRefusal = (tool: string, line: string) => string`. In `units/gemini/test.mjs`: `underB(run, { home, fleet, reach }, cmd, spawn = spawnSync, stdio = 'ignore')`. In `test/gemini-test.test.mjs`: `LOAD_LINE`, `isCheck`, `checkStub` (Task 4 uses `LOAD_LINE`).

The check's arguments are `profileBArgs`'s, the test command's own; its env is `underB`'s, as the spec names `underB` — every value profile B reads is a `-D` (Review focus). A throw from the check (a run dir replaced, a home that cannot be resolved) is logged and is not a refusal: the real command then says what is wrong, as it does today. `run.sandboxed` is not set by the check, so a refusal goes through `discardRun`. The check sits inside the budget (`deadline` is set before `prepareTestRun`), so doctor's `TEST_TAIL_S` does not move.

### Step 2.1 — the failing tests

`test/gemini-test.test.mjs` lines 346–347 (`toolWorld`'s doc), old:

```
 * `stub` replaces gemini_test's ctx.spawn; `signal` its ctx.signal; `syncStub` the spawnSync of the chmod before the
 * diff (ctx.spawnSync). Records are kept, or spooled with `spool`.
```

new:

```
 * `stub` replaces gemini_test's ctx.spawn; `signal` its ctx.signal; `syncStub` the spawnSync of the profile check
 * before round 1 and of the chmod before the diff (ctx.spawnSync). Records are kept, or spooled with `spool`.
```

Append at the end of `test/gemini-test.test.mjs`:

```js
// cannot-start, Task 2 (spec docs/superpowers/specs/2026-11-28-cannot-start-design.md, B): /usr/bin/true under
// profile B before round 1. checkStub answers the check (its last argument is /usr/bin/true) and hands every other
// spawnSync to the real one, so the diff's chmod still runs.
const LOAD_LINE = 'sandbox-exec: invalid data type of path filter; expected pattern, got boolean';
const isCheck = (args) => args.at(-1) === '/usr/bin/true';
/** ctx.spawnSync: `answer` for the profile check, the real spawnSync for the rest; `checks` collects the check's calls. */
const checkStub = (answer, checks = []) => (bin, args, opts) => {
  if (!isCheck(args)) return spawnSync(bin, args, opts);
  checks.push({ bin, args, opts });
  return answer;
};

test('a profile that does not load refuses gemini_test before agy: sandbox-exec\'s line, zero spawns, the run removed', STUB_ROW, async () => {
  const w = toolWorld({ stub: scripted({ agy: [agyOk()] }), syncStub: checkStub({ status: 65, signal: null, stderr: Buffer.from(`${LOAD_LINE}\nmore\n`) }) });
  const r = await w.call();
  assert.equal(r.isError, true);
  assert.equal(r.text, `Error: gemini_test: the sandbox profile did not load — ${LOAD_LINE}; nothing was run. If omelette-fleet was updated while this session was open, restart the session.`);
  assert.equal(w.spawns.length, 0, 'no agy run, no test run');
  assert.deepEqual(runs(), []);
});

test('a profile check that exits 71, times out, or exits 65 without sandbox-exec\'s line is not a refusal; the check gets the test command\'s own profile arguments', { ...STUB_ROW, timeout: 15_000 }, async () => {
  const answers = [
    { status: 71, signal: null, stderr: Buffer.from("sandbox-exec: execvp() of '/usr/bin/true' failed: Operation not permitted\n") },
    { status: null, signal: 'SIGTERM', stderr: null, error: Object.assign(new Error('spawnSync /usr/bin/sandbox-exec ETIMEDOUT'), { code: 'ETIMEDOUT' }) },
    { status: 65, signal: null, stderr: Buffer.from('plain\n') },
  ];
  for (const answer of answers) {
    const checks = [];
    let wrapped = null;
    const w = toolWorld({
      stub: scripted({ agy: [agyOk()], test: [(o) => { wrapped = o.wrap('/ignored', ['X']); return { out: 'ok 1\n', code: 0 }; }] }),
      syncStub: checkStub(answer, checks),
    });
    const r = await w.call();
    assert.equal(r.isError, undefined, r.text);
    assert.equal(w.spawns.filter(isAgy).length, 1);
    assert.equal(checks.length, 1);
    assert.equal(checks[0].bin, SANDBOX_EXEC);
    assert.equal(wrapped.bin, SANDBOX_EXEC);
    assert.deepEqual(checks[0].args.slice(0, -1), wrapped.args.slice(0, -1), 'the check runs under the very profile arguments the test command gets');
  }
});

test('the real profile check passes on the real profile, once, before agy', KROW, async () => {
  const seen = [];
  const w = toolWorld({ syncStub: (bin, args, opts) => { const r = spawnSync(bin, args, opts); if (isCheck(args)) seen.push([bin, r.status]); return r; } });
  const r = await w.call();
  assert.equal(r.isError, undefined, r.text);
  assert.deepEqual(seen, [[SANDBOX_EXEC, 0]]);
  assert.ok(headerOf(r.text).includes('ended: DONE'), headerOf(r.text));
});
```

### Step 2.2 — run, expect failure

`npm run test:file -- test/gemini-test.test.mjs`

Expected (macOS): the refusal row fails (`r.isError` is `undefined`, agy ran); the 71/timeout row fails at `checks.length` (0); the kernel row fails (`seen` is `[]`) where `sandbox-exec` applies a profile and skips elsewhere. Every other row passes.

### Step 2.3 — implement

`core/seatbelt.mjs` line 11, old ` * lib/node_modules.`, new:

```
 * lib/node_modules. And whether a profile loaded — sandbox-exec's exit 65 with
 * its own first line (profileNotLoaded) — with the refusal a tool gives when
 * it did not (profileRefusal).
```

`core/seatbelt.mjs`, after `sandboxExecFound` (after line 34), insert:

```js

/**
 * sandbox-exec's exit when the profile did not load: a parameter it reads was not passed, its text does not parse, its
 * file is missing (probed 2026-11-28, spec cannot-start). Exit 71 is one program that could not be executed.
 */
export const PROFILE_NOT_LOADED = 65;

/**
 * sandbox-exec's own first line when `r`, a spawnSync result whose stderr was piped, says the profile did not load —
 * exit 65 and a first stderr line opening `sandbox-exec:` — else null: a timeout, a signal, exit 71 and any other
 * exit are not a profile that did not load. The line is as sandbox-exec wrote it: the caller makes it safe.
 */
export function profileNotLoaded(r) {
  if (!r || r.status !== PROFILE_NOT_LOADED) return null;
  const first = String(r.stderr ?? '').split('\n')[0];
  return first.startsWith('sandbox-exec:') ? first : null;
}

/** A tool's refusal when its profile did not load; `line` is sandbox-exec's, already made safe by the unit. */
export const profileRefusal = (tool, line) => `Error: ${tool}: the sandbox profile did not load — ${line}; nothing was run. If omelette-fleet was updated while this session was open, restart the session.`;
```

`units/gemini/test.mjs`:
- line 71 becomes `import { SANDBOX_EXEC, assertNodeReach, profileNotLoaded, profileRefusal, sandboxExecFound } from '../../core/seatbelt.mjs';`
- after line 20 (` * the kernel allows (runTestCommand pins them).`) insert:

```
 * Then THE CHECK: /usr/bin/true once under profile B with the test command's
 * own profile arguments (underB); exit 65 with sandbox-exec's own first line —
 * the profile did not load — refuses the call before agy, the run discarded.
```

- `underB`, lines 466–473, become:

```js
/**
 * `cmd` under profile B over the run (the clone and tmp writable), no shell,
 * 30 s; spawnSync's result, which every caller but the diff's and the profile
 * check's ignores. `spawn` is spawnSync's seam for a test; `stdio` is
 * spawnSync's (the check pipes stderr to read sandbox-exec's line).
 */
function underB(run, { home, fleet, reach }, cmd, spawn = spawnSync, stdio = 'ignore') {
  return spawn(SANDBOX_EXEC, [...profileBArgs(run, { home, fleet, reach }), ...cmd], { cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: run.tmp }, stdio, timeout: CHMOD_RM_MS });
}
```

- in `runGeminiTest`, after line 604 (the `    };` that closes `wrap`) and before `const rounds = [];`, insert:

```js
    // THE CHECK (spec B): /usr/bin/true under profile B with the test command's own profile arguments, before agy
    // spends a round. Exit 65 with sandbox-exec's own line refuses; a timeout, another exit or a throw is not a
    // refusal — the real command says what is wrong.
    let loadLine = null;
    try {
      loadLine = profileNotLoaded(underB(run, { home, fleet, reach }, ['/usr/bin/true'], ctx.spawnSync, ['ignore', 'ignore', 'pipe']));
    } catch (e) {
      ctx.log(`gemini_test: the profile check could not run: ${messageOf(e)}`);
    }
    if (loadLine !== null) return refuse(`${profileRefusal('gemini_test', safeLine(loadLine, 200))}${keep ? ` — run kept: ${run.runDir}` : ''}`);
```

### Step 2.4 — run, expect pass

`npm run test:file -- test/gemini-test.test.mjs test/tester-neon-fixround.test.mjs test/tester-neon-t11-12.test.mjs test/tester-neon-t7-8.test.mjs` — all pass (the `syncStub` rows of `gemini-test.test.mjs:1215` and `tester-neon-fixround.test.mjs:597–617` answer the check too, with a timeout, SIGKILL, ENOENT or status 1/2 — none a refusal). Then `npm test`.

### Step 2.5 — commit (the session)

```
git add core/seatbelt.mjs units/gemini/test.mjs test/gemini-test.test.mjs && git commit -F - <<'EOF'
fix: gemini_test refuses before agy when the sandbox profile does not load

A profile sandbox-exec refused (exit 65) cost every round an agy run on a
test command that never ran. /usr/bin/true now runs under profile B with
the test command's own arguments before round 1; exit 65 with
sandbox-exec's line refuses the call, and says to restart the session.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

## Task 3 — `mistral_security_repro` checks the profile before Vibe

Coder: `omelette-coder-medium`. After Task 2.

Consumes: `profileNotLoaded`, `profileRefusal` (Task 2); `fixModes`'s way of calling the wrapper (`units/mistral/repro.mjs:140–144`); `childEnv`, `vibeText` (`units/mistral/adapter.mjs:688, 292`); `ctx.spawnSync`.
Produces: `export function profileCheck({ wrapper, env, spawn = spawnSync }): string|null` and the re-export `profileRefusal` in `units/mistral/repro.mjs`; the refusal in `reproOnce`. In `test/mistral-repro.test.mjs`: `world({ …, syncStub })`.

The check runs before `fix` and `clear` are set, so a refusal leaves `removeRun` its plain recursive removal — nothing sandboxed ran in the run. Its bound is 30 s; `/usr/bin/true` takes milliseconds.

### Step 3.1 — the failing tests

`test/mistral-repro.test.mjs`, `world()`:
- line 124, the doc's last text line, becomes two lines:

```
 * fake runs through the wrapper (`shell`), the answer, the exit code, the export.
 * `syncStub` is the repro tool's ctx.spawnSync: the profile check before Vibe.
```

- line 126 becomes `function world({ config, edit = () => {}, files, uncommitted, homes = HOMES, hardKillMs, syncStub } = {}) {`
- after line 152 (`        retry: (fn, o) => { retries++; return ctx.retry(fn, o); },`) insert `        ...(syncStub ? { spawnSync: syncStub } : {}),`

Append at the end of `test/mistral-repro.test.mjs`:

```js
/* ── cannot-start, Task 3 (spec docs/superpowers/specs/2026-11-28-cannot-start-design.md, B): the profile before Vibe ── */

const LOAD_LINE = 'sandbox-exec: invalid data type of path filter; expected pattern, got boolean';
/** The repro wrapper's variables: the profile's thirteen parameters (HOME among them) come from these. */
const WRAPPER_ENV = ['HOME', 'OMELETTE_FLEET_HOME', 'OMELETTE_REPRO_CLONE', 'OMELETTE_REPRO_NODE', 'OMELETTE_REPRO_NODEUP', 'OMELETTE_REPRO_OUT', 'OMELETTE_REPRO_RUN', 'OMELETTE_REPRO_RUNS', 'OMELETTE_REPRO_RUNUP', 'OMELETTE_REPRO_SRC', 'OMELETTE_REPRO_TMP', 'OMELETTE_REPRO_TMPREAD', 'OMELETTE_REPRO_TMPROOT'];

test('a profile that does not load refuses the call before Vibe: sandbox-exec\'s line, zero Vibe spawns, the run removed', { skip: !DARWIN }, async () => {
  const calls = [];
  const w = world({ syncStub: (bin, args, opts) => { calls.push({ bin, args, opts }); return { status: 65, signal: null, stderr: Buffer.from(`${LOAD_LINE}\nmore\n`) }; } });
  const tm = realpathSync(mkdtempSync(join(BASE, 'tmproot-')));
  const r = await withEnv({ TMPDIR: tm }, () => w.repro());
  assert.equal(r.text, `Error: mistral_security_repro: the sandbox profile did not load — ${LOAD_LINE}; nothing was run. If omelette-fleet was updated while this session was open, restart the session.`);
  assert.equal(r.isError, true);
  assert.equal(w.spawns().length, 0, 'Vibe never started');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].bin, join(w.fleet, 'vibe', 'repro', 'shell.sh'));
  assert.deepEqual(calls[0].args, ['-c', 'exec /usr/bin/true']);
  assert.deepEqual(readdirSync(join(tm, 'omelette-mistral-repro')), [], 'the run is removed');
});

test('a profile check that exits 71 or times out is not a refusal: Vibe runs, and the check had the wrapper\'s variables Vibe got', { skip: !DARWIN }, async () => {
  const answers = [
    { status: 71, signal: null, stderr: Buffer.from("sandbox-exec: execvp() of '/bin/bash' failed: Operation not permitted\n") },
    { status: null, signal: 'SIGTERM', stderr: Buffer.from(''), error: Object.assign(new Error('spawnSync shell.sh ETIMEDOUT'), { code: 'ETIMEDOUT' }) },
  ];
  for (const answer of answers) {
    const calls = [];
    const w = world({ syncStub: (bin, args, opts) => { calls.push({ bin, args, opts }); return answer; } });
    const r = await w.repro();
    assert.equal(r.isError, undefined, r.text);
    assert.equal(w.spawns().length, 1, 'Vibe ran');
    assert.equal(calls.length, 1);
    const vibeEnv = w.spawns()[0].env;
    for (const k of WRAPPER_ENV) {
      assert.equal(typeof vibeEnv[k], 'string', k);
      assert.equal(calls[0].opts.env[k], vibeEnv[k], k);
    }
  }
});

test('the real profile check passes on the real profile: one check through the wrapper, exit 0, then Vibe', { skip: !KERNEL }, async () => {
  const seen = [];
  const w = world({ syncStub: (bin, args, opts) => { const r = spawnSync(bin, args, opts); seen.push([bin, r.status]); return r; } });
  const r = await w.repro();
  assert.equal(r.isError, undefined, r.text);
  assert.deepEqual(seen, [[join(w.fleet, 'vibe', 'repro', 'shell.sh'), 0]]);
  assert.equal(w.spawns().length, 1);
});
```

### Step 3.2 — run, expect failure

`npm run test:file -- test/mistral-repro.test.mjs`

Expected (macOS): the refusal row fails (`r.text` is the answer, Vibe spawned once); the 71/timeout row fails at `calls.length` (0); the kernel row fails (`seen` is `[]`) where `sandbox-exec` applies a profile. Every other row passes.

### Step 3.3 — implement

`units/mistral/repro.mjs`:
- header lines 8–10, old:

```
 * node reach (`nodeUp`, `nodeReach`, `nodeEnv`, `assertNodeReach`) and the
 * read denials' two values (`readEnv`) are core/seatbelt.mjs's; the
 * gate is core/config.mjs's `reproAllowed`. This file hands them on under
```

new:

```
 * node reach (`nodeUp`, `nodeReach`, `nodeEnv`, `assertNodeReach`), the
 * read denials' two values (`readEnv`) and the refusal of a profile that did
 * not load (`profileRefusal`) are core/seatbelt.mjs's; the
 * gate is core/config.mjs's `reproAllowed`. This file hands them on under
```

- header line 13 ` * fixModes, clearRun.` becomes ` * fixModes, clearRun, profileCheck.`
- line 48 becomes `import { SANDBOX_EXEC, profileNotLoaded, sandboxExecFound } from '../../core/seatbelt.mjs';`
- line 52 becomes `export { NODEUP_NONE, assertNodeReach, nodeEnv, nodeReach, nodeUp, profileRefusal, readEnv, regexLiteral } from '../../core/seatbelt.mjs';`
- after `clearRun` (after line 155) insert:

```js

/**
 * Whether the repro profile loads, before Vibe starts: `/usr/bin/true` run THROUGH the repro wrapper with the child
 * environment Vibe will get (the way fixModes calls it), so the wrapper hands sandbox-exec the very parameters and
 * profile a model's command gets. sandbox-exec's own line when the profile did not load (core's profileNotLoaded), else
 * null — a timeout, the wrapper's own refusal or any other exit is not a refusal: Vibe's commands then say what is
 * wrong. `spawn` is spawnSync's seam for a test.
 */
export function profileCheck({ wrapper, env, spawn = spawnSync }) {
  return profileNotLoaded(spawn(wrapper, ['-c', 'exec /usr/bin/true'], { env, stdio: ['ignore', 'ignore', 'pipe'], timeout: 30_000 }));
}
```

`units/mistral/adapter.mjs`:
- lines 110–112, the `./repro.mjs` import, gains `profileCheck, profileRefusal,` between `prepareClone,` and `readEnv,`:

```js
import {
  appendPatch, assertNodeReach, assertRun, clearRun, cloneDiff, fixModes, neutraliseModelText, nodeEnv, outsideLinks, prepareClone, profileCheck, profileRefusal, readEnv, regexLiteral, removeRun, reproAllowed, reproSupported, runsRoot,
} from './repro.mjs';
```

- `reproOnce`'s doc, lines 633–643, becomes:

```js
/**
 * One repro run, never retried: a HEAD-only clone of `cwd` under runsRoot(),
 * Vibe in it with bash only, through the repro home's wrapper (Seatbelt under
 * every command); what a command left in the process group is killed when Vibe
 * exits. Before Vibe, `/usr/bin/true` runs once through the wrapper with Vibe's
 * env (profileCheck): a profile that does not load refuses the call, and the
 * run goes in one plain removal — nothing sandboxed ran in it. The answer — the
 * model's text unable to pass for the adapter's lines (neutraliseModelText) —
 * then the clone's diff under the adapter's own heading, taken once the clone
 * is made the adapter's own again (fixModes); a diff that fails is one line,
 * never the answer's loss. The run's directory goes afterwards unless
 * `reproKeep`, and then the answer's last line names the clone; a removal that
 * fails is a log line.
 */
```

- lines 687–690, old:

```js
    // The env of the wrapper's chmod -R and rm -rf: the spawn's (HOME is the operator's), so the same profile stands.
    const childEnv = { ...process.env, ...extraEnv };
    fix = () => fixModes({ wrapper: join(vibeHome, 'shell.sh'), env: childEnv, paths: [run.clone, run.tmp], log: ctx.log });
    clear = () => clearRun({ wrapper: join(vibeHome, 'shell.sh'), env: childEnv, paths: [run.clone, run.tmp] });
```

new:

```js
    // The env of the wrapper's check, chmod -R and rm -rf: the spawn's (HOME is the operator's), so the same profile stands.
    const childEnv = { ...process.env, ...extraEnv };
    const wrapper = join(vibeHome, 'shell.sh');
    // The profile must load before Vibe spends a turn (spec B). Checked before fix and clear are set: a refusal
    // removes the run in one plain pass — nothing sandboxed has run in it.
    const notLoaded = profileCheck({ wrapper, env: childEnv, spawn: ctx.spawnSync });
    if (notLoaded !== null) return { text: `${profileRefusal('mistral_security_repro', vibeText(notLoaded))}${kept}`, isError: true };
    fix = () => fixModes({ wrapper, env: childEnv, paths: [run.clone, run.tmp], log: ctx.log });
    clear = () => clearRun({ wrapper, env: childEnv, paths: [run.clone, run.tmp] });
```

### Step 3.4 — run, expect pass

`npm run test:file -- test/mistral-repro.test.mjs test/mistral-repro-tester.test.mjs test/mistral-repro-tester3.test.mjs test/tester-repro-read-fix.test.mjs` — all pass. Then `npm test`.

### Step 3.5 — commit (the session)

```
git add units/mistral/repro.mjs units/mistral/adapter.mjs test/mistral-repro.test.mjs && git commit -F - <<'EOF'
fix: mistral_security_repro refuses before Vibe when the sandbox profile does not load

A repro profile sandbox-exec refused failed inside every command of the
model, after Vibe had started. /usr/bin/true now runs through the repro
wrapper with Vibe's environment first; exit 65 with sandbox-exec's line
refuses the call before Vibe, and the run is removed.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

## Task 4 — a round that ends exit 65 ends the call

Coder: `omelette-coder-medium`. After Task 2.

Consumes: `PROFILE_NOT_LOADED` (Task 2), `firstLogLine` (`units/gemini/test.mjs:426`), `safeLine`, the loop's `ended` chain (699–714); `LOAD_LINE`, `scripted`, `NO_DONE`, `headerOf`, `roundLines` in `test/gemini-test.test.mjs`.
Produces: `function loadStopOf(r): string|null` (module-private); the `ended` reason `the sandbox profile did not load — <line>`.

`testEndOf` is unchanged: a round line still reads `not started — <line>` for 65 and 71. Only 65 with the `sandbox-exec:` line stops the loop; a cancel or a kill never does. The stop sits right after `refused` in the chain, so a cancel still wins and a `DONE` round whose test could not start ends on the profile.

`test/tester-neon-t11-12.test.mjs:706` scripts round 1's test as exit 65 with a `sandbox-exec:` line and expects five rounds: after this task that round ends the call. Its first entry moves to exit 71 (the row still pins «65 or 71 with sandbox-exec's own first line»; the 65 case is the new row's).

### Step 4.1 — the failing test

Append at the end of `test/gemini-test.test.mjs` (after Task 2's rows):

```js
test('a round whose test command still ends exit 65 with sandbox-exec\'s line ends the call there, not at rounds', STUB_ROW, async () => {
  const w = toolWorld({ stub: scripted({ agy: [NO_DONE], test: [{ out: `${LOAD_LINE}\n`, code: 65 }] }) });
  const r = await w.call({ rounds: 3 });
  assert.equal(r.isError, undefined, r.text);
  assert.equal(w.spawns.filter(isAgy).length, 1);
  assert.ok(headerOf(r.text).includes(` · 1 of at most 3 rounds · ended: the sandbox profile did not load — ${LOAD_LINE} · `), headerOf(r.text));
  assert.match(roundLines(r.text)[0], /test command: not started — sandbox-exec: invalid data type of path filter; expected pattern, got boolean \(\d+\.\d s\)$/);
});
```

`test/tester-neon-t11-12.test.mjs` line 706, old `    { out: 'sandbox-exec: sandbox_apply: Operation not permitted\n', code: 65 },`, new:

```js
    { out: 'sandbox-exec: sandbox_apply: Operation not permitted\n', code: 71 },
```

### Step 4.2 — run, expect failure

`npm run test:file -- test/gemini-test.test.mjs test/tester-neon-t11-12.test.mjs`

Expected (macOS): the new row fails (three agy rounds, `ended: rounds reached`); the edited t11-12 row passes before and after.

### Step 4.3 — implement

`units/gemini/test.mjs` (line numbers after Task 2, by old text):
- the seatbelt import becomes `import { PROFILE_NOT_LOADED, SANDBOX_EXEC, assertNodeReach, profileNotLoaded, profileRefusal, sandboxExecFound } from '../../core/seatbelt.mjs';`
- the LOOP header, old:

```
 * with the test command's end, time and output (roundPrompt). It goes on only
 * after an answer without DONE, below `rounds`, with an id to resume and no
 * cancel; the test command runs after every round but a quota, failed or
```

new:

```
 * with the test command's end, time and output (roundPrompt). It goes on only
 * after an answer without DONE, below `rounds`, with an id to resume, no
 * cancel and a test run that did not end exit 65 with sandbox-exec's own line
 * (the profile did not load: no round changes that); the test command runs
 * after every round but a quota, failed or
```

- after `testEndOf` (the function ending `  return \`exit ${r.code}\`;` / `}`) insert:

```js

/**
 * Why the loop stops after a test run, or null: exit 65 with sandbox-exec's own
 * first line is the profile not loading, which nothing a round writes changes
 * (spec B) — sandbox-exec's line, made safe. A cancel or a kill is not; exit 71
 * names one program, which a round may fix.
 */
function loadStopOf(r) {
  if (r.cancelled || r.killed || r.code !== PROFILE_NOT_LOADED) return null;
  const line = firstLogLine(r.log);
  return line.startsWith('sandbox-exec:') ? safeLine(line, 200) : null;
}
```

- in the loop, old:

```js
      let refused = null;
      let testCancelled = false;
```

new:

```js
      let refused = null;
      let testCancelled = false;
      let loadStop = null;
```

- old:

```js
            testCancelled = !!r.cancelled;
            Object.assign(line, { testEnd: testEndOf(r, { budgetBound: timeoutMs < limit }), testMs: r.ms, tail: empty ? null : r.tail });
```

new:

```js
            testCancelled = !!r.cancelled;
            loadStop = loadStopOf(r);
            Object.assign(line, { testEnd: testEndOf(r, { budgetBound: timeoutMs < limit }), testMs: r.ms, tail: empty ? null : r.tail });
```

- old:

```js
      else if (refused) ended = refused;
      else if (round.end === 'quota exhausted') ended = 'quota exhausted';
```

new:

```js
      else if (refused) ended = refused;
      else if (loadStop !== null) ended = `the sandbox profile did not load — ${loadStop}`;
      else if (round.end === 'quota exhausted') ended = 'quota exhausted';
```

### Step 4.4 — run, expect pass

`npm run test:file -- test/gemini-test.test.mjs test/tester-neon-t11-12.test.mjs test/tester-neon-fixround.test.mjs` — all pass. Then `npm test`.

### Step 4.5 — commit (the session)

```
git add units/gemini/test.mjs test/gemini-test.test.mjs test/tester-neon-t11-12.test.mjs && git commit -F - <<'EOF'
fix: a gemini_test round whose test command finds the profile unloadable ends the call

Exit 65 with sandbox-exec's own line is the profile not loading, which no
round can change; the loop went on to rounds. It now ends there, saying
so. Exit 71 names one program and goes on as before.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

## Task 5 — the venv script's second form

Coder: `omelette-coder-medium` (the parser, the writer and the escaping are printed).

Consumes: `relocateVenv(copy, src)` and its caller `copyDeps` (`units/gemini/test-run.mjs:411–420`, the log line's count), `lstatOrNull`, `SCRIPT_MAX`; `world()` in `test/gemini-test-kernel.test.mjs`.
Produces: `relocateVenv(copy, src): number` (same signature; both forms counted); module-private `SHEBANG_MAX`, `SH_OPEN`, `SH_ARGS`, `SH_CLOSE`, `BLANK`, `SH_ESCAPES`, `SH_SPECIAL`, `scriptWord(s)`, `venvScript(t, srcBin)`, `venvShebang(copyBin, script)`. In the kernel test file: `world({ …, prepare })`.

What was probed, 2026-12-05 (Homebrew Python 3.15.0, macOS `/bin/sh`): `python3 -m venv "<dir with space>/.venv"` writes `bin/pip` as `#!/bin/sh\n'''exec' "<src>/bin/python3.15" "$0" "$@"\n' '''\nimport sys\n…`. The routine below, on a path holding a space, `$HOME`, `"q"`, a backtick pair, `\z`, `'`, `''`, `'''`, `$(echo Y)`, `${PATH}` and `$'x'`: `/bin/sh` exec'd exactly the copy's interpreter with `$0` the script, and `python3 -W error` compiled the file. The spec's literal escaping (a backslash before `$` and the backtick) is inert under sh but is an invalid Python escape inside lines 2–3, which Python reads as a `'''` string: `SyntaxError: "\$" is an invalid escape sequence` under `-W error` (a SyntaxWarning by default, «will not work in the future»). So `$` and the backtick leave the double quotes for single ones, and `'` is escaped too, since a run of three in the path would end Python's string (Open questions, 1). Not run by the planner: Linux's `/bin/sh` (dash) on these rows, the kernel row, and `xcode-select -p` on a Mac without developer tools.

pip's bound, from distlib: the plain line when `b' ' not in executable` and `len(executable) + len(post_interp) + 3 <= 512` on macOS (`#!`, the newline). Here: no blank in the copy's interpreter path and `#!<exe><args>` plus its newline at most 512 bytes. «Whitespace» is read as the ASCII blanks only (space, tab, LF, CR, VT, FF): the file is viewed as latin1, where a UTF-8 continuation byte 0xA0 or 0x85 would match `\s` (the `à` row pins that).

### Step 5.1 — the failing tests

`test/gemini-test-run.test.mjs`:
- line 9 becomes `import { execFileSync, spawnSync } from 'node:child_process';`
- after line 13 (`import { cloneDiff, removeRun } from '../core/clone.mjs';`) add `import { locateBin } from '../core/unit.mjs';`
- after the venv row that ends at line 353, insert:

```js
// cannot-start, Task 5 (spec docs/superpowers/specs/2026-11-28-cannot-start-design.md, C): pip's /bin/sh form of a
// console script, which it writes when the interpreter's path holds a space (or passes 512 bytes on macOS), is
// relocated too, and each script is written in the form the copy's path needs. relocateVenv over a hand-made bin:
// no git, no run, every platform.
const VENV_ROW = { timeout: 2_000 };
/** pip's /bin/sh form (distlib): the interpreter's path double-quoted when it holds a space, nothing escaped. */
const shForm = (exe, args = '') => `#!/bin/sh\n'''exec' ${exe.includes(' ') ? `"${exe}"` : exe}${args} "$0" "$@"\n' '''\n`;
const BODY = 'import sys\nfrom pip._internal.cli.main import main\nsys.exit(main())\n';
/** A venv's bin under `dir`: name → content, each 0755. */
function fakeVenv(dir, scripts) {
  mkdirSync(join(dir, 'bin'), { recursive: true });
  for (const [name, text] of Object.entries(scripts)) {
    writeFileSync(join(dir, 'bin', name), text);
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  return dir;
}
/** A directory under BASE whose path is exactly `len` bytes (ASCII components of at most 201). */
function pathOfLength(len) {
  let p = join(BASE, `len-${++n}`);
  assert.ok(len - p.length >= 2, `BASE leaves room for ${len}`);
  while (len - p.length > 202) p = join(p, 'd'.repeat(200));
  p = join(p, 'e'.repeat(len - p.length - 1));
  mkdirSync(p, { recursive: true });
  assert.equal(Buffer.byteLength(p), len);
  return p;
}
/** python3 to read a rewritten script: on PATH, and not macOS's /usr/bin/python3 shim with no developer tools behind it. */
const PYTHON = (() => {
  const p = locateBin('python3');
  if (!p) return null;
  if (p === '/usr/bin/python3' && process.platform === 'darwin' && spawnSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore', timeout: 5_000 }).status !== 0) return null;
  return p;
})();
// Every character sh reads inside double quotes, Python's own quote in runs of one to three, a command substitution,
// a parameter expansion and an ANSI-C quote.
const ODD = 'sp $HOME "q" `b` \\z \' \'\' \'\'\' $(echo Y) ${PATH} $\'x\'';

test('a /bin/sh script whose source path holds a space becomes the plain #! line when the copy\'s path holds no blank (a non-ASCII letter is none); its mode kept', VENV_ROW, () => {
  const src = join(BASE, `venv src ${++n}`, '.venv');
  // à is C3 A0 in UTF-8: read as latin1, A0 is a no-break space, which is not a blank here.
  const copy = fakeVenv(join(BASE, `venv-copy-à-${n}`, '.venv'), { pip: `${shForm(`${src}/bin/python3.15`)}${BODY}` });
  assert.equal(relocateVenv(copy, src), 1);
  assert.equal(readFileSync(join(copy, 'bin', 'pip'), 'utf8'), `#!${copy}/bin/python3.15\n${BODY}`);
  assert.equal(statSync(join(copy, 'bin', 'pip')).mode & 0o777, 0o755);
});

test('a script whose source path holds no space becomes the /bin/sh form, the copy\'s path double-quoted, when that path holds one: from the plain line and from the unquoted /bin/sh form, arguments and body kept', VENV_ROW, () => {
  const src = join(BASE, `venv-src-${++n}`, '.venv');
  const copy = fakeVenv(join(BASE, `venv copy ${n}`, '.venv'), {
    pytest: `#!${src}/bin/python -E\n${BODY}`,
    pip: `${shForm(`${src}/bin/python3.15`)}${BODY}`,
  });
  assert.equal(relocateVenv(copy, src), 2);
  assert.equal(readFileSync(join(copy, 'bin', 'pytest'), 'utf8'), `#!/bin/sh\n'''exec' "${copy}/bin/python" -E "$0" "$@"\n' '''\n${BODY}`);
  assert.equal(readFileSync(join(copy, 'bin', 'pip'), 'utf8'), `#!/bin/sh\n'''exec' "${copy}/bin/python3.15" "$0" "$@"\n' '''\n${BODY}`);
});

test('a copy path holding $, ", a backtick, \\ and \' stays inert: the rewritten script execs exactly the copy\'s interpreter, and Python reads it under -W error', { timeout: 10_000 }, () => {
  const src = join(BASE, `venv src ${++n}`, '.venv');
  const copy = fakeVenv(join(BASE, `inert-${n}`, ODD), { pip: `${shForm(`${src}/bin/python3.15`)}${BODY}` });
  // The copy's "interpreter": a script that says what it was run as, so the exec needs no Python.
  writeFileSync(join(copy, 'bin', 'python3.15'), '#!/bin/sh\nprintf \'ran:%s|%s\\n\' "$0" "$1"\n');
  chmodSync(join(copy, 'bin', 'python3.15'), 0o755);
  assert.equal(relocateVenv(copy, src), 1);
  const pip = join(copy, 'bin', 'pip');
  const r = spawnSync(pip, [], { encoding: 'utf8', timeout: 5_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `ran:${copy}/bin/python3.15|${pip}\n`);
  if (PYTHON) {
    const py = spawnSync(PYTHON, ['-W', 'error', '-c', 'import sys; compile(open(sys.argv[1], "rb").read(), sys.argv[1], "exec")', pip], { encoding: 'utf8', timeout: 5_000 });
    assert.equal(py.status, 0, py.stderr);
  }
});

test('a script in neither form is left byte for byte, and none is counted', VENV_ROW, () => {
  const src = join(BASE, `venv src ${++n}`, '.venv');
  const scripts = {
    envpy: '#!/usr/bin/env python3\nprint(1)\n',
    shell: '#!/bin/sh\necho hi\n',
    other: `${shForm('/elsewhere/bin/python3')}${BODY}`,
    third: `#!/bin/sh\n'''exec' "${src}/bin/python3" "$0" "$@"\necho x\n`,
    tail: `#!/bin/sh\n'''exec' "${src}/bin/python3" "$0" "$@"; touch x\n' '''\n${BODY}`,
  };
  const copy = fakeVenv(join(BASE, `venv copy ${n}`, '.venv'), scripts);
  assert.equal(relocateVenv(copy, src), 0);
  for (const [name, text] of Object.entries(scripts)) assert.equal(readFileSync(join(copy, 'bin', name), 'utf8'), text, name);
});

test('the plain line is written while it fits 512 bytes, the /bin/sh form past it (pip\'s bound on macOS)', VENV_ROW, () => {
  const src = join(BASE, `venv-src-${++n}`, '.venv');
  const script = `#!${src}/bin/python\nprint(1)\n`;
  // '#!' + the copy + '/bin/python' + '\n' is 512 bytes for a copy path of 498, 513 for 499.
  const fits = fakeVenv(pathOfLength(498), { tool: script });
  const over = fakeVenv(pathOfLength(499), { tool: script });
  assert.equal(relocateVenv(fits, src), 1);
  assert.equal(relocateVenv(over, src), 1);
  assert.equal(readFileSync(join(fits, 'bin', 'tool'), 'utf8'), `#!${fits}/bin/python\nprint(1)\n`);
  assert.equal(readFileSync(join(over, 'bin', 'tool'), 'utf8'), `#!/bin/sh\n'''exec' "${over}/bin/python" "$0" "$@"\n' '''\nprint(1)\n`);
});
```

The 512 row is beyond the spec's list: it pins the spec's own bound («fits 512 bytes»), the one number a `<` for `<=` mutant moves, and costs milliseconds.

`test/gemini-test-kernel.test.mjs`:
- line 48, ` * one tool runs runTestCommand with the row's options. \`deps\` are copied into the clone before the run.`, becomes:

```
 * one tool runs runTestCommand with the row's options. `deps` are copied into the clone before the run;
 * `prepare(work)` runs on the work tree after its files are written, before the run is made.
```

- line 50 becomes `function world({ files = {}, ignored = [], untracked = {}, deps = [], prepare = null } = {}) {`
- after line 69 (`  write(untracked);`) insert `  if (prepare) prepare(work);`
- append at the end of the file:

```js
// cannot-start, Task 5 (spec C): a venv made under a path with a space is copied to a path with a space; pip's /bin/sh
// console script, relocated, runs the copy's interpreter under profile B (before: it named the work tree's, which the
// profile denies, exit 126).
/** python3 for the venv row: on PATH, and not macOS's /usr/bin/python3 shim with no developer tools behind it. */
const PYTHON = (() => {
  const p = KERNEL ? locateBin('python3') : null;
  if (!p) return null;
  if (p === '/usr/bin/python3' && spawnSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore', timeout: 5_000 }).status !== 0) return null;
  return p;
})();

test('a venv made under a path with a space and copied to one: the relocated bin/pip runs the copy\'s interpreter under profile B', { timeout: 60_000, skip: !PYTHON }, async () => {
  const w = world({ ignored: ['py env'], deps: ['py env'], prepare: (work) => execFileSync(PYTHON, ['-m', 'venv', join(work, 'py env')], { timeout: 30_000, stdio: 'ignore' }) });
  try {
    const copy = join(w.run.clone, 'py env');
    const pip = join(copy, 'bin', 'pip');
    const head = readFileSync(pip, 'utf8').split('\n').slice(0, 3).join('\n');
    assert.ok(head.startsWith(`#!/bin/sh\n'''exec' "${copy}/bin/python`), head);
    const r = await w.exec({ args: [pip, '--version'] });
    const out = readFileSync(r.log, 'utf8');
    assert.equal(r.code, 0, out);
    assert.ok(out.includes(` from ${join(copy, 'lib')}`), out);
  } finally { w.done(); }
});
```

### Step 5.2 — run, expect failure

`npm run test:file -- test/gemini-test-run.test.mjs test/gemini-test-kernel.test.mjs`

Expected: in `gemini-test-run`, the `à` row fails (count 0), the reverse row fails (count 1: `pip`'s unquoted form is not read, `pytest` is written as a plain line with a space), the inert row fails (count 0), the 512 row fails (`over` written as a plain line); the neither-form row passes before and after. In the kernel file the venv row fails (pip names the work tree's interpreter: exit 126, «Operation not permitted») where a profile applies and `python3` is there, and skips elsewhere.

### Step 5.3 — implement

`units/gemini/test-run.mjs` (Task 1's edits leave these lines where they were):
- the DEPS header, lines 45–47, old:

```
 * `info/exclude` too, for speed), and a
 * venv's console scripts get their shebang moved from the work tree's
 * interpreter, which profile B denies, to the copy's. Nothing else of the work
 * tree enters the copy.
```

new:

```
 * `info/exclude` too, for speed), and a
 * venv's console scripts — the plain `#!` form and pip's `/bin/sh` form — are
 * made to name the copy's interpreter, not the work tree's, which profile B
 * denies (relocateVenv). Nothing else of the work tree enters the copy.
```

- lines 428–457 (`relocateVenv` and its doc) are replaced by:

```js
/** pip's bound on a plain `#!` line on macOS (distlib's max_shebang_length), its newline counted. */
const SHEBANG_MAX = 512;
/** distlib's /bin/sh form: its opening up to the interpreter, the arguments it passes on, its third line. */
const SH_OPEN = "#!/bin/sh\n'''exec' ";
const SH_ARGS = ' "$0" "$@"';
const SH_CLOSE = "\n' '''";
/** What a plain `#!` line cannot carry in its interpreter's path: the kernel ends it at a newline and splits it at a blank. ASCII only — the text is latin1. */
const BLANK = /[ \t\n\r\v\f]/;
/**
 * Each character special to sh inside double quotes, or to Python inside the ''' string that lines 2–3 also are:
 * `\` and `"` backslash-escaped (both valid Python escapes); `$` and the backtick closed out of the double quotes into
 * single ones (`\$` is an invalid Python escape: a SyntaxWarning, an error under -W error); `'` closed out and
 * backslash-escaped, so no run of three can end Python's string.
 */
const SH_ESCAPES = { '\\': '\\\\', '"': '\\"', $: `"'$'"`, '`': `"'\`'"`, "'": `"\\'"` };
const SH_SPECIAL = /[\\"$`']/g;
/** `s` as one double-quoted word sh leaves inert and Python reads under -W error. */
const scriptWord = (s) => `"${s.replace(SH_SPECIAL, (c) => SH_ESCAPES[c])}"`;

/**
 * The interpreter a venv script runs, when the script is in one of pip's two
 * forms and names an interpreter under `srcBin` (`<src>/bin/`, latin1): `{ name,
 * args, rest }` — the interpreter's name under bin, whatever follows it on its
 * line (interpreter arguments), and the file from the end of the form's last
 * line on, its newline included. Else null. The plain form is `#!<src>/bin/…`.
 * The /bin/sh form is distlib's: `#!/bin/sh`, then `'''exec' <exe><args> "$0"
 * "$@"` with `<exe>` double-quoted when it holds a space (nothing escaped), then
 * `' '''` alone on its line.
 */
function venvScript(t, srcBin) {
  const split = (s) => {
    const cut = s.search(/[ \t]/);
    return cut < 0 ? { name: s, args: '' } : { name: s.slice(0, cut), args: s.slice(cut) };
  };
  if (t.startsWith(`#!${srcBin}`)) {
    const eol = t.indexOf('\n');
    const line = eol < 0 ? t : t.slice(0, eol);
    return { ...split(line.slice(2 + srcBin.length)), rest: eol < 0 ? '' : t.slice(eol) };
  }
  if (!t.startsWith(SH_OPEN)) return null;
  const eol = t.indexOf('\n', SH_OPEN.length);
  if (eol < 0) return null;
  const line = t.slice(SH_OPEN.length, eol);
  if (!line.endsWith(SH_ARGS)) return null;
  const word = line.slice(0, -SH_ARGS.length);
  let found;
  if (word.startsWith(`"${srcBin}`)) {
    const close = word.indexOf('"', 1 + srcBin.length);
    if (close < 0) return null;
    found = { name: word.slice(1 + srcBin.length, close), args: word.slice(close + 1) };
  } else if (word.startsWith(srcBin)) {
    found = split(word.slice(srcBin.length));
  } else {
    return null;
  }
  const end = eol + SH_CLOSE.length;
  if (t.slice(eol, end) !== SH_CLOSE || (end < t.length && t[end] !== '\n')) return null;
  return found.name ? { ...found, rest: t.slice(end) } : null;
}

/**
 * The script written back for the copy (`copyBin`, `<copy>/bin/`, latin1): the
 * plain `#!<copy>/bin/<name><args>` line when that path holds no blank and the
 * line, its newline counted, fits SHEBANG_MAX bytes; else the /bin/sh form with
 * the path as scriptWord writes it. `args` and `rest` as venvScript read them.
 */
function venvShebang(copyBin, { name, args, rest }) {
  const exe = `${copyBin}${name}`;
  const plain = `#!${exe}${args}`;
  if (!BLANK.test(exe) && plain.length + 1 <= SHEBANG_MAX) return `${plain}${rest}`;
  return `${SH_OPEN}${scriptWord(exe)}${args}${SH_ARGS}${SH_CLOSE}${rest}`;
}

/**
 * A copied venv's console scripts made to run the copy's interpreter: each
 * regular file directly under `<copy>/bin` (lstat: a link is left as it is), at
 * most 64 KB, in one of the two forms pip writes (venvScript) — the plain
 * `#!<src>/bin/<name>` line, or the /bin/sh form whose second line execs
 * `<src>/bin/<name>`, quoted or not — is written back in the form the COPY's
 * path needs (venvShebang): the plain line when `<copy>/bin/<name>` holds no
 * blank and the line fits 512 bytes, else the /bin/sh form with the path
 * double-quoted and escaped. `<name>`, its interpreter arguments and the rest
 * of the file are kept byte for byte (read as latin1: one character a byte, so
 * lengths are bytes and nothing is re-encoded), the mode too. A script in
 * neither form, and a `bin` that is not a directory (a link included), are left
 * alone. Untouched, `.venv/bin/pytest` would name the work tree's interpreter,
 * which profile B denies.
 * @returns {number} how many scripts were rewritten, both forms counted
 */
export function relocateVenv(copy, src) {
  const bin = join(copy, 'bin');
  const st = lstatOrNull(bin);
  if (!st || !st.isDirectory()) return 0;
  const srcBin = Buffer.from(`${src}/bin/`).toString('latin1');
  const copyBin = Buffer.from(`${copy}/bin/`).toString('latin1');
  let count = 0;
  for (const name of readdirSync(bin)) {
    const p = join(bin, name);
    const f = lstatSync(p);
    if (!f.isFile() || f.size > SCRIPT_MAX) continue;
    const script = venvScript(readFileSync(p).toString('latin1'), srcBin);
    if (!script) continue;
    const mode = f.mode & 0o7777;
    if (!(mode & 0o200)) chmodSync(p, mode | 0o200);
    writeFileSync(p, Buffer.from(venvShebang(copyBin, script), 'latin1'));
    chmodSync(p, mode);
    count++;
  }
  return count;
}
```

A plain script whose copy path is plain too comes out byte for byte as before (`#!<copy>/bin/` + the rest of its first line + the rest of the file), so the existing row at `test/gemini-test-run.test.mjs:325` stands unchanged.

### Step 5.4 — run, expect pass

`npm run test:file -- test/gemini-test-run.test.mjs test/gemini-test-kernel.test.mjs test/gemini-test.test.mjs` — all pass (the kernel venv row skips without a profile or `python3`). Then `npm test`.

### Step 5.5 — commit (the session)

```
git add units/gemini/test-run.mjs test/gemini-test-run.test.mjs test/gemini-test-kernel.test.mjs && git commit -F - <<'EOF'
fix: a copied venv's pip runs the copy's interpreter when a path holds a space

pip writes a console script as #!/bin/sh plus an exec line when the
interpreter's path holds a space; relocateVenv read only the plain #!
form, so such a script ran the work tree's interpreter, which profile B
denies. Both forms are read now and written in the form the copy's path
needs, the path escaped so neither sh nor Python reads anything into it.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

## Task 6 — docs and comments

A docs dispatch to a cheaper model, after Tasks 1–5 are committed; Task 7 is the same dispatch's second commit. No test is written for prose. Each edit names the old text; keep each paragraph's shape (one bold lead, then sentences), add no section.

1. `docs/SECURITY.md:268` (under `#mistral-posture`), after the sentence

```
`bash` runs through the home's `shell.sh`, which execs `sandbox-exec` with `repro.sb`.
```

add:

```
That `repro.sb` is rendered from the text the server read when it started, so a server keeps the profile it started with until its session restarts. Before Vibe starts, the unit runs `/usr/bin/true` once through the same wrapper with Vibe's environment; a profile that does not load (exit 65 and `sandbox-exec`'s own line) refuses the call, and Vibe never starts.
```

2. `docs/SECURITY.md:312` (`#mistral-confirm`): add the kernel row `"the real profile check passes on the real profile: one check through the wrapper, exit 0, then Vibe"` to the list of `test/mistral-repro.test.mjs` titles.
3. `docs/SECURITY.md:326` (under `#gemini-test-posture`), old:

```
The text of `units/mistral/repro.sb`, read at run time, with nothing appended and no per-run profile file.
```

new:

```
The text of `units/mistral/repro.sb` as the server read it when it started, handed to `sandbox-exec` with `-p`: nothing appended, no per-run profile file, and nothing on disk an update could change under a running server. Before round 1 the unit runs `/usr/bin/true` under it with the test command's own arguments: exit 65 with `sandbox-exec`'s own line refuses the call before agy, and a round whose test command still ends that way ends the call (`ended: the sandbox profile did not load — …`).
```

4. `docs/SECURITY.md:352` (under `#gemini-test-misses`), old:

```
A copied venv's console scripts are relocated only when their first line names the work tree's own `bin/` path; a script that names another spelling of it, or an absolute link in `.bin`, is not relocated and fails closed.
```

new:

```
A copied venv's console scripts are relocated when they name the work tree's own `bin/` path in either form pip writes — the plain `#!` line, or the `/bin/sh` form it uses for a path with a space or past 512 bytes — and are written back in the form the copy's path needs, the path double-quoted with `\`, `"`, `$`, the backtick and `'` escaped. A script that names another spelling of the path, or an absolute link in `.bin`, is not relocated and fails closed.
```

5. `docs/SECURITY.md:359` (`#gemini-test-confirm`): the title `"profile B is the package's repro.sb, nothing written per run"` becomes `"profile B is the text of repro.sb read at start, handed with -p, nothing written per run"`; add `"a venv made under a path with a space and copied to one: the relocated bin/pip runs the copy's interpreter under profile B"` to B's list, and say that `test/gemini-test.test.mjs` holds `"the real profile check passes on the real profile, once, before agy"`.
6. `docs/ADAPTERS.md:364`, two places. Old:

```
The kernel profile is `units/mistral/repro.sb`; the unit's home renders it, and a wrapper (`shell.sh`) runs every `bash` command under `sandbox-exec`.
```

new:

```
The kernel profile is `units/mistral/repro.sb`, read once when the server starts (`units/mistral/profile.mjs`); the unit's home renders it from that text, and a wrapper (`shell.sh`) runs every `bash` command under `sandbox-exec`, after one `/usr/bin/true` through it with Vibe's environment that refuses the call when the profile does not load.
```

Old:

```
under `units/mistral/repro.sb` itself, nothing appended and no per-run profile
```

new:

```
under the text of `units/mistral/repro.sb` the server read when it started, handed with `-p`, nothing appended and no per-run profile
```

7. `docs/CONFIG.md:484`, old:

```
The repro home also holds `repro.sb` and `shell.sh`.
```

new:

```
The repro home also holds `repro.sb`, rendered from the text the server read when it started (a server keeps it until its session restarts), and `shell.sh`.
```

8. `docs/CONFIG.md:527`, old:

```
a script whose first line names the work tree's `.venv/bin/` is rewritten to name the copy's.
```

new:

```
a script that names the work tree's `.venv/bin/`, on its `#!` line or in the `/bin/sh` form pip writes for a path with a space, is rewritten to name the copy's, in the form the copy's path needs.
```

9. `units/gemini/test-run.mjs:49–50`, old:

```
 * PROFILE B — the test command runs once per round under units/mistral/repro.sb
 * itself, the package's file with nothing appended (profileBArgs,
```

new:

```
 * PROFILE B — the test command runs once per round under units/mistral/repro.sb
 * as the server read it at start (REPRO_PROFILE, handed with -p), nothing
 * appended (profileBArgs,
```

10. `units/mistral/home.mjs:57`, old ` *   repro.sb     repro only: units/mistral/repro.sb, byte for byte — the probe`, new:

```
 *   repro.sb     repro only: units/mistral/repro.sb as the server read it at
 *                start (profile.mjs, REPRO_PROFILE), byte for byte — the probe
```

11. `core/seatbelt.mjs` (lines 15–19 after Task 2), old:

```
 * Used by Mistral's repro (units/mistral/repro.mjs re-exports it; the profile
 * is units/mistral/repro.sb, handed these values by the wrapper of
 * units/mistral/home.mjs) and by gemini_test (units/gemini/test-run.mjs, which
 * runs its test command under the same profile). The profiles stay with their
 * units: this module renders none.
```

new:

```
 * Used by Mistral's repro (units/mistral/repro.mjs re-exports it; the profile
 * is units/mistral/repro.sb as the server read it at start — profile.mjs's
 * REPRO_PROFILE, rendered into the repro home — handed these values by the
 * wrapper of units/mistral/home.mjs) and by gemini_test
 * (units/gemini/test-run.mjs, which runs its test command under the same
 * text, handed with -p). The profiles stay with their units: this module
 * renders none.
```

Run: `npm test` (comments only in code; the run shows nothing broke). Commit (the session):

```
git add docs/SECURITY.md docs/ADAPTERS.md docs/CONFIG.md units/gemini/test-run.mjs units/mistral/home.mjs core/seatbelt.mjs && git commit -F - <<'EOF'
docs: SECURITY, ADAPTERS and CONFIG — the profile read at start, the check before the first spawn, the venv's /bin/sh scripts

1.13.0 wrote that repro.sb is read at run time; it is read once when the
server starts now, and both repro tools check it loads before the model
runs. The module headers that said the same follow.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

## Task 7 — the release lines

The docs dispatch's second commit. `package.json` line 3 and `mods/omelette-fleet/.claude-plugin/plugin.json` line 3: `"version": "1.14.3",` becomes `"version": "1.14.4",` in both (`test/mod-skeleton.test.mjs:66` pins them equal). `CHANGELOG.md`: between `# Changelog` and `## 1.14.3 — 2026-12-04` insert:

```
## 1.14.4 — 2026-12-05

`gemini_test` and `mistral_security_repro` no longer spend a model run on a sandbox profile that cannot load, and a copied venv whose path holds a space runs the copy's interpreter. Map: [SECURITY, Mistral's posture](docs/SECURITY.md#mistral-posture) and [`gemini_test`'s posture](docs/SECURITY.md#gemini-test-posture) for the profile read at start and the check; [what `gemini_test` misses](docs/SECURITY.md#gemini-test-misses) for the venv scripts.

- **The profile is read once, when the server starts.** A unit server kept its code from its start but read `units/mistral/repro.sb` at every run: after an update the old code passed eleven parameters to a profile that reads thirteen, `sandbox-exec` refused it (exit 65), and `gemini_test` spent three agy rounds on a test command that never ran. `units/mistral/profile.mjs` reads the file when the modules load; `mistral_security_repro` renders its home's `repro.sb` from that text and `gemini_test` hands it to `sandbox-exec` with `-p`. One text, the same bytes for both tools, nothing appended.
- **A profile that does not load refuses the call before the model starts.** Both tools run `/usr/bin/true` under the profile once, with the arguments their real commands get, after the run's directories exist. Exit 65 with `sandbox-exec`'s own line refuses the call — `Error: <tool>: the sandbox profile did not load — <the line>; nothing was run. If omelette-fleet was updated while this session was open, restart the session.` — with no agy run and no Vibe started. A timeout or another exit is not a refusal.
- **A round that ends on the profile ends the call.** In `gemini_test`'s loop a round whose test command still ends exit 65 with `sandbox-exec`'s line ends the call (`ended: the sandbox profile did not load — …`). Exit 71, one program that could not be executed, goes on as before.
- **A venv's `/bin/sh` console scripts are relocated.** pip writes a console script as `#!/bin/sh` plus an `exec` line when the interpreter's path holds a space (or passes 512 bytes on macOS). `gemini_test` relocated only the plain `#!` form, so such a script ran the work tree's interpreter, which profile B denies (exit 126); there since 1.13.0. Both forms are read now and written back in the form the copy's path needs, the path double-quoted with `\`, `"`, `$`, the backtick and `'` escaped.
- **Upgrading.** From this release a server keeps the profile it read at start until its session restarts: a session that was open during an upgrade runs the profile it started with, so restart the sessions that use `gemini_test` or `mistral_security_repro` to run the new one. A server started before 1.14.4 still reads the file at every run until it is restarted.
```

Run: `npm run test:file -- test/mod-skeleton.test.mjs`, then `npm test`. Commit (the session):

```
git add package.json mods/omelette-fleet/.claude-plugin/plugin.json CHANGELOG.md && git commit -F - <<'EOF'
chore: 1.14.4 — version and CHANGELOG

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

MEASUREMENTS' vendor CLI row and units line are the session's, at the live gate.

## Open questions

1. **The escaping routine departs from the spec's words.** The spec says «`\`, `"`, `$` and the backtick escaped»; a backslash before `$` or the backtick is inert in sh but an invalid escape in the Python string lines 2–3 also are (Python 3.15: SyntaxWarning, an error under `-W error`, «will not work in the future»). The plan writes `$` as `"'$'"`, the backtick as ``"'`'"``, and escapes `'` as `"\'"` as well (a run of three would end Python's string). The spec leaves «the exact escaping routine» to the plan; its sentence still names backslashes. The session rules whether the spec's line is amended.
2. **A missing or unreadable `repro.sb` now stops the gemini and mistral servers at start** (a throw at module load), where before only `gemini_test` and the repro call failed at call time; gemini's other tools go with it. Kept: the package ships the file, and a lazy fallback is the failure the spec names. The alternative is a `null` value both tools refuse on.
3. **A mid-loop exit 65 leaves its run directory.** The cleanup after a sandboxed spawn goes through profile B, which does not load; `removeSandboxedRun` then leaves the run. Pre-existing (today the same run ends at `rounds` with the same leftover); the call now ends sooner. Out of scope; a backlog line if the session wants one.
4. **With `mistral.reproKeep` the repro refusal carries the unit's kept paragraph** (`\n\n_(clone kept: …)_`), as the unit's other answers do; the spec says «one line». Without the key it is one line.
5. **`gemini_test`'s check env is `underB`'s, not the test command's** — the spec names `underB`, and profile B reads only `-D` parameters; the Task 2 row compares the arguments. Listed so a reviewer reads it as ruled, not missed.

## Self-review

- **Spec coverage.** A: Task 1 (one value at load through static imports, `ensureHome` from it, `-p` and no `-f`; the spec's A test row is `test/profile-at-start.test.mjs`). B: Task 2 (gemini check through `underB` before round 1, the refusal text, zero agy spawns, run discarded, 71/timeout/plain-65 not a refusal, one kernel row), Task 3 (mistral check through the wrapper with Vibe's env before Vibe, zero Vibe spawns, run removed, 71/timeout not a refusal, one kernel row), Task 4 (a round ending exit 65 ends the call, the `ended:` text). C: Task 5 (both forms recognised, quoted or not; written by the copy's path; 512 bound; args, rest and mode kept; neither form untouched; count covers both; the spec's four C rows plus the 512 row, reasoned). The comments and SECURITY that said «read at run time»: Task 6, every hit of the grep listed. Release lines: Task 7, both version fields. Stays-out items are not touched: no change under `<fleet home>/vibe/repro/` beyond what `ensureHome` already renders, exit 71 keeps the rounds, no Linux path.
- **Placeholder scan.** Every code change and test is printed in full, with its old text; the docs edits give old and new text. The two places a coder runs what the planner did not: the kernel venv row (pip's `--version` line under profile B) and the C rows on Linux's dash — both marked «not run by the planner».
- **Type consistency.** `REPRO_PROFILE: string` (Task 1) is read by `home.mjs` (as `Buffer.from(…, 'utf8')`) and `profileBArgs` (as the `-p` argument). `profileNotLoaded(r) → string|null` and `profileRefusal(tool, line) → string` (Task 2) are used by Task 2's check, Task 3's `profileCheck` (through `repro.mjs`'s import and re-export) and, as `PROFILE_NOT_LOADED`, by Task 4's `loadStopOf`. `underB`'s two new trailing parameters default to today's values, so its four existing callers are unchanged. `relocateVenv(copy, src) → number` keeps its signature and its caller's log line. The test helpers `LOAD_LINE` (gemini, Task 2, reused by Task 4) and `LOAD_LINE` (mistral, Task 3) live in different files; `PYTHON` is defined once in each of two files.
- **Each commit stands alone.** Task 2's rows do not depend on Task 1 (they compare the check's arguments with the test command's, whatever they end with); Task 4's edit of `tester-neon-t11-12:706` lands with the code that would break it; Task 7 moves both version fields together.
