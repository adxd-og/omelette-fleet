# The audit of 2026: the quoted class, the method, the three runs

Moved out of [SECURITY, How this package is audited](../SECURITY.md#how-this-package-is-audited). Nothing here is updated.

```text
## MCP and sub-agent trust classes (subagent_type: `general`)

**Sub-agent and MCP trust inheritance**
A delegated task receives the full session, credentials, memory, or capabilities rather than the least authority required. Check the principal and tenant carried into each call, capability narrowing, credential audience, and whether delegated results are treated as untrusted on return.

**MCP server and tool identity confusion**
Calls or results are routed by attacker-influenceable server names, tool names, request IDs, resource URIs, or model-selected aliases rather than the authenticated connection and outstanding request. Check whether two servers can claim the same tool or resource identity, whether reconnect changes the binding, and whether a response from one server can satisfy another server's pending call.

**MCP metadata and schema as policy**
Tool descriptions, resource metadata, prompts, completion hints, or schemas supplied by an MCP peer are trusted as policy or authorization. These fields can guide the model but cannot grant capability. Find the deterministic allowlist, server identity check, and handler authorization that remain authoritative when metadata conflicts.
```

Cloudflare's text is MIT-licensed, and its copyright line and permission notice travel with the quote — this package's own MIT notice does not stand in for Cloudflare's:

```text
Copyright (c) 2025-2026 Cloudflare, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

**Method: linked, never copied.** Two Trail of Bits skills, from `trailofbits/skills` at commit `32e34f8173796e3566a51aee877dc96bc5191f64`, shape how findings are read. They are CC-BY-SA-4.0 and this package is MIT, so they are linked and described in our own words; a test checks that three of their sentences appear nowhere in this repository.

- [`differential-review`](https://github.com/trailofbits/skills/blob/32e34f8173796e3566a51aee877dc96bc5191f64/plugins/differential-review/skills/differential-review/SKILL.md) — review the change rather than the tree: rank what a diff touches by risk, and size each change by its blast radius, everything that calls into it.
- [`fp-check`](https://github.com/trailofbits/skills/blob/32e34f8173796e3566a51aee877dc96bc5191f64/plugins/fp-check/skills/fp-check/SKILL.md) — treat each finding as a claim to disprove: a reader with a clean context restates it, traces it through the code, and keeps it only when the refutation fails.

**Three runs.** Two read `d7180b2` (v1.2.0); the plugin, invoked by the operator (`/claude-security`), read `3b01e32` (v1.3.0), where its four defects also stand:

1. **Plain** — Codex on `gpt-6-astra`, asked to review this package for security defects, with no method; one call per group — the unit servers with `units/` and `core/`, the guard, the CLI and what it renders. The control.
2. **Brief** — the same three calls with the whole brief above: the trust table, the attacker model, the refutation gate with the Trail of Bits links, and Cloudflare's core discipline, trust-class section and validation rules.
3. **Plugin** — one run of the `claude-security` plugin over the tree, whole repository at effort medium.

Every finding from every run goes to a fresh agent with a clean context, told to disprove it against the code at that revision — `fp-check`'s gate: `verified` if the attempt fails, `refuted` if it succeeds. A verified finding becomes a task of the release, a fix and its test in one commit. Nothing is acted on because a tool said so, nothing an auditor read off the web is executed, and the runs stay on the read-only units and read-only sub-agents.
