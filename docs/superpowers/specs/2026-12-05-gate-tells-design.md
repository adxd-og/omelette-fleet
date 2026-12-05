# The compaction gate tells the model

Status: **approved by the operator, 2026-12-05**, the three calls of the last section as written; the probes come before the plan. His word that opened it, 2026-12-05: «Да, надо править будет, это не фича, а фикс». A fix to the shipped mod's `handoffGate`, no new option, no new surface: the next patch release.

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

A skip records that a handoff is owed. From then on, the first event of the main conversation through which the mod can hand text to the model carries one instruction, once per skip:

`omelette-fleet: a compaction was held back — the newest open ledger has no handoff block of the last 30 minutes. Append the handoff block to it now (## Handoff (<date> HH:MM — <title>), six fields); the next compaction will pass.`

Which event that is comes from the probes below: the text must arrive appended to the conversation (a hook's `additionalContext`), never through the system prompt. The same instruction rides the person's next prompt after a skipped `/compact`, if no other event carried it first.

### B. The gate holds until the model was told

Today: one skip, then ten minutes of passing. After the fix, for the **automatic** trigger:

| Attempt | The newest open ledger | Answer |
|---|---|---|
| any | has a fresh handoff | passes |
| the first without one | — | skip, the handoff is owed |
| a later one, the instruction not yet handed over, or handed over and no model step begun since | — | skip |
| a later one, the instruction handed over and a model step begun since | still none | passes: the model was asked and did not write |
| the fourth inside ten minutes of the first skip, or any after those ten minutes | — | passes, whatever was handed over |

For `/compact` nothing changes: one skip, the person's second `/compact` within ten minutes passes.

### C. The gate never holds a full context

A compaction is not skipped when the last measured context use is within 10 % of the model's own window (`session.measure`, which the mod already reads for its pane): the engine also compacts «on a prompt too long», and a skip there would fail the request. With no measurement yet, the gate behaves as in B.

### D. A handoff is fresh in either clock, in any open ledger

- **The clock.** A heading's `<date> HH:MM` is fresh when it lies within 30 minutes of now read as local time **or** read as UTC; `HH:MMZ` is read as UTC only. The date is taken with the same reading (a UTC stamp just after local midnight belongs to the UTC day). The rules line and the instruction of A keep asking for the machine's time (`date`), which stays the form to write.
- **The ledger.** The gate asks every open ledger, and one fresh last handoff among them passes. «The newest open ledger» leaves the notice's reasoning and the docs.

## Probes before the plan

Run by the session in a throwaway project with a development copy of the mod and a small compaction window, each claim written from the run's own records:

1. Which events fire, and in what order, between an automatic compaction's skip and the next model request, and between that request and the next attempt.
2. Which of them can carry `additionalContext` from a mod, and that the text is in the next request the model gets.
3. Whether a skip repeated three times at the threshold changes anything else (a notice per skip, a back-off of the engine's own).
4. What `session.measure` reports at the moment of a «prompt too long» compaction.

The answers fix the event of A and the wording of B's third row; if no event hands text over before the next attempt, B's cap of three skips is what gives the model its step.

## Tests and acceptance

Pinned in the mod's own suite (`mods/omelette-fleet/tests/register.test.ts`, where the gate's rows are today), each for a line of this spec: the instruction is handed over once after a skip and not without one; an automatic attempt before it was handed over skips, one after it and a model step passes; the fourth attempt and the eleventh minute pass; a fresh handoff passes at any point and clears what is owed; `/compact` is one skip as before; a context within 10 % of the window is never skipped; a sub-agent's, a plugin's and a precompute compaction are untouched; a heading in UTC and one in local time are both fresh inside their 30 minutes and stale outside, `Z` is UTC only, and a UTC stamp across local midnight holds; with several open ledgers of one modification time, a fresh handoff in any of them passes and none in all of them skips.

Live gate, in a fresh session with the gate on and a small window: an automatic compaction is held, the session appends a handoff without a word from the person, and the next compaction passes with that handoff in the ledger. `npm test` pristine and the mod's suite green; reviews as for a release.

Docs: CONFIG «Handoff settings» and the option's description in the plugin manifest say «held until the model was told, at most three times» in place of «refused once»; CHANGELOG.

## The session's calls

1. **Hold, not only tell.** Telling alone may arrive one step late and the compaction would pass first. Cost if wrong: up to three steps past the threshold before a compaction, on a window that has room for them.
2. **Three skips and ten minutes, then pass.** A gate that never yields would stop a session whose model ignores the instruction. Cost if wrong: a compaction without a handoff — today's outcome, later.
3. **`/compact` is left as it is** in how often it skips. The person sees the notice and can say «write the handoff». Cost if wrong: a second `/compact` typed without reading the notice passes with no handoff.
4. **Either clock, not a rule that the model must write local time.** The hook's own stamps are UTC and a model follows what it sees; a rule would be broken again. Cost if wrong: on a machine far from UTC a handoff up to a day's offset old in one reading could pass — bounded by the same 30 minutes in the other reading, so the widest error is a block as old as the zone's offset plus 30 minutes.
5. **Any open ledger, not a better guess at the current one.** The session may work in a worktree whose branch is not the checkout's. Cost if wrong: a fresh handoff in another plan's ledger passes a compaction of this plan's session.
