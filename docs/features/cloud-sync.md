---
title: Cloud Sync
description: Opt-in cross-Mac sync for profiles, checklists, profile notes and scripts through Convex.
lastVerified: 2026-12-30
paths:
  - apps/cloud/convex/sync.ts
  - apps/cloud/convex/schema.ts
  - apps/cloud/convex/lib/api/sync.ts
  - packages/overlay-core/src/sync-protocol.ts
  - apps/desktop/src/main/sync/sync-engine.ts
  - apps/desktop/src/main/sync/sync-state-store.ts
  - apps/desktop/src/main/sync/scripts-sync-adapter.ts
  - apps/desktop/src/renderer/src/features/settings/cloud-sync-settings.tsx
---

## What it does

Cloud Sync is off by default and copies `profile.md`, `checklist.md`, `context/*.md` notes and
`scripts/*.md` to Convex behind `askyui.app`'s proxy, so another Mac signed in to the same account
receives them. Local files stay the source of truth and work offline. Turning sync off keeps both
the local and the uploaded copies; deleting the remote copies is a separate control.

## How it works

1. The desktop sync engine reads the local files and pushes changes with the hash they were based
   on (`baseHash`), then pulls by a per-user sequence cursor.
2. Convex stores documents in `syncDocuments` (soft delete through `deletedAt`), purge markers in
   `syncExclusions` and the sequence in `syncMeta`. Account deletion removes all of them.
3. A hash mismatch returns the remote document instead of overwriting it. The conflict copy is
   written to `<userData>/sync-conflicts/` and resolved in Settings › Cloud Sync.
4. Never synced: sessions, recaps, meetings, `history.md`, audio, screenshots, `credentials.json`,
   Keychain session tokens, `settings.json`, window geometry and API keys.

## Decisions

- **Convex stores the synced documents:** the existing web-origin proxy, bearer auth and account
  deletion cascade cover the new tables. Ops endpoints never read them.
- **Opt-in and bound to `(userId, deploymentOrigin)`:** switching account or deployment discards
  the tracked documents, cursor, conflicts and opt-in, so one user's files are never uploaded
  under another.
- **Confidentiality fails closed:** unclosed or malformed frontmatter, or any `confidential` value
  other than an unambiguous `false`, is never uploaded. A `false` to `true` change purges the
  profile's remote documents without a delete tombstone, so other Macs keep their local copy.
  _Rejected:_ the general boolean parser in `frontmatter.ts`, which fails open. _Reopen when:_
  another Mac must keep syncing a profile marked confidential.
- **No end-to-end encryption claim:** traffic is HTTPS and Convex encrypts at rest, but Yui can
  read what it stores, and neither the UI nor the privacy policy says otherwise. _Rejected:_
  end-to-end encryption without a key recovery design. _Reopen when:_ the owner wants
  zero-knowledge storage.
- **Selected files with conflict copies, not a folder upload:** _Rejected:_ copying `profiles/`
  or `history.md` (confidential notes ride along, history entries duplicate) and last-writer-wins
  (divergent edits overwrite one another).
- **Conflict copies stay outside `context/`:** every loaded `context/*.md` reaches the model.
- **Stable document ids:** a script keeps its `docId` across renames. Untouched default profile
  seeds adopt the other Mac's version on first sync, and a deleted seed is not recreated.

## Gotchas

- **Scripts stay invisible to the model:** only the allowlisted sync adapter may import the
  scripts store.
- **Sync writes take the same folder locks as the IPC writers** (`withProfileLock`,
  `withScriptsLock`), and server paths pass the local slug and filename rules.
- **Not verified live:** sync between two Macs against a real Convex deployment has not been run.
