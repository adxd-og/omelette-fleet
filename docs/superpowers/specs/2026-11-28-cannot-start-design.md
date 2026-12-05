# A test command that cannot start costs no round

Status: **approved by the operator, 2026-12-05**, the three calls of the last section as written; amended since at the build and the release review, each where it stands (C: the splice for `$` and the backtick, the `#` rule, a plain line's arguments). His word that opened it, 2026-11-28: «Надо будет починить» to backlog (ы), and (э) rides with it by the backlog's own line. Two fixes to shipped units, no new surface: 1.14.4 (drafted as 1.14.2, a number that went to other work; the pointers below were re-read on `e76c464`).

| Section | Answers |
|---|---|
| [Why](#why) | The two cases, each from a run record |
| [Goals](#goals-and-what-stays-out) | What the change must do, what it leaves alone, what would make it a failure |
| [Design](#design) | A: the profile is read once · B: the check before the first spawn · C: the venv script's second form |
| [Tests and acceptance](#tests-and-acceptance) | What is pinned, the live gate, the reviews |
| [Left to the builder](#left-to-the-builder) | What the plan decides, and the session's calls the operator may overturn |

## Why

**Case 1, backlog (ы).** A unit server keeps its code in memory from the moment its session starts, and reads `units/mistral/repro.sb` from disk at every run. When the checkout moved to the 1.14.1 branch, a server started before it passed the old eleven parameters to the new profile, which reads thirteen. `sandbox-exec` refused the profile, exit 65, and `gemini_test` in the operator's other session answered three rounds in a row «test command: not started — sandbox-exec: invalid data type of path filter; expected pattern, got boolean». Three agy runs were spent, and the model wrote tests without ever seeing one run. `mistral_security_repro` on such a server fails the same way inside every command of the model (1.14.1's live gate: both commands exit 65).

Probed by the session, 2026-11-28, `/usr/bin/sandbox-exec` on the operator's macOS:

| What is wrong | Its line | Exit |
|---|---|---|
| a parameter the profile reads is not passed | `sandbox-exec: invalid data type of path filter; expected pattern, got boolean` | 65 |
| the profile's text does not parse | `sandbox-exec: syntax error: …` | 65 |
| the profile's file is missing | `sandbox-exec: <path>: No such file or directory` | 65 |
| the program cannot be executed | `sandbox-exec: execvp() of '<path>' failed: …` | 71 |

Exit 65 is the profile not loading: nothing a round writes changes it. Exit 71 is about one program.

**Case 2, backlog (э).** `relocateVenv` (`units/gemini/test-run.mjs:437`) rewrites a copied venv's console scripts whose first bytes are `#!<src>/bin/`. When the interpreter's path holds a space, pip writes the script in another form, probed by the session (`python3 -m venv "<dir with space>/.venv"`, then `bin/pip`):

```
#!/bin/sh
'''exec' "<src>/bin/python3.x" "$0" "$@"
' '''
```

Such a script is skipped, runs the work tree's interpreter from the copy, and profile B denies it: both rounds of the recorded run ended «test command: exit 126», «…/.venv/bin/python3.11: Operation not permitted». The caller has no way round it. There since 1.13.0.

## Goals and what stays out

- **Goal.** A server stays consistent with itself until it is restarted: the profile it hands `sandbox-exec` is the text that was on disk when the server started, the same for `gemini_test` and `mistral_security_repro`. Updating the package under running sessions breaks neither tool in them.
- **Goal.** When the profile does not load, `gemini_test` spends no agy run and `mistral_security_repro` starts no Vibe: the call is refused before the first spawn, with `sandbox-exec`'s own line and what to do.
- **Goal.** A copied venv's console script in the `#!/bin/sh` form runs the copy's interpreter, with a space in the source path, in the copy's path, or in both.
- **Stays out.** The Vibe home `<fleet home>/vibe/repro/` shared by servers of two versions: each renders its own wrapper and profile there before a spawn, so two sessions on different versions running repro at the same moment can still swap files under one another's run (it fails closed: the wrapper's `${VAR:?}` or exit 65). Backlog (ю)(7) is the same place. Exit 71 and any other way a test command fails: the rounds go on as today. The tails of (ю). Linux: both tools are macOS only.
- **A failure even if it works.** A profile read lazily, so that «at start» is in fact the first call. A check before the spawn that passes on a server where the real command would still get exit 65 (other parameters than the real ones). A rewritten script whose second line a path with `"`, `$`, a backtick or `\` turns into something the shell evaluates.

## Design

### A. The profile is read once

`units/mistral/repro.sb` is read when the unit's modules load — the server's start, every import on the way static — into one exported value, and both units take it from there:

- `mistral_security_repro`: `ensureHome` renders the home's `repro.sb` from that value, not from the file (`units/mistral/home.mjs:297`). The wrapper is already rendered from code, so the pair is now of one age.
- `gemini_test`: `profileBArgs` (`units/gemini/test-run.mjs:483`) hands the text with `-p <text>` in place of `-f <path>` (probed: `-p` takes `-D` parameters and denies the same; the text is 7 KB). No per-run copy, nothing on disk to drift.

1.13.0 wrote «read at run time, byte for byte … never a copy that could drift». What that sentence guarded stays: one text, the same bytes for both tools, never edited or appended to. What changes is when it is read; the comments and SECURITY say so.

### B. The check before the first spawn

Each tool runs `/usr/bin/true` under the profile once, with the very arguments and environment its real commands get, after the run's directories exist and before the model is started:

- `gemini_test`: through `underB` (`units/gemini/test.mjs:471`), before round 1. Exit 65 with a first line opening `sandbox-exec:` refuses the call.
- `mistral_security_repro`: through the home's wrapper with the child environment Vibe will get (the way `fixModes` calls it), before Vibe. The same test of the result.

The refusal, one line, the unit's usual shape: `Error: <tool>: the sandbox profile did not load — <sandbox-exec's line, made safe>; nothing was run. If omelette-fleet was updated while this session was open, restart the session.` The run's directory is discarded as on any refusal.

In `gemini_test`'s loop a round whose test command still ends exit 65 with that line ends the call there (`ended: the sandbox profile did not load — …`), not at `rounds`. Any other result of the check — a timeout, another exit — is not a refusal: the call goes on and the real command says what is wrong.

### C. The venv script's second form

`relocateVenv` recognises both forms and writes by what the **copy's** interpreter path needs, not by what the source had:

| The script opens with | Recognised when |
|---|---|
| `#!<src>/bin/<name>` | as today |
| `#!/bin/sh` `\n` `'''exec' "<src>/bin/<name>" "$0" "$@"` `\n` `' '''` | line 2 names an interpreter under `<src>/bin/`, quoted or not |

Written back: the plain `#!<copy>/bin/<name>` line when that path has no whitespace, no `#` (macOS's kernel ends a `#!` line there — the tester's row, then the session's run, 2026-12-05) and the line fits 512 bytes (pip's own bound on macOS: `distlib/scripts.py`, `max_shebang_length`, which also writes the `/bin/sh` form for a longer line with no space in it); else the `/bin/sh` form with the path in double quotes and `\`, `"`, `$`, the backtick and `'` made inert for both readers of lines 2–3 — sh, and Python, to which they are a string. A backslash before `$` or a backtick is an invalid escape in that string (run: `python3 -W error` refuses it), so those two are spliced in single quotes; the routine is the plan's. `<name>` and the rest of the file are kept byte for byte, the mode as today. What follows the name on its line (interpreter arguments) is kept as read in the form it came in; when a plain line is written back in the `/bin/sh` form, its words — macOS's kernel splits them at blanks and evaluates nothing (run) — are each written as the path is, so the shell evaluates nothing either (the security review's finding, run by the session, 2026-12-05). A script in neither form is left alone, as today, and the log line's count covers both forms.

## Tests and acceptance

Pinned by tests, each for a line of this spec:

- A: after the modules are loaded, replacing `repro.sb` on disk changes neither what `ensureHome` renders nor what `profileBArgs` returns; `profileBArgs` carries `-p` and no `-f`.
- B: with the spawn seam answering exit 65 and a `sandbox-exec:` line, `gemini_test` refuses with zero agy spawns and `mistral_security_repro` with zero Vibe spawns, the text as above; exit 71 and a timeout do not refuse; a round that ends exit 65 ends the call. One kernel row per tool: the real check passes on the real profile.
- C: a venv made under a directory with a space, copied to a path with a space — the relocated `bin/pip` runs the copy's interpreter (kernel row under profile B); source with a space and copy without, and the reverse; a path with `$` and `"` stays inert; a script in neither form is untouched.

`npm test` pristine, on Linux through the branch's CI before the merge. Built in the git worktree, never in the checkout the operator's servers run from.

Live gate, in fresh processes: `gemini_test` on a project whose venv lies under a path with a space (the run of case 2, repeated); then `repro.sb` touched on disk under a running server and both tools called again — they run. Reviews as for a release: Codex, Grok, the Opus whole-branch review, and Mistral's security review (the change decides which interpreter starts under the profile).

## Left to the builder

The plan decides: where the one value lives and its name; whether the check is one shared function; the seams the tests use; the exact escaping routine.

The session's calls, the operator's to overturn:

1. **Read at start, not compared at run time.** Comparing the disk with what was read and refusing on a difference would make every session restart after any update that touches the profile; reading once lets old servers finish their day. Cost if wrong: a server that keeps running a profile with a known hole until its session restarts — CHANGELOG's «Upgrading» of a security release says to restart.
2. **Only exit 65 stops the rounds.** Exit 71 names one program, which a round may be able to fix (a script in the copy without its exec bit). Cost if wrong: rounds spent on a program that will never start.
3. **The shared Vibe home stays out.** A home per version or per content means directories to sweep and a config path that moves; the remaining case needs two sessions on two versions in repro at once and fails closed. Cost if wrong: a repro command refused mid-run after an update, once.
