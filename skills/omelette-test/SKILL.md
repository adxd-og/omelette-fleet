---
{{marker}}
name: omelette-test
description: "Clean-context tester handoff — forks omelette-tester with the approved spec and the diff taken from git at invocation, so the tester never receives the coder's summary. Usage: /omelette-test <spec path> [repo path]"
context: fork
agent: omelette-tester
argument-hint: "[spec path] [repo path]"
---
Spec to test against: read `$0` first; it is the authority.

Repository under test: `$1` — when empty, the current directory.

Diff of the working tree, taken from git at invocation (uncommitted work included):
!`git -C "$1" diff HEAD`

Untracked files (read them by path if they are part of the change):
!`git -C "$1" ls-files --others --exclude-standard`

Now run your first pass as your definition describes it, against this spec and this diff. Second pass in the same run.
