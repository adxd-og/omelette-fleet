# A repro command reads no other program's temp files and no shared place

Status: **approved by the operator, 2026-11-28** — «Да, хорошо все», with the session's three calls below left as they are. His word that opened it, the same day: «Да, давай, погнали» to backlog (с)(1). A security patch to a shipped unit: proposed as 1.14.1.

| Section | Answers |
|---|---|
| [Why](#why) | What a command under `repro.sb` reads today, measured |
| [Goals](#goals-and-what-stays-out) | What the change must do, what it leaves alone, what would make it a failure |
| [Approaches](#approaches) | The three ways considered, the one spiked and taken |
| [Design](#design) | The profile's new rules, its two new parameters, who passes them |
| [Tests and acceptance](#tests-and-acceptance) | What is pinned, the live gate, the reviews |
| [Left to the builder](#left-to-the-builder) | What the plan decides, and the session's calls the operator may overturn |

## Why

`mistral_security_repro` runs every command of the model under `units/mistral/repro.sb`. The profile denies the operator's home, the work tree, the fleet home and other runs, and leaves the rest of the disk readable. The command's output goes back to Vibe's model, which has the network.

Measured by the session on the operator's machine, 2026-11-28, a command under `repro.sb` as shipped, with the parameters the adapter passes:

| The command | Today |
|---|---|
| `cat` a file another program left in the OS temp root | prints it |
| `cat` a file in `/private/tmp` | prints it |
| `ls /Volumes` | lists the mounted volumes |
| `ls` the OS temp root | lists every program's temp entries |
| `ls` the user's cache dir (`…/C`, beside the temp root) | lists it |

`gemini_test` closed this class for its test command in 1.13.0: it appends read denials to a per-run copy of `repro.sb` (`units/gemini/test-run.mjs:497`, `renderProfileB`). `mistral_security_repro` still runs the profile without them (docs/SECURITY.md says so in its profile B paragraph).

## Goals and what stays out

- **Goal.** A command run by `mistral_security_repro` can neither read nor list: the OS temp root (on macOS's per-user layout its parent, which also holds the cache dirs `C` and `0`), `/private/tmp`, `/private/var/tmp`, `/Volumes`, `/Users/Shared`.
- **Goal.** It still reads its own clone and tmp, and what `NODE` and `NODEUP` re-allow, wherever those lie. `node`, `npm`, `git` and `python3` run in the clone as before, with the run's tmp as their temp directory; the adapter's own `chmod` and `rm` through the wrapper still work.
- **Goal.** `repro.sb` is the one place that states the rule. `gemini_test`'s test command runs under the same text with nothing appended, and denies what it denies today.
- **Stays out.** Writes and the network (already denied). The other tails of backlog (с), (2) to (6), and (ф). `gemini_test`'s profile A. Linux: repro is macOS only.
- **A failure even if it works.** A profile that does not load because a parameter is missing: every repro call dead. A metadata allow wide enough to stat or list a sibling run, another unit's temp dir or anything else under a denied place. A node installed under a denied place that ran before and no longer does.

## Approaches

1. **The rules in `repro.sb`, two new parameters — spiked, taken.** The profile gets the deny and its re-allows; the adapter computes the two values that depend on the temp root. Spiked 2026-11-28 with the rules appended to the shipped text: all five rows of the table above answer `Operation not permitted`, while `cat` of a file in the clone, a write and read in tmp, `node` reading the clone and `git init` + `git status` in the clone succeed.
2. **Mistral renders a per-run profile with `gemini_test`'s renderer.** Reuses reviewed code as it is. Rejected: the deciding text would be a file written per run, not the profile a reader opens; the wrapper's `-f` would take its path from the environment; the rule would still live in an appendix only two of the tool's readers know.
3. **Static rules, no new parameter.** Not possible: the part of the temp root to deny and the directories to keep walkable depend on where the temp root lies. A `TMPDIR` under `/private/tmp` needs a chain of a depth the profile cannot know.

## Design

**The profile.** `units/mistral/repro.sb` gains, before its last re-allow of the clone and tmp:

```scheme
(deny file-read* (require-all
  (require-any (subpath (param "TMPREAD")) (subpath "/private/tmp") (subpath "/private/var/tmp") (subpath "/Volumes") (subpath "/Users/Shared"))
  (require-not (regex (param "NODE"))) (require-not (regex (param "NODEUP")))))
(allow file-read-metadata (regex (param "RUNUP")))
```

The clone and tmp re-allow that follows stays the last word on reading. No write rule changes. The header comment names the new denials and the two parameters.

**Two new parameters.**

| Parameter | Value | Example on the per-user layout |
|---|---|---|
| `TMPREAD` | A path: the OS temp root resolved; on the layout `/private/var/folders/<a>/<b>/T`, its parent | `/private/var/folders/<a>/<b>` |
| `RUNUP` | An anchored regex: each directory from the outermost denied place down to the run's directory, and nothing else. Metadata only, so node and git can lstat their way to the clone; none of them is listable | `^(<a>/<b>\|<a>/<b>/T\|<a>/<b>/T/omelette-mistral-repro\|<a>/<b>/T/omelette-mistral-repro/run-x)$`, each with its `/private/var/folders/` prefix |

Changed in the build, 2026-11-28 (the tester's finding, the session's ruling): RUNUP also holds the directories down to the parent of the node's prefix — a node outside the home under a denied place could not start a script under its own prefix otherwise. And gemini_test's appendix went in the same plan, as the calls below say.

Changed after the reviews, 2026-11-28 (the operator's rulings): the deny also covers every per-user temp area /private/var/folders/<a>/<b> by a static rule, whatever the temp root; and a node whose prefix is or holds a denied place is refused before any run (assertNodeReach). gemini_test's profile A keeps a temp denial that follows TMPDIR.

Changed after the re-review, 2026-11-28 (the session's ruling on its finding, told to the operator before the fix): outside the home NODE re-allows the three directories only (`bin`, `lib/node_modules/npm`, `lib/node_modules/corepack`), never the prefix whole; RUNUP also chains down to `<prefix>/lib/node_modules`; `assertNodeReach` checks the prefix itself outside the home; `gemini_test` makes the check before anything is created.

Both are computed from resolved paths, the regex through `regexLiteral`. The functions that compute them today for `gemini_test` (`tempReadRoot`, `readDenied`, the chain in `renderProfileB`) move to `core/seatbelt.mjs`, beside `nodeReach`.

**Who passes them.**

- **Mistral.** The adapter's environment gains the two values (`units/mistral/adapter.mjs:493`, beside `TMPDIR`); the wrapper passes two more `-D` (`units/mistral/home.mjs:164`). `ensureHome` rewrites a file whose bytes differ, so a home rendered by 1.14.0 gets the new wrapper and the new profile on the first call.
- **`gemini_test`.** `profileBArgs` passes the same two. The appendix goes: `renderProfileB` and the per-run `b.sb` are removed, and the test command runs under the package's `repro.sb`.

**Docs.** docs/SECURITY.md: the Mistral paragraph «Reads denied» gains the five places; the profile B paragraph loses «Appended» and its last sentence about `mistral_security_repro`. CHANGELOG 1.14.1.

## Tests and acceptance

- **A kernel row for Mistral** (`test/mistral-repro.test.mjs`, macOS, through the real wrapper): the five rows of the table are refused; the clone and tmp are read; the run's own directory is stat-able and not listable; a sibling run is not stat-able.
- **A temp root under `/private/tmp`**: the chain is deeper than one directory, the clone is still reached, `/private/tmp` itself is not listable.
- **A node under a denied place** still runs, and nothing beside it is readable: `gemini_test`'s row «what the reach re-allows under a denied place is exactly it» holds for Mistral too.
- **`gemini_test`'s kernel rows pass with their behaviour assertions unedited.** Rows that pin the appendix's text or `b.sb` are rewritten to the new shape or dropped, each change named in the tester's report.
- **The existing Mistral kernel rows stay green unchanged**, the PROBE row among them.
- **Linux CI**: the kernel rows skip; the rows on the environment and the wrapper's text run. The branch is pushed and green before the merge.
- **Live gate.** One `mistral_security_repro` call and one `gemini_test` call on a small repository after the merge candidate is built; the evidence is the run's trace of the refused reads, not the answer's text.
- **Reviews before the merge.** Codex `codex_code_review`, Grok, an Opus whole-branch review, and `mistral_security_review` on a clean copy. The lane commits since 1.14.0 are named to the reviewers.

## Left to the builder

- The names of the two environment variables, and whether one function returns both values.
- Where the new deny sits among the profile's existing rules, as long as the clone and tmp re-allow stays last on reading.

The session's calls, the operator's to overturn:

- **`gemini_test` loses its appendix in this plan**, as its own task after the Mistral one. Keeping it would leave the rule stated twice. The cost: a change in code released two days ago; its kernel rows are the check.
- **The coder is `omelette-coder-hard`** for the profile task: the rules file puts a sandbox profile in the `hard` bucket. That spends the Fable pool.
- **Version 1.14.1**, a patch on its own, not held for other work.
