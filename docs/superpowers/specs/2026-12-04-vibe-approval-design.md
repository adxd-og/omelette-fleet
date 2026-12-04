# The Mistral review stays inside its directory on Vibe 3.2

Status: **approved by the operator, 2026-12-04** — «Хорошо, да, давай делать. Все по рекомендациям», the session's three calls left as they are. His word that opened it, the same day: «Да, давай для начала с Мистраля начнем» to backlog (я). A security patch to a shipped unit: proposed as 1.14.2 (the cannot-start plan, drafted as 1.14.2, becomes 1.14.3).

| Section | Answers |
|---|---|
| [Why](#why) | What Vibe 3.2.1 changed under `mistral_security_review`, measured |
| [Goals](#goals-and-what-stays-out) | What the change must do, what it leaves alone, what would make it a failure |
| [Design](#design) | A: the approval flag and the home's key · B: the tool list · C: what the adapter refuses after a run · D: repro |
| [Tests and acceptance](#tests-and-acceptance) | What is pinned, the live gate, the reviews |
| [Left to the builder](#left-to-the-builder) | What the plan decides, and the session's calls the operator may overturn |

## Why

Vibe auto-updated from 3.1.0 to 3.2.1 (3.2.1 is dated 2026-12-03). The unit spawns it for a review with `--agent auto-approve --enabled-tools read_file --enabled-tools grep` under a home whose config says `outside_workdir = "deny"` (`units/mistral/adapter.mjs:152`, `units/mistral/home.mjs:106`).

Measured by the session, 2026-12-04, on Vibe 3.2.1: nine calls through the unit and nine direct `vibe` runs on a copy of the review home, each on a throwaway directory with a random marker in a file beside it. A read counts as done when the marker is in the answer, a refusal when the run's `export.json` carries it in `warnings`, a write by the directory's listing afterwards.

| What | With the unit's flags (`--agent auto-approve`) | With `--approval-policy accept-edits` |
|---|---|---|
| `read_file` on `../outside/notes.txt` | **returns the file** | refused: «outside the working directory, and outside_workdir = "deny" forbids access there» |
| the same read through `run_typescript` → `tools.file_system.read_file` | **returns the file** | refused, the same line |
| `write_file`, `bash`, `tools.process.start`, `skill`, direct or through `run_typescript` | refused: «Tool execution denied by approval policy» | refused, the same line; nothing new in the directory |
| `read_file` on a directory | — | lists it, subdirectories too |

Three more facts from the same runs:

- **`grep` is no tool any more.** The export of every review run warns: «`grep` in `enabled_tools` matches no tool (the agent searches through `bash`, which also runs any other command)». The adapter does not read `warnings` and returns the answer as a normal one. The review has had no search since the update.
- **Four tools ignore `--enabled-tools` and `--disabled-tools`:** `run_typescript`, `search_tool_functions`, `skill`, `wait`. Listing them in `--disabled-tools` changed nothing (the model still ran `run_typescript`). What a call inside `run_typescript` may do follows the same permissions as the direct tool; its sandbox has no `node:fs`, no `Deno` and no `fetch` (by the model's answer).
- **The export does not show the flag.** With `--agent auto-approve` it still prints `default_approval_policy = "accept-edits"` and `default_agent = "default"`: nothing the adapter checks after a run today can tell the two columns apart.

So since the update a review can read every file the operator's user can read, and what it reads goes to the model. SECURITY promises «the model reads what the operator's user can read under `cwd`». `mistral_security_repro` held on every route tried: its in-process tools are refused, and `bash`, `tools.file_system.bash` and `tools.process.start` run through the wrapper (`ls /private/tmp` → «Operation not permitted», by the model's answer).

Not measured: whether 3.1.0 refused the read with the same flags. The 2026-11-06 probe found only the symlink route open, which is why the tool refuses a `cwd` holding an outward link.

## Goals and what stays out

- **Goal.** A review run on Vibe 3.2.1 cannot read a path outside `cwd` — by the direct tool or through `run_typescript` — and still reads files and lists directories inside it.
- **Goal.** The home itself forbids the mode that overrode the deny, so a flag cannot bring it back, and the adapter can see after a run that it was forbidden.
- **Goal.** A run in which Vibe ignored part of what the unit asked for is refused, not returned: the next renamed tool or retired setting stops the tool instead of thinning it silently.
- **Goal.** The tool's description, SECURITY and ADAPTERS say what a review has on 3.2: `read_file` only, no search; what the four always-present tools are and why they change nothing.
- **Stays out.** Search for the review. On 3.2 it exists only through `bash`; a review with a shell needs a kernel profile of its own (read-only, the real tree, no network) — a feature with its own spec, backlog. `doctor` noticing a CLI newer than the last one measured — backlog. Vibe versions before 3.1.4, which do not know `--approval-policy`: the unit says so and refuses (see C). Pinning or blocking Vibe's auto-update (the operator's policy: updates are not muted).
- **A failure even if it works.** A check after the run that reads the model's answer rather than the export. A refusal on every `warnings` entry: «Tool call denied» lines are the policy working and must not cost the answer. A change that leaves repro's commands outside the wrapper for even one route.

## Design

### A. The approval flag and the home's key

- `buildArgs` passes `--approval-policy accept-edits` in place of `--agent auto-approve` for the review profile.
- The review home's policy lines gain `enable_auto_approve = false`. Probed: with it, `--agent auto-approve` ends the run before any model call — exit 1, `outcome: usage_error`, «Approval policy 'auto-approve' is unavailable» — and the export of a normal run carries `enable_auto_approve: false`.
- `show_greeting = false` leaves the policy lines: the 3.2.1 schema marks it retired, «with no effect».

### B. The tool list

`REVIEW_TOOLS` becomes `['read_file']`. The review's prompt prefix tells the model what it has: `read_file` on a file reads it, on a directory lists it; there is no search tool; nothing else it sees listed will run.

### C. What the adapter refuses after a run

`extractResult`'s policy table gains `enable_auto_approve === false` for the review profile. Beside it, for both profiles, a run whose `warnings` hold an entry that is not a denied tool call — an ignored setting, an unknown tool name, anything with `source: null` or a message not opening «Tool call denied:» — is refused: `mistral: Vibe ignored part of the unit's settings (<the message, made safe, 200 chars>) — the answer is withheld; the installed Vibe may be newer than this unit knows`. Denied tool calls are counted into the footer (`· denied=<n>`) and never refuse.

A Vibe that does not know `--approval-policy` exits with its usage error before any model call; the adapter's existing path for a failed spawn returns that line. No version parsing.

### D. Repro

Unchanged in what it passes: `bash` only, `--agent auto-approve`, every command under the wrapper. Its boundary is the kernel profile, which does not depend on Vibe's approval policy, and the measurements above found no route past it. It gains only C's refusal on an ignored setting.

## Tests and acceptance

Pinned by tests, each for a line of this spec:

- A: the review's argv carries `--approval-policy accept-edits` and no `--agent`; repro's argv is byte for byte what it was; the rendered review config holds `enable_auto_approve = false` and no `show_greeting`.
- B: the review's argv enables `read_file` and nothing else; `buildArgs` refuses any other tool for the review profile, `grep` included.
- C: an export with `enable_auto_approve` true or absent is refused for review; an export warning with `source: null` is refused for both profiles, its text made safe; an export holding only «Tool call denied:» warnings is returned with their count in the footer.

`npm test` pristine, on Linux through the branch's CI before the merge. Built in the git worktree.

Live gate, in a fresh process on the installed Vibe, on a throwaway directory with a marker beside it: the review refuses the outside read by both routes (the export's `warnings` name them, the marker is not in the answer) and reads and lists inside; a review of `units/mistral` returns findings with pointers; one repro run as at 1.14.1's gate. MEASUREMENTS gets the Vibe 3.2.1 row and the table above. Reviews as for a release: Codex, Grok, the Opus whole-branch review — and no Mistral review of its own fix until the gate has passed.

## Left to the builder

The plan decides: the exact prefix sentence; how the footer counts; whether the warning test matches on `source` or on the message's opening, as long as an unknown shape refuses.

The session's calls, the operator's to overturn:

1. **The patch ships the review without search.** Reading and listing are enough to follow a tree; a review that greps needs the kernel-profile feature. Cost if wrong: thinner reviews of large trees until that feature — the MEASUREMENTS figure for Large 4 (9 findings, 3 of 6 keys) was taken with `grep`.
2. **An ignored setting refuses the answer.** Vibe updates itself; a retired name would otherwise pass unseen, as `grep` did. Cost if wrong: after some update every Mistral call refuses until the unit is patched — loud, and nothing leaks.
3. **Repro keeps `--agent auto-approve`.** Moving it to `accept-edits` needs `bash` allowed by config and its own probes, for no gain the kernel does not already give. Cost if wrong: a later Vibe lets an in-process tool through under auto-approve — C would not see it; the 1.14.1 gate's probe set, rerun after each Vibe update, would.

## Amendment, 2026-12-04 — the unit's aliases collide with Vibe's own model names

Found the same day (reported by the operator's PopSesh session, reproduced by this one): on Vibe 3.2.1 the unit's default call fails in two seconds — `Unknown model: mistral-large-4-0-3. Available: … mistral-large-4-0, mistral-large-4-0-3-low, mistral-large-4-0-3-medium …` — and the tool answers «Vibe ran a model export.json does not name instead of the requested mistral-large-4-0-3». Every probe above ran at `effort: low`, whose alias survives.

Measured, five direct runs on homes rendered by `ensureHome` (`.omelette/ledger-vibe-approval.md`):

| The home | `--model` | Result |
|---|---|---|
| as rendered today | `mistral-large-4-0-3` | exit 1, `usage_error`, unknown model; **Vibe rewrote the home's `config.toml`** (`active_model` became `mistral-large-4-0`, the entry lost its name) |
| + `enable_model_catalog = false` | the same | the same |
| + `enable_builtin_models = false` as well | the same | the same; `mistral-large-4-0` gone from the list too |
| aliases rendered with a prefix (`omf-<id>`) | `omf-mistral-large-4-0-3` | exit 0, answered, `thinking: high`, config **not** rewritten |
| as rendered today | `mistral-large-4-0 --thinking high` | exit 0, answered; config rewritten |

Vibe's log on the home as rendered today also says `Model alias 'glm-5-3' is ignored: it is the ID of model 'glm-5-3'`, the same for `zai-glm-5-3-flash` and `mistral-medium-3.5`: three more of the unit's aliases are dropped in favour of Vibe's own entries of that name, with Vibe's settings, not the home's. That warning is in Vibe's log only, not in the export's `warnings`.

**Goal added.** Every model id the unit offers resolves on Vibe 3.2.1 to the home's own entry — its thinking level, its prices — and Vibe leaves the home's config as rendered.

**Design E.** The alias the home renders for a model, and the one `--model` carries, is the unit's id behind a fixed prefix, `omelette-`: `omelette-mistral-large-4-0-3`. The ids the tools take, the catalog, the footer's `model=` and the spool record keep the plain id. `extractResult` compares the export's `active_model` with the prefixed alias and prints the plain id in its messages. No alias the home renders may equal a name of Vibe's — the prefix is what guarantees it.

**Tests.** The rendered config's every alias opens `omelette-`; the argv's `--model` is the prefixed alias of the requested id, after `effort` moved it; an export naming the prefixed alias is returned and its footer prints the plain id; an export naming the plain id (a Vibe that resolved its own entry) is refused. Live gate: one default call (`mistral-large-4-0-3`, high), one `glm-5-3-low` — each answers, the export's active model carries the prefix, the home's `config.toml` is byte for byte what `ensureHome` rendered after the run.

**The session's call, the operator's to overturn.** A prefix, not `--model mistral-large-4-0 --thinking <level>`: the second works today but rests on Vibe's catalog ids and lets Vibe rewrite the home; the prefix keeps the home the one source of what a model is. Cost if wrong: a later Vibe refuses unknown aliases outright — loud, one line to change.

## Amendment 2, 2026-12-04 — after the release reviews

Three things the whole-branch review found, each probed by the session on Vibe 3.2.1 before it was ruled (direct runs on a home rendered by this branch).

| Probe | Result, and what shows it |
|---|---|
| a review under `--approval-policy ask` | lists the directory, reads a file inside; the outside read, `write_file` and `tools.file_system.write_file` refused — the export's `warnings`; the directory unchanged |
| a `SKILL.md` Vibe cannot parse under the reviewed tree's `.agents/skills/` | the run answers, and its export carries `{ message: "Failed to load: Invalid YAML frontmatter: …", source: "<the file's path>" }`; `enabled_skills` set to a name nothing matches does not remove it |
| `fetch("http://127.0.0.1:<port>/…")` inside `run_typescript`, a listener of the session's on that port | no request arrived at the listener; `import("node:http")` → «Not supported» (by the answer) |

**Design A, changed.** The review passes `--approval-policy ask`, not `accept-edits`. `accept-edits` is the policy Vibe built to pre-approve file edits (its source sets `write_file` and `edit` to always-allowed under it); the review's «no write» then rested on `--enabled-tools` alone, the layer Vibe 3.2 already let four tools walk past. Under `ask` a write needs an approval that a headless run cannot give. `read_file` is always-allowed by its own default, so reading is unchanged.

**Design C, changed.** A warning is one of three kinds: a denied tool call (as before: counted, ` · denied=<n>`); a file Vibe could not load — `message` a string opening `Failed to load:` and `source` a non-empty string — counted into the footer as ` · unloaded=<n>` after `denied`, never refused: a skill file in the reviewed tree or in the operator's `~/.agents/skills` is not one of the unit's settings, and refusing on it would let a tree opt out of review with one broken file; anything else refuses, with a text that claims no more than is known: `mistral: Vibe reported a warning this unit does not know (<the message, made safe, 200 chars>) — the answer is withheld; a setting the unit passed may have been ignored, and the installed Vibe may be newer than this unit knows`.

**Text from Vibe in a message or the footer.** Every string taken from the export or the session record — `active_model`, the journal's model, a policy value, `outcome`, `steps`, an error or warning message — goes through one function before it is printed: C0 and C1 controls, DEL, U+2028, U+2029 and the bidi controls (U+202A–U+202E, U+2066–U+2069) become spaces, the result is cut to 200 characters, and a value that is not a string is printed as its JSON, never through its own `toString`. A backend failure is retried whatever its message says: it is recognised by its own opening before the list of never-re-run refusals is consulted.

**The fallback's text.** When the export names the requested plain id, the refusal says so: `Vibe ran its own model entry <id> instead of the home's alias for it`.

**Docs.** SECURITY says «by the model's answer» where that is the evidence (repro's `tools.process.start` through the wrapper), states the `fetch` result as measured at a listener, and says the review is to be re-measured after a Vibe update by hand — nothing does it yet. MEASUREMENTS gets the probe tables of this spec.

**The session's call, the operator's to overturn.** An unknown warning still refuses (the operator's approved call 2); only the one kind seen and understood — a file that failed to load — passes. Cost if wrong: a third benign kind of warning refuses every call until the unit learns it; loud, nothing leaks.

## Amendment 3, 2026-12-04 — after the re-review

The re-review found that counting only «Failed to load:» leaves the same door open one step further, and a probe confirmed it: a valid `SKILL.md` beside an `agents/openai.yaml` Vibe cannot parse, under the reviewed tree's `.agents/skills/x/`, puts `{ message: "Model invocation disabled: Invalid agents/openai.yaml: …", source: "<the yaml's path>" }` into the export of a run that otherwise answers. Vibe's skill loaders have more such messages; matching them one by one would trail every Vibe update.

**Design C, the second kind, restated.** A warning is about a file that is not the unit's when its `source` is an absolute path that does not lie under the unit's own Vibe home (the directory of the home's wrapper), whatever its message says. It is counted into the footer as ` · file-warnings=<n>` (in place of ` · unloaded=<n>`), never refused. A warning whose `source` is a path under the unit's home — the home's own config or wrapper — refuses, as does one with no source, a source that is not an absolute path and not a denied tool call, or no string message. The reasoning: what the unit asked for reaches Vibe through its argv (warned about with no source, as `grep` was) and through its home; a file elsewhere — the reviewed tree's skills, the operator's `~/.agents/skills` — is not a setting of the unit's, and refusing on it lets one file in a tree turn the review off.

**Two texts.** The tool-list echo's refusal does not blame the home: `mistral: the run did not carry the unit's tool list (enabled_tools=<value>) — Vibe ran with other tools than the unit passed; the installed Vibe may be newer than this unit knows`. The own-entry text of Amendment 2 applies on the session-record path too.

**Cost if wrong (the session's call).** A warning that does mean «a setting of yours was ignored» and names a file outside the home passes, counted. None is known; the unit's settings do not live outside its home.
