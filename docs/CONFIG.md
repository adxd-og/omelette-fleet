# Configuration

One file, read fresh on every call. Alone it opens no writing and none of the tools that run code: those need the server's environment too ([SECURITY, "The ceiling"](SECURITY.md#the-ceiling)). One key widens what a unit may *read*: `gemini.allowRead`, off by default.

| Question | Where |
|---|---|
| Where does the config file live? | [Location](#location) |
| What does the whole config file look like? | [Shape](#shape) |
| What do `contract` and `updateCheck` control? | [Top-level settings](#top-level-settings) |
| Why is the short contract the default, and how do I force the full one? | [The contract, and why auto is the default](#the-contract-and-why-auto-is-the-default) |
| How do I configure the coder, tester and reviewer sub-agents? | [Agent settings](#agent-settings) |
| How do I switch the handoff hooks off? | [Handoff settings](#handoff-settings) |
| What do the handoff hooks do to my ledger, and when? | [The handoff hooks](#the-handoff-hooks) |
| Which settings groups does the guard need? | [The handoff hooks](#the-handoff-hooks) |
| Which guard scripts did this install render, and what does `doctor` mean by "not recorded"? | [`guards.json`](#guards-json) |
| What does the stragglers line say, and when is it printed? | [The stragglers line](#the-stragglers-line) |
| What is a touched report, and what does it record, and when does the sweep remove it? | [The touched reports](#the-touched-reports) |
| What does the sweep remove from `.omelette/reports/`, what stops it, and what does `--dry-run` show? | [Ledgers and the decisions register](#ledgers-and-the-decisions-register) |
| When is a standing ledger cut, and where do the lines above the cut go? | [Ledgers and the decisions register](#ledgers-and-the-decisions-register) |
| What does `doctor`'s `.omelette` row say, and why does `doctor` delete? | [Ledgers and the decisions register](#ledgers-and-the-decisions-register) |
| How do I open a ledger, close one, and where do binding rulings go? | [Ledgers and the decisions register](#ledgers-and-the-decisions-register) |
| How do I move the decisions register, and what does a refused `register:` line mean? | [Ledgers and the decisions register](#ledgers-and-the-decisions-register) |
| How do I install the fleet pane mod, and which three options does it have? | [The fleet pane mod](#the-fleet-pane-mod) |
| How do I make the mod refuse a compaction that has no fresh handoff, and what counts as fresh? | [Handoff settings](#handoff-settings) (a pointer), then [MODS](MODS.md#the-handoff-entry-and-the-compaction-skip) |
| How do I set whether the session merges or opens a PR? | [Workflow settings](#workflow-settings) |
| How do I let the session push, tag and publish a release itself? | [Workflow settings](#workflow-settings) |
| How long are reports kept, when is a standing ledger cut, and how do I switch either off? | [Hygiene settings](#hygiene-settings) |
| How does `doctor` decide a repository looks PR-gated? | [Workflow settings](#workflow-settings) |
| What config keys exist and what do they default to? | [Keys](#keys) |
| What extra keys does one unit have, and what's its built-in default? | [Unit-specific extras and built-in overrides](#unit-specific-extras-and-built-in-overrides) |
| Which config keys does a given unit actually read? | [Which unit actually uses which key](#which-unit-actually-uses-which-key) |
| What are the Mistral unit's `mistral.*` keys, its two Vibe homes and `rendered.json`? | [The Mistral unit: keys and homes](#the-mistral-unit-keys-and-homes) |
| What are `gemini_test`'s five keys, what do `deps` and `testCommand` take for Node and Python, and what do its `doctor` lines say? | [The Gemini unit: `gemini_test` keys and the call](#the-gemini-unit-gemini_test-keys-and-the-call) |
| Which model does Codex pin when none is set, and what does doctor's `models` line compare? | [Which unit actually uses which key](#which-unit-actually-uses-which-key) |
| In what order do env, file and defaults get resolved? | [Resolution order](#resolution-order) |
| What does `show` print for one unit, with the layer each value came from? | [Worked example](#worked-example) |
| How do I change a config value from the command line? | [Editing with `set`](#editing-with-set) |
| Which environment variables override which config keys? | [Environment overrides](#environment-overrides) |
| How do I point a unit at a vendor CLI that is not on `PATH` (`AGY_BIN`, `GROK_BIN`, `CODEX_BIN`, `VIBE_BIN`)? | [Environment overrides](#environment-overrides) |
| What do `OMELETTE_ENV_PASSTHROUGH` and `OMELETTE_PKG_ROOT` do? | [Environment overrides](#environment-overrides) |
| How does the self-update check work, and how do I disable it? | [Update check](#update-check) |
| How does the write ceiling show up in resolved config? | [The ceiling, in config terms](#the-ceiling-in-config-terms) |
| Which config key does `doctor --probe-sandbox` override, and where is the probe described? | [Cancellation](#cancellation) |
| Does a config change need a restart to take effect? | [Live reload](#live-reload) |
| What happens when I disable a unit? | [`enabled: false`](#enabled-false) |
| What happens to a run when the client cancels it? | [Cancellation](#cancellation) |
| What does a unit server do when its client stops reading it, or is told to stop? | [Cancellation](#cancellation) |
| How does `timeoutS` behave differently per unit, and how do `timeoutS` and `reproTimeoutS` differ for Mistral? | [How `timeoutS` differs per unit](#how-timeouts-differs-per-unit) |
| What client-side timeouts can cut a call short? | [Client timeouts](#client-timeouts) |
| What does `outputCap` actually bound? | [What `outputCap` does](#what-outputcap-does) |
| What does the result spool store, and for how long (and where does Mistral's `export.json` go)? | [What the result spool keeps](#what-the-result-spool-keeps) |
| What does a spooled result's `usage:` line mean? | [The `usage:` line](#the-usage-line) |
| How do I see what the fleet has cost so far? | [`omelette-fleet results --stats`](#omelette-fleet-results---stats-unit---since-when) |

## Location

```
$OMELETTE_HOME/fleet.config.json      # OMELETTE_HOME set
~/.omelette/fleet.config.json         # default
```

`OMELETTE_HOME` (the fleet home) also holds the status feed (`status-<unit>-<pid>.json`, `fleet-log.ndjson`), the result spool (`results/<unit>/<resultId>.md`, and `results/mistral/exports/`), Mistral's two Vibe homes (`vibe/review/`, `vibe/repro/`, [below](#the-mistral-unit-keys-and-homes)), the update-check cache (`update-check.json`) and the record of the guard scripts `rules --hooks` rendered (`guards.json`, [below](#guards-json)). The file is optional: with no file at all, every unit runs on built-in defaults, read-only, with no warnings. `omelette-fleet set` writes it atomically (temp file + rename) with mode `0600` and `"version": 1`; through a symlinked config it writes the link's target and leaves the link a link.

`OMELETTE_HOME` must be an absolute path. A relative one, `~/fleet` included (nothing expands `~` in a JSON `env` block), would name another directory in every project, so it is refused like a broken config ([Live reload](#live-reload)): no unit server starts, nothing is rendered, `results` reads no spool and the release check keeps no cache. A fleet home the package makes is `0700`, as is any missing directory above it; one that exists keeps its mode.

## Shape

The shipped `examples/fleet.config.json`, which `install` copies into a new fleet home, carries only what an operator decides — which units run, their mode, timeouts and web search, the status feed, Gemini's model, which has no built-in default, and Mistral's timeout and `reproKeep` — and every key it omits follows the package's defaults, release by release:

```json
{
  "version": 1,
  "defaults": {
    "status": true
  },
  "units": {
    "gemini": {
      "enabled": true,
      "mode": "read-only",
      "model": "Gemini Helium (High)",
      "timeoutS": 300
    },
    "grok": {
      "enabled": true,
      "mode": "read-only",
      "timeoutS": 1800,
      "maxTurns": 30
    },
    "codex": {
      "enabled": true,
      "mode": "read-only",
      "webSearch": true,
      "timeoutS": 600
    },
    "mistral": {
      "timeoutS": 1500,
      "reproKeep": false
    }
  }
}
```

The full map of the top-level blocks and the common unit keys (each unit's extras: [Unit-specific extras](#unit-specific-extras-and-built-in-overrides)):

```json
{
  "version": 1,
  "updateCheck": true,
  "contract": "auto",
  "defaults": { "status": true },
  "agents": {
    "coder":  { "model": "claude-opus-5-6", "effort": "high" },
    "coderMedium": { "model": "claude-opus-5-6", "effort": "medium" },
    "coderHard": { "model": "claude-fable-5-2", "effort": "high" },
    "tester": { "model": "claude-sonnet-5-6", "effort": "high", "maxTurns": 80 },
    "reviewer": { "model": "claude-opus-5-6", "effort": "xhigh" }
  },
  "handoff": { "enabled": true },
  "workflow": { "merge": "session", "push": "operator" },
  "hygiene": { "touchedKeepDays": 14, "reportsKeepDays": 60, "laneMaxKB": 64 },
  "units": {
    "gemini": { "enabled": true, "mode": "read-only", "model": "Gemini Helium (High)", "timeoutS": 300 },
    "grok":   { "enabled": true, "mode": "read-only", "timeoutS": 1800, "maxTurns": 30 },
    "codex":  { "enabled": true, "mode": "read-only", "model": "gpt-6.1-sol", "webSearch": true, "timeoutS": 600 },
    "mistral": { "enabled": true, "mode": "read-only", "model": "mistral-large-4-0-3", "timeoutS": 1500 }
  }
}
```

`defaults` applies to every unit; `units.<unit>` overrides it for one unit. Both accept the same keys. `agents` is a separate top-level block that has nothing to do with the units — it configures the Claude Code sub-agent definitions this package ships, and is described [below](#agent-settings). `handoff` is the third top-level block and switches the guard hook's two ledger hooks, described [below](#handoff-settings). `workflow` is the fourth, and it decides one sentence of the rules file — how a finished feature branch reaches main — described [below](#workflow-settings). `hygiene` is the fifth: what the ledger sweep keeps in `.omelette/`, read at every sweep, described [below](#hygiene-settings). A `version` higher than 1 is accepted with a warning — known keys still apply, unknown ones are ignored. For `hygiene` that warning is a hygiene warning like any other: while it stands the sweep removes no report and cuts no ledger ([Hygiene settings](#hygiene-settings)).

### Top-level settings

Some keys describe the fleet rather than any one unit, so they sit at the top level next to `defaults` and `units` and are resolved on their own:

| Key | Type | Default | Meaning |
|---|---|---|---|
| `updateCheck` | boolean | `true` | Whether a unit server may check for a newer release at startup, and whether `doctor` / `update` report the latest version. See [Update check](#update-check) |
| `contract` | `auto` \| `full` \| `short` | `"auto"` | How much of the fleet contract a unit server returns from `initialize`. `auto` sends one line where the rendered rules file is already installed, and the full contract where it is not; `full` and `short` decide it outright |

An invalid value is a warning and the built-in default stays in force, exactly as for a unit's keys; a unit server logs the one about `contract` when it starts, and `doctor` prints it under its `contract` line. Both keys are edited with a bare assignment — `omelette-fleet set contract=short` — and read back with `omelette-fleet show fleet`.

### The contract, and why auto is the default

Every unit server returns `instructions` at `initialize` — text the client puts in the model's context at connect time — and the full fleet contract is about 300 tokens per server, every session — including the sessions whose project already carries `.claude/rules/omelette-fleet.md`, which states everything the contract states and a great deal more. Where that file is loaded, `auto` sends this instead, plus the unit's own line:

```
omelette-fleet: read-only unit; the operating model is in your rules file (.claude/rules/omelette-fleet.md, project or global) — the units propose, you apply.
```

The test is the marker on line 1 of `<cwd>/.claude/rules/omelette-fleet.md` — the directory Claude Code started the server in, which is the project — and then of the global file (`$CLAUDE_CONFIG_DIR` or `~/.claude`). A file at that path **without** our marker is somebody else's file and counts as absent, exactly as it does for `rules` and `doctor`. It is resolved **when the server starts**, so it moves on the same restart the rules file itself needs, and `doctor` prints what this project gets:

```
contract      short (rules installed here)
contract      short (rules installed globally)
contract      full (no rules file in /path/to/some/project)
contract      full (contract=full)
```

Set `contract=full` if you would rather every session carry the whole text — a session that starts somewhere without the rules file gets it anyway — or `contract=short` to send one line whatever is on disk, which is for an operator who knows their sessions load the operating model by another road.

### Agent settings

The `agents` block is the other top-level one, and it configures something different from everything else in this file: the five Claude Code sub-agent definitions `omelette-fleet rules --agents` writes into `.claude/agents/`. No unit reads it, and no vendor CLI ever sees it.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `agents.coder.model` | one printable line | `"claude-opus-5-6"` | The `model:` line of `omelette-coder.md` |
| `agents.coder.effort` | `low` \| `medium` \| `high` \| `xhigh` \| `max` | `"high"` | Its `effort:` line — the only place a sub-agent's effort can be set |
| `agents.coderMedium.model` | one printable line | `"claude-opus-5-6"` | The `model:` line of `omelette-coder-medium.md` — the coder's own template, rendered under a second name |
| `agents.coderMedium.effort` | `low` \| `medium` \| `high` \| `xhigh` \| `max` | `"medium"` | Its `effort:` line; why medium: [ORCHESTRATION, Effort by role and model](ORCHESTRATION.md#effort-by-role-and-model) |
| `agents.coderHard.model` | one printable line | `"claude-fable-5-2"` | The `model:` line of `omelette-coder-hard.md` — the coder's own template under a third name |
| `agents.coderHard.effort` | `low` \| `medium` \| `high` \| `xhigh` \| `max` | `"high"` | Its `effort:` line; why high: [ORCHESTRATION, Effort by role and model](ORCHESTRATION.md#effort-by-role-and-model) |
| `agents.tester.model` | one printable line | `"claude-sonnet-5-6"` | The `model:` line of `omelette-tester.md` |
| `agents.tester.effort` | `low` \| `medium` \| `high` \| `xhigh` \| `max` | `"high"` | Its `effort:` line (`high` plus the second pass the template carries) |
| `agents.tester.maxTurns` | positive int | `80` | Its `maxTurns:` line — how many turns the tester gets before the harness stops it. It is honoured: the agent stops at the limit and the orchestrator is told it can continue it (measured 2026-09-06). Raise it and continue: `omelette-fleet set agents.tester.maxTurns=<n> && omelette-fleet rules --agents` — the new definition is picked up by Claude Code's watcher, usually within seconds, sometimes minutes — then **continue the same tester** rather than re-dispatching, so its context is kept (in Claude Code, `SendMessage` to the tester's agent id). Do it yourself: it is a config change, not a code change. |
| `agents.reviewer.model` | one printable line | `"claude-opus-5-6"` | The `model:` line of `omelette-reviewer.md` |
| `agents.reviewer.effort` | `low` \| `medium` \| `high` \| `xhigh` \| `max` | `"xhigh"` | Its `effort:` line — review is judgement, the thing a release pays for |

**Three coders, one text.** `omelette-coder-medium` and `omelette-coder-hard` are `omelette-coder`'s template rendered under other names: the body is the coder's word for word, the `description:` line names each one's route, and each one's `name:` and its block are its own. They ship *beside* the coder, not instead of it: the coder's own default is `"high"` (on six real tasks it failed no more often than xhigh at 70 % of its cost, and medium first did not pay: [MEASUREMENTS](MEASUREMENTS.md#the-ladder-medium-high-and-xhigh-on-six-tasks-2026-12-22)), and the hard coder runs on Fable 5.2 as a named route from the session's own quota, never as a default. Which one a brief goes to is the rule in [ORCHESTRATION](ORCHESTRATION.md#what-each-agent-is-handed). The package does not check model access: an install without Fable points `agents.coderHard.model` at a model it has, one where Opus 5.6 or Sonnet 5.6 is switched off or refused (an Enterprise plan before its admin's switch, a gateway that does not list them) points the other roles at `claude-opus-5-5` / `claude-sonnet-5-5`, and `doctor` does not probe it. `set` reads the role name without regard to case, so `agents.codermedium.effort` is the same key as `agents.coderMedium.effort`, and `agents.coderhard.effort` as `agents.coderHard.effort`. `agents.coderXhard` went with the `omelette-coder-xhard` definition in 1.15.0: a block left in the file is ignored with one warning at render, and `set agents.coderXhard.<key>=…` is refused by name.

**Exact ids, not aliases.** The model defaults are exact ids (`claude-opus-5-6`, `claude-sonnet-5-6`, and `claude-fable-5-2` for the hard coder), not aliases: an alias follows the client's own mapping, which can lag a release. `omelette-fleet set agents.tester.model=sonnet` still renders the alias for an install that prefers it. These are first-party ids: on a provider that names models differently (Bedrock, Vertex, Foundry), set `agents.<role>.model` to that provider's id or back to the alias — not tested here. The measurement behind it and the effort each role runs at: [ORCHESTRATION, Effort by role and model](ORCHESTRATION.md#effort-by-role-and-model) and [Spawning sub-agents](ORCHESTRATION.md#spawning-sub-agents-model-and-effort).

The templates carry `{{model}}`, `{{effort}}` and `{{maxTurns}}` where those values go, and **`rules --agents` renders from the config as it is at that moment**. So a change here does not reach a session until you re-render:

```bash
omelette-fleet show agents                        # values and where each came from
omelette-fleet set agents.tester.maxTurns=120
omelette-fleet rules --agents                     # re-render; Claude Code's watcher picks it up —
                                                  # usually within seconds, sometimes minutes
```

The definition is refreshed at the same package version — the marker is the proof of ownership, and a changed value simply makes the content differ, so the run reports `written … (v0.3.1, was 0.3.1)` rather than pretending nothing happened. `set` prints the same reminder:

```
agents.tester.maxTurns  80 [default] → 120 [file]
  note: `omelette-fleet rules --agents` re-renders the definitions with the new value.
```

**When a default changes.** A definition on disk is a rendered file, so a new default in the package reaches it only when `omelette-fleet rules --agents` runs — an upgrade alone rewrites nothing, and `update` only prints the refresh command. At that refresh a key you never set follows the new default: the file is rewritten with the new value and the run reports it `written`. A key you set yourself keeps your value — `omelette-fleet set agents.coder.effort=xhigh` survives any later change of the default, because a value in the config file beats the built-in one. A config file that `install` created from an example before 1.6.1 already sets `agents.coder` and `agents.tester` explicitly, so it counts as set: delete those keys from the file to follow the defaults — `set` refuses an empty value for an agents key. The 1.6.1 example has no `agents` block. `doctor` counts the definitions and reads their markers; it does not compare what they say with the config, so `omelette-fleet show agents` is where you see what the next refresh will write.

Validation is deliberately forgiving in one direction: an unknown agent, an unknown key or an invalid value in the file is a **warning**, and the built-in default is used — because the alternative is `rules --agents` refusing to write a definition the session needs. Through `set` the same mistakes are refused outright and nothing is written. There are no environment overrides for this block.

### Handoff settings

The `handoff` block configures the other managed file that is rendered rather than read at call time: the guard hook's two ledger hooks, the `PreCompact` stamp and the `SessionStart` print. What each does: [The handoff hooks](#the-handoff-hooks).

| Key | Type | Default | Meaning |
|---|---|---|---|
| `handoff.enabled` | boolean | `true` | `false` renders a guard that neither sweeps nor stamps the ledgers on `PreCompact` and `SessionStart` nor prints the handoff on `SessionStart` (the stragglers line and the units-off line still print); the git guard is unaffected, and `ledger sweep` and `doctor` still sweep |

**The compaction gate is not in this block.** `handoffGate` belongs to the fleet pane mod, not to `fleet.config.json`: a plugin option, default `false` ([the mod's options](#the-fleet-pane-mod)). What counts as a fresh handoff, which ledgers are read and what is never held: [MODS, "The handoff entry and the compaction skip"](MODS.md#the-handoff-entry-and-the-compaction-skip).

The guard is one file copied into a project, and it loads three modules from this package, from the package root rendered into it: the ledger sweep (`core/ledger.mjs`), the stragglers scan (`core/stragglers.mjs`) and the rules module (`core/rules.mjs`, for the units-off line) — so the value is **substituted into the script** at `rules --hooks` time, exactly the way the agent definitions get theirs, and it reaches a session on the next `rules --hooks`, not before:

```bash
omelette-fleet show handoff                 # the value and where it came from
omelette-fleet set handoff.enabled=false
omelette-fleet rules --hooks                # re-render the guard, then paste nothing: the wiring is unchanged
omelette-fleet doctor | grep '^handoff'     # what the INSTALLED guard will do
```

`doctor` reads the value back out of the installed script rather than out of this file, because the version marker cannot tell a stale switch from a current one — a changed value renders at the same version. So `handoff       stamp and print on · ledgers: 1` is a statement about the hook, and `set` without `rules --hooks` visibly does not move it.

`handoff.threshold`, `handoff.contextWindow` and `handoff.compactSummary` left with the estimator in 1.5.0: a config file that still carries one gets a warning per key and the key is ignored, and `set` refuses them. The hooks are silent unless `.omelette/` holds a ledger, the register or the backlog, and `doctor` says `ledgers: none (nothing to stamp — omelette-fleet ledger open <plan> starts one)` when no ledger exists. Validation is the same as everywhere else: an invalid value is a warning and the default, and `set` refuses it outright.

### Workflow settings

The `workflow` block configures the third managed file that is rendered rather than read at call time: the rules file itself, `.claude/rules/omelette-fleet.md`. Two keys, each deciding one sentence of its branch-per-feature bullet: how a finished feature branch reaches main, and who pushes.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `workflow.merge` | `session` \| `pr` | `"session"` | `session` renders *"The session merges the branch into main itself once every review is clean and it is confident the work is ready."* `pr` renders *"The session opens a pull request from the feature branch and never merges into main itself; merging is the operator's or the repository's gate."* |
| `workflow.push` | `operator` \| `session` | `"operator"` | Rendered straight after the merge sentence, under either merge policy. `operator` renders *"Pushing and tagging wait for the operator's explicit approval."* `session` renders *"The session pushes, tags and publishes the release itself, and says what it pushed."* The default changes no rule: it is the ruling every install had before the key existed (until 2026-12-10 the merge sentence ended `…ready; pushing and tagging wait for the operator's explicit approval.` — the same words, one join apart). |

The template carries `{{merge}}` and `{{push}}` where the sentences go, so — exactly like the agent definitions and the guard — a change reaches a session on the next render and not before:

```bash
omelette-fleet show workflow                  # the values and where they came from
omelette-fleet set workflow.merge=pr
omelette-fleet set workflow.push=session
omelette-fleet rules                          # re-render the rules file
omelette-fleet doctor | grep -E '^(merge|push) policy'  # what the file it wrote actually says
```

The file is rewritten at the same package version — the marker is the proof of ownership and a changed value simply makes the content differ — so the run reports `written … (v0.3.7, was 0.3.7)` rather than pretending nothing happened.

**The policies are printed where you would look for them.** `doctor` puts `merge policy  session (rules rendered)` in its per-project block with `push policy   operator (rules rendered)` under it, and `install --rules` prints `merge policy: session (rules rendered)` and `push policy: operator (rules rendered)` after the files it wrote. The value is the one in the config; the parenthesis is where the rendered rules file stands beside it, in the same words for both lines:

| Parenthesis | Means |
|---|---|
| `rules rendered` | The file carries that same sentence |
| `config; rules not re-rendered — run rules` | The file still carries the other one (the config alone changes no session) |
| `config; rules from another version — run rules` | The file is ours but carries none of this key's sentences: another version of the package rendered it |
| `config; rules newer than this install` | The file's marker names a newer release, and it does not carry the configured sentence. `rules` leaves it alone: update this install, or, when no newer omelette-fleet of yours wrote it, inspect it and run `rules --force` |
| `config; no rules file` | This project has no rendered file of ours at all, in either scope |

A file is re-rendered at its own scope: a global one gets `run rules --global`. Since 1.15.1 every rules file of ours a session has in its context is read, the project's then the global one (one path is listed once, as global, when the working directory is the home directory), and with two files the parenthesis is:

| Files of ours | Parenthesis |
|---|---|
| none | `config; no rules file` |
| one | the rows above, `run rules` or `run rules --global` by its scope |
| two, both spell the configured policy | `rules rendered` |
| two, at least one does not | `config; project rules <state>, global rules <state> — run <commands>`; `<state>` is `rendered`, `not re-rendered`, `from another version` or `newer than this install`; `<commands>` names each file in the second or third state, and `— run` goes with none: `rules`, `rules --global`, or `rules and rules --global` |

**The PR-gated hint.** While the policy is `session` **and** the repository looks like one whose changes go through pull requests, the line ends with one hint: `— this repository looks PR-gated: consider set workflow.merge=pr`. Three signals, and any one of them is enough:

| Signal | Where it looks | Only when | Bound |
|---|---|---|---|
| A pull-request template | `PULL_REQUEST_TEMPLATE.md`, or `pull_request_template.md`, at the root, under `.github/` or under `docs/`, or any `.md` file inside `.github/PULL_REQUEST_TEMPLATE/`, the directory GitHub reads when a repository offers several | always | The fixed paths are read with `stat`, which follows a symlink to a regular file; the directory form is `lstat`ed, entry by entry, so a linked-in file is not a template. Its listing stops at 64 entries, in the order the filesystem hands them over, because this is a hint and not a search |
| A `CODEOWNERS` file | Those same three places (root, `.github/`, `docs/`) | always | A regular file; a symlink to one counts, because the lookup follows links |
| Branch protection | `gh api repos/{owner}/{repo}/branches/main/protection` exiting 0 for the repository you are standing in | **only** when no file said so, and only when `gh` is on your PATH | Five seconds. No `gh`, no network call at all; a `gh` that fails for any reason whatsoever says nothing |

Never read as a signal:

- a directory carrying one of those names — it is not a template;
- a symlink where `.github/PULL_REQUEST_TEMPLATE/` should be — the multiple-template directory is read without following a link out of the repository, so it is not scanned at all, and a linked-in `.md` inside a real one is not a template either;
- the entries of that directory past the 64th.

**A hint, never a fault.** No exit code moves, the fleet opens and merges nothing, and a `pr` policy is never questioned — a repository with no template can still be gated by a rule nobody wrote down.

Validation is the same as everywhere else: an invalid value is a warning (`omelette-fleet rules` prints it on stderr and renders the default sentence), and `set` refuses it outright. There are no environment overrides for this block.

### Hygiene settings

The `hygiene` block configures what the [ledger sweep](#ledgers-and-the-decisions-register) keeps in a project's `.omelette/`. Unlike `handoff` and `workflow`, nothing renders it: the sweep reads it at every run (`ledger sweep`, `doctor`, and the guard at a session start and before a compaction), so a change reaches the next sweep with nothing to re-render. Whole numbers from 0, and **0 means never** for each key.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `hygiene.touchedKeepDays` | whole number from 0 | `14` | A `touched-*.md` in `.omelette/reports/` older than this many days is removed, unless a ledger left in `.omelette/`, the backlog or the register names it. `0` keeps every one |
| `hygiene.reportsKeepDays` | whole number from 0 | `60` | The same for any other regular file directly in `.omelette/reports/`. `0` keeps every one |
| `hygiene.laneMaxKB` | whole number from 0 | `64` | A standing ledger (`branch: main`, `master` or `trunk`) over this many KB that holds two handoff blocks or more is cut at its last one. `0` never cuts |

```bash
omelette-fleet show hygiene                    # the values and where each came from
omelette-fleet set hygiene.reportsKeepDays=0   # keep every report
omelette-fleet ledger sweep --dry-run          # the two lines the next sweep would act on
```

A value that is not a whole number from 0, an unknown key under `hygiene` (judged by own property, so `toString` or `constructor` is as unknown as any other name), a `hygiene` that is not an object, a fleet config that is not valid JSON and a `version` above 1 are each a **warning** and the built-in default for that value — and while a warning stands, the sweep **removes no report and cuts no ledger** and says so in one line (`reports: the hygiene settings could not be read whole (…) — nothing removed`, `lane: <name> not cut — …`), but only when something would otherwise have been removed or cut: a typo must not turn a 0 for never into 60 days. `show hygiene` prints the warning, `doctor`'s `.omelette` row repeats it, and `set` refuses the bad value outright. There are no environment overrides for this block.

## The handoff hooks

What `omelette-fleet rules --hooks` does for the ledger, event by event. The rules file keeps only the obligations; the mechanism is here. Both handlers read `<session cwd>/.omelette/ledger-*.md` — the directory the session runs in, not the repository the plan is about — so **a ledger kept in another repository gets neither the stamp nor the print**. Nothing happens unless `.omelette/` exists: a ledger, the register or the backlog in it is the opt-in. Two lines are the exception: the [stragglers line](#the-stragglers-line), on every `SessionStart` and `PreCompact`, and the units-off line, on every `SessionStart` (it says the rules file was rendered with other units switched off than the config switches off).

| Event | What the guard does for the ledger | Switched by `handoff.enabled` |
|---|---|---|
| `PreToolUse` (`Bash\|Write\|Edit\|NotebookEdit`) | Nothing for the ledger: it refuses a guarded role's `git` write, a truncation of a [curated file](ORCHESTRATION.md#guard-v2-the-rules) and the reviewer's writes outside its report | No: it runs whatever the switch says |
| `PreCompact` | On a sub-agent's own compaction, nothing about ledgers: no sweep, no stamp, no print. Else runs the [sweep](#ledgers-and-the-decisions-register), appends `## Compaction <ISO> (trigger: …) — branch <b> · HEAD <h> — re-read this ledger before continuing` to every ledger left open or untracked (nothing is stamped when no ledger exists), prints the handoff reminder or, when an open ledger's last handoff is at most 30 minutes old, that it is written, and only then writes the [stragglers line](#the-stragglers-line) (since 1.15.1: the scan is paid after the stamp) | Sweep and stamp: yes. The stragglers line: no |
| `SessionStart`, every source | Writes the stragglers line and the units-off line first, runs the sweep when `.omelette/` holds a ledger (it prints only the sweep's errors here: a removal, a cut and every refusal are silent, see `ledger sweep` and `doctor`), and on `compact` and `clear` prints the handoff (neither for a sub-agent's own compaction): the last handoff of each open ledger, then of each untracked one, the decisions register's tail and the backlog's first table — an open ledger with no handoff block, and a ledger, a register or a backlog git tracks, only by name — under a marker line `--- omelette-fleet · read before continuing ---` | Sweep and print: yes. The stragglers and units-off lines: no |
| `SubagentStop` (no matcher) | For a guarded role only, writes `.omelette/reports/touched-<role>-<first 8 of the agent id>.md` — [the touched reports](#the-touched-reports) | No |

What each event does and its bounds (the print's byte and line budgets, the `newer handoff:` line, the clocks and caps on the git calls and the transcript read): [SECURITY, "The guard hook"](SECURITY.md#the-guard-hook).

<a id="the-stragglers-line"></a>**The stragglers line (1.14.7).** `stragglers: N — <pid> <age> <what>; …`, three processes at most, then `… <n> more`: a unit server of this package, run by node, whose parent is gone (pid 1), and a node process older than 10 minutes whose command line names a path under the temp directory's `omelette-<name>`, where `<name>` is 1–64 characters of `[A-Za-z0-9._-]` (a longer name, or one with other characters, is not a row). Only **this user's** processes are listed: the guard reads them with one `ps -axo pid=,ppid=,uid=,etime=,command=` through `core/stragglers.mjs` (`/bin/ps`, else `/usr/bin/ps`; no shell; 1 s, then `SIGKILL`; since 1.15.1) and drops every row whose `uid` is not its own before anything else. It kills nothing. Nothing is printed when it finds none, when `ps` fails or runs past 1 s, or when the guard's package has no such module. `doctor` prints the same scan with a 5 s bound, one `stragglers` row per process — pid, age, class, path — closed by one continuation row, `nothing killed — <reason>` (the reason by class, as below), or `stragglers    none`; it is a note, never a fault, and `doctor`'s exit code does not change. On `PreCompact` the ledgers are swept and stamped first and the scan runs after, so a slow `ps` never delays the stamp; `SessionStart` keeps the line as the print's first slot.

What it does not cover:

- The scan sees what `ps` shows it: under a sandbox that hides other processes it finds nothing and says nothing. Rows of other users are dropped, never printed. A busybox `ps` refuses the arguments, and the scan then prints nothing.
- A path in a row is escaped and cut to 160 characters. A command line is not proof of ownership, which is why nothing is killed.
- Work still owed is listed too. A unit server whose client went away finishes the calls it holds ([Cancellation](#cancellation)) and is a server with no parent meanwhile — each call for as long as its own tool's bound allows, which is the unit's `timeoutS` for most and well past it for three: `gemini_test` (`gemini.testTimeoutS`), `mistral_security_repro` (`mistral.reproTimeoutS`) and `gemini_deep_research` (three stages, each with a retry); a live call older than 10 minutes whose CLI runs under node (codex from npm's wrapper) is a node under a fleet scratch. The guard's line ends by the class of the rows it lists: when any is a server, `(nothing killed: a server with no parent may still be finishing a call)` — look before killing, since a kill loses the answer the drain would spool for `<unit>_result`; when every listed row is a scratch process, `(nothing killed: a process under a fleet scratch may be a call or a test still running)`. A drain is bounded by its calls: after a kill the pipes get 5 s, so no call outlives its bound by more than that ([Cancellation](#cancellation)).
- With the fleet mod installed, a session start with a straggler may show the line twice: the settings hook's print and the mod's copy of it. Not verified by a run.
- A print that would hold only this line is not a handoff print: the line goes alone, without the `read before continuing` marker.

**What the hooks do not do.** They stamp and they print the block you wrote. Nothing measures the context and nothing holds a turn: over five compactions the nudge, the gate and the summary rescued nothing the session had not written itself ([MEASUREMENTS](archive/MEASUREMENTS-2026.md#the-handoff-hooks-over-five-compactions)); an operator whose `settings.json` still wires `PostToolUse`, `Stop` or `PostCompact` to the guard gets exit 0 and a `doctor` line naming the entries to remove.

A changed value reaches a session only through a re-render — `omelette-fleet set handoff.enabled=false && omelette-fleet rules --hooks` — because the value is substituted into the script ([Handoff settings](#handoff-settings)).

**The settings snippet wires four events.** `rules --hooks` prints a `hooks` object with `PreToolUse` (matcher `Bash|Write|Edit|NotebookEdit`), `PreCompact` and `SessionStart` (no matcher), and `SubagentStop` (no matcher); the snippet and how to merge it are in [ORCHESTRATION, "Layer 3: the guard"](ORCHESTRATION.md#layer-3-the-guard). A group merged with the matcher `Bash` alone does not run the `Write` rules, and without `SubagentStop` there is no touched report; `doctor` names both. The mod can deliver the same refusals ([MODS](MODS.md#the-guard-delivery)).

<a id="guards-json"></a>

### `guards.json`: the guards this install rendered

`~/.omelette/guards.json` (the fleet home; `OMELETTE_HOME` moves it) is the record of the guard scripts `rules --hooks` rendered: one object, absolute path of a script to `{ "sha256": "<hex>", "version": "<package version>" }`. It is not part of `fleet.config.json` and nothing in it is a setting.

| Question | Answer |
|---|---|
| Who writes it | The CLI, and only the CLI: `rules --hooks` (and `rules --global --hooks`) records each guard it writes or finds up to date, and with `--remove` drops the record of the one it removes, through a temporary file renamed over the record, mode 0600 |
| Who reads it | The pane mod, which runs a copy of the guard only when its bytes hash to the value recorded under its exact path ([MODS](MODS.md#the-guard-delivery), [SECURITY](GUARD.md#mod-runs-project-script)); and `doctor`, for its `guard` line. The settings hook reads nothing of it and runs the script your settings name |
| Bounds | A record over 1 MiB, absent, not a regular file or not a JSON object is no record at all to a reader, and `rules --hooks` writes over none of these but the absent one: it names the file, leaves it as it is and exits 1, because a rewrite would lose every other project's record; an entry whose key is not an absolute path or whose hash is not 64 lowercase hex digits is dropped; a script over 4 MiB is not one we rendered |
| What "not recorded" means | `doctor`'s guard line names a copy the mod would pass over (`project guard not recorded by this install — the mod will not run it: run omelette-fleet rules --hooks`, only when no project copy on its walk is recorded; the home copy: `… run omelette-fleet rules --global --hooks`), and, with no copy recorded, `no guard copy recorded by this install, the mod runs none`. The copy exists, but its bytes are not the ones recorded under its path: it was rendered before 1.16.0, edited by hand, or came with a cloned repository. From a subdirectory the `rules --hooks` advice ends in `in <project root>`. Over a record that is there and does not read, neither is said: the `guard` line and `next` name the file and what is wrong with it |
| How to fix it | Render the guard again where it lies: `omelette-fleet rules --hooks` for the project's copy, `rules --global --hooks` for the user's. A guard whose marker names a newer release is left alone only while its bytes are recorded here: a newer install of yours wrote it. One that is not recorded is replaced, whatever version it claims. Until then the mod answers with no guard from that copy; a settings hook, if wired, is unaffected. When `guards.json` itself does not read, mend it first, or remove it and render each project's guard again: until then `rules --hooks` writes the script and prints the snippet, records nothing and exits 1 |

### The touched reports

`.omelette/reports/touched-<role>-<id8>.md` is what a guarded role's loop wrote, recorded when it stops: `# touched — <role> <agent id>`, a `transcript:` line, a `skipped:` line when part of the transcript was not read, one `- <path> (<tool or bash write>)` line per file in first-seen order, since 1.16.0 one `- (<program> ran inline code: files it wrote are not listed — compare git status)` line for each interpreter (`python3`, `node`, `perl` …) that ran code given on the command line, then `tool calls: <n> (<tool>: <count>, …)`. The record lists what the loop asked to write: a call the guard or the harness refused is listed too (the `tool_result` is not read). The guard reads the agent's own transcript, `agent_transcript_path` of the event, and only from under `~/.claude/projects` or `$CLAUDE_CONFIG_DIR/projects`: it opens it read-only without following a symlink, reads at most 16 MiB in 64 KB chunks, drops a line over 1 MiB and stops at 2 s, saying what it skipped. The report is written through a temporary file renamed over the name; a symlinked `.omelette/reports` is refused, and any failure is one stderr line, never a refusal. Nothing reads it by rule: the session compares four git commands instead ([ORCHESTRATION, "What each agent is handed"](ORCHESTRATION.md#what-each-agent-is-handed)). The sweep removes a touched report once it is older than `hygiene.touchedKeepDays` (14) days, unless a ledger still in `.omelette/`, the backlog or the register names it ([Hygiene settings](#hygiene-settings)).

## Ledgers and the decisions register

A ledger belongs to a branch. Its first lines carry `branch: <name>`: it is **open** while that branch exists as a local branch or is the one `HEAD` names (a branch with no commit yet has no ref), **closed** once the branch is gone, and **untracked** without the line — every ledger written before 1.7.3. `branch: main` (or `master`, `trunk`) is a standing ledger and never closes. Write the header by the command, not by hand: a header naming a branch that does not exist yet — written before `git switch -c`, or with a typo — is a closed ledger at the next session start and is swept without a word. The sweep and the counts read `.omelette/ledger-*.md` in the root alone; of `.omelette/archive/` only the session-start print reads anything, the last handoff of its newest 20 ledgers.

**A file git tracks is the repository's, not the session's.** One `git ls-files` per sweep says which files under `.omelette/` are tracked. A tracked ledger is **foreign**, whatever its header: its rulings are not taken, it is not moved or cut, and one line names every such ledger. To adopt one, `git rm --cached .omelette/<name>`. A tracked report is not removed, and a tracked `.omelette/decisions.md` redirects nothing: it still takes the rulings of the session's own ledgers, and the print names it without showing it. When git cannot say (missing, silent, failed) the sweep stops with nothing swept; outside a repository nothing is tracked.

**A tracked register takes a standing ledger's rulings on that ledger's branch only.** A line written while another branch is checked out would be committed there. So, when a standing ledger holds a ruling the register lacks and git tracks the register file (`register: docs/DECISIONS.md` in a repository that holds it), the sweep reads which branch `HEAD` names. On another branch, or with `HEAD` detached, it writes none of that ledger's rulings, does not cut that ledger, and goes on with the rest. An untracked register, and a closed ledger's rulings, wait for no branch; on a branch older than the register's first commit the file reads as untracked. The line, the same under `--dry-run`:

| Line | When |
|---|---|
| `standing: <ledger> — <n> binding ruling(s) wait for <branch>: <register> is tracked and HEAD is not on that branch` | `HEAD` is not on the branch the ledger's header names |
| `standing: <ledger> — <n> binding ruling(s) wait: git <command> failed (<git's first line>)` | git could not say whether the register is tracked (`ls-files`) or what `HEAD` names (`symbolic-ref`); `… did not answer within 2 s` for a silent one |

| Command | What it does |
|---|---|
| `omelette-fleet ledger open <plan>` | Writes `.omelette/ledger-<plan>.md` headed `branch: <the current branch>`. Exit 0 on success. Exit 2 on a usage error: no plan, an extra argument, an unknown flag, or a plan name that does not start with a letter or digit and hold only letters, digits, `.`, `_` and `-`. Exit 1 on a refusal, one line on stderr: a detached HEAD; a HEAD outside `refs/heads/`; a branch name that cannot be written as a header; a file that exists; a plan name whose ledger already sits in `.omelette/archive/` (the two would collide once closed); a `.omelette` that is not a directory of this project, or is the fleet home; git missing, silent, or not looking at a repository |
| `omelette-fleet ledger sweep [--dry-run]` | For each closed ledger, in name order: copies every `Ruling(binding):` line (fenced code and an inline-quoted `` `Ruling(binding):` `` excluded; a fence nothing closes hides nothing) to the register, appends `closed <ISO> by sweep — <n> binding rulings → <register>` to the ledger, and moves it to `.omelette/archive/` — never over a file of the same name, which is reported and left in place (as is a ledger on a filesystem without hard links: `not moved`, the move is a link and an unlink; one cut short between the two is finished by the next sweep). A standing ledger's `Ruling(binding):` lines go to the register too, at every sweep and before the cut; the ledger stays as it is, and `standing: <ledger> — <n> binding rulings → <register>` is printed only when lines were added. A ruling held twice — dated in the log and undated in a handoff block — is one register line: the date is no part of the match, and a `superseded by …` appended to a line, however it is joined, leaves its ruling held, so a struck ruling is not added again. A ruling withdrawn on the next line is not copied ([below](#withdrawn-rulings)). The register is appended to, never rewritten; two sweeps at one moment may each add the same ruling. Lists each untracked ledger and leaves it alone. One line per action, and exit 0 for every ledger outcome, even a refusal (the refusal is the line, not the exit code); exit 2 on a usage error (an extra argument, an unknown flag); without git, with a refused `register:` line, or outside a repository with a ledger whose branch git would have to look for, it says so once and writes nothing; `--dry-run` prints the same lines and writes nothing. A `.omelette/` that is the fleet home itself (`~/.omelette`, or `OMELETTE_HOME`) is not a project: the sweep reports nothing there. Then two more steps, below. A ledger step that stopped (git missing, silent or failed — `sweep: git <command> failed (<git's first line>) — nothing swept` — a refused `register:` line, a `.omelette` that is not a directory, or — only when a closed ledger is to be moved — an `archive` that is not a directory: `sweep: .omelette/archive is not a directory — nothing swept`) stops both. With no closed ledger to move, an `archive` that is not a directory stops nothing here: the reports step runs, and only the cut refuses (`lane: <name> not cut — .omelette/archive is not a directory`) |

**Nobody has to call the sweep.** The guard runs it at every `SessionStart` and before the `PreCompact` stamp; `doctor` runs it and prints its lines. The command is there for the operator and for the rules file.

**The reports step.** After the ledgers, the sweep prunes `.omelette/reports/` — that directory only, top-level regular files only; a subdirectory and everything in it is never touched. A `touched-*.md` older than `hygiene.touchedKeepDays` (14) days and any other file older than `hygiene.reportsKeepDays` (60) is removed, age being the modification time, unless its name appears in a ledger still in `.omelette/` (open, standing, untracked, foreign, or a closed one a collision held in place), in `.omelette/backlog.md` or in the register — compared case-folded, as a substring, so a name inside a longer path keeps the file. A link, a directory and a file with a second hard link are never removed: they are left and named. One line per sweep, the same under `--dry-run`:

```
reports: removed 12 (3.4 MB), kept 2 named by an open ledger; left 1 not single regular files: <name>; stopped at 2 s — 40 left
```

The step is one line or none. It has one 2 s deadline, checked before each entry of both passes and before each ledger file read for names. Pass 1 `lstat`s every entry before anything is removed; pass 2 takes each entry past its keep in name order and checks `.omelette`, `reports/` and the file again (device, inode, size, mtime) right before the `unlink`. The ledgers, the backlog and the register are read for names at most 16 MiB together (the ledgers in name order, then the backlog, then the register; 4 MiB each at most). Names are printed escaped.

*Every line the reports step can print* (all begin `reports: `; `<code>` is the error code, `<s>` is `2 s`; the same under `--dry-run`). Every line ending `— nothing removed` removed nothing:

| Line | When |
|---|---|
| `.omelette/reports cannot be read (<code>) — nothing removed` | `.omelette` or `.omelette/reports` cannot be `lstat`ed, or `reports/` cannot be listed, for a reason other than being absent (an unreadable `.omelette` prints this same text) |
| `.omelette is not a directory of this project — nothing removed` | `.omelette` is a symlink or not a directory |
| `.omelette/reports is not a directory (a symlink is refused) — nothing removed` | `reports` is a symlink or not a directory |
| `stopped at <s> before every file was looked at — <r> not looked at; nothing removed` | The deadline passed during pass 1 |
| `<name> is dated after now — the clock may have jumped; nothing removed` | A file in `reports/` is dated more than a minute after now |
| `the hygiene settings could not be read whole (<warning>) — nothing removed` | A file is past its keep and the hygiene settings carry a warning ([Hygiene settings](#hygiene-settings)); `<warning>` is the first one, cut at 200 characters |
| `.omelette could not be listed for its ledgers (<code>) — nothing removed` | The directory listing that finds ledgers left out of the read failed |
| `<n> ledger file(s) in .omelette could not be read (<name>) — nothing removed` | A `ledger-*.md` in `.omelette/` is neither among the ledgers read nor one the sweep moved (unreadable, a link, not a regular file); `<name>` is the first. A name it holds may keep a file |
| `<name> could not be read for the names it holds (<code>) — nothing removed` | A ledger, `backlog.md` or the register could not be read whole (`EFBIG` for one over 4 MiB; for the backlog also a link, a directory, unreadable); an absent backlog or register does not stop the step |
| `the ledgers and the backlog hold more than 16 MiB to read for names — nothing removed` | The files to read for names together pass 16 MiB; `the ledgers, the backlog and the register hold …` when the register is the one past it |
| `stopped at <s> reading the ledgers for names — nothing removed` | The deadline passed before a ledger, the backlog or the register was read |
| `removed <n> (<size>), kept <m> named by an open ledger` | At least one entry past its keep was removed, kept by a name, or left (next row); `<size>` is `999 B`, `2 KB` or `9.6 MB`; `--dry-run` counts what would go. The `<m>` are named by a ledger left in `.omelette/`, by the backlog or by the register |
| `…; left <j> not single regular files: <name>, …` | Suffix: an entry past its keep is a link, a directory or has a second hard link; it is left and named, five names shown, then `, +N more` |
| `…; stopped at <s> — <r> left` | Suffix: the deadline passed in pass 2; `<r>` entries past their keep were not handled |
| `…; stopped — .omelette/reports changed under the sweep` | Suffix: before an `unlink`, `.omelette` or `reports/` was a link or no longer the directory pass 1 saw; a non-zero `<n>` removed before it stays removed |

Nothing is printed, and nothing is removed, when `.omelette` or `reports/` is absent, when no entry is past its keep, and when entries were past it but nothing was removed, kept, left or stopped (each was gone or changed before its turn; such a file is skipped without a word).

**What can appear with nothing past its keep.** Only the refusals that come before the keep is looked at: the first five rows (a `.omelette` or `reports/` that cannot be read, is a link or is not a directory; the pass-1 deadline; a file dated after now). The other rows, the hygiene-warning line among them, need an entry past its keep; the lane's warning line needs a ledger that would otherwise be cut. A config with a warning and nothing to remove or cut prints nothing.

**The lane cut.** A standing ledger over `hygiene.laneMaxKB` (64) KB that holds two `## Handoff` headings or more (fenced ones do not count; a fence nothing closes hides none) has everything above its last heading moved to `.omelette/archive/<ledger name>-<date of that handoff>.md` — the date from the heading, else the sweep's local day; the file is created new, synced and read back, never over an existing one — and is rewritten through a temporary file as its header, one line `earlier lines: archive/<file>`, and the last handoff with what follows it. The ledgers are tried in name order and **at most one is cut per sweep**: a refusal is not a cut, so the next standing ledger is tried; after a cut the ones not yet examined wait for the next sweep. The cut leaves the ledger its access and modification times — a cut is not an event in the ledger, and the SessionStart print reserves its first place by modification time where the handoff headings do not decide, and a fresh time would give it to the lane ledger instead of an open plan. The two forms and the refusals are in the table below. This is the one sanctioned rewrite of a curated file; the guard's rule for sessions and roles is unchanged ([ORCHESTRATION, "Guard v2: the rules"](ORCHESTRATION.md#guard-v2-the-rules)). The sweep does not read `.omelette/archive/`, so after a cut a report named only in the archived part is no longer protected: the next sweep removes it once it is past its keep. A `Ruling(binding):` line of a standing ledger is in the register before the cut, and so is any report it names.

*Every line the lane cut can print* (all begin `lane: `; `<name>` is the ledger's name, `<file>` the archive file `<ledger name>-<date>.md`, `<code>` an error code; the same under `--dry-run` as far as the refusal does not depend on a write — a dry run stops before the archive is created). Every `not cut` line leaves the ledger whole; where an archive file had been created it is removed:

| Line | When |
|---|---|
| `<name> cut at its last handoff — the lines above it → .omelette/archive/<file>` | A cut: archive written, ledger rewritten |
| `…; bytes appended during the cut were not carried over (<code>)` | Suffix on the line above: another writer appended to the old file during the cut and the append to the new one failed. The cut is done; those bytes are in the old file only, which the rename replaced |
| `<n> more standing ledger(s) not looked at in this sweep` | After a cut, when standing ledgers after it in name order were not examined, whether or not any of them is over its limit; the next sweep looks at them |
| `<name> not cut — its name is not a plan name` | The name after `ledger-` does not start with a letter or digit and hold only letters, digits, `.`, `_`, `-`, in 64 characters at most |
| `<name> not cut — not a single regular file` | The ledger has a second hard link |
| `<name> not cut — over 16 MiB — cut it by hand` | The ledger is over 16 MiB |
| `<name> not cut — not valid UTF-8` | The bytes do not round-trip through UTF-8 |
| `<name> not cut — the hygiene settings could not be read whole (<warning>)` | The ledger is over `laneMaxKB` with two handoffs or more, and the hygiene settings carry a warning |
| `<name> not cut — its branch: line is not above its last handoff` | No `branch:` line in the header lines, or it sits after the last handoff |
| `<name> not cut — its last handoff would not read as one after the cut (a fence opens in its header)` | The rewritten text would not show the last handoff as a heading |
| `<name> not cut — .omelette/archive/<file> exists; left in place` | The archive name is taken (found before the write, or when the create meets an existing file); the existing file is untouched |
| `<name> not cut — .omelette cannot be read (<code>)` | `.omelette` cannot be `lstat`ed |
| `<name> not cut — .omelette is not a directory of this project` | `.omelette` is a symlink or not a directory |
| `<name> not cut — .omelette/archive is not a directory` | `archive` exists and is a symlink or not a directory (checked before and after it is made) |
| `<name> not cut — .omelette/archive cannot be made (<code>)` | `mkdir` of `archive` failed for a reason other than it existing |
| `<name> not cut — .omelette/archive/<file> cannot be created (<code>)` | The exclusive create failed for a reason other than the name existing |
| `<name> not cut — .omelette/archive/<file> could not be written (<code>)` | The write or sync of the archive failed |
| `<name> not cut — .omelette/archive/<file> did not read back whole` | The archive's bytes differ from the lines it was to hold |
| `<name> not cut — .omelette/archive/<file> could not be read back (<code>)` | The read-back failed |
| `<name> not cut — it changed while it was being cut; the next sweep tries again` | The ledger is not what it was when its rulings were taken, or the second read found another file or other bytes |
| `<name> not cut — it could not be read again (<code>)` | The second read of the ledger failed |
| `<name> not cut — it could not be rewritten (<code>)` | The rewrite through the temporary file and rename failed |

Nothing is printed when `hygiene.laneMaxKB` is 0, when the entry is not a regular file or cannot be opened, when it is not over the limit, or when it holds fewer than two handoff headings. The hygiene-warning row appears only for a ledger that would otherwise have been cut.

**Who sees what.** At a session start the guard prints only the sweep's errors; a removal, a cut and every refusal above are silent there, visible in `ledger sweep [--dry-run]` and in `doctor`. A project whose `.omelette/` holds reports but no ledger is not swept at a session start. `doctor` runs the sweep **for real** — there is no dry run in it — so running `doctor` just to look deletes the project's reports past their keep.

**The register** is `.omelette/decisions.md`. One line per binding ruling:

- ``- <path>:<line> · `<fragment>` · <date> · <plan> · Ruling(binding): …`` when the ruling carries a pointer — at the end of the line, or right before the marker (`… path:line · `fragment` · Ruling(binding): …`), moved to the front so `omelette-fleet check <register>` verifies it; a trailing one wins when both exist;
- `- <date> · <plan> · Ruling(binding): …` without one.

A line of the register, or of any file given to `omelette-fleet check`, is read as a pointer in the first form only. The same `path:line · ` behind bold marks, a table bar, a checkbox or a short label (`F1 ·`, `… Ruling(binding):`), with a range of lines (`a.js:3-9`) or with a space in its path is `malformed`: `check` prints the line and exits 1, and `doctor` counts it among the stale pointers. A label in backticks, or one over 48 characters, is not seen.

The date is the ledger line's own leading date, else the sweep's local day. A line that no longer binds gets `superseded by …` appended; nothing deletes one. A line counts as struck when it contains `superseded by` anywhere in it, case-insensitive, not only at the end, or when `~~` strikes it (below); `doctor`'s `struck` count uses the same rule. The strike opens with these words: with another word before them (`— now superseded by B`) the sweep does not find the ruling in front of them and may add it again. A line struck with `~~…~~` — whole, from its date on behind a leading pointer, or over the ruling alone, its marker included or not, with or without `superseded by …` — leaves its ruling held too.

<a id="withdrawn-rulings"></a>**A ruling withdrawn in its ledger.** The sweep leaves out a `Ruling(binding):` line whose next line that is not blank opens with `Superseded by:` (any case; an indent, a `-` or `*`, a date and a time may stand before it; not in a fence). Not seen, and struck in the register by hand:

- a withdrawal further down in the ledger;
- one written after a sweep had copied the ruling.

**Moving the register.** No key in `fleet.config.json` moves it: that file is yours, global to every project. The register's **first line** may: `register: docs/DECISIONS.md` sends the sweep, the print and `doctor` to that file instead. A refusal is one line, `register: <value> refused (<reason>)`, and the sweep writes nothing. What is refused:

| Value | Refused as |
|---|---|
| nothing after `register:`; a value with a control character | `empty`; `control characters` |
| an absolute path; a path with a `..` segment | `absolute path`; `contains ..` |
| a path whose directory resolves outside the project, or does not exist | `outside the project`; `its directory does not exist` |
| a target inside `.git/`, inside `.omelette/`, or the register file itself — judged by inode, so a symlinked directory or a different letter case does not slip past | `inside .git`; `inside .omelette`; `points at itself` |
| a name not ending in `.md` (`register: .env`) — a register is a markdown file; the print would carry any other file's tail into the session | `not a .md file` |
| a symlink, or an existing target that is not a regular file | `a symlink`; `not a regular file` |

| `doctor` prints | When |
|---|---|
| `ledgers       1 open (ledger-1.7.3.md → feat/1.7.3), 0 untracked, 22 archived` | `.omelette/` exists; counted after doctor's own sweep, whose lines follow it (`closed: …`, `standing: …`, `untracked: …`, `foreign: …`, `register: … refused (…) — nothing swept`). After the open count the row adds, when there are any, `N standing (…)` (a `branch: main`, `master` or `trunk` ledger), `N closed (…)` and `N unclassified (…)` — a ledger whose branch git could not be asked about (git missing, timed out, not a repository, or failed) — and `N foreign (tracked by git, not swept: …)`; then `N untracked, N archived`. No `ledgers` or `decisions` row for the fleet home |
| `.omelette     212 files, 4.3 MB · reports 140 (96 past their keep) · lane ledger 91 KB` | `.omelette/` of the project exists, read after doctor's own sweep: files and size (a `+` when the 2 s walk stopped early), the reports and how many are past their keep, the largest standing ledger — reports and ledgers git tracks left out of these, as the sweep leaves them. No row for the fleet home |
| `warning: lane ledger 91 KB — over hygiene.laneMaxKB (64)` | a standing ledger over its limit (with `laneMaxKB` 0 it is never said) |
| `warning: .omelette is 61.0 MB — over 50 MB` | the directory is over 50 MB |
| `warning: the hygiene settings could not be read whole (…) — the sweep removes no report and cuts no ledger until it is fixed` | a warning in the `hygiene` block or an unreadable fleet config |
| `decisions     docs/DECISIONS.md (via .omelette/decisions.md) — 25 lines, 0 struck, 0 stale pointers` | the register: its entry lines, the struck ones, and the pointers of the live ones `check` does not find `ok` |
| `warning: 2 open ledgers — …` | more than one open ledger; a standing one is not counted |
| `warning: 31 unstruck lines — …` | more than 30 live lines; no cap is enforced |

## Keys

Every unit understands these. Adapters may add their own (below).

| Key | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | boolean | `true` | `false` makes every spawning tool of that unit return an error; `<unit>_models` and `<unit>_result` still answer |
| `mode` | `"read-only"` \| `"workspace-write"` | `"read-only"` | Requested capability level. Subject to the ceiling — see below |
| `model` | string | `""` (vendor default) | Default model id for this unit. Must be in the unit's catalog, or it is ignored with a warning |
| `effort` | string | `""` (vendor default) | Default reasoning effort. Only meaningful for units whose catalog declares effort levels |
| `timeoutS` | positive int | `300` | Wall-clock bound for one vendor run. See the per-unit note below |
| `maxTurns` | positive int | `30` | Tool-loop cap. Consumed by Grok and Mistral (`--max-turns`; Mistral's built-in is `150`) |
| `outputCap` | positive int | `400000` | Characters of a run's stdout kept. The **last** ones — see the note below |
| `webSearch` | boolean | `true` | Whether the unit's web tools are available. grok: affects research only (review is local-only and never has web tools); `false` makes `grok_research` refuse (it is web-only and never gets read tools instead). codex: affects research only; review is always without |
| `status` | boolean | `true` | Write the status feed for this unit |
| `results` | boolean | `true` | Spool every answer of this unit to `<home>/results/<unit>/` before the response is sent |
| `resultsKeep` | positive int | `50` | How many spooled results this unit keeps. The oldest by `endedAt` go first |
| `resultsMaxBytes` | positive int | `52428800` | Byte budget for this unit's spool (50 MB). The newest result is never dropped for size |
| `cancel` | `"finish"` \| `"kill"` | `"finish"` | What a client's cancellation does to a run already in flight — see [Cancellation](#cancellation) |

Booleans accept JSON booleans and the strings `1/true/on/yes` and `0/false/off/no`, so the same values work from a file or an environment variable. Every key typed **positive int** in these tables (the common ones above, `agents.tester.maxTurns`, and the unit extras) is a WHOLE number above zero, given as a number or a numeric string. A fraction is refused rather than rounded, and so are zero, negatives and anything that is not a number. `timeoutS`, `mistral.reproTimeoutS`, `gemini.testTimeoutS` and `gemini.testRunTimeoutS` are also refused above 2147483.

### Unit-specific extras and built-in overrides

| Unit | Extra key | Built-in defaults |
|---|---|---|
| gemini | `allowRead` (boolean, `false`): `true` lets `gemini_research` and `gemini_deep_research` read local files outside the run's directory, any your user can ([what it costs](SECURITY.md#recommended-agy-allow-rules)). `testModel` (string, `Gemini 4 Neon (High)`), `testKeep` (boolean, `false`), `testRunTimeoutS` (positive int, `300`), `testTimeoutS` (positive int, `1500`), `testPrograms` (string, `node,npm,npx,pnpm,yarn,python3`): all for `gemini_test`, [its section](#the-gemini-unit-gemini_test-keys-and-the-call) | `timeoutS: 300` |
| grok | `imageMaxTurns` (positive int, default `8`) — turn cap for image runs only | `timeoutS: 300`, `maxTurns: 30`, `outputCap: 10000000` |
| codex | — | `timeoutS: 600`, `effort: "xhigh"`, `webSearch: true`, `outputCap: 4000000` |
| mistral | `reproTimeoutS` (positive int, `2400`), `maxPrice` (positive int, dollars, `10`), `reproMaxPrice` (positive int, `10`), `reproKeep` (boolean, `false`). All flat `mistral.<key>`, as is the rest: [the Mistral section](#the-mistral-unit-keys-and-homes) | `timeoutS: 1500`, `model: "mistral-large-4-0-3"`, `effort: "high"`, `maxTurns: 150`, `outputCap: 400000` |

### Which unit actually uses which key

| Key | gemini | grok | codex | mistral |
|---|---|---|---|---|
| `enabled`, `status`, `model`, `results`, `resultsKeep`, `resultsMaxBytes` | yes | yes | yes | yes |
| `mode` | `workspace-write` → `--mode accept-edits`, only when the call passes `cwd` | declared unsupported; always read-only | `workspace-write` → OS sandbox, review-with-`cwd` only | declared unsupported; always read-only. Repro is its own gate, `OMELETTE_ALLOW_REPRO`, not a mode |
| `effort` | **ignored** — the catalog bakes effort into the model id and declares no effort levels | `--reasoning-effort` (`low`/`medium`/`high`/`xhigh`); image runs send none | `model_reasoning_effort` (`low`/`medium`/`high`/`xhigh`/`max`/`ultra`); image runs send none | moves the alias within the model's family: `low`/`medium`/`high`/`max` (Large 4 offers the first three) |
| `timeoutS` | yes (see below) | yes | yes | review: yes. Repro reads `reproTimeoutS` instead (see below) |
| `maxTurns` | — | `--max-turns` | — | `--max-turns` (built-in `150`) |
| `outputCap` | bounds stdout; a capped run is marked partial or refused — see below | bounds stdout (built-in `10000000`); same — see below | bounds stdout (built-in `4000000`); same — see below | bounds stdout (built-in `400000`); same, marked `capped` |
| `webSearch` | — | research: `web_search,web_fetch`, or refused when `false`; review: never web | research: the CLI's own web mode, or `-c web_search="disabled"` when `false`; review: always `"disabled"` | — (no web tool is ever given) |
| `cancel` | yes — the runtime honours it for every unit | yes | yes | yes |
| `imageMaxTurns` | — | image runs only | — | — |
| `allowRead` | research and deep research: `read_file(*)` in the unit's own agy allow list; not read by a `gemini_research` run in `workspace-write` with a `cwd`, whose list is always empty | — | — | — |

Keys that a unit ignores are still valid config — they are simply never read. An unknown key *name* warns and is ignored, in `defaults` as well as in `units.<unit>`; so do, once each, an unknown unit under `units`, a unit entry that is not an object (`units.<name>: false`) and an unknown top-level block. One consequence of `defaults` being checked per unit: a key that is valid for one unit only (`imageMaxTurns`) warns for the units that do not know it, so put unit-specific extras under `units.<unit>`.

Leaving `model` unset means "the vendor's own default" for Gemini and Grok. **Not for Codex**: that unit runs with `--ignore-user-config`, so it pins the first catalog entry (`gpt-6.1-sol`) instead and logs that it did. Its built-in `effort` is `xhigh`, the fleet default since 2026-09-30, and a named model brings its own pairing unless an effort is configured: a run's effort is the call's `effort`, else one the operator configured (the file or `CODEX_EFFORT`), else the catalog pairing of the model the run resolved to (`gpt-6-luna` medium, `gpt-6-sol` high — each entry's `effort` in `codex_models`), else the built-in. `show codex` still prints the built-in with its source. A `codex.effort` in the file forces that one effort on every model, which is why the shipped example leaves it unset.

**doctor's `models` line** compares a vendor CLI's own default model with the catalog:

| Unit | Where the CLI's default comes from | What the line adds |
|---|---|---|
| grok | the `Default model:` line of `grok models` | a default the catalog lacks is what every call that omits `model` runs on |
| codex | the `visibility: "list"` entry with the smallest `priority` in `codex debug models --bundled` | the model the fleet pins — `(fleet config)` when `codex.model` is set and in the catalog, `(env CODEX_DEFAULT_MODEL)` when that variable set it, else `(catalog head)`. Codex always passes `-m`, so a default the catalog lacks leaves calls unaffected and only says the catalog is behind. When the pinned model is not in the bundled list the line ends `— NOT in this CLI's bundled catalog: update codex (codex-cli 0.157.1 refused a model its bundle lacked)` and no longer says calls are unaffected. `doctor` reads `CODEX_DEFAULT_MODEL` — and every other environment key — from its own shell, not from the MCP registration's `env` block, so its line can differ from what a running server pins |
| gemini | — | no line |
| mistral | — | no comparison: the line names the catalog head and the number of aliases (`models      <head> (catalog head) · <n> aliases · call mistral_models`) |

The codex line reads `--bundled`: the installed binary's catalog, not the server's, read with no network — `codex debug models` without the flag is the one refreshed from the server. It says what this binary ships with. The probe is a second process after `codex login status`, best-effort: a failure prints no line and never changes the login verdict.

### The Mistral unit: keys and homes

Every `mistral` key is flat, `mistral.<key>`; there is no nested block.

| Key | Default | What it does |
|---|---|---|
| `timeoutS` | `1500` | Review run: Vibe's `--time-limit` is `timeoutS - 15`; the hard kill is at `timeoutS`. Must be above 15 |
| `reproTimeoutS` | `2400` | The same for `mistral_security_repro` (`--time-limit` `reproTimeoutS - 15`). Must be above 15 |
| `maxPrice` | `10` | Dollars; Vibe's `--max-price` for a review run: a stop for a runaway run, not a bill: the runs draw on the plan's monthly Vibe allowance. With pay-as-you-go on, a run past the allowance is billed: set the cap to what one run may cost you. It counts at the prices the unit renders, cached input at its own rate, so it binds on the priced rows only: Mistral 5 Flash and Nano, GLM-5.3, Medium 3.5. `1` until 1.17.0, too little for one GLM-5.3 review (Vibe est. $2.84 on the replay, at the rates its catalog carried then; $1.88 at the prices rendered today) |
| `reproMaxPrice` | `10` | The same for a repro run |
| `reproKeep` | `false` | `true` keeps the repro run's directory (clone, tmp, output) and names the clone in the answer. A kept run is never swept: its owner record says `kept` and the sweep refuses it (1.15.1; a run kept earlier has no record and goes once a day old, so move it out of the runs root) |
| `maxTurns` | `150` | Vibe's `--max-turns`, both tools |
| `outputCap` | `400000` | Characters of stdout kept |
| `model`, `effort` | `mistral-large-4-0-3`, `high` | The unit default; `effort` moves the alias within its family, except that a configured or env effort does not move an id that states its level (`-low`, `-medium`, `-max`, `-off`) and is named in a call with no `effort`; a family's plain id still moves |

There is no `reproTools` key: a repro run gives Vibe `bash` only, because Vibe's in-process `read_file` follows a symlink out of the workdir (measured 2026-11-06), and beside a kernel sandbox it would be the hole.

**The two homes.** `VIBE_HOME` is `<fleet home>/vibe/review/` for review and `<fleet home>/vibe/repro/` for repro. The unit renders both before every spawn from its catalog (`units/mistral/models.js`) and the policy block: a file whose bytes differ is rewritten, a symlink on the way is refused. It also removes `auth_mechanism.json` from the home on every call: Vibe writes it, and a copy saying `api_key` outlived a move to OIDC sign-in, so every run failed with «Missing MISTRAL_API_KEY». A link at that name is unlinked, never followed. Whenever it renders, it writes `rendered.json` (`{ version, at }`) beside them. Vibe rewrites `config.toml` on every run and drops the version marker, so `doctor` reads the sidecar to print `rendered v<version> at <time>`. The repro home also holds `repro.sb`, rendered from the text the server read when it started (a server keeps it until its session restarts), and `shell.sh`. The operator's `~/.vibe` is never read or written. Edit nothing in a home: the next spawn overwrites it. A work directory that cannot be removed does not cost the answer; a repro run that changed the clone and ended without a final text returns the diff as a partial answer; a Vibe refusal naming «Missing MISTRAL_API_KEY» adds the sign-in help (`run `vibe` once in a terminal and sign in through the browser`).

**Environment.** `MISTRAL_DEFAULT_MODEL`, `MISTRAL_EFFORT`, `MISTRAL_TIMEOUT_S` set `model`, `effort`, `timeoutS`; `VIBE_BIN` points at a `vibe` that is not on `PATH`. `OMELETTE_ALLOW_REPRO` is the gate for the repro tool ([SECURITY](CONTAINMENT.md#mistral--policy-for-reads-a-kernel-for-every-shell-command)), and for `gemini_test` on the gemini registration ([the Gemini keys](#the-gemini-unit-gemini_test-keys-and-the-call)).

### The Gemini unit: `gemini_test` keys and the call

`gemini_test` (1.13.0) is the one Gemini tool with keys of its own (`allowRead` is the research tools': [above](#unit-specific-extras-and-built-in-overrides)). All five are flat `gemini.<key>` and, like every key, read fresh on each call. What the tool does and holds: [SECURITY](CONTAINMENT.md#gemini--gemini_test-agy-under-a-kernel-the-tests-under-another).

| Key | Default | What it bounds |
|---|---|---|
| `testModel` | `Gemini 4 Neon (High)` | The model of a `gemini_test` call that names none. Separate from `gemini.model` (research stays on Helium). A value outside the catalog refuses the call, and so does an id that is not a Gemini model (Claude); `doctor` marks either on its `test` line |
| `testKeep` | `false` | `true` keeps the run's directory (the copy, its tmp, agy's scratch home, the out directory with each round's log and diff) and names it on the answer's last line. The copy holds what the model wrote. A kept run is never swept: its owner record says `kept` and the sweep refuses it (1.15.1; a run kept earlier has no record and goes once a day old, so move it out of the runs root) |
| `testRunTimeoutS` | `300` | One run of the test command. A run past it is killed (its process group with it) and the round line says so |
| `testTimeoutS` | `1500` | The whole call, at least 90 (a smaller value is refused before the copy is made: `gemini.testTimeoutS must be at least 90`): no round, the first included, starts with less than 90 s of it left — agy's 60 s kill grace and 30 s of its own — a round that outlives it is ended, and the diff of what is there is taken. A budget of exactly 90 leaves no round its 90 s once the copy is made: set more. An agy round killed at it marks the answer partial and names this key. Within it, each agy round is also bounded by `gemini.timeoutS` |
| `testPrograms` | `node,npm,npx,pnpm,yarn,python3` | A comma-separated string: the program names a `testCommand` may start with. Each entry is a bare name (letters, digits, `.`, `_`, `+`, `-`); a path is refused. Add one with `omelette-fleet set gemini.testPrograms=node,npm,npx,pnpm,yarn,python3,go` |

None of the five has an environment name. **The gate** is not a key: `OMELETTE_ALLOW_REPRO=1` on the gemini server's registration opens `gemini_test` as it opens Mistral's repro tool ([environment overrides](#environment-overrides)); `OMELETTE_ALLOW_WRITE` does not.

**`doctor`** prints two lines for the tool. In the gemini block, always: the gate in `doctor`'s own shell (the registration's env decides), whether `sandbox-exec` is found (`macOS only (1.13.0)` where it is not), and the model, marked when every call would refuse it — ` — NOT in the catalog: gemini_test refuses every call until it names a Gemini id`, ` — a Claude id: …` with the same ending, or ` — not a Gemini id: gemini_test refuses every call until it names one`. A mark on the line, not a fault: `doctor`'s exit code does not change.

```
  test        gemini_test open in this shell (OMELETTE_ALLOW_REPRO=1) — the registration's env decides · sandbox-exec found · model Gemini 4 Neon (High)
```

closed, the same line reads `closed in this shell — the registration's env decides; set OMELETTE_ALLOW_REPRO=1 there`. And under `mcp timeout`, while gemini is enabled, the worst case against the wall-clock limit ([Client timeouts](#client-timeouts)).

**The call.** `prompt`, `cwd`, `patch` and `testCommand` are required; `deps`, `rounds` (1 to 5, default 3) and `model` are optional.

| Argument | Rule |
|---|---|
| `cwd` | Absolute path of the **top** of the git work tree. The copy is its HEAD; uncommitted and ignored files are not in it |
| `patch` | Absolute path of a patch file, 1 byte to 16 MB: `git diff HEAD` after `git add -N` of new files. A patch that does not apply, or changes nothing, is refused before any spawn |
| `testCommand` | The one command the unit runs, an argv array of 1 to 64 strings, no shell. Its first word is a name on `gemini.testPrograms` or a relative path under one of the `deps` entries; anything else, a program in the copy outside the dependencies included, is refused. So is a program, or its interpreter, that resolves outside the home under a place the test profile does not read — the temp root, any per-user temp area, `/private/tmp`, `/private/var/tmp`, `/Volumes`, `/Users/Shared` — unless it lies in this run's copy (a runner named through `deps`) or in the server's own node prefix; on `/Volumes` and `/Users/Shared` neither exception applies, and the program is refused as before. A bare name is looked up in the server's `PATH` without the entries under those places, and the test command's `PATH` leaves them out |
| `deps` | Installed-dependency directories, relative to `cwd`, each a directory git ignores whole (no tracked file in it, the operator's global excludes count), none being `.git` or `.omelette` or holding an entry of either name at any depth (a pip editable install from a repository leaves `.venv/src/<pkg>/.git`: refused, the path named), none at or under an agent's config directory (`.gemini`, `.agents`, `.agent`, `_agents`, `_agent`, `.antigravity`), every directory in it readable, no glob character, none overlapping another, each on the same volume as the OS temp directory. Each is copied into the copy at the same place by `cp -c` (copy-on-write on APFS: no data is duplicated) before round 1. Nothing else of the work tree enters the copy: no `.env`, no other ignored file. A path through a linked parent directory is refused: `is reached through a link — name the directory itself` when the link stays in the work tree, `resolves outside the work tree` when it leaves it |

```
# Node: npm test over a copy of node_modules
omelette-fleet call gemini gemini_test '{"prompt":"Test the new parseRange: the spec is docs/spec.md in the copy","cwd":"/abs/work/tree","patch":"/abs/task.patch","testCommand":["npm","test"],"deps":["node_modules"]}'

# Python: pytest from the copy of the venv
omelette-fleet call gemini gemini_test '{"prompt":"Test the new parse_range","cwd":"/abs/work/tree","patch":"/abs/task.patch","testCommand":[".venv/bin/pytest","tests/test_range.py"],"deps":[".venv"]}'
```

`.venv/bin/pytest` works because the unit relocates the copied venv's console scripts: a script that names the work tree's `.venv/bin/`, on its `#!` line or in the `/bin/sh` form pip writes for a path with a space, is rewritten to name the copy's, in the form the copy's path needs (the `/bin/sh` form when that path holds whitespace or a `#`, or the line passes 512 bytes). The base interpreter of a venv built on one under the home (pyenv, uv) is re-allowed read-only for the test command. An editable install (`pip install -e .`), a `pnpm` or `yarn` fetched by corepack under the home, Xcode projects, dependencies kept in the home (Go's module cache, Cargo's registry) and a test command that needs the network do not run: [what it misses](CONTAINMENT.md#gemini-test-misses). The call is never retried, and the answer is spooled: read it back with `gemini_result` or `omelette-fleet results gemini`.

## Resolution order

Per key, lowest to highest:

<img src="assets/diagrams/config-resolution.svg" alt="How one config key of one unit resolves — environment, unit block, top-level defaults, built-in — and where the write ceiling narrows the result." width="720">

1. the unit's built-in default (falling back to the schema default),
2. file `defaults`,
3. file `units.<unit>`,
4. the unit's environment variable.

Environment wins on purpose: it is the machine-local override and the escape hatch, and it is where the write ceiling lives. Every value carries the layer it came from, so a shadowed config value is visible rather than mysterious — that is what `omelette-fleet show` prints.

### Worked example

`~/.omelette/fleet.config.json`:

```json
{
  "version": 1,
  "defaults": { "timeoutS": 111, "webSearch": false },
  "units": { "codex": { "timeoutS": 222, "model": "gpt-5.6-terra" } }
}
```

with `CODEX_TIMEOUT_S=333` in the server's environment. `omelette-fleet show codex` prints every key with the layer it came from:

```
codex
  KEY              VALUE          SOURCE
  enabled          true           default
  mode             read-only      default
  model            gpt-5.6-terra  file
  effort           xhigh          default
  timeoutS         333            env:CODEX_TIMEOUT_S
  maxTurns         30             default
  outputCap        4000000        default
  webSearch        false          file:defaults
  status           true           default
  results          true           default
  resultsKeep      50             default
  resultsMaxBytes  52428800       default
  cancel           finish         default
  ceiling  closed — OMELETTE_ALLOW_WRITE does not list "codex" · effective mode: read-only
```

`timeoutS` shows `333` because the environment wins: the file said 222, `defaults` said 111, the built-in is 600. The four source labels are `default`, `file:defaults`, `file`, and `env:<NAME>`.

The `mode` row shows what the config *asked for*. When the ceiling clamps it, the clamp is spelled out inline — `workspace-write (clamped to read-only)` — so nobody reads the requested value off the table and believes it. `doctor` prints the same block per unit.

An invalid value does not poison the key — it warns and falls through to the next-lower layer. `"timeoutS": "soon"` in the file leaves `timeoutS` at the built-in default and logs `fleet config (file): grok.timeoutS = "soon" is invalid — ignored`.

### Editing with `set`

`omelette-fleet set` takes any number of assignments, validates each against the same schema (unknown unit, unknown key or an invalid value is refused and **nothing** is written; a model id is not checked against the catalog, `gemini.testModel` excepted: an id it no longer lists is written, and calls ignore it with a warning, which `show <unit>` marks), and keeps the rest of the file, writing through a symlinked config. The forms mix freely in one command:

| Form | Example | Edits | Reaches a session on |
|---|---|---|---|
| `<unit>.<key>=<value>` | `omelette-fleet set codex.timeoutS=900 gemini.model="Gemini Helium (High)"` | `units.<unit>`, merged | The next call ([Live reload](#live-reload)) |
| A three-part path with `agents` in front | `omelette-fleet set agents.tester.maxTurns=120` | The [agent block](#agent-settings) | `rules --agents` |
| A two-part path with `handoff`, `workflow` or `hygiene` in front | `omelette-fleet set handoff.enabled=false`, `omelette-fleet set workflow.merge=pr`, `omelette-fleet set hygiene.reportsKeepDays=0` | The [handoff](#handoff-settings), [workflow](#workflow-settings) or [hygiene](#hygiene-settings) block | `rules --hooks` (handoff), `rules` (workflow), the next sweep (hygiene: nothing to re-render) |
| A bare `key=value` with no dot at all | `omelette-fleet set contract=short` | A [fleet-wide key](#top-level-settings) | The next server start (`contract`; `updateCheck` also on the next `doctor` or `update`) |

`agents`, `handoff`, `workflow` and `hygiene` are the only words accepted in the first position that are not unit names, and the only bare keys accepted are `contract` and `updateCheck`. Four refusals:

- A name that is not declared in the schema is refused whatever it is, an inherited one (`constructor`, `toString`) included.
- An `effort` the unit's catalog does not list is refused with the list, as a call refuses it: codex takes `low`…`ultra`, grok `low`…`xhigh`, mistral `low`…`max` (`low | medium | high | max`), and gemini, whose catalog declares no levels, any string; an empty value (`set <unit>.effort=`) writes an empty string, which the runtime reads as unset — `show` prints `(unset) file`. A value written by hand (a 1.6.0 config may hold `none`) is marked by `show` and `doctor` — `effort  none  file — not in the catalog's list: ignored at call time, the model's pairing applies` (grok: the vendor default applies).
- A `gemini.testModel` the catalog does not list, or one that is no Gemini model (a Claude id), is refused with the list, as `gemini_test` refuses every call on it; an empty value (`set gemini.testModel=`) takes the key out of the file, and the default is back. A `<unit>.model` it does not list is written, with a note that calls will ignore it.
- It refuses to touch a file it cannot merge into — a broken one ([Live reload](#live-reload)), a relative `OMELETTE_HOME` or a link whose end does not exist included, or one whose `units` / `agents` / `handoff` / `workflow` / `hygiene` (or the `units.<unit>` / `agents.<agent>` it would edit) is something other than an object — because writing there would delete what is present rather than edit it. Fix those by hand.

On success it prints the before/after with sources:

```
codex.timeoutS  600 [default] → 900 [file]
```

It also warns you when a change will not take effect: an environment variable that still shadows the key, and a `mode` that needs `OMELETTE_ALLOW_WRITE` (or that the unit refuses outright).

`set` is a read-modify-write of the whole file, and the CLI assumes one person is driving it: two `set` runs racing each other can lose one side's keys. Run them one at a time.

## Environment overrides

Per unit (these are the names in each adapter's `envMap`):

| Config key | gemini | grok | codex | mistral |
|---|---|---|---|---|
| `model` | `AGY_DEFAULT_MODEL` | `GROK_DEFAULT_MODEL` | `CODEX_DEFAULT_MODEL` | `MISTRAL_DEFAULT_MODEL` |
| `effort` | — | — | `CODEX_EFFORT` | `MISTRAL_EFFORT` |
| `timeoutS` | `AGY_TIMEOUT_S` | `GROK_TIMEOUT_S` | `CODEX_TIMEOUT_S` | `MISTRAL_TIMEOUT_S` |
| `maxTurns` | — | `GROK_MAX_TURNS` | — | — |
| `imageMaxTurns` | — | `GROK_IMAGE_MAX_TURNS` | — | — |
| `webSearch` | — | — | `CODEX_WEB_SEARCH` | — |

Keys with no environment name for a unit can only be set in the file.

Fleet-wide:

| Variable | Effect |
|---|---|
| `OMELETTE_HOME` | The fleet home, an absolute path: [Location](#location) lists what it holds. Default `~/.omelette` |
| `OMELETTE_STATUS` | Overrides `status` for **every** unit (boolean words accepted). Source is reported as `env:OMELETTE_STATUS` |
| `OMELETTE_ALLOW_WRITE` | Comma-separated list of units whose `workspace-write` request is honoured. **The second key of the write ceiling** — see [SECURITY.md](SECURITY.md) |
| `ORION_ALLOW_GEMINI_MUTATE=1` | Legacy alias: opens the ceiling for `gemini` only |
| `OMELETTE_ALLOW_REPRO` | `1`/`true`/`on`/`yes` opens `mistral_security_repro` and `gemini_test`, each on the registration it is set on (a registration's env is per server). Its own gate: `OMELETTE_ALLOW_WRITE` does not open either, and it opens no write. The operator sets it, once, on the registration; no session sets it for a command of its own |
| `OMELETTE_ENV_PASSTHROUGH` | Comma-separated exact names or `PREFIX_*` patterns added to the child-environment allowlist for **every** unit. The escape hatch for a CLI that needs one more variable; add narrowly, and note the billing scrub still runs after it |
| `OMELETTE_UPDATE_CHECK` | `0`/`false`/`off`/`no` switches the release check off for every unit and for the CLI. It can only turn the check **off**: it is the machine-local kill switch, so setting it to `1` does not re-enable a config file that says `"updateCheck": false` |
| `OMELETTE_DEBUG_META` | `1`/`true`/`on`/`yes` makes a unit server log each `tools/call`'s `_meta` to stderr, to see whether a client sends a progress token. A debugging aid; no other effect |
| `CLAUDE_CONFIG_DIR` | Not a fleet setting, but `doctor` honours it: it looks for `.claude.json` there before `~/`, and prints which file it read; it also moves where `rules --global` writes, which global rules file counts, the settings files `doctor` reads and the transcripts the guard accepts |
| `OMELETTE_PKG_ROOT` | A **test hook**, documented as such in the CLI: it makes `update` (and the git-vs-npm install detection it uses) treat that directory as the package root instead of the real checkout, so the whole flow can be exercised against a throwaway fixture repo. Nothing else honours it — server paths, the shipped example config and `doctor` all still come from the real root, and a running MCP server keeps reporting its own version |

Binary location, if a CLI is not on `PATH`: `AGY_BIN`, `GROK_BIN`, `CODEX_BIN`, `VIBE_BIN`.

None of these reaches a vendor CLI: the fleet reads them itself. A vendor child gets the fixed allowlist, its unit's own exact names and what `OMELETTE_ENV_PASSTHROUGH` lists (no unit declares a pattern; only `OMELETTE_ENV_PASSTHROUGH` takes one) — the child environment is built, not inherited. Full list and ordering in [SECURITY.md](SECURITY.md#the-environment-allowlist). If a unit ignores a variable you set, check that it survives the allowlist before assuming the config layer dropped it.

## Update check

`updateCheck` (top level) and `OMELETTE_UPDATE_CHECK` (environment) govern one thing: whether this package may ask GitHub for its own latest release number. Nothing is downloaded and nothing is executed — the answer is a version string.

The answer is cached in `<home>/update-check.json`, written atomically with mode `0600`:

```json
{
  "checkedAt": 1756900000000,
  "latest": "0.3.1",
  "url": "https://github.com/adxd-og/omelette-fleet/releases/tag/v0.3.1"
}
```

`checkedAt` is a millisecond timestamp; the entry is reused for **24 hours** and then refreshed on the next check. A cache stamped in the future — a clock that moved — counts as stale rather than eternal, an unreadable or malformed file simply counts as no cache, and a failed request keeps the previous answer, which is what is reported meanwhile (a rate limit at 09:00 must not cost the answer that was already good at 08:00). The failure is written beside it as `failedAt`, and no second request is sent for **one hour**. `omelette-fleet update` asks every time, whatever the file holds. Delete the file to force a fresh check.

Precedence is deliberately asymmetric. The environment variable is the hard switch, set on the machine outside every project, and it can only *disable*; the config key is the soft one. So `"updateCheck": false` in the file turns the check off everywhere, and `OMELETTE_UPDATE_CHECK=0` turns it off even where the file says `true` — but `OMELETTE_UPDATE_CHECK=1` does not turn a disabled config back on.

With the check off, `doctor` prints `latest check disabled` (on a config that cannot be read, which may switch it off, `doctor` and `update` ask nobody and say `check skipped`, with the reason) and `omelette-fleet update` still works: the release number is advisory, and it is `git` that decides whether a checkout can be fast-forwarded.

## The fleet pane mod

`omelette-fleet rules --mods` prints how to install the fleet pane (a Claude Code mod shipped in this package) and writes nothing: no file, no setting. What the pane shows and how to install, update and remove it: [MODS](MODS.md).

The mod's three options (`autoOpen`, `animate`, `handoffGate`) are not in `fleet.config.json`: they belong to the plugin and are rows in Claude Code's plugin config menu. Defaults, effects and what else the mod reads: [MODS, "Commands and options"](MODS.md#commands-and-options) and ["What it reads and writes"](MODS.md#what-it-reads-and-writes). `doctor`'s `guard` line says whether the mod's copy is installed, enabled and current ([ORCHESTRATION, "What doctor says about the wiring"](ORCHESTRATION.md#what-doctor-says-about-the-wiring)).

## The ceiling, in config terms

`mode` is a *request*. The resolved config exposes both `requestedMode` (what you asked for) and `mode` (what the unit got). `workspace-write` survives only if the unit implements it **and** the environment lists the unit in `OMELETTE_ALLOW_WRITE`; otherwise it is narrowed to `read-only` and a warning is logged. A unit that does not implement the mode refuses it even with the ceiling open. Full rules in [SECURITY.md](SECURITY.md).

## Live reload

The file is `stat`ed on **every** resolution and re-parsed only when it is another file (device or inode) or its size or mtime changed. A toggle therefore takes effect on the next tool call — no server restart, no session restart.

A file that cannot be read as a JSON object is **broken**: unparsable (a byte-order mark and an empty file count; the message gives the position, line and column, and quotes nothing of the file), or a path that exists but cannot be resolved (a dangling link, a link loop). So is a config whose fleet home is a dangling link, or lies below one (a moved dotfiles directory, a link into a volume that is not mounted); the message names the link and where it ends. A path with nothing at it and no such link on the way is an absent file, which runs on the built-in defaults: a fleet home that does not exist yet, and also a home written as a plain path on a volume that is not mounted, which looks the same. A running server keeps the last good parse of that same file. With no good parse, `rules` (its `--remove` excepted, which reads no setting), `install`, `uninstall` and `set` change nothing and exit 1, their dry runs too, a unit server refuses to start, a running server refuses the tools that run its vendor CLI (`<unit>_models` and `<unit>_result` still answer), and `doctor` prints a `FAULT` and exits 1. The config layer cannot throw into a tool call. Warnings are logged once per process (stderr, prefixed with the unit name) rather than repeated on every call.

`contract` is read when a unit server starts, and the `agents`, `handoff` and `workflow` blocks are the other exception, for a plain reason: nothing reads any of them at call time. They are rendered into files on disk — `agents` into the sub-agent definitions by `rules --agents`, `handoff` into the guard script by `rules --hooks`, `workflow` into the rules file by `rules` — and until you run that command, the config and the files a session is reading disagree. (`hygiene` is read at every sweep and is not an exception.)

What is rendered into files — the rules, the agent definitions, the skill, the guard — reaches a session on a different clock:

<img src="assets/diagrams/managed-files.svg" alt="The config blocks and the package templates feed the three render commands, which stamp the version marker on the rules file, the agent definitions, the skill and the guard script; each arrow to the session says when that file lands, and doctor reads the markers, the handoff value and the merge and push sentences back." width="880">

## `enabled: false`

Disabling a unit is a runtime decision, not a registration one:

- Every spawning tool returns an error result naming the config path: `Error: unit "grok" is disabled in the fleet config (/…/fleet.config.json).`
- The unit's `<unit>_models` tool still answers — it is a local catalog read — and so does `<unit>_result`: what the spool serves was produced and paid for before anyone switched the unit off.
- **The tool list does not change for the running session.** `tools/list` is built when the server starts, so the client still shows the tools; they just refuse. Re-enable and the next call works, again with no restart.
- **The rules file follows on its next render.** `omelette-fleet rules` names the unit as switched off under the opening paragraph and drops it from the routing table — a row it was the only route for goes, a row with a fallback keeps the fallback. Until then `doctor` prints a `rules` row, and the guard's `SessionStart` print one sentence, for each rules file of ours — the project's and the global one — that is behind the config (since 1.15.1; before it, the first file found answered for both). A guard installed before 1.15.0 prints no units-off line, and one installed by 1.15.0 names the first file only, until `omelette-fleet rules --hooks` is re-run. `omelette-fleet set <unit>.enabled=false` prints the note ``omelette-fleet rules` re-renders the rules file with the new value.``

To remove the tools from the client entirely, use `omelette-fleet uninstall` (or `claude mcp remove`) and restart Claude Code.

## Cancellation

An MCP client can withdraw a request it is no longer waiting for by sending
`notifications/cancelled` with the request's id — Claude Code does this when you
press Esc, and also when its own timeout fires. On the wire the two are
indistinguishable, so what happens next is the operator's call:

| `cancel` | What happens to the run |
|---|---|
| `"finish"` (default) | The vendor CLI is left alone. The run ends normally, the status feed closes the call with its real outcome (`ok` / `error`) plus `detached: true`, and **no response is sent** — the client stopped listening, and the MCP spec says a response to a cancelled request is ignored |
| `"kill"` | Every process group the request owns is SIGKILLed at once, a pending retry delay is aborted, later pipeline stages never start. The feed closes the call with status `cancelled` |

One thing in the package ignores that setting, on purpose and for its own call only: `doctor --probe-sandbox` builds its runtime with `kill`, because it owns a deadline and a deadline that cannot reach the child is one the child outlives. Your configured policy is unchanged for every real tool call. What the probe does, each verdict it prints and its exit code: [SECURITY, "The sandbox probe"](SECURITY.md#the-sandbox-probe).

The default is `finish` on purpose. The units run on subscriptions with the
billing keys scrubbed out of every child environment, so a run that finishes
after a cancel costs window quota, not money — and what the default protects against is a *lost answer*, not a wasted one. An operator who mostly regrets
the runs they cancel sets `kill`:

```bash
omelette-fleet set codex.cancel=kill        # one unit
omelette-fleet set defaults.cancel=kill     # not accepted: `defaults` is edited by hand
```

`set` does not edit `defaults`; to change it fleet-wide put `"cancel": "kill"`
in the file's `defaults` block.

Two related guarantees, neither of them configurable:

- **A cancelled request never gets a response.** The result is recorded, not sent.
- **Closing the connection is not a cancellation.** When the client closes the
  server's stdin, the server stops reading, waits for the calls still in flight
  (each bounded by that unit's `timeoutS`, plus at most 5 s after a kill: see below) and only then exits. The drain runs
  only if no stop signal arrives first. On `SIGTERM`, `SIGHUP` or `SIGINT`
  — the code notes that Claude Code sends `SIGTERM` when a server outlives its
  closed stdin — the server stops its run sweep, kills the vendor process groups, removes the throwaway directories of the calls it was running (a research run's without a `cwd`, deep research's, an image run's, Mistral's review spool — never a `cwd` you passed, never a `run-*`) and exits within 1 s,
  without draining. `finish` therefore survives a client that closes stdin and
  waits; it does not survive a signal, or a `kill` of the server process.
- **A client that stops reading counts as gone.** The first write the server cannot deliver to stdout stops it reading stdin; the calls in flight finish and are spooled (`<unit>_result` serves them), and it exits 0 with one log line, `stdout closed by the client — finishing N call(s), then exit`. A stderr nobody reads is written no more.
- **Every call ends (1.15.1).** After a hard kill or an abort the pipes get 5 s (`KILL_SETTLE_MS`); if the CLI left a process holding them, both are destroyed and the call settles, its exit log line marked `PIPES-HELD`, `killed: true` and the stdout read so far. One exception: a CLI that wrote its answer and was seen to exit with code 0 before the hard kill, in a call nobody cancelled, ended by itself — `killed: false`, its answer not marked partial, the log line still `HARD-KILLED · PIPES-HELD`. A call is therefore bounded by `hardKillMs` + 5 s, and a server draining after its client went away is bounded by its calls' bounds. After the leader has exited, the group is signalled (by the hard-kill timer, the abort, or the settle's kill) only when it had a member at the exit and still has one; an empty group's id may already belong to someone else.
- **What a stop does not remove.** `SIGKILL` or a crash still leaves the work directories; a `run-*` directory is not removed on a signal either; the next call of the tool sweeps what its dead server left ([`gemini.testKeep`](#unit-specific-extras-and-built-in-overrides), `mistral.reproKeep`, and the `runs` row of `doctor`).

## How `timeoutS` differs per unit

| Unit | Behaviour |
|---|---|
| **gemini** | The value is handed to the CLI as `--print-timeout <timeoutS>s`, and the process-group SIGKILL sits **60 s above it** — so agy gets to report its own timeout first, and a hard kill means agy itself hung. The hard-kill error therefore names `timeoutS + 60`. A run agy ends at its own print timeout is not retried: with no text it is an error naming `gemini.timeoutS`, with text a partial answer. Default 300 s |
| **grok** | No CLI-side timeout flag exists, so the process-group SIGKILL at `timeoutS` is the only wall-clock bound. Default 300 s; the example config raises it to 1800 s — a thorough `grok_code_review` has been observed running 15 minutes, and a run the unit killed, or one that died by itself, returns every finished turn and the open one, marked partial. Exit 0 with no output is an error |
| **codex** | Same — hard kill only, at `timeoutS`. Default 600 s, because `codex_code_review` over a directory is a long call |
| **mistral** | Vibe gets `--time-limit timeoutS - 15` and stops itself first (`outcome: deadline`), still writing its answer and `export.json`; the answer comes back marked `stopped at the <timeoutS - 15>s time limit`. The process-group SIGKILL at `timeoutS` is the backstop (`hard-killed after <N>s`). Default 1500 s for `mistral_security_review`. `mistral_security_repro` reads `reproTimeoutS` (default 2400 s) in the same way, and its markers name `mistral.reproTimeoutS` as the key to raise |

A hard kill whose text was captured returns that text marked partial — `[<unit>: hard-killed after <N>s — …]` appended, `partial: true` beside `status: "ok"` ([STATUS-FEED](STATUS-FEED.md#what-ok-error-and-cancelled-mean) describes it); only a kill with nothing captured is an error naming the unit and the limit, e.g. `codex hard-killed after 600s (raise codex.timeoutS in the fleet config)`. `gemini_deep_research` runs several stages (decompose, parallel gathers, synthesis), each bounded separately, and each stage's wall is `timeoutS + 60 s` — agy is handed `timeoutS` and the process-group SIGKILL sits 60 s above it. The whole pipeline is up to 7 agy runs, more with retries, and commonly takes 3–10 minutes, longer on a heavy model.

## Client timeouts

`timeoutS` is the fleet's own bound. The **client** has two more, and a call dies at whichever comes first — `omelette-fleet doctor` prints both, as `mcp timeout`, and never as a fault:

<img src="assets/diagrams/timeout-walls.svg" alt="One call on a time axis, to scale: each unit's timeoutS and its SIGKILL (gemini 60 s later), deep research at 3 × 2 × (timeoutS + 60 s), the client's MCP_TOOL_TIMEOUT wall and its 30-minute idle window reset by a progress tick every 30 s; the call dies at whichever comes first, and its answer waits in the result spool." width="880">

```
mcp timeout   wall-clock: MCP_TOOL_TIMEOUT=2000000 ms (~/.claude/settings.json env) ≥ 1800000 needed · ok
              deep research: gemini_deep_research worst case: 3 stages × 2 attempts × (300 + 60 s) = 2160 s · ABOVE the wall-clock limit (2000000 ms) — run it deliberately
              gemini_test: worst case gemini.testTimeoutS = 1500 s + 300 s for the diff and the cleanup = 1800 s · within the wall-clock limit
              mistral_security_repro: worst case mistral.reproTimeoutS = 2400 s · ABOVE the wall-clock limit (2000000 ms) — lower mistral.reproTimeoutS or raise MCP_TOOL_TIMEOUT
              idle: CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT unset → 30 min default; grok.timeoutS=1800 s reaches it — units send progress every 30 s when the client passes a progress token; otherwise set CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT=0 or a per-server "timeout"
```

**Wall-clock — `MCP_TOOL_TIMEOUT`.** Milliseconds, one tool call. Unset means Claude Code's documented default of about 28 hours, which nothing here reaches; doctor reports that as `unset (default ~28 h) · ok`. What the fleet *needs* is the longest a single call can honestly take: the largest over the **enabled** units with no valid `"timeout"` on their own registration (**Per server**, below) of `timeoutS`, in milliseconds, with 60 s added for gemini only — its hard kill sits that far above the timeout it hands agy. With the example config (`grok.timeoutS: 1800`, `gemini.timeoutS: 300`, `codex.timeoutS: 600`, `mistral.timeoutS: 1500`) that is grok's 1 800 000 ms, because gemini's 300 + 60 s is nowhere near it. Below the needed value, the line ends `· TOO LOW` and doctor prints the snippet to merge — `{"env":{"MCP_TOOL_TIMEOUT":"1800000"}}` — into `.claude/settings.json` or `~/.claude/settings.json`. It is a paste: this package reads those files and never writes them.

Doctor resolves the variable the way the client does — the process environment first, then the `env` block of `.claude/settings.local.json`, `.claude/settings.json`, and the user scope's files under `$CLAUDE_CONFIG_DIR` or `~/.claude` — and names the file it came from, because a wall read out of the wrong file is worse than no reading at all. A file that exists and cannot be read, or does not parse, is named rather than skipped in silence — `settings: <path> unreadable — its values were not consulted`, once per file however many of doctor's readers opened it — because a variable written into a file with a trailing comma is a variable the client never saw. Three readers can trip over the same file and only one of them is after `env` values: the wall lookups here, the hook-wiring report behind the `hooks` line, and the ceiling lookup behind the `handoff` line, which is why the sentence names the file rather than the block.

**Per server.** A registration entry may carry its own `"timeout"` (milliseconds, at least 1000), which overrides the variable for that one server. Doctor reads it off the registration it already found and gives it a line of its own; a value the client would refuse is reported as ignored rather than counted as a bound. Such a unit is judged on that line alone and is no part of what the shared wall needs. With one on every enabled unit the wall-clock line reads `bounds no enabled unit, each registration has a "timeout" of its own · ok`.

**Idle — `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT`.** Milliseconds; `0` disables it. A stdio tool call that sends neither a response nor a `notifications/progress` for **30 minutes** is aborted for idleness whatever the wall-clock limit says, so a unit whose `timeoutS` reaches 1800 s sits exactly on it. The units send progress every 30 s **while the client passes a progress token** with the call, which is what keeps a long review alive. Claude Code ≥ 2.1.263 passes `_meta.progressToken` on every `tools/call`, and each progress notification resets the idle watchdog — verified in the shipped binary on 2026-09-08 — so this wall only bites on a client that does not; where one does not, set the variable to `0` or give that server its own `"timeout"`. Doctor names the unit that reaches the window.

**Deep research** gets one more line while gemini is enabled: `gemini_deep_research` runs three stages, each retried once, each bounded by `timeoutS + 60 s`, so the worst case is `3 × 2 × (timeoutS + 60)` seconds. It is informational — that tool is one to run deliberately — and it never produces a `next` line.

**`gemini_test`** gets one more line while gemini is enabled: the worst case is `gemini.testTimeoutS + 300 s`, 1800 s by default: from the end of the rounds or of the budget, whichever comes first, everything after them — a kept round's diff, the diff and its lists, the removal — shares one deadline 300 s later, each step at its own bound (a chmod or rm 30 s, a git call 60 s) and none past what is left; the diff's steps have the first 180 s, the removal the rest. A diff step the deadline cuts makes the diff unavailable in one line naming the step; a removal it cuts leaves the run, in one log line. A usual run spends a few seconds there. The line ends `within the wall-clock limit` or `ABOVE the wall-clock limit (<ms> ms) — lower gemini.testTimeoutS or raise MCP_TOOL_TIMEOUT` (or `raise the "timeout" of <name>`, when the registration's own is the wall). A call the client's wall cuts short keeps running, and its answer is spooled: `gemini_result`. Under the default `cancel: finish` a call the client dropped runs on to its budget and spends Gemini quota with no reader; `omelette-fleet set gemini.cancel=kill` ends it with the client. A first round that fails with nothing written — a failed sign-in, an exhausted pool, a brief too large for one command line, an agy output past `gemini.outputCap` — is an error result that names what to do; a later round that fails returns the answer marked partial. A `prompt` past 256 KB is refused, and a test program inside a `deps` copy must be a regular file of at most 1 GB. The 40 lines under a round line are the last of the 16 KB of output the unit keeps for the model, so very long lines leave fewer.

**`mistral_security_repro`** gets one more line while mistral is enabled, in the shape of `gemini_test`'s and against the same wall: the worst case is `mistral.reproTimeoutS`, 2400 s by default. Like the two above it is not part of the wall `doctor` recommends, which is the largest `timeoutS`. With a wall at `doctor`'s 1 800 000 ms the client can drop a repro call that is still inside its own bound. The run keeps going under the default `cancel: finish` and its answer is spooled, so `mistral_result` serves it; to let the client wait for it, set `MCP_TOOL_TIMEOUT` (or the registration's `"timeout"`) above `reproTimeoutS` in milliseconds.

## What `outputCap` does

Each run's stdout is held in memory, so it is bounded: the fleet keeps the **last** `outputCap` characters and drops what came before, which is what stops a runaway model from exhausting the server. The default of 400 000 characters is far above any answer a unit gives; the cap exists for the pathological run.

Keeping the *tail* is the right half for every unit here: a finished run's answer is the last thing it prints (Grok's `result` line, agy's envelope, Codex's final item), so a cap that bites takes the narration ahead of the answer rather than the answer. What it does mean is that a capped run's output starts mid-stream — and if the answer alone is bigger than the cap, it is cut open too. The units that parse a stream or an envelope (grok, codex, gemini) say which of the two happened rather than passing either off as a whole answer; Mistral's answer is plain stdout, so it only has the first case. The shape is the same in all four units: a capped answer carries `[<unit>: output capped at <N> chars — the beginning of the stream was dropped; treat the answer as partial]` and `partial: true` in the status feed. In grok, codex and gemini a capped run whose answer the cap cut open is an error naming that unit's key rather than a fragment returned as prose. What differs is where each CLI puts the answer:

- **grok** raises the built-in to **10 000 000** characters, because its streaming NDJSON carries thinking deltas, tool calls and one JSON envelope per text delta alongside the answer — the stream is many times the size of what you read, and 2 000 000 was not enough: an 869-second `grok_code_review` reached it, and its answer survived only because the authoritative `result` line is the last thing printed. The cost is memory, bounded per call by the cap: the tail queue holds the cap plus at most one chunk, measured in characters. Requests can overlap — one grok process per call in flight — so the bound multiplies by the calls running at once. Whole lines still parse: the answer is there, marked. Not one line parses — the answer rode one `result` line longer than the cap — and the call fails with `grok output exceeded the <N> char cap and the final result line was lost — raise grok.outputCap or narrow the task`. That last case is for the streaming research and review runs only: an image run's plain stdout has no lines to parse, so a capped one comes back marked like any other capped answer.
- **codex** raises the built-in to **4 000 000** characters. Its JSONL is one line per ITEM rather than one envelope per delta, so the stream is far closer to the answer's size than Grok's — but an agentic review prints a line for every reasoning item, every read-only command it ran in the sandbox and every file it read, and the answer is the LAST `agent_message`. A cap that bites therefore usually takes narration and leaves the answer, marked. When it cut into the answer's own line no `agent_message` survives, and the call fails with `codex output exceeded the <N> char cap and the final message was lost — raise codex.outputCap or narrow the task`.
- **mistral** keeps the 400 000 default. `--output text` makes stdout the answer itself, so a capped run is returned as the last `outputCap` characters with the marker; there is no envelope to lose.
- **gemini** keeps the 400 000 default. agy prints ONE JSON envelope, so a capped run usually leaves a front-truncated object that no longer parses, and the fail-open to raw stdout would hand back the middle of that object as the answer: it fails with `agy output exceeded the <N> char cap and the answer envelope was lost — raise gemini.outputCap or narrow the task` instead. The capped run that still parses is the one whose dropped front was a preamble the envelope survived intact; it comes back marked.

In grok, codex and gemini a hard kill is answered first — the salvaged text under both markers — and only a killed run with nothing to salvage names the cap, in an error naming both bounds. Every one of these cap errors is deterministic: the bounded retry skips it, because a second full run would be paid for and would hit the same cap. And a `gemini_deep_research` report built on any partial stage carries `[gemini: N of M stages returned partial answers]` under its title and `partial: true` with it.

Raise it per unit (`omelette-fleet set codex.outputCap=8000000`; Codex's built-in is 4 000 000) when a legitimately huge review is being truncated; narrowing the task is usually the better answer.

## What the result spool keeps

Every tool call that spawns a vendor CLI has its answer written to `<home>/results/<unit>/<resultId>.md` **before the response is sent** — a fenced header, then the answer verbatim. `omelette-fleet results <unit> <id>` and `<unit>_result` with that id print the same string, because both render the file they just read. Errors and refusals are spooled too: a call refused before the spawn is still an answer the caller may have lost.

| Header field | Holds |
|---|---|
| unit, tool, result id | Which call this was |
| model | Never empty — the table below |
| effort | The effort of the call; mistral: the level of the model that ran |
| usage | The tokens the run reported — [The `usage:` line](#the-usage-line) |
| timestamps, duration | When it started and ended, and how long it ran |
| status, `partial`, `detached` | How it ended, as the status feed records it |
| cwd | The `cwd` the call named; empty when it named none |
| prompt preview | The first 200 characters of the prompt |

| The model line shows | When |
|---|---|
| The explicit or configured id | A model was passed or configured |
| The id that ran, after an effort's move | mistral (`runsAs`), whether or not a model was named |
| The catalog head the adapter pinned itself | codex: it runs with `--ignore-user-config`, so it pins the catalog head and reports which one |
| `<id> (decompose, gather) + <id> (synth)` | `gemini_deep_research`, which picks its stage models out of the catalog and reports both — collapsed to one id when an explicit model made every stage the same. The pair is filed before the first stage runs, so a cancelled or capped report is still filed under the models it asked for |
| The literal `(vendor default)` | A tool that hands the choice to its CLI and never learns the id (`gemini_research`, `gemini_image` and every grok tool) |

It exists because an answer can outlive the request that asked for it. Claude Code abandons a stdio tool call at `MCP_TOOL_TIMEOUT`, and again after 30 minutes without progress; a cancelled call under `cancel: finish` is left to finish deliberately. In each case the run was paid for and the client is gone. `<unit>_result` (in a session) and `omelette-fleet results` (in a shell) read the file back, and neither starts a run.

**Whose answer it is.** Every session on a unit writes to the one spool, so the newest answer may be another project's. `<unit>_result` with no id still returns the newest; when another server process wrote it, one line above the header says so, with that process's pid and the call's `cwd` (`no cwd recorded` when the call named none). A server started again after a restart is another process too. An answer asked for by its id prints without the line.

**A listing line** — the last ten under a `<unit>_result` with no id, and `omelette-fleet results` — is `<result id>  <tool>  <status>[ partial][ detached]  <duration>ms  <startedAt>  <cwd>  "<the first 60 characters of the prompt>"`, with the unit after the id in the shell's listing and `(no cwd)` for a call that named none.

**Mistral's `export.json`.** Beside the spool, the Mistral unit keeps Vibe's raw `export.json` of every run (outcome, stop reason, usage, estimated cost, steps, the effective config) at `<home>/results/mistral/exports/<ISO time>-<pid>-<seq>.export.json`, `0600`, the newest `resultsKeep`. The answer's footer names it (`export=<path>`) and the alias that ran. The unit's fallback check rests on it, because the homes turn Vibe's session log off and no journal remains.

Retention is per unit and runs after every write and at server start: `resultsKeep` results (default 50), inside `resultsMaxBytes` (default 50 MB), oldest by `endedAt` removed first, abandoned `*.tmp` files older than an hour swept. A single result larger than the whole budget is kept anyway — it is the answer that was just paid for. `results: false` (per unit or in `defaults`) switches writing off; it does not hide what is already spooled. `doctor` prints `(disabled in config) — answers are not spooled` on the unit's `results` line.

### The `usage:` line

A record carries `usage: input=<n> output=<n> [cachedInput=<n>] [reasoning=<n>]` — directly under `effort:` — when, and only when, the run reported an input/output pair: Codex reports all four counts, Mistral input, output and `cachedInput` (from Vibe's `export.json`), Gemini and Grok the pair (`gemini_deep_research` the sum over every agy run that reported one, retries and failed gathers included); `codex_image` and `gemini_image` report usage when the CLI prints it, and `grok_image` / `grok_image_edit` never do. It is the same object the status feed's `end` event carries, so a snapshot and a spooled file can never disagree about what a call cost. **A missing line means the vendor said nothing, not that the call was free**, which is why `--stats` refuses to total a column that has one, and why a half-reported run (output tokens but no input) writes no line at all.

### `omelette-fleet results --stats [<unit>] [--since <when>]`

What the spool cost, rather than what it holds: one row per unit that has records, plus a total, over `calls`, `ok/error/cancelled`, `partial`, wall time (the sum of `durationMs`, as `1h 2m 3s`), the bytes those records occupy, and `tokens in / out`. The token cell is a number only when **every** call in the row reported one; otherwise it is `n/a (<k> of <n> calls reported)`, so a partial picture is never printed as a total. `--since` takes a window (`24h`, `7d`, at most `87600h` / `3650d`) or a date (`2026-09-09`, or a whole ISO timestamp — in UTC, or with the offset `git log --format=%cI` prints, `2026-09-25T18:47:00+03:00`) that spells a day which exists — `2026-02-30` is refused rather than read as 2 March — measures it against `startedAt`, and prints the window it used as a `since <ISO>` line above the table; a value that is neither is exit 1 with one line. Exit 1 also for an unknown unit, a result id or any other argument after the unit, `--stats --path`, and `--since` without `--stats`. Every other `--stats` call is exit 0 — an empty spool, or a window with nothing in it, prints `no results`. Retention bounds what can be counted: `--stats` sees what `resultsKeep` and `resultsMaxBytes` left on disk, not the whole history of the install.
