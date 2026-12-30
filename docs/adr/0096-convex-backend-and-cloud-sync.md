# ADR 0096 — Convex backend and opt-in Cloud Sync (profiles, notes, checklists and scripts)

- **Status:** accepted and implemented for Slice 1 on `feat/cloud-sync-slice-1-profiles-scripts`
  (2026-12-30); not verified live across two Macs.
- **Date:** 2026-12-30
- **Relates to:** [ADR 0055](0055-one-web-app-landing-and-dashboard-under-path.md) (the web proxy),
  [ADR 0059](0059-desktop-sign-in-uses-better-auth-electron.md) (desktop bearer sign-in),
  [ADR 0090](0090-app-wide-markdown-scripts-kept-out-of-the-model.md) (scripts never reach the
  model), [ADR 0093](0093-the-account-is-optional.md) (the account is optional),
  [the profile portability exploration](../specs/2026-10-21-licensed-access-and-measurement/06-profile-portability.md).

## Context

The owner wants reusable preparation artifacts — profile instructions, checklists, reference notes
and app-wide scripts — available on a second Mac without copying files by hand. Those artifacts are
user content: a profile can hold a CV, an employer name or private instructions. Sessions, recaps,
transcripts, audio, screenshots, `history.md`, API keys and machine settings have different
privacy and conflict semantics and stay out of this first slice.

The backend moved to Convex (`apps/cloud`) behind the existing `askyui.app` proxy. Cloud Sync
needs an overt opt-in, a server that enforces ownership and optimistic concurrency, and a
fail-closed way to keep confidential profiles local.

## Decision

1. **Option B: Convex is the backend for Cloud Sync.** `apps/cloud/convex/sync.ts` stores synced
   documents in `syncDocuments` (keyed by `(userId, docId)` with `serverSeq` for cursor pulls,
   `contentHash` for optimistic concurrency, and soft-delete `deletedAt`) and per-user purge
   markers in `syncExclusions`. `syncMeta` holds a per-user monotonic sequence. The existing
   web-origin proxy, bearer auth and `deleteUserData` cascade delete cover the new tables. Ops
   endpoints (`/ops/v1/*`) never read or expose synced documents.
2. **Opt-in and bound to the account and deployment.** Cloud Sync is off by default. Its local
   state (`<userData>/sync-state.json`) is bound to `(userId, deploymentOrigin)`; switching account
   or deployment discards tracked documents, cursor, conflicts and the opt-in flag, so User A's
   files can never be uploaded under User B. Local files stay usable offline and turning sync off
   never deletes them.
3. **Slice 1 scope only:** `profile.md`, `checklist.md`, `context/*.md` notes and `scripts/*.md`.
   Never synced: sessions, recaps, meetings, `history.md`, audio, screenshots, `credentials.json`,
   Keychain session tokens, `settings.json` or window geometry. Scripts remain invisible to the
   model; only the explicitly allowlisted desktop sync adapter may import the scripts store.
4. **Fail-closed confidentiality.** Sync uses its own strict parser: unclosed or malformed
   frontmatter, or any `confidential` value other than an unambiguous `false` (for example `yes`,
   `true`, `1`), is treated as confidential and never uploaded. A `false -> true` transition posts
   a `syncExclusions` marker and hard-deletes that profile's remote documents **without** writing
   a delete tombstone, so a second Mac keeps its local profile and only stops syncing it.
5. **Stable IDs, atomic script renames and optimistic concurrency.** Documents carry stable
   `docId`s; scripts keep their `docId` across title renames (including case-only renames) and
   update `path` in one push. Pushes carry `baseHash`; a mismatch returns the remote document for
   conflict handling instead of overwriting it.
6. **Conflict copies stay outside `context/`.** Every loaded `context/*.md` in a profile reaches
   the model, so conflict copies are written to `<userData>/sync-conflicts/` and surfaced in
   Settings › Cloud Sync for resolution (keep this Mac or use remote). Untouched default seeds
   (`interview`, `meeting`) silently adopt the other Mac's version on first sync; deleting a seed
   records a local tombstone so bootstrap never resurrects it.
7. **No end-to-end encryption claim.** Traffic is HTTPS and Convex encrypts stored data at rest,
   but Yui can read synced documents while storing them. Neither the UI nor the privacy policy
   claims E2EE. Turning Cloud Sync off and deleting remote copies are separate controls.
8. **Locks and path safety.** Sync writes coordinate through the same per-folder locks as the IPC
   writers (`withProfileLock`, `withScriptsLock`). Paths from the server are validated against the
   same profile slug, note filename and script filename rules as the local stores, blocking
   traversal; pure diff/merge logic lives in `packages/overlay-core/src/sync-protocol.ts`.

## Alternatives rejected

- **Copying the whole `profiles/` folder or uploading `history.md`.** Rejected: `context/` and
  confidential material would ride along, and `history.md` entries are timestamp-keyed and would
  duplicate across Macs.
- **Using `frontmatter.ts`'s existing boolean parser for the confidentiality gate.** Rejected:
  it fails open on `confidential: yes` and unclosed frontmatter.
- **End-to-end encryption now.** Rejected for this slice: a real key lifecycle and recovery design
  is missing; HTTPS plus at-rest encryption is disclosed honestly instead.
- **A full profile sync with automatic last-writer-wins.** Rejected: divergent edits on two Macs
  would silently overwrite one another.

## Consequences

- The account is still optional (ADR-0093); Cloud Sync is available only while signed in.
- A new ADR/slice is needed for meetings, finalized sessions, recaps and local history rebuild
  (`step-10`); until then those remain Mac-local.
- If a synced profile is marked confidential, its remote copies are purged and pushes refused;
  another Mac's local copy remains but stops syncing that profile.
- Deleting a remote copy requires an explicit action separate from turning the switch off.

## What would reopen this

- The owner wants end-to-end encryption or zero-knowledge storage (needs key recovery design).
- Another Mac must keep syncing a profile after it was marked confidential.
- Ops or support needs to inspect synced user content.
