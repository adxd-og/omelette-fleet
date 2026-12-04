# `.omelette/` does not pile up — implementation plan

**Goal:** the sweep the guard already runs removes reports nobody names any more and cuts the lane ledger into the archive; the rules tell agents and the session what to leave behind; `doctor` shows what `.omelette/` weighs.

**Architecture:** all behaviour lives in `core/ledger.mjs` (`sweepLedgers` gains two steps after the ledger step: the reports step, then the lane cut; `omeletteStats` feeds doctor). The keys are a fifth top-level config block, `hygiene`, read by the sweep at every run. The guard is not edited: it imports `core/ledger.mjs` from the package root and gets both steps with it. Design C is text in the managed templates.

**Tech stack:** Node >= 20, ESM, zero dependencies, `node:test` through `npm test`.

**Spec:** [docs/superpowers/specs/2026-12-04-keep-clean-design.md](../specs/2026-12-04-keep-clean-design.md), approved 2026-12-04. Its «one-time cleanup» is the session's hand work and has no task here.

**How it is executed:** by the rules file. One coder per task, never committing; the tester after each coder result, two passes; the session rules, commits per task (the commit step of each task is the session's) and writes the ledger.

| Task | What | Files | Coder (bucket — reason) |
|---|---|---|---|
| [1](#task-1-the-hygiene-block-in-the-fleet-config) | `HYGIENE_SCHEMA`, `hygieneSettings` | `core/config.mjs`, new `test/keep-clean-config.test.mjs` | `omelette-coder-medium` — the code and the tests are printed |
| [2](#task-2-show-hygiene-and-set-hygienekeyvalue) | `show hygiene`, `set hygiene.<key>=<value>` | `bin/omelette-fleet.mjs`, new `test/keep-clean-cli-config.test.mjs` | `omelette-coder-medium` — the code and the tests are printed |
| [3](#task-3-the-sweep-removes-reports-past-their-keep) | the reports step in the sweep | `core/ledger.mjs`, `bin/omelette-fleet.mjs` (help), new `test/keep-clean-reports.test.mjs` | `omelette-coder` — printed, but it deletes files and its tests hinge on real filesystem semantics (lutimes on a link, nlink, mtimes); a deviation needs judgement |
| [4](#task-4-the-sweep-cuts-the-lane-ledger) | the lane cut in the sweep | `core/ledger.mjs`, `bin/omelette-fleet.mjs` (help), new `test/keep-clean-lane.test.mjs` | `omelette-coder` — printed, but it rewrites a curated file in four ordered steps and must read headings exactly as the guard's print does |
| [5](#task-5-doctors-omelette-row) | doctor's `.omelette` row and warnings | `core/ledger.mjs`, `bin/omelette-fleet.mjs`, new `test/keep-clean-doctor.test.mjs` | `omelette-coder-medium` — the code, the rows and the sizes are printed |
| [6](#task-6-the-rules-and-the-three-definitions) | Design C in the templates | `rules/omelette-fleet.md`, `agents/omelette-coder.md`, `agents/omelette-tester.md`, `agents/omelette-reviewer.md`, `test/rules-size.test.mjs`, new `test/keep-clean-templates.test.mjs` | `omelette-coder-medium` — every line and edit is printed |
| [7](#task-7-docs-changelog-version) | CONFIG, ORCHESTRATION, SECURITY, CHANGELOG, version | `docs/*.md`, `CHANGELOG.md`, `package.json` | a cheaper model (Sonnet-class docs writer), not a coder |

No task is in the `hard` bucket: the concurrency of Task 4 and the deletion checks of Task 3 are printed step by step, nothing is left to work out.

## Read for this plan

No scout map. The brief's pointers, each opened: `core/ledger.mjs:472` exact; `hooks/omelette-guard.mjs:3647` (`TAIL_NOTE`) and `:3778` (the section builder) exact; `bin/omelette-fleet.mjs:283` and `:174` exact; `core/config.mjs:66` drifted — `resultsKeep` is at `:68`; `nonneg` (`:113`) admits 0, and `handoff`/`workflow` (`:286-398`) are the top-level-block pattern `hygiene` follows; the "curated files" ruling is **not** in `docs/DECISIONS.md` — it lives in `rules/omelette-fleet.md:38` and the guard's PreToolUse rule.

Read whole: the spec; `core/ledger.mjs`; `core/config.mjs`; `agents/omelette-coder.md`, `agents/omelette-tester.md`, `agents/omelette-reviewer.md`; `test/ledger-sweep-1.7.3.test.mjs`, `test/hooks-sweep-1.7.3.test.mjs`, `test/doctor-ledgers-1.7.3.test.mjs`, `test/ledger-cli-1.7.3.test.mjs`, `test/fixtures/ledger-1.7.3.mjs`, `test/rules-size.test.mjs`.

Read in part: `hooks/omelette-guard.mjs:1-110, 3230-4201`; `bin/omelette-fleet.mjs:40-360, 985-999, 1151, 1200-1271, 2540-2617, 2984-3093, 3254-3583, 3900-3975`; `core/rules.mjs:240-470` (the three other coders render from `agents/omelette-coder.md`: `AGENT_TEMPLATES`, `:347-351`); `rules/omelette-fleet.md:1-50`; `mods/omelette-fleet/hooks/handoff.mjs:1-50`; `test/config.test.mjs:1-40, 400-440`; `test/evidence-pointers.test.mjs:1-45`; `test/agents-1.6.1-t2.test.mjs:60-110`; `test/reviewer.test.mjs:60-110, 170-215`; `test/cli.test.mjs:45-57, 3110-3130`; `test/fix-1.7.3.test.mjs:195-215`; `test/tester-1.7.3-cli.test.mjs:25-40`; `docs/DECISIONS.md:22-60`; `docs/SECURITY.md:135-157, 435-445`; `docs/CONFIG.md:279-315` and the headings of CONFIG, ORCHESTRATION, SECURITY; `CHANGELOG.md` head; `package.json`.

Swept by grep across `test/`: every test that holds a standing ledger with a `repeat()` filler (only `test/tester-1.7.3-ledger.test.mjs:49`, 100 KB and no handoff — Task 4 leaves it alone); every test that ages a file or writes `.omelette/reports` before a sweep, doctor or SessionStart (none ages a report); every test that slices doctor's rows (all slice from `\nledgers ` to `\ncontract `, so Task 5 prints its row above `ledgers`).

## Global constraints

The spec's values, verbatim:

- `touched-*.md` (the guard's record of what a sub-agent wrote) — removed when older than **14 days** — `hygiene.touchedKeepDays`; any other — **60 days** — `hygiene.reportsKeepDays`. «Config key (0 = never)».
- «in `.omelette/reports/` only, regular files only (`lstat`; a link, a directory or a file with more than one hard link is left and named)».
- «Age is the modification time against the sweep's `now`. A file whose name appears in an **open** ledger or in the backlog stays whatever its age.»
- «One line per sweep, not per file: `reports: removed <n> (<size>), kept <m> named by an open ledger`; `--dry-run` prints the same line and removes nothing. The whole step has one deadline of 2 s: past it the sweep stops and says how many are left.»
- «When a `branch: main` (`master`, `trunk`) ledger weighs more than `hygiene.laneMaxKB` (default 64, 0 = never) and holds at least two handoff blocks, the sweep moves everything above its last `## Handoff` heading into `.omelette/archive/<name>-<date of that handoff>.md` — written whole and verified before the original is rewritten as header + one line `earlier lines: archive/<file>` + the last handoff and what follows it. Never over an existing file. This is the sanctioned exception to «curated files are appended to, never rewritten»; the guard's rule for sessions and roles is unchanged.»
- Design C, four rules: «a line is at most about 400 characters; what does not fit goes to a file in `.omelette/reports/` and the line carries its name» · «before reporting, remove every scratch file and directory the run made outside its report and the files of its task; the report's last line says `left behind: none` or names what stays and why. A run never deletes what it did not create.» · «when a plan closes: the plan's large diffs and patches in `.omelette/reports/` are removed with the branch (they are in git); worktrees of merged branches are removed» · «at a release: the backlog's done items are struck or moved to `.omelette/archive/backlog-<date>.md`».
- «`doctor` prints for the project it runs in: `.omelette: <files> files, <size> · reports <n> (<k> past their keep) · lane ledger <KB>` — and a warning when the lane ledger is over its limit or the directory over 50 MB.»
- A failure even if it works: «A file an open ledger names by its name is deleted. Anything is removed through a symlink, from a `.omelette` that is a link, or outside `.omelette/reports`. The cut loses a line of the lane ledger. A sweep that deletes on a machine whose clock jumped (a file dated in the future, a `now` before the newest file).»
- Stays out: `evals/`, `spike*/`, `briefs/`, `tools/`, `mutants/`, the backlog, the register, the archive's ledgers; anything outside `.omelette/`.

The plan's own values (decisions where the spec gave no shape; see [Open questions](#open-questions-for-the-session)):

- The reports line, whole: `reports: removed <n> (<size>), kept <m> named by an open ledger`, then `; left <j> not single regular files: <a>, <b>, …` (five names, then `, +<r> more`) when any, then `; stopped at 2 s — <r> left` when the deadline hit in the removing pass. No line when n, m and j are 0 and nothing stopped. Refusals, nothing removed: `reports: .omelette/reports is not a directory (a symlink is refused) — nothing removed` · `reports: .omelette/reports cannot be read (<code>) — nothing removed` · `reports: stopped at 2 s before every file was looked at — nothing removed` · `reports: <name> is dated after now — the clock may have jumped; nothing removed` · `reports: <ledger or backlog.md> could not be read for the names it holds (<code>) — nothing removed`.
- The lane lines: `lane: <name> cut at its last handoff — the lines above it → .omelette/archive/<file>` · `lane: <name> not cut — <why>`.
- `<size>`: `999 B`, `<round(n/1024)> KB`, `<n/1048576 to one decimal> MB` (`sizeLabel`). Doctor's `lane ledger <KB>`: `<ceil(bytes/1024)> KB`, or `none`.
- A file is past its keep when `now − mtime > days × 86 400 000 ms` (strictly older). «Dated in the future» is an mtime more than 60 s after `now`.
- Project rules for every coder and tester: run one file with `npm run test:file -- test/x.test.mjs`, never a bare `node --test`; the whole suite with `npm test`, pristine. No shell loops in a probe; every child gets a timeout of 5 s at most; read `ps` before reporting. No wall-clock test: the 2 s deadline is tested through an injected `clock` (binding ruling: a linear-time budget is at most ten times local time — no such budget is needed here). No absolute home path in a committed file. **Never run `ledger sweep` without `--dry-run`, or `doctor`, in the operator's main checkout:** both write, and the first real sweep there is the operator's word (spec «The one-time cleanup»). Tests run in temp projects only.
- The guard (`hooks/omelette-guard.mjs`) is not edited by any task: no new print, no nudge, no held Stop (binding ruling, `docs/DECISIONS.md:29`).

## Review focus

| # | The input | What a reasonable person expects | Pinned in |
|---|---|---|---|
| 1 | `.omelette` or `.omelette/reports` is a symlink | Nothing removed, through the link or beside it; one line says why | Task 3, test «a symlinked reports …» |
| 2 | A report with a second hard link (its other name outside `reports/`) | Left and named; neither name removed | Task 3, test «a link, a directory and a hard-linked file …» |
| 3 | A file dated in the future (clock jumped back) | Kept, and nothing else removed in that sweep | Task 3, test «a file dated after now …» |
| 4 | The lane cut's archive name already taken — an earlier cut on the same handoff date, or a closed plan named `lane-<date>` swept there first | The cut is refused, the ledger whole, nothing written; the ledger step's own `collision:` covers the other order | Task 4, test «an archive name that exists …»; the reverse order is not tested (review) |
| 5 | A cut interrupted between the archive write and the rewrite | The ledger is whole; the next sweep finds the archive name taken and refuses until a later handoff's date gives a new name; the stale archive duplicates lines, loses none | Task 4, step 3 (the refusal); the interruption itself is not reproduced (review) |
| 6 | A report named in an open ledger only inside a longer path, or in another case | Kept | Task 3, test «a report an open ledger or the backlog names …» |
| 7 | The sweep running in two sessions at once | Reports: the second `unlink` meets ENOENT and is not counted. Cut: the archive is opened `O_EXCL`, so one sweep writes it; the other refuses. A ledger changed between the cut's two reads is not cut | Tasks 3 and 4, code; no test (review) |
| 8 | `.omelette/reports` swapped for a link between the two passes | The removing pass re-lstats `reports/` (dev, ino) and the file (dev, ino, size, mtime, nlink) before each `unlink`, and stops on a change; the window between that lstat and the `unlink` stays | Task 3, code; no test (review) |
| 9 | Bytes appended to the lane ledger between the cut's second read and the rename (a PreCompact stamp of another session) | Read from the old file's open descriptor and appended to the new one | Task 4, step 4 of `cutLane`; no test (review) |
| 10 | A heading inside a fenced block, `\r\n` or U+2028 line ends | The cut reads headings exactly as the guard's print does | Task 4, tests «… a heading in a fence …» and «… CRLF …»; U+2028 not tested |
| 11 | A report name in NFD where the ledger has NFC | Kept (both folded to NFC) | Task 3, code; no test |
| 12 | A file name with control characters, or a standing ledger whose name is not a plan name | Printed escaped (`visible`); a ledger name outside `PLAN_NAME` is never cut, so no raw name reaches a ledger line | Task 4, test «… whose name is not a plan name …»; Task 3 escape not tested |

## Open questions for the session

Each is decided in this plan as recommended; overturning one changes the task named.

1. **Which ledgers' names protect a report.** The spec says «an open ledger». The plan reads every ledger the sweep leaves in `.omelette/` — open, standing, untracked, and a closed one a collision held — plus the backlog. Recommendation: keep; it can only keep more, and the spec's failure is deleting a named file, never keeping one (Task 3, `heldNames`).
2. **What «named» means.** The file's name, NFC-folded and lower-cased, as a substring of the folded ledger and backlog text: a name inside a longer path or a longer name, or in another case, keeps the file. Recommendation: keep (Task 3, `fold`).
3. **«Left and named» only for entries past their keep.** A fresh link or directory in `reports/` is not named at every sweep. Recommendation: keep — otherwise the line never goes away (Task 3, pass 2).
4. **The line's backlog count.** `kept <m> named by an open ledger` counts files the backlog names too; the shape is the spec's, verbatim. Recommendation: keep.
5. **A stopped ledger step stops everything.** Git missing, a refused `register:` line, a non-directory archive: the sweep returns «nothing swept» as today and neither new step runs. Recommendation: keep (Task 3).
6. **Clock slack.** A file more than 60 s after `now` stops the reports step; within 60 s it is only kept (its age is negative). Without slack a touched record another session writes during the sweep would refuse it. Recommendation: keep (Task 3, `FUTURE_SLACK_MS`).
7. **An interrupted cut's archive.** The plan refuses any existing archive name, a byte-identical leftover included. Recommendation: keep — the next handoff's date unblocks it, nothing is lost; resuming on identical bytes would add a path that writes over the spec's «never over an existing file» guard.
8. **Archive file name.** `<name>` is the ledger's file name without `.md` (`ledger-lane-2026-12-03.md`); the date is the `YYYY-MM-DD` right after the heading's `(`, else the sweep's UTC day. The result matches `ledger-*.md`, so doctor's `archived` count includes each cut piece; the sweep's returned `archived` counts it too, so two runs agree. Recommendation: keep.
9. **Doctor's row label.** Doctor prints `label` + padding to column 14, never `label:`; the plan prints `.omelette     <files> files, …` — the spec's text after the colon verbatim. `lane ledger` is the largest standing ledger, `none` without one; `<files>+` and `<size>+` when the walk hit 2 s. The row sits above `ledgers` but is computed after doctor's sweep, so `<k>` counts what the sweep left. Recommendation: keep (Task 5).
10. **`set`/`show hygiene` (Task 2)** are not named by the spec; without them the keys are edited in JSON by hand. Recommendation: keep; drop Task 2 if the keys should stay file-only.
11. **A fifth rules line.** Besides spec C's four, the rules gain one line saying what the sweep now removes and that the lane cut is the one rewrite of a curated file, so a session that meets `earlier lines:` knows why. Recommendation: keep (Task 6, line `L3`).
12. **A project with reports and no ledger is not swept at session start.** The guard runs the sweep only when `.omelette/` holds a ledger: `hooks/omelette-guard.mjs:3915` · `if (!names.length && !printing) return;`. `ledger sweep` and `doctor` still sweep. Recommendation: leave it (spec call 3: a project nobody sweeps harms nothing).
13. **The version.** `package.json` is 1.14.1 and the spec says «after 1.14.2», which is not on main. Task 7 takes the number the session names at release time.

---

## Task 1: the hygiene block in the fleet config

**Coder:** `omelette-coder-medium` (the code and the tests are printed).

**Files:**
- Modify: `core/config.mjs:13` (header comment), insert after `:398` (the end of `workflowSettings`)
- Create: `test/keep-clean-config.test.mjs`

**Interfaces:**
- Consumes: `loadFleetConfig`, `coerce`, `isObj` (`core/config.mjs`).
- Produces: `HYGIENE_SCHEMA = { touchedKeepDays: { type: 'nonneg', default: 14 }, reportsKeepDays: { type: 'nonneg', default: 60 }, laneMaxKB: { type: 'nonneg', default: 64 } }`; `hygieneSettings(env = process.env): { touchedKeepDays: number, reportsKeepDays: number, laneMaxKB: number, sources: object, warnings: string[], configPath: string }`.

**Steps:**

1. Write `test/keep-clean-config.test.mjs`:

```js
/**
 * omelette-fleet :: test/keep-clean-config.test.mjs
 * Spec 2026-12-04 keep-clean, Design A and B: the three keys, their defaults,
 * and 0 as a value (never).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hygieneSettings } from '../core/config.mjs';

function home(config) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cfg-'));
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
  return dir;
}

test('hygiene: 14 days for touched records, 60 for any other report, 64 KB for the lane ledger, by default', () => {
  const s = hygieneSettings({ OMELETTE_HOME: home() });
  assert.deepEqual([s.touchedKeepDays, s.reportsKeepDays, s.laneMaxKB], [14, 60, 64]);
  assert.deepEqual(s.sources, { touchedKeepDays: 'default', reportsKeepDays: 'default', laneMaxKB: 'default' });
  assert.deepEqual(s.warnings, []);
});

test('hygiene: 0 is a value the file can hold (never), read with its source', () => {
  const s = hygieneSettings({ OMELETTE_HOME: home({ version: 1, hygiene: { touchedKeepDays: 0, reportsKeepDays: 0, laneMaxKB: 0 } }) });
  assert.deepEqual([s.touchedKeepDays, s.reportsKeepDays, s.laneMaxKB], [0, 0, 0]);
  assert.deepEqual(s.sources, { touchedKeepDays: 'file', reportsKeepDays: 'file', laneMaxKB: 'file' });
  assert.deepEqual(s.warnings, []);
});
```

2. Run `npm run test:file -- test/keep-clean-config.test.mjs`. Expected: fails to load — `SyntaxError: The requested module '../core/config.mjs' does not provide an export named 'hygieneSettings'`.

3. In `core/config.mjs`, after line 13 (`*     "workflow": { merge },`) insert:

```js
 *     "hygiene": { touchedKeepDays, reportsKeepDays, laneMaxKB },
```

4. After line 398 (the closing `}` of `workflowSettings`), insert:

```js

/**
 * THE SWEEP'S HOUSEKEEPING, as config: a fifth top-level block, beside
 * `handoff` and `workflow`. Nothing renders it: `ledger sweep` — and the
 * guard's and doctor's runs of it — read it at every run (core/ledger.mjs,
 * sweepLedgers), so a change reaches the next sweep with nothing to re-render.
 * Whole numbers from 0, and 0 is never: `touchedKeepDays` and
 * `reportsKeepDays` are the days a file in `.omelette/reports/` is kept
 * (`touched-*.md`, any other), `laneMaxKB` the size past which a standing
 * ledger holding two handoffs or more is cut at its last one.
 */
export const HYGIENE_SCHEMA = {
  touchedKeepDays: { type: 'nonneg', default: 14 },
  reportsKeepDays: { type: 'nonneg', default: 60 },
  laneMaxKB: { type: 'nonneg', default: 64 },
};

/**
 * The `hygiene` block, validated, with where every value came from — the same
 * contract `workflowSettings` has and never fatal for the same reason: the
 * sweep runs at every session start, and a typo in this block is a warning and
 * the built-in default, never a sweep that stops.
 *
 * @returns {{touchedKeepDays:number, reportsKeepDays:number, laneMaxKB:number, sources:object, warnings:string[], configPath:string}}
 */
export function hygieneSettings(env = process.env) {
  const { config, error, path } = loadFleetConfig(env);
  const warnings = [];
  if (error) warnings.push(`fleet config: ${error}`);

  const raw = isObj(config) ? config.hygiene : undefined;
  if (raw !== undefined && !isObj(raw)) warnings.push('fleet config: hygiene is not an object — ignored');
  const block = isObj(raw) ? raw : {};

  const values = {};
  const sources = {};
  for (const [key, spec] of Object.entries(HYGIENE_SCHEMA)) {
    values[key] = spec.default;
    sources[key] = 'default';
    if (block[key] === undefined) continue;
    const c = coerce(spec, block[key]);
    if (c.ok) { values[key] = c.value; sources[key] = 'file'; }
    else warnings.push(`fleet config: hygiene.${key} = ${JSON.stringify(block[key])} is invalid — ignored`);
  }
  for (const key of Object.keys(block)) {
    if (!(key in HYGIENE_SCHEMA)) warnings.push(`fleet config: hygiene.${key} is not a known key — ignored`);
  }
  return { ...values, sources, warnings, configPath: path };
}
```

5. Run `npm run test:file -- test/keep-clean-config.test.mjs`. Expected: 2 pass. Then `npm test`: pristine.

**Tests owed:**

| Test | Pins |
|---|---|
| «14 days … 60 … 64 KB, by default» | the two ages, their keys, `laneMaxKB` default 64 |
| «0 is a value …» | «0 = never» reaches the sweep as 0 (a `posint` type would refuse it) |

**Not its job:** `show`/`set` (Task 2); reading the keys in the sweep (Task 3).

**Commit (the session):**

```bash
git add core/config.mjs test/keep-clean-config.test.mjs
git commit -F - <<'EOF'
feat: the fleet config holds the sweep's keeps — hygiene.touchedKeepDays, reportsKeepDays, laneMaxKB

A fifth top-level block, read by the sweep at every run: 14 and 60 days for
the reports, 64 KB for the lane ledger, 0 = never. A bad value is a warning
and the default, so the sweep at session start never stops on a typo.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

---

## Task 2: `show hygiene` and `set hygiene.<key>=<value>`

**Coder:** `omelette-coder-medium` (the code and the tests are printed).

**Files:**
- Modify: `bin/omelette-fleet.mjs:55` (import), `:210-233` (`COMMANDS.show`, `COMMANDS.set`), after `:1260` (`workflowRows`), `:3258-3260` and after `:3324` (`cmdShow`), `:3329` (`SET_SHAPE`), `:3376`, after `:3423`, after `:3494`, after `:3505`, after `:3529`, after `:3571` (`cmdSet`)
- Create: `test/keep-clean-cli-config.test.mjs`

**Interfaces:**
- Consumes: `HYGIENE_SCHEMA`, `hygieneSettings` (Task 1); `coerce`, `describeSpec`, `fmtValue`, `pad`, `jsonKind`, `isObj`, `writeFleetConfig`, `visible`.
- Produces: `hygieneRows(settings, indent = '  '): string[]`; the CLI forms `omelette-fleet show hygiene` and `omelette-fleet set hygiene.<key>=<value>`.

**Steps:**

1. Write `test/keep-clean-cli-config.test.mjs`:

```js
/**
 * omelette-fleet :: test/keep-clean-cli-config.test.mjs
 * Spec 2026-12-04 keep-clean: the hygiene keys are set and shown like every
 * other top-level block, 0 included; a bad value is refused and nothing written.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
function cli(args, dir) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: dir, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

test('set hygiene.<key> writes the block and 0 is accepted; show hygiene prints the three keys with their sources', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cli-'));
  const s = cli(['set', 'hygiene.touchedKeepDays=0', 'hygiene.laneMaxKB=128'], dir);
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /^hygiene\.touchedKeepDays  14 \[default\] → 0 \[file\]$/m);
  assert.match(s.out, /^hygiene\.laneMaxKB  64 \[default\] → 128 \[file\]$/m);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8')).hygiene, { touchedKeepDays: 0, laneMaxKB: 128 });
  const shown = cli(['show', 'hygiene'], dir);
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /^hygiene$/m);
  assert.match(shown.out, /^\s+touchedKeepDays\s+0\s+file$/m);
  assert.match(shown.out, /^\s+reportsKeepDays\s+60\s+default$/m);
  assert.match(shown.out, /^\s+laneMaxKB\s+128\s+file$/m);
  assert.doesNotMatch(shown.out, /^workflow$/m, 'show hygiene shows that block only');
  assert.match(cli(['show'], dir).out, /^hygiene$/m, 'a bare show lists it with the other blocks');
});

test('set hygiene refuses a negative or fractional value, an unknown key and a missing key, and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cli-'));
  for (const [arg, re] of [
    ['hygiene.laneMaxKB=-1', /invalid value for hygiene\.laneMaxKB: "-1" — expected a whole number 0 or above/],
    ['hygiene.reportsKeepDays=1.5', /invalid value for hygiene\.reportsKeepDays: "1\.5"/],
    ['hygiene.keepAll=1', /unknown key "keepAll" for the hygiene block — known keys: touchedKeepDays, reportsKeepDays, laneMaxKB/],
    ['hygiene=1', /"hygiene=1" is not hygiene\.<key>=<value>/],
  ]) {
    const r = cli(['set', arg], dir);
    assert.equal(r.code, 1, arg);
    assert.match(r.err, re, arg);
  }
  assert.equal(existsSync(join(dir, 'fleet.config.json')), false);
});
```

2. Run `npm run test:file -- test/keep-clean-cli-config.test.mjs`. Expected: both fail — `set` answers `unknown unit "hygiene"` (exit 1 where 0 is expected), `show hygiene` answers `unknown unit "hygiene"`.

3. `bin/omelette-fleet.mjs:55` — the config import becomes:

```js
import { AGENT_SETTINGS_SCHEMA, HANDOFF_SCHEMA, HYGIENE_SCHEMA, KEY_SCHEMA, SETTINGS_SCHEMA, WORKFLOW_SCHEMA, coerce, configPath, fleetHome, fleetSettings, handoffSettings, hygieneSettings, unitConfig, workflowSettings, writeFleetConfig } from '../core/config.mjs';
```

4. `COMMANDS.show` (`:210-220`) becomes:

```js
  show: {
    args: '[<unit> | fleet | agents | handoff | workflow | hygiene]',
    body: [
      'Every config key for one unit or all of them: value, where it came',
      'from (default / file:defaults / file / env:NAME), and the ceiling.',
      '`fleet` is the top-level block (`contract`, `updateCheck`), `agents`',
      'the sub-agent block `rules --agents` renders from, `handoff` the',
      '`handoff` block (`enabled`) `rules --hooks` renders into the guard,',
      '`workflow` the merge policy `rules` renders into the rules file, and',
      '`hygiene` what the ledger sweep keeps, read at every sweep.',
    ],
  },
```

   `COMMANDS.set` (`:221-233`) becomes:

```js
  set: {
    args: '<key>=<value> | <unit>.<key>=<value> | agents.<agent>.<key>=<value> | handoff.<key>=<value> | workflow.<key>=<value> | hygiene.<key>=<value> [...]',
    body: [
      'Change keys in <home>/fleet.config.json. Unknown units, agents,',
      'unknown keys and invalid values are refused; the rest of the file',
      'is kept. A bare `<key>=<value>` sets a fleet-wide key — `contract`,',
      '`updateCheck` — which a unit server reads when it STARTS. An agent',
      'setting reaches a session on the next `omelette-fleet rules',
      '--agents`, a handoff setting on the next `omelette-fleet rules',
      '--hooks`, and the merge policy on the next `omelette-fleet rules`,',
      'which re-render those files; a hygiene setting reaches the next sweep.',
    ],
  },
```

5. After `workflowRows` (ends `:1260`) insert:

```js

/**
 * The `hygiene` block for `show`, in the same `key value source` shape as the
 * rest of this file's tables.
 */
function hygieneRows(settings, indent = '  ') {
  const rows = Object.keys(HYGIENE_SCHEMA).map((key) => [key, fmtValue(settings[key]), settings.sources[key]]);
  const w = Math.max(...rows.map((r) => r[0].length), 5);
  const vw = Math.max(...rows.map((r) => r[1].length), 5);
  return [
    `${indent}${pad('KEY', w)}  ${pad('VALUE', vw)}  SOURCE`,
    ...rows.map(([key, value, source]) => `${indent}${pad(key, w)}  ${pad(value, vw)}  ${source}`),
  ];
}
```

6. `cmdShow`: line `:3258` becomes `const BLOCKS = ['fleet', 'agents', 'handoff', 'workflow', 'hygiene'];`; in `:3260` the parenthesis becomes `(or "fleet" / "agents" / "handoff" / "workflow" / "hygiene" for the top-level blocks)`. After the `workflow` block (its closing `}` at `:3324`) insert:

```js
  // The sweep's housekeeping is config too, and the one block nothing
  // renders: the sweep reads it at every run.
  if (!only || only === 'hygiene') {
    const settings = hygieneSettings();
    out('hygiene');
    for (const line of hygieneRows(settings, '  ')) out(line);
    for (const w of settings.warnings) out(`  warning  ${visible(w)}`);
    out('  note     read by the ledger sweep at every run (`ledger sweep`, doctor, the guard) — nothing to re-render; 0 is never.');
    out();
  }
```

7. `SET_SHAPE` (`:3329`) becomes:

```js
const SET_SHAPE = '<key>=<value>, <unit>.<key>=<value>, agents.<agent>.<key>=<value>, handoff.<key>=<value>, workflow.<key>=<value> or hygiene.<key>=<value>';
```

8. `cmdSet`: after `:3376` (`const workflowAssignments = []; // workflow.<key>`) insert `  const hygieneAssignments = []; // hygiene.<key>`. After the `workflow` parse block (its `continue;` and closing `}` at `:3422-3423`) insert:

```js
    // `hygiene` is shaped like `workflow`: one block, the sweep's settings.
    if (parts[0].toLowerCase() === 'hygiene') {
      if (parts.length !== 2 || parts.some((p) => !p)) { errors.push(`"${a}" is not hygiene.<key>=<value>`); continue; }
      const key = parts[1];
      if (!Object.hasOwn(HYGIENE_SCHEMA, key)) { errors.push(`unknown key "${key}" for the hygiene block — known keys: ${Object.keys(HYGIENE_SCHEMA).join(', ')}`); continue; }
      const c = coerce(HYGIENE_SCHEMA[key], raw);
      if (!c.ok) { errors.push(`invalid value for hygiene.${key}: ${JSON.stringify(raw)} — expected ${describeSpec(HYGIENE_SCHEMA[key])}`); continue; }
      hygieneAssignments.push({ key, value: c.value });
      continue;
    }
```

   After the `workflow` shape check (`:3492-3494`) insert:

```js
  if (hygieneAssignments.length && file.config.hygiene !== undefined && !isObj(file.config.hygiene)) {
    shape.push(`"hygiene" is ${jsonKind(file.config.hygiene)}, not an object`);
  }
```

   After `:3505` (`const beforeWorkflow = …`) insert `  const beforeHygiene = hygieneAssignments.length ? hygieneSettings() : null;`. After the `workflow` merge (`:3526-3529`) insert:

```js
  if (hygieneAssignments.length) {
    next.hygiene = isObj(next.hygiene) ? next.hygiene : {};
    for (const a of hygieneAssignments) next.hygiene[a.key] = a.value;
  }
```

   After `:3571` (the workflow note) insert:

```js
  for (const a of hygieneAssignments) {
    out(`hygiene.${a.key}  ${fmtValue(beforeHygiene[a.key])} [${beforeHygiene.sources[a.key]}] → ${fmtValue(a.value)} [file]`);
  }
```

9. Run `npm run test:file -- test/keep-clean-cli-config.test.mjs`: 2 pass. `npm test`: pristine (`test/cli.test.mjs:2990` still matches `"nosuchkey=1" is not <key>=<value>`).

**Tests owed:**

| Test | Pins |
|---|---|
| «set … 0 is accepted; show …» | the three keys reachable by the operator's documented tool, 0 = never accepted |
| «set hygiene refuses …» | a typo never reaches the file the sweep reads |

**Not its job:** the sweep (Tasks 3, 4); docs (Task 7).

**Commit (the session):**

```bash
git add bin/omelette-fleet.mjs test/keep-clean-cli-config.test.mjs
git commit -F - <<'EOF'
feat: show hygiene and set hygiene.<key>=<value>, like the other top-level blocks

The sweep's keeps are config; without the CLI they could only be edited in
the JSON by hand. A value reaches the next sweep, with nothing to re-render.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

---

## Task 3: the sweep removes reports past their keep

**Coder:** `omelette-coder` (printed, but it deletes files and its tests hinge on real filesystem semantics; a deviation needs judgement, not execution).

**Files:**
- Modify: `core/ledger.mjs:17` (import), insert after `:459` (end of `gitLine`), `:461-472` (the JSDoc and signature of `sweepLedgers`), `:566-572` (its return); `bin/omelette-fleet.mjs:293-294` (`COMMANDS.ledger.body`, the help)
- Create: `test/keep-clean-reports.test.mjs`

**Interfaces:**
- Consumes: `hygieneSettings` (Task 1); `readRegular`, `visible`, `listLedgers`' `ledgers`, the ledger step's `moved` set (`core/ledger.mjs`).
- Produces (exported): `REPORTS_DEADLINE_MS = 2000`; `sizeLabel(bytes: number): string`; `isPastKeep(name: string, mtimeMs: number, nowMs: number, hygiene: {touchedKeepDays:number, reportsKeepDays:number}): boolean`; `sweepLedgers(projectDir, { dryRun, now, env, timeoutMs, hygiene = hygieneSettings(env), deadlineMs = REPORTS_DEADLINE_MS, clock = Date.now })` — its `lines` gain the reports line. Module-private: `DAY_MS`, `FUTURE_SLACK_MS`, `NAMES_READ_MAX`, `LEFT_SHOWN`, `fold`, `heldNames(dir, ledgers)`, `sweepReports(dir, { names, now, hygiene, dryRun, deadlineMs, clock })`.

**Steps:**

1. Write `test/keep-clean-reports.test.mjs`:

```js
/**
 * omelette-fleet :: test/keep-clean-reports.test.mjs
 * Spec 2026-12-04 keep-clean, Design A: the sweep's reports step — the two
 * ages and their keys, 0 as never, a name a ledger or the backlog holds, what
 * is left and named, nothing outside .omelette/reports, --dry-run, a file
 * dated after now, the 2 s deadline.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, linkSync, lutimesSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sweepLedgers } from '../core/ledger.mjs';
import { GIT_SKIP, ledger, project } from './fixtures/ledger-1.7.3.mjs';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const OLD = new Date(NOW.getTime() - 100 * DAY);

/** `rel` written with `text` and dated `days` before NOW (a negative count: after it). */
function aged(p, rel, days, text = 'x\n') {
  const path = p.write(rel, text);
  const t = new Date(NOW.getTime() - days * DAY);
  utimesSync(path, t, t);
  return path;
}
const sweep = (p, opts = {}) => sweepLedgers(p.dir, { now: NOW, hygiene: H, ...opts });
const there = (p, rel) => existsSync(join(p.dir, rel));

test('a touched record past 14 days and any other report past 60 go; younger ones and everything outside .omelette/reports stay; a second sweep says nothing', () => {
  const p = project({ git: false });
  aged(p, '.omelette/reports/touched-omelette-coder-aaaa1111.md', 15);
  aged(p, '.omelette/reports/touched-omelette-tester-bbbb2222.md', 13);
  aged(p, '.omelette/reports/plan-review.md', 61);
  aged(p, '.omelette/reports/plan-diff.md', 59);
  aged(p, '.omelette/evals/old.md', 400);
  aged(p, '.omelette/spike/old.md', 400);
  aged(p, '.omelette/old-top.md', 400);
  aged(p, 'docs/old.md', 400);
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['reports: removed 2 (4 B), kept 0 named by an open ledger']);
  delete before['.omelette/reports/touched-omelette-coder-aaaa1111.md'];
  delete before['.omelette/reports/plan-review.md'];
  assert.deepEqual(p.snapshot(), before);
  assert.deepEqual(sweep(p).lines, []);
});

test('0 is never; the keys come from the fleet config when the caller hands none', () => {
  const p = project({ git: false });
  aged(p, '.omelette/reports/touched-x.md', 400);
  aged(p, '.omelette/reports/other.md', 400);
  const before = p.snapshot();
  assert.deepEqual(sweep(p, { hygiene: { ...H, touchedKeepDays: 0, reportsKeepDays: 0 } }).lines, []);
  assert.deepEqual(p.snapshot(), before);
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  writeFileSync(join(home, 'fleet.config.json'), JSON.stringify({ version: 1, hygiene: { touchedKeepDays: 1, reportsKeepDays: 0 } }));
  const r = sweepLedgers(p.dir, { now: NOW, env: { PATH: process.env.PATH, OMELETTE_HOME: home } });
  assert.deepEqual(r.lines, ['reports: removed 1 (2 B), kept 0 named by an open ledger']);
  assert.equal(there(p, '.omelette/reports/touched-x.md'), false);
  assert.equal(there(p, '.omelette/reports/other.md'), true);
});

test('a report an open ledger or the backlog names stays whatever its age — inside a longer path, in another case; a ledger the sweep archives protects nothing', { skip: GIT_SKIP }, () => {
  const p = project();
  p.git(['branch', 'feat/open']);
  p.write('.omelette/ledger-open.md', ledger('feat/open', '- 2026-12-01 the diff is in `.omelette/reports/open-diff.patch` · see it'));
  p.write('.omelette/ledger-lane.md', ledger('main', '- 2026-12-01 lane note: lane-notes.md'));
  p.write('.omelette/backlog.md', '| item | where |\n|---|---|\n| audit | REPORTS/BACKLOG-AUDIT.MD |\n');
  p.write('.omelette/ledger-gone.md', ledger('feat/gone', '- 2026-12-01 gone-review.md'));
  for (const n of ['open-diff.patch', 'lane-notes.md', 'backlog-audit.md', 'gone-review.md']) aged(p, `.omelette/reports/${n}`, 100);
  assert.deepEqual(sweep(p).lines, [
    'closed: ledger-gone.md (feat/gone gone) — 0 binding rulings → .omelette/decisions.md, moved to .omelette/archive/',
    'reports: removed 1 (2 B), kept 3 named by an open ledger',
  ]);
  for (const n of ['open-diff.patch', 'lane-notes.md', 'backlog-audit.md']) assert.equal(there(p, `.omelette/reports/${n}`), true, n);
  assert.equal(there(p, '.omelette/reports/gone-review.md'), false);
});

test('a link, a directory and a hard-linked file past their keep are left and named; the link\'s target is untouched', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  const outside = join(mkdtempSync(join(tmpdir(), 'omelette-outside-')), 'target.md');
  writeFileSync(outside, 'theirs\n');
  utimesSync(outside, OLD, OLD);
  mkdirSync(join(p.dir, '.omelette', 'reports'));
  symlinkSync(outside, join(p.dir, '.omelette', 'reports', 'link.md'));
  lutimesSync(join(p.dir, '.omelette', 'reports', 'link.md'), OLD, OLD);
  aged(p, '.omelette/reports/sub/inner.md', 100);
  utimesSync(join(p.dir, '.omelette', 'reports', 'sub'), OLD, OLD);
  aged(p, '.omelette/keep/source.md', 100);
  linkSync(join(p.dir, '.omelette', 'keep', 'source.md'), join(p.dir, '.omelette', 'reports', 'hard.md'));
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['reports: removed 0 (0 B), kept 0 named by an open ledger; left 3 not single regular files: hard.md, link.md, sub']);
  assert.deepEqual(p.snapshot(), before);
  assert.equal(readFileSync(outside, 'utf8'), 'theirs\n');
});

test('a symlinked reports directory, or a symlinked .omelette: nothing removed, through the link or beside it', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  const elsewhere = mkdtempSync(join(tmpdir(), 'omelette-elsewhere-'));
  writeFileSync(join(elsewhere, 'old.md'), 'keep\n');
  utimesSync(join(elsewhere, 'old.md'), OLD, OLD);
  symlinkSync(elsewhere, join(p.dir, '.omelette', 'reports'));
  assert.deepEqual(sweep(p).lines, ['reports: .omelette/reports is not a directory (a symlink is refused) — nothing removed']);
  assert.equal(readFileSync(join(elsewhere, 'old.md'), 'utf8'), 'keep\n');

  const q = project({ git: false });
  rmSync(join(q.dir, '.omelette'), { recursive: true });
  const real = mkdtempSync(join(tmpdir(), 'omelette-real-'));
  mkdirSync(join(real, 'reports'));
  writeFileSync(join(real, 'reports', 'old.md'), 'keep\n');
  utimesSync(join(real, 'reports', 'old.md'), OLD, OLD);
  symlinkSync(real, join(q.dir, '.omelette'));
  assert.deepEqual(sweep(q).lines, ['sweep: .omelette is not a directory of this project — nothing swept']);
  assert.equal(readFileSync(join(real, 'reports', 'old.md'), 'utf8'), 'keep\n');
});

test('--dry-run prints the line the real sweep prints, and writes nothing', () => {
  const make = () => {
    const p = project({ git: false });
    aged(p, '.omelette/reports/old.md', 100);
    aged(p, '.omelette/reports/touched-a.md', 30);
    return p;
  };
  const dry = make();
  const real = make();
  const before = dry.snapshot();
  const lines = sweep(dry, { dryRun: true }).lines;
  assert.deepEqual(lines, ['reports: removed 2 (4 B), kept 0 named by an open ledger']);
  assert.deepEqual(dry.snapshot(), before);
  assert.deepEqual(sweep(real).lines, lines);
});

test('a file dated after now is kept, and while one is there the sweep removes nothing', () => {
  const p = project({ git: false });
  aged(p, '.omelette/reports/ahead.md', -1);
  aged(p, '.omelette/reports/old.md', 100);
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['reports: ahead.md is dated after now — the clock may have jumped; nothing removed']);
  assert.deepEqual(p.snapshot(), before);
});

test('past the 2 s deadline the step stops and says how many are left; before every file was looked at, it removes nothing', () => {
  const p = project({ git: false });
  for (const n of ['a.md', 'b.md', 'c.md']) aged(p, `.omelette/reports/${n}`, 100);
  // The clock is read once to start, once per entry while looking, once per entry while removing: the seventh read is past 2 s.
  let calls = 0;
  assert.deepEqual(sweep(p, { clock: () => (++calls < 7 ? 0 : 5000) }).lines, ['reports: removed 2 (4 B), kept 0 named by an open ledger; stopped at 2 s — 1 left']);
  assert.deepEqual([there(p, '.omelette/reports/a.md'), there(p, '.omelette/reports/b.md'), there(p, '.omelette/reports/c.md')], [false, false, true]);

  const q = project({ git: false });
  for (const n of ['a.md', 'b.md']) aged(q, `.omelette/reports/${n}`, 100);
  let early = 0;
  assert.deepEqual(sweep(q, { clock: () => (++early < 3 ? 0 : 5000) }).lines, ['reports: stopped at 2 s before every file was looked at — nothing removed']);
  assert.deepEqual([there(q, '.omelette/reports/a.md'), there(q, '.omelette/reports/b.md')], [true, true]);
});
```

2. Run `npm run test:file -- test/keep-clean-reports.test.mjs`. Expected: every test but the `.omelette`-link half fails with `AssertionError … Expected values to be strictly deep-equal`, the actual lines `[]` (or without the reports line), and the files still there.

3. `core/ledger.mjs:17` becomes `import { fleetHome, hygieneSettings } from './config.mjs';`.

4. After `gitLine` (its closing `}` at `:459`) insert:

```js

/** The reports step's one deadline (spec A): past it the step stops and says how many are left. */
export const REPORTS_DEADLINE_MS = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * How far past the sweep's `now` a file's mtime may lie before the step reads
 * the clock as jumped: a record another session writes while this sweep runs
 * is milliseconds ahead of `now`, never a minute.
 */
const FUTURE_SLACK_MS = 60 * 1000;
/** A ledger or the backlog is read at most this far for the names it holds; a longer one stops the step. */
const NAMES_READ_MAX = 4 * 1024 * 1024;
/** How many left entries the reports line names before it counts the rest. */
const LEFT_SHOWN = 5;

/** A byte count as the sweep's line and doctor's row print it: `999 B`, `2 KB`, `9.6 MB`. */
export function sizeLabel(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/**
 * Whether the report `name`, modified at `mtimeMs`, is past its keep at
 * `nowMs`: `touched-*.md` by `touchedKeepDays`, any other by
 * `reportsKeepDays`, strictly older; 0 keeps it for ever.
 */
export function isPastKeep(name, mtimeMs, nowMs, hygiene) {
  const days = name.startsWith('touched-') && name.endsWith('.md') ? hygiene.touchedKeepDays : hygiene.reportsKeepDays;
  return days > 0 && nowMs - mtimeMs > days * DAY_MS;
}

/** A text as names are looked up in it: NFC, lower case — a name in another case is the same name. */
const fold = (s) => String(s).normalize('NFC').toLowerCase();

/**
 * The text the reports step looks a name up in: every ledger the sweep left
 * in the root (open, standing, untracked, a closed one a collision held) and
 * `.omelette/backlog.md`, folded — or why one could not be read whole, and the
 * step then removes nothing.
 * @returns {{text:string}|{error:string}}
 */
function heldNames(dir, ledgers) {
  const texts = [];
  for (const l of ledgers) {
    try {
      texts.push(readRegular(join(dir, l.name), { maxBytes: NAMES_READ_MAX }).text);
    } catch (e) {
      return { error: `${visible(l.name)} could not be read for the names it holds (${(e && e.code) || 'error'})` };
    }
  }
  try {
    texts.push(readRegular(join(dir, 'backlog.md'), { maxBytes: NAMES_READ_MAX }).text);
  } catch (e) {
    if (!e || e.code !== 'ENOENT') return { error: `backlog.md could not be read for the names it holds (${(e && e.code) || 'error'})` };
  }
  return { text: fold(texts.join('\n')) };
}

/**
 * Spec A, the reports step, in `.omelette/reports/` only. Pass 1 lstats every
 * entry before anything is removed; a file dated more than FUTURE_SLACK_MS
 * after `now` stops the step there. Pass 2 takes each entry past its keep, in
 * name order: what is not a single regular file (a link, a directory, a file
 * with another hard link) is left and named; one whose name `names()` holds is
 * kept; any other is removed — unless `reports/` or the file changed since
 * pass 1. `clock` is read once to start and once before each entry of either
 * pass; past `deadlineMs` the step stops.
 * @returns {string|null} the step's one line, or null when there is nothing to say
 */
function sweepReports(dir, { names, now, hygiene, dryRun, deadlineMs, clock }) {
  const reports = join(dir, 'reports');
  const unreadable = (e) => `reports: .omelette/reports cannot be read (${(e && e.code) || 'error'}) — nothing removed`;
  let rst;
  try {
    rst = lstatSync(reports);
  } catch (e) {
    return e && e.code === 'ENOENT' ? null : unreadable(e);
  }
  if (rst.isSymbolicLink() || !rst.isDirectory()) return 'reports: .omelette/reports is not a directory (a symlink is refused) — nothing removed';
  let entries;
  try {
    entries = readdirSync(reports).sort();
  } catch (e) {
    return unreadable(e);
  }
  const started = clock();
  const late = () => clock() - started > deadlineMs;
  const seconds = `${deadlineMs / 1000} s`;
  const nowMs = now.getTime();

  // Pass 1, read only: every entry is looked at before anything is removed.
  const seen = [];
  for (const name of entries) {
    if (late()) return `reports: stopped at ${seconds} before every file was looked at — nothing removed`;
    try {
      seen.push({ name, st: lstatSync(join(reports, name)) });
    } catch { /* gone since the listing */ }
  }
  const ahead = seen.find((e) => e.st.mtimeMs > nowMs + FUTURE_SLACK_MS);
  if (ahead) return `reports: ${visible(ahead.name)} is dated after now — the clock may have jumped; nothing removed`;
  const candidates = seen.filter((e) => isPastKeep(e.name, e.st.mtimeMs, nowMs, hygiene));
  if (!candidates.length) return null;
  const held = names();
  if (held.error) return `reports: ${held.error} — nothing removed`;

  // Pass 2: each entry past its keep, in name order.
  let removed = 0;
  let bytes = 0;
  let kept = 0;
  const left = [];
  let stopped = '';
  for (let k = 0; k < candidates.length; k++) {
    if (late()) { stopped = `stopped at ${seconds} — ${candidates.length - k} left`; break; }
    const { name, st } = candidates[k];
    if (!st.isFile() || st.nlink !== 1) { left.push(name); continue; }
    if (held.text.includes(fold(name))) { kept++; continue; }
    if (!dryRun) {
      const path = join(reports, name);
      try {
        const d = lstatSync(reports);
        if (d.isSymbolicLink() || !d.isDirectory() || d.dev !== rst.dev || d.ino !== rst.ino) { stopped = 'stopped — .omelette/reports changed under the sweep'; break; }
        const f = lstatSync(path);
        if (!f.isFile() || f.nlink !== 1 || f.dev !== st.dev || f.ino !== st.ino || f.size !== st.size || f.mtimeMs !== st.mtimeMs) continue;
        unlinkSync(path);
      } catch {
        continue; // gone already — another sweep took it — or not ours to remove
      }
    }
    removed++;
    bytes += st.size;
  }
  if (!removed && !kept && !left.length && !stopped) return null;
  const shown = left.slice(0, LEFT_SHOWN).map((n) => visible(n)).join(', ') + (left.length > LEFT_SHOWN ? `, +${left.length - LEFT_SHOWN} more` : '');
  return `reports: removed ${removed} (${sizeLabel(bytes)}), kept ${kept} named by an open ledger`
    + (left.length ? `; left ${left.length} not single regular files: ${shown}` : '')
    + (stopped ? `; ${stopped}` : '');
}
```

5. Replace the JSDoc and signature of `sweepLedgers` (`:461-472`) with:

```js
/**
 * `ledger sweep`: every closed root ledger's binding rulings go to the
 * register (dated, with the plan), the ledger gets a `closed` line and moves
 * to `.omelette/archive/`. Every precondition is settled before the first
 * write; the register never gains a line it already holds, whatever that
 * line's date, so a second run, or one cut short and retried on another day,
 * adds nothing; a move never overwrites. Then the reports step
 * (sweepReports): what `.omelette/reports/` holds past `hygiene`'s keeps goes,
 * unless a ledger left in the root or the backlog names it — one line, or
 * none. A stopped ledger step stops the whole sweep. `dryRun` returns the same
 * lines and writes nothing; `hygiene`, `deadlineMs` and `clock` are the
 * reports step's, which a test hands in.
 * @returns {{lines:string[], error:string|null, ledgers:object[], archived:number,
 *   register:{path:string, rel:string, via:string|null}|{error:string}|null}}
 */
export function sweepLedgers(projectDir, { dryRun = false, now = new Date(), env = process.env, timeoutMs = GIT_TIMEOUT_MS, hygiene = hygieneSettings(env), deadlineMs = REPORTS_DEADLINE_MS, clock = Date.now } = {}) {
```

6. Replace the return of `sweepLedgers` (`:566-572`) with:

```js
  const remaining = listed.ledgers.filter((l) => !moved.has(l.name));
  const lines = slots.filter(Boolean);
  const reports = sweepReports(dir, { names: () => heldNames(dir, remaining), now, hygiene, dryRun, deadlineMs, clock });
  if (reports) lines.push(reports);
  return { lines, error: null, ledgers: remaining, archived: listed.archived + moved.size, register };
```

7. `bin/omelette-fleet.mjs:293-294` (`COMMANDS.ledger.body`), the two lines

```js
      'without a `branch:` line is listed and left alone. One line per',
      'action, exit 0; --dry-run prints the same lines and writes nothing.',
```

   become

```js
      'without a `branch:` line is listed and left alone.',
      'Then, in .omelette/reports/ only, a regular file past its keep goes —',
      '`touched-*.md` after hygiene.touchedKeepDays (14) days, any other after',
      'hygiene.reportsKeepDays (60), 0 = never — unless a ledger left in',
      '.omelette/ or the backlog names it. A link, a directory or a',
      'hard-linked file is left and named; a file dated after now stops the',
      'step, and so does its 2 s deadline.',
      'One line per action, exit 0; --dry-run prints the same lines and',
      'writes nothing.',
```

8. Run `npm run test:file -- test/keep-clean-reports.test.mjs`: 8 pass. Then `npm test`: pristine — no existing test holds `.omelette/reports` past a keep, so no existing line list changes.

**Tests owed:**

| Test | Pins |
|---|---|
| «a touched record past 14 days …» | 14 and 60 days; mtime against `now`; `.omelette/reports` only (siblings and `evals/`, `spike/`, the root stay); one line, its shape; idempotent |
| «0 is never; the keys come from the fleet config …» | 0 = never; the keys reach the sweep from `fleet.config.json` |
| «a report an open ledger or the backlog names …» | named in an open or standing ledger or the backlog → kept; inside a longer path and in another case; `kept <m>` |
| «a link, a directory and a hard-linked file …» | left and named; nothing followed out of `reports/` |
| «a symlinked reports directory, or a symlinked .omelette …» | nothing removed through a link or from a `.omelette` that is one |
| «--dry-run prints the line …» | `--dry-run` prints the same line and removes nothing |
| «a file dated after now …» | a future-dated file is kept and nothing is deleted on a jumped clock |
| «past the 2 s deadline …» | one deadline of 2 s; says how many are left |

**Not its job:** the lane cut (Task 4); doctor's row (Task 5); any change to `hooks/omelette-guard.mjs`; printing the reports line from the guard (the guard prints only `r.error`, and the reports line is never an error).

**Commit (the session):**

```bash
git add core/ledger.mjs bin/omelette-fleet.mjs test/keep-clean-reports.test.mjs
git commit -F - <<'EOF'
feat: the sweep removes reports past their keep — touched records after 14 days, the rest after 60

In .omelette/reports only, regular single-link files, unless a ledger in
.omelette/ or the backlog names them. A link, a directory or a hard-linked
file is left and named; a file dated after now stops the step; one 2 s
deadline; one line per sweep, the same under --dry-run.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

---

## Task 4: the sweep cuts the lane ledger

**Coder:** `omelette-coder` (printed, but it rewrites a curated file in four ordered steps and must read headings exactly as the guard's print does).

**Files:**
- Modify: `core/ledger.mjs:11-14` (fs import), insert after `sweepReports` (Task 3), the `sweepLedgers` JSDoc and return (as Task 3 left them); `bin/omelette-fleet.mjs` `COMMANDS.ledger.body` (as Task 3 left it)
- Create: `test/keep-clean-lane.test.mjs`

**Interfaces:**
- Consumes: `replaceFile`, `appendToLedger`, `taken`, `coded`, `READ_FLAGS`, `NOFOLLOW`, `NONBLOCK`, `FENCE`, `PLAN_NAME`, `HEADER_LINES`, `visible` (`core/ledger.mjs`); `hygiene.laneMaxKB` (Task 1, through `sweepLedgers`); `remaining` (Task 3).
- Produces (exported): `handoffOffsets(text: string): number[]`; `laneArchiveName(name: string, date: string): string`. Module-private: `LANE_READ_MAX`, `HANDOFF_HEADING`, `HANDOFF_DATE`, `HANDOFF_BREAK`, `branchLineEnd(text)`, `readBytes(path)`, `cutLane(dir, ledger, { maxKB, now, dryRun }): {line:string, cut:boolean}|null`. `sweepLedgers`' `archived` counts each cut piece.

**Steps:**

1. Write `test/keep-clean-lane.test.mjs`:

```js
/**
 * omelette-fleet :: test/keep-clean-lane.test.mjs
 * Spec 2026-12-04 keep-clean, Design B: a standing ledger over
 * hygiene.laneMaxKB with two handoffs or more is cut at its last one — every
 * line kept, never over an existing archive, one handoff left alone — and the
 * guard's print after the cut still shows the last handoff.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sweepLedgers } from '../core/ledger.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { GIT_SKIP, ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const FENCE = '`'.repeat(3);
const FILL = 'x'.repeat(70000);
const TAIL = ['## Handoff (2026-12-03 - second)', '**State** main clean', '**Next action** nothing'];
/** 70 134 bytes, two handoffs, the last dated 2026-12-03. */
const LANE = ledger('main', '## Handoff (2026-12-01 - first)', FILL, ...TAIL);
const LAST = LANE.indexOf('## Handoff (2026-12-03');
const CUT = 'lane: ledger-lane.md cut at its last handoff — the lines above it → .omelette/archive/ledger-lane-2026-12-03.md';
const sweep = (p, opts = {}) => sweepLedgers(p.dir, { now: NOW, hygiene: H, ...opts });

test('a lane ledger over 64 KB with two handoffs: the lines above the last go to the archive, the ledger keeps its header, the pointer line and the last handoff — every line kept, in order', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  const r = sweep(p);
  assert.deepEqual(r.lines, [CUT]);
  assert.equal(r.archived, 1);
  const archived = p.read('.omelette/archive/ledger-lane-2026-12-03.md');
  const rewritten = p.read('.omelette/ledger-lane.md');
  assert.equal(archived, LANE.slice(0, LAST));
  assert.equal(rewritten, `# ledger\nbranch: main\n\nearlier lines: archive/ledger-lane-2026-12-03.md\n\n${LANE.slice(LAST)}`);
  assert.equal(archived + rewritten.slice(rewritten.indexOf('## Handoff (2026-12-03')), LANE, 'the archive and the ledger hold the original\'s lines in order');
  const after = p.snapshot();
  assert.deepEqual(sweep(p).lines, [], 'one handoff left: the next sweep leaves it');
  assert.deepEqual(p.snapshot(), after);
});

test('one handoff, at or under the limit, a limit of 0, or a heading quoted in a fence: left alone, nothing said', () => {
  for (const [what, text, hygiene] of [
    ['one handoff', ledger('main', FILL, ...TAIL), H],
    ['under the limit', ledger('main', '## Handoff (2026-12-01 - first)', 'x'.repeat(100), ...TAIL), H],
    ['laneMaxKB 0', LANE, { ...H, laneMaxKB: 0 }],
    ['a heading in a fence', ledger('main', FENCE, '## Handoff (2026-11-30 - quoted)', FENCE, FILL, ...TAIL), H],
  ]) {
    const p = project({ git: false });
    p.write('.omelette/ledger-lane.md', text);
    const before = p.snapshot();
    assert.deepEqual(sweep(p, { hygiene }).lines, [], what);
    assert.deepEqual(p.snapshot(), before, what);
  }
});

test('an open plan\'s ledger is never cut, whatever its size', { skip: GIT_SKIP }, () => {
  const p = project();
  p.git(['branch', 'feat/big']);
  p.write('.omelette/ledger-big.md', ledger('feat/big', '## Handoff (2026-12-01 - first)', FILL, ...TAIL));
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, []);
  assert.deepEqual(p.snapshot(), before);
});

test('an archive name that exists is refused and nothing is written; --dry-run prints the cut and writes nothing', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  p.write('.omelette/archive/ledger-lane-2026-12-03.md', 'an earlier cut\n');
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['lane: ledger-lane.md not cut — .omelette/archive/ledger-lane-2026-12-03.md exists; left in place']);
  assert.deepEqual(p.snapshot(), before);

  const d = project({ git: false });
  d.write('.omelette/ledger-lane.md', LANE);
  const dBefore = d.snapshot();
  assert.deepEqual(sweep(d, { dryRun: true }).lines, [CUT]);
  assert.deepEqual(d.snapshot(), dBefore);
});

test('a heading without a date takes the sweep\'s day, and CRLF line ends are kept byte for byte', () => {
  const p = project({ git: false });
  const crlf = ['# ledger', 'branch: main', '', '## Handoff - first', FILL, '## Handoff - second', 'next', ''].join('\r\n');
  p.write('.omelette/ledger-lane.md', crlf);
  assert.deepEqual(sweep(p).lines, ['lane: ledger-lane.md cut at its last handoff — the lines above it → .omelette/archive/ledger-lane-2026-12-04.md']);
  const at = crlf.indexOf('## Handoff - second');
  assert.equal(p.read('.omelette/archive/ledger-lane-2026-12-04.md'), crlf.slice(0, at));
  assert.equal(p.read('.omelette/ledger-lane.md'), `# ledger\r\nbranch: main\r\n\nearlier lines: archive/ledger-lane-2026-12-04.md\n\n${crlf.slice(at)}`);
});

test('a ledger that is not valid UTF-8, or whose name is not a plan name, is named and left whole', () => {
  const p = project({ git: false });
  const bytes = Buffer.concat([Buffer.from(LANE.slice(0, 100)), Buffer.from([0xff, 0xfe]), Buffer.from(LANE.slice(100))]);
  writeFileSync(join(p.dir, '.omelette', 'ledger-lane.md'), bytes);
  p.write('.omelette/ledger-two words.md', LANE);
  assert.deepEqual(sweep(p).lines, [
    'lane: ledger-lane.md not cut — not valid UTF-8',
    'lane: ledger-two words.md not cut — its name is not a plan name',
  ]);
  assert.ok(readFileSync(join(p.dir, '.omelette', 'ledger-lane.md')).equals(bytes));
  assert.equal(p.read('.omelette/ledger-two words.md'), LANE);
  assert.equal(existsSync(join(p.dir, '.omelette', 'archive')), false);
});

test('an archive that is a symlink: not cut, nothing written through it', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  const elsewhere = mkdtempSync(join(tmpdir(), 'omelette-elsewhere-'));
  symlinkSync(elsewhere, join(p.dir, '.omelette', 'archive'));
  assert.deepEqual(sweep(p).lines, ['lane: ledger-lane.md not cut — .omelette/archive is not a directory']);
  assert.equal(p.read('.omelette/ledger-lane.md'), LANE);
  assert.deepEqual(readdirSync(elsewhere), []);
});

