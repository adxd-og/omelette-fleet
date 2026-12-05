# The compaction gate tells the model

Status: **approved by the operator, 2026-12-05**, the five calls of the last section as written; the probes come before the plan. His word that opened it, 2026-12-05: «Да, надо править будет, это не фича, а фикс». A fix to the shipped mod's `handoffGate`, no new option, no new surface: the next patch release.

| Section | Answers |
|---|---|
| [Why](#why) | What the operator saw, and the line of code it follows from |
| [Goals](#goals-and-what-stays-out) | What the fix must do, what it leaves alone, what would make it a failure |
| [Design](#design) | A: the model is told · B: the gate holds until it was · C: the gate never holds a full context · D: a handoff is fresh in either clock, in any open ledger |
| [Probes before the plan](#probes-before-the-plan) | What the session must see in a run before a task is written |
| [Tests and acceptance](#tests-and-acceptance) | What is pinned, the live gate |
| [The session's calls](#the-sessions-calls) | Five decisions the operator may overturn |

## Why

`handoffGate` (1.8.0) skips a manual or automatic compaction once when the newest open ledger has no handoff block of the last 30 minutes; the next attempt within 10 minutes passes.

The operator, 2026-12-05, in another project's session with the gate on: the mod cancelled an automatic compaction for want of a handoff, the session wrote none, and the next automatic compaction went through.

It follows from the code. A skip answers the engine with its notice and nothing else (`mods/omelette-fleet/hooks/register.tsx:697` · `return skip === undefined ? next(e) : { skip }`), and the engine's types say what a notice is: «on any other trigger the conversation stays as it is and one line says why». The line is drawn for the person. Under `/compact` the person reads it and tells the session. Under the automatic trigger nobody is asked: the session goes on, the threshold is still crossed at its next step, and that attempt is inside the ten minutes (`GATE_PASS_MS`). The gate delays an automatic compaction by one step and gets no handoff for it.

Not run by the session: whether any text of a skip reaches the model today. The skip's notice is in neither of the two transcripts of the operator's sessions that met it, as a message.

**A second case, the same day.** A session wrote its handoff, the person typed `/compact` within the minute, and the gate answered «no handoff in the last 30 minutes». Two causes, each enough alone, both run by the session on that project's ledgers with the gate's own `lastHandoffFresh`:

- **The clock.** The heading read `## Handoff (2026-12-05 13:13 — …)`: the session had written the time in UTC, as the hook's own stamps in the same file are (`## Compaction 2026-12-05T13:13:59.552Z`), on a machine two hours ahead. The gate reads HH:MM as local time (`mods/omelette-fleet/hooks/handoff.mjs:48` · `new Date(year, month - 1, day, hours, minutes)`): stale at 15:14 local, fresh when the same text is read at 13:14. A heading written `13:13Z` is read the same way.
- **The ledger.** Four ledgers were open. The PreCompact hook appends its stamp to every open ledger, so all four carried one modification time to the millisecond and the «newest» (`handoff.mjs:145`, by mtime) was the last in the directory's order, whose last handoff was six days old — not the one the session had just written to.

## Goals and what stays out

- **Goal.** After the gate skips a compaction, the model is told, in the conversation, to append the handoff block now — under the automatic trigger without the person doing anything.
- **Goal.** An automatic compaction the gate held does not pass before the model has had a step in which it could act on that.
- **Goal.** The gate never turns a compaction the session needs in order to go on into a failed request.
- **Goal.** A handoff block written in the last 30 minutes passes the gate whichever open ledger holds it and whether its time is the machine's or UTC.
- **Stays out.** The 30 minutes, a heading with a date and no time (fresh for its day, as today), the notice's text, the option and its default (off). `precompute` and `plugin` compactions and a sub-agent's own: never gated, as today. The mod writing a handoff itself: its content is the model's. Starting a turn after a skipped `/compact`: the person is at the prompt and reads the notice.
- **A failure even if it works.** A message to the model that rewrites the system prompt or anything else ahead of the conversation, so that the step before a compaction is paid at the uncached price. A gate that can hold a session whose context is full. A hold with no bound.

## Design

### A. The model is told

The first skip of a hold hands the model one instruction, from the `session.compact` hook itself as it answers `{ skip }`: `$.session.append` with a `user` row (probe 2 — the row is stored at once and goes out with the very request the skip lets through, as a conversation message, not in the system prompt).

`omelette-fleet: a compaction was held back — no open ledger has a handoff block of the last 30 minutes. Append the handoff block now, in this response and in one tool call (## Handoff (<date> HH:MM — <title>), the time from the machine's clock, six fields); the next compaction will pass.`

Once per hold, on the first skip: a second and a third skip say nothing more. A skipped `/compact` appends it too, so it rides the person's next prompt.

### B. The gate holds for three requests at most

Today: one skip, then ten minutes of passing. The probes show what one skip buys: exactly one request and the tool round of its response, then the next attempt (probe 1). After the fix, for the **automatic** trigger:

| Attempt | The open ledgers | Answer |
|---|---|---|
| any | one has a fresh handoff | passes, and the hold ends |
| the first without one, or the first more than ten minutes after a hold began | — | a new hold: skip, the instruction of A |
| the second and the third inside a hold's ten minutes | still none | skip, silently |
| the fourth inside those ten minutes | — | passes, whatever was written, and the hold ends |

Three skips give the model three responses: enough to read the tree's state and write the block where one response is not. The engine does not back off between them and nothing else changes (probe 3: one notice per skip, an attempt before every request). A hold older than ten minutes buys nothing, as today: a `/compact` skipped in the morning is no pass for the afternoon's compaction. A model that ignores every instruction is bounded by C.

For `/compact` the count does not change: one skip, the person's second `/compact` within ten minutes passes. One hold counts both triggers — after any skip of it a `/compact` passes, and an automatic attempt is held up to the hold's third skip.

### C. The gate never holds a full context

A compaction is not skipped when the context is within 10 % of the model's own window, read inside the hook with `$.session.usage({ breakdown: 'summary' })` — `session.measure` does not fire at an attempt (probe 4). The engine also compacts when a prompt is too long, with the same `auto` trigger, and skipping without end stopped the turn with «Prompt is too long» once the context neared the model's real window (probe 3). A reading that fails or carries no window: the gate does not skip.

### D. A handoff is fresh in either clock, in any open ledger

- **The clock.** A heading's `<date> HH:MM` is fresh when it lies within 30 minutes of now read as local time **or** read as UTC; `HH:MMZ` is read as UTC only. The date is taken with the same reading (a UTC stamp just after local midnight belongs to the UTC day). The rules line and the instruction of A keep asking for the machine's time (`date`), which stays the form to write.
- **The time's forms** (added at the release review, 2026-12-05: Mistral's finding, run by the session). A time is `HH:MM` or `H:MM` after blanks or one `T`, optionally followed by `:SS` and a fraction, which are read past, then optionally `Z` — so `2026-12-05 14:05:30` and the hook's own shape `2026-12-05T14:05:30.552Z` are times, where 1.8.0's pattern fell back to the dated-only reading and held them fresh for the whole day. A date followed by digits and a colon that are no such time (`14:055`, `14:05:3`) names no instant and is stale.
- **The ledger.** The gate asks every open ledger, and one fresh last handoff among them passes. «The newest open ledger» leaves the notice's reasoning and the docs.

## Probes before the plan

Run 2026-12-05 on Claude Code 2.1.337: a probe mod under `--plugin-dir` in a throwaway project, eight headless sessions with a compaction window of 100 000 tokens (the smallest the CLI takes), every claim from the runs' own event logs and transcripts.

| # | Asked | Seen |
|---|---|---|
| 1 | The order between a skip and the next attempt | In a turn: `PostToolBatch` → the attempt → the next request (`turn.step`) → its tool round → `PostToolBatch` → the next attempt. At a turn's start: `UserPromptSubmit` → `turn.start` → the attempt → the request. |
| 2 | What hands the model text before the next attempt | `$.session.append` called in the skip's branch: sent with the request the skip lets through; the model repeated a random token mid-turn and at a turn's start. `additionalContext` of `PostToolUse` / `PostToolBatch` arrives one request late — after the next attempt; `UserPromptSubmit` fires before the attempt; `Stop` costs an extra request. |
| 3 | Three skips in a row | One notice each, drawn for the person and not written to the transcript; no back-off; the fourth attempt compacted as usual. |
| 4 | The measurement at an attempt | `session.measure` did not fire there. `$.session.usage` inside the hook gave the model's window, the compaction window and its source, the threshold and the total at every attempt. |

Not seen: an interactive session (all runs were `-p`); an awaited `$.session.append` inside the hook (the probe did not await it; its promise settled before the request each time); a compaction after the API itself refused an oversize request; the shipped mod. The live gate covers the first two.

## Tests and acceptance

Pinned in the mod's own suite (`mods/omelette-fleet/tests/register.test.ts`, where the gate's rows are today), each for a line of this spec: the instruction is appended on the first skip of a hold, once, and not without a skip; the second and the third automatic attempt skip without it; the fourth attempt passes and the eleventh minute opens a new hold (B's table, as amended); a fresh handoff passes at any point and clears what is owed; `/compact` is one skip as before; a context within 10 % of the model's window is never skipped, nor one whose reading failed; a sub-agent's, a plugin's and a precompute compaction are untouched; a heading in UTC and one in local time are both fresh inside their 30 minutes and stale outside, `Z` is UTC only, and a UTC stamp across local midnight holds; with several open ledgers of one modification time, a fresh handoff in any of them passes and none in all of them skips.

Live gate, in a fresh session with the gate on and a small window: an automatic compaction is held, the session appends a handoff without a word from the person, and the next compaction passes with that handoff in the ledger. `npm test` pristine and the mod's suite green; reviews as for a release.

Docs: CONFIG «Handoff settings» and the option's description in the plugin manifest say «held for three requests at most, the model told at the first» in place of «refused once»; CHANGELOG.

## The session's calls

1. **Hold, not only tell.** One response may not be enough to write the block. Cost if wrong: up to three steps past the threshold before a compaction, on a window that has room for them.
2. **Three skips and ten minutes, then pass.** A gate that never yields would stop a session whose model ignores the instruction. Cost if wrong: a compaction without a handoff — today's outcome, later.
3. **`/compact` is left as it is** in how often it skips. The person sees the notice and can say «write the handoff». Cost if wrong: a second `/compact` typed without reading the notice passes with no handoff.
4. **Either clock, not a rule that the model must write local time.** The hook's own stamps are UTC and a model follows what it sees; a rule would be broken again. Cost if wrong: on a machine far from UTC a handoff up to a day's offset old in one reading could pass — bounded by the same 30 minutes in the other reading, so the widest error is a block as old as the zone's offset plus 30 minutes.
5. **Any open ledger, not a better guess at the current one.** The session may work in a worktree whose branch is not the checkout's. Cost if wrong: a fresh handoff in another plan's ledger passes a compaction of this plan's session.
