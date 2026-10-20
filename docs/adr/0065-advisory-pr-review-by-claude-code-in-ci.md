# ADR 0065 — An advisory pull request review by Claude Code, run with `claude -p` in Actions

- **Status:** accepted (2026-10-20, owner request: "puedo usarlo para hacer code reviews? para mi
  pipeline", then "usemos sonnet"). Implemented on `ci/claude-pr-review` (#219): the `review` job
  ran successfully on #219 several times. The `on-demand` job has not run, since `issue_comment`
  workflows run from the default branch.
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