test('after the guard\'s own sweep cuts the lane ledger, its SessionStart print still shows the last handoff', () => {
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  const guard = join(mkdtempSync(join(tmpdir(), 'omelette-guard-')), HOOK_FILES[0]);
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.7.3', { enabled: true }));
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  const r = spawnSync(process.execPath, [guard], {
    input: JSON.stringify({ cwd: p.dir, hook_event_name: 'SessionStart', source: 'compact' }),
    encoding: 'utf8', cwd: p.dir, timeout: 20000, env: { PATH: process.env.PATH, HOME: home },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal(p.read('.omelette/archive/ledger-lane-2026-12-03.md'), LANE.slice(0, LAST));
  assert.equal(printed(r.stdout), `--- ledger-lane.md · last handoff ---\n${TAIL.join('\n')}\n`);
});
```

2. Run `npm run test:file -- test/keep-clean-lane.test.mjs`. Expected: the cut, CRLF, UTF-8, symlinked-archive, existing-archive and guard tests fail (`[]` where a `lane:` line is expected; no archive file — `ENOENT` on the read); the «left alone» and «open plan» tests pass already.

3. `core/ledger.mjs:11-14`, the fs import becomes:

```js
import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync,
  unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
```

4. After `sweepReports` (Task 3) insert:

```js

/** A standing ledger is read for the cut at most this far; a larger one is named and left. */
const LANE_READ_MAX = 16 * 1024 * 1024;
/** The handoff heading as the guard's print reads it (`^##[ \t]+handoff\b`, any case), a line at a time. */
const HANDOFF_HEADING = /^##[ \t]+handoff\b/i;
/** The date a handoff heading opens its parenthesis with — `(2026-12-04 — …)`, `(2026-12-04 14:05 — …)` — as the mod's STAMP reads it. */
const HANDOFF_DATE = /^##[ \t]+handoff[ \t]*\([ \t]*(\d{4}-\d{2}-\d{2})(?!\d)/i;
/** Where a ledger line ends for the handoff headings: the guard's HANDOFF_LINE_BREAK. */
const HANDOFF_BREAK = /\r\n|[\n\r  ]/g;

/**
 * Where each handoff heading's line starts in `text`, in order — read the way
 * the guard's lastHandoffBlock reads it: the same line breaks, and a heading
 * inside a fenced block (``` or ~~~, closed by the same character at least as
 * long) is text, not a heading.
 * @returns {number[]} string offsets
 */
export function handoffOffsets(text) {
  const out = [];
  const re = new RegExp(HANDOFF_BREAK.source, 'g');
  let fence = '';
  let start = 0;
  for (;;) {
    const m = re.exec(text);
    const line = text.slice(start, m ? m.index : text.length);
    const f = FENCE.exec(line);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = '';
    } else if (!fence && HANDOFF_HEADING.test(line)) {
      out.push(start);
    }
    if (!m) return out;
    start = m.index + m[0].length;
  }
}

/** The offset just past the line break that ends the `branch:` line parseLedgerHeader reads, or -1. */
function branchLineEnd(text) {
  const re = /\r?\n/g;
  let start = 0;
  for (let i = 0; i < HEADER_LINES; i++) {
    const m = re.exec(text);
    if (text.slice(start, m ? m.index : text.length).startsWith('branch:')) return m ? m.index + m[0].length : -1;
    if (!m) return -1;
    start = m.index + m[0].length;
  }
  return -1;
}

/** Where a cut ledger's lines go: `ledger-lane.md` cut on a handoff of 2026-12-04 → `ledger-lane-2026-12-04.md`. */
export const laneArchiveName = (name, date) => `${name.replace(/\.md$/, '')}-${date}.md`;

/** A regular file's bytes through its own O_NOFOLLOW | O_NONBLOCK fd, with that fd's fstat. Throws. */
function readBytes(path) {
  if (!lstatSync(path).isFile()) throw coded('EINVAL');
  const fd = openSync(path, READ_FLAGS);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw coded('EINVAL');
    return { buf: readFileSync(fd), st };
  } finally {
    closeSync(fd);
  }
}

