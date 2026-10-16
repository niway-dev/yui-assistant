# Assist me / Analyze screen / Explain / Recap — delivery index

> **Status (checked 2026-10-16):** Implemented (blocks 1-3 shipped). The "nothing implemented yet" line below is stale, and the
> three block plans were deleted on ship (see git history). Current description: `apps/documentation/src/content/docs/desktop/flow/panel.mdx`.

> 2026-09-11. Contracts frozen in the [specification](2026-09-11-assist-and-prompt-redesign-design.md).
> Nothing implemented yet. Each block below is one PR, executed task by task
> from its own plan file by implementer subagents (Sonnet by default; Opus 5
> when a task needs more reasoning; never Fable), with a reviewer pass between
> tasks per `superpowers:subagent-driven-development`.

## Decisions that were open, now fixed

| Topic                         | Decision                                                                                                                              | Spec            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| A · sources and preparation   | Policy table per action; notes tool = `profileMaterial`; cutoff barrier = `waitForCutoff`. Analyze screen: profile instructions only. | §4.2            |
| B · budgets and recap engine  | 15 min / 40 turns / 16,000 chars / 3 focus turns; recap chunk 16,000 chars; `recapReasoningMode` default `local-llama`, no fallback.  | §4.3, §7.2, §10 |
| C · evidence and outside-call | `evidence/<askId>.json` snapshot with the exact strings sent; Explain replays it; all actions require an active session.              | §6, §1          |
| D · migration and shortcuts   | Comparison-based seed migration on launch; shortcut catalog unchanged, `askAboutTheCall` relabelled "Assist me".                      | §8              |
| Explanation language          | App locale substituted into the core; typed text or conversation language overrides.                                                  | §3.3            |
| Coding language               | Task's language, else the screen's, else TypeScript. No setting.                                                                      | §3.3            |
| Recap coverage                | Digest untouched; Recap chunks all uncovered speech; later requests reuse the recap as a checkpoint.                                  | §7              |

## Blocks

| Block | Plan file                                                              | Delivers                                                                                                                             | Depends on |
| ----- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| 1     | `docs/superpowers/plans/2026-09-11-assist-block-1-actions-and-core.md` | Prompt core + action instructions, `AskAction` + source policy, bounded transcript, event fields, seed migration, action row, badges | —          |
| 2     | `docs/superpowers/plans/2026-09-11-assist-block-2-explain.md`          | Evidence snapshots, `explanation` events, Explain solution button and rendering                                                      | Block 1    |
| 3     | `docs/superpowers/plans/2026-09-11-assist-block-3-recap.md`            | `recap` events, `runRecap` on the recap engine, recap IPC, Recap button, Recaps tab, checkpoint reuse, engine setting                | Block 1    |

Block 2 and block 3 are independent of each other and may run in parallel on
separate branches; both rebase on block 1.

- [x] Block 1 implemented and gated (branch `feat/assist-block-1`, 10 commits; live-provider trials still pending)
- [x] Block 2 implemented and gated (branch `feat/assist-block-2-explain`, 7 commits; stacked on observability block A; live trials still pending)
- [x] Block 3 implemented and gated (branch `feat/assist-block-3-recap`, stacked on #43; live trials still pending)
- [ ] Live-provider trials recorded (test plan §5) on the merged result

## Execution rules for every block

1. Branch from `main`: `feat/assist-block-<n>`. One PR per block, stacked on the previous when needed.
2. Each task in a plan ends with green targeted tests and a commit; the block ends with `bun run build --filter='@invisible-assistant/*' && bun run verify` at exit 0 and a `docs/progress.md` entry.
3. An implementer that finds a plan step contradicted by the code stops and reports the contradiction with file and line; it does not improvise a different design.
4. Prompt texts in the spec are verbatim contracts; a change to any of them is a spec change first.
5. No live provider calls from automated tests. Live trials follow the test plan and are recorded by hand.

## Verification commands

```sh
bun run build --filter='@invisible-assistant/*'
bun run --cwd packages/overlay-core test
bun run --cwd apps/desktop test
bun run check-types
bun run verify
```

## Out of scope, recorded

Topic manager, source selector, manual attachment preview, multi-capture
tasks, custom actions, tools, proactive answers, thinking budgets, usage
accounting, `unmodel`, the self-capture investigation (a separate bug report
if reproduced with the actual sent image).
