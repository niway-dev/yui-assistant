---
paths: [packages/**/*.ts, packages/**/*.tsx, apps/**/*.ts, apps/**/*.tsx]
---

Before modifying an existing feature, read its current documentation, and update it in the same
change if the behaviour moves (see "Docs track the code" in the root `CLAUDE.md`).

For `apps/desktop` and `packages/overlay-core` (the overlay product):

1. Find the stage in `apps/documentation/src/content/docs/desktop/flow/` — `index.mdx` maps the
   surfaces and links every stage page (onboarding, home, profiles, scripts, live-session, panel,
   ending-a-session, call-replay, settings). Read only the page for the stage you are changing.
2. For the transcription or reasoning pipeline, read the matching `desktop/*.mdx` reference page.
3. Read the ADRs those pages cite. Respect their decisions; if the change contradicts one, say so
   and follow the ADR's reopen condition instead of silently diverging.

For any feature with a page in `apps/documentation/src/content/docs/features/` (web, API, desktop
or CI; on trial since 2026-10-19):

1. Read `features/index.mdx` for the list, then the one feature doc that matches.
2. Read only the paths its "Where it lives" table names, and the ADRs it links.
3. In the same change, rewrite the sections that moved and set `lastVerified` to today. Follow the
   `feature-docs` skill's format and its 100-line budget.