/** Whether `.omelette/archive` may be written into: a real directory, or none yet. */
function archiveUsable(archive) {
  try {
    const a = lstatSync(archive);
    return a.isDirectory() && !a.isSymbolicLink();
  } catch (e) {
    return !!e && e.code === 'ENOENT';
  }
}

/**
 * Spec B, one standing ledger. Past `maxKB` KiB and holding two handoff blocks
 * or more, everything above its last handoff heading goes to
 * `.omelette/archive/<name>-<date>.md` (laneArchiveName; the date the heading
 * carries, else the sweep's day). In order: (1) the archive is created new
 * with O_EXCL — never over a file, never by two sweeps at once — written
 * whole, synced and read back byte for byte; (2) the ledger is read again and
 * must be the same file with the same bytes; (3) it is rewritten as its header
 * up to the `branch:` line, `earlier lines: archive/<file>` and the last
 * handoff with what follows it, through a new file renamed over its name;
 * (4) bytes another writer appended to the old file between (2) and (3) are
 * read from the descriptor still open on it and appended to the new one. A
 * step that fails removes the archive file this call created and leaves the
 * ledger whole. The sanctioned exception to "curated files are appended to,
 * never rewritten" — the sweep's alone.
 * @returns {{line:string, cut:boolean}|null} null when there is nothing to say
 */
