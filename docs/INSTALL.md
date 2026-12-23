# Install, wire, check, update

Everything after README's five commands: what each step writes, how `doctor` reports it, and how to keep the install current.

| Question | Where |
|---|---|
| What do I need before I start, and does it run on Windows? | [Requirements](#requirements) |
| How do I sign in to each vendor CLI? | [Log in to the vendor CLIs](#log-in-to-the-vendor-clis) |
| What does `install` register and create? | [Install the units](#install-the-units) |
| Which files does a project get, and when does a session see them? | [Give a project the rules](#give-a-project-the-rules) |
| How do I wire the guard hook, and how do I check it? | [Wire the guard](#wire-the-guard) |
| How do I see the fleet at work in a pane? | [The fleet pane](#the-fleet-pane) |
| What does `doctor` check, and what does its output look like? | [What doctor tells you](#what-doctor-tells-you) |
| Which registrations does `doctor` count as ours? | [Which registrations are ours](#which-registrations-are-ours) |
| What does each `doctor` line mean, and which ones are faults? | [Each line](#each-line) |
| What does the `next` line want me to do? | [The next ladder](#the-next-ladder) |
| When does `doctor` exit 1? | [When doctor exits 1](#when-doctor-exits-1) |
| Which `doctor` flags spend vendor calls? | [The sandbox probe](#the-sandbox-probe) |
| How do I stop approving every unit call by hand? | [Fewer permission prompts](#fewer-permission-prompts) |
| What CLI subcommands are there, and how do I test a unit without Claude Code? | [CLI](#cli) |
| How do I update, and what updates itself? | [Keeping it up to date](#keeping-it-up-to-date) |

## Requirements

- **Node 20 or newer.** There are no dependencies to install and no build step.
- **Claude Code**, with `claude` on your `PATH`. `install` registers the units through `claude mcp add`.
- **At least one vendor CLI**, installed and logged in: `agy` (Antigravity, for Gemini), `grok` (Grok Build), `codex` (Codex CLI) or `vibe` (Mistral Vibe; `uv tool install mistral-vibe`). `agy` must be 1.5.14 or newer, and `vibe` 3.1.4 or newer, for the approval policy (`--approval-policy`) every review passes: `doctor` faults an older one. The CLI versions each release was measured on are in [MEASUREMENTS](MEASUREMENTS.md). A partial fleet is normal. `install` skips a unit whose CLI is not on `PATH`, and the units you have work the same.
- **macOS or Linux.** `mistral_security_repro` and `gemini_test` are macOS only: their sandbox is `sandbox-exec`, and where that is missing the tool refuses and `doctor` says `macOS only`. Native Windows is not supported. The package runs on Windows through WSL. A native harness would need `.cmd` shims for the vendor CLIs and handling for path and file-mode differences; it is not built and has no date. CI runs on Ubuntu and macOS only.

omelette-fleet is not published on npm. You run it from a git clone, so `npx omelette-fleet` does not work.

## Log in to the vendor CLIs

| Unit | CLI | Log in with |
|---|---|---|
| **gemini** | `agy` (Antigravity) | agy has no `login` subcommand. Run `agy` once and sign in through its OAuth flow; the credentials land under `~/.gemini/`. To let it read local images and PDFs outside the call's `cwd`, run `omelette-fleet set gemini.allowRead=true`; what that opens, and the files to deny first: SECURITY, [Recommended agy allow-rules](SECURITY.md#recommended-agy-allow-rules). Antigravity's terms are a grey zone for this unit on consumer plans: [SECURITY](SECURITY.md#antigravitys-terms-a-grey-zone) |
| **grok** | `grok` (Grok Build) | `grok login`, or `grok login --device-code` |
| **codex** | `codex` (Codex CLI) | `codex login`, with your ChatGPT account |
| **mistral** | `vibe` (Mistral Vibe) | Run `vibe` once in a terminal and sign in through the browser. The login lives in the Keychain, and the unit runs on it only: `MISTRAL_API_KEY` is scrubbed. `doctor` cannot read the Keychain, so its `login` line checks that `~/.vibe/config.toml` or `~/.vibe/.env` exists and reads neither |

`doctor` shows each CLI's login state on its `login` line ([Each line](#each-line)).

## Install the units

```bash
git clone https://github.com/adxd-og/omelette-fleet.git
omelette-fleet/bin/omelette-fleet.mjs install
```

The CLI is the file `bin/omelette-fleet.mjs` in the clone. It is executable, so it needs no `node` in front. The rest of the docs call it `omelette-fleet`; an alias makes that name work in your shell:

```bash
alias omelette-fleet=/path/to/omelette-fleet/bin/omelette-fleet.mjs
```

What `install` does:

- It registers one MCP server per unit with `claude mcp add -s user`. The name is `<prefix>-<unit>`, and the default prefix is `omelette`: `omelette-gemini`, `omelette-grok`, `omelette-codex`, `omelette-mistral`. `--prefix <name>` picks another; `--units <a,b,c>` picks a subset. A re-run keeps the entry's `env` and `timeout` (through `claude mcp add-json`) and says what it kept, by name; any other field it finds there (`headers`, `alwaysLoad`, more words in `args`, a `command` that is not `node`) is named as not kept. The new entry's `command` is always `node`: one you pinned by hand is replaced. A `timeout` in quotes is not kept either, as the client ignores it.
  - **Values are never printed.** An entry is *bare* when it holds only `type`, the `command` `node`, one path in `args` and an empty `env`. With any other, `install` and `uninstall` print no value and no word of `claude`'s own message: you get its exit code and a command to run that shows the message.
  - **The restore copy.** Until the add succeeds, a copy of an entry that is not bare sits in `<fleet home>/install-restore/<name>.json` (mode `0600`). Under `CLAUDE_CONFIG_DIR` the name is `<name>.<hash of that registry's path>.json`, so one profile never uses or deletes the copy of another. A failed add, or a signal between the remove and the add, prints the command that restores the entry from that file, `CLAUDE_CONFIG_DIR` included. When the remove failed too, the old entry is still registered: the printed command is the add that failed, and a copy stays only when that add holds values. Once the entry is back, the next `install` that registers the unit from the copy, or writes its own, removes it; one left beside a bare entry is named, and yours to delete.
  - **The entry is gone and the copy is there:** the run registers from the copy — its `env` and `timeout`, never its `command` or `args` — says so by path, and removes it once the add succeeds. If the add fails, the copy stays and a re-run reads it again. A copy that is a link, not a regular file, unreadable, not a JSON object or without an `env` or `timeout` an entry can take is named with the reason and not used.
  - **The entry is there:** it wins. One that is not bare has its own copy written over an older one, which is named first; beside a bare one, and for a unit that is skipped, the copy is named and left alone. A directory of copies that cannot be entered is reported as that, with the error code.
- It skips a unit whose vendor CLI is not on `PATH`, unless you pass `--force`.
- It creates `~/.omelette/fleet.config.json` from `examples/fleet.config.json` if you have none. An existing file is never overwritten. What the example holds: [CONFIG, "Shape"](CONFIG.md#shape).
- Without `claude` on `PATH`, it registers nothing. It still writes the fleet config and prints the exact `claude mcp add` commands to run later. For an entry with `env` or `timeout` it writes that copy and prints `claude mcp add-json … "$(cat '<file>')"`; the next `install` that registers the unit removes the file.
- `--dry-run` prints every command and every write, and runs nothing, `gh` included. A directory you cannot write to is found by the real run only. An entry with something to keep is printed as `<entry>`, with the names of what is kept and no value, and no copy is written; an older copy the real run would write over is named.
- On a broken fleet config ([CONFIG, "Live reload"](CONFIG.md#live-reload)), a relative `OMELETTE_HOME` included, `install` and `uninstall` change no registration, write no file and exit 1 with the reason, dry runs too.
- An unreadable `.claude.json` stops the registrations: none is made and `install` exits 1, though it still does the fleet config (and the `--rules` files). Unreadable means a read error other than no-such-file, a dangling link, bytes that are not JSON, or a top level that is not an object; the message gives a position, never the file's bytes. Under `CLAUDE_CONFIG_DIR` with no `.claude.json` of its own, a broken `~/.claude.json` is not the registry and is ignored.

Restart Claude Code afterwards. The tools then appear as `mcp__<prefix>-<unit>__<tool>`, for example `mcp__omelette-codex__codex_code_review`.

## Give a project the rules

Run this **from inside the project**. Every file it writes lands under the current directory's `.claude/`; `--hooks` also records the script's checksum in `guards.json` in the fleet home:

```bash
cd /path/to/your/project
omelette-fleet rules --agents --hooks
```

You get the operating rules, the five sub-agent definitions, the `/omelette-test` skill, the guard script and the settings snippet to paste. `install --rules` does both halves in one run: it registers the servers, then runs exactly `rules --agents --hooks` in the current directory. Run that from the project, not from the clone. For a unit it skipped, `install --rules` prints the `set <unit>.enabled=false` that, with a `rules` after it, drops the unit from the rules file. `install --rules --dry-run` prints both halves and changes nothing.

The same files, one kind at a time:

```bash
omelette-fleet rules            # <project>/.claude/rules/omelette-fleet.md
omelette-fleet rules --global   # under $CLAUDE_CONFIG_DIR or ~/.claude instead
omelette-fleet rules --agents   # + the five sub-agent definitions and the /omelette-test skill
omelette-fleet rules --hooks    # + the guard script, and the settings snippet that calls it
```

Rules load on the next session start. Agent definitions and skills are picked up by Claude Code's watcher, usually within seconds, sometimes minutes. Restart if `.claude/agents` or `.claude/skills` did not exist before. Every flag, and what `rules` refuses to overwrite: [ORCHESTRATION, "Layer 2"](ORCHESTRATION.md#layer-2-the-rules-file-and-its-marker).

The rules also make the units cheaper to have around. With the rules file installed, each unit sends one line at `initialize` instead of the ~300-token fleet contract. What that line says and how to force the full one: [CONFIG, "The contract, and why auto is the default"](CONFIG.md#the-contract-and-why-auto-is-the-default).

## Wire the guard

The guard is optional. It is one script, `.claude/hooks/omelette-guard.mjs`, written by `rules --hooks`. It refuses a git write by one of the guarded roles (`omelette-coder`, `omelette-coder-medium`, `omelette-coder-hard`, `omelette-tester`, `omelette-reviewer`, and a leftover `omelette-coder-xhard` definition an earlier release wrote), a rewrite of a curated file (a plan ledger, the backlog, the decisions register) by any caller, and a reviewer's write inside the project other than its report. It stamps every open plan ledger at a compaction, prints the last handoff block into the session that follows a compaction or a `/clear`, and records the files a guarded role wrote when it stops ([SECURITY, "The guard hook"](SECURITY.md#the-guard-hook)). The guard is containment for the sub-agent roles, not a security boundary.

**Merge the snippet.** `rules --hooks` prints a settings snippet that wires four events: `PreToolUse`, `PreCompact`, `SessionStart` and `SubagentStop`. You merge it yourself, into `.claude/settings.json` or `.claude/settings.local.json`. A hook script does nothing until your settings call it, and omelette-fleet reads those files but never writes them. The snippet is a whole `hooks` object, so, as the printed line says: *"Merge this into your settings file (it is a whole hooks object — add the events it lists to an existing `hooks` block rather than replacing the file)"*. How the script path in it is quoted per platform: [ORCHESTRATION, "Layer 3: the guard"](ORCHESTRATION.md#layer-3-the-guard).

**Check it.** `doctor` reads both settings files and reports `hooks         project: v<version> (wired: PreToolUse, PreCompact, SessionStart, SubagentStop)`, or `NOT wired` with the reason. An event reads `wired, not verified` when its command only names the script, as a wrapper does (`sh run-guard.sh …/omelette-guard.mjs`): it counts as wired, and `doctor` cannot see that it runs the guard. So does one that can lose the guard's exit code: another command after it (`… || true`), a pipe, `&` (`&>log` is one to dash), `"async": true` or `"asyncRewake": true`; and one that does not hand the guard every event: a `<`, an `"if"`. A hook with `args` is read as the words Claude Code starts, with no shell. Not wired: a `node` whose script is not at the path the hook names, or that is not there itself, a `~` in quotes or a `$NAME` in single quotes (the shell expands neither), a `$NAME` outside quotes whose value holds a blank (the shell cuts the path there), a command that only prints the name (`echo`, `printf`, `cat`, `:`, `true`), one that starts the script with no `node` before it while the file is not executable, and a hook whose `timeout` is a string. A `guard` line says which of the two deliveries is wired: this settings hook, the fleet pane mod, or both. Every line it can print there: [ORCHESTRATION, "What doctor says about the wiring"](ORCHESTRATION.md#what-doctor-says-about-the-wiring).

## The fleet pane

`omelette-fleet rules --mods` prints how to install the fleet pane, and writes nothing. The pane is a Claude Code mod. It draws the orchestrator, its sub-agents and the four units, and who is calling whom. It also runs the guard, pins a guarded role's model to its definition and hands back the handoff block. Install, update and removal: [MODS](MODS.md#install-update-and-removal).

## What doctor tells you

`doctor` reports, per unit, the vendor binary and its version, the login state, the resolved config with sources, the effective mode and write ceiling, the MCP registration, and whether the status-feed directory is writable. Above the units it reports the managed files and the client's timeout walls. It reads Claude Code's `.claude.json` from `$CLAUDE_CONFIG_DIR` first and `~/` second, and prints which file it used: "not registered" against the wrong file would be a lie. It reads the project's `.mcp.json` too, and names it when it is there. It also scans for processes the fleet left running (the `stragglers` line) and, when the project has an `.omelette/`, runs the ledger sweep and reports what that directory holds.

Run it in the project. This is an abridged sample, cut to the header block, the project rows that matter most here and one unit block (gemini); `…` marks lines left out, and versions and paths are placeholders. Every line it can print is in [Each line](#each-line).

```console
$ omelette-fleet doctor
FLEET DOCTOR · omelette-fleet <version> · node <version> · <platform>
version       <version> · latest <version>
…
.omelette     <n> files, <size> · reports <n> (<n> past their keep) · lane ledger <n> KB
…
stragglers    none
runs          <n> kept, <n> in use, <n> to sweep at the next call
next          <the one thing still missing, when something is>

── gemini (Gemini) ───────────────────────────────────────────
  bin         agy → <path>   [AGY_BIN=(unset)]
  version     <version>
  login       OK — agy models listed <n> line(s)
  config      closed — OMELETTE_ALLOW_WRITE does not list "gemini" · effective mode: read-only
              <one row per config key: key, value, source>
  mcp         omelette-gemini registered (user) → node <path>/servers/gemini.mjs [file exists]
  status feed <home> is writable
  results     <home>/results/gemini · keep <n> · max <size>
  test        gemini_test closed in this shell — the registration's env decides; set OMELETTE_ALLOW_REPRO=1 there · sandbox-exec found · model <model>
…
No faults in units that are both enabled and registered.
```

### Which registrations are ours

A registration counts as ours by **where it points**, not by what it is called: the command is `node`, and its argument is exactly this clone's `servers/<unit>.mjs`.

- If you registered the units under your own prefix, `doctor` finds them anyway. It prints `prefix        orion (found on the registrations)` and reports under that name. A default install prints no `prefix` line.
- When other entries stand before every server of ours under one such prefix, `doctor` still reports under it, so the `mcp` lines name those entries.
- Two different prefixes are ambiguous. `doctor` names both, keeps `omelette`, and leaves the choice to `--prefix`.
- A server of ours by name that points at another clone is "registered elsewhere".
- A project-scope entry counts only for the project you are standing in.

### Each line

| `doctor` line | What it reports | Fault? |
|---|---|---|
| `node` | Only on a Node with CVE-2026-143945 (26.x before 26.15.1, the 27 alphas before 27.0.0-alpha.0.4.0): the version, the fixed release, and that the sessions running the units need a restart ([SECURITY](SECURITY.md#node-advisory)) | No: the exit code does not change |
| `version` | The fleet's own version and the latest release (`version … · latest …`), with `[run: omelette-fleet update]` when you are behind, `latest unknown — the check failed: <why>` (with the answer held from an earlier day, `(<version> on <day>)`), `latest check disabled`, or `latest check skipped` on a config that cannot be read | No: an unreachable GitHub is never a finding |
| `fleet home`, `fleet config` | Where the fleet keeps its files, and the config file it read; `(absent — built-in defaults in force)` when there is none, `(cannot be read — see the FAULT above)` when it is broken: a `FAULT` line at the top | Yes, when the config cannot be read |
| `claude CLI`, `claude config` | The `claude` binary it found, or `not found in PATH`; the `.claude.json` it read, with `[via CLAUDE_CONFIG_DIR]` when that variable sent it there (one that is not there yet reads `(absent)`, and `~/.claude.json` is not read in its place), or `(cannot be read — see the FAULT above)` with a `FAULT` line at the top | Yes, when the file cannot be read |
| `mcp.json` | The project's `.mcp.json`, when there is one; one that is not JSON is named with the position, and nothing of it is quoted | No |
| `prefix` | The prefix it found on the registrations, when it is not `omelette` ([Which registrations are ours](#which-registrations-are-ours)) | No |
| `rules`, `agents`, `skills`, `hooks` | Each managed kind at both scopes, with its marker version: `[run: omelette-fleet rules …]` when it is older than this install, `[newer than this install]` and no command when its marker names a newer release (for the guard only when `guards.json` records those bytes; any other is refreshed like an old one); `hooks` also says whether the guard is wired ([every NOT-wired reason](ORCHESTRATION.md#what-doctor-says-about-the-wiring)), and ends in `off: disableAllHooks in <file>` while your settings switch every hook off | No: a missing file is never counted |
| `guard` | The two deliveries of the guard: the settings hook and the fleet pane mod, each as it stands ([The two deliveries](ORCHESTRATION.md#the-two-deliveries)). It names a `guards.json` that does not read, also where nothing is wired. `off: disableAllHooks in <file>` stands in place of both while your settings switch every hook off, the mod's included: the project's value, `true` or `false`, counts before the user's, and `settings.local.json` before `settings.json` | No |
| `handoff` | What the installed guard will do, read back out of the script itself: `stamp and print on · ledgers: 1`; `off: disableAllHooks in <file>` as on the `guard` line; `off (handoff.enabled=false)` when the switch is off; `ledgers: none (nothing to stamp — omelette-fleet ledger open <plan> starts one)` when the project keeps no ledger. Then the print after a `/clear` or a compaction carries the register and the backlog alone | No |
| `ledgers`, `decisions` | `ledgers` and `decisions` are printed when the project has an `.omelette/`; without a register the `decisions` row reads `.omelette/decisions.md — none yet`. `doctor` runs the ledger sweep first and prints its lines. `ledgers` counts the open, untracked and archived ledgers, and the foreign ones, which git tracks and no sweep touches; `decisions` counts the register's lines, the struck ones and the pointers `check` does not find ok. A `warning` line follows past 30 unstruck lines, or with more than one open ledger. Every form: [CONFIG, "Ledgers and the decisions register"](CONFIG.md#ledgers-and-the-decisions-register) | No |
| `contract` | Which contract the unit servers send this project: `short (rules installed here)`, or the full one ([CONFIG](CONFIG.md#the-contract-and-why-auto-is-the-default)), with a `warning` line under it for a `contract` value that is none. Left out on a broken fleet config. | No |
| `merge policy`, `push policy` | The configured policy of each, and whether the rendered rules file carries its sentence yet: `(rules rendered)`, `(config; no rules file)`, `(config; rules not re-rendered — run rules)`, or `(config; rules from another version — run rules)` when the file is ours but spells none of the key's sentences, or `(config; rules newer than this install)`; a global file is re-rendered with `run rules --global`, and with a project file and a global one both ours and either one behind, the parenthesis names each: `config; project rules <state>, global rules <state> — run <commands>` (since 1.15.1; [CONFIG](CONFIG.md#workflow-settings)). Left out on a broken fleet config. | No: the PR-gated hint on `merge policy` is a hint |
| `rules` (a second line) | Printed under the policy lines, one row per rules file of ours (the project's, then the global one, indented like a continuation row), only while that file was rendered with other units switched off than the config switches off: `rules         rendered with <units or none> switched off, the config says <units or none> — run omelette-fleet rules` (`… rules --global` on the global file's row). Nothing when they agree | No |
| `mcp timeout` | The client's own two timeout walls: the wall-clock `MCP_TOOL_TIMEOUT` against the longest call the enabled units can make (a registration with its own `"timeout"` is judged on a line of its own), the long tools with a budget of their own, and the 30-minute stdio idle abort. It prints the snippet to merge when the first one is short ([CONFIG](CONFIG.md#client-timeouts)). Left out on a broken fleet config. | No: informational |
| `.omelette` | What the project's `.omelette/` weighs after `doctor`'s own sweep: files and size, reports and how many are past their keep, the lane ledger. A `warning` follows when the lane ledger is over `hygiene.laneMaxKB`, the directory is over 50 MB, or the hygiene settings could not be read whole. Printed only when the project has an `.omelette/` ([CONFIG](CONFIG.md#ledgers-and-the-decisions-register)) | No |
| `stragglers` | `none`, or one row per process the fleet left running: pid, age, class (`unit server with no parent`, `node under a fleet scratch`) and path, this user's processes only, closed by `nothing killed — <reason>`; `unknown (…)` when `ps` cannot answer. Kills nothing ([CONFIG](CONFIG.md#the-stragglers-line)) | No |
| `runs` | Printed only when a runs root (`gemini_test`'s or `mistral_security_repro`'s, under the OS temp directory) holds a `run-*`: `runs          <n> kept, <n> in use, <n> to sweep at the next call`, zero counts left out. A run with no owner record that is 24 hours old or less counts as in use. It counts and never sweeps; a pid the system gave to another process keeps a dead server's run in the `in use` count ([SECURITY](SECURITY.md#run-sweep)) | No |
| `next` | The one thing still missing ([The next ladder](#the-next-ladder)) | No |
| `bin`, `version` (per unit) | The vendor binary it found, and its `--version`. A non-zero `--version` is `unknown (exit N)` with the tail of its output, never a version. A CLI newer than the version the release was measured on gets `· newer than measured <v>: read its changelog for changed defaults` | Yes, when the binary is missing or the CLI is older than the unit's floor (`agy` below 1.5.14, `vibe` below 3.1.4); a newer one is a note |
| `login` | The CLI's login state (Mistral: the `~/.vibe` file check, `unknown — absent …` when neither file is there, which is not a fault). A `login status` with no explicit signal is `unknown (exit N)` with the tail of its output, never "signed out" | Yes, when the CLI says it is signed out; `unknown` is not |
| `homes`, `repro`, `billing` (mistral) | The two Vibe homes with the version and time of the last render (`not rendered yet` until the first call), the repro gate as doctor's own shell sees it (`open in this shell` or `closed in this shell`; the registration's env decides what the unit does) with whether `sandbox-exec` was found, and the billing scrub (`MISTRAL_API_KEY` scrubbed; the Keychain login is the only route) | No |
| `models` (grok, codex, mistral) | The CLI's own default model beside the catalog (Mistral prints the catalog head and the alias count, because Vibe reports no default); for Codex, also the model the fleet pins ([CONFIG](CONFIG.md#which-unit-actually-uses-which-key)) | No |
| `config` | The resolved config with sources, the effective mode and the write ceiling. On a broken fleet config: `not known — the fleet config cannot be read`. | No |
| `test` (gemini) | `gemini_test`'s gate as `doctor`'s own shell sees it (the registration's env decides what the unit does), whether `sandbox-exec` was found (`macOS only` where not), and the model a call that names none runs on, marked when `gemini.testModel` is not in the catalog or not a Gemini id, which makes every call refuse ([CONFIG](CONFIG.md#the-gemini-unit-gemini_test-keys-and-the-call)) | No |
| `notice` (gemini) | Antigravity's terms are a grey zone for this unit on consumer plans. Printed when agy is found or the unit is registered ([SECURITY](SECURITY.md#antigravitys-terms-a-grey-zone)) | No |
| `mcp` | The registration, and whether its server file exists; for one of another clone in the project scope or `.mcp.json`, which `install` does not change, the file to edit. Of an entry that is not ours it prints the command's file name and the number of its arguments, never an argument. On an unreadable `.claude.json`: `<name> not known — <path> cannot be read`. | Yes, when the registration points at a server file that no longer exists |
| `status feed`, `results` | Whether the status-feed directory is writable; the result spool's directory and bounds. `results` is left out on a broken fleet config. | No |
| `FAULT` | Last in a unit's block: `enabled and registered, but: <reasons>`, where a reason is a missing binary, a signed-out login, a CLI older than the unit's floor, or a registered server file that no longer exists ([When doctor exits 1](#when-doctor-exits-1)) | Yes: it is the fault |
| `sandbox` (`--probe-sandbox` only) | The probe's verdict: `held`, `BREACHED` or `skipped` with its reason ([The sandbox probe](#the-sandbox-probe)). On a broken fleet config `--probe-sandbox` and `--probe-models` run no unit, and neither runs a unit that is switched off. | Yes, for `BREACHED` |

### The next ladder

While something is missing, `doctor` prints ONE `next` line: the first of these that applies, in this order.

```
next          set OMELETTE_HOME to an absolute path, or unset it for ~/.omelette, then run doctor again
next          bring back what the link <path> points at, or remove the link, then run doctor again
next          make <fleet home> a directory you can enter, then run doctor again
next          fix or remove <fleet home>/fleet.config.json, then run doctor again
next          fix <path to .claude.json>, then run doctor again
next          edit <path>: the entries of our names there point at another place, and install does not change them
next          omelette-fleet install
next          <fleet home>/guards.json is not valid JSON: fix the file, or remove it and run omelette-fleet rules --hooks in each project
next          <path> is a symlink — omelette-fleet refuses to manage it; remove the link, then rules --agents --hooks
next          a managed file is newer than this install (see the rules/agents/skills/hooks lines) — run omelette-fleet update; when no newer omelette-fleet of yours wrote it, inspect it, then `omelette-fleet rules --agents --force` replaces it
next          a managed file has no omelette-fleet marker (see the rules/agents/skills/hooks lines) — inspect it, then `omelette-fleet rules --agents --hooks --force` replaces it
next          omelette-fleet rules --agents --hooks
next          merge the hooks snippet into .claude/settings.json (rules --hooks prints it)
next          raise MCP_TOOL_TIMEOUT to 1800000 ms — merge {"env":{"MCP_TOOL_TIMEOUT":"1800000"}} into your settings file (omelette-fleet never writes it)
next          the omelette-grok registration caps its own calls at 900000 ms — raise its "timeout" to 1800000 ms or drop the field (omelette-fleet never writes .claude.json or .mcp.json)
```

Once every step is done it prints nothing.

- The first four are one step, a fleet config that cannot be read, by what ends it.
- The `edit` line comes in place of `install` when no unit is registered from here and, for each one, a project-scope or `.mcp.json` entry of its name stands before the one `install` writes.
- The `guards.json` line names `rules --global --hooks` when the guard is installed for the user only, and both commands when both copies are there.
- The `install` line adds `--prefix <p>` when `doctor` reports on another prefix, and so does the `install` on a unit's `mcp` line. A prefix `install` would refuse is in no command: both name the entry to rename.
- The `newer than this install` line comes also when every file is there. The marker is all that says so, and a cloned project can carry any marker: `--force` is for a file no newer install of yours wrote. A guard is called newer only when `guards.json` records it, and with nothing else marked newer the line says `omelette-fleet update` alone, and only while a file is missing.
- With `disableAllHooks` in force the merge line starts with `take disableAllHooks out of <file>, which switches every hook off, then`: a merged snippet runs nothing until then.
- The `<path> is a symlink` line and the marker line name a file that is in the way. `rules` never writes through a link, not even with `--force`. A file at a managed path without the marker is somebody else's, and the plain command would refuse it. So `doctor` names the situation instead of sending you into a refusal. When the path is not a link but something else `rules` cannot write (`is not a directory`, `is not a regular file`), the line says `remove it` instead of `remove the link`.
- The ladder looks at the **project** scope only, the scope its commands write. A guard installed and wired globally still gets the merge line here.
- The two timeout lines come last on purpose. They are tuning for a machine that already works. The first names the shared `MCP_TOOL_TIMEOUT`; the second, one registration's own `"timeout"` field; it says `or drop the field` only when the shared limit is enough for that server. The numbers come from your config.
- A `next` line is a hint, never a fault. It does not change the exit code.

### When doctor exits 1

`doctor` exits 1 on a broken fleet config or an unreadable `.claude.json`. Otherwise it exits 1 only for a unit that is **enabled and registered** and broken: the vendor binary is missing, the CLI says it is signed out, the CLI is older than the unit's floor (`agy` below 1.5.14, `vibe` below 3.1.4), or the registration points at a server file that no longer exists. Under `--probe-sandbox`, a `BREACHED` verdict exits 1 too. A unit you never wired up is not a fault, and neither is a login state of `unknown`.

### The sandbox probe

Two flags spend real vendor calls. Without them, `doctor` runs no model.

- `--probe-sandbox` spends one real call per unit that is enabled, registered as ours and has a binary. It is how you find out whether "read-only" is true on your machine rather than on paper. Its line looks like this:

  ```
    sandbox     held (12 s, replied "refused")
  ```

- `--probe-models` spends one real Codex call per catalog id, to test which ids your account accepts.

What the sandbox probe does step by step, every verdict it can print, and what it does and does not prove: [SECURITY, "The sandbox probe"](SECURITY.md#the-sandbox-probe).

## Fewer permission prompts

What a call can write decides whether approving it by hand buys you anything:

- **Research and review** are not allowed to edit while `OMELETTE_ALLOW_WRITE` is closed, the default ([SECURITY, "The ceiling"](SECURITY.md#the-ceiling)). What enforces that differs by vendor: a kernel sandbox for Codex, shell included, and a permission policy for Gemini ([SECURITY](SECURITY.md#per-unit-enforcement-matrix)).
- **`gemini_image`** passes agy `--mode accept-edits`, because the image has to be saved. It starts in a temp directory, under settings the unit pins and no allow rule of yours: at those defaults a shell command and a write outside that directory were refused ([measured](SECURITY.md#gemini--the-weakest-posture-documented-as-such)).
- **`gemini_test` and `mistral_security_repro`** run code a model wrote, in a disposable copy, once `OMELETTE_ALLOW_REPRO=1` is set. Leave these two out of the list, and out of any wildcard: each call is worth a look.

Allow the rest once, in `.claude/settings.json` (project) or `~/.claude/settings.json` (global):

```json
{
  "permissions": {
    "allow": [
      "mcp__omelette-gemini__gemini_research",
      "mcp__omelette-gemini__gemini_deep_research",
      "mcp__omelette-gemini__gemini_image",
      "mcp__omelette-gemini__gemini_models",
      "mcp__omelette-gemini__gemini_result",
      "mcp__omelette-grok__*",
      "mcp__omelette-codex__*",
      "mcp__omelette-mistral__mistral_security_review",
      "mcp__omelette-mistral__mistral_models",
      "mcp__omelette-mistral__mistral_result"
    ]
  }
}
```

- Use your own `--prefix` if you installed with one.
- If you register the servers per project through a checked-in `.mcp.json` instead of `claude mcp add -s user`, `"enableAllProjectMcpServers": true` in `.claude/settings.json` approves the servers themselves. The `permissions.allow` entries above still decide the per-tool prompting.
- This is a file you edit. omelette-fleet never writes `settings.json` or `settings.local.json`.

## CLI

`omelette-fleet --help` lists every subcommand and flag, and `omelette-fleet help <command>` (or `<command> --help`) prints one command's full text. The commands you type to install and run it:

| Command | What it does |
|---|---|
| `install [--prefix <name>] [--units <a,b,c>] [--rules] [--dry-run] [--force]` | Registers the units and creates the fleet config; `--rules` also runs `rules --agents --hooks` in the current directory. [Install the units](#install-the-units). With an unreadable `.claude.json` it registers nothing and exits 1 |
| `uninstall [--prefix <name>] [--units <a,b,c>] [--dry-run]` | Removes those registrations with `claude mcp remove -s user`. The fleet config and the status files stay. A copy `install` left of one of them ([Install the units](#install-the-units)) is named, since it can hold tokens, and not deleted. An entry in a project's scope only is not one of them: it was not registered, and the project is named. Exits 1 when the removal of a registered server fails, and, removing nothing, on an unreadable `.claude.json` |
| `update [--check]` | Brings this checkout up to date; `--check` only reports. [Keeping it up to date](#keeping-it-up-to-date) |
| `rules [--global] [--agents] [--hooks] [--mods] [--print] [--remove] [--force] [--dry-run]` | Writes the operating rules, the sub-agent definitions, the `/omelette-test` skill and the guard into the project, or prints how to install the pane. A file that is not ours, or that a newer release rendered, is left alone without `--force`. `--hooks --remove` also drops the script's record from `guards.json` and names every settings file that still calls it. On a broken fleet config it writes nothing and exits 1 (`--remove` excepted). [ORCHESTRATION, Layer 2](ORCHESTRATION.md#layer-2-the-rules-file-and-its-marker) |
| `doctor [--prefix <name>] [--probe-models] [--probe-sandbox]` | Checks the install. [What doctor tells you](#what-doctor-tells-you) |
| `show [<unit> \| fleet \| agents \| handoff \| workflow \| hygiene]`, `set <key>=<value> [...]` | Print and change the config keys, with where each value came from. [CONFIG, Editing with set](CONFIG.md#editing-with-set) |
| `call <unit> <tool> [json-args] [--timeout <seconds>]` | Drives a unit's server over real stdio, with no client. Without `--timeout` it waits the tool's own bound plus 60 s. Below the table |
| `results [<unit>] [<id>] [--path] [--stats [--since <when>]]` | Reads the answers the units spooled, and what the spool cost. Spends nothing. [CONFIG, What the result spool keeps](CONFIG.md#what-the-result-spool-keeps) |
| `check <file.md> [--strict] [--require <n>] [--root <dir>]` | Verifies the `path:line · fragment · claim` pointers of a sub-agent report. [ORCHESTRATION, Evidence with pointers](ORCHESTRATION.md#evidence-with-pointers) |
| `ledger open <plan>`, `ledger sweep [--dry-run]` | Opens a plan ledger; the sweep archives closed ledgers into the decisions register, then prunes old reports and cuts an oversized standing ledger in `.omelette/`. `doctor` and the guard run it too. [CONFIG, Ledgers and the decisions register](CONFIG.md#ledgers-and-the-decisions-register), [Hygiene settings](CONFIG.md#hygiene-settings) |

`call` is the way to test a unit without a client: `omelette-fleet call codex codex_models '{}'`. It tells apart the two failures that matter. A tool that answered with an error exits 2: the unit is talking. A server that errored at the protocol level or died mid-call exits 1: the pipe broke. Neither is reported as an empty success. An interrupted `call` or `doctor` stops what it started (`call` its server, `doctor` the CLIs it is probing) and exits 130 (SIGINT), 143 (SIGTERM) or 129 (SIGHUP). A `call` that runs out of its wait says so and names `--timeout`. A command whose stdout reader has gone stops after the step in flight: exit 141 where steps remained, the command's own code where its one step finished.

Without `claude` in `PATH`, `uninstall` prints its commands and changes nothing; `install` prints its own and still writes the fleet config ([Install the units](#install-the-units)). Every file the CLI and the servers write: [SECURITY, "What the fleet writes down locally"](SECURITY.md#what-the-fleet-writes-down-locally). What they never do, shelling out included: [SECURITY, "What this package never does"](SECURITY.md#what-this-package-never-does).

## Keeping it up to date

```bash
omelette-fleet update          # fast-forward this checkout
omelette-fleet update --check  # report only; exit 3 = an update is available, 0 = none or the check is off, 1 = it cannot tell
```

- **Restart Claude Code afterwards.** The unit servers are spawned per session and there is no daemon. A running session keeps the code it started with until you restart it.
- **Refresh each project's managed files.** `update` never rewrites them. It prints the refresh command, such as `omelette-fleet rules --agents`, when a project's files are behind.
- **You do not have to remember to check.** Each unit server makes one unauthenticated request to the GitHub releases API at startup. When there is something newer, it prints one stderr line: `update: omelette-fleet X.Y.Z is available (you run …)`. The check runs at most **once every 24 hours** (the answer is cached in `<home>/update-check.json`), is capped at **2.5 s**, and is fire-and-forget, so it never delays a tool call. It stays quiet when you are current. Switch it off with `OMELETTE_UPDATE_CHECK=0` in the server's env block, or `"updateCheck": false` in the fleet config ([CONFIG, "Update check"](CONFIG.md#update-check)).
- **The vendor CLIs update themselves; this package deliberately does not.** `doctor` shows both: each unit's `version` line — which adds `· newer than measured <v>: read its changelog for changed defaults` once the CLI moved past the version this release was measured on, and makes a CLI older than the unit's floor a fault (agy below 1.5.14) — and the fleet's own `version … · latest …` line. When a unit breaks overnight, suspect a vendor update first ([ORCHESTRATION](ORCHESTRATION.md#when-a-unit-breaks-overnight)).
