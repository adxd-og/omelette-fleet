# Plan: the Mistral review stays inside its directory on Vibe 3.2 (1.14.2)

Spec: `docs/superpowers/specs/2026-12-04-vibe-approval-design.md` (approved 2026-12-04). Read for this plan: the spec; `units/mistral/adapter.mjs` 100–160, 255–300, 425–452, 560–600; `units/mistral/home.mjs` 95–130, 259–287; the session's probe results in `.omelette/ledger-vibe-approval.md`.

| Task | What | Files | Coder |
|---|---|---|---|
| [1](#task-1--what-a-review-run-is-started-with) | The review's argv, tool list, prefix and home | `units/mistral/adapter.mjs`, `units/mistral/home.mjs`, tests | `omelette-coder` |
| [2](#task-2--what-the-adapter-refuses-after-a-run) | The export check: the home's key, ignored settings, denied calls counted | `units/mistral/adapter.mjs`, tests | `omelette-coder` |
| [3](#task-3--docs-and-the-release-lines) | SECURITY, ADAPTERS, CHANGELOG, version | docs, `package.json` | a cheaper model, after 1 and 2 are committed |

## Global constraints (the spec's values, verbatim)

- Review argv: `--approval-policy accept-edits` in place of `--agent auto-approve`. Repro's argv: byte for byte what it is today (`--agent auto-approve`, `bash` only).
- Review home policy line: `enable_auto_approve = false`. **Review only** — in the repro home it would make `--agent auto-approve` a usage error and kill every repro run.
- `show_greeting = false` leaves the policy lines of both homes.
- `REVIEW_TOOLS` is `['read_file']`.
- Refusal text: `mistral: Vibe ignored part of the unit's settings (<the message, made safe, 200 chars>) — the answer is withheld; the installed Vibe may be newer than this unit knows`.
- A warning is a denied tool call when its `message` is a string opening `Tool call denied:` and its `source` is a non-empty string. Anything else in `warnings` — `source: null`, another opening, a non-object entry, a `warnings` that is present and not an array — refuses. An absent `warnings` is no warning.
- Denied calls never refuse; their count goes into the footer as ` · denied=<n>`, before ` · export=`, only when n > 0.
- No Vibe version parsing anywhere.

## Review focus (input classes no single task's tests cover)

- A run that ended in Vibe's usage error (exit 1, `outcome: usage_error`, no answer) — what the tool returns today must still name Vibe's own line; Task 2's new checks must not replace it with «ignored part of the unit's settings». → Task 2.
- The repro home after the change: rendered config without `enable_auto_approve`, argv unchanged. → Task 1.
- A home rendered by 1.14.1 (holding `show_greeting`, lacking the new key) met by the new code: `ensureHome` rewrites it before the spawn. → Task 1 (existing byte-compare covers it; one row that says so).
- A warning message holding control characters or 10 KB of text in the refusal. → Task 2.

## Task 1 — what a review run is started with

Consumes: `buildArgs`, `REVIEW_TOOLS`, `REVIEW_PREFIX` (`units/mistral/adapter.mjs`); `POLICY`, `renderVibeConfig` (`units/mistral/home.mjs`).
Produces: the review argv and config Task 2's checks rest on.

1. `buildArgs`: for `profile === 'review'` the approval part is `'--approval-policy', 'accept-edits'`; for `'repro'` it stays `'--agent', 'auto-approve'`. Nothing else in the argv moves; the order stays `--workdir <w> --trust <approval pair> --enabled-tools … --model …`.
2. `REVIEW_TOOLS = ['read_file']`; the refusal in `buildArgs` reads `mistral: the review profile runs read_file only — refusing <names>`; its doc comment and the `REPRO_TOOLS` comment drop «and grep» where they describe the review's tools (repro's reason — in-process tools run outside the sandbox — stays).
3. `REVIEW_PREFIX`, the first two sentences replaced by: `You are a read-only security reviewer. You have one tool, read_file, inside the directory you are pointed at: on a file it returns the file, on a directory it lists it — start from the directory itself. There is no search tool, no shell, no web and no write tool; other tools you may see listed are refused when called.` The rest of the prefix (from `Do NOT try to modify files` on) is unchanged.
4. `home.mjs`: `show_greeting = false` leaves `POLICY`; the review profile's rendered config gets `enable_auto_approve = false` among the top-level policy lines (before the first table); the repro profile's does not. The header comment that lists the policy says which profile carries the key and why repro cannot.
5. The unit's `instructions` string and the `mistral_security_review` tool description: «read_file and grep only» becomes «read_file only (it lists directories; Vibe 3.2 has no search tool outside bash)»; the description's sentence on the outside-workdir deny gains «held by the approval policy the unit passes (`accept-edits`); the home forbids auto-approve». Keep each within the length its tests pin, if any.
6. The log line in `reviewOnce` follows `REVIEW_TOOLS` already; check it prints `tools=read_file`.

Tests (each pins a line above; no test reads source text or docs prose): the review argv holds `--approval-policy accept-edits`, no `--agent`, exactly one `--enabled-tools` and it is `read_file`; the repro argv equals a literal copied from today's output; `buildArgs` refuses `grep` for review; the rendered review config has the key before any table header and no `show_greeting`; the rendered repro config has neither; a home holding 1.14.1's bytes is rewritten by `ensureHome` (`rendered: true`).

## Task 2 — what the adapter refuses after a run

Consumes: `extractResult` and its `policy` table, `show`, the footer line (`units/mistral/adapter.mjs:259–300`); the export's `warnings` (array of `{ message, source }`) and `config.enable_auto_approve`.
Produces: the refusal and the footer's `denied=<n>`.

1. The policy table gains `['enable_auto_approve', config.enable_auto_approve, false]` when `profile === 'review'`; an absent or true value throws the existing «did not carry the unit's policy» error naming the key.
2. After the policy loop and before the backend-failure check: classify `exp.warnings` by the rule in Global constraints. The first entry that is not a denied call throws the refusal text above; its message is made safe the way the backend error's is (control characters to spaces) and cut to 200 characters; an entry with no string message prints `a warning with no message`.
3. The footer: ` · denied=<n>` inserted before ` · export=` when n > 0.
4. Order matters for the Review focus row: find how a run with `outcome: usage_error` and exit 1 travels today (`answerFrom` and whatever precedes `extractResult`) and keep its message; if it reaches `extractResult`, the new checks must come after whatever names Vibe's own error. Say in the report which path it takes, with a pointer.

Tests: review export with `enable_auto_approve` true, and absent → refused naming the key; repro export without the key → returned; a `source: null` warning → refused for review and for repro, with the message in the text; a message of 10 KB with a newline and an ESC → the refusal holds no control character and at most 200 of its characters; two «Tool call denied:» warnings → returned, footer holds ` · denied=2 · export=`; no warnings → the footer byte for byte as today; `warnings: "x"` → refused; the usage-error run → today's message.

## Task 3 — docs and the release lines

After Tasks 1 and 2 are committed; a docs dispatch. `docs/SECURITY.md` (the unit table's mistral cell, the Mistral posture paragraphs): the review's tools on Vibe 3.2, the approval flag and why `auto-approve` is forbidden in the review home, the four always-present tools and what a call inside `run_typescript` may do, the refusal on an ignored setting, «no search» as a stated limit, and that repro still runs under `--agent auto-approve` because its boundary is the kernel profile. `docs/ADAPTERS.md`: the review argv. `CHANGELOG.md`: 1.14.2, dated, with «Upgrading: restart sessions; a review now has no search tool». `package.json`: 1.14.2. MEASUREMENTS' Vibe 3.2.1 row and probe table are the session's, at the live gate.

## Self-review

- Every Global constraint has a test row in Task 1 or 2.
- The one decision left to the coder is Task 2 step 4's ordering, bounded by its test.
- Not covered by any test, by design: that Vibe itself honours the deny under `accept-edits` — the live gate measures it.

## Task 2b — the home's aliases carry a prefix (spec amendment E)

Coder: `omelette-coder`. After Tasks 1 and 2, before Task 3. Docs (Task 3) then also say what the prefix is.

Consumes: `renderVibeConfig` (`units/mistral/home.mjs` · `alias = ${tomlString(m.id)}` and `active_model`), `resolveAlias`, `buildArgs`'s `model`, `extractResult`'s `active !== requested` check and `readJournal`.
Produces: `VIBE_ALIAS_PREFIX = 'omelette-'` and one function that maps a unit id to its Vibe alias, exported from `home.mjs`, used by the render and the adapter — no second spelling of the prefix anywhere.

1. `renderVibeConfig`: every `alias` and `active_model` is the prefixed id. Nothing else in an entry moves (`name` stays Vibe's model name).
2. The adapter passes the prefixed alias to `--model` (after `resolveAlias` moved the id by `effort`); the log line, the footer's `model=`, the spool record and every error message keep the plain id.
3. `extractResult`: the export's `active_model` must equal the prefixed alias of `requested`; the «Vibe ran … instead of the requested …» message prints what the export named as it stands and the requested plain id. The journal check (`journal.model` against `requested` / `vendorName`) — read what the journal holds for a prefixed alias in the existing fixtures and keep its meaning: the model that ran is the one asked.
4. A home rendered by 1.14.1 (plain aliases) is rewritten by `ensureHome` before the spawn — the byte compare already does it; no migration code.

Tests: every alias in both rendered homes opens `omelette-` and `active_model` too; the argv's `--model` for `mistral-large-4-0-3` with `effort: low` is `omelette-mistral-large-4-0-3-low`; an export whose `active_model` is the prefixed alias is returned, footer `model=mistral-large-4-0-3`; an export naming the plain id, and one naming `mistral-large-4-0`, are refused; the fake vibe's fixtures move to prefixed aliases only where they stand for what Vibe echoes back.
