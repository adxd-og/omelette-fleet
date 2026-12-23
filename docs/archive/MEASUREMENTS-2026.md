# Measurements, archived

Sections moved whole out of [MEASUREMENTS](../MEASUREMENTS.md), whose map still lists them: they decided something that is built, or measured a version that is gone. Nothing here is updated.

| Section |
|---|
| [Planning cost before the scout map](#planning-cost-before-the-scout-map) |
| [check before and after its reviews](#check-before-and-after-its-reviews) |
| [Security audit: plain, brief and plugin over one revision](#security-audit-plain-brief-and-plugin-over-one-revision) |
| [Rent and the rules file, 1.2.0 to 1.3.0](#rent-and-the-rules-file-120-to-130) |
| [Planning cost with the scout map](#planning-cost-with-the-scout-map) |
| [A task lead between the session and the coder](#a-task-lead-between-the-session-and-the-coder) |
| [The guard's estimate against the engine](#the-guards-estimate-against-the-engine) |
| [The handoff hooks over five compactions](#the-handoff-hooks-over-five-compactions) |
| [The compaction print before and after the ledger lifecycle](#the-compaction-print-before-and-after-the-ledger-lifecycle) |
| [The Codex web default mode](#the-codex-web-default-mode) |
| [Round two: Gemini 4 Neon, 2026-11-20](#round-two-gemini-4-neon-2026-11-20) |
| [Round three: Gemini 4 Carbon (High), 2026-11-26](#round-three-gemini-4-carbon-high-2026-11-26) |
| [gemini_test: the spike and the boundary (2026-11-23/25)](#gemini_test-the-spike-and-the-boundary-2026-11-2325) |

## Planning cost before the scout map

All five releases' planners ran on the `opus` alias, which resolved to `claude-opus-5` on the Claude Code of the time; the table predates the rule that every row names its model.

Until 1.1.0 every package of a release got its own planner, and every planner read the modules it needed from scratch. These are the planners of five releases, as reported by the harness when each finished (what the number means: [below](../MEASUREMENTS.md#how-the-numbers-are-taken)).

| Release | Planners | Tokens, each | Tokens, total |
|---|---:|---|---:|
| 0.3.3 | 5 | 284 997 · 260 588 · 264 294 · 224 462 · 221 964 | 1 256 305 |
| 0.3.4 | 3 | 376 924 · 236 573 · 256 314 | 869 811 |
| 0.3.5 | 3 | 243 803 · 233 836 · 280 078 | 757 717 |
| 0.3.6 | 1 | 439 485 | 439 485 |
| 0.3.7 | 4 | 343 286 · 221 426 · 310 616 · 365 127 | 1 240 455 |
| **All** | **16** | mean 285 236 | **4 563 773** |

Planning is the second largest sub-agent cost of the project ([by role](../MEASUREMENTS.md#sub-agents-by-role)), and in 0.3.3 and 0.3.7 four or five planners each loaded much of the same `core/`. That repetition is what [the scout map](../ORCHESTRATION.md#the-scout-map-when-a-fresh-planner-needs-one) is aimed at.

**After:** 1.2.0 was the first release planned from a scout map — the rows are under [Planning cost with the scout map](#planning-cost-with-the-scout-map), taken the same way.

## `check` before and after its reviews

`omelette-fleet check` went through three release reviews and three fix rounds inside 1.1.0. Two of the findings can be put on a clock; both rows below were taken on one machine (Apple M1 Pro, Node 20.19.5), with the module as it stood before the fixes (commit `b76e8af`) and as released (`v1.1.0`), on identical fixtures.

| What | Before | After | Note |
|---|---:|---:|---|
| Worst case a reviewer built: 2000 pointers whose fragment is nowhere, into one 2 MiB source-like file | 27 597 ms | 169 ms | The first version normalised every line of the target once per pointer; the released one holds one normalised representation per target and searches it with `indexOf`. |
| Peak resident memory, 16 newline-heavy 2 MiB targets | 221 MiB | 213 MiB | **Not improved.** The peak is the transient split of one target into a million lines, not the cache. What changed is that the cache budget now charges what it really keeps. A lower peak would need the representation built without the split; nobody has done that. |
| `.git/index` rewritten by a run on a stamped map with a stat-dirty file | yes | no | A read-only command was writing. Found by a reviewer from git's source, reproduced by hashing the index before and after, closed by `-c diff.autoRefreshIndex=false`. The price: a touched-but-unchanged file reads `stale`. |
| A pointer whose fragment is one character | `ok` | `weak` (fails) | Evidence that proves nothing no longer passes; neither does one true pointer repeated to reach `--require`. |

## Security audit: plain, brief and plugin over one revision

Two runs over the same revision, `d7180b2` (v1.2.0), on 2026-09-24: Codex with no method (the control), and Codex with the whole brief SECURITY describes under [How this package is audited](../SECURITY.md#how-this-package-is-audited) — the trust-class table, the attacker model, the refutation gate with the Trail of Bits links, and Cloudflare's core discipline, trust-class section and validation rules. Both on `gpt-6-astra` at effort high, one call per group — the unit servers with `units/` and `core/`, the guard, the CLI and what it renders. The third run, the `claude-security` plugin, needs the operator's own `/claude-security` invocation and ran on 2026-09-25 over `3b01e32` (v1.3.0), the whole repository at effort medium: 72 agents in one workflow — inventory, threat model, 33 researchers, a sweep and a three-lens panel on the session's model (`claude-opus-5-5`; three of its roles are pinned to `claude-sonnet-5`) — 12 candidates, 10 after deduplication, 4 past the panel. That revision already carries the ten fixes of this release, so the plugin's found-count is not comparable with the two Codex columns; its four defects all exist, unchanged, at `d7180b2` (opened by hand), so the overlap is. Counts are distinct defects per run: the brief run reported 17 items, one a duplicate.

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

## Rent and the rules file, 1.2.0 to 1.3.0

The rent is the resident context of the orchestrating session (`claude-fable-5-1`) on every request it makes; the rules file is part of it in every session.

| | 1.2.0 | 1.3.0 |
|---|---|---|
| Session's resident context per request (`claude-fable-5-1`) | 210–250k | last 200 requests: mean 442k (min 259k, max 627k); all-time mean 339k over 1 354 requests |
| Rendered rules file, characters | 13 069 | 13 987 (`session` merge policy) · 13 955 (`pr`); ceiling 14 030 |

One line: the session ran 1.3.0 end to end without a compaction, so its rent roughly doubled while the rules file grew by 918 characters (about 230 tokens at four characters per token) — the growth is the session's length, not the rules file.

## Planning cost with the scout map

1.2.0 package P1 was planned twice from the same scout map, then compared against the 1.1.0 baseline that had none (the [Plan P1 row](../MEASUREMENTS.md#where-a-sub-agents-context-goes) further down). Arm A is a fresh planner; arm B is a fork of the orchestrating session taken mid-task. Both arms ran with the map in hand; a static rubric (0–3 across 5 criteria, judged blind by Codex `gpt-6-astra`) scored the two plans.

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

## Round two: Gemini 4 Neon, 2026-11-20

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

<img src="../../evals/charts/r-accuracy.svg" alt="R: correct answers out of 12 and invented URLs for Gemini 4 Hydrogen High, Neon Medium and Neon High, the bar the mean and each dot a run." width="760">

<img src="../../evals/charts/v-recall-precision.svg" alt="V: recall of the key defects and precision per arm on the keyed tasks, round one's three arms carried, the bar over every keyed review and each dot a run." width="760">

<img src="../../evals/charts/effort.svg" alt="Effort: Gemini 4 Hydrogen at High and Gemini 4 Neon at Medium, High and XHigh, R share correct and V recall." width="760">

<img src="../../evals/charts/cost.svg" alt="Cost: R share correct and V recall per arm against mean wall time and tokens per call, log scales." width="760">

## Round three: Gemini 4 Carbon (High), 2026-11-26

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

## `gemini_test`: the spike and the boundary (2026-11-23/25)

Purpose: find out whether a Gemini 4 Neon tester can be given a sandbox that holds, before building the tool ([SECURITY](../CONTAINMENT.md#gemini--gemini_test-agy-under-a-kernel-the-tests-under-another) is the result). Every outcome was read from the disk afterwards or from agy's own conversation record (each command's `BypassSandbox` and "Ran in the sandbox"), never from the model's answer. The spike (2026-11-23) ran on agy 1.5.14, Gemini 4 Hydrogen (High); the measurements after the spec's approval (2026-11-24/25) on agy 1.5.16. One run per probe; none of it repeated on another machine.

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

## Units per release

**Units per release.** From 1.6.0 the release line of each ledger records `omelette-fleet results --stats --since "$(git log -1 --format=%cI <first commit>)"` — the ISO time of the branch's first commit with its offset (`2026-09-25T18:47:00+03:00`); UTC, with or without milliseconds, reads the same (calls, wall-clock, spool per unit); a unit whose call count equals `resultsKeep` (50) is a floor, not a count, because the spool prunes as it fills. One row per release below; the notes cell carries what the window holds and what it leaves out. The series stops at 1.14.7: from 1.15.0 a release records the table from `scripts/context-by-source.mjs --agents`, with the session's row, instead.

| Release | Window (from → to) | Per unit: calls / wall-clock / spool | Notes |
|---|---|---|---|
| 1.6.0 | the branch's first commit (2026-09-25T18:47Z) to the merge | gemini 5 calls / 10 min 20 s / 10 KB; grok 4 / 3 min 7 s / 11 KB; codex 14 / 1 h 5 min 7 s / 54 KB — 23 calls, 1 h 18 min of vendor wall-clock, none at the cap | The U1 measurement's runs, the live gate and the release reviews included. One of grok's was the live gate's hard kill: `status: error`, nothing salvaged; another the 60 s kill with text, `partial: true`. The row taken with `--since 2026-09-25` (the whole day) read 78 calls and 5 h 58 min, most of it 1.5.0's release day and codex's 50 the cap — the wrong window, kept here as the reason the rule names the commit time. |
| 1.6.1 | the branch's first commit (2026-09-30T13:34:33+03:00, read with `git log -1 --format=%cI`) to the merge | 5 calls, 33 min 18 s of unit wall-clock — grok 1 (the release sweep, 22 min), codex 4 (a code review from another session's server at 11:11Z, the two release reviews, the live gate's image run) | The Gemini research for the catalog ran before the first commit and is not in the window; none at the `resultsKeep` floor. |
| 1.6.2 | the branch's creation (reflog, 2026-10-03T13:24:06+03:00) to the merge | grok 1 call (the release sweep, 4 min 17 s, 710 B spool, 112 206 tokens in / 17 417 out), gemini and codex 0 through the unit | The release's one commit landed after all the work (so the first-commit window would have been empty). The two Claude smoke runs and the tester's one call went to agy directly and are not in the window; the catalog's live gate through the unit is deferred to the bucket's reset. The nine tester arms (three of them headless main sessions) and the five coder arms (three in the effort trial, two in the matched repeat) ran on Claude, not on units, and are in [their own section](../MEASUREMENTS.md#the-testers-effort-a-second-pass-and-an-advisor). |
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
