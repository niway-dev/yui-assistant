# ADR 0067 — Claude review findings are inline review comments, and the review stays advisory

- **Status:** accepted (2026-10-20, owner: "no quiero que bloquee merge necesariamente… son
  útiles para mí, no como comments sino como code review comment"). Implemented in #223: the
  review format, the incremental re-review and the size-gate code ran there; an inline comment
  and a thread reply have not been seen live yet.
- **Date:** 2026-10-20
- **Supersedes:** the "one comment per run" part of decision 1 of
  [ADR 0065](0065-advisory-pr-review-by-claude-code-in-ci.md). Its "advisory" part stands.
- **Numbering:** 0066 is left for #220, which also added an ADR 0065 and has to renumber.
- **Kit:** niway-dev/pr-review-engine holds the kit this repository copies, and its ADRs 0002 and
  0003 record the general reasoning.

## Context

ADR 0065 shipped a reviewer that posts one comment per run. The owner could not answer a single
finding, and following which findings were fixed across rounds meant comparing long comments by
hand. A merge gate was considered (open threads blocking the merge through the ruleset's
"require conversation resolution") and the owner turned it down: the findings are useful as code
review, not as a gate.

## Decision

1. **The review is a GitHub pull request review** (`event: COMMENT`, on the reviewed head
   commit), posted by `scripts/claude-review.ts`.
2. **Every finding on a diff line is an inline review comment**, labelled "Should fix"
   (correctness or security) or "Note" (the rest). A finding outside the diff goes in the review
   body with the same label.
3. **Advisory.** No ruleset rule, no required check, no approval, no change request. The
   `main release` ruleset is unchanged.
4. **The owner answers in the comment's thread; Claude never resolves one.** On
   `@claude review`, Claude reads its open threads and the owner's replies and answers in each
   whether the current code addresses it.
5. **The repository's review focus lives in `.github/claude-review.md`**, so the script stays the
   kit's copy: the Electron boundary, "Docs track the code", ADR rules.

## Alternatives rejected

- **Blocking the merge with "require conversation resolution".** Turned down by the owner; it
  would also block on every unresolved conversation, a person's included.
- **A "request changes" review.** It blocks only when approvals are required, and the owner cannot
  approve their own pull requests.
- **Keeping ADR 0065's single comment.** It cannot be answered per finding.
- **Only "should fix" findings inline, notes in the body** (the kit's first design). With no gate
  there is no cost to a note being a thread, and a note is just as worth answering.

## Consequences

- A pull request with many notes gets many comments. If that turns noisy, the next step is notes
  back in the body, not fewer findings.
- Nothing stops a merge with an unanswered "Should fix". That is the owner's call, by design.
- The review focus file is read from the checkout Claude reviews, so a pull request can edit its
  own focus. The trust assumption in ADR 0065 covers it.

## Non-goals

- Any merge gate, approval or required check.

## Reopen if

- The owner wants a gate after all: the conversation-resolution rule is the cheapest one.
- A second person merges here: their reviews and Claude's would need telling apart.

## Amendment (2026-10-27): the focus file is `.github/agent-review.md`

Decision 5 named `.github/claude-review.md`. The review now runs through
`niway-dev/agent-review` (see the update line of ADR 0065), which reads its focus from
`.github/agent-review.md`, so the file was renamed with its content unchanged. The reusable
workflow is pinned to a commit SHA because the repository is going public.
