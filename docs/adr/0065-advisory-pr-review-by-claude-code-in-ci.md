# ADR 0065 — An advisory pull request review by Claude Code, run with `claude -p` in Actions

- **Status:** accepted (2026-10-20, owner request: "puedo usarlo para hacer code reviews? para mi
  pipeline", then "usemos sonnet"). Implemented in #219: the `review` job ran successfully on #219
  several times, and the `on-demand` job ran on #220 after the merge.
- **Amended by:** [ADR 0067](0067-claude-review-findings-are-inline-review-comments.md) —
  decision 1's "one comment" is superseded: findings are now inline review comments. The review
  stays advisory. Decisions 2 to 5 stand; see the Amendment for the facts that moved.
- **Amended (2026-10-24):** the size gate of the kit v1 Amendment is replaced by batches; see
  "Amendment (2026-10-24): batches replace the size gate".
- **Update (2026-10-25):** the review kit is no longer copied into this repository; it is consumed through `niway-dev/agent-review`'s reusable workflow (`.github/workflows/agent-review.yml`). The text below describes the copied kit as it was.
- **Amended (2026-11-02):** the engine moved to `niway-dev/wachiman` and is pinned to
  `v1.4.0`; see "Amendment (2026-11-02): the engine moved to niway-dev/wachiman".
- **Date:** 2026-10-20
- **Related:** [ADR 0021](0021-local-first-verification-with-cloud-release-gates.md). This adds
  no verification and no required check, so 0021's decision 1 stands.

## Context

The owner holds Anthropic Console API credits that were going unused, and wanted a code review in
the pipeline paid from them. Nobody else reviews this repository's pull requests. ADR 0021 had
already taken per-PR checks out of Actions to cut minutes, and the repository has no branch
protection.

The first version used the official `anthropics/claude-code-action@v1`. In it, Claude's first API
call failed every time with `billing_error` ("Credit balance is too low"). In the same job, with
the same key, a direct Messages call succeeded at every `max_tokens` up to 128K, and `claude -p`
succeeded with the same Claude Code version (2.1.304). The cause was not found. Request IDs
`req_011CgE5r6BmHE8igysA8ZR7i` and `req_011CgE6KfqposaccWs8zThCr`.

## Decision

1. **Claude Sonnet 5.5 reviews pull requests, advisory only.** It posts a comment; it is never a
   required check and never approves or requests changes. It is paid from Console API credits
   through the repository secret `ANTHROPIC_API_KEY`, not an environment secret.
2. **It runs narrowly**: once when a pull request opens ready for review or leaves draft, and when
   the repository owner comments `@claude` on a pull request. A push does not re-run it. Fork pull
   requests and Dependabot's are skipped: they get no secrets.
3. **Claude Code runs as `claude -p`, not through `claude-code-action`**, because of the billing
   failure above. The workflow installs a pinned Claude Code version.
4. **Claude only reads.** `.github/scripts/claude-pr-comment.sh` fetches the PR and its diff into
   files, then runs Claude with `Read`, `Glob` and `Grep`, no shell, no GitHub token, and `/proc`
   denied. The script posts Claude's answer, and refuses to when it contains the job's key or a
   key-shaped string. Each run is capped at $1 (`--max-budget-usd`).
5. **The trust assumption is explicit:** only the owner pushes to this repository, so everything
   Claude reads is trusted. The guards in decision 4 are best-effort and do not make it safe to
   review untrusted code: Claude Code still loads the PR head's `.claude/` settings and hooks,
   which run with the key.

## Alternatives rejected

- **`claude-code-action`.** It gives inline comments and progress tracking for free, but it failed
  on every run here. It can be retried when the reopen condition below is met.
- **The owner's subscription token (`claude setup-token`).** It works in CI, but spends the plan's
  limits; the point was to use the API credits.
- **Claude Opus 5.5.** About twice the price per token; the owner chose Sonnet for every run.
- **A review on every push.** Each run costs Actions minutes, the cost ADR 0021 cut. `@claude`
  covers a second pass.
- **A required check.** Nothing would enforce it without branch protection, and a model's review
  should inform the owner, not gate a merge.
- **The owner's Mac mini as a self-hosted runner.** It saves about one Actions minute per review,
  and the API spend is the same wherever `claude -p` runs. It may pay off for the macOS jobs, which
  is a separate decision.

## Consequences

- A review costs $0.05 to $0.09 and about 45 seconds of Actions time on a pull request the size of
  #219. Larger pull requests cost more; that is not measured yet.
- The review is one comment with each finding's `path:line`. Inline review threads, which the owner
  wants so each finding can be answered and resolved, are the next change.
- Every comment on a pull request starts a workflow run that is skipped unless the owner wrote
  `@claude`; concurrency is per job so those runs never cancel a review.
- The pinned Claude Code version must be bumped by hand.

## Non-goals

- Kaipu Record or any public repository. A public repository needs its own design: fork pull
  requests, prompt injection, the PR head's `.claude/` hooks, and a credential that is not a
  long-lived key (the action's documentation offers workload identity federation).
- Replacing review by a person when a second contributor joins.

## Reopen if

- Anyone other than the owner can push to this repository, or it becomes public (decision 5 no
  longer holds).
- `claude-code-action` runs successfully with this organization's key.
- The average review costs more than $0.50.

## Amendment (2026-10-20): the review kit v1

- The script is `scripts/claude-review.ts` (Bun, unit-tested by `bun test ./scripts/`), replacing
  `.github/scripts/claude-pr-comment.sh`. Decision 4's guards are unchanged: read-only tools, no
  shell, no GitHub token, `/proc` denied, the key check, `--max-budget-usd`.
- Before calling Claude it drops lockfiles, build output and generated files, and stops at a size
  gate (3,000 changed lines or 60 files after filtering) with a review body instead of a model
  call. A file Claude does not account for marks the review partial.
- `@claude review` is incremental (since the last reviewed commit, read from a marker in the
  review body) and answers the owner's replies in the open threads; `@claude review <path>…`
  reviews only those paths. Decision 2's triggers are otherwise unchanged.
- The design is the kit's, in niway-dev/pr-review-engine:
  `docs/specs/2026-10-20-claude-p-review-kit-v1-design.md`.

## Amendment (2026-10-24): batches replace the size gate

- **What moved.** On #302 (41 files, about 1,770 changed lines) the single `claude -p` call
  reviewed 10 files, listed the other 31 as skipped, including production code such as
  `save-audio-stage.tsx` and `audio-section.tsx`, and stopped after 7 turns at $0.17 of its $1.
  Budget was not the limit; one pass over a long diff was. The kit had already decided the fix
  (niway-dev/pr-review-engine, ADR 0004, "Batches ordered by script-computed risk replace the
  size gate") but had not built it.
- **What the script does now.** No size gate. The filtered files are scored by risk from path
  rules (`RISK_RULES`: CI, IPC and preload, credentials, dependencies, shared types, the main
  process) and packed into batches of about 1,000 changed lines, riskiest module first,
  production code before tests and documentation. Each batch is one `claude -p` with its diff
  inside the prompt, sent on stdin. `files_skipped` accepts only "binary" and
  "no_diff_and_unreadable", and only for a file GitHub sent no diff for; a batch that leaves
  files unaccounted for is re-run once with only those files. The review body lists coverage
  by batch.
- **Budgets.** $0.75 a batch and $3 a pull request (`CLAUDE_REVIEW_BATCH_BUDGET_USD`,
  `CLAUDE_REVIEW_BUDGET_USD`); past the pull request's budget the remaining batches are named
  as not reviewed. An `@claude` question keeps its own $1 (`CLAUDE_REVIEW_ANSWER_BUDGET_USD`),
  what a whole run had before. The job timeout moves from 10 to 30 minutes because batches run
  in sequence.
- **Not built yet from the kit's v2 design:** the YAML configuration, context assembled by code
  for the high-risk batch (callers, decision records), the code-to-doc check, the `edited`
  trigger for retargeted stacks, and the transcript artifact. Decision 4's guards are
  unchanged.
- **Reopen if** after about ten batched reviews coverage still falls short of every file, or
  two batches routinely report the same defect from two sides (the kit's rung 3, a verifier
  pass).

## Amendment (2026-10-27): hardened for a public repository

The inline `claude -p` workflow this ADR describes is gone; the review runs through
`niway-dev/agent-review`, pinned to a full commit SHA (v1.1.0). That engine checks the pull
request head out as data, blocks the head's `.claude/` settings, restricts Claude to read tools,
and takes budgets from the caller's `with:` inputs: the properties the inline workflow lacked
for a public repository. Every third-party action in `.github/workflows` is pinned to a commit
SHA too. Decisions 2 to 5 stand. Verified live on 2026-10-27: the `review / Agent review` run on the pull request that introduced the pin (run 40582641152, head 814f039) called the engine at that SHA, checked it out, and posted its review. Not verified: the `.github/agent-review.md` focus file being read.

## Amendment (2026-11-02): the engine moved to niway-dev/wachiman

- **Repository.** The reusable workflow's repository was renamed twice: from
  `niway-dev/agent-review` to `niway-dev/wachi-reviewer` (v1.2.0), then to `niway-dev/wachiman`
  (v1.3.0). GitHub does not redirect `uses:` to a renamed repository, so
  `.github/workflows/agent-review.yml` names the current one.
- **Version.** The caller moves to the exact release `v1.4.0`, following the engine's ADR 0001
  amendment of 2026-10-26 (exact tags, not the floating `v1`). As in the hardening amendment
  above, it is pinned by that tag's full commit SHA (`e09fc2d6`), so a new release runs here only
  after the SHA is edited. The focus file stays `.github/agent-review.md`, which `v1.4.0` reads
  from the base commit.
- **What changes in reviews.** Findings carry two labels, a severity and a topic (for example
  `🟠📝 Fix · docs`), and a finding stated as a fix needs evidence. Each comment opens with the
  Wachiman brand. Every agent call is capped in turns and wall-clock time, and the reasoning
  effort (`high` by default) is printed in the review footer. The on-demand command is
  `/wachi review`; `@agent-review` and `@claude` still work. A reply in a review thread starts no
  run by itself; `/wachi review` answers open threads.
- **Not adopted: review on every push.** v1.4.0 can review each push incrementally, but only when
  the caller lists `synchronize` in its `pull_request` types. This repository does not, so the
  review still runs once per pull request, as ADR 0021's Actions-minutes budget requires.
  Reopen if per-push review is wanted: add `synchronize` and accept up to `budget_usd` per push.
- **License.** Releases after v1.3.0 are published under FSL-1.1-ALv2 instead of AGPL-3.0.
  Running the workflow to review this repository is a permitted use; nothing is copied here.