function cutLane(dir, ledger, { maxKB, now, dryRun }) {
  if (!maxKB) return null;
  const src = join(dir, ledger.name);
  const label = visible(ledger.name);
  const no = (why) => ({ line: `lane: ${label} not cut — ${why}`, cut: false });
  const code = (e) => (e && e.code) || 'error';
  let fd;
  try {
    if (!lstatSync(src).isFile()) return null;
    fd = openSync(src, READ_FLAGS);
  } catch {
    return null;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size <= maxKB * 1024) return null;
    if (!PLAN_NAME.test(ledger.plan)) return no('its name is not a plan name');
    if (st.nlink !== 1) return no('not a single regular file');
    if (st.size > LANE_READ_MAX) return no('over 16 MiB — cut it by hand');
    const buf = readFileSync(fd);
    const text = buf.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(buf)) return no('not valid UTF-8');
    const heads = handoffOffsets(text);
    if (heads.length < 2) return null;
    const at = heads[heads.length - 1];
    const headerEnd = branchLineEnd(text);
    if (headerEnd < 0 || headerEnd > at) return no('its branch: line is not above its last handoff');
    const date = (HANDOFF_DATE.exec(text.slice(at, at + 200)) || [])[1] || now.toISOString().slice(0, 10);
    const file = laneArchiveName(ledger.name, date);
    const archive = join(dir, 'archive');
    const target = join(archive, file);
    const shown = `.omelette/archive/${visible(file)}`;
    const exists = no(`${shown} exists; left in place`);
    if (!archiveUsable(archive)) return no('.omelette/archive is not a directory');
    if (taken(target)) return exists;
    const done = { line: `lane: ${label} cut at its last handoff — the lines above it → ${shown}`, cut: true };
    if (dryRun) return done;

    const head = Buffer.from(text.slice(0, at), 'utf8');
    const rewritten = `${text.slice(0, headerEnd)}\nearlier lines: archive/${file}\n\n${text.slice(at)}`;
    // (1) The archive: new, whole, synced, read back.
    try { mkdirSync(archive); } catch (e) { if (!e || e.code !== 'EEXIST') return no(`.omelette/archive cannot be made (${code(e)})`); }
    if (!archiveUsable(archive)) return no('.omelette/archive is not a directory');
    let afd;
    try {
      afd = openSync(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NOFOLLOW | NONBLOCK, 0o644);
    } catch (e) {
      return e && e.code === 'EEXIST' ? exists : no(`${shown} cannot be created (${code(e)})`);
    }
    const drop = (why) => {
      try { unlinkSync(target); } catch { /* gone */ }
      return no(why);
    };
    try {
      writeFileSync(afd, head);
      fsyncSync(afd);
    } catch (e) {
      try { closeSync(afd); } catch { /* gone */ }
      return drop(`${shown} could not be written (${code(e)})`);
    }
    closeSync(afd);
    try {
      if (!readBytes(target).buf.equals(head)) return drop(`${shown} did not read back whole`);
    } catch (e) {
      return drop(`${shown} could not be read back (${code(e)})`);
    }
    // (2) The ledger read again: the same file, the same bytes.
    try {
      const again = readBytes(src);
      if (again.st.dev !== st.dev || again.st.ino !== st.ino || !again.buf.equals(buf)) return drop('it changed while it was being cut; the next sweep tries again');
    } catch (e) {
      return drop(`it could not be read again (${code(e)})`);
    }
    // (3) The rewrite: a new file renamed over the name.
    try {
      replaceFile(src, rewritten, st.mode & 0o777);
    } catch (e) {
      return drop(`it could not be rewritten (${code(e)})`);
    }
    // (4) What another writer appended to the old file meanwhile follows it.
    try {
      const grown = fstatSync(fd).size;
      if (grown > buf.length) {
        const extra = Buffer.alloc(grown - buf.length);
        const n = readSync(fd, extra, 0, extra.length, buf.length);
        appendToLedger(src, extra.subarray(0, n));
      }
    } catch (e) {
      return { line: `${done.line}; bytes appended during the cut were not carried over (${code(e)})`, cut: true };
    }
    return done;
  } finally {
    closeSync(fd);
  }
}
```

5. In the `sweepLedgers` JSDoc (as Task 3 wrote it) replace `unless a ledger left in the root or the backlog names it — one line, or\n * none.` with `unless a ledger left in the root or the backlog names it — one line, or\n * none; then the lane cut (cutLane) of each standing ledger left in the root.` Replace the return Task 3 wrote:

```js
  if (reports) lines.push(reports);
  return { lines, error: null, ledgers: remaining, archived: listed.archived + moved.size, register };
