#!/usr/bin/env bash
# Tool doctor: checks and reports; it NEVER installs.
# Pattern: general-knowledge/conventions/tool-doctor-pattern.md
# Tested against: bun 1.3.x, infisical CLI 0.43.x (2026-09-19).
#
# Three checks, in order — each makes the next meaningful:
#   1. presence   — is the binary on PATH?
#   2. version    — is it new enough?
#   3. access     — can it actually do the job? (a real, narrow, silent read)
set -u

FAILED=0

ok() { printf '  \033[32mok\033[0m  %s\n' "$1"; }
fail() {
  printf '  \033[31mFAIL\033[0m %s\n' "$1"
  FAILED=1
}

echo "invisible-assistant setup doctor"
echo

# --- bun ---
if command -v bun > /dev/null 2>&1; then
  BUN_VERSION="$(bun --version)"
  # packageManager pin in package.json is the floor (major.minor compared).
  PINNED="$(sed -n 's/.*"packageManager": *"bun@\([0-9.]*\)".*/\1/p' "$(dirname "$0")/../package.json")"
  if [ "$(printf '%s\n%s\n' "${PINNED%.*}" "${BUN_VERSION%.*}" | sort -V | head -1)" = "${PINNED%.*}" ]; then
    ok "bun ${BUN_VERSION} (pinned floor ${PINNED})"
  else
    fail "bun ${BUN_VERSION} is older than the pinned ${PINNED} — upgrade bun"
  fi
else
  fail "bun not found — install it from https://bun.sh (not installed by this script)"
fi

# --- infisical CLI ---
if command -v infisical > /dev/null 2>&1; then
  ok "infisical CLI $(infisical --version 2> /dev/null | head -1)"

  # Access probe: one real, narrow, silent read. Key names only, never values.
  # An access failure before `infisical login` is expected, not an install failure.
  if infisical secrets --env=dev --path=/database --silent > /dev/null 2>&1; then
    ok "can read the dev /database scope"
  else
    fail "cannot read the dev /database scope — run 'infisical login', confirm project access, then re-run this doctor"
  fi
else
  fail "infisical CLI not found — install hint: brew install infisical/get-cli/infisical (this script does not install)"
fi

echo
if [ "$FAILED" -ne 0 ]; then
  echo "Doctor found problems. Fix the FAIL lines above and re-run: bun run setup"
  exit 1
fi
echo "All checks passed."
