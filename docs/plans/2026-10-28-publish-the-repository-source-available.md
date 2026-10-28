# Plan: publish the repository as source-available

**Status:** working checklist, nothing is scheduled. The repository stays private until the owner
decides to flip it. The PR that changes the visibility deletes this plan.

**Linear:** [NIW2-538](https://linear.app/niway/issue/NIW2-538/publish-the-repository-as-source-available-not-open-source).

## Summary

The repository is meant to become public as **source-available, not open source**. It is licensed
under PolyForm Noncommercial 1.0.0 (ADR-0086). Anyone can read it, but nobody can sell it, and
outside pull requests are not accepted. A five-part audit ran on 2026-10-27: secrets, licensing,
server security, private content, and CI/operations. It found **no leaked secret in the tree or in
the history**. The changes it led to have merged:

| PR   | What it did                                                                                   |
| ---- | --------------------------------------------------------------------------------------------- |
| #317 | Rate limit on sign-in email, `Origin` guard on `/api/v1`, `workers_dev`/`preview_urls` off    |
| #318 | Unsourced third-party claims about named competitors withdrawn                                |
| #319 | Review engine and every third-party action pinned to a commit SHA                             |
| #320 | PolyForm NC licence, product README, SECURITY, CONTRIBUTING, TRADEMARKS, COMMERCIAL, ADR-0086 |
| #321 | `THIRD_PARTY_NOTICES.md`, `licenses/`, and a Licenses section in Settings                     |

Still open when this plan was written: #322 (sherpa-onnx built from source so it listens only on
127.0.0.1), #323 (review engine renamed to `niway-dev/wachi-reviewer`) and #324 (API 0.5.2 release).

The items below are what remains. Each is tagged **owner** (only the owner can do it), **decide**
(a choice to make) or **task** (work anyone can pick up).

## Before the flip: blocking

1. **owner** — Sign the clean-room attestation in `docs/provenance-ledger.md` (ADR-0002 rule 6).
   First compare the earliest overlay commits (`04451ae8`, `8563216b`) with `cheating-daddy-cris`
   (GPL-3.0). If any code was copied, GPL-3.0 would apply to this repository. Also check that the
   files copied from Kaipu carry no MIT notice from anyone other than the owner.
2. **owner** — Add a commercial-licence contact. `COMMERCIAL.md` has a TODO, and
   `apps/web/src/components/legal/legal-facts.ts` has `contactEmail: null`.
3. **decide** — End-user terms for the signed app. PolyForm NC's personal-use grant probably does
   not cover use in paid work meetings, so the distributed binary needs its own terms. This is an
   open follow-up in ADR-0086.
4. **task** — The web Terms of Service still say "Yui and its proprietary parts belong to their
   owners" (`apps/web/src/components/legal/terms-of-service.tsx`). Align the text with ADR-0086 and
   bump `LEGAL_VERSION_DATE`.
5. **decide** — Payment processor and assessment platforms (Linear NIW2-532). Polar lists "resume,
   hiring, or exam tools" as restricted. `main` already names HackerRank and CoderPad on the landing
   and in the desktop app (PR #313).
6. **decide** — Strategic documents in the public history: pricing, cost per question, margins, the
   Peru payout setup, launch plans. They live in `docs/specs/2026-10-18-yui-pricing-design.md`,
   ADR-0053, `apps/documentation/src/content/docs/business/` and `docs/specs/2026-10-21-licensed-access-and-measurement/`.
   Deleting them from the tree does not remove them from history. The options are to accept that,
   or to run `git filter-repo` on those paths. The withdrawn Cluely sentence (commit `090a9495`) is
   the same kind of choice.
7. **task** — Verify #317 on a deployed Worker. Check that production `CORS_ORIGIN` matches the web
   origin exactly, or every web POST to `/api/v1` returns 403. Check that `cf-connecting-ip` reaches
   the API through the service binding, or the per-IP limit is inert. Check that the
   `workers.dev` host no longer answers.
8. **task** — Merge #322, then rebuild sherpa-onnx on every development machine with
   `apps/desktop/scripts/setup-local-sherpa.sh`. Confirm the first CI release builds and signs the
   patched binary. That release path has not run yet.

## At the flip

9. **task** — Re-run a full-history secret scan on an up-to-date clone, with
   `gitleaks detect --log-opts=--all`. The 2026-10-27 scan read a checkout that was 187 commits
   behind `origin/main`.
10. **owner** — Apply the GitHub settings listed in #319: fork pull-request workflows need approval
    from all outside contributors, the default `GITHUB_TOKEN` is read-only, `sha_pinning_required`,
    private vulnerability reporting is on, and pull requests from forks are disabled or
    auto-closed. Two more settings change the owner's workflow, so they are a choice: required
    reviewers on `production` (every release-please deploy would wait for approval) and a ruleset
    that makes `main` PR-only (it stops direct pushes).
11. **owner** — Change the visibility, then delete this plan in the same PR, or just after it.

## Can follow the flip

12. **task** — Check the README's claims by hand. Run the quickstart on a clean machine, confirm a
    signed DMG can be downloaded from GitHub Releases, and check the privacy section against the
    app's real network traffic. Add the demo GIF; there is a TODO in `README.md`. Also fix the stale
    "signing not done yet" line in `apps/desktop/README.md`.
13. **task** — Close the unverified entries in `THIRD_PARTY_NOTICES.md`. They are the Llama 3.1,
    Qwen and Phi-3.5 licence terms, five npm packages that ship without a licence file, and whether
    sherpa-onnx has a NOTICE file.
14. **task** — Fix the flaky `thread-view.performance.test.tsx`. While it fails, the
    `notices --check` that runs after `vitest run &&` never runs.
15. **task** — Add Turnstile to sign-in, and a readable message for a 429 on the login page
    (ADR-0084 follow-ups).
16. **task** — Hardening that is low but visible once the code is public:
    - Allow only `https:` and `mailto:` in `setWindowOpenHandler` (`apps/desktop/src/main/index.ts`).
    - Consider `sandbox: true` for the app's windows.
    - Remove the Todo example routes in `apps/api`, or give them a quota.
17. **task** — Skim the internal working documents for anything you would rather not publish:
    `docs/handoffs/`, `docs/backlog/` (it describes open security items), the test ledgers in
    `docs/audits/`, and `apps/desktop/e2e/fixtures/replay-them.wav`. Confirm the wav is synthetic.

## Accepted as public (no action)

- Full git history, kept on purpose as a record of the work. It includes the owner's commit email
  and old fixture names.
- `.infisical.json` (workspace ID only, not a credential).
- `askyui.app`, the Worker names and the sender domain.
- Links to the general-knowledge hub, which is public.

## Out of scope

- Accepting outside pull requests. That would need a CLA and secretless PR CI first.
- Pricing redesign, licence keys and the hosted cloud. Each needs its own design.
- Hardening `niway-dev/kaipu-record`, a separate repository. The 2026-10-27 review found no
  outsider attack path there.