```

   with

```js
  if (reports) lines.push(reports);
  let cuts = 0;
  for (const l of remaining) {
    if (l.state !== 'standing') continue;
    const cut = cutLane(dir, l, { maxKB: hygiene.laneMaxKB, now, dryRun });
    if (!cut) continue;
    lines.push(cut.line);
    if (cut.cut) cuts++;
  }
  return { lines, error: null, ledgers: remaining, archived: listed.archived + moved.size + cuts, register };
```

6. `bin/omelette-fleet.mjs` `COMMANDS.ledger.body`: after the line `'step, and so does its 2 s deadline.',` (Task 3) insert:

```js
      'A `branch: main` ledger over hygiene.laneMaxKB (64) KB holding two',
      'handoffs or more is cut at its last one: the lines above it go to',
      '.omelette/archive/<name>-<date>.md, never over a file, and the ledger',
      'keeps its header, an `earlier lines:` line and that last handoff.',
```

7. Run `npm run test:file -- test/keep-clean-lane.test.mjs`: 8 pass. `npm test`: pristine (the one existing standing ledger over 64 KB, `test/tester-1.7.3-ledger.test.mjs:49`, holds no handoff).

**Tests owed:**

| Test | Pins |
|---|---|
| «a lane ledger over 64 KB with two handoffs …» | the condition; the archive name `<name>-<date of that handoff>.md`; header + `earlier lines: archive/<file>` + the last handoff; every line kept, in order; one handoff left after it |
| «one handoff, at or under the limit, a limit of 0, or a heading quoted in a fence …» | «at least two handoff blocks»; «weighs more than»; 0 = never; headings read as the guard reads them |
| «an open plan's ledger is never cut …» | only `branch: main` (`master`, `trunk`) |
| «an archive name that exists …» | never over an existing file; `--dry-run` writes nothing |
| «a heading without a date … CRLF …» | the date fallback; byte-exact cut on other line ends |
| «not valid UTF-8, or whose name is not a plan name …» | the cut never loses or alters a byte; no raw name reaches a ledger line |
| «an archive that is a symlink …» | nothing written through a link |
| «after the guard's own sweep cuts …» | the hook's print after a cut still shows the last handoff |

**Not its job:** reports (Task 3); doctor's warning (Task 5); any edit to `hooks/omelette-guard.mjs` or the guard's curated-file rule; resuming an interrupted cut (Open question 7).

**Commit (the session):**

```bash
git add core/ledger.mjs bin/omelette-fleet.mjs test/keep-clean-lane.test.mjs
git commit -F - <<'EOF'
feat: the sweep cuts a lane ledger over 64 KB at its last handoff into the archive

