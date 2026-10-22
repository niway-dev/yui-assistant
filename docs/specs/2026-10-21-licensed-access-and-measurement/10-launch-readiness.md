# Launch readiness: distribution and commercial pending items

> Working register for the two fronts the owner opened in the second review (2026-10-21). Every fact below carries the date it was checked; candidate values are for owner confirmation and decide nothing by themselves. This document changes no code, configuration or policy.

## Distribution: the public installer

**Status (checked 2026-10-21, run of 2026-10-22 01:59 UTC):** the release retry got further than the previous attempt. In release-please run `39708805504`, the called job `release-desktop / Build, sign & notarize (macOS)` passed its build, sign and notarize steps and failed at **Publish update feed + installers to R2**:

```text
upload failed: dist/desktop-0.3.1-arm64.dmg to s3://invisible-assistant/download/0.3.1/yui-arm64.dmg
An error occurred (NoSuchBucket) when calling the CreateMultipartUpload operation: The specified bucket does not exist.
```

Signing and notarization are therefore no longer the blocker. The GitHub Release `desktop-v0.3.1` still has no assets because the attach step never ran. No run was in progress at the time of the check.

**Root cause:** the repository variable `R2_UPDATES_BUCKET` is `invisible-assistant`, but the R2 bucket in the Cloudflare account (checked through the Cloudflare API, 2026-10-21) is named `invisible-assistant-bucket` (created 2026-09-20). That bucket is already bound to the custom domain `updates.askyui.app` with SSL and ownership active, which is what `apps/desktop/electron-builder.yml` and ADR-0061 expect. Its `r2.dev` public URL is disabled; that is fine, the custom domain serves the feed.

**Fix to apply (not applied here):**

1. Set the repository variable to the real bucket name: `gh variable set R2_UPDATES_BUCKET --body invisible-assistant-bucket`.
2. Re-run **Release Desktop** manually from the Actions tab on the `desktop-v0.3.1` tag ref (the workflow header documents this dispatch mode). It rebuilds, signs and notarizes again; the earlier build is not reused.
3. Before enabling Download, verify on a supported Mac: the DMG at `https://updates.askyui.app/download/latest/yui-arm64.dmg` opens without a Gatekeeper warning, `https://updates.askyui.app/updates/latest-mac.yml` names version 0.3.1, and the GitHub Release has its assets.
4. Then set `DOWNLOAD_URL` in `apps/web/src/config.ts` to the verified URL, re-check `landing.closing.releaseRequirements` against the artifact, and ship the early-access copy from [03-download-and-offer.md](03-download-and-offer.md) in the same PR.

## Commercial: what must exist before charging

### Price and billing interval (L5): owner decision

No price is approved. Reference points on record, none of them a decision:

| Reference                                             | Value                                   | Why it is not approved                                               |
| ----------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------- |
| `PLAN_PRICE_MONTHLY_USD.license` in `packages/domain` | USD 8/month equivalent, billed yearly   | ADR-0046-era constant for a different offer; billing was never built |
| ADR-0053 / pricing spec                               | Cloud USD 15/month or USD 144/year      | Prices hosted inference, not the software license                    |
| Pricing spec competitor notes (checked 2026-10-18)    | Granola USD 14, Cluely USD 20 per month | Hosted products that pay for inference; Yui's license does not       |
| Raycast Pro (read in the first audit)                 | Paid software plan coexisting with BYOK | Precedent for the shape, not for the number                          |

Decide: the monthly and the annual amount, whether cancellation keeps updates after the paid period, and whether a future Cloud bundle changes the license price. Recommendation: decide only the monthly and annual license amounts now and defer the Cloud bundle; a BYOK-and-Local-only software license sits naturally below the hosted products above.

### Polar eligibility: owner action outside the repository

Status (ADR-0052, pricing spec, both re-read 2026-10-21): charging is blocked on Polar's written answer. Polar's acceptable-use policy restricts "resume, hiring, or exam tools" and "AI content generation tools" case by case, and the landing's interview use case is the risk. The repository cannot show whether that answer was already received.

Actions, all the owner's: write to Polar support with Yui's real description; ask in the same message whether Yui sells inside the Niway organization or needs its own (options A/B in the pricing spec); check the Early Member rate. Record the answer in the pricing spec when it arrives.

### Checkout and webhooks: nothing exists yet

Checked 2026-10-21: `apps/api/src` contains no Polar reference, no `BillingProvider` port and no webhook route. Before charging, slice F of [07-verification-and-delivery.md](07-verification-and-delivery.md) needs: the `BillingProvider` port and `infra-billing-polar` adapter (ADR-0052), a product in Polar, checkout opened from the dashboard, verified and idempotent webhooks that write the paid-period records of [01-domain.md](01-domain.md), the customer portal link, and the desktop refresh path (`yui://billing/refresh`, ADR-0051). Price and eligibility gate this slice; the trial ledger (slices B and C) does not, and can be built in parallel.

### Legal facts: candidates for the owner to confirm

All four values in `apps/web/src/components/legal/legal-facts.ts` are `null` (checked 2026-10-21); while any is null, Terms and Privacy render a draft notice. The candidates below come from Kaipu's cloud terms (read 2026-10-21) and the site footer; they are **not** verified for Yui and must not be copied into the code without the owner's confirmation.

| Fact           | Candidate          | Source of the candidate                     | To confirm                                              |
| -------------- | ------------------ | ------------------------------------------- | ------------------------------------------------------- |
| `operator`     | Niway S.A.C.       | Kaipu terms; the footer says "© 2026 Niway" | That Yui is operated by the same registered company     |
| `location`     | Lima, Peru         | Kaipu terms                                 | City and country, or the registered address if required |
| `contactEmail` | contacto@niway.dev | Kaipu terms                                 | Whether Yui uses this shared address or its own         |
| `governingLaw` | the laws of Peru   | Follows from the operator's location        | Confirm with whoever reviews the Terms                  |

Once confirmed, fill the four values, bump `LEGAL_VERSION_DATE`, and close the matching boxes in [#202](https://github.com/csdev19/invisible-assistant/issues/202), which also lists the remaining launch items: legal review for the launch markets, acceptance recording, a payment-provider section in Privacy before Polar goes live, and Spanish versions.

## Order that unblocks selling

1. Fix the R2 variable, re-run the release, verify the install, enable Download with the early-access copy (slice A).
2. Confirm the legal facts and publish the Terms and Privacy changes that early access requires ([05-legal-alignment.md](05-legal-alignment.md)).
3. Get Polar's written answer and decide the price; then build checkout and webhooks (slice F).
4. Build the trial ledger and the useful-session accounting (slices B and C) in parallel; they become user-visible only when early access transitions, with its notice and effective date.

Yui Cloud is not on this path: the license is sold for Local and BYOK.
