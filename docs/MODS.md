# Mods

The fleet pane: an optional Claude Code mod, shipped in this package, that draws the orchestrator, its sub-agents and the four units, and who is calling whom. It also delivers the guard's answer (the same rendered script the settings hook runs), pins a guarded role's model to its definition, hands the handoff back as a `SessionStart` context entry when the settings hook did not and, if you switch it on, holds a compaction that has no fresh handoff and tells the model to write one. The pane itself only reads.

| Question | Where |
|---|---|
| What does the pane show, and what does the cook's face mean? | [What the pane shows](#what-the-pane-shows), [The cook's moods](#the-cooks-moods) |
| What do the notes under a sub-agent say about a pin, an effort flag, a refusal or a touched record? | [Pins, effort flags and refusals](#pins-effort-flags-and-refusals) |
| How does the mod refuse a call, and which script does it run? | [The guard delivery](#the-guard-delivery) |
| How does the handoff reach the session, and what does the compaction skip do? | [The handoff entry and the compaction skip](#the-handoff-entry-and-the-compaction-skip) |
| How do I install it, update it, remove it? | [Install, update and removal](#install-update-and-removal) |
| How do I open and close it, and what can I switch off? | [Commands and options](#commands-and-options) |
| What does it look like on a narrow terminal, with `NO_COLOR`, and what moves? | [Terminals](#terminals) |
| What does it look like in the desktop app, VS Code and on mobile? | [Desktop, VS Code and mobile](#desktop-vs-code-and-mobile) |
| What does it read, and what does it write? | [What it reads and writes](#what-it-reads-and-writes) |
| Can it block, rewrite or leak anything? | [What it never does](#what-it-never-does) |
| Which Claude Code build was it tested on, and what if mine differs? | [The tested build, and other builds](#the-tested-build-and-other-builds) |

## What the pane shows

A kitchen: the cook says how the fleet is doing, the sub-agents are its orders, the four units the burners of its stove, and the history stands below. The drawing needs 71 columns. This is the pane at 71 (in colour the cook is an egg in a pan):

```
      ▄▄▄▄▄▄
   ▄▀▀▀▀▀▀▀▀▀▀▄
   ▀▀▀▀▀▀▀▀▀▀▀▀         Cooking: 2 agents, 2 units
   ▀▀▀▀▀▀▀▀▀▀▀▀         ● orchestrator  fable-5-2 · high · code_review
 ▄▀▀▀▀▀▀▀▀▀▀▀▀▀▀▄
 ▄▀▀▀▀▀▀▀▀▀▀▀▀▀▀▄▄▄▄▄   ctx ━━─── 31%  5h ━──── 11%  7d ━━━━─ 84%!
  ▀▀▀▀▀▀▀▀▀▀▀▀▀▀
   ▀▀  ▀▀▀  ▀▀

orders ────────────────────────────────────────────────────────────────
✓ tester         reported · sonnet · high                          2:50
⠋ coder-medium   security_review                                   0:30
  opus · medium  pinned haiku → claude-opus-5-6
⠋ reviewer       Read models.js                                    0:08
  opus · xhigh

stove ─────────────────────────────────────────────────────────────────
                   ▄▀▄ ▄▄▄ ▄▀▄ ▄▄▄                     ▄▀▄ ▄▄▄ ▄▀▄ ▄▄▄
───────────────── ━━━━━━━━━━━━━━━━━ ───────────────── ━━━━━━━━━━━━━━━━━
· gemini          ⠋ grok       0:17 · codex           ⠋ mistral    0:30
  idle 12m          code_review       no feed           security_review
                    grok-4.7                            ← coder-medium

history ───────────────────────────────────────────────────────────────
12:05:43  → grok                  code_review
12:05:30  coder-medium → mistral  security_review
12:04:00  → reviewer              Agent
12:03:10  ← tester                ✓ report in 6:10
12:02:00  → coder-medium          Agent
11:57:00  → tester                Agent
```

| Part | What it says |
|---|---|
| The cook and its phrase | The state in one look ([the moods](#the-cooks-moods)). The phrase says the same in words, so nothing rests on the picture or its colour. |
| Orchestrator | Model, effort, and what it does while its turn runs: the call in flight, or `thinking`. |
| Meters | Context fill and the five-hour and seven-day windows. From 80 % a figure is in the warning colour and ends in `!`; one the engine does not have is left out. There is no cost: on a subscription it is the API price of the tokens, not a bill. |
| Orders | The sub-agents: role (the `omelette-` prefix dropped), what it does now (`Bash: npm test`, `Edit adapter.mjs`) or its state, and for how long; under a running one its model and effort (`claude-opus-5-6` reads `opus`) and its [notes](#pins-effort-flags-and-refusals). |
| Time bars | From 92 columns, on the orders' right: each run from its start to now or to its end, on one axis of 5 minutes to 2 hours. |
| Stove | The units. A burner with a fire has a call in flight: the tool (`×2` for two calls), the time, and `← coder-medium` when a sub-agent called it, else the model. Without one: `idle 12m`, or `no feed` before the unit's server wrote its status. |
| History | The newest links first, as many as the height leaves: `→` out of the orchestrator, `←` back to it, `a → b` between two others; a report with its run's length, `failed` or `stopped` in its place when the run ended so. Kept for the session, the last 200. |

A list too long for the pane ends in `… +N more`, with `, M running` when some of those run. What runs stays longest, then what waits, then the newest reports, then idle units.

A sub-agent leaves the pane 10 minutes after it reported; one the engine's list stopped naming leaves at the next list read, and a workflow's agent (never listed) counts as reported at its own turn's end, or leaves after 30 minutes with no event of its own and no call open. The history keeps its role. Forgetting runs at each tick of the pane and, open or closed, at each spawn, stop and agent list, so a pane opened again drops at once whatever reported more than 10 minutes before.

### The cook's moods

The first that holds:

| The cook | The phrase | When |
|---|---|---|
| Worried, over the fire | `Refused: coder-medium`, `Failed: tester` | For 30 seconds after the guard refused a call or a sub-agent failed. |
| Cooking | `Cooking: 2 agents, 1 unit` | A sub-agent or a unit runs. |
| Happy, on a plate | `Served: reviewer, 0:14 ago` | For a minute after a sub-agent's report, unless it failed or was stopped. |
| Cooking | `Cooking: orchestrator` | The main conversation's own turn runs. |
| In the pan, no fire | `Waiting: 2 agents` | Sub-agents wait and nothing runs. |
| On a plate | `Stove is off` | The work is done. |
| In its shell, asleep | `Nothing ordered yet` | No sub-agent and no unit was called yet. |

The cook is this project's own drawing.

### The glyphs

| Glyph | State |
|---|---|
| spinner (`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`; ASCII `\|/-\`) | Running: a call or a model step is in flight. |
| `✗` | The guard refused its call, or the sub-agent failed. |
| `◌` | Waiting: an agent the engine holds (on its own background work, a plan's approval) or lists as idle without a stop, for example a teammate waiting for a message. |
| `✓` | Reported. |
| `·` | An idle unit, or a sub-agent that was stopped. |
| `●` | The orchestrator. |

With `animate` off the running glyph is a still `▶`. With the pane closed, one status-line entry says the same in short while anything runs (`fleet: coder-medium, grok`) and nothing when all is idle. It carries no time and leaves out a unit another session is calling: with the pane closed nothing redraws the line during a call or reads the feed.

### Pins, effort flags and refusals

What the mod did or saw on a sub-agent hangs under its row:

| Note | What it says |
|---|---|
| `← planner` | Another sub-agent spawned it. |
| `pinned haiku → claude-opus-5-6` | The spawn asked for a model the role's definition does not name, and the mod set the definition's. A toast `pinned <role> to <id>` came with it. A spawn on the alias of the definition's exact id (`opus` for `claude-opus-5-6`) goes down with that id too, since the client may read the alias as another generation, and so does one on the id without the context suffix the definition carries (`claude-opus-5-6[1m]`); it asked for that model, so there is no note, toast or count. A suffix the definition does not carry is pinned. |
| `! effort max (definition says xhigh)` | A guarded role's step reported an effort other than its definition's, once per agent. Nothing was changed; a toast `effort <x> on <role> (definition says <y>)` came with it. |
| `touched: <file> — <n> files` | The touched record the guard wrote when the agent stopped ([CONFIG](CONFIG.md#the-touched-reports)); shown on a reported agent, and cut to its file name and count when the line is too long. |
| `refused` | Not a note: what the row says for one tick after the guard refused its call. The cook's phrase keeps it for 30 seconds. |

The pane keeps two counts per day in its own state, for the measurement and not drawn: refusals by delivery (the mod's), and pins. A role that runs on another model than its definition's, whether or not the spawn named one (a session that forces one sub-agent model outranks the hook), gets one toast per role and model saying so, and is not counted as a pin.

## The guard delivery

The mod hooks `tool.call` for `Bash`, `Monitor`, `Write`, `Edit` and `NotebookEdit` and asks the rendered guard script about the call, before the engine runs it; a `Monitor` call, whose command a shell runs too, is handed over as a `Bash` one (1.19.0). It finds the script at `.claude/hooks/omelette-guard.mjs` in the project (from the shell's directory upward to the nearest `.git`, that directory included, then from the session's root; the walk stops below `$HOME`, which is never a project directory), else in the user's `$HOME`, and runs a copy only when this install rendered it: its bytes must hash to the value `rules --hooks` recorded under its path in `guards.json` ([CONFIG](CONFIG.md#guards-json)), read once and hashed before that same buffer is imported. Every recorded copy found on the walk, nearest first, then the home copy, is a candidate, and the first whose bytes verify runs. A project copy with no record (a cloned repository's) or with other bytes (an edited one) is passed over and said once per path (`omelette-guard: the project's guard was not rendered by this install — run omelette-fleet rules --hooks (<path>)`), one with no record only when no nearer copy is recorded. It runs the copy with `node` (looked up in the absolute entries of `PATH` only) with the call as a `PreToolUse` event on stdin, and waits at most 2 s. Exit 2 refuses the call, the script's stderr — stripped of ANSI escapes and control characters, 2 KB at most — being the reason the model reads. A guarded role's call on which the script gave no answer — it ran past the 2 s, did not start though a `node` is on `PATH`, or ended by a signal or with an exit code that is neither 0 nor 2 (1.19.0) — is refused too, with a sentence that says so; for the main thread and any other agent it goes on. **Any other outcome lets the call go on**: exit 0, no rendered and recorded script (said once, `guard v2: no rendered script — omelette-fleet rules --hooks`), no `node` (said once). Beyond that one refusal the mod has no rule of its own.

The call goes to the script for the main thread too, with `agent_type` for a sub-agent whose role the pane knows, or, when it does not, whose type the engine's agent list gives within a second (the script's curated-file rules apply to every caller, its git and fence rules to the six guarded role names: the five shipped roles and a leftover `omelette-coder-xhard` definition, which 1.15.0 stopped shipping and the guard still contains). When the settings hook is wired as well, the mod answers first and a refusal reaches the hook never, so a call both would refuse is refused once, with the same text. What the script refuses: [ORCHESTRATION, "Guard v2: the rules"](ORCHESTRATION.md#guard-v2-the-rules); why running a project's script is the designed answer: [SECURITY, "Wiring, and what the guard is not"](GUARD.md#wiring-and-what-the-guard-is-not). The guard is containment for the sub-agent roles, not a security boundary. `doctor`'s `guard` line names which of the two deliveries is wired: [ORCHESTRATION, "The two deliveries"](ORCHESTRATION.md#the-two-deliveries). With no `.git` only the start directory itself is looked in, so a project outside git gets the mod's guard and gate only when the shell or the session's root is its own root directory.

## The handoff entry and the compaction skip

- **The entry.** The mod adds the print as a `SessionStart` context entry when the settings hook did not (the hook prints on `compact` and `clear`; the mod covers startup, resume, or no hook wired): on every source it reads the context the hooks beneath it returned, adds nothing when an entry there starts with the print's marker line, `--- omelette-fleet · read before continuing ---`, and otherwise runs the same script as a `SessionStart` on `clear` (5 s) and appends its text — the open ledgers' last handoffs, the decisions register's tail and the backlog's first table, under the guard's 9,500 bytes. One copy by construction; empty output, a failed run or no rendered script adds nothing, and a sub-agent's own compaction gets none.
- **Fresh.** A heading's date and time within 30 minutes of now, read as the machine's local time or as UTC (`## Handoff (2026-11-03 14:05 — title)`); with `Z` after the time (`14:05Z`), as UTC only. An hour of one digit counts (`9:05`), seconds after the minutes are read past and a `T` may stand before the time (`2026-11-03T14:05:09.552Z`, the shape of the hook's own stamps); digits and a colon after the date that are no time (`14:055`) make the heading stale. The date goes with the time's reading: a UTC stamp just past local midnight counts on its UTC day. A date-only heading counts for its whole local day. Write the machine's time (`date`): the UTC reading is there because the hook's own stamps are UTC and a session copies them.
- **Which ledgers.** Those of one project: the nearest directory, from the shell's directory upward to the nearest `.git`, then from the session's root, whose `.omelette/` holds a ledger (`ledger-*.md`, a regular file, not a link) that git does not track; a backlog or a register alone is passed over, and so is the fleet home (`~/.omelette`, or `OMELETTE_HOME`), which is no project's. A ledger git tracks is the repository's, not the session's, and is left out: neither read nor counted, and a directory that holds no other (a nested clone, say) does not hide the project's own. The print is taken from the nearest directory by the same rule, a backlog or a register counting there too; where git tracks all of them everywhere, from the nearest that holds any, and with none at all from the shell's own directory, the fleet home included. Of the others at most 50 are read, the newest first. A ledger is open while its branch exists or is the one `HEAD` names, which has no ref before its first commit. A git that gives no answer (no repository, an error, 2 s without one) tracks nothing, leaves the ledgers open and is not asked again in that reading. A ledger whose header names no branch git could hold is open too. The gate reads the **last** `## Handoff` heading of every open ledger there, a fenced code block included; one fresh among them passes. A last heading with no date, and a ledger over 4 MiB (never read), count as stale. The guard's print skips a fenced heading, so a heading written inside a fence makes the two disagree.
- **The hold, off by default.** With the `handoffGate` option on, a manual or automatic compaction of the main conversation is held (the plugin config menu calls the option "Refuse a compaction without a fresh handoff"; the mechanism is the engine's `{ skip }`, with the notice `no handoff in the last 30 minutes: write one, then compact again`) while that project has open ledgers and none is fresh. The first skip appends an instruction to the conversation, a `user` row, never the system prompt: append the handoff block now, in one tool call. It names the directory the gate read and, up to three, the ledgers there that git tracks, where a block does not count (a name `ledger open` could not have given is counted, not shown); under an automatic compaction it is sent with the request the skip lets through. An automatic compaction attempted between turns, with no request running, passes and appends nothing: nobody is there to write the handoff. The hold counts its skips, automatic and typed together, until a compaction passes, and no time ends it: after three skips the next attempt passes, however far apart they come. It is the session's, not the directory's: a skip over one project counts in the next one the shell moves to, and a plugin's compaction of the main conversation, which is never held, ends it too, and so does a `/clear`. A `/compact` passes sooner, within 10 minutes of the model being told. A skip more than 10 minutes after the last instruction appends it again, since a block written for the earlier one may be stale by then. A fresh handoff passes at any point, and a compaction the gate lets pass ends the hold. One that passes on a fresh handoff tells the summarizer that the block is written, with its stamp, so the summary does not report it as owed. After a skipped `/compact` the instruction waits for the person's next prompt, so a second `/compact` typed before one, within those 10 minutes, passes with no handoff written. Whether the instruction moves the model depends on the model: at 1.14.5's live gate (2026-12-05, a 150 000 window) Opus 5.5 appended the block six seconds after the note and the next compactions passed, while Haiku 5.5 wrote none in three runs and was compacted after each hold's three skips. The rules file names the note as the handoff rule firing ([ORCHESTRATION](ORCHESTRATION.md#ledger-and-handoff)).
- **A precompute pass.** Claude Code makes a summary ahead of time and keeps it for the next compaction. From a hold's first skip until a compaction passes, and while no handoff is fresh, that pass is skipped too, whatever room the context has and whether or not a ledger is still open; it tells the model nothing and spends none of the hold's skips. With no hold open it passes.
- **Never held.** A manual or automatic compaction with the context within 10 % of the model's own window, or of a size the mod cannot read; a sub-agent's own compaction, a plugin's; a walk that finds no ledger, or a project read with no open one. The 10 % rule bounds where the gate works: an automatic attempt comes a little below the auto-compact window (Claude Code's docs: about 367K on the 400K `auto` default of a 1M model, since 2.1.334), and where that point lies above nine tenths of the model's window — the auto-compact window set to a 1M model's whole window — no automatic compaction is held.

## Install, update and removal

The package root (the folder with `package.json`) is a folder marketplace. The terminal reads the mod from it in place; the desktop app runs its own Claude Code and loads the copy cached at install. `omelette-fleet rules --mods` prints these commands and writes nothing. The CLI never writes Claude Code's settings.

```bash
claude plugin marketplace add <package root>
claude plugin install omelette-fleet@omelette-fleet
```

| Task | How |
|---|---|
| Try it for one session, nothing installed | `claude --plugin-dir <package root>/mods/omelette-fleet` |
| Update | Update the package (`git pull` in a checkout, or `omelette-fleet update`). In the terminal, run `/reload-plugins`: the folder is read in place, so the reload loads the new mod. The desktop app keeps its cached copy until the version changes: run `claude plugin marketplace update omelette-fleet` and `claude plugin update omelette-fleet@omelette-fleet`, then restart the app. |
| Remove | `claude plugin uninstall omelette-fleet@omelette-fleet` |
| The package root moved | A folder marketplace points at a path. An npx cache or a version-manager prefix changes that path on an update, which breaks the marketplace: run `claude plugin marketplace add <new package root>` again. |

The mod is optional. The units, the CLI, the rules file and the guard hook work the same with or without it.

## Commands and options

| Command | What it does |
|---|---|
| `/omelette-fleet` | Opens the pane at any width. |
| `/omelette-fleet close` | Closes it. |

At session start the mod asks for the pane unasked. Claude Code seats it on its own only on a wide terminal (144 columns, or 110 once you have opened it yourself).

| Option | Default | Effect |
|---|---|---|
| `autoOpen` | `true` | `false` stops the pane opening at session start. The command and the status-line entry stay. |
| `animate` | `true` | `false` turns all motion off: no spinner, no fast tick, a still cook and still fires. The colours stay. |
| `handoffGate` | `false` | `true` holds a manual or automatic compaction, three times at most until one passes, while the project it reads has open ledgers and none with a fresh handoff ([The handoff entry and the compaction skip](#the-handoff-entry-and-the-compaction-skip)). |

All three are rows in Claude Code's plugin config menu, not `fleet.config.json` keys.

## Terminals

| Case | What you get |
|---|---|
| 71 columns or more, and tall enough for the picture and everything at work | The kitchen above, with the time bars from 92 columns. |
| Fewer than 71 columns, or too short | The counter: the meters, the cook's face and its phrase in one line (`(o.o)~  Cooking: 2 agents`), then sub-agents and units in one list. |
| `NO_COLOR` set, or `TERM=dumb` | Printable ASCII: the cook in line art, `=` for a lit burner and `-` for a cold one, the `\|/-\` spinner (`>` with `animate` off), `x` refused or failed, `v` reported, `o` waiting, `*` the orchestrator. |
| Motion | The spinner, the cook and the fires move at a 250 ms tick, only while an agent or a unit runs and only on a pane the terminal draws. Otherwise the tick is one second, and the cook moves with it. |

The drawing is computed from the pane's own width, never the terminal's, and re-runs when it changes. Every string is cut by cells with an ellipsis.

## Desktop, VS Code and mobile

The same kitchen as one SVG: the cook, the meters, the orders with their time bars (twelve sub-agents at most; of more, eleven and `… +N more`), the four burners. The history follows as text lines, and the SVG's alt text is the counter form without it.

The cook, the fires and the marks of what runs are moved by CSS inside the SVG. It is off under `prefers-reduced-motion` and when `animate` is `false`.

## What it reads and writes

| Reads | From |
|---|---|
| Agents, their models and efforts, tool calls, hand-backs | The engine's own events (`agent.spawn`, `turn.step`, `tool.call`, the sub-agent stop, `turn.complete` for a workflow agent's end) |
| Agents it never saw spawn (after a reload or a resume), and each agent's status (a held agent or an idle teammate reads as waiting) | `$.agent.list()`, at each `session.start`, at open and with the status feed, at most every 2 s, and, while the pane is closed and an agent runs or waits, from the orchestrator's own model requests, at most every 5 s; and at a guarded tool call by an agent the pane has no role for, for the guard's `agent_type` alone |
| Context fill and the rate-limit windows | `$.session.usage()` and the engine's measure event |
| Whether a turn of the main loop is running, for the orchestrator's row, the cook and the gate | `turn.start` and `turn.complete`; `$.session.info()` while neither has been heard since the module loaded |
| A unit's model, start time, and calls made by other sessions (shown as `← other`) | The units' status snapshots, `status-<unit>-<pid>.json` under `$OMELETTE_HOME` (default `~/.omelette`), schema 2. See [STATUS-FEED](STATUS-FEED.md). |
| The rendered guard script, to run it, and the record of what this install rendered | `.claude/hooks/omelette-guard.mjs` in the project ([found as here](#the-guard-delivery)), else the user's `$HOME` copy, each read once and hashed; `guards.json` in the fleet home |
| Each guarded role's `model:` and `effort:` | `.claude/agents/<role>.md` in the project (from the session's root upward to the nearest `.git`), else the user's `$HOME`, read at session start and again at every spawn of the role (the last that parsed is kept while the session's root stays the same), for the pin and the effort flag |
| The open ledgers, for the gate | `.omelette/ledger-*.md`: the `branch:` header and the last `## Handoff` heading of those git does not track; one `git ls-files` for the tracked names in each directory that holds a ledger, up to the first with one of the session's own, a `git show-ref` per ledger that names a branch, one `git symbolic-ref` when a branch has no ref (2 s each, none after one that gives no answer). For the print, the `ls-files` alone, over the ledgers, the backlog and the register |
| A stopped agent's touched record | `.omelette/reports/touched-<role>-<id8>.md`, read for the pane's note, never written by the mod |
| `CLAUDE_CODE_EFFORT_LEVEL` | The environment, at session start, for one notice when it is set |

Snapshots that cannot be read are handled quietly. No fleet home, a malformed file or a schema other than 2 makes the unit's box say `no feed`; this session's own calls still show. A snapshot with a call in `active[]` and an `updatedAt` older than 2 hours reads as idle: the mod does not ask whether the process is alive.

It writes its own pane state (`$.state`, so a reload redraws from it, and the gate's hold) and, with `handoffGate` on, rows of the conversation, one per hold and one more after each 10 minutes it goes on, three at most: the gate's instruction to the model. It writes no file and sends nothing over the network. It spawns two kinds of process and no others: `node` on the rendered guard and for the print, with Claude Code's own environment and `PATH` cut to its absolute entries, and `git` for the gate (`ls-files`, `show-ref`, `symbolic-ref`: reads) and for the directory of the print (`ls-files`), with the same environment and cut of `PATH`, no transport (an empty `GIT_ALLOW_PROTOCOL`) and the variables that change how a pathspec is read off (`GIT_LITERAL_PATHSPECS` and its kin at `0`); each runs under a clock. The rest of Claude Code's environment stands: started with `GIT_DIR` or `GIT_WORK_TREE` set, as from a git hook, this git answers for the repository they name, where the CLI's and the guard's, which drop them, answer for the project's.

## What it never does

- **It has no rule of its own on a tool call.** It refuses one when the guard script does (exit 2), and a guarded role's when the script gave no answer: past its clock, not started, or ended by a signal or with a code that is none of its own ([The guard delivery](#the-guard-delivery)); every failure of its own lets the call go on. A hook that fails is skipped by the engine and the session goes on.
- **The one thing of its own it holds back is a compaction.** With `handoffGate` on, `session.compact` returns `{ skip }` for a manual compaction of the main conversation or an automatic one during a turn (an automatic one between turns passes), three times at most until one passes, and for every precompute pass from the first of them until then while no handoff is fresh, whatever the room ([The handoff entry and the compaction skip](#the-handoff-entry-and-the-compaction-skip)); no tool call and nothing else is held back.
- **It rewrites three things and no more.** A guarded role's `model` at spawn, to its definition's; the `SessionStart` context, where it adds the handoff's entry when the settings hook's is not there; and, with `handoffGate` on, the `instructions` of a compaction that passes on a fresh handoff. Those it came with stay first and unchanged; the mod adds that the handoff block is written, in which ledger and at what time, and that the plugin's earlier note asking for it is answered. The rest of an event goes on unchanged.
- **It draws no raw text.** Every state string is cleaned of terminal control characters (C0 and C1 controls, DEL, bidi controls) before it is drawn, and XML-escaped in the SVG.
- **A command line stays off the pane.** A Bash command shows its program, and for a short list of programs (`git`, `npm`, `node`, `docker` and a few more) one plain next word — the subcommand or the script's name. Flags, paths, environment assignments and everything after those one or two words are never shown. Whatever stands in those one or two places does show, quotes removed: a secret typed as the program's name or as that next word (`python3 'hunter2'`) would reach the pane; nothing else in a command line does.
- **It touches no setting.** It does not edit `settings.json`, the rules file or the guard. It runs the guard and never writes it.

The history records call attempts. A call that another hook refuses further down the chain still appears, because the pane sees the attempt, not the result; a call the mod's own guard refused shows `refused` on its row for one tick and in the cook's phrase for 30 seconds.

## The tested build, and other builds

The kit's rows pass on Claude Code **2.1.357**. The pane was last checked on a live client at 1.8.0, on 2.1.317. The plugin API is early access: its declaration file grew from 13 186 to 20 422 lines between 2.1.277 and 2.1.289.

On another build the event shapes may differ. The hooks then fail and the engine skips them: the pane may be empty or not open, and nothing else changes. If the pane misbehaves after a Claude Code update, update the package and `/reload-plugins`. CI runs the kit on the build its workflow pins.
