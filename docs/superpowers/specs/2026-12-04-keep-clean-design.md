# `.omelette/` does not pile up

Status: **approved by the operator, 2026-12-04** — «Супер. Погнали», the session's three calls left as they are. His word that opened it, the same day: «сделаем обнову, чтобы агенты чистили старые файлы, не то мусорка получается». Under the feature freeze of the same day this is cleanup with a rule behind it, not a new tool. Proposed as a release of its own after 1.14.2.

| Section | Answers |
|---|---|
| [Why](#why) | What has piled up, measured, and what already has a limit |
| [Goals](#goals-and-what-stays-out) | What the change must do, what it never touches, what would make it a failure |
| [Design](#design) | A: the sweep gains retention · B: the lane ledger is cut · C: the rules for agents and the session · D: doctor's line |
| [The one-time cleanup](#the-one-time-cleanup) | What the session removes by hand, on the operator's word, per row |
| [Tests and acceptance](#tests-and-acceptance) | What is pinned |
| [Left to the builder](#left-to-the-builder) | The session's calls the operator may overturn |

## Why

Measured by the session in this project, 2026-12-04:

| What | Now | A limit today |
|---|---|---|
| `.omelette/reports/` | 444 files, 9.6 MB, from 2026-09-06; 141 of them the guard's `touched-*` records, the largest a release diff of 833 KB | none |
| `.omelette/ledger-lane.md` (`branch: main`, never closes) | 91 KB, 16 handoff blocks, 8 compaction stamps | none; read from its last 1 MiB |
| A ledger line («one line per event») | up to 2 084 characters; closed plans' ledgers weigh 120–206 KB at about 250 lines | none |
| `.omelette/backlog.md` | 131 KB at 271 lines, lines up to 4 329 characters | none |
| `.omelette/evals/` | 94 MB, 10 007 files (90 MB is `third-party/`) | none |
| Old files at the top of `.omelette/` | `backlog-1.0.md`, `map-1.2.0.md`, `map-1.3.0.md`, `security-audit-2026-10-20.md`, `spike/` (October), `briefs/` (47), `spike-neon-tester/` | none |
| Closed ledgers | 39 in `archive/`, 1.8 MB | moved there by `ledger sweep` at every session start |
| Unit answers (`~/.omelette/results`) | 3 MB | 50 answers and 50 MB per unit |
| Test scratch in the OS temp directory | five directories a run | `pretest` sweep |

Nothing removes a report, cuts the lane ledger or bounds a line, and no rule tells an agent to.

## Goals and what stays out

- **Goal.** A report nobody points at any more goes away without anyone remembering to remove it — at the moment the project already sweeps: the session start.
- **Goal.** The lane ledger stays small enough to read whole; what is cut off stays in the archive.
- **Goal.** The rules say how long a ledger line is, where the detail goes, and what a coder, a tester and a reviewer leave behind.
- **Goal.** `doctor` shows what `.omelette/` weighs, so growth is seen before it is a problem.
- **Stays out.** `evals/`, `spike*/`, `briefs/`, `tools/`, `mutants/`, the backlog, the register, the archive's ledgers: the sweep never deletes there (the one-time cleanup below is by hand). Anything outside `.omelette/` — the repository's `docs/superpowers/` (35 specs, 46 plans, 3.4 MB) is the operator's call on a public repo, not a sweep's. Claude Code's own scratch under the OS temp directory.
- **A failure even if it works.** A file an open ledger names by its name is deleted. Anything is removed through a symlink, from a `.omelette` that is a link, or outside `.omelette/reports`. The cut loses a line of the lane ledger. A sweep that deletes on a machine whose clock jumped (a file dated in the future, a `now` before the newest file).

## Design

### A. The sweep gains retention

`omelette-fleet ledger sweep` — the command the guard already runs at every session start, with its `--dry-run` — after the ledgers, in `.omelette/reports/` only, regular files only (`lstat`; a link, a directory or a file with more than one hard link is left and named):

| A file | Removed when older than | Config key (0 = never) |
|---|---|---|
| `touched-*.md` (the guard's record of what a sub-agent wrote) | 14 days | `hygiene.touchedKeepDays` |
| any other | 60 days | `hygiene.reportsKeepDays` |

Age is the modification time against the sweep's `now`. A file whose name appears in an **open** ledger or in the backlog stays whatever its age. One line per sweep, not per file: `reports: removed <n> (<size>), kept <m> named by an open ledger`; `--dry-run` prints the same line and removes nothing. The whole step has one deadline of 2 s: past it the sweep stops and says how many are left.

### B. The lane ledger is cut

When a `branch: main` (`master`, `trunk`) ledger weighs more than `hygiene.laneMaxKB` (default 64, 0 = never) and holds at least two handoff blocks, the sweep moves everything above its last `## Handoff` heading into `.omelette/archive/<name>-<date of that handoff>.md` — written whole and verified before the original is rewritten as header + one line `earlier lines: archive/<file>` + the last handoff and what follows it. Never over an existing file. This is the sanctioned exception to «curated files are appended to, never rewritten»; the guard's rule for sessions and roles is unchanged.

### C. The rules for agents and the session (the managed templates)

- Ledger: a line is at most about 400 characters; what does not fit goes to a file in `.omelette/reports/` and the line carries its name.
- Coder, tester, reviewer: before reporting, remove every scratch file and directory the run made outside its report and the files of its task; the report's last line says `left behind: none` or names what stays and why. A run never deletes what it did not create.
- The session, when a plan closes: the plan's large diffs and patches in `.omelette/reports/` are removed with the branch (they are in git); worktrees of merged branches are removed.
- The session, at a release: the backlog's done items are struck or moved to `.omelette/archive/backlog-<date>.md`.

### D. Doctor's line

`doctor` prints for the project it runs in: `.omelette: <files> files, <size> · reports <n> (<k> past their keep) · lane ledger <KB>` — and a warning when the lane ledger is over its limit or the directory over 50 MB.

## The one-time cleanup

By the session, by hand, after the release — each row only on the operator's word:

| What | Proposed |
|---|---|
| `.omelette/reports/` older than 60 days (about 110 files) | removed by the first sweep |
| `backlog-1.0.md`, `map-1.2.0.md`, `map-1.3.0.md`, `security-audit-2026-10-20.md` | moved to `archive/` |
| `spike/`, `spike-neon-tester/`, `briefs/` | moved to `archive/` (3.8 MB) |
| `evals/third-party/` (90 MB, the eval tasks' snapshots) | removed if `scripts/eval-run.mjs` can fetch them again — to be checked first; otherwise kept |
| `.omelette/backlog.md` | rewritten into a one-screen queue after wave 0's audit, the old file to `archive/` |
| the session's memory file of the project (68 KB) | cut to the facts that still change behaviour |

## Tests and acceptance

Pinned by tests: the two ages and their keys, 0 as never; a file named in an open ledger or the backlog survives; a link, a directory and a hard-linked file are left and named; nothing outside `.omelette/reports` is touched (a sibling directory with old files stays whole); `--dry-run` writes nothing; a file dated in the future is kept; the cut keeps every line (archive + rewritten ledger hold the original's lines in order), refuses an existing archive name, and leaves a ledger with one handoff alone; the hook's print after a cut still shows the last handoff; the rendered templates carry the new lines. `npm test` pristine, CI green on the branch before the merge. Reviews as for a release; Mistral's review is asked what an attacker who controls a file name in `.omelette/reports` gains.

## Left to the builder

The session's calls, the operator's to overturn:

1. **Delete, not archive, for reports.** They are local scratch (gitignored); what matters from them is in the ledgers and in git. Cost if wrong: a report wanted after two months is gone.
2. **Age and names decide, not the plan a report belonged to.** Report names are free-form; mapping them to plans would guess. Cost if wrong: a closed plan's reports live up to 60 days longer than needed.
3. **The sweep stays where it is — the session start.** No new hook, no new command. Cost if wrong: a project nobody opens is never swept, which harms nothing.
