{{marker}}
/**
 * omelette-fleet :: the guard hook, one script for four events.
 *
 * WIRED BY THE OPERATOR, NEVER BY US. `omelette-fleet rules --hooks` writes this
 * file and PRINTS the settings.json snippet that calls it; Claude Code's
 * settings.json is read by this package and written by nobody but the operator.
 *
 * PreToolUse on Bash — the git guard on the sub-agent roles this package
 * ships (the snippet's matcher is `Bash|Write|Edit|NotebookEdit`: the other
 * three serve the reviewer's fence and the curated files, below). The
 * operating model says "coder sub-agents never commit" and asks the
 * same of the tester, which reports what it saw rather than moving the tree, and
 * of the reviewer, which reads and writes one report; a settings-level hook is
 * what MAKES that true for git: the stdin event carries `agent_type` for a
 * sub-agent and nothing for the main thread, so the block lands on
 * omelette-coder, omelette-coder-medium, omelette-coder-hard,
 * omelette-coder-xhard, omelette-tester and omelette-reviewer and on nothing
 * else.
 * Exit 2 is what stops the call, and the reason it hands back names the agent
 * it caught.
 *
 * PreToolUse (Bash and Write, every agent and the main thread) — the curated
 * files (1.8.0): a ledger, the backlog and the decisions register are appended
 * to, never rewritten. A Bash command that truncates one and a Write that is not
 * an append to one are refused, naming the file; see CURATED below.
 *
 * PreCompact — the ledger's re-read stamp. A compaction is where a plan loses
 * its context, so the guard runs the ledger sweep, then stamps every
 * `.omelette/ledger-*.md` left open or untracked with a line saying it must be
 * re-read, and the handoff reminder goes to stdout, which Claude Code hands to
 * whoever writes the summary — or, when an open ledger's last handoff is at most 30 minutes old, the
 * fact that it is written. A ledger the sweep found closed is finished work —
 * archived, or held in place by a collision — and nobody re-reads it. A
 * sub-agent's own compaction (its event carries `agent_id`) is not the session's:
 * neither this event nor SessionStart does anything about ledgers for one.
 *
 * SessionStart — runs the ledger sweep on every source (where `.omelette/`
 * holds a ledger; without one there is nothing to sweep), so a ledger whose
 * branch is gone is archived before a session reads it. Then, on `compact` and
 * `clear`, the other half, the one that reaches the session itself: a
 * SessionStart hook's stdout is added to its context, where PreCompact's is the
 * summary's instructions. Those two sources lost the context; a startup, a resume and a fork did not, and print nothing. The print
 * is three sections, bounded, in the order of the three questions a fresh
 * context asks: where the work stands (the last handoff block of each open
 * ledger, then of each untracked one), what was decided (the decisions
 * register), and what comes next (the first table of `.omelette/backlog.md`).
 * Since 1.8.0 it is printed as JSON, `hookSpecificOutput.additionalContext`,
 * led by a marker line: the hooks reference adds a SessionStart hook's
 * `additionalContext` to the context, and a module (the mod) can see a JSON
 * entry where it cannot see plain stdout — the mod adds the same text as its
 * own SessionStart entry only when this one is not there, one copy.
 * PreCompact's stdout stays plain: PreCompact reads no JSON. On every source,
 * SessionStart also leads with one line per rules file of ours that was
 * rendered with other units switched off than the fleet config switches off
 * (1.15.0, unitsOffLine).
 *
 * SubagentStop (1.8.0) — the touched record: when a guarded role stops, the
 * paths it wrote, read out of its own transcript, go to
 * `.omelette/reports/touched-<role>-<id>.md`; see subagentStop below. Nothing
 * is refused and nothing is printed.
 *
 * THE SWEEP IS THE ONE THING THIS GUARD LOADS FROM OUTSIDE ITSELF:
 * `core/ledger.mjs`, imported from the package root `rules --hooks` rendered
 * into PACKAGE_ROOT below. A failed import is one stderr line, and the stamp and
 * the print go on without the sweep; what this guard refuses and what it prints
 * stay in this file. PreToolUse loads it for one value only, the register's
 * path (readRegisterPath), and without it curates `.omelette/decisions.md`.
 * Two lines that are notes, never refusals, load their module from the same
 * root in silence: core/stragglers.mjs and core/rules.mjs (importQuietly).
 *
 * The two ledger hooks answer to one switch, `handoff.enabled`, rendered into
 * this script as a literal (HANDOFF_CONFIG below): false turns the sweep, the
 * stamp and the print off, and the git guard runs whatever it says.
 *
 * PostToolUse, Stop and PostCompact — RETIRED in 1.5.0. From 0.3.4 to 1.4.0
 * this script also measured the context and nudged, held one turn until a
 * handoff was written, and appended each compaction's summary to the ledger;
 * over five compactions none of it rescued anything the session had not
 * written itself (docs/MEASUREMENTS.md). A settings.json that still calls the
 * guard on one of them gets what any other event gets: no opinion, exit 0,
 * nothing said and nothing written. `doctor` names such an entry so the
 * operator can remove it.
 *
 * IT NEVER THROWS AND IT NEVER BLOCKS ANYTHING ELSE. Malformed stdin, an
 * unknown event, a ledger it may not write, stdin that never closes: exit 0.
 * A hook that crashes is a session that stops working. What cannot be read
 * cannot be let through, whoever calls: stdin past the 8 MiB cap (1.9.0,
 * MAX_STDIN), whatever the event, and a command too deep, too wide, too much
 * to read or too much to match: exit 2. So does a guarded role's PreToolUse
 * call on which the guard itself fails, the error named.
 *
 * Zero dependencies, Node >= 20, ESM — it is spawned as `node <this file>`.
 */
import { execFileSync } from 'node:child_process';
import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter as PATH_DELIMITER, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

// A write to a pipe the harness has stopped reading fails ASYNCHRONOUSLY: the
// EPIPE arrives as an 'error' event after the write() call has already
// returned, so no try/catch around it is still on the stack, and an unhandled
// one crashes the process. On stdout that is a hook that died for nothing; on
// stderr it is worse — the crash replaces the exit 2 a refusal just chose with
// a 1, and the tool call goes through. A pipe nobody reads is not a finding, so
// both are swallowed and THE EXIT CODE THE HANDLER CHOSE SURVIVES.
process.stdout.on('error', () => {});
process.stderr.on('error', () => {});

/** O_NOFOLLOW where the platform defines it, 0 where it does not — as core/results.mjs does it. */
const NOFOLLOW = constants.O_NOFOLLOW || 0;
/**
 * O_NONBLOCK, on every open this script makes. An lstat is checked before each
 * one, but the open is a SECOND syscall: a FIFO planted between the two would
 * hold `open()` until somebody opened the other end, and a hook that never
 * returns is a session that never runs another tool. With the flag the open
 * returns at once and the fstat behind it refuses whatever is not a regular
 * file. On a regular file the flag means nothing at all, which is the point.
 */
const NONBLOCK = constants.O_NONBLOCK || 0;

/**
 * What a guarded role is never allowed to run, whatever it was asked to do: a
 * `git` invocation that writes history, a ref, a stash or a worktree, writes
 * git config, or throws work in the tree away (1.10.1). Matched
 * against real git syntax rather than its tidiest form, and read the way the
 * shell reads the command — words, separators, comments, heredocs,
 * redirections and command and process substitutions in one pass (tokenize),
 * and every `git … <subcommand>` in those words is found with its own
 * arguments (invocations). Then:
 *   - a subcommand in WRITES_HISTORY writes, whatever follows it but a lone
 *     `-h`, its usage;
 *   - `branch`, `checkout`, `switch`, `tag`, `rebase`, `reset`,
 *     `symbolic-ref`, `config`, `restore`, `clean`, `stash` and, since 1.19.0,
 *     `worktree`, `bisect`, `notes`, `replace`, `subtree` and `fetch` are read
 *     by their ARGUMENTS, because a flag or a name among them decides what they
 *     do — see WRITES_BY_ARGUMENTS below;
 *   - the key of a `-c` or `--config-env` global option is read, and an
 *     `alias`, `include` or `includeIf` key refuses the invocation (1.10.1,
 *     configKeyVerdict): `git -c alias.ci=commit ci` commits;
 *   - and a longer word that merely starts like one of these is NOT it:
 *     `git commit-tree` writes an object and commits nothing, `merge-base`
 *     only computes, and `grep -c git commit.mjs` greps — SUBCOMMAND takes
 *     the whole word;
 *   - a command substitution where `git`, a global option, its value or the
 *     subcommand goes is not read but refused (1.9.0, subcommandAt): `git
 *     $(echo) commit`, `git "$(printf commit)"` and `g$(echo)it commit` commit;
 *     a variable expansion is read the same way (`git $x commit`), zsh's `$=x`
 *     included, save a value quoted whole in a form that stays one word in bash
 *     and zsh (`git -C "$DIR" status` and `git -C '$DIR' status` run);
 *   - and so is a brace expansion in the program word (`{git,x} commit`) or one
 *     the walk cannot place, and a glob where the subcommand goes (`git
 *     c?mmit`), while a braced subcommand is the one the shell makes of it
 *     (1.9.0 review fix round); a heredoc body is read as a command unless its
 *     line hands it to a program that runs nothing (NON_EXEC, without `awk`
 *     and `sed` since 1.10.1), and so is one inside a substitution whose output
 *     runs or on a line inside a group still open at its end (1.10.1); a git
 *     that xargs hands its subcommand is unread.
 *
 * NOT a security boundary: this is containment for a delegated agent that is
 * asked to behave, so an argv-array spawn, an alias already in the config or
 * `$(which git)` are deliberately out of scope. See docs/SECURITY.md.
 */

/**
 * Subcommands that create a commit, or set or delete a ref by hand (`update-ref`,
 * `-d` included) — nothing after them makes them read-only. `stash` left them in
 * 1.16.0: its `list` and `show` read (stashWrites); `worktree` in 1.19.0, for its
 * `list` (readsBy), when `filter-branch` came in.
 */
const WRITES_HISTORY = new Set(['commit', 'merge', 'cherry-pick', 'revert', 'am', 'pull', 'push', 'update-ref', 'filter-branch']);

/**
 * WHAT A REFUSAL IS FOR: the class a verdict carries (forbidden), which picks the sentence the role reads (REFUSALS).
 * HISTORY is a write to history, a ref, a stash or a worktree — the guard's sentence before 1.10.1; CONFIG is a `git
 * config` write, or an alias or an include set with `-c` or `--config-env` (1.10.1); TREE is work thrown away — a
 * checkout of paths or a forced one, a forced switch, a restore of the work tree, a clean (1.10.1, checkoutDiscards).
 * A class is a name here and one entry of REFUSALS.
 */
const HISTORY = 'history';
const CONFIG = 'config';
const TREE = 'tree';

/**
 * The options git accepts BEFORE the subcommand, one word each. GLOBAL_VALUED
 * may take the NEXT word as its value: `-c`/`-C` (`-C "/My Dir"`, `-c
 * user.name="A B"`) and a long flag (`--work-tree /tmp/x`) — whatever that
 * word opens with, as git takes it (`git -C -foo commit`). GLOBAL_FLAG needs nothing
 * after it: `-c`/`-C` with the value attached (`-cuser.name=a`, `-C/x`), a long
 * flag with its value attached by `=`, an empty one too (1.16.0, run on 2.38.1:
 * `git --namespace= commit -m x` and `git --exec-path= commit -m x` commit), a
 * value-less short flag (`-p`) and the bare `--` separator. Everything in the
 * run is stepped over on the way to the subcommand, so no amount of prefixing
 * hides one.
 *
 * GLOBAL_NO_VALUE are the long options git itself reads WITHOUT a value, so the
 * word behind one is never its value: `git --no-pager checkout -b tag/v1` checks
 * out, and creates `tag/v1`. A long option on neither list may take one.
 */
const GLOBAL_VALUED = /^(?:-[cC]|--[\w-]+)$/;
const GLOBAL_FLAG = /^(?:--|-[A-Za-z]|-[cC].+|--[\w-]+=.*)$/s;
const GLOBAL_NO_VALUE = new Set([
  '--bare', '--exec-path', '--glob-pathspecs', '--html-path', '--icase-pathspecs', '--info-path',
  '--literal-pathspecs', '--man-path', '--no-advice', '--no-lazy-fetch', '--no-optional-locks', '--no-pager',
  '--no-replace-objects', '--noglob-pathspecs', '--paginate',
]);

/**
 * What ends one command and starts the next — outside quotes, and never inside them. A `\r` is none (1.16.0): bash
 * 3.2 and zsh keep it in the word, so `echo x\r#y; git commit` commits in both, where reading it as a separator made
 * the `#` a comment that hid the commit.
 */
const SEPARATORS = new Set([';', '&', '|', '\n']);

/**
 * The redirections that write their target, and those of them that only append to it. `>!` and `&>!` are zsh's
 * clobber, `>|` and `&>|` by another name; zsh's `>&|`, `>&!` and the `>>&` forms (1.16.0) write a file whatever the
 * word, a digit or `-` too (run: `echo x >>& 1` appends to a file `1`).
 */
const WRITE_REDIRECTS = new Set(['>', '>|', '>!', '>>', '<>', '&>', '&>|', '&>!', '&>>', '>&|', '>&!', '>>|', '>>!', '>>&', '>>&|', '>>&!', '&>>|', '&>>!']);
const APPEND_REDIRECTS = new Set(['>>', '&>>', '>>|', '>>!', '>>&', '>>&|', '>>&!', '&>>|', '&>>!']);
/** The word after `>&` that duplicates or closes a descriptor rather than naming a file: digits or `-`, and the `)` of a subshell the word ends in. */
const FD_DUPLICATE = /^(?:\d+|-)\)*$/;

/**
 * What a count of parentheses and quotes acts on: a quote, a parenthesis, a backslash, a backquote, a `${` or a `$[`.
 * A text holding none of them ends a nested text at the same place for a shell that skips it (a comment, a heredoc
 * body) and for one that counts through it — and bash 3.2 ends a `$(…)` by counting: it knows a comment only in an
 * unquoted one and a heredoc body in none (probes of 2026-12-13: `$(cat <<'EOF'` + `a)b` ends at that `)` in bash 3.2
 * and at the one after `EOF` in zsh; `"$(echo a # it's` + `)"` is zsh's comment and bash's open quote).
 */
const COUNTED = /[()'"`\\]|\$[{[]/;

/**
 * A LINE CONTINUATION IS GONE BEFORE ANYTHING ELSE IS READ (1.17.0): the index of the first character at or after `j`
 * that is no backslash-newline. Outside `'…'`, `$'…'`, a comment and a heredoc body under a quoted delimiter, bash 3.2
 * takes the pair out before it reads what stands on either side, so `$\` + newline + `(` is `$(` and `<<\` + newline +
 * ` EOF` is `<< EOF` (run 2026-12-16, with the pairs zsh 5.9 joins too: `$(`, `${` and `$'` outside quotes, and a
 * heredoc's word). The readers look behind a `$`, a `<`, a `>` or an `&` through this, never at the next character
 * alone. Where zsh joins nothing, the text is read as bash joins it: inside `"…"`, where it is then one whose end the
 * shells do not share (substitutionEnd's `alike`; tokenize), and between the characters of a redirection operator,
 * where zsh runs nothing or the two readings are both taken (tokenize, AN OPERATOR IS READ AS BASH JOINS IT).
 */
const pastContinuations = (command, j) => {
  while (command[j] === '\\' && command[j + 1] === '\n') j += 2;
  return j;
};

/**
 * The index of the `}` or `]` that closes the `${` or `$[` whose bracket stands at `at`, where nothing before it can
 * hide that close or show another — a quote, a parenthesis, a backslash, a backquote, a bracket that opens the same
 * kind — and -1 anywhere else: `${x:-a}`, `${a[1]}` and `$[1+2]` end there in both shells, and of `${x:-")"}`,
 * `${x:-$(pwd)}` or `${x//\//-}` the guard does not say. A `(` at `at` is the one behind `$$` inside a string
 * (1.17.0, substitutionEnd): its `)` is answered where nothing before it is a `$` either.
 */
function plainExpansionEnd(command, at) {
  const [open, close] = command[at] === '{' ? '{}' : command[at] === '(' ? '()' : '[]';
  for (let j = at + 1; j < command.length; j++) {
    const c = command[j];
    if (c === close) return j;
    if (c === open || '"\'()`\\'.includes(c) || (c === '$' && open === '(')) return -1;
  }
  return -1;
}

/** The two letters a line continuation may stand between inside the word `case` (continuationJoins). */
const CASE_SPLITS = new Set(['ca', 'as', 'se']);

/**
 * Does the line continuation at `j`, in a command a substitution holds, join two characters substitutionEnd reads
 * apart? A `<` before it (`<\` + newline + `<` is bash's `<<`, and zsh's parse error); two parentheses (bash 3.2 reads
 * `(\` + newline + `(` as `((`, zsh as two subshells); the letters of `case`; a `#` behind it that no blank, separator
 * or operator stands before (`a\` + newline + `#b` is the word `a#b`, no comment — run 2026-12-16). What a `$` opens
 * past one is read where the `$` stands.
 */
function continuationJoins(command, j) {
  const before = command[j - 1] ?? '';
  const after = command[pastContinuations(command, j)] ?? '';
  return before === '<' || (before === '(' && after === '(') || CASE_SPLITS.has(before + after)
    || (after === '#' && !/[\s;&|(){}<>]/.test(before));
}

/**
 * WHERE A NESTED TEXT ENDS (1.16.0), each text by its own rules to its own end. `start` opens a substitution — `$(`,
 * `<(`, `>(`, a `(` right behind a redirection, or a backquote — or, at a `"`, a double-quoted string; the answer is
 * the index of its closing `)`, backquote or `"`, or the command's length when it never closes.
 *   - A backquoted span ends at the next backquote no backslash escapes, whatever else it holds.
 *   - Inside `"…"` a backslash escapes the next character (`\"` closes nothing), and a `$(…)` or a backquoted span is
 *     a text of its own: a `"` inside it neither closes the string nor is closed by it.
 *   - Inside `$(…)` a command is read: a backslash escapes the next character (`\)` closes nothing), `'…'`, `$'…'` and
 *     `"…"` are skipped, parentheses are counted, a comment runs to the end of its line, and a heredoc's body is not
 *     searched for the closing `)` (skipHeredocBodies). `$((…))` and `((…))` are arithmetic when the inner group
 *     closes right before a `)`, as both shells decide it: a `<<` or a `#` inside is then no heredoc and no comment.
 * Any depth on one stack frame: the open texts are a stack of their own, the one call this makes on itself — for a
 * backquoted span, which ends in the loop above and calls nothing — goes one deep, and the scan is linear in the text.
 *
 * DO BOTH SHELLS END IT THERE? That is zsh's reading. `scan.alike` is set to false wherever bash 3.2, which counts
 * parentheses and quotes (COUNTED), or zsh itself may end the text elsewhere:
 *   - it never closes;
 *   - a comment or a heredoc body holds something a count acts on, a comment holds a `<<`, or a heredoc's delimiter is
 *     not read (heredocDelimiter's unknown);
 *   - in a command, a line continuation joins what is read apart here: a `<<`, a `((`, the word `case`, a `#` into
 *     the word before it (continuationJoins);
 *   - the word `case`, whose patterns close with a `)` zsh does not count;
 *   - a `${` or `$[` that is not plain (plainExpansionEnd);
 *   - inside a string (1.17.0), a `$$` with a bracket behind it that is not plain, which bash 3.2 pairs and zsh does
 *     not, or a `$(` joined over a line continuation, which zsh does not join;
 *   - an arithmetic text holding a quote or a backslash (zsh runs `((echo RAN ")"))` as a command), or a text that
 *     looked arithmetic, was read as one — its `<<`, `#` or `case` not followed — and closed as a command
 *     (`$((echo a # b); c)`).
 * The caller then reads the rest of the command as unread (tokenize, WHERE A TEXT'S END IS NOT KNOWN).
 */
function substitutionEnd(command, start, scan = {}) {
  const unclosed = () => { scan.alike = false; return command.length; };
  if (command[start] === '`') {
    for (let j = start + 1; j < command.length; j++) {
      if (command[j] === '\\') j++;
      else if (command[j] === '`') return j;
    }
    return unclosed();
  }
  // The texts open where the scan stands, innermost last: `"` a string, `)` a command, `((` an arithmetic text until
  // its close says otherwise. `from` is where its inside starts, `depth` how many of its own parentheses are open.
  const frames = [];
  let top = null;
  const open = (kind, from) => { top = { kind, from, depth: 0, heredocs: null, shell: false, quoted: false }; frames.push(top); };
  const close = () => { frames.pop(); top = frames[frames.length - 1] ?? null; };
  let j = start + 1;
  if (command[start] === '"') open('"', j);
  else {
    // The `(` stands right behind `start`, or past the line continuations it is joined over (tokenize found it there).
    j = pastContinuations(command, j) + 1;
    open(')', j);
    if (command[start] === '$' && command[j] === '(') open('((', ++j);
  }
  for (; j < command.length; j++) {
    const c = command[j];
    const { kind } = top;
    if (c === '\\' && j + 1 < command.length) {
      if (kind === '((') top.quoted = true;
      else if (kind === ')' && command[j + 1] === '\n' && continuationJoins(command, j)) scan.alike = false;
      j++;
      continue;
    }
    if (c === '`') {
      j = substitutionEnd(command, j);
      if (kind === '((') top.quoted = true;
      continue;
    }
    // What a `$` opens stands right behind it, or past the line continuations bash takes out first (pastContinuations).
    const behind = c === '$' ? pastContinuations(command, j + 1) : j + 1;
    const next = command[behind];
    const joined = behind !== j + 1;
    if (c === '$' && next === '$' && !joined && kind === '"') {
      // `$$` is the process id, and the bracket behind it opens nothing when the string is expanded (1.17.0): to zsh
      // the string goes on to its next `"`, where bash 3.2 pairs that bracket first — `echo "$$(" ; x ; echo ")"` runs
      // x in zsh and is one string in bash, and `"$${"` and `"}"` the same (run 2026-12-16). Read on as zsh reads it.
      j++;
      const bracket = pastContinuations(command, j + 1);
      if ('({['.includes(command[bracket] ?? ' ') && plainExpansionEnd(command, bracket) < 0) scan.alike = false;
      continue;
    }
    if (c === '$' && next === '(') {
      // Inside a string zsh joins nothing: `"$\` + newline + `(x)"` runs x in bash and is text in zsh (run 2026-12-16),
      // which ends that string elsewhere unless nothing up to the `)` is a quote or opens anything.
      if (joined && kind === '"' && plainExpansionEnd(command, behind) < 0) scan.alike = false;
      if (joined && kind === '((') top.quoted = true;
      open(')', behind + 1);
      j = behind;
      if (command[j + 1] === '(') { open('((', j + 2); j++; }
      continue;
    }
    if (c === '$' && (next === '{' || next === '[')) {
      const end = plainExpansionEnd(command, behind);
      if (end < 0) scan.alike = false;
      else j = end;
      continue;
    }
    if (kind === '"') {
      if (c !== '"') continue;
      close();
      if (!top) return j;
      continue;
    }
    if (c === "'" || (c === '$' && next === "'")) {
      const end = c === '$' ? ansiC(command, behind + 1).end : command.indexOf("'", j + 1);
      if (end < 0) break;
      if (kind === '((') top.quoted = true;
      j = end;
      continue;
    }
    if (c === '"') {
      if (kind === '((') top.quoted = true;
      open('"', j + 1);
      continue;
    }
    if (c === '(') {
      top.depth++;
      if (kind === ')' && next === '(') { open('((', j + 2); j++; }
      continue;
    }
    if (c === ')') {
      if (top.depth > 0) { top.depth--; continue; }
      // An arithmetic text closes right before a `)`; anything else was a command, read as arithmetic until here.
      if (kind === '((' && (next === ')' ? top.quoted : top.shell)) scan.alike = false;
      close();
      if (!top) return j;
      continue;
    }
    if (c === '\n') {
      if (kind !== ')' || !top.heredocs || !top.heredocs.length) continue;
      // The bodies start here, as at the top level; `shell` with no spans steps over each, so no substitution in one is scanned.
      const after = skipHeredocBodies(command, j + 1, top.heredocs.splice(0), null, true);
      if (COUNTED.test(command.slice(j + 1, after))) scan.alike = false;
      j = after - 1;
      continue;
    }
    if (c !== '#' && c !== '<' && c !== 'c') continue;
    // What only a command holds: a comment, a heredoc, a `case`. An arithmetic text notes that it met one.
    const comment = c === '#' && (j === top.from || /[\s;&|(){}<>]/.test(command[j - 1]));
    const heredoc = c === '<' && next === '<';
    const cased = c === 'c' && command.startsWith('case', j) && !/\w/.test(command[j - 1]) && !/\w/.test(command[j + 4] ?? ' ');
    if (!comment && !heredoc && !cased) continue;
    if (kind === '((') { top.shell = true; if (heredoc) j++; continue; }
    if (cased) { scan.alike = false; continue; }
    if (comment) {
      const newline = command.indexOf('\n', j);
      const stop = newline < 0 ? command.length : newline;
      const text = command.slice(j, stop);
      if (COUNTED.test(text) || text.includes('<<')) scan.alike = false;
      j = stop - 1;
      continue;
    }
    if (command[j + 2] === '<') { j += 2; continue; } // a here-string
    const stripTabs = command[j + 2] === '-';
    const delimiter = heredocDelimiter(command, j + (stripTabs ? 3 : 2));
    if (delimiter && !delimiter.unknown) {
      (top.heredocs ||= []).push({ word: delimiter.word, quoted: delimiter.quoted, stripTabs });
      j = delimiter.end - 1;
    } else {
      if (delimiter) scan.alike = false;
      j++;
    }
  }
  return unclosed();
}

/**
 * What a backquoted span runs, wherever it stands — a word, an assignment, a `${…}`, a `$(…)`, a heredoc body the shell
 * expands: its text as the shell hands it to the inner reading, the backslash before a backquote, `$` or `\` off, in
 * one pass. Both shells run ``x=`echo \`date\`` `` as `echo `date``, and the span that leaves is read the same way one
 * level down: `\\\`` is `\``, then a backquote. Inside `"…"` the string takes more off (backquotedInString).
 */
const backquoted = (inside) => inside.replace(/\\([\\$`])/g, (_, escaped) => escaped);

/**
 * What a backquoted span inside `"…"` runs: its text as the string hands it on — the backslash before `"`, `\`, `$`
 * or a backquote off, a backslash-newline gone whole, as unquote reads a string. Both shells run ``"`echo \"a b\"`"``
 * as `echo "a b"`.
 */
const backquotedInString = (inside) => inside.replace(/\\(["\\$`\n])/g, (_, escaped) => (escaped === '\n' ? '' : escaped));

/**
 * A heredoc body under an unquoted delimiter as the shell it feeds receives it (1.16.0): the outer shell takes the
 * backslash off `\$`, `` \` `` and `\\` — and joins the lines a backslash-newline continues, which skipHeredocBodies
 * has done — so `bash <<EOF` + `echo \$(git commit)` hands bash a substitution it runs. What the outer shell runs in
 * the body itself, a `$(…)` or a backquoted span no backslash escapes, stays as written and is read where it stands:
 * the inner shell receives its output, which the guard does not know.
 *
 * A RUN OF BACKSLASHES IS READ BY ITS PARITY, as the outer shell reads it: its pairs are one backslash each, and an
 * odd one left over escapes a `$` or a backquote after it (it comes off, the character stays) or stays before any
 * other character. An even run before a substitution leaves it live in the outer shell, and stays as written — pairs
 * to the inner reading too — so the span is read as the command it is: `\\$(git commit)` and `\\\\$(git commit)`
 * commit in the outer shell, `\\\$(git commit)` hands the inner shell `\$(`, which runs nothing. One pass: each run
 * and each substitution is stepped over once (substitutionEnd), and the text never grows.
 */
function expandedBody(body) {
  let out = '';
  for (let k = 0; k < body.length; k++) {
    const c = body[k];
    const next = body[k + 1];
    if (c === '\\') {
      let end = k + 1;
      while (body[end] === '\\') end++;
      const run = end - k;
      const after = body[end];
      if (run % 2 === 1 && (after === '$' || after === '`')) {
        out += '\\'.repeat((run - 1) / 2) + after;
        k = end;
        continue;
      }
      const live = run % 2 === 0 && (after === '`' || (after === '$' && body[end + 1] === '('));
      out += live ? body.slice(k, end) : '\\'.repeat(Math.ceil(run / 2));
      k = end - 1;
    } else if (c === '$' && next === '$') {
      // `$$` is the process id: a `(` behind it opens nothing, and what follows is still the body's text (1.17.0).
      out += '$$';
      k++;
    } else if ((c === '$' && next === '(') || c === '`') {
      const end = substitutionEnd(body, k);
      out += body.slice(k, end + 1);
      k = end;
    } else out += c;
  }
  return out;
}

/**
 * The ANSI-C escapes `$'…'` decodes to one character, alike in bash 3.2 and
 * zsh: `\a \b \e \E \f \n \r \t \v \\ \' \" \?`.
 */
const ANSI_C_SIMPLE = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
/** How many digits a numeric ANSI-C escape takes, at most, and in which base. */
const ANSI_C_NUMERIC = { x: [/^[0-9A-Fa-f]{1,2}/, 16], u: [/^[0-9A-Fa-f]{1,4}/, 16], U: [/^[0-9A-Fa-f]{1,8}/, 16] };

/**
 * An ANSI-C quoted span whose body starts at `from`, just past `$'`: `{ value,
 * end, exact }` — the body decoded, the index of its closing quote (the
 * command's length when it never closes), and whether bash 3.2 and zsh make the
 * same ASCII of it. Inside it a backslash escapes the next character, so `\'`
 * does not close it.
 *
 * DECODED: ANSI_C_SIMPLE, `\nnn` (one to three octal digits), `\xHH` (one or
 * two hex), `\uHHHH` (one to four) and `\UHHHHHHHH` (one to eight). Where the
 * two shells part, `value` is the reading that can name something, because a
 * git word or a curated path is what the guard compares it with:
 *   - `\u` and `\U`, which zsh decodes and bash 3.2 keeps as written in a C
 *     locale: decoded (`$'commit'` is zsh's `commit`);
 *   - `\cX`, a control character in bash and `cX` in zsh, and an unknown escape
 *     (`\q`), kept as `\q` by bash and read as `q` by zsh: zsh's (bash's
 *     backslash or control character names no subcommand and no curated file,
 *     while zsh runs `git $'comm\it'` as `git commit`);
 *   - a NUL (`\0`, `\x00`, and `\x` with no digit, zsh's NUL) ends the span
 *     there, as bash ends the string; what follows to the closing quote is
 *     dropped (`$'commit\0x'` is `commit`).
 * `exact` is false for every one of these, for a character past 0x7f (a byte
 * the shell compares where the guard compares a character), and for an unclosed
 * span: a heredoc delimiter is read only where it is true (heredocDelimiter).
 *
 * THE OTHER READINGS (1.17.0). That `value` is the word a program is handed: a
 * NUL ends an argument, in both shells. A text a shell reads again goes on past
 * one, two ways (run 2026-12-16), and `reading` asks for either — `end` is the
 * same closing quote in every reading:
 *   - AS_WRITTEN, bash 3.2's: `\u`, `\U` and an `\x` no hex digit follows are no
 *     escapes to it and stay, backslash and all, and the text goes on — `sh -c
 *     $'echo \x; git commit'` commits, `sh -c $'git p\ush'` pushes and `sh -c
 *     $'git -c incl\ude.path=f status'` hands git `-c include.path=f`. So does
 *     any escape it does not know, which zsh reads without its backslash: the
 *     `sh` handed `$'echo \# x; git commit'` reads `\#` as a word and commits,
 *     and the one handed `g\` + newline + `it commit` joins the line into git.
 *     A real NUL (`\0`, `\x00`) still ends its string there.
 *   - NUL_ENDS_A_WORD, zsh's: its NUL — `\0`, `\x00`, a digitless `\x`, `\u` or
 *     `\U` — is a character of the text zsh itself reads again: `eval $'echo
 *     \x00; git commit'` commits, and so does the same word behind `.
 *     /dev/stdin <<<`, in `echo … | sh` and as the argument of a function. The
 *     NUL ends only the word it stands in, when that word reaches a program:
 *     `eval $'git tag\x00-l v1'` runs `git tag v1`. So the NUL and the rest of
 *     its word are dropped and the text goes on; a word ends at a blank, a
 *     newline or one of `;&|<>()`, as an unquoted one does, and a quote
 *     character in the dropped part stays, so the quotes around it still pair.
 *     A character behind a backslash of the dropped part ends no word and
 *     opens no quote: `eval $'echo \x00\\" " #"; git commit'` commits, the
 *     `" #"` a string of its own. The pair is dropped whole; an escaped quote
 *     character stays behind its backslash, which closes a `'…'` the NUL
 *     stands in and is no quote anywhere else.
 *     zsh reads the number of an `\x` over the two characters behind it as its
 *     strtol does (ZSH_HEX): blanks first — a space, a tab, a newline — then a
 *     sign, then the digits. So a digitless `\x` takes the blanks behind it
 *     into its NUL, and the `#` of `eval $'echo \x # note; git commit'` is
 *     glued to that NUL, starts no comment, and the commit runs; `\x a` is a
 *     newline and `\x 4` the character 4 (each run in zsh 5.9, 2026-12-16).
 *
 * THE CONTROL ESCAPES, two readings more (run 2026-12-17, bash 3.2.57 and zsh
 * 5.9). `value` and the two above read `\cX` as zsh's `cX` and know no `\C` or
 * `\M`; each shell makes a character of one that ends a comment, a word or the
 * string, and these two follow it:
 *   - AS_BASH: AS_WRITTEN with bash's `\cX` decoded — the first byte of X as
 *     UTF-8, its low five bits. `\cj`, `\cJ` and `\c*` are a newline and `\ci` a
 *     tab: `sh -c $'echo # \cjgit commit'` ends its comment and commits. X is
 *     taken as written, a backslash too: `\c\` is 0x1c and the character behind
 *     it is read on its own. `\c@`, `\c` before a space or a backquote are a
 *     NUL, which ends the string as `\0` does. The bytes left of an X past 0x7f
 *     stand as NO_ASCII, and a `\c` at the end of the span is a backslash.
 *   - AS_ZSH: zsh's whole decoding, its NUL standing in `value` as the
 *     character it is. `\C` and `\M`, with a `-` or without, are read behind
 *     the next character the span makes, plain or decoded: `\Cj`, `\C-j`,
 *     `\C-\x6a` and `\C-\152` are a newline, `\C?` is 0x7f, `\C@` a NUL, and an
 *     `\M` makes a byte past 0x7f (NO_ASCII). A `\u` or `\U` in between stands
 *     as its own character and they wait for the next. One left waiting at the
 *     end of the span is dropped. What the NUL ends is the caller's to say
 *     (otherLines; forbidden): nothing in a text zsh reads on, where a
 *     backquote, a `$(` and a quote behind it are live, and the word, quotes
 *     and the text behind the span included, where a program is handed it.
 * Neither is read for a curated path or a heredoc delimiter: only the git rule
 * asks for them.
 */
const NUL_ENDS = 0;
const AS_WRITTEN = 1;
const NUL_ENDS_A_WORD = 2;
const AS_BASH = 3;
const AS_ZSH = 4;
/** Where the word a NUL stands in ends, for NUL_ENDS_A_WORD. */
const ENDS_A_WORD = ' \t\n;&|<>()';
/** What zsh's `\x` takes of the two characters behind it: blanks, a sign, hex digits — any of them, in that order. */
const ZSH_HEX = /^[ \t\n]*([-+]?)([0-9A-Fa-f]*)/;
/** What stands for the bytes past 0x7f a control or meta escape makes (AS_BASH, AS_ZSH): a character that ends no word and names nothing. */
const NO_ASCII = '\ufffd';

function ansiC(command, from, reading = NUL_ENDS) {
  let value = '';
  let exact = true;
  let dropping = false; // NUL_ENDS_A_WORD: past a NUL, up to the end of its word
  let escaped = false; //  …and behind a backslash of that dropped part
  let awaited = 0; //      AS_ZSH: the `\C` (1) and the `\M` (2) the next character is read behind
  const kept = reading === AS_WRITTEN || reading === AS_BASH; // bash 3.2 keeps what is no escape to it
  const add = (text) => {
    if (awaited) {
      const unit = text.charCodeAt(0);
      text = awaited > 1 || unit > 0x7f ? NO_ASCII : unit === 0x3f ? '\x7f' : String.fromCharCode(unit & 0x1f);
      awaited = 0;
    }
    if (dropping && escaped) {
      escaped = false;
      if (text === "'" || text === '"') value += `\\${text}`;
      return;
    }
    if (dropping) {
      if (text === '\\') { escaped = true; return; }
      if (ENDS_A_WORD.includes(text)) dropping = false;
      else if (text !== "'" && text !== '"') return;
    }
    value += text;
  };
  // The closing quote, the same one in every reading: a backslash takes the character behind it, whatever the two decode to.
  let end = from;
  while (end < command.length && command[end] !== "'") end += command[end] === '\\' ? 2 : 1;
  const closed = end < command.length;
  if (!closed) end = command.length;
  for (let j = from; j < end; j++) {
    const c = command[j];
    if (c !== '\\' || j + 1 >= end) { add(c); continue; }
    const e = command[++j];
    if (Object.hasOwn(ANSI_C_SIMPLE, e)) { add(ANSI_C_SIMPLE[e]); continue; }
    let code = 0;
    if (e >= '0' && e <= '7') {
      const digits = /^[0-7]{1,3}/.exec(command.slice(j, j + 3))[0];
      code = parseInt(digits, 8) & 0xff;
      j += digits.length - 1;
    } else if (Object.hasOwn(ANSI_C_NUMERIC, e)) {
      const [pattern, base] = ANSI_C_NUMERIC[e];
      const digits = pattern.exec(command.slice(j + 1, j + 9));
      if (kept && (e !== 'x' || !digits)) {
        // No escape to bash 3.2: the backslash and the letter stay, and any digits are read on as the text they are.
        value += `\\${e}`;
        exact = false;
        continue;
      }
      if ((reading === NUL_ENDS_A_WORD || reading === AS_ZSH) && e === 'x') {
        const [taken, sign, hex] = ZSH_HEX.exec(command.slice(j + 1, j + 3));
        code = (hex ? parseInt(hex, 16) : 0) * (sign === '-' ? -1 : 1) & 0xff;
        j += taken.length;
      } else if (digits) { code = parseInt(digits[0], base); j += digits[0].length; }
      if (e !== 'x') exact = false;
      // zsh reads no `\u` or `\U` behind a `\C` or `\M`: its character stands, and the next one is read behind them.
      if (reading === AS_ZSH && e !== 'x') { value += String.fromCodePoint(code <= 0x10ffff ? code : 0xfffd); continue; }
    } else if (reading === AS_BASH && e === 'c') {
      exact = false;
      if (j + 1 >= end) { value += '\\'; continue; } // nothing to take: the backslash stays, alone
      const taken = command.codePointAt(++j);
      if (taken > 0xffff) j++;
      const lead = taken < 0x80 ? taken : taken < 0x800 ? 0xc0 | taken >> 6 : taken < 0x10000 ? 0xe0 | taken >> 12 : 0xf0 | taken >> 18;
      if (!(lead & 0x1f)) return { value, end, exact: false }; // its NUL ends the string, as `\0` does
      // bash's own reader puts an `\x01` before an `\x01` or an `\x7f`, and `\c` takes that one.
      value += taken === 0x01 || taken === 0x7f ? `\x01${command[j]}` : String.fromCharCode(lead & 0x1f);
      if (taken > 0x7f) value += NO_ASCII;
      continue;
    } else if (reading === AS_ZSH && (e === 'C' || e === 'M')) {
      awaited |= e === 'C' ? 1 : 2;
      if (command[j + 1] === '-') j++;
      exact = false;
      continue;
    } else {
      // `\cX` is zsh's `cX`, an unknown `\q` zsh's `q`: the backslash goes, the character is read on. bash 3.2 keeps
      // the backslash of the unknown one (AS_WRITTEN, AS_BASH).
      if (kept && e !== 'c') value += '\\';
      add(e);
      exact = false;
      continue;
    }
    if (code === 0) {
      exact = false;
      if (reading === NUL_ENDS_A_WORD) { dropping = true; escaped = false; continue; }
      // A NUL ends bash's string: the rest of the span, to its closing quote, is dropped. zsh's stays (AS_ZSH).
      if (reading !== AS_ZSH) return { value, end, exact: false };
    }
    if (code > 0x7f) exact = false;
    add(String.fromCodePoint(code <= 0x10ffff ? code : 0xfffd));
  }
  return { value, end, exact: closed && exact };
}

/** What a double-quoted heredoc delimiter holds when the guard does not read it: a backquote, a `$(`, `${` or `$[`, or a backslash the shells take off — one before `$`, a backquote, `"`, `\` or a newline, the string's last character included. */
const DELIMITER_UNREAD = /`|\$[({[]|\\(?:[$`"\\\n]|$)/;

/**
 * The delimiter word of a `<<` or `<<-` whose operator ends just before `from`,
 * AS BASH 3.2 AND ZSH BOTH READ IT: `{ raw, word, quoted, end }` — the word as
 * written, the word with its quoting off, whether any was there (a quoted
 * delimiter makes the body literal), and the index just past it; `{ unknown:
 * true }` when the guard cannot read it as both shells do; null when no word
 * follows on the line.
 *
 * The word ends where the shell ends a word: a space, a tab, a newline or one
 * of `;&|<>()`. A `\r`, a form feed or a vertical tab is part of it, as both
 * shells keep it: `<<EOF` on a CRLF line is the word `EOF\r`. A backslash-newline
 * is a continuation (both go, the word goes on) — before the word too (1.17.0):
 * `<<\` + newline + ` EOF` is `<< EOF`, the word `EOF` unquoted, and the lines
 * under its `EOF` line run (both shells, 2026-12-16); any other backslash quotes the
 * character after it. `'…'` is taken as it stands, `"…"` too unless it holds an
 * expansion or a backslash the shells take off, and `$'…'` decoded (ansiC) —
 * what a `$` opens is read past the continuations behind it.
 * Inside `"…"` a backslash before anything but `$`, a backquote, `"`, `\` or a
 * newline stays, with its character (1.16.0): `<<"\EOF"` ends at the line
 * `\EOF` in both shells.
 *
 * UNKNOWN — the lines after it are read as commands, and no heredoc body is
 * skipped after it (tokenize): a word holding `$(`, `${`, `$[` or a backquote,
 * which the shells take literally where the guard cannot follow them; `$"…"`,
 * which zsh ends at `$EOF` where bash ends it at `EOF`; `$$`; a `$'…'` the two
 * shells read differently (ansiC's `exact`: `\u`, `\U`, `\cX`, an unknown or
 * malformed escape, a NUL, a byte past 0x7f); a `"…"` holding an expansion or
 * a backslash before `$`, a backquote, `"`, `\` or a newline (DELIMITER_UNREAD);
 * a quote that never closes.
 */
function heredocDelimiter(command, from) {
  let i = from;
  // Blanks and line continuations before the word are neither its start nor its quoting (1.17.0).
  for (;;) {
    const past = pastContinuations(command, i);
    if (past === i && command[i] !== ' ' && command[i] !== '\t') break;
    i = past === i ? i + 1 : past;
  }
  const start = i;
  let word = '';
  let quoted = false;
  const unknown = { unknown: true };
  while (i < command.length) {
    const c = command[i];
    const next = command[i + 1];
    if (c === '\\' && next === '\n') { i += 2; continue; }
    if (c === '\\' && i + 1 < command.length) { quoted = true; word += next; i += 2; continue; }
    // What a `$` opens stands right behind it or past the line continuations between (1.17.0, pastContinuations):
    // `<<$\` + newline + `'EOF'` is `<<$'EOF'` in both shells, and `<<$\` + newline + `"EOF"` is `<<$"EOF"`, which
    // bash 3.2 ends at `EOF` and zsh at `$EOF` (run 2026-12-16).
    const behind = c === '$' ? pastContinuations(command, i + 1) : i + 1;
    const opens = command[behind];
    if (c === '`' || (c === '$' && '({["$'.includes(opens ?? ' '))) return unknown;
    if (c === '$' && opens === "'") {
      const a = ansiC(command, behind + 1);
      if (!a.exact) return unknown;
      word += a.value;
      quoted = true;
      i = a.end + 1;
      continue;
    }
    if (c === "'" || c === '"') {
      const end = command.indexOf(c, i + 1);
      const inner = end < 0 ? '' : command.slice(i + 1, end);
      if (end < 0 || (c === '"' && DELIMITER_UNREAD.test(inner))) return unknown;
      word += inner;
      quoted = true;
      i = end + 1;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\n' || ';&|<>()'.includes(c)) break;
    word += c;
    i++;
  }
  return i > start ? { raw: command.slice(start, i), word, quoted, end: i } : null;
}

/**
 * HEREDOC BODIES ARE TEXT. From `pos` — just past the newline that ends the
 * operator's line — each pending heredoc, in order, takes the lines up to the
 * one that IS its word (after leading tabs for `<<-`): `EOF text` or `  EOF` is
 * body, and a body that never terminates runs to the end. An unquoted body still
 * expands `$(…)` and backquotes, so what those run is handed back in `spans`.
 * UNLESS IT MAY RUN (1.9.0): when the operator's line hands it to anything but
 * a NON_EXEC program (`shell`, lineFeeds), stands in a substitution whose
 * output runs (tokenize's `fed`), or stands inside a group still open at its
 * end (1.10.1, tokenize), the body is a script — `bash <<'EOF'` + `git
 * commit` commits, quoted delimiter or not — and is handed back whole, to be
 * read as a command of its own: under a quoted delimiter as written, under an
 * unquoted one as the shell it feeds receives it (expandedBody, 1.16.0), and
 * what the outer shell expands in that one is handed back besides (1.17.0): a
 * `#` or a `$$(` of the script hides none of it. With no `spans`
 * (substitutionEnd) a body is only stepped over. A heredoc that carries `lines`
 * (tokenize's `inputs`, 1.17.0) gets each of its body's lines, as read here.
 * `scripts`, where the line hands the bodies to an interpreter alone, gets the
 * index of each body's span — not of what the outer shell expands in it.
 *
 * @returns {number} the index just past the last terminator line
 */
function skipHeredocBodies(command, pos, heredocs, spans, shell = false, scripts = null) {
  for (const { word, quoted, stripTabs, lines } of heredocs) {
    let body = '';
    while (pos < command.length) {
      // In an unquoted body, a line ending in an odd run of backslashes goes on
      // into the next one, the backslash and newline dropped: `EO\` + `F` is `EOF`.
      // The run is counted within each physical line: what is kept of the line
      // before is an even run, pairs that are already complete. The pieces are
      // joined once: a slice per piece made a long continued body quadratic.
      const pieces = [];
      for (;;) {
        const newline = command.indexOf('\n', pos);
        const lineEnd = newline < 0 ? command.length : newline;
        let run = 0;
        while (lineEnd - run > pos && command[lineEnd - run - 1] === '\\') run++;
        const continues = !quoted && newline >= 0 && run % 2 === 1;
        pieces.push(command.slice(pos, continues ? lineEnd - 1 : lineEnd));
        pos = Math.min(lineEnd + 1, command.length);
        if (!continues) break;
      }
      const line = pieces.length === 1 ? pieces[0] : pieces.join('');
      // The line is compared RAW, as both shells compare it: a `\r` is part of
      // the word (heredocDelimiter) and of the line, so `EOF\r` ends a body opened
      // on a CRLF line and is body under an LF one — closing earlier than the
      // shell is no safer than closing later, since a `<<` read in the shell's
      // body would open one the shell never does.
      if ((stripTabs ? line.replace(/^\t+/, '') : line) === word) break;
      if (lines) lines.push(line);
      if (!quoted || shell) body += `${line}\n`;
    }
    if (shell && scripts && (quoted || !shellExpands(body, true))) scripts.add(spans.length);
    if (shell && spans) spans.push(quoted ? body : expandedBody(body));
    if (quoted || !spans) continue;
    // What the outer shell runs in an unquoted body, whatever reads the body afterwards (1.17.0 for a script's):
    // `sh <<EOF` + `# $(git commit)` commits in both shells, the `#` a comment to that `sh` alone (run 2026-12-16).
    for (let k = 0; k < body.length; k++) {
      if (body[k] === '\\') { k++; continue; } // `\$(` and `` \` `` are literal in a body
      // `$$` is the process id (1.17.0): the `(` behind it opens nothing, and what follows is still the body's text,
      // where a `#` starts no comment and a `$(…)` is live — `$$( # $(x)` runs x in both shells (2026-12-16).
      if (body[k] === '$' && body[k + 1] === '$') { k++; continue; }
      if (!((body[k] === '$' && body[k + 1] === '(') || body[k] === '`')) continue;
      const end = substitutionEnd(body, k);
      const inside = body.slice(k + (body[k] === '`' ? 1 : 2), end);
      spans.push(body[k] === '`' ? backquoted(inside) : inside);
      k = end;
    }
  }
  return pos;
}

/**
 * WHERE THE SHELL READS NO REDIRECTION. The index of the last character of the
 * region opened at `start`, or -1 when it is not one: `((` — arithmetic, only
 * when its matching close is `))`, else nested subshells (`((git commit); x)`);
 * `{` — a `${…}`, to its matching `}`; `[` — bash's subscript of a word at
 * command position (`a[1<<2]=x`), and `$[` — the old arithmetic `$[ 1 << 2 ]`,
 * each to its matching `]`, blanks, separators and newlines included, as bash
 * reads them. A region that never closes is not one, so the rest of the
 * command is read as before. Quotes, backslashes and substitutions are skipped,
 * so a `)`, `}` or `]` inside them closes nothing — an ANSI-C `$'…'` to its own
 * closing quote (1.17.0, ansiC), where `\'` closes nothing.
 *
 * DO BOTH SHELLS END IT THERE? `scan.alike` is set to false where bash 3.2 or
 * zsh may end the region elsewhere (probes of 2026-12-13), and the caller reads
 * the rest of the command as unread (tokenize, WHERE A TEXT'S END IS NOT KNOWN):
 *   - a string or a substitution inside it that says so itself (substitutionEnd);
 *   - in a `${…}`, a `{` no `$` opens — bash ends `${x:-{}` at that `}`, and
 *     runs what the guard reads on as the word — or a parenthesis;
 *   - in `((…))`, a quote or a backslash: zsh runs `((echo RAN ")"))` as a
 *     command; in a subscript or `$[…]`, a backslash;
 *   - in any of them, a `${` or `$[` of its own that is not plain
 *     (plainExpansionEnd; inside a `${…}` a nested `${` is counted, as both
 *     shells count it).
 * A `<<`, a `#` or a quote is none of these where it stands: `a[1<<2]=x` and
 * `${x:-"}"}` end alike in both.
 *
 * ONE BUDGET PER COMMAND. Every call made for one tokenize shares `budget`, the
 * characters left to examine: `a[a[a[…` unclosed would otherwise scan to the end
 * from every opener — quadratic, 120 KB took 73.5 s against the hook's 150 s
 * timeout. A closed region scans only to its close, so a real command never
 * spends it; one that does is refused whole (`exhausted`, TOO_DEEP), because
 * any reading past that point would be a second parser to prove against bash.
 */
const OPAQUE_SCAN_BUDGET = 1 << 20;

function opaqueEnd(command, start, kind, budget, scan = {}) {
  const [open, close] = kind === '{' ? '{}' : kind === '((' ? '()' : '[]';
  let depth = 0;
  for (let j = start; j < command.length; j++) {
    if (--budget.left < 0) return -1;
    const c = command[j];
    // What a `$` opens stands right behind it, or past the line continuations the shells take out first (pastContinuations).
    const behind = c === '$' ? pastContinuations(command, j + 1) : j + 1;
    const next = command[behind];
    if (c === '\\') {
      if (kind !== '{') scan.alike = false;
      j++;
      continue;
    }
    if (c === '$' && next === "'") {
      // An ANSI-C span, to its own closing quote (1.17.0, ansiC): `\'` closes nothing in it and `\x7d` is no `}` —
      // `${x:-$'a\'} # '}; x # '}` ends at the `}` before the `;` and runs x in both shells (2026-12-16).
      if (kind === '((') scan.alike = false;
      const end = ansiC(command, behind + 1).end;
      budget.left -= end - j;
      j = end;
      continue;
    }
    if (c === "'" || c === '"' || c === '`' || (c === '$' && next === '(')) {
      // A quoted span or a substitution, to its own end (1.16.0): `\"` closes no string, and a `"` inside a `$(…)`
      // that a string holds is the substitution's. One that never closes takes the scan past the command's end.
      if (kind === '((' && c !== '$') scan.alike = false;
      const end = c === "'" ? command.indexOf("'", j + 1) : substitutionEnd(command, j, scan);
      const stop = end < 0 ? command.length : end;
      budget.left -= stop - j;
      j = stop;
      continue;
    }
    if (c === '$' && (next === '[' || (next === '{' && kind !== '{'))) {
      const end = plainExpansionEnd(command, behind);
      if (end < 0) scan.alike = false;
      else { budget.left -= end - j; j = end; }
      continue;
    }
    if (c === open) {
      if (kind === '{' && depth > 0 && command[j - 1] !== '$') scan.alike = false;
      depth++;
    } else if (c === close) {
      depth--;
      if (kind === '((' && depth === 1) return command[j + 1] === ')' ? j + 1 : -1;
      if (depth === 0) return j;
    } else if (kind === '{' && (c === '(' || c === ')')) scan.alike = false;
  }
  return -1;
}

/**
 * THE HEREDOC RULE FAILS CLOSED (1.9.0). A heredoc body is data only when it is handed to a program that runs
 * nothing it reads — NON_EXEC, by name or path, past the wrappers (programWord) — and is re-read as a command
 * everywhere else: a shell under any name (`rbash`, `pwsh`, `toybox sh`), an interpreter (`python3`, `perl`, `node`),
 * or a program that hands it to one (`ssh host`, `su -c`, `docker run -i`). Until 1.9.0 it was the other way round,
 * a list of shells.
 *
 * `awk` and `sed` are out of the set (1.10.1): each runs what it reads — `awk -f -` and `sed -f /dev/stdin` take the
 * body as their program, and `awk 'BEGIN{system("sh")}' <<'EOF'` hands it to a shell through the stdin it inherits,
 * with no `-f` on the line, so no flag separates the forms. `tar` and `cpio` are out too (1.16.0): bsdtar hands the
 * body to whatever `--use-compress-program` names, and a list of such options per flavour is not kept here. `rg`, `ls`
 * and `cd` are in (1.19.0), `rg` without the two options that name a program of its own (runsNothing).
 *
 * A QUOTED WORD IS READ BY THE SAME RULE (1.19.0; tokenize's endLine): `grep -rn "git commit" docs` and `echo "do not git
 * push"` hand their words to programs that run nothing, so those words are text. Until 1.19.0 every quoted word was
 * read as a command, wherever it stood.
 *
 * A name is compared as written, never folded: `CAT` is cat on a case-insensitive volume and anything on Linux, and
 * outside the set it fails closed.
 */
const NON_EXEC = new Set([
  'cat', 'tee', 'head', 'tail', 'less', 'more', 'wc', 'grep', 'egrep', 'fgrep', 'sort', 'uniq', 'cut', 'tr',
  'base64', 'xxd', 'od', 'hexdump', 'md5', 'md5sum', 'shasum', 'sha256sum', 'diff', 'cmp', 'jq', 'yq', 'column', 'fold',
  'paste', 'tac', 'rev', 'nl', 'expand', 'fmt', 'pr', 'gzip', 'bzip2', 'xz', 'zstd', 'echo', 'printf',
  'true', ':', 'rg', 'ls', 'cd',
]);
/** ripgrep's options that name a program it runs: the preprocessor each file goes through, and the one that prints the host's name. */
const RG_RUNS = /^--(?:pre|hostname-bin)(?:=|$)/;
/**
 * The interpreters whose text is no shell's (1.19.0): what one is handed is read for a git write it spells, and a git word
 * whose subcommand the guard cannot read is none — `` `${a} git ${b}` `` is a template of JavaScript's (forbidden's `script`).
 */
const INTERPRETERS = new Set(['node', 'deno', 'bun', 'python', 'python3', 'ruby', 'perl']);

/**
 * The program a word names, for NON_EXEC: its quotes, a subshell's parentheses and its path off. The parentheses
 * are counted from the ends, as closed counts them (1.16.0): a regexp over a long run of `)` that does not end the
 * word was quadratic, 6.7 s for 100 000 of them.
 */
const programName = (text) => {
  const word = unquote(text);
  let start = 0;
  let end = word.length;
  while (start < end && word[start] === '(') start++;
  while (end > start && word[end - 1] === ')') end--;
  const name = word.slice(start, end);
  return name.slice(name.lastIndexOf('/') + 1);
};

/** Does the program `name`, the word at `at`, run nothing it is handed: one of NON_EXEC, and no `rg` told to run a program? */
function runsNothing(name, tokens, at) {
  if (!NON_EXEC.has(name)) return false;
  if (name === 'rg') for (let k = at + 1; k < tokens.length && !tokens[k].separator; k++) if (RG_RUNS.test(unquote(tokens[k].text, true))) return false;
  return true;
}

/** An assignment that may hold a command: a quote, an escape, a substitution or an array behind its `=` (`x='git commit'`, `x=$(echo …)`; not `LC_ALL=C`). */
function keepsText(word) {
  const eq = word.indexOf('=');
  return eq >= 0 && /['"\\`(]/.test(word.slice(eq));
}

/**
 * A word that lets a later line run what this one prints (1.19.0): a function's header (`f()` + newline + `{ echo '…'; }` +
 * newline + `f | sh`), or a builtin that redirects, renames or watches what follows (`exec > >(sh)`, `alias echo=eval`,
 * `hash -p /bin/sh cat`, `trap 'eval "$_"' DEBUG`), the shells' tables of names among them (`functions[echo]=…`,
 * `commands+=(cat /bin/sh)`). Looked for wherever it stands, its quotes and escapes off (`\exec`, `'alias'`): behind
 * one, every quoted word of the command is read, as it always was.
 */
const REACHES_LATER_LINES = /^\(*(?:(?:function|exec|alias|coproc|hash|trap|eval)$|(?:functions|[gs]?aliases|commands|BASH_CMDS|BASH_ALIASES)(?:\[|\+?=\())/;
/** …and `$_`, the last word of the line before, wherever the command uses it: `echo "git commit"` + newline + `$_`, or with zsh's flags, `${=_}`, `$=_`, `${(z)_}`. */
const USES_LAST_WORD = /\$(?:\{(?:\([^()]*\))?)?[=~^]*_(?!\w)/;
/** …a header's `()`, glued or spaced, on the word it ends: no `$()`, `<()` or `>()`, which stand for a substitution. */
const isHeader = (word) => word.endsWith('()') && !'$<>'.includes(word.at(-3) ?? ' ');

/**
 * How a text is read when a shell runs what it prints (tokenize, forbidden). `subs`: its substitutions' output is
 * run — a quoted word of a line that feeds a shell, `eval "$(…)"` — so they are read FEEDS_ALL; `bodies`: it is such a
 * substitution, so the heredoc bodies of its commands are commands too — `eval "$(cat <<'EOF' … EOF)"` runs the
 * body, and `x=$(cat <<'EOF' … EOF); eval "$x"` on one line does. A quoted word's own heredocs stay text: `bash -c
 * 'cat <<EOF …'` prints its body.
 */
const NOT_FED = Object.freeze({ subs: false, bodies: false });
const FEEDS_SUBS = Object.freeze({ subs: true, bodies: false });
const FEEDS_ALL = Object.freeze({ subs: true, bodies: true });
/**
 * …and what a line whose programs are all NON_EXEC holds, where a shell may still run it (`words`, 1.19.0): the line hands
 * its output on (`> >(sh)`, `> $OUT`) or keeps the word in a variable (lineFeeds), or the text is a script whose own output
 * is not followed (a heredoc body, what an unquoted body expands, an `env -S` line). QUOTED_WORD is a quoted word there,
 * re-read in case it is a script: nothing in it runs but its substitutions, whose output that program consumes (`echo
 * "$(cat <<'EOF' … EOF)"` prints the body), so its lines feed nothing (`word`, lineFeeds is not asked). WORDS_READ is any
 * other text there. Every quoted word inside either is read too.
 */
const QUOTED_WORD = Object.freeze({ subs: false, bodies: false, word: true, words: true });
const WORDS_READ = Object.freeze({ subs: false, bodies: false, words: true });
/** …and a quoted word of any other such line: text, and never read (1.19.0). What its substitutions run is a span of its own. */
const TEXT = Object.freeze({ text: true });

/**
 * A word whose program is not known until the shell expands it: an expansion or a substitution, a brace group
 * with a comma or `..`, a glob (`?`, `*`, a closed `[…]`, outside quotes) or a backslash escape (`b\\ash` is
 * `bash`). An unclosed `[` is no glob: the test builtin's `[`, and `a.b[` in `a.b[<<EOF]`.
 */
const mayBeAnyProgram = (text) => SUBSTITUTED.test(text) || text.includes('\\') || globbed(text, true) || braceScan(text) !== null;

/**
 * How the line whose words start at `from` (the newline that ends it the last token, or the command's end) treats
 * what it is handed: `{ bodies, subs }` — are its heredoc bodies commands, and is what its substitutions print run?
 *   - Both, when a command of the line runs a program outside NON_EXEC (past its wrappers; a command of assignments
 *     alone runs none), or a newline ends the line right after `|` or `&&`/`||`, whose next command comes after the
 *     body: `bash <<'EOF'`, `python3 <<'EOF'`, `ssh host <<'EOF'`, `cat <<'EOF' |` + `sh`.
 *     A program word the shell must expand to name it (mayBeAnyProgram: `$SHELL`, `ba{sh,x}`, `b\\ash`) is outside
 *     the set: `sudo -u x $SHELL <<'EOF'`, `env $SH <<'EOF'`.
 *   - The bodies alone, when every program is NON_EXEC but a redirection target (`targets`, the heredoc's own word
 *     not among them) may name any program, or the line holds a process substitution (`procSub`), which may hand
 *     the body on: `cat <<'EOF' > $OUT` (an over-refusal, accepted), `tee >(sh) <<'EOF'`. An argument is not read
 *     so (`echo $HOME <<'EOF'` passes), and a substitution of such a line is not run: `echo "$(cat <<'EOF' … EOF)"`
 *     prints its body.
 *   - Neither otherwise: `cat > f <<'EOF'`, `grep x <<'EOF'`, `sort <<'EOF'`.
 * `kept` (1.19.0) holds the index of each word that the line may keep for a later one to run: an assignment ahead of a
 * program or alone (keepsText: `x='git commit'` + newline + `$x`, `LESSOPEN='|…' less f`), and the words of `printf -v`.
 * `interpreted` (1.19.0) goes with both where they are answered for INTERPRETERS alone: every other program is NON_EXEC, and
 * the output is handed to nothing that may run it. Such a line's kept words are no interpreter's (`c="git $x"; node -v`).
 * A line inside a group still open at its end is fed whatever this answers (tokenize, A GROUP STILL OPEN).
 */
function lineFeeds(tokens, from, targets, procSub) {
  const [before, last] = tokens.slice(-2);
  if (last && last.text === '\n' && tokens.length - 2 >= from && before.separator && (before.text === '|' || before.text === '&')) return { bodies: true, subs: true };
  let interpreted = false;
  const kept = new Set();
  for (let k = from; k < tokens.length; k++) {
    const first = k;
    const at = programWord(tokens, k);
    for (; k < at; k++) if (keepsText(tokens[k].text)) kept.add(k);
    let printsTo = false; // `printf -v`: its words go into a variable
    if (k < tokens.length && !tokens[k].separator) {
      const name = programName(tokens[k].text);
      if (INTERPRETERS.has(name)) {
        interpreted = true;
        for (let own = first; own < at; own++) kept.delete(own); // set for the interpreter alone, gone when it ends
      } else if (!runsNothing(name, tokens, k)) return { bodies: true, subs: true };
      else if (name === 'printf' && k + 1 < tokens.length) printsTo = unquote(tokens[k + 1].text, true).startsWith('-v');
    }
    for (; k < tokens.length && !tokens[k].separator; k++) if (printsTo) kept.add(k);
  }
  // A program word the shell must expand to name never spells a NON_EXEC name, so the loop above has fed it already.
  const handsOn = procSub || targets.some(mayBeAnyProgram);
  return interpreted ? { bodies: true, subs: true, interpreted: !handsOn, kept } : { bodies: handsOn, subs: false, kept };
}

/** Words after which bash is still at command position: the reserved words that open a command, `(` and `!` included. */
const LEADS_A_COMMAND = new Set(['!', '{', '(', 'if', 'then', 'elif', 'else', 'do', 'while', 'until', 'time']);
/** An assignment word, `name=…`, `name+=…` or `name[…]=…`: the command position goes on after it. */
const ASSIGNMENT_WORD = /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/;

/** A group nothing closes: from where the guard cannot place a close as both shells do, or cannot tell where a text ends, every later line stands in one. */
const UNREAD_GROUP = '?';
/**
 * The separator token tokenize puts before a word that stands right behind a subshell's closing `)` (fix round 2 of
 * the release fix): the command ended there, for every reader of the token list (tokenize, A WORD BEHIND THAT `)`).
 */
const CLOSED = Object.freeze({ text: ';', quoted: false, separator: true });
/**
 * THE GROUPS A LINE MAY STAND IN (1.10.1; tokenize, A GROUP STILL OPEN). The reserved words that open a compound
 * command, each with the kind of group it opens, and the words that close one: `if` … `fi`, `case` … `esac`, a loop
 * … `done`, a brace group … `}`. `repeat` and `foreach` are zsh's alone and bash's ordinary words; they are counted
 * because zsh would run them, and `foreach` … `end` as a group nothing closes. `(` and `{` open the two kinds that
 * have no word.
 */
const GROUP_OPENERS = new Map([
  ['if', 'if'], ['case', 'case'], ['for', 'loop'], ['while', 'loop'], ['until', 'loop'], ['select', 'loop'], ['repeat', 'loop'],
  ['foreach', UNREAD_GROUP],
]);
const GROUP_CLOSERS = new Map([['fi', 'if'], ['esac', 'case'], ['done', 'loop'], ['}', '{']]);
/** The longest word of the two maps and of `[[` / `]]`: a longer piece of a word is none of them. */
const LONGEST_RESERVED = 7;

/**
 * The whole command as WORDS and SEPARATORS, in one left-to-right pass. A quoted
 * span is opaque — the whitespace, the `;` and the `>` inside it belong to the
 * value, and a word that OPENS with a quote is a value rather than a flag, so
 * `--exec 'echo --abort now'` is a rebase that runs a command and not a rebase
 * that aborts. Every word that holds a quote is handed back too, as the shell
 * passes it on — quotes off and its pieces JOINED, so `'git tag '"v1"` is the
 * one word `git tag v1` — because `sh -c 'git commit'` runs that word, and
 * forbidden reads it again as a command.
 *
 * AN ESCAPE IS THE SHELL'S (1.8.0 release fix). Outside quotes a backslash
 * makes the next character part of the word, whatever it is: `\<<EOF` opens no
 * heredoc, `\>` no redirection, `\;` separates nothing, `\#` starts no comment
 * and `\'` opens no quote — both stay in the word as written. A backslash-newline
 * is a continuation: both go. Inside `"…"` a backslash escapes the next character
 * (`"\""` is one quote), and so it does inside an ANSI-C `$'…'` (`$'it\'s'` is
 * one word); `$"…"` is a double quote. `$$` is one parameter, so the `$` after
 * it opens nothing.
 *
 * A WORD THAT HELD AN ESCAPE IS HANDED BACK TOO (1.16.0), as the shell passes
 * it on: every escape outside quotes off, its character kept (unquote's
 * `escapes`), because `sh -c git\ commit\ -m\ x` runs the line `git commit -m
 * x` as `sh -c 'git commit -m x'` does. It is read wherever a word that held a
 * quote is, with the same quote removal: `echo git\ commit | sh` runs what
 * `echo 'git commit' | sh` runs, and both are refused alike. A backslash that
 * ends the text is no escape: both shells drop it, and `git commit\` commits.
 *
 * EVAL JOINS ITS WORDS (1.16.0). A command whose program, past the words that
 * lead one and the wrappers (programWord), is `eval` hands back its words as
 * ONE command line, in place of each word's own span: each with its quotes and
 * escapes off, joined by one space, as `eval` joins them. `eval g\it commit`
 * runs `git commit`, and ``eval \`git commit\` `` the backquoted span its
 * joined words hold. That line is read as a quoted word is, one level down, and
 * is never longer than the words it joins. A command starts wherever either
 * shell may read a reserved word (`reserved`; the places are listed under AN
 * OPENER IS COUNTED, below): after a separator and a word that leads one, after
 * a function's header or a `case` pattern (`f() { eval …; }`, `x) eval …;;`),
 * and — as zsh reads them, 1.16.0 — after the count of `repeat N` and after a
 * `{` that is a word of its own, wherever it stands (`repeat 1 eval …`, `{ :; }
 * always { eval …; }`, `function f g { eval …; }`); a start counted where bash
 * reads none (`echo { eval …`) is an over-refusal. Its program is found past
 * the words that lead a command, the assignments and the wrappers, zsh's
 * precommand words among them (programWord, pastWrappers: `x=1 noglob eval …`,
 * `command -- eval …`, `(builtin eval …)`).
 *
 * A COMMAND SUBSTITUTION IS A COMMAND OF ITS OWN. An unquoted `$(…)` or
 * backquoted one is part of ONE word of the command around it — in the word it
 * stands as its bare delimiters, `$()` — and what it runs is handed back to be
 * read as a command. So `git checkout $(git tag -l v1) -b new` is a checkout
 * whose start point comes from a listing, and `-b new` is the checkout's; `git
 * -C $(git rev-parse --show-toplevel) commit` commits. What a substitution
 * PRINTS is not known here and is not guessed at: it is one word, no flag —
 * which is why a word holding one where `git` or its subcommand goes is refused
 * unread (subcommandAt). A
 * process substitution, `<(…)` or `>(…)`, is read exactly the same way — `diff
 * <(git tag -l) <(git branch -l)` is a diff of two listings — and so is one in
 * a redirection's target: `echo x > >(git commit -m y)` commits.
 * INSIDE `"…"` IT IS ITS OWN TEXT TOO (1.16.0): a `$(…)` or a backquoted span a
 * string holds ends where its own rules end it (substitutionEnd) — a `"` inside
 * it neither closes the string nor is closed by it, so `"$(echo "a b")"` is one
 * word — stands in the word as its bare delimiters and is handed back as the
 * command it runs. Until 1.16.0 the string ended at the first `"`, and `echo
 * "$(awk -f - <<'EOF'` + `BEGIN{system("git commit")}` + `EOF` + `)"` was read
 * as words that named no git.
 *
 * A REDIRECTION IS THE SHELL'S. An unquoted `<`, `>`, `>>`, `>|`, `<>`, `&>`,
 * `&>>`, `>&`, `<&`, `<<`, `<<-` or `<<<` ends the word before it, takes a
 * leading fd number with it (`2>`, `2>&1`), and makes the next word — attached
 * (`>--abort`) or after a space — its TARGET. git sees neither, so a target is
 * no word at all: `git tag t > --list` creates `t`, and `git tag > tags.txt`
 * lists. A substitution or a quoted word inside a target is still handed back
 * (`> $(git tag v1)`, `< <(git commit)`, and a `(` right behind the operator,
 * `>>(git push)`): the word goes, what it runs does not.
 *
 * A COMMENT IS NO WORD: from a `#` that starts a word, outside quotes and
 * heredoc bodies, to the end of THAT LINE — `echo hi # a note` says nothing about
 * the `git tag v1` on the line below it, `git tag v1 # --list` creates a tag, and
 * the `git commit` inside `echo x # git commit` is text. Until 1.8.0 a pre-pass
 * stripped comments without knowing heredocs, and took a `<<'#'` terminator line.
 * BLANKS ARE SPACE AND TAB (1.16.0): a word ends at one, at a newline or at an
 * operator character, and nowhere else — a no-break space, a `\r`, a form feed,
 * a vertical tab, U+2028 and every other character `\s` matches are characters
 * of the word to bash 3.2 and zsh, so `echo x<NBSP>#y; git commit` is one word
 * `x<NBSP>#y` and a commit. A comment runs to the newline, a `\r` in it included.
 * A word starts after a bare `(` or `)` too, which the shell reads as operators,
 * and after an arithmetic `((…))`: `(echo a)#c <<X` is a comment, no heredoc.
 * Not after the `)` of an array assignment, `a=(1 2)#x`, `a+=(1)#x`, and a
 * subscripted one, `a[1]=(1)#x`, `a[1]+=(1)#x` (1.16.0) — in any word, as
 * bash 3.2 reads one behind `declare`, `local`, `export`, `readonly`, `typeset`
 * or `eval` (`declare a[1]=(x)#x`; ANY SUBSCRIPTED WORD): bash reads `#x` as
 * part of the word and runs what follows, zsh reads a comment — the rest is
 * read as commands, and no heredoc body is skipped from there.
 *
 * A HEREDOC BODY IS SKIPPED ONLY WHERE BOTH SHELLS AGREE (bash 3.2 and zsh) on
 * where it starts and ends. `<<` is an operator outside quotes, escapes,
 * comments, `((…))`, `$[…]`, `${…}` and a subscript bash reads: `name[…]` in a
 * word at COMMAND POSITION — the first word of a command, or one after an
 * assignment or a keyword (`!`, `{`, `(`, `if`, `then`, `elif`, `else`, `do`,
 * `while`, `until`, `time`) — and nowhere else (`echo a[<<EOF]` is a heredoc
 * whose word is `EOF]`; after a redirection bash reads no subscript either). A
 * `<` or `<<` split by a line continuation is the operator it is joined into.
 * WHERE THE GUARD CANNOT KNOW, IT SKIPS NOTHING: from a delimiter it cannot read
 * as both shells do (heredocDelimiter's unknown), no further body is skipped in
 * the command — every line is read as one, an over-refusal and never a hidden
 * line, because a body boundary read differently lets a later `<<X` hide the
 * lines the shell runs.
 *
 * A GROUP STILL OPEN (1.10.1). A heredoc whose line stands inside a group that
 * is open at that line's end has its body read as a command, and what the
 * line's substitutions print is taken as run: what the group's output feeds —
 * `) | sh`, `} | sh`, `fi | sh`, or `f | sh` three lines after `f() {` — is
 * written after the body, where lineFeeds has answered, and the guard does not
 * look ahead for it. The groups (`groups`, innermost last): `(` … `)`, `{` …
 * `}`, `if` … `fi`, a loop (`for`, `while`, `until`, `select`) … `done`, `case`
 * … `esac`; a function's body is the group that follows its `()`. The word is
 * read per PIECE — a word, or the part of one between two counted parentheses
 * (`(if`, `fi)`, `a)case`).
 *   - NOT groups: `((…))`, `$(…)`, backquotes, `<(…)`, `${…}` and a subscript
 *     (never counted: read elsewhere), an array assignment's parentheses
 *     (arrayDepth; the words inside one are no reserved words), a `)` that
 *     closes a `case` pattern (the innermost group is that `case`), a `{…}`
 *     that is no word of its own, anything quoted or escaped. A
 *     backslash-newline inside a reserved word joins it, as both shells do.
 *   - AN OPENER IS COUNTED WHERE EITHER SHELL MAY READ ONE (`reserved`): after
 *     a separator, a counted parenthesis (a subshell's `(`, a pattern's or a
 *     function header's `)`), a reserved word that leads a command
 *     (LEADS_A_COMMAND; not an assignment, after which neither shell reads
 *     one), an option (`time -p if`) or zsh's `coproc`, after the count of
 *     zsh's `repeat N` and a `{` that is a word of its own (1.16.0, EVAL JOINS
 *     ITS WORDS), and past any redirection (zsh reads `>f if`). At ONE point
 *     the shells are three: after the NAME behind `function` or `coproc` bash
 *     4 and later read a reserved word (parse.y, reserved_word_acceptable),
 *     where bash 3.2 and zsh reject the line — `function f while true` +
 *     newline + `do cat <<X` is a function whose body is the loop — so the
 *     word after that NAME is read as one too (`named`). zsh's own loops
 *     count: `repeat`, and `foreach` as UNREAD_GROUP. `{` is counted as a word
 *     wherever it stands (zsh's `always {`, `function f g {`); glued to a word
 *     where a reserved word may be it opens a group in zsh — and whatever the
 *     rest of the word opens, `{[[` — and is a command's name in bash, so it
 *     opens UNREAD_GROUP. A group counted that no shell opened is an over-refusal.
 *   - A CLOSER IS COUNTED ONLY WHERE BOTH SHELLS READ ONE: the whole word,
 *     unquoted, the first after a `;`, a newline or an `&` with nothing but
 *     spaces and tabs between (`boundary`: not after `|`, where a `case`
 *     pattern may stand, `a|esac)`; not past a redirection,
 *     where bash runs `>f fi` as a command named `fi` — the target's word is
 *     a word), ended by a blank, a separator, a
 *     redirection or a `)`, outside `[[ … ]]` (`cond`: both shells take a line
 *     of one as a word, `[[` + newline + `fi ]]`), and matching the innermost
 *     group. zsh also closes on a `}` in argument position, bash does not; a
 *     word followed by a no-break space is a closer to neither. A `)` closes
 *     the innermost `(` only.
 *   - WHERE THE GUARD CANNOT PLACE A CLOSE, NOTHING CLOSES: a closer that does
 *     not match stays unread, and a text whose end is not known (below) opens
 *     UNREAD_GROUP, which nothing closes. Every later heredoc is then in a
 *     group: an over-refusal, never a depth counted too low.
 * A quoted word of a NON_EXEC program (QUOTED_WORD) is text whatever group it
 * names: its heredocs stay bodies. Since 1.19.0 it is read at all only where a
 * shell may still run it (endLine), and is TEXT anywhere else.
 *
 * WHERE A TEXT'S END IS NOT KNOWN (1.16.0), THE LINE FEEDS A SHELL. The guard
 * does not know where a text ends when a shell may end a nested one elsewhere
 * (`scan.alike` of substitutionEnd and opaqueEnd, which list the cases), when
 * a quote or a substitution never closes, and after a heredoc delimiter it
 * cannot read (heredocDelimiter's unknown). Until 1.16.0 only a line inside an
 * open group was then read as fed. Now, group or none:
 *   - UNREAD_GROUP opens, so that line and every later one stand in a group:
 *     their heredoc bodies are commands and their quoted words and
 *     substitutions are read as run (endLine);
 *   - `unread` is where that text starts — the first one, in the command — and
 *     from there to the command's end nothing is taken for quoted text, for a
 *     body or for a comment: forbidden asks namedWrites which git writes the
 *     rest spells out, and refuses those.
 * The cost, accepted: a command whose nested quotes the guard cannot pair and
 * whose unread text spells a git write is refused, and the role splits the
 * command. One that spells none is not refused for it.
 *
 * A TARGET THAT IS A FILE is handed back too, in `targets`, for the curated
 * rule (bashWrites): its path with the quotes off, `raw` — the word as written,
 * where an unquoted glob shows (1.16.0) — its operator without the fd
 * number (`2>` is `>`), and `at`, the number of words before it — which is how
 * a `cd` word is known to come first. `>&` with a word that is not an fd number
 * or `-` sends both streams to that file, and is handed back as the `&>` it is;
 * an fd number or `-` with a subshell's closing `)` glued on (`(ls > a 2>&1)`)
 * duplicates a descriptor and is no target (FD_DUPLICATE). A WORD THAT ENDS A
 * SUBSHELL: every redirection's word that ends in `)`, a target or not (`(cd x
 * 2>&1)`, `(cd x </dev/null)`), is handed back in `closers` as `{ raw, at }`:
 * the subshell ends there all the same (simpleCommands, bashWrites). `zshTargets`: the index of each token that
 * is zsh's target and a word to bash — the word after a lone `!` behind `>`, `&>`, `>>` or `>&` (`git >>! y commit`
 * commits in zsh, which writes y) — for the git rule to read the command without it too (forbidden). `bashJoins`
 * (1.17.0): the index of each `&` token that is zsh's separator and no token to bash 3.2, which joins it into `&>`
 * over a line continuation — read without it too. `subs`: each
 * command or process substitution's text with `at`, the index of the token it stands in (or of the next one, for a
 * redirection's word): its literal words are candidates for an xargs its pipeline feeds (bashWrites). `inputs`
 * (1.17.0): each here-string's word, quotes off, and each heredoc's body lines, `{ lines, at }`, `at` as for a target:
 * on an xargs, the names it reads (bashWrites, spec T3.1).
 *
 * A LINE IS READ AS A PROGRAM IS HANDED IT, AND AS A SHELL READS IT ON (1.17.0). A word handed back as a line (a
 * quoted or escaped word, eval's joined words) whose ANSI-C span the shells decode apart is handed back once per
 * reading (otherLines): cut at its NUL, then as bash 3.2 keeps it and as zsh reads it on. `others` holds the index
 * of each span that is such another reading. So is the rest of the command from the first string in which a `$` is
 * joined to its `(` over a line continuation, as zsh, which joins nothing there, reads it (`unjoined`, its index):
 * that span and every span under it are read with `asZsh`, where such a `$` opens nothing — one reading more, however
 * many such strings the command holds. `piped` says that a pipe or a redirection stands in the command or in a text
 * around it, or what a shell may make one of (MAY_MAKE_A_PIPE): what an `echo` among eval's words writes may then
 * reach another shell (otherLines).
 *
 * WHAT CLOSES A SUBSHELL IS NO PART OF A WORD (1.17.0, fix round 1 of the release fix). A `)` that is an operator —
 * unquoted, unescaped, no glued group's (`a(x)`) and no substitution's (`$(…)`) — stays on the word it closes, and
 * each word says how many such characters end it (`shut`): `--hard$(true))` is `--hard$(true)` and one closer,
 * `x\)` none. A WORD THAT IS ONLY CLOSERS — a spaced `)` — is no word of its own (fix round 2 of the release fix):
 * its closers go on the word before it, where the command has one, so `( cp /dev/null .omelette/backlog.md )` reads
 * as `( cp /dev/null .omelette/backlog.md)` does, and empties the backlog (bash 3.2 and zsh 5.9, run 2026-12-17) where
 * a `)` read as an empty operand made it a copy into a directory with no name.
 *
 * A WORD BEHIND THAT `)` STARTS AFTER THE COMMAND ENDED (fix round 2 of the release fix), and the token list says so
 * once, for every reader: a separator token stands before it (CLOSED, text `;`) — the word with no separator between,
 * a redirection's target aside. Both shells read nothing there but a reserved word that closes a compound, or the
 * command a case pattern's `)` opens: `(echo a)echo b` is a syntax error in bash 3.2 and a parse error in zsh 5.9,
 * and `if true; then (git clean -fdx)fi`, `{ (git clean -fdX)}` and `{ ((cp other/backlog.md .omelette/)>/dev/null)}`
 * run the clean or the copy in both (run 2026-12-17), where a reader that took `fi` or `}` for an operand read a
 * pathspec or a destination that is none. A word at argument position that opens with `(` holds zsh's glob group
 * instead, whose `)` closes nothing (`git -C (x)y commit -m x` commits in zsh in a directory `xy`, run 2026-12-17) —
 * save right behind a `case` header's `in`, where bash reads the `(` of a pattern.
 *
 * @returns {object} `{ tokens, spans, feeds, scripts, others, unjoined, targets, closers, zshTargets, bashJoins, subs, inputs, unread }`: each
 *   token `{ text, quoted, separator, shut }`, each span a text to read again as a command — a quoted
 *   word with its quotes off, or what a command or process substitution runs —
 *   `scripts` the index of each span handed only to an interpreter (INTERPRETERS),
 *   each target `{ path, raw, op, at }` with `op` one of WRITE_REDIRECTS, and `unread`
 *   the index from which the command is unread, -1 when all of it is read; plus
 *   `exhausted: true`, and nothing read past that point, when the brackets spent
 *   OPAQUE_SCAN_BUDGET
 */
function tokenize(command, fed = NOT_FED, asZsh = false, piped = false) {
  const tokens = [];
  const spans = [];
  // Per span pushed here: 'word' (a word that held a quote or an escape, or eval's joined words) or 'sub' (what a
  // substitution runs); a body has none.
  const kinds = [];
  const feeds = []; // per span: how forbidden reads it (endLine), WORDS_READ when unset
  const scripts = new Set(); // the index of each span that is handed only to an interpreter (INTERPRETERS)
  let interpreted = false; //   …and whether the line just read hands its heredoc bodies to one (endLine)
  const wordOf = []; //         the token each span that is a word's text was read off
  const live = new Set(); //    …and the index of each such span the shell expands something in before it hands it on
  let reaches = USES_LAST_WORD.test(command); // may a later line run what one prints: `$_`, or a word read so far (REACHES_LATER_LINES)
  const targets = [];
  const closers = []; // each redirection's word, write or not, that ends in `)`: `{ raw, at }` (A WORD THAT ENDS A SUBSHELL)
  const zshTargets = []; // the index of each token that is a word to bash and zsh's target: the word after `>! `, `>>! `, …
  const bashJoins = []; // the index of each `&` that is zsh's separator and, to bash, the start of an `&>` a line continuation splits
  let text = '';
  let quoted = false;
  let quote = '';
  let ansi = false; //    the open quote is an ANSI-C `$'…'`, where a backslash escapes
  let redirect = false; // the next word is a redirection's target
  let redirectOp = ''; //  …of this operator
  let bang = ''; //        …read short, `>>` or `>&` with a `!` behind it: zsh's `>>!` or `>&!`, whose target is the word past the `!`
  let bangNext = ''; //    …or, when that `!` stands alone, the next word: an argument to bash, zsh's target
  let position = 'command'; // where the word being read started: 'command' or 'argument'
  let operatorEnd = false; //  the word so far ends in a bare `(` or `)` or a `((…))`: a `#` after it starts a comment
  // GLUED GROUPS (1.16.0): a `(` inside a word, after a character that is not `(`, opens a group zsh reads as a glob
  // group, the word's own (run: `ls a(x)#x; git commit -m x` commits in zsh, `a=x=(y)#z; git commit -m x` in bash and
  // zsh), so a `#` right behind the `)` that closes one opens no comment. How many are open, and where the last closed.
  let glued = 0;
  let gluedCloseAt = -1;
  // WHAT CLOSES A SUBSHELL: where in `text` the run of closing `)` that ends it starts, and where it ends (`shut`); and
  // whether the next word stands behind such a `)`, with no separator between (a CLOSED token goes before it).
  let shutFrom = -1;
  let shutTo = -1;
  let behindCloser = false;
  // What the word so far is, kept per character (a regexp over a growing word is quadratic): 0 nothing
  // or only `(`s, 1 a plain name after them (a `[` behind it may open bash's subscript), 3 that name and the
  // subscript bash read (an `=` or `+=` behind it assigns, 1.16.0), 4 that name and a `[` read character by
  // character, where bash reads no subscript of its own — an argument (1.16.0, ANY SUBSCRIPTED WORD) — 2 anything else.
  let wordShape = 0;
  // An array assignment, `name=(…)`, `name+=(…)`, `name[…]=(…)` or `name[…]+=(…)`: the index of an `=` that ends
  // `name`, `name[…]` or one of them and a `+`, of a `+` after either, and how deep the open array's parentheses are
  // (0: none open).
  let assignAt = -1;
  let plusAt = -1;
  let arrayDepth = 0;
  // ANY SUBSCRIPTED WORD (1.16.0): behind a declaration builtin or `eval` bash 3.2 reads `name[…]=(…)` as one word
  // (`declare a[1]=(x)#x; git commit` commits), and its subscript ends at a `]` plain or escaped (`a[1\]=(x)`); so in
  // shape 4 an `=` or `+=` right behind any `]` of the word assigns — where bash reads none, the rest of the line is
  // read as commands, an over-refusal. The index the character after the word's last `]` stands at (real), or -1.
  let closeEnd = -1;
  // The word is past its plain name: shape 2, save in shape 4, which quotes, escapes and expansions keep (`a["1"]`, `a[$(echo 1)]`).
  const pastName = () => { if (wordShape !== 4) wordShape = 2; };
  let skipBodies = true; //   false from the first heredoc the guard cannot place as both shells do
  const pendingHeredocs = []; // `<<`/`<<-` read on this line, their bodies start at the next newline
  let lineStart = 0; //          the index of this line's first token: lineFeeds reads the line's words
  let lineSpans = 0; //          …and of the first span read on it
  let lineTargets = []; //       …its redirection targets, its heredocs' words not among them (lineFeeds)
  let lineProcSub = false; //    …and whether it holds a process substitution
  // A GROUP STILL OPEN: the groups open where the scan stands, and what reading a piece of a word takes.
  const groups = []; //        innermost last: a GROUP_OPENERS kind, `(`, `{` or UNREAD_GROUP
  let cond = false; //         inside a `[[ … ]]`, as either shell may read one
  let reserved = true; //      either shell may read a reserved word where the piece being read starts
  let named = 0; //            1: the next word is the NAME behind `function` or `coproc`; 2: the word just read was it (bash 4 and later)
  let counted = false; //      the next word is the count behind zsh's `repeat`, and a command starts after it
  let boundary = '\n'; //      what stands before the word being read: a separator (a closer only after `;`, `\n`, `&`), or '' (a word)
  // The piece being read, kept per character — `text` is never indexed for it (a rope read at every parenthesis is quadratic):
  let pieceAt = 0; //          where in `text` it starts: the word's start, or past a counted parenthesis
  let plainLength = 0; //      how many of its characters are plain ones (the last branch of the loop)
  let pieceWord = ''; //       …those characters, while they are few enough to spell a reserved word
  let pieceBrace = false; //   its first character is a plain `{`
  let quoteAt = -1; //         the index of the open quote's first character
  let unreadFrom = -1; //      where the first text starts whose end the guard does not know (WHERE A TEXT'S END IS NOT KNOWN)
  const starts = []; //        `[token, piece]` for each word of the command being read where `reserved` held at its last piece
  const wordSpans = []; //     `[token, span]` for each of its words handed back as a span (push)
  let i = 0; //                the scan: a piece ends at `command[i]`
  const subs = []; // each command or process substitution's text, `{ text, at }`, `at` the token it stands in (bashWrites)
  let wordSubs = 0; // the first of `subs` the word being read holds
  const inputs = []; // each here-string's word and heredoc's body lines, `{ lines, at }` as for a target (bashWrites, 1.17.0)
  // The rest of the command from `from`, as the body of a heredoc whose end the guard cannot place (fix round 1 of the
  // release fix): as written, and with its line continuations joined, which an unquoted body's are — `xargs rm <<EOF$$`
  // + newline + `.omelette/back\` + newline + `log.md` + newline + `EOF$$` removes the backlog in both shells (run
  // 2026-12-17). MADE ONCE, FROM THE FIRST SUCH HEREDOC, AND HANDED ONCE PER COMMAND (fix round 2 of the release fix): a
  // later heredoc's body lies in that rest too, so each command with one is handed the same lines — a copy of the rest
  // per heredoc made `xargs rm <<E$$` and 4 000 `<<a` (23 KB) run past 30 s or out of heap (run 2026-12-17).
  let restLines = null;
  let restAt = -1; //        where the rest was last handed, as an input's `at`
  let commandFrom = 0; //    the index of the first token of the command being read: the one past the last separator
  const unreadBody = (from) => {
    if (restLines === null) {
      const rest = command.slice(from);
      restLines = rest.includes('\\\n') ? [rest, rest.replace(/\\\n/g, '')] : [rest];
    }
    if (restAt >= commandFrom) return;
    restAt = tokens.length;
    inputs.push({ lines: restLines, at: restAt });
  };
  const span = (text, kind) => {
    spans.push(text);
    kinds.push(kind);
    wordOf[spans.length - 1] = tokens.length - 1;
    if (kind === 'sub') subs.push({ text, at: tokens.length });
  };
  const others = []; // the index of each span that is another reading of a text read here: of the line in the span before it (otherLines), of a string zsh does not join
  let unjoined = -1; // …the index of the second of them, handed back once
  // The words of one line handed back as it: read as a program is handed them, then as a shell reads them on (otherLines).
  const lineSpan = (words, evaled = false) => {
    const line = words.map((word) => unquote(word, true)).join(' ');
    span(line, 'word');
    for (const other of otherLines(words, line, evaled)) {
      others.push(spans.length);
      span(other, 'word');
    }
  };
  // The command just read, before its separator: where it runs `eval`, the words after it are one command line (EVAL
  // JOINS ITS WORDS) — once: a later `eval` stands in that line and is joined when it is read. Each start is walked
  // from where the last walk stopped at the earliest, so a run of `(` or `{` is walked once. A start that is its own
  // program word names it by its last piece: `x)eval` is a pattern, then `eval`.
  const endCommand = () => {
    let reached = -1;
    for (const [start, piece] of starts) {
      if (start <= reached) continue;
      const at = programWord(tokens, start);
      reached = at;
      if (at + 1 >= tokens.length || !/^\(*eval$/.test(unquote(at === start ? piece : tokens[at].text, true))) continue;
      for (const [token, k] of wordSpans) if (token > at) spans[k] = '';
      lineSpan(tokens.slice(at + 1).map(({ text: word }) => word), !piped);
      break;
    }
    starts.length = 0;
    wordSpans.length = 0;
  };
  const scan = { alike: true }; // what the last nested text read answered: do both shells end it where the guard did?
  // The text that starts at `at` may end elsewhere for a shell: from this line on every line stands in a group nothing closes.
  const unread = (at) => { groups.push(UNREAD_GROUP); if (unreadFrom < 0) unreadFrom = at; };
  // Where the substitution opened at `at` ends, by its own rules (substitutionEnd); the text it stands in starts at
  // `from`, and is unread from there when a shell may end the substitution elsewhere.
  const substitutionEndAt = (at, from = at) => {
    scan.alike = true;
    const end = substitutionEnd(command, at, scan);
    if (!scan.alike) unread(from);
    return end;
  };
  const startPiece = (at) => { pieceAt = at; plainLength = 0; pieceWord = ''; pieceBrace = false; };
  // The piece that ends here — at its word's end (`end` is ''), or at the `(` or `)` in `end`, `stop` its end in `text`.
  const readPiece = (end, stop = text.length) => {
    const length = stop - pieceAt;
    if (!length || redirect || arrayDepth > 0) return;
    if (pieceBrace && (length === 1 || reserved)) { groups.push(length === 1 ? '{' : UNREAD_GROUP); return; }
    if (length !== plainLength || length > LONGEST_RESERVED) return;
    const word = pieceWord;
    const ended = end === ')' || (end === '' && (i >= command.length || ' \t\n;&|<>'.includes(command[i])));
    if (word === '[[') { cond = true; return; }
    if (word === ']]') { if (ended) cond = false; return; }
    const opens = GROUP_OPENERS.get(word);
    if (opens) { if (reserved && end !== ')') groups.push(opens); return; }
    const closes = GROUP_CLOSERS.get(word);
    if (closes && ended && !cond && (boundary === ';' || boundary === '\n' || boundary === '&') && groups[groups.length - 1] === closes) groups.pop();
  };
  // A parenthesis both shells read as an operator, `text` ending in it: the piece before it, then the group it opens or closes.
  const countParenthesis = (c) => {
    readPiece(c, text.length - 1);
    if (c === '(') groups.push('(');
    // A `)` whose innermost group is a `case` closes a pattern, and one with any other group there closes nothing the guard can place.
    else if (groups[groups.length - 1] === '(') groups.pop();
    // A `(` that starts a word is no NAME and none follows it (`coproc (cat)`, `function f ()`); one inside a word
    // may be the NAME's own to bash (extglob's `+(a)b`), and the word is read as that NAME when it ends.
    if (c === '(' && text.length === 1) named = 0;
    reserved = true;
    boundary = '';
    startPiece(text.length);
  };
  // The line just read: are its heredoc bodies commands, and is what its substitutions print run (lineFeeds, or this
  // text is one whose output runs)? Then the line's substitutions are read with FEEDS_ALL — the heredoc bodies of the
  // commands inside them are commands too — and its quoted words with FEEDS_SUBS. Otherwise its quoted words are TEXT and
  // its substitutions are commands like any other (NOT_FED) — save where a shell may still run what the line holds
  // (`words`: this text or a word before says so, or the line's output is handed on or kept), where they are QUOTED_WORD
  // and WORDS_READ.
  // A line inside a group still open at its end is read as one that feeds both.
  const endLine = () => {
    interpreted = false;
    if (spans.length === lineSpans && !pendingHeredocs.length) return false;
    const open = !fed.word && groups.length > 0;
    const line = fed.word || open ? { bodies: open, subs: open } : lineFeeds(tokens, lineStart, lineTargets, lineProcSub);
    const subs = fed.bodies || fed.subs || line.subs;
    const read = fed.words || reaches;
    const words = read || line.bodies || line.kept?.size > 0;
    interpreted = Boolean(line.interpreted) && !(fed.bodies || fed.subs || read);
    for (let k = lineSpans; k < spans.length; k++) {
      if (subs) feeds[k] = kinds[k] === 'sub' ? FEEDS_ALL : FEEDS_SUBS;
      else if (kinds[k] === 'word') feeds[k] = words ? QUOTED_WORD : TEXT;
      else feeds[k] = words ? WORDS_READ : NOT_FED;
      if (interpreted && kinds[k] === 'word' && !live.has(k) && !line.kept.has(wordOf[k])) scripts.add(k);
    }
    return fed.bodies || line.bodies;
  };
  const budget = { left: OPAQUE_SCAN_BUDGET }; // shared by every opaqueEnd this command makes
  // The index of the next character that is not a line continuation: bash 3.2 joins `<\` + newline + `<` into `<<`
  // (zsh 5.9 calls it a parse error, run 2026-12-16).
  const real = (j) => pastContinuations(command, j);
  const push = () => {
    if (!text) return;
    const plain = unquote(text); // only a word that held a quote loses a character here
    const shut = shutTo === text.length ? shutTo - shutFrom : 0;
    shutFrom = -1;
    shutTo = -1;
    if (!redirect) {
      readPiece('');
      const last = tokens[tokens.length - 1];
      if (shut === text.length && last !== undefined && !last.separator && !bangNext) {
        // Nothing but closers: they close the word before it, as glued ones do (A WORD THAT IS ONLY CLOSERS).
        last.text += text;
        last.shut += shut;
        delete last.braces;
      } else {
        // The command ended at the `)` before this word (A WORD BEHIND THAT `)` STARTS AFTER THE COMMAND ENDED). The
        // substitutions the word holds stand in it, past the separator (fix round 3 of the release fix): nameSpelled
        // pairs `f=$(dirname "$1/x")` behind `case x in (x)` with its own, and the backlog goes in both shells.
        if (behindCloser) {
          endCommand();
          tokens.push({ ...CLOSED });
          commandFrom = tokens.length;
          for (let k = wordSubs; k < subs.length; k++) subs[k].at = tokens.length;
        }
        tokens.push({ text, quoted, separator: false, shut });
      }
      reaches ||= REACHES_LATER_LINES.test(unquote(text, true)) || isHeader(tokens[tokens.length - 1].text);
      behindCloser = shut > 0;
      if (bangNext) {
        targets.push({ path: unquote(text, true), raw: text, op: bangNext, at: tokens.length - 1 });
        zshTargets.push(tokens.length - 1);
        bangNext = '';
      }
      const lead = text.replace(/^\(+/, '');
      if (position !== 'argument' && lead && !LEADS_A_COMMAND.has(lead) && !ASSIGNMENT_WORD.test(lead)) position = 'argument';
      // A reserved word may still follow one that leads a command, an option (`time -p if`) or zsh's `coproc`.
      const piece = text.slice(pieceAt);
      if (reserved) starts.push([tokens.length - 1, piece]);
      // `function` and `coproc` are the keyword only where a reserved word may stand, unquoted and the whole piece:
      // `echo function while` is three plain words. The word behind either is read as a NAME whatever it spells
      // (`-x`, `if`); behind `coproc` it may be an opener instead (`coproc while`, no NAME: `reserved` stays set), and
      // the two readings share the rest — a reserved word may follow an opener as it may follow a NAME.
      if (reserved && (piece === 'function' || piece === 'coproc')) { named = 1; reserved = piece === 'coproc'; }
      // ONE word is the NAME, and the word after it may be a reserved word (bash 4 and later; zsh takes several names,
      // `function f g {`, and reads no reserved word after any, and its `{` is counted wherever it stands). A header's
      // parentheses, `function f()` or `function f ()`, need nothing: a counted one leaves `reserved` set, and no word
      // of theirs (an empty piece) takes it back.
      else if (named === 1) { named = 2; reserved = true; }
      // zsh's `repeat N`: the word after `repeat` is its count, and a command starts after the count (`repeat 1 eval …`).
      else if (counted) { counted = false; reserved = true; }
      else {
        named = 0;
        // A `{` that is a word of its own opens a command wherever it stands, as zsh reads `always {` and `function f g {`.
        if (piece === '{') reserved = true;
        else if (reserved && piece === 'repeat') { counted = true; reserved = false; }
        else if (piece && piece[0] !== '-' && !LEADS_A_COMMAND.has(piece)) reserved = false;
      }
    } else {
      behindCloser ||= shut > 0; // `xargs git 2>&1)fi`: the target closes the subshell, and `fi` stands behind it
      const op = redirectOp === '>&' && !FD_DUPLICATE.test(plain) ? '&>' : redirectOp;
      // The path the shell opens, escapes off (1.16.0): `> .omelette/backlo\g.md` truncates the backlog;
      // `raw` is the word as written, where an unquoted glob is told from a quoted one.
      if (WRITE_REDIRECTS.has(op)) targets.push({ path: unquote(text, true), raw: text, op, at: tokens.length });
      if (text.endsWith(')')) closers.push({ raw: text, at: tokens.length });
      if (redirectOp !== '<<' && redirectOp !== '<<-') lineTargets.push(text);
      if (redirectOp === '<<<') inputs.push({ lines: [unquote(text, true)], at: tokens.length });
      if (bang && text.length > 1) targets.push({ path: unquote(text.slice(1), true), raw: text.slice(1), op: bang, at: tokens.length });
      else if (bang) bangNext = bang;
    }
    // A word that held a quote or an escape, with both off as the first shell hands it on (A WORD THAT HELD AN ESCAPE).
    if (plain !== text || text.includes('\\')) {
      const first = spans.length;
      lineSpan([text]);
      if (!redirect) for (let k = first; k < spans.length; k++) wordSpans.push([tokens.length - 1, k]);
      if (shellExpands(text)) for (let k = first; k < spans.length; k++) live.add(k);
    }
    text = '';
    wordSubs = subs.length;
    quoted = false;
    redirect = false;
    bang = '';
    operatorEnd = false;
    glued = 0;
    wordShape = 0;
    startPiece(0);
    boundary = '';
  };
  for (; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === '\\' && (quote === '"' || ansi) && i + 1 < command.length) { text += c + command[++i]; continue; }
      // What a `$` opens inside "…" stands right behind it or, to bash 3.2, past the line continuations it takes out
      // first: `echo "$\` + newline + `(x)"` runs x in bash and prints `$(x)` in zsh, which joins nothing in a string
      // (run 2026-12-16). Read as bash joins it, and the string is one whose end the shells do not share (`joined`);
      // read as zsh (`asZsh`), a `$` so joined to a `(` opens nothing.
      const behind = quote === '"' && c === '$' ? real(i + 1) : i + 1;
      const opens = command[behind];
      const joined = behind !== i + 1;
      if (c === quote) {
        quote = '';
        ansi = false;
      } else if (quote === '"' && c === '$' && opens === '$' && !joined) {
        // `$$` is the process id, and the bracket behind it opens nothing when the string is expanded (1.17.0): what
        // follows is still the string's text, where a `$(…)` is live and a `"` closes. So zsh reads it, and the scan
        // goes on that way; bash 3.2 pairs that bracket on its way to the closing `"` — `echo "$$(" ; x ; echo ")"`
        // runs x in zsh and is one string in bash — so where the bracket is not plain the string's end is not known.
        text += '$$';
        i++;
        const bracket = real(i + 1);
        if ('({['.includes(command[bracket] ?? ' ') && plainExpansionEnd(command, bracket) < 0) unread(quoteAt);
        continue;
      } else if (quote === '"' && (c === '`' || (c === '$' && opens === '(' && !(joined && asZsh)))) {
        // A substitution inside "…" is a text of its own (1.16.0): it ends where its own rules end it, whatever
        // quotes it holds, stands in the word as its bare delimiters and is handed back as the command it runs.
        if (joined && plainExpansionEnd(command, behind) < 0) {
          // Not plain: zsh may close the string inside what bash reads as the substitution.
          unread(quoteAt);
          // zsh's reading, from the first such string on: the `(` opens nothing and the string goes on from it to its
          // next `"`, the rest of the command behind that. Handed back whole, as another reading (`others`).
          if (unjoined < 0) {
            unjoined = spans.length;
            others.push(unjoined);
            spans.push(`"${command.slice(behind)}`);
            kinds.push('sub');
          }
        }
        const end = substitutionEndAt(i, quoteAt);
        const inside = command.slice(behind + (c === '`' ? 0 : 1), end);
        span(c === '`' ? backquotedInString(inside) : inside, 'sub');
        const closed = end < command.length;
        text += c === '`' ? (closed ? '``' : '`') : (closed ? '$()' : '$(');
        i = end;
        continue;
      } else if (quote === '"' && c === '$' && (opens === '{' || opens === '[')) {
        // A `${…}` or `$[…]` the string holds is the string's text; one that is not plain may end the string elsewhere.
        const end = plainExpansionEnd(command, behind);
        if (end < 0) unread(quoteAt);
        else { text += command.slice(i, end); i = end; }
      }
      text += command[i];
      continue;
    }
    const next = command[i + 1] ?? '';
    if (c === '\\') {
      // An escape: the next character is the word's, and nothing else — no
      // operator, quote, comment or separator. A backslash-newline continues the
      // line: both go, no separator, and pending heredoc bodies start at the next
      // REAL newline — after the joined line, as bash reads `cat <<EOF \` + `; x`.
      // A backslash that ends the text goes too, as both shells drop it: `sh -c 'git commit\'` commits.
      if (next !== '\n' && next !== '') text += c + next;
      if (wordShape === 4 && next === ']') closeEnd = real(i + 2); // bash 3.2 ends a subscript at an escaped `]` too
      i++;
      operatorEnd = false;
      pastName();
      continue;
    }
    if (c === '"' || c === "'") { quoted = quoted || !text; text += c; quote = c; quoteAt = i; operatorEnd = false; pastName(); continue; }
    // A LINE CONTINUATION IS GONE BEFORE ANYTHING ELSE IS READ (1.17.0, pastContinuations): what this character opens
    // or joins is `ahead`, at `behind` — right behind it, or past the continuations between. `echo $\` + newline +
    // `(x)` runs x in both shells, and `$\` + newline + `'…'` is their ANSI-C quote (2026-12-16).
    const behind = real(i + 1);
    const ahead = command[behind] ?? '';
    if (c === '$' && ahead === '$') { text += '$$'; i = behind; operatorEnd = false; pastName(); continue; }
    if (c === '$' && (ahead === "'" || ahead === '"')) {
      quoted = quoted || !text;
      text += c + ahead;
      quote = ahead;
      quoteAt = behind;
      ansi = ahead === "'";
      i = behind;
      operatorEnd = false;
      pastName();
      continue;
    }
    if (c === '#' && (!text || (operatorEnd && gluedCloseAt !== i - 1))) {
      // A comment, from a `#` that starts a word to the end of its line; the
      // newline stays, it separates the next command. Read here, where quotes
      // and heredoc bodies are known: `<<'#'` ends at a `#` line, and an
      // apostrophe in a body opens no quote that would hide a later comment. A `\r` is the comment's, as both shells read it.
      while (i + 1 < command.length && command[i + 1] !== '\n') i++;
      continue;
    }
    let opaque = -1;
    let arithmetic = false;
    let subscript = false;
    scan.alike = true;
    if (c === '(' && ahead === '(' && (!text || text === '!')) {
      opaque = opaqueEnd(command, i, '((', budget, scan);
      arithmetic = true;
    } else if (c === '$' && ahead === '{') opaque = opaqueEnd(command, behind, '{', budget, scan);
    else if (c === '$' && ahead === '[') opaque = opaqueEnd(command, behind, '$[', budget, scan);
    else if (c === '[' && position === 'command' && wordShape === 1) {
      opaque = opaqueEnd(command, i, '[', budget, scan);
      subscript = true;
    }
    if (budget.left < 0) return { tokens, spans, targets, exhausted: true }; // no partial reading: refused whole
    if (opaque >= 0) {
      // Part of the word, `<<` and all; only its substitutions are commands — those a `"…"` holds too, each read
      // to its own end as opaqueEnd read it, and a backslash escapes inside `"…"` as it does outside quotes.
      if (!scan.alike) unread(i);
      let inner = ''; // the quote open where the walk stands
      for (let k = i; k <= opaque; k++) {
        const ch = command[k];
        if (inner === "'") { if (ch === "'") inner = ''; text += ch; continue; }
        if (ch === '\\') { text += command.slice(k, k + 2); k++; continue; }
        if (ch === '$' && command[k + 1] === '$' && inner) { text += '$$'; k++; continue; } // the process id: its `(` opens nothing
        const opens = ch === '$' ? real(k + 1) : k + 1; // where what a `$` opens stands, as opaqueEnd found it
        if ((ch === '$' && command[opens] === '(') || ch === '`') {
          const end = substitutionEnd(command, k);
          const inside = command.slice(ch === '`' ? k + 1 : opens + 1, end);
          span(ch !== '`' ? inside : inner ? backquotedInString(inside) : backquoted(inside), 'sub');
          text += ch === '`' ? '``' : '$()';
          k = end;
          continue;
        }
        if (ch === '$' && command[opens] === "'" && !inner) {
          // An ANSI-C span is the word's text, to the closing quote opaqueEnd stepped to: no `'` in it opens or closes.
          const end = ansiC(command, opens + 1).end;
          text += `$'${command.slice(opens + 1, end + 1)}`;
          k = end;
          continue;
        }
        if (ch === '"') inner = inner ? '' : '"';
        else if (ch === "'" && !inner) inner = "'";
        text += ch;
      }
      i = opaque;
      operatorEnd = arithmetic;
      if (wordShape !== 4) wordShape = subscript ? 3 : 2;
      continue;
    }
    if (((c === '$' || c === '<' || c === '>') && ahead === '(') || c === '`') {
      const end = substitutionEndAt(i);
      const open = c === '`' ? '`' : `${c}(`;
      const inside = command.slice(c === '`' ? i + 1 : behind + 1, end);
      span(c === '`' ? backquoted(inside) : inside, 'sub');
      if (c !== '$' && c !== '`') lineProcSub = true;
      // Its bare delimiters, never longer than what they stand for, so a word
      // read again is never longer than the one it came from.
      text += end < command.length ? `${open}${c === '`' ? '`' : ')'}` : open;
      i = end;
      operatorEnd = false;
      pastName();
      continue;
    }
    if (c === '<' || c === '>' || (c === '&' && next === '>')) {
      if (/^\d+$/.test(text)) { text = ''; wordShape = 0; startPiece(0); } else push(); // `2>`: the fd number is part of the operator
      bangNext = '';
      if (position === 'command') position = 'argument'; // bash reads no subscript after a redirection
      const opAt = i;
      if (c === '&') i++; //                             `&>`, `&>>`: the `>` comes next
      // AN OPERATOR IS READ AS BASH JOINS IT (1.17.0): its characters stand side by side or past a line continuation,
      // which bash 3.2 takes out first — `git >\` + newline + `| x commit` and `git >\` + newline + `& x commit`
      // commit there, x the target (run 2026-12-16). zsh joins none of these: each is its parse error, or a pattern
      // it cannot read (`<\` + newline + `(…)`), and nothing runs. An `&` ahead of `\` + newline + `>` is read as
      // both shells read it, where the separators are (`bashJoins`).
      const follows = (chars) => chars.includes(command[real(i + 1)] ?? '\n');
      const take = () => { i = real(i + 1); };
      let heredoc = false;
      let splitDash = false;
      if (command[i] === '>') {
        // Read whole as zsh reads them (1.16.0; bash 3.2 calls the longer ones syntax errors, run): a second `>`
        // appends, then — behind `>` alone — an `&` sends both streams, then a `|` or `!` clobbers: `>>`, `>&`, `>|`,
        // `>!`, `>>&`, `>&|`, `>>&!`, `&>>|`, … Read short, `>>&` is `>>` and a separator, and no target is read.
        // Save `>!`, `&>!`, `>>!` and `>&!`, which bash runs as `>`, `&>`, `>>` or `>&` and a word that opens with
        // `!` (run: `echo x >>! f` appends `x f` to a file `!`, `echo x >! f` writes it; `git >! commit -m x` commits
        // in bash): read as bash reads them, zsh's target handed back besides (`bang`, 1.16.0 for `>!` and `&>!`).
        if (follows('>')) take();
        if (c !== '&' && follows('&')) take();
        const short = command.slice(opAt, i + 1).replace(/\\\n/g, '');
        if (follows('!') && (short === '>' || short === '&>' || short === '>>' || short === '>&')) bang = `${short}!`;
        else if (follows('|!')) take();
      } else if (command[i] === '<' && follows('<')) { // `<<`, `<<<`, `<<-`, across a continuation
        take();
        const after = real(i + 1);
        heredoc = command[after] !== '<' && command[after] !== '(';
        // `<<\` + newline + `-EOF` is bash's `<<-` and the word `EOF`, and zsh's `<<` and the word `-EOF` (run
        // 2026-12-16: under a line `-EOF` zsh runs the next one, bash prints it): a delimiter the two read apart.
        splitDash = command[after] === '-' && after !== i + 1;
        if (command[after] === '<' || (command[after] === '-' && !splitDash)) i = after;
      } else if (command[i] === '<' && follows('>&')) take(); //               `<>`, `<&`
      redirect = true;
      redirectOp = command.slice(opAt, i + 1).replace(/\\\n/g, '');
      if (heredoc) {
        const delimiter = splitDash ? { unknown: true } : heredocDelimiter(command, i + 1);
        if (delimiter && !delimiter.unknown) {
          if (skipBodies) {
            const lines = []; // the body's lines, filled where it is skipped (skipHeredocBodies)
            pendingHeredocs.push({ word: delimiter.word, quoted: delimiter.quoted, stripTabs: command[i] === '-', lines });
            inputs.push({ lines, at: tokens.length });
          } else unreadBody(delimiter.end); // behind one the guard could not end, no body is placed: every line after it
          text = delimiter.raw;
          push();
          i = delimiter.end - 1;
        } else if (delimiter) {
          // Its word is read on as a word, no body is skipped from here, and the rest of the command is unread. Its body
          // lies somewhere in that rest, so an xargs on its line is handed every line of it (release fix C3: `xargs rm
          // <<EOF$$` + newline + `.omelette/backlog.md` + newline + `EOF$$` removes the backlog in both shells, run
          // 2026-12-17) — a refusal only where a line there names a curated file.
          skipBodies = false;
          unread(i + 1);
          unreadBody(i + 1);
        }
        continue;
      }
      if (follows('(')) {
        // A `(` right behind the operator — `>>(…)`, `2>>(…)`, `<<(…)`, `&>>(…)`,
        // `>|(…)` — is a process substitution as the target: zsh runs what is
        // inside it. Read as `>(…)` is above: the target word goes (its bare
        // `()`), what it runs is handed back.
        const end = substitutionEndAt(i);
        span(command.slice(real(i + 1) + 1, end), 'sub');
        lineProcSub = true;
        text += end < command.length ? '()' : '(';
        i = end;
      }
      continue;
    }
    if (SEPARATORS.has(c)) {
      push();
      endCommand();
      redirect = false;
      bangNext = '';
      behindCloser = false;
      tokens.push({ text: c, quoted: false, separator: true });
      commandFrom = tokens.length;
      // `&\` + newline + `>` is bash 3.2's `&>`, one command and its redirection, and zsh's `&` and a redirection of
      // the next command: `git &\` + newline + `> x commit` commits in bash, `echo &\` + newline + `> x git commit`
      // in zsh (run 2026-12-16). Read as zsh reads it, and bash's command is the same words without this separator.
      if (c === '&' && ahead === '>' && behind !== i + 1) bashJoins.push(tokens.length - 1);
      position = 'command';
      reserved = true;
      named = 0; // a NAME stands on its keyword's line
      counted = false;
      boundary = c;
      if (c === '\n') {
        const shell = endLine();
        // A body is a script or text of its own: its spans are read as any command is (no kind, WORDS_READ).
        if (pendingHeredocs.length) i = skipHeredocBodies(command, i + 1, pendingHeredocs.splice(0), spans, shell, interpreted ? scripts : null) - 1;
        kinds.length = spans.length;
        lineStart = tokens.length;
        lineSpans = spans.length;
        lineTargets = [];
        lineProcSub = false;
      }
      continue;
    }
    // A blank is a space or a tab (BLANKS ARE SPACE AND TAB): any other character `\s` matches is the word's.
    if (c === ' ' || c === '\t') {
      push();
      continue;
    }
    if (text.length === pieceAt) pieceBrace = c === '{';
    text += c;
    if (c === '(' && assignAt >= 0 && real(assignAt + 1) === i) { arrayDepth = 1; operatorEnd = false; } // `a=(`
    else if (arrayDepth > 0 && (c === '(' || c === ')')) {
      // The array's parentheses are the assignment's, no operators: a `#` glued to its closing `)` is part of
      // the word to bash and a comment to zsh — the shells part on the rest of the line, so no body is skipped.
      arrayDepth += c === '(' ? 1 : -1;
      operatorEnd = false;
      if (!arrayDepth && command[real(i + 1)] === '#') skipBodies = false;
    } else {
      // A `(` inside a word, or one that opens a word at argument position, opens zsh's glob group, the word's own (fix
      // round 2 of the release fix: `git -C (x)y commit -m x`) — save right behind a case header's `in`, where bash
      // reads the `(` of a pattern and a command behind its `)` (`case x in (x)git commit -m x;; esac` commits in bash).
      const last = tokens[tokens.length - 1];
      const globGroup = c === '(' && (wordShape !== 0
        || (position === 'argument' && !(groups[groups.length - 1] === 'case' && last?.separator === false && last.text === 'in')));
      operatorEnd = c === '(' || c === ')';
      if (operatorEnd) countParenthesis(c);
      if (c === ')' && glued > 0) { glued--; gluedCloseAt = i; } else if (globGroup) glued++;
      else if (c === ')') {
        // WHAT CLOSES A SUBSHELL ENDS A WORD (1.17.0): a `)` no glued group of the word owns is an operator to both
        // shells, and what stands right behind it starts the next word — a redirection's fd number, a reserved word, a
        // `}` (run 2026-12-17: `(git reset --hard)2>/dev/null`, `(git reset --hard)fi` and `{ (git reset --hard)}`
        // reset in bash 3.2 and zsh 5.9). The `)` stays on the word it closes, as a spaced one does, counted (`shut`).
        if (shutTo !== text.length - 1) shutFrom = text.length - 1;
        shutTo = text.length;
        if (!' \t\n;&|<>()'.includes(command[real(i + 1)] ?? ' ')) { push(); continue; }
      }
    }
    if (!operatorEnd && plainLength++ < LONGEST_RESERVED) pieceWord += c;
    const closesSubscript = wordShape === 4 && closeEnd === i; // ANY SUBSCRIPTED WORD: right behind a `]` of the word
    if (c === '=' && (wordShape === 1 || wordShape === 3 || closesSubscript || (plusAt >= 0 && real(plusAt + 1) === i))) assignAt = i;
    if (c === '+' && (wordShape === 1 || wordShape === 3 || closesSubscript)) plusAt = i;
    if (c === ']' && wordShape === 4) closeEnd = real(i + 1);
    if (wordShape === 0) wordShape = c === '(' ? 0 : /[A-Za-z_]/.test(c) ? 1 : 2;
    else if (wordShape === 1 && c === '[') wordShape = 4;
    else if (wordShape === 3 || (wordShape === 1 && !/\w/.test(c))) wordShape = 2;
  }
  if (quote) unread(quoteAt);
  push(); // a quote the command never closed runs to its end, inside the last word
  endCommand();
  endLine();
  return { tokens, spans, feeds, scripts, others, unjoined, targets, closers, zshTargets, bashJoins, subs, inputs, unread: unreadFrom };
}

/**
 * A word holding a command substitution, `$(…)` or backquotes, or a variable expansion — `${…}`, `$name`, and the
 * one-character `$1`…`$9`, `$@`, `$*`, `$#`, `$?`, `$$`, `$!`, `$-`, and zsh's `$=name`, `$~name` and `$^name`
 * (split, glob, rc-expand: `x=commit; git $=x -m y` commits) — as tokenize leaves it: a substitution unquoted
 * as its bare delimiters (`$()`), everything else as written. Read on the word as written, so a single-quoted
 * `'$(x)'` or `'$x'`, which the shell hands over literally, counts too: git refuses that word as no command of its
 * own, so refusing it costs nothing. An arithmetic `$((…))` opens like a substitution and counts as one. A process
 * substitution, `<(…)` or `>(…)`, is none: the shell hands it over as a path; nor are the quotes `$'…'` and `$"…"`.
 */
const SUBSTITUTED = /\$[=~^]*[({A-Za-z_0-9@*#?$!-]|`/;

/** What subcommandAt names when a substitution stands where git or its subcommand goes: no subcommand, refused unread. */
const UNREAD_SUBCOMMAND = Symbol('a command substitution where git or its subcommand goes');

/**
 * Where the substitution or expansion SUBSTITUTED finds at `i` of a word ends: the index of its last character, the
 * word's length when it never closes, or -1 when none opens there. `$(…)` and backquotes end where substitutionEnd
 * says, `${…}` at its matching brace (opaqueEnd), `$name` at its last name character — zsh's `=`, `~` and `^` before
 * the name included — and a special parameter is one character.
 */
function expansionEnd(word, i) {
  if (word[i] === '`') return substitutionEnd(word, i);
  if (word[i] !== '$') return -1;
  let k = i + 1;
  while (/[=~^]/.test(word[k] ?? '')) k++; // zsh's `$=name`, `$~name`, `$^name`
  const next = word[k] ?? '';
  if (k === i + 1 && next === '(') return substitutionEnd(word, i);
  if (k === i + 1 && next === '{') {
    const end = opaqueEnd(word, i + 1, '{', { left: Infinity });
    return end < 0 ? word.length : end;
  }
  if (/[A-Za-z_]/.test(next)) {
    let end = k;
    while (/\w/.test(word[end + 1] ?? '')) end++;
    return end;
  }
  return next && '0123456789@*#?$!-'.includes(next) ? k : -1;
}

/**
 * One character standing for a substitution or expansion, in withExpansionsMarked: outside any quotes, inside double
 * quotes, and inside single quotes, where the shell hands it over literally.
 */
const UNQUOTED_MARK = '\u0000';
const QUOTED_MARK = '\u0001';
const LITERAL_MARK = '\u0002';
const MARKS = /[\u0000-\u0002]/g;

/**
 * Does the shell expand anything in this text before it hands it on (1.19.0)? A word as written, or with `body` an
 * unquoted heredoc's body, where a quote is a character like any other. A `$` or a backquote in single quotes or behind
 * a backslash is the text's own: `node -e 'x(`git ${a}`)'` hands node its template, and `"git $x"` hands on `git commit`.
 */
function shellExpands(text, body = false) {
  let double = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (c === '"') double = !double;
    else if (c === "'" && !double && !body) { i = text.indexOf("'", i + 1); if (i < 0) return false; }
    else if (c === '$' && text[i + 1] === "'" && !double && !body) i = ansiC(text, i + 2).end;
    else if ((c === '$' || c === '`') && expansionEnd(text, i) >= 0) return true;
  }
  return false;
}

/**
 * The parameter expansions that stay ONE word inside double quotes in bash and in zsh: `$name`, `${name}`, `$*`
 * (and `${*}`), `${name[*]}`, a simple `${name<op>word}` whose word holds no `$`, no `@` and no `(`, and bash's
 * `${!prefix*}` (one word in bash, a bad substitution in zsh). Everything else fails closed (1.9.0 review fix
 * round): `"$@"`, `"${a[@]}"` and `"${@:2}"` split in both shells, zsh splits `"${(@)a}"`, `"${(f)y}"` and
 * `"${=x}"`, and a nested `$` or a flag group is not read further — `set -- . commit; git -C "$@" -m x` runs `git
 * -C . commit -m x`. A positional or special parameter other than `$*` fails closed too.
 */
const ONE_WORD_IN_QUOTES = /^\$(?:[A-Za-z_]\w*|\*|\{(?:\*|![A-Za-z_]\w*\*|[A-Za-z_]\w*(?:\[\*\]|[-:=?+#%/^,][^$@(]*)?)\})$/;

/**
 * Does the expansion from `i` to `end` of `text` stay one word inside double quotes? A command substitution does
 * (`"$(pwd)"`, an arithmetic `"$((…))"` too); a parameter expansion only in a ONE_WORD_IN_QUOTES form, and `$name`
 * only when no `[` follows it: zsh reads `"$a[@]"` as a subscript, which splits.
 */
function oneWordInQuotes(text, i, end) {
  const expansion = text.slice(i, end + 1);
  if (expansion[0] === '`' || expansion.startsWith('$(')) return true;
  if (!ONE_WORD_IN_QUOTES.test(expansion)) return false;
  return !(/^\$[A-Za-z_]/.test(expansion) && text[end + 1] === '[');
}

/**
 * A word with its quotes off (unquote) and each substitution or expansion SUBSTITUTED finds in it as ONE mark:
 * QUOTED_MARK inside double quotes, where it is one piece of the word — only for a form that stays one word there
 * (oneWordInQuotes) — and UNQUOTED_MARK outside quotes — where an empty one vanishes and a blank in one splits the
 * word — an escaped one (`\$x`) included, and for every other form inside double quotes. A
 * single-quoted or ANSI-C span the shell hands over literally is one LITERAL_MARK whole when SUBSTITUTED reads one in
 * it, as SUBSTITUTED reads the word. One that never closes is UNQUOTED_MARK: what it holds is not known.
 * `g$(echo)it` is `g` + UNQUOTED_MARK + `it`, `-C"$DIR"` is `-C` + QUOTED_MARK, `-C'$DIR'` is `-C` + LITERAL_MARK.
 *
 * Linear in the word: each expansion is skipped once it is scanned, a span once it is sliced. With `escapes`, every
 * escape outside quotes comes off too, its character kept (unquote's `escapes`): the word as the shell hands it on.
 */
function withExpansionsMarked(text, escapes = false) {
  let out = '';
  let double = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const end = expansionEnd(text, i);
    if (end >= 0) {
      out += double && end < text.length && oneWordInQuotes(text, i, end) ? QUOTED_MARK : UNQUOTED_MARK;
      i = end;
      continue;
    }
    if (c === '\\') {
      // An escaped character is the word's — `\"` opens no quote — save an expansion, marked on the next turn.
      out += c;
      if (i + 1 < text.length && expansionEnd(text, i + 1) < 0) out += text[++i];
      continue;
    }
    if (double) {
      if (c === '"') double = false;
      out += c;
      continue;
    }
    if (c === "'" || (c === '$' && text[i + 1] === "'")) {
      const open = c === "'" ? 1 : 2;
      const stop = c === "'" ? text.indexOf("'", i + 1) : ansiC(text, i + 2).end;
      const close = stop < 0 ? text.length : stop;
      const body = text.slice(i + open, close);
      out += text.slice(i, i + open) + (SUBSTITUTED.test(body) ? LITERAL_MARK : body) + (close < text.length ? "'" : '');
      i = close;
      continue;
    }
    if (c === '"') double = true;
    out += c;
  }
  return unquote(out, escapes);
}

/**
 * A global option with its value glued on, as withExpansionsMarked leaves it: `-C…`, `-c…`, or `--name=…` — its name
 * plain, a mark only in its value. subcommandAt reads its value as it reads a detached one, and isGitWord never takes
 * it for a program: `--git-dir=$(pwd)/.git` ends like a `.git` word and is an option.
 */
const GLUED_OPTION = /^(?:-[cC]|--[\w-]+=)./s;

/**
 * The global options that take the NEXT word as their value, known by name: their value quoted whole can neither
 * vanish nor split, so `-C "$DIR"` is a directory and the word behind it is read on. An unlisted long option may take
 * no value, so the word behind it may be the subcommand (subcommandAt's fallback), and a substitution or expansion
 * there stays unread, quoted or not.
 */
const KNOWN_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree']);

/**
 * A word that ends in `git` where a word begins — `git`, `/usr/bin/git`, `(git` — which is where an invocation can start.
 * Read with its quotes and escapes off: `"git"`, `g'it'`, `$'git'` and `g\it` (1.16.0) are the word git runs as. And
 * in any case (1.16.0): on a case-insensitive volume, macOS's default, `GIT`, `Git` and a path ending in one run git.
 * A blank before `git` is inside quotes or escaped, so the word is one argument (`"use git"`), never the program. A
 * substitution or expansion in it is read as an empty one, so `g$(echo)it`, `g${x}it` and `git$(echo)` are git words
 * (subcommandAt refuses them unread), while a word that is only one, `$(date)`, `$(which git)` or `$GIT`, ends in
 * nothing and is none — and so is a global option with its value glued on (GLUED_OPTION) that holds one, which the
 * walk reads as an option. A name that ends in `.git` is no git word (1.19.0): `.git` is the repository's directory and
 * `a.git` a bare one's, so `cp -R .git $A` and `rsync --exclude=.git "$A"/ "$B"/` run no git; `./git` is one still.
 */
const gitWordText = (text) => {
  let word;
  if (SUBSTITUTED.test(text)) {
    const marked = withExpansionsMarked(text, true);
    if (GLUED_OPTION.test(marked)) return false;
    word = marked.replace(MARKS, '');
  } else word = unquote(text, true);
  return /git$/i.test(word) && !/[\w\s.]/.test(word.charAt(word.length - 4));
};

/**
 * …or a word with a brace expansion any of whose words is one (1.9.0 review fix round): `{git,--no-pager}` is `git
 * --no-pager`, `{echo,git}` is `echo git`, `/usr/bin/{git,x}` is `/usr/bin/git`. A word past BRACE_CAP words,
 * BRACE_GROUPS groups or BRACE_TEXT characters may be anything: where the program goes (`program`, invocations) it
 * is read as git, which subcommandAt refuses unread; anywhere else it is read as written — `echo {a..z}{a..z}{a..z}`
 * names no git. Where an option or the subcommand goes, subcommandAt reads it unread on its own (braced,
 * slotSubcommand).
 */
const isGitWord = (token, program = false) => {
  if (token.separator) return false;
  // Without the `)` that close a subshell behind it (bare, 1.17.0): `(echo commit -m x | xargs git)` commits in both
  // shells; a word of a brace expansion as closed reads it.
  const words = tokenBraces(token);
  if (words === BRACE_OVERFLOW) return program || gitWordText(bare(token));
  return words ? words.some((word) => gitWordText(closed(word))) : gitWordText(bare(token));
};

/** The most words braceWords expands one word to; past it the word is BRACE_OVERFLOW, read as anything at all. */
const BRACE_CAP = 256;
/** …and the most brace groups it reads in one word, whatever their product. */
const BRACE_GROUPS = 64;
/** …and the most text they may hold together, counted as their number times the word's length (256 of 1 MB are 256 MB). */
const BRACE_TEXT = 1 << 20;
const BRACE_OVERFLOW = Symbol('a brace expansion past BRACE_CAP words, BRACE_GROUPS groups or BRACE_TEXT characters');
/** The body of a sequence expression: `{1..9}`, `{a..e}`, with an optional `..step`. */
const BRACE_RANGE = /^(?:(-?\d+)\.\.(-?\d+)|([^\\])\.\.([^\\]))(?:\.\.-?\d+)?$/s;
/** A count of words, saturated one past BRACE_CAP: sizes are compared with the cap, never used past it. */
const capped = (n) => Math.min(n, BRACE_CAP + 1);
/**
 * THE COMMAND'S BRACE BUDGET. Each word is bounded above; a command of many such words is not: 1 MB of 8-group words
 * took 2 s, 8 MiB would take 16, and a hook past its time is a call that goes on. So the groups braceScan finds and
 * the words they make (one past BRACE_CAP for a word past it) are counted across the whole command, every re-read
 * span included (`braceSpent`, set by forbidden), each token once (tokenBraces); past BRACE_COMMAND_GROUPS groups or
 * BRACE_COMMAND_WORDS words the scan stops and the command is refused whole, unread (TooWide, TOO_WIDE).
 */
const BRACE_COMMAND_GROUPS = 4096;
const BRACE_COMMAND_WORDS = 65_536;
let braceSpent = null;

/** braceWords of a token, read once and counted against the command's brace budget: the walk asks again and again. */
function tokenBraces(token) {
  if (!Object.hasOwn(token, 'braces')) token.braces = braceWords(token.text, braceSpent);
  return token.braces;
}

/**
 * The brace groups of `text` the shell expands, as it parses them: null when there is none, BRACE_OVERFLOW when
 * there are more than BRACE_GROUPS or they make more than BRACE_CAP words — the product of the group sizes, ranges
 * included, counted before anything is expanded — or more than BRACE_TEXT characters, and otherwise `{ top, order }`:
 * the groups at the word's own level,
 * and every group in the order it closed (the groups inside one before it), which braceWords expands in that order.
 *
 * A group is `{a,b}` with a comma at its own level, or a sequence `{a..e}`; braces inside quotes, after a backslash
 * or opening a `${…}` are none, and a comma inside a nested group or a `${…}` is not its own. The braces of a pair
 * that is no group, or never closes, are text, and the groups inside it belong to the level around it. One pass and a
 * stack of the open braces, no recursion: linear in the word, and it stops at the group past BRACE_GROUPS.
 */
function braceScan(text, spent = null) {
  if (!text.includes('{') || !(text.includes(',') || text.includes('..'))) return null;
  const open = [];
  const top = [];
  const order = [];
  const level = () => (open.length ? open[open.length - 1].kids : top);
  let dollar = -2; // where the last unescaped `$` stood: a `{` right behind it opens a `${…}`
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '$' && text[i + 1] === "'") { i = ansiC(text, i + 2).end; continue; }
    if (c === "'") { const e = text.indexOf("'", i + 1); if (e < 0) break; i = e; continue; }
    if (c === '"') { for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++; continue; }
    if (c === '$') { dollar = i; continue; }
    if (c === '{') { open.push({ start: i, end: -1, param: dollar === i - 1, commas: [], kids: [] }); continue; }
    if (c === ',' && open.length) { open[open.length - 1].commas.push(i); continue; }
    if (c !== '}' || !open.length) continue;
    const g = open.pop();
    g.end = i;
    if (g.param || !braceGroupSized(text, g)) { for (const kid of g.kids) level().push(kid); continue; }
    if (spent && ++spent.groups > BRACE_COMMAND_GROUPS) throw new TooWide();
    if (order.push(g) > BRACE_GROUPS) return BRACE_OVERFLOW;
    level().push(g);
  }
  while (open.length) for (const kid of open.pop().kids) level().push(kid);
  if (!order.length) return null;
  const words = top.reduce((n, g) => capped(n * g.size), 1);
  if (spent && (spent.words += words) > BRACE_COMMAND_WORDS) throw new TooWide();
  return words > BRACE_CAP || words * text.length > BRACE_TEXT ? BRACE_OVERFLOW : { top, order };
}

/**
 * Is the closed pair `g` a group, and how many words does it make (`g.size`)? A comma group's alternatives are the
 * spans between its commas, each holding the groups inside it (`g.kids`, in order): an alternative makes the product
 * of its groups' sizes, the group the sum. A character sequence makes one word per character; a number names no
 * subcommand, so a numeric one makes two, its ends, which stand for it.
 */
function braceGroupSized(text, g) {
  if (g.commas.length) {
    g.alternatives = [];
    let from = g.start + 1;
    for (const at of [...g.commas, g.end]) { g.alternatives.push({ from, to: at, kids: [] }); from = at + 1; }
    let a = 0;
    for (const kid of g.kids) {
      while (kid.start > g.alternatives[a].to) a++;
      g.alternatives[a].kids.push(kid);
    }
    g.size = g.alternatives.reduce((n, alt) => capped(n + alt.kids.reduce((m, kid) => capped(m * kid.size), 1)), 0);
    return true;
  }
  const m = BRACE_RANGE.exec(text.slice(g.start + 1, g.end));
  if (!m) return false;
  if (m[3] !== undefined) {
    g.range = [m[3].codePointAt(0), m[4].codePointAt(0)];
    g.size = capped(Math.abs(g.range[1] - g.range[0]) + 1);
  } else {
    g.literals = [m[1], m[2]];
    g.size = 2;
  }
  return true;
}

/**
 * The words a brace expansion makes of `text`, raw (quotes still on), in the shell's order — null when it holds
 * none, BRACE_OVERFLOW as braceScan says. Every group is expanded once, after the groups inside it (braceScan's
 * order), so nothing recurses and no word is built past BRACE_CAP.
 */
function braceWords(text, spent = null) {
  const scan = braceScan(text, spent);
  if (scan === null || scan === BRACE_OVERFLOW) return scan;
  for (const g of scan.order) {
    if (g.range) {
      const [a, b] = g.range;
      const step = a <= b ? 1 : -1;
      g.words = [];
      for (let k = a; ; k += step) { g.words.push(String.fromCodePoint(k)); if (k === b) break; }
    } else g.words = g.literals || g.alternatives.flatMap((alt) => spliced(text, alt.from, alt.to, alt.kids));
  }
  return spliced(text, 0, text.length, scan.top);
}

/** The words of `text` from `from` to `to`, each group of `groups` (in order, inside that span) replaced by each of its words. */
function spliced(text, from, to, groups) {
  let words = [''];
  let at = from;
  for (const g of groups) {
    const lead = text.slice(at, g.start);
    words = words.flatMap((w) => g.words.map((x) => w + lead + x));
    at = g.end + 1;
  }
  const tail = text.slice(at, to);
  return words.map((w) => w + tail);
}

/**
 * A word holding `?`, `*` or `[` outside quotes and escapes: a pathname expansion the shell may turn into any name.
 * `closed`: a `[` counts only with a `]` after it, the bracket expression it opens (`ba[s]h`); without one it is the
 * character itself (`a.b[`, the test builtin's `[`).
 */
function globbed(text, closed = false) {
  const lastClose = closed ? text.lastIndexOf(']') : -1; // a `]` after a `[` is one before this: one scan, not one per `[`
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '$' && text[i + 1] === "'") { i = ansiC(text, i + 2).end; continue; }
    if (c === "'") { const e = text.indexOf("'", i + 1); if (e < 0) return false; i = e; continue; }
    if (c === '"') { for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++; continue; }
    if (c === '?' || c === '*' || (c === '[' && (!closed || lastClose > i))) return true;
  }
  return false;
}

/**
 * What the word in the subcommand's place names: `{ name, lead }` — `lead` the words its brace expansion puts
 * before the arguments (`tag{,x}` is `tag tagx`: `tagx` is the tag's first argument) — `{ unread: true }`, or `{}`
 * for a word that names none. A glob there is unread (`git c?mmit` commits once a file `commit` exists); so is a
 * brace expansion one of whose words is an option the walk never stepped over (`{-C,.}`), a glob, or a guarded
 * subcommand behind the first; otherwise the first word of the expansion is the subcommand (`{c,c}ommit` and
 * `com{m..m}it` are `commit`), an empty one dropped as bash drops it.
 */
function slotSubcommand(token) {
  const words = tokenBraces(token);
  if (words === BRACE_OVERFLOW) return { unread: true };
  if (!words) return globbed(token.text) ? { unread: true } : { name: subcommandOf(token) };
  const kept = words.filter((w) => unquote(w) !== '');
  // An option as git receives it, escapes off (1.16.0): `{\-C,.}` is `-C .`.
  if (kept.some((w) => unquote(w, true).startsWith('-') || globbed(w))) return { unread: true };
  const names = kept.map((w) => subcommandOf({ text: w }));
  if (names[0]) return { name: names[0], lead: kept.slice(1).map((text) => ({ text, quoted: false, separator: false })) };
  return names.some(Boolean) ? { unread: true } : {};
}

/**
 * A word that runs `xargs`, which hands the command after it arguments this command does not show; `xarg\s` too, and
 * `XARGS` (1.16.0: any case, as macOS's volume finds it); and one that opens a subshell, as pastWrappers reads a
 * wrapper there (1.17.0, fix round 1 of the release fix): `echo commit -m x | (xargs git)` commits in both shells (run
 * 2026-12-17).
 */
const isXargsWord = (token) => !token.separator && /(?:^|\/)xargs$/i.test(unquote(bare(token), true).replace(/^\(+/, ''));

/** xargs' short options that take a value, attached or as the next word (BSD and GNU); `-I` and `-J` name a placeholder. */
const XARGS_VALUED = new Set([...'adEIJLnPRSs']);
/** …and its long options that may take the next word as their value (GNU). */
const XARGS_VALUED_LONG = new Set(['--arg-file', '--delimiter', '--max-args', '--max-chars', '--max-procs', '--process-slot-var']);

/** The wrappers that run the word right after them, zsh's precommand words `noglob`, `nocorrect` and `-` among them (1.16.0). */
const RUNS_THE_NEXT_WORD = new Set(['builtin', 'command', 'sudo', 'time', 'nohup', 'noglob', 'nocorrect', '-']);

/**
 * The index of the word a run of wrappers at `j` runs — `env` and its `K=V` words, `nice` and its `-n N`, `timeout`
 * and its duration, `exec` and its options (pastExecOptions), and RUNS_THE_NEXT_WORD — or `j` itself: `xargs env git`
 * and `nice git commit` run git. A `(` glued to one is a subshell's, and a `--` behind one ends its options (1.16.0):
 * `(builtin eval …)` and `command -- eval …` run eval in bash 3.2, `x=1 noglob eval …` and `exec -- eval …` in zsh.
 * Any other option of theirs (`sudo -u x`, `nice -5`, `env -i`, `timeout -s KILL 5`) is where it stops. Each word is
 * read with its quotes and escapes off (1.16.0), as the wrapper receives it: `ex\ec eval …` and `exec -\c eval …` run
 * eval in zsh.
 */
function pastWrappers(tokens, j) {
  const word = (k) => (k < tokens.length && !tokens[k].separator ? unquote(tokens[k].text, true) : null);
  for (;;) {
    const name = word(j)?.replace(/^\(+/, '').replace(/^.*\//, '').toLowerCase(); // `ENV`, `/usr/bin/NICE` (1.16.0)
    if (name === 'env') for (j++; /^[A-Za-z_]\w*=/.test(word(j) ?? ''); j++);
    else if (name === 'nice') j += word(j + 1) === '-n' ? 3 : 1;
    else if (name === 'timeout') j += word(j + 1)?.startsWith('-') ? 1 : 2;
    else if (name === 'exec') j = pastExecOptions(word, j + 1);
    else if (RUNS_THE_NEXT_WORD.has(name)) j++;
    else return Math.min(j, tokens.length);
    if (word(j) === '--') j++;
  }
}

/**
 * Past the options of an `exec` whose next word is at `j` (1.16.0), `word` reading a word as pastWrappers does: bash
 * 3.2 and zsh 5.9 take `-c`, `-l` and `-a NAME`, apart or in one cluster, NAME the rest of the cluster or the next word
 * (`-a x`, `-ax`, `-cla x`; `-al` names `l`), up to `--` or the first word that is none — zsh then runs eval
 * (`exec -a x eval …`, `exec -cl eval …`). Any other letter is a usage error in both, which runs nothing: the walk
 * stops at its word, and at a NAME the command lacks.
 */
function pastExecOptions(word, j) {
  for (let option = word(j); option !== null && /^-[^-]/.test(option); option = word(++j)) {
    for (let k = 1; k < option.length; k++) {
      if (option[k] === 'a') { if (k === option.length - 1 && word(++j) === null) return j; break; }
      if (option[k] !== 'c' && option[k] !== 'l') return j;
    }
  }
  return j;
}

/**
 * Where git goes in the command whose words start at `at`: the index of its program word, past the words that leave
 * bash at command position (LEADS_A_COMMAND, an assignment) and the wrappers that run the word after them.
 */
function programWord(tokens, at) {
  let j = at;
  for (;;) {
    const lead = j < tokens.length && !tokens[j].separator ? unquote(tokens[j].text).replace(/^\(+/, '') : null;
    if (lead !== null && (!lead || LEADS_A_COMMAND.has(lead) || ASSIGNMENT_WORD.test(lead))) { j++; continue; }
    const k = pastWrappers(tokens, j);
    if (k === j) return j;
    j = k;
  }
}

/**
 * The command the xargs word at `at` runs: `{ program, replace }` — the index of its program word, past xargs' own
 * options and their values and the wrappers before it (pastWrappers: `xargs env git`, `xargs -n1 command git`), and
 * the placeholders xargs replaces in it (`-I {}`, `-J %`, GNU `-i` and `--replace`, `{}` by default). A wrapper with
 * an option pastWrappers does not read (`xargs sudo -u x git`, `xargs timeout -s KILL 5 git`) runs whatever comes
 * after it: the program is then the first git word after xargs, whatever precedes it. Every word is read with its
 * quotes and escapes off (1.16.0), as xargs and the wrapper receive it: `-\-replace`, `sudo \-u x git`. `start`: the
 * index of the first word past xargs' own options, where the curated rule reads the command xargs runs (bashWrites).
 * `replaced`: the one placeholder xargs replaces, its last `-I` or `-J`'s (fix round 3 of the release fix; run
 * 2026-12-17, macOS xargs, the line `hi`: `-Ia -Ib echo a b` prints `a hi`, `-Ib -Ia echo a b` and `-J b -Ia echo a b`
 * print `hi b`), which the curated rule reads: each placeholder read against each word xargs runs made `-Ia0 … -Ia7999
 * rm b0 … b7999` (107 KB) take 9.5 s. `joins`: that placeholder is a `-J`'s, which replaces only a word that is it, the
 * first such, and with none appends the names, as no placeholder does (fix round 4 of the release fix; run 2026-12-17,
 * macOS xargs, the line `hi`: `-J b echo xb` prints `xb hi`, `-J b echo b b` prints `hi b`, `-Ia -J b echo a` prints
 * `a hi`) — where a `-I` that no word holds hands nothing (`-Ia -Ib echo a` prints `a`).
 */
function xargsCommand(tokens, at) {
  const replace = [];
  let joins = false;
  let j = at + 1;
  for (; j < tokens.length && !tokens[j].separator; j++) {
    const t = unquote(tokens[j].text, true);
    if (t === '--') { j++; break; }
    if (t === '-' || !t.startsWith('-')) break;
    if (t.startsWith('--')) {
      if (t === '--replace' || t.startsWith('--replace=')) { replace.push(t.slice(10) || '{}'); joins = false; }
      else if (XARGS_VALUED_LONG.has(t)) j++;
      continue;
    }
    for (let k = 1; k < t.length; k++) {
      const c = t[k];
      if (c === 'i') { replace.push(t.slice(k + 1) || '{}'); joins = false; break; }
      if (c === 'e' || c === 'l') break; // a value attached or none
      if (!XARGS_VALUED.has(c)) continue;
      let value = t.slice(k + 1);
      if (!value && j + 1 < tokens.length && !tokens[j + 1].separator) value = unquote(tokens[++j].text, true);
      if ((c === 'I' || c === 'J') && value) { replace.push(value); joins = c === 'J'; }
      break;
    }
  }
  let program = pastWrappers(tokens, j);
  if (program > j && program < tokens.length && !tokens[program].separator && unquote(tokens[program].text, true).startsWith('-')) {
    for (let k = program; k < tokens.length && !tokens[k].separator; k++) if (isGitWord(tokens[k])) { program = k; break; }
  }
  const named = replace.filter(Boolean);
  return { program, replace: named, replaced: named.slice(-1), joins, start: j };
}

/**
 * A word as the shell hands it to git — its quotes and escapes off, `$'…'` decoded — with each expansion or
 * substitution in it, quoted or not, as one UNQUOTED_MARK: what it makes is not known. Where withExpansionsMarked keeps
 * a single-quoted span that holds a `$` as one mark, this keeps its text, so `-c 'core.pager=less $X'` still names its
 * key; and an escape outside quotes comes off, as the shell takes it off (`al\ias` is `alias`). Linear in the word.
 */
function shellWord(text) {
  let out = '';
  let double = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const end = expansionEnd(text, i);
    if (end >= 0) { out += UNQUOTED_MARK; i = end; continue; }
    if (c === '\\') {
      const e = text[++i] ?? '';
      // Inside double quotes a backslash escapes only these, and stays before anything else.
      if (double && !'"\\$`\n'.includes(e)) out += c + e;
      else if (e !== '\n') out += e;
      continue;
    }
    if (c === '"') { double = !double; continue; }
    if (double) { out += c; continue; }
    if (c === "'") {
      const close = text.indexOf("'", i + 1);
      const stop = close < 0 ? text.length : close;
      out += text.slice(i + 1, stop);
      i = stop;
    } else if (c === '$' && text[i + 1] === "'") {
      const a = ansiC(text, i + 2);
      out += a.value;
      i = a.end;
    } else if (c === '$' && text[i + 1] === '"') {
      double = true;
      i++;
    } else out += c;
  }
  return out;
}

/** The config sections a `-c` or `--config-env` key may not name (1.10.1): an alias renames a subcommand the guard would refuse, an include brings a file of them. */
const CONFIG_SECTIONS_REFUSED = new Set(['alias', 'include', 'includeif']);

/**
 * What a `-c` or `--config-env` value, as shellWord reads it, does to the invocation. Its key is the value up to its
 * first `=` — all of it where there is none: `-c alias.x` gives the key no value, which an alias cannot run (`git -c
 * alias.x x` answers `error: missing value for 'alias.x'` on 2.38.1 and 2.54), refused all the same — and its
 * section the key up to its first `.`, compared case-insensitively, as git compares it (`-c Alias.CI=commit`). CONFIG
 * for a section of CONFIG_SECTIONS_REFUSED; UNREAD_SUBCOMMAND when an expansion or a substitution stands in the key
 * (`-c "$X"`, `-c "$K=v"`), which the shell may make any key; false for every other key — `core.hooksPath`,
 * `core.pager` and `core.fsmonitor` included, which run a program for this one invocation, as the role could run it
 * itself.
 * `--config-env` ends its key at the LAST `=`, where `-c` ends it at the first: the section before the first `=` is
 * the same, or git refuses the key as invalid.
 */
function configKeyVerdict(value) {
  const eq = value.indexOf('=');
  const key = eq < 0 ? value : value.slice(0, eq);
  const dot = key.indexOf('.');
  if (CONFIG_SECTIONS_REFUSED.has((dot < 0 ? key : key.slice(0, dot)).toLowerCase())) return CONFIG;
  return key.includes(UNQUOTED_MARK) ? UNREAD_SUBCOMMAND : false;
}

/**
 * The subcommand of the `git` word at `at`, as `{ name, from }` — `from` is the
 * index its arguments start at — or null when the words after it name none.
 *
 * A SPACED VALUE MAY BE THE SUBCOMMAND INSTEAD, behind a value-less option this
 * guard has not heard of (`git --no-newflag commit`). So when the run ends on a
 * word that names no subcommand, the LAST value that names one is the
 * subcommand, and its arguments start right behind it — `git -c commit` is
 * refused, as the regex before 1.3.0 refused it.
 *
 * THE RUN STOPS AT A `git` WORD, even one in a value position (`git -c git …`):
 * that word is read as an invocation of its own from the same place, so no
 * subcommand behind it is missed, and no word is walked by two runs. Until
 * 1.3.0 a regex walked the run again from every `git` word inside it: `git -c `
 * ×4 000 took 2.4 s, and ×16 000 before a `; git commit` 8.9 s.
 *
 * A COMMAND SUBSTITUTION IS NOT READ HERE (1.9.0): what it prints may be the
 * subcommand. Unquoted, an empty one vanishes and the word behind it moves up
 * (`git $(echo) commit`, `git -C $(echo) . commit`); quoted, its output is the
 * subcommand (`git "$(printf commit)"`); in the git word, its output is split
 * into words of their own (`git$(printf ' commit')`). A word holding one
 * (SUBSTITUTED) as the git word, a global option or the subcommand is
 * UNREAD_SUBCOMMAND. As an option's value it marks the invocation `unread` and
 * the walk goes on, so a subcommand behind it is still named and its refusal is
 * its own (`git -C $(pwd) commit` commits); where none is, it is
 * UNREAD_SUBCOMMAND. forbidden refuses both. After the subcommand a
 * substitution is an argument like any other.
 *
 * A VARIABLE EXPANSION IS READ THE SAME WAY (SUBSTITUTED): `git $x commit`
 * commits when `x` is empty, `git "$x" -m y` when it holds `commit`. Two values
 * are read for what they are. One QUOTED WHOLE (withExpansionsMarked: no
 * UNQUOTED_MARK) behind an option KNOWN_VALUED, or glued behind `=`, can
 * neither vanish nor split: `-C "$DIR"`, `--git-dir="$D/.git"`, `-C
 * "$(pwd)"` and the literal `-C '$DIR'` are values, no mark. A value GLUED to its option (GLUED_OPTION:
 * `-C$(pwd)`, `-C$DIR`, `--git-dir=$(pwd)/.git`) is read as a detached one is,
 * `unread` where it can vanish or split — and `-C"$x"` can: empty, it is `-C`,
 * which takes the next word.
 *
 * A `-c` OR `--config-env` KEY IS READ ON THE WAY (1.10.1, configKeyVerdict), detached or glued, and the verdict goes
 * into `slot.config`, the first refusal standing: `git -c alias.ci=commit ci` commits. A detached value is read even
 * where the run stops at it — `-c alias.x=!git` ends like a git word, and that alias runs `git` with the words behind
 * it — and so is a glued option the run stops at (`--config-env=alias.x=git`). What the walk returns is unchanged.
 *
 * WHAT CLOSES THE COMMAND ENDS THE WALK (1.17.0): a word that stands behind a subshell's closing `)` is no word of
 * git's — tokenize puts a separator before it (CLOSED), and a spaced closer on the word before it — so `( echo commit
 * -m x | xargs git )`, `if true; then (echo commit -m x | xargs git -C "$(pwd)")fi` and `if true; then (echo commit -m
 * x | xargs git 2>&1)fi` commit in both shells, xargs handing git its subcommand (run 2026-12-17). Every word is read
 * without its closers (bare), and an escaped `)` is the word's own: `git -c a.b=x\) commit -m x` commits in both. A
 * `}` ends nothing here — bash hands it to git (`git -c a.b=x} commit -m x` commits in bash) — and zsh's reading,
 * where it does, is asked apart (zshReading).
 */
function subcommandAt(tokens, at, slot = {}) {
  slot.at = -1;
  slot.config = false;
  const holds = (k) => SUBSTITUTED.test(bare(tokens[k]));
  const braced = (k) => tokenBraces(tokens[k]) !== null;
  const quotedWhole = (k) => !withExpansionsMarked(bare(tokens[k])).includes(UNQUOTED_MARK);
  const readKey = (value, k) => {
    if (slot.config) return;
    slot.config = configKeyVerdict(value);
    slot.key = tokens[k].text;
  };
  // A `-c` or `--config-env=` option with its value glued on (`-calias.x=y`): the value is what follows the name.
  const readGlued = (k) => {
    const word = shellWord(bare(tokens[k]));
    if (word.startsWith('--config-env=')) readKey(word.slice('--config-env='.length), k);
    else if (word.startsWith('-c') && word.length > 2) readKey(word.slice(2), k);
  };
  if (holds(at) || braced(at)) return { name: UNREAD_SUBCOMMAND, from: at + 1, what: tokens[at].text };
  let j = at + 1;
  let fallback = -1;
  let unread = false;
  let what = ''; // the last word that made it `unread`
  const isWord = () => j < tokens.length && !tokens[j].separator && !isGitWord(tokens[j]);
  while (isWord()) {
    if (holds(j)) {
      const glued = withExpansionsMarked(bare(tokens[j]));
      if (!GLUED_OPTION.test(glued)) return { name: UNREAD_SUBCOMMAND, from: j + 1, what: tokens[j].text };
      // Only a value behind `=` is held whole by its quotes: `-C"$x"` empty is a bare `-C`.
      if (glued.includes(UNQUOTED_MARK) || !glued.startsWith('--')) { unread = true; what = tokens[j].text; }
      readGlued(j);
      j++;
      continue;
    }
    // A brace expansion before the subcommand may make several words of one: it is read in the subcommand's place.
    if (braced(j)) break;
    // Options and their values are read with the quotes and escapes off too: `git "-C" /x commit` and `git -\C /x
    // commit` are `git -C /x commit` (1.16.0, escapes).
    const text = unquote(bare(tokens[j]), true);
    if (GLOBAL_VALUED.test(text) && !GLOBAL_NO_VALUE.has(text)) {
      j++;
      if ((text === '-c' || text === '--config-env') && j < tokens.length && !tokens[j].separator) readKey(shellWord(bare(tokens[j])), j);
      // git takes the next word as the value whatever it opens with: `git -C -foo commit`.
      if (isWord()) {
        // A braced value may be several words, the subcommand among them: `git -C {.,commit} -m x`.
        if ((holds(j) && !(KNOWN_VALUED.has(text) && quotedWhole(j))) || braced(j)) { unread = true; what = tokens[j].text; }
        else if (subcommandOf(tokens[j])) fallback = j;
        j++;
      }
    } else if (GLOBAL_FLAG.test(text) || GLOBAL_NO_VALUE.has(text)) {
      readGlued(j);
      j++;
    } else break;
  }
  if (j < tokens.length && !tokens[j].separator && isGitWord(tokens[j])) readGlued(j);
  if (isWord()) {
    slot.at = j;
    const read = slotSubcommand(tokens[j]);
    if (read.unread) return { name: UNREAD_SUBCOMMAND, from: j + 1, what: tokens[j].text };
    if (read.name) return { name: read.name, from: j + 1, unread, what, lead: read.lead };
  }
  if (fallback >= 0) return { name: subcommandOf(tokens[fallback]), from: fallback + 1, unread, what };
  return unread ? { name: UNREAD_SUBCOMMAND, from: j, what } : null;
}

/**
 * The subcommand a word names, or null — read with its quotes and escapes off, as
 * git receives it (`git "commit"`, `git co"mm"it`, `git $'commit'`, and since
 * 1.16.0 `git comm\it`), and the closing parentheses of a subshell off (`(git
 * tag)`). Compared as written otherwise: git refuses `COMMIT`.
 *
 * A word holding a brace is read BY PREFIX with its braces off: both shells
 * expand `commit{,}` to `commit commit` and `tag{,x}` to `tag tagx`, and git
 * takes the first word as its subcommand, so `commit{,}`, `{commit,}` and
 * `comm{it,}` are `commit` and `tag{,x}` is `tag` (SUBCOMMAND_BRACED). A plain
 * word is the exact subcommand still: `commit.mjs` is none.
 */
function subcommandOf(token) {
  const word = token.shut === undefined ? closed(unquote(token.text, true)) : unquote(bare(token), true);
  const sub = /[{}]/.test(word) ? SUBCOMMAND_BRACED.exec(word.replace(/[{}]/g, '')) : SUBCOMMAND.exec(word);
  return sub ? sub[1] : null;
}

/**
 * Every `git … <subcommand>` in the words, each with its ARGUMENTS: the words
 * after the subcommand, up to the next separator. A `git` word with no
 * subcommand behind it (`git tag x-git`) is an argument like any other. One that
 * starts an invocation of its own is too, and so is everything up to and
 * including ITS subcommand — git hands those words to the first invocation
 * (`git checkout git -b tag` creates `tag` from a ref called `git`) — but the
 * words after that subcommand are the new invocation's alone.
 *
 * An invocation behind an `xargs` word in the same command is marked `xargs`:
 * the arguments that decide it arrive on xargs' input, not in the command. One
 * whose global option took a substitution as its value is marked `unread`
 * (subcommandAt).
 *
 * That cut is what keeps the whole scan linear in the command's length however
 * many invocations it holds: every word is read at most twice, once by a
 * subcommandAt run and once here. Until 1.3.0 each invocation copied every word
 * up to the next separator, and 32 000 of them in one command ran V8 out of heap
 * before the refusal was written. One thing it costs: `git tag git tag -l`,
 * which git reads as one listing, is refused as a tag called `git`.
 *
 * A `-c` or `--config-env` key the walk refused (subcommandAt's `slot.config`)
 * is a call of its own, `{ name: null, args: [], config }`: it names no
 * subcommand and takes no argument, so every word is collected where it was.
 * `what` is the word that left a call unread, for the refusal to name (notRead);
 * `handed` says that xargs hands git that word.
 */
function invocations(tokens) {
  const calls = [];
  let call = null; //    the invocation whose arguments are being collected
  let xargs = false; //  an `xargs` word earlier in this command
  let fed = null; //     the command that xargs word runs (xargsCommand)
  let program = programWord(tokens, 0); // where git goes in this command (isGitWord)
  const collect = (from, to) => {
    for (let k = from; k < to; k++) if (call) call.args.push(tokens[k]);
  };
  for (let i = 0; i < tokens.length;) {
    if (tokens[i].separator) { call = null; xargs = false; fed = null; i++; program = programWord(tokens, i); continue; }
    const slot = {};
    const atProgram = i === program || (fed !== null && fed.program === i);
    let found = isGitWord(tokens[i], atProgram) ? subcommandAt(tokens, i, slot) : null;
    if (slot.config) calls.push({ name: null, args: [], config: slot.config, what: slot.key });
    // The git xargs runs, with no subcommand of its own or the placeholder in its place: xargs hands it one.
    if (!found && fed && fed.program === i && isGitWord(tokens[i], true)
      && (slot.at < 0 || fed.replace.some((r) => unquote(tokens[slot.at].text, true).includes(r)))) {
      found = { name: UNREAD_SUBCOMMAND, from: i + 1, handed: true };
    }
    if (!found) {
      if (isXargsWord(tokens[i])) { xargs = true; fed = xargsCommand(tokens, i); }
      collect(i, i + 1);
      i++;
      continue;
    }
    collect(i, found.from); // the `git` word, its options and its subcommand
    call = { name: found.name, args: [...(found.lead || [])], xargs, unread: found.unread === true, what: found.what, handed: found.handed };
    calls.push(call);
    i = found.from;
  }
  return calls;
}

/**
 * `git tag` flags that WRITE a tag: annotate (`-a`), sign (`-s`, `-u <key>`),
 * force (`-f`), delete (`-d`), and the three that supply or groom a message and
 * so imply `-a` — `-m`, `-F`/`--file` and `--cleanup`.
 */
const TAG_WRITE_SHORT = new Set([...'adFfmsu']);
const TAG_WRITE_LONG = new Set(['--annotate', '--cleanup', '--delete', '--file', '--force', '--local-user', '--message', '--sign']);

/**
 * …and the flags that SELECT a listing or a verify mode. Given one of these, the
 * tag name beside it is a pattern or a tag that already exists — `git tag v1
 * --list` lists, it does not create — so it is the mode that decides, not the
 * position of the name. `--format` and `--sort` are NOT here: they decorate a
 * listing without selecting one, and `git tag v1 --format=x` creates `v1`.
 */
const TAG_READ_SHORT = new Set([...'lnv']);
const TAG_READ_LONG = new Set(['--contains', '--list', '--merged', '--no-contains', '--no-merged', '--points-at', '--verify', '--with', '--without']);

/**
 * The options that take a VALUE, whichever way it is written. Attached (`=`, or
 * the rest of a short run) needs nothing; a value that arrives as the NEXT WORD
 * has to be stepped over, or `git tag --sort refname` reads as a tag called
 * `refname` and a listing is blocked as a creation. `-n` is not here: its count
 * is only ever attached (`-n5`), and a bare `-n` swallowing the next word would
 * hide a real name. Nor are `--column` and `--color`, for the same reason: git
 * takes their value attached only (`--column=always`), so `git tag --column
 * always` creates a tag called `always` — measured on git 2.38.1.
 */
const TAG_VALUE_SHORT = new Set([...'mFu']);
const TAG_VALUE_LONG = new Set([
  '--cleanup', '--contains', '--format', '--local-user',
  '--merged', '--no-contains', '--no-merged', '--points-at', '--sort',
]);

/**
 * Does this `git tag` write? A write flag always does. Otherwise a positional
 * argument is the tag to CREATE, unless a listing/verify flag turned it into a
 * pattern — listing tags is how an agent finds the last release, and blocking
 * that helps nobody. An option neither set has heard of (`--create-reflog`,
 * `--no-sign`, `--end-of-options`, `--format`, `--sort`) selects no listing
 * mode, so the name behind it is still a name; so is everything after a bare
 * `--`, and so is anything that arrived inside quotes. An option's own value is
 * never a name, whether it came attached or as the next word.
 */
function tagWrites(args) {
  let write = false;
  let reads = false;
  let names = false;
  let afterSeparator = false;
  let takesValue = false;
  for (const { text: written, quoted } of args) {
    const text = unquote(written, true); // as git receives it (1.16.0): `--for\mat -l v1` is `--format -l`, which tags v1
    if (afterSeparator) { names = true; continue; }
    if (takesValue) { takesValue = false; continue; } // the previous option's value
    if (quoted) { names = true; continue; }
    if (text === '--') { afterSeparator = true; continue; }
    if (text === '-' || !text.startsWith('-')) { names = true; continue; }
    if (text.startsWith('--')) {
      const eq = text.indexOf('=');
      const name = eq < 0 ? text : text.slice(0, eq);
      if (TAG_WRITE_LONG.has(name)) write = true;
      else if (TAG_READ_LONG.has(name)) reads = true;
      if (eq < 0 && TAG_VALUE_LONG.has(name)) takesValue = true;
      continue;
    }
    // A short run is a cluster: `-am` is `-a -m`, and `-n5` is `-n` with a count.
    // A letter that takes a value ends the run — the rest of the token is that
    // value (`-mmessage`), and a letter sitting last takes the next word.
    for (let k = 1; k < text.length; k++) {
      const ch = text[k];
      if (TAG_WRITE_SHORT.has(ch)) write = true;
      else if (TAG_READ_SHORT.has(ch)) reads = true;
      if (TAG_VALUE_SHORT.has(ch)) { takesValue = k === text.length - 1; break; }
    }
  }
  return write || (names && !reads);
}

/**
 * `git rebase` writes in every form but the ones that UNDO or explain, and
 * those may sit anywhere among the arguments: `--abort` is the recovery an
 * agent stuck mid-rebase needs, `--quit` drops the rebase state, and
 * `--help`/`-h` only print. `--continue` and `--skip` each create a commit, and
 * a bare `git rebase` starts one.
 *
 * WHERE THE WORD SITS DECIDES WHAT IT IS, which is why this reads the arguments
 * the way tagWrites does rather than asking whether `--abort` occurs. An option
 * that takes a VALUE takes the next word whatever it looks like: `git rebase
 * --exec --abort main` is a rebase whose exec command is `--abort` — git 2.38.1
 * replays the commit, answers `error: cannot run --abort`, and leaves the
 * repository in `.git/rebase-merge`. The same for `-x`, for the last letter of
 * a short cluster (`-qx --abort main`), for `--onto`, `--strategy`/`-s` and
 * `--strategy-option`/`-X`, and for the attached `--exec=--abort` form, whose
 * token was never the bare word anyway. And after a bare `--` every token is a
 * POSITIONAL: `git rebase -- --abort` hands `--abort` to git as the upstream
 * (`fatal: invalid upstream '--abort'`), which is a rebase it tried to start.
 *
 * `-S`/`--gpg-sign` is NOT a value-taking option here, though it was until
 * 0.3.4: its key-id is optional and git takes it attached only (`-Skeyid`,
 * `--gpg-sign=keyid`), so the word behind it was never its value — and reading
 * one cost the coder `git rebase -S -h`, a command that prints usage and writes
 * nothing. `git rebase -q --abort` is the same usage error (an action option
 * must be the WHOLE argument list), and both keep passing: nothing is written
 * either way.
 */
const REBASE_READS = new Set(['--abort', '--quit', '--help', '-h']);

/**
 * The rebase options whose value arrives as the NEXT WORD. Short letters are
 * read inside a cluster, so a value-taking letter ends the run exactly as it
 * does in tagWrites: the rest of the token is that value (`-xcmd`), and a
 * letter sitting last takes the word after it.
 *
 * `--whitespace`, `--empty` and `-C` were MEASURED into this set for 0.3.4 (git
 * 2.38.1): each answers `git rebase <option> --abort main` by complaining about
 * the value it was handed — `fatal: Invalid whitespace option: '--abort'`,
 * `fatal: unrecognized empty type '--abort'`, ``fatal: switch `C' expects a
 * numerical value`` — so the word behind them is a value and never the abort it
 * spells. None of the three aborts anything.
 */
const REBASE_VALUE_SHORT = new Set([...'xsXC']);
const REBASE_VALUE_LONG = new Set(['--empty', '--exec', '--onto', '--strategy', '--strategy-option', '--whitespace']);

/**
 * …and the short options whose value is OPTIONAL and only ever ATTACHED: git's
 * parse-options hands one the whole rest of the token and never the next word,
 * so `-SABC` is `--gpg-sign=ABC`. Such a letter ENDS the cluster scan without
 * taking a value — the letters behind it are the key, not more flags: `-SABC`
 * read on past the `S` cost the coder `git rebase -SABC -h`, where the `C` of
 * the key was taken for `-C` and the `-h` behind it for its numeric value.
 */
const REBASE_ATTACHED_SHORT = new Set([...'S']);

/**
 * The value-taking options an ABBREVIATION spells. git accepts any unambiguous
 * prefix of a long option, and the prefix takes the same value the full name
 * does: `git rebase --ex --abort main` is `--exec --abort main`. Two letters and
 * up behind the dashes (`--ex` and longer), because that is where an
 * abbreviation somebody typed on purpose starts; an ambiguous one git would
 * refuse costs nothing to over-block, since the command it refuses writes
 * nothing.
 */
const rebaseTakesValue = (name) => REBASE_VALUE_LONG.has(name)
  || (name.length >= 4 && [...REBASE_VALUE_LONG].some((full) => full.startsWith(name)));

/** The characters a pattern reads (globPattern): quoted or escaped in a word, each is kept behind a backslash (unquote's `pattern`). */
const PATTERN_CHARS = '\\*?[]-!^';
function asWritten(text) {
  return text;
}
function literalInPattern(text) {
  let out = '';
  for (const c of text) out += PATTERN_CHARS.includes(c) ? `\\${c}` : c;
  return out;
}

/**
 * A token's text with its QUOTING removed — what the shell hands git.
 *
 * QUOTING STARTS WHEREVER IT STARTS. `"--exec"`, `--'exec'` and `--ex"ec"` are
 * the same one word by the time git sees it, and only the first of them opens
 * with a quote: reading the other two as unknown options is what let `git
 * rebase --ex"ec" --abort main` — a rebase whose exec command is `--abort` —
 * pass until 0.3.4. A quote character INSIDE a span opened by the other one is
 * a literal character (`"it's"` is `it's`), exactly as tokenize reads them.
 *
 * `$'…'` comes off decoded (ansiC: `$'commit'` and `$'comm\151t'` are
 * `commit`, `$'it\'s'` is `it's`), and `$"…"` as `"…"` does. Inside `"…"` a
 * backslash before `"`, `\`, `$` or a backquote is taken off, and a
 * backslash-newline goes whole. Outside quotes an escape stays as written —
 * save with `escapes`, below — and opens nothing: `\"` is no quote.
 * But an escaped QUOTE CHARACTER comes off (1.9.0): `\'` is `'` and `\"` is `"`,
 * as the shell hands them on, so `'\''` — the standard way to put a quote in a
 * single-quoted word — re-reads as the quote it stands for: `sh -c 'sh -c
 * '\''git commit'\'''` runs `sh -c 'git commit'`.
 *
 * With `escapes` (1.16.0) every escape outside quotes comes off, its character
 * kept: the word as the first shell hands it to a second one, which is how a
 * word is read again as a command line (tokenize's spans): `git\ commit` is the
 * line `git commit`; and how the git word, its global options and the
 * subcommand are compared (gitWordText, subcommandAt, subcommandOf): `g\it
 * comm\it` commits — and every other word that decides a refusal (1.16.0): the
 * options the WRITES_BY_ARGUMENTS readers compare (`git reset -\-hard`), a
 * wrapper and its options (pastWrappers), xargs' words (xargsCommand), a
 * redirection's target and the words of simpleCommands. Where an escape
 * changes what the shell reads, the word is read as written: an assignment
 * or a reserved word escaped is neither (programWord: `x\=1 eval …` runs a
 * command named `x=1`).
 *
 * With `pattern` too (1.16.0), the word as the shell matches it against names
 * (globPattern): each character a pattern reads (PATTERN_CHARS) that came
 * quoted or escaped stays behind a backslash, literal — `b[a\]]cklog.md` and
 * `b[a']']cklog.md` hold the set `a` and `]` (run, bash 3.2 and zsh 5.9),
 * where the word itself reads `b[a]]cklog.md`.
 *
 * `reading` (1.17.0) is how its ANSI-C spans are decoded where the shells part
 * (ansiC): cut at a NUL unless a caller asks for another (otherLines).
 */
function unquote(text, escapes = false, pattern = false, reading = NUL_ENDS) {
  const lit = pattern ? literalInPattern : asWritten;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      const e = text[i + 1];
      out += e === undefined ? lit(c) : escapes || e === "'" || e === '"' ? lit(e) : c + e;
      i++;
      continue;
    }
    if (c === '$' && text[i + 1] === '$') { out += '$$'; i++; continue; }
    if (c === '$' && text[i + 1] === "'") {
      const a = ansiC(text, i + 2, reading);
      out += lit(a.value);
      i = a.end;
      continue;
    }
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      const stop = end < 0 ? text.length : end;
      out += lit(text.slice(i + 1, stop));
      i = stop;
      continue;
    }
    if (c === '"' || (c === '$' && text[i + 1] === '"')) {
      for (i += c === '$' ? 2 : 1; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\' && '"\\$`\n'.includes(text[i + 1] ?? ' ')) {
          i++;
          if (text[i] !== '\n') out += lit(text[i]);
          continue;
        }
        out += lit(text[i]);
      }
      continue;
    }
    out += c;
  }
  return out;
}

/**
 * THE OTHER READINGS OF A LINE (1.17.0). `line` is `words` as a program is handed them, quotes and escapes off and
 * joined by one space: an ANSI-C NUL ends its word there, so `sh -c $'echo \0; x'` runs `echo` alone. The same words
 * are a longer line where a shell reads them on (ansiC, THE OTHER READINGS): as bash 3.2 keeps a `\u`, a `\U`, a
 * digitless `\x` or an escape it does not know (AS_WRITTEN), and as zsh reads a text its NUL stands in
 * (NUL_ENDS_A_WORD). Each such line that differs from `line` is handed back, once, to be read as `line` is (tokenize's
 * `others`). Words holding no `$'` have none, and no span is decoded twice for them.
 *
 * `sh -c $'echo \x00; git commit -m x'` runs nothing in either shell and is refused for its second line: the guard
 * does not know that `sh` is a program. `sh() { eval "$2"; }` ahead of it makes the same word a text zsh reads on,
 * and commits (run 2026-12-16).
 *
 * AS EACH SHELL DECODES ITS CONTROL ESCAPES, three lines more (run 2026-12-17, bash 3.2.57 and zsh 5.9; ansiC,
 * AS_BASH and AS_ZSH), each handed back where it differs from the ones before it:
 *   - bash 3.2's, AS_WRITTEN with its `\c` decoded: `sh -c $'echo # \cjgit commit -m x'` commits on the line behind
 *     the comment, and `sh -c $'git\cicommit -m x'` behind the tab.
 *   - zsh's as it hands the words to a program, its `\C` and `\M` decoded: each word ends at its first NUL, the text
 *     behind the span that made it included — `sh -c $'git stash\C@ list'` and `sh -c $'git stash\0'" list"` stash.
 *   - zsh's as it reads the words on. Its NUL is a character of the text and ends nothing: behind one a quote opens,
 *     a backquote and a `$(` run (`` eval $'echo \0`git commit -m x`' `` commits), and the word that holds it reaches
 *     a program cut there, wherever the word's quotes end it (`eval $'echo \0; git "stash\0 list"'` stashes). So the
 *     line is handed back with its NULs standing, and the reading of that line ends each word at its NUL (forbidden).
 *     Where nothing from the character before the first NUL on is a quote, a backslash, a `$`, a backquote, a brace
 *     or a bracket (NUL_WORD_IS_READ), each NUL's word is plain to its end and is dropped here instead (NUL_WORD):
 *     the same line NUL_ENDS_A_WORD makes of a plain word, handed back once.
 * A word that holds a NUL of its own — a line zsh reads on, read a level down — has the last two as well.
 *
 * AND AS BASH READS WHAT ZSH WROTE, one line more (same run): a bash that reads its commands from a pipe or a
 * here-string drops each NUL and reads the two sides as one text — in zsh, `echo $'git sta\0sh' | sh` and `sh
 * <<<$'git comm\0it -m x'` stash and commit. So zsh's line with its NULs taken out is handed back as well, where one
 * stands inside a word. Under a plain NUL (above) that line is the dropped one up to the word the first NUL stands
 * in, and only its end is handed back: from the `;` or the newline before that word, when nothing between the two is
 * a character of NUL_WORD_IS_READ and no backslash stands before it — a command of its own to the shell, whatever
 * came before it. The cost, accepted: such an end is read outside a comment or a heredoc body it stood in.
 * `eval`'s words (`evaled`) have that line only where a pipe or a redirection stands in them, in the command or in a
 * text around it (PIPES_OR_REDIRECTS): the shell that decoded them reads them itself — `eval $'gi\x00t commit -m x'`
 * runs `gi` in both — and only what an `echo` among them writes can reach a bash: in zsh, `eval $'echo git sta\0sh
 * | sh'` and `eval $'echo git sta\0sh' | sh` stash. The pipe may be one the shell makes of an expansion among those
 * words, written nowhere: the caller reads that too (forbidden's `piped`, MAY_MAKE_A_PIPE).
 */
const NUL_WORD_IS_READ = /['"`$\\{}[\]]/;
const NUL_WORD = /\0[^ \t\n;&|<>()]*/g;
/** Where a command ends and the next begins, for the end of a line that is handed back alone (otherLines). */
const ENDS_A_COMMAND = ';\n';
/** What takes a builtin's output to another reader: a pipe, a redirection, a here-string, a process substitution. */
const PIPES_OR_REDIRECTS = /[|<>]/;
/**
 * …and what a shell may make one of before the text is read again (1.17.0): the pipe need not stand in the command.
 * zsh joins eval's words after it has expanded them, and reads the pipe an expansion left there as one — `x=$'\x7c';
 * eval $'echo git sta\0sh' $x sh` stashes, and so does each of these in that place (run 2026-12-17, zsh 5.9): `"$x"`,
 * `${x}`, `$1`, `"$(echo $'\x7c')"`, a backquoted `printf`; a glob over a file named `|` (`?`, `[^a-z]`, and `^mark`
 * under `extendedglob`); the brace range `{~..y}`, which holds `}`, `|` and `{`; a named directory (`hash -d
 * p=$'\x7c'`, `~p`); and `=zzq`, the path of a command in a directory named `a|sh;`. So a `$` that opens no `$'…'`, a
 * backquote, a glob character, a brace, a `~`, a `^` and an `=` that starts a word count as a pipe would, wherever
 * they stand in the text, quoted or not: what is not known is refused only where a write is spelled out.
 */
const MAY_MAKE_A_PIPE = /[`*?[{~^]|\$(?!')|(?:^|[ \t\n;&(])=/;

function otherLines(words, line, evaled = false) {
  const lines = [];
  if (!words.some((word) => word.includes("$'") || word.includes('\0'))) return lines;
  const hand = (other) => { if (other !== line && !lines.includes(other)) lines.push(other); };
  for (const reading of [AS_WRITTEN, NUL_ENDS_A_WORD, AS_BASH]) hand(words.map((word) => unquote(word, true, false, reading)).join(' '));
  const asZsh = words.map((word) => unquote(word, true, false, AS_ZSH));
  hand(asZsh.map((word) => word.split('\0', 1)[0]).join(' '));
  const text = asZsh.join(' ');
  const nul = text.indexOf('\0');
  const read = nul < 0 || NUL_WORD_IS_READ.test(text.slice(Math.max(nul - 1, 0)));
  const dropped = read ? text : text.replace(NUL_WORD, '');
  hand(dropped);
  if (nul < 0 || (evaled && !PIPES_OR_REDIRECTS.test(text))) return lines;
  const glued = text.replaceAll('\0', '');
  if (read) hand(glued);
  else if (glued !== dropped) {
    let from = nul;
    while (from > 0 && !ENDS_A_COMMAND.includes(text[from - 1]) && !NUL_WORD_IS_READ.test(text[from - 1])) from--;
    hand(from > 0 && ENDS_A_COMMAND.includes(text[from - 1]) && text[from - 2] !== '\\' ? text.slice(from).replaceAll('\0', '') : glued);
  }
  return lines;
}

/**
 * Does this `git rebase` write? Only an undo or an explain flag standing on its
 * OWN account says no: one that arrived inside quotes is text, one sitting in an
 * option's value position is that value, and one behind a `--` is a positional.
 *
 * QUOTING HIDES AN ACTION WORD AND NOTHING ELSE. The quotes come off every
 * token before it is classified, wherever in it they sit, so `"--exec"`,
 * `--'exec'` and `--ex"ec"` all take the next word exactly as the bare form
 * does; it is only the ACTION words — `--abort` and the rest of REBASE_READS —
 * that a token carrying any quoting at all cannot be, because quoting is how
 * `--exec 'echo --abort now'` says the word is data. A recovery flag spelled
 * with quotes in it is refused rather than guessed at: that costs a command an
 * agent can retype, where the other reading costs a rebase that ran.
 *
 * The git word and the subcommand, by contrast, are read unquoted (isGitWord,
 * subcommandAt): quoting them changes nothing about what runs, so quotes there
 * hide nothing. The action flags are not, because for them quoting is the one
 * way a command says a word is data, and reading them unquoted would let a
 * quoted `--abort` pass a rebase that writes.
 */
function rebaseWrites(args) {
  let afterSeparator = false;
  let takesValue = false;
  for (const { text } of args) {
    if (afterSeparator) continue; //                    a positional, however it is spelled
    if (takesValue) { takesValue = false; continue; } // the previous option's value
    const token = unquote(text, true); // escapes off too (1.16.0): `--ex\ec` takes the next word, as `--exec` does
    // `token === text` is exactly "this token carried no quote character and no
    // escape", which is what an action word has to be; everything else is data.
    if (token === text && REBASE_READS.has(token)) return false;
    if (token === '--') { afterSeparator = true; continue; }
    if (token === '-' || !token.startsWith('-')) continue;
    if (token.startsWith('--')) {
      // An attached value (`--exec=--abort`) needs no skip: the token is not the
      // bare word, so nothing behind it was ever a candidate.
      if (!token.includes('=') && rebaseTakesValue(token)) takesValue = true;
      continue;
    }
    for (let k = 1; k < token.length; k++) {
      const ch = token[k];
      if (REBASE_ATTACHED_SHORT.has(ch)) break; //     the rest of the token is its key, and the next word is not
      if (REBASE_VALUE_SHORT.has(ch)) { takesValue = k === token.length - 1; break; }
    }
  }
  return true;
}

/**
 * `git branch` CREATES a branch whenever it is handed a name and no mode that
 * takes an existing one: a listing (`-l`/`--list`, or a filter that implies one —
 * `--contains`, `--no-contains`, `--merged`, `--no-merged`, `--points-at`),
 * `--show-current`, `--edit-description` or `--unset-upstream`. Every other flag leaves a name a name — `-q`, `-v`, `-t`,
 * `--no-track`, `--create-reflog`, one git has never heard of — and so does a
 * bare `--`: measured on git 2.38.1, `git branch -v x` and `git branch -- x`
 * each create `x`. A branch that exists MOVES under rename (`-m`/`-M`/`--move`),
 * copy (`-c`/`-C`/`--copy`), force-reset (`-f`/`--force`) or a new upstream
 * (`-u`/`--set-upstream-to`), and goes under a delete (`-d`/`-D`/`--delete`, a
 * write since 1.19.0: a branch is the session's to drop, merged or not, `-dr`'s
 * remote-tracking one too), whatever mode sits beside them.
 */
const BRANCH_WRITE_SHORT = new Set([...'cCdDfmMu']);
const BRANCH_WRITE_LONG = new Set(['--copy', '--delete', '--force', '--move', '--set-upstream-to']);
const BRANCH_MODE_SHORT = new Set([...'l']);
const BRANCH_MODE_LONG = new Set([
  '--contains', '--edit-description', '--list', '--merged', '--no-contains', '--no-merged',
  '--points-at', '--show-current', '--unset-upstream',
]);

/**
 * …and the options whose value may arrive as the NEXT WORD, which is then never
 * a name: `git branch --sort refname x` creates `x` and nothing called
 * `refname`. `--color`, `--column` and `--abbrev` are not here — git takes
 * their value attached only, as it does for `tag`, so the word behind one of
 * them is a name.
 */
const BRANCH_VALUE_SHORT = new Set([...'u']);
const BRANCH_VALUE_LONG = new Set(['--contains', '--format', '--merged', '--no-contains', '--no-merged', '--points-at', '--set-upstream-to', '--sort']);

/**
 * Does this `git branch` write? Read the way tagWrites reads a tag — a write flag
 * always does, and otherwise a name does unless a mode took it — except that
 * the quotes and escapes come off every word first (unquote), as they do in
 * rebaseWrites, because the shell hands git `-m` for `"-m"` and `--sort` for
 * `--sor\t` (1.16.0). A short run is a cluster (`-qm` is `-q -m`), and `-u`
 * ends it: the rest of the word is its value, and sitting last it takes the
 * next word.
 */
function branchWrites(args) {
  let write = false;
  let mode = false;
  let names = false;
  let afterSeparator = false;
  let takesValue = false;
  for (const { text } of args) {
    if (takesValue) { takesValue = false; continue; } // the previous option's value
    const token = unquote(text, true); // `--sor\t -l x` sorts by `-l` and creates `x`
    if (afterSeparator || token === '-' || !token.startsWith('-')) { names = true; continue; }
    if (token === '--') { afterSeparator = true; continue; }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      const name = eq < 0 ? token : token.slice(0, eq);
      if (BRANCH_WRITE_LONG.has(name)) write = true;
      else if (BRANCH_MODE_LONG.has(name)) mode = true;
      if (eq < 0 && BRANCH_VALUE_LONG.has(name)) takesValue = true;
      continue;
    }
    for (let k = 1; k < token.length; k++) {
      const ch = token[k];
      if (BRANCH_WRITE_SHORT.has(ch)) write = true;
      else if (BRANCH_MODE_SHORT.has(ch)) mode = true;
      if (BRANCH_VALUE_SHORT.has(ch)) { takesValue = k === token.length - 1; break; }
    }
  }
  return write || (names && !mode);
}

/**
 * `git checkout` and `git switch` create a branch only by a FLAG: `-b`/`-B`,
 * `--orphan` and `-t`/`--track` for checkout (`-t origin/feat` creates `feat`);
 * `-c`/`-C`, `--create`, `--force-create`, `--orphan` and `-t`/`--track` for
 * switch.
 */
const CHECKOUT_CREATES = { short: new Set([...'bBt']), long: new Set(['--orphan', '--track']) };
const SWITCH_CREATES = { short: new Set([...'cCt']), long: new Set(['--create', '--force-create', '--orphan', '--track']) };

/**
 * Does this `git checkout` / `git switch` create a branch? The flag counts
 * wherever it sits (`checkout -q -b feat`), inside a short cluster (`-qb`), with
 * the name attached (`-bfeat`), with a value after `=` (`--track=direct`), and
 * quoted or escaped (`"-b"` and `\-b` reach git as `-b`, 1.16.0) — but not
 * behind a bare `--`, where every word is a path. The letters that take a value
 * here are the creating ones, so a cluster that holds one creates, and no letter
 * before it can hide it.
 *
 * A NAME ALONE CREATES NOTHING, and that includes a residual kept on purpose:
 * where only `origin/main` exists, `git checkout main` makes a local `main` by
 * git's guess. It stays allowed — checking out a branch is how a role reads the
 * tree, and a local branch that tracks a remote one that already exists starts
 * no new line of history.
 */
const createsBranch = ({ short, long }) => (args) => {
  for (const { text } of args) {
    const token = unquote(text, true); // `--orph\an x` is `--orphan x`
    if (token === '--') return false; //                     paths from here on
    if (token === '-' || !token.startsWith('-')) continue; // a branch, a commit or `-`, the previous branch
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (long.has(eq < 0 ? token : token.slice(0, eq))) return true;
      continue;
    }
    for (let k = 1; k < token.length; k++) if (short.has(token[k])) return true;
  }
  return false;
};

/**
 * `git reset` MODES that rewrite the working tree to a commit — HEAD's, or the
 * one named, which the branch then moves to. The tree matches that commit after
 * one, so `git status --porcelain` reads clean: work thrown away or a moved
 * HEAD leaves nothing for the session's check to see. The other modes — plain,
 * `--soft`, `--mixed`, `reset <commit> -- <path>` — leave the tree alone and
 * stay allowed: given a commit they move the branch too, but what the commits
 * held then shows in `git status` as changes.
 */
const RESET_REWRITES_TREE = new Set(['--hard', '--merge', '--keep']);

/**
 * Does this `git reset` rewrite the tree? A mode flag does, anywhere before a bare `--`; behind it every word is a path.
 * Each word is read with its quotes and escapes off (1.16.0), as git receives it: `-\-hard` and `--har\d` are `--hard`.
 */
function resetWrites(args) {
  for (const { text } of args) {
    const token = unquote(text, true); // `-\-hard` is `--hard`
    if (token === '--') return false;
    if (RESET_REWRITES_TREE.has(token)) return true;
  }
  return false;
}

/**
 * Does this `git symbolic-ref` write? With ONE name it reads what that name
 * points at (`git symbolic-ref --short HEAD`); with two it points the first at
 * the second (`git symbolic-ref HEAD refs/heads/x` moves HEAD, and the tree does
 * not change), and `-d`/`--delete` deletes it. `-m` takes the reason as its
 * value, attached or as the next word — the last letter of a short cluster as
 * elsewhere — and a bare `--` leaves every word after it a name. Each word is
 * read with its quotes and escapes off (1.16.0): `--del\ete` is `--delete`.
 */
function symbolicRefWrites(args) {
  let names = 0;
  let afterSeparator = false;
  let takesValue = false;
  for (const { text } of args) {
    if (takesValue) { takesValue = false; continue; } // the previous option's value
    const token = unquote(text, true); // `--del\ete` is `--delete`
    if (afterSeparator || token === '-' || !token.startsWith('-')) { names++; continue; }
    if (token === '--') { afterSeparator = true; continue; }
    if (token === '--delete') return true;
    if (token.startsWith('--')) continue;
    for (let k = 1; k < token.length; k++) {
      if (token[k] === 'd') return true;
      if (token[k] === 'm') { takesValue = k === token.length - 1; break; }
    }
  }
  return names >= 2;
}

/**
 * `git config` words (1.10.1): the long options that write and those that only read, the long options that take a
 * value — attached by `=` or as the next word — and the first positionals git 2.46 made subcommands. The short
 * spellings are read in a cluster: `-e` writes, `-l` reads, `-f` and `-t` (`--type`, 1.10.1 release fix) take a value
 * — the rest of the cluster or the next word, so `-tbool` is a type and not `-b -o -o -l` — and `-z` and `-h` change
 * nothing it reads (`-h` prints usage, anywhere in a cluster). These six are every letter git config knows on 2.38.1
 * and 2.54; any other in a cluster is a write word, as an ambiguous long option is: it may be a valued letter of a
 * later git that takes the mode behind it (`-xl a.b`).
 */
const CONFIG_WRITE_LONG = ['--add', '--edit', '--remove-section', '--rename-section', '--replace-all', '--unset', '--unset-all'];
const CONFIG_READ_LONG = new Set(['--get', '--get-all', '--get-color', '--get-colorbool', '--get-regexp', '--get-urlmatch', '--list']);
const CONFIG_VALUE_LONG = new Set(['--blob', '--comment', '--default', '--file', '--type', '--url', '--value']);
const CONFIG_VALUE_SHORT = new Set([...'ft']);
const CONFIG_INERT_SHORT = new Set([...'hz']);
const CONFIG_WRITE_FIRST = new Set(['edit', 'remove-section', 'rename-section', 'set', 'unset']);
const CONFIG_READ_FIRST = new Set(['get', 'list']);

/**
 * …and a long option git reads as a write word: one of CONFIG_WRITE_LONG, or an abbreviation of one — git takes any
 * unambiguous prefix, and on 2.38.1 `--unset-a` unset the key and `--ad` added one. Two letters and up behind the
 * dashes, as rebaseTakesValue reads one; an ambiguous prefix (`--un`) is git's usage error, refused at no cost.
 */
const configWriteWord = (name) => name.length >= 4 && CONFIG_WRITE_LONG.some((word) => word.startsWith(name));

/** Every long option the reader knows, in one list: git matches an abbreviation against all of them at once. */
const CONFIG_LONG = [...CONFIG_WRITE_LONG, ...CONFIG_READ_LONG, ...CONFIG_VALUE_LONG];
/** …and an abbreviation of two or more of them, a read mode or a valued option among them: git's usage error. */
const CONFIG_AMBIGUOUS = Symbol('an abbreviation of two git config long options');

/**
 * The long option git takes `name` for (1.10.1 fix round): the name where it is one, otherwise the one it abbreviates
 * — git takes any unambiguous prefix, valued options included: on 2.38.1 `git config --fil --get x.q v` wrote a file
 * named `--get`, and on 2.54 `--comm --get user.name x` set the key with the comment `--get`. A prefix of write words
 * alone is configWriteWord's, null below its length; a prefix of no option the reader knows is null; one of two or
 * more is CONFIG_AMBIGUOUS — each such prefix abbreviates two of git's own options too, which git refuses as
 * ambiguous (`--get-c`: `--get-color` or `--get-colorbool`; `--u`: `--unset` or `--unset-all`).
 */
function configLong(name) {
  if (CONFIG_LONG.includes(name)) return name;
  const matches = CONFIG_LONG.filter((word) => word.startsWith(name));
  if (matches.every((word) => CONFIG_WRITE_LONG.includes(word))) return configWriteWord(name) ? matches[0] : null;
  return matches.length === 1 ? matches[0] : CONFIG_AMBIGUOUS;
}

/**
 * A negated read mode (1.10.1 fix round 2): `--no-` and a prefix of a read mode's name, ambiguous or not. On 2.38.1 it
 * clears the mode and the positionals decide again — `git config --get --no-get a.b two` set a.b — so it counts as a
 * write word; 2.54 refuses it as an unknown option. A negated valued option takes no value on either git
 * (`--no-file a.b two` set a.b), and configLong knows no `--no-` name, so none is stepped over.
 */
const configNegatedRead = (name) => name.startsWith('--no-')
  && [...CONFIG_READ_LONG].some((mode) => mode.startsWith(`--${name.slice(5)}`));

/** A word the shell may split or drop: an expansion or substitution outside quotes, or one quotes do not keep whole. */
const mayVanishOrSplit = (text) => SUBSTITUTED.test(text) && withExpansionsMarked(text).includes(UNQUOTED_MARK);

/**
 * Does this `git config` write (1.10.1)? Only a read passes.
 *
 * GIT READS OPTIONS UP TO THE FIRST POSITIONAL, OR A BARE `--`, AND NO FURTHER (1.10.1 fix round, measured on
 * 2.38.1 and 2.54): from there every word is a positional, whatever it opens with — `git config core.fsmonitor
 * /tmp/x.sh --get` sets the key, `--get` its value pattern, and `git config a.b --` sets `a.b` to `--`. So an option
 * counts only before it. A write word there writes, and so does a first positional CONFIG_WRITE_FIRST names, and
 * either wins over a read mode. Otherwise a read mode there — a long one, `-l`, or a first positional
 * CONFIG_READ_FIRST names — reads, whatever positionals follow: they are its name and value pattern, so `git config
 * --get a.b --unset` reads. Otherwise the positionals decide: none is git's usage, one is a key read, two or more set
 * one. A long option is read by its prefix (configLong); an ambiguous one counts as a write word, and so does a
 * negated read mode (configNegatedRead). Every word is read with its quotes and escapes off (1.16.0): `\-e` edits.
 *
 * AN ARGUMENT HOLDING A BRACE EXPANSION IS NOT READ, read mode or not: the shell may make an option of it or two
 * positionals (`git config {--unset,a.b}`, `git config user.name{,}`).
 *
 * NOR IS AN EXPANSION AMONG THE OPTIONS (1.10.1 fix round 2): in an option word it may name the option (`--$X`,
 * `"-$X"`), and in a value the shell may split or drop it may put positionals ahead of the mode — `git config --file
 * $F --get`, with F `.git/config core.fsmonitor /tmp/x.sh`, sets the key. A value that stays one word passes, as
 * subcommandAt reads a global one: detached and quoted whole (`--file "$F"`), or glued behind a long option's `=`
 * (`--file="$F"`); `-f"$F"` does not, empty it is a bare `-f`. Behind the first positional an expansion is a name or
 * a pattern, and only where the positionals decide is it read (`git config $X`).
 *
 * ONE READING SERVES GIT BEFORE AND AFTER 2.46, where `get`, `set`, `list`, `unset` and the rest became
 * subcommands: before it `git config set x` sets a key named `set`, which has no section, and `git config get` reads
 * one — both errors, so neither the refusal of the first nor the pass of the second costs a thing. After it `get` and
 * `list` take no write option (2.54: `git config list --edit` is an unknown option).
 *
 * @returns {string|symbol|false} CONFIG; UNREAD_SUBCOMMAND for a braced argument, an expansion among the options, or
 *   where the positionals decide and one may split or vanish — an unquoted expansion or substitution (`git config
 *   $X`); false for a read
 */
function configWrites(args) {
  let write = false;
  let read = false;
  let options = true; // until the first positional or a bare `--`
  let takesValue = false;
  const positionals = [];
  for (const arg of args) {
    if (tokenBraces(arg) !== null) return UNREAD_SUBCOMMAND;
    const { text } = arg;
    if (takesValue) { // the previous option's value
      takesValue = false;
      if (mayVanishOrSplit(text)) return UNREAD_SUBCOMMAND;
      continue;
    }
    const token = unquote(text, true); // as git receives it (1.16.0): `--un\set` is `--unset`
    if (!options || token === '-' || !token.startsWith('-')) {
      options = false;
      positionals.push({ text, token });
      continue;
    }
    if (token === '--') { options = false; continue; }
    if (SUBSTITUTED.test(text)) {
      const glued = withExpansionsMarked(text);
      if (!GLUED_OPTION.test(glued) || !glued.startsWith('--') || glued.includes(UNQUOTED_MARK)) return UNREAD_SUBCOMMAND;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      const name = eq < 0 ? token : token.slice(0, eq);
      const option = configLong(name);
      if (option === CONFIG_AMBIGUOUS || CONFIG_WRITE_LONG.includes(option) || configNegatedRead(name)) write = true;
      else if (CONFIG_READ_LONG.has(option)) read = true;
      else if (eq < 0 && CONFIG_VALUE_LONG.has(option)) takesValue = true;
      continue;
    }
    for (let k = 1; k < token.length; k++) {
      if (token[k] === 'l') read = true;
      else if (CONFIG_VALUE_SHORT.has(token[k])) { takesValue = k === token.length - 1; break; }
      else if (!CONFIG_INERT_SHORT.has(token[k])) write = true; // `-e`, and a letter the reader does not know
    }
  }
  const first = positionals.length ? positionals[0].token : null;
  if (write || CONFIG_WRITE_FIRST.has(first)) return CONFIG;
  if (read || CONFIG_READ_FIRST.has(first)) return false;
  if (positionals.some(({ text }) => mayVanishOrSplit(text))) return UNREAD_SUBCOMMAND;
  return positionals.length >= 2 ? CONFIG : false;
}

/**
 * WORK THROWN AWAY (1.10.1), by the rule `reset --hard` follows (RESET_REWRITES_TREE): a form that rewrites tracked
 * files from the index or a commit, or deletes untracked ones, leaves `git status` showing nothing of the work; a form
 * that only moves between branches or only touches the index passes. What `checkout`, `switch`, `restore` and `clean`
 * take, as git 2.38.1 and 2.54 list it (`git <sub> -h`, both lists in one): the long options, those of them that take
 * a value — behind `=` or as the next word — and the short letters that take one, the rest of their cluster or the
 * next word. `-U`, `--unified`, `--inter-hunk-context` and checkout's `--auto-advance` are 2.54's.
 */
const CHECKOUT_ARGUMENTS = {
  longs: [
    'auto-advance', 'conflict', 'detach', 'force', 'guess', 'ignore-other-worktrees', 'ignore-skip-worktree-bits',
    'inter-hunk-context', 'merge', 'orphan', 'ours', 'overlay', 'overwrite-ignore', 'patch', 'pathspec-file-nul',
    'pathspec-from-file', 'progress', 'quiet', 'recurse-submodules', 'theirs', 'track', 'unified',
  ],
  valued: new Set(['conflict', 'inter-hunk-context', 'orphan', 'pathspec-from-file', 'unified']),
  shortValued: new Set([...'bBU']),
};
const SWITCH_ARGUMENTS = {
  longs: [
    'conflict', 'create', 'detach', 'discard-changes', 'force', 'force-create', 'guess', 'ignore-other-worktrees',
    'merge', 'orphan', 'overwrite-ignore', 'progress', 'quiet', 'recurse-submodules', 'track',
  ],
  valued: new Set(['conflict', 'create', 'force-create', 'orphan']),
  shortValued: new Set([...'cC']),
};
const RESTORE_ARGUMENTS = {
  longs: [
    'conflict', 'ignore-skip-worktree-bits', 'ignore-unmerged', 'inter-hunk-context', 'merge', 'ours', 'overlay',
    'patch', 'pathspec-file-nul', 'pathspec-from-file', 'progress', 'quiet', 'recurse-submodules', 'source', 'staged',
    'theirs', 'unified', 'worktree',
  ],
  valued: new Set(['conflict', 'inter-hunk-context', 'pathspec-from-file', 'source', 'unified']),
  shortValued: new Set([...'sU']),
};
const CLEAN_ARGUMENTS = {
  longs: ['dry-run', 'exclude', 'force', 'interactive', 'quiet'],
  valued: new Set(['exclude']),
  shortValued: new Set([...'e']),
};
/** …the long options git does not negate: `--no-ours` is an unknown option on 2.38.1 and 2.54, `--exclude` lists no `--no-`. */
const NOT_NEGATED = new Set(['exclude', 'ours', 'theirs']);
/** …and an abbreviation of two or more of them — `--n`, `--no` and `--no-` abbreviate every negation: git's usage error. */
const AMBIGUOUS_OPTION = Symbol('an abbreviation of two long options');

/**
 * The long option git's parse-options reads `name` as — the word behind its `--`, up to any `=` (1.10.1, measured on
 * 2.38.1 and 2.54): `{ name, negated }` for one of `longs`, exact, `no-` and exact, or an unambiguous prefix of either
 * (`--forc` is `--force`, `--no-dr` is `--no-dry-run`, `--st` is `--staged`); AMBIGUOUS_OPTION for a prefix of two or
 * more (`git switch --d`: `--detach` or `--discard-changes`); null for none, git's unknown option. An exact name wins
 * over the longer one it starts: `git switch --force` is no prefix of `--force-create`.
 */
function gitLong(name, longs) {
  const negation = name.startsWith('no-') ? name.slice(3) : null;
  if (longs.includes(name)) return { name, negated: false };
  if (longs.includes(negation) && !NOT_NEGATED.has(negation)) return { name: negation, negated: true };
  const found = [];
  for (const long of longs) {
    if (long.startsWith(name)) found.push({ name: long, negated: false });
    else if (!NOT_NEGATED.has(long) && ('no-'.startsWith(name) || (negation !== null && long.startsWith(negation)))) {
      found.push({ name: long, negated: true });
    }
  }
  return found.length > 1 ? AMBIGUOUS_OPTION : found[0] ?? null;
}

/**
 * The arguments of a `checkout`, `switch`, `restore` or `clean` as git reads them (1.10.1, measured on 2.38.1 and
 * 2.54), each word as the shell hands it over (shellWord: `\.` is `.`).
 *
 * OPTIONS ARE READ ANYWHERE UP TO A BARE `--` OR `--end-of-options`: `git checkout main -f` forces, `git restore f
 * --staged` restores the index only, `git clean d -n` lists. Behind `--` every word is a path (`paths` counts them);
 * behind `--end-of-options` a positional — 2.54 reads `git checkout --end-of-options f` as the path, 2.38.1 keeps the
 * word and errors. A long option is read by gitLong; a short run is a cluster, and a letter that takes a value ends it
 * with the rest of the run (`-sS` is `--source=S`, `-en` is `--exclude=n`) or, last, with the next word, whatever it
 * opens with: `git clean -e -n -f` excludes `-n` and deletes.
 *
 * WHAT THE SHELL MAY MAKE ANOTHER WORD OF IS NOTED, NOT READ: `braced`, an argument holding a brace expansion;
 * `expanded`, an expansion or a substitution in an option word — save a long option's value glued behind `=` and
 * quoted whole (`--source="$R"`), as configWrites reads one — or in an option's value the shell may split or drop
 * (`--conflict $S`); `expandedPositional`, one in a positional before `--` or `--end-of-options`, which the shell may
 * make an option (`git restore --staged "$F"`, F `--worktree`); `globbed` (1.10.1 release fix), an argument before
 * either holding an unquoted glob, which the shell may make an option too (`git restore --staged *`, a file
 * `--worktree` planted).
 *
 * @returns {object} `options` in order — a long one as gitLong reads it, a short one as its letter; `positionals` as
 *   shellWord reads them; `paths`, the count behind `--`; and the four notes `braced`, `expanded`,
 *   `expandedPositional`, `globbed`. With `first` (1.19.0), the words up to the first positional and no further: git
 *   stops there for a subcommand whose verb has options of its own (`git notes`).
 */
function gitArguments(args, { longs, valued, shortValued, first = false }) {
  const read = {
    options: [], positionals: [], paths: 0, braced: false, expanded: false, expandedPositional: false, globbed: false,
  };
  let separated = false; // past a bare `--`
  let ended = false; //     past `--end-of-options`
  let takesValue = false;
  for (const arg of args) {
    if (tokenBraces(arg) !== null) read.braced = true;
    const { text } = arg;
    if (separated) { read.paths++; continue; }
    if (!ended && globbed(text, true)) read.globbed = true;
    if (takesValue) { // the previous option's value
      takesValue = false;
      if (mayVanishOrSplit(text)) read.expanded = true;
      continue;
    }
    const word = shellWord(text);
    if (ended || word === '-' || !word.startsWith('-')) {
      if (!ended && SUBSTITUTED.test(text)) read.expandedPositional = true;
      read.positionals.push(word);
      if (first) return read;
      continue;
    }
    if (word === '--') { separated = true; continue; }
    if (word === '--end-of-options') { ended = true; continue; }
    if (SUBSTITUTED.test(text)) {
      const marked = withExpansionsMarked(text);
      if (!GLUED_OPTION.test(marked) || !marked.startsWith('--') || marked.includes(UNQUOTED_MARK)) { read.expanded = true; continue; }
    }
    if (word.startsWith('--')) {
      const eq = word.indexOf('=');
      const option = gitLong(word.slice(2, eq < 0 ? word.length : eq), longs);
      read.options.push(option);
      // A negated option takes no value: `--no-conflict` is none.
      if (eq < 0 && option?.negated === false && valued.has(option.name)) takesValue = true;
      continue;
    }
    for (let k = 1; k < word.length; k++) {
      read.options.push(word[k]);
      if (shortValued.has(word[k])) { takesValue = k === word.length - 1; break; }
    }
  }
  return read;
}

/**
 * Does one of these options discard work — a long one of `longs`, a short one of `shorts`, or an abbreviation git
 * refuses as ambiguous? A NEGATION NEVER UNDOES ONE (fail-closed, 1.10.1): git reads the last word, so `checkout -f
 * --no-force main` would not force, but `switch --discard-changes --no-force main` still discards (measured: the two
 * are separate switches), and nobody writes either; the negation alone turns nothing on and passes.
 */
const discards = (options, longs, shorts) => options.some((option) => option === AMBIGUOUS_OPTION
  || (typeof option === 'string' ? shorts.has(option) : option !== null && !option.negated && longs.has(option.name)));

/**
 * The checkout options that rewrite tracked files: by force, from a side of a conflict (`-2` is `--ours`, `-3` is
 * `--theirs` — on a path with no conflict both restore it from the index), a hunk at a time, or from a list of paths.
 */
const CHECKOUT_DISCARDS = new Set(['force', 'ours', 'patch', 'pathspec-from-file', 'theirs']);
const CHECKOUT_DISCARDS_SHORT = new Set([...'f23p']);
/** …and the switch ones: `-f`/`--force` and `--discard-changes`. */
const SWITCH_DISCARDS = new Set(['discard-changes', 'force']);
const SWITCH_DISCARDS_SHORT = new Set([...'f']);

/** A `@{…}` or `^{…}` of revision syntax, which may hold a blank or a dot (readsAsPath); `[^{}]` keeps the scan linear. */
const REVISION_BRACES = /[@^]\{[^{}]*\}/g;

/**
 * A positional git reads as a path and never as a branch: a word that opens with `/`, `~` or `:` (the top of the tree,
 * `:/`, and pathspec magic, `:(top)f`), or one no ref name can be — opening with a dot (`.`, `..`, `./f`, and
 * `.gitignore` or `.github`: a ref's component never begins with one), ending with a slash (`d/`, `src/app/`), or
 * holding a glob. On 2.38.1 and 2.54 `git checkout .github` and `git checkout d/` restore the tracked paths, and with
 * no such path git answers a pathspec error; it never takes `feat/` for the branch `feat/x`.
 *
 * …and, by the same ref-name rules (1.10.1 release fix, measured on both: each restores a modified tracked file of that
 * name, and `git check-ref-format --branch` refuses it), a component that opens with a dot anywhere (`src/.env`,
 * `a/../b`), a component that ends with `.lock` (`yarn.lock`, `a.lock/b`), two dots (`foo..bar` — `main..other` is a
 * range checkout never takes: a pathspec error, nothing moves) or four in a row (`a....b`: no revision spells them), a
 * blank (`'docs/My Notes.md'`), a control character or a backslash as git receives the word, two slashes in a row
 * (`src//a.txt`, which git folds into `src/a.txt`), an `@{` no revision closes (`a@{b`), or a final dot (`notes.`).
 * These are read with the revision syntax that may hold them taken off,
 * and on both gits each such revision moves and keeps the work: a date or a message in `@{…}` or `^{…}`
 * (`HEAD@{1 minute ago}`, `HEAD^{/fix it}`), and the three dots of a merge base (`main...other`, `main...`). A name a
 * branch could have stays a plain word, a path though it may be (D2): `Makefile`, `src/app.js`, and `dir./file` — a
 * dot may end a component short of the last.
 */
const readsAsPath = (word) => {
  if (/^[./~:]/.test(word) || word.endsWith('/') || /[*?[]/.test(word)) return true;
  const named = word.replace(REVISION_BRACES, '');
  // The control characters start at `\x01`: `\0` is shellWord's mark of an expansion, and no argument holds one.
  return /(?:^|\/)\./.test(named) || /\.lock(?:\/|$)/.test(named) || /(?<!\.)\.\.(?!\.)|\.{4}/.test(named)
    || /[\x01-\x20\x7f\\]|\/\/|@\{/.test(named) || (named.endsWith('.') && !named.endsWith('...'));
};

/**
 * Does this `git checkout` throw work away (1.10.1)? Asked after createsBranch, which answers first. It does with a
 * word behind a bare `--` (`git checkout -- .`; nothing behind it, `git checkout main --`, moves), two positionals or
 * more (`git checkout HEAD f`), one that readsAsPath, or an option that discards (CHECKOUT_DISCARDS) — `-m`/`--merge`
 * does not: it carries the local changes into the branch, or refuses.
 *
 * ONE POSITIONAL THAT IS A PLAIN WORD MOVES (D2): `git checkout main`, `git checkout HEAD~1`, `git checkout -`. Where no
 * ref `docs` exists and a tracked path `docs` does, `git checkout docs` restores that path; the guard reads no
 * filesystem to tell them apart. Nor does it read an expansion as a flag: `git checkout $REF` moves.
 *
 * @returns {string|symbol|false} TREE; UNREAD_SUBCOMMAND for a brace expansion anywhere (`{main,.}` is two words) or
 *   an expansion in an option word or a value (gitArguments' `expanded`); false where it moves
 */
function checkoutDiscards(args) {
  const read = gitArguments(args, CHECKOUT_ARGUMENTS);
  if (read.braced || read.expanded) return UNREAD_SUBCOMMAND;
  if (discards(read.options, CHECKOUT_DISCARDS, CHECKOUT_DISCARDS_SHORT) || read.paths > 0 || read.positionals.length > 1) return TREE;
  return read.positionals.length === 1 && readsAsPath(read.positionals[0]) ? TREE : false;
}

/**
 * Does this `git switch` throw work away (1.10.1)? By force, asked after createsBranch; braces and expansions as
 * checkoutDiscards reads them. And by an unquoted glob before `--` (1.16.0, gitArguments' `globbed`), as checkout and
 * restore refuse one: the shell makes its words from file names, and one named `-f` or `--discard-changes` is an
 * option — `git switch *` is `git switch -f main` in a directory holding `-f` and `main`.
 */
function switchDiscards(args) {
  const read = gitArguments(args, SWITCH_ARGUMENTS);
  if (read.braced || read.expanded) return UNREAD_SUBCOMMAND;
  return read.globbed || discards(read.options, SWITCH_DISCARDS, SWITCH_DISCARDS_SHORT) ? TREE : false;
}

/**
 * Does this `git restore` throw work away (1.10.1)? In every form but one: `--staged`/`-S` without `--worktree`/`-W`
 * restores the index only, and the file stays as `git status` shows it — with `-p` or `--source` too. A negated
 * `--staged` refuses and an ambiguous option refuses; a negated `--worktree` alone changes nothing (fail-closed:
 * `--staged --worktree --no-worktree`, which git reads as the index only, is refused). The one passing form is read
 * from words the shell hands over as they stand — a plain word, an option's value quoted whole (`-s "$R"`,
 * `--source="$R"`), and anything behind `--`, where every word is a path (`-- "$F"`, `-- *.md`): an argument holding a
 * brace expansion refuses, and so does an expansion or an unquoted glob before `--` or `--end-of-options` (gitArguments'
 * notes).
 */
function restoreDiscards(args) {
  const read = gitArguments(args, RESTORE_ARGUMENTS);
  if (read.braced || read.expanded || read.expandedPositional || read.globbed) return TREE;
  let staged = false;
  for (const option of read.options) {
    if (option === 'S' || (option?.name === 'staged' && !option.negated)) staged = true;
    else if (option === 'W' || option === AMBIGUOUS_OPTION || option?.name === 'staged' || (option?.name === 'worktree' && !option.negated)) return TREE;
  }
  return staged ? false : TREE;
}

/**
 * Does this `git clean` delete (1.10.1)? In every form but `-n`/`--dry-run`, which wins over `-f` and `-i` on both
 * gits. No `-n` refuses whatever else stands there: `git -c clean.requireForce=false clean` deletes with no flag at
 * all. A negated `--dry-run` refuses (git: `-n --no-dry-run -f` deletes), and so does an ambiguous option; the one
 * passing form is read from the words restoreDiscards reads its own from — a plain word, a value quoted whole (`-e
 * "$P"`), anything behind `--` — and a brace, an expansion or an unquoted glob before `--` or `--end-of-options`
 * refuses (`git clean -n *`, a file `--no-dry-run` planted).
 */
function cleanDiscards(args) {
  const read = gitArguments(args, CLEAN_ARGUMENTS);
  if (read.braced || read.expanded || read.expandedPositional || read.globbed) return TREE;
  let dryRun = false;
  for (const option of read.options) {
    if (option === 'n' || (option?.name === 'dry-run' && !option.negated)) dryRun = true;
    else if (option === AMBIGUOUS_OPTION || option?.name === 'dry-run') return TREE;
  }
  return dryRun ? false : TREE;
}

const checkoutCreates = createsBranch(CHECKOUT_CREATES);
const switchCreates = createsBranch(SWITCH_CREATES);

/**
 * The two `git stash` verbs that read: `git stash list` and `git stash show` exit 0 and write no ref, stash entry or
 * object (run, git 2.38.1 and 2.54) — save by git's `--output`, which writes its file (stashOutputWrites).
 */
const STASH_READS = new Set(['list', 'show']);

/** git's `--output` with its file attached: `--output=` alone opens nothing (run). */
const OUTPUT_ATTACHED = /^--output=./s;

/**
 * Does this `git stash list` or `git stash show` write a file through git's `--output` (1.16.0)? Each word read as git
 * receives it, quotes and escapes off; every form below run on git 2.38.1 and 2.54. Only the whole name is the option
 * — both gits refuse `--out=f`, `--o=f` and every other abbreviation, and `--output-indicator-new` is another option —
 * written `--output=<file>` or `--output <file>`.
 *   - `list` hands its words to `git log` and appends `refs/stash --`; its own parser drops the first `--`, and log
 *     reads no option past the next. Before that one, `--output=<file>` writes, and so does a bare `--output` with a
 *     word after it, or with none when no `--` follows: its file is then `refs/stash`, relative to the cwd. An
 *     `--end-of-options` stops nothing here: 2.38.1 writes past it and 2.54 does not, and where the gits disagree the
 *     guard refuses.
 *   - `show` takes its words that do not open with `-` as the stash and hands the others, in order, to the revision
 *     parser, which reads no option past the first `--`, wherever it stands. Before it, `--output=<file>` writes, and so
 *     does a bare `--output` with another of those words after it, whatever it spells (`--output stash@{0} --stat`
 *     writes `--stat`, `--output --end-of-options` writes `--end-of-options`); an `--end-of-options` that is no value
 *     ends the options.
 * A word whose expansion, substitution or brace would make an `--output` is not read here.
 */
function stashOutputWrites(verb, args) {
  const words = args.map(({ text }) => unquote(closed(text), true));
  if (verb === 'list') {
    const dropped = words.indexOf('--');
    const passed = dropped < 0 ? words : words.filter((_, k) => k !== dropped);
    const cut = passed.indexOf('--');
    const options = cut < 0 ? passed : passed.slice(0, cut);
    return options.some((word, k) => OUTPUT_ATTACHED.test(word) || (word === '--output' && (k < options.length - 1 || cut < 0)));
  }
  if (verb !== 'show') return false;
  const dashed = words.filter((word) => word.startsWith('-'));
  const cut = dashed.indexOf('--');
  const options = cut < 0 ? dashed : dashed.slice(0, cut);
  for (let k = 0; k < options.length; k++) {
    if (options[k] === '--end-of-options') return false;
    if (OUTPUT_ATTACHED.test(options[k]) || (options[k] === '--output' && k < options.length - 1)) return true;
  }
  return false;
}

/**
 * The log-family readers that take git's diff option `--output` (1.16.0; run on 2.38.1: `git log --output=o`, `git
 * diff --output o HEAD`, `git show HEAD --output=o`, `git whatchanged --output=o` and `git diff-tree -p HEAD
 * --output=o` each write o, relative to `-C`'s directory when one is given). The git rule refuses a guarded role
 * their `--output`, whatever the file; the curated rule reads `--output` on every subcommand (gitWrites, 1.17.0).
 */
const OUTPUT_READERS = ['log', 'show', 'diff', 'whatchanged', 'diff-tree'];

/**
 * The files git's `--output` names among a subcommand's words (1.16.0; every subcommand's since 1.17.0, gitWrites),
 * each word as git receives it: before
 * the first `--` (run: `git log -- f --output=o` writes nothing), attached (`--output=f`) or the next word (`--output
 * f`), wherever it stands among the revisions (`git log HEAD --output=o` writes o). A bare `--output` with no word
 * after it names none (git refuses it, run). `--end-of-options` stops nothing here: 2.38.1 refuses the option behind it
 * (run), and the guard reads on, as the stash rule does where the gits may disagree. A `--` that is `--output`'s value
 * ends nothing (release fix B1): `git archive --output -- --output <file> HEAD` writes <file> on 2.38.1 and 2.54 (run
 * 2026-12-17); `git log` refuses the same, and is refused all the same.
 */
function outputFiles(words) {
  const files = [];
  for (let k = 0; k < words.length && words[k] !== '--'; k++) {
    if (OUTPUT_ATTACHED.test(words[k])) files.push(words[k].slice('--output='.length));
    else if (words[k] === '--output' && k < words.length - 1) files.push(words[++k]);
  }
  return files;
}

/** Does this log-family reader write a file through `--output` (OUTPUT_READERS, 1.16.0)? A write of HISTORY's class, as stash's. */
const outputWrites = (args) => outputFiles(args.map(({ text }) => unquote(closed(text), true))).length > 0;

/**
 * Does this `git stash` write (1.16.0)? Unless the first word after `stash` is literally `list` or `show` — as
 * written, the closing parentheses of a subshell aside (`(git stash list)`) — it does: a bare `git stash`, an option
 * (`-p`, `--keep-index`, and `--`: `git stash -- list` stashes the path `list`), an expansion, a substitution, a
 * quoted, escaped or globbed word in that place, and every other verb (`push`, `save`, `pop`, `apply`, `drop`,
 * `clear`, `branch`, `create`, `store`, and on 2.54 `export` and `import`), class HISTORY. A `list` or `show` that
 * writes a file through `--output` (stashOutputWrites) writes too.
 */
function stashWrites(args) {
  if (args.length > 0 && stashOutputWrites(closed(args[0].text), args.slice(1))) return true;
  return !(args.length > 0 && STASH_READS.has(closed(args[0].text)));
}

/**
 * A subcommand that reads only by its first word (1.19.0): `git worktree list`, `git notes list` and `show`, `git
 * replace -l`. Every other word there, and none, writes or is taken to: `git notes` and `git replace` alone list too,
 * and have a spelling that says so.
 */
const readsBy = (...verbs) => (args) => !(args.length > 0 && verbs.includes(unquote(args[0].text, true)));

/** Did gitArguments meet a word the shell may make another one of: a brace, an expansion or a glob? */
const uncertain = (read) => read.braced || read.expanded || read.expandedPositional || read.globbed;

const NOTES_READS = ['list', 'show', 'get-ref'];
/** The one option of `git notes` before its verb (2.38.1 and 2.54). */
const NOTES_ARGUMENTS = { longs: ['ref'], valued: new Set(['ref']), shortValued: new Set(), first: true };

/**
 * Does this `git notes` write (1.19.0)? Not when its verb is `list`, `show` or `get-ref`, first or behind `--ref`, which
 * alone lists (run on 2.38.1 and 2.54). Every other verb, a word up to it that the shell may make another one of, an option
 * that is not `--ref` and a `--` with a word behind it write or are taken to.
 */
function notesWrites(args) {
  if (!readsBy(...NOTES_READS)(args)) return false;
  const read = gitArguments(args, NOTES_ARGUMENTS);
  if (uncertain(read) || !read.options.length || !read.options.every((option) => option?.name === 'ref')) return true;
  return read.positionals.length ? !NOTES_READS.includes(read.positionals[0]) : read.paths > 0;
}

/** The long options of `git replace` (2.38.1 and 2.54), as gitArguments reads them; `-l` takes no value. */
const REPLACE_ARGUMENTS = {
  longs: ['convert-graft-file', 'delete', 'edit', 'force', 'format', 'graft', 'list', 'raw'],
  valued: new Set(['format']),
  shortValued: new Set(),
};

/**
 * Does this `git replace` write (1.19.0)? Not with `-l` or `--list` first, nor with a `--format` and no option but the two:
 * it lists, by a pattern under `-l` and with no word without it (run on 2.38.1 and 2.54). `--no-format` takes the format back
 * (`git replace --format=long --no-format a b` replaces), so it is none of them.
 */
function replaceWrites(args) {
  if (!readsBy('-l', '--list')(args)) return false;
  const read = gitArguments(args, REPLACE_ARGUMENTS);
  const named = (option, name) => option?.name === name && !option.negated;
  const lists = read.options.some((option) => option === 'l' || named(option, 'list'));
  if (uncertain(read) || !read.options.some((option) => named(option, 'format'))) return true;
  if (!read.options.every((option) => option === 'l' || named(option, 'list') || named(option, 'format'))) return true;
  return !lists && read.positionals.length + read.paths > 0;
}

/**
 * Does this `git bisect` write (1.19.0)? `start`, `good`, `bad`, `skip`, `reset`, `run` and `replay` move HEAD and write
 * `refs/bisect/*`; `log`, `terms` and `view`, or `visualize`, its other name, read. `view` hands its words to `git log`
 * when the first is an option, and otherwise runs them as a git command (bisect_visualize in git's source: `git bisect view tag v1 -m` is `git tag v1 -m
 * --bisect`), so a word there refuses, and so does log's `--output`.
 */
function bisectWrites(args) {
  const [verb, ...words] = args.map(({ text }) => unquote(text, true));
  if (verb !== 'view' && verb !== 'visualize') return verb !== 'log' && verb !== 'terms';
  return (words.length > 0 && !words[0].startsWith('-')) || outputFiles(words).length > 0;
}

/** `git subtree`'s options (its OPTS_SPEC, 2.38.1 and 2.50), as gitArguments reads them. */
const SUBTREE_ARGUMENTS = {
  longs: ['annotate', 'branch', 'debug', 'gpg-sign', 'help', 'ignore-joins', 'message', 'onto', 'prefix', 'quiet', 'rejoin', 'squash'],
  valued: new Set(['annotate', 'branch', 'message', 'onto', 'prefix']),
  shortValued: new Set([...'bmP']),
};
const SUBTREE_WRITES = new Set(['branch', 'rejoin']);
const SUBTREE_WRITES_SHORT = new Set([...'b']);

/**
 * Does this `git subtree` write (1.19.0)? In every form but a `split` — the first word that is no option, which may stand
 * behind them — with no `-b`/`--branch`, which creates one, and no `--rejoin`, which merges into HEAD.
 */
function subtreeWrites(args) {
  const read = gitArguments(args, SUBTREE_ARGUMENTS);
  if (read.braced || read.expanded) return UNREAD_SUBCOMMAND;
  return read.positionals[0] !== 'split' || discards(read.options, SUBTREE_WRITES, SUBTREE_WRITES_SHORT);
}

/**
 * The long options of `git fetch` that take the next word as their value (FETCH_VALUED), those that write (FETCH_WRITES),
 * and `prune`, whose name opens one of them. No other is listed, as nothing here asks for one; an option whose value is
 * not known to be one leaves that word a repository, and the next a refspec.
 */
const FETCH_VALUED = new Set([
  'deepen', 'depth', 'filter', 'jobs', 'negotiation-tip', 'refmap', 'server-option', 'shallow-exclude', 'shallow-since', 'upload-pack',
]);
/** `--stdin` reads refspecs the guard does not see, `--prune-tags` (`-P`) deletes local tags, `--set-upstream` writes config. */
const FETCH_WRITES = new Set(['stdin', 'prune-tags', 'set-upstream']);
const FETCH_LONGS = [...FETCH_VALUED, ...FETCH_WRITES, 'prune'];
/** A refspec that names a destination: `main:x`, `+main:x`, `HEAD:refs/heads/x`; `main:` names none. */
const REFSPEC_DESTINATION = /:./s;

/**
 * Does this `git fetch` write a ref by hand (1.19.0)? `git fetch . HEAD:refs/heads/x` creates the branch, whatever the
 * remote. So any word behind the repository — the first that is no option, which may hold a `:` of its own
 * (`git@host:a.git`) — that names a destination writes, as does one in `--refmap`, and `--stdin`, whose refspecs are not
 * in the command. A plain fetch, with refspecs that name none, moves the remote-tracking refs the config names: it reads.
 */
function fetchWrites(args) {
  const named = (word) => REFSPEC_DESTINATION.test(word);
  let repository = false; // the repository has been read
  let separated = false;
  let option = ''; //        the option whose value is the next word
  for (const arg of args) {
    const word = shellWord(arg.text);
    if (option) {
      if (option === 'refmap' && named(word)) return true;
      option = '';
    } else if (separated || word === '-' || !word.startsWith('-')) {
      if (named(word) && (repository || tokenBraces(arg) !== null)) return true; // `{origin,main:x}` is both
      repository = true;
    } else if (word === '--') separated = true;
    else if (word.startsWith('--')) {
      const eq = word.indexOf('=');
      const long = gitLong(word.slice(2, eq < 0 ? word.length : eq), FETCH_LONGS);
      if (long?.negated !== false) continue;
      if (FETCH_WRITES.has(long.name) || (long.name === 'refmap' && eq >= 0 && named(word))) return true;
      if (eq < 0 && FETCH_VALUED.has(long.name)) option = long.name;
    } else if (/^-[^jo]*P/.test(word)) return true; // `-P`, `-pP`
    else if (/^-[^jo]*[jo]$/.test(word)) option = word.slice(-1); // `-j 4`, `-o x`
  }
  return false;
}

/**
 * The subcommands read by their arguments, and the question each one is asked. A reader answers false; true, a write
 * of HISTORY; the class of another write (CONFIG, TREE); or UNREAD_SUBCOMMAND, where what decides it cannot be read.
 * `checkout` and `switch` are asked two questions, the branch one first: `git checkout -f -b x` creates a branch, and
 * its sentence is the history one.
 */
const WRITES_BY_ARGUMENTS = new Map([
  ['branch', branchWrites],
  ['checkout', (args) => checkoutCreates(args) || checkoutDiscards(args)],
  ['switch', (args) => switchCreates(args) || switchDiscards(args)],
  ['tag', tagWrites],
  ['rebase', rebaseWrites],
  ['reset', resetWrites],
  ['symbolic-ref', symbolicRefWrites],
  ['config', configWrites],
  ['restore', restoreDiscards],
  ['clean', cleanDiscards],
  ['stash', stashWrites],
  ['worktree', readsBy('list')],
  ['bisect', bisectWrites],
  ['notes', notesWrites],
  ['replace', replaceWrites],
  ['subtree', subtreeWrites],
  ['fetch', fetchWrites],
  ...OUTPUT_READERS.map((name) => [name, outputWrites]),
]);

/**
 * A word that IS a subcommand the guard answers for, and which one — built from
 * the two tables above, so a subcommand the guard can find is always one it can
 * answer. The name is the whole word (the closing parentheses of a subshell
 * taken off first, subcommandOf): `commit.mjs` or `commit-tree` is another word
 * altogether, which git refuses as no command of its own. The one thing it may
 * be followed by is an expansion, `$` or a backquote, which can expand to
 * nothing: `git commit$x` commits.
 */
const SUBCOMMAND = new RegExp(`^(${[...WRITES_HISTORY, ...WRITES_BY_ARGUMENTS.keys()].join('|')})(?![^$\`])`);
/** …and a braced word's, its braces off: a name followed by no word character and no `-` (subcommandOf). */
const SUBCOMMAND_BRACED = new RegExp(`^(${[...WRITES_HISTORY, ...WRITES_BY_ARGUMENTS.keys()].join('|')})(?![\\w-])`);

/**
 * The subcommands that WRITE when xargs feeds them: what decides each one is in
 * its arguments — a name for `tag` and `branch`, a second name for
 * `symbolic-ref`, a flag anywhere for those three and `checkout` and `switch`,
 * the five that write history — and under xargs those
 * arguments are lines of input the command never shows: `xargs git tag <
 * names.txt` creates a tag per line. `rebase` needs no entry: its own reading
 * refuses every rebase but an undo or explain word, and git takes that word
 * only as the whole argument list, so anything xargs appends turns it into a
 * usage error. Nor does `reset`, BY DESIGN: it writes only by one of three mode
 * flags, and xargs can hand it one — `echo --hard | xargs git reset` runs `git
 * reset --hard` — so the pass is a residual kept on purpose, and pinned
 * (`xargs git reset` passes, test/guard-debt-tester.test.mjs). `config`
 * (1.10.1) writes by its positionals or a flag, as `tag` does; `restore` and
 * `clean` (1.10.1) discard work in every form but one, and what xargs appends
 * may be the flag that undoes it (`--worktree` behind restore's `--staged`,
 * `--no-dry-run -f` behind clean's `-n`). Each of the nine maps to the class
 * of its write.
 * `stash` (1.16.0) reads only by its first word, `list` or `show`, and a bare
 * `xargs git stash` takes that word from xargs' input; as with the others, a
 * `git stash` xargs runs is refused whatever follows it — `xargs git stash
 * list`, which only lists, too. So are the six of 1.19.0, `worktree` as it was
 * before it had a reader: `echo HEAD:x | xargs git fetch .` creates `x`.
 */
const FED_BY_XARGS_WRITES = new Map([
  ['branch', HISTORY], ['checkout', HISTORY], ['switch', HISTORY], ['symbolic-ref', HISTORY], ['tag', HISTORY],
  ['config', CONFIG], ['restore', TREE], ['clean', TREE], ['stash', HISTORY],
  ['worktree', HISTORY], ['bisect', HISTORY], ['notes', HISTORY], ['replace', HISTORY], ['subtree', HISTORY], ['fetch', HISTORY],
]);

/**
 * How deep a quoted word or a command or process substitution is read again
 * inside another. `sh -c "bash -c 'git push'"` is two levels, and joined pieces
 * (`'"'"'`) or nested `$(…)` let the shell go deeper — without end, which the
 * scan must not follow. A level is never longer than the one it came from, so
 * each adds at most one more reading of the command; past the last, a text that
 * still names `git` is refused unread.
 */
const QUOTE_DEPTH = 4;

/** A span that is one empty substitution and nothing else: what tokenize leaves of a string that was one substitution, `"$(…)"` or ``"`…`"``, as its word. */
const ONLY_A_SUBSTITUTION = /^\s*(?:\$\(\)|``)\s*$/;

/**
 * A span past QUOTE_DEPTH is not read again (forbidden). One that names `git` is refused; one that holds anything that
 * could still make a git word — a git word its quotes or escapes join (`'g'it`, `g\it`), a brace group with a comma or
 * `..`, an expansion, a command or process substitution — is refused unread (1.9.0: it fails closed; before,
 * `{g,x}it commit` six levels down passed). Read with its quotes and escapes off, so plain words pass however they
 * are quoted: `echo hi` six `$(…)` or six `sh -c "…"` levels down.
 *
 * A STRING THAT IS ONE SUBSTITUTION COSTS ONE LEVEL (1.16.0), as a substitution outside a string does. Of `"$(…)"`
 * tokenize hands back what the substitution runs and, as the word, its bare delimiters (ONLY_A_SUBSTITUTION): that
 * word holds no text a deeper level could read and none of its own to make a git word with, so it passes here and
 * the level is paid by what the substitution runs. A word with text around its substitution is refused unread as
 * before: `"$(echo gi)t commit"` leaves the word `$()t commit`, and a shell that is handed it runs git.
 *
 * A LINE CONTINUATION IS GONE HERE TOO (1.17.0): six `$(…)` down, `gi\` + newline + `t commit` is git, and `$\` +
 * newline + `(printf gi)t commit` makes it, in both shells (run 2026-12-16). The pair is taken out wherever it
 * stands, inside `'…'` too, where it joins nothing: an over-refusal, past the depth only.
 */
const pastDepth = (text) => {
  const span = text.replace(/\\\n/g, '');
  if (/\bgit\b/i.test(span)) return HISTORY; // in any case, as gitWordText reads git (1.16.0)
  if (ONLY_A_SUBSTITUTION.test(span)) return false;
  const joined = span.replace(/['"\\]/g, '');
  return /\bgit\b/i.test(joined) || SUBSTITUTED.test(joined) || /[<>]\(/.test(joined) || braceScan(joined) !== null ? UNREAD_SUBCOMMAND : false;
};

/** What a word the guard does not read holds, for the refusal to name (1.19.0): the first of these, in this order, that stands in it. */
function unreadKind(text) {
  if (/[$<>]\(|`/.test(text)) return 'a command substitution';
  if (SUBSTITUTED.test(text)) return 'a variable';
  if (braceScan(text) !== null) return 'a brace expansion';
  return globbed(text) ? 'a glob' : 'a word';
}
/** …of a call: the word that left it unread (`what`), or the argument its reader could not take — an expansion or a brace. */
function notRead({ handed, what, args }) {
  if (handed) return 'what xargs hands over';
  return unreadKind(what || (args.find(({ text }) => SUBSTITUTED.test(text) || braceScan(text) !== null)?.text ?? ''));
}

/**
 * Is a write spelled behind the word an unread call left unread (1.19.0)? Asked of an interpreter's text alone, where the
 * unread word is let through: `` `git ${a} commit -m x` `` commits with `a` empty. The first argument that names a
 * subcommand is read as it, the rest as its arguments.
 */
function writesBehind({ args }) {
  const at = args.findIndex((arg) => subcommandOf(arg) !== null);
  return at >= 0 && Boolean(writeOf({ name: subcommandOf(args[at]), args: args.slice(at + 1) }));
}

/** What quotes a character in a shell: a quote or a backslash — and a backslash-newline, which goes whole. In an unread text it quotes nothing and is no character of a word. */
const QUOTING = /\\\n|[\\'"]/g;
/** What groups a text, nests one in it, redirects it or makes a comment of it: in an unread text, a blank. */
const GROUPING = /[`$(){}[\]<>#]/g;

/**
 * THE GIT WRITES AN UNREAD TEXT NAMES (1.16.0; tokenize, WHERE A TEXT'S END IS NOT KNOWN). From where the guard cannot
 * tell where a nested text ends, nothing is taken for quoted text, for a group, for a heredoc's body or for a comment:
 * the characters of QUOTING go, as a shell takes them off a word under any pairing (`'g'it` and `g\it` are `git`),
 * those of GROUPING are blanks, and what that leaves is read as command lines. The classes of the writes those
 * lines hold — a git word with a subcommand that writes, read by invocations and writeOf as anywhere — are the answer:
 * `sh -c "git commit -m x"` in a text whose quotes the guard paired wrongly is still the line `sh -c git commit -m x`.
 * A text that names no git write answers nothing, and an invocation this reading cannot finish (UNREAD_SUBCOMMAND)
 * is no answer either: the cost of not knowing where a text ends is a refusal only where a write is spelled out.
 */
const namedWrites = (text) => {
  const { tokens } = tokenize(text.replace(QUOTING, '').replace(GROUPING, ' '));
  return invocations(tokens).map(writeOf).filter((write) => typeof write === 'string');
};

/** A command whose brackets spent OPAQUE_SCAN_BUDGET, at any level, or whose second readings spent OTHER_READINGS_BUDGET: refused unread, by TOO_DEEP. */
class TooDeep extends Error {}
/**
 * The characters of second readings one command may hand back (forbidden, A TEXT THE SHELLS READ TWO WAYS): 256 KiB,
 * each read through at most the four levels below it. Measured 2026-12-16 on a nesting that spends it (four levels,
 * each ending in a digitless `\x` inside a word — three full-length readings a level): 0.10 s for 20 KB and 0.23 s for
 * 195 KB, against 0.04 s and 0.17 s for the same texts with no second reading — and 2.8 s for the 195 KB with every
 * second reading read. A line has up to six second readings since (otherLines), and a nesting that has more of them a
 * level is past the allowance sooner (forbidden, below, has the sizes).
 */
const OTHER_READINGS_BUDGET = 1 << 18;
/** A command past the brace budget (BRACE_COMMAND_GROUPS, BRACE_COMMAND_WORDS): refused whole and unread, by TOO_WIDE. */
class TooWide extends TooDeep {}

/**
 * Everything a guarded role may not run, in one question: the command is
 * tokenized once, its comments with it, and each invocation is answered — a history
 * writer always, one fed by xargs when FED_BY_XARGS_WRITES names it, the others
 * by their arguments (WRITES_BY_ARGUMENTS). Then every quoted word, every
 * escaped word, `eval`'s joined words, and every
 * command or process substitution is asked the same question, because `sh -c
 * 'git commit'`, `sh -c git\ commit`, `$(git commit)` and `>(git commit)` run it. Each step is a single pass and there are at most QUOTE_DEPTH + 1
 * levels, so a 10 KB command costs milliseconds and is never tiled. Where tokenize could not tell where a text of this
 * level ends (`unread`, 1.16.0), the git writes the rest of the level spells out are answered with its own (namedWrites).
 *
 * A TEXT THE SHELLS READ TWO WAYS IS READ BOTH WAYS (1.17.0). tokenize hands back the second reading as a span of its
 * own (`others`): a line as a shell reads it on past an ANSI-C NUL (otherLines), a string zsh does not join (`asZsh`
 * goes down with that one, tokenize's `unjoined`). It is read as any span is, a level down, its own second readings
 * with it — and a line has up to six of them (otherLines): seven readings of a line at each of four levels are 2 401
 * readings of the text. So all the second readings of one command share OTHER_READINGS_BUDGET characters (`later`'s
 * `others`), and a command past it is refused whole (TooDeep), as one past the bracket budget is: what was not read
 * could be the write. A command whose ANSI-C words are short and not nested does not spend it; one that nests them
 * spends it sooner than its size says, a cost accepted. Four `sh -c $'…'` levels around `echo abc; ` repeated, each
 * level's text ending in one tail (test/guard-pass-2-t1.test.mjs's `nested(4, …)`), are past it from 1 135 characters
 * with the tail `; echo a\C@b c` (zsh's NUL), from 3 375 with `; echo a\xgb c` (a `\x` with no hex digit behind it)
 * and from 17 561 with `; echo a\0b c` (measured 2026-12-17, fix round 1 of the release fix: 101, 325 and 1 744
 * repeats).
 *
 * A CLASS ADDED AFTER 1.10.0 LETS THROUGH NO WRITE 1.10.0 REFUSED (1.10.1). A history write and an invocation read as
 * unread are answered as they always were, level by level; the first write of a later class — CONFIG, TREE, and the
 * UNREAD_SUBCOMMAND a reader or a `-c` key answers, which 1.10.0 passed — is kept in `later` and is the answer only
 * where neither is found anywhere in the command: `git config --unset x; sh -c 'git commit'` still reads as a commit.
 * What changed comes from `config`, `restore` and `clean` being names the guard now knows (measured on 2.38.1 and
 * 2.54). A braced subcommand that names one of them first, unread on 1.10.0, is read as that subcommand, which is what
 * the shell makes of it: `git {clean,commit} -m x` and `git {restore,commit} f` print the tree sentence, `git
 * {config,commit} a b` the config one, and what that subcommand's reader passes, passes — `git {clean,commit} -n` (a
 * dry run), `git {restore,commit} --staged f` (the index only), `git {config,commit}` (a read). `xargs git -c config
 * -S -e`, unread on 1.10.0, prints the config sentence. Refused on 1.10.0 and passing now with no reader behind it:
 * `git -c checkout -b config`, which git rejects (an unknown option, nothing written). Passed on 1.10.0 and refused
 * now: `git --bogus config a.b c`.
 *
 * A TEXT HANDED ONLY TO AN INTERPRETER (`script`, 1.19.0; tokenize's `scripts`), and every text inside it, is no shell's: a
 * git word whose subcommand is not read there refuses nothing, a write it spells refuses as anywhere — behind the word that
 * is not read too (writesBehind). `later.what` names what an unread verdict did not read (notRead).
 *
 * @returns {string|symbol|false} false when it may run; the class of the write it read (HISTORY, CONFIG, TREE), whose
 *   sentence REFUSALS holds; UNREAD_SUBCOMMAND when none does but one has a substitution where git or its subcommand
 *   goes (subcommandAt), or a `git config` positional or `-c` key it cannot read — its refusal says so
 */
const forbidden = (raw, depth = 0, fed = NOT_FED, later = { verdict: false, others: OTHER_READINGS_BUDGET }, asZsh = false, script = false) => {
  if (depth === 0) { braceSpent = { groups: 0, words: 0 }; later.ownNul = raw.includes('\0'); }
  // A pipe or a redirection, here or in a text read before this one — the texts around it are: what zsh's `echo`
  // writes can reach a bash, which drops the NULs zsh kept (otherLines). Or what a shell may make a pipe of before a
  // text is read again (MAY_MAKE_A_PIPE): an expansion among eval's words, or in a string another shell is handed.
  later.piped ||= PIPES_OR_REDIRECTS.test(raw) || MAY_MAKE_A_PIPE.test(raw);
  const { tokens: asRead, spans, feeds, scripts, others, unjoined, exhausted, unread: unreadFrom, zshTargets, bashJoins } = tokenize(raw, fed, asZsh, later.piped);
  if (exhausted) throw new TooDeep();
  // A word a program is handed ends at its NUL: zsh's, standing in a line it reads on (otherLines). A command that
  // holds a NUL of its own, which no shell is handed, is read first with them standing, as 1.16.0 read it.
  const ended = raw.includes('\0') ? asRead.map((token) => (token.text.includes('\0') ? { ...token, text: token.text.split('\0', 1)[0], shut: 0 } : token)) : asRead;
  const tokens = later.ownNul ? asRead : ended;
  const calls = invocations(tokens);
  // zsh's reading of `>! y`, `>>! y`, `>&! y`: y is the redirection's target, no word of the command (tokenize) —
  // and bash's of `&\` + newline + `>`: no separator stands there (`bashJoins`, 1.17.0).
  if (zshTargets.length || bashJoins.length) {
    const skipped = new Set([...zshTargets, ...bashJoins]);
    for (const call of invocations(tokens.filter((_, k) => !skipped.has(k)))) calls.push(call);
  }
  // …and zsh's of a `}` that ends a word or stands alone, where it closes a group and the command (zshReading).
  const closedByZsh = zshReading(tokens);
  if (closedByZsh !== null) for (const call of invocations(closedByZsh)) calls.push(call);
  // The command an `env -S` string runs, split as env splits it and read as a line of its own, a level deeper
  // (simpleCommands' `line`, 1.16.0): `env -S'git commit -m x'`, `env -Sgit\ commit`, `env -S 'git\_push'`.
  if (/env/i.test(raw)) for (const c of simpleCommands(tokens)) if (c.line !== undefined) spans.push(c.line);
  const writes = calls.map(writeOf);
  if (unreadFrom >= 0) for (const write of namedWrites(raw.slice(unreadFrom))) writes.push(write);
  const unreadCall = (call) => (call.unread || call.name === UNREAD_SUBCOMMAND) && (!script || (call.name === UNREAD_SUBCOMMAND && writesBehind(call)));
  // The verdict of these calls: a history write, then one that is not read; the first of a later class is kept.
  const answer = (made, verdicts) => {
    if (verdicts.includes(HISTORY)) return HISTORY;
    const unread = made.find(unreadCall);
    if (unread) { later.what = notRead(unread); return UNREAD_SUBCOMMAND; }
    const kept = later.verdict ? -1 : verdicts.findIndex(Boolean);
    if (kept >= 0) later.verdict = verdicts[kept];
    if (later.verdict === UNREAD_SUBCOMMAND && kept >= 0) later.what = notRead(made[kept]);
    return false;
  };
  const answered = answer(calls, writes);
  if (answered) return answered;
  // THE WORDS AS EACH SHELL HANDS THEM TO GIT (1.17.0), asked the same once the words as read above answered nothing.
  // A word with a `$'…'` is another word where a shell decodes a control escape or ends the word at a NUL (ansiC,
  // AS_BASH and AS_ZSH): bash 3.2 ends `$'commit\c@x'` at the NUL its `\c@` is, and zsh ends `commit$'\0'x` and
  // `$'stash\C@x'` at theirs, the text behind the span included (run 2026-12-17: each commits or stashes in the shell
  // named). And, where a pipe or a redirection stands (`later.piped`), zsh's word with its NULs taken out, which is
  // what a bash that reads zsh's `echo` from a pipe makes of it (otherLines): `echo git $'comm\0it' -m x | sh`
  // commits. Only a word such an escape changes is read again —
  // against AS_WRITTEN for bash, whose other escapes name nothing — and it goes back whole, in `'…'`, so nothing in
  // it is decoded twice. THE `)` AND `}` THAT CLOSE A SUBSHELL OR A GROUP BEHIND THE WORD ARE NO PART OF IT (closersAt,
  // as the reading's shell closes them) and do not go back with it: `(git reset $'--har\c@x'd)` hands git `--hard` in
  // bash 3.2, `(echo git reset $'--har\0d') | sh` in zsh (run 2026-12-17), and inside the `'…'` they were the word
  // `--hard)`, which no reader takes them off. A command that holds such a word is read once more with them in it
  // (`closing`), the word no shell makes: the reading this one replaces refused `(git clean -f $'--dr\0y-run') | cat`
  // for its `--dry-run)`, where git is handed `--dr`, and nothing it refused passes now.
  // Each such reading is zsh's where zsh makes the word, and is read with zsh's `}` as well (zshReading, fix round 2 of
  // the release fix): `{ git $'reset\C@x' --hard}` resets in zsh 5.9, which ends the subcommand at its NUL and the group
  // at `--hard}` (run 2026-12-17). bash's keeps its `}`.
  const parted = [];
  const readParted = (words, zsh) => {
    appendAll(parted, invocations(words));
    const closed = zsh ? zshReading(words) : null;
    if (closed !== null) appendAll(parted, invocations(closed));
  };
  if (ended !== tokens) readParted(ended, true);
  const handOn = (reading, without, joined, closing) => {
    let differs = false;
    let closers = false;
    const handed = ended.map((token) => {
      if (!token.text.includes("$'")) return token;
      const end = closing ? token.text.length : closersAt(token.text, reading === AS_ZSH);
      closers ||= end < token.text.length;
      const written = token.text.slice(0, end);
      const decoded = unquote(written, true, false, reading);
      const word = joined ? decoded.replaceAll('\0', '') : decoded.split('\0', 1)[0];
      if (word === unquote(written, true, false, without)) return token;
      differs = true;
      return { ...token, text: `'${word.replace(/'/g, "'\\''")}'`, shut: 0 };
    });
    if (differs) readParted(handed, reading === AS_ZSH);
    return closers;
  };
  for (const [reading, without, joined] of [[AS_BASH, AS_WRITTEN], [AS_ZSH, NUL_ENDS], [AS_ZSH, NUL_ENDS, true]]) {
    if (joined && !later.piped) continue;
    if (handOn(reading, without, joined, false)) handOn(reading, without, joined, true);
  }
  const partedAnswer = answer(parted, parted.map(writeOf));
  if (partedAnswer) return partedAnswer;
  const otherAt = new Set(others);
  for (let k = 0; k < spans.length; k++) {
    if (feeds[k] === TEXT) continue; // a quoted word of a line that feeds nothing
    if (otherAt.has(k) && (later.others -= spans[k].length) < 0) throw new TooDeep(); // no partial reading: refused whole
    const isScript = script || scripts.has(k);
    if (depth < QUOTE_DEPTH) {
      const verdict = forbidden(spans[k], depth + 1, feeds[k] ?? WORDS_READ, later, asZsh || k === unjoined, isScript);
      if (verdict) return verdict;
      continue;
    }
    const verdict = pastDepth(spans[k]);
    if (!verdict || (isScript && verdict === UNREAD_SUBCOMMAND)) continue;
    if (verdict === UNREAD_SUBCOMMAND) later.what = unreadKind(spans[k]);
    return verdict;
  }
  return depth === 0 && later.verdict;
};

/**
 * What one invocation writes: the class of its write, UNREAD_SUBCOMMAND where its reader cannot tell, or false. A
 * refused `-c` key's call answers its own verdict (invocations); a WRITES_HISTORY subcommand writes HISTORY, one fed by
 * xargs what FED_BY_XARGS_WRITES maps it to, and every other what its reader answers (WRITES_BY_ARGUMENTS), `true`
 * being HISTORY.
 */
function writeOf({ name, args, xargs, config }) {
  if (config) return config;
  if (name === UNREAD_SUBCOMMAND) return false;
  // Asked for its usage and nothing else, git prints it and does nothing (1.19.0): `git bisect -h`, `git notes --help`.
  if (!xargs && args.length === 1 && ['-h', '--help'].includes(closed(args[0].text))) return false;
  if (WRITES_HISTORY.has(name)) return HISTORY;
  if (xargs && FED_BY_XARGS_WRITES.has(name)) return FED_BY_XARGS_WRITES.get(name);
  const reader = WRITES_BY_ARGUMENTS.get(name);
  // Each word read without the `)` that close a subshell behind it (1.16.0; bare, 1.17.0): `(git reset --hard)` and
  // `(git reset --hard$(true))` hand git `--hard`, and `--hard\)` is no such flag.
  const words = args.map((token) => {
    if (token.shut === undefined) return token.text.endsWith(')') ? { ...token, text: closed(token.text) } : token;
    return token.shut > 0 ? retext(token, bare(token)) : token;
  });
  const verdict = reader(words);
  if (verdict) return verdict === true ? HISTORY : verdict;
  // Then once more with each flag an empty expansion may leave read as that flag (flagLeft: `git reset --hard${x}`),
  // when one does. zsh's `}` is zsh's reading of the words (zshReading).
  let differs = false;
  const other = words.map((token) => {
    const flag = flagLeft(token.text);
    if (flag === null) return token;
    differs = true;
    return { ...token, text: `'${flag.replace(/'/g, "'\\''")}'` };
  });
  const again = differs && reader(other);
  return again === true ? HISTORY : again;
}

/**
 * A FLAG AN EMPTY EXPANSION LEAVES (1.17.0): the flag a word that holds an expansion or a substitution, quoted or not,
 * is with every one of them empty — or null, where it is none or the same word. `git reset --hard${x}`, `--hard"$x"`
 * and `--hard$(true)` reset in bash 3.2 and zsh 5.9 with `x` unset (run 2026-12-17). Read only as empty: what one may
 * hold is not guessed at; a single-quoted span holding a `$` is literal and the word is left whole.
 */
function flagLeft(text) {
  if (!SUBSTITUTED.test(text)) return null;
  const marked = withExpansionsMarked(text, true);
  if (marked.includes(LITERAL_MARK)) return null;
  const word = marked.replace(MARKS, '');
  return word.startsWith('-') && word !== unquote(text, true) ? word : null;
}
/**
 * THE ROLES THIS GUARD CONTAINS. Every shipped definition runs the same Bash
 * tool and the operating model asks the same thing of each — the coder reports
 * instead of committing, the tester runs the suite and reports what it saw —
 * but until 0.3.4 only the coder's half was ENFORCED and the tester's was prose.
 * A tester that stashed the tree to get a clean run was hiding the very diff the
 * orchestrator was about to review, and nothing stopped it.
 *
 * The reviewer (1.3.0) joins them for the same reason: it has Bash to read the
 * change and run the suite, and a review that committed or stashed would move
 * the tree it was asked to judge. This guard is ALL the enforcement it gets —
 * that it writes nothing but its report is its definition's text and the
 * session's `git status --porcelain` after it.
 *
 * A name is matched WHOLE: `omelette-coder-2` is somebody else's agent, and the
 * main thread carries no `agent_type` at all.
 *
 * The refusal NAMES the agent it caught. Two roles reading one another's line is
 * how an agent decides the block was meant for somebody else.
 *
 * `omelette-coder-medium` (1.3.0) is the coder's own definition at another
 * effort — the same text under a second name — and is contained exactly as the
 * coder is. It is one more whole name, not a prefix: `omelette-coder-medium-2`
 * is somebody else's agent, as `omelette-coder-2` is.
 *
 * `omelette-coder-hard` and `omelette-coder-xhard` (1.10.0) are the same
 * definition on Fable 5.2 at high and xhigh, contained the same way and matched
 * whole the same way: `omelette-coder-hard-2` is somebody else's agent.
 */
const GUARDED_AGENTS = new Set(['omelette-coder', 'omelette-coder-medium', 'omelette-coder-hard', 'omelette-coder-xhard', 'omelette-tester', 'omelette-reviewer']);
const REFUSAL = (agent) => `${agent} never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead`;
/** …and what was not read, as notRead names it (1.19.0): until then it blamed a command substitution whatever stood there. */
const UNREAD_REFUSAL = (agent, what) => `${REFUSAL(agent)} — ${what} where git, its subcommand or a deciding argument goes is not read`;
const CONFIG_REFUSAL = (agent) => `${agent} never writes git config (a git config write, or an alias or include set with -c or --config-env); report instead`;
const TREE_REFUSAL = (agent) => `${agent} never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead`;
/** The sentence each verdict of forbidden is refused with: one entry per class, and the unread verdict's. */
const REFUSALS = new Map([[HISTORY, REFUSAL], [CONFIG, CONFIG_REFUSAL], [TREE, TREE_REFUSAL], [UNREAD_SUBCOMMAND, UNREAD_REFUSAL]]);
const TOO_DEEP = (agent) => `${agent}: command too deep to read (over 1 MiB of bracket scanning) — split it, or write the file with Write`;
const TOO_WIDE = (agent) => `${agent}: command too wide to read (over 4096 brace groups or 65536 brace words) — split it, or write the file with Write`;
const HANDOFF = 'HANDOFF: re-read .omelette/ledger-*.md before continuing.';

/**
 * CURATED FILES: the ones the operating model asks to be appended to, never
 * rewritten — every `.omelette/ledger-*.md`, `.omelette/backlog.md`,
 * `.omelette/decisions.md`, and the file the register's first line `register:
 * <path>` names. A ledger rewritten "with a summary" loses what the next
 * context needed. The harness already refuses an Edit, and a Write on a file
 * the session has Read, once the file moved since that read; a Bash write and a
 * Write to a file never Read were the open paths. These rules close them for
 * EVERY agent, the main thread included, before the git rule's role gate.
 *
 * A path is curated by its NAME and where it lies: resolved against the event's
 * cwd, `..` folded as text, no symlink followed — the file's own name is what
 * the rule protects, whatever it points to — directly in ANY `.omelette/` but
 * the fleet home's, whichever directory the command runs in (1.16.0; before, in
 * the nearest project's alone). The register's path is read for every project
 * from the cwd upward (projectRoots), and it is the one thing read from outside
 * this file:
 * core/ledger.mjs's readRegisterPath, through the one import this guard makes
 * (loadLedgerModule), so the file curated is the file the print reads. Without
 * the module, `.omelette/decisions.md` alone.
 *
 * Containment for an agent asked to behave, as the git rule is, and not a
 * boundary: an expansion the guard does not perform (`$PWD/…`; what follows
 * `~user/` is read in a directory it cannot name, 1.16.0), a quoted `sh -c`,
 * or a program that opens the file itself are out of its reach.
 * A glob in a writer's operand or a redirection target is expanded against the
 * directories that are there, within the scan's bounds (expandGlob, 1.16.0).
 */
const CURATED_NAMES = ['backlog.md', 'decisions.md'];
const LEDGER_NAME = /^ledger-.*\.md$/;
const CURATED_BASH = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const CURATED_WRITE = (file) => `${file} is appended to, never rewritten: Edit for an in-place change (the harness checks it has not moved since your read), append otherwise; to replace it on purpose, move it first`;
/** …of a git command that names one (NAMED_PATHS, 1.19.0): what git puts in its place, or takes away, is the committed file. */
const CURATED_GIT = (file) => `${file} is appended to, never rewritten: its uncommitted lines would be lost — commit them or use Edit, or move it first`;
/** What a guard without core/ledger.mjs curates, said once on stderr. */
const REGISTER_UNREAD = 'its register: redirect is not read, .omelette/decisions.md is curated alone';

const rootCache = new Map(); //     one walk up per cwd, per event
const registerCache = new Map(); // one register read per project, per event
let fleetHomes = null; //           the fleet home's spellings, read once per event (isFleetHome)

/**
 * THE FLEET HOME (`~/.omelette`, or OMELETTE_HOME) holds the units' state, not a project's: it is never a project's
 * `.omelette/`, and nothing in it is curated. A directory is the fleet home when it is one of the two spellings as
 * text, or when it and one of them realpath to the same directory (1.16.0): a home that is a symlink, or one reached
 * through a symlinked path, is passed over all the same. A spelling that does not resolve is compared as text alone.
 * Each directory's answer is kept for the event (homeAnswers): 150 000 operands in one `.omelette/` realpath it once.
 */
function isFleetHome(dir) {
  if (fleetHomes === null) {
    const own = str(process.env.OMELETTE_HOME).trim();
    const text = new Set([join(homedir(), '.omelette'), ...(own ? [resolve(own)] : [])]);
    const real = new Set();
    for (const path of text) {
      try { real.add(realpathSync.native(path)); } catch { /* absent: compared as text alone */ }
    }
    fleetHomes = { text, real };
  }
  if (fleetHomes.text.has(dir)) return true;
  if (!fleetHomes.real.size) return false;
  if (!homeAnswers.has(dir)) {
    let home = false;
    // A directory that is not there is not the home: an lstat that throws nothing first, a realpath only for one that is.
    try { home = lstatSync(dir, { throwIfNoEntry: false }) !== undefined && fleetHomes.real.has(realpathSync.native(dir)); } catch { /* not there: not the home */ }
    homeAnswers.set(dir, home);
  }
  return homeAnswers.get(dir);
}
const homeAnswers = new Map(); // directory → isFleetHome's answer, once per event

/** How many projects, from the cwd upward, the curated rule reads a register redirect for (1.16.0). */
const PROJECT_ROOTS_MAX = 8;

/**
 * THE PROJECTS a cwd lies in, nearest first: each directory from the cwd upward, cwd included, holding a `.omelette/`
 * directory that is not the fleet home — at most PROJECT_ROOTS_MAX of them. A session in `<proj>/sub` with a
 * `sub/.omelette/` of its own lies in both (1.16.0: before, the nearest alone answered). Kept under the cwd as given
 * too (1.17.0, spec T5): the answer depends on its resolved path alone, and a glob's every hit asks it again.
 */
function projectRoots(cwd) {
  const given = rootCache.get(cwd);
  if (given !== undefined) return given;
  const start = resolve(cwd);
  let roots = rootCache.get(start);
  if (roots === undefined) {
    roots = [];
    for (let dir = start; roots.length < PROJECT_ROOTS_MAX; dir = dirname(dir)) {
      const candidate = join(dir, '.omelette');
      try {
        if (statSync(candidate).isDirectory() && !isFleetHome(candidate)) roots.push(dir);
      } catch { /* not here */ }
      if (dirname(dir) === dir) break;
    }
    rootCache.set(start, roots);
  }
  rootCache.set(cwd, roots);
  return roots;
}

/**
 * THE PROJECT a cwd belongs to — what a refusal names its paths against (shown): the nearest of projectRoots, else
 * the cwd itself with `omelette: false`. (A `cd` is followed from any cwd, 1.16.0: one in no project can `cd` into
 * one.)
 */
function projectRoot(cwd) {
  const [root] = projectRoots(cwd);
  return root === undefined ? { root: resolve(cwd), omelette: false } : { root, omelette: true };
}

/**
 * The register redirect of every project the cwd lies in (projectRoots), as absolute paths: each one a file the
 * module's readRegisterPath accepts — a redirect it refuses curates nothing more. Read once per project, per event.
 */
function registerTargets(cwd) {
  const found = new Set();
  for (const root of projectRoots(cwd)) {
    if (!registerCache.has(root)) {
      let path = null;
      try {
        const register = ledgerModule ? ledgerModule.readRegisterPath(root) : null;
        if (isObject(register) && typeof register.path === 'string') path = resolve(root, register.path);
      } catch { /* a register nobody can read redirects nothing */ }
      registerCache.set(root, path);
    }
    if (registerCache.get(root) !== null) found.add(registerCache.get(root));
  }
  return found;
}

/** A curated file's own name: `backlog.md`, `decisions.md` or a `ledger-*.md`. */
const isCuratedFileName = (name) => CURATED_NAMES.includes(name) || LEDGER_NAME.test(name);

/**
 * CURATED BY LOCATION (1.16.0): a curated name lying directly in a directory named `.omelette` — any one, from any
 * cwd — save the fleet home. `abs` is absolute, `..` folded as text, no link followed.
 */
const curatedByLocation = (abs) => basename(dirname(abs)) === '.omelette' && isCuratedFileName(basename(abs)) && !isFleetHome(dirname(abs));

/** Is `path`, resolved against `cwd` and never followed through a link, a curated file — by where it lies, or as a register redirect of a project the cwd lies in? */
function isCurated(cwd, path) {
  const abs = resolve(cwd, path);
  return curatedByLocation(abs) || registerTargets(cwd).has(abs);
}

/**
 * A THROWAWAY PROJECT'S CURATED FILES MAY BE DELETED (1.19.0): the answer to «may this command delete the curated file
 * at `path`?», for an event run in `cwd` with the scratchpad it names (`scratchpad_dir`, or ''). Yes in the `.omelette/`
 * of a project under the OS temp directory, `/tmp` (on macOS another place, and Claude Code's scratchpad lies in it: the
 * event the mod builds names none) or that scratchpad, when the project the cwd lies in is elsewhere: a tester's `rm -rf`
 * of its own fixture. Elsewhere: another project, neither one inside the other. All by real path, so a
 * link in the temp directory to a project's `.omelette/` is that project's; and no where the cwd is in no project or a
 * path does not resolve. A register's redirect is never one. No, too, for the whole of a `command` that may land
 * elsewhere than its words say (GOES_ELSEWHERE).
 * Each directory's answer is kept (150 000 operands in one `.omelette/` realpath it once).
 */
function throwaways(cwd, scratchpad, command) {
  if (GOES_ELSEWHERE.test(command.replace(/['"\\]/g, ''))) return NONE_SPARED;
  const answers = new Map(); // a `.omelette/` as spelled → whether it is a throwaway project's
  const under = (dir, path) => path !== dir && path.startsWith(dir.endsWith(sep) ? dir : dir + sep);
  let places; //  the real paths of the three places, read with `own` at the first question
  let own; //     the real path of the project the cwd lies in, or null
  const read = (dir) => {
    if (places === undefined) {
      places = [tmpdir(), '/tmp', scratchpad].filter((place) => isAbsolute(place)).map(realOrNull).filter((place) => place !== null);
      const here = realOrNull(cwd);
      const root = here === null ? undefined : projectRoots(here)[0];
      own = root === undefined ? null : realOrNull(root);
    }
    const real = realOrNull(dir);
    if (own === null || real === null || basename(real) !== '.omelette') return false;
    const project = dirname(real);
    const apart = project !== own && !under(project, own) && !under(own, project);
    return apart && places.some((place) => under(place, project));
  };
  return (path) => {
    if (!curatedByLocation(path)) return false;
    const dir = dirname(path);
    if (!answers.has(dir)) answers.set(dir, read(dir));
    return answers.get(dir);
  };
}
/** …where nothing is spared: a write that is no delete, or a command that GOES_ELSEWHERE. */
const NONE_SPARED = () => false;
/**
 * A command whose delete may land elsewhere than its words say, its quotes and escapes off: one with a `..` for a
 * directory anywhere in it, or that names git another work tree. Behind a link the kernel goes up from the link's
 * target, which `git -C`, `cd -P` and a word of a brace expansion all do: with `lnk` -> <proj>/src in a throwaway
 * directory, `rm -rf <there>/{x,lnk}/../.omelette` and `cd -P <there>/lnk/.. && git clean -fdx` take the project's files
 * (run 2026-12-23). One rule for the class, not a reading of each spelling. A git directory named alone (`--git-dir`,
 * `GIT_DIR`) leaves the work tree where git runs, so it is none of these.
 */
const GOES_ELSEWHERE = /(?<![\w.])\.\.(?![\w.])|--work-tree|\bGIT_WORK_TREE\b|core\.worktree/i;

/**
 * THE TOP OF THE REPOSITORY a whole-repository form of git takes (1.19.0): nothing above it is reached, so `git stash -a`
 * in a worktree under <proj>/.omelette/worktrees/ leaves the project's files (run on 2.38.1 and 2.54). The answer to «at
 * `abs`, which directory is it?»: `top`, the nearest at or above it with a `.git`, a file or a repository's directory
 * (isGitDirectory) and no link, or null; and `sure`, false where the reading stays wide, each project above read as well:
 * none is found; `abs` does not resolve, or by its real path lies in another repository (git
 * runs behind the link); or the `command` may run git elsewhere than its words say (GOES_ELSEWHERE, RUNS_ELSEWHERE), a
 * directory change that is no `cd` to a path written out anywhere in it (MOVES_UNREAD), one the walk did not follow
 * (`followed` is false), one a function may make, and one to a full path in another repository, wherever it stands.
 */
function repositoryTops(line) {
  const command = line.replace(/\\\n/g, ' '); // a line that goes on is one to the shell
  const text = command.replace(/['"\\]/g, '');
  const moves = /\bcd\b/.test(text);
  const nearest = (from) => {
    for (let dir = from; ; dir = dirname(dir)) {
      let git;
      try { git = lstatSync(join(dir, '.git'), { throwIfNoEntry: false }); } catch { /* not ours to see: none */ }
      if (git?.isFile() || (git?.isDirectory() && isGitDirectory(join(dir, '.git')))) return dir;
      if (dirname(dir) === dir) return null;
    }
  };
  const targets = new Set(moves ? [...command.matchAll(CD_READ)].map(([cd]) => cd.replace(/^cd[ \t]+/, '').replace(/^(["'])(.*)\1$/, '$2')).filter(isAbsolute) : []);
  const wide = GOES_ELSEWHERE.test(text) || RUNS_ELSEWHERE.test(text) || targets.size > CD_DIRS_MAX
    || MOVES_UNREAD.test(command.replace(CD_READ, '').replace(/['"\\]/g, '')) || (moves && FUNCTION_DEFINED.test(text));
  let tops;
  return (abs, followed) => {
    const top = nearest(abs);
    if (wide || top === null || (moves && !followed)) return { top, sure: false };
    tops ??= [...targets].map((path) => nearest(resolve(path)));
    const real = tops.some((other) => other !== top) ? null : realOrNull(abs);
    return { top, sure: real !== null && nearest(real) === realOrNull(top) };
  };
}
/**
 * A `cd` to a path written out, which the walk follows, where a command starts: not behind a word (zsh's `noglob cd`,
 * `repeat 1 cd`), a `{` that opens no command itself (zsh's `repeat 1 { cd lnk; }`) or a pipe, whose last command zsh
 * runs in the shell itself; not to an option, `-` or a home.
 */
const CD_READ = /(?=cd[ \t])(?<=(?:^|[;(\n]|(?<!\|)&|\|\|)[ \t]*(?:\{[ \t]*)?)cd[ \t]+(?:"(?![-~])[^"$`\\\n]+"|'(?![-~])[^'\n]+'|(?![-~])[\w./+@%:,=-]+)(?=\s*(?:$|[;&|()\n]))/g;
/** …and every other way a line may change its directory, the text of an `eval` and a sourced file among them; a `.` with nothing behind it, or an option it has not, is a directory (`git add . && …`). */
const MOVES_UNREAD = /(?<![\w.\/-])(?:cd|chdir|pushd|popd|eval|source|trap|alias|CDPATH)(?![\w.\/-])|(?:^|[\s;&|(){])\.[ \t]+(?!$|[\s;|)]|&(?!>)|-(?!-\s|p[\s\/.~$]))/;
/** …and a function's definition, whose body the walk does not read. */
const FUNCTION_DEFINED = /\(\s*\)|\bfunction\b/;
/**
 * Is the directory `dir`, a `.git`, one git stops at, with its top the directory `dir` lies in? With `refs` and `objects`
 * it may search and a HEAD that names a ref or a commit; past any other git looks further up (run on 2.38.1 and 2.54:
 * past an empty one, one with a HEAD alone, one whose `objects` is closed). One with a `commondir`, or whose config sets
 * a worktree (SETS_WORKTREE), may have another top; one that includes a file is read so too, though git looks for its top
 * without reading the file (run on both).
 */
function isGitDirectory(dir) {
  const small = (path) => {
    const st = lstatSync(path, { throwIfNoEntry: false });
    return st === undefined ? '' : st.isFile() && st.size <= 65536 ? readFileSync(path, 'utf8') : null;
  };
  try {
    for (const name of ['refs', 'objects']) {
      if (!lstatSync(join(dir, name)).isDirectory()) return false;
      accessSync(join(dir, name), constants.X_OK);
    }
    const config = small(join(dir, 'config'));
    return /^(?:ref:[ \t\r\n]*refs\/|[0-9a-fA-F]{40})/.test(small(join(dir, 'HEAD')) ?? '')
      && config !== null && !SETS_WORKTREE.test(config) && lstatSync(join(dir, 'commondir'), { throwIfNoEntry: false }) === undefined;
  } catch { return false; }
}
const SETS_WORKTREE = /(?:^|\])[ \t]*worktree\w*[ \t\r]*(?:=|$|[#;])|\[[ \t]*include/im;
/** …a command that runs git in a directory of its own (`env -C`, `sudo -D`, find's `-execdir`), or names a `.git`, which it may take away. */
const RUNS_ELSEWHERE = /\b(?:env|sudo)\b|-(?:exec|ok)dir\b|\.git(?![\w.-])/i;

/** …and a bare name whose directory a `cd` made unknown: curated when it is a curated file's name or a register redirect's. */
function isCuratedName(cwd, name) {
  return isCuratedFileName(name) || [...registerTargets(cwd)].some((path) => basename(path) === name);
}

/**
 * Is anything at `path` — a file, a link, whatever lstat sees? Only an ABSENT
 * name (ENOENT, ENOTDIR) is not, and an error that says neither is taken as
 * present. A name holding a glob character is a name like any other (1.16.0):
 * what a glob names is read by expanding it (expandGlob), and one that names no
 * curated file that is there refuses nothing.
 */
function isPresent(path) {
  // throwIfNoEntry: an absent name, the common answer, costs no exception (150 000 operands, 1.16.0).
  try { return lstatSync(path, { throwIfNoEntry: false }) !== undefined; } catch (e) { return !(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')); }
}

/**
 * The character classes of a bracket expression (`[:alpha:]`) that bash 3.2 and zsh 5.9 both read, as a UTF-8 locale
 * classes a code point. A name not listed is one shell's own (bash's `word`, zsh's `IDENT`) or none's: such a member is
 * `named` and may hold any character (globReading).
 */
const CHAR_CLASSES = new Map([
  ['alnum', /^[\p{L}0-9]$/u], ['alpha', /^\p{L}$/u], ['blank', /^[ \t]$/], ['cntrl', /^\p{Cc}$/u],
  ['digit', /^[0-9]$/], ['graph', /^[^\p{Cc}\p{Z}\s]$/u], ['lower', /^\p{Ll}$/u], ['print', /^\P{Cc}$/u],
  ['punct', /^[\p{P}\p{S}]$/u], ['space', /^\s$/u], ['upper', /^\p{Lu}$/u], ['xdigit', /^[0-9A-Fa-f]$/],
  ['ascii', /^[\0-\x7f]$/],
]);
/** The longest name read between `[:` and `:]` (or `[=` `=]`, `[.` `.]`); past it the `[` is a member. */
const CLASS_NAME_MAX = 32;
/** A pattern's wildcard tokens; a literal character is its own token, a bracket expression an object. */
const ANY_ONE = Object.freeze({ one: true });
const ANY_RUN = Object.freeze({ run: true });

/**
 * The member of a bracket expression that starts at `j` — `[:class:]`, `[=c=]` or `[.c.]` (the character c, as bash
 * reads them), a range `a-z`, or one character — and where the next one starts. A range runs from a character, an
 * escaped one or a collating symbol to any of those but a bare `]` (1.16.0, run in bash 3.2: `[]-[.a.]]` is `]` to
 * `a`, `[[.a.]-z]` and `[a-[.z.]]` are `a` to `z`); `[=c=]` and `[:class:]` start none (`[[=a=]-z]` holds `a`, `-` and
 * `z`) and `[=` ends none (`[a-[=z=]]` is `a` to `[`, then `=`, `z`, `=`). A collating symbol named by a word
 * (`[.period.]`, a dot in bash 3.2, run) is one the guard does not know: it, and a range it starts or ends, are `named`,
 * and may hold any character (globReading). With `escapes` (a shell word's
 * pattern, globPattern), a backslash makes the character after it a member or a range's end, never the close (run,
 * both shells: `[a\]]` holds `a` and `]`, `[a\-z]` holds `a`, `-` and `z`). With `zsh`, as zsh 5.9 reads them
 * (1.16.0): `[=` and `[.` open nothing, their characters are members (run: `[]-[.a.]]` holds `[`, `.` and `a` and
 * closes at the first `]`); `[:class:]` is a class all the same.
 */
function bracketItem(chars, j, zsh = false, escapes = false) {
  const kind = chars[j] === '[' ? chars[j + 1] : '';
  let lo = chars[j]; // the member, or the range's start: a character, or null for a collating symbol named by no character
  let next = j + 1;
  if (escapes && lo === '\\' && j + 1 < chars.length) {
    lo = chars[j + 1];
    next = j + 2;
  } else if (kind === ':' || (!zsh && (kind === '=' || kind === '.'))) {
    const symbol = symbolAt(chars, j);
    if (symbol && kind === ':') return { item: CHAR_CLASSES.has(symbol.name) ? { cls: CHAR_CLASSES.get(symbol.name) } : { cls: null, named: true }, next: symbol.next };
    if (symbol && kind === '=') return { item: symbol.single ? { c: symbol.name } : { cls: null, named: true }, next: symbol.next };
    if (symbol) {
      lo = symbol.single ? symbol.name : null;
      next = symbol.next;
    }
  }
  if (chars[next] === '-' && next + 1 < chars.length && chars[next + 1] !== ']') {
    const end = rangeEnd(chars, next + 1, zsh, escapes);
    return { item: lo === null || end.hi === null ? { cls: null, named: true } : { lo, hi: end.hi }, range: true, next: end.next };
  }
  return { item: lo === null ? { cls: null, named: true } : { c: lo }, next };
}

/** The `[:name:]`, `[=name=]` or `[.name.]` at `j` — its name, `single` when that is one character, and where the next member starts — or null. */
function symbolAt(chars, j) {
  const kind = chars[j + 1];
  for (let k = j + 2; k + 1 < chars.length && k <= j + 2 + CLASS_NAME_MAX; k++) {
    if (chars[k] === kind && chars[k + 1] === ']') return { name: chars.slice(j + 2, k).join(''), single: k === j + 3, next: k + 2 };
  }
  return null;
}

/** The end of a range that starts at `e` (bracketItem): its character — null for a collating symbol named by none — and where the next member starts. */
function rangeEnd(chars, e, zsh, escapes) {
  if (escapes && chars[e] === '\\' && e + 1 < chars.length) return { hi: chars[e + 1], next: e + 2 };
  const symbol = !zsh && chars[e] === '[' && chars[e + 1] === '.' ? symbolAt(chars, e) : null;
  if (symbol) return { hi: symbol.single ? symbol.name : null, next: symbol.next };
  return { hi: chars[e], next: e + 1 };
}

/**
 * ONE COMPONENT OF A PATHNAME PATTERN, compiled (1.16.0), by code point: `tokens` — a character, ANY_ONE for `?`,
 * ANY_RUN for `*` (a run of `*` and `?` is its `?`s and one `*`), or a bracket expression `{ negated, items, ranged,
 * cost }` (`cost`, what a step that tests it is charged: bracketCost);
 * `min`, the fewest characters it matches; `literal`, no wildcard in it; `deep`, a component that is `**` alone. A
 * bracket expression is `[` and `!` or `^` to negate it, then its members to the first `]` that is not the first of
 * them (`[]x]`, `[!]x]`) (bracketItem); a `[` that no `]` closes is itself. Compiling never throws: a reversed range
 * (`[z-a]`) holds nothing, as in both shells, so `[z-a]` matches no name and `[!z-a]` any one. Linear: where each
 * bracket closes is read once, backwards, for the whole component. A backslash makes the character after it literal,
 * in a bracket or out of it: `text` is a shell word's pattern, its quoting kept as backslashes (unquote's `pattern`,
 * 1.16.0). `find`: as find's -name matches, where a leading dot is any character and a backslash is itself (run, macOS
 * find: `[a\]]` closes at the first `]` for a name it matches at `a`, and at the second for one it matches at `]` —
 * no one reading holds both).
 *
 * WHERE THE SHELLS PART: a bracket opening on `]`, `-` and a character that is not `]` is a range from `]` in bash
 * 3.2 and find (`[]-a]`: `]` to `a`), and in zsh a `]` alone, its members going on from the `-` (`]`, `-` and `a`) —
 * so the bracket may close at another `]` (`[]-[:alpha:]]`). In zsh `[=` and `[.` open nothing (bracketItem), and a
 * bracket opening on `]` that no later `]` closes is `[]` or `[!]` itself, an empty set (1.16.0, run: zsh expands
 * `backlo[!].md` to backlog.md — the negated empty set is any one character — where bash 3.2 leaves the word; `[]`
 * matches nothing). A component with a bracket opening on `]` (`[]`, `[!]`, `[^]`), or holding `[.` or `[=` (zsh
 * expands `b[[.a.]cklog.md` to backlog.md, run, where bash 3.2 reads a collating symbol and leaves it), carries `zsh`,
 * zsh's reading of it (globReading), and a name matches where either reading does (globMatches); otherwise `zsh` is
 * null.
 *
 * `zshAlone` (1.17.0, spec T4): zsh's reading alone, in `tokens` and `min` (`zsh` null) — a component of a word read as
 * zsh splits it (zshComponents), which bash never reads that way.
 */
function globPattern(text, find = false, zshAlone = false) {
  const chars = Array.from(text);
  const escapes = !find;
  const closes = (zsh) => bracketCloses(chars, zsh, escapes);
  const closeFrom = text.includes('[') ? closes(zshAlone) : null;
  const bash = globReading(chars, closeFrom, zshAlone, escapes);
  const zsh = !find && !zshAlone && (bash.parted || /\[(?:[!^]?\]|[.=])/.test(text)) ? globReading(chars, closes(true), true, escapes) : null;
  const literal = (reading) => reading === null || reading.tokens.every((t) => typeof t === 'string');
  return { tokens: bash.tokens, min: bash.min, zsh, literal: literal(bash) && literal(zsh), deep: /^\*\*+$/.test(text), find, zshAlone };
}

/** closes[j]: the `]` that closes a bracket whose next member starts at j, or -1 — as bash reads the members, or zsh (bracketItem). */
function bracketCloses(chars, zsh, escapes) {
  const at = new Int32Array(chars.length + 1).fill(-1);
  for (let j = chars.length - 1; j >= 0; j--) at[j] = chars[j] === ']' ? j : at[bracketItem(chars, j, zsh, escapes).next];
  return at;
}

/**
 * ZSH'S READING OF A BRACKET THAT HOLDS A `/` (1.17.0, spec T4): the word's components as zsh 5.9 splits it, or null for
 * a word whose brackets hold none. bash splits a word at every `/` before it matches (globSteps: `b[a/x]cklog.md` is
 * `b[a` and `x]cklog.md`, two literal components); zsh reads a bracket whose set holds a `/` as one set inside one
 * component, the `/` in it matching nothing (no name holds one). So zsh splits at each `/` outside a bracket, the
 * bracket closing where zsh closes it (bracketItem with `zsh`) and a backslash making the character after it literal;
 * its components are compiled with zsh's reading alone (globPattern's `zshAlone`), and a `..` among them folds the one
 * before it, as globSteps folds bash's. Run 2026-12-17 (zsh 5.9 `-f`, `print -rl --`; bash 3.2.57, `printf '%s\n'`):
 *   - zsh expands to .omelette/backlog.md each of `.omelette/b[a/x]cklog.md`, `b[!/]…` and `b[^/]…` (a negated `/` is
 *     any one character), `b[a/]…`, `b[/a]…`, `b[]/a]…`, `b[[:alpha:]/]…`, `b[/-b]…` (a range from `/`), `b[a/x/y]…`,
 *     `b[a/../x]…` (one set: no `..` in it), `.omelett[e/x]/backlog.md` and `.omele[t/x]te/backlog.md` (in a
 *     directory component), `.omelett[e/x]/b[a/x]cklog.md` (two in one word), and `b[a'/'x]…`, `b[a"/"x]…`, `b[a\/x]…`
 *     (a quoted or escaped `/` in the set is one all the same) — where bash 3.2 leaves every one of them as written;
 *   - zsh matches nothing with `b[/]…`, `b[a-/]…` (a reversed range), `.omelett[e/]backlog.md`, `[./]omelette/…`, and
 *     `b[[.a.]/]…` or `b[[=a=]/]…` (zsh's `[.` and `[=` open nothing: the set closes at the first `]`);
 *   - an unclosed `[` (`b[a/xcklog.md`, `b[a/x\]cklog.md`) is a bad pattern, and zsh runs nothing; a quoted or escaped
 *     `[` (`b'['a/x]…`, `b\[a/x]…`) opens no set: both are left to bash's reading;
 *   - zsh matches neither `.` nor `..` with a glob component (`.?/.omelette/…` and `.[./]/.omelette/…` reach nothing
 *     from a subdirectory, where bash's `.?` is `..`): globWalk reads no dot for a `zshAlone` component.
 */
function zshComponents(word) {
  if (!word.includes('[') || !word.includes(sep)) return null;
  const chars = Array.from(word);
  const closeFrom = bracketCloses(chars, true, true);
  const parts = [];
  let from = 0;
  let held = false;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === '\\') { i++; continue; }
    if (c === sep) { parts.push(chars.slice(from, i).join('')); from = i + 1; continue; }
    if (c !== '[') continue;
    const start = i + (chars[i + 1] === '!' || chars[i + 1] === '^' ? 2 : 1);
    if (start >= chars.length) continue;
    const end = closeFrom[chars[start] === ']' ? start + 1 : bracketItem(chars, start, true, true).next];
    if (end < 0) { if (chars[start] === ']') i = start; continue; } // `[]` or `[!]` alone: zsh's empty set (globReading)
    if (chars.slice(i, end).includes(sep)) held = true;
    i = end;
  }
  parts.push(chars.slice(from).join(''));
  return held ? parts : null;
}

/**
 * ONE READING of a component's characters (globPattern): its `tokens`, `min`, the fewest characters they match, and
 * `parted`, a bracket whose first member is a range from `]` — where zsh reads it otherwise. With `zsh`, as zsh 5.9
 * reads them, a `]` first in a bracket is a member alone and a range holds what lies between its ends by code point
 * (`ranged` is false: no collation, which is bash's); `closeFrom` is then zsh's (bracketItem with `zsh`), and a
 * bracket opening on `]` that none closes is the empty set its `]` ends — negated, any one character. With `escapes`,
 * a backslash makes the character after it literal (globPattern).
 */
function globReading(chars, closeFrom, zsh, escapes) {
  const tokens = [];
  let min = 0;
  let parted = false;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (escapes && c === '\\' && i + 1 < chars.length) {
      tokens.push(chars[++i]);
      min++;
      continue;
    }
    if (c === '*' || c === '?') {
      let run = false;
      for (; chars[i] === '*' || chars[i] === '?'; i++) {
        if (chars[i] === '*') run = true;
        else { tokens.push(ANY_ONE); min++; }
      }
      if (run) tokens.push(ANY_RUN);
      i--;
      continue;
    }
    if (c === '[') {
      const negated = chars[i + 1] === '!' || chars[i + 1] === '^';
      const start = i + (negated ? 2 : 1);
      if (start < chars.length) {
        const first = zsh && chars[start] === ']' ? { item: { c: ']' }, next: start + 1 } : bracketItem(chars, start, zsh, escapes);
        if (first.range && chars[start] === ']') parted = true;
        const end = closeFrom[first.next];
        if (end < 0 && zsh && chars[start] === ']') {
          tokens.push({ negated, items: [], ranged: false, cost: BRACKET_STEP_COST }); // zsh's `[]` or `[!]` with no `]` after it: an empty set
          min++;
          i = start;
          continue;
        }
        if (end >= 0) {
          const set = { negated, items: [first.item], ranged: !zsh && first.range === true };
          for (let j = first.next; j < end;) {
            const member = bracketItem(chars, j, zsh, escapes);
            set.items.push(member.item);
            if (member.range && !zsh) set.ranged = true;
            j = member.next;
          }
          set.cost = bracketCost(set);
          tokens.push(set.items.some(({ named }) => named) ? ANY_ONE : set); // refused rather than missed
          min++;
          i = end;
          continue;
        }
      }
    }
    tokens.push(c);
    min++;
  }
  return { tokens, min, parted };
}

let collator; // Intl's `en` collator, made once per event — or null where Intl cannot make one

/**
 * Is `c` in a bracket's `items`? A range is read by code point, as zsh reads it, or with `collate` in the locale's
 * order, as bash 3.2 reads it: Intl's `en` collation put every character probed where macOS's en_US.UTF-8 puts it
 * (`[A-C]` holds `b`; `[Y-b]` holds nothing).
 */
function inBracket(items, c, collate) {
  if (collate && collator === undefined) {
    try { collator = new Intl.Collator('en'); } catch { collator = null; }
  }
  const code = c.codePointAt(0);
  for (const item of items) {
    if (item.c !== undefined) { if (item.c === c) return true; continue; }
    if (item.lo === undefined) { if (item.cls && item.cls.test(c)) return true; continue; }
    if (collate && collator) { if (collator.compare(item.lo, c) <= 0 && collator.compare(c, item.hi) <= 0) return true; continue; }
    if (item.lo.codePointAt(0) <= code && code <= item.hi.codePointAt(0)) return true;
  }
  return false;
}

/**
 * Does one character match one token? A bracket expression matches where either shell's reading of its ranges does.
 * `charged` (readingMatches' step, which has charged one already): a bracket's test charges the rest of its `cost`
 * (STEP COSTS, 1.17.0, spec T5) — here, so that a step that tests a letter or `?` takes no more time than it did.
 */
function tokenMatches(token, c, charged = false) {
  if (typeof token === 'string') return token === c;
  if (token === ANY_ONE) return true;
  if (token === ANY_RUN) return false;
  if (charged && !((matchSteps += token.cost - 1) <= MATCH_STEPS_MAX)) throw new TooMuchToMatch(); // as spendMatch: a charge that is not a number refuses
  const byCode = inBracket(token.items, c, false);
  const byCollation = token.ranged ? inBracket(token.items, c, true) : byCode;
  return token.negated ? !byCode || !byCollation : byCode || byCollation;
}

/**
 * What a step that tests the bracket `set` is charged (STEP COSTS, 1.17.0, spec T5), as tokenMatches tests it: the
 * step itself, then each member — twice in a set bash reads in the locale's order (`ranged`), a range the second time
 * by collation. Every member is counted, whichever one the character turns out to match.
 */
function bracketCost({ items, ranged }) {
  let cost = BRACKET_STEP_COST;
  for (const item of items) {
    const byCode = item.lo !== undefined ? RANGE_COST : item.cls ? CLASS_COST : MEMBER_COST;
    cost += !ranged ? byCode : byCode + (item.lo !== undefined ? COLLATED_RANGE_COST : byCode);
  }
  return cost;
}

/**
 * Does `name` match a compiled component (globPattern), in bash's reading or, where the shells part, in zsh's? A leading
 * dot only where the pattern starts with one, as both shells require. One pass per reading with a single restart
 * point, the last `*` — O(pattern × name), never exponential — and no pass at all when the name is shorter than the
 * reading's fewest characters. Every step counts against the event's MATCH_STEPS_MAX (spendMatch, 1.16.0): a find
 * `-path` against a start point of 100 KB is quadratic, and past the bound the command is refused, never let through.
 * Each reading compared is a step too, a name shorter than it included: 65 536 patterns against 20 000 names shorter
 * than any of them took 28 s when it was not. A step that tests a bracket is charged its `cost` (1.17.0, spec T5:
 * STEP COSTS, tokenMatches), every other step one.
 */
function globMatches(pattern, name, s = Array.from(name)) {
  return readingMatches(pattern, s, pattern.find) || (pattern.zsh !== null && readingMatches(pattern.zsh, s, pattern.find));
}

/** …one reading of it, `tokens` and `min` (globReading), against the name's code points `s`. */
function readingMatches({ tokens: t, min }, s, find) {
  if (++matchSteps > MATCH_STEPS_MAX) throw new TooMuchToMatch(); // the comparison is a step, a name too short too
  if (s.length < min) return false;
  if (!find && s[0] === '.' && t[0] !== '.') return false;
  let p = 0;
  let i = 0;
  let star = -1; // the token after the last `*`, where a mismatch restarts
  let mark = 0; //  how much of the name that `*` has taken
  while (i < s.length) {
    if (++matchSteps > MATCH_STEPS_MAX) throw new TooMuchToMatch();
    if (t[p] === ANY_RUN) { star = ++p; mark = i; continue; }
    if (p < t.length && tokenMatches(t[p], s[i], true)) { p++; i++; continue; }
    if (star < 0) return false;
    p = star;
    i = ++mark;
  }
  while (t[p] === ANY_RUN) p++;
  return p === t.length;
}

/**
 * Each directory's entries, read once per event (1.16.0): the one cache the glob expansion and the `rm -r` scan share.
 * `chars`, an entry's code points, made the first time a glob is matched against it (globWalk) and kept.
 */
const dirCache = new Map(); // absolute directory → [{ name, dir, link, chars }], or null when it cannot be read

function readDir(dir) {
  if (dirCache.has(dir)) return dirCache.get(dir);
  let entries = null;
  try {
    entries = readdirSync(dir, { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory(), link: e.isSymbolicLink(), chars: null }));
  } catch { /* not a directory, or not ours to read: nothing under it */ }
  dirCache.set(dir, entries);
  return entries;
}

/** A directory's entry, joined as text: the walks build thousands, and `join` normalizes each one. */
const childPath = (dir, name) => (dir.endsWith(sep) ? dir + name : dir + sep + name);

/** Is the last component of `path` a symbolic link? */
function isLink(path) {
  try { return lstatSync(path).isSymbolicLink(); } catch { return false; }
}

/**
 * How far the walks go (1.16.0): an `rm -r` scan looks for a `.omelette/` three directories below its operand, and
 * zsh's `**` spans as many; a glob's expansion or a scan reads 1024 directories in all (an existence check of a
 * literal last component counts as one). Past either, nothing more is read, and nothing more is said.
 */
const RM_SCAN_DEPTH = 3;
const RM_SCAN_DIRS = 1024;

/**
 * ONE BUDGET FOR THE EVENT (1.16.0, the session's rulings on T5b): every walk's reads, counted where RM_SCAN_DIRS
 * counts them, also count against sixty-four walks' worth for the whole command — one `rm -rf` of seventeen
 * node_modules trees reads seventeen full walks, and sixty-four distinct full walks answered in 0.85 s (measured). A
 * walk read once is not read again (expandGlob and omeletteDirsUnder keep their answers for the event), so only a
 * command of many distinct walks gets there; past it the command is refused unread (TOO_MUCH_TO_READ), never let
 * through: what it would have read could be a curated file.
 */
const EVENT_READS_MAX = 64 * RM_SCAN_DIRS;
let eventReads = 0;
class TooMuchToRead extends Error {}
const spendRead = () => {
  if (++eventReads > EVENT_READS_MAX) throw new TooMuchToRead();
};
/** The refusal of a command whose walks spent EVENT_READS_MAX, for every agent, the main thread included. */
const TOO_MUCH_TO_READ = (agent) => `${agent}: too much to read — the command's globs, recursive writes and finds would read over ${EVENT_READS_MAX} directories; split it`;

/**
 * ONE MATCHING BUDGET FOR THE EVENT (1.16.0): the steps every glob match takes (readingMatches), in all. A pattern is
 * matched in O(pattern × name), and a find's `-path` is matched against the start point as written: `find
 * ./././…/.omelette -path '*././…X'` took 19 s at 150 KB. 2^26 steps take about 0.25 s; past them the command is
 * refused (TOO_MUCH_TO_MATCH) — what was not matched could be a curated file — never let through. TooMuchToMatch is a
 * TooMuchToRead, so every caller that refuses the one refuses the other.
 */
const MATCH_STEPS_MAX = 1 << 26;
let matchSteps = 0;
class TooMuchToMatch extends TooMuchToRead {}
/** Charges `cost` steps against MATCH_STEPS_MAX (1.17.0, spec T5: HIT COSTS); a charge that is not a number refuses too. */
const spendMatch = (cost) => {
  matchSteps += cost;
  if (!(matchSteps <= MATCH_STEPS_MAX)) throw new TooMuchToMatch();
};
/** The refusal of a command whose glob matches spent MATCH_STEPS_MAX, for every agent, the main thread included. */
const TOO_MUCH_TO_MATCH = (agent) => `${agent}: too much to match — the command's patterns would take over ${MATCH_STEPS_MAX} steps against its paths; split it`;
/** The refusal for a TooMuchToRead `e`: its own sentence for a TooMuchToMatch. */
const tooMuch = (e, agent) => (e instanceof TooMuchToMatch ? TOO_MUCH_TO_MATCH : TOO_MUCH_TO_READ)(agent);

/**
 * STEP COSTS (1.17.0, spec T5): a step is charged what it costs, in steps that test a letter, so the budget is spent
 * in about the same time whatever the patterns hold — no clock is read, and a command is refused alike on every
 * machine. Charged as one, a step that tests `[0-9]` cost about seventeen: 1 024 words of it over 20 000 names took
 * 6.5 s to reach the budget. A letter, `?` or `*` step is 1; a bracket's (bracketCost) is BRACKET_STEP_COST and each
 * member: a character (or a class no name falls in) MEMBER_COST, a range RANGE_COST, a class CLASS_COST, and in a set
 * bash reads by collation each member again, a range then COLLATED_RANGE_COST. Measured 2026-12-17 (node 20.19.5,
 * macOS, 18 cores at a load average of 1.1–1.8): the matcher alone, a 40-token pattern of one kind against a name each
 * token matches, 7 interleaved rounds in each of three processes; the median's ratio to a letter step (2.3–2.8 ns),
 * low–high across the processes:
 *   `?` 0.9–1.0, `*` 0.7–0.8, an -iname letter 1.0 (the name is lowercased before it is matched: no step of its own);
 *   `[abc]` 3.1–3.3, `[!abc]` 3.3–3.6, `[abcdefghij]` 6.4–6.8; `[[:alpha:]]` 4.8–5.1, `[[:digit:]]` 4.8–5.0;
 *   `[0-9]` 15.8–17.1, `[a-z]` 15.9–17.1, `[!0-9]` 16.6–17.8, `[a-z0-9_]` 18.2–19.6, five ranges 68–73;
 *   zsh's reading of `[0-9]` (by code point, as T4's zshAlone reads) 2.7–2.8.
 * Fitted over sets of 1, 5 and 20 members of one sort: a bracket's step 1.7–1.8, a character 0.6, a range by code point
 * 1.3–1.5, a range by collation 16.4–17.0 with its code point pass, a class up to 3.9 (`alpha`); rounded up. A name
 * outside ASCII collates slower than its charge: a collated range step on `é` measured 25–27, on Hangul, a ligature or
 * an Arabic-Indic digit 33–36, on U+FDFA about 60; `[[:alpha:]]` on a CJK character 7.5–8.0.
 */
const BRACKET_STEP_COST = 2;
const MEMBER_COST = 1;
const RANGE_COST = 2;
const CLASS_COST = 4;
const COLLATED_RANGE_COST = 16;

/**
 * HIT COSTS (1.17.0, spec T5, the session's ruling 2): a path a glob reaches is charged what it costs, against the
 * same MATCH_STEPS_MAX and in the same letter steps — no budget counted it before, and 1 024 words of `[[:digit:]]`
 * over 20 000 names, each matching most of them, took 2.5 s after the match steps were charged, 0.15 s of it matching.
 * Each push of a walk (globWalk: a hit, a directory it goes on from, or a path already seen) is WALK_PUSH_COST, once
 * per walk; each path expandGlob hands a reader is that reader's cost, every time it reads them: rm's (RM_HIT_COST:
 * rewritesCurated), a recursive one's (RECURSIVE_HIT_COST: curatedUnder), a glob source copied or moved into a
 * directory (COPY_HIT_COST), a find's start point (FIND_HIT_COST: findReaches), the reviewer's fence
 * (FENCE_HIT_COST). Measured 2026-12-17 (node 20.19.5, macOS, 18 cores at a load average of 1.1–1.9), in letter steps
 * of 2.0 ns — the time a step takes when letter steps spend the budget (1 024 words `*` and four letters over 20 000
 * names, no hit: 177–178 ms against 42–43 ms for one word, three processes). A walk's part, in process, expandGlob
 * of a word matching all 20 000 names against one taking the same steps and matching none, 7 rounds in each of three
 * processes: 346–362 ns a hit in bash's walk, 430–443 in the zsh-alone walk with its merge (T4), a seen push less
 * than a new one. A reader's part, the guard as a process, 16 such words against 16 that match nothing, 5 rounds in
 * each of three processes, less the walk's 350 ns: rm 295–311 steps, rm -r 398–405, cp into a directory 555–568, a
 * find's start points 713–894 (-name included), the reviewer's fence outside its project 1 789–1 835. Rounded up.
 * The fixtures' paths were about 60–75 characters and the figures are steady-state (16 words over the same 20 000
 * names): a reader's cost grows with the path's length and a first, cold read costs more — a tester's cold run, one
 * word, 20 000 hits: find's start points about 2.4 times their charge and the fence 2.5 times at 75 characters, the
 * fence 9 times at 470 and 17 times at 864; a reviewer's rm of 26 000 paths 864 characters deep passes after 2.4 s,
 * 13.6 times the letter-only shape. Charged as measured on the short paths; SECURITY says so.
 * Taken first, projectRoots keeps its answer under the cwd as given too: rm's whole hit went from about 650 to 475.
 */
const WALK_PUSH_COST = 225;
const RM_HIT_COST = 315;
const RECURSIVE_HIT_COST = 410;
const COPY_HIT_COST = 575;
const FIND_HIT_COST = 900;
const FENCE_HIT_COST = 1850;

/** Each word's expansion from each base, once per event (expandGlob); and each walk, once per compiled form (walkKey). */
const globCache = new Map();
const walkCache = new Map();

/**
 * The paths a writer's word names (globWalk), kept for the event: a word read from one base is read once, and so are
 * two spellings that compile to one walk (1.16.0) — `ledger'-'*` and `ledger-*` are two texts and one pattern, where
 * `ba'*'*` and `ba**` are two patterns (a quoted `*` is a character). A word whose bracket holds a `/` names what
 * either shell's reading reaches (1.17.0, spec T4): bash's and zsh's (zshComponents), each walked. Each call charges
 * each path `readerCost`, what the caller does with one (HIT COSTS).
 */
function expandGlob(base, word, readerCost) {
  const key = `${base}\0${word}`;
  if (!globCache.has(key)) {
    const walked = (steps) => {
      const walk = walkKey(steps);
      if (!walkCache.has(walk)) walkCache.set(walk, globWalk(steps));
      return walkCache.get(walk);
    };
    const hits = walked(globSteps(base, word));
    const zsh = zshComponents(word);
    if (zsh === null) globCache.set(key, hits);
    else {
      // zsh's reading twice: a `..` after a glob component folded as text, and read as the directory above what the
      // glob matched (globSteps' `up`, fix round 1 of T4) — one walk where the word has no such `..`.
      const paths = new Set(hits.map(({ path }) => path));
      const zshHits = [];
      for (const hit of [...walked(globSteps(base, word, zsh)), ...walked(globSteps(base, word, zsh, true))]) {
        if (!paths.has(hit.path)) { paths.add(hit.path); zshHits.push(hit); }
      }
      globCache.set(key, hits.concat(zshHits));
    }
  }
  const hits = globCache.get(key);
  spendMatch(hits.length * readerCost);
  return hits;
}

/**
 * What a walk (globWalk) reads, as text: each step's text, or its glob's compiled readings (globPattern) — `deep`,
 * `zshAlone`, then the tokens of bash's reading and of zsh's — or null for an `up` (globSteps). Two words with one key
 * are one walk.
 */
function walkKey(steps) {
  const item = (it) => (it.c !== undefined ? it.c : it.lo !== undefined ? [it.lo, it.hi] : { cls: it.cls === null ? null : String(it.cls) });
  const token = (t) => (typeof t === 'string' ? t : t === ANY_ONE ? 1 : t === ANY_RUN ? 2 : [t.negated, t.ranged, t.items.map(item)]);
  return JSON.stringify(steps.map(({ text, glob, up }) => (glob ? [glob.deep, glob.zshAlone, glob.tokens.map(token), glob.zsh && glob.zsh.tokens.map(token)] : up ? null : text)));
}

/**
 * THE PATHS A WRITER'S WORD NAMES once the shell has expanded its globs (1.16.0), each `{ path, link }` that is there,
 * `link` when its last component is a symbolic link. `base` (the event's cwd, or where a `cd` left the shell) is a
 * directory whose own name is never a pattern; the word's components follow it, `.` dropped and `..` folding the one
 * before it as text, and each run of components without a glob is one step, joined. A step holding a glob is matched
 * (globMatches) against the entries of each directory the steps before it reached (readDir); only a directory, or a
 * link, goes on to a next step. A last step without a glob is checked for existence. The word is a pattern
 * (bashWrites' `pattern`): a backslash makes the character after it literal, and a step without a glob is joined
 * without its backslashes. As the shells expand: bash 3.2 lets a pattern opening on `.` match `.` and `..` in a
 * directory component (`.*` then a slash is `../`), and zsh never (a component read as zsh alone reads it, `zshAlone`,
 * 1.17.0: zshComponents); zsh reads a `**` component as zero or more directories, none a dot
 * name or a link, bash as one directory, a link included. A link is never read through: a link a directory component
 * matched goes on through literal steps alone. An `up` step (zsh's `..` after a glob component, globSteps) goes to the
 * directory above each path the steps before it reached, as text, and reads nothing.
 *
 * ONE WALK, first in first out over (directory, step) states, each seen once: the shallow states are read before the
 * deep ones — a `**` spanning no directory first of all — and every read, the existence check included, counts
 * against RM_SCAN_DIRS and the event's budget (spendRead). Every push, a state already seen included, charges
 * WALK_PUSH_COST against the match budget (spendMatch, HIT COSTS). An empty list when the word holds no glob. `steps`
 * are the word's from `base` (globSteps).
 */
function globWalk(steps) {
  if (steps.every(({ glob }) => !glob)) return [];
  const hits = new Map(); // path → its last component is a link
  const seen = new Set();
  const queue = [];
  const push = (path, k, link, depth = 0) => {
    spendMatch(WALK_PUSH_COST);
    const key = `${k} ${depth} ${path}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (k === steps.length) hits.set(path, link);
    else queue.push({ path, k, link, depth });
  };
  push(sep, 0, false);
  let read = 0;
  for (let q = 0; q < queue.length; q++) {
    const { path, k, link, depth } = queue[q];
    const { text, glob, up } = steps[k];
    const last = k === steps.length - 1;
    if (up) { push(dirname(path), k + 1, false); continue; } // the directory above a match, as text (globSteps)
    if (!glob) {
      const p = childPath(path, text);
      if (!last) { push(p, k + 1, link); continue; }
      if (++read > RM_SCAN_DIRS) break;
      spendRead();
      try { push(p, k + 1, lstatSync(p).isSymbolicLink()); } catch (e) { if (e instanceof TooMuchToMatch) throw e; /* else: not there */ }
      continue;
    }
    if (glob.deep && !last) {
      push(path, k + 1, link); // `**` ends here: no more directories
      if (link || depth >= RM_SCAN_DEPTH) continue;
      if (++read > RM_SCAN_DIRS) break;
      spendRead();
      for (const e of readDir(path) ?? []) {
        if (e.name[0] === '.') continue;
        if (e.dir) push(childPath(path, e.name), k, false, depth + 1);
        else if (e.link && depth === 0) push(childPath(path, e.name), k + 1, true);
      }
      continue;
    }
    if (link) continue;
    if (++read > RM_SCAN_DIRS) break;
    spendRead();
    for (const e of readDir(path) ?? []) {
      if ((last || e.dir || e.link) && globMatches(glob, e.name, (e.chars ??= Array.from(e.name)))) push(childPath(path, e.name), k + 1, e.link);
    }
    if (!last && !glob.zshAlone) for (const dot of ['.', '..']) if (globMatches(glob, dot)) push(dot === '.' ? path : dirname(path), k + 1, false);
  }
  return [...hits].map(([path, link]) => ({ path, link }));
}

/**
 * The steps of `word`'s walk from `base` (globWalk): a `{ glob }` for each component holding one, a `{ text }` for each
 * run of the others, joined. Its components are bash's, the word split at every `/`, or `zsh`'s when given
 * (zshComponents), each compiled as zsh alone reads it. A `..` folds the component before it as text; with `up`, in
 * zsh's, a `..` after a glob component (or after such a `..`) is an `{ up }` step instead, the directory above each
 * one the glob matched (fix round 1 of T4, run 2026-12-17: zsh expands `sr[c/x]/../.omelette/backlog.md` to
 * src/../.omelette/backlog.md, and runs nothing when no directory matches `sr[c/x]`). expandGlob reads both.
 */
function globSteps(base, word, zsh = null, up = false) {
  const parts = isAbsolute(word) ? [] : base.split(sep).filter(Boolean).map((text) => ({ text, glob: null }));
  for (const text of zsh ?? word.split(sep)) {
    if (!text || text === '.') continue;
    const before = parts[parts.length - 1];
    if (text === '..' && up && before !== undefined && (before.up || (before.glob && !before.glob.literal))) parts.push({ up: true });
    else if (text === '..') parts.pop();
    else parts.push({ text, glob: globPattern(text, false, zsh !== null) });
  }
  const steps = [];
  for (const { text, glob, up } of parts) {
    const before = steps[steps.length - 1];
    if (up) { steps.push({ up }); continue; }
    const name = glob === null ? text : glob.tokens.join(''); // a component without a glob, its escapes off
    if (glob !== null && !glob.literal) steps.push({ glob });
    else if (before && before.text !== undefined) before.text += sep + name;
    else steps.push({ text: name });
  }
  return steps;
}

/** Each set of roots' `.omelette/` directories, once per event (omeletteDirsUnder): 200 `rm -r` of one tree read it once. */
const scanCache = new Map();

/**
 * Every `.omelette/` directory under `roots` within the scan's bounds, breadth first over all of them at once, from the
 * cache (readDir); an entry that is a link is never followed. Each read counts against the event's budget (spendRead).
 */
function omeletteDirsUnder(roots) {
  const key = roots.join('\0');
  if (!scanCache.has(key)) scanCache.set(key, scanForOmelette(roots));
  return scanCache.get(key);
}

/** …the walk itself, read once per set of roots. */
function scanForOmelette(roots) {
  const found = [];
  let level = roots;
  let read = 0;
  for (let depth = 0; depth <= RM_SCAN_DEPTH && level.length; depth++) {
    const next = [];
    for (const dir of level) {
      if (++read > RM_SCAN_DIRS) return found;
      spendRead();
      for (const entry of readDir(dir) ?? []) {
        if (!entry.dir) continue;
        if (entry.name === '.omelette') found.push(childPath(dir, entry.name));
        else next.push(childPath(dir, entry.name));
      }
    }
    level = next;
  }
  return found;
}

/**
 * The first curated file (sorted) a recursive removal takes with it (1.16.0), or null. `operands`, each `{ path, link
 * }`: the word's own path, and what its glob expanded to (expandGlob). A curated file among them is removed itself.
 * Below them: the curated names in an operand that is a `.omelette/`, in each `.omelette/` under one
 * (omeletteDirsUnder), and in each project's `.omelette/` the cwd lies in that sits under one (`rm -rf .`, `rm -rf
 * ..`); every register redirect under one. An operand that is a symbolic link is removed alone, as rm removes it —
 * unless the word ends in `/` (`follow`): `rm -r lnk/` removes what the link points to (macOS rm, run). Only files
 * that are there, only those `keep` keeps (a `find`'s patterns, findReaches), and none that is `spared` (throwaways).
 */
function curatedUnder(cwd, operands, follow, spared, keep = null) {
  const roots = operands.filter(({ link }) => follow || !link).map(({ path }) => path);
  const under = (p) => roots.some((abs) => p === abs || p.startsWith(abs.endsWith(sep) ? abs : abs + sep));
  const dirs = new Set([...omeletteDirsUnder(roots), ...projectRoots(cwd).map((root) => join(root, '.omelette')).filter(under)]);
  for (const abs of roots) if (basename(abs) === '.omelette') dirs.add(abs);
  const candidates = [...operands.map(({ path }) => path), ...[...registerTargets(cwd)].filter(under)];
  for (const dir of dirs) for (const path of curatedNamesIn(dir)) candidates.push(path);
  return candidates.filter((p) => (keep === null || keep(p)) && rewritesCurated(cwd, p) && !spared(p)).sort()[0] ?? null;
}

/** The paths a `.omelette/` may hold a curated file at: the two fixed names and each `ledger-*.md` it lists (readDir). */
function curatedNamesIn(dir) {
  const paths = CURATED_NAMES.map((name) => join(dir, name));
  for (const { name } of readDir(dir) ?? []) if (LEDGER_NAME.test(name)) paths.push(join(dir, name));
  return paths;
}

/** The text a glob entry of bashWrites is expanded and matched by: its `pattern`, the quoting kept as backslashes (1.16.0). */
const globText = (w) => w.pattern ?? w.rel;

/**
 * The first curated file (sorted) a `find` that deletes (findWrites) reaches from the start point `w.rel`, run in
 * `base` (1.16.0), or null — only files that are there. An expression that is no plain conjunction of name patterns
 * (`all`, findWrites) reaches what `rm -r` of the start point reaches (curatedUnder). Otherwise, without a pattern:
 * the start point itself when it is a curated file, and the curated files in it when it is a `.omelette/`
 * (rewritesCurated passes the fleet home over). With a pattern: whatever curatedUnder reaches under it, a file
 * counting when one pattern matches it as find matches (globPattern with `find`): `-name` its last component,
 * `-iname` the same case-folded, `-path`/`-wholename` the path as find prints it — the start point as written, then
 * the rest — and the `i` forms of those case-folded; under a recursive writer (`deep`) a file counts too when a
 * pattern matches a directory it lies in, from the start point down (`-name .omelette -exec rm -rf {} +`). A glob
 * start point is what it expands to (expandGlob), and a link one is not descended unless the word ends in `/`, as for
 * rm. `spared`: what a delete may take (throwaways).
 */
function findReaches(cwd, base, w, spared) {
  const fold = (text) => text.toLowerCase();
  const compile = (list, as = (text) => text) => list.map((text) => globPattern(as(text), true));
  const names = compile(w.find.names);
  const inames = compile(w.find.inames, fold);
  const paths = compile(w.find.paths);
  const ipaths = compile(w.find.ipaths, fold);
  const patterned = names.length + inames.length + paths.length + ipaths.length > 0;
  const abs = resolve(base, w.rel);
  const starts = w.glob ? expandGlob(base, globText(w), FIND_HIT_COST) : [{ path: abs, link: isLink(abs) }];
  let hit = null;
  for (const start of starts) {
    let found;
    if (w.find.all) found = curatedUnder(cwd, [start], w.rel.endsWith(sep), spared);
    else if (patterned) {
      const written = !w.glob ? w.rel : isAbsolute(w.rel) ? start.path : relative(base, start.path) || '.';
      const prefix = written.endsWith('/') ? written : `${written}/`;
      const printed = (file) => (file === start.path ? written : prefix + relative(start.path, file));
      const matchesAt = (file) => {
        const name = file === start.path ? basename(written) : basename(file);
        const path = printed(file);
        return names.some((p) => globMatches(p, name)) || inames.some((p) => globMatches(p, fold(name)))
          || paths.some((p) => globMatches(p, path)) || ipaths.some((p) => globMatches(p, fold(path)));
      };
      // Under a recursive writer, each directory from the file's own up to the start point, the start point included.
      const matches = !w.find.deep ? matchesAt : (file) => {
        if (matchesAt(file)) return true;
        for (let dir = dirname(file); dir === start.path || dir.startsWith(start.path.endsWith(sep) ? start.path : start.path + sep); dir = dirname(dir)) {
          if (matchesAt(dir)) return true;
          if (dir === start.path) break;
        }
        return false;
      };
      found = curatedUnder(cwd, [start], w.rel.endsWith(sep), spared, matches);
    } else {
      const candidates = basename(start.path) === '.omelette' ? curatedNamesIn(start.path) : [];
      candidates.push(start.path);
      found = candidates.filter((p) => rewritesCurated(cwd, p) && !spared(p)).sort()[0] ?? null;
    }
    if (found !== null && (hit === null || found < hit)) hit = found;
  }
  return hit;
}

/**
 * Does a Bash write to `path` REWRITE a curated file? Only one that is there:
 * an absent target has nothing to truncate, for Bash as for Write. A bare name
 * (after a `cd`) is there when a curated file carrying it is.
 */
function rewritesCurated(cwd, path) {
  if (isAbsolute(path)) return isCurated(cwd, path) && isPresent(path);
  if (!isCuratedName(cwd, path)) return false;
  const carrying = [...registerTargets(cwd)].filter((p) => basename(p) === path);
  if (isCuratedFileName(path)) carrying.push(...projectRoots(cwd).map((root) => join(root, '.omelette', path)));
  return carrying.some(isPresent);
}

/**
 * A command's arguments as getopt splits them: the OPTIONS — a short cluster
 * letter by letter, a long one by name — each with the value it takes, for the
 * letters in `valueShort` and the names in `valueLong` (the rest of the
 * cluster, the part after `=`, or the next word); and the OPERANDS, every other
 * word wherever it sits, and every word after a bare `--`.
 */
function parseArgs(args, valueShort = '', valueLong = []) {
  const options = [];
  const operands = [];
  for (let k = 0; k < args.length; k++) {
    const word = args[k];
    if (word === '--') { for (let r = k + 1; r < args.length; r++) operands.push(args[r]); break; }
    if (word === '-' || !word.startsWith('-')) { operands.push(word); continue; }
    if (word.startsWith('--')) {
      const eq = word.indexOf('=');
      const name = eq < 0 ? word : word.slice(0, eq);
      options.push({ name, value: eq >= 0 ? word.slice(eq + 1) : valueLong.includes(name) ? args[++k] : undefined });
      continue;
    }
    for (let j = 1; j < word.length; j++) {
      if (!valueShort.includes(word[j])) { options.push({ name: `-${word[j]}` }); continue; }
      options.push({ name: `-${word[j]}`, value: j < word.length - 1 ? word.slice(j + 1) : args[++k] });
      break;
    }
  }
  return { options, operands };
}

const writesOf = (words, kind = 'write') => words.map((word) => ({ word, kind }));

/** `tee` writes every file it is handed, and only appends to them under `-a`/`--append`. */
function teeWrites(args) {
  const { options, operands } = parseArgs(args);
  return writesOf(operands, options.some(({ name }) => name === '-a' || name === '--append') ? 'append' : 'write');
}

/**
 * `sed` rewrites its files under an in-place flag: `-i` alone or with a suffix
 * attached (`-i.bak`), `--in-place[=suffix]`, or an `i` in a short cluster
 * before a letter that takes a value (`-Ei`, `-ni`) — and BSD's `-I` in each
 * place of `-i` (1.19.0; GNU sed has none). BSD's `-i` takes its
 * suffix as the next word — `sed -i '' …` — read as one when it is empty or a
 * dot and a name without a `/`. The script is the first operand unless
 * `-e`/`-f` supplied one; every other operand is a file it rewrites.
 */
function sedWrites(args) {
  let inPlace = false;
  let script = false;
  const operands = [];
  for (let k = 0; k < args.length; k++) {
    const word = args[k];
    if (word === '--') { for (let r = k + 1; r < args.length; r++) operands.push(args[r]); break; }
    if (word === '-' || !word.startsWith('-')) { operands.push(word); continue; }
    if (word.startsWith('--')) {
      const eq = word.indexOf('=');
      const name = eq < 0 ? word : word.slice(0, eq);
      if (name === '--in-place') inPlace = true;
      else if (name === '--expression' || name === '--file' || name === '--line-length') {
        script = script || name !== '--line-length';
        if (eq < 0) k++;
      }
      continue;
    }
    for (let j = 1; j < word.length; j++) {
      const ch = word[j];
      if (ch === 'i' || ch === 'I') {
        inPlace = true;
        const suffix = args[k + 1];
        if (j === word.length - 1 && typeof suffix === 'string' && /^(?:$|\.[^/]*$)/.test(suffix)) k++;
        break;
      }
      if (ch === 'e' || ch === 'f' || ch === 'l') {
        script = script || ch !== 'l';
        if (j === word.length - 1) k++;
        break;
      }
    }
  }
  return inPlace ? writesOf(script ? operands : operands.slice(1)) : [];
}

/**
 * `perl` rewrites its files under `-i`: a short cluster holding `i` before a
 * letter whose value runs to the end of the cluster (`-pi`, `-i.bak`; in `-pie`
 * the `e` is the suffix). The program is the value of `-e`/`-E` — the rest of
 * the cluster or the next word — or else the first operand; every other operand
 * is a file. `perl -ne print f` reads.
 */
function perlWrites(args) {
  let inPlace = false;
  let code = false;
  const operands = [];
  for (let k = 0; k < args.length; k++) {
    const word = args[k];
    if (word === '--') { for (let r = k + 1; r < args.length; r++) operands.push(args[r]); break; }
    if (word === '-' || !word.startsWith('-')) { operands.push(word); continue; }
    for (let j = 1; j < word.length && word[1] !== '-'; j++) {
      const ch = word[j];
      if (ch === 'i') { inPlace = true; break; }
      if (ch === 'e' || ch === 'E') { code = true; if (j === word.length - 1) k++; break; }
      if ('CDFIMVdmx'.includes(ch)) break; // the rest of the cluster is this letter's value
    }
  }
  return inPlace ? writesOf(code ? operands : operands.slice(1)) : [];
}

/** `sort -o <file>` writes that file, its input included (`sort -o f f` sorts f in place). */
function sortWrites(args) {
  const { options } = parseArgs(args, 'kotST', ['--output']);
  return writesOf(options.filter(({ name, value }) => (name === '-o' || name === '--output') && value !== undefined).map(({ value }) => value));
}

/**
 * `mv` and `cp` write their DESTINATION: the last operand, or `-t <dir>`'s
 * directory with each source's name. A destination that is a directory — a
 * trailing `/`, `.`, `..`, or one that exists (`intoDir`) — takes each source
 * under its own name: `mv /tmp/backlog.md .omelette` replaces the backlog.
 * `-T` says the destination is a file. Moving a curated file AWAY writes
 * nothing curated, and is how one is replaced on purpose. Each source taken
 * under its own name carries `from` (the source) and `into` (the directory):
 * a glob source lands as the names it expands to (bashTruncates, 1.16.0).
 *
 * copyLikeWrites (1.16.0) is that rule for every command that writes as cp
 * does: `short` and `long` are the options that take a value, and `target`
 * says the command has cp's `-t`/`-T` (rsync's `-t` keeps times).
 */
function copyLikeWrites(args, intoDir, { short = 'St', long = ['--suffix', '--target-directory'], target = true } = {}) {
  const { options, operands } = parseArgs(args, short, long);
  const has = (...names) => target && options.find(({ name }) => names.includes(name));
  const under = (dir, sources) => sources.map((src) => ({ word: join(dir, basename(src)), kind: 'write', from: src, into: dir }));
  const toDir = has('-t', '--target-directory');
  if (toDir) return typeof toDir.value === 'string' ? under(toDir.value, operands) : [];
  if (operands.length < 2) return [];
  const dest = operands[operands.length - 1];
  const into = !has('-T', '--no-target-directory') && intoDir(dest);
  return [...writesOf([dest]), ...(into ? under(dest, operands.slice(0, -1)) : [])];
}
const copyWrites = (args, intoDir) => copyLikeWrites(args, intoDir);

/**
 * `mv` writes as cp does (copyLikeWrites), and each SOURCE leaves its place (1.16.0, the session's ruling on T6): an
 * entry of kind `away` — every operand under `-t <dir>`, else all but the last. Only the reviewer's fence reads one
 * (a file moved out of the project is gone from it, as one removed is); the curated rule reads `write` entries, so
 * moving a curated file away stays the way to replace it, and the touched record lists none.
 */
function moveWrites(args, intoDir) {
  const { options, operands } = parseArgs(args, 'St', ['--suffix', '--target-directory']);
  const toDir = options.find(({ name }) => name === '-t' || name === '--target-directory');
  const sources = !toDir ? operands.slice(0, -1) : typeof toDir.value === 'string' ? operands : [];
  return [...copyLikeWrites(args, intoDir), ...sources.map((word) => ({ word, kind: 'away' }))];
}

/** `dd` writes the file each `of=<file>` operand names (1.16.0); an empty `of=` names none (dd refuses it, run). */
const ddWrites = (args) => writesOf(args.filter((arg) => arg.startsWith('of=') && arg.length > 3).map((arg) => arg.slice(3)));

/**
 * Does an `ln` option replace what lies at the link's name: `-f`, `--force` or a prefix of it (GNU), or `-F`, which
 * implies `-f` in macOS ln (run: `ln -sF /dev/null <file>` replaces the file)?
 */
const forceOption = (name) => name === '-f' || name === '-F' || (name.length > 2 && '--force'.startsWith(name));

/**
 * `ln` (1.16.0) writes only when forced (forceOption) — without it an existing name is an error, the file left as it
 * was — and then as cp does (copyLikeWrites): the link it replaces. With one operand the link is made in the cwd
 * under the source's last component (macOS ln, run).
 */
function lnWrites(args, intoDir) {
  const { options, operands } = parseArgs(args, 'St', ['--suffix', '--target-directory']);
  if (!options.some(({ name }) => forceOption(name))) return [];
  const writes = copyLikeWrites(args, intoDir);
  return writes.length || operands.length !== 1 ? writes : writesOf([basename(operands[0])]);
}

/**
 * `rsync` (1.16.0) writes its destination as cp does, the last operand; it has no `-t`/`-T` of cp's. Its options
 * that take a value (RSYNC_VALUES) take it, attached or as the next word, wherever they stand — after the operands
 * too (run: `rsync -a src/x .omelette/ -e ssh` and `… .omelette/backlog.md --log-file l` write the backlog). (A
 * source that is not a regular file, `/dev/null`, is skipped by rsync — run — and refused here by its destination
 * alone.)
 *
 * Two options remove files besides (the session's ruling on T5b, round 1): a delete option (RSYNC_DELETES) makes the
 * destination a recursive operand, as `rm -r` of it — whatever curated file lies under it is refused, though rsync
 * removes only what the sources lack; `--remove-source-files` writes each source, as `rm` of it. A long option is
 * the one it spells among RSYNC_LONG (spelledOption).
 */
function rsyncWrites(args, intoDir) {
  const writes = copyLikeWrites(args, intoDir, { ...RSYNC_VALUES, target: false });
  const { options, operands } = parseArgs(args, RSYNC_VALUES.short, RSYNC_VALUES.long);
  if (operands.length < 2) return writes;
  const spelled = options.filter(({ name }) => name.startsWith('--')).map(({ name }) => spelledOption(RSYNC_LONG, name));
  if (spelled.some((name) => RSYNC_DELETES.has(name))) writes.push({ word: operands[operands.length - 1], kind: 'write', recursive: true });
  if (spelled.includes('--remove-source-files')) for (const word of operands.slice(0, -1)) writes.push({ word, kind: 'write' });
  return writes;
}

/**
 * The rsync options that delete in the destination: macOS rsync's (openrsync, "rsync version 2.6.9 compatible";
 * `rsync --help`, `man rsync`). Each deletes run there but `--delete-excluded`, which alone deletes nothing (run), read
 * as one all the same (the ruling).
 */
const RSYNC_DELETES = new Set(['--del', '--delete', '--delete-after', '--delete-before', '--delete-delay', '--delete-during', '--delete-excluded']);
/**
 * Every long option of macOS rsync that opens as one of those read here does, `--del…` or `--re…`: a prefix is the
 * one option it spells among them, as rsync reads it (run: `--delete-a` deletes and `--rem` removes the sources;
 * `--dele`, `--delete-d` and `--re` are ambiguous, and rsync refuses them).
 */
const RSYNC_LONG = [...RSYNC_DELETES, '--delay-updates', '--read-batch', '--recursive', '--relative', '--remove-source-files'];
/**
 * The options of macOS rsync (openrsync, `man rsync`) that take a value, attached or as the next word (1.16.0, run:
 * `--exclude x`, `--log-file l`, `-e ssh` after the operands): a value is never an operand. A prefix of one is not
 * read as it (openrsync refuses `--exc x` as ambiguous, run).
 */
const RSYNC_VALUES = {
  short: 'BTef',
  long: [
    '--address', '--backup-dir', '--block-size', '--bwlimit', '--checksum-seed', '--chmod', '--compare-dest', '--compress-level',
    '--config', '--contimeout', '--copy-dest', '--exclude', '--exclude-from', '--files-from', '--filter', '--include', '--include-from',
    '--link-dest', '--log-file', '--log-file-format', '--max-delete', '--max-size', '--min-size', '--modify-window', '--only-write-batch',
    '--out-format', '--partial-dir', '--password-file', '--port', '--protocol', '--read-batch', '--rsh', '--rsync-path', '--sockopts',
    '--suffix', '--temp-dir', '--timeout', '--write-batch',
  ],
};

/**
 * `install` (1.16.0) writes nothing under `-d`/`--directory`, and otherwise its destination as cp does. A letter
 * whose value differs between GNU and BSD install (`-S`, `-T`, `-B`) is read as taking none: the destination is the
 * last operand either way. (`-t` and the long options are GNU's; macOS install refuses them, run.)
 */
const INSTALL_VALUES = { short: 'gmot', long: ['--group', '--mode', '--owner', '--suffix', '--target-directory', '--strip-program'] };
function installWrites(args, intoDir) {
  const { options } = parseArgs(args, INSTALL_VALUES.short, INSTALL_VALUES.long);
  if (options.some(({ name }) => name === '-d' || name === '--directory')) return [];
  return copyLikeWrites(args, intoDir, INSTALL_VALUES);
}

/**
 * find's options before its start points: BSD's `-H -L -P -E -X -d -s -x`, clustered as getopt reads them (macOS
 * find, run), and GNU's `-O<n>` (macOS find refuses it, run; read for GNU's, unrun).
 */
const FIND_LEADING = /^-(?:[HLPEXdsx]+|O\d*)$/;
/** The primaries that run a command on what find finds, up to a `;` or a `+`. */
const FIND_EXEC = new Set(['-exec', '-execdir', '-ok', '-okdir']);
/** The primaries whose value is a pattern, and the field of the `find` entry that keeps it. */
const FIND_PATTERNS = new Map([['-name', 'names'], ['-iname', 'inames'], ['-path', 'paths'], ['-wholename', 'paths'], ['-ipath', 'ipaths'], ['-iwholename', 'ipaths']]);
/**
 * The words that make a find expression more than a plain conjunction (1.16.0): a negation, an alternative, a list, a
 * group, and a pattern the guard does not match (`-regex`, `-iregex`). An expression holding one may select any file.
 */
const FIND_NOT_PLAIN = new Set(['!', '-not', '-o', '-or', ',', '(', ')', '-regex', '-iregex']);
/**
 * The primaries that print the names find reaches (1.17.0, findWrites' `printed`), each with the number of words it
 * takes: `-print`, `-print0`, `-ls` (its last field the name; run, macOS find) and GNU's `-printf <format>` (macOS find
 * refuses it, run; read for GNU's, unrun).
 */
const FIND_PRINTS = new Map([['-print', 0], ['-print0', 0], ['-ls', 0], ['-printf', 1]]);

/**
 * The shells whose `-c` runs a script an `-exec` of find hands the names it finds (1.17.0, scriptWrites): `ksh` too
 * (the session's ruling R6; run 2026-12-17, /bin/ksh: `ksh -c 'rm "$1"' _ f` removes f).
 */
const SCRIPT_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
/**
 * A positional parameter in a script's word, quoted or not as unquote leaves it: `$0`–`$9`, `$@`, `$*`, and each in
 * braces, `${1}`, `${@}` (the session's ruling R4; run 2026-12-17: `sh -c 'rm "${1}"' _ f` removes f).
 */
const POSITIONAL = /\$(?:[0-9@*]|\{[0-9@*]\})/g;
/**
 * A positional under an operator, `${1%.bak}`, `${!1}` (run 2026-12-17: `sh -c 'rm "${1%.bak}"' _ f` removes f). Not
 * its length, `${#1}`, which names nothing (release fix C6).
 */
const OPERATED_POSITIONAL = /\$\{(?:![0-9@*]|[0-9@*][^}])/;
/**
 * A word that is one expansion the guard does not perform, whole (the session's ruling R7): `$name`, `${…}`, `$(…)` or
 * a backquoted command — not `$1.bak`, which holds more.
 */
const EXPANSION_WORD = /^(?:\$[A-Za-z_]\w*|\$\{.*\}|\$\(.*\)|`.*`)$/s;
/** A leading run of `./` (the session's ruling R2): `./{}` and `"././$1"` name what `{}` and `$1` name (run 2026-12-17). */
const DOT_SLASHES = /^(?:\.\/+)+/;
/** A word that is FED behind a run of `./` as FED (DOT_SLASHES), any other as it is. */
const fedName = (word) => (word.replace(DOT_SLASHES, '') === FED ? FED : word);

/**
 * WHAT A WRITE MAKES OF THE NAME A FIND HANDS IT (1.17.0, release fix C1): 'name' where the name ends the written word,
 * whatever stands before it — `./{}`, `.omelette/../{}`, `"${x}$1"`; 'under' where a path goes on behind it —
 * `{}/backlog.md`, `"$1"/backlog.md`, written under a directory the find hands (run 2026-12-17, real find, xargs and rm
 * in bash 3.2 and zsh 5.9: each removed the backlog); null where the word holds no name, or other text follows the
 * name — `{}.bak` and `"$1.bak"` name another file (the same run: each left it). A source that lands in a directory by
 * its last component (`from`, copyLikeWrites) is read as before: `mv {} .omelette/archive/` is the way out.
 *
 * WHAT MAY BE NOTHING BEHIND THE NAME IS NOTHING (fix round 1 of the release fix, restOfName): an expansion, a
 * substitution or a `*` behind it may be empty, and a brace may expand to an empty alternative — `-exec rm {}$x \;`,
 * `{}{,}`, `xargs -I{} rm {}$(true)`, `sh -c 'rm "$1"$x'` and `'rm "$1"*'` remove the name itself in both shells (run
 * 2026-12-17) — so the rest is read with each of them empty: the name where nothing is left, under it where a `/`
 * opens what is. A literal text still names another file: `{}.bak`, `{}$x.bak`.
 */
function fedPart({ word, from }) {
  if ((from ?? '').includes(FED)) return null;
  const at = word.lastIndexOf(FED);
  if (at < 0) return null;
  return restOfName(word.slice(at + FED.length));
}

/** fedPart's reading of the text behind the name: 'name', 'under' or null, each brace alternative with what may be empty taken out. */
function restOfName(rest) {
  if (rest === '' || rest.startsWith('/')) return rest === '' ? 'name' : 'under';
  const words = braceWords(rest);
  if (words === BRACE_OVERFLOW) return 'under';
  let part = null;
  for (const alternative of words ?? [rest]) {
    let left = '';
    for (let i = 0; i < alternative.length && !left; i++) {
      const end = expansionEnd(alternative, i);
      if (end >= 0) i = end;
      else if (alternative[i] !== '*') left = alternative[i];
    }
    if (left === '/') return 'under';
    if (left === '') part = 'name';
  }
  return part;
}

/**
 * The script of `sh -c <script> [name [args…]]` and its kin, or null: the first word that is no option, once an option
 * cluster before it holds `c` — `-ec`, `-c -e` — past `-o <option>` and `+o <option>` (bash's `-O` and `+O` too), a
 * long option (`--norc`), and a `--` or a lone `-`, either of which ends the options (run, /bin/sh, /bin/bash,
 * /bin/zsh, /bin/dash, /bin/ksh: each form runs its script; `-c - '<script>'` in all five, 2026-12-17). Where that walk
 * places no script — a word that is no option stood before any `c`, as a long option's value does (`bash --rcfile
 * /dev/null -c '<script>'` and `--init-file` run theirs, 2026-12-17) — it fails closed (the session's ruling R5): the
 * walk starts again at the first cluster that holds `c`, wherever it stands among the shell's words.
 *
 * WHERE THE SHELLS MAY PLACE IT APART, THE WALK IS NOT SURE (1.17.0, release fix C4): `{ script, sure }`, `sure`
 * false once it stepped over a word the five shells do not all read as the walk does (run 2026-12-17, each in all
 * five): a long option, which bash 3.2 may take the next word for (`--rcfile -c --init-file true -c '<script>'` runs
 * the script in bash, the walk placed `true`); a cluster holding a character that is no letter (`-0c`, `-c1`: zsh's
 * digit options, a usage error elsewhere); one with an `o` or `O` before its last letter (`-c -onoglob '<script>'`:
 * zsh and ksh take the rest as its value and run the script, the others refuse it). A `+` cluster holding `c` places
 * the script as a `-` one does: `+c '<script>'` runs it in all five.
 *
 * A cluster of letters that holds `c` is told by a scan in one pass (fix round 2 of the release fix): the regexp it
 * replaces, `/^[-+][A-Za-z]*c[A-Za-z]*$/`, tried every `c` of a cluster that ends in no letter, and `find /dev/null
 * -exec sh -c` + 20 000 more `c` + `1 \;` took it 0.17 s, four times that at twice the length (measured 2026-12-17).
 */
function inlineScript(args) {
  const placed = scriptFrom(args, 0);
  if (placed !== null) return placed;
  const at = args.findIndex((word) => LETTER_CLUSTER.test(word) && word.includes('c', 1));
  return at < 0 ? null : scriptFrom(args, at);
}

/** A cluster of options that is only letters behind its `-` or `+` (inlineScript). */
const LETTER_CLUSTER = /^[-+][A-Za-z]*$/;

/** inlineScript's walk over the shell's words from `from`. */
function scriptFrom(args, from) {
  let c = false;
  let sure = true;
  for (let k = from; k < args.length; k++) {
    const word = args[k];
    if (word === '--' || word === '-') return c && k + 1 < args.length ? { script: args[k + 1], sure } : null;
    if (word.startsWith('--')) { sure = false; continue; }
    if (/^[-+]./s.test(word)) {
      if (word.includes('c')) c = true;
      const value = word.search(/[oO]/);
      if (!/^[-+][A-Za-z]+$/.test(word) || (value > 0 && value < word.length - 1)) sure = false;
      else if (value > 0) k++;
      continue;
    }
    return c ? { script: word, sure } : null;
  }
  return null;
}

/**
 * What a shell's `-c` script writes of the names an `-exec` of find hands it (1.17.0, spec T3.4), the script read as a
 * command line (tokenize, simpleCommands): each positional (POSITIONAL) stands as FED — `sh -c 'rm "$1"' _ {}` and
 * `bash -c 'rm "$0"' {}` remove what the find reaches (run 2026-12-16), whichever positional holds the name — and a
 * writer of WORD_RULES (fedWrites) or a write redirection whose operand is FED writes it: `sh -c ': > "$1"' _ {}`
 * truncates it (run, macOS find). So does one behind a run of `./` (fedName: `rm "./$1"`). A script whose brackets
 * spent the scan budget is read as writing every name it is handed.
 *
 * A SCRIPT THAT READS THE NAMES (the session's ruling R7): one that names a positional in any spelling (POSITIONAL,
 * OPERATED_POSITIONAL) or holds `for <name>; do` / `for <name> do`, which walks them. In it an operand that is an
 * expansion the guard does not perform (EXPANSION_WORD) stands as FED too, and so does what an `xargs <writer>` writes
 * of the names it is handed. Run 2026-12-17, each removes or empties the file it is handed: `for f; do rm "$f"; done`,
 * `for f do rm "$f"; done`, `x=$1; rm "$x"`, `x=$1; : > "$x"`, `rm "$(echo $1)"`, a backquoted `echo $1`, `echo "$1"
 * | xargs rm`; `rm -f "$1.bak"` leaves it.
 *
 * A NAME WRITTEN WITH MORE AROUND IT (1.17.0, release fix C1, fedPart): a write whose word holds the name behind any
 * prefix, or under it, writes it: `rm "${x}$1"`, `rm -f "$1"/backlog.md` — the second `deep`, as `rm -r` is, for the
 * directory the find hands it. A script that holds the name itself, `{}` behind a `;` (`f={}; rm "$f"`), reads it as
 * one that names a positional does. And where the walk is not sure where the script stands (inlineScript, release fix
 * C4), the script is read as writing every name it is handed, besides what it is read to write.
 *
 * AN EXPANSION THAT HOLDS THE NAME IS THE NAME, WHATEVER STANDS AROUND IT (fix round 1 of the release fix, nameSpelled):
 * a variable set from it, a positional under an operator, a substitution that names it — so a path under it writes
 * under the directory the find hands, as `"$1"/backlog.md` does.
 */
function scriptWrites(name, args, intoDir) {
  if (!SCRIPT_SHELLS.has(name)) return [];
  const placed = inlineScript(args);
  if (placed === null) return [];
  const { sure } = placed;
  let script = placed.script;
  let read = tokenize(script);
  if (read.exhausted) return [{ word: FED, kind: 'write' }];
  // Each expansion that holds the name is read as `$1` (nameSpelled): `f=$1; rm "$f/backlog.md"`.
  const spelled = nameSpelled(script, read);
  if (spelled !== script) {
    script = spelled;
    read = tokenize(script);
    if (read.exhausted) return [{ word: FED, kind: 'write' }];
  }
  const { tokens, targets, closers } = read;
  // `for <name> do <command>` on one line is one run named `for` (simpleCommands): its command is read as one of its own,
  // each word with tokenize's count of its closers (fix round 3 of the release fix: `for f do (rm "a(b)/../$f"); done`).
  const commands = simpleCommands(tokens, closers).flatMap((c) => (c.folded === 'for' && c.args[1] === 'do'
    ? [c, ...simpleCommands(c.raw.slice(2).map((text, k) => ({ text, separator: false, shut: c.shut[k + 2] })))] : [c]));
  const reads = script.replace(POSITIONAL, FED) !== script || OPERATED_POSITIONAL.test(script)
    || commands.some(({ folded, args: words }) => folded === 'for' && (words.length === 1 || words[1] === 'do'));
  // The name itself, `{}` behind a `;`, may stand in an expansion an operand is (`f={}; rm "$f"`); its xargs is not
  // handed the names for it (`echo hi | xargs -I{} rm {}` runs `rm hi`, find replacing both `{}`; run 2026-12-17).
  const holdsName = script.includes(FED);
  const fedWord = (word) => ((reads || holdsName) && EXPANSION_WORD.test(word.replace(DOT_SLASHES, '')) ? FED : fedName(word.replace(POSITIONAL, FED)));
  const writes = targets.map(({ path, op }) => ({ word: fedWord(path), kind: APPEND_REDIRECTS.has(op) ? 'append' : 'write' }));
  if (!sure) writes.push({ word: FED, kind: 'write' });
  for (const { folded, args: words, raw, shut } of commands) {
    appendAll(writes, fedWrites(folded, words.map(fedWord), intoDir).fed);
    if (!reads || folded !== 'xargs') continue;
    // The command the xargs runs, past its own options, each placeholder (or, with none, two words after its words —
    // the names may be several, as bashWrites reads a pipeline's xargs: release fix C5) FED — the one xargs replaces
    // (fix round 3 of the release fix), none where a `-J` that no word is appends them (fix round 4) — each word
    // without its closers, as bashWrites reads them.
    const xargsWords = [{ text: 'xargs', separator: false }, ...raw.map((text, k) => ({ text: bare({ text, shut: shut[k] }), separator: false }))];
    const { start, replaced, joins } = xargsCommand(xargsWords, 0);
    const [{ folded: runs, args: runArgs }] = simpleCommands(xargsWords.slice(start));
    const replace = joins && !runArgs.includes(replaced[0]) ? [] : replaced;
    const handed = replace.length ? runArgs.map((arg) => fedName(replace.reduce((text, r) => text.split(r).join(FED), arg))) : [...runArgs, FED, FED];
    appendAll(writes, fedWrites(runs, handed, intoDir).fed);
  }
  return writes.flatMap((w) => {
    const part = fedPart(w);
    return part === null ? [] : [part === 'under' ? { ...w, recursive: true } : w];
  });
}

/**
 * Does a text hold a positional, plain or braced, or one under an operator that is no length and no indirection
 * (`${1%/}`): what holds the name — a `$` and a digit, `@` or `*`, or a `${` and one with a `}` anywhere behind it.
 * Told in one pass each (fix round 2 of the release fix): the regexp it replaces, `\{[0-9@*][^}]*\}` among its
 * branches, ran to the end of the text from every `${1` that no `}` follows, and `x=` + 120 000 `\${1` in a script
 * `find -exec sh -c` runs took 21 s (run 2026-12-17).
 */
function holdsPositional(text) {
  if (PLAIN_POSITIONAL.test(text)) return true;
  const at = text.search(BRACED_POSITIONAL);
  return at >= 0 && text.includes('}', at + 3);
}
const PLAIN_POSITIONAL = /\$[0-9@*]/;
const BRACED_POSITIONAL = /\$\{[0-9@*]/;

/**
 * The script with each expansion that holds the name a find hands it spelled `$1`, which scriptWrites reads as the
 * name (fix round 1 of the release fix): a positional under an operator (`${1%/}`, holdsPositional — not `${#1}`, its
 * length, nor `${!1}`); a variable some word of the script sets from the name (`f=$1`, `f="$1"`, `f={}`, `f=$(dirname
 * "$1")`, `g=$f`) or that a `for` walks the names with (`for f; do`, `for f in "$@"`), as `$f`, `${f}` or
 * `${f…}`; and a substitution whose text names any of them (`$(echo $1)`). Run 2026-12-17, real find, rm, cp and sh in
 * bash 3.2 and zsh 5.9, each removed or emptied the backlog the find reached: `f=$1; rm "$f/backlog.md"`, `f=$1; rm
 * $f/backlog.md`, `f=$1; rm "${f}/backlog.md"`, `f={}; rm "$f/backlog.md"`, `for f; do rm "$f/backlog.md"; done`, `f=$1;
 * : > "$f/backlog.md"`, `f=$1; cp /dev/null "$f/backlog.md"`, `rm "${1%/}/backlog.md"`, `rm "$(echo $1)/backlog.md"`.
 * Read past quotes as the shell reads them: inside `'…'` or `$'…'` nothing is an expansion. The script as it is where
 * nothing is spelled anew.
 */
function nameSpelled(script, { tokens, subs, closers }) {
  const marked = new Set();
  const refersTo = (text) => {
    if (holdsPositional(text) || text.includes(FED)) return true;
    for (let i = text.indexOf('$'); i >= 0; i = text.indexOf('$', i + 1)) {
      const name = /^\{?([A-Za-z_]\w*)/.exec(text.slice(i + 1, i + 66))?.[1];
      if (name !== undefined && marked.has(name)) return true;
    }
    return false;
  };
  for (const c of simpleCommands(tokens, closers)) {
    if (c.folded !== 'for' || !c.args.length) continue;
    if (c.args.length === 1 || c.args[1] === 'do' || (c.args[1] === 'in' && c.args.slice(2).some(refersTo))) marked.add(c.args[0]);
  }
  const subsAt = new Map();
  for (const { text, at } of subs) subsAt.set(at, (subsAt.get(at) ?? false) || refersTo(text));
  tokens.forEach((token, k) => {
    const set = token.separator ? null : /^([A-Za-z_]\w*)\+?=(.*)$/s.exec(token.text);
    if (set !== null && (refersTo(set[2]) || subsAt.get(k) === true)) marked.add(set[1]);
  });
  let out = '';
  let double = false;
  let changed = false;
  for (let i = 0; i < script.length; i++) {
    const c = script[i];
    if (c === '\\') { out += script.slice(i, i + 2); i++; continue; }
    if (!double && (c === "'" || (c === '$' && script[i + 1] === "'"))) {
      const stop = c === "'" ? script.indexOf("'", i + 1) : ansiC(script, i + 2).end;
      const close = stop < 0 ? script.length : stop;
      out += script.slice(i, close + 1);
      i = close;
      continue;
    }
    if (c === '"') { double = !double; out += c; continue; }
    const end = expansionEnd(script, i);
    if (end < 0) { out += c; continue; }
    const span = script.slice(i, end + 1);
    const plain = /^\$(?:[0-9@*]|\{[0-9@*]\})$/.test(span);
    if (!plain && refersTo(span)) { out += '$1'; changed = true; } else out += span;
    i = end;
  }
  return changed ? out : script;
}

/**
 * `find` (1.16.0) writes under its start points when its expression holds `-delete`, or `-exec`, `-execdir`, `-ok`
 * or `-okdir` running a command whose own rule (WORD_RULES, read by fedWrites with each `{}` standing as FED) writes
 * the names find hands it: `-exec rm {} +`, `-exec sed -i '' s/a/b/ {} +`, `-exec cp x {} \;` — not `-exec sed -n 1p
 * {} \;`, which reads, nor `-exec cp {} /tmp/ \;`, which writes elsewhere. Each start point is then one entry
 * carrying `find`, the expression's patterns — `{ names, inames, paths, ipaths }`, the values of `-name`, `-iname`,
 * `-path`/`-wholename` and `-ipath`/`-iwholename` — and bashTruncates reads what each one reaches (findReaches); of
 * kind `away` when the command only takes the names away (`-exec mv {} .omelette/archive/ \;`: the curated rule's way
 * out, which only the reviewer's fence reads). What the command writes of its own words is a write like any command's
 * (`-exec cp {} out/ \;` writes `out/`, `find /dev/null -exec rm .omelette/backlog.md \;` the backlog). The command
 * is read as any command is (simpleCommands): `-exec env rm {} +` runs rm.
 *
 * WHAT THE PATTERNS SELECT (1.16.0): only a plain conjunction of name patterns narrows what is written — an
 * expression with none, or with any word of FIND_NOT_PLAIN, is read as `rm -r` of its start points (`all`: `find .
 * -delete`, `find . -type f -delete`, `find . ! -name x -delete`), save `-delete` beside a plain `-type d`, which
 * removes empty directories alone (`find . -type d -empty -delete`): of kind `away`, no file the curated rule reads,
 * and a write under its start points for the reviewer's fence (1.16.0, run on macOS find: `find src -type d -empty
 * -delete` removes src/empty and leaves the files). A writer that removes what it is handed
 * recursively (`-exec rm -rf {} +`) takes what lies under a directory it is handed: `deep`, a pattern that matches a
 * curated file's directory, or one above it, under the start point is a hit (`-name .omelette -exec rm -rf {} +`).
 * A test that stands after `-delete` or an `-exec` is read as narrowing nothing (`late`): `find . -delete -name x` and
 * `find . -delete -type d` delete everything under the start point (run, macOS find), and are read as `all` — also
 * where the earlier action only reads (`-exec echo {} \; -name x -delete`), an accepted over-refusal.
 *
 * A SHELL'S SCRIPT (1.17.0, spec T3.4): an `-exec sh -c '<script>' …` (bash, zsh, dash, ksh; `-execdir`, `-ok`) writes
 * the names found where a writer in the script writes a positional (scriptWrites). That makes a second reading of the
 * find, as one whose command writes them, each of its entries `curatedOnly`; the reading above stays as it was, and
 * the second is left out where the first already writes as much. A find the script runs on a name writes beneath it,
 * `deep`, as `rm -r` of it does (the session's ruling R3; run 2026-12-17: `find . -name d -exec sh -c 'find "$1"
 * -delete' _ {} \;` removes d/f).
 *
 * WHAT IT PRINTS (1.17.0, spec T3.2): with `printed` — `{ deep, act }`, the writer an xargs runs on this find's output
 * (bashWrites) — the names it prints are written, as `-delete` writes them: each primary of FIND_PRINTS is an action
 * where it stands, and with none the implicit `-print` stands after every test (run: `find src -print -name a.js`
 * prints all of src). `deep`: the writer removes recursively (`| xargs rm -rf`); a `-type d` takes nothing away alone
 * then (run: `find . -type d -name .omelette | xargs rm -rf` removes the backlog).
 *
 * The start points: after the leading options (FIND_LEADING; GNU's `-D <v>`
 * with its value; BSD's `-f <path>` names one, run), every word up to the first that opens with `-`, `(`, `)`, `!` or
 * `,` — `.` when there is none, as GNU find takes it. The words a primary of FIND_EXEC runs are its command's, never
 * the expression's.
 */
function findWrites(args, intoDir, printed = null) {
  const starts = [];
  let links = args.includes('-follow'); // it goes through links: what it reaches is not where its start says, and no delete of it is spared (throwaways)
  let k = 0;
  for (; k < args.length; k++) {
    const word = args[k];
    if (word === '--') { k++; break; }
    if (word === '-f' || word === '-D') {
      const value = args[++k];
      if (word === '-f' && value !== undefined) starts.push(value);
      continue;
    }
    if (!FIND_LEADING.test(word)) break;
    if (/[HL]/.test(word)) links = true;
  }
  for (; k < args.length && !/^[-()!,]/.test(args[k]); k++) starts.push(args[k]);
  const find = { names: [], inames: [], paths: [], ipaths: [], all: false, deep: printed !== null && printed.deep };
  const own = []; // what the commands -exec and its kin run write of their own words
  let kind = null; // 'write' when the found names are written, 'away' when they are only taken away
  let plain = true; // no word of FIND_NOT_PLAIN in the expression
  let typeD = false; // a `-type d`
  let execWrites = printed !== null; // a command -exec and its kin run, or the one xargs runs (`printed`), writes the names found
  let shown = false; // `-delete`, or a write of a found name that is not curatedOnly (gitWrites): the fence reads this find
  let acted = false; // an action stood before this word
  let act; //            the `act` of those writes (bashWrites) when it is one: `-delete`, an -exec'd rm; null when they differ
  const acts = (one) => { act = act === undefined || act === one ? one ?? null : null; };
  let late = false; // a test after an action narrows nothing: `find . -delete -name x` deletes all (run, macOS find)
  let scripted = null; // a shell's `-c` script writes the names found (scriptWrites): `{ deep }`, its own reading
  for (; k < args.length; k++) {
    const word = args[k];
    if (word === '-delete') { kind = 'write'; acted = true; shown = true; acts('delete'); }
    else if (FIND_EXEC.has(word)) {
      let end = k + 1;
      while (end < args.length && args[end] !== ';' && args[end] !== '+') end++;
      // `{}` is each name found: one where `;` ends the command (anywhere in a word, as both finds replace it), the
      // names in a run where `+` does — read as two words, a run that may be several. The command is read as any
      // command is, each word quoted so that it is read as it stands (simpleCommands: wrappers, `-exec env rm {} +`).
      const plus = args[end] === '+';
      const words = args.slice(k + 1, end).flatMap((w, n) => (n === 0 ? [w] : plus ? (w === '{}' ? [FED, FED] : [w]) : [w.split('{}').join(FED)]));
      const [{ folded, args: runArgs }] = simpleCommands(words.map((w) => ({ text: `'${w.replaceAll("'", "'\\''")}'`, separator: false })));
      const { literal, fed } = fedWrites(folded, runArgs, intoDir);
      for (const write of literal) own.push(write);
      for (const write of fed) {
        // The name found with a prefix or a path under it (fedPart, release fix C1): `-exec rm ./{} \;`, `{}/backlog.md`.
        const part = fedPart(write);
        if (part === null) continue;
        shown ||= write.curatedOnly !== true;
        if (write.kind === 'write') { kind = 'write'; execWrites = true; acts(write.act); find.deep ||= write.recursive === true || part === 'under'; }
        else if (write.kind === 'away' && kind === null) kind = 'away';
      }
      for (const write of scriptWrites(folded, runArgs, intoDir)) if (write.kind === 'write') { scripted = { deep: scripted?.deep || write.recursive === true || write.find !== undefined }; acts(undefined); }
      k = end;
      acted = true;
    } else if (printed !== null && FIND_PRINTS.has(word)) { acted = true; k += FIND_PRINTS.get(word); }
    else if (FIND_PATTERNS.has(word) && k + 1 < args.length) { find[FIND_PATTERNS.get(word)].push(args[++k]); late ||= acted; }
    else if (FIND_NOT_PLAIN.has(word)) plain = false;
    else if (word === '-type' && args[k + 1] === 'd') { typeD = true; late ||= acted; k++; }
  }
  if (printed !== null) { kind = 'write'; acts(printed.act); } // what it prints, at an action or at the implicit `-print` after every test
  const points = starts.length ? starts : ['.'];
  const patterned = find.names.length + find.inames.length + find.paths.length + find.ipaths.length > 0;
  // The reading in which a shell's script writes the names found, the curated rule's alone: the other is as before.
  const byScript = scripted === null ? null : { ...find, deep: find.deep || scripted.deep, all: !plain || !patterned || late };
  const scriptEntries = () => (byScript === null ? [] : points.map((word) => ({ word, kind: 'write', find: byScript, curatedOnly: true })));
  if (kind === null) return [...own, ...scriptEntries()];
  if (!plain || !patterned || late) {
    // `-delete` of empty directories alone: no file goes, directories are taken away — the reviewer's fence reads it.
    if (kind === 'write' && plain && typeD && !execWrites && !late) kind = 'away';
    else find.all = true;
  }
  const covered = byScript === null || (kind === 'write' && find.all === byScript.all && find.deep === byScript.deep);
  return [...own, ...points.map((word) => ({ word, kind, find, ...(act && !(links && act === 'delete') ? { act } : {}), ...(shown ? {} : { curatedOnly: true }) })), ...(covered ? [] : scriptEntries())];
}

/** Is an `rm` option recursive: `-r`, `-R`, `--recursive`, or a prefix of it GNU rm reads as it (`--rec`, 1.16.0)? */
const recursiveOption = (name) => name === '-r' || name === '-R' || (name.length > 2 && '--recursive'.startsWith(name));

/**
 * `rm` and `truncate` write every file they are handed; under a recursive option (recursiveOption) an `rm` operand
 * is `recursive` (1.16.0): whatever curated file lies under it goes too (curatedUnder). An `rm` is a delete (`act`,
 * bashWrites), `truncate` is none.
 */
function removeWrites(args) {
  const { options, operands } = parseArgs(args);
  const recursive = options.some(({ name }) => recursiveOption(name));
  return operands.map((word) => ({ word, kind: 'write', act: 'delete', ...(recursive ? { recursive } : {}) }));
}
const truncateWrites = (args) => writesOf(parseArgs(args, 'rs', ['--reference', '--size']).operands);

/**
 * The pathspecs through which a `git clean` removes a project's `.omelette/` (1.17.0, spec T2.1), each read as `rm -r`
 * of it is (bashTruncates, curatedUnder: only a curated file that is there refuses), or none. Each form below run on
 * git 2.38.1 and 2.54, in a repository of its own with `.omelette/` gitignored:
 *   - only under `-x` or `-X`: without either the ignored `.omelette/` stays (`git clean -fd`; one a project has not
 *     gitignored is the operator's residual, spec T2's ruling 2);
 *   - not under `-n`/`--dry-run`, unless a `--no-dry-run` stands anywhere too (fail-closed: `-n --no-dry-run -fdx`
 *     removes it). `-f` is not asked for: `git -c clean.requireForce=false clean -dx` removes it;
 *   - with no pathspec, `.` under `-d` and nothing without it: `git clean -fx` leaves the directory, and in a
 *     subdirectory `git clean -fdx` leaves the root's (`git clean -fdx ..` and `git -C .. clean -fdx` remove it). With
 *     a pathspec `-d` changes nothing: `git clean -xf .omelette` and `git clean -xf .` remove it;
 *   - under `-x`, `-e .omelette` or `-e .omelette/` (`--exclude`, by `=` or the next word; `-e.omelette`) keeps it.
 *     Under `-X` it does not: the pattern makes the directory ignored, and `-X` removes what is ignored, gitignored or
 *     not (`git clean -fdX -e .omelette` removes it). Nor does it beside a pattern that opens with `!`, which
 *     re-includes what an earlier one excluded (`git clean -fdx -e .omelette -e '!.omelette'` removes it, and so does
 *     the pair with trailing slashes): any one voids it, in either order (fail-closed, the ruling of 2026-12-16;
 *     `-e '!.omelette' -e .omelette` keeps the directory and is refused all the same).
 * Options are read anywhere up to a bare `--` or `--end-of-options` (`git clean .omelette -xf` removes it); a short run
 * is a cluster, and `e` takes the rest of it or the next word (`git clean -fdex` excludes `x`: the directory stays). A
 * long option is read as git reads it (gitLong), and only its whole name passes: an abbreviation of `--dry-run` or of
 * `--exclude` (`--dry`, `--exc=.omelette`) passes nothing, one of `--no-dry-run` voids `-n` (`git clean -n --no-dry
 * -fdx` removes the directory on both gits, run 2026-12-17), and so does a long option git may read and the guard
 * cannot — unknown or ambiguous —, which voids every `-e` too (release fix B3, the session's ruling).
 * A pathspec the guard cannot place (UNPLACED_PATHSPEC) is read as the top of the repository, `top` (bashTruncates):
 * git matches a glob itself, `*` across a `/` (`git clean -fdx '*.md'` and `git clean -xf '*backlog.md'` remove the
 * backlog), and `?`, `[` and `\` are glob characters to it too (`git clean -xf '.omelett\e/backlog.md'` removes it);
 * a magic one may name the top (`git clean -fdx ':/'` from a subdirectory removes it) or everything but a path
 * (`git clean -fdx ':!src'` removes it). Read wider than git reads it, fail-closed: `git clean -fdx '*.md'` run in a
 * subdirectory and `git clean -xf 'src/*.js'` leave the backlog, and are refused. Every other pathspec is marked
 * `pathspec` (1.17.0): where it is a name xargs hands git, the name is placed or not as the word typed is (bashWrites).
 */
function cleanRemovals(args) {
  let ignored = false; //     `-x` or `-X`
  let onlyIgnored = false; // `-X`
  let dirs = false; //        `-d`
  let dry = false; //         `-n`, `--dry-run`
  let undone = false; //      `--no-dry-run`, or a long option the guard cannot read
  let unexcluded = false; //  every `-e` void: an abbreviated `--exclude`, or a long option the guard cannot read
  const excludes = [];
  const pathspecs = [];
  for (let k = 0; k < args.length; k++) {
    const word = args[k];
    if (word === '--' || word === '--end-of-options') { appendAll(pathspecs, args.slice(k + 1)); break; }
    if (word === '-' || !word.startsWith('-')) { pathspecs.push(word); continue; }
    if (word.startsWith('--')) {
      const eq = word.indexOf('=');
      const name = eq < 0 ? word : word.slice(0, eq);
      const long = gitLong(name.slice(2), CLEAN_ARGUMENTS.longs);
      if (long === null || long === AMBIGUOUS_OPTION) { undone = true; unexcluded = true; }
      else if (long.name === 'dry-run') { if (long.negated) undone = true; else dry ||= name === '--dry-run'; }
      else if (long.name === 'exclude') {
        // Abbreviated, it still takes the next word as its value (fix round 1): `git clean --exc -n -fdx` and `git clean
        // --exc -- -fdx` remove an ignored `.omelette/` on both gits, `-n` and `--` its pattern (run 2026-12-17).
        const pattern = eq < 0 ? args[++k] : word.slice(eq + 1);
        if (name === '--exclude') excludes.push(pattern);
        else unexcluded = true;
      }
      continue;
    }
    for (let j = 1; j < word.length; j++) {
      const letter = word[j];
      if (letter === 'e') { excludes.push(j < word.length - 1 ? word.slice(j + 1) : args[++k]); break; }
      if (letter === 'x' || letter === 'X') { ignored = true; onlyIgnored ||= letter === 'X'; }
      else if (letter === 'd') dirs = true;
      else if (letter === 'n') dry = true;
    }
  }
  if (!ignored || (dry && !undone)) return [];
  const reincluded = unexcluded || excludes.some((pattern) => pattern !== undefined && pattern.startsWith('!'));
  if (!onlyIgnored && !reincluded && excludes.some((pattern) => pattern === '.omelette' || pattern === '.omelette/')) return [];
  return takenUnder(pathspecs.length ? pathspecs : dirs ? ['.'] : []).map((write) => ({ ...write, act: 'delete' }));
}

/**
 * The writes of a git command that takes away what lies under each of `pathspecs`: one it cannot place is the top of the
 * repository (`top`: true), but a glob with no magic matches under the directory git runs in alone, so the other
 * directories of the repository are not looked through for it ('glob') — unless it is a full path, goes up by a `..`
 * (each run on both gits) or by a component the shell may read as one (mayGoUp), or holds an expansion, which may be
 * either.
 */
const takenUnder = (pathspecs) => pathspecs.map((word) => (UNPLACED_PATHSPEC.test(word)
  ? { word: '.', kind: 'write', recursive: true, top: topFor(word) }
  : { word, kind: 'write', recursive: true, pathspec: true }));

/** A `git clean` pathspec the guard cannot place (cleanRemovals): a magic one, which opens with `:`, or a glob, which holds one of git's glob characters `*`, `?`, `[`, `\`. */
const UNPLACED_PATHSPEC = /^:|[*?[\\]/;
const topFor = (word) => (/^[:/~]|[$`{]|(?:^|\/)\.\.(?:\/|$)/.test(word) || word.split('/').some(mayGoUp) ? true : 'glob');
/** Is `..` among what the glob `part` names? bash before 5.2 says so of `.?`, `.*` and `.[.]` (run on 3.2, 2026-12-23: `git clean -ndx -- .?/pkg-b` takes the directory beside), zsh never. */
function mayGoUp(part) {
  const glob = part[0] === '.' && /[*?[]/.test(part) ? globPattern(part) : null;
  try { return glob !== null && globMatches(glob, '..'); } catch (e) {
    if (e instanceof TooMuchToRead) return true; // not told: it may. No event of 8 MB spent the budget here; a throw would let the call go on
    throw e;
  }
}

/** Words the shell has read already, as the tokens gitArguments reads: each quoted whole, so that none is an expansion or a glob. */
const asTokens = (words) => words.map((word) => ({ text: `'${word.replaceAll("'", "'\\''")}'`, separator: false }));

/** …read by gitArguments: the options, and every word git takes for a path, those behind `--` included. */
function pathWords(words, spec) {
  const { options, positionals, paths } = gitArguments(asTokens(words), spec);
  return { options, paths: paths > 0 ? positionals.concat(words.slice(-paths)) : positionals };
}

/** The options of `git stash push` and `save` (2.38.1; `--unified` and `--inter-hunk-context` are later), as gitArguments reads them. */
const STASH_ARGUMENTS = {
  longs: [
    'all', 'include-untracked', 'inter-hunk-context', 'keep-index', 'message', 'patch', 'pathspec-file-nul',
    'pathspec-from-file', 'quiet', 'staged', 'unified',
  ],
  valued: new Set(['inter-hunk-context', 'message', 'pathspec-from-file', 'unified']),
  shortValued: new Set([...'mU']),
};

/**
 * What a `git stash` with `-a`/`--all` takes out of the tree (1.19.0), read as cleanRemovals reads a `clean -x`: the
 * ignored files go into the stash, an ignored `.omelette/` with them. `git stash -a`, `push -a` and `save -a`, in a
 * cluster (`-qa`) or abbreviated, a `--no-all` undoing nothing (fail-closed). A push takes what its pathspecs name and,
 * with none, the whole repository from any directory in it, where a clean starts at its own; so does a save, whose words
 * are a message, and a push whose pathspecs are in a file.
 */
function stashRemovals(words) {
  const verb = words.length === 0 || words[0].startsWith('-') ? null : words[0];
  if (verb !== null && verb !== 'push' && verb !== 'save') return [];
  const { options, paths } = pathWords(verb === null ? words : words.slice(1), STASH_ARGUMENTS);
  if (!options.some((option) => option === 'a' || (option?.name === 'all' && !option.negated))) return [];
  const whole = verb === 'save' || paths.length === 0 || options.some((option) => option?.name === 'pathspec-from-file');
  return whole ? [{ word: '.', kind: 'write', recursive: true, top: true }] : takenUnder(paths);
}

const RM_ARGUMENTS = {
  longs: ['cached', 'dry-run', 'force', 'ignore-unmatch', 'pathspec-file-nul', 'pathspec-from-file', 'quiet', 'sparse'],
  valued: new Set(['pathspec-from-file']),
  shortValued: new Set(),
};
const MV_ARGUMENTS = { longs: ['dry-run', 'force', 'sparse', 'verbose'], valued: new Set(), shortValued: new Set() };

/**
 * A word that may be an option its spelling does not show: an expansion, a name xargs or a find hands over (FED), a glob or
 * a brace at its start or in an option.
 */
const MAY_BE_OPTION = /[$`\0]|^[*?[{]|^-.*[*?[{]/s;

/**
 * Is this `git rm` a dry run, which removes nothing (1.19.0)? By the last of `-n`, `--dry-run` and `--no-dry-run` among its
 * `options`, abbreviated or not (run on 2.38.1 and 2.54: `-n --no-dry-run` removes, `--no-dry-run -n` does not). Not where
 * an option is unknown, or a word before a bare `--` may be one (MAY_BE_OPTION): `echo --no-dry-run f | xargs git rm -n`.
 */
function rmDryRun(words, options) {
  const end = words.findIndex((word) => word === '--' || word === '--end-of-options');
  if (words.slice(0, end < 0 ? words.length : end).some((word) => MAY_BE_OPTION.test(word))) return false;
  let dry = false;
  for (const option of options) {
    if (typeof option === 'string' ? !'fnqr'.includes(option) : option === null || option === AMBIGUOUS_OPTION) return false;
    if (option === 'n') dry = true;
    else if (option.name === 'dry-run') dry = !option.negated;
  }
  return dry;
}

/**
 * THE FILES A GIT COMMAND NAMES AND TAKES BACK (1.19.0): `checkout`, `restore` and `rm` leave the committed file,
 * another one or none where a curated file stood, and the lines appended since the last commit are gone — the sweep
 * leaves such lines in the register. A `git mv` onto one does the same, read as `mv` is (gitWrites); one that moves it
 * away keeps every line, and passes as `mv` does. Each path word of the command is one, whatever git makes of it (a branch's name
 * is no curated file's); a `restore` that moves the index alone (restoreDiscards), an `rm --cached` and an `rm` in a dry
 * run (rmDryRun) leave the file.
 * A file is read by its name alone: a directory, a `.`, a pathspec git matches itself (a quoted `'*.md'`, `:/…`) and a
 * `--pathspec-from-file` name none.
 */
const NAMED_PATHS = new Map([
  ['checkout', (words) => pathWords(words, CHECKOUT_ARGUMENTS).paths],
  ['restore', (words) => (restoreDiscards(asTokens(words)) ? pathWords(words, RESTORE_ARGUMENTS).paths : [])],
  ['rm', (words) => {
    const { options, paths } = pathWords(words, RM_ARGUMENTS);
    if (rmDryRun(words, options)) return [];
    const cached = options.filter((option) => option?.name === 'cached');
    return cached.length > 0 && !cached.some(({ negated }) => negated) ? [] : paths;
  }],
]);

/**
 * The files `git archive` writes (1.17.0, spec T2.2): `-o <file>`, `-o<file>`, `--output <file>` and
 * `--output=<file>`, wherever they stand among the tree-ish and the paths, read in ONE WALK of the options as git's
 * first pass reads them, the one that opens the file (fix round 1 of the release fix): it knows `-o`/`--output`,
 * `--remote` and `--exec`, each taking the next word whatever it spells, and no other option — one it does not know
 * takes no value, an abbreviation is none of them, and a short cluster is read whole. A bare `--` or `--end-of-options`
 * that is no value ends the options. Run on 2.38.1 and 2.54 in a repository with one committed file, bash 3.2 and zsh
 * 5.9 alike (2026-12-17): `-o <file> HEAD`, `-o<file> HEAD`, `HEAD -o <file>`, `-o -- -o <file> HEAD`, `-o --
 * --output <file> HEAD`, `--output -- -o <file> HEAD`, `--exec -- -o <file> HEAD` and `-o --end-of-options -o <file>
 * HEAD` write <file>, and so does `--remote -- -o <file> HEAD` before git fails; `HEAD -- -o <file>`, `-vo <file>
 * HEAD`, `--out <file> HEAD` and `--prefix -- -o <file> HEAD` write nothing — the `--` behind an option the first pass
 * does not know ends its options, and the second pass answers `fatal: Unexpected option --output`.
 */
function archiveFiles(words) {
  const files = [];
  for (let k = 0; k < words.length; k++) {
    const word = words[k];
    if (word === '--' || word === '--end-of-options') break;
    if (ARCHIVE_VALUED.has(word)) {
      if (k + 1 < words.length && (word === '-o' || word === '--output')) files.push(words[k + 1]);
      k++;
    } else if (OUTPUT_ATTACHED.test(word)) files.push(word.slice('--output='.length));
    else if (word.startsWith('-o')) files.push(word.slice(2));
  }
  return files;
}

/** The options of `git archive`'s first pass that take the next word as their value (archiveFiles). */
const ARCHIVE_VALUED = new Set(['-o', '--output', '--remote', '--exec']);

/** The long options of `git bundle create` on 2.38.1 and 2.54 (`git bundle create -h`); `version` takes a value. */
const BUNDLE_LONGS = ['all-progress', 'all-progress-implied', 'progress', 'quiet', 'version'];

/**
 * The file `git bundle create` writes (1.17.0, spec T2.3): the first word past `create` that is no option, its options
 * stepped over (`--version` with its value when that is the next word), or the word after a bare `--`. Run on 2.38.1
 * and 2.54: `git bundle create <file> HEAD` overwrites <file>, and so do `create -q <file> HEAD`, `create --version=2
 * <file> HEAD`, `create --version 2 <file> HEAD` and `create -- <file> HEAD`.
 *
 * A long option is read as git reads it (gitLong, BUNDLE_LONGS; release fix B3), and past one the guard cannot read —
 * unknown, ambiguous, or `--version` abbreviated, whose value it does not place — every word may be the file (the
 * session's ruling): `create --versio 2 <file> HEAD` writes <file> on both gits (run 2026-12-17).
 */
function bundleFile(words) {
  if (words[0] !== 'create') return [];
  for (let k = 1; k < words.length; k++) {
    const word = words[k];
    if (word === '--') return words.slice(k + 1, k + 2);
    if (word.startsWith('--')) {
      const eq = word.indexOf('=');
      const name = eq < 0 ? word : word.slice(0, eq);
      const long = gitLong(name.slice(2), BUNDLE_LONGS);
      if (long === null || long === AMBIGUOUS_OPTION || (long.name === 'version' && !long.negated && name !== '--version')) {
        return [...(eq < 0 ? [] : [word.slice(eq + 1)]), ...words.slice(k + 1)];
      }
      if (name === '--version' && eq < 0) k++;
      continue;
    }
    if (word === '-' || !word.startsWith('-')) return [word];
  }
  return [];
}

/**
 * The file `git config -f|--file <file>` writes, when the command writes (1.17.0, spec T2.3): configWrites says so for
 * a value to set, `--unset`, `--add`, `--replace-all`, `--rename-section`, `--remove-section` and `-e`/`--edit`, and
 * not for `--get`, `--list`, `-l` or a bare key, which read (an expansion it cannot read counts as a write). The
 * option is read where configWrites reads options, up to the first positional or a bare `--` (run: `git config a.b c
 * -f <file>` is a usage error on 2.38.1 and 2.54), and past a first positional that is one of git 2.46's subcommands
 * (CONFIG_WRITE_FIRST, CONFIG_READ_FIRST), up to the next: on 2.54 `git config set --file <file> a.b c`, `unset`,
 * `rename-section` and `remove-section` write <file>, and `git config set a.b c --file <file>` is a usage error.
 * Written `--file <file>`, `--file=<file>`, `-f <file>` or `-f<file>`, or `f` in a cluster, which takes the rest of it
 * or the next word (`-zf <file>`), past the other options that take a value (CONFIG_VALUE_LONG, CONFIG_VALUE_SHORT:
 * `--type bool -f <file> a.b true` writes it). A long option is read by its whole name: past one the reader does not
 * know so — an abbreviation git takes (`--fil <file> a.b c` writes <file> on 2.38.1 and 2.54, run 2026-12-17), or an
 * option it does not list — every word may be the file (release fix B3, the session's ruling), and so may what each of
 * them names glued as an option does (fix round 1): `--bool -f<file> a.b true` and `--bool --file=<file> a.b true`
 * write <file> on both gits (run 2026-12-17).
 */
function configFile(words) {
  const files = [];
  let subcommand = false; // past a first positional that is a subcommand of git 2.46
  let unsure = false; //     past a long option the reader does not know: every word may be the file
  for (let k = 0; k < words.length; k++) {
    const word = words[k];
    if (unsure) {
      files.push(word);
      const glued = gluedConfigFile(word);
      if (glued !== null) files.push(glued);
      continue;
    }
    if (word === '--') break;
    if (word === '-' || !word.startsWith('-')) {
      if (subcommand || !(CONFIG_WRITE_FIRST.has(word) || CONFIG_READ_FIRST.has(word))) break;
      subcommand = true;
      continue;
    }
    if (word.startsWith('--')) {
      const eq = word.indexOf('=');
      const name = eq < 0 ? word : word.slice(0, eq);
      if (name === '--file') files.push(eq < 0 ? words[++k] : word.slice(eq + 1));
      else if (eq < 0 && CONFIG_VALUE_LONG.has(name)) k++;
      else if (!CONFIG_LONG.includes(name)) {
        unsure = true;
        if (eq >= 0) files.push(word.slice(eq + 1));
      }
      continue;
    }
    for (let j = 1; j < word.length; j++) {
      if (!CONFIG_VALUE_SHORT.has(word[j])) continue;
      const value = j < word.length - 1 ? word.slice(j + 1) : words[++k];
      if (word[j] === 'f') files.push(value);
      break;
    }
  }
  const named = files.filter((file) => file !== undefined);
  if (!named.length) return [];
  const writes = configWrites(words.map((w) => ({ text: `'${w.replaceAll("'", "'\\''")}'`, separator: false })));
  return writes === false ? [] : named;
}

/** The file a `git config` option names glued to it — `--file=<file>` or any long option's value, `-f<file>` or a cluster's `f` and the rest — or null. */
function gluedConfigFile(word) {
  if (word.startsWith('--')) { const eq = word.indexOf('='); return eq < 0 ? null : word.slice(eq + 1); }
  if (!word.startsWith('-')) return null;
  for (let j = 1; j < word.length - 1; j++) if (CONFIG_VALUE_SHORT.has(word[j])) return word[j] === 'f' ? word.slice(j + 1) : null;
  return null;
}

/**
 * The files `git` writes that its words name, and what a `git clean` removes (1.16.0; 1.17.0, spec T2), for every
 * agent, the main thread included — the curated rule's reading of git. `--output` on any subcommand (outputFiles: `git
 * rev-list HEAD --output=.omelette/backlog.md` truncates the backlog), one that only prints or rejects the option
 * included (`rev-parse`, `status`: nothing real is lost), and `git stash list`'s past the first `--`, which list drops
 * before it hands the rest to `git log` (run on 2.38.1 and 2.54: `git stash list -- --output=f` writes f); `git
 * archive -o` (archiveFiles); the file of `git bundle create` (bundleFile) and of a `git config -f` that writes
 * (configFile); the pathspecs of a `git clean` that reaches `.omelette/` (cleanRemovals) and of a `git stash -a`
 * (stashRemovals), the files a `checkout`, `restore` or `rm` names (NAMED_PATHS) and what a `mv` lands on (1.19.0). Past git's global options
 * (GLOBAL_VALUED with its value, GLOBAL_FLAG, GLOBAL_NO_VALUE), each `-C <dir>` taken in turn, a file or a pathspec
 * lies relative to the last directory they name (run: `git -C sub log --output=o` writes sub/o).
 * Every write but a log-family reader's `--output` (OUTPUT_READERS) is `curatedOnly`: the reviewer's fence and the
 * touched record read what they read before 1.17.0, and a guarded role keeps the git rule's refusal (spec T2).
 */
function gitWrites(args, intoDir) {
  let dir = '';
  const under = (next) => (dir && !isAbsolute(next) ? join(dir, next) : next);
  // A file under the last `-C`, spelled as written where that is the cwd (inDir; release fix B2): a glob word is looked
  // up by its spelling (bashWrites), and `git -C . diff --output ./.omelette/backlog.*` overwrites the backlog on both
  // gits, where `join` made `.omelette/backlog.*` of it (run 2026-12-17).
  const into = (next) => (dir && !isAbsolute(next) ? inDir(dir, next) : next);
  let k = 0;
  for (; k < args.length; k++) {
    const word = args[k];
    if (word === '-C') { if (k + 1 < args.length) dir = under(args[++k]); continue; }
    if (word.startsWith('-C')) { dir = under(word.slice(2)); continue; }
    if (GLOBAL_VALUED.test(word) && !GLOBAL_NO_VALUE.has(word)) { k++; continue; }
    if (GLOBAL_FLAG.test(word) || GLOBAL_NO_VALUE.has(word)) continue;
    break;
  }
  const subcommand = args[k];
  if (subcommand === undefined) return [];
  let words = args.slice(k + 1);
  if (subcommand === 'stash' && words[0] === 'list') {
    const dropped = words.indexOf('--');
    if (dropped >= 0) words = words.filter((_, n) => n !== dropped);
  }
  // archive's `-o` and `--output` are one walk of its own (archiveFiles); every other subcommand's `--output` is the log family's.
  const files = subcommand === 'archive' ? archiveFiles(words) : outputFiles(words);
  if (subcommand === 'bundle') appendAll(files, bundleFile(words));
  else if (subcommand === 'config') appendAll(files, configFile(words));
  const writes = writesOf(files.map((file) => into(file)));
  if (subcommand === 'clean') for (const removal of cleanRemovals(words)) writes.push({ ...removal, word: into(removal.word) });
  if (subcommand === 'stash') for (const removal of stashRemovals(words)) writes.push({ ...removal, word: into(removal.word) });
  for (const word of NAMED_PATHS.get(subcommand)?.(words) ?? []) writes.push({ word: into(word), kind: 'write', act: 'discard' });
  if (subcommand === 'mv') for (const write of copyLikeWrites(['--', ...pathWords(words, MV_ARGUMENTS).paths.map(into)], intoDir)) writes.push({ ...write, act: 'discard' });
  if (!OUTPUT_READERS.includes(subcommand)) for (const write of writes) write.curatedOnly = true;
  return writes;
}

/**
 * The commands that write the files they are handed, by name — and, 1.16.0, `dd`, `ln` (forced), `rsync`,
 * `install`, `find` with `-delete` or a writer run by `-exec` and its kin, and `git` with the files its words name
 * (gitWrites; 1.17.0 also `git clean`). A name is looked up in lower case (simpleCommands' `folded`, 1.16.0): `RM` and
 * `/BIN/RM` run rm on a case-insensitive volume. Each rule takes the arguments and `intoDir`, which says whether a
 * destination word is a directory the sources go into.
 */
const WORD_RULES = new Map([
  ['tee', teeWrites], ['sed', sedWrites], ['perl', perlWrites], ['sort', sortWrites],
  ['mv', moveWrites], ['cp', copyWrites], ['rm', removeWrites], ['truncate', truncateWrites],
  ['dd', ddWrites], ['ln', lnWrites], ['rsync', rsyncWrites], ['install', installWrites], ['find', findWrites],
  ['git', gitWrites],
]);

/** What stands, among a command's words, for the names xargs or a find hands it (1.16.0): NULs, which no argv holds. */
const FED = '\u0000fed\u0000';

/**
 * THE PAIRS A COMMAND'S XARGS ARE READ IN (fix round 2 of the release fix). bashWrites reads each word of a pipeline,
 * each name a here-string or a heredoc hands it, and each find of it against every write of a fed name the pipeline
 * holds — a product, which many words and many placeholders make quadratic in the command: `xargs -I{} rm {}0 …
 * {}2999 <<< 'a0 … a2999'` (35 KB) and `echo a0 … a2999 | xargs -I{} rm {}0 … {}2999` ran the guard out of heap,
 * the second on main too (run 2026-12-17). So each name an input hands, and each pair of a distinct word and such a
 * write, is spent from one allowance for the command, and past it the command is refused whole (TooDeep), as one past
 * the bracket budget is: what was not read could be the write. A PAIR IS SPENT BY WHAT IT BUILDS (fix round 3 of the
 * release fix): once for every FED_PAIR_LENGTH characters of the name it makes — `xargs -I{} rm` and 6 000 `{}` against
 * the names `b0 … b5999` (45 KB) built each name 6 000 times over and took 4.3 s, one pair each (run 2026-12-17).
 * 118 000 distinct names a here-string hands one writer are read in 0.7 s, 119 000 are too many (each is spent as it is
 * read and as it is paired), and 200 000 words echoed into it are read in 1.0 s (measured 2026-12-17).
 */
const FED_PAIRS_BUDGET = 1 << 18;
const FED_PAIR_LENGTH = 32;

/**
 * `list` with each of `items` pushed onto it, one at a time (1.17.0, fix round 1 of the release fix): a list the
 * command's words make is never spread into one call — Node 20.19 throws a RangeError between 100 000 and 110 000
 * arguments (run 2026-12-17), the top level answers 0, and the command runs (`git config --bogus` and 200 000 words,
 * then `; rm .omelette/backlog.md`).
 */
function appendAll(list, items) {
  for (const item of items) list.push(item);
  return list;
}

/**
 * What a command xargs or a find runs writes (1.16.0): its own rule (WORD_RULES) applied to its words, where FED stands
 * for the names it is handed — the program's own rule decides, so `mv` away (the curated rule's way out), `cp` out
 * and `sed` without `-i` write none of them. `literal`: the writes that hold no FED, of the command's own words
 * (`xargs rm .omelette/backlog.md`); `fed`: those that do — a FED word itself (`rm`, `sed -i`), one built from it
 * (`-I{} rm .omelette/{}`), or one a FED source lands as in a directory (`from`, `into`: `mv {} .omelette/`).
 */
function fedWrites(name, words, intoDir) {
  const literal = [];
  const fed = [];
  const rule = WORD_RULES.get(name);
  if (rule) for (const write of rule(words, intoDir)) (write.word.includes(FED) || (write.from ?? '').includes(FED) ? fed : literal).push(write);
  return { literal, fed };
}

/**
 * The names xargs reads from the lines of a here-string's word or a heredoc's body (1.17.0, spec T3.1), each with its
 * quotes off: each line with its blanks off at both ends, as `-I` takes it, and each of its blank-separated words, as
 * xargs splits them by default (run, macOS xargs, bash 3.2 and zsh 5.9: `xargs printf '[%s]' <<< 'a b'` prints
 * `[a][b]`; the input `'a b' "c"` prints `[a b][c]`; `-I{}` on the line `  a b` hands `a b`, on `'a b'` too).
 */
function xargsNames(lines) {
  const names = [];
  for (const line of lines.flatMap((text) => text.split('\n'))) {
    const trimmed = trimBlanks(line);
    if (!trimmed) continue;
    names.push(unquote(trimmed, true));
    for (const word of trimmed.split(/[ \t]+/)) names.push(unquote(word, true));
  }
  return names;
}

/**
 * A line without the blanks at its ends, counted from each end (fix round 2 of the release fix): the regexp it
 * replaces, `/^[ \t]+|[ \t]+$/g`, tried its second branch at every blank of a run that does not end the line, and
 * `xargs rm <<< 'a` + 200 000 blanks + `a'` took 15 s (run 2026-12-17).
 */
function trimBlanks(line) {
  let from = 0;
  let to = line.length;
  while (from < to && (line[from] === ' ' || line[from] === '\t')) from++;
  while (to > from && (line[to - 1] === ' ' || line[to - 1] === '\t')) to--;
  return line.slice(from, to);
}

/**
 * Words that open a command without being its name: a group or a negation, the
 * shell's own keywords, a variable assignment, and a wrapper that runs the next
 * word — with the options it takes before that word (and `timeout`'s duration,
 * 1.16.0). A wrapper is known by its last component in lower case (1.16.0:
 * `/usr/bin/env rm` and `ENV rm` run rm).
 */
const COMMAND_KEYWORDS = new Set(['!', '{', '(', 'if', 'then', 'elif', 'else', 'do', 'while', 'until']);
/**
 * The compounds whose commands share one pipeline index (simpleCommands, 1.16.0): `if`, `while` and `until` open one
 * (and `case`, `for`, `select`, read as a command's name), `fi`, `esac` and `done` close it — `if …; fi | xargs rm`
 * hands xargs what the commands inside print, as a `{ … }` group does.
 */
const COMPOUND_OPENERS = new Set(['if', 'while', 'until']);
const GROUP_ENDS = new Set(['fi', 'esac', 'done']);
const COMMAND_WRAPPERS = new Set(['builtin', 'command', 'env', 'exec', 'nice', 'nohup', 'stdbuf', 'sudo', 'time', 'timeout']);
const ASSIGNMENT = /^[A-Za-z_]\w*=/;

/**
 * The wrappers after which `cd` is the shell's own in bash 3.2 and zsh 5.9 alike (run: `builtin cd x`, `builtin
 * builtin cd x` and `FOO=1 builtin cd x` move both). After any other the name may run as a program, /usr/bin/cd,
 * which leaves the shell where it was and succeeds (run: `command cd x` in zsh, `env`, `nohup`, `nice`, `timeout` and
 * `stdbuf` in both): simpleCommands' `external`. `time` is the shell's own only as its keyword (TIME_KEYWORD_AFTER).
 */
const SHELL_OWN_WRAPPERS = new Set(['builtin']);

/**
 * `time` is the shell's keyword in bash 3.2 and zsh 5.9 alike (run: `time cd x` moves both) only written bare, before
 * any wrapper or assignment of its command, and first in it or after one of these: `{`, `(`, `then`, `else`, `do` —
 * not after `!`, `if`, `elif`, `while` or `until`. Anywhere else one shell at least runs /usr/bin/time, which runs
 * /usr/bin/cd and leaves the shell where it was (run: `time time cd x`, `\time cd x`, `"time" cd x` in both;
 * `time { time cd x; }` in zsh; `FOO=1 time cd x`, `time -p time cd x`, `if time cd x`, `! time cd x` in bash):
 * simpleCommands reads that `time` as `external`. (After `|` bash runs /usr/bin/time as well; a pipeline's member is
 * `external` whatever its `time`.)
 */
const TIME_KEYWORD_AFTER = new Set(['{', '(', 'then', 'else', 'do']);

/**
 * The wrapper options that take the NEXT word as their value — `sudo -u root
 * tee f` runs tee — as short letters and long names. An option this table does
 * not know is stepped over alone, and the next word that is not an option is
 * read as the command. `flags`: the long options that take no value, there so
 * that a prefix is known to be unambiguous (longOption, 1.16.0).
 */
const WRAPPER_VALUES = {
  sudo: {
    short: 'CDghpRrTtUu',
    long: ['--chdir', '--chroot', '--close-from', '--command-timeout', '--group', '--host', '--other-user', '--prompt', '--role', '--type', '--user'],
    flags: ['--askpass', '--background', '--bell', '--edit', '--help', '--list', '--login', '--non-interactive', '--preserve-env', '--preserve-groups', '--remove-timestamp', '--reset-timestamp', '--set-home', '--shell', '--stdin', '--validate', '--version'],
  },
  nice: { short: 'n', long: ['--adjustment'], flags: ['--help', '--version'] },
  env: {
    short: 'CPSu',
    long: ['--chdir', '--split-string', '--unset'],
    flags: ['--block-signal', '--debug', '--default-signal', '--help', '--ignore-environment', '--ignore-signal', '--list-signal-handling', '--null', '--version'],
  },
  exec: { short: 'a', long: [] },
  time: { short: 'fo', long: ['--format', '--output'], flags: ['--append', '--help', '--portability', '--quiet', '--verbose', '--version'] },
  timeout: { short: 'ks', long: ['--kill-after', '--signal'], flags: ['--foreground', '--help', '--preserve-status', '--verbose', '--version'] },
  stdbuf: { short: 'ioe', long: ['--input', '--output', '--error'], flags: ['--help', '--version'] },
};

/**
 * The wrapper's long option `name` (no `=value`) as getopt_long reads it (1.16.0): the option of that name, else the
 * one option it is a prefix of (`timeout --kill 1`, `--sig KILL`, run) — null when it is a prefix of several (the
 * wrapper refuses it) or of none.
 */
function longOption(wrapper, name) {
  const { long = [], flags = [] } = WRAPPER_VALUES[wrapper] ?? {};
  return spelledOption([...long, ...flags], name);
}

/** The option of `options` a long option `name` spells, as getopt_long reads it: its own, or the one it prefixes. */
function spelledOption(options, name) {
  if (options.includes(name)) return name;
  const prefixed = options.filter((option) => option.startsWith(name));
  return prefixed.length === 1 ? prefixed[0] : null;
}

/** Does the wrapper option `word` take the next word as its value? */
function takesValue(wrapper, word) {
  const values = WRAPPER_VALUES[wrapper];
  if (!values || word === '--') return false;
  if (word.startsWith('--')) return !word.includes('=') && values.long.includes(longOption(wrapper, word));
  for (let j = 1; j < word.length; j++) if (values.short.includes(word[j])) return j === word.length - 1;
  return false;
}

/**
 * A word without the closing parentheses a subshell's last word carries: `(cd
 * x && cat > y)`. Counted from the end, once: a regex over a long run of `)`
 * is quadratic, and this runs on every word of every Bash call.
 */
function closed(word) {
  if (word.includes('(')) return word;
  let end = word.length;
  while (end > 0 && word.charCodeAt(end - 1) === 0x29) end--;
  return end === word.length ? word : word.slice(0, end);
}

/**
 * A word, as written, without the `}` zsh closes a group with (1.17.0): zsh ends a word and the group around it at the
 * word's last `}` when that brace is unquoted, unescaped and matches no `{` of the word, and calls it a parse error where
 * no group is open — `{ git reset --hard}` resets in zsh 5.9, `{ printf %s a}}` prints `a}`, `{ printf %s x{a}}` prints
 * `x{a}`, `{ printf %s a}b }` prints `a}b` (run 2026-12-17). bash 3.2 keeps the brace in the word, and there the group
 * is never closed: nothing runs. The word whole where its last `}` is none such.
 */
function zshClosed(word) {
  if (!word.endsWith('}')) return word;
  let open = 0;
  for (let i = 0; i < word.length; i++) {
    const c = word[i];
    if (c === '\\') i++;
    else if (c === "'") { i = word.indexOf("'", i + 1); if (i < 0) return word; }
    else if (c === '$' && word[i + 1] === "'") i = ansiC(word, i + 2).end;
    else if (c === '"') { for (i++; i < word.length && word[i] !== '"'; i++) if (word[i] === '\\') i++; }
    else if (c === '{') open++;
    else if (c === '}' && open > 0) open--;
    else if (c === '}' && i === word.length - 1) return word.slice(0, -1);
  }
  return word;
}

/**
 * A word of the command as the shell hands it on, without the `)` that close a subshell behind it (1.17.0, fix round 1
 * of the release fix): tokenize counts them (`shut`), so `--hard$(true))` is `--hard$(true)` and `x\)` keeps its
 * escaped `)` — `git -c a.b=x\) commit -m x` commits in both shells (run 2026-12-17). A word made anywhere else, which
 * carries no count, is read by closed.
 */
const bare = (token) => (token.shut === undefined ? closed(token.text) : token.text.slice(0, token.text.length - token.shut));

/** A token with another text: no closers counted, and no brace words its old text cached (tokenBraces). */
const retext = (token, text) => {
  const copy = { ...token, text, shut: 0 };
  delete copy.braces;
  return copy;
};

/**
 * ZSH'S READING OF THE WORDS (1.17.0, fix round 1 of the release fix): the git rule's words as zsh 5.9 reads them, or
 * null where it reads them as bash 3.2 does. zsh ends a command and its group at a word's last `}` that matches no `{`
 * of it (zshClosed) — and at a `}` that stands alone, anywhere — so such a word is read without it and a separator
 * stands behind it: `{ git reset --hard}` resets in zsh, `{ echo commit -m x | xargs git -C . }` commits there, xargs
 * handing git its subcommand (run 2026-12-17). bash keeps the `}` in the word, where git's walk reads on past it: `git
 * -c a.b=x} commit -m x` commits in bash, `git -C } commit -m x` in a directory `}` too (the same run). Both readings
 * are asked (forbidden).
 */
function zshReading(tokens) {
  let words = null;
  tokens.forEach((token, k) => {
    const text = token.separator ? '' : bare(token);
    // A `}` where a command starts closes the group in both shells: read alike.
    const read = text.endsWith('}') && (text !== '}' || (k > 0 && !tokens[k - 1].separator)) ? zshClosed(text) : text;
    if (read === text) { if (words !== null) words.push(token); return; }
    if (words === null) words = tokens.slice(0, k);
    if (read !== '') words.push(retext(token, read));
    words.push({ text: ';', quoted: false, separator: true });
  });
  return words;
}

/**
 * Where the `)` and `}` that close a subshell or a group behind a word with a `$'…'` start (1.17.0), or its length:
 * the run at the word's end. closed leaves a word whole where it holds a `(`, and a `(` a span holds is no such
 * parenthesis: bash 3.2 ends `--hard$'\c@('` before it, and `(git reset --hard$'\c@(')` resets there (run
 * 2026-12-17). So the run comes off whatever the word holds, up to a `)` or a `}` behind a backslash: escaped, it is
 * the word's own (`git checkout $'ma\0in'\}` hands git `ma}` or `ma`), and behind an escaped backslash the word ends
 * in a backslash and names nothing. Where the run held the `}` of an expansion or of a brace list, what is left
 * (`…${x`) names no flag.
 *
 * A `}` IN THAT RUN CLOSES A GROUP: zsh ends the word and the group at a `}` glued to it — `{ echo git reset
 * $'--har\0d'} | sh` resets in zsh — and bash at one behind a `)`: `{ (git reset $'--har\c@x'd)}` resets in bash 3.2
 * (both run 2026-12-17). bash closes no group at a `}` glued to the word itself — `{ git reset $'--har\c@x'd}` runs
 * nothing there — so in its reading (`zsh` false) the `}` before the first `)` of the run stay the word's.
 */
function closersAt(text, zsh) {
  let end = text.length;
  while (end > 0 && (text[end - 1] === ')' || text[end - 1] === '}') && text[end - 2] !== '\\') end--;
  if (!zsh) while (text[end] === '}') end++;
  return end;
}

/** What `env -S` splits its string at (1.16.0; /usr/bin/env, run): space, tab, LF, CR, FF and VT. */
const ENV_BLANKS = ' \t\n\r\f\v';
/** The escapes `env -S` reads as a control character; any other escaped character is itself. */
const ENV_ESCAPES = { f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };

/**
 * An `env -S` string split into words as env splits it (1.16.0, each form run against /usr/bin/env): at runs of
 * ENV_BLANKS, and at `\_` outside quotes. `'…'` holds every character but `\'` and `\\`; `"…"` holds blanks, reads
 * its escapes and turns `\_` into a space; a word may join quoted and bare parts (`a'b c'd` is `ab cd`). A `#` that
 * opens a word ends the string, as `\c` does anywhere. ENV_ESCAPES are control characters, `\` and any other
 * character that character (`\ ` a space in the word).
 */
function envWords(text) {
  const words = [];
  let word = null; // the word being read, null between words
  const escaped = (c, quoted) => (quoted && c === '_' ? ' ' : ENV_ESCAPES[c] ?? c);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (ENV_BLANKS.includes(c)) {
      if (word !== null) words.push(word);
      word = null;
      continue;
    }
    if (c === '#' && word === null) break;
    if (c === '\\') {
      const next = text[++i];
      if (next === undefined || next === 'c') break;
      if (next === '_') {
        if (word !== null) words.push(word);
        word = null;
        continue;
      }
      word = (word ?? '') + escaped(next, false);
      continue;
    }
    if (c === "'" || c === '"') {
      word = word ?? '';
      for (i++; i < text.length && text[i] !== c; i++) {
        if (text[i] === '\\' && i + 1 < text.length && (c === '"' || text[i + 1] === "'" || text[i + 1] === '\\')) word += escaped(text[++i], c === '"');
        else word += text[i];
      }
      continue;
    }
    word = (word ?? '') + c;
  }
  if (word !== null) words.push(word);
  return words;
}

/**
 * `env -S <string>` (1.16.0), when `word` — the run's entry `k` — is that option: `--split-string` or a prefix of it
 * (longOption; its value the next word, or after `=`), or a short cluster whose first letter that takes a value is
 * `S` (`-S`, `-iS`: the rest of the cluster, else the next word; `-uS` is `-u S` and splits nothing). The answer is
 * `{ width, words }`: how many entries the option and its value take, and the string's words (envWords) at the
 * option's index — each `raw` a quoted word, since env expands no glob. Null for any other option.
 */
function envSplit(run, k, word) {
  let value;
  let width = 1;
  if (word.startsWith('--')) {
    const eq = word.indexOf('=');
    if (longOption('env', eq < 0 ? word : word.slice(0, eq)) !== '--split-string') return null;
    if (eq >= 0) value = word.slice(eq + 1);
    else { value = run[k + 1]?.word; width = 2; }
  } else {
    let j = 1;
    while (j < word.length && !WRAPPER_VALUES.env.short.includes(word[j])) j++;
    if (word[j] !== 'S') return null;
    if (j < word.length - 1) value = word.slice(j + 1);
    else { value = run[k + 1]?.word; width = 2; }
  }
  const words = envWords(String(value ?? '')).map((w) => ({ word: w, raw: `'${w.replaceAll("'", "'\\''")}'`, at: run[k].at }));
  return { width, words };
}

/**
 * The simple commands among the words: for each run between separators, the
 * command's name (its basename, past COMMAND_KEYWORDS, assignments, and a
 * wrapper with its options and their values), its arguments with their quotes
 * and escapes off (1.16.0: `r\m .omelette/backlo\g.md` removes the backlog), `raw` — each argument's token text as written, where an unquoted glob is
 * told from a quoted one (1.16.0) — and the index of its name. Past `timeout`'s
 * options its duration, the next word, is stepped over, and the word after it
 * is the command or another wrapper (`timeout 5 sudo rm`), never a `timeout`
 * option. `env -S <string>` runs its string: the option and its value give way
 * in the run to the string's words (envSplit) — the run joined anew, never the
 * words spread as arguments, which a long string would overflow — and the walk
 * goes on from the first of them, still past `env` — at most QUOTE_DEPTH times in one command;
 * past that the option is stepped over with its value.
 *
 * ONE ENTRY PER RUN (1.16.0), a run without a command's name included (`name` null: `> f`, `X=1`), each with what the
 * walk of bashWrites reads: `start`, the index of its first token, and `end`, of the separator that ends it (the
 * token count at the end) — a redirection's `at` lies between them; `sep`, the separators after it (separatorOf);
 * `negated`, a `!` before its name; `closes`, a word of it as written ends in `)` — a subshell's end, or one a
 * substitution's leaves, read alike — its redirections' words included, a target or not (`closers`, tokenize: `(cd x
 * 2>&1)`); `pipeline`, an index that grows at every `sep` but `|` outside a group — the
 * commands of a `{ … }` or `( … )` share one, as they share its output (`{ a; b; } | xargs rm` hands xargs what both
 * print): a `{` or `(` before a run's name opens a group, a run that opens on `}` and each unescaped `)` that ends a
 * word without a `(` close one — and so do a compound's opener and its `fi`, `esac` or `done` (1.16.0,
 * COMPOUND_OPENERS: `if …; fi | xargs rm`), where a `)` that ends a `case` pattern closes nothing; `folded`, the name
 * in lower case, as WORD_RULES is looked up (1.16.0); `line`, the command an `env -S` string made, as one line
 * (1.16.0, forbidden reads it); `external`, the command may leave the shell where it was: a wrapper before its name
 * may run it as a program rather than as the shell's own (SHELL_OWN_WRAPPERS, TIME_KEYWORD_AFTER), or a `|` before
 * it makes it a pipeline's member, which bash runs in a subshell (run: `true | cd x` leaves bash where it was; the
 * walk of bashWrites keeps the old directories after a `cd` a `|` follows by itself).
 *
 * A word tokenize counted the closers of (`shut`) closes that many groups (fix round 2 of the release fix): a spaced
 * `)` is the word before it's own (tokenize, A WORD THAT IS ONLY CLOSERS), and that word may hold a `(`, where shutBy
 * counts none — `( echo .omelette/backlog.md "(" ); echo x | xargs rm` hands xargs `x` alone. A word made anywhere
 * else is counted by shutBy, as before. Such a word is an argument without them by that count too (bare, fix round 3
 * of the release fix), where closed stops at a `(`: `( rm 'a(b)/../.omelette/backlog.md' )` and the same with the `)`
 * glued remove the backlog in bash 3.2 and zsh 5.9 (run 2026-12-17). `shut`: each argument's count, undefined where
 * its word carries none, for the readers of `raw`.
 */
function simpleCommands(tokens, closers = []) {
  const commands = [];
  let run = [];
  let start = 0;
  let pipeline = 0;
  const groups = []; // the groups open around the run being read, innermost last: `(`, `{`, 'case' or 'compound'
  let opener = ';'; // the separator before the run being read
  let nextCloser = 0; // the first of tokenize's `closers` not yet given to a run
  // The `)`s that end a word as written, a `(` in it aside, and an escaped last one not counted.
  const shutBy = (raw) => {
    if (raw.includes('(')) return 0;
    let i = raw.length;
    while (i > 0 && raw[i - 1] === ')') i--;
    return raw.length - i - (i > 0 && raw[i - 1] === '\\' && i < raw.length ? 1 : 0);
  };
  const flush = (end, sep) => {
    let wrapper = null;
    let value = false; //    the next word is a wrapper option's value
    let duration = false; // the next word that is not an option is timeout's duration
    let splices = 0; //      env -S strings spliced into this run
    let negated = false;
    let external = opener === '|'; // a pipeline's member: bash runs it in a subshell
    // A run that opens on `}`, `fi`, `esac` or `done` closes the innermost group first (`done)`: and the `(` after it).
    const head = run.length ? closed(run[0].raw) : '';
    if (run.length && (run[0].raw[0] === '}' || GROUP_ENDS.has(head))) groups.pop();
    let timeSpot = true; // a bare `time` here would be the shell's keyword (TIME_KEYWORD_AFTER)…
    let spent = false; //   …unless a wrapper or an assignment came before it in this command
    let command = { name: null, folded: null, args: [], raw: [], shut: [], at: start };
    for (let k = 0; k < run.length; k++) {
      if (value) { value = false; continue; }
      const lead = /^[({!]+/.exec(run[k].word)?.[0] ?? '';
      if (lead.includes('!')) negated = true;
      for (const c of lead) if (c !== '!') groups.push(c);
      if (lead) timeSpot = TIME_KEYWORD_AFTER.has(lead[lead.length - 1]);
      const word = run[k].word.slice(lead.length);
      if (!word) continue;
      if (COMMAND_KEYWORDS.has(word)) {
        timeSpot = TIME_KEYWORD_AFTER.has(word);
        if (COMPOUND_OPENERS.has(word) && run[k].raw.slice(lead.length) === word) groups.push('compound');
        continue;
      }
      if (ASSIGNMENT.test(word)) { spent = true; continue; }
      if (wrapper && word.startsWith('-')) {
        const split = wrapper === 'env' && splices < QUOTE_DEPTH ? envSplit(run, k, word) : null;
        if (split) { run = run.slice(0, k).concat(split.words, run.slice(k + split.width)); splices++; k--; continue; }
        value = takesValue(wrapper, word);
        continue;
      }
      if (duration) { duration = false; wrapper = null; continue; }
      // A wrapper by its last component (1.16.0): `/usr/bin/env rm` runs rm; only a bare `builtin` is the shell's own.
      const bare = basename(word);
      if (COMMAND_WRAPPERS.has(bare.toLowerCase())) {
        const keyword = word === 'time' && timeSpot && !spent && run[k].raw.slice(lead.length) === 'time';
        wrapper = bare.toLowerCase();
        duration = wrapper === 'timeout';
        if (!keyword && !SHELL_OWN_WRAPPERS.has(word)) external = true;
        spent = true;
        continue;
      }
      const rest = run.slice(k + 1);
      const args = rest.map(({ word: arg, raw, shut }) => (shut === undefined ? closed(arg) : unquote(raw.slice(0, raw.length - shut), true)));
      command = { name: basename(word), folded: basename(word).toLowerCase(), args, raw: rest.map(({ raw }) => raw), shut: rest.map(({ shut }) => shut), at: run[k].at };
      // The command an `env -S` string made, as a line of its own (1.16.0): the git rule reads it (forbidden).
      if (splices) command.line = [run[k].raw, ...command.raw].join(' ');
      // `case`, `for` and `select` are the command's name here; written bare, each opens a compound to its `esac` or `done`.
      if (run[k].raw.slice(lead.length) === word && (word === 'case' || word === 'for' || word === 'select')) groups.push(word === 'case' ? 'case' : 'compound');
      break;
    }
    let closes = run.some(({ raw }) => raw.endsWith(')'));
    // Each unescaped `)` that ends a word closes the innermost group — save inside a `case`, where it ends a pattern.
    const shutAll = (raw, shut = shutBy(raw)) => { for (let n = shut; n > 0 && groups.length && groups[groups.length - 1] !== 'case'; n--) groups.pop(); };
    for (const { raw, shut } of run) shutAll(raw, shut);
    // A redirection's word of this run that ends in `)`, a target or not: `(cd x 2>&1) && …` ends the subshell there.
    for (; nextCloser < closers.length && closers[nextCloser].at <= end; nextCloser++) {
      closes = true;
      shutAll(closers[nextCloser].raw);
    }
    commands.push(Object.assign(command, { start, end, sep, negated, closes, pipeline, external }));
    if (sep !== '|' && groups.length === 0) pipeline++;
    opener = sep;
    run = [];
  };
  let end = -1; //       the index of the first separator of the run of them being read, -1 when none
  let separators = '';
  tokens.forEach((token, at) => {
    if (token.separator) {
      if (end < 0) end = at;
      separators += token.text;
      return;
    }
    if (end >= 0) {
      flush(end, separatorOf(separators));
      start = at;
      end = -1;
      separators = '';
    }
    run.push({ word: unquote(token.text, true), raw: token.text, at, shut: token.shut });
  });
  if (end >= 0) {
    flush(end, separatorOf(separators));
    start = tokens.length;
  }
  flush(tokens.length, '');
  return commands;
}

/**
 * A run of separator characters as bashWrites' walk reads it (1.16.0): `&&`, `||`, `|` — zsh's `|&` too, a pipe of
 * both streams (run; bash 3.2 refuses it) — `&`, and `;` for a `;`, a newline or anything else. Newlines after `&&`,
 * `||` or `|` go on with the list, as both shells read them. Counted from the end, no regex: the run may be long.
 */
function separatorOf(text) {
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end--;
  const op = text.slice(0, end);
  if (op === '&&' || op === '||' || op === '|' || op === '&') return op;
  return op === '|&' ? '|' : ';';
}

/**
 * A word as a path the guard knows, or null. `~` and `~/…` are the home
 * directory, quoted or not (a quoted `~` is the shell's literal, read here as
 * the home all the same: the guard fails closed); `~+` and `~+/…` are the
 * directory the shell is in (1.16.0, run: bash 3.2 and zsh 5.9), read as a
 * relative path, so a `cd` before it moves it. An expansion it does not
 * perform — `$PWD/x`, a substitution, `~user/x`, `~-/x` — is not a known path
 * (bashWrites reads what follows such a `~word/` as written in a directory it
 * cannot name: tildeRest).
 */
function knownPath(word) {
  if (!word || /[$`]/.test(word) || /^[<>]?\(/.test(word)) return null;
  if (word === '~' || word.startsWith('~/')) return join(homedir(), word.slice(1));
  if (word === '~+' || word.startsWith('~+/')) return `.${word.slice(2)}`;
  return word.startsWith('~') ? null : word;
}

/**
 * What follows `~word/` in a word whose `~word` the guard does not expand (`~user/x`, `~-/x`, 1.16.0) — a path in a
 * directory it cannot name — or null for any other word, and for one with no `/` or an expansion past the tilde.
 */
function tildeRest(word) {
  if (!word || word[0] !== '~' || knownPath(word) !== null) return null;
  const slash = word.indexOf('/');
  const rest = slash < 0 ? '' : word.slice(slash + 1);
  return rest && knownPath(rest) !== null && !isAbsolute(rest) ? rest : null;
}

/**
 * Would `mv`/`cp` put the sources INTO `word`? Lexically, or by a stat (followed, as they follow it) where the
 * directory is known. After a `cd` a relative word may be a directory in any directory the shell may be in (1.16.0):
 * it is read as one — the destination is written all the same (copyLikeWrites), and each source under it is read from
 * every one of those directories (bashTruncates), where it names a curated file only if the word is a directory there.
 */
function intoDirectory(word, cwd, afterCd) {
  const path = knownPath(word);
  if (path === null) return false;
  if (path.endsWith('/') || path === '.' || path === '..') return true;
  if (afterCd && !isAbsolute(path)) return true;
  try { return statSync(resolve(cwd, path)).isDirectory(); } catch { return false; }
}

/**
 * Where a `cd` or `pushd` goes, as a path the guard knows (knownPath) relative
 * to the directory it runs in — or null where it cannot follow: `cd -`, a stack
 * entry (`+1`), more than one operand, an expansion it does not perform. Its
 * options (`-L`, `-P`, `-e`, `-@`) are stepped over; any other option word
 * makes it null too (1.16.0: bash's `pushd -n` and zsh's `pushd -q` swap the
 * stack and stay where they were, run). A `cd` with no operand is the home
 * directory, a `pushd` with none swaps the stack and is null. CDPATH is not
 * read.
 */
function cdTarget({ name, args }) {
  const operands = [];
  let options = true;
  for (const word of args) {
    if (options && word === '--') { options = false; continue; }
    if (options && /^-[LPe@]+$/.test(word)) continue;
    if (options && word.length > 1 && word[0] === '-') return null;
    options = false;
    operands.push(word);
  }
  if (!operands.length) return name === 'cd' ? homedir() : null;
  if (operands.length > 1 || operands[0] === '-' || /^[+-]\d/.test(operands[0])) return null;
  return knownPath(operands[0]);
}

/**
 * How long a directory the guard follows a `cd` chain into. Past it the
 * directory is unknown and the bare name is compared: no real chain gets there
 * (`cd a && ` repeated thousands of times does), and it keeps every resolve
 * short, so a chain is read in one linear pass.
 */
const CD_PATH_MAX = 4096;

/**
 * Where `cd` leaves a shell that was in `here` — a known absolute path, or null for unknown: an absolute target is
 * known again, a relative one only from a known `here`. One directory of the set bashWrites' walk keeps (cdStep).
 */
function cdInto(here, cd) {
  const target = cdTarget(cd);
  if (target === null || (here === null && !isAbsolute(target))) return null;
  const next = resolve(here ?? '/', target);
  return next.length > CD_PATH_MAX ? null : next;
}

/** The commands that move the shell: a write after one is resolved against every directory it may have left it in. */
const CD_LIKE = new Set(['cd', 'pushd', 'popd']);

/**
 * How many directories bashWrites' walk keeps for where the shell may be (1.16.0, spec T5.6). Past it the directory
 * is unknown, and a relative write is read as after a `cd` the guard cannot follow (bashTruncates).
 */
const CD_DIRS_MAX = 16;

/** Two directory sets as one — null, unknown, absorbs either, and a union past CD_DIRS_MAX is unknown too. */
function unionDirs(a, b) {
  if (a === null || b === null) return null;
  const all = new Set(a);
  for (const dir of b) all.add(dir);
  return all.size > CD_DIRS_MAX ? null : all;
}

/**
 * Where a cd-like command leaves a shell that may be in any directory of `dirs` (a Set, or null for unknown): cdInto
 * from each, null when any answer is. From an unknown directory an absolute target is that one directory; `popd`,
 * `cd -` and an expansion are unknown.
 */
function cdStep(dirs, cd) {
  if (cd.name === 'popd') return null;
  if (dirs === null) {
    const only = cdInto(null, cd);
    return only === null ? null : new Set([only]);
  }
  const next = new Set();
  for (const here of dirs) {
    const there = cdInto(here, cd);
    if (there === null) return null;
    next.add(there);
  }
  return next.size > CD_DIRS_MAX ? null : next;
}

/**
 * EVERY PATH A BASH COMMAND WRITES, as far as its words say: each redirection
 * that writes a file (`>`, `>|`, `>!`, `<>`, `&>`, zsh's `>&|` rewrite it; `>>`,
 * `&>>`, zsh's `>>&` append — WRITE_REDIRECTS), and the commands in WORD_RULES.
 * Each entry `{ path, name, dirs, rel, pattern, kind, glob, recursive, from,
 * into, find, xargs, curatedOnly, top, act }` — `kind` `write`, `append`, or `away` for a source `mv`
 * takes away (moveWrites) or a find that removes empty directories alone
 * (findWrites) — in the order the words come, `path` always resolved against `cwd`, `rel` the
 * path as written. `glob` (1.16.0): a command's word or a redirection target
 * whose token holds an unquoted `*`, `?` or `[…]`, so the path is a pattern for
 * the files it names (expandGlob); a word written twice, quoted once and bare
 * once, counts as a glob both times. `pattern` (1.16.0): that pattern as the
 * shell matches it, the word's quoting kept as backslashes (unquote's
 * `pattern`) — one entry for each spelling of the word. `recursive`: an `rm -r` operand
 * (removeWrites), an rsync destination under `--delete` (rsyncWrites), or an
 * xargs candidate (below) the writer xargs runs removes recursively. `from` and
 * `into` (1.16.0): a glob source that cp or mv puts
 * into the directory `into` (copyLikeWrites) — what it expands to lands there.
 * `find` (1.16.0): a start point of a find that deletes, with its patterns
 * (findWrites). `xargs` (1.16.0): an argument of a command, `find` aside, in a
 * pipeline that feeds `xargs` a writer — the command past xargs' own options,
 * read as simpleCommands reads any — whose own rule writes the names it is
 * handed (fedWrites), and each word a substitution in such a command holds: a
 * candidate, not a known write, taken as that rule takes a name (the name
 * itself, or its last component in the directory `mv {} dir/` moves it to);
 * the list xargs reads is not, whether it comes from those words, a file or a
 * `find`. What that rule writes of its own words is a write. A word the guard
 * cannot know as a path (knownPath) is left out; one past a `~word/` the guard
 * does not expand is read in a directory it cannot name (tildeRest).
 * `curatedOnly` (1.17.0): a git write the curated rule alone reads (gitWrites),
 * and an xargs candidate or a find's start point that only such a write makes;
 * and each write the readings of xargs and find added in 1.17.0 make (spec T3):
 * a name a here-string or a heredoc hands xargs, the names a find prints into
 * xargs, a find xargs runs, a placeholder read as one word, a `git clean`
 * pathspec xargs hands that the guard cannot place, and a shell's script an
 * `-exec` of find runs (findWrites).
 * `top` (1.17.0): a `git clean` pathspec the guard cannot place (cleanRemovals),
 * `rel` the directory git runs in — it reaches the top of the repository.
 * `act` (1.19.0): `delete` for a write that takes the file away and no more (rm,
 * a find's `-delete`, `git clean`), which a throwaway project's file is spared
 * (throwaways); `discard` for a file git takes back (NAMED_PATHS), which has a
 * sentence of its own; undefined for every other, and for two at once.
 *
 * WHERE THE SHELL IS (1.16.0, spec T5.6). After a `cd`, `pushd` or `popd` at
 * command position, in any cwd, a relative path is written somewhere the event
 * does not say: `name` carries its bare name (the touched record says `after
 * cd`), and `dirs` the absolute directories the shell may be in when it is
 * written — at most CD_DIRS_MAX, or null when the guard cannot say. A `cd` may
 * fail: the shell is in the new directory or still in the old one. The walk
 * goes once over the commands (simpleCommands), a redirection belonging to the
 * command whose run holds it (it is made before that command moves the shell):
 *   - `base` is where the shell may be at the start of an and-or list, the
 *     cwd at first; `scope`, after `cd … &&` and not past a `||`, a `!` or a
 *     subshell's end, where the rest of that and-list runs — the new
 *     directories alone; `seen`, every directory the list may have been in.
 *   - a write gets `scope` when there is one, else `base`. A cd-like command
 *     moves from that set (cdStep) and its answer joins `seen`; unless it
 *     narrows `scope`, `base` becomes `seen`.
 *   - at `||` `base` is `seen` and nothing narrows past it in that list; at
 *     `;`, a newline, `&`, the end, or a command that `closes` a subshell,
 *     the list ends: `base` is `seen`, and `scope` is gone.
 * A set past CD_DIRS_MAX is null, and null stays null. Sets of at most sixteen,
 * one pass: a chain of thousands of `cd`s costs what its words cost.
 *
 * Top-level words only: what a quoted `sh -c` or a substitution runs is not
 * read here — save the script of a shell an `-exec` of find runs, for what it
 * writes of the names found (findWrites, scriptWrites; 1.17.0). A command
 * whose brackets spent the scan budget is not read at all: TooDeep is thrown,
 * as `forbidden` throws it, and the caller refuses it.
 *
 * `interpreters`, when given, collects the name of each interpreter the command runs inline code with
 * (runsInlineCode), for the touched record (1.16.0).
 */
function bashWrites(command, cwd, interpreters = null) {
  const { tokens, targets, closers, subs, inputs, exhausted } = tokenize(String(command));
  if (exhausted) throw new TooDeep();
  const commands = simpleCommands(tokens, closers);
  if (interpreters) for (const c of commands) {
    // The last word of a subshell carries its `)`: `(echo x | python3)` ran python3.
    const name = typeof c.name === 'string' ? closed(c.name) : c.name;
    if (runsInlineCode({ name, args: c.args })) interpreters.add(name);
  }
  const firstCd = commands.find(({ name }) => CD_LIKE.has(name));
  const afterCd = (at) => firstCd !== undefined && firstCd.at < at;
  // Each glob word with its patterns: the word as the shell matches it, its quoting kept as backslashes (unquote's
  // `pattern`), one per spelling — `b[a]]x` and `b[a\]]x` are one word and two patterns. Its closers off as its argument's
  // are (simpleCommands): `( rm 'a(b)'/../.omelette/back*.md )` removes the backlog (fix round 3 of the release fix).
  const globWords = new Map();
  for (const { args, raw, shut } of commands) {
    args.forEach((arg, k) => {
      if (!globbed(raw[k], true)) return;
      if (!globWords.has(arg)) globWords.set(arg, new Set());
      globWords.get(arg).add(shut[k] === undefined ? closed(unquote(raw[k], true, true)) : unquote(bare({ text: raw[k], shut: shut[k] }), true, true));
    });
  }
  const found = [];
  const once = new Set(); // each write of a word with several spellings, read once (add)
  // `patterns`: the word's patterns when it is a glob, else undefined — an entry for each, `spell` making each one the
  // pattern of `word` (an xargs candidate's template), read as a path as the word is (knownPath, tildeRest). A word
  // with several spellings, or a source with several, is read once per command: written many times, it is still one
  // entry per spelling, never one per spelling per time it is written.
  const add = ({ word, kind, recursive = false, from, into, find, xargs = false, curatedOnly = false, top = false, act }, at, patterns = globWords.get(word), spell = asWritten) => {
    const sourceSpellings = from === undefined ? undefined : globWords.get(from);
    if ((patterns?.size ?? 0) > 1 || (sourceSpellings?.size ?? 0) > 1) {
      const key = [at, word, kind, recursive, from, into, xargs, curatedOnly, top, act, find !== undefined].join('\0');
      if (once.has(key)) return;
      once.add(key);
    }
    let path = knownPath(closed(word));
    // `~user/x`, `~-/x` (1.16.0): x in a directory the guard cannot name, read as after a `cd` it cannot follow.
    const elsewhere = path === null ? tildeRest(closed(word)) : null;
    if (elsewhere !== null) path = elsewhere;
    if (path === null) return;
    const entry = { path: resolve(cwd, path), rel: path, kind, glob: patterns !== undefined, recursive, find, xargs, curatedOnly, top, act, at, elsewhere: elsewhere !== null };
    const intoPath = sourceSpellings === undefined ? null : knownPath(into);
    const sources = intoPath === null ? [] : [...sourceSpellings].map(knownPath).filter((source) => source !== null);
    for (const spelled of patterns ?? [null]) {
      const text = spelled === null ? null : spell(spelled);
      const one = text === null ? entry : { ...entry, pattern: (elsewhere !== null ? tildeRest(text) : knownPath(text)) ?? path };
      if (!sources.length) found.push(one);
      for (const source of sources) found.push({ ...one, glob: true, from: source, into: intoPath });
    }
  };
  for (const { path, raw, op, at } of targets) {
    add({ word: path, kind: APPEND_REDIRECTS.has(op) ? 'append' : 'write' }, at, globbed(raw, true) ? new Set([closed(unquote(raw, true, true))]) : undefined);
  }
  // The pipelines whose words an xargs may hand a writer, each with what that writer writes of them (fedWrites): the
  // names xargs reads stand as FED, in place of each placeholder (`-I {}`, `-J %`, `-i`) or after the command's words
  // — twice where they may be several words (`echo src/x .omelette/backlog.md | xargs mv` replaces the backlog).
  const fedBy = new Map();
  for (const { folded, args, raw, shut, at, pipeline } of commands) {
    const intoDir = (dest) => intoDirectory(dest, cwd, afterCd(at));
    const rule = WORD_RULES.get(folded);
    if (rule) for (const write of rule(args, intoDir)) add(write, at);
    if (folded !== 'xargs') continue;
    // A subshell's `)` glued to a word is no part of it: `(echo f | xargs rm)` runs rm — by tokenize's count of them
    // (bare, fix round 3 of the release fix): `(echo x | xargs rm 'a(b)/../.omelette/backlog.md')` removes the backlog.
    const words = [{ text: 'xargs', separator: false }];
    raw.forEach((text, k) => words.push({ text: bare({ text, shut: shut[k] }), separator: false }));
    // Past xargs' own options, the command it runs is read as any command is (simpleCommands): its wrappers with their
    // options and values (`xargs stdbuf -o0 rm`, `xargs sudo -u x rm`), its words with their escapes off (`xargs r\m`),
    // and the one placeholder xargs replaces (xargsCommand's `replaced`, fix round 3 of the release fix) — none where it
    // is a `-J`'s that no word is, which appends the names (`joins`, fix round 4: `xargs -Ia -J b rm a`).
    const { start, replaced, joins } = xargsCommand(words, 0);
    const [{ folded: runs, args: runArgs }] = simpleCommands(words.slice(start));
    if (!WORD_RULES.has(runs)) continue;
    const replace = joins && !runArgs.includes(replaced[0]) ? [] : replaced;
    // `width`: how many words stand for a placeholder written as a word of its own.
    const fedArgs = (width) => (!replace.length ? [...runArgs, FED, FED]
      : runArgs.flatMap((arg) => (replace.includes(arg) ? Array(width).fill(FED) : [replace.reduce((text, r) => text.split(r).join(FED), arg)])));
    const { literal, fed } = fedWrites(runs, fedArgs(2), intoDir);
    // …and read once more with such a placeholder as one word (1.17.0): `-I` hands one line as one argument, and `-J`
    // one word read (run, macOS xargs: on the line `a b`, `-I{} printf '[%s]' {}` prints `[a b]`; on `.omelette`, `-I{}`
    // and `-J %` both run `printf '[%s]' -C .omelette clean` as three words). What that reading writes beside the first
    // is the curated rule's alone (`curatedOnly`): `xargs -I{} git -C {} clean -fdx` runs git in the directory handed.
    if (replace.length) {
      const shape = (w) => [w.word, w.kind, w.recursive === true, w.from, w.into, w.top, w.act].join('\0');
      const known = new Set(literal.concat(fed).map(shape));
      const oneWord = fedWrites(runs, fedArgs(1), intoDir);
      for (const write of oneWord.literal) if (!known.has(shape(write))) literal.push({ ...write, curatedOnly: true });
      for (const write of oneWord.fed) if (!known.has(shape(write))) fed.push({ ...write, curatedOnly: true });
    }
    for (const write of literal) add(write, at);
    // Each write of a fed name once per pipeline (`rm` writes FED twice), kept in place: a chain of xargs adds to it —
    // a find's and a pathspec's apart from a plain one of the same name (release fix C2: `{ echo .omelette | xargs -I{}
    // find {} -delete; echo ok | xargs rm; }` removes the backlog, run 2026-12-17; the rm's entry took the find's place).
    if (fed.length && !fedBy.has(pipeline)) fedBy.set(pipeline, new Map());
    for (const w of fed) fedBy.get(pipeline).set([w.word, w.kind, w.recursive === true, w.from, w.into, w.curatedOnly === true, w.top, w.pathspec === true, w.act, w.find === undefined ? '' : JSON.stringify(w.find)].join('\0'), w);
  }
  // A name a FED source lands as in a directory is that name's last component there (copyLikeWrites); a glob word's
  // patterns land as the word does.
  const landing = (w) => (text) => (w.from !== undefined && w.from.includes(FED) ? join(w.into, basename(w.from.split(FED).join(text))) : w.word.split(FED).join(text));
  // …and, for a glob word, under its last component as zsh splits it too (zshLastComponent, fix round 1 of T4): `echo
  // ../other/b[a/x]cklog.md | xargs -I{} cp {} .omelette/` copies backlog.md there in zsh. Null when no spelling of the
  // word lands otherwise.
  const zshLanding = (w, word) => {
    const spellings = globWords.get(word);
    if (w.from === undefined || !w.from.includes(FED) || spellings === undefined) return null;
    const as = landing(w);
    const zshAs = (text) => {
      const last = zshLastComponent(w.from.split(FED).join(text));
      return last === null ? as(text) : inDir(w.into, last);
    };
    return [word, ...spellings].some((text) => zshAs(text) !== as(text)) ? zshAs : null;
  };
  // What a fed write makes of a candidate besides the plain write (1.17.0, spec T3), each the curated rule's alone
  // (`curatedOnly`): a find xargs runs takes the candidate as its start point, read as any find that writes is (`echo
  // .omelette | xargs -I{} find {} -delete`, T3.3); a `git clean` pathspec the guard cannot place (UNPLACED_PATHSPEC)
  // is read at the top of the repository, as the same word typed is (`echo '*.md' | xargs git clean -fdx`) — unless
  // the word is one of the xargs command's own (`own`), which xargs does not hand on.
  const fedFurther = (word, w, at, own) => {
    const as = landing(w);
    if (w.find !== undefined && w.kind === 'write') add({ word: as(word), kind: 'write', find: w.find, xargs: true, curatedOnly: true, act: w.act }, at, globWords.get(word), as);
    if (w.pathspec === true && !own && UNPLACED_PATHSPEC.test(word)) add({ word: as('.'), kind: w.kind, recursive: true, xargs: true, curatedOnly: true, top: topFor(word), act: w.act }, at);
  };
  let nextSub = 0; // the first of tokenize's `subs` not yet given to a command
  let nextInput = 0; // …and of its `inputs`
  let pairs = 0; //    what the reads below have spent of FED_PAIRS_BUDGET
  const spendPairs = (n) => { if ((pairs += n) > FED_PAIRS_BUDGET) throw new TooDeep(); };
  // A pair of a write of a fed name and a word, spent before it is read by the length of what landing builds of it
  // (FED_PAIR_LENGTH): its template, the source a FED lands from or else the write's word, with the word in place of
  // each FED — and the source's directory before it (fix round 4 of the release fix: `xargs -I{} cp {} <D>/ <<< 'b0 …
  // b2999'`, D of 35 000 characters, took 8.7 s spent by the names alone; run 2026-12-17) — once for the word and once
  // for each spelling of a glob word, which add, zshLanding and fedFurther each build (fix round 4: one glob word in
  // 2 048 spellings against `cp {} <D>/`, D of 50 000, 110 KB, took 6.8 s). Each write's template is measured once.
  const templates = new Map();
  const spendPair = (w, word) => {
    let t = templates.get(w);
    if (t === undefined) {
      const lands = w.from !== undefined && w.from.includes(FED);
      const text = lands ? w.from : w.word;
      templates.set(w, (t = { length: text.length + (lands ? w.into.length + 1 : 0), feds: text.split(FED).length - 1 }));
    }
    const builds = 1 + (globWords.get(word)?.size ?? 0);
    spendPairs(builds * Math.ceil((t.length + t.feds * word.length) / FED_PAIR_LENGTH));
  };
  const namesOf = new Map(); // each input's names (xargsNames), read once: the rest several commands are handed is one (unreadBody)
  for (const { folded, args, at, start, end, pipeline } of commands) {
    const literal = []; // the words of the substitutions this command's words hold, as written (1.16.0)
    for (; nextSub < subs.length && subs[nextSub].at <= end; nextSub++) {
      if (subs[nextSub].at < start || !fedBy.has(pipeline)) continue;
      const inner = tokenize(subs[nextSub].text);
      if (inner.exhausted) throw new TooDeep();
      for (const token of inner.tokens) if (!token.separator) literal.push(unquote(token.text, true));
    }
    // The names a here-string or a heredoc hands xargs (1.17.0, spec T3.1): one on the xargs (`xargs rm <<<
    // .omelette/backlog.md`), on any other member of its pipeline (`cat <<< … | xargs rm`), or on the group that holds
    // it (`{ xargs rm; } <<< …`, whose `}` is of its pipeline) — the session's ruling R1, run 2026-12-17.
    const handed = new Set(); // each name once (FED_PAIRS_BUDGET)
    for (; nextInput < inputs.length && inputs[nextInput].at <= end; nextInput++) {
      const { lines, at: from } = inputs[nextInput];
      if (from < start || !fedBy.has(pipeline)) continue;
      if (!namesOf.has(lines)) namesOf.set(lines, xargsNames(lines));
      const names = namesOf.get(lines);
      spendPairs(names.length);
      for (const name of names) handed.add(name);
    }
    // NAMES THAT FIND PRINTS (1.17.0, spec T3.2): a find in a pipeline whose xargs hands its input to a writer of the
    // names themselves is read as `find … -delete` is, its start points with its patterns (findWrites' `printed`) — the
    // writer's recursion its `deep` (`find . -name '*.md' | xargs rm`, `find . -name .omelette | xargs rm -rf`). A name
    // behind a run of `./` is the name (fedName: `| xargs -I{} rm ./{}`, ruling R2), and a find the xargs runs on it
    // writes beneath it, as `rm -rf` does (`| xargs -I% find % -delete`, ruling R3; both run 2026-12-17). So is one
    // behind any prefix, and one with a path under it writes beneath it too (fedPart, release fix C1: `| xargs -I{} rm
    // .omelette/../{}`, `find .omelette | xargs -I{} rm -f {}/backlog.md`).
    if (folded === 'find' && fedBy.has(pipeline)) {
      spendPairs(fedBy.get(pipeline).size);
      const writers = [...fedBy.get(pipeline).values()].filter((w) => fedPart(w) !== null && w.kind === 'write');
      const intoDir = (dest) => intoDirectory(dest, cwd, afterCd(at));
      const deep = writers.some((x) => x.recursive === true || x.find !== undefined || fedPart(x) === 'under');
      if (writers.length) for (const w of findWrites(args, intoDir, { deep, act: writers.every((x) => x.act === writers[0].act) ? writers[0].act : undefined })) if (w.find) add({ ...w, xargs: true, curatedOnly: true }, at);
    }
    // A find's words are where it looks and what it matches, not the list it prints (spec T5.5: that is not read).
    if (folded === 'find' || !fedBy.has(pipeline)) continue;
    // Each word of the pipeline is a candidate for each write of a fed name. So is each word a substitution of it
    // holds (`echo $(echo .omelette/backlog.md) | xargs rm`): what it prints is not read. Each word once, each pair
    // spent (FED_PAIRS_BUDGET).
    const fedHere = fedBy.get(pipeline);
    for (const word of new Set(literal.length ? args.concat(literal) : args)) {
      for (const w of fedHere.values()) {
        spendPair(w, word);
        const as = landing(w);
        add({ word: as(word), kind: w.kind, xargs: true, recursive: w.recursive === true, curatedOnly: w.curatedOnly === true, top: w.top, act: w.act }, at, globWords.get(word), as);
        const zshAs = zshLanding(w, word);
        if (zshAs !== null) add({ word: zshAs(word), kind: w.kind, xargs: true, recursive: w.recursive === true, curatedOnly: w.curatedOnly === true, top: w.top, act: w.act }, at, globWords.get(word), zshAs);
        fedFurther(word, w, at, folded === 'xargs');
      }
    }
    for (const word of handed) {
      for (const w of fedHere.values()) {
        spendPair(w, word);
        // …and the spellings of what it builds, where that is a glob word of the command, which add reads it with (fix
        // round 4: one in 2 048 spellings, built in 1 500 pipelines that each hand the name it is built of, took 5.6 s)
        const built = landing(w)(word);
        spendPairs((globWords.get(built)?.size ?? 0) * Math.ceil(built.length / FED_PAIR_LENGTH));
        add({ word: built, kind: w.kind, xargs: true, recursive: w.recursive === true, curatedOnly: true, top: w.top, act: w.act }, at);
        fedFurther(word, w, at, false);
      }
    }
  }
  found.sort((a, b) => a.at - b.at);

  const writes = [];
  let base = new Set([resolve(cwd)]);
  let scope; //          undefined, or the set (null: unknown) the rest of an and-list runs in after `cd … &&`
  let seen = base;
  let orSeen = false; // a `||` came earlier in this and-or list
  let moved = false; //  a cd-like command came before
  let w = 0;
  for (const c of commands) {
    const here = scope !== undefined ? scope : base;
    let dirs; // `here` as an array, made once per command
    for (; w < found.length && found[w].at <= c.end; w++) {
      const { path, rel, pattern, kind, glob, recursive, from, into, find, xargs, curatedOnly, top, act, elsewhere } = found[w];
      const afterMove = moved && !isAbsolute(rel);
      if (afterMove && dirs === undefined) dirs = here === null ? null : [...here];
      if (elsewhere) { writes.push({ path, name: basename(rel), dirs: null, rel, pattern, kind, glob, recursive, from, into, find, xargs, curatedOnly, top, act }); continue; }
      writes.push({ path, name: afterMove ? basename(rel) : undefined, dirs: afterMove ? dirs : undefined, rel, pattern, kind, glob, recursive, from, into, find, xargs, curatedOnly, top, act });
    }
    const { closes } = c; // a redirection's word that ends in `)` included (simpleCommands)
    if (CD_LIKE.has(c.name)) {
      const went = cdStep(here, c);
      // Run as /usr/bin/cd or in a pipeline's subshell (`external`), it leaves the shell where it was and succeeds: the
      // old directories stay.
      const next = c.external ? unionDirs(here, went) : went;
      seen = unionDirs(seen, next);
      moved = true;
      if (c.sep === '&&' && !orSeen && !c.negated) scope = next;
      else { scope = undefined; base = seen; }
    }
    if (c.sep === '||') { scope = undefined; base = seen; orSeen = true; }
    else if ((c.sep !== '&&' && c.sep !== '|') || closes) { scope = undefined; base = seen; orSeen = false; }
  }
  return writes;
}

/**
 * After a `cd` the guard cannot follow, may the word `rel` name a file lying in a directory called `dirName`
 * (1.16.0)? Its directory part, `..` folded as text: none, `.` or `..` — the unknown directory itself, or one above
 * it — may be any directory; a last directory component may be `dirName` when it is that name, a glob matching it,
 * or zsh's `**`, zero directories or more.
 */
function mayLieIn(rel, dirName) {
  return mayBeDir(dirComponent(basename(dirname(join(rel)))), dirName);
}

/** A last directory component (mayLieIn), compiled (globPattern; `zsh`: as zsh alone reads it) — null for none, `.` or `..`. */
const dirComponent = (text, zsh = false) => (text === '' || text === '.' || text === '..' ? null : globPattern(text, false, zsh));

/** May a last directory component (dirComponent) be a directory called `dirName`? Null may be any; else that name, a glob matching it, or zsh's `**`. */
const mayBeDir = (dir, dirName) => dir === null || dir.deep || globMatches(dir, dirName);

/**
 * WHAT A GLOB WORD'S LAST COMPONENT IS, AND WHERE IT LIES, after a `cd` the guard cannot follow (bashTruncates,
 * findMayReachCurated): one `{ name, dir, text }` for each way a shell splits the word — its last component compiled
 * (globPattern), its last directory component once `..` is folded as text (dirComponent), and that last component as
 * written, which a refusal names for zsh's reading (shownFor). bash's splits it at every `/`; a word whose bracket holds
 * a `/` is read again as zsh splits it (zshComponents, 1.17.0, spec T4): `cd "$d" && rm .omelette/b[a/x]cklog.md`
 * removes `b[a/x]cklog.md` from a `.omelette` there. A find's start point (`start`) is zsh's last component once `.`
 * and `..` are folded too (release fix D1): `cd "$d" && find .omelett[e/x]/. -delete` removes the backlog in zsh, where
 * `rm -rf .omelett[e/x]/.` removes nothing — rm refuses a last component `.` (both run 2026-12-17).
 */
function lastComponents(word, start = false) {
  const readings = [{ name: globPattern(basename(word)), dir: dirComponent(basename(dirname(join(word)))), text: basename(word) }];
  const zsh = zshComponents(word);
  if (zsh !== null) {
    const named = zsh.filter(Boolean);
    const folded = [];
    for (const part of named) {
      if (part === '.') continue;
      if (part === '..' && folded.length && folded[folded.length - 1] !== '..') folded.pop();
      else folded.push(part);
    }
    const last = start ? folded : named;
    const text = last[last.length - 1] ?? '';
    readings.push({ name: globPattern(text, false, true), dir: dirComponent(folded[folded.length - 2] ?? '', true), text });
  }
  return readings;
}

/**
 * The name a refusal gives for the reading `end` of the write `w`'s glob (lastComponents): the bare name it has always
 * given (`w.name`, bash's last component) for bash's reading, zsh's last component for zsh's — `.omelett[e/x]`, not `x]`.
 */
const shownFor = (w, ends, end) => (end === ends[0] ? w.name : end.text);

/**
 * The last component of `word` as zsh splits it (zshComponents) where it is not basename's — `b[a/x]cklog.md` of
 * `../other/b[a/x]cklog.md`, where basename cuts at the `/` in the set and gives `x]cklog.md` — or null (fix round 1
 * of T4: the name a source copied into a directory lands under, copyLikeWrites).
 */
function zshLastComponent(word) {
  const parts = zshComponents(word);
  const named = parts === null ? [] : parts.filter(Boolean);
  const last = named[named.length - 1];
  return last === undefined || last === basename(word) ? null : last;
}

/** `name` in the directory `dir`, as `join(dir, name)` spells it but with `name` whole: zsh's last component may hold a `/` in a set. */
function inDir(dir, name) {
  const d = join(dir);
  return d === '.' || d === `.${sep}` ? name : d.endsWith(sep) ? d + name : d + sep + name;
}

/** `ledger-*.md`, LEDGER_NAME as a pattern's tokens: what a glob's last component is intersected with (mayNameCurated). */
const LEDGER_TOKENS = globPattern('ledger-*.md').tokens;

/**
 * Do two token lists (globReading) match one name in common? `p` any component's, `q` one of literal characters and
 * `*`s (LEDGER_TOKENS). Decided over the pairs of their positions, filled from the ends one row of `q` per token of
 * `p` — linear in `p`, two rows kept. A bracket expression that holds nothing is read as one character all the same,
 * an over-reading.
 */
function shareAName(p, q) {
  const m = q.length;
  let below = new Uint8Array(m + 1); // below[j]: p from token i + 1 and q from token j match one string
  let row = new Uint8Array(m + 1); //   …and row[j], p from token i
  below[m] = 1;
  for (let j = m - 1; j >= 0; j--) below[j] = q[j] === ANY_RUN && below[j + 1] ? 1 : 0;
  for (let i = p.length - 1; i >= 0; i--) {
    row[m] = p[i] === ANY_RUN && below[m] ? 1 : 0;
    for (let j = m - 1; j >= 0; j--) {
      if (p[i] === ANY_RUN) row[j] = below[j] || row[j + 1] ? 1 : 0;
      else if (q[j] === ANY_RUN) row[j] = row[j + 1] || below[j] ? 1 : 0;
      else row[j] = tokenMatches(p[i], q[j]) && below[j + 1] ? 1 : 0;
    }
    [below, row] = [row, below];
  }
  return below[0] === 1;
}

/**
 * After a `cd` the guard cannot follow, could a writer's glob — one reading of its last component and directory
 * (lastComponents) — name a curated file whatever is there (1.16.0, the session's ruling on T5b)? When its directory
 * part may be a `.omelette` (mayBeDir) and its last component matches `backlog.md` or `decisions.md`, or shares a name
 * with `ledger-*.md` in either shell's reading (shareAName): `rm .omelette/ledger-z*`, `rm l*` and `rm *` may; `rm
 * *.tmp` and `rm .omelette/reports/*` may not.
 */
function mayNameCurated({ name: pattern, dir }) {
  if (!mayBeDir(dir, '.omelette')) return false;
  if (CURATED_NAMES.some((name) => globMatches(pattern, name))) return true;
  return shareAName(pattern.tokens, LEDGER_TOKENS) || (pattern.zsh !== null && shareAName(pattern.zsh.tokens, LEDGER_TOKENS));
}

/**
 * After a `cd` the guard cannot follow, could the relative word `rel` (no glob) be a curated file, whatever is there
 * (1.16.0, the session's ruling on T5b; spec T5.6: "a relative write whose last component is a curated name is
 * refused")? Its last component a curated file's name (isCuratedFileName) in a directory that may be a `.omelette`
 * (mayLieIn), or the name of a register redirect of a project the cwd lies in, in a directory that may be the one it
 * lies in. `.omelette/backlog.md` and `ledger-q.md` may; `src/backlog.md` and `notes.md` may not.
 */
function mayBeCuratedFile(cwd, rel) {
  const name = basename(rel);
  if (isCuratedFileName(name) && mayLieIn(rel, '.omelette')) return true;
  for (const path of registerTargets(cwd)) if (basename(path) === name && mayLieIn(rel, basename(dirname(path)))) return true;
  return false;
}

/** A path pattern's tokens for `*<text>`: what a find `-path` pattern is intersected with (findMayReachCurated). */
const anyThen = (...parts) => parts.reduce((tokens, part) => tokens.concat(part === ANY_RUN ? [ANY_RUN] : Array.from(part)), [ANY_RUN]);

/**
 * After a `cd` the guard cannot follow, what a `find` that deletes (findWrites) may reach, whatever is there (1.16.0,
 * the session's ruling on T5b) — the name a refusal gives, or null. A start point whose last component is `.omelette`
 * or a glob matching it (as `rm -r` of one), or one that may itself be a curated file (mayBeCuratedFile,
 * mayNameCurated); else a pattern that could name a curated file under any start point, which may hold a `.omelette`:
 * `-name` matching `backlog.md`, `decisions.md`, a register redirect's name or sharing one with `ledger-*.md`
 * (shareAName), `-path` sharing one with `*.omelette/<that name>` or `*<directory>/<redirect>`, and the `i` forms
 * case-folded; under a recursive writer (`deep`, 1.16.0) also one matching `.omelette` or a redirect's directory, or
 * a `-path` sharing one with `*.omelette`. `find . -name '*.tmp' -delete` reaches none. A glob start point is read
 * as each shell splits it (lastComponents).
 */
function findMayReachCurated(cwd, w) {
  const starts = w.glob ? lastComponents(globText(w), true) : null;
  if (starts === null && (w.name === '.omelette' || mayBeCuratedFile(cwd, w.rel))) return w.name;
  const start = starts && starts.find((end) => globMatches(end.name, '.omelette') || mayNameCurated(end));
  if (start) return shownFor(w, starts, start);
  const fold = (text) => text.toLowerCase();
  const registers = [...registerTargets(cwd)];
  const names = [...CURATED_NAMES, ...registers.map((path) => basename(path))];
  const paths = [anyThen('.omelette/backlog.md'), anyThen('.omelette/decisions.md'), anyThen('.omelette/ledger-', ANY_RUN, '.md')];
  for (const path of registers) paths.push(anyThen(`${basename(dirname(path))}/${basename(path)}`));
  // Under a recursive writer (`deep`), a directory a curated file lies in is a hit too: `.omelette`, a register's.
  if (w.find.deep) {
    names.push('.omelette');
    paths.push(anyThen('.omelette'));
    for (const path of registers) { names.push(basename(dirname(path))); paths.push(anyThen(basename(dirname(path)))); }
  }
  const nameMay = (pattern, folded) => names.some((name) => globMatches(pattern, folded ? fold(name) : name)) || shareAName(pattern.tokens, LEDGER_TOKENS);
  const pathMay = (pattern, folded) => paths.some((tokens) => shareAName(pattern.tokens, folded ? tokens.map((t) => (typeof t === 'string' ? fold(t) : t)) : tokens));
  const reads = [[w.find.names, false, nameMay], [w.find.inames, true, nameMay], [w.find.paths, false, pathMay], [w.find.ipaths, true, pathMay]];
  for (const [list, folded, may] of reads) {
    for (const text of list) if (may(globPattern(folded ? fold(text) : text, true), folded)) return text;
  }
  return null;
}

/**
 * The first curated file the command REWRITES, as the refusal's sentence, or null: bashWrites' `write`
 * entries in word order, each read from a directory (hitAt): a path that is a
 * curated file that is there (rewritesCurated); a glob, by what it expands to
 * (expandGlob, 1.16.0); a recursive operand, by what lies under it and under
 * what its glob expands to (curatedUnder, 1.16.0); a glob source of cp or mv, by
 * the names it expands to under the directory it goes into (1.16.0); a start
 * point of a `find` that deletes, by what it reaches (findReaches, 1.16.0); a
 * `git clean` pathspec the guard cannot place (`top`, 1.17.0), as a recursive
 * operand that is the directory git runs in, each project it lies in
 * (projectRoots) and the top of its repository, nothing above that top
 * (repositoryTops, 1.19.0) — the answer the file hit. After a `cd` the path is resolved against each directory
 * the shell may be in (`dirs`, 1.16.0) — the event's cwd only when it is one of
 * them — and the answer is the bare name of the file hit. Where the guard
 * cannot say where the shell is (`dirs` null: a `cd` it cannot follow, or more
 * than CD_DIRS_MAX directories), nothing there is read (1.16.0, the session's
 * rulings on T5b): a word that may be a curated file is refused whatever is
 * there (mayBeCuratedFile: `cd "$d" && … > .omelette/backlog.md`, not `… >
 * src/backlog.md`); a glob's name is matched against the names of the curated
 * files that are there, in a directory its own directory part may be (`cd "$d"
 * && rm *`), and then refused when it could name one whatever is there
 * (mayNameCurated: `cd "$d" && rm .omelette/ledger-z*`); a recursive removal of
 * a `.omelette`, or of a glob naming one, is refused (`cd "$d" && rm -rf
 * .omelette`); a `find` that deletes, by what it may reach (findMayReachCurated).
 * A command whose walks spend the event's budget throws TooMuchToRead (spendRead)
 * for the caller to refuse. `found` is bashWrites' answer. `throwaway` says which
 * file a delete may take (throwaways, 1.19.0): asked of a write whose `act` is
 * one, unless its word holds a `..`, its place is the top of a repository, or
 * xargs hands it over: what `ls -A <there> | xargs rm -rf` removes lies where
 * xargs runs, and so does what `(cd <there> && find .) | xargs rm` does.
 * `topOf`: the command's repositoryTops.
 */
function bashTruncates(cwd, found, throwaway, topOf) {
  const hitAt = (base, w) => {
    const abs = resolve(base, w.rel);
    const spared = w.act === 'delete' && !w.xargs && !w.top && !w.rel.split(sep).includes('..') ? throwaway : NONE_SPARED;
    const firstPresent = (paths) => paths.filter((p) => rewritesCurated(cwd, p) && !spared(p)).sort()[0] ?? null;
    if (w.find !== undefined) return findReaches(cwd, base, w, spared);
    if (w.top) {
      const { top, sure } = topOf(abs, w.name !== undefined);
      const within = (dir) => !sure || dir === top || dir.startsWith(top.endsWith(sep) ? top : top + sep);
      const places = [abs, ...projectRoots(abs)].filter(within);
      const under = (dirs) => curatedUnder(cwd, dirs.map((path) => ({ path, link: false })), true, spared);
      // The top last and by itself: a walk is bounded, and what the others reach is found as before.
      return under(places) ?? (w.top === 'glob' || top === null || places.includes(top) ? null : under([top]));
    }
    if (w.from !== undefined) {
      const into = resolve(base, w.into);
      // A source whose bracket holds a `/` lands under zsh's last component of it, read as a pattern in the directory
      // it goes into, whatever is on disk where it comes from (release fix D2; zshLanding reads xargs' so): `mkdir
      // other; echo z > other/backlog.md; cp other/b[a/x]cklog.md .omelette/` overwrites the backlog in zsh (run
      // 2026-12-17), its source made by the same command. So does one whose slash-bracket is in a directory component,
      // its last component literal or not (fix round 1): `cp o[t/x]her/backlog.md .omelette/`, `cp o[t/x]her/*
      // .omelette/`, and the same with `mv` and `install`, overwrite it in zsh (run 2026-12-17).
      // A literal last component is the path itself, which expandGlob, a reader of patterns, does not hand back.
      const last = zshComponents(w.from)?.filter(Boolean).pop() ?? null;
      const literal = last !== null && !/[*?[]/.test(last.replace(/\\./gs, ''));
      const landed = last === null ? [] : literal ? [resolve(base, inDir(w.into, last.replace(/\\(.)/gs, '$1')))]
        : expandGlob(base, inDir(w.into, last), COPY_HIT_COST).map(({ path }) => path);
      return firstPresent(expandGlob(base, w.from, COPY_HIT_COST).map(({ path }) => join(into, basename(path))).concat(landed));
    }
    if (!w.recursive) {
      if (rewritesCurated(cwd, abs) && !spared(abs)) return abs;
      return w.glob ? firstPresent(expandGlob(base, globText(w), RM_HIT_COST).map(({ path }) => path)) : null;
    }
    const operands = [{ path: abs, link: isLink(abs) }, ...(w.glob ? expandGlob(base, globText(w), RECURSIVE_HIT_COST) : [])];
    return curatedUnder(cwd, operands, w.rel.endsWith(sep), spared);
  };
  // hitAt's answer for an entry read from a base, once per event (1.16.0): it depends on nothing else, and 2000 copies
  // of one word fed to xargs, read from sixteen directories, are sixteen answers. A find's depends on its patterns too.
  const answers = new Map();
  const hitOnce = (base, w) => {
    if (w.find !== undefined) return hitAt(base, w);
    const key = [base, w.rel, w.pattern, w.glob, w.recursive, w.from, w.into, w.top, w.act, w.xargs, w.name === undefined].join('\0');
    if (!answers.has(key)) answers.set(key, hitAt(base, w));
    return answers.get(key);
  };
  /**
   * The curated files that are there, as `{ name, dir }` — each one's name and the name of the directory it lies in —
   * sorted by name: each register redirect, and the curated names in each project's `.omelette/`. Read once.
   */
  let present;
  const presentNames = () => {
    if (present !== undefined) return present;
    const paths = new Set(registerTargets(cwd));
    for (const dir of projectRoots(cwd).map((root) => join(root, '.omelette'))) for (const name of [...CURATED_NAMES, ...ledgerNames(dir)]) paths.add(join(dir, name));
    const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0);
    present = [...paths].filter((path) => rewritesCurated(cwd, path)).map((path) => ({ name: basename(path), dir: basename(dirname(path)) })).sort(byName);
    return present;
  };
  // The curated file one write rewrites, as the refusal names it, or null.
  const reached = (w) => {
    if (w.kind !== 'write') return null;
    if (w.name === undefined) {
      const hit = hitOnce(cwd, w);
      if (hit) return hit;
    } else if (w.dirs === null) {
      if (w.find !== undefined) {
        const reach = findMayReachCurated(cwd, w);
        return reach;
      }
      if (!w.glob && mayBeCuratedFile(cwd, w.rel)) return w.name;
      // A glob's last component and its directory, as each shell splits the word (lastComponents, spec T4); a glob
      // source copied into a directory (`from`, copyLikeWrites) also lands under zsh's last component of it, in the
      // directory it goes into (fix round 1 of T4: `cd "$d" && cp ../other/b[a/x]cklog.md .omelette/`).
      const ends = w.glob ? lastComponents(globText(w)) : [];
      const zshLast = w.from === undefined ? null : zshLastComponent(w.from);
      if (zshLast !== null) ends.push({ name: globPattern(zshLast, false, true), dir: dirComponent(basename(join(w.into))), text: zshLast });
      if (w.recursive && !w.glob && w.name === '.omelette') return w.name;
      const omeletteDir = w.recursive && ends.find(({ name }) => globMatches(name, '.omelette'));
      if (omeletteDir) return shownFor(w, ends, omeletteDir);
      const hit = ends.length > 0 && presentNames().find(({ name, dir }) => ends.some((end) => globMatches(end.name, name) && mayBeDir(end.dir, dir)));
      if (hit) return hit.name;
      const may = ends.find(mayNameCurated);
      if (may) return shownFor(w, ends, may);
    } else {
      for (const dir of w.dirs) {
        const hit = hitOnce(dir, w);
        if (hit) return basename(hit);
      }
    }
    return null;
  };
  for (const w of found) {
    const file = reached(w);
    if (file !== null) return (w.act === 'discard' ? CURATED_GIT : CURATED_BASH)(shown(cwd, file));
  }
  return null;
}

/**
 * Is this Write an APPEND to `filePath`? Yes when nothing is there yet, or when
 * `content` starts with the file's current bytes, byte for byte — so the file
 * re-encoded (CRLF for LF, its last newline dropped) is not one. Anything at the
 * name that is not a regular file — a symlink above all, whatever it points to —
 * is never appended to, and neither is a file this guard cannot read. The file
 * is read only when it is no longer than `content`, through one O_NOFOLLOW |
 * O_NONBLOCK descriptor that must fstat as a regular file.
 */
function writeIsAppend(cwd, filePath, content) {
  const path = resolve(cwd, filePath);
  let st;
  try { st = lstatSync(path); } catch (e) { return !!e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'); }
  const next = Buffer.from(typeof content === 'string' ? content : '', 'utf8');
  if (!st.isFile() || st.size > next.length) return false;
  let fd = null;
  try {
    fd = openSync(path, constants.O_RDONLY | NOFOLLOW | NONBLOCK);
    const now = fstatSync(fd);
    if (!now.isFile() || now.size > next.length) return false;
    const current = readFileSync(fd);
    return current.length <= next.length && next.subarray(0, current.length).equals(current);
  } catch { return false; } finally {
    if (fd !== null) { try { closeSync(fd); } catch { /* already gone */ } }
  }
}

/**
 * A path as a refusal and the touched record name it: relative to the project root when it lies inside it, as given
 * otherwise; the characters nobody sees as escapes (cleanInvisible).
 */
function shown(cwd, path) {
  if (!isAbsolute(path)) return cleanInvisible(path);
  const rel = relative(projectRoot(cwd).root, path);
  return cleanInvisible(rel && !isAbsolute(rel) && rel.split(sep)[0] !== '..' ? rel.split(sep).join('/') : path);
}

/**
 * The curated rules' answer to one PreToolUse event: the refusal, or null. A
 * Bash command is read by bashWrites — one too deep to read is refused by
 * TOO_DEEP for every agent, the main thread included, since nothing past the
 * budget was read, and one whose walks spent the event's (EVENT_READS_MAX) by
 * TOO_MUCH_TO_READ, the same way — and a Write by its `file_path` and writeIsAppend. The
 * module is loaded only for an event that may need the register's path: a
 * Bash command that rewrites something, or any Write.
 * For a guarded role (GUARDED_AGENTS) the writes the rule read before 1.17.0
 * answer first, and a refusal that only a `curatedOnly` git write makes
 * (gitWrites) is held, `{ held: <refusal> }`: preToolUse gives it when the
 * reviewer's fence and the git rule pass, so a git command the git rule refuses
 * keeps that rule's sentence, as before 1.17.0 (spec T2.1, the ruling of
 * 2026-12-16).
 */
async function curatedRefusal(event, input, cwd) {
  if (event.tool_name === 'Bash') {
    const command = str(input.command);
    const agent = cleanInvisible(str(event.agent_type, 'main thread'));
    let found;
    try { found = bashWrites(command, cwd); } catch (e) {
      if (e instanceof TooDeep) return TOO_DEEP(agent);
      throw e;
    }
    if (!found.some(({ kind }) => kind === 'write')) return null;
    await loadLedgerModule(REGISTER_UNREAD);
    const throwaway = throwaways(cwd, str(event.scratchpad_dir), command);
    const topOf = repositoryTops(command);
    const holds = GUARDED_AGENTS.has(str(event.agent_type)) && found.some((w) => w.curatedOnly);
    let hit;
    try { hit = bashTruncates(cwd, holds ? found.filter((w) => !w.curatedOnly) : found, throwaway, topOf); } catch (e) {
      if (e instanceof TooMuchToRead) return tooMuch(e, agent);
      throw e;
    }
    if (hit || !holds) return hit;
    try { hit = bashTruncates(cwd, found.filter((w) => w.curatedOnly), throwaway, topOf); } catch (e) {
      if (e instanceof TooMuchToRead) return { held: tooMuch(e, agent) };
      throw e;
    }
    return hit ? { held: hit } : null;
  }
  if (event.tool_name === 'Write' && str(input.file_path)) {
    await loadLedgerModule(REGISTER_UNREAD);
    if (!isCurated(cwd, input.file_path) || writeIsAppend(cwd, input.file_path, input.content)) return null;
    return CURATED_WRITE(shown(cwd, resolve(cwd, input.file_path)));
  }
  return null;
}

/**
 * Stdin is somebody else's pipe: it can be far bigger than any real event and
 * it can simply never close. Both stop the read, because a guard that buffers
 * without bound or waits without end is a session that hangs on every tool
 * call. A pipe that never closes is let go (exit 0); an event past the cap is
 * refused unread (exit 2, OVERSIZED_REFUSAL), for every event and every
 * caller, the main thread included (1.9.0): before 1.9.0 it was exit 0, so a
 * `git commit` padded past the cap went through unread. No real Bash command
 * is 8 MiB long.
 *
 * The cap is 8 MiB rather than a tidier 1: stdin is read whole before the
 * event is named, and a settings file still wiring the retired `PostToolUse`
 * (1.5.0 answers it with exit 0) sends events carrying a tool's own
 * `tool_response` — a few megabytes of command output on one call is ordinary.
 * A `PreToolUse` event with a long command must never be cut short of its
 * refusal, so the cap fits the largest event any wiring can send.
 */
const MAX_STDIN = 8 * 1024 * 1024; // 8 MiB — well above a real hook event, and above a big one
const STDIN_DEADLINE_MS = 5000;
/** What readEvent answers for stdin past MAX_STDIN, and what the guard says when it refuses it. */
const OVERSIZED = Symbol('stdin past MAX_STDIN');
const OVERSIZED_REFUSAL = 'omelette-guard: event over 8 MiB — refused unread';

const str = (v, fallback = '') => (typeof v === 'string' && v ? v : fallback);

/** Where the event says it runs; the process's own directory, which throws once it is gone, only when it says nothing. */
const eventCwd = (event) => str(event.cwd) || process.cwd();

/** A plain object — what every record this guard reads has to be before it is read. */
const isObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/**
 * WHAT `rules --hooks` RENDERED HERE. This script imports nothing from the
 * package for what it refuses or prints — it is copied into a project as one
 * file — so the operator's
 * `handoff` block arrives as a JSON literal substituted at render time, exactly
 * the way the version marker is. `doctor` reads THIS LINE back out of the installed
 * script, which is how a switch changed in the config and never re-rendered is
 * visible instead of merely wrong.
 */
const HANDOFF_CONFIG = {{handoff}};

/**
 * …the same switch, defended against a literal somebody edited by hand: only an
 * explicit `false` turns the stamp and the print off. A key a guard rendered
 * before 1.5.0 carried (`threshold`, `contextWindow`, `compactSummary`) is
 * read by nothing.
 */
const AUTO_HANDOFF = {
  enabled: !isObject(HANDOFF_CONFIG) || HANDOFF_CONFIG.enabled !== false,
};

/**
 * THE OTHER RENDERED VALUE: the package root `rules --hooks` ran from, as a
 * JSON string literal, and the one module this guard loads from it — the
 * ledger sweep, `core/ledger.mjs`, which archives a ledger whose branch is gone
 * before it is stamped or printed. It is loaded by one dynamic import inside
 * try/catch (loadLedgerModule), by the two ledger events and by a PreToolUse
 * call the curated rule has to answer (the register's path): a package moved or
 * removed since the render costs the sweep, the register redirect and one
 * stderr line, never a stamp or a print, and never a refusal of its own.
 * `doctor` reads this line back and names a root that no longer holds the
 * module.
 *
 * `String()`, because the literal is a line somebody can edit by hand, and a
 * `join` that throws up here would take the git guard down with it.
 */
const PACKAGE_ROOT = {{package}};
const LEDGER_MODULE = join(String(PACKAGE_ROOT), 'core', 'ledger.mjs');
const IMPORT_CLOCK_MS = 2000;
/** The stragglers scan (1.14.7): core/stragglers.mjs from the same root, its `ps` bounded at 1 s here (5 s in doctor). */
const STRAGGLERS_MODULE = join(String(PACKAGE_ROOT), 'core', 'stragglers.mjs');
const STRAGGLERS_PS_MS = 1000;
/** The units-off line (1.15.0): core/rules.mjs from the same root, which renders the marker it reads back. */
const RULES_MODULE = join(String(PACKAGE_ROOT), 'core', 'rules.mjs');

/** A file name in a heading of the print: C0 and C1 controls, DEL and the line separators shown as `\xNN` / `\uNNNN`, never raw. */
const clean = (name) => String(name).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, (c) => c.charCodeAt(0) < 0x100 ? `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}` : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/**
 * The whole event, or null: stdin that never arrives, never parses or never ends is not an error here. Stdin that
 * never stops is: OVERSIZED, the moment it passes MAX_STDIN.
 */
async function readEvent() {
  let raw = '';
  let gaveUp = false;
  let oversized = false;
  const giveUp = () => { gaveUp = true; process.stdin.destroy(); };
  const deadline = setTimeout(giveUp, STDIN_DEADLINE_MS);
  try {
    const chunks = [];
    let size = 0;
    for await (const c of process.stdin) {
      size += c.length;
      if (size > MAX_STDIN) { oversized = true; giveUp(); break; }
      chunks.push(c);
    }
    raw = Buffer.concat(chunks).toString('utf8');
  } catch { return oversized ? OVERSIZED : null; } finally { clearTimeout(deadline); }
  if (oversized) return OVERSIZED;
  if (gaveUp) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

/**
 * Anything this guard says, on a stream somebody else owns. A closed or broken
 * pipe is not a reason to fail a tool call, a compaction or a session start —
 * only a PreToolUse refusal ever leaves a non-zero code, and it sets that BEFORE
 * it writes, so even a stderr that will not take the reason still blocks.
 */
function say(stream, text) {
  try { stream.write(text); } catch { /* a pipe nobody is reading is not a finding */ }
}

const FENCE_REFUSAL = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';
const FENCED_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit']);

/**
 * Whether the reviewer may write `filePath`: a `<name>-review.md` directly in
 * `.omelette/reports/` of one of its projects (reviewerProjects, isReportOf).
 * Anchored on the realpath'd project: its
 * `.omelette` must be a real directory, never a link out. Compared through
 * realpathSync.native, so a case alias resolves to the on-disk case and a
 * symlinked file or directory fails the equality. The file is realpath'd when
 * anything sits at it, its directory likewise (a dangling link throws, and is
 * refused); a reports/ not yet created is compared as its realpath'd parent plus
 * the literal name — the first report, whose directory the Write tool creates
 * itself, from a project reached through a symlinked path too. A project with
 * no `.omelette` at all (lstat ENOENT) is compared lexically: the path must be
 * `.omelette/reports/<name>` under a directory that realpaths to the project —
 * an absent directory is no link, so the first report of a fresh project passes.
 */
function reviewerMayWrite(cwd, filePath) {
  // A NUL or a `..` component, before any resolution (1.16.0): the Write tool folds `lnk/../` as text where a reader
  // of the path follows the link, and no report is spelled either way.
  if (!filePath || filePath.includes('\0') || filePath.split('/').includes('..')) return false;
  const name = basename(filePath);
  if (!/^[^/]+-review\.md$/.test(name)) return false;
  const resolved = resolve(cwd, filePath);
  return reviewerProjects(cwd).reports.some((project) => isReportOf(project, resolved, name));
}

/** Whether `resolved`, a path named `name`, lies directly in `.omelette/reports/` of the project at `at` (reviewerMayWrite). */
function isReportOf(at, resolved, name) {
  try {
    const root = realpathSync.native(at);
    let own;
    try { own = lstatSync(join(root, '.omelette')); } catch (e) {
      if (!e || e.code !== 'ENOENT') return false;
      const project = dirname(dirname(dirname(resolved)));
      return resolved === join(project, '.omelette', 'reports', name) && realpathSync.native(project) === root;
    }
    if (!own.isDirectory() || own.isSymbolicLink()) return false;
    const expected = join(root, '.omelette', 'reports');
    if (existsSync(resolved) || lstatExists(resolved)) return realpathSync.native(resolved) === join(expected, name);
    const dir = dirname(resolved);
    if (lstatExists(dir)) return realpathSync.native(dir) === expected;
    return join(realpathSync.native(dirname(dir)), basename(dir)) === expected;
  } catch { return false; }
}

/** The most read of a worktree's pointer files (gitPointer): each holds one path. */
const GIT_POINTER_MAX = 8 * 1024;

/**
 * The path a git pointer file holds after `prefix`, made absolute as git reads it: against the directory the file lies in, not
 * the one its path is spelled through (a link there would hand a relative pointer another meaning) —
 * or null: nothing there, a link, not a regular file, past GIT_POINTER_MAX, no prefix or no path.
 */
function gitPointer(file, prefix = '') {
  let fd = null;
  try {
    fd = openSync(file, constants.O_RDONLY | NOFOLLOW | NONBLOCK);
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > GIT_POINTER_MAX) return null;
    const text = readFileSync(fd, 'utf8').replace(/[\r\n]+$/, '');
    return text.startsWith(prefix) && text.length > prefix.length ? resolve(realpathSync.native(dirname(file)), text.slice(prefix.length)) : null;
  } catch { return null; } finally {
    if (fd !== null) { try { closeSync(fd); } catch { /* already gone */ } }
  }
}

/** `path`'s realpath, or null when it has none. */
const realOrNull = (path) => { try { return realpathSync.native(path); } catch { return null; } };

/**
 * THE LINKED WORKTREES a cwd lies in, nearest first, read from git's own files and never by running git: a `.git` that
 * is a file names the worktree's record, `<main>/.git/worktrees/<id>`, and the `commondir` file in that record names
 * the main checkout's `.git`. A target without a `commondir` is a submodule's, no worktree. `main` is null when the
 * directory named is not called `.git` (a bare repository): no main checkout can be told from it.
 * `recorded`: the record lies in that very `.git`, and its `gitdir` names this `.git` file back. The `.git` file is
 * text the project's author wrote and may name any repository; the record agrees only when that repository's own `.git`
 * was written to.
 */
function linkedWorktrees(cwd) {
  const found = [];
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const own = join(dir, '.git');
    const record = gitPointer(own, 'gitdir: ');
    const common = record === null ? null : gitPointer(join(record, 'commondir'));
    if (common !== null) {
      const real = realOrNull(common);
      const main = real !== null && basename(real) === '.git' ? dirname(real) : null;
      const back = gitPointer(join(record, 'gitdir'));
      const recorded = main !== null && back !== null
        && realOrNull(dirname(record)) === join(real, 'worktrees') && realOrNull(back) === realOrNull(own);
      found.push({ root: dir, main, recorded });
    }
    if (dirname(dir) === dir) return found;
  }
}

/**
 * The reviewer's projects from `cwd`: `fenced`, where its writes are refused — the project (projectRoot), each linked
 * worktree the cwd lies in and its main checkout — and `reports`, where its report is accepted: those, and the cwd itself
 * where no `.omelette/` lies at or above it and it is in no linked worktree. A subdirectory of a worktree takes none: the
 * `.omelette/` a report there would make is a project of its own, and the fence would end at it. A main checkout that
 * does not record the worktree is fenced and takes no report: what a `.git` file claims may refuse a write, never allow
 * one.
 */
function reviewerProjects(cwd) {
  if (!reviewerCache.has(cwd)) {
    const worktrees = linkedWorktrees(cwd);
    const mains = worktrees.filter(({ main }) => main !== null);
    const { root, omelette } = projectRoot(cwd);
    const trees = worktrees.map((tree) => tree.root);
    const own = omelette || !trees.length ? [root] : [];
    reviewerCache.set(cwd, {
      fenced: [...new Set([root, ...trees, ...mains.map(({ main }) => main)])],
      reports: [...new Set([...own, ...trees, ...mains.filter(({ recorded }) => recorded).map(({ main }) => main)])],
    });
  }
  return reviewerCache.get(cwd);
}
const reviewerCache = new Map(); // cwd → reviewerProjects' answer, once per event

/** True when something — a dangling symlink included — sits at `path`. */
function lstatExists(path) {
  try { lstatSync(path); return true; } catch { return false; }
}

/** Each path the fence lstat'd — 'link', 'there', or null when nothing is — and each one it realpath'd, once per event (onDisk). */
const presence = new Map();
const realPaths = new Map();

/**
 * WHERE A WRITE LIES ON DISK, for the fence (1.16.0, the session's finding F2 on T6): its nearest existing ancestor —
 * the path itself when it is there — realpath'd, the rest as written. A case alias reaches the directory it names on
 * a case-insensitive volume (macOS by default), and a link above the path is followed, as the kernel follows it:
 * `<parent>/PROJ/src/a.js` is `<parent>/proj/src/a.js` there. A last component that is a link is the link itself,
 * under its directory's realpath (rm and mv act on the link). No case is folded here: a name that is not there stays
 * as written, so `PROJ` on a case-sensitive volume is another directory. Walked from the top, each prefix lstat'd once
 * per event: the walk stops at the first component that is not there. One that does not realpath (a dangling link)
 * leaves the path as written.
 */
function onDisk(abs) {
  const parts = abs.split(sep).filter(Boolean);
  let reached = sep;
  let k = 0;
  for (; k < parts.length; k++) {
    const next = childPath(reached, parts[k]);
    if (!presence.has(next)) {
      let found = null;
      try { found = lstatSync(next).isSymbolicLink() ? 'link' : 'there'; } catch { /* not there, or not ours to see */ }
      presence.set(next, found);
    }
    const found = presence.get(next);
    if (found === null || (found === 'link' && k === parts.length - 1)) break;
    reached = next;
  }
  if (!realPaths.has(reached)) {
    let real = null;
    try { real = realpathSync.native(reached); } catch { /* a dangling link: the path as written */ }
    realPaths.set(reached, real);
  }
  const real = realPaths.get(reached);
  if (real === null) return abs;
  return k === parts.length ? real : childPath(real, parts.slice(k).join(sep));
}

/**
 * WHERE THE KERNEL PUTS A PATH WITH A `..` (1.16.0): `spelled`, absolute and not folded, walked a component at a time
 * — a link before a later component is followed (realpath), and a `..` goes up from where the walk stands, so `..`
 * after a link is the parent of the link's target (run, bash 3.2: with `lnk` -> proj/src, `> outside/lnk/../b.js`
 * writes proj/b.js), not the directory the link lies in as `resolve` folds it. The last component is not followed. A
 * link that does not resolve leaves the walk where it was spelled. Each component lstat'd once per event (presence).
 */
function kernelPath(spelled) {
  const parts = spelled.split(sep);
  let at = sep;
  for (let k = 0; k < parts.length; k++) {
    const part = parts[k];
    if (!part || part === '.') continue;
    if (part === '..') { at = dirname(at); continue; }
    const next = childPath(at, part);
    if (k < parts.length - 1) {
      if (!presence.has(next)) {
        let found = null;
        try { found = lstatSync(next).isSymbolicLink() ? 'link' : 'there'; } catch { /* not there */ }
        presence.set(next, found);
      }
      if (presence.get(next) === 'link') {
        try { at = realpathSync.native(next); continue; } catch { /* dangling: as spelled */ }
      }
    }
    at = next;
  }
  return at;
}

/**
 * Does a reviewer's Bash command write inside the project (1.16.0, spec T6.3, the operator's ruling on backlog line
 * 163)? The project is the nearest directory holding `.omelette/` (projectRoot) and, from a linked worktree, that
 * worktree and its main checkout as well (reviewerProjects), each by its path as given and by its
 * realpath; a write's path is read as text and as it lies on disk (onDisk): a case alias of the project's path, or a
 * link above the write, reaches inside. A write outside it, one under /dev/, and the report itself (reviewerMayWrite)
 * are the reviewer's; anything else inside is fenced, as a Write there is — an `mv`'s source too (kind `away`) when
 * something is there: it leaves the project. Each of bashWrites' entries is read where the shell may put it, as
 * bashTruncates reads it:
 *   - after a `cd`, from every directory the shell may be in (`dirs`); after one the guard cannot follow (`dirs`
 *     null), a relative write may land anywhere, the project included, and is fenced;
 *   - a glob by its text and by what it expands to there (expandGlob): `> <parent>/pro?/src/a.js` reaches in from
 *     outside. An expansion inside the project is fenced, the report included: the report is written by its name;
 *   - a recursive write or a `find` that deletes also when the project lies under it: `find .. -delete`,
 *     `rm -rf <parent>` (run, bash 3.2 and zsh 5.9: both remove the project's files; rm refuses `..` itself);
 *   - the report is judged as the word spells it, never folded: the kernel follows a link before a `..` (run, both
 *     shells: with `back` -> src, `> .omelette/reports/back/../x-review.md` writes x-review.md at the project's
 *     root, not in reports/), so a `..` is fenced inside the project and passes outside it — outside as the kernel
 *     reads it (kernelPath, 1.16.0): `> <outside>/lnk/../b.js` with `lnk` -> `<proj>/src` lands in the project.
 * Expansions spend the event's read budget: TooMuchToRead (spendRead) is thrown for the caller to refuse.
 */
function reviewerBashWrite(cwd, found) {
  // Each project's path as given, and its realpath; one that is gone has the first alone.
  const roots = [...new Set(reviewerProjects(cwd).fenced.flatMap((root) => [root, realOrNull(root) ?? root]))];
  const under = (dir, abs) => {
    const rel = relative(dir, abs);
    return rel === '' || (!isAbsolute(rel) && rel.split(sep)[0] !== '..');
  };
  for (const w of found) {
    if (w.curatedOnly) continue; // a git write the curated rule alone reads (gitWrites, 1.17.0)
    const bases = w.name === undefined ? [cwd] : w.dirs;
    if (bases === null) return true;
    const deep = w.recursive || w.find !== undefined;
    const inside = (abs) => roots.some((r) => under(r, abs) || (deep && under(abs, r)));
    const lands = (abs) => !writesNoFile(abs) && (inside(abs) || inside(onDisk(abs)));
    // An mv's source leaves the project only when something is there to move; what a glob expands to always is.
    const leaves = (abs) => w.kind !== 'away' || lstatExists(abs);
    for (const base of bases) {
      const spelled = isAbsolute(w.rel) ? w.rel : `${base}/${w.rel}`;
      const abs = resolve(base, w.rel);
      if (lands(abs) && leaves(abs) && !reviewerMayWrite(cwd, spelled)) return true;
      // A `..` after a link is where the kernel puts it (kernelPath): `<outside>/lnk/../b.js`, lnk -> <proj>/src.
      if (spelled.split(sep).includes('..')) {
        const followed = kernelPath(spelled);
        if (followed !== abs && lands(followed) && leaves(followed) && !reviewerMayWrite(cwd, spelled)) return true;
      }
      if (w.glob && expandGlob(base, globText(w), FENCE_HIT_COST).some(({ path }) => lands(path))) return true;
    }
  }
  return false;
}

/**
 * Exit 2 = "do not run this", with the reason on stderr for the agent to read.
 * The curated rules first, for every agent and the main thread; then the
 * reviewer's write fence — its Write, Edit and NotebookEdit paths, and since
 * 1.16.0 its Bash writes; then the git rule, for the guarded roles' Bash calls;
 * then a curated refusal held for a guarded role (curatedRefusal, 1.17.0).
 */
async function preToolUse(event) {
  const input = event.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {};
  const cwd = resolve(eventCwd(event));
  let reason = await curatedRefusal(event, input, cwd);
  let held = null;
  if (isObject(reason)) { held = reason.held; reason = null; }
  const agent = str(event.agent_type);
  if (!reason && agent === 'omelette-reviewer' && FENCED_TOOLS.has(event.tool_name)) {
    const path = str(event.tool_name === 'NotebookEdit' ? input.notebook_path : input.file_path);
    if (reviewerMayWrite(cwd, path)) return;
    reason = FENCE_REFUSAL;
  }
  if (!reason && agent === 'omelette-reviewer' && event.tool_name === 'Bash') {
    try {
      if (reviewerBashWrite(cwd, bashWrites(str(input.command), cwd))) reason = FENCE_REFUSAL;
    } catch (e) {
      // Both refuse: a command not read whole is not let through. curatedRefusal answers a TooDeep first; kept so a
      // change there cannot open this.
      if (e instanceof TooMuchToRead) reason = tooMuch(e, agent);
      else if (e instanceof TooDeep) reason = TOO_DEEP(agent);
      else throw e;
    }
  }
  if (!reason) {
    if (!GUARDED_AGENTS.has(agent) || event.tool_name !== 'Bash') return;
    reason = REFUSAL(agent);
    try {
      const later = { verdict: false, others: OTHER_READINGS_BUDGET, what: '' };
      const verdict = forbidden(str(input.command), 0, NOT_FED, later);
      if (!verdict && held === null) return;
      // A verdict REFUSALS does not name refuses all the same, with the history sentence: the guard fails closed.
      reason = verdict ? (REFUSALS.get(verdict) ?? REFUSAL)(agent, later.what) : held;
    } catch (e) {
      if (!(e instanceof TooDeep)) throw e;
      reason = e instanceof TooWide ? TOO_WIDE(agent) : TOO_DEEP(agent);
    }
  }
  // exitCode, not exit(): the process leaves on its own once stderr is flushed.
  // Set first, so a stderr that cannot be written to still refuses the call.
  process.exitCode = 2;
  say(process.stderr, `${reason}\n`);
}

/**
 * This project's ledger directory, or null when neither event may touch it.
 * `<cwd>/.omelette` is lstatted (never stat): a SYMLINK there sends every
 * append and every read out of the project, and the per-ledger lstat below
 * cannot see it — the files inside the link are perfectly regular. Anything
 * else that is not a directory is refused the same way, in silence.
 *
 * A directory that is simply ABSENT is neither: that is a project with no
 * ledger yet, which is normal and says nothing about what may be done.
 *
 * @returns {object|null} `dir` and `exists`, or null when the path is not ours
 *   to touch. Written flat rather than as an inline type, because a doubled
 *   brace is the renderer's placeholder syntax and never survives rendering.
 */
function ledgerDir(event) {
  const dir = join(eventCwd(event), '.omelette');
  let st = null;
  try { st = lstatSync(dir); } catch (e) { return e && e.code === 'ENOENT' ? { dir, exists: false } : null; }
  return st.isDirectory() && !st.isSymbolicLink() ? { dir, exists: true } : null;
}

/** This project's ledgers, sorted — the same set PreCompact stamps and SessionStart prints. */
function ledgerNames(dir) {
  try { return readdirSync(dir).filter((f) => /^ledger-.*\.md$/.test(f)).sort(); } catch { return []; }
}

/** The first line of an error message, for a stderr line that stays one line. */
const firstLine = (s) => String(s || '').split(HANDOFF_LINE_BREAK, 1)[0];

let ledgerModule; // undefined until the first load; the module, or null, after it

/**
 * The sweep's module, imported from PACKAGE_ROOT — or null, said ONCE on
 * stderr: a guard whose package has moved still stamps, prints and refuses,
 * and the line says what was `skipped` and what brings it back.
 */
async function loadLedgerModule(skipped = 'ledger sweep skipped') {
  if (ledgerModule !== undefined) return ledgerModule;
  // Under a wall clock: a module whose own top-level await never settles would
  // otherwise leave this guard's await unsettled too, and Node exits 13 with the
  // print lost. The timer is cleared the moment the import settles; it holds
  // the process open only in that broken case, and for 2 s at most.
  let timer;
  const clock = new Promise((resolve) => { timer = setTimeout(() => resolve(null), IMPORT_CLOCK_MS); });
  try {
    ledgerModule = await Promise.race([import(pathToFileURL(LEDGER_MODULE).href), clock]);
    if (ledgerModule === null) say(process.stderr, `omelette-guard: ${LEDGER_MODULE} did not load within ${IMPORT_CLOCK_MS / 1000} s — ${skipped}\n`);
  } catch {
    ledgerModule = null;
    say(process.stderr, `omelette-guard: cannot load ${LEDGER_MODULE} — ${skipped}; run omelette-fleet rules --hooks\n`);
  } finally {
    clearTimeout(timer);
  }
  return ledgerModule;
}

/**
 * A module of the package for a SessionStart or PreCompact line, imported under IMPORT_CLOCK_MS — or null when it
 * throws or does not settle in time. Silent: a note is not worth a stderr line.
 */
async function importQuietly(path) {
  let timer;
  const clock = new Promise((resolve) => { timer = setTimeout(() => resolve(null), IMPORT_CLOCK_MS); });
  try {
    return await Promise.race([import(pathToFileURL(path).href), clock]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let stragglersModule; // undefined until the first load; the module, or null, after it

/**
 * THE STRAGGLERS LINE (1.14.7): `stragglers: N — <pid> <age> <what>; …` when core/stragglers.mjs's scan finds a unit
 * server of this package with no parent or a node process under a fleet scratch older than 10 minutes; '' when it
 * finds none, when ps fails or runs past STRAGGLERS_PS_MS, and when the module is missing or older (no such function).
 * Silent on every failure — a note is not worth a stderr line — and it kills nothing.
 */
async function stragglersLine() {
  if (stragglersModule === undefined) stragglersModule = await importQuietly(STRAGGLERS_MODULE);
  const mod = stragglersModule;
  if (!mod || typeof mod.scanStragglers !== 'function' || typeof mod.stragglerLine !== 'function') return '';
  try {
    const line = mod.stragglerLine(mod.scanStragglers({ root: String(PACKAGE_ROOT), timeoutMs: STRAGGLERS_PS_MS }));
    return typeof line === 'string' ? clean(line) : '';
  } catch {
    return '';
  }
}

let rulesModule; // undefined until the first load; the module, or null, after it

/**
 * THE UNITS-OFF LINES (1.15.0; every file since 1.15.1): one sentence, on its own line, for each rules file of ours in
 * a session's context — the project's, then the global one — that was rendered with other units switched off than the
 * fleet config switches off; '' when they agree, when there is no rules file of ours, when the config cannot be read
 * or is larger than LEDGER_READ_MAX, and when the module is missing or has neither function. core/rules.mjs answers:
 * it writes the marker this compares, and it resolves `enabled` as the unit servers do. It reads each rules file's
 * first 8 KiB and the config, and spawns nothing. `unitsOffDrifts` answers when the module exports it; a module from
 * before it has only `unitsOffDrift`, the first file's answer, and gets that one line as before. The command ends in
 * `--global` when an answer's `scope` says the global file; an answer without one (an older module) gets the plain
 * command, as before.
 */
async function unitsOffLine(event) {
  if (rulesModule === undefined) rulesModule = await importQuietly(RULES_MODULE);
  const mod = rulesModule;
  if (!mod) return '';
  try {
    const at = { cwd: eventCwd(event), configMaxBytes: LEDGER_READ_MAX };
    const drifts = typeof mod.unitsOffDrifts === 'function' ? mod.unitsOffDrifts(at)
      : typeof mod.unitsOffDrift === 'function' ? [mod.unitsOffDrift(at)] : [];
    if (!Array.isArray(drifts)) return '';
    const set = (units) => (units.length ? units.join(', ') : 'none');
    return drifts
      .filter((drift) => isObject(drift) && Array.isArray(drift.rendered) && Array.isArray(drift.config))
      .map((drift) => {
        const command = drift.scope === 'global' ? 'omelette-fleet rules --global' : 'omelette-fleet rules';
        return clean(`omelette-fleet: the rules file was rendered with ${set(drift.rendered)} switched off, the fleet config says ${set(drift.config)} — run ${command}`);
      })
      .join('\n');
  } catch {
    return '';
  }
}

/**
 * One sweep of the project at `cwd`: its result, with the line that says why
 * nothing was swept on stderr when there is one — or null, and one stderr
 * line, when the sweep threw. Either way the caller goes on.
 */
function runSweep(mod, cwd) {
  try {
    const r = mod.sweepLedgers(cwd);
    if (!isObject(r)) return null;
    if (r.error) say(process.stderr, `omelette-guard: ${r.error}\n`);
    return r;
  } catch (e) {
    say(process.stderr, `omelette-guard: ledger sweep failed — ${firstLine(e && e.message)}\n`);
    return null;
  }
}

/** The ledgers of a sweep no block goes to: the closed ones left in the root (a collision, a file it could not move), and the foreign ones, which git tracks. */
function unstampedNames(swept) {
  const ledgers = swept && Array.isArray(swept.ledgers) ? swept.ledgers : [];
  return new Set(ledgers.filter((l) => isObject(l) && (l.state === 'closed' || l.state === 'foreign')).map((l) => l.name));
}

/**
 * ONE BLOCK, APPENDED TO EVERY LEDGER of a project that is ours to write —
 * PreCompact's re-read stamp, and the one place that says what may be written
 * to a ledger at all.
 *
 * A ledger we cannot write is not a reason to fail somebody's compaction — and
 * one that is not a REGULAR file is not a ledger at all: lstat (never stat) so
 * a symlink is seen as a symlink and skipped instead of followed out of
 * .omelette, and a FIFO named like a ledger is skipped instead of blocking the
 * append until somebody opens the other end.
 *
 * Then O_NOFOLLOW on the open itself, because the lstat and the append are two
 * syscalls: a link planted between them is what the flag answers. A file with a
 * second hard link is skipped as well: its other name may lie anywhere.
 *
 * A name in `skip` is passed over: a ledger the sweep found closed is not one
 * anybody has to re-read.
 */
function appendToLedgers(found, text, skip = new Set()) {
  for (const name of (found.exists ? ledgerNames(found.dir) : [])) {
    if (skip.has(name)) continue;
    const path = join(found.dir, name);
    let fd = null;
    try {
      if (!lstatSync(path).isFile()) continue;
      fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | NOFOLLOW | NONBLOCK);
      const st = fstatSync(fd);
      if (!st.isFile() || st.nlink > 1) continue;
      writeSync(fd, text);
    } catch { /* ignore */ } finally {
      if (fd !== null) { try { closeSync(fd); } catch { /* already gone */ } }
    }
  }
}

/**
 * WHICH COMPACTION THIS WAS, in the two words Claude Code documents for it.
 * The value lands inside a heading line of a Markdown file, so anything else —
 * a word this guard has never heard of, and above all a string carrying a
 * newline and a `## Handoff` behind it — is `unknown` rather than written out:
 * a field of somebody else's event must not be able to forge a heading in the
 * ledger the SessionStart print reads.
 */
const TRIGGERS = new Set(['manual', 'auto']);
const triggerOf = (event) => (TRIGGERS.has(event.trigger) ? event.trigger : 'unknown');

/**
 * WHERE THE REPOSITORY STOOD (1.8.0): branch and short HEAD, so the stamp
 * records facts and not only a time. No count of dirty files: a git that reads
 * the work tree runs the clean filters the repository names. Git runs in its
 * own environment — PATH reduced to its absolute entries (git runs with cwd =
 * the project, where a relative `bin` would be the project's own files), no
 * optional locks, no prompt — under a 2 s wall clock each. Every value is held
 * to the trigger's rule before it reaches the heading; anything else, and any
 * failure, is `unknown`.
 */
const FACT = /^[\w./-]{1,64}$/;
const GIT_TIMEOUT_MS = 2000;

function gitEnv() {
  const env = { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
  for (const key of ['HOME', 'LANG', 'LC_ALL']) if (process.env[key] !== undefined) env[key] = process.env[key];
  const path = String(process.env.PATH || '').split(PATH_DELIMITER).filter((p) => p && isAbsolute(p));
  if (path.length) env.PATH = path.join(PATH_DELIMITER);
  return env;
}

/**
 * What every git this guard runs in a project carries (1.16.0): the repository's own config may name a program for a
 * read to run. The list points `core.hooksPath` at /dev/null, sets `core.fsmonitor` false, blanks
 * `filter.lfs.smudge` and `filter.lfs.process` and sets `filter.lfs.required` false. It blanks no clean filter: any
 * `filter.<name>.clean`, `filter.lfs.clean` included, given a path by the repository's `.gitattributes`, would still
 * run in a git that reads the work tree, so none here does: `rev-parse` alone. The entries of core/clone.mjs's
 * CLONE_CONFIG that apply to a read, repeated: this template imports nothing from the package on its synchronous paths. Its twin: CLONE_CONFIG; and the mod's
 * mods/omelette-fleet/hooks/handoff.mjs GIT_READ_CONFIG.
 */
const GIT_READ_CONFIG = [
  '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
  '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.required=false',
];

function repoFacts(cwd) {
  const git = (args) => {
    try {
      return execFileSync('git', [...GIT_READ_CONFIG, ...args], { cwd, env: gitEnv(), timeout: GIT_TIMEOUT_MS, killSignal: 'SIGKILL', encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return null;
    }
  };
  const fact = (out) => (out !== null && FACT.test(out.trim()) ? out.trim() : 'unknown');
  return {
    branch: fact(git(['rev-parse', '--abbrev-ref', 'HEAD'])),
    head: fact(git(['rev-parse', '--short', 'HEAD'])),
  };
}

/**
 * Sweep, then mark every ledger left open or untracked, then say so on stdout —
 * unless `handoff.enabled` is false — and only then the stragglers line, on
 * stderr, on every path out (orphans-2 T3: the ledgers are stamped before the
 * scan is paid). The sweep comes FIRST: a ledger it archives is not stamped,
 * and one it found closed but could not move is skipped. Without the module
 * every ledger in the root is stamped, as before 1.7.3.
 */
async function preCompact(event) {
  try {
    await stampLedgers(event);
  } finally {
    // The stragglers line, whatever the handoff switch and the ledgers say: it is about processes, not ledgers.
    const strays = await stragglersLine();
    if (strays) say(process.stderr, `${strays}\n`);
  }
}

/** Whether the event is a sub-agent's: Claude Code sends `agent_id` inside one and nowhere else. */
const isSubagent = (event) => str(event.agent_id) !== '';

/** preCompact's ledger half: sweep, stamp, announce. */
async function stampLedgers(event) {
  if (!AUTO_HANDOFF.enabled || isSubagent(event)) return;
  const found = ledgerDir(event);
  if (!found) return; // a `.omelette` that is not ours to write: no marker, and nothing to announce
  // No ledger — no `.omelette`, or one without a `ledger-*.md` — means nothing
  // to sweep or stamp, so nothing is announced: the ledger is the opt-in.
  if (!found.exists || !ledgerNames(found.dir).length) return;
  const mod = await loadLedgerModule();
  const swept = mod ? runSweep(mod, eventCwd(event)) : null;
  const skip = unstampedNames(swept);
  const { branch, head } = repoFacts(eventCwd(event));
  appendToLedgers(found, `\n## Compaction ${new Date().toISOString()} (trigger: ${triggerOf(event)}) — branch ${branch} · HEAD ${head} — re-read this ledger before continuing\n`, skip);
  if (!ledgerNames(found.dir).some((n) => !skip.has(n))) return;
  const fresh = freshHandoff(mod, found.dir, swept);
  say(process.stdout, fresh ? `handoff written ${fresh.time} in ${cleanInvisible(fresh.name)} — do not report it missing\n` : `${HANDOFF}\n`);
}

/** How far a heading's time may lie from now for the handoff to count as just written: 30 minutes; ahead of now (a clock skew), the same bound. The mod's FRESH_MS. */
const HANDOFF_FRESH_MS = 30 * 60 * 1000;

/**
 * THE HANDOFF JUST WRITTEN: of the open ledgers' last handoffs whose heading
 * holds a time within HANDOFF_FRESH_MS of now (local, or UTC with a `Z`), the
 * latest, as `name` and `time` — null when there is none, a heading with a date
 * alone included, and when the module that reads a heading did not load.
 * PreCompact's stdout reaches whoever writes the summary, who has reported a
 * handoff missing that was in the ledger.
 */
function freshHandoff(mod, dir, swept) {
  const states = ledgerStates(swept);
  let best = null;
  for (const name of ledgerNames(dir)) {
    if (!isOpenState(states.get(name))) continue;
    const read = readTail(join(dir, name), LEDGER_READ_MAX);
    const stamp = read && headingStamp(mod, headingOf(lastHandoffBlock(read.text, { maxLines: 1 })));
    if (!stamp || stamp.time === null || Math.abs(Date.now() - stamp.at) > HANDOFF_FRESH_MS) continue;
    if (!best || stamp.at > best.at) best = { name, time: stamp.time, at: stamp.at };
  }
  return best;
}

/** A level-2 heading, and the one that opens a handoff block. `### Handoff` is neither. */
const HEADING = /^##\s/;

/**
 * THE HANDOFF HEADING, as the SessionStart print reads it.
 *
 * `[ \t]` and not `\s`, because a `\s` spans the newline and `##\nHandoff` is
 * two lines, neither of them a handoff heading. The word stands alone or before
 * `(`, `:`, `-` or `—`: `## Handoffs, and why we write them` and `## Handoff
 * gate notes` are headings ABOUT handoffs. It is tested a LINE at a time, and a
 * line inside a fenced block is skipped (lastHandoffBlock): a heading quoted in
 * a fence is an example. A copy of core/ledger.mjs's HANDOFF_HEADING, as the
 * mod's handoff.mjs holds one: the three change together.
 */
const HANDOFF_HEADING_SOURCE = '^##[ \\t]+handoff[ \\t]*(?:$|[(:—-])';
const HANDOFF_HEADING = new RegExp(HANDOFF_HEADING_SOURCE, 'i');

/** A fenced block's delimiter, indented up to 3 spaces, as Markdown spells one. */
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

/**
 * Which of `lines` belong to a fenced block, its two delimiters included. A
 * fence is closed by the same character at least as long; one nothing closes
 * hides nothing, itself read as text. A copy of core/ledger.mjs's fencedLines
 * (this file imports nothing for its print): the two change together.
 */
function fencedLines(lines) {
  const fenced = new Array(lines.length).fill(false);
  const marks = lines.map((line) => FENCE.exec(line));
  // A line with anything but blanks behind its run opens a fence (```bash) and closes none.
  const closes = (i, mark, length) => marks[i]?.[1][0] === mark && marks[i][1].length >= length && !lines[i].slice(marks[i][0].length).trim();
  // The longest run that closes, of each character, from a line on: an opener nothing below can close is passed without a look at every line.
  const longest = { '`': [], '~': [] };
  for (const [mark, runs] of Object.entries(longest)) {
    runs[lines.length] = 0;
    for (let i = lines.length - 1; i >= 0; i--) runs[i] = Math.max(runs[i + 1], closes(i, mark, 1) ? marks[i][1].length : 0);
  }
  for (let i = 0; i < lines.length; i++) {
    if (!marks[i]) continue;
    const [opening, run] = marks[i];
    // A backtick after a run of them makes the line an inline span.
    if (run[0] === '`' && lines[i].includes('`', opening.length)) continue;
    if (longest[run[0]][i + 1] < run.length) continue;
    let end = i + 1;
    while (!closes(end, run[0], run.length)) end++;
    fenced.fill(true, i, end + 1);
    i = end;
  }
  return fenced;
}

/**
 * Where a ledger line ends, for lastHandoffBlock: `\r\n`, `\n`, `\r`, U+2028
 * and U+2029 — the breaks a JavaScript `m` regex ends a line at.
 */
const HANDOFF_LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/;
const TRUNCATED = '[… truncated]';

/**
 * THE LAST HANDOFF BLOCK of one ledger: from the last `## Handoff` heading to
 * the next `## ` heading or the end of the file. The LAST one, because a ledger
 * accumulates them and only the newest describes where the work stands.
 *
 * Headings inside a FENCED block are text, not headings — a ledger quoting its
 * own vocabulary (this repository's does) would otherwise have its block cut in
 * half by an example (fencedLines).
 *
 * Capped twice, because what this returns is pasted into a fresh model context
 * and a ledger is somebody's free-form file: `maxLines` lines and `maxBytes`
 * bytes, whichever runs out first, with a `[… truncated]` line saying the rest
 * was dropped. The caps are HARD — a single line longer than `maxBytes` leaves
 * the block as that one marker, which is the honest answer for a paste that is
 * not a handoff.
 *
 * @returns {string} the block without its trailing blank lines, or '' when the
 *   ledger has no handoff block at all.
 */
function lastHandoffBlock(text, { maxLines = 40, maxBytes = 4096 } = {}) {
  const lines = String(text || '').split(HANDOFF_LINE_BREAK);
  const fenced = fencedLines(lines);
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (fenced[i] || !HEADING.test(lines[i])) continue;
    // A later handoff heading replaces the one found so far, and reopens the
    // search for the heading that ends it.
    if (HANDOFF_HEADING.test(lines[i])) { start = i; end = lines.length; continue; }
    if (start >= 0 && end === lines.length) end = i;
  }
  if (start < 0) return '';

  const block = lines.slice(start, end);
  while (block.length && !block[block.length - 1].trim()) block.pop();
  const kept = [];
  let bytes = 0;
  for (const line of block) {
    const size = Buffer.byteLength(line, 'utf8') + 1;
    if (kept.length >= maxLines || bytes + size > maxBytes) { kept.push(TRUNCATED); break; }
    kept.push(line);
    bytes += size;
  }
  return kept.join('\n');
}

/** One ledger is read at most this far; the whole print is bounded on top of that. */
const LEDGER_READ_MAX = 1024 * 1024; // 1 MiB
/**
 * The whole print, the marker, every heading, note and blank line of ours included. The client keeps 10,000 characters
 * of a hook's context and shows a longer one as a 2 KB preview (seen 2026-12-22, a print of 11.1 KB).
 */
const HANDOFF_TOTAL_MAX = 9500;
/**
 * Said above a block that came out of a tail read, so nobody reads it as the
 * whole file — and so nobody trusts its structure either: the read starts
 * mid-file, so an opening ``` above the offset is not seen, and the fence
 * tracking below can take real headings for quoted ones or quoted ones for real.
 */
const TAIL_NOTE = '[… ledger larger than 1 MiB — read from its tail; a fenced block cut by the read may hide or fake a heading]';

/** The two sources that lost a context, and the only two the print runs on. */
const PRINT_SOURCES = new Set(['compact', 'clear']);
/**
 * The print's first line (1.8.0): the mod looks for an entry it leads in
 * SessionStart's context, and adds its own copy of the print only when there
 * is none. The mod's handoff.mjs holds the same literal, and a test compares
 * the two.
 */
const HANDOFF_MARKER = '--- omelette-fleet · read before continuing ---';
/** The register prints whole up to this, and its last this-many bytes past it. */
const REGISTER_PRINT_MAX = 6 * 1024;
/** The backlog is read this far from its head; its first table prints up to BACKLOG_PRINT_MAX. */
const BACKLOG_READ_MAX = 64 * 1024;
const BACKLOG_PRINT_MAX = 2 * 1024;
const REGISTER_TAIL_NOTE = '[… register larger than 6 KB — its last 6 KB]';
/** …and when the newest handoff and the backlog left less than 6 KB for it. */
const REGISTER_CUT_NOTE = (max) => `[… register cut to its last ${max} bytes — the newest handoff came first]`;
/** Why the register is not printed when the module that knows where it is did not load. */
const MODULE_MISSING = 'the guard could not load core/ledger.mjs — run omelette-fleet rules --hooks';

/**
 * The last `max` bytes of a regular file, opening on a whole line — or null
 * when the path is not a regular file or cannot be read. `tailed` says the
 * file was longer than `max`, so what came back is its end and not all of it.
 *
 * lstat (never stat) so a symlink is seen and refused rather than followed,
 * O_NOFOLLOW on the open against the race between those two syscalls, and
 * O_NONBLOCK so a FIFO planted under the name cannot hold the open.
 */
function readTail(path, max) {
  try {
    if (!lstatSync(path).isFile()) return null;
    const fd = openSync(path, constants.O_RDONLY | NOFOLLOW | NONBLOCK);
    try {
      // fstat, on the descriptor actually opened: it is the size the read is
      // about to use, and it settles what lstat only said a moment ago.
      const st = fstatSync(fd);
      if (!st.isFile()) return null;
      const offset = Math.max(0, st.size - max);
      // THE READ STARTS ONE BYTE EARLY: `^` is a line start only where a
      // line ended, and a tail that opens in the middle of a line would make
      // `## Handoff` out of the rest of one — an escaped `\## Handoff`, as the
      // compaction summaries of 0.3.7–1.4.0 left them in a ledger, is exactly
      // that shape. A newline in that byte means the tail opens a line of its
      // own; anything else means the first line is the tail of an older one
      // and goes, the newline itself kept so the next line still starts one.
      const from = offset > 0 ? offset - 1 : 0;
      const length = st.size - from;
      if (!length) return { text: '', tailed: false };
      const buf = Buffer.alloc(length);
      let text = buf.subarray(0, readSync(fd, buf, 0, length, from)).toString('utf8');
      if (offset > 0 && text[0] !== '\n') {
        const nl = text.indexOf('\n');
        text = nl < 0 ? '' : text.slice(nl);
      }
      return { text, tailed: offset > 0 };
    } finally { closeSync(fd); }
  } catch { return null; } // a file we may not read is not a reason to fail a session start
}

/** The first `max` bytes of a regular file as UTF-8, under readTail's checks — or null. */
function readHead(path, max) {
  try {
    if (!lstatSync(path).isFile()) return null;
    const fd = openSync(path, constants.O_RDONLY | NOFOLLOW | NONBLOCK);
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) return null;
      const length = Math.min(max, st.size);
      if (!length) return '';
      const buf = Buffer.alloc(length);
      return buf.subarray(0, readSync(fd, buf, 0, length, 0)).toString('utf8');
    } finally { closeSync(fd); }
  } catch { return null; }
}

/**
 * THE FIRST TABLE of a Markdown text: from the first line that opens with `|`
 * to the line before the next blank one, or the end. Kept by whole lines while
 * they fit BACKLOG_PRINT_MAX, with a `[… truncated]` line where the next one
 * does not. '' when there is no table.
 */
function firstTable(text) {
  const lines = String(text || '').split(HANDOFF_LINE_BREAK);
  const start = lines.findIndex((l) => /^\|/.test(l));
  if (start < 0) return '';
  const kept = [];
  let bytes = 0;
  for (let i = start; i < lines.length && !/^\s*$/.test(lines[i]); i++) {
    const size = Buffer.byteLength(lines[i], 'utf8') + 1;
    if (bytes + size > BACKLOG_PRINT_MAX) { kept.push(TRUNCATED); break; }
    kept.push(lines[i]);
    bytes += size;
  }
  return kept.join('\n');
}

/** A sweep's ledgers as name → state; empty without a sweep. */
function ledgerStates(swept) {
  return new Map((swept && Array.isArray(swept.ledgers) ? swept.ledgers : []).filter(isObject).map((l) => [l.name, l.state]));
}

/** Whether a ledger in `state` is a plan's in flight: open, standing or unknown, and one no sweep gave a state. */
const isOpenState = (state) => state !== 'closed' && state !== 'untracked' && state !== 'foreign';

/** The first line of a block: its heading. */
const headingOf = (block) => block.split('\n', 1)[0];

/**
 * A handoff heading's stamp through core/ledger.mjs — `time` as written (null for a date alone) and the instant `at`,
 * 00:00 standing in for a missing time — or null with no date in it, no module, or an older one without the two readers.
 */
function headingStamp(mod, heading) {
  if (!mod || typeof mod.handoffStamp !== 'function' || typeof mod.stampKey !== 'function') return null;
  const stamp = mod.handoffStamp(heading);
  return stamp ? { time: stamp.time, at: mod.stampKey(stamp, '00:00') } : null;
}

/**
 * WHERE THE WORK STANDS: one section per ledger in the root that has a handoff
 * block. With a sweep result, a ledger it found closed (held in place by a
 * collision) is left out, and the order is the open, standing and unknown ones
 * — and any the sweep did not list — by name, then the untracked ones by name:
 * the ledger of the plan in flight before the notes nobody tied to a branch.
 * Without one, every ledger by name, as before 1.7.3.
 *
 * Each as `{ section, open, mtime, heading }`: `open` by isOpenState (without a
 * sweep every ledger may be), and `mtime` its lstat's, for the newest open one
 * the print reserves first (newestOpen). `heading` is the block's first line,
 * the one newerHandoffLine compares. `bare` are the names of the ledgers a
 * sweep found open that have no handoff block (one read from its tail may have it further up, and is not named).
 */
function ledgerSections(dir, names, swept) {
  const states = ledgerStates(swept);
  const order = swept
    ? [
      ...names.filter((n) => states.get(n) !== 'closed' && states.get(n) !== 'untracked'),
      ...names.filter((n) => states.get(n) === 'untracked'),
    ]
    : names;
  const sections = [];
  const bare = [];
  for (const name of order) {
    const read = readTail(join(dir, name), LEDGER_READ_MAX);
    if (!read) continue;
    const block = lastHandoffBlock(read.text);
    if (!block) {
      if (!read.tailed && states.has(name) && isOpenState(states.get(name))) bare.push(name);
      continue;
    }
    let mtime = -Infinity;
    try { mtime = lstatSync(join(dir, name)).mtimeMs; } catch { /* read a moment ago; gone now is simply oldest */ }
    sections.push({
      section: `--- ${clean(name)} · last handoff ---\n${read.tailed ? `${TAIL_NOTE}\n` : ''}${block}\n`,
      open: isOpenState(states.get(name)),
      mtime,
      heading: headingOf(block),
    });
  }
  return { sections, bare };
}

/**
 * The index of the newest open one of ledgerSections' `sections`, or -1: the latest handoff heading (headingStamp), a
 * dated one before any undated. mtime decides only where no heading does, between undated ones (every one of them when
 * the module did not load) and between two of the same instant: a stamp, a checkout and an append move it.
 */
function newestOpen(sections, mod) {
  let best = -1;
  let bestAt = -Infinity;
  for (const [k, { open, mtime, heading }] of sections.entries()) {
    if (!open) continue;
    const at = headingStamp(mod, heading)?.at ?? -Infinity;
    if (best < 0 || at > bestAt || (at === bestAt && mtime > sections[best].mtime)) { best = k; bestAt = at; }
  }
  return best;
}

/** What the names of a namesLine may take, in bytes. */
const NAMES_SHOWN_MAX = 400;

/** One line, `<lead>: <name>, <name>, … <n> more`: the names escaped, those that fit NAMES_SHOWN_MAX, the others counted; '' for none. */
function namesLine(lead, names) {
  if (!names.length) return '';
  const fitting = [];
  let used = 0;
  for (const name of names.map(cleanInvisible)) {
    const size = Buffer.byteLength(name, 'utf8') + 2;
    if (used + size > NAMES_SHOWN_MAX) continue;
    fitting.push(name);
    used += size;
  }
  const rest = names.length - fitting.length;
  return `${lead}: ${[...fitting, ...(rest ? [`… ${rest} more`] : [])].join(', ')}\n`;
}

/**
 * WHOSE A FILE IS: what git tracks under `.omelette/` is the repository's text, not the session's, and a clone brings
 * it. `tracked` is the sweep's own answer, or one `git ls-files` when no ledger called for a sweep, as core/ledger.mjs
 * takes it; `has` asks it about a name in `.omelette/`. No module, an older one, or a git that gave no answer: nothing
 * is known to be tracked, and the print is what it was.
 */
function trackedFiles(mod, cwd, swept) {
  if (!mod || typeof mod.trackedNames !== 'function' || typeof mod.isTracked !== 'function') return { tracked: null, has: () => false };
  const tracked = (swept && swept.tracked) || mod.trackedNames(cwd);
  return { tracked, has: (name) => mod.isTracked(tracked, `.omelette/${name}`) };
}

/**
 * WHAT WAS DECIDED: the decisions register, under a heading naming the file it
 * is (`register:` redirect included). Whole up to REGISTER_PRINT_MAX, past it
 * the tail under REGISTER_TAIL_NOTE — the newest rulings are at the end. A
 * register the module refused, or a module that never loaded, is one heading
 * saying why; an absent or empty register is no section.
 *
 * `room` is what the section may take, heading and notes included: where 6 KB
 * of tail does not fit it (the newest handoff and the backlog came first), the
 * tail is cut to what does, under REGISTER_CUT_NOTE. The one-heading answers are
 * bounded too: a refused `register:` line's value is shown cut to
 * REGISTER_VALUE_SHOWN characters (registerError), and a heading that does not
 * fit `room` is no section.
 */
function registerSection(register, room = Infinity) {
  const notPrinted = (why) => {
    const section = `--- decisions register not printed: ${why} ---\n`;
    return Buffer.byteLength(section, 'utf8') <= Math.min(room, REGISTER_PRINT_MAX) ? section : '';
  };
  if (register === null) return notPrinted(MODULE_MISSING);
  if (register.error) return notPrinted(registerError(String(register.error)));
  const heading = `--- ${clean(register.rel)} · decisions register ---\n`;
  // The section is at most the heading, a note and its newline, `max` bytes of lines and the last newline.
  const over = (note, max) => Buffer.byteLength(heading + note, 'utf8') + 1 + max + 1 > room;
  let max = REGISTER_PRINT_MAX;
  let note = REGISTER_TAIL_NOTE;
  if (over(note, max)) {
    note = REGISTER_CUT_NOTE(Math.max(0, Math.floor(room)));
    max = Math.max(0, Math.floor(room) - Buffer.byteLength(heading + note, 'utf8') - 2);
    note = REGISTER_CUT_NOTE(max); // as many digits or fewer: still fits
  }
  const read = readTail(register.path, max);
  if (!read || !read.text.trim()) return '';
  const lines = read.text.split(HANDOFF_LINE_BREAK);
  // A tail opens on the newline the one-byte-early read kept: not a line of the register.
  if (read.tailed && lines[0] === '') lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  // Bytes that are no UTF-8 are three each once decoded: what is shown is counted again, from its end.
  let first = lines.length;
  for (let used = 0; first > 0 && (used += Buffer.byteLength(lines[first - 1], 'utf8') + 1) <= max + 1;) first--;
  if (first === lines.length) return '';
  return `${heading}${read.tailed || first > 0 ? `${note}\n` : ''}${lines.slice(first).join('\n')}\n`;
}

/**
 * A register error as the print shows it: core/ledger.mjs echoes the refused
 * value (`register: <value> refused (<reason>)`), and a value of 3 000 control
 * bytes made an 18 KB heading. The value is cut to REGISTER_VALUE_SHOWN
 * characters with `…`, the reason kept; an error of any other shape is cut the
 * same way whole. Control characters are escaped (clean).
 */
const REGISTER_VALUE_SHOWN = 200;
function registerError(error) {
  const cut = (text) => {
    const chars = [...text.slice(0, 4 * REGISTER_VALUE_SHOWN)];
    return chars.length > REGISTER_VALUE_SHOWN ? `${chars.slice(0, REGISTER_VALUE_SHOWN).join('')}…` : text;
  };
  const refused = / refused \([^()]*\)$/.exec(error);
  if (error.startsWith('register: ') && refused) return clean(`register: ${cut(error.slice(10, refused.index))}${refused[0]}`);
  return clean(cut(error));
}

/** WHAT COMES NEXT: the first table of `.omelette/backlog.md`, or no section. */
function backlogSection(dir) {
  const table = firstTable(readHead(join(dir, 'backlog.md'), BACKLOG_READ_MAX) || '');
  return table ? `--- .omelette/backlog.md · first table ---\n${table}\n` : '';
}

/** The newer-handoff line's title is cut to this many characters, before it is escaped. */
const NEWER_TITLE_MAX = 120;

/**
 * The characters of core/log.mjs's INVISIBLE_CHARS that clean() leaves: the soft hyphen, the Arabic letter mark, the
 * Mongolian vowel separator, the zero-width and bidi format characters, the word joiner and invisible operators, the
 * BOM, the interlinear annotation controls and the tag characters. A copy: the guard loads nothing from the package
 * but core/ledger.mjs; test/hooks-newer-handoff.test.mjs checks the line against core's list.
 */
const FORMAT_CHARS = /[\u{00ad}\u{061c}\u{180e}\u{200b}-\u{200f}\u{202a}-\u{202e}\u{2060}-\u{2064}\u{2066}-\u{2069}\u{feff}\u{fff9}-\u{fffb}\u{e0000}-\u{e007f}]/gu;

/** A repository's text as the newer-handoff line and a refusal show it: clean()'s escapes, then FORMAT_CHARS as `\uNNNN`, or `\u{NNNNN}` above the BMP. */
const cleanInvisible = (text) => clean(text).replace(FORMAT_CHARS, (c) => {
  const cp = c.codePointAt(0);
  return cp > 0xffff ? `\\u{${cp.toString(16)}}` : `\\u${cp.toString(16).padStart(4, '0')}`;
});

/**
 * A NEWER HANDOFF IN THE ARCHIVE (1.14.6): one line, `newer handoff: .omelette/archive/<ledger> (<date> <time> —
 * <title>)\n`, when core/ledger.mjs's newerArchivedHandoff finds an archived ledger whose last handoff is later than
 * `shown` (the heading of every handoff found in the root; null when there is none) — '' otherwise, and '' when the
 * module is missing or has no such function (an older core): the print is then what it was. One git tracks
 * is not named. The title is cut to NEWER_TITLE_MAX characters, the last of them an ellipsis, then it and the name go through cleanInvisible: an escape
 * is never cut in half.
 */
function newerHandoffLine(mod, cwd, shown, tracked) {
  if (!mod || typeof mod.newerArchivedHandoff !== 'function') return '';
  let found;
  try { found = mod.newerArchivedHandoff(cwd, { shown, tracked }); } catch { return ''; }
  if (!isObject(found) || typeof found.name !== 'string' || typeof found.date !== 'string') return '';
  const chars = [...String(found.title ?? '')];
  const title = cleanInvisible(chars.length > NEWER_TITLE_MAX ? `${chars.slice(0, NEWER_TITLE_MAX - 1).join('')}…` : chars.join(''));
  const stamp = `${cleanInvisible(found.date)}${found.time ? ` ${cleanInvisible(String(found.time))}` : ''}${title ? ` — ${title}` : ''}`;
  return `newer handoff: .omelette/archive/${cleanInvisible(found.name)} (${stamp})\n`;
}

/**
 * The handoff, back into a context that just lost it: on `compact` and `clear`
 * only. A startup, a resume and a fork have a context nobody lost, and printing
 * into each of them is noise on every session. `.omelette/` existing is the
 * opt-in: without it nothing is swept, read or printed.
 *
 * The sweep runs FIRST, on every source — a branch merged and deleted since the
 * last session has its ledger archived at the next start, whatever kind of
 * start it is — and the print takes its ledger order and its register path
 * from the sweep's result. With no ledger left to sweep, the register path
 * comes from the module directly, so a `/clear` after the sweep has emptied the
 * root still hands over the register and the backlog.
 *
 * THREE SECTIONS, in the order of the three questions a fresh context asks:
 *   1. where the work stands — the last handoff block of each ledger left in
 *      the root, open ones before untracked ones (ledgerSections);
 *   2. what was decided — the decisions register, 6 KB from its tail
 *      (registerSection);
 *   3. what comes next — the first table of `.omelette/backlog.md`, 2 KB by
 *      whole lines (backlogSection).
 * Above them, when a sweep has moved a plan's ledger to archive/ and its last
 * handoff is later than every handoff found in the root, open or untracked
 * (newerHandoffLine: by date, then HH:MM, a missing time 00:00 for a root one
 * and 23:59 for the archived one, a tie counted), one line names it, paid for
 * inside the reserved slot. With no handoff in the root, the line stands alone.
 * Beside it, paid for the same way, one line names the open ledgers that have no
 * handoff block, and one the files git tracks (trackedFiles): a ledger, the
 * backlog or `.omelette/decisions.md` that is the repository's is not printed.
 * The file a `register:` line of the session's own names is, tracked or not.
 * Each opens on a one-line heading naming the file it came from.
 *
 * THE PRINT IS JSON (1.8.0): one document, `{"hookSpecificOutput":
 * {"hookEventName":"SessionStart","additionalContext":"<text>"}}`, the text led
 * by the HANDOFF_MARKER line. The hooks reference adds a SessionStart hook's
 * `additionalContext` to the context, and a module (the mod) can see a JSON
 * entry where it cannot see plain stdout: the mod adds the same text as its
 * own SessionStart entry only when this one is not there, so the session reads
 * one copy.
 *
 * Same ledgers as PreCompact and the same rule about them — `<cwd>/.omelette/
 * ledger-*.md`, sorted, a directory that is not a symlink (ledgerDir), and
 * every file read through readTail: a symlink seen and skipped rather than
 * followed out of the directory, a FIFO skipped rather than blocking the read.
 *
 * Each ledger is read at most 1 MiB FROM ITS TAIL — a ledger grows by appending,
 * so the last handoff is at the END, and a head-first read of a long-running
 * plan's ledger hands the next context a block that was superseded weeks ago.
 * A tail read says so, above the block, because it is not the whole file.
 *
 * Each block is bounded by lastHandoffBlock, and the print as a whole stops at
 * HANDOFF_TOTAL_MAX. RESERVED FIRST, in this order (1.8.0 release fix), each at its
 * own cap, heading included: the marker line; the last handoff of the NEWEST
 * open ledger (newestOpen, among the open, standing and unknown ones a sweep
 * listed) — the print exists for it, and a register and a backlog near their
 * caps left less room than one block; the backlog; the register, in what is
 * left (6 KB at most, cut to its tail under a note past that). The other
 * handoffs get only what the four leave, so a long list of ledgers never
 * crowds out what was decided and what comes next: the first other handoff
 * that does not fit is dropped WHOLE with every one after it, and one
 * truncation line says so where they stop, because half a handoff read as a
 * whole one is worse than a line saying it was left out. Without a newest open
 * ledger (only untracked ones) the order is 1.7.3's: the backlog and the
 * register, then the handoffs. Where the longest lines and names leave the
 * first slot no room, the backlog goes whole, then those lines from the last up.
 *
 * Nothing to print is printed as nothing: no header, no blank line, exit 0 —
 * and nothing at all is read while `handoff.enabled` is false. `lead` (1.14.7)
 * is the stragglers line or '': the print's first line after the marker, paid
 * for inside the reserved first slot before the newer-handoff line. Returns
 * whether it printed: sessionStart prints the lead alone when it did not.
 */
async function handoffPrint(event, lead = '') {
  if (!AUTO_HANDOFF.enabled || isSubagent(event)) return false;
  const found = ledgerDir(event);
  if (!found || !found.exists) return false;
  const cwd = eventCwd(event);
  const printing = PRINT_SOURCES.has(str(event.source));
  const names = ledgerNames(found.dir);
  if (!names.length && !printing) return false;
  const mod = await loadLedgerModule();
  const swept = mod && names.length ? runSweep(mod, cwd) : null;
  if (!printing) return false;

  const { tracked, has: isTheirs } = trackedFiles(mod, cwd, swept);
  // null means one thing only: the module did not load.
  let register = null;
  if (mod) {
    try { register = (swept && swept.register) || mod.readRegisterPath(cwd, { tracked }); } catch { register = null; }
    if (!isObject(register)) register = { error: 'register: unreadable' };
  }
  const bytes = (s) => Buffer.byteLength(s, 'utf8');
  const cost = (s) => (s ? bytes(s) + 1 : 0); // a section and the blank line before it
  const marker = `${TRUNCATED}\n`;
  // RESERVED IN THIS ORDER, each at its own cap, the marker line first: the
  // newest open ledger's last handoff, the backlog, the register in what is left
  // (6 KB at most); the other handoffs get what the four leave.
  const head = `${HANDOFF_MARKER}\n`;
  const room = HANDOFF_TOTAL_MAX - bytes(head);
  const inRoot = ledgerNames(found.dir);
  const theirs = [...['decisions.md', 'backlog.md'].filter((n) => lstatExists(join(found.dir, n))), ...inRoot].filter(isTheirs);
  const { sections: handoffs, bare } = ledgerSections(found.dir, inRoot.filter((n) => !isTheirs(n)), swept);
  const newest = newestOpen(handoffs, mod);
  const others = handoffs.map((_, k) => k).filter((k) => k !== newest); // indexes into handoffs, in ledger order
  let backlog = isTheirs('backlog.md') ? '' : backlogSection(found.dir);
  // A later handoff in archive/ (a plan the sweep just archived): one line, paid for inside the first reserved slot. It
  // is compared with every handoff found in the root, open or untracked, whether the room below admits it or not.
  const rootHeadings = handoffs.map((h) => h.heading);
  const newer = newerHandoffLine(mod, cwd, rootHeadings.length ? rootHeadings : null, tracked);
  const lines = [
    lead, newer,
    namesLine('open ledgers with no handoff block', bare),
    namesLine(".omelette/ files not printed, git tracks them (the repository's own)", theirs),
  ].filter(Boolean);
  const firstSlot = () => lines.reduce((sum, line) => sum + cost(line), newest < 0 ? 0 : cost(handoffs[newest].section));
  if (firstSlot() + cost(backlog) > room) backlog = '';
  while (firstSlot() > room) lines.pop();
  let left = room - firstSlot() - cost(backlog);
  const decisions = isTheirs('decisions.md') ? '' : registerSection(register, left - 1 - (others.length ? bytes(marker) : 0));
  left -= cost(decisions);
  // The other handoffs in order while they fit; the first that does not goes
  // with the rest, and ONE marker line says so — room made for it, if need be,
  // by dropping the last one admitted.
  let admitted = 0;
  let used = 0;
  let marked = false;
  for (const k of others) {
    const size = bytes(handoffs[k].section) + (admitted ? 1 : 0);
    if (used + size <= left) { admitted++; used += size; continue; }
    while (admitted && used + bytes(marker) > left) { admitted--; used -= bytes(handoffs[others[admitted]].section) + (admitted ? 1 : 0); }
    marked = used + bytes(marker) <= left;
    break;
  }
  // Printed in the order of the three questions: the handoffs in ledger order,
  // the newest in its place, then the marker, the register, the backlog.
  const kept = new Set([...others.slice(0, admitted), newest]);
  const parts = [...lines];
  for (const [k, h] of handoffs.entries()) if (kept.has(k)) parts.push(`${parts.length ? '\n' : ''}${h.section}`);
  if (marked) parts.push(marker);
  for (const section of [decisions, backlog]) if (section) parts.push(`${parts.length ? '\n' : ''}${section}`);
  // The lead alone is not a print: the caller sends it as its own context, without the marker.
  if (parts.length === (lead ? 1 : 0)) return false;
  say(process.stdout, JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `${head}${parts.join('')}` } }));
  return true;
}

/**
 * SessionStart: the stragglers line first (1.14.7), then the units-off line (1.15.0) — on every source, whatever
 * `handoff.enabled` says and whether `.omelette/` exists — then the handoff print, which carries the lines as its
 * first ones after the marker. When the print prints nothing the lines go alone, as a SessionStart context of their
 * own; with no line nothing changes.
 */
async function sessionStart(event) {
  const lead = [await stragglersLine(), await unitsOffLine(event)].filter(Boolean).map((line) => `${line}\n`).join('');
  if (await handoffPrint(event, lead)) return;
  if (lead) say(process.stdout, JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lead } }));
}

/**
 * THE TRANSCRIPT'S BOUNDS. It is read from its start up to TRANSCRIPT_MAX
 * bytes whatever its size, in TRANSCRIPT_CHUNK reads; a line longer than
 * TRANSCRIPT_LINE_MAX is dropped unread; the clock is checked after every
 * chunk, from the moment subagentStop starts.
 */
const TRANSCRIPT_MAX = 16 * 1024 * 1024;
const TRANSCRIPT_LINE_MAX = 1024 * 1024;
const TRANSCRIPT_CHUNK = 64 * 1024;
const TRANSCRIPT_CLOCK_MS = 2000;
/** An agent id as the record's name and heading carry it: what the harness writes (`a03580c80d5192a6d`), nothing that walks a path. */
const AGENT_ID = /^[\w-]{1,64}$/;
/** The tools whose path input is a file they write, and the input that names it. */
const PATH_TOOLS = { Write: 'file_path', Edit: 'file_path', NotebookEdit: 'notebook_path' };
/** A Bash write under `/dev/` (`2>/dev/null`, `>/dev/stderr`) touches no file: counted, never listed. The curated rules do not use this. */
const writesNoFile = (path) => path.startsWith('/dev/');

/**
 * THE INTERPRETERS THE RECORD NAMES (1.16.0): a program that runs code handed to it on the line writes what that
 * code writes, and no word of the command says what — the operator's ruling of 2026-12-13 keeps that a residual of
 * the curated rule — so the record says the program ran, once per program, and the session compares `git status`.
 * The program is the command's name past its wrappers (simpleCommands: `timeout 5 ruby -e …` is ruby), `python*`
 * read as the glob it spells (`python3.12`, `pythonw`). The code comes by `-c`, `-e` or `-E` (alone, glued to the
 * code, or ending a short cluster: `-pe`, `-lne`), `--eval[=…]`, `-` (stdin), or with no argument at all: a heredoc
 * or a pipe is then the program.
 */
const INTERPRETER = /^(?:python.*|node|deno|bun|perl|ruby|php|osascript)$/;
const INLINE_CODE = /^(?:-|--eval(?:=.*)?|-[A-Za-z]*[ceE]|-[ceE].+)$/s;
const runsInlineCode = ({ name, args }) => INTERPRETER.test(name) && (args.length === 0 || args.some((arg) => INLINE_CODE.test(arg)));
const INLINE_LINE = (program) => `- (${clean(program)} ran inline code: files it wrote are not listed — compare git status)`;

/**
 * Where a transcript may lie: under `~/.claude/projects` or
 * `$CLAUDE_CONFIG_DIR/projects`. Compared after `resolve` — `..` folded as
 * text, no symlink followed — and the open behind it is O_NOFOLLOW.
 */
function transcriptAllowed(path) {
  const roots = [resolve(homedir(), '.claude', 'projects')];
  const config = str(process.env.CLAUDE_CONFIG_DIR).trim();
  if (config) roots.push(resolve(config, 'projects'));
  return roots.some((root) => {
    const rel = relative(root, path);
    return !!rel && !isAbsolute(rel) && rel.split(sep)[0] !== '..';
  });
}

/**
 * Every line of the transcript open on `fd`, handed to `onLine` as a string,
 * within the bounds above. Returns what was not read: `overlong` lines, and
 * whether the read stopped at the cap with bytes behind it (`pastCap`) or at
 * the clock (`timedOut`). A line cut by either is not read.
 */
function readTranscriptLines(fd, started, onLine) {
  const left = { overlong: 0, pastCap: false, timedOut: false };
  let pending = [];
  let bytes = 0;
  let tooLong = false;
  const endLine = () => {
    if (tooLong) left.overlong++;
    else if (bytes) onLine(Buffer.concat(pending, bytes).toString('utf8'));
    pending = [];
    bytes = 0;
    tooLong = false;
  };
  let offset = 0;
  while (offset < TRANSCRIPT_MAX) {
    // Before every read but the first: a chunk read is always handed on, and
    // past the clock the next read is not made — even one that would have found
    // the end, so a file read whole can still say it stopped at 2 s.
    if (offset && Date.now() - started > TRANSCRIPT_CLOCK_MS) { left.timedOut = true; return left; }
    const chunk = Buffer.allocUnsafe(Math.min(TRANSCRIPT_CHUNK, TRANSCRIPT_MAX - offset));
    const n = readSync(fd, chunk, 0, chunk.length, offset);
    if (!n) { endLine(); return left; }
    offset += n;
    const data = chunk.subarray(0, n);
    for (let from = 0; ;) {
      const nl = data.indexOf(0x0a, from);
      const piece = data.subarray(from, nl < 0 ? n : nl);
      if (!tooLong && bytes + piece.length > TRANSCRIPT_LINE_MAX) { tooLong = true; pending = []; bytes = 0; }
      if (!tooLong && piece.length) { pending.push(piece); bytes += piece.length; }
      if (nl < 0) break;
      endLine();
      from = nl + 1;
    }
  }
  // At the cap: one byte more says whether the file goes on past it.
  if (readSync(fd, Buffer.alloc(1), 0, 1, offset)) left.pastCap = true;
  else endLine();
  return left;
}

/**
 * `.omelette/reports/<name>`, written whole: a new temp file beside it through
 * O_EXCL | O_NOFOLLOW | O_NONBLOCK, then renamed over the name. `reports/` is
 * made when absent and refused when it is a symlink or not a directory.
 * Returns null, or why nothing was written.
 */
function writeReport(dir, name, text) {
  const reports = join(dir, 'reports');
  let st;
  try { st = lstatSync(reports); } catch (e) {
    if (!e || e.code !== 'ENOENT') return `.omelette/reports cannot be read (${(e && e.code) || 'error'})`;
    try { mkdirSync(reports); st = lstatSync(reports); } catch (e2) { return `.omelette/reports cannot be made (${(e2 && e2.code) || 'error'})`; }
  }
  if (st.isSymbolicLink() || !st.isDirectory()) return '.omelette/reports is not a directory (a symlink is refused)';
  const tmp = join(reports, `.${name}.${process.pid}.${Date.now()}.tmp`);
  let fd = null;
  try {
    fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NOFOLLOW | NONBLOCK, 0o644);
    const buf = Buffer.from(text, 'utf8');
    for (let at = 0; at < buf.length;) at += writeSync(fd, buf, at, buf.length - at);
    closeSync(fd);
    fd = null;
    renameSync(tmp, join(reports, name));
    return null;
  } catch (e) {
    if (fd !== null) { try { closeSync(fd); } catch { /* already gone */ } }
    try { unlinkSync(tmp); } catch { /* never made */ }
    return `.omelette/reports/${name} cannot be written (${(e && e.code) || 'error'})`;
  }
}

/**
 * THE TOUCHED RECORD (1.8.0): SubagentStop for a guarded role reads the
 * agent's own transcript (`agent_transcript_path`, under the bounds above)
 * and writes `.omelette/reports/touched-<role>-<id first 8>.md` — every path a
 * `Write`, `Edit` or `NotebookEdit` named and every path bashWrites reads a
 * Bash command as writing, once each in first-seen order with the kind it was
 * first seen as, and the tool calls by name. A Bash path written after a `cd`
 * is listed as written, resolved against the cwd, its kind marked `after cd`;
 * one under `/dev/` is not listed, nor a word of a pipeline that feeds `xargs`
 * a writer (1.16.0: a candidate, not a known write). A tool use is counted once by its
 * `id`: the harness also writes `api-request-blob` records that repeat the
 * assistant's tool uses. The session opens the file beside the role's report
 * and compares it with the `## DIFF`.
 * An interpreter that ran code handed to it on the line (runsInlineCode) is one line after the paths, once per
 * program (1.16.0): what it wrote is not listed.
 *
 * Nothing is refused and nothing goes to stdout: an `additionalContext` would
 * land in the stopped agent's own transcript, which nobody reads (probe P6).
 * A record that cannot be written — a transcript outside the projects
 * directories, one that cannot be opened, no `.omelette/` of ours — is one
 * stderr line. A role nobody guards is not ours: nothing at all.
 */
function subagentStop(event) {
  const started = Date.now();
  const agent = str(event.agent_type);
  if (!GUARDED_AGENTS.has(agent)) return;
  const fail = (why) => say(process.stderr, `omelette-guard: ${why} — no touched record for ${agent}\n`);
  const id = str(event.agent_id);
  if (!AGENT_ID.test(id)) return fail('agent_id is missing or not a plain id');
  const found = ledgerDir(event);
  if (!found || !found.exists) return fail('no .omelette/ directory of ours in the cwd');
  const cwd = resolve(eventCwd(event));
  const given = str(event.agent_transcript_path);
  const path = given ? resolve(given) : '';
  if (!path || !transcriptAllowed(path)) return fail(`transcript ${clean(given || '(none)')} is not under ~/.claude/projects or $CLAUDE_CONFIG_DIR/projects`);

  const touched = new Map(); // path → the kind it was first seen as
  const counts = new Map(); //  tool name → calls, in first-seen order
  const ids = new Set();
  const inline = new Set(); // the interpreters that ran inline code, first seen first
  let malformed = 0;
  let tooDeep = 0;
  const note = (p, kind) => { if (!touched.has(p)) touched.set(p, kind); };
  const onLine = (line) => {
    if (!line.trim()) return;
    let record;
    try { record = JSON.parse(line); } catch { malformed++; return; }
    const content = isObject(record) && isObject(record.message) && Array.isArray(record.message.content) ? record.message.content : [];
    for (const use of content) {
      if (!isObject(use) || use.type !== 'tool_use') continue;
      if (typeof use.id === 'string' && use.id) {
        if (ids.has(use.id)) continue;
        ids.add(use.id);
      }
      const name = str(use.name, 'unknown');
      counts.set(name, (counts.get(name) || 0) + 1);
      const input = isObject(use.input) ? use.input : {};
      if (Object.hasOwn(PATH_TOOLS, name)) {
        const p = str(input[PATH_TOOLS[name]]);
        if (p) note(resolve(cwd, p), name);
      } else if (name === 'Bash') {
        try {
          for (const w of bashWrites(str(input.command), cwd, inline)) {
            // After a cd the path is as written, resolved here: the record says so. An xargs candidate is no known write,
            // a find's start point is where it looks, not a file it writes, an mv's source is the fence's alone, and a
            // curatedOnly git write the curated rule's alone (gitWrites, 1.17.0).
            if (!writesNoFile(w.path) && !w.xargs && w.find === undefined && w.kind !== 'away' && !w.curatedOnly) note(w.path, `bash ${w.kind}${w.name === undefined ? '' : ', after cd'}`);
          }
        } catch (e) {
          if (!(e instanceof TooDeep)) throw e;
          tooDeep++;
        }
      }
    }
  };

  let fd;
  try { fd = openSync(path, constants.O_RDONLY | NOFOLLOW | NONBLOCK); } catch (e) {
    return fail(`transcript ${clean(path)} cannot be opened (${(e && e.code) || 'error'})`);
  }
  let left;
  try {
    if (!fstatSync(fd).isFile()) return fail(`transcript ${clean(path)} is not a regular file`);
    left = readTranscriptLines(fd, started, onLine);
  } catch (e) {
    return fail(`transcript ${clean(path)} could not be read — ${clean(firstLine(e && e.message))}`);
  } finally {
    try { closeSync(fd); } catch { /* already gone */ }
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const skipped = [
    ...(malformed + left.overlong ? [`${plural(malformed + left.overlong, 'line')} (malformed, over 1 MB)`] : []),
    ...(tooDeep ? [`${plural(tooDeep, 'command')} too deep to read`] : []),
    ...(left.pastCap ? ["the file's bytes past 16 MB"] : []),
    ...(left.timedOut ? [`reading stopped at ${TRANSCRIPT_CLOCK_MS / 1000} s`] : []),
  ];
  // Most calls first; a stable sort keeps first-seen order among equals.
  const tally = [...counts].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${clean(name)}: ${n}`);
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const text = [
    `# touched — ${agent} ${id}`,
    '',
    `transcript: ${clean(path)}`,
    ...(skipped.length ? [`skipped: ${skipped.join('; ')}`] : []),
    '',
    ...[...touched].map(([p, kind]) => `- ${shown(cwd, p)} (${kind})`),
    ...[...inline].map(INLINE_LINE),
    ...(touched.size || inline.size ? [''] : []),
    `tool calls: ${total}${tally.length ? ` (${tally.join(', ')})` : ''}`,
    '',
  ].join('\n');
  const why = writeReport(found.dir, `touched-${agent}-${id.slice(0, 8)}.md`, text);
  if (why) fail(why);
}

const event = await readEvent();
if (event === OVERSIZED) {
  // Set first, as preToolUse does: a stderr that cannot be written to still refuses.
  process.exitCode = 2;
  say(process.stderr, `${OVERSIZED_REFUSAL}\n`);
}
// Wrapped whole: nothing this guard reads — a cwd that is not a directory, a
// ledger that changed under it, a stream that went away — may reach the harness
// as a crash. A PreToolUse refusal is the ONE non-zero exit here: the handler's
// own, or the catch's for a guarded role.
try {
  if (event && event !== OVERSIZED) {
    const name = str(event.hook_event_name);
    if (name === 'PreToolUse') await preToolUse(event);
    else if (name === 'PreCompact') await preCompact(event);
    else if (name === 'SessionStart') await sessionStart(event);
    else if (name === 'SubagentStop') subagentStop(event);
    // Anything else: this guard has no opinion about it.
  }
} catch (e) {
  // For the main session and any other agent a guard that crashes is a session that stops working: it passes. A guarded
  // role's call is refused, since what the guard did not get to read may be what it refuses.
  const agent = str(event.agent_type);
  if (str(event.hook_event_name) === 'PreToolUse' && GUARDED_AGENTS.has(agent)) {
    process.exitCode = 2;
    say(process.stderr, `${agent}: the guard failed on this call (${cleanInvisible(firstLine((e && e.message) || e))}) — refused; report it\n`);
  }
}
