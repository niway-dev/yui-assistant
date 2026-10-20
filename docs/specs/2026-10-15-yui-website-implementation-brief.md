# Yui website — Home and Features implementation brief

> **Home superseded in part (2026-10-18).** Home was rebuilt to "Web 1 Home v2" with pricing, and
> `SITE_URL` is now `https://askyui.app` ([archived "Public site: Home v2, pricing and the
> askyui.app domain" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#public-site-home-v2-pricing-and-the-askyuiapp-domain-2026-10-18)). The no-verified-download CTA rules, the selector contract and Features stand.

> **Implemented (checked 2026-10-16).** Home and Features shipped in `apps/web-hono`
> ([archived "Public site: focused Home and a Features page" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#public-site-focused-home-and-a-features-page-2026-10-15), 2026-10-15), under
> ADR-0029. The status line below ("not implemented") is stale; read this as the design record.

**Date:** 2026-10-15  
**Status:** implementation handoff; website changes are not implemented by this document.  
**Scope:** bounded extension of the existing public website, reusing ADR-0029.  
**Companion:** [Page copy and placement](2026-10-15-yui-website-copy.md).

## Summary (one minute)

Present Yui as a desktop assistant that helps during conversations and with selected screen content. Show its breadth through four use cases, while keeping Home focused on the core value. Add a separate Features page with the complete customer-facing capability catalog and clear operating conditions. Preserve the current English/Spanish site and its existing visual identity.

| Decision                                                                        | Why                                                                            | Owner / status                                  | ADR         |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------- | ----------- |
| Home highlights core capabilities; Features holds the detailed catalog          | Show breadth without a long, heavy Home                                        | User / confirmed                                | Reuses 0029 |
| Use a scenario selector on Home                                                 | Let visitors recognize their own situation                                     | User / confirmed                                | None        |
| Four scenarios: interviews, team meetings, clients and sales, screen assistance | Distinguish overlapping meeting categories and expose visual assistance        | Agent / working default based on the discussion | None        |
| Selector changes marketing examples, not desktop settings                       | Existing capabilities are shared; dedicated product modes were not established | Agent / scope boundary                          | None        |
| Extend the current prerendered public routes in `apps/web-hono`                 | Follow the existing website implementation                                     | Existing project decision                       | Reuses 0029 |
| Keep EN/ES copy, with exact placement and destinations                          | Make the brief executable without inventing content                            | Existing locale support / agent recommendation  | Reuses 0004 |

**Open questions:** real download destination and release requirements; production domain; whether generic meetings also means classes or personal conversations; evidence for capture protection across specific sharing tools. Safe defaults are specified below; none blocks building a preview.

**Out of scope:** desktop changes, new AI modes, backend/auth changes, pricing or billing, waitlist infrastructure, separate use-case pages, new integrations, production deployment, commits or PR publication without a request.

## Intent and source of authority

The owner asked to maximize the visible value of Yui, show different interaction scenarios through a selector, and produce two documents for Claude Code: an implementation brief and page-by-page copy with content and placement. The owner explicitly requested a Features page so Home can focus on major/core features and remain fast.

This document owns behavior, scope, evidence boundaries and acceptance criteria. The companion owns exact visible EN/ES text, section order, placement and example contents. When the current app cannot support a claim, change the draft claim rather than expanding the desktop product to make marketing true.

The four scenario labels are a working editorial default, not four newly approved product modes. The distinction between general meetings and work meetings remained unresolved; team meetings versus client calls is the default separation. Do not add classes, healthcare, legal, or other verticals without discussing the intended audience.

## Repository baseline and reading order

1. `CLAUDE.md` and `docs/adr/0029-web-hono-serves-the-landing.md`.
2. This brief, then the companion copy document.
3. `apps/web-hono/src/components/landing/landing-page.tsx` and its components.
4. `apps/web-hono/src/routes/{index,en,es,__root}.tsx`.
5. `apps/web-hono/src/lib/{locale-routing,seo}.ts`, `src/config.ts`, and `vite.config.ts`.
6. `packages/i18n/messages/{en,es}.json`, especially `landing`.
7. Feature evidence below before changing any capability claim.

Verified by source inspection in this conversation:

- Home currently renders ten sections through `LandingPage` and has no scenario selector or dedicated Features page in that composition.
- `/`, `/en`, and `/es` are explicitly prerendered. Auth/todos belong to a separate pathless app layout, per ADR-0029.
- `otherLocalePath()` currently returns only `/en` or `/es`; it will lose the Features path unless extended.
- `landingHead()` currently supports only Home canonical paths and metadata.
- `DOWNLOAD_URL` is `#download`; `SITE_URL` is `https://yui.example.com`. These are not verified public download/domain destinations.
- The current landing includes a PDF example, unconditional capture-protection language, and beta pricing language. Their presence in copy is not product evidence.

No live application, provider, download, production page, or performance test was run for this documentation. Older source comments can be stale; use executable behavior and current configuration when they disagree.

## Page architecture and routes

| Page     | English                        | Spanish        | Purpose                                            |
| -------- | ------------------------------ | -------------- | -------------------------------------------------- |
| Home     | `/en`, with existing `/` alias | `/es`          | Explain the value and show scenarios               |
| Features | `/en/features`                 | `/es/features` | Explore every supported customer-facing capability |

Add `/features` as an English alias, canonical to `/en/features`, matching the existing root Home convention. Explicitly prerender all six paths. Keep `crawlLinks: false` and `autoStaticPathsDiscovery: false`; do not accidentally prerender authenticated/template routes.

All public routes remain siblings of the auth-bearing layout. No public-page loader should fetch a session, profile, transcript, API key, or model response. The marketing selector runs entirely on static examples.

The language switch preserves page identity: `/es/features` ↔ `/en/features`, `/features` → `/es/features`. Preserve a fragment when the destination page has that same section ID. Home's `/` canonical remains `/en`; Features gets its own title, description, canonical, OG URL and reciprocal language alternates. Replace the placeholder domain only with an owner-supplied or independently verified destination.

## Information hierarchy

### Home

1. H0: shared navigation.
2. H1: concise hero and a single lightweight representative product visual.
3. H2: four-scenario selector, the primary explanatory section.
4. H3: three core capabilities and a link to the full Features catalog.
5. H4: three-step workflow; no repeated giant demo.
6. H5: short processing/control explanation linking to Features.
7. H6: truthful availability/download CTA.
8. G1: shared footer.

### Features

1. F0: introductory hero; smaller than Home, no autoplay media.
2. F1: category index with six anchor links.
3. F2: conversation and transcription.
4. F3: answers and reasoning.
5. F4: visual assistance.
6. F5: preparation and personal context.
7. F6: desktop workflow.
8. F7: models, processing and storage.
9. F8: concise FAQ covering boundaries and requirements.
10. F9: shared availability/download CTA.
11. G1: shared footer.

“All features” means the supported customer-facing catalog, not every internal reliability mechanism, preference, model ID or roadmap idea. The copy document assigns a card to each capability in this scope. Additional discoveries must pass the same evidence check before being added.

## Scenario selector contract

- Section ID: `use-cases`; default selected scenario: `interviews`.
- Four tabs, in order: `interviews`, `meetings`, `clients`, `screen`.
- Changing tabs updates the heading, supporting copy, three benefits and the scene. Do not rotate automatically or alter the entire page theme.
- Desktop: tabs above a two-column panel; explanatory text left, illustrative scene right. Give the scene stable dimensions to prevent layout jumps.
- Mobile: four visible choices in a two-by-two layout; heading and body, scene, then benefits. Avoid hiding a category in a horizontal scroller.
- Use accessible tab semantics, an associated tab panel, arrow-key navigation, Home/End behavior, visible focus and an exposed selected state. Selecting a tab must not move keyboard focus into the panel.
- All four scenarios are named in the server-rendered selector. The default scene and a complete useful Home are present without interaction; do not require JavaScript to understand the basic product.
- Label every fabricated answer scene “Illustrative example” / “Ejemplo ilustrativo.” Never present these as recordings, customer testimonials, benchmarks or output observed in this session.
- Include the local example facts specified in the companion: a pricing answer must have matching source notes; a recap must have matching conversation excerpts.
- The screen example does not silently attach the conversation. The client example explicitly uses a contextual question with notes.
- No AI calls, transcript capture, screen capture permissions or microphone requests on the website.

## Visual direction and placement

Retain the current Yui mascot, typography and magenta/violet identity unless the owner separately approves a rebrand. Improve hierarchy through spacing and composition rather than adding more effects. Product visuals should show an identifiable task, a short request and a readable answer.

- Wide screens: centered content with a shared maximum width; generous gutters; two-column hero and scenario panels; three core cards in one row.
- Small screens: one-column content, normal reading order, readable text and full-width practical CTAs. Features cards become one column; its category index stays in normal flow.
- Features: two-column cards on desktop, grouped under descriptive headings; use small illustrations only where they explain behavior. Do not repeat Home's full-size scenes under every card.
- Navigation: brand left; page/section links center; locale switch and primary CTA right. Mobile must expose Home, Features, locale and the primary action through a compact accessible navigation, with no hover-only controls.
- Footer: brand and short descriptor left; Home, Features and processing links right; copyright below.
- No fake logos, customer counts, unsupported speed figures, star ratings or fabricated testimonials.

## Capability evidence and wording boundaries

The files below were inspected in this conversation unless marked carried over. They establish code capability, not production availability or measured quality.

| Capability                                                         | Source                                                                                               | Marketing boundary                                                                                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Microphone/system-audio transcription                              | `apps/desktop/src/main/transcription/transcription-service.ts`                                       | Describe two audio sources, not identification of every participant by name                                                         |
| Assistance, technical answers, spreadsheet briefing, draft replies | `packages/overlay-core/src/core-instructions.ts`, action constants and task rules                    | Model instructions express intended behavior; no guaranteed correctness or instant response                                         |
| Contextual questions versus screen-only assistance                 | `apps/desktop/src/shared/source-policy.ts`, `resolveSourcePolicy`                                    | Context Ask can use notes/conversation/image; Analyze Screen excludes notes and transcript; Assist excludes images                  |
| Profiles, notes, instructions, checklist                           | `packages/overlay-core/src/profile.ts`; `apps/desktop/src/main/ipc/profiles.ipc.ts`                  | Confirmed notes are Markdown; do not depict PDF/Excel ingestion or automatic file indexing                                          |
| Structured recap                                                   | `packages/overlay-core/src/recap.ts`; `apps/desktop/src/main/ipc/recap.ipc.ts`                       | User-requested summary, agreements, open points, next steps; not automatic task execution                                           |
| Explanation of an answer                                           | `EXPLAIN_INSTRUCTION` in `core-instructions.ts`; explain source policy                               | Explain the prior solution; do not promise source citations or executed code                                                        |
| Desktop actions                                                    | `apps/desktop/src/shared/types/shortcuts.ts`, `SHORTCUT_ACTIONS`                                     | Capture, panel, positioning and answer navigation are defined; verify their current UI wiring before showing exact key combinations |
| Local and cloud reasoning                                          | `apps/desktop/src/main/ai/reasoning-provider.ts`; `packages/overlay-core/src/reasoning-selection.ts` | Supported choices include Gemini, OpenAI, Anthropic and local reasoning; availability requires configuration                        |
| Local image compatibility                                          | `apps/desktop/src/main/reasoning/local-provider.ts`, image rejection branch                          | Never promise local vision for text-only models                                                                                     |
| Profile/session storage                                            | `profile.ts`; session-store usage in `apps/desktop/src/main/ipc/session.ipc.ts`                      | Local files do not imply that cloud requests keep content on-device                                                                 |
| Capture protection                                                 | `apps/desktop/src/main/overlay/content-protection-gate.ts`                                           | Gate enables protection; real sharing-tool effectiveness needs separate proof                                                       |
| Session controls and review UI                                     | Carried over from the previous feature inventory and the [progress log][pl]                          | Recheck current start/pause/resume, saved-session and checklist UI before release; do not infer a usable feature from a type alone  |

[pl]: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md

### Claims to omit or qualify

- No “undetectable,” “invisible everywhere,” “never leaves your Mac,” “perfect recall,” “instant answers,” or guaranteed interview outcomes.
- No public price, free-forever, unlimited-usage or beta-free claim without owner confirmation of the offer. Third-party API usage may have costs.
- Do not claim `.pdf`, `.xlsx`, calendar, CRM, Zoom/Meet/Teams integrations merely because corresponding content can appear on screen or audio can be captured.
- Analyze visible spreadsheet cells, not hidden sheets, the whole workbook or formulas that are not visible.
- Do not promote automatic proactive suggestions, multiple-image task workspaces, semantic search across all previous meetings, autonomous actions or custom action builders as shipped.
- Do not claim named speaker diarization from microphone/system separation.
- Keep capture protection out of the core promise. Publish the conditional FAQ copy only after checking the real UI/build; stronger claims require a documented application/OS capture matrix.

## CTA and availability behavior

The current download anchor is not a download. Use one consistent state for navigation, hero and closing CTAs on both pages:

1. **Verified downloadable build:** label “Download for Mac” / “Descargar para Mac”; point directly to the verified release destination. Show only requirements checked against that artifact. The draft currently targets Apple silicon as the existing site's audience, not a verified release promise.
2. **No verified build (current safe default):** primary navigation/hero link says “See how Yui works” / “Ver cómo funciona”; target Home `#use-cases`. Closing copy says public download is not yet available and links to useful page content. Never link a download button back to itself.

Do not invent a waitlist form, email address, video URL, release date or external demo link. When a real demo exists, it can replace the illustrative visual with a click-to-play recording and an accurate label.

## Performance requirements

The Home/Features split improves editorial focus; it does not by itself make Home fast. Implement and measure these constraints:

- Keep Features components and any large visual assets out of Home's eager import path. Inspect the production build and network panel; do not assume routes automatically solve bundle sharing.
- Keep Home to one visible scenario scene at a time. Static text can be shared; avoid mounting four animation/video players behind hidden tabs.
- Use HTML/CSS for illustrative transcripts, cards and answers when adequate. No new animation library, WebGL scene or heavy chart dependency for these examples.
- No autoplay video, embedded video player or third-party widget on initial load. Load any real video only after an explicit request; use a sized poster first.
- Eager-load only the actual above-the-fold image if there is one. Lazy-load below-fold images, with explicit dimensions and responsive sizes.
- Respect reduced motion. Avoid per-character typewriter loops and perpetual attention-grabbing effects.
- Reuse the existing fonts; do not add font families. Reserve media/panel space to prevent layout shifts.
- Do not preload the entire Features media catalog from Home or via broad route prefetch settings.
- Record a before/after production-build Home measurement under the same mobile throttling settings: transferred JS, image bytes, request count, LCP, CLS and a trace of selector interaction. Targets: LCP ≤ 2.5 s and CLS ≤ 0.1 in that lab setup. These are acceptance targets, not measured results or public claims. Field INP requires real traffic; do not report a lab score as field evidence.
- If a target fails, report the actual value and bottleneck. Do not mark performance complete because the page was split or because Lighthouse ran.

## Implementation sequence for Claude Code

1. Re-read repository state and relevant instructions; preserve unrelated changes.
2. Confirm this scope and use the safe defaults above for unresolved release details.
3. Inventory the current UI assets and capture the Home performance baseline.
4. Add public Features routes, locale-aware navigation, page-specific metadata and the explicit prerender paths following the existing TanStack Start pattern.
5. Implement Home sections H0–H6 and the four-scenario selector with the companion copy.
6. Implement Features F0–F9, its category anchors, and shared footer. Reuse the catalog text rather than creating a second long Home catalog.
7. Add localized strings through the existing i18n package. Do not leave public English strings embedded in otherwise Spanish UI.
8. Check each claimed feature against current desktop behavior; revise or hold any unsupported card. Record unresolved release/capture details in the implementation handoff.
9. Verify routes, accessibility, responsive layout, CTA truthfulness and performance.

### Checks and acceptance

Run from the repository root as appropriate for the eventual implementation:

```sh
bun run build --filter='@invisible-assistant/*'
bun run --cwd apps/web-hono check-types
bun run --cwd apps/web-hono test
bun run --cwd apps/web-hono build
bun run verify
```

Read the current root scripts before running: at authoring time `verify` includes lint, format, package builds, type checks and tests. It is not a browser/performance check and does not replace the web production build.

Meaningful automated coverage should exercise Features path preservation when switching language; page-specific canonical/alternate URLs; selector activation and keyboard behavior; and correct CTA destinations in the configured release state. Avoid snapshotting paragraphs merely to mirror this document.

Manual acceptance:

- Every page works by direct navigation in both languages, including the two unprefixed English aliases.
- Build output contains the six explicit public pages and does not prerender auth/todos.
- Each Home scenario tells a different story; the four labels remain discoverable on mobile.
- Without interactive behavior, the default content still explains the product and Features still exposes its catalog.
- Every button and anchor has a real destination; no download claim points to a scroll anchor.
- English/Spanish text fits at narrow mobile width, at desktop width and with text zoom; focus order matches reading order.
- No request to the auth/session backend or AI provider is triggered by viewing public pages or changing scenarios.
- Features cards preserve their local/cloud, context and model-compatibility conditions.
- Performance evidence includes the measurements above and outstanding gaps, not a generic “fast” verdict.

## Review priorities and unresolved evidence

1. Attack overclaims first: local vision, universal invisibility, file import, full-session recall, named speakers and guaranteed results.
2. Check that illustrative examples supply every factual input used in their answers.
3. Verify that Features links do not reset to Home when changing language.
4. Inspect whether inactive scenarios or Features assets inflate the initial Home load.
5. Validate current desktop UI for session controls/checklists/history before publishing those carried-over capabilities.

These are review starting points, not the limits of review. The owner's Home/Features split and use-case selector are settled scope; implementation details and the four labels remain editable recommendations.

## Ready-to-paste implementation prompt

```text
Implement Yui's public website update in this repository using:

- docs/specs/2026-10-15-yui-website-implementation-brief.md
- docs/specs/2026-10-15-yui-website-copy.md

Read CLAUDE.md and ADR-0029 first. The brief owns behavior, scope, evidence
boundaries and acceptance; the copy document owns exact EN/ES copy and placement.

Deliver a focused Home with the four-scenario selector and a separate complete
Features page. Use apps/web-hono and the current design identity/i18n patterns.
These are marketing scenarios, not new desktop modes. Use the documented safe
CTA state until a real download destination is verified. Preserve the current
auth/API separation and explicit prerendering strategy.

Inspect current desktop behavior before publishing claims. Do not add product
capabilities to justify marketing copy. Keep illustrative answers labeled.
Validate both languages, all routes, selector accessibility, mobile layout,
metadata and before/after Home performance. Report what was actually measured,
what remains unverified and any copy changed because evidence did not support it.

Do not deploy, commit, push or open a PR unless separately requested.
```
