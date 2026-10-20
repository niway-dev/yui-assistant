# Architecture decision records

One row per ADR, so the state of every decision can be read without opening 55 files. The ADR's
own **Status** line is authoritative; this index summarises it and must change in the same PR
(see "Docs track the code" in the root `CLAUDE.md`).

**State** means:

- **In force**: accepted, and the code does what it says.
- **In force, gap**: accepted, but a named part is not built or never verified.
- **Amended**: still in force, but a later ADR or a dated Amendment changed some of its facts.
- **Superseded**: replaced; kept as the record of why.
- **Proposed**: designed, not built.

Last checked against `main`: 2026-10-16.

| ADR                                                                            | Decision                                                            | Area          | State                                                               |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------- |
| [0001](0001-desktop-app.md)                                                    | A local-first Electron app in the template                          | Platform      | Amended (template Todo/SQLite parts gone)                           |
| [0002](0002-clean-room-policy.md)                                              | Clean-room policy for the desktop overlay                           | Process       | In force                                                            |
| [0003](0003-overlay-stack-and-electron-pin.md)                                 | Stack and Electron pin                                              | Platform      | Amended by 0020, 0021, 0029                                         |
| [0004](0004-locale-i18n-from-the-start.md)                                     | i18n from the start                                                 | UI            | In force                                                            |
| [0005](0005-kaipu-reuse-approval.md)                                           | Kaipu reuse approval (two subsystems)                               | Process       | Amended by 0061                                                     |
| [0006](0006-no-data-import-start-clean.md)                                     | Start clean, no automatic data import                               | Data          | In force                                                            |
| [0007](0007-prompt-caching-verify-dont-assume.md)                              | Verify prompt caching; do not assume it                             | Reasoning     | In force, gap (never run; no OpenAI/Anthropic check)                |
| [0008](0008-debug-capture-visibility-toggle.md)                                | Debug toggle that suspends content protection                       | Privacy       | In force                                                            |
| [0009](0009-emergency-erase-dropped-for-now.md)                                | Drop the emergency-erase shortcut                                   | UI            | Amended (set cut to three, 0049)                                    |
| [0010](0010-tanstack-hotkeys-for-shortcut-recording.md)                        | TanStack Hotkeys for shortcut recording only                        | UI            | In force                                                            |
| [0011](0011-macos-system-audio-under-screen-recording.md)                      | macOS system audio under Screen Recording                           | Capture       | In force                                                            |
| [0012](0012-local-runtime-binaries.md)                                         | Local runtime binaries from pinned sources                          | Engines       | Amended by 0024, 0025                                               |
| [0013](0013-observability-and-opt-in-telemetry.md)                             | Local logging; telemetry off until asked for                        | Observability | In force, gap (block B telemetry not built)                         |
| [0014](0014-request-owned-local-reasoning.md)                                  | Request-owned local reasoning                                       | Reasoning     | Amended by 0015, 0024, 0025                                         |
| [0015](0015-qwen-tiered-local-reasoning-models.md)                             | Qwen3.5 tiered local reasoning models                               | Reasoning     | Amended by 0060                                                     |
| [0016](0016-silero-vad-gate-in-whisper-server.md)                              | Silero VAD gate in whisper-server                                   | Transcription | Superseded by 0025                                                  |
| [0017](0017-two-local-transcription-engines.md)                                | Two local transcription engines                                     | Transcription | Superseded by 0025                                                  |
| [0018](0018-settings-are-remembered-and-owned-by-main.md)                      | Settings are remembered, and main owns them                         | Settings      | Amended (more modes and settings since)                             |
| [0019](0019-a-digest-resolves-against-its-own-session.md)                      | A digest resolves against its own session                           | Session       | In force                                                            |
| [0020](0020-ci-tiers-verify-on-pr-desktop-suite-on-main.md)                    | CI tiers                                                            | CI            | Amended by 0021 (decision 1), 0057 (decision 4)                     |
| [0021](0021-local-first-verification-with-cloud-release-gates.md)              | Local-first verification, cloud gate at release                     | CI            | Amended by 0057 (decisions 5 and 6 superseded)                      |
| [0022](0022-parakeet-v3-multilingual-checkpoint.md)                            | Parakeet ships the v3 multilingual checkpoint                       | Transcription | Amended by 0025 ("Whisper stays" overtaken)                         |
| [0023](0023-per-token-confidence-filter.md)                                    | Parakeet's per-token confidence is the speech gate                  | Transcription | In force                                                            |
| [0024](0024-engines-ship-inside-the-app.md)                                    | Engines ship inside the signed app                                  | Engines       | In force, gap (no signed build run; sherpa checksum)                |
| [0025](0025-one-transcription-engine.md)                                       | One transcription engine: Whisper is removed                        | Transcription | In force                                                            |
| [0026](0026-gemini-default-model-follows-provider-retirement.md)               | Gemini default model and thinking knob                              | Reasoning     | Amended by 0039                                                     |
| [0027](0027-provider-errors-logged-raw-shown-friendly.md)                      | Provider errors logged raw, shown friendly                          | Reasoning     | In force                                                            |
| [0028](0028-yui-display-name-keeps-data-identity.md)                           | The assistant is called Yui; on-disk identity stays                 | Product       | In force                                                            |
| [0029](0029-web-hono-serves-the-landing.md)                                    | `apps/web-hono` serves the landing site                             | Web           | Amended by 0055, 0063                                               |
| [0030](0030-openai-as-a-direct-reasoning-provider.md)                          | OpenAI as a direct reasoning provider                               | Reasoning     | Amended (default is now `gpt-6.1-sol`)                              |
| [0031](0031-anthropic-as-a-third-reasoning-provider.md)                        | Anthropic as a third reasoning provider                             | Reasoning     | In force (not exercised live)                                       |
| [0032](0032-interrupted-answers-are-kept.md)                                   | An interrupted answer is kept                                       | Ask           | In force                                                            |
| [0033](0033-ask-terminal-event-after-persistence.md)                           | One terminal event per Ask, after persistence                       | Ask           | In force                                                            |
| [0034](0034-provider-stream-terminal-contract.md)                              | The provider stream names the model and how it ended                | Reasoning     | In force                                                            |
| [0035](0035-transcription-health-is-always-visible.md)                         | Transcription health is one visible state                           | Transcription | In force                                                            |
| [0036](0036-supervised-engine-inside-a-session-run.md)                         | The engine child is supervised and restarted                        | Transcription | In force                                                            |
| [0037](0037-lost-audio-is-a-transcript-gap.md)                                 | Lost audio becomes a gap event                                      | Transcription | In force                                                            |
| [0038](0038-the-chosen-provider-is-the-only-provider.md)                       | The chosen provider is the only one called                          | Reasoning     | In force                                                            |
| [0039](0039-gemini-default-returns-to-gemini-3-8-flash.md)                     | Gemini default is `gemini-3.8-flash`, Flash-Lite fallback           | Reasoning     | In force                                                            |
| [0040](0040-effort-and-time-budgets-per-request-kind.md)                       | Effort and time budgets per request kind                            | Reasoning     | Proposed                                                            |
| [0041](0041-usage-is-billed-totals-summed-per-run.md)                          | Usage is billed totals, summed per run                              | Reasoning     | In force                                                            |
| [0042](0042-meeting-threads-own-conversation-memory.md)                        | Meeting threads own conversation memory                             | Memory        | Proposed; partly superseded by 0048                                 |
| [0043](0043-assistant-styles-separate-from-threads.md)                         | Assistant styles are separate from threads                          | Memory        | Superseded by 0048                                                  |
| [0044](0044-explicit-profile-to-thread-migration.md)                           | Explicit, previewed profile-to-thread migration                     | Memory        | Mapping superseded by 0048                                          |
| [0045](0045-notes-stay-with-the-session-memory-changes-only-through-review.md) | Notes stay with the session; memory changes through review          | Memory        | Proposed; clarified by 0048                                         |
| [0046](0046-website-accounts-on-better-auth-and-neon.md)                       | Website accounts on better-auth and Neon                            | Web           | Amended (0052–0054; email: 0056; no password: 0058; GitHub, tokens) |
| [0047](0047-overlay-windows-drop-the-os-glass-material.md)                     | Overlay and main windows drop the OS glass material                 | UI            | In force                                                            |
| [0048](0048-profiles-are-reusable-help-threads-own-continuity.md)              | Profiles are reusable help; threads own continuity                  | Memory        | Accepted direction; not implemented                                 |
| [0049](0049-three-global-shortcuts.md)                                         | Three global shortcuts; the rest removed until needed               | UI            | In force                                                            |
| [0050](0050-history-threads-v0-group-calls-without-memory.md)                  | History threads v0: group calls, no memory                          | Storage       | In force (storage, IPC and History UI)                              |
| [0051](0051-desktop-account-via-browser-sign-in.md)                            | Desktop account signs in through the browser                        | Web           | Amended by 0054 (accepted) and 0059 (real flow, Better Auth plugin) |
| [0052](0052-polar-billing-behind-a-port.md)                                    | Polar sells the subscription; the gateway owns the question balance | Billing       | Proposed                                                            |
| [0053](0053-launch-pricing-and-question-allowance.md)                          | Launch pricing: one Cloud plan with a question allowance            | Billing       | Proposed (allowance provisional)                                    |
| [0054](0054-an-account-for-every-mode.md)                                      | Every mode requires an account                                      | Web           | Accepted; UI on the simulated adapter; GitHub built on the website  |
| [0055](0055-one-web-app-landing-and-dashboard-under-path.md)                   | One web app: the landing and the dashboard under `/dashboard`       | Web           | Accepted; implemented, not deployed                                 |
| [0056](0056-sign-in-email-through-resend-on-the-shared-niway-sender.md)        | Sign-in email through Resend on the shared Niway sender             | Web           | Accepted; implemented, no real email sent yet                       |
| [0057](0057-release-units-desktop-and-web-api.md)                              | Two release units: `desktop` and `web-api`                          | CI            | Amended by 0062, 0063                                               |
| [0058](0058-email-and-password-sign-in-is-off.md)                              | Email and password sign-in is off                                   | Web           | Accepted; implemented, not deployed                                 |
| [0059](0059-desktop-sign-in-uses-better-auth-electron.md)                      | The desktop signs in with Better Auth's Electron plugin             | Web           | Accepted; implementing (3 stacked PRs)                              |
| [0060](0060-suggest-the-local-model-by-machine-memory.md)                      | Suggest the local model from the Mac's memory                       | Reasoning     | In force, gap: not verified live on 8 or 16 GB Macs                 |
| [0061](0061-desktop-auto-update-from-r2-reusing-kaipu.md)                      | Desktop auto-update from R2, reusing Kaipu's updater                | Platform      | In force, gap: no release has run yet                               |
| [0062](0062-core-e2e-before-signing.md)                                        | The core E2E runs against the release build before signing          | CI            | In force, gap: not run on a GitHub runner yet                       |
| [0063](0063-apps-named-by-role-workers-named-yui.md)                           | Apps named by role, Workers named `yui-*`                           | Web           | Accepted; implemented, not deployed                                 |
