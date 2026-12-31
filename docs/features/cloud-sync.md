---
title: Cloud Sync
description: Opt-in cross-Mac sync for profiles, scripts, meetings, finalized sessions and recaps through Convex.
lastVerified: 2026-12-30
paths:
  - apps/cloud/convex/sync.ts
  - apps/cloud/convex/schema.ts
  - apps/cloud/convex/lib/api/sync.ts
  - packages/overlay-core/src/sync-protocol.ts
  - packages/overlay-core/src/session-sync.ts
  - packages/overlay-core/src/history-rebuild.ts
  - apps/desktop/src/main/sync/sync-engine.ts
  - apps/desktop/src/main/sync/sync-state-store.ts
  - apps/desktop/src/main/sync/scripts-sync-adapter.ts
  - apps/desktop/src/main/session/session-manager.ts
  - apps/desktop/src/main/call-recap/call-recap-runner.ts
  - apps/desktop/src/renderer/src/features/settings/cloud-sync-settings.tsx
---

## What it does

Cloud Sync is off by default and copies selected files to Convex behind `askyui.app`'s proxy, so
another Mac signed in to the same account receives them. Local files stay the source of truth and
work offline. Turning sync off keeps both the local and the uploaded copies; "Delete synced data on
server" empties the account's synced documents and blobs.

It syncs `profile.md`, `checklist.md`, `context/*.md` notes, `scripts/*.md`,
`meetings/<slug>/meeting.md` and one bundle per closed call (`session.json`, `digest.md`,
`checklist.json`, `recaps/v*.json`, plus `events.jsonl` as a `_storage` blob up to 16 MiB). Only a
call whose digest and recap are terminal (`complete`, `refused`, `failed` or not requested) is
pushed; active calls and open resumed parts stay local.

It never syncs audio, screenshots, `history.md`, `credentials.json`, Keychain session tokens,
`settings.json`, window geometry or API keys.

## How it works

- The engine pushes changes with the hash they were based on (`contentHash` concurrency) and pulls
  by a per-user sequence cursor. Documents are capped at 512 KiB; blob ownership is in `syncBlobs`.
- A conflict is per document (a session bundle is one). The copy goes to
  `<userData>/sync-conflicts/` and is resolved in Settings › Cloud Sync. Recap-only divergences
  merge: entries carry device-scoped ids and colliding version numbers are renumbered.
- A pulled session is written to a hidden sibling directory, its `transcript.md` regenerated, then
  renamed into place, so a half-pulled session is never read. Each Mac rebuilds `history.md` from
  completed digests, ordered by `startedAt` then `sessionId`, keeping the last 20 entries.
- `session.json` carries `ownerDeviceId`. Another Mac does not resume or retry that session's
  digest or recap (resume on start, "Summarize again" and the failed-summary retry), so it is not
  charged twice. A continued call keeps the old remote copy until that Mac closes the new part.

## Decisions

- **Convex stores the synced data:** the existing web-origin proxy, bearer auth and account
  deletion cascade cover it. Ops endpoints never read it.
- **Opt-in and bound to `(userId, deploymentOrigin)`:** switching account or deployment discards
  tracked documents, cursor, conflicts and opt-in, so one user's files never upload under another.
- **Confidentiality fails closed:** unclosed or malformed frontmatter, or any `confidential` value
  other than an unambiguous `false`, is never uploaded. A session is excluded when its recorded
  flag is true or its profile is confidential now. Marking a synced profile confidential purges its
  remote documents and blobs without a delete tombstone, so other Macs keep their local copy.
  _Rejected:_ the parser in `frontmatter.ts`, which fails open. _Reopen when:_ another Mac must
  keep syncing a profile marked confidential.
- **No end-to-end encryption claim:** traffic is HTTPS and Convex encrypts at rest, but Yui can
  read what it stores. _Rejected:_ encryption without a key recovery design. _Reopen when:_ the
  owner wants zero-knowledge storage.
- **Selected files with conflict copies:** _Rejected:_ copying `profiles/` or `history.md`
  (confidential notes ride along, history entries duplicate) and last-writer-wins (divergent edits
  overwrite one another).
- **Conflict copies stay outside `context/`:** every loaded `context/*.md` reaches the model.
- **Stable document ids:** a script keeps its `docId` across renames. Untouched default profile
  seeds adopt the other Mac's version on first sync, and a deleted seed is not recreated.

## Gotchas

- **Scripts stay invisible to the model:** only the allowlisted sync adapter may import the
  scripts store.
- **Sync writes take the same folder locks as the IPC writers**, and server paths pass the local
  slug and filename rules.
- **Editing metadata after close** (for example speaker labels) pushes a normal session update; a
  concurrent edit on another Mac is one session conflict, never a partial file.
- **Purge is profile-wide:** the server deletes every session under `sessions/<profileSlug>/`.
  The `syncExclusions` marker lasts until "Delete synced data on server" or account deletion.
- **Tests:** `sync-sessions.test.ts` and `sync-api.test.ts` (Convex), `session-sync.test.ts` and
  `sync-engine.test.ts` (desktop), `sync-protocol.test.ts` and `history-rebuild.test.ts`.
- **Not verified live:** two-Mac sync against a real Convex deployment has not been run.