A branch: main ledger is never closed, so it only grew. Past
hygiene.laneMaxKB with two handoffs or more, the lines above the last go to
.omelette/archive/<name>-<date>.md (new, verified, never over a file) before
the ledger is rewritten as its header, an earlier-lines pointer and the last
handoff. The sweep's own exception to the curated-files rule; the guard's
rule for sessions and roles is unchanged.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

---

## Task 5: doctor's `.omelette` row

**Coder:** `omelette-coder-medium` (the code, the rows and the sizes are printed).

**Files:**
- Modify: `core/ledger.mjs` (insert after `sweepLedgers`, before `registerStats`); `bin/omelette-fleet.mjs:57` (import), `:174-175` (`COMMANDS.doctor.body`), after `:2617` (`ledgerReport`), `:3072-3074` (`cmdDoctor`)
- Create: `test/keep-clean-doctor.test.mjs`

**Interfaces:**
- Consumes: `sizeLabel`, `isPastKeep`, `REPORTS_DEADLINE_MS` (Task 3); `hygieneSettings` (Task 1); `isFleetHome`, `parseLedgerHeader`, `STANDING_BRANCHES`, `LEDGER_FILE`, `HEADER_READ_BYTES`, `readBoundedFile` (`core/ledger.mjs`); `ledgerReport` (`bin`).
- Produces: `OMELETTE_WARN_BYTES = 50 * 1024 * 1024`; `omeletteStats(projectDir, { now, env, hygiene, deadlineMs, clock }): null | { files, bytes, partial, reports, pastKeep, lane: null | { name, bytes }, laneMaxKB }`; `omeletteReport({ cwd, env }): string[]` in `bin`.

**Steps:**

1. Write `test/keep-clean-doctor.test.mjs`:

```js
/**
 * omelette-fleet :: test/keep-clean-doctor.test.mjs
 * Spec 2026-12-04 keep-clean, Design D: doctor's `.omelette` row — files and
 * size, the reports and how many are past their keep, the lane ledger — and
 * its two warnings.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, truncateSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ledger, project } from './fixtures/ledger-1.7.3.mjs';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
const DAY = 24 * 60 * 60 * 1000;
function doctor(p) {
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  const gone = join(home, 'no-such-cli');
  const r = spawnSync(process.execPath, [BIN, 'doctor'], {
    cwd: p.dir, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone },
  });
  return r.stdout || '';
}
/** The rows from `.omelette` up to `contract`. */
const block = (out) => out.slice(out.indexOf('\n.omelette ') + 1, out.indexOf('\ncontract ')).split('\n');

test('doctor prints what .omelette weighs above the ledgers row, counted after its own sweep, and warns about a lane ledger over hygiene.laneMaxKB', () => {
  const p = project({ git: false });
  // 70 085 bytes: one handoff, so the sweep leaves it; it names the old report, so the sweep keeps that.
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-01 - only one)', 'see reports/old-review.md', 'x'.repeat(70000)));
  const old = new Date(Date.now() - 100 * DAY);
  utimesSync(p.write('.omelette/reports/old-review.md', 'old\n'), old, old);
  p.write('.omelette/reports/fresh.md', 'new\n');
  assert.deepEqual(block(doctor(p)), [
    '.omelette     3 files, 68 KB · reports 2 (1 past their keep) · lane ledger 69 KB',
    '              warning: lane ledger 69 KB — over hygiene.laneMaxKB (64)',
    'ledgers       0 open, 1 standing (ledger-lane.md), 0 untracked, 0 archived',
    '              reports: removed 0 (0 B), kept 1 named by an open ledger',
    'decisions     .omelette/decisions.md — none yet',
  ]);
});

test('doctor warns about an .omelette over 50 MB, says `lane ledger none` without a standing ledger, and prints no row without .omelette', () => {
  const p = project({ git: false });
  truncateSync(p.write('.omelette/evals/big.bin', ''), 51 * 1024 * 1024);
  assert.deepEqual(block(doctor(p)), [
    '.omelette     1 files, 51.0 MB · reports 0 (0 past their keep) · lane ledger none',
    '              warning: .omelette is 51.0 MB — over 50 MB',
    'ledgers       0 open, 0 untracked, 0 archived',
    'decisions     .omelette/decisions.md — none yet',
  ]);
  rmSync(join(p.dir, '.omelette'), { recursive: true });
  assert.doesNotMatch(doctor(p), /^\.omelette /m);
});
```

   (Sizes: the lane ledger is 9 + 13 + 1 + 35 + 26 + 70 001 = 70 085 bytes, `ceil(70085 / 1024)` = 69; the directory holds 70 085 + 4 + 4 = 70 093 bytes, `round(70093 / 1024)` = 68.)

2. Run `npm run test:file -- test/keep-clean-doctor.test.mjs`. Expected: both fail — no `.omelette ` row, so `block()` slices from the start of the output; the third assertion of test 2 passes.

3. `core/ledger.mjs`, after `sweepLedgers` and before the `registerStats` JSDoc, insert:

