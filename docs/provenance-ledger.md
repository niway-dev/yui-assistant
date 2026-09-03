# Provenance ledger

Opened Phase 0 (2026-09-03), per `docs/execution-plan.md` §9 and
`docs/adr/0002-clean-room-policy.md` rule 6. One row per initial package and per
third-party dependency of consequence to the desktop overlay product. Completed
before the first external binary release — see the attestation at the bottom.

| Package / component                   | Source                                                              | Licence     | Independently implemented or copied under licence | Reviewer | Date               |
| ------------------------------------- | ------------------------------------------------------------------- | ----------- | ------------------------------------------------- | -------- | ------------------ |
| `apps/desktop` (overlay product)      | Specification `09` in full                                          | Proprietary | Independently implemented                         | —        | Phase 1+           |
| Overlay core domain package (Phase 5) | Specification `09` §3–§7, `03-decisions.md`                         | Proprietary | Independently implemented                         | —        | Phase 5            |
| Kaipu permission subsystem            | `kaipu-record-monorepo` `src/main/permissions.ts`                   | MIT         | Copied under licence, notices retained (ADR-0005) | —        | Phase 4            |
| Kaipu global-shortcut subsystem       | `kaipu-record-monorepo` `src/main/shortcuts/global-shortcuts.ts`    | MIT         | Copied under licence, notices retained (ADR-0005) | —        | Phase 3            |
| `@invisible-assistant/i18n`           | This repository (already existed for `apps/desktop`'s Todo example) | Proprietary | Independently implemented, pre-existing           | —        | Phase 1 (ADR-0004) |
| `@invisible-assistant/tokens`         | This repository (already existed)                                   | Proprietary | Independently implemented, pre-existing           | —        | Phase 1            |
| Electron `44.1.1`                     | electronjs.org                                                      | MIT         | Vendor dependency, unmodified                     | —        | Phase 0            |
| `electron-vite`, `electron-builder`   | electron-vite.org, electron.build                                   | MIT         | Vendor dependency, unmodified                     | —        | Phase 0/1          |
| TanStack AI (exact version TBD)       | tanstack.com                                                        | MIT         | Vendor dependency, unmodified                     | —        | Phase 8            |

Rows are added as each phase lands; "Reviewer" and "Date" are filled when the
corresponding PR merges, not when the row is opened.

## Attestation

**Not yet recorded.** Required before the first external binary release
(Phase 10): a statement that no code from `cheating-daddy-cris` or
`sohzm/cheating-daddy` is included in this application, reviewed against
`docs/adr/0002-clean-room-policy.md`.
