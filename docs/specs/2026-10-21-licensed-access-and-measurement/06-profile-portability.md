# Profile prompt portability — separate candidate

> **Exploration only.** The owner suggested saving a profile prompt to change machines. No sync implementation, storage contract, or automatic upload is approved. This does not block license or measurement work.

## Goal and domain boundary

Make reusable help instructions available on a second Mac without copying everything from a conversation. A Yui profile is broader than a prompt: ADR-0048 includes instructions, reusable references and checklist templates; current `packages/overlay-core/src/profile.ts` also handles local files and confidentiality. A prompt can contain a CV, employer name, customer detail or private instructions. It is user content, not harmless telemetry.

Use **synced prompt** for the candidate subset. Keep it separate from analytics person profiles, OAuth profiles, thread memory and full profile synchronization.

## Options

1. **Explicit prompt-only save/restore (recommended first exploration).** The user previews and opts to save instruction text and a small approved metadata subset to their account; another Mac explicitly restores it. Exclude keys, references, checklists, history, transcripts, screenshots and machine-specific paths. Strongest downside: it is not a complete profile backup and users may expect more; label it accurately.
2. **Automatic full profile sync.** Better continuity, but adds content storage, revision conflicts, deletion propagation and confidential-content risks. Defer until there is evidence prompt-only transfer is insufficient.
3. **Local export/import only.** Lowest server/data burden; inconvenient when changing machines. A credible alternative if cross-device usage is rare.

## Proposed invariants if option 1 proceeds

- Sync is independently opt-in per prompt, never implied by login, analytics consent, or payment.
- Local-only/confidential restrictions win; do not upload a confidential prompt. Changing an already uploaded prompt to confidential needs an explicit remote-removal flow, including failure state.
- Keep local copies usable if the account service is unavailable or paid access ends.
- Use revisions and explicit conflicts; never silently overwrite divergent instructions from another Mac.
- Scope every fetch/write/delete to the authenticated owner; test cross-account access.
- Do not transfer API keys or local model paths. Restore portable preferences only after validating them against the target machine and registry.
- Disabling future sync and deleting existing remote content are different actions and need clear controls.
- No claim of end-to-end encryption unless a real key lifecycle/recovery design is chosen and implemented. HTTPS and database encryption alone are not E2EE.

## Questions before a sync ADR

What exact fields? Save/restore or continuous sync? Is it included in License or available during trial? Storage and retention? Recovery on lost credentials? Delete propagation? Conflict UX? Confidential transition? Read/export after account deletion or expiry? Each changes both domain and privacy policy.

The interview scenario may make reusable instructions valuable, but does not establish a need to upload personal interview material. Validate portability demand independently of the landing's use-case copy.
