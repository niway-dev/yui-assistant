# Session handoff

## Goal

Close the 2026-10-15/16 session: every decision of the day recorded in the repo, the threads work ready to implement from its plan and Linear tickets, and the landing waiting on the owner's Claude Design pass.

## Mode

discussion (documentation branch; no code in flight)

## Where we stopped

- Last done: committed `12f0c04` on this branch: credits-model analysis in the monetization page, `docs/specs/2026-10-16-claude-design-project-map.md`, ADR-0029 amendment, pointer from the threads UI brief. `bun run verify` exit 0 on that commit.
- Next: on pickup, open this branch's PR for review as a normal `docs:` PR (its body is this handoff until then). Then, once the owner approves, start NIW2-427 (plan PR 1, overlay-core documents and parsers) on a Sonnet subagent in its own worktree from `origin/main`, following `docs/plans/2026-10-16-meeting-threads.md` §PR 1.

## Decided

- Threads own conversation memory; assistant styles are separate; storage is files under userData, no database — ADR-0042/0043/0044/0045, merged in PR #146. Settled; do not reopen.
- Implementation order and parallelism come from `docs/plans/2026-10-16-meeting-threads.md` (PR #147, merged) and Linear NIW2-426 with sub-issues NIW2-427…433 — one ticket per plan PR, blocking relations set. Settled.
- The wizard ships without a managed-AI option and O3 creates a profile until threads exist — PR #145, merged. Settled.
- Onboarding prototype colour: design-system tokens, violet only as accent, dark shell kept despite the DS readme preferring white product UI — recorded in the project map. Settled unless the owner asks to see the light variant.
- The landing's visual pass belongs to Claude Design, prompted by the owner with the brief and copy now uploaded to the project's `docs/`; Claude Code's own landing design attempt (`Yui Website v2`, `Yui Features v2`, `yui-site-v2.css`) was rejected and is disposable. Settled.
- Credit model (pay USD 20, get ~USD 10 of usage) is a hypothesis; sequencing is BYOK and license first, measure cost per call hour, managed access after login — recorded in the monetization page. Not a price decision.
- Standing rules: execution subagents on Sonnet (Opus 5 when the task needs it), design on the model the owner picks, durable artifacts in English, chat in Spanish. Settled.

## Open

- PR #148 (landing Home + Features in code): merge now and restyle later, or hold until the Claude Design pass? Owner has not said.
- Delete the three disposable `v2` files from the Claude Design project? Owner has not answered.
- Light variant of Onboarding v2 for comparison: offered, not requested.
- PR #139 (profile notes fix) is still open and mergeable.
- NIW2-427 model: Sonnet proposed; owner has not confirmed.

## State

- Branch `docs/record-session-decisions`, PR: see this branch's draft PR (created at park time).
- Committed: `12f0c04` docs commit (four files, see above). Checkpoint commit on top carries only this file.
- Uncommitted at park time: `docs/specs/2026-10-15-yui-website-implementation-brief.md` and `docs/specs/2026-10-15-yui-website-copy.md` are untracked in the main checkout on purpose; PR #148 adds the same files, so they must not be committed here.
- Checkpoint message exception: the commit-msg hook rejects `wip:`; the checkpoint is `chore: session checkpoint`. cs-pickup should treat it as the disposable checkpoint.
- Merged today, all on `main`: #141, #142, #145, #146, #147. Closed: #89 (pointer issue #143). Open: #139, #148, this branch.

## For the agent

- Original request, verbatim: "guardalo quiero cerrar session" (after: "todo esto esta guardado en la documentacion ?").
- Files in play: `docs/specs/2026-10-16-claude-design-project-map.md`, `docs/specs/2026-10-15-meeting-threads-memory-ui-brief.md`, `docs/adr/0029-web-hono-serves-the-landing.md`, `apps/documentation/src/content/docs/business/monetization-and-peru-payments.mdx`, `docs/plans/2026-10-16-meeting-threads.md`.
- Check command: `bun run verify` — result at park time: exit 0 on `12f0c04` (lint, format check, package builds, type checks, desktop and package tests; the "simulated network failure" lines in the log are expected test output).
- Conventions to keep: the Claude Design MCP writes need `finalize_plan` with `scope: "project"` first; never write to the owner's `Yui Website.dc.html` / `Yui Features.dc.html`; verification of prototypes runs headless Brave through the CDP driver in the session scratchpad (`drive.mjs`, `drive2.mjs`), not the Chrome extension, which did not respond on this machine; the `gh` account for this remote is `csdev19`.