```js

/** doctor warns past this: an `.omelette/` over 50 MB (spec D). */
export const OMELETTE_WARN_BYTES = 50 * 1024 * 1024;

/**
 * Spec D, what doctor says about a project's `.omelette/`: its regular files
 * and their bytes — a walk that follows no link, under the reports step's
 * deadline (`partial` when it stopped) — the regular files in `reports/` and
 * how many of them are past their keep, and the largest standing ledger. null
 * where the sweep would not look: no `.omelette`, one that is a link or not a
 * directory, the fleet home.
 * @returns {null|{files:number, bytes:number, partial:boolean, reports:number, pastKeep:number,
 *   lane:null|{name:string, bytes:number}, laneMaxKB:number}}
 */
export function omeletteStats(projectDir, { now = new Date(), env = process.env, hygiene = hygieneSettings(env), deadlineMs = REPORTS_DEADLINE_MS, clock = Date.now } = {}) {
  const dir = join(projectDir, '.omelette');
  try {
    const st = lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) return null;
  } catch {
    return null;
  }
  if (isFleetHome(dir, env)) return null;
  const started = clock();
  let files = 0;
  let bytes = 0;
  let partial = false;
  const stack = [dir];
  walk: while (stack.length) {
    const at = stack.pop();
    let names;
    try { names = readdirSync(at); } catch { continue; }
    for (const name of names) {
      if (clock() - started > deadlineMs) { partial = true; break walk; }
      let st;
      try { st = lstatSync(join(at, name)); } catch { continue; }
      if (st.isDirectory()) stack.push(join(at, name));
      else if (st.isFile()) { files++; bytes += st.size; }
    }
  }
  const nowMs = now.getTime();
  let reports = 0;
  let pastKeep = 0;
  const reportsDir = join(dir, 'reports');
  try {
    const r = lstatSync(reportsDir);
    if (r.isDirectory() && !r.isSymbolicLink()) {
      for (const name of readdirSync(reportsDir)) {
        let st;
        try { st = lstatSync(join(reportsDir, name)); } catch { continue; }
        if (!st.isFile()) continue;
        reports++;
        if (isPastKeep(name, st.mtimeMs, nowMs, hygiene)) pastKeep++;
      }
    }
  } catch { /* no reports/ */ }
  let lane = null;
  let ledgerNames = [];
  try { ledgerNames = readdirSync(dir).filter((n) => LEDGER_FILE.test(n)); } catch { /* read above */ }
  for (const name of ledgerNames) {
    const path = join(dir, name);
    let st;
    try { st = lstatSync(path); } catch { continue; }
    if (!st.isFile()) continue;
    const text = readBoundedFile(path, HEADER_READ_BYTES);
    if (text === null || !STANDING_BRANCHES.includes(parseLedgerHeader(text))) continue;
    if (!lane || st.size > lane.bytes) lane = { name, bytes: st.size };
  }
  return { files, bytes, partial, reports, pastKeep, lane, laneMaxKB: hygiene.laneMaxKB };
}
```

4. `bin/omelette-fleet.mjs:57` becomes:

```js
import { OMELETTE_WARN_BYTES, PLAN_NAME, omeletteStats, openLedger, registerStats, sizeLabel, sweepLedgers } from '../core/ledger.mjs';
```

5. `COMMANDS.doctor.body` `:174-175`, the lines

```js
      'With an .omelette/ here, doctor runs the ledger sweep (see `ledger`)',
      'and prints a `ledgers` row — open ledgers with their branches,',
```

   become

```js
      'With an .omelette/ here, doctor runs the ledger sweep (see `ledger`)',
      'and prints an `.omelette` row — its files and size, its reports and',
      'how many are past their keep, the lane ledger\'s size, with a warning',
      'when the lane ledger is over hygiene.laneMaxKB or the directory over',
      '50 MB — then a `ledgers` row — open ledgers with their branches,',
```

6. After `ledgerReport` (closing `}` at `:2617`) insert:

```js

/**
 * doctor's `.omelette` row (spec D): what the project's `.omelette/` weighs
 * after doctor's own sweep — files and size, the reports and how many are past
 * their keep, the lane ledger — with a warning when the lane ledger is over
 * `hygiene.laneMaxKB` or the directory over 50 MB. No `.omelette/` of this
 * project, no row.
 * @returns {string[]}
 */
function omeletteReport({ cwd = process.cwd(), env = process.env } = {}) {
  const s = omeletteStats(cwd, { env });
  if (!s) return [];
  const more = s.partial ? '+' : '';
  const lane = s.lane ? `${Math.ceil(s.lane.bytes / 1024)} KB` : 'none';
  const rows = [`.omelette     ${s.files}${more} files, ${sizeLabel(s.bytes)}${more} · reports ${s.reports} (${s.pastKeep} past their keep) · lane ledger ${lane}`];
  if (s.lane && s.laneMaxKB > 0 && s.lane.bytes > s.laneMaxKB * 1024) rows.push(`              warning: lane ledger ${lane} — over hygiene.laneMaxKB (${s.laneMaxKB})`);
  if (s.bytes > OMELETTE_WARN_BYTES) rows.push(`              warning: .omelette is ${sizeLabel(s.bytes)}${more} — over 50 MB`);
  return rows;
}
```

7. `cmdDoctor` `:3072-3074` become:

```js
  // The ledger sweep runs here too (doctor writes what `ledger sweep` writes),
  // then the ledgers it left and the decisions register are counted; the
  // `.omelette` row above them is read after that sweep.
  const ledgerRows = ledgerReport();
  for (const line of omeletteReport()) out(line);
  for (const line of ledgerRows) out(line);
```

8. Run `npm run test:file -- test/keep-clean-doctor.test.mjs`: 2 pass. `npm test`: pristine — every existing doctor test slices from `\nledgers ` to `\ncontract `, above which the new row sits.

**Tests owed:**

| Test | Pins |
|---|---|
| «doctor prints what .omelette weighs …» | the row's shape and values for this project; `<k>` after the sweep; the lane-over-limit warning |
| «doctor warns about an .omelette over 50 MB …» | the 50 MB warning; `lane ledger none`; no row without `.omelette` |

**Not its job:** sweeping (doctor already runs it, Tasks 3-4); the walk's 2 s cap is not tested (its `+` is a guard against a huge tree).

**Commit (the session):**

```bash
git add core/ledger.mjs bin/omelette-fleet.mjs test/keep-clean-doctor.test.mjs
git commit -F - <<'EOF'
feat: doctor says what .omelette weighs — files, size, reports past their keep, the lane ledger

So growth is seen before it is a problem: a warning when the lane ledger is
over hygiene.laneMaxKB or the directory over 50 MB. The row is counted after
doctor's own sweep.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

---

## Task 6: the rules and the three definitions

**Coder:** `omelette-coder-medium` (every line and edit is printed).

**Files:**
- Modify: `rules/omelette-fleet.md:28, 37`; `agents/omelette-coder.md:19, 24`; `agents/omelette-tester.md:31`; `agents/omelette-reviewer.md:24, 26`; `test/rules-size.test.mjs:77-82`
- Create: `test/keep-clean-templates.test.mjs`

**Interfaces:**
- Consumes: `renderRulesFile`, `renderAgentFile` (`core/rules.mjs`). The three other coders render from `agents/omelette-coder.md` (`core/rules.mjs:347-351`), so one edit reaches all four.
- Produces: the lines below, in the rendered files.

**The new text**, one line each in its file; the constants of the test file in step 1 are the same strings and are authoritative:

```text
L1         - **A ledger line is at most about 400 characters:** what does not fit goes to a file in `.omelette/reports/`, and the line carries that file's name.
L3         - **The sweep also keeps `.omelette/` small:** a report in `.omelette/reports/` is removed once older than `hygiene.touchedKeepDays` (14 days) for `touched-*.md` or `hygiene.reportsKeepDays` (60) for any other, unless a ledger still in `.omelette/` or the backlog names it; a `branch: main` ledger past `hygiene.laneMaxKB` with two handoffs or more is cut at its last handoff, the lines above it moved to `.omelette/archive/` — the one rewrite of a curated file, and the sweep's alone.
L2         - **What the session removes itself.** When a plan closes, the plan's large diffs and patches in `.omelette/reports/` go with its branch (git holds them), and the worktrees of merged branches are removed. At a release, the backlog's done items are struck, or moved to `.omelette/archive/backlog-<date>.md`.
C1         - Before reporting, remove every scratch file and directory this run made outside your report and the files of your task, and never anything this run did not create.
CODER_LAST then the report's last line: `left behind: none`, or `left behind:` with each scratch file or directory that stays and why.
T1         Before each report — the first, and the second pass's — remove every scratch file and directory your run made outside your report and your own test file, the second pass's plain copy of the repository included, and never anything your run did not create. Each report's last line is `left behind: none`, or `left behind:` with each one that stays and why.
R1         Should a run of yours leave a scratch file or directory anyway — a suite run's output, a temp file — remove it before reporting, and only what your run created.
R2         then the verdict line, then the report's last line: `left behind: none`, or `left behind:` with what your run left and why.
```

(The first column is the name, not part of the text.) `L3` never writes «64 KB»: `test/rules-size.test.mjs:25` refuses the substring `4 KB` anywhere in the rules file.

**Steps:**

1. Write `test/keep-clean-templates.test.mjs` (it holds the eight strings above, verbatim):

```js
/**
 * omelette-fleet :: test/keep-clean-templates.test.mjs
 * Spec 2026-12-04 keep-clean, Design C: the rendered rules and definitions
 * carry the line length, the sweep's housekeeping, what the session removes,
 * and what a coder, a tester and a reviewer leave behind.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderAgentFile, renderRulesFile } from '../core/rules.mjs';

const L1 = "- **A ledger line is at most about 400 characters:** what does not fit goes to a file in `.omelette/reports/`, and the line carries that file's name.";
const L3 = "- **The sweep also keeps `.omelette/` small:** a report in `.omelette/reports/` is removed once older than `hygiene.touchedKeepDays` (14 days) for `touched-*.md` or `hygiene.reportsKeepDays` (60) for any other, unless a ledger still in `.omelette/` or the backlog names it; a `branch: main` ledger past `hygiene.laneMaxKB` with two handoffs or more is cut at its last handoff, the lines above it moved to `.omelette/archive/` — the one rewrite of a curated file, and the sweep's alone.";
const L2 = "- **What the session removes itself.** When a plan closes, the plan's large diffs and patches in `.omelette/reports/` go with its branch (git holds them), and the worktrees of merged branches are removed. At a release, the backlog's done items are struck, or moved to `.omelette/archive/backlog-<date>.md`.";
const C1 = '- Before reporting, remove every scratch file and directory this run made outside your report and the files of your task, and never anything this run did not create.';
const CODER_LAST = "then the report's last line: `left behind: none`, or `left behind:` with each scratch file or directory that stays and why.";
const T1 = "Before each report — the first, and the second pass's — remove every scratch file and directory your run made outside your report and your own test file, the second pass's plain copy of the repository included, and never anything your run did not create. Each report's last line is `left behind: none`, or `left behind:` with each one that stays and why.";
const R1 = "Should a run of yours leave a scratch file or directory anyway — a suite run's output, a temp file — remove it before reporting, and only what your run created.";
const R2 = "then the verdict line, then the report's last line: `left behind: none`, or `left behind:` with what your run left and why.";

/** One Markdown section: its heading line up to the next heading of the same or a higher level. */
function section(md, heading) {
  const from = md.indexOf(`\n${heading}\n`);
  assert.notEqual(from, -1, `${heading} present`);
  const next = /\n#{1,2} /g;
  next.lastIndex = from + 1;
  const m = next.exec(md);
  return md.slice(from, m ? m.index : undefined);
}

for (const merge of ['session', 'pr']) {
  test(`"Ledger and handoff" carries the line length after the ledger rule, then the sweep's housekeeping and what the session removes after the plan-close rule, once each (${merge})`, () => {
    const text = renderRulesFile('1.2.0', { merge });
    const all = text.split('\n');
    const own = section(text, '## Ledger and handoff').split('\n');
    for (const line of [L1, L3, L2]) assert.equal(all.filter((l) => l === line).length, 1, line.slice(0, 60));
    const keep = own.findIndex((l) => l.startsWith('- **Keep a ledger from the first step of a plan**'));
    assert.equal(own[keep + 1], L1);
    const closes = own.findIndex((l) => l.startsWith('- **A plan closes when its branch is merged and deleted.**'));
    assert.deepEqual(own.slice(closes + 1, closes + 3), [L3, L2]);
  });
}

