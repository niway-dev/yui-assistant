#!/usr/bin/env bash
# Runs Claude Code on a pull request and posts its final message as one comment.
#
#   claude-pr-comment.sh review <pr>             review the pull request
#   claude-pr-comment.sh answer <pr> <request>   answer the owner's @claude comment
#
# Needs ANTHROPIC_API_KEY and GH_TOKEN, and runs from the root of the checkout Claude
# reads. The script fetches the pull request itself, so Claude runs with no GitHub
# token and no shell: it only reads files. The script then posts the answer, unless
# the answer contains the API key in plain text (a best-effort check: an encoded
# key would pass it).
set -euo pipefail
: "${ANTHROPIC_API_KEY:?ANTHROPIC_API_KEY is not set}"
: "${GH_TOKEN:?GH_TOKEN is not set}"

mode=$1
pr=$2
request=${3:-}

rules='Report only what a careful reviewer would ask the author to change:
1. Correctness bugs: give the concrete input or state that fails and what happens.
2. Security problems, especially in the Electron main/preload boundary and in
   anything that handles credentials or user data.
3. Violations of CLAUDE.md, including the "Docs track the code" table: a PR that
   changes something observable must update its docs page.
4. A change that contradicts an accepted ADR without superseding it.

List the findings in Markdown by severity, each with its `path:line`. If you find
nothing worth changing, say so in one sentence. Skip praise, style nits a formatter
would catch, and speculation you cannot tie to the diff.'

pr_dir=$(mktemp -d)
gh pr view "$pr" --json title,body,author,baseRefName,headRefName,files >"$pr_dir/pr.json"
gh pr diff "$pr" >"$pr_dir/pr.diff"

context="This is pull request #$pr in $GITHUB_REPOSITORY, checked out at its head.
Its title, body and file list are in $pr_dir/pr.json and its diff in $pr_dir/pr.diff.
Read CLAUDE.md first: it holds this repository's rules, and the ADRs in docs/adr/
hold its decisions."

case $mode in
  review)
    prompt="$context

Review the pull request.

$rules"
    ;;
  answer)
    prompt="$context

The repository owner commented on the pull request:

<request>
$request
</request>

Do what the comment asks. If it asks for a review, follow these rules:

$rules"
    ;;
  *)
    echo "usage: claude-pr-comment.sh review|answer <pr> [request]" >&2
    exit 2
    ;;
esac

prompt="$prompt

Your final message is posted verbatim as the pull request comment, so it holds the
answer and nothing else. Write in English."

env -u GH_TOKEN -u GITHUB_TOKEN claude -p "$prompt" \
  --model claude-sonnet-5-5 \
  --max-budget-usd 1 \
  --add-dir "$pr_dir" \
  --allowedTools "Read,Glob,Grep" \
  --disallowedTools "Bash,Read(//proc/**),Grep(//proc/**),Glob(//proc/**)" \
  --output-format json >result.json

jq '{is_error, subtype, num_turns, total_cost_usd, duration_ms}' result.json
[ "$(jq -r .is_error result.json)" = false ]

jq -r .result result.json >comment.md
# The full key shape, not the bare `sk-ant-` prefix: a review of this file quotes the
# prefix, and matching it blocked that review.
if grep -qF -e "$ANTHROPIC_API_KEY" comment.md; then
  echo "The answer contains this job's API key; not posting it." >&2
  exit 1
fi
if grep -qE 'sk-ant-[a-z0-9]+-[A-Za-z0-9_-]{20,}' comment.md; then
  echo "The answer contains something shaped like an Anthropic key; not posting it." >&2
  exit 1
fi
cost=$(jq -r '.total_cost_usd * 100 | round / 100' result.json)
printf '\n\n<sub>Claude Sonnet 5.5 · $%s</sub>\n' "$cost" >>comment.md
gh pr comment "$pr" --body-file comment.md
