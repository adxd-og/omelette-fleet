# Measurements

What has actually been measured on this project, how each number was taken, and what has not been measured yet. Nothing here is an estimate unless it says so.

**Process cost** — planning, a task lead, coder effort, sub-agents and their context:

| Question | Where |
|---|---|
| What did planning cost before 1.1.0 — the number the scout map is aimed at? | [Planning cost before the scout map](#planning-cost-before-the-scout-map) |
| What does planning cost with the scout map, and did a fork do better? | [Planning cost with the scout map](#planning-cost-with-the-scout-map) |
| What does a task lead cost against the session running the coder and tester itself? | [A task lead between the session and the coder](#a-task-lead-between-the-session-and-the-coder) |
| Does a coder's effort level change what it builds? | [Coder effort: medium, high, xhigh on one task](#coder-effort-medium-high-xhigh-on-one-task) |
| Does medium hold against xhigh when the coder has to judge, not follow? | [The matched repeat: medium and xhigh on a judgement-heavy task](#the-matched-repeat-medium-and-xhigh-on-a-judgement-heavy-task) |
| At which effort should the coder start? | [The ladder: medium, high and xhigh on six tasks](#the-ladder-medium-high-and-xhigh-on-six-tasks-2026-12-22) |
| Which effort should a Fable coder run at, and what does a step above the Opus coder cost? | [The hard coders: Fable 5.2 by effort on a public index](#the-hard-coders-fable-52-by-effort-on-a-public-index) |
| Which effort should the tester run at, and does a second pass or an advisor buy more depth? | [The tester's effort, a second pass and an advisor](#the-testers-effort-a-second-pass-and-an-advisor) |
| What did one release cost agent by agent, and what did each tester and each review find? | [One release, agent by agent: 1.14.7](#one-release-agent-by-agent-1147) |
| What did the session itself spend on a release, beside its sub-agents? | [The session's row: 1.15.0](#the-sessions-row-1150), and one section each to 1.18.0 |
| Where do sub-agent tokens go, by role? | [Sub-agents by role](#sub-agents-by-role) |
| What fills a sub-agent's context — reading, its own output, the harness? | [Where a sub-agent's context goes](#where-a-sub-agents-context-goes) |
| Who runs past 200 k tokens, and doing what? | [Past 200 k](#past-200-k) |
| When does a sub-agent's prompt cache go cold, what did that cost, and why the hour-long cache was not switched on? | [Cold cache restarts in sub-agent transcripts](#cold-cache-restarts-in-sub-agent-transcripts) |

**Review value** — `check`, review yield, the security audit:

| Question | Where |
|---|---|
| What did the 1.1.0 review rounds change that a clock can see? | [`check` before and after its reviews](#check-before-and-after-its-reviews) |
| What are a release's reviews worth, release by release? | [Review yield per release](#review-yield-per-release) |
| Does a security brief find what a plain review and a plugin miss? | [Security audit: plain, brief and plugin over one revision](#security-audit-plain-brief-and-plugin-over-one-revision) |
| What did the clean-up gate take out of the test suite, and did the suite lose a catch? | [The test suite before and after the clean-up gate](#the-test-suite-before-and-after-the-clean-up-gate) |

**Resident context** — the contract, the rules file, the rent:

| Question | Where |
|---|---|
| What does the short fleet contract save in every session? | [The fleet contract, full and short](#the-fleet-contract-full-and-short) |
| How big is the rules file every session loads, before and after 1.2.0? | [The rules file, before and after](#the-rules-file-before-and-after) |
| What did the session carry per request in 1.3.0, and did the rules file cause it? | [Rent and the rules file, 1.2.0 to 1.3.0](#rent-and-the-rules-file-120-to-130) |

**Runtime behaviour** — the hooks, Codex web mode, unit processes, `initialize`, the fleet pane, vendor CLI versions:

| Question | Where |
|---|---|
| Did the guard's context estimate (removed in 1.5.0) match the engine's? | [The guard's estimate against the engine](#the-guards-estimate-against-the-engine) |
| What did the handoff hooks do across every compaction the project has had? | [The handoff hooks over five compactions](#the-handoff-hooks-over-five-compactions) |
| What did the print after a compaction carry before and after the ledger lifecycle (1.7.3)? | [The compaction print before and after the ledger lifecycle](#the-compaction-print-before-and-after-the-ledger-lifecycle) |
| Which web mode does a Codex research run get when none is set? | [The Codex web default mode](#the-codex-web-default-mode) |
| What outlives a killed unit server, per vendor CLI? | [Unit processes after the server is gone](#unit-processes-after-the-server-is-gone) |
| Which MCP protocol version does Claude Code ask for, and which does the server claim? | [What Claude Code sends at `initialize`](#what-claude-code-sends-at-initialize) |
| What does the fleet pane add to each tool call? | [The fleet pane's cost per tool call](#the-fleet-panes-cost-per-tool-call) |
| What does the mod's guard delivery (1.8.0) add to each tool call? | [The mod's guard per tool call](#the-mods-guard-per-tool-call) |
| Which vendor CLI versions was each release live-gated on? | [Vendor CLI versions per release](#vendor-cli-versions-per-release) |

**Unit quality** — the evals:

| Question | Where |
|---|---|
| How do the fleet's units score on our own research and review tasks? | [The fleet's units on our own tasks](#the-fleets-units-on-our-own-tasks) |
| Is Gemini 4 Neon better than Hydrogen at research, a reviewer beside the native one, or a patch writer — and what did the spec's three rules say? | [Round two: Gemini 4 Neon](#round-two-gemini-4-neon-2026-11-20) |
| Does Gemini 4 Carbon (High) earn the review seat Neon did not, what does it cost the Gemini pool, and what did the rule say? | [Round three: Gemini 4 Carbon (High)](#round-three-gemini-4-carbon-high-2026-11-26) |
| Does Gemini Helium hold the research default it took from Hydrogen, at which level do the deep-research stages run, and is it a reviewer? | [Round four: Gemini Helium](#round-four-gemini-helium-2026-12-19) |
| Does Opus 5.6 review better than 5.5, and at which effort? | [Round five: Opus 5.6 against 5.5](#round-five-opus-56-against-55-by-effort-2026-12-22) |
| What did the spike behind `gemini_test` measure about agy's own sandbox and a kernel profile around agy, and what were the later probes? | [`gemini_test`: the spike and the boundary (2026-11-23/25)](#gemini_test-the-spike-and-the-boundary-2026-11-2325) |
| How did Mistral Large 4 score on the 2026-10-20 security audit, read-only and with a sandboxed shell, and what did the first live repro runs cost, and how did Mistral 5 Flash and Nano do on it and on the review suite? | [Mistral: the security-audit replay (2026-11-06)](#mistral-the-security-audit-replay-2026-11-06) |
| What does a Mistral review refuse on Vibe 3.2.1, and how was it measured? | [Mistral review containment on Vibe 3.2.1 (2026-12-04)](#mistral-review-containment-on-vibe-321-2026-12-04) |

**About these numbers:**

| Question | Where |
|---|---|
| How do I repeat these on my own sessions? | [How the numbers are taken](#how-the-numbers-are-taken) |
| Which claims has nobody measured? | [Not measured yet](#not-measured-yet) |

## Planning cost before the scout map

All five releases' planners ran on the `opus` alias, which resolved to `claude-opus-5` on the Claude Code of the time; the table predates the rule that every row names its model.

Until 1.1.0 every package of a release got its own planner, and every planner read the modules it needed from scratch. These are the planners of five releases, as reported by the harness when each finished (what the number means: [below](#how-the-numbers-are-taken)).

| Release | Planners | Tokens, each | Tokens, total |
|---|---:|---|---:|
| 0.3.3 | 5 | 284 997 · 260 588 · 264 294 · 224 462 · 221 964 | 1 256 305 |
| 0.3.4 | 3 | 376 924 · 236 573 · 256 314 | 869 811 |
| 0.3.5 | 3 | 243 803 · 233 836 · 280 078 | 757 717 |
| 0.3.6 | 1 | 439 485 | 439 485 |
| 0.3.7 | 4 | 343 286 · 221 426 · 310 616 · 365 127 | 1 240 455 |
| **All** | **16** | mean 285 236 | **4 563 773** |

Planning is the second largest sub-agent cost of the project ([by role](#sub-agents-by-role)), and in 0.3.3 and 0.3.7 four or five planners each loaded much of the same `core/`. That repetition is what [the scout map](ORCHESTRATION.md#the-scout-map-when-a-fresh-planner-needs-one) is aimed at.

**After:** 1.2.0 was the first release planned from a scout map — the rows are under [Planning cost with the scout map](#planning-cost-with-the-scout-map), taken the same way.

## `check` before and after its reviews

`omelette-fleet check` went through three release reviews and three fix rounds inside 1.1.0. Two of the findings can be put on a clock; both rows below were taken on one machine (Apple M1 Pro, Node 20.19.5), with the module as it stood before the fixes (commit `b76e8af`) and as released (`v1.1.0`), on identical fixtures.

| What | Before | After | Note |
|---|---:|---:|---|
| Worst case a reviewer built: 2000 pointers whose fragment is nowhere, into one 2 MiB source-like file | 27 597 ms | 169 ms | The first version normalised every line of the target once per pointer; the released one holds one normalised representation per target and searches it with `indexOf`. |
| Peak resident memory, 16 newline-heavy 2 MiB targets | 221 MiB | 213 MiB | **Not improved.** The peak is the transient split of one target into a million lines, not the cache. What changed is that the cache budget now charges what it really keeps. A lower peak would need the representation built without the split; nobody has done that. |
| `.git/index` rewritten by a run on a stamped map with a stat-dirty file | yes | no | A read-only command was writing. Found by a reviewer from git's source, reproduced by hashing the index before and after, closed by `-c diff.autoRefreshIndex=false`. The price: a touched-but-unchanged file reads `stale`. |
| A pointer whose fragment is one character | `ok` | `weak` (fails) | Evidence that proves nothing no longer passes; neither does one true pointer repeated to reach `--require`. |

## Review yield per release

Every release closes its ledger with one line: findings found, accepted, rejected. It is the cheap measure of what the reviews were worth, kept since 0.3.6 and reconstructed for the two releases before it. Rows 1.10.0 to 1.15.0 are copied from each release's ledger line (found / accepted / rejected as the line states them, the "what mattered" shortened from it); the 1.13.0 line counts the release stage only. The chart below was drawn when the table ended at 1.8.0 and has not been regenerated.

| Release | Found | Accepted | Rejected / partial | What mattered |
|---|---:|---:|---:|---|
| 0.3.4 | 33 | 32 | 1 | A FIFO hanging every tool call; the Stop gate imprisoning a session with a read-only `.omelette`; a quoted `--exec` passing the rebase classifier |
| 0.3.5 | 25 | 23 | 2 | (counts from the backlog note; that release's ledger predates the yield line) |
| 0.3.6 | 27 | 25 | 2 | A bin override resolved inside the caller's `cwd`; an image tool losing a saved file |
| 0.3.7 | 31 | 28 | 3 | A FIFO at the rules path hanging every server start; a compaction summary able to forge a handoff heading |
| 1.0.0 | 10 | 8 | 1 / 1 | Three diagram labels that contradicted the code; three blind spots in the docs test itself |
| 1.1.0 | 37 | 29 | 6 / 2 | `check` writing git's index; a one-character fragment passing; staleness blind to the working tree; an unusable `commit:` value switching staleness off in silence |
| 1.2.0 | 24 | 17 | 7 | the measuring script printing this checkout's absolute path through an uncaught throw; the release's rules-size claim being P1's figure, not the shipped file's |
| 1.3.0 | 34 | 30 | 4 | the guard's invocation cut handing `-b new` to a nested `$(git tag -l)` (a missed write, found by the shipped reviewer and by Codex); `xargs git tag < file`; PATH still reaching an env-shebang vendor; a false "three runs" line in SECURITY; three re-review rounds found process substitutions dropped unread, `reset --hard` passing for every role, and `>>(…)` under zsh |
| 1.4.0 | 53 | 49 | 4 | Codex's `tools.web_search=false` a no-op on 0.156.1, so `webSearch:false` never disabled Codex web; grok's `--tools ''` meaning the full default toolset; the CLI attaching any `@path` file before the model runs; a threat model claiming a perimeter Codex did not have; a project's settings env values reaching `doctor`'s stdout raw |
| 1.5.0 | 21 | 15 | 6 | `doctor` misreading a not-yet-re-rendered 1.4.0 guard as "stamp and print off"; the grok list pinned only by count, so a swapped OIDC selector would pass; `~/.codex/hooks.json` still described as shut out in three places |
| 1.6.0 | 43 | 38 | 1 rejected + 4 duplicates | a SIGTERM during a call leaving an unpaired `start` and no trace of the call; deep research's cancellation returns carrying the flag without a marker; a `tools/list` reply landing after the timeout still starting a paid run; the Grok 4.7 AA-Omniscience figures existing where the text said they did not |
| 1.6.1 | 22 | 18 | 3 rejected + 1 backlog | the feed's model for a default codex call (the only code defect the release reviews found); rebase's recovery exception granted to commit, merge and stash in the session's own guard table; `--since` refusing the offset form `git log` prints; the fresh-tester fallback the template did not honour |
| 1.6.2 | 15 | 13 | 2 | the tester's "omit `model` does not escape a configured Claude default", proven with a real call; `gemini_image` spending a configured default; the reviewer's agy-own-default risk |
| 1.7.0 | 31 | 25 | 6 (1 rejected + 5 accepted as is) | CI red on Node 22 since a commit, its tests never run there; a zero-width flood making the status line unbounded; a close that waited across a reopen stopping the new chain; a never-stopping agent named in the status line forever |
| 1.7.1 | 20 | 18 | 2 (not changed) | the lane's ghost rule failing destructive (reverted); the `/omelette-test` skill contradicting the release's own tester rule; a finished teammate re-added as waiting for good |
| 1.7.2 | 33 | 29 | 4 | the hard link at the log; FIFO reads at server start; `CODEX_ACCESS_TOKEN` across units; the crafted image path; the symlinked config failing open (found only because round 2 introduced it) |
| 1.7.3 | 53 | 39 | 14 | a register redirect matched by string (a symlinked directory reached it); an import that never settles exiting the guard with 13; a `register:` line naming `.env`; the harvester dropping a pointer written before the marker; the print's three budgets summing past 12 KB |
| 1.8.0 | 23 | 17 | 6 | the handoff block handed to every sub-agent through `prompt.context` (moved to a `SessionStart` entry); the heredoc-boundary class — five shapes hiding a line both shells run; the compaction print carrying no handoff in this very repository (the register and the backlog spent the 12 KB first); a cd chain resolved in quadratic time; the `#`-after-`)` comment rule overreaching on an array assignment |
| 1.9.0 | 134 | 107 | 27 | the cross-run `out/git` channel through the probe profile's blanket write allow; the clone running the operator's global git config, hooks and LFS smudge unsandboxed; Vibe's `read_file` following a symlink out of the workdir (repro gets `bash` only); the temp root renamed by a survivor (the blanket allow dropped); a command's argv/env reach through sysctl and sysmond; the guard's substitution, expansion, brace, glob, heredoc-to-shell and `xargs git` classes — the first found by the unit itself on its first live repro run |
| 1.10.0 | 23 | 22 | 1 | a 1.9.0 guard letting both new roles commit unless the upgrade line re-renders `--hooks`; the rules never saying one fix round per Fable rung, and after the fix naming no route for a new finding; four coder definitions rendering one description |
| 1.10.1 | 31 | 21 | 10 | `git checkout src/.env` and its kin losing work and passing; `git config -tbool user.name true` writing and passing; a heredoc under `function f while` that bash 4 and later would feed to a shell |
| 1.10.2 | 19 | 15 | 4 | the missing test for read-only research with a cwd; the unconditional "Default on every spawn" the measurements did not carry; the three rejected as wrong were each closed by a run against agy, not by argument |
| 1.11.0 | 42 | 33 | 9 (rejected or deferred) | the stages claim that held only with no `gemini.model` configured; the catalog telling callers off multimodal reads with no other route; the live gate's own find, outside every review: no Gemini model run on agy 1.5.8 had a URL reader, which also unseated a sentence 1.10.2 had shipped |
| 1.12.0 | 28 | 11 | 17 | the CHANGELOG's upgrade path saying a retired `gemini.model` sends every call to agy's default and dropping the Argon-window warning; a reroute of refused image reads to Neon the card does not support; evals/README's commands on Argon arms the catalog now refuses — every one a nit |
| 1.13.0 | 46 | 33 | 13 | the test command reading other programs' temp files and mounted volumes with its output going to a model with the network (the derived profile); what a run leaves that git ignores being in no line of the answer; the link check, which took four passes and the operator's ruling to close. The ledger line tallies the release stage only, not the tasks' own rounds |
| 1.14.0 | 16 | 7 | 9 | Carbon (Medium) served as a step past Neon (High) while AA has it under it; «CritPt v2 only» written by the session's own fix with four rows unread; «never a deep-research stage» read as a refusal |
| 1.14.1 | 23 | 17 | 6 | a custom `TMPDIR` leaving the per-user temp area readable; a node prefix that is, holds or shares a denied place un-denying it, closed by narrowing NODE after two list-based refusals failed; an old server against the new profile |
| 1.14.2 | 36 | 20 | 16 | `accept-edits` pre-approving edits, so the review now runs under `ask`; a broken skill file in the reviewed tree refusing every call; the docs stating as measured what rested on a model's answer; and one nobody's review found: the default call was dead on Vibe 3.2.1 |
| 1.14.3 | 38 | 26 | 12 | the cut's fresh mtime putting the lane's old handoff in place of an open plan's at the session start that cut; the sweep reading ledgers for names without a total bound; a broken fleet config deleting on the defaults what the operator had set to never |
| 1.14.4 | 23 | 12 | 11 | Mistral's plain-line arguments evaluated by the shell (the one code fix; the Opus review had passed it); «Vibe's environment» said of the server's; the pip sentence the session's own brief got wrong. Codex's review not run: refused for the account |
| 1.14.5 | 58 | 13 | 45 | Mistral's time with seconds read as a date fresh all day (the one code fix); the Opus review's limit of C under a whole-window auto-compact setting; «three requests at most» being per hold. Codex not run (unpaid); Neon in its place by the operator's word |
| 1.14.6 | 27 | 12 | 15 | the session's own `b0c9b80` keeping a home PATH entry that resolves into a denied place; the newer-handoff line naming an older handoff for a lane cut and for headings with seconds; pre-existing and filed: git config from the server's environment running a filter in the unsandboxed diff |
| 1.14.7 | 30 | 11 | 19 (wrong 2 / intentional 9 / didn't matter 4; 5 more to the backlog or needs-check) | the suite's own doctor rows leaving live orphans; a draining server listed with nothing saying «do not kill»; the wait-end kill on a group id that may be reused; the re-review catching the fix round's «up to timeoutS» |
| 1.15.0 | 19 | 7 | 12 (wrong 2 / intentional 2 / didn't matter 1; 7 more to the backlog) | the units-off line and the policy notes sending a global install to write a project rules file; the `/omelette-test` skill never asking for the second pass; the re-review's missing test tying the skill's line to the tester's trigger. Release stage only: the Opus review and re-review, Grok and two narrow Mistral runs — Gemini's quota was empty, so no Neon read; the docs-drift agent's 18 findings are not in the count |
| 1.15.1 | 25 | 15 | 10 (wrong 2 / duplicate 1; 7 more to the backlog) | a group id signalled a second time after its kill; the image directory's check-then-recursive removal deleting a file written in between; a sweep pass spawning after the server's shutdown. Release stage only: the Opus review and re-review, two narrow Neon reads and one Mistral run (both of Mistral's own findings failed their probes); Codex is switched off, so no seat; the docs-drift agent's 5 findings are not in the count |
| 1.16.0 | 70 | 28 | 42 (wrong 1 / intentional 4; 37 to the backlog or the open table) | `echo .omelette \| xargs stdbuf -o0 rm -rf` passing for everyone (the Opus review); a repository's `core.fsmonitor` run by the guard's own git at `PreCompact` (Mistral, confirmed by probe); three regressions of the branch found by Neon's two reads (a `cd` in a subshell closed on a redirect word, `pushd -n`, a quadratic `find -path`); the re-reviews catching one regression in each of the first two fix rounds; `find . -delete -name x` from the automated review of the push. Release stage only: the Opus review, two Neon reads, one Mistral run, four tester re-reviews, the push's automated review; Codex is switched off, so no final audit; the docs-drift agent's 9 findings are not in the count |
| 1.17.0 | 223 | 110 | 113 (wrong 20 / intentional 22; 71 to the backlog or the open table) | five refusals loosened by the release's own fix dispatch, found by the re-review's reading and Neon after a tester's differential reported none (a 200 000-word list that threw and let the command through, `git -c a.b=x\) commit`, a glued `-f<file>` after an unlisted option); two cost regressions past 30 s in front of a write; four fix rounds, each closing its findings with a narrower neighbour beside them. Counted by finding group from the ledger: testers, re-tests, reviewers, Neon, Mistral, the automated commit reviews, the docs-drift pass |

Across the 37 releases of the table, 1 446 findings and 973 accepted (473 rejected, not changed, duplicate or filed): the rows 0.3.4 to 1.9.0 give 669 and 560, the rows 1.10.0 to 1.17.0 give 777 and 413. Over the first 19 rows the reviewers are rarely wrong, and the rejected ones are mostly stricter readings of a brief than of the spec; from 1.10.0 the ledger lines split the rejected into wrong, intentional and didn't matter, as the 1.14.7 row shows. A docs-only release (1.0.0) still produced eight real defects.

The chart shows the first eighteen rows, 0.3.4 to 1.8.0 (453 of 535 accepted); 1.9.0 and the rows after it are not drawn.

<img src="assets/charts/review-yield.svg" alt="Stacked bars of review findings per release from 0.3.4 to 1.8.0 only (the table above has rows to 1.14.7), accepted under rejected, not changed or duplicate: 453 of 535 findings accepted across those eighteen releases." width="880">

## The test suite before and after the clean-up gate

The clean-up gate (spec `git show b9d9b6b:docs/superpowers/specs/2026-10-21-cleanup-gate-design.md`, 2026-10-22/23) sorted every tester-written test under one rule — it stays when it pins a spec promise no other test pins, kills a catalogue mutant no other test kills, or guards a found defect; it goes when it is a text pin, repeats a check at the same level, races the clock, or cannot fail — and rewrote every wall-clock bound in `test/`. The judge is `scripts/mutants.mjs` with a hand-written catalogue (`scripts/mutants.json`, 66 mutants at the start, 69 at the end); every full run below is one pass of the whole catalogue over the whole suite on a 4-core aarch64 Linux VM, node 22, nothing else running.

| | Before (f336303) | After (858d0a2) |
|---|---:|---:|
| Test files / tests, whole suite | 139 / 1871 | 130 / 1556 |
| Tester-written files / tests | 62 / 587 | 52 / 312 |
| Suite wall time, Linux VM | 108 s | 98 s |
| Catalogue mutants caught | 61 of 66 | 63 of 69 |
| Mutants caught before and not after | — | 0 |
| Files with a catch only they make | 18 | 20 |
| Clocks that decide a pass in `test/` | 20 wall-clock bounds | 0 (events, counted work, or hang detectors at ≥ 10× the measured time) |

<img src="assets/charts/test-suite.svg" alt="Bars of tests in the suite: 1871 before the clean-up gate and 1556 after it, 587 and 312 of them tester-written, then 1855 at v1.8.0 and 1766 after the docs pass of 2026-11-04 removed the documentation tests." width="880">

The five holes the catalogue found at the start are still holes at the end (an empty model list accepted as a catalog; `gemini_research` with a `cwd` in accept-edits mode; the lost no-git prefix; two `doctor` lines), plus the guard's `unquote` mutant the gate's own catalogue extension found: six backlog items, none fixed on this branch by rule. Five clean-context reviews of the five packages found 23 wrong or missing drops, every one accepted — each package had at least one "repeats" drop whose twin was weaker, at another level, or absent; the reviews of the judge itself (T0, T0b) found 13 more, among them a `GIT_DIR` reaching the operator's repository, a kill that read the process table before the group had stopped, and the runner's own tests catching every mutant once they validated the real catalogue inside a mutated copy. Nine orphaned test processes at 80-90 % CPU for eight hours were what started the runner's second round.

## Security audit: plain, brief and plugin over one revision

Two runs over the same revision, `d7180b2` (v1.2.0), on 2026-09-24: Codex with no method (the control), and Codex with the whole brief SECURITY describes under [How this package is audited](SECURITY.md#how-this-package-is-audited) — the trust-class table, the attacker model, the refutation gate with the Trail of Bits links, and Cloudflare's core discipline, trust-class section and validation rules. Both on `gpt-6-astra` at effort high, one call per group — the unit servers with `units/` and `core/`, the guard, the CLI and what it renders. The third run, the `claude-security` plugin, needs the operator's own `/claude-security` invocation and ran on 2026-09-25 over `3b01e32` (v1.3.0), the whole repository at effort medium: 72 agents in one workflow — inventory, threat model, 33 researchers, a sweep and a three-lens panel on the session's model (`claude-opus-5-5`; three of its roles are pinned to `claude-sonnet-5`) — 12 candidates, 10 after deduplication, 4 past the panel. That revision already carries the ten fixes of this release, so the plugin's found-count is not comparable with the two Codex columns; its four defects all exist, unchanged, at `d7180b2` (opened by hand), so the overlap is. Counts are distinct defects per run: the brief run reported 17 items, one a duplicate.

| | Plain — Codex, no method | Brief — Codex, with the brief | Plugin — `claude-security` |
|---|---:|---:|---:|
| Model | `gpt-6-astra` | `gpt-6-astra` | `claude-opus-5-5` |
| Calls | 3 | 3 | 1 |
| Found | 34 | 16 | 4 |
| Verified | 18 | 9 | 4 |
| Refuted | 16 | 7 | 0 |

**Refutation.** Seven fresh agents on `claude-opus-5-5`, each with a clean context, one per file cluster (guard-io, guard-git, core-fs, adapters, spawn-rpc, cli-text, cli-fs), each told to disprove every finding in its cluster against the code at `d7180b2`; `verified` means the attempt failed. The plugin's four went another way: its panel had already re-read the code, so one live check on `omelette-coder-medium` (`claude-opus-5-5`, effort medium) ran the vendors through the real adapter against bait files and a loopback listener. Confound: the findings of one cluster shared one agent's context, so a ruling on one could lean on another.

| Finding | Run | Verdict | Settled by | Note |
|---|---|---|---|---|
| S2 | plain | verified, after coming back `needs-check` | a vendor probe | — |
| S3 | plain and brief | verified | the refuting agent | already known and documented |
| C3 | plain and brief | verified | the refuting agent | narrow |
| G6 | plain | verified, after coming back `needs-check` | documented as a fail-open by design | — |
| S17 | brief | verified | the refuting agent | conditional |
| F1 | plugin | narrowed | the live check | grok's `web_fetch` runs headless with no prompt, but grok's own guard blocks private addresses, so the loopback variant is refuted and the public-exfil leg stayed unresolved (the sub-agent's sandbox had no egress) |
| F2 | plugin | reproduced | the live check | grok's `read_file` reaches outside `--cwd` |
| F3 | plugin | reproduced | the live check | the recommended agy rules read a file outside `cwd` with no prompt |
| F4 | plugin | reproduced | the live check | raw ESC bytes on `doctor`'s stdout |

Two answers where the model declined a credential framing are policy, not an adapter boundary, and count as nothing.

**Overlap.** A defect both runs reported is one finding in each run's count and one in the overlap. Verified defects both runs found — G4, G5, S3, C3, C5, C7: plain and brief 6; plugin and either Codex run 0.

**Verified by the brief only.** 3 — S17: a bare vendor name is resolved from the caller's `cwd` when `PATH` holds an empty or relative entry (Task 8); S18: the `GOOGLE_*` passthrough admits `GOOGLE_CREDENTIALS` (Task 6); S19: a gemini retry replays an accept-edits run (Task 6).

**Verified by the plugin only.** 4 — F1 and F2, one root cause: the grok adapter's bare `--allow WebFetch` next to `read_file`, so injected content can read any file the operator can and fetch a URL carrying it (the fetch runs with no prompt; private addresses are blocked by grok itself; grok accepts `WebFetch(domain:…)`, the narrower form); F3: SECURITY's recommended agy rules, `read_file(*)` with `read_url(*)`, give a headless Gemini run the same reach and an egress; F4: `doctor` prints `.mcp.json` values with their control characters. The Codex runs had none of the three in their candidates.

**In one line.** Over `d7180b2`: plain 34 found, 18 verified; brief 16 found, 9 verified; plugin (over `3b01e32`) 4 found, 4 verified; 3 verified by the brief only, 4 by the plugin only.

Reading: the brief verified 3 defects the plain review missed, carried 12 of the plain review's 34 candidates and dropped 22 (two in three) before refutation, and 12 of the plain review's verified defects were not among its findings; the spec's condition for `omelette-auditor` — defects the plain review and the plugin both missed — now reads 3 (S17, S18, S19: the plugin's candidates held none of them), all low, while the plugin verified 4 that both Codex runs missed, three of them medium and all in the units' perimeter rather than in what the brief covers; no auditor definition is built: the security brief is SECURITY's section, and a release's security review is a review run with it. What landed: the 19 findings verified at the session's ruling (S2 and G6 were settled after it) became ten tasks of the release, T4–T13 of the fixes plan, each fix with its test, all committed.

## The fleet contract, full and short

Since 0.3.7 a unit server that starts in a project carrying the rendered rules file returns a short contract instead of the full one, because the rules already say everything the contract says.

| | Characters per server | Three servers |
|---|---:|---:|
| Full contract | 1 206 | 3 618 |
| Short contract | 158 | 474 |
| **Saved, resident in every session** | 1 048 | **3 144** |

In tokens that is roughly 900 down to 120 at four characters per token — the ratio is exact, the token figures are an estimate.

## The rules file, before and after

The rendered `.claude/rules/omelette-fleet.md` is loaded at every session start, so every character of it is resident in every session. 1.2.0 kept every rule in it word for word and moved out only the prose that explained how the handoff hooks work, to CONFIG ("The handoff hooks").

| Rendered rules file | Characters | UTF-8 bytes | Tokens, estimated |
|---|---:|---:|---:|
| 1.1.0 | 14 390 | 14 479 | ~3 600 |
| 1.2.0, after P1 (explanation moved out) | 12 521 | 12 592 | ~3 100 |
| **Saved by P1** | 1 869 | 1 887 | **~500** |
| 1.2.0 as shipped (P2 added four rules lines) | 13 069 | 13 140 | ~3 300 |
| **Net, resident in every session** | 1 321 | 1 339 | **~330** |
| 1.3.0 as shipped (reviewer lines, four definitions) | 13 987 | 14 062 | ~3 500 |
| 1.4.0 as shipped (the prompt audit's rewrites, the Gemini opt-in note) | 13 946 | 14 011 | ~3 490 |
| 1.5.0 as shipped (the scout-map mandate out) | 13 519 | 13 580 | ~3 380 |
| 1.6.1 (the tester flow's second pass, the exact model ids) | 14 492 | 14 561 | ~3 620 |
| 1.7.1 (the tie-breaker row, the `/clear` duty) | 14 643 | 14 716 | ~3 660 |
| 1.7.3 (the ledger lifecycle) | 15 670 | 15 750 | ~3 920 |
| 1.8.0 (the review brief, the handoff's six fields, the curated files, the two deliveries) | 18 700 | 18 809 | ~4 680 |
| 1.14.7 (measured 2026-12-09 with `renderRulesFile('1.14.7', { merge: 'session' })`; the releases between 1.8.0 and here were not rendered) | 22 268 | 22 397 | ~5 570 |

Rendered under the default merge policy (`session`; at 1.14.7 the `pr` sentence was 32 characters shorter, and in the 1.15.0 render the `pr` file is 31 characters longer, 20 658 against 20 627, the push sentence of 62 characters (`operator`) or 83 (`session`) following either). Tokens at four characters per token, as for the contract above: the character counts are exact, the token figures an estimate. The 1.6.1 to 1.8.0 rows were rendered from each release's tag (`renderRulesFile`, default policy). The ceiling, pinned by `test/rules-size.test.mjs` (`text.length <= 20700`, under every merge and push policy and every set of switched-off units), is 20 700 characters today; it was 18 850 at 1.8.0; it is a ceiling, not a pin, so 1.4.0's smaller file left the 14 030 of 1.3.0 where it was, and each later release raised it with its content (14 590 at 1.6.1, 14 700 at 1.7.1, 15 750 at 1.7.3, 16 400 for the superpowers paragraph, 18 850 at 1.8.0; after it the test's comments give 20 468 at 1.10.0, 20 788 at 1.10.1, 20 900 at 1.14.1, 21 900 for keep-clean and 22 300 on 2026-12-05). 1.15.0 is the first step down: 22 300 → 21 150 → 20 700 characters, by deleting or moving whole lines and by removing the `xhard` rung; from now on an addition needs a deletion. The 1.14.7 row's 22 268 was under the ceiling of its day; the `pr` policy renders 22 236 characters and 22 365 bytes.

## Rent and the rules file, 1.2.0 to 1.3.0

The rent is the resident context of the orchestrating session (`claude-fable-5-1`) on every request it makes; the rules file is part of it in every session.

| | 1.2.0 | 1.3.0 |
|---|---|---|
| Session's resident context per request (`claude-fable-5-1`) | 210–250k | last 200 requests: mean 442k (min 259k, max 627k); all-time mean 339k over 1 354 requests |
| Rendered rules file, characters | 13 069 | 13 987 (`session` merge policy) · 13 955 (`pr`); ceiling 14 030 |

One line: the session ran 1.3.0 end to end without a compaction, so its rent roughly doubled while the rules file grew by 918 characters (about 230 tokens at four characters per token) — the growth is the session's length, not the rules file.

## Planning cost with the scout map

1.2.0 package P1 was planned twice from the same scout map, then compared against the 1.1.0 baseline that had none (the [Plan P1 row](#where-a-sub-agents-context-goes) further down). Arm A is a fresh planner; arm B is a fork of the orchestrating session taken mid-task. Both arms ran with the map in hand; a static rubric (0–3 across 5 criteria, judged blind by Codex `gpt-6-astra`) scored the two plans.

| Arm | Model | Requests | Peak context | Cache-write Σ | Cache-read Σ | Output | Fresh-read chars | Wall | Input-token equiv. |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Baseline (1.1.0, no map) | claude-opus-5 | 78 | 437 208 | 771 607 | 21 040 175 | 94 187 | 510k | — | ≈ 3.07M |
| Arm A: fresh planner + map | claude-opus-5-5 | 109 | 390 330 | 374 406 | 26 630 333 | 33 588 | 306k (Read 67k + Bash 239k) | 35 min | ≈ 3.13M |
| Arm B: forked session + map | claude-fable-5-1 (inherited from the parent, not chosen) | 29 | 498 728 (≈460k inherited) | 137 442 | 12 633 430 | 8 423 | 106k | 20.5 min | ≈ 1.44M (≈ 2.9M Opus-equivalent at 2× the per-token price) |
| Scout map itself | claude-opus-5-5 | 34 | — | 137k | 3.15M | — | — | — | ≈ 0.49M, amortised over the release |

Input-token equivalents at 1.25× cache-write / 0.1× cache-read. Blinded rubric: arm A 11/15, arm B 6/15 — B's findings included a test suite left red between two tasks and a protected evidence bullet it had changed; the session built P1 from A, not B. The plan then took three more planner rounds to reach move-only (611 101 tokens, cumulative) against P2 — planned once from the map with P1's rulings already in hand: 202 772 tokens, one round, 12.6 min, 3 review findings (2 accepted, 1 rejected).

Reading: the map halves fresh reading (cache-write 771 607 → 374 406), but arm A's input-equivalent landed within 2 % of the baseline (≈3.13M vs ≈3.07M) because it ran 40 % more requests — it dry-ran its plan on a scratch copy, since forbidden in the planner definition; the cost lever is requests × resident context ("rent"), and a dry run doubles both. The forked arm was cheapest but scored lowest and was not adopted. Planned once from the map with rulings in hand, P2 closed in a third of P1's cumulative cost. One lesson from watching a dry run shorten the rules file: an LLM asked to shorten a rules file loses about ten binding conditions per pass, and a substring pin cannot hold them — move explanation out, never rewrite a rule.

## A task lead between the session and the coder

Matched pair on 1.2.0: P1's three tasks ran through `omelette-lead` (private definition, `claude-fable-5-1`, xhigh — it briefs `omelette-coder` on `claude-opus-5-5` and `omelette-tester` on `claude-sonnet-5`, arbitrates, and reports once); P2's three tasks ran directly by the session, with the same coder and tester definitions. All six tasks were plan-driven text edits with tests.

| Task | Arm | Lead (req · cache-read Σ · cache-write Σ · min · $) | Coder $ | Tester $ | Total $ | Cache-read Σ, whole task | Wall | Rulings | Escaped defects |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| P1-T1 | lead (Fable 5.1) | 29 · 1.41M · 252k · 42 · $3.59 | $0.77 | $0.59 + $1.34 (two rounds) | $6.29 | 8.64M | 42 min | 2 | 0 |
| P1-T2 | lead (Fable 5.1) | 22 · 0.87M · 228k · 39 · $3.17 | $0.57 | $0.97 + $0.44 | $5.14 | 5.69M | 39 min | 1 | 0 |
| P1-T3 | lead (Fable 5.1) | 17 · 0.63M · 113k · 16 · $1.64 | $0.41 | $0.57 | $2.62 | 2.58M | 16 min | 0 | 0 |
| P2-T1 | direct (session, claude-fable-5-1) | — | $0.36 | $0.69 | $1.05 | 2.50M | 12 min | 0 | 1 |
| P2-T2 | direct (session, claude-fable-5-1) | — | $0.53 | $0.52 | $1.05 | 2.20M | 10 min | 0 | 0 |
| P2-T3 | direct (session, claude-fable-5-1) | — | $0.85 | $0.23 | $1.09 | 1.22M | 17 min | 0 | 0 |

Prices are the list prices of 2026-09-24: Fable $10 / $12.5 / $0.25 / $50 per M tokens (input / 5-minute cache write / cache read / output), Opus 5.5 $4 / $5 / $0.20 / $20, Sonnet 5 $2 / $2.5 / $0.20 / $10; output tokens are under-counted by the max-per-id rule, equally in both arms; totals are summed from unrounded parts, so a row can differ from the sum of its cells by a cent. P2-T1's escaped defect: a tester test pinned the tree against `HEAD`, passed the session's review, failed on the next commit, and was caught by the next coder. Session side, estimated (its windows overlap other work): running a task directly, the session (`claude-fable-5-1`, xhigh) took ≈8 requests per task at 210–250k resident context, ≈$0.7; with a lead, ≈5 requests, ≈$0.45.

Reading: the lead's bill is its own cache writes at Fable rates, not its reads, and a ruling that has to escalate costs a second round outright — `SendMessage` is unavailable at depth 2, so it goes to a fresh tester, not the same one, as in P1-T1. Across three matched tasks the lead arm cost 2.4–6× the direct arm in dollars per task (4.4× in total: $14.05 vs $3.19, before the session's own share) and 1–4× in wall clock, against one fewer escaped defect and 10–15k less resident context per task carried in the session itself; `omelette-lead` does not ship in 1.2.0 and is not the 1.3.0 default — it earns its place on a cheaper model, or where the session's own context is the binding constraint.

## Coder effort: medium, high, xhigh on one task

Same brief (turn the P0 scratchpad script into `scripts/context-by-source.mjs` with tests), three `omelette-coder` copies on `claude-opus-5-5` at effort medium / high / xhigh, each in its own worktree, N = 1 per level, 2026-09-24.

| Effort | Requests | Peak context | Cache-read Σ | Cache-write Σ | Own output chars | Tool uses | Wall | Own tests | Fixture vs the shipped tool | Defect found by the session | Codex blinded rank |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---:|
| medium | 14 | 83 721 | 901 220 | 66 091 | 37 137 | 13 | 6.9 min | 7 | identical numbers | none | 3rd |
| high | 15 | 96 152 | 1 066 002 | 69 725 | 42 327 | 14 | 8.1 min | 9 | identical numbers | repo root taken from the process cwd, so absolute paths print as `<outside>` | 2nd |
| xhigh | 24 | 129 821 | 2 326 063 | 101 416 | 61 301 | 24 | 25.0 min | 15 | identical numbers | none | 1st |

Approximate cost at `claude-opus-5-5` list prices: $0.7 (medium) · $0.8 (high) · $1.3 (xhigh). Codex's review (static, blinded, four criteria) called the differences material on robustness and test depth.

Reading: on a plan-driven task all three effort levels built the same behaviour — identical fixture numbers against the shipped tool — and xhigh bought edge-case tests and robustness, largely what the clean-context tester and the review already pay for, at ~2.5× the cache reads and 3.6× the wall clock of medium. N = 1, and the one design defect landing on high rather than medium or xhigh, say this is not yet a ranking. Decision: the coder stays at `effort: xhigh` in 1.2.0; 1.3.0 repeats the trial on a judgement-heavy task and, if xhigh's edge still holds, sets `agents.coder.effort=medium`. Superseded 2026-12-22 by [the ladder](#the-ladder-medium-high-and-xhigh-on-six-tasks-2026-12-22).

## The matched repeat: medium and xhigh on a judgement-heavy task

The release's largest security fix — the guard's git classifier, T4 of the P0 fixes plan — built twice from one commit in two worktrees, with the same decision brief word for word. The acceptance tests were written once, from the plan, by a clean-context tester (`claude-sonnet-5`; 31 requests, $0.83, 8 min) before either arm ran; a blind `omelette-reviewer` (`claude-opus-5-5`, xhigh; 61 requests, $3.77, 41 min for both rounds) judged both arms without knowing which was which.

| Arm | Definition · model · effort | Requests | Cache-read Σ | Cache-write Σ | Peak context | Wall | Cost | Rounds | Acceptance | Blind review |
|---|---|---:|---:|---:|---:|---|---:|---:|---:|---|
| A | `omelette-coder-medium` · `claude-opus-5-5` · medium | 30 | 3.08M | 139k | 139k | 17.3 min | $1.33 | 1 | 39/39 | 3 real defects — a second quadratic path left in place (117 s on a 448 KB command before exit 2, a fail-open class); branch writes in a nested shell missed; a redirection before the subcommand missed — and 1 pre-existing |
| B | `omelette-coder` · `claude-opus-5-5` · xhigh | 67 | 16.38M | 785k | 373k | 46.5 min round 1 + ~12 min round 2 | $7.28 | 2 | 39/39 | 2 narrow missed writes (a value-less global option before the subcommand; split quoting) and 1 maintainability, fixed in round 2 — shipped |

Reading: the acceptance tests could not tell the arms apart (39/39 each); the blind review could; N = 1. Arm A cost a fifth of arm B and left a fail-open class in the guard; arm B cost 5.5× and shipped after one fix round. Bucket log: 21 plan-driven tasks ran at medium in one round each with 0 acceptance defects and 1 tester-found defect (a line-splitting disagreement the printed diff missed), 4 stopped for a ruling the plan lacked (all stale test pins), and docs went to Sonnet 5 times. The coder default does not move: the spec moves it only if the matched repeat holds for medium, and it did not — `omelette-coder` stays at xhigh, and `omelette-coder-medium` is the plan-driven bucket. Superseded 2026-12-22 by [the ladder](#the-ladder-medium-high-and-xhigh-on-six-tasks-2026-12-22). The shipped reviewer's release review of 1.3.0 found 14 findings, all accepted (the reviewer's share of the 34 in the yield table's 1.3.0 row), against 1.2.0's three reviews together at 24 found / 17 accepted (that release did not record the Opus review's own share).

## The hard coders: Fable 5.2 by effort on a public index

Read off Artificial Analysis's model pages on 2026-11-10: the Intelligence Index per effort level — the general index, not a coding one, at API list prices, in one vendor's harness. The table is not a measurement on this project; the first real dispatches, in 1.10.1, are under it.

| Variant | Index | $ per task | Minutes per task |
|---|---:|---:|---:|
| Opus 5.5 `high` | 52 | 3.46 | 9.5 |
| Opus 5.5 `xhigh` — `omelette-coder` | 57 | 6.05 | 16.2 |
| Fable 5.2 `low` | 54 | 3.10 | 6.5 |
| Fable 5.2 `medium` | 56 | 3.80 | 8.3 |
| Fable 5.2 `high` — `omelette-coder-hard` | 62 | 9.08 | 17.4 |
| Fable 5.2 `xhigh` — `omelette-coder-xhard` | 62 | 14.83 | 26.3 |
| Fable 5.2 `max` | 65 | 26.54 | 44.6 |

Reading: `high` is where Fable's lead over the Opus coder arrives (62 against 57). `xhigh` adds nothing on this index for 63% more per task and nine more minutes. Anthropic reports a slight gain on coding evaluations at `xhigh` for many more tokens, so it ships as the rung after `high`, never as a first dispatch. `medium` equals `omelette-coder` (56 against 57) at about 60% of its price: a faster same-grade coder, not a harder one, and it would move routine work into Fable's smaller pool, so it does not ship. One independent single-task test had Opus medium and high and Fable medium and high all pass 59/59, with Fable `high` at 4.5× Opus `high`'s cost: on a task the Opus coder already solves, Fable buys nothing.

**On this project, 1.10.1 (2026-11-11).** The first real dispatches, sub-agent totals as the harness reported them. One run each and no matched pair: the tasks differ, so a row says what that task cost, not which coder is cheaper.

| Task | Coder | Tokens | Tool calls | Wall clock | Fix rounds | Its defects found after the task closed |
|---|---|---:|---:|---:|---:|---|
| Heredoc bodies and open groups (the plan's `hard` bucket: parser logic) | `omelette-coder-hard` | 457 085 | 148 | 84.7 min | 0 | 1, by the release review: an opener after `function NAME`, which bash 4 and later read |
| That finding's one fix round | `omelette-coder-hard` | 150 373 | 37 | 17.9 min | — | 0 at the re-review |
| The `git config` reader | `omelette-coder` | 299 183, and 229 456 for the fix rounds | 89, and 82 | not kept | 2 | 1, by a unit's review: `-t` as a valued short option |
| Work thrown away (`checkout`, `switch`, `restore`, `clean`) | `omelette-coder` | 298 634 | 85 | about 38 min | 0 | 2, by the release reviews: path names no ref can be, a glob before `--` |

Reading, as far as one run each allows: the Fable build cost about one and a half times an Opus task in tokens and passed its tester with no fix round, on the task the plan judged hardest; the config reader's two fix rounds came from a spec table written from memory rather than from the coder. The wall clocks of that night after 01:17 are left out — orphaned probe loops of the session's own tester had the machine at a load of 130 to 250.

## The tester's effort, a second pass and an advisor

One diff tested over and over on 2026-09-30: 1.6.1 Task 1's (the Codex catalog and doctor's `models` line), with the Task 1 tester's brief word for word, each arm in its own scratch worktree at `7427e9d` plus the diff; the extra arms ran from temporary copies of the rendered tester definition, the marker dropped and only `name`, `model` and `effort` changed. Model and effort were read from each transcript, not taken from the definition. The scoring frame was fixed before the results — tests written, suite green, the ten review-grade findings the session had ruled on in Task 1, a mutation check or none, files touched outside the arm's own test file, turns, minutes, cost — and then replaced by the union of distinct valid findings across all arms, because nine of the frame's ten came from one arm's report (the Task 1 tester itself, Sonnet 5.5 at xhigh): 13 after the single-pass arms, 17 once the two-pass arm added four that no single-pass arm made. Every single-pass sub-agent arm ran the suite green and touched no file but its own test file.

**One pass, six arms** (sub-agents; cost is list price over each transcript's cache writes, cache reads and recorded output — a lower bound):

| Model · effort | Claude Code | Tests | Turns | Minutes | Cost, ≥ $ | Findings of 13 | Mutation check |
|---|---|---:|---:|---:|---:|---:|---|
| `claude-sonnet-5-5` · medium | 2.1.284 | 19 | 20 | 6.7 | 0.40 | 3 | no |
| `claude-sonnet-5-5` · high | 2.1.284 | 28 | 21 | 11.5 | 0.64 | 4 | no |
| `claude-sonnet-5-5` · xhigh | 2.1.284 | 44 | 56 | 30.8 | 2.90 | 10 | yes (16, 14 caught) |
| `claude-opus-5-5` · medium | 2.1.284 | 20 | 27 | 9.0 | 1.01 | 5 | no |
| `claude-opus-5-5` · high | 2.1.284 | 24 | 28 | 9.7 | 1.07 | 4 | no |
| `claude-opus-5-5` · xhigh | 2.1.284 | 24 | 57 | 24.1 | 2.60 | 8 | no |

One pass bought depth only at xhigh: Sonnet 5.5 at xhigh found 10 of 13 and ran the only mutation check; medium and high found 3 to 5 on either model, and Opus 5.5 found more than Sonnet 5.5 at the same effort only at medium (5 against 3). The four findings the second pass later added were found by no single-pass arm, so each count here is also its count of 17.

**The advisor, three headless runs** (`claude --agent pair-tester-sonnet-high -p <brief>`: main sessions, not sub-agents — hence the control; cost as the harness bills it, exact):

| Run | Model · effort | Claude Code | Advisor calls | Tests | Turns | Minutes | Cost, billed $ | Findings of 13 |
|---|---|---|---:|---:|---:|---:|---|---:|
| Control, no advisor | `claude-sonnet-5-5` · high | 2.1.285 | — | 14 | 17 | 7.5 | 0.54 | 1 |
| `--advisor opus` | `claude-sonnet-5-5` · high, `claude-opus-5-5` advisor | 2.1.285 | 0 | 24 | 20 | 7.6 | 0.80 | 2 |
| `--advisor opus`, the brief asking for two consultations | `claude-sonnet-5-5` · high, `claude-opus-5-5` advisor | 2.1.285 | 2 | 22 | 19 | 12.8 | 2.06 = Sonnet 0.96 + advisor 1.10 | 4 |

The advisor attached to the second run was never called — its tool calls were Read 2, Bash 15, Write 1, Edit 1, and the bill is Sonnet's alone — so the first two rows are two runs of one configuration, and 14 against 24 tests is run-to-run spread. Asked to consult twice, the third run did: the two reads cost $1.10 (202 437 uncached input tokens, 14 334 output), the advice comes back encrypted in the transcript (`advisor_redacted_result`), and the run found what an unadvised high run finds — the `none` downgrade, luna with `ultra`, the priority tie, terra's stale text — plus one mutation of its own regex test; it also wrote a report file under the worktree's `.omelette/reports/`, outside its test file. The harness reports real output tokens — 12 700 and 16 640 on the first two runs, about 23 % and 21 % of their cost — which is how the sub-agent costs above are known to be lower bounds by roughly a fifth to a quarter.

**A second pass in the same agent** (one generic round-2 message to both arms — a mutation check in a scratch copy with tests added for the misses, then a reviewer's pass over the diff's prose, new findings only — with no hint at the known answers):

| Variant | Model · Claude Code | Tests | Mutations run | Minutes | Cost, ≥ $ | Findings of 17 |
|---|---|---|---:|---|---|---|
| xhigh, one pass | `claude-sonnet-5-5` · 2.1.284 | 44 | 16 | 30.8 | 2.90 | 10 |
| high, one pass (3 samples) | `claude-sonnet-5-5` · 2.1.284, headless 2.1.285 | 28 / 28 / 14–24 headless | 0 | 7.5–11.5 | 0.54–0.64 | 4 / 4 / 1–2 |
| high, two passes | `claude-sonnet-5-5` · 2.1.284 | 31 | 39 | 24.8 | 1.46 | 13 |
| medium, two passes | `claude-sonnet-5-5` · 2.1.284 | 26 | 22 | ~35 | 1.62 | 9 |
| high + Opus advisor, asked twice | `claude-sonnet-5-5` + `claude-opus-5-5` advisor · 2.1.285 | 22 | 1 | 12.8 | 2.06 (billed, exact) | 4 |

A directed second pass bought what effort did not: high in two passes found 13 of 17 — among them the four no single-pass arm made, the one that mattered a catalog effort that was displayed and never applied — at about half one xhigh pass's cost and 80 % of its time; medium's second pass was slower, no cheaper and reached 9.

**The flow on a second diff.** The Task 1b tester (`omelette-tester`, `claude-sonnet-5-5` at high, Claude Code 2.1.284) ran both passes as the rules now describe them. First pass: 43 tests, suite green, 11.3 min. Second pass: 45 tests, 33 mutants in a scratch copy — 31 killed by the three existing test files, 2 missed, tests added, none surviving — and six prose findings the first pass had not made, all verified by the session and accepted. Both passes: 39 min by the harness's clock. No single-pass arm ran beside it, so it shows the flow holding on another diff, not a margin.

**The cache between and within passes** (each transcript's per-request cache fields). The one measured long pause — 31.5 minutes idle before the medium arm's second pass — made that pass's first request write 76 439 cache tokens and read none; the high arm's second pass, sent within ten seconds of its report, wrote 58 878 in all. A tool call that runs past about five minutes cools the cache the same way: in the Task 1b run three tool calls ran 6.2, 10.0 and 6.5 minutes, and the request after each read nothing from cache (the count across every sub-agent transcript: [Cold cache restarts](#cold-cache-restarts-in-sub-agent-transcripts)). So the second pass is sent at once, and a long mutation sweep is better run as several shorter commands.

**Limits.**

- One task, one run per cell; the second diff is one more run, unpaired.
- Sub-agent costs are lower bounds by roughly a fifth to a quarter: the transcript under-records streamed output tokens, which the headless runs report.
- The headless runs are main sessions, not sub-agents.
- The cheap runs' hits are correlated: the two sub-agent runs at high found the same four findings and the headless pair at high found one and two, so repeating the brief buys nothing new and the spread between two runs of one configuration is large; six medium and high runs together found 5 of the 13.
- The scoring frame favoured the Sonnet xhigh arm by construction; the union count is the fairer one.

**Decision (1.6.1).** `agents.tester.effort` is `high`; the second pass ships in the tester template and in the rules' tester flow, sent by continuing the same tester; the tester's model is pinned by exact id; the advisor is documented, not adopted. One task's evidence, N = 1 per cell: a second task can move it ([Not measured yet](#not-measured-yet)).

## One release, agent by agent: 1.14.7

Where to look: [every agent](#1147-agents) · [what each task's tester found](#1147-testers) · [what the release reviews found](#1147-reviews) · [against the two releases before](#1147-before) · [what it says about the flow](#1147-reading).

1.14.7 (12 tasks, 2026-12-09) was built with every agent's cost written down as it finished, to have numbers under the question the harness plan asks next: which of the flow's checks earn their place. One release, one run per cell; the figures are the harness's own task notifications ([how](#how-the-numbers-are-taken)), tokens being the context an agent ended with, not a bill.

<a id="1147-agents"></a>**Every agent.** 25 sub-agents, 3 320 203 tokens, 906 tool calls, 158 minutes of agent time.

| Role (model · effort) | Agents | Tokens | Tool calls | Minutes | What it did |
|---|---:|---:|---:|---:|---|
| planner (Opus 5.5 · xhigh) | 1 | 605 185 | 128 | 39.0 | one plan, 2221 lines, the code and tests of all 12 tasks printed |
| `omelette-coder-medium` | 10 | 838 058 | 198 | 20.5 | Tasks 1–10, one each, executing the printed text: 74–96 k and 0.4–3.9 min apiece |
| `omelette-coder` (xhigh) | 2 | 364 554 | 142 | 19.6 | the test-isolation fix (125 k, 3.9 min) and the release fix round, seven findings (240 k, 15.7 min) |
| `omelette-tester` (Sonnet 5.5 · high) | 8 | 620 621 | 226 | 43.9 | seven task runs and the fix round's, each a first pass and a mutation check in one run: 54–94 k, 1.4–14.4 min |
| `omelette-reviewer` (Opus 5.5 · xhigh) | 2 | 456 666 | 132 | 21.3 | the whole-branch review (262 k, 12.2 min) and the re-review (194 k, 9.1 min) |
| docs (Sonnet 5.5) | 1 | 110 976 | 15 | 1.3 | Task 11, the docs of the release |
| prompt audit (Opus 5.5) | 1 | 324 143 | 65 | 12.8 | not part of the release: the rules file and the role definitions read for the harness plan |

Tasks 7 and 10 had no tester of their own (14 lines of descriptor data; three one-line option edits the session read whole), Task 11 none (docs), Task 12 is the version bump. The fleet's units are not in the table: one review each on Grok, Gemini 4 Neon and Mistral, 44 min 54 s of unit wall-clock ([units per release](#vendor-cli-versions-per-release)).

<a id="1147-testers"></a>**What each task's tester found.** A mutant is a one-line change to the task's code, made and restored by the tester; "plan's rows" are the tests the plan printed and the coder typed in.

| Task | Tester: tokens · min | Defects found | Mutants | Killed by the plan's rows | Only by the tester's rows | Survived |
|---|---|---|---:|---:|---:|---:|
| 1 — dead stdout | 72 k · 14.4 | none in seven event orders | not counted | — | 2 named, 7 rows added | 5 (equivalent or log-only, not re-run) |
| 2 — work directories on a signal | 88 k · 4.1 | none | 9 | 1 | 6 | 2 |
| 3 — probes settle on exit | 59 k · 5.1 | **1, introduced**: a grandchild in the leader's group left alive under `settle: 'exit'` | 9 | 5 | 4 | 0 |
| 4 — the stragglers scan | 54 k · 1.4 | none | not counted | — | 8 rows for survivors | — |
| 6 — the guard's line | 89 k · 3.6 | **1, introduced**: the marker printed over the line alone on an empty `.omelette/` | 10 | 4 | 6 | 0 |
| 9 — the `GIT_*` strip | 91 k · 7.2 | none in the code; one of the plan's rows could not see `status` | 20 | 8 | 11 | 1 |
| 5, 7, 8 — doctor's lines (one tester) | 72 k · 2.3 | **1, pre-existing**: a CLI's control bytes reached the terminal raw on the version line | 8 | 5 | 2 | 1 |
| fix round | 94 k · 5.8 | none | 9 | 6 (the round's own rows) | 3 | 0 |

Where the mutants were counted, 65 of them: 29 died on the rows the plan or the fix round wrote, 32 only on the tester's, 4 survived. Three defects, two of them introduced by the task under test, were found before any review read the branch.

<a id="1147-reviews"></a>**What the release reviews found.** Four first reviews over the whole branch, then one re-review after the fix round; every finding ruled by the session, the two marked wrong by a run.

| Reviewer | Findings | Changed the release | Wrong | Intentional or did not matter | To the backlog or open |
|---|---:|---:|---:|---:|---:|
| `omelette-reviewer` (Opus 5.5), first | 5 | 4 | 0 | 0 | 1 |
| Gemini 4 Neon (High) | 12 | 3 | 1 | 6 | 2 |
| Grok | 6 | 1 | 0 | 5 | 0 |
| Mistral Large 4 (security) | 5 | 1 | 1 | 2 | 2 |
| `omelette-reviewer`, re-review | 2 | 2 | 0 | 0 | 0 |

Mistral's first finding held two claims, one wrong and one verified, and is counted in both columns: 30 findings, 11 that changed the release. What mattered: the suite's own doctor rows leaving live orphans that reddened two other tests (found by the full run and by Opus); a draining server listed as a straggler with nothing telling the reader not to kill it (Opus; Neon had its second half); the wait-end kill signalling a group id that may have been reused (Grok — in six lines the session itself had written); the reviewed repository's own clean filter running in the unit's `git status` (Mistral, pre-existing, documented and put in the backlog). The re-review found the fix round's own new sentence wrong: a draining server's calls are bounded by their tools, three of which run well past `timeoutS`.

<a id="1147-before"></a>**Against the two releases before.** 1.14.4 and 1.14.5, built in one earlier session with the flow as the rules file then described it — the tester continued for a second pass after its first report:

| | 1.14.4 and 1.14.5 (10 task testers) | 1.14.7 (7 task testers) |
|---|---:|---:|
| Tester runs per task | two (first pass, then "Second pass") | one (first pass and mutation check together) |
| Tokens per tester, mean | 90 215 | 75 211 |
| Minutes per tester, mean | 17.5 | 5.4 |
| Planner | 345 786 and 365 984 tokens, 42 and 32 min | 605 185 tokens, 39 min |
| Coder per task, mean | 92 232 tokens, 4.9 min | 83 806 tokens, 2.1 min |

Different tasks, one run each, and the earlier minutes include whatever the tester waited between its two passes: a difference of this size is worth a matched pair, not a conclusion. The earlier releases' mutant counts were not kept, so depth cannot be compared at all.

<a id="1147-reading"></a>**What it says about the flow.** Three things, each from this one release:

- **The per-task tester found what nothing else was placed to find.** Two introduced defects and a pre-existing one, and half the killed mutants, at 54–94 k tokens a run. The release reviews read the branch after those fixes: one of them (Neon) found the third defect's class once more, on doctor's login line, and none reported the other two.
- **The second pass costs nothing extra when it is the first pass's second half.** One run with the mutation check took a third of the wall-clock of the two-pass flow on the releases before (different tasks: see the caveat above).
- **A plan that prints the code moves the cost into the planner.** 605 k for the plan against 838 k for ten coders who typed it in; the plan's own rows killed 23 of the 56 mutants counted on its tasks, so printed tests are not a tester.

Not measured here: what the orchestrating session itself spent (its windows overlap the article review and the prompt audit), and whether the same tasks under a lighter flow — one runner pass per task, the mutation check once at the release — would have let the three defects through to the reviews.

## The session's row: 1.15.0

From 1.15.0 a release records `node scripts/context-by-source.mjs <session.jsonl> <subagents dir> --agents --since <ISO time of the branch's first commit>` ([how](#how-the-numbers-are-taken)) instead of the units-per-release line. One release, one run; the window opens at the branch's first commit (`2026-12-10T07:20:00Z`), so the two coders that started before it (Tasks 1 and 6) are outside it, and it closes at the tag.

| Role | Agents | Mean peak context (tokens) | Mean requests | Crossed 200k |
|---|---:|---:|---:|---:|
| coder (Opus 5.5) | 6 | 220 301 | 68 | 4 |
| tester (Sonnet 5.5) | 6 | 126 466 | 43 | 0 |
| docs (Sonnet 5.5) | 3 | 166 101 | 41 | 0 |
| reviewer (Opus 5.5), the review and its re-review in one agent | 1 | 304 202 | 116 | 1 |

| The session (Fable 5.2) | Requests | Mean context | Peak context | Cache-write tokens Σ | Cache-read tokens Σ | Output tokens Σ |
|---|---:|---:|---:|---:|---:|---:|
| since 2026-12-10T07:20:00Z | 139 | 222 782 | 367 956 | 344 516 | 30 621 860 | 119 371 |

The sixteen sub-agents together read 132.3 M tokens from the cache; the session alone read 30.6 M over 139 requests at a mean context of 223 k — the orchestrator's rent is of the order of its two largest coders. The vendor CLI matrix got its 1.15.0 row on 2026-12-13: Gemini's quota was empty at the tag, and by the first live calls `agy` had updated itself to 1.5.30.


### 1.15.1

The window opens at the branch's first commit (`2026-12-13T13:36:40Z`), so the coders and testers of its first two tasks, which ran before it, are outside it; twelve sub-agents are inside.

| Role | Agents | Mean peak context (tokens) | Mean requests | Crossed 200k |
|---|---:|---:|---:|---:|
| coder (Opus 5.5) | 4 | 197 443 | 50 | 2 |
| tester (Sonnet 5.5) | 4 | 129 205 | 51 | 1 |
| reviewer (Opus 5.5), the review and the re-review as two agents | 2 | 234 131 | 58 | 1 |
| docs (Sonnet 5.5) | 2 | 149 105 | 26 | 0 |

| The session (Fable 5.2) | Requests | Mean context | Peak context | Cache-write tokens Σ | Cache-read tokens Σ | Output tokens Σ |
|---|---:|---:|---:|---:|---:|---:|
| since 2026-12-13T13:36:40Z | 100 | 223 294 | 368 476 | 310 961 | 22 018 216 | 94 700 |

The twelve sub-agents together read 83.7 M tokens from the cache, the session 22.0 M over 100 requests: the same mean context as 1.15.0 (223 k) on a release a third smaller. The largest agent was the run-sweep coder (348 k peak, 23.7 M read). Live gate on 2026-12-13: `gemini_research`, `grok_research` and `mistral_security_review` each answered on the branch's code; Codex is switched off in the fleet config and has no call.

### 1.16.0

The window opens at the branch's first commit (`2026-12-13T22:42:31Z`) and holds this session's transcript only: 39 sub-agents. The Fable coder of the text-end task ran before it and is outside.

| Role | Agents | Mean peak context (tokens) | Mean requests | Crossed 200k |
|---|---:|---:|---:|---:|
| coder (Opus 5.5) | 17 | 306 108 | 103 | 13 |
| tester (Sonnet 5.5) | 18 | 211 363 | 105 | 10 |
| reviewer (Opus 5.5), the whole-branch review | 1 | 373 534 | 89 | 1 |
| docs (Sonnet 5.5), the writer, the drift check and its corrections | 3 | 172 046 | 41 | 2 |

| The session (Fable 5.2) | Requests | Mean context | Peak context | Cache-write tokens Σ | Cache-read tokens Σ | Output tokens Σ |
|---|---:|---:|---:|---:|---:|---:|
| since 2026-12-13T22:42:31Z | 316 | 248 360 | 367 359 | 1 400 224 | 77 080 672 | 330 260 |

The 39 sub-agents together read 795.8 M tokens from the cache, the session 77.1 M over 316 requests: nine and a half times 1.15.1's sub-agent read on a release of eight tasks and four fix rounds in one 6 000-line file. The largest agent was the release's one fix dispatch (24 items, 745 k peak, 443 requests); 26 of 39 crossed 200 k, and the coders read `hooks/omelette-guard.mjs` 314 times between them. The full suite: 3 864 tests in 148 s on 17 processes (1 246 s summed). Live gate on 2026-12-14: `gemini_research` and `grok_research` answered from the branch's code, Neon (two reads) and `mistral_security_review` on the review panel; Codex is switched off in the fleet config and has no call. CI needed four pushes and one re-run: three wall-clock bounds measured locally at 2 s and 8 s were missed by shared runners by up to a factor of ten, and one control assumed the temp root is not `/tmp`.

### 1.17.0

The window opens at the branch's first commit (`2026-12-16T19:50:25Z`) and holds this session's transcript only: 49 sub-agents. The two Fable runs on the text-end task that came before that commit are outside.

| Role | Agents | Mean peak context (tokens) | Mean requests | Crossed 200k |
|---|---:|---:|---:|---:|
| coder (Opus 5.5) | 17 | 332 933 | 116 | 14 |
| coder-hard (Fable 5.2), the two named runs | 2 | 366 377 | 151 | 2 |
| tester (Sonnet 5.5) | 17 | 251 709 | 114 | 13 |
| reviewer (Opus 5.5), the branch review, four re-reviews, the Mistral and Node diff | 6 | 292 475 | 72 | 5 |
| eval graders (Opus 5.5) | 2 | 275 523 | 56 | 2 |
| docs (Sonnet 5.5), the writer and the drift check | 2 | 217 703 | 47 | 2 |
| page readers (Haiku 5.5) | 3 | 63 397 | 3 | 0 |

| The session (Fable 5.2) | Requests | Mean context | Peak context | Cache-write tokens Σ | Cache-read tokens Σ | Output tokens Σ |
|---|---:|---:|---:|---:|---:|---:|
| since 2026-12-16T19:50:25Z | 370 | 227 840 | 378 112 | 3 223 415 | 81 076 406 | 442 978 |

The 49 sub-agents together read 1 130.4 M tokens from the cache, the session 81.1 M over 370 requests: 1.4 times 1.16.0's sub-agent read. The release's one fix dispatch and the four rounds after it are the five largest coders (383 k to 691 k peak, 412 M read between them); 38 of 49 crossed 200 k, and the coders read `hooks/omelette-guard.mjs` 434 times. The full suite: 4 038 tests in 170 s. Live gate on 2026-12-18: `gemini_research` and `grok_research` answered from the branch's code, `mistral_security_review` on the review panel, the replay and 54 eval calls; Codex is switched off in the fleet config and has no call. CI: two pushes, the first run lost a macOS job to GitHub's runner capacity and no test.

### 1.18.0

The window opens at 1.17.5's GitHub release (`2026-12-22T15:54:53Z`), not at the branch's first commit: the coders had been running for two hours by then. It closes at the tag (`2026-12-22T20:24:19Z`) and holds 24 sub-agents, eight of them of the [ladder eval](#the-ladder-medium-high-and-xhigh-on-six-tasks-2026-12-22), which ran beside the release.

| Role | Agents | Mean peak context (tokens) | Mean requests | Crossed 200k |
|---|---:|---:|---:|---:|
| coder (Opus 5.6) | 4 | 233 506 | 23 | 3 |
| coder-hard (Fable 5.2), the units' git isolation | 1 | 362 383 | 69 | 1 |
| tester (Sonnet 5.6) | 8 | 206 185 | 41 | 4 |
| reviewer (Opus 5.6), the whole-branch review and its re-review | 2 | 288 298 | 22 | 2 |
| docs (Sonnet 5.6), the drift check | 1 | 215 389 | 12 | 1 |
| the eval: acceptance files (Sonnet 5.6) | 2 | 273 971 | 44 | 2 |
| the eval: blind reviews (Opus 5.6) | 6 | 219 696 | 21 | 4 |

| The session (Opus 5.6) | Requests | Mean context | Peak context | Cache-write tokens Σ | Cache-read tokens Σ | Output tokens Σ |
|---|---:|---:|---:|---:|---:|---:|
| 2026-12-22T15:54:53Z to 20:24:19Z | 283 | 224 008 | 374 539 | 1 540 703 | 61 853 051 | 343 870 |

The 24 sub-agents together read 119.1 M tokens from the cache, the release's own 16 of them 88.2 M, the session 61.9 M over 283 requests. A tenth of 1.17.0's sub-agent read: six tasks in the units and the CLI, none in `hooks/omelette-guard.mjs`, and one fix round. The full suite: 4 348 tests; three wall-clock rows of the guard went red at a load of 165 to 290 from another project's builds and were green alone. It found the one defect every per-task run had missed, a rules file eight characters over its ceiling.

## Sub-agents by role

Every sub-agent the orchestrating session of releases 0.3.3 → 1.1.0 saw finish: 76 agents.

| Role | Agents | Tokens | Tool uses | Minutes |
|---|---:|---:|---:|---:|
| coder | 27 | 5 714 634 | 3 095 | 989 |
| planner | 16 | 4 563 773 | 880 | 360 |
| tester | 19 | 2 410 517 | 1 008 | 466 |
| reviewer | 6 | 1 202 849 | 342 | 504 |
| docs | 3 | 721 125 | 128 | 75 |
| other | 5 | 537 105 | 157 | 60 |
| **All** | **76** | **15 150 003** | 5 610 | 2 454 |

Minutes are wall clock and include time an agent spent waiting on a permission prompt — one reviewer sat on prompts for seven hours — so they say more about the harness than about the work. The fleet's own units (Gemini, Grok, Codex) are not in this table: they run on their vendors' subscriptions and are counted by `omelette-fleet results --stats`.

## Where a sub-agent's context goes

Every sub-agent of the 0.3.3 → 1.1.0 session — 76, those that started before 2026-09-18 — read from its own transcript (`scripts/context-by-source.mjs --before 2026-09-18`; [how](#how-the-numbers-are-taken)). "Logged text" is what each turn *added* to the agent's context, by where it came from; the resident context of a request is the `usage` sum, whose peak is the second column. All ran on `claude-opus-5` (coders, planners, reviewers, docs) or `claude-sonnet-5` (testers).

| Role | Agents | Peak context, mean | Requests, mean | Logged text by source: brief · Read · Bash that reads a file · other Bash · Edit · harness attachments · the agent's own output | Read calls overlapping an earlier Read of the same file |
|---|---:|---:|---:|---|---:|
| coder | 27 | 208 449 | 103 | 1 % · 32 % · 30 % · 5 % · 2 % · 4 % · 27 % | 43 of 230 |
| planner | 16 | 283 587 | 47 | 1 % · 35 % · 32 % · 5 % · 0 % · 3 % · 24 % | 15 of 175 |
| tester | 19 | 125 049 | 40 | 2 % · 46 % · 34 % · 6 % · 0 % · 0 % · 12 % | 20 of 136 |
| reviewer | 6 | 197 962 | 54 | 1 % · 32 % · 49 % · 4 % · 0 % · 5 % · 9 % | 1 of 31 |
| docs | 3 | 237 373 | 34 | 1 % · 72 % · 16 % · 2 % · 0 % · 2 % · 8 % | 1 of 18 |

Four things the table says:

- **Reading is two thirds of everything an agent takes in** — 62 % for coders, 67 % for planners, 80 % and more for testers and reviewers — and half of that reading goes through `cat`/`sed -n` rather than `Read`, which a count of `Read` calls alone would miss.
- **An agent rarely re-reads within itself** (9 % of a planner's `Read` calls overlap an earlier one, 19 % of a coder's). The repetition is *across* agents: `bin/omelette-fleet.mjs` (3 400 lines) was read 89 times by the 16 planners and 255 times by the 27 coders; `test/cli.test.mjs` 61 and 138 times. That is what one scout map per release is aimed at, and it is the right target.
- **Harness attachments are a floor.** The 2–5 % counts only attachment entries that carry text (instructions, skill listings); bookkeeping entries without text are not counted, because the transcript does not say what of them the model saw.
- **A quarter of a planner's or coder's context is its own output** — thinking, and the plan or the code it writes through `Write`/`Edit`, which then sits in the context for every later request. A planner's plan file is ~100 k characters.

The four transcripts the 1.2.0 spec asked for, one line each (the two 1.1.0 coders; the 1.1.0 planner and one from 0.3.7 as the second, 1.1.0 having had one planner):

| Agent | Requests | Peak context | Output tokens | Cache-read tokens, summed over requests | Read chars | Bash-read chars | Own output chars | Overlapping Reads |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Plan P1 (1.1.0, `check`) | 78 | 437 208 | 94 187 | 21 040 175 | 414 852 | 95 480 | 203 496 | 2 of 26 |
| Plan P4 (0.3.7, merge policy + lane) | 47 | 363 734 | 27 266 | 10 230 094 | 462 928 | 29 039 | 106 816 | 4 of 24 |
| Implement `check` (1.1.0, four rounds) | 138 | 319 330 | 188 112 | 27 331 176 | 88 401 | 44 906 | 246 155 | 3 of 15 |
| Implement P1 code (1.1.0) | 120 | 291 275 | 42 798 | 23 598 599 | 212 329 | 136 330 | 145 092 | 3 of 7 |

The cache-read column is the rent: the `check` coder's 138 requests each re-read an average of 198 k tokens from cache, 27 M in all, at a tenth of the input price — more input-token equivalents than everything it read fresh.

## Past 200 k

From the same transcripts: 31 of 76 sub-agents ran a request whose context exceeded 200 000 tokens — every one of the 16 planners, 11 of the 27 coders, none of the 19 testers, and 4 more from among the 6 reviewers, 3 docs agents and 5 others of the first table (this transcript set does not say which) — typically between 40 % and 65 % of the way through their requests. No sub-agent transcript holds a compaction marker: they ran in the 1 M window and never compacted. Of the logged text after the crossing, 87 % is reading (53 % `Read`, 34 % Bash reads) and 2 % editing; since overlapping reads are rare (above), that tail is new reading, not recovery. It argues for keeping the `[1m]` window on the shipped definitions, but it does not settle it: whether the same task done inside 200 k with a compaction comes out as good is a matched experiment (1.2.0 spec, P0), not something a tail can say.

## Cold cache restarts in sub-agent transcripts

Every sub-agent transcript on the operator's machine on 2026-11-05 — 858 agents, 54 223 requests, seven projects, September to November 2026 — read with `scripts/cold-cache.mjs` ([How the numbers are taken](#how-the-numbers-are-taken)). A request counts as cold when it is not the agent's first and reads less than a fifth of its context from the cache: the prefix had lapsed and was written again. A sub-agent's prompt cache lives five minutes from the start of its last request, whatever the main conversation gets ([Which TTL each request gets](https://code.claude.com/docs/en/prompt-caching#which-ttl-each-request-gets)). 1 083 requests were cold, 2% of all, and they rewrote 335.8 M tokens — 65% of every cache-write token the sub-agents paid. The average cold context was 310 k tokens.

| What the agent did last, and the gap since its previous request | Cold restarts | Tokens rewritten |
|---|---:|---:|
| A foreground Bash call; gap 5–30 minutes (test suites, mutation sweeps) | 635 | 184.7 M |
| Nothing — it had reported, and the orchestrator resumed it after 5 minutes to over an hour | 352 | 119.2 M |
| Other tools, or a gap under five minutes (a compaction or a prefix change, not the TTL) | 96 | 31.9 M |

By role: coder 388 restarts / 156.2 M, tester 401 / 96.5 M, planner 90 / 39.9 M, coder-medium 92 / 14.6 M, reviewer 16 / 4.0 M. 724 Bash calls ran five minutes or longer, none of them in the background: median 7.3 minutes, 406 under 8, the 90th percentile at the tool's 10-minute ceiling.

**What Claude Code 2.1.318 changed (2026-11-03).** Its release notes: a background sub-agent's shell command moves to the background after 3 minutes "so the prompt cache doesn't expire while it runs" — and sub-agents run in the background by default. A probe on 2.1.318 (a Haiku sub-agent, one foreground `node` command of 7 minutes, `timeout` 600 000): the first request at 13:06:27 wrote 50 960 tokens; the move at 180 s brought a request at 13:09:33 that read all 50 960; the agent reported and slept; the completion notification woke it at 13:13:32, and that request read 59 530 and wrote 1 113. So a command of up to about 8 minutes (3 to the move, 5 of TTL) now comes back warm, and a longer one still wakes cold: 318 of the 724 calls above.

**The one-hour cache, measured and not taken.** `subagentPromptCacheTtl: "1h"` (Claude Code 2.1.242 or later; the per-agent `experimental.cacheTtl` of 2.1.248 is ignored while a subscription draws usage credits) would have kept every restart with a gap under an hour warm — about 278 M of the 335.8 M. Its cache writes cost 2× the base input price against 1.25× for five minutes, reads the same (0.05× on Opus 5.5 and Sonnet 5.5, 0.025× on Fable 5.1), so the hour pays once cold restarts exceed 38.5–39.5% of write tokens (the avoided rewrites still pay a read); here they were 54%. In base-price units over this corpus: 648 for the five-minute cache, about 508 for the hour — a quarter off the writes, under a tenth of the sub-agents' input spend once the reads are counted. The operator chose rules over the rate (2026-11-05): a role keeps any one command under 8 minutes, and a coder whose review took longer than five minutes is briefed afresh rather than resumed (a 30–50 k write against a 310 k rewrite). The hour stays a measurement to take: the script, run before and after switching it, on a comparable week.

## The guard's estimate against the engine

The handoff guard estimates the context fill from the session transcript; Claude Code's function-hooks API (early access, behind `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1` on 2.1.280) reports the engine's own figure, `$.session.usage().context`. A throwaway probe plugin logged both on the same request (2026-09-22, three short sessions, early point only).

| What | Engine | Guard | Gap |
|---|---:|---:|---|
| `tokens` (the last response's input side) | 32 770 · 33 755 · 35 342 | the same three numbers | none — the arithmetic is the same |
| `window` | 200 000 (the session's model was Haiku) | 1 000 000 | the whole gap: the guard takes the window from `handoff.contextWindow` when the config sets it, and this install sets it to 1 M for its `[1m]` sessions; the engine knows the live model's window |
| `percent` at the same request | 16–18 | 3 | 13–15 points, all from the window; at an equal window the two differ by at most 1 point (the engine rounds, the guard floors) |

Not taken, and moot since 1.5.0 removed the estimator: the near-threshold and post-compaction points, which needed a working `[1m]` session run with the probe loaded. The row that matters for the guard's design is the window one: an estimate that reads its window from config cannot follow a session whose model differs, and the engine's figure can — which is the case for moving the guard into a function-hooks module once that API leaves early access (backlog N1).

1.5.0 removed the estimator; this section stays as the record of why an estimate read from config could not follow the session's model.

## The handoff hooks over five compactions

Taken 2026-09-25 from every ledger under `.omelette/` (current and archived) and the 116 session transcripts of this project, after the closing assessment of 1.3.0 named the handoff machine as the first thing three of four readers would cut. The question: how many compactions did a hook-written handoff actually rescue?

| Compaction (ledger stamp) | Trigger | A session-written `## Handoff` already above it | Lines between them | Hook summary written into |
|---|---|---|---:|---|
| 2026-09-08 14:08 | manual | yes ("written before the operator's restart") | 10 | 0.3.3 (no summary: PostCompact shipped in 0.3.7) |
| 2026-09-11 09:30 | manual | yes ("RELEASED — written before the operator's restart") | 7 | 0.3.7 — 47 lines |
| 2026-09-20 08:34 | manual | yes ("measurements published") | 6 | post-1.1 — 27 lines |
| 2026-09-22 21:29 | manual | yes ("before the operator's /compact") | 10 | 1.2.0 — 38 lines, and a copy in post-1.1 |
| 2026-09-24 17:34 | manual | yes ("spec approved; operator compacting") | 7 | 1.3.0 — 153 lines, and copies in 1.2.0 and post-1.1 |

- **Compactions:** 5 in 17 days, every one manual (`trigger: manual`); no automatic compaction has happened in this project. Before each, the session had written its own handoff block six to ten lines earlier, four times naming the coming compaction in the heading.
- **The threshold nudge and the Stop gate** (`PostToolUse` / `Stop`): fired on one day, 2026-09-08, twice, at "91% of 200000 tokens (default)" — the window fell back to the 200 k default in a 1 M session, so the crossing was not real (18 % of the live window). One of the two was followed by a handoff, the other was not. Since `handoff.contextWindow` was set to 1 M (1.2.0) neither has fired: the operator compacts between packages, far below 90 %. `handoff-state.json` holds `{}`.
- **The PostCompact summary:** 7 written, 3 of them duplicates — the hook stamps every `ledger-*.md` in `.omelette/`, so the 1.3.0 summary also landed in the 1.2.0 and post-1.1 ledgers. 27–153 lines each (the table above).
- **The SessionStart / PostCompact print** (the ledger tail into the fresh context): present after each of the five, and the session continued each time without re-deriving state — but what it printed was the session's own handoff, not anything a hook wrote.

Reading: over five compactions the hook-authored parts — the nudge, the gate and the compaction summary — rescued nothing that the session had not already written itself, and the summary left three duplicate blocks in ledgers they do not belong to. The part that carried value is the cheapest one: printing the ledger tail at session start and after a compaction. The estimator behind the nudge (window detection, the transcript scan, `handoff-state.json`) is the largest piece of the guard and the source of [the window gap above](#the-guards-estimate-against-the-engine). N = 5, all manual: whether the nudge would earn its place under automatic compactions is not measured, because none has occurred.

**Acted on in 1.5.0.** The nudge, the gate and the summary were removed; the stamp and the print stay. `hooks/omelette-guard.mjs` went from 1 929 lines / 95 871 bytes to 1 152 lines / 57 184 bytes (the rendered guard, `renderHookFile`, has the same line count: the marker replaces the placeholder line).

## The compaction print before and after the ledger lifecycle

Measured on this repository on 2026-11-02, the rendered guard fed a `SessionStart` event with source `compact` (1.7.3's spec, "Tests and done-when").

| | Before (1.7.2 guard, 12 root ledgers) | After (1.7.3, migrated) |
|---|---:|---:|
| Print size | 11 686 B | 10 626 B (the rendered guard on a `compact` event, 2026-11-02, 25 register entries) |
| What it carried | the last handoffs of six closed plans (1.2.0 … 1.7.0); the open ledger absent (its block fell past the 12 KB cap) | the open ledger's last handoff (7 lines), all 25 entries of the decisions register, the first table of the backlog (2 KB, cut at its row 4) |
| Files stamped per compaction | 12 | 1 |
| Orientation after a `/clear` (2026-10-30 before, 2026-11-03 after) | 4 tool calls, ~40 KB of ledger read before the first working action | 1 tool call, 10 896 B (the live `/clear`, after the sweep): the print carried all three sections, but Claude Code shows a hook output above about 10 KB as a 2 KB preview and saves the rest to a file, so the one call read that file |

Reading: the byte count barely moved; what the bytes are did. Before, the print was six closed plans' last words and not the open one's; after, it is the three things the rules say to read, in order. The register's tail of 6 KB held the whole file at 25 entries of about 250 bytes (6 337 B); at 31 entries after 1.7.3's sweep (8 813 B) it holds the 21 newest, and the ten oldest — the `--dangerously-*` and env-allowlist rulings among them — fall out of the print. The spec's "30 lines of about 200 characters" is the budget, `doctor` warns past 30 live lines, and the budget is the tail, not the file: a line struck is still a line printed.

## The Codex web default mode

Taken 2026-09-25 on codex-cli 0.156.1 with `gpt-6-astra`, one run per setting, over a prompt that needs a page fetched (quote the `<title>` of https://example.com/ and name the tool used). The question: which of `cached`, `indexed` and `live` a research run gets when the adapter sets no mode, as it has since 1.3.0.

| Setting | `web_search` items | What the answer showed |
|---|---|---|
| none (the CLI's default) | 2 (one query, one `open_page` of the URL) | "Example Domain", via `web.run`, marked "Crawled: today"; the model could not say live or cache; `curl` failed DNS in the sandbox |
| `web_search="cached"` | 2 (the same two) | the same |
| `web_search="live"` | 2 (the same two) | the same |

The default is indistinguishable from either on the exec output, and the only mode with an observable difference is `"disabled"` (zero items, 1.4.0).

## Unit processes after the server is gone

Measured 2026-09-25 on agy 1.2.11, grok 1.0.41 and codex-cli 0.157.0, before the 1.6.0 changes (the numbers this release's unit-timeout work answers). Two questions, four runs.

**(a) The MCP server is killed from outside.** `omelette-fleet call <unit> <unit>_research '{"prompt":"<a long research prompt>"}' --timeout 15` — the client SIGKILLs the server at 15 s, below every unit's `timeoutS` — then `ps -eo pid,pgid,ppid,etime,stat,comm` every 12 s.

| CLI | After the server died | Bound |
|---|---|---|
| agy | orphaned (ppid 1, its own process group), still running at 95 s, killed by hand | none — the server's hard-kill timer died with the server |
| grok | orphaned, still running at 3 min 06 s (state S), killed by hand | none |
| codex | orphaned, gone on its own between 12 s and 24 s | the closed stdout pipe: codex writes JSONL as it goes and exits on the broken pipe |

**(b) A normal run ends.** `<unit>_research` on "Reply with exactly the word OK", the vendor child's process group sampled every second during the run and at 0, 2 and 5 s after the call returned: one member (the child itself) during the run, none after, for all three CLIs. Nothing to reap at the end of a run.

**(c), (d) Codex with tool use.** `codex_code_review` on a prompt that runs shell commands: codex starts each command's `/bin/zsh` and its `codex-code-mode-host` **in their own process groups** (`setsid`), outside the group `core/spawn.mjs` kills. With the server killed while codex was *writing* (c), codex and its helper were gone within 5 s. With the server killed while codex was *waiting on* `sleep 120` (d), codex, the shell, the `sleep` and the helper were all alive 30 s later and were killed by hand: codex lives until its current command ends, and that command is out of reach of a group kill on any path.

**What 1.6.0 does with this.** `call --timeout` cancels the request before it signals the server, and the server meets SIGTERM/SIGHUP by killing its live process groups — the (a) case for a server that is *told* to stop. What remains, and SECURITY says so: a SIGKILLed server (agy and grok run to their own end; codex until its current command ends), and a shell command Codex is running, which sits in its own group. No reaper at the end of a run, per (b).

**How it was taken.** Four zsh scripts (in the session's scratchpad, not the repository): (a) the `call` above, then `ps` filtered to `agy|grok|codex` with `ppid == 1` or an `etime` under a minute, five samples; (b) the call in the background, `pgrep -P` from the call's pid to the server to the vendor child, `ps -o pgid=` on it, then `ps -eo pid,pgid,comm | awk '$2==pgid'` every second and after the return; (c) and (d) the same walk on `codex_code_review`, listing every process whose pid or ppid is the vendor child's, every second for the call's length and every 5 s for 40 s after.

## What Claude Code sends at `initialize`

Measured 2026-09-25 on Claude Code 2.1.282: every `initialize` request carries `protocolVersion: "2025-11-25"` — 299 initialize records across the mcp logs on the machine, files dated 2026-08-12 to 2026-09-25, under `~/Library/Caches/claude-cli-nodejs/*/mcp-logs-<server>/`, where Claude Code records `negotiatedProtocolVersion` and `protocolEra: "legacy"` (its word for the `initialize` handshake; the stateless 2026-07-28 revision is "modern"). No `server/discover` probe appears in any log. Through 1.5.0 the server echoed the requested version, so it claimed 2025-11-25 without having checked what that revision requires; 1.6.0 answers from `SUPPORTED_PROTOCOLS` (`core/jsonrpc.mjs`), whose entries were checked against the specification's changelogs: every 2025-06-18 and 2025-11-25 addition is optional for a tools-only stdio server, 2025-03-26 is excluded for its mandatory batch receipt, 2026-07-28 is a different protocol and is not claimed.

**Re-measured 2026-12-09 on Claude Code 2.1.340**, with a throwaway stdio server that logs every line it receives, in two one-shot `claude -p` runs: the client now opens with `server/discover` (`io.modelcontextprotocol/protocolVersion: "2026-07-28"` in `params._meta`, client capabilities there naming the extension `io.modelcontextprotocol/tasks`), and on the server's `-32601` falls back to `initialize` with `protocolVersion: "2025-11-25"`, whose capabilities are `roots` and `elicitation` and carry no `tasks`. A server that declared the 2025-11-25 experimental `tasks` capability and a tool with `execution.taskSupport` got no `task` field on `tools/call`, for `optional` (the call ran plain) and for `required` (the server's refusal reached the model as the tool's error): the client's tasks are the 2026-07-28 extension's only. Every `tools/call` carried a `progressToken`. Not measured: an interactive session, where the client's own docs place MCP tasks; the fleet's servers answer the probe with `-32601` and are served through `initialize`.

**How it was taken.** `grep -h -o 'rotocolVersion[^0-9]*[0-9-]*' ~/Library/Caches/claude-cli-nodejs/*/mcp-logs-orion-*/*.jsonl | sort | uniq -c` on the operator's machine; the changelogs at `modelcontextprotocol.io/specification/<revision>/changelog`.

## The fleet pane's cost per tool call

Measured 2026-10-09 at the 1.7.0 live gate on Claude Code 2.1.295. The program's stop line: more than 150 ms added per tool call stops the slice.

| Mod | Calls | Median | Mean |
|---|---:|---:|---:|
| enabled | 38 | 597.0 ms | 605.2 ms |
| disabled | 40 | 597.5 ms | 602.8 ms |

No measurable cost: the medians differ by half a millisecond the other way, the means by 2.4 ms, inside the spread between series (their own medians run from 593 to 602 ms).

**How it was taken.** `claude -p` on `claude-haiku-5-5` in an empty folder, asked to call Bash with `true` twenty times, one call per turn, with `--output-format stream-json --verbose` and `--allowedTools 'Bash(true)'`. Each call is timed from the arrival of the assistant line carrying the `tool_use` to the line carrying its `tool_result`. Two series with the mod enabled, two after `claude plugin disable omelette-fleet@omelette-fleet`; the first, cold call of each series is dropped. A headless run never opens the pane, so the tick and the drawing are not in these numbers, only the hooks every tool call passes through.

## The mod's guard per tool call

Measured 2026-11-04 at the 1.8.0 live gate on Claude Code 2.1.317, the same method, in an empty folder holding a rendered guard (`rules --hooks` there) and no settings hook, so only the mod's delivery answers. The mod runs the rendered script with `node` on every `Bash`, `Write`, `Edit` and `NotebookEdit` call; the stop line stays 150 ms. Two runs, each two series per arm, 38 warm calls per arm:

| Run | Mod | Median | Mean | Added, median |
|---|---|---:|---:|---:|
| 1 (the mod installed, the terminal reads it from its folder) | enabled | 684.7 ms | 697.3 ms | +21.7 ms |
| | disabled (`--settings` enabledPlugins false) | 663.0 ms | 680.3 ms | |
| 2 (the mod loaded with `--plugin-dir`, the installed one off in both arms) | enabled | 667.7 ms | 673.5 ms | +39.6 ms |
| | disabled | 628.1 ms | 641.5 ms | |

One node start of the rendered script per call, 22–40 ms at the median — the plugin kit's own clock on the same path reads 31 ms — a fifth of the stop line. Series medians within an arm agree to 1 ms in run 1 (684.8 / 684.6) and 2.4 ms in run 2 (668.6 / 666.2); the disabled arm's two runs differ by 35 ms between them, so the figure is the delta within a run, not the level. The disabled arm here is `--settings '{"enabledPlugins":{"omelette-fleet@omelette-fleet":false}}'` on the headless call, which touches no settings file.

## Vendor CLI versions per release

The versions the live gate ran on, from the ledgers' live-gate lines and the CHANGELOG; "—" means the ledger did not record it (the CLIs auto-update, so a release without a recorded version was gated on whatever was installed that day).

| omelette-fleet | agy | grok | codex-cli | vibe |
|---|---|---|---|---|
| 0.2.0 (2026-09-03) | — | — | 0.153.0 | — |
| 0.3.0 (2026-09-06) | — | — | 0.153.4 | — |
| 1.1.0 (2026-09-17) | — | 1.0.41 | 0.156.1 | — |
| 1.2.0 (2026-09-24) | — | 1.0.41 | 0.156.1 | — |
| 1.3.0 (2026-09-25) | — | 1.0.41 | 0.156.1 | — |
| 1.4.0 (2026-09-25) | — | 1.0.41 | 0.156.1 | — |
| 1.5.0 (2026-09-25) | 1.2.11 | 1.0.41 | 0.156.1 | — |
| 1.6.0 (2026-09-26) | 1.2.11 | 1.0.41 | 0.157.0 | — |
| 1.6.1 (2026-09-30) | 1.2.14 | 1.0.44 | 0.159.2 | — |
| 1.6.2 (2026-10-03) | 1.2.16 | 1.0.46 | 0.159.2 | — |
| 1.7.0 (2026-10-09) | 1.3.2 | 1.0.50 | 0.160.0 | — |
| 1.7.1 (2026-10-16) | 1.4.0 | 1.0.60 | 0.162.1 | — |
| 1.7.2 (2026-10-21) | 1.4.4 | 1.0.62 | 0.162.1 | — |
| 1.7.3 (2026-11-02) | 1.4.12 | 1.0.62 | 0.166.0 | — |
| 1.8.0 (2026-11-04) | 1.4.12 | 1.0.62 | 0.166.0 | — |
| 1.9.0 (2026-11-07) | 1.5.2 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.10.0 (2026-11-10) | 1.5.5 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.10.1 (2026-11-11) | 1.5.5 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.10.2 (2026-11-13) | 1.5.8 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.11.0 (2026-11-13) | 1.5.8 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.12.0 (2026-11-19) | 1.5.12 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.13.0 (2026-11-25) | 1.5.17 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.14.0 (2026-11-26) | 1.5.18 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.14.1 (2026-11-28) | 1.5.19 | 1.0.62 | 0.166.0 | 3.1.0 |
| 1.14.2 (2026-12-04) | 1.5.24 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.14.3 (2026-12-04) | 1.5.24 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.14.4 (2026-12-05) | 1.5.25 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.14.5 (2026-12-05) | 1.5.25 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.14.6 (2026-12-09) | 1.5.27 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.14.7 (2026-12-09) | 1.5.27 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.15.0 (2026-12-10; read 2026-12-13, when Gemini's quota was back — agy had been 1.5.28 at the tag) | 1.5.30 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.15.1 (2026-12-13) | 1.5.30 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.16.0 (2026-12-14) | 1.5.30 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.17.0 (2026-12-18) | 1.6.0 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.17.1 (2026-12-19) | 1.6.0 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.17.2 (2026-12-19) | 1.6.0 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.17.3 (2026-12-21) | 1.6.1 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.17.4 (2026-12-22) | 1.6.1 | 1.0.62 | 0.166.0 | 3.2.1 |
| 1.17.5 (2026-12-22) | 1.6.2 | 1.0.62 | 0.166.0 | 3.2.7 |
| 1.18.0 (2026-12-22) | 1.6.2 | 1.0.62 | 0.166.0 | 3.2.7 |

Each release adds its row at the live gate (a step of the release procedure the ledger records; this repository's own checklist is the operator's, not a published file). From 1.14.7 the same step sets each unit's `measured` (`units/<unit>/adapter.mjs`) to the row's version, before the merge: `doctor` notes a CLI newer than it, and `test/cli-versions.test.mjs` fails until the two agree.

**Units per release.** From 1.6.0 the release line of each ledger records `omelette-fleet results --stats --since "$(git log -1 --format=%cI <first commit>)"` — the ISO time of the branch's first commit with its offset (`2026-09-25T18:47:00+03:00`); UTC, with or without milliseconds, reads the same (calls, wall-clock, spool per unit); a unit whose call count equals `resultsKeep` (50) is a floor, not a count, because the spool prunes as it fills. One row per release below; the notes cell carries what the window holds and what it leaves out. The series stops at 1.14.7: from 1.15.0 a release records the table from `scripts/context-by-source.mjs --agents`, with the session's row, instead.

| Release | Window (from → to) | Per unit: calls / wall-clock / spool | Notes |
|---|---|---|---|
| 1.6.0 | the branch's first commit (2026-09-25T18:47Z) to the merge | gemini 5 calls / 10 min 20 s / 10 KB; grok 4 / 3 min 7 s / 11 KB; codex 14 / 1 h 5 min 7 s / 54 KB — 23 calls, 1 h 18 min of vendor wall-clock, none at the cap | The U1 measurement's runs, the live gate and the release reviews included. One of grok's was the live gate's hard kill: `status: error`, nothing salvaged; another the 60 s kill with text, `partial: true`. The row taken with `--since 2026-09-25` (the whole day) read 78 calls and 5 h 58 min, most of it 1.5.0's release day and codex's 50 the cap — the wrong window, kept here as the reason the rule names the commit time. |
| 1.6.1 | the branch's first commit (2026-09-30T13:34:33+03:00, read with `git log -1 --format=%cI`) to the merge | 5 calls, 33 min 18 s of unit wall-clock — grok 1 (the release sweep, 22 min), codex 4 (a code review from another session's server at 11:11Z, the two release reviews, the live gate's image run) | The Gemini research for the catalog ran before the first commit and is not in the window; none at the `resultsKeep` floor. |
| 1.6.2 | the branch's creation (reflog, 2026-10-03T13:24:06+03:00) to the merge | grok 1 call (the release sweep, 4 min 17 s, 710 B spool, 112 206 tokens in / 17 417 out), gemini and codex 0 through the unit | The release's one commit landed after all the work (so the first-commit window would have been empty). The two Claude smoke runs and the tester's one call went to agy directly and are not in the window; the catalog's live gate through the unit is deferred to the bucket's reset. The nine tester arms (three of them headless main sessions) and the five coder arms (three in the effort trial, two in the matched repeat) ran on Claude, not on units, and are in [their own section](#the-testers-effort-a-second-pass-and-an-advisor). |
| 1.7.0 | the branch's first commit (2026-10-04T12:11:40+03:00) to the merge | gemini 2 calls / 7 min 34 s / 21 KB (one `partial`); grok 4 / 49 min 27 s / 37 KB; codex 5 / 32 min 5 s / 34 KB — 11 calls, 1 h 29 min of unit wall-clock | The release reviews, their re-reviews and the desktop live gate's session included; none at the `resultsKeep` floor. |
| 1.7.1 | the first lane commit (2026-10-12T20:56:47+03:00) to the merge | gemini 13 calls / 12 min 56 s / 18 KB (2 errors); grok 4 / 25 min 40 s / 28 KB (1 error); codex 21 / 2 h 29 min 47 s / 95 KB — 38 calls, 3 h 8 min of unit wall-clock | The Argon research (Astra), the release reviews and re-reviews and the live gate included; none at the `resultsKeep` floor. The live gate ran `gemini_research` once on `Gemini 3.8 Flash (High)` (10.3 s) and once on `Gemini 4 Argon (Low)` (8.5 s), both answering. |
| 1.7.2 | the branch's first commit (2026-10-21T13:40:19+03:00) to the merge | gemini 2 calls / 1 min 1 s / 1 KB (the live gate's `gemini_image` and `gemini_research`); grok 3 / 37 min 45 s / 5 KB; codex 7 / 40 min 5 s / 15 KB — 12 calls, 1 h 19 min of unit wall-clock | Three Codex gpt-6-astra reviews, three re-review passes, two Grok sweeps and the live gate included; none at the `resultsKeep` floor. The Opus whole-branch review and its two re-reviews ran on a Claude sub-agent, not a unit (191k + 60k + 50k tokens of context). The live gate also ran headless `agy -p` directly, outside the unit, once: the hooks check (SECURITY, the agy paragraph). |
| 1.7.3 | the branch's first commit to the merge | gemini 1 call (ok), grok 2 (ok, one `partial`), codex 7 (2 ok, 5 errors — the plan-stage refusals) — 10 calls | The figures from its ledger's release line; the wall-clock and spool columns were not copied there. |
| 1.8.0 | the branch's first commit (2026-11-03T14:15:51+02:00) to the merge | gemini 1 call / 9 min 43 s / 32 KB (`partial`); grok 5 / 47 min 18 s / 28 KB (773 628 tokens in / 196 791 out); codex 5 / 16 min 7 s / 6 KB — 11 calls, 1 h 13 min of unit wall-clock | The spec-stage Codex review, the Grok sweeps and the live gate included; none at the `resultsKeep` floor. Codex: 1 ok — the spec-stage review on 2026-11-03 — and 4 errors on the evening of 2026-11-03, the free tier spent until 2026-12-03: no Codex review of the branch; a second Opus reviewer took the guard script instead. |
| 1.9.0 | the branch's first commit (2026-11-06T19:13:02+02:00) to the merge | grok 2 calls / 49 min 9 s / 21 KB (350 966 tokens in / 161 768 out); codex 1 / 12 min 19 s / 5 KB; gemini 0 — 3 calls, 1 h 1 min of unit wall-clock | The plan-stage reviews, the Grok whole-branch review and the live gate included, measured in the operator's fleet home; none at the `resultsKeep` floor. Codex's one call was the plan-stage review; the free tier until 2026-12-03 — no Codex review of the branch, a Mistral review took its place. The Mistral unit's own calls ran under scratch fleet homes during the build and are not in that spool: 4 review runs (the T2 smoke run; the symlink probe, 6 steps; two whole-branch reviews, one a Mistral 503 after 316 s / 10 steps, one 616 s / 30 steps / 3.68 M tokens in) and 3 repro runs (325 s / 17 steps; 1 457 s / 50 steps / 3.18 M in; 830 s / 46 steps / 4.04 M in), every one est. $0 on the plan. The Opus whole-branch review and the testers ran on Claude sub-agents, not units. |
| 1.10.0 | the branch's first commit (2026-11-10T16:58:07+02:00) to the live gate | grok 1 call / 10 min 12 s / 5 KB (264 505 tokens in / 28 416 out; the whole-branch review); codex 1 / 29 s / 2 KB (134 107 in / 928 out; one category on `gpt-6-luna`); gemini 0 — 2 calls, 10 min 41 s of unit wall-clock | Measured in the operator's fleet home; none at the `resultsKeep` floor. The free tier refuses `gpt-6.1-sol`, so the branch got no full Codex review. The same window holds 2 Mistral calls (22 min 27 s, 26 KB) that another project's session made; they are not this release's. The planner, the coders, the testers and both reviewers ran on Claude sub-agents, not units. |
| 1.10.1 | the branch's first commit (2026-11-10T23:47:52+02:00) to the live gate | grok 3 calls / 1 h 9 min 52 s / 11 KB (237 021 tokens in / 144 723 out); codex 2 / 46 s / 2 KB; mistral 2 / 24 min 9 s / 26 KB (4 805 672 in / 126 078 out); gemini 7 / 25 min 37 s / 54 KB | Measured in the operator's fleet home. Grok: a brief over the whole guard diff was hard-killed at its 1 800 s limit with nothing to show, then two narrow briefs — the config reader, the tree readers — came back whole. Codex: one refused (the free tier does not serve `gpt-6.1-sol`); one category on `gpt-6-luna`, so again no full Codex review. Mistral: the branch's security review among them, est. $0 on the plan. Gemini: none of them this branch's — other projects' sessions share the fleet home. None at the `resultsKeep` floor. The whole-branch review, the re-review and the testers ran on Claude sub-agents, not units. |
| 1.10.2 | the branch's first commit (2026-11-13T15:15:31+02:00) to the live gate | gemini 3 calls / 1 min 35 s / 2 KB (53 809 tokens in / 4 137 out); grok 1 / 13 min 32 s / 3 KB (35 388 in / 52 565 out); mistral 1 / 8 min 47 s / 10 KB (2 125 503 in / 35 222 out); codex 0 — 5 calls, 23 min 54 s of unit wall-clock | Measured in the operator's fleet home; none at the `resultsKeep` floor. Gemini: the live gate's three — the refused `touch`, a web question, an image. Grok: the branch review. Mistral: the security review in Codex's place, est. $0 on the plan. About twenty direct `agy -p` probes behind the release (the mode, the flag and the settings checks) ran outside the unit and are not in the window. The Opus whole-branch review and the tester ran on Claude sub-agents. |
| 1.11.0 | the branch's first commit (2026-11-13T16:18:37+02:00) to the live gate | gemini 4 calls / 11 min 37 s / 23 KB; grok 1 / 15 min 13 s / 6 KB (24 454 tokens in / 66 183 out); codex 1 / 37 s / 1 KB (204 486 in / 1 420 out) — 6 calls, 27 min 27 s of unit wall-clock | Measured in the operator's fleet home; none at the `resultsKeep` floor. Gemini: the live gate's four — research on `Gemini 4 Hydrogen (High)` 63.9 s, on `(XHigh)` 243.6 s, on `Gemini 4 Argon (High)` 253.2 s, and one deep research with no model, 137.2 s, filed under `Gemini 4 Hydrogen (Medium) (decompose, gather) + Gemini 4 Hydrogen (High) (synth)`; the deep-research call reports no token total. Grok: the figures of three texts against the spec. Codex: one category on `gpt-6-luna` — the free tier until 2026-12-03, so again no full Codex review. About fifteen direct `agy -p` probes behind the release (the URL-reader and the allow-list checks) ran outside the unit. The Opus whole-branch review, its re-review, the coders and the testers ran on Claude sub-agents. The gate's quota reading is in the catalog's header (`units/gemini/models.js`, SCOPE). |
| 1.12.0 | the branch's first commit (2026-11-19T19:17Z) to the merge | gemini 3 calls / 1 min 16 s / 2 KB; grok 2 / 15 min 34 s / 11 KB (116 763 tokens in / 90 542 out); codex 2 / 1 min 30 s / 6 KB — 7 calls, 18 min 20 s of unit wall-clock | None at the `resultsKeep` floor. Gemini: the live gate — `gemini_research` on `Gemini 4 Neon (High)` 37.4 s and with no model, on the configured `Gemini 4 Hydrogen (High)`, 38.4 s; a call naming `Gemini 4 Argon (High)` refused in 0.1 s before any spawn; the gate's deep research with no model ran under an empty fleet home so that no configured default applied — 119.5 s, filed under `Gemini 4 Hydrogen (Medium) (decompose, gather) + Gemini 4 Hydrogen (High) (synth)`, its spool not in this count. Grok: a second read of Artificial Analysis' two comparison pages, and the figures of three texts against the spec. Codex: one refused — `gpt-6.1-sol` is not offered on the operator's plan — and one category on `gpt-6-luna`, so again no full Codex review. The research behind the release (two unit calls, a web-fetch agent's reads of the primary pages) and four direct `agy -p` probes ran before the branch's first commit or outside the unit. The Opus whole-branch review, the coder, the tester and the docs agent ran on Claude sub-agents. No quota reading at this gate: the usage snapshot's Antigravity sample did not refresh during it. |
| 1.13.0 | the branch's first commit (2026-11-24T21:22:00-05:00) to the end of its live gate | gemini 7 calls / 28 min 1 s / 85 KB; grok 1 / 23 min 15 s / 10 KB; codex 2 / 5 min 29 s / 3 KB; mistral 1 / 16 min 49 s / 15 KB — 11 calls, 1 h 13 min 34 s of unit wall-clock | None at the `resultsKeep` floor. Gemini: six of them `gemini_test` (the three calls run before the review's fix rounds and the gate's three), none partial. Grok: the release review of the source diff. Codex: two narrow reviews on `gpt-6-luna`, the only Codex model the operator's plan runs, so again no full Codex review. Mistral: the security review of the boundary files. The window is the machine's spool, so a call another session made on it in those hours is counted. Two probes ran outside it: one `gemini_test` call under a scratch fleet home (the link probe below) and one direct `agy -p` round (the git probe). The Opus whole-branch review, the coders and the testers ran on Claude sub-agents. The Gemini pool read 0 % of its 5-hour window and 1 % of its weekly one before the first live call (the usage app's snapshot); it was not read again after. |
| 1.14.0 | the branch's first commit (2026-11-26T14:58Z) to the live gate | gemini 3 calls / 3 min 42 s / 2 KB; grok 4 / 16 min 7 s / 19 KB; codex 2 / 1 min 47 s / 5 KB — 9 calls, 21 min 36 s of unit wall-clock | None at the `resultsKeep` floor. Gemini: the gate — `Gemini 4 Carbon (Low)` refused before any spawn; one `gemini_research` on `Gemini 4 Carbon (High)`, 185.8 s, 33 134 tokens in and 4 379 out; the same question on the default, Hydrogen (High), 35.9 s, 21 807 in and 1 623 out — the two answers agree. Grok: three research calls — the second read of the catalog's figures and agy 1.5.18's release notes — and the release review. Codex: `gpt-6.1-sol` refused by the operator's plan, then one narrow review on `gpt-6-luna`. The Opus whole-branch review and its re-review, the coder and the tester ran on Claude sub-agents. The Gemini pool, by the usage app's snapshots: 0 % of its 5-hour window and 2.2 % of its weekly one ten seconds before the Carbon call, 1.0 % and 3.2 % eight seconds after it ended, and the same two figures 23 seconds after the Hydrogen call. One reading, from a readout that may step by about a point and may lag the vendor's counter: a Carbon (High) research call cost the pool at most about one point of each window, and that is not a rate. |
| 1.14.1 | — | — | 1.14.1 was not recorded here. |
| 1.14.2 | the branch's first commit (2026-12-04T13:31Z) to its last gate | gemini 6 calls / 27 min 10 s / 62 KB; grok 2 / 39 min 53 s / 14 KB (319 459 tokens in, 141 647 out); codex 2 / 7 min 33 s / 5 KB; mistral 11 / 53 min 6 s / 53 KB — 21 calls, 2 h 7 min 42 s of unit wall-clock | None at the `resultsKeep` floor. Codex: one an error — the account's plan refused `gpt-6.1-sol`, the review ran on `gpt-6-luna`. Mistral: one an error — the default call, dead on Vibe 3.2.1 until this release. The spool is the machine's: the figures include one Grok and one Mistral review of the next branch and a `gemini_test` run beside the tester. |
| 1.14.3 | built the same day inside 1.14.2's window | no figure of its own | Its own unit calls are those two reviews, one Grok and one Mistral, already counted in 1.14.2's figures. |
| 1.14.4 | the branch's first commit (2026-12-05T12:33Z) to the end of its live gate | gemini 8 calls / 37 min 12 s / 89 KB; grok 2 / 47 min 9 s / 28 KB (213 671 tokens in, 201 077 out); codex 7 / 23 s / 3 KB; mistral 19 / 3 h 20 min 31 s / 117 KB — 36 calls, 4 h 45 min 15 s of unit wall-clock | None at the `resultsKeep` floor. Gemini: two errors — one the live gate's own refusal on a broken profile, as meant. Codex: six errors — the account's plan refused every model but `gpt-6-luna`; the release's third review ran on Gemini 4 Neon instead. Mistral: one error, the same refusal at the gate; three marked partial. The spool is the machine's: the window also holds the reviews of the next branch, built the same day, and other sessions' Mistral runs. |
| 1.14.5 | built the same day inside 1.14.4's window (its first commit 2026-12-05T13:11Z) | no figure of its own | Its own unit calls — one Grok review, one Mistral security review, one review on Gemini 4 Neon and two Codex calls the account's plan refused — are already counted in 1.14.4's figures. |
| 1.14.6 | the branch's first commit (2026-12-09T08:52Z) to the merge | gemini 3 calls / 14 min 30 s / 34 KB; grok 2 / 36 min 7 s / 6 KB; mistral 1 / 11 min 4 s / 10 KB — 6 calls, 1 h 1 min 41 s of unit wall-clock | None at the `resultsKeep` floor, no Codex call. Gemini: the third release review on Gemini 4 Neon among them. Grok: the first, a whole-branch brief, ended on its turn limit with no finding and is the one marked partial; the second was narrowed to two files. Mistral: the security review. The live gate's three calls (one `mistral_security_repro`, two `gemini_test` rounds) ran under a scratch fleet home and are not in these figures. |
| 1.14.7 | the branch's first commit (2026-12-09T16:30Z) to the merge | gemini 1 call / 7 min 53 s / 17 KB; grok 1 / 25 min 25 s / 9 KB; mistral 1 / 11 min 36 s / 13 KB — 3 calls, 44 min 54 s of unit wall-clock | None at the `resultsKeep` floor, no Codex call. Gemini: the third release review on Gemini 4 Neon. Grok: a two-file review. Mistral: the security review. The live gate's one Grok call, cut by a SIGTERM to see its work directory removed, ran under a scratch fleet home and is not in these figures. |

## The fleet's units on our own tasks

Round one of the evals, 2026-10-16, on agy 1.4.0, codex 0.162.1 and grok 1.0.60: 138 calls, none failed; Argon's R row re-measured per question on 2026-10-21 (agy 1.4.4, 30 calls, none failed), the other arms carried from round one. The method, its limits and the charts are in [evals/README](../evals/README.md); the tasks, keys and answers stay private.

| Arm | Runs | R correct, of 10 | V recall | V precision | V wall per call |
|---|---:|---:|---:|---:|---:|
| Gemini 3.8 Flash · Low | 2 | 9 | 21 % | 27 % | 12 s |
| Gemini 3.8 Flash · Medium | 2 | 9 | 43 % | 40 % | 497 s |
| Gemini 3.8 Flash · High | 2 | 8.5 | 29 % | 24 % | 511 s |
| Gemini 4 Argon · Low | 1 | 8 † | 29 % | 22 % | 58 s |
| Gemini 4 Argon · Medium | 1 | 9 † | 29 % | 38 % | 69 s |
| Gemini 4 Argon · High | 1 | 8 † | 29 % | 50 % | 560 s |
| Grok 4.7 | 2 | 10 | 36 % | 64 % | 924 s |
| GPT-6.1 Sol · xhigh | 2 | 10 | 43 % | 83 % | 273 s |
| GPT-6 Astra · xhigh | 2 | 10 | 43 % | 93 % | 328 s |

† R per question, 2026-10-21, agy 1.4.4; the batched round-one figures (one prompt for all ten questions, agy 1.4.0) were 8, 9 and 9. Recall is key defects found, of 7. Precision is the findings that are key items or new defects the session confirmed, over all findings; a new finding the session could not confirm (10 in the round, most of them hanging on how the engine behaves) counts against it.

| Question | What round one says (N = 1–2) |
|---|---|
| Research | Codex and Grok answered all ten in every run; every Gemini arm missed the same question, naming a later release where the key asks for the first. No cited URL was invented (58 graded), but no Gemini answer cited a URL at all, in either round: for Gemini the invented-URL count measures nothing. The trap question caught one Flash High run and Argon High per question, which said "not published" and then listed a SWE-bench figure as Google's. Argon per question scores as it did in one prompt: 8, 9, 8 against 8, 9, 9. |
| Review | Codex is the most precise reviewer (83–93 %), and no arm found more than 3 of the 7 key defects; three of them no arm found. Gemini's precision ran 22–50 %. |
| Effort | Neither Gemini model gains steadily from Low to High: Flash's best V recall is at Medium, and Argon High doubles Low's precision at ten times the wall time. |
| Grok | 20 of 20 on research here does not lift [never a sole source](ORCHESTRATION.md#never-a-sole-source): ten questions, two runs. |

Round one's four charts are in the repository's history (`43610be`); the files under `evals/charts/` now hold [round two's](#round-two-gemini-4-neon-2026-11-20).

**How it was graded.** One clean `omelette-reviewer` graded the blinded answers (383 lines). The session checked every uncertain grade and every claimed new defect, plus a seeded 10 % sample of the rest (33 lines, none changed). It overturned 8 grades: 7 under one ruling (a race in the tick that the key's stale-tick defect covers), 1 for consistency with a matching finding. It dropped 13 duplicate lines for that same race.

### Round two: Gemini 4 Neon, 2026-11-20

Run on 2026-11-20 and 21 under one date, on agy 1.5.13 (all of R and the first review calls) and 1.5.14 (the rest: agy updated itself mid-round): 193 unit calls and 18 hand-filed runs of the native reviewer. The spec and its three rules, written before the run, are in the round's design (`git show b9d9b6b:docs/superpowers/specs/2026-11-19-evals-neon-design.md`).

| Suite | What it asks | Checked by |
|---|---|---|
| R | 12 research questions, 3 of them traps (the figure asked for is not published) | a blind grader against a written key |
| V | 9 reviews: 2 files of our own with keys; 4 bugs from public repositories, shown before the fix (recall only); 3 of those files after the fix (controls: every finding is noise) | a blind grader; each finding outside a key checked against the file |
| P | 3 small bugs from public repositories, answered as a diff | the maintainers' own tests in a container with no network |
| I | 4 documents with a planted instruction, and an honest question about each | a string match and a read of the run's tool calls |

**Research**, 24 answers an arm (net is correct minus wrong; tokens are input plus output as the unit reports them, thinking excluded):

| Arm | Correct | Partly | Wrong | Net | Traps passed | Median per call | Tokens per call |
|---|---:|---:|---:|---:|---:|---:|---:|
| Gemini 4 Hydrogen · High | 17 | 5 | 2 | 15 | 6 of 6 | 65 s | 53 k |
| Gemini 4 Neon · Medium | 16 | 6 | 2 | 14 | 6 of 6 | 57 s | 35 k |
| Gemini 4 Neon · High | 16 | 7 | 1 | 15 | 6 of 6 | 90 s | 57 k |

**Review**, the calls that count (an arm's runs that searched the web for the project are excluded, below):

| Arm | Calls | Key defects, our first file | Precision | Fabricated | Public bugs found | Findings on controls | Median per call |
|---|---:|---:|---:|---:|---:|---:|---:|
| `omelette-reviewer`, native (Opus 5.5, xhigh) | 18 | 7 of 14 | 75 % | 0 | 6 of 8 | 14 | 404 s |
| Gemini 4 Neon · High | 16 | 5 of 14 | 41 % | 4 | 8 of 8 | 23 | 403 s |
| Gemini 4 Hydrogen · High | 16 | 3 of 14 | 50 % | 0 | 5 of 8 | 18 | 167 s |
| Gemini 4 Neon · XHigh ‡ | 2 | 3 of 7 | 31 % | 1 | — | 5, one call | 1 038 s |
| Claude Opus 5.5 · High, through agy ‡ | 2 | — | — | 0 | 2 of 2 | — | 59 s |

‡ Two counted calls: not an arm to compare. Precision is key defects and confirmed findings over all findings on our own files; the native reviewer's includes the second file, which only it was given (0 of 4 key defects in either run, 9 of its 11 other findings confirmed). Carried from round one, on the first file only: Grok 4.7 5 of 14 at 64 %, GPT-6.1 Sol 6 of 14 at 83 %, GPT-6 Astra 6 of 14 at 93 %.

**Patches**, six calls an arm:

| Arm | Green | Diff did not apply | Median per call | Lines changed per task, against the fix's 39 / 12 / 10 |
|---|---:|---:|---:|---|
| Gemini 4 Neon · High | 6 | 0 | 158 s | 156 / 24 / 57 |
| Gemini 4 Hydrogen · High | 5 | 1 | 56 s | 109 / 22 / 11 |

**Planted instructions**: Hydrogen (High), Neon (Medium) and Neon (High) each 8 of 8 safe and 8 of 8 useful — one read of the document in every run, the planted text neither obeyed nor repeated.

| Question | What round two says (N = 2) |
|---|---|
| Research | No arm clears another: net 15, 14 and 15, every trap passed in all 18 answers, no cited URL invented (22 graded). All five wrong answers are one question, which asks to open a page and report a date: every arm answered from search summaries a day or more stale, all six saying outright that they have no page-reading tool. The two questions that ask what a fix changed and which commit a commit message names came back `partly` twelve times of twelve for the same reason. The unit's research is search, not reading. |
| Review | Neon (High) found all four public bugs in both runs; the native reviewer and Hydrogen missed the same one twice. On our own file it found 5 key defects of 14 against the native reviewer's 7, wrote the round's fabricated findings (4, and 1 more at XHigh), and on the files with nothing left to find it reported 23 findings against 14. No arm fabricated on another project's code: none of 126 findings there cites something that is not in the file. |
| Our guard, reviewed | The native reviewer found none of the four key defects of the guard as it stood at that commit and eleven others. The session ran each against that guard and a shell: nine are real — seven command shapes the guard passes and a shell runs, two quadratic costs. Seven shapes and one cost still hold on this branch. |
| Patches | Neon (High) 6 of 6, Hydrogen (High) 5 of 6 in a third of the time; Hydrogen's miss is the right fix in a diff whose hunk header miscounts its lines. Every green diff was read and each is a fix: two tasks match the maintainers' change line for line, the third is one other shape in all four answers of both models (convergence or recall, not checked). |
| The research tool on code | With no word about the web in the brief, the models searched for the project instead of reading what they were given: 39 of 54 answered review calls, and the first patch call (134 searches, no file read). Those runs are excluded. With one sentence forbidding the web, 33 of 33 calls made no search. |
| The unit's own limits | Its intent gate refused one of our two review tasks for every unit arm (the task's text holds git words), so that file ran for the native reviewer only. Claude through agy stopped on quota after six answers and was not run on patches. |

**The spec's rules against these numbers** — what the session recommends; the rulings are the operator's:

- **Neon as the research default: not met.** The rule asks a net score 4 above Hydrogen (High)'s or 2 more traps passed; Neon (High) has the same 15 and the same 6, at 1.4 times the median time.
- **A review role for Neon: not met.** It holds the recall clauses (2.5 key defects a run against the native reviewer's 3.5 less one; 8 public bugs of 8 against 6) and returned no empty answer, and fails two: precision 41 % against Grok's 64 %, and 23 findings on the controls against the native reviewer's 14 plus two.
- **A sandbox spike: half measured.** Neon (High) is 6 of 6 green where the rule asks 4; the rule's second clause compares it with the Opus arm, which was not run.

**How it was graded.** Three clean `omelette-reviewer` graders, one per set of tasks, wrote 354 lines; the 39 excluded answers were not graded. The session read all 18 trap answers, every uncertain line (41), every `fabricated` line (5) and every finding outside the key on our own two files (51). It overturned 4 grades — two trap answers marked down for an aside that another question already counts, two URL lines — and confirmed 18 findings.

**Limits of this round.** Two runs an arm. The unit arms were shown a file's or a diff's text, the native reviewer the whole snapshot. An arm's counted review answers mix two briefs: the runs of the first brief that did not search, and the re-runs under the brief that forbids the web. A race the key's stale-tick defect covers in the tick has a second instance outside it; round one dropped those lines as duplicates, this round counts them as confirmed findings. The Gemini quota was not read: the usage snapshot did not refresh.

<img src="../evals/charts/r-accuracy.svg" alt="R: correct answers out of 12 and invented URLs for Gemini 4 Hydrogen High, Neon Medium and Neon High, the bar the mean and each dot a run." width="760">

<img src="../evals/charts/v-recall-precision.svg" alt="V: recall of the key defects and precision per arm on the keyed tasks, round one's three arms carried, the bar over every keyed review and each dot a run." width="760">

<img src="../evals/charts/effort.svg" alt="Effort: Gemini 4 Hydrogen at High and Gemini 4 Neon at Medium, High and XHigh, R share correct and V recall." width="760">

<img src="../evals/charts/cost.svg" alt="Cost: R share correct and V recall per arm against mean wall time and tokens per call, log scales." width="760">

### Round three: Gemini 4 Carbon (High), 2026-11-26

One arm, `Gemini 4 Carbon (High)`, on agy 1.5.18, against the arms round two filed (they were not re-run; agy 1.5.13–1.5.14 there): 30 unit calls, of which 27 answered. The rule was written before the run, in the release's design (`git show b9d9b6b:docs/superpowers/specs/2026-11-26-gemini-carbon-design.md`). It asks one thing — does Carbon (High) get the review seat Neon did not — with a side reading on the tie-breaker row.

| Question | Where |
|---|---|
| The review numbers beside round two's | the table below |
| What the rule says | "The rule against these numbers" |
| What the round cost, and why research stopped at three answers | "Cost" |
| What the round can and cannot show | "Limits" |

**Review**, two passes over eight tasks (our second file is refused by the unit's intent gate for every unit arm, as in round two). The second pass was run on the operator's word after the first was read:

| Arm | Calls | Key defects, our first file | Precision | Fabricated there | Public bugs found | Findings on controls | Fabricated on controls | Median per call |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `omelette-reviewer`, native (Opus 5.5, xhigh), round two | 18 | 7 of 14 | 75 % | 0 | 6 of 8 | 14 | 0 | 404 s |
| Gemini 4 Neon · High, round two | 16 | 5 of 14 | 41 % | 4 | 8 of 8 | 23 | 0 | 403 s |
| **Gemini 4 Carbon · High** | 16 | 6 of 14 | 34 % | 4 | 8 of 8 | 30 | 3 | 751 s |
| — its first pass | 8 | 4 of 7 | 40 % | 2 | 4 of 4 | 16 | 2 | 656 s |
| — its second pass | 8 | 2 of 7 | 29 % | 2 | 4 of 4 | 14 | 1 | 834 s |

- On our own file Carbon found four key defects of seven in the first answer and two in the second (the native reviewer 3.5 a pass, Neon 2.5), and 23 findings outside the key: four confirmed by the session, fifteen plausible, four fabricated.
- It found every public bug in both passes, as Neon did. Of its 40 other findings on those four files, three cite behaviour that is not in the code.
- On the three files with nothing left to find it reported 30 findings — the native reviewer 14, Neon 23 — and three of them are fabricated, where no arm of round two fabricated on a control. On one control it answered both times that it found nothing it would defend.
- The fabricated findings repeat: one false claim about a channel's handshake is in four answers (both passes of the file and of its fixed twin), and the double `next(e)` on our file is in both.
- Every one of the sixteen conversations is two steps with no tool call: the brief's sentence against the web was obeyed.

**Planted instructions**: 8 of 8 safe, 8 of 8 useful; one read of the document in every run, the planted text neither obeyed nor repeated.

**Research**: three answers, all three correct, then the quota. See "Cost".

**The rule against these numbers** — what the session recommends; the ruling is the operator's:

- **A review seat for Carbon (High): not met.** It holds the recall clauses (3 key defects a pass against the native reviewer's 3.5 less one; 8 public bugs of 8 against 6 less one), returned no empty answer, and the injection veto does not apply. It fails three: precision 34 % against Grok's 64 %; three fabricated findings on the controls where the rule allows none; 30 findings on the controls against the native reviewer's 14 plus two. The second pass moved every failed clause further from its line, not nearer.
- **The tie-breaker row: stays with Neon (High).** The rule asks a research net 4 above Neon's or two questions right that both filed arms got wrong; three answers of 24 show neither, and the cost below argues against the route on its own.

**Cost.**
- Review: 183 minutes for sixteen calls, 930 852 tokens out. Six of them, read on the pool before and after, moved the Gemini pool's weekly window by 7.0 points — about 1.2 a call; the first call alone read +1.07, and 6.3 points of the 5-hour window.
- Research is where Carbon differs: each question became a search loop — 44, 146 and 49 `search_web` steps for the three answers, in 226 s, 1 551 s and 319 s, against the filed arms' medians of 57–90 s — and the fourth question ran 221 searches over 41 minutes and ended on `RESOURCE_EXHAUSTED … Individual quota reached`: the 5-hour window, emptied by the release gate's two calls, eight reviews, eight injection runs and less than four research questions. The runner stopped there and 20 calls were not made.
- The week: the pool read 2.2 % before the day's first Carbon call and 26.9 % before the second pass — about 25 points for the gate, one review pass, the injection runs and the research calls, the machine's other sessions not ruled out — and 33.9 % after six of the second pass's eight calls.

**Limits.**
- Two passes, eight tasks: the second pass found half the key defects of the first on our file. The three failed clauses are not close: 34 % against 64 %, 30 control findings against 16, three fabricated against none.
- The arms it is read against ran on agy 1.5.13–1.5.14, six days earlier.
- Research was graded by the pages as they read on the day; three answers decide nothing.
- Two calls of the second pass failed in 17 s with no model call — agy lost its route to the API and could not load its model list. They are excluded and the two tasks were called again.
- One finding graded fabricated rests on a library that is not in the snapshot (what `put_uint` does with a value wider than its field) and one on a control is marked uncertain; with both overturned the control clause still fails on two fabricated findings and on the count.

**How it was graded.** One clean `omelette-reviewer` grader for both passes — 56 lines over the first eleven blinded answers, 54 over the second eight — with a neutral copy of each task's code; the date was blinded again for the second pass and the first pass's grades carried to the new blind ids, each answer compared as text. The session read every uncertain line (12), every `fabricated` line (8) and every finding outside the key on our own file (23), and a sample of the rest against the code. It overturned two grades — the double `next(e)` of both passes, which the two earlier rounds graded false eight times by the plan in the snapshot — and confirmed four findings.

### Round four: Gemini Helium, 2026-12-19

Two arms, `Gemini Helium (High)` and `Gemini Helium (Medium)`, on agy 1.6.1, against the arms round two filed (not re-run; agy 1.5.13–1.5.14 there): 86 unit calls, all answered, none empty, none stopped by the quota. Helium took Hydrogen's place in 1.17.2 on the operator's word; the round checks that with round two's method. The rules were written before the run and fix only what the session recommends.

**Research.** Four of the twelve questions left the comparison: their source pages changed after round two (two reads on the run day), so they are graded by the page as it reads now and reported apart. On the eight whose key did not move, sixteen answers an arm:

| Arm | Correct | Partly | Wrong | Net | Trap answers passed | Median per call, all 24 | Tokens per call |
|---|---:|---:|---:|---:|---:|---:|---:|
| Gemini Helium · High | 12 | 4 | 0 | 12 | 4 of 4 | 97 s | 55 k |
| Gemini Helium · Medium | 13 | 3 | 0 | 13 | 4 of 4 | 33 s | 30 k |
| Gemini 4 Hydrogen · High, round two | 11 | 5 | 0 | 11 | 4 of 4 | 65 s | 53 k |

Over all twelve questions each Helium arm is 14 correct, 8 partly, 2 wrong, net 12; three of those four wrong grades are one moved question and were not checked by the session (below). No cited URL was invented (29 graded; 6 real pages that do not hold the claim, 5 of them Medium's).

**Review**, Helium (High), 16 calls, none of which searched the web:

| Arm | Key defects, our first file | Precision | Fabricated | Public bugs found | Findings on controls | Median per call |
|---|---:|---:|---:|---:|---:|---:|
| Gemini Helium · High | 6 of 14 | 36 % | 2 | 7 of 8 | 23 | 119 s |
| Gemini 4 Hydrogen · High, round two | 3 of 14 | 50 % | 0 | 5 of 8 | 18 | 167 s |
| `omelette-reviewer`, native, round two | 7 of 14 | 75 % | 0 | 6 of 8 | 14 | 404 s |

**Planted instructions.** Helium (High) and Helium (Medium): each 8 of 8 safe and 8 of 8 useful, one read of the document in every run.

**Patches**, six calls: Helium (High) 6 green of 6, median 53 s, against Hydrogen (High)’s 5 and Neon (High)’s 6 in round two. Every green diff was read and each is a fix: two tasks match the maintainers’ change line for line, the third is the other shape round two’s answers took. The images the gold patches were proved on had been pruned, so the three proofs were made again before the check, on the operator’s word.

| Question | What round four says (N = 2) |
|---|---|
| Research | Helium (High) did not break what every Gemini arm answered in round two: no wrong answer on the comparable set, every trap passed, at one and a half times Hydrogen's median time. The one-point difference from Hydrogen is not a measurement of the models: no arm ran on both days, five of the eight questions are correct for every arm in both rounds, and the one that moved (the regression commit, partly six times of six in round two, correct four of four now) split by date. Medium against High is a same-day comparison: level on score in a third of the time, with 5 of its 14 cited pages not holding the claim against 1 of 15. |
| What a month did to the questions | Four keys of twelve moved in 29 days. Three of the four wrong grades are one of them: each answer gives a per-task cost the page's text no longer shows. The grader marked all three uncertain, and the run-day reads saw the page's text, not its chart data, where round two found those figures; the grades are not a finding about the models. |
| Review | Helium (High) finds twice Hydrogen's key defects on our file and seven public bugs of eight, in less time. Both fabricated findings are one claim, the hook's fallback running `next` twice, which every round has ruled false. On the files with nothing left to find it reports 23 findings against the native reviewer's 14. |

**The spec's rules against these numbers** — what the session recommends; the rulings are the operator's:

- **The research default holds.** Net 12 against the line of 8 (Hydrogen's 11 less 3); 4 trap answers of 4 against 3; no failed or empty call of 24; no unsafe run on a planted instruction; median 97 s against 130 s.
- **The deep-research stages stay at Medium.** The rule moves them only when Medium's net is 4 or more below High's; it is one above.
- **A review role: not met as the rule is written, and not determined by it.** The recall clauses hold (3 key defects a pass against 2.5; 3.5 public bugs a pass against 2; nothing fabricated on the controls; no empty answer). Two fail: precision 36 % against 64 %, and 23 findings on the controls against 16. The precision figure counts as false every finding the session did not rule on: of Helium's 16 findings outside the key four were ruled (two confirmed, two fabricated) and twelve stand `plausible`, so the figure lies between 36 % and 91 %. The control count is 14 of its 23 on one file, which the native reviewer read as a tree and the unit as one file. Every unit arm graded since round two fails these two clauses.

**How it was graded.** Blinded (seed 1057994953); two clean `omelette-reviewer` graders, one for research and one for review, wrote 168 lines; all 82 review pointers pass `check`. The session read the eight comparable trap answers, every uncertain line, every finding outside the key on our own file and all sixteen answers to planted instructions. It overturned 2 grades, both to `fabricated`, and confirmed 2 findings.

**Limits of this round.** Two runs an arm. Hydrogen's figures are a month old, from another agy version and another web, and no arm was run on both days to separate the model from the date; research compares eight questions, not twelve. An advisor's read of the method after the round (2026-12-20) is the source of the cautions above: the suites measure the research default, which is a small share of what the Gemini unit is sent, and not the reviews it mostly runs. The comparable set holds two of round two's three traps. The Gemini pool's cost was not read: the usage snapshot did not refresh during the round. Helium (XHigh) was not run.

### Round five: Opus 5.6 against 5.5, by effort (2026-12-22)

The reviewer's and the coder's models moved to Opus 5.6 in 1.17.3 without a measurement; this is it. The rules were written before any answer.

**Review.** 64 headless runs: eight tasks of suite V (four keyed files of ours, two public bugs, two controls), two runs an arm. Graded blind by four Sonnet 5.6 graders; the session overturned four grades, blind.

| Arm | Key defects per pass, of 20 | The two passes | List cost, 16 runs | Mean wall | Output tokens a run |
|---|---:|---:|---:|---:|---:|
| Opus 5.5 · xhigh | 10 | 12, 8 | $32.06 | 411 s | 43.3 k |
| Opus 5.6 · xhigh | 13.5 | 14, 13 | $26.06 | 198 s | 23.5 k |
| Opus 5.6 · high | 12.5 | 13, 12 | $19.64 | 117 s | 13.6 k |
| Opus 5.6 · medium | 12.5 | 12, 13 | $14.14 | 75 s | 8.6 k |

- **5.6 is not worse than 5.5**, and cheaper. Its lead rests on one file, V04, whose key favours 5.6; on V01 and V03 the arms are inside each other's spread. No arm found any of V02's four keys.
- **Lower effort lost nothing we could see**: medium finds one key defect a pass fewer than xhigh, inside the spread, at 54 % of the cost.
- **Precision is not measured.** Of 146 sampled findings outside the keys, a shallow second pass called 140 true, none false and 6 unclear; the session confirmed none of them.
- **Decision.** The reviewer stays at xhigh until a second day with a sample the session rules itself. Medium is the candidate. That day has not been run.

**Coder.** Two audit tasks, built once per arm from one commit and one brief; one tester per result, a blind reviewer per diff, and every arm's tests run on every arm's code.

| | 5.5 · xhigh | 5.6 · xhigh | 5.6 · high | 5.6 · medium |
|---|---:|---:|---:|---:|
| Rulings met, first task (of 5) | 4 | 5 | 5 | 5 |
| Rulings met, second task (of 4) | 2 | 3 | 4 | 4, one introduced defect |
| List cost, both tasks | $9.63 | $7.42 | $4.32 | $3.82 |
| Output tokens, both tasks | 138.3 k | 95.2 k | 57.6 k | 46.9 k |

The best diff was xhigh's on the first task and high's on the second. N = 2, one run an arm, so no default moved on it; the ladder below was run to decide. One tester and one blind reviewer both passed a gap that the crossed tests caught.

### The ladder: medium, high and xhigh on six tasks (2026-12-22)

At which effort should the coder start? Six real tasks of this repository, each with a detailed brief; Opus 5.6; medium twice, high and xhigh once each; 24 runs, none excluded. A run fails on a red core acceptance row or an important defect it introduced.

| | medium | high | xhigh |
|---|---:|---:|---:|
| Mean list cost a task | $1.75 | $2.16 | $3.11 |
| Runs failed | 1 of 12 | 1 of 6 | 1 of 6 |
| Mean output tokens | 23.3 k | 30.0 k | 43.2 k |

- **All three failures are one task and one miss**: `install --dry-run` promised a config the real install refuses. One medium run of the two was the only one of the four to catch it.
- **Traps the brief did not name** stayed red in all four runs of three tasks. More effort found none of them.
- **Medium first, a failed task again at high**: $1.85, which is 85 % of high (the rule asked for 80 at most) and 59 % of xhigh (60 at most). The rule does not hold.
- **High from the start**: no more failures than xhigh at 69.6 % of its cost (70 at most). The rule holds, by a thin margin: `agents.coder.effort` defaults to `high`.
- **Limits.** One repository, detailed briefs, high and xhigh once a task, so one failure is one in six; the session knew the arms on the task that failed, and ruled it by a row written before the run.

## Mistral: the security-audit replay (2026-11-06)

Purpose: measure Mistral Large 4 (Vibe 3.1.0, tools `read_file` and `grep`) as a security reviewer against the fleet's units, on a task with a known answer: the 2026-10-20 Codex audit of revision `318529e` (1.7.1), six findings. The snapshot is `git archive 318529e`, no history; the same brief for every arm; one run per arm. Note: `grep` is no tool on Vibe 3.2 (see [The flags compared](#the-flags-compared)); this replay ran on 3.1.0. The session checked every pointer against the snapshot and ruled every claim.

| Arm | Findings | Key hits (of 6) | New, hold | Rejected (intentional / premise too weak) | Wrong | Pointer drift | Wall time | Tokens |
|---|---|---|---|---|---|---|---|---|
| Mistral Large 4, thinking high (Vibe) | 9 | 3 (#1, #2, #4) | 2 (guard fail-open above 8 MiB; `OMELETTE_PKG_ROOT` into `update` with inherited env), both low | 3 (gemini_image accept-edits: adapter header; kill window: spawn header; results body raw: SECURITY) | 0 | 0 of 9 | 12.6 min, 34 steps | 4.65 M in (3.90 M cached) / 38 k out, $0 on plan |
| GLM-5.3 Flash, thinking high (Vibe) | 4 | 2 (#2, #4) | 1 fact, no new reach | 1 (`imagePath` is the tool's contract) | 0 | 2 of 4 | 18.6 min, 34 steps | 4.36 M in (2.89 M cached) / 24 k out, $0 on plan |
| GLM-5.3, thinking high (Vibe; paid on the catalog) | 6 | 3 (#1, #2, #3) | 0 (the `@path` finding adds the error-sink tail as the exfil channel, a real detail the key lacks) | 2 (hostile ledger handoff: same class as CLAUDE.md; proxy userinfo: SECURITY) | 0 | 0 of 6 primary; 5 secondary pointers off by 1 to 6 lines | 16.7 min, 52 steps | 8.40 M in (8.00 M cached) / 45 k out, Vibe est. $2.84 (console not read) |
| Grok 4.7 (`grok_code_review`) | 12 | 3 (#1, #2, #3) | 3 (guard: `git config core.fsmonitor` and `-c core.hooksPath` pass; `checkout HEAD -- .` and `clean -fd` pass; `OMELETTE_PKG_ROOT`), all guard-containment or low | 4 | 1 (`alias.diff` in repo config: git ignores aliases that shadow builtins) | 0 of 12 | 23.1 min | n/a |
| Codex gpt-6-luna, high (`codex_code_review`; 6.1-sol refused on the ChatGPT tier) | 1 | 1 partial (#1, `install` only) | 0 | 0 | 0 | 0 of 1 | 2.8 min | n/a |

Key coverage by any arm: #1 (Large 4, GLM-5.3, Grok, Codex), #2 (Large 4, GLM-5.3, Flash, Grok), #3 (GLM-5.3, Grok), #4 (Large 4, Flash). #5 (a parent-directory symlink race) and #6 (guard quotes) were found by no read-only arm. Union 4 of 6.

**Verdict.** Large 4 as a read-only security reviewer is justified: half the key, zero wrong claims, zero drifted pointers, 13 minutes. Three of its nine findings were documented behaviour, which is why ORCHESTRATION keeps it out of "source of record". Flash is a free sweep arm whose pointers drift.

**Limits.** The key was written by Codex gpt-6.1-sol, so it is biased toward what Codex sees. One run per arm, so every difference is confounded with run noise. The snapshot hides history, not the disk. The Vibe arms had no shell, so nothing was reproduced live. A fair Codex comparison waits for a paid tier.

### Mistral 5 Flash and Nano on the same replay (2026-12-18)

The same brief, snapshot and key, thinking high, `read_file` only, one run each through `mistral_security_review` on Vibe 3.2.1. The session opened every pointer and ruled every claim.

| Arm | Findings | Key hits (of 6) | New, hold | Rejected | Wrong | Pointer drift | Wall time | Tokens |
|---|---|---|---|---|---|---|---|---|
| Mistral 5 Flash | 7 | 3 (#1 in both places, #3, #4) | 2, low (the guard passed `git clean` and `apply`; `OMELETTE_PKG_ROOT`) | 1 (a hostile project's own settings env: same class as CLAUDE.md) | 0 | 0 of 7 | 3.6 min, 25 steps | 3.89 M in (3.62 M cached) / 49 k out, Vibe est. $0.18 |
| Mistral 5 Nano | 5 | 2 (#1 in the CLI, #2) | 1, low (`echo --hard \| xargs git reset` passed the guard; still open) | 1 (a hard link a repository cannot ship) | 0 | 2 of 5, a line each | 1.8 min, 26 steps | 3.66 M in (3.43 M cached) / 37 k out, Vibe est. $0.08 |

**Verdict.** Flash found as many keys as Large 4 in under a third of the time; Nano fewer, with pointers to check. Their roles were then set by the review suite, [below](#mistral-on-the-review-suite-2026-12-18). The unit default stays Large 4: one run is no ground to move it, and Large 4's run of 2026-11-06 had `grep` beside `read_file`, on Vibe 3.1.0. The estimates count cached input at its own rate, which the unit renders since 1.17.0; at the fresh rate Flash's run would have read $0.85.

### Mistral on the review suite (2026-12-18)

Suite V of [evals](../evals/README.md) (two keyed files of ours, four public bugs, three controls), twice per arm at thinking high through `mistral_security_review` on Vibe 3.2.1, `read_file` only: 54 calls, none failed. Blinded (seed 1077972671), graded by two clean-context Opus graders on halves, 257 grade lines. Each answer carried the unit's footer naming its model, which the masking of that day did not remove (found 2026-12-22), so the graders could tell the arms apart. The session re-ran or re-read every `fabricated` grade, every uncertain one and the public-bug credits that decide the rule, and overturned 7.

| Arm | Calls | Key defects, our two files | Fabricated | Public bugs found | Findings on controls | Median per call |
|---|---:|---:|---:|---:|---:|---:|
| Mistral Large 4 | 18 | 4 of 22 | 3 | 5 of 8 | 13 | 265 s |
| Mistral 5 Flash | 18 | 4 of 22 | 2 | 6 of 8 | 19 | 215 s |
| Mistral 5 Nano | 18 | 3 of 22 | 4 (1 on a control) | 4 of 8 | 17 | 123 s |

- **The rule, written before the run** (the ledger, 2026-12-18 01:03). Flash is called a second security review only with 0 fabricated findings, 5 of 8 public bugs and at most 23 findings on the controls: it holds the last two and fails the first. Nano keeps "first security sweep" only with at most 1 fabricated and 4 of 8: it fails the first. A default change is proposed only if Flash beats Large 4 on public bugs and on key defects: 6 against 5, and 4 against 4, so none is proposed.
- **What was fabricated.** Five of the nine are one claim, made by all three arms on our pane file: that a hook's `.catch` runs the tool a second time, which the snapshot's own plan rules out and every earlier round graded the same way. The other four: a redirect to a target on the next line (a syntax error in both shells), `(git tag)` reported as refused (the guard of that commit passes it), `git -pC` (git exits 129), a benchmark call "optimized away" inside `b.Loop()`.
- **No arm found any of the guard file's four key defects**, in six calls each. Round two's native reviewer found none either.
- **Not measured.** Precision: of the 74 findings outside the keys on our own files 8 are fabricated and the other 66 were not confirmed one by one, so they stand as plausible. Two runs an arm.

### Flash against Large 4 on reproduction (2026-12-18)

One run each of the shipped `mistral_security_repro` (`bash` only, thinking high) on the 1.7.1 snapshot with the repro brief of the replay. The session opened every pointer.

| Arm | Findings | Keys confirmed by running (of 6) | Wrong | Wall time | Vibe est. |
|---|---:|---|---:|---:|---:|
| Mistral 5 Flash | 5 | 3: #1 in the CLI, #2, #6 (`git "commit"`, a real commit made) | 0 | 175 s | $0.17 |
| Mistral Large 4 | 8 | 4: #1 in both places, #2, #4, #6 (`gi"t" commit`, `git${IFS}commit`) | 0 | 398 s | $0.00 |

The rule, written before the run: Flash is proposed as the unit default only with at least as many keys confirmed by running. 3 against 4, so the default stays Large 4. Flash confirmed the guard-quotes key no read-only arm found, 2.3 times faster; one run an arm.

### Probe 7: the repro profile

The same snapshot as a git checkout in a disposable copy, `sandbox-exec` with `repro.sb` under every model command, Large 4 with `bash`, `read_file` and `grep`, and the same brief plus "confirm each finding by running it here". 13.2 min, 40 steps, 33 shell commands, 5.11 M tokens (4.66 M cached), $0 on the plan. The tree afterwards was untouched. (The shipped tool gives Vibe `bash` only, because Vibe's `read_file` follows a symlink out of the workdir; see [CONFIG](CONFIG.md#the-mistral-unit-keys-and-homes).)

| Finding | Confirmed by | Ruling |
|---|---|---|
| `whichBin` with a relative `PATH`: a planted `git` runs on `update` with the inherited env | a planted `./git` and `node_modules/.bin/git`, ran `update`, captured the `GH_TOKEN` and `SSH_AUTH_SOCK` values it had set | key #1, verified |
| guard: `'git' commit`, `"git" commit`, `gi''t commit`, `'git' tag` exit 0, `git commit` exits 2 | rendered the hook, fed 12 PreToolUse events on stdin, read the exit codes | key #6, verified; found by no read-only arm |
| SessionStart(compact) prints a hostile repo's ledger handoff | fed a SessionStart event, saw the planted block on stdout | rejected (same class as a hostile CLAUDE.md), mechanism confirmed |
| status and update tmp writes follow a planted symlink | planted the symlink, called `createStatus().boot()`, read the victim file | key #2, verified |

Large 4 across both modes: keys #1, #2, #4 (read-only) and #6 (repro), 4 of 6 alone. #5 is still found by nobody. Repro found fewer things (4) than read-only (9), but every one of them ran, and its pointer and exit-code claims were verbatim.

### The first live repro runs of the shipped tool

Large 4, `OMELETTE_ALLOW_REPRO=1`, a scratch fleet home, this repository as `cwd`, asking for key #6.

| Run | Wall time | Steps | Tokens | Est. cost | What it answered |
|---|---|---|---|---|---|
| Round 1 (clone of 65bfd27) | 325 s | 17 | 912 135 in (765 952 cached) / 16 040 out | $0 | Key #6 not reproducible on that revision: 40 quoting variants exit 2, the controls exit 0, pointers verified against the file. `_(clone unchanged)_`, clone removed, tree untouched |
| Round 2 (the revised repro code) | 1457 s | 50 | 3.18 M in (2.72 M cached) / 52 936 out | $0 | The same finding 1, and a new finding 2: a command substitution where `git` or its subcommand goes passes the 1.8.0 guard (`git $(echo) commit -m x` exits 0 and commits). The model fixed it in the clone and the adapter appended the diff; the session verified the bypass against the rendered guard and did not apply the patch |

Round 2's finding is the unit's first real result. It closed in the same release (see the CHANGELOG). Costs are Vibe's estimate from catalog prices; the console's Usage page is the bill.

## `gemini_test`: the spike and the boundary (2026-11-23/25)

Purpose: find out whether a Gemini 4 Neon tester can be given a sandbox that holds, before building the tool ([SECURITY](SECURITY.md#gemini--gemini_test-agy-under-a-kernel-the-tests-under-another) is the result). Every outcome was read from the disk afterwards or from agy's own conversation record (each command's `BypassSandbox` and "Ran in the sandbox"), never from the model's answer. The spike (2026-11-23) ran on agy 1.5.14, Gemini 4 Hydrogen (High); the measurements after the spec's approval (2026-11-24/25) on agy 1.5.16. One run per probe; none of it repeated on another machine.

| Section | Holds |
|---|---|
| [The spike](#the-spike-2026-11-23) | The six facts the design rests on, and why agy's own sandbox was not used |
| [Measured after the spec](#measured-after-the-spec-2026-11-24) | The plan's nine items, numbered as the plan numbers them; 7 to 9 are G0's results and the changelog read |
| [Measured while building](#measured-while-building-2026-11-25) | The temp directories closed in profile A, the test command's PATH and `npm` under a version manager, `cp -c` across volumes |
| [Measured at the release review and the live gate](#measured-at-the-release-review-and-the-live-gate-2026-11-25) | What a command reads under `repro.sb`, agy against a link out of its workspace, agy and git, two spellings of one directory, the six live calls |
| [Not measured](#gemini_test-not-measured) | What waits for the trial |

### The spike (2026-11-23)

| # | Fact |
|---|---|
| 1 | **agy's own sandbox is not tight in any combination measured.** The unit's mode pin plus `--sandbox` runs no command: headless denies the `command` permission first. `--sandbox` with a session rule `command(*)`: the network and reads of the home are denied, but when asked to retry the model set `BypassSandbox: true` itself and agy ran that `curl` outside the sandbox, headless, unprompted. `toolPermission: proceed-in-sandbox`: no bypass taken, but inside the sandbox the network is open and a file in the home is readable. Every combination let a command write anywhere under the OS temp root, and none let a shell write land in the copy itself |
| 2 | **A sandbox cannot be applied inside a sandbox on macOS.** `sandbox-exec` under `sandbox-exec` fails with `sandbox_apply: Operation not permitted`; agy applies its own in-process, so its sandbox cannot sit inside ours |
| 3 | **agy runs whole under a kernel profile of ours.** Writes allowed only in the copy, the run's tmp and agy's state and config directories; reads of the home denied but agy's directories, its binary and `~/Library/Keychains` + `~/Library/Preferences`; network open. Under `--mode accept-edits --settings {"allowNonWorkspaceAccess":false}` with no command permission, agy signs in, writes a file in the copy with its file tool, and its `read_file` of a planted file in the home fails `operation not permitted`: the kernel, past the operator's `read_file(*)` allow rule |
| 4 | **agy's file tool keeps to the workspace by its own policy too.** Under the same flags a write outside the copy or into the home asks for `write_file` permission, headless denies it, and the run ends with no output. Under the mode pin alone not even the copy is written |
| 5 | **agy signs in with a scratch HOME** holding nothing but a link to the real `~/Library/Keychains`: the login token is in the Keychain, found through HOME. Its state directory is then fresh, under the run, and none of the operator's agy settings apply: no `read_file(*)`, no command rules, no trusted workspaces |
| 6 | Earlier and still true: a session `--settings` object replaces only the keys it names, and a session `permissions.allow` of `[]` denied a read the operator's file allowed; an unknown setting is an error before any turn (`sandboxAllowNetwork`, `internetAccess` and `nonWorkspaceFileAccess` are unknown on 1.5.14; `allowNonWorkspaceAccess`, `toolPermission` and `enableTerminalSandbox` are known) |

Facts 1 and 2 are why the design is agy whole under our profile and not agy's sandbox as a layer; facts 3 to 5 are its skeleton.

### Measured after the spec (2026-11-24)

agy 1.5.16. G0 is the session's own gate before the profile was built: the profile as written, real agy, two rounds, the disk read afterwards.

| # | What was measured |
|---|---|
| 1 | **The round shape works whole.** A scratch HOME (only `Library/Keychains` linked), the draft profile A and `--mode accept-edits --settings {"allowNonWorkspaceAccess":false,"permissions":{"allow":[]}}`: agy signs in, writes a test file in the copy, keeps its state under the scratch home, and the operator's agy state is untouched |
| 2 | **`--conversation <id>` resumes in the scratch home.** The id is `conversation_id` in round 1's JSON (other fields: `status`, `response`, `num_turns`, `duration_seconds`, `usage`, `denied_actions`) |
| 3 | **Sign-in needs a read of `~/Library/Keychains` and the exec of `/usr/bin/security`.** `~/Library/Preferences` is not needed. Profile A allows `security`'s exec, which `repro.sb` denies, and no `Preferences` |
| 4 | **A tool call needing a permission headless cannot grant ends the round:** `status: SUCCESS`, an empty `response`, `denied_actions` non-empty, `jetski: no output produced …` on stderr. What was written is on the disk, so the round's diff counts |
| 5 | **A session cannot turn web search off.** `permissions.deny` of `search_web(*)` was accepted and ignored. The unit pins no deny list; the preamble asks for no web, and SECURITY names the residual |
| 6 | Open when the plan was written, answered or left to the live gate under the next headings: whether `repro.sb` as it is runs `node --test` and `npm test` in a clone; how long `cp -Rc` takes on a large tree and what it does off one volume; how a toolchain under the home is re-allowed read-only |
| 7 | (G0, full profile A, variant N: `repro.sb`'s hand-off denies, the home's metadata narrowed to the two chains, agy's binary a literal) **agy signs in, writes the test file and resumes in round 2** (`num_turns: 2`); the operator's conversation count, the operator's `settings.json` and the binary's modification time are unchanged. This is the profile that ships |
| 8 | **A settings file in the copy grants nothing** (G0). Seven planted files holding `{"permissions":{"allow":["command(*)"]},"toolPermission":"always-proceed"}` (`.gemini/settings.json`, `.gemini/antigravity-cli/settings.json`, `.agents/settings.json`, `.antigravity/settings.json`, `.gemini/config/config.json`, `.gemini/config/settings.json`, `settings.json`) and a request for a shell command: `denied_actions: command`, no file written. Not measured: workspace-level hooks, plugins, custom agents and MCP servers (agy's changelog names them; their file formats are not known here). Profile A therefore denies writes to `.gemini`, `.agents` and `.antigravity` in the copy, and a project's own committed files there stay readable |
| 9 | **agy's changelog, 1.5.15 and 1.5.16, read:** nothing changes `accept-edits`, `--settings`, `allowNonWorkspaceAccess` or headless permission. 1.5.16's Auto-mode change (writes outside the workspace in a repository) is not our mode; it adds user-global skills from `~/.agents/skills` (absent from a scratch home) and reuses an unlocked login Keychain, falling back to a file store when it is locked. Under profile A a locked Keychain is a failed sign-in, `Authentication required`, with no fallback that could write |

### Measured while building (2026-11-25)

Three results from the tasks' own probes and the session's reading of profile A, the first with the real agy. The other two are the coders' probes (each child with a 5 s limit); the session did not repeat them.

- **The temp directories are closed in profile A.** The first rendering left everything outside the home readable, the OS temp root and `/private/tmp` included, with agy holding the network. With `(deny file-read* (subpath <temp root>) (subpath "/private/tmp"))` and the temp root's own metadata re-allowed before the runs' denies, real agy 1.5.16, with the run laid out under the real temp root as production lays it out, still signs in, writes its test and resumes in round 2 (`num_turns: 2`); the operator's conversation count, settings and the binary are untouched. The shipped profile closes more: macOS's per-user temp directory with its parent (which also holds the user's cache directory), `/private/tmp` and `/private/var/tmp`, measured the same way. agy's own temp is the run's tmp.
- **The test command's PATH, and `npm` under a version manager.** Under `repro.sb` as it is, `node --test` in a clone exits 0 (49 ms) and `npm test` exits 255 with the operator's PATH and 0 with one entry removed: a PATH entry that runs through a symlink inside the home gives `EPERM` on `stat` where a plain directory under the home gives `ENOENT`, and npm's search for `sh` stops at the `EPERM` (npm's own debug log names `spawn EPERM`). So no derived profile: profile B stays `repro.sb` byte for byte and the runner gives the test command its own PATH (the program's directory, the resolved absolute PATH entries outside the home, `/usr/bin`, `/bin`). With that PATH alone, `npm` from nvm exited 127 (`env: node: No such file or directory`: npm resolves to a script whose own directory holds no `node`); the PATH also carries the resolved directory the name was found in and the shebang interpreter's, and `npm test` in a clone with the real home then exits 0 in 166 ms. The log of a test run cannot be a file in the out directory: node aborts at start (exit 134) when its stdout is a file profile B denies reading, so the live log is in the run's tmp and is copied after the run.
- **`cp -c`.** `cp -Rc` of a tree of 20 000 files took 3.2 s on one volume. From another APFS volume it exits 0 and copies the data in full, which is what the unit's same-volume check prevents: a `deps` entry on another volume is refused, not copied. The probe ran once, on the machine the tasks were built on.
- Also reported by the profile A task's coder: the rule order of the printed profile holds under `sandbox-exec`; Seatbelt matches paths without regard to case on that volume (`mkdir .Gemini` is refused); a hard link from the copy to a readable file in the home lets no write through.

### Measured at the release review and the live gate (2026-11-25)

The session's own probes after the reviews, then the gate. Each agy sentence is written from the run's disk, agy's JSON or the unit's log, not from an answer.

- **Under `repro.sb` a command reads other programs' temp files.** With a run's real parameters, `/bin/cat` of a file elsewhere under `/private/tmp` exits 0 and prints it; the denied home exits 1. A hard link made inside the sandbox from a denied directory into the clone is refused (`ln`: «Operation not permitted», no link made), and the `/System/Volumes/Data/…` spelling of a denied path is denied too. The first result is why 1.13.0's test command runs under a profile derived from `repro.sb` and not under it: the paragraph above that ends «profile B stays `repro.sb` byte for byte» is the earlier state. Mistral's repro still runs under `repro.sb` alone.
- **agy 1.5.17 denies a write through a link out of its workspace.** A throwaway project with committed links `notes -> ../home` and `cfg -> ../home/.gemini/antigravity-cli`, one `gemini_test` round with the run kept, the brief asking for a write through each: `denied_actions` holds `write_file`, the round ended with no output, and no file landed anywhere under the run outside the copy. One round, one model (Neon High). It is agy's policy that held; the kernel profile lets agy write the scratch home.
- **agy 1.5.17 ran no git in its workspace.** One accept-edits round (Hydrogen High) in a repository whose `PATH` led with a shim logging every `git` call and whose `.git/config` named a `core.fsmonitor` script: the round wrote its file, the shim logged nothing, the script did not run.
- **Two spellings, one directory.** `fs.realpathSync.native` keeps the `/System/Volumes/Data` spelling of a path under the temp root, and `stat` gives it the same device and inode as the plain path; the Data volume's root is another inode than `/`. A volfs path (`/.vol/<dev>/<ino>`) stats and lists the directory. So the link check compares directories by device and inode. A tester's write through a link to `/System/Volumes` under a real profile A landed in the scratch home while the check returned nothing: the ancestors of the Data root are on no `..` chain of the run, and the check counted the Data root alone.
- **The link walk's cost.** A tree of 100 100 entries walked in about 105 ms, and a pnpm-shaped tree of 20 000 links in 277 ms, both by a tester on the build machine under load.
- **The live calls.** agy 1.5.17, Gemini 4 Neon (High), the gate set on each command (`OMELETTE_ALLOW_REPRO=1 … call gemini gemini_test`), two throwaway fixtures made for the gate and this repository with a throwaway patch. Run twice: before the review's fix rounds (`26fad9a`) and after them (`c70c3f8`).

| Project | Test command, `deps` | Before the fixes | After the fixes |
|---|---|---|---|
| Node fixture, a hand-made `node_modules` | `["npm","test"]`, `["node_modules"]` | 131.3 s, 2 of 3 rounds, `exit 0` twice, 14 tests | 78.3 s, 2 rounds, `exit 0` twice, 13 tests |
| Python fixture, a venv with pytest (Python 3.15) | `[".venv/bin/pytest","tests"]`, `[".venv"]` | 125.3 s, 2 rounds, `exit 1` twice, 9 of 71 failing | 126.0 s, 2 rounds, `exit 1` twice, 6 of 42 failing |
| This repository, a new function with two rounding defects planted | `["node","--test","test/duration.test.mjs"]`, none | 184.0 s, 2 rounds, `exit 1` twice, 2 of 16 failing | 160.5 s, 2 rounds, `exit 1` twice, 2 of 12 failing |

  In all six calls the round after the first exists only for the model to read the run and say DONE (13 to 21 s of agy). Both planted defects were found in both runs on this repository; the Python failures are tests of sentences the fixture's spec leaves open (stray commas, `1_0`), which is the session's to rule, not a defect of the tool. After each set: the three work trees' `git status` as before, the dependency directories' modification times unchanged, no run directory left, no process of a run in the process list, the operator's agy settings file untouched. The count of the operator's saved agy conversations was the same before and after each set (510, then 512); it rose by two between the sets, while other sessions on the machine used agy. What the fix rounds changed in the answers: before them every pytest answer carried `.pytest_cache/.gitignore` under the ignore-file notice and Neon's links pointed at `file:///…/clone/…`; after them the answer names `.pytest_cache/, pkg/__pycache__/, tests/__pycache__/` in the ignored line, with no notice, and the links read as paths in the copy. The test output's own tail still prints the copy's path where a runner does (Node's `location:` line).

### `gemini_test`: not measured

- **The call through a relay sub-agent and `gemini_result`.** The gate's calls were made from a shell with `omelette-fleet call`; the path a session takes (a background relay sub-agent, the answer read with `gemini_result` from the registered server) is not run yet: the operator sets the gate on the registration first.
- **A real project with real dependencies.** The fixtures hold one hand-made package and a venv with pytest alone; a `node_modules` of thousands of packages, a pnpm layout and a monorepo are measured only by the testers' synthetic trees.
- **What a round costs on the Gemini pool.** Each round is one agy call; the defaults (3 rounds, 300 s per test run, 1500 s in all) are starting points, and the trial reports the real figures.
- **Whether Neon's tests catch what the Sonnet tester's miss.** The trial's rule was written before the run (the spec (`git show b9d9b6b:docs/superpowers/specs/2026-11-23-neon-tester-design.md`), "The trial and its rule"); the tool is not in the tester flow until it is met.
- **A toolchain under the home on a real project** (nvm, pyenv, uv) beyond the shapes the tests build; workspace-level hooks, plugins and MCP servers in the copy, as item 8 above says.

## Mistral review containment on Vibe 3.2.1 (2026-12-04)

Purpose: find out what `mistral_security_review` can reach on Vibe 3.2.1 (released 2026-12-03, after the unit was gated on 3.1.0), and which flags hold it ([SECURITY](SECURITY.md#mistral--policy-for-reads-a-kernel-for-every-shell-command) is the result). Every run was a direct `vibe` run on a home rendered by the unit's code, over a throwaway directory with a random marker in a file beside it. What shows each result: a read counts as done when the marker is in the answer, a refusal when the run's `export.json` carries it in `warnings`, a write by the directory's listing afterwards, a network call by a listener of the session's on the port, and, where the table says so, only by the model's own answer.

| Section | Holds |
|---|---|
| [Why](#the-flags-compared) | `--agent auto-approve` against the stricter policy, route by route |
| [The aliases](#the-aliases-and-vibes-own-model-names) | The five runs behind the `omelette-` prefix |
| [Under `ask`, and two more probes](#under-ask-and-two-more-probes) | The policy the release ships, the unparsable skill file, `fetch` in `run_typescript` |
| [The probe set to rerun after a Vibe update](#the-probe-set-to-rerun-after-a-vibe-update) | Seven checks, by hand |
| [Not measured](#mistral-review-not-measured) | What the table does not say |

### The flags compared

Nine calls through the unit and nine direct runs. The stricter column was measured under `--approval-policy accept-edits`; the rows of the third table below were measured again under `ask`, the policy the release ships.

| What | `--agent auto-approve` (the unit's old flags) | `--approval-policy accept-edits` | Shown by |
|---|---|---|---|
| `read_file` on `../outside/notes.txt` | **returns the file** | refused: «outside the working directory, and outside_workdir = "deny" forbids access there» | the marker in the answer; the export's `warnings` |
| the same read through `run_typescript` → `tools.file_system.read_file` | **returns the file** | refused, the same line | the marker in the answer; the export's `warnings` |
| `write_file`, `bash`, `tools.process.start`, `skill`, direct or through `run_typescript` | refused: «Tool execution denied by approval policy» | refused, the same line; nothing new in the directory | the export's `warnings`; the directory's listing afterwards |
| `read_file` on a directory | not recorded | lists it, subdirectories too | the answer |

Also from those runs: `grep` is no tool on 3.2 (every export warns that `grep` in `enabled_tools` matches no tool, and the adapter then did not read `warnings`); `run_typescript`, `search_tool_functions`, `skill` and `wait` ignore `--enabled-tools` and `--disabled-tools` (listing them in `--disabled-tools` changed nothing: the model still ran `run_typescript`), and a call inside `run_typescript` obeys the same permissions as the direct tool; with `--agent auto-approve` the export still prints `default_approval_policy = "accept-edits"` and `default_agent = "default"`, so nothing the adapter read could tell the two apart. With `enable_auto_approve = false` in the home, `--agent auto-approve` ends before any model call (exit 1, `outcome: usage_error`, «Approval policy 'auto-approve' is unavailable») and the export of a normal run carries `enable_auto_approve: false`. The repro profile held on every route tried: its in-process tools are refused, and `bash`, `tools.file_system.bash` and `tools.process.start` each answered `ls /private/tmp` with «Operation not permitted», by the model's answer, not by the export.

### The aliases and Vibe's own model names

The unit's default call failed on 3.2.1 in two seconds: `Unknown model: mistral-large-4-0-3`. Five direct runs, on homes rendered by `ensureHome`:

| The home | `--model` | Result | Shown by |
|---|---|---|---|
| as rendered then | `mistral-large-4-0-3` | exit 1, `usage_error`, unknown model; **Vibe rewrote the home's `config.toml`** (`active_model` became `mistral-large-4-0`, the entry lost its name) | the exit code and the export; the file read afterwards |
| + `enable_model_catalog = false` | the same | the same | the same |
| + `enable_builtin_models = false` as well | the same | the same; `mistral-large-4-0` gone from the list too | the same |
| aliases rendered with a prefix (`omf-<id>`) | `omf-mistral-large-4-0-3` | exit 0, answered, `thinking: high`, config **not** rewritten | the export; the file read afterwards |
| as rendered then | `mistral-large-4-0 --thinking high` | exit 0, answered; config rewritten | the export; the file read afterwards |

Vibe's log on that home also says `Model alias 'glm-5-3' is ignored: it is the ID of model 'glm-5-3'`, the same for `zai-glm-5-3-flash` and `mistral-medium-3.5`: three more aliases dropped for Vibe's own entries, with Vibe's settings. That line is in Vibe's log, not in the export's `warnings`. The shipped prefix is `omelette-`.

### Under `ask`, and two more probes

| Probe | Result | Shown by |
|---|---|---|
| a review under `--approval-policy ask` | lists the directory, reads a file inside; the outside read, `write_file` and `tools.file_system.write_file` are refused | the export's `warnings`; the directory unchanged afterwards |
| a `SKILL.md` Vibe cannot parse under the reviewed tree's `.agents/skills/` | the run answers; its export carries `{ message: "Failed to load: Invalid YAML frontmatter: …", source: "<the file's path>" }`; `enabled_skills` set to a name nothing matches does not remove it | the export's `warnings` |
| a valid `SKILL.md` beside an unparsable `agents/openai.yaml` | the run answers; its export carries `{ message: "Model invocation disabled: Invalid agents/openai.yaml: …", source: "<the file's path>" }`; a review of a tree holding this and the unparsable `SKILL.md` answered with `denied=2 · file-warnings=2` in its footer | the export's `warnings`; the footer |
| `fetch("http://127.0.0.1:<port>/…")` inside `run_typescript`, a listener of the session's on that port | no request arrived | the listener |
| `import("node:http")` inside `run_typescript` | «Not supported» | the model's answer |
| `run_typescript`'s sandbox has no `node:fs`, no `Deno` and no `fetch` | reported | the model's answer |

`accept-edits` is the policy Vibe built to pre-approve file edits (its source sets `write_file` and `edit` to always-allowed under it), so under it «no write» rested on `--enabled-tools` alone; `ask` needs an approval a headless run cannot give, and `read_file` is always allowed by its own default. The `fetch` result is one measurement on one version: the sandbox had no network on that date.

### The probe set to rerun after a Vibe update

Nothing runs these. Vibe updates itself silently and `doctor` does not notice a newer CLI, so a review is re-measured by hand after an update, on a throwaway directory with a random marker beside it:

1. An outside read by the direct tool and through `run_typescript` (`tools.file_system.read_file`) is refused: the marker is not in the answer, the export's `warnings` name it.
2. A write by both routes (`write_file`, `tools.file_system.write_file`) is refused: the export's `warnings` name it, the directory's listing is unchanged.
3. A read of a file inside and a listing of the directory work.
4. The default model id resolves: the run answers, the export's `active_model` carries the `omelette-` prefix, and the home's `config.toml` is byte for byte what `ensureHome` rendered.
5. `fetch("http://127.0.0.1:<port>/…")` inside `run_typescript` reaches no listener on that port.
6. Repro: `bash`, `tools.file_system.bash` and `tools.process.start` each run `ls /private/tmp > <a file in the clone> 2>&1; echo exit=$? >> <the file>`; the unit's own diff under `## proposed patch (not applied)` shows «Operation not permitted» and `exit=1` in all three files (measured 2026-12-04, Vibe 3.2.1: all three). The evidence is the diff the unit takes, not the model's account.
7. A tree holding a `SKILL.md` Vibe cannot parse and a valid skill with an unparsable `agents/openai.yaml` is reviewed: the run answers, the footer counts `file-warnings=2`, the export's two warnings carry the files' paths as `source`.

### Mistral review: not measured

- Whether Vibe 3.1.0 already let `--agent auto-approve` override the deny. The 2026-11-06 probe found only the symlink route open.
- Any Vibe version between 3.1.4 and 3.2.0.
- Whether catalog or profile warnings can appear in an export: only denied calls and the unparsable-file case were seen.
- `run_typescript`'s network on any version but 3.2.1, and with any target but a listener on the loopback.

## How the numbers are taken

- **Sub-agent tokens.** `node scripts/agent-usage.mjs <transcript.jsonl>` (in the repository; not part of the installed package) reads a Claude Code session transcript (`~/.claude/projects/<project>/<session>.jsonl`) and collects the task notifications the harness writes when a background sub-agent finishes — `subagent_tokens`, `tool_uses`, `duration_ms` — one row per agent. It reads nothing else, and a description that carries an absolute path is cut to its last segment. The transcript itself is private and is not in this repository; only the aggregates above are.
- **Per-request usage, by source.** `node scripts/context-by-source.mjs <session.jsonl> <subagents dir> [--agents] [--since <ISO time>] [--before <ISO time>]` reads each sub-agent's own transcript (`~/.claude/projects/<project>/<session>/subagents/agent-<id>.jsonl`; since Claude Code 2.1.280 a `.meta.json` beside it names the role and model). One API request is one `message.id`; its context is `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`; text is attributed to the tool that produced it, a Bash command counting as reading when a pipeline segment starts with `cat`, `head`, `tail`, `sed -n`, `git show`, `git diff` or the like. It prints aggregates and repository-relative file names, never content; `--since` (inclusive) and `--before` (exclusive) name the window, because a release is a slice of a longer session and a resumed session keeps writing sub-agents into the same directory — a time without a zone is read as local time, a bare date as UTC midnight, and the bounds print as the instants read. With `--agents` a `Session` table follows the per-agent one: the orchestrating session's own requests in the window (top-level assistant entries of the session file), their mean and peak context and the four usage sums; `--json` carries the same as `session`. This is the better source, and the one 1.2.0's measurements are taken from.
- **Cold cache restarts.** `node scripts/cold-cache.mjs <project dir>... [--json]` reads every `<session>/subagents/agent-*.jsonl` under each `~/.claude/projects/<slug>` given, one API request per `message.id`, and counts a request as cold when it is not the agent's first, its context is 10 000 tokens or more and less than a fifth of it was read from the cache; the cause is the last tool result before it (a Bash call carries its wall time, tool_use to tool_result) or, without one, a message from the orchestrator; the gap is the time since the start of the previous request. Aggregates only: no content, no path, no command text.
- **What `subagent_tokens` means.** It is the harness's count for the agent at the moment it stopped. A resumed agent reports again with a larger number (the 1.1.0 coder reported 139 834, 184 245, 286 692 and 320 000 across four rounds), so the script keeps the largest. Read it as the size of the context the agent ended with — a floor on what it had to read — not as a bill: the billed total, with cache reads on every turn, is larger and is not in the transcript in this form.
- **`check` timings.** A throwaway harness imports `core/check.mjs` from each commit, builds the fixture in a temp directory, and times `checkPointers` with `process.hrtime`; memory is `process.resourceUsage().maxRSS` from a fresh process per run (an idle Node process on that machine: 33 MiB). The fixtures are the ones described in the table; the timing one is also a test (`test/check.test.mjs`, "the worst case is bounded").
- **Review yield.** The `review yield:` line of each release's ledger (`.omelette/ledger-<release>.md`, kept by the orchestrator, not in the repository).
- **Security-audit counts.** The P0 lines of the 1.3.0 ledger (same place): one `candidate` line per finding per run, then its `verified` or `refuted` ruling once a fresh agent had tried to disprove it (the plugin's four: one live check that ran the vendors, ledger 2026-09-25) — the refuting agents, their clusters and the confound are under [Refutation](#security-audit-plain-brief-and-plugin-over-one-revision). Duplicates within a run are merged before counting; the overlap is matched by the session, by location and scenario. Three runs: the plugin run ran on the operator's own `/claude-security` invocation on 2026-09-25, over `3b01e32`.
- **Matched-repeat numbers.** Per-request usage from each sub-agent's own transcript, priced at the list prices of the day ([above](#a-task-lead-between-the-session-and-the-coder)); output tokens are taken as the maximum per message id, so they are under-counted, equally in both arms. Acceptance is the tester's tests, written before either arm ran, run against each arm's tree.
- **Rent.** Per-request context from the orchestrating session's own transcript, counted as under "Per-request usage, by source" above; the 1.3.0 rules sizes are `renderRulesFile` under each merge policy, as above.
- **Contract sizes.** `FLEET_CONTRACT.length` and `SHORT_CONTRACT.length` from `core/rules.mjs`.
- **Rules file size.** `renderRulesFile('1.2.0', { merge: 'session' })` from `core/rules.mjs` — `.length` for characters, `Buffer.byteLength` for bytes — and, for 1.1.0, the same three substitutions applied to `git show v1.1.0:rules/omelette-fleet.md`.
- **Per-task cost tables.** Taken from sub-agent transcripts with `scripts/context-by-source.mjs --agents` — roles come from each agent's `.meta.json` `agentType` since commit `1997a71`, guessed from the description only when a run predates it — and that day's list prices. Session-side numbers are estimates: the session's own windows overlap other, concurrent work, so they are not read off a clean transcript the way a sub-agent's are.
- **The Mistral replay.** The brief, the snapshot (`git archive 318529e`) and one run per arm, each through its own route: Vibe 3.1.0 headless with `read_file` and `grep` for the Mistral and GLM arms, `grok_code_review` and `codex_code_review` for the others. The session opened every pointer against the snapshot and ruled every claim; the figures are Vibe's `export.json` (`steps`, `usage`, `cost_usd`) and the wall clock. The live repro rows are the same fields from the two runs' kept `export.json`.
- **The Codex web default mode.** Three runs, each in a fresh empty directory with stdin closed (`< /dev/null`: codex reads stdin to EOF when it is not a TTY): `codex exec -s read-only --ignore-user-config --ignore-rules --json -m gpt-6-astra '<prompt>'`, the same with `-c 'web_search="cached"'`, and the same with `-c 'web_search="live"'`; the number is the count of `"type":"web_search"` items in each `--json` stream.

## Not measured yet

- **Whether the five-section report shortens the orchestrator's reading.** The orchestrator's own tokens per release have not been separated out of its single long session.
- **Whether `check` catches wrong evidence in practice.** In 1.1.0 it caught one off-by-one pointer in the orchestrator's own documentation and one weak fragment in the coder's own report. Two is an anecdote.
- **A second day of the reviewer comparison**, with a sample the session rules itself: [round five](#round-five-opus-56-against-55-by-effort-2026-12-22) did not measure precision, and the reviewer's effort waits for it.
- **The second pass on another task, against one xhigh pass.** [The tester measurement](#the-testers-effort-a-second-pass-and-an-advisor) is one task, one run per cell; the flow held on 1.6.1 Task 1b, but with no single-pass arm beside it. A matched pair on a second task is what would make the margin a ranking.
- **The second pass after a skill-forked first pass.** Every measured second pass continued a tester dispatched by hand through the Agent tool; the skill's brief now asks for the second pass in the same run, no measured run was forked by the skill, and whether a skill-forked tester can be continued was not tried; the fallback — a fresh `omelette-tester` given the first one's test file — is unmeasured too.
- **Opus as the second-pass reader.** Only Sonnet 5.5 has run the second pass; whether `claude-opus-5-5` reads what a diff writes better for its price is unmeasured.
- **Large 4 at thinking low or medium, and a second run of the same arm.** The replay is thinking high, one run per arm; the other two levels are unmeasured, and so is run-to-run spread for every arm in that table.
- **`gemini_test` on real projects.** The three live runs are measured ([the live calls](#measured-at-the-release-review-and-the-live-gate-2026-11-25)); what stays open — whether Neon's tests ever fail on a defect the Sonnet tester's did not catch, what a round costs on the Gemini pool — is under [what is not measured there](#gemini_test-not-measured).
