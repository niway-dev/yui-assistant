# Provenance ledger

Opened Phase 0 (2026-09-03), per `docs/execution-plan.md` §9 and
the [clean-room policy](architecture.md#clean-room-policy-and-kaipu-reuse-approval). One row per initial package and per
third-party dependency of consequence to the desktop overlay product. Completed
before the first external binary release — see the [attestation](#attestation).

| Package / component                                                          | Source                                                                                                                                                      | Licence                                                          | Independently implemented or copied under licence                                                                                                                                                                                                                           | Reviewer | Date               |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------ |
| `apps/desktop` (overlay product)                                             | Specification `09` in full                                                                                                                                  | AGPL-3.0-only                                                    | Independently implemented                                                                                                                                                                                                                                                   | —        | Phase 1+           |
| `apps/ops` (Yui Ops Worker and admin panel)                                  | `niway-dev/kaipu-record` (named `kaipu-record-monorepo` in ADR-0005) `apps/ops` pattern, approved under ADR-0002 rule 5 / ADR-0005; `niway-admin-kit` 1.2.0 | Owner's own copyright (AGPL-3.0-only here); admin kit Apache-2.0 | Adapted pattern under ADR-0002 rule 5 / ADR-0005; Kaipu's code is the owner's own copyright, so no third-party notice applies; invitations, waitlist and early access were not copied                                                                                       | —        | 2026-12-30         |
| Overlay core domain package (Phase 5)                                        | Specification `09` §3–§7, `03-decisions.md`                                                                                                                 | AGPL-3.0-only                                                    | Independently implemented                                                                                                                                                                                                                                                   | —        | Phase 5            |
| Kaipu permission subsystem                                                   | `niway-dev/kaipu-record` (named `kaipu-record-monorepo` in ADR-0005) `src/main/permissions.ts`                                                              | MIT when copied (2026-09-03); AGPL-3.0 now                       | Copied under MIT; the owner's own copyright, so no third-party notice obligation applies here (ADR-0005, ADR 0086)                                                                                                                                                          | —        | Phase 4            |
| Kaipu global-shortcut subsystem                                              | `niway-dev/kaipu-record` (named `kaipu-record-monorepo` in ADR-0005) `src/main/shortcuts/global-shortcuts.ts`                                               | MIT when copied (2026-09-03); AGPL-3.0 now                       | Copied under MIT; the owner's own copyright, so no third-party notice obligation applies here (ADR-0005, ADR 0086)                                                                                                                                                          | —        | Phase 3            |
| Kaipu auto-updater                                                           | `niway-dev/kaipu-record` `main/updater/auto-updater.ts` and `shared/updater-state.ts`                                                                       | AGPL-3.0-only here                                               | Adapted (ADR-0061); the owner's own copyright, so no third-party notice obligation applies here                                                                                                                                                                             | —        | 2026-10-19         |
| Monorepo scaffold                                                            | The owner's `monorepo-template`                                                                                                                             | AGPL-3.0-only here                                               | Scaffolded from it; the owner's own copyright, see the relicensing note below                                                                                                                                                                                               | —        | Phase 0            |
| `docs/execution-plan.md`                                                     | `cheating-daddy-cris` `documentation/10-execution-plan.md`, committed there by the owner on 2026-09-03; not in `sohzm/cheating-daddy`                       | AGPL-3.0-only here                                               | Copied and then edited: the owner's own planning document, not application code                                                                                                                                                                                             | —        | 2026-09-03         |
| `@invisible-assistant/i18n`                                                  | This repository (already existed for `apps/desktop`'s Todo example)                                                                                         | AGPL-3.0-only                                                    | Independently implemented, pre-existing                                                                                                                                                                                                                                     | —        | Phase 1 (ADR-0004) |
| `@invisible-assistant/tokens`                                                | This repository (already existed)                                                                                                                           | AGPL-3.0-only                                                    | Independently implemented, pre-existing                                                                                                                                                                                                                                     | —        | Phase 1            |
| Electron `44.1.1`                                                            | electronjs.org                                                                                                                                              | MIT                                                              | Vendor dependency, unmodified                                                                                                                                                                                                                                               | —        | Phase 0            |
| `electron-vite`, `electron-builder`                                          | electron-vite.org, electron.build                                                                                                                           | MIT                                                              | Vendor dependency, unmodified                                                                                                                                                                                                                                               | —        | Phase 0/1          |
| `@tanstack/react-hotkeys@0.10.0` (+ `@tanstack/hotkeys@0.8.0`, its core dep) | tanstack.com/hotkeys                                                                                                                                        | MIT                                                              | Vendor dependency, unmodified — used only for the shortcut editor's key-capture UI (ADR-0010), never for the actual global shortcuts. Alpha noted: both packages are pre-1.0 ("TanStack Hotkeys is alpha", per its own docs) — accepted risk, scoped narrowly per ADR-0010. | —        | Phase 3            |
| `@tanstack/ai@0.53.0`                                                        | tanstack.com                                                                                                                                                | MIT                                                              | Vendor dependency, unmodified                                                                                                                                                                                                                                               | —        | Phase 8            |
| `whisper-server` (built from `ggml-org/whisper.cpp` `v1.9.2`)                | github.com/ggml-org/whisper.cpp                                                                                                                             | MIT                                                              | Built from source at a pinned tag by `apps/desktop/scripts/setup-local-runtimes.sh`; not redistributed yet (ADR-0012 Stage 1)                                                                                                                                               | —        | Phase 11           |
| Whisper GGML weights `large-v3-turbo`, `small.en`                            | huggingface.co/ggerganov/whisper.cpp (revision pinned in the script)                                                                                        | MIT (whisper.cpp conversion of OpenAI's MIT Whisper)             | Downloaded/verified by SHA-256, never bundled                                                                                                                                                                                                                               | —        | Phase 11           |

## Local setup additions (2026-09-21, working tree)

- **llama-server:** built from `ggml-org/llama.cpp` tag `b10865`, commit
  `d4389a4dd920d24c9592f1dc3badbd69be23bd09`, MIT. Built by
  `apps/desktop/scripts/setup-local-llama.sh`. Since ADR-0024 it also ships inside the signed app;
  its MIT notice is in `THIRD_PARTY_NOTICES.md`, which the app carries in `Contents/Resources/`.
- **Phi-3.5 Mini Instruct Q4_K_M:** `bartowski/Phi-3.5-mini-instruct-GGUF`,
  revision `6d70da17e749a471ccb62ade694486011a75cda3`, MIT (Microsoft model,
  Bartowski quantization). Downloaded the complete file and measured
  **2,393,232,672 bytes**, SHA-256
  `e4165e3a71af97f1b4820da61079826d8752a2088e313af0c7d346796c38eff5`.
  Both match Hugging Face's linked size/ETag. Recorded in `llm-catalog.json`;
  not bundled. Runtime verification is recorded in the [archived local-setup entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#usable-local-setup--whisper-and-phi-35-reasoning).

## Silero VAD gate (2026-09-22, `feat/silero-vad-gate`)

- **Silero VAD, GGML conversion `ggml-silero-v5.1.2.bin`:** `ggml-org/whisper-vad`,
  revision `9ffd54a1e1ee413ddf265af9913beaf518d1639b`, MIT. Downloaded and
  measured **885,098 bytes**, SHA-256
  `29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf`.
  Pinned in `SILERO_VAD_MODEL` (`runtime-locator.ts`), fetched and verified by
  `apps/desktop/scripts/setup-local-runtimes.sh`; not bundled (ADR-0016).

> **Whisper and Silero rows below are retired (2026-09-28, ADR-0025).** The app
> no longer downloads, builds or ships either. They are kept because the ledger
> records what this project has distributed or run, not only what it runs now —
> and because restoring the engine would restore these obligations.

## Parakeet engine (2026-09-22, ADR-0017; sole engine since ADR-0025)

- **sherpa-onnx `v1.13.8`, patched build (2026-10-27, backlog R05)**:
  github.com/k2-fsa/sherpa-onnx, Apache-2.0, tag commit
  `11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf`, built from source by
  `apps/desktop/scripts/build-sherpa-from-source.sh` with
  `apps/desktop/scripts/patches/sherpa-onnx-v1.13.8-loopback.patch` (one line: the
  websocket server listens on 127.0.0.1 instead of 0.0.0.0; patch SHA-256 in
  `engines/manifest.json` and `BUILD.json`). `libonnxruntime.dylib` (MIT) is the prebuilt
  that upstream's CMake downloads. Both ship inside the signed app (ADR-0024), with the
  Apache-2.0 text and notice in `THIRD_PARTY_NOTICES.md` and `licenses/`. Replaces the
  upstream prebuilt (`osx-arm64-shared-no-tts`), which this project no longer runs or ships.
- **Parakeet TDT 0.6B v3, int8 ONNX** (installed since 2026-09-26, ADR-0022):
  `csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`, revision
  `2bda32ec70b097a55adaa07d9a7173915b43cc78`, 670,478,772 bytes across four
  files. Weights are NVIDIA's Parakeet under **CC-BY-4.0** — attribution must
  survive into any distributed model notice. It does: `THIRD_PARTY_NOTICES.md` carries it, the
  app ships that file (Settings, Licenses), and the Transcription row shows the credit; the sherpa-onnx conversion is
  Apache-2.0. Downloaded at that pinned revision, not bundled. Measured
  SHA-256 of the installed files:

  | File                | SHA-256                                                            |
  | ------------------- | ------------------------------------------------------------------ |
  | `encoder.int8.onnx` | `acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247` |
  | `decoder.int8.onnx` | `179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e` |
  | `joiner.int8.onnx`  | `3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3` |
  | `tokens.txt`        | `d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d` |

  These are measured locally, not published by the author: they record which
  bytes this machine ran, and are not independent proof of authenticity. The
  setup script still pins only the revision, not these hashes — ADR-0017's
  checksum gap, still open.

- **Parakeet TDT 0.6B v2, int8 ONNX** (superseded 2026-09-26, retained for
  rollback): `csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8`, revision
  `1ab9323565ddb038682214b292f588070a538ce2`, 633 MB. Same licences. English
  only, which is why ADR-0022 replaced it.

## Better Auth 1.7 (2026-10-19, ADR-0046, ADR-0051)

- **`better-auth` 1.7.11 and `@better-auth/drizzle-adapter` 1.7.11:** better-auth.com,
  MIT. Vendor dependencies, unmodified; they back the website account and, through
  ADR-0051, the desktop's sign-in.
- **`packages/infra-auth/src/auth-contract.test.ts`:** independently implemented from
  the owner's general-knowledge hub playbook `auth/better-auth-1-7-upgrade.md` and
  Better Auth's own published package and documentation. No code from
  `kaipu-record-monorepo` (where the playbook's reference implementation lives) was
  read or copied; ADR-0005 does not cover auth.

Rows are added as each phase lands; "Reviewer" and "Date" are filled when the
corresponding PR merges, not when the row is opened.

## Website sign-in hardening and legal pages (2026-10-19, `feature/google-sign-in-hardening`)

Independently implemented. Kaipu Record has an equivalent Google sign-in and legal pages; its
repository is now AGPL and no ADR approves reusing that code (ADR-0002 rule 5, ADR-0005 scope), so
none of its source, tests or legal text was opened while writing this. The hub's legal templates
were drafted when Kaipu got its first adaptation; they are the owner's reusable templates in the
general-knowledge hub, not Kaipu's published pages, and the hub page says each product writes its
own reviewed adaptation.

| Component                                                                                            | Source                                                                                                                                                                                             | Licence                                             | Independently implemented or copied under licence |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------- |
| Google/GitHub provider options, `accountOptions` (`packages/infra-auth`), the `account` unique index | better-auth 1.7.11 type definitions and source in `node_modules`; the owner's hub playbook `auth/google-sign-in.md`                                                                                | better-auth: MIT (vendor dependency, unmodified)    | Independently implemented                         |
| In-process OAuth test harness (`oauth-sign-in.test.ts`)                                              | Shape described in the hub playbook ("Tests that must exist"); better-auth's memory adapter                                                                                                        | AGPL-3.0-only                                       | Independently implemented                         |
| `/terms` and `/privacy` text (`apps/web/src/components/legal/`)                                      | The owner's hub templates `legal/terms-and-conditions-template.md`, `legal/privacy-policy-template.md` and the Google section rules in `auth/google-sign-in.md` §4, adapted to Yui's ADRs and code | AGPL-3.0-only (the hub is the owner's own material) | Independently written from the templates          |
| GitHub mark on `/login`                                                                              | `lucide-react` `Github` icon                                                                                                                                                                       | ISC (vendor dependency, unmodified)                 | Vendor dependency                                 |

## Kaipu Record and relicensing (2026-10-27, ADR 0086)

Code reused from Kaipu Record (`niway-dev/kaipu-record`, now AGPL-3.0; the two subsystems in the
rows above, ADR-0005) is the owner's own copyright. Relicensing it here, under the PolyForm
Noncommercial License 1.0.0 (ADR 0086), is the copyright holder's choice and does not depend on
the licence Kaipu currently carries. The same applies to anything inherited from the owner's
`monorepo-template`.

## Relicensing to AGPL-3.0-only (2026-12-30)

The repository's own components — the rows above marked `AGPL-3.0-only`: `apps/desktop`,
`apps/ops`, the overlay core domain package (Phase 5), `@invisible-assistant/i18n`,
`@invisible-assistant/tokens`, the in-process OAuth test harness and the `/terms`/`/privacy` text —
are relicensed from PolyForm Noncommercial 1.0.0 to **AGPL-3.0-only** under the
[license decision](architecture.md#open-source-under-agpl-30-only-with-a-contributor-license-agreement). The 2026-10-27 ADR 0086 note above is kept as the history of the earlier
relicensing; versions already published under PolyForm Noncommercial keep that licence.

## Attestation

**Attested by:** Cristian Sotomayor, copyright holder. **Date:** 2026-12-31.
**Scope:** whether the application includes code from `cheating-daddy-cris` or
`sohzm/cheating-daddy`. It also says when the owner read that code, but does not certify the rule
against reading it in the
[clean-room policy](architecture.md#clean-room-policy-and-kaipu-reuse-approval).

Yui is not a clone or a fork of `sohzm/cheating-daddy`. The owner first forked it and worked on that
fork (`cheating-daddy-cris`), found it old and hard to maintain, and started a new application from
scratch instead. The owner read that code when making the fork, before Yui, and did not use it here:
no code from either repository is included in this one. The only thing the new
application needed from that experience was how to keep a window out of screen capture, which came
from documentation. The owner's own material reused from Kaipu Record, `monorepo-template` and
the planning document is listed in the rows above.

### Supporting check (run by an agent, not part of the attestation)

On 2026-12-31 an agent compared 1,442 text files of this repository (commit `96a03776`) with 995 file
versions from the history of both repositories, looking for four equal consecutive lines or one equal
line of 45 characters or more, ignoring whitespace and imports. The script is not kept here. It
matched 12 files, and the agent read every match except in the first, where it read a sample:

- `docs/execution-plan.md`: the owner's planning document, listed above.
- `apps/desktop/README.md` and this ledger: provenance text and a table header.
- `dashboard.css`, `account.css`, `profiles.module.css`, `practice-call.module.css`,
  `effort-fields.module.css`, `base.css`: one short run each of common flexbox or scrollbar rules.
- `bounded-transcript.ts`, `capture-devices.ts`, `verify-gemini-key.ts`: one line each, an `HH:MM`
  formatter and standard Electron and Gemini SDK calls.

This does not detect code that was rewritten or translated. The application hides its windows with
Electron's documented `setContentProtection`.

### Later entries

- **Qwen3.5 Instruct Q4_K_M tiers (2B, 4B, 9B):** Alibaba Qwen models, Apache-2.0,
  Bartowski quantizations. Each file was downloaded by `setup:local` and matched
  its pinned size and SHA-256 locally before install:
  - `bartowski/Qwen_Qwen3.5-2B-GGUF` @ `7d26695454df6de5fbcce2e58681e62dae06ce43` —
    **1,396,198,496 bytes**, SHA-256
    `57a1085840f497d764a7fc5d346922dbde961efb54cc792ea81d694fd846a1d8`.
  - `bartowski/Qwen_Qwen3.5-4B-GGUF` @ `4168f45a16a1290d65a4ec0fa312ae917a4c15d6` —
    **3,013,027,808 bytes**, SHA-256
    `13c16f426047e2de38cd075bdade4a7bcbc8c774384876f677740cda65f8a983`.
  - `bartowski/Qwen_Qwen3.5-9B-GGUF` @ `182be2fd6c7bc44887d88a91cb03ff009cc9f549` —
    **6,169,341,984 bytes**, SHA-256
    `d784ce9eda1a5a7b51e8f705a9e6310844bf4f173654d115823c775fdea56d43`.

  Recorded in `llm-catalog.json`; not bundled. See ADR-0015.

## Third-party notices (2026-10-27, `feat/desktop-third-party-notices`)

`THIRD_PARTY_NOTICES.md` (repository root) and `licenses/` are the single place for what the app
must credit: the Parakeet CC-BY-4.0 attribution, the bundled engines (llama.cpp, sherpa-onnx,
ONNX Runtime), the Geist fonts (OFL-1.1), the local model catalog (including "Built with Llama"),
Electron and Chromium, and the npm dependencies that ship. electron-builder copies both into
`Contents/Resources/`, and Settings, Licenses shows them. Each entry there says what was verified
against the pinned source and what was not.