test('the four coders, the tester and the reviewer clear their own scratch and end each report with a `left behind:` line', () => {
  for (const name of ['omelette-coder.md', 'omelette-coder-medium.md', 'omelette-coder-hard.md', 'omelette-coder-xhard.md']) {
    const text = renderAgentFile(name, '1.2.0');
    assert.ok(text.split('\n').includes(C1), `${name}: the scratch rule`);
    assert.ok(text.includes(CODER_LAST), `${name}: the report's last line`);
  }
  assert.ok(renderAgentFile('omelette-tester.md', '1.2.0').split('\n').includes(T1));
  const reviewer = renderAgentFile('omelette-reviewer.md', '1.2.0');
  assert.ok(reviewer.includes(R1), 'the reviewer removes only what its run made');
  assert.ok(reviewer.includes(R2), 'the left-behind line follows the verdict');
});
```

2. Run `npm run test:file -- test/keep-clean-templates.test.mjs`. Expected: all three tests fail (`-1`/`false` where the lines are looked for).

3. `rules/omelette-fleet.md`: insert `L1` as a new line right after line 28 (`- **Keep a ledger from the first step of a plan**, …`); insert `L3` and then `L2` as two new lines right after the `- **A plan closes when its branch is merged and deleted.** …` line (line 37 before the first insert, 38 after it). No other line changes: `DUTIES` and `LINES_1_8_0` in `test/rules-size.test.mjs` pin the neighbours byte for byte.

4. `agents/omelette-coder.md`: insert `C1` as a new line right after line 19 (`- Self-review your diff before reporting: …`). In the `Report:` paragraph replace `anything not done; `none` when none). Then reply with only:` with `anything not done; `none` when none), ` + `CODER_LAST` + ` Then reply with only:`.

5. `agents/omelette-tester.md`: insert `T1` and an empty line right before line 31 (`Report: write the full report …`).

6. `agents/omelette-reviewer.md`: in line 24 replace `delete anything else. Where the operator wired` with `delete anything else. ` + `R1` + ` Where the operator wired`. In line 26 replace `then the verdict line. Then reply with only:` with `R2` + ` Then reply with only:`.

7. `test/rules-size.test.mjs`: after line 77 insert

```js
// keep-clean: 20 900 -> 21 900 — the ledger line's 400 characters, the sweep's housekeeping (reports past their keep, the lane cut, the one rewrite of a curated file) and what the session removes at a plan's close and at a release (+943: 21 773 / 21 741), plus headroom.
```

   and in the test below it change `at most 20 900 characters` to `at most 21 900 characters` and `text.length <= 20900` to `text.length <= 21900`.

8. Run `npm run test:file -- test/keep-clean-templates.test.mjs` (3 pass) and `npm run test:file -- test/rules-size.test.mjs` (pass; the session render measures 21 773, `pr` 21 741). Then `npm test`: pristine — the reviewer's pinned sentences (`test/reviewer.test.mjs:76-85`) and the `then the verdict line` order check (`:189`) still hold; the coder variants render one body (`test/coder-hard.test.mjs:70-71`).

**Tests owed:**

| Test | Pins |
|---|---|
| «"Ledger and handoff" carries …» (both merge policies) | the 400-character rule; the plan-close and release duties; the sweep's housekeeping line; each once, in place |
| «the four coders, the tester and the reviewer …» | scratch removed before reporting, never what the run did not create; `left behind: none` as the report's last line |

No test reads the template source: both go through the renderers (managed-file tests).

**Not its job:** re-rendering this checkout's own `.claude/` copies (the session, after the merge: `node bin/omelette-fleet.mjs rules --agents --hooks`, not committed); ORCHESTRATION's prose (Task 7).

**Commit (the session):**

```bash
git add rules/omelette-fleet.md agents/omelette-coder.md agents/omelette-tester.md agents/omelette-reviewer.md test/rules-size.test.mjs test/keep-clean-templates.test.mjs
git commit -F - <<'EOF'
feat: the rules and the definitions say what a run leaves behind — scratch removed, a left-behind line

A ledger line is at most about 400 characters; a coder, a tester and a
reviewer remove their own scratch and end each report with `left behind:`;
the session removes a closed plan's diffs and merged worktrees, and clears
the backlog's done items at a release. The rules also say what the sweep now
removes and that its lane cut is the one rewrite of a curated file.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011dUnaRni1s6byCQpfrD3Bv
EOF
```

---

## Task 7: docs, CHANGELOG, version

**Writer:** a cheaper model (Sonnet-class docs writer). Docs are maps: each new section gets its row in the doc's opening map table. No tests (operator rule: no tests on documentation). Facts from the code of Tasks 1-6, never from this plan's wording where the two differ.

| File | Must say |
|---|---|
| `docs/CONFIG.md` | Map rows for the new section. **Shape**: the `hygiene` block in the file's outline. **New `### Hygiene settings`** after «Workflow settings»: a table of `hygiene.touchedKeepDays` (14), `hygiene.reportsKeepDays` (60), `hygiene.laneMaxKB` (64) — whole numbers from 0, 0 = never, what each governs; set with `omelette-fleet set hygiene.<key>=<n>`, shown with `show hygiene`; read by the sweep at every run, nothing to re-render; a bad value is a warning and the default. **«The handoff hooks»** table: the sweep run at SessionStart and PreCompact now also prunes `.omelette/reports/` and cuts the lane ledger. **«The touched reports»**: removed after `hygiene.touchedKeepDays` days unless named. **«Ledgers and the decisions register»**: the `ledger sweep` row gains the reports step (where, which files, the two ages, a name held by any ledger left in `.omelette/` or the backlog — any case, inside a longer path — keeps a file; links, directories and hard-linked files left and named; a file dated over a minute after now stops the step; 2 s; every line shape from this plan's Global constraints) and the lane cut (the condition, `archive/<name>-<date>.md`, the date's fallback, the `earlier lines:` line, never over a file, `--dry-run`); a stopped ledger step stops both. The doctor table: the `.omelette` row, the two warnings, counted after doctor's sweep. |
| `docs/ORCHESTRATION.md` | **«Ledger and handoff»**: a ledger line is at most about 400 characters, detail in a file under `.omelette/reports/` named on the line; when a plan closes the session removes its large diffs and patches there and the worktrees of merged branches; at a release the backlog's done items are struck or moved to `.omelette/archive/backlog-<date>.md`; the sweep removes old reports and cuts the lane ledger (what a reader meets: `earlier lines: archive/<file>`). **«Guard v2: the rules»**, curated-files bullet: the sweep's lane cut is the one rewrite, the guard's rule for sessions and roles is unchanged. Where the coder's, tester's and reviewer's reports are described: scratch removed before reporting, never what the run did not create, the report's last line `left behind: none` or what stays and why. |
| `docs/SECURITY.md` | **«What the fleet writes down locally»**, the `.omelette/` inventory line: the sweep now removes files in `.omelette/reports/`, writes `.omelette/archive/<ledger>-<date>.md` and rewrites a standing ledger. **«The guard hook»**, the sweep paragraph: what the sweep may delete and how it is contained — regular single-link files directly in `.omelette/reports/` only; lstat before and a dev/ino recheck of the directory and the file right before each unlink; a symlinked `.omelette` or `reports/` refused; never through a link; a hard-linked file left; the fleet home skipped; a future-dated file stops it; names escaped when printed; the cut's archive opened `O_EXCL | O_NOFOLLOW`, the rewrite through tmp + rename, only a ledger whose name is a plan name. What someone who can create files in `.omelette/reports/` gains: the sweep removes there only what that person could remove anyway and never follows a name out of the directory — state Mistral's answer to the spec's question once the review has run, not before. Containment, not a boundary, as the doc says of the guard. |
| `CHANGELOG.md` | `## <version> — <date>` at the top. Lead paragraph and a map line to CONFIG «Hygiene settings» and «Ledgers and the decisions register». Bullets: the reports step (ages, keys, 0, named, left, future, deadline, the line); the lane cut (condition, archive, `earlier lines:`, never over a file, the curated-files exception); `show`/`set hygiene`; doctor's `.omelette` row and warnings; the rules and definitions (400 characters, `left behind:`, plan close, release). **Upgrading:** nothing to re-render for the sweep (the guard imports `core/ledger.mjs` from the package); `rules --agents` and `rules` re-render for the new template lines; the first sweep after the upgrade removes every report past its keep and cuts a lane ledger over 64 KB — run `omelette-fleet ledger sweep --dry-run` first to see the lines; `set hygiene.reportsKeepDays=0` (and `touchedKeepDays=0`, `laneMaxKB=0`) before the first session start keeps everything. |
| `package.json` | `version`: the number the session names at release time (Open question 13). |
| `README.md` | Only if its docs map names CONFIG's sections: add «Hygiene settings». |

**Not its job:** any code or test; DECISIONS (the sweep writes it); MEASUREMENTS (the release gate).

**Commit (the session):** `docs: CONFIG, ORCHESTRATION, SECURITY and CHANGELOG follow the sweep's housekeeping` (body: the maps gain the hygiene block, the reports step, the lane cut and doctor's row; the version for the release), then a separate `release: <version> — the version and its CHANGELOG` if the session splits the bump, with the same two trailers as above.

---

## After the tasks

1. Push the branch; CI green on every job before the merge.
2. Reviews, first pass clean-context: Codex `codex_code_review` (absolute `cwd`), Grok `grok_code_review`, `omelette-reviewer` on `<BASE>..HEAD`, and `mistral_security_review` on a clean copy, asked the spec's question: what an attacker who controls a file name in `.omelette/reports` gains. One fix dispatch for all findings.
3. **Before the merge, the operator's word.** The main checkout is the live install: its guard imports `core/ledger.mjs` from it, so the first session start after the merge removes every report there past its keep (about 110 files by the spec's count) and cuts its 91 KB lane ledger. Run `node bin/omelette-fleet.mjs ledger sweep --dry-run` in the main checkout on the merged tree only after that word, show the operator its lines, and do not run `doctor` there before it — doctor sweeps.
4. Merge, tag, `gh release create`, MEASUREMENTS rows; then `node bin/omelette-fleet.mjs rules --agents --hooks` in the main checkout (not committed) so this checkout's own definitions carry Task 6's lines.

## Self-review

**Spec coverage — every Global constraint to its test:**

| Constraint | Test |
|---|---|
| 14 days, `hygiene.touchedKeepDays`; 60 days, `hygiene.reportsKeepDays` | Task 1 «… by default»; Task 3 «a touched record past 14 days …», «0 is never; the keys come from the fleet config …» |
| 0 = never (both keeps, `laneMaxKB`) | Task 1 «0 is a value …»; Task 3 «0 is never …»; Task 4 «… a limit of 0 …» |
| `.omelette/reports/` only; siblings untouched | Task 3 «a touched record past 14 days …» (`evals/`, `spike/`, the root, `docs/`) |
| regular files only; link, directory, hard link left and named | Task 3 «a link, a directory and a hard-linked file …» |
| age = mtime against `now` | Task 3, every test (`now` injected, mtimes set) |
| named in an open ledger or the backlog stays | Task 3 «a report an open ledger or the backlog names …» |
| one line per sweep, its shape | Task 3 «a touched record …», «a report … names …», «a link …», «--dry-run …», «past the 2 s deadline …» |
| `--dry-run` same line, removes nothing | Task 3 «--dry-run …»; Task 4 «an archive name that exists …; --dry-run …» |
| one 2 s deadline, says how many are left | Task 3 «past the 2 s deadline …» |
| future-dated file kept, nothing deleted on a jumped clock | Task 3 «a file dated after now …» |
| nothing through a symlink, nor from a `.omelette` link | Task 3 «a symlinked reports directory, or a symlinked .omelette …»; Task 4 «an archive that is a symlink …» |
| lane: standing only, > `laneMaxKB`, ≥ 2 handoffs, default 64 | Task 4 «a lane ledger over 64 KB …», «one handoff, at or under the limit …», «an open plan's ledger …»; Task 1 default |
| archive `<name>-<date of that handoff>.md` | Task 4 «a lane ledger …»; the fallback in «a heading without a date …» |
| header + `earlier lines: archive/<file>` + the last handoff | Task 4 «a lane ledger …», «… CRLF …» |
| the cut keeps every line | Task 4 «a lane ledger …» (archive + tail = original), «… CRLF …», «not valid UTF-8 …» |
| never over an existing file | Task 4 «an archive name that exists …» |
| one handoff left alone | Task 4 «one handoff …» |
| the hook's print after a cut shows the last handoff | Task 4 «after the guard's own sweep cuts …» |
| C: four rules (+ the housekeeping line) | Task 6, both tests |
| D: the row, the lane warning, the 50 MB warning | Task 5, both tests |
| the guard's rule for sessions and roles unchanged | no edit to `hooks/omelette-guard.mjs`; the existing `test/hooks-curated.test.mjs` stays green |

**Not covered by a test, said so:** «written whole and verified before the original is rewritten» (the read-back and the second read are code, Review focus 5 and 7); the concurrent sweep (7); a `reports/` swapped mid-sweep (8); bytes appended during the cut (9); U+2028 line ends (10); NFD names (11); an escaped control character in a report name (12); `+N more` past five left names; doctor's `+` past the walk's 2 s.

**Placeholder scan:** none. `<BASE>`, `<version>` and `<date>` in «After the tasks» and Task 7 are values the session fills at that moment (the branch's base commit, the release number of Open question 13, the release day), not left design.

**Names across tasks:** `hygieneSettings`, `HYGIENE_SCHEMA` (Tasks 1, 2, 3, 5); `sizeLabel`, `isPastKeep`, `REPORTS_DEADLINE_MS` (Tasks 3, 5); `remaining`, `lines`, `reports` inside `sweepLedgers` (Task 3, extended by Task 4); `cutLane`, `handoffOffsets`, `laneArchiveName` (Task 4); `omeletteStats`, `OMELETTE_WARN_BYTES`, `omeletteReport` (Task 5) — each spelled the same in its producer and its consumers.

**Between the tasks the suite is green:** Task 1 adds exports only; Task 2 a CLI block; Task 3's line appears only when `reports/` holds something past its keep, which no existing test builds; Task 4 cuts only a standing ledger over 64 KB with two handoffs, which no existing test builds; Task 5's row sits above `ledgers`; Task 6 raises the one size cap it crosses.
