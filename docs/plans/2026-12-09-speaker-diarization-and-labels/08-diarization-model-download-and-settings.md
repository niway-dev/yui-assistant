# 08 — Add diarization model downloader, Settings row, toggle persistence, and notices

| Field                  | Value                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `08`                                                                                                                                   |
| **Priority**           | `P1`                                                                                                                                   |
| **Wave**               | `Wave 3`                                                                                                                               |
| **Risk**               | 🟢 Low                                                                                                                                 |
| **Depends on**         | `02`, `04`                                                                                                                             |
| **Blocks**             | `09`, `10`                                                                                                                             |
| **Surface / Evidence** | `Requires before+after capture via cs-capture-evidence (Settings -> Transcription card)`                                               |
| **Workers**            | `Sonnet medium` (downloader + IPC + settings) + `Haiku high` (Settings UI + notices) — Antigravity: `Hydrogen medium` + `Hydrogen low` |
| **Suggested branch**   | `feat/diarization-model-download-settings`                                                                                             |

## Problem & evidence

The pinned ~29.8 MB diarization model pack (`diarization-catalog.json` from Issue `02`) has no in-app downloader, no IPC status/download handlers, no `AppSettings` switch to enable/disable automatic speaker separation, no Settings UI row, and no attribution entries in `THIRD_PARTY_NOTICES.md`.

**Verified on HEAD (`55a1db7b`):**

- `apps/desktop/src/main/transcription/parakeet-download.ts:61-100` (`downloadParakeetModel`): implements atomic staging + SHA-256 verification via `downloadModel` (`apps/desktop/src/main/transcription/model-download.ts:1-60`).
- `apps/desktop/src/main/ipc/transcription-model.ipc.ts:47-135` (`registerTranscriptionModelIpc`): handles download, cancel, and progress broadcasts for Parakeet.
- `apps/desktop/src/shared/types/settings.ts:35-137` (`AppSettings`), `apps/desktop/src/shared/types/settings-validation.ts:100-130` (`validateSettingsPatch`), `apps/desktop/src/main/infrastructure/settings-store.ts:99-147` (`sanitize`), `apps/desktop/src/renderer/src/app/settings-store.ts:47-140`: have no `speakerDiarizationEnabled` setting.
- `apps/desktop/src/renderer/src/features/settings/settings-primitives.tsx:36-94`: exports `SettingsRow`, `Switch({ checked, onCheckedChange, label, disabled })`, and `StatusPill`.
- `apps/desktop/src/renderer/src/features/settings/transcription-section.tsx:60-80` mounts `<TranscriptionEngineRow />` from `apps/desktop/src/renderer/src/features/settings/transcription-engine-section.tsx:42-112`.
- `THIRD_PARTY_NOTICES.md:11-75` and `apps/desktop/package.json:14` (`vitest run && bun scripts/generate-notices.ts --check`): requires notices to stay synchronized.

**Concrete failure:** Users have no way to download the CAM++ + Pyannote models in-app, inspect readiness, or toggle automatic speaker separation on/off in Settings.

## Objective & scope

**Goal:** Implement atomic SHA-256-verified downloading of `DIARIZATION_CATALOG` into `<userData>/models/diarization/sherpa-diarization-v1`, register `diarization:model-*` IPC handlers, persist `speakerDiarizationEnabled` (default `true`), mount `SpeakerSeparationRow` in Settings → Transcription, and update `THIRD_PARTY_NOTICES.md`.

**In scope:**

- Create `apps/desktop/src/main/diarization/diarization-download.ts` + `.test.ts` (staging `.partial`, resumable `downloadModel`, cumulative byte progress across the 2 files, SHA-256 verification, atomic rename).
- Create `apps/desktop/src/main/ipc/diarization-model.ipc.ts` + `.test.ts` handling `diarization:model-status`, `diarization:model-download`, `diarization:model-cancel`, and broadcasting `diarization:model-progress-changed`.
- Register `registerDiarizationModelIpc({ userData, broadcast: broadcastToAllWindows })` in `apps/desktop/src/main/index.ts`.
- Add `speakerDiarizationEnabled: boolean` (default `true`) to `AppSettings`, main `SettingsStore.sanitize` (`value.speakerDiarizationEnabled !== false`), and renderer `settings-store.ts` (persisted via existing `window.api.settings.update`).
- Add `SpeakerSeparationRow` in `transcription-engine-section.tsx` and mount it directly below `<TranscriptionEngineRow />` in `transcription-section.tsx`.
- Document 3D-Speaker CAM++ (Apache-2.0) and Pyannote segmentation 3.0 (MIT) in `THIRD_PARTY_NOTICES.md` and verify `generate-notices.ts --check`.

**Out of scope:**

- Live worker inference (`09`) and offline diarization runner (`10`).
- Blocking session start when diarization models are missing.

## Solution design

### Files to touch

| Action | Path                                                                                    | Responsibility                                                                                                                                                                                                    |
| ------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create | `apps/desktop/src/main/diarization/diarization-download.ts`                             | `diarizationModelDirectory`, `diarizationModelPath`, `diarizationModelsInstalled`, `downloadDiarizationModels`                                                                                                    |
| Create | `apps/desktop/src/main/diarization/diarization-download.test.ts`                        | Tests happy path, `.partial` resume, cumulative progress, cancel cleanup, and checksum mismatch failure                                                                                                           |
| Create | `apps/desktop/src/main/ipc/diarization-model.ipc.ts`                                    | `registerDiarizationModelIpc` handling status, download, cancel, and `diarization:model-progress-changed` broadcasts                                                                                              |
| Create | `apps/desktop/src/main/ipc/diarization-model.ipc.test.ts`                               | Tests single-flight download guard, cancel, status transitions                                                                                                                                                    |
| Modify | `apps/desktop/src/shared/types/settings.ts`                                             | Add optional `speakerDiarizationEnabled?: boolean` to `AppSettings` (keeps all 12 unrelated `AppSettings` test builders compiling without collision; `SettingsStore.sanitize` always persists concrete `boolean`) |
| Modify | `apps/desktop/src/shared/types/settings-validation.ts`                                  | Add `speakerDiarizationEnabled` boolean check to `SETTINGS_PATCH_FIELDS` / `validateSettingsPatch`                                                                                                                |
| Modify | `apps/desktop/src/shared/types/settings-validation.test.ts`                             | Test `validateSettingsPatch` accepts `boolean` and rejects non-boolean `speakerDiarizationEnabled`                                                                                                                |
| Modify | `apps/desktop/src/main/infrastructure/settings-store.ts`                                | Default `speakerDiarizationEnabled: true` and sanitize `value.speakerDiarizationEnabled !== false`                                                                                                                |
| Modify | `apps/desktop/src/renderer/src/app/settings-store.ts`                                   | Add `speakerDiarizationEnabled` default (`true`) and setter calling `window.api.settings.update`                                                                                                                  |
| Modify | `apps/desktop/src/renderer/src/features/settings/transcription-engine-section.tsx`      | Export `SpeakerSeparationRow` showing status pill, download/cancel panel, enable toggle, and model credits                                                                                                        |
| Modify | `apps/desktop/src/renderer/src/features/settings/transcription-section.tsx`             | Mount `<SpeakerSeparationRow />` directly beneath `<TranscriptionEngineRow />`                                                                                                                                    |
| Modify | `apps/desktop/src/renderer/src/features/settings/transcription-engine-section.test.tsx` | Test `SpeakerSeparationRow` ready, not-downloaded, downloading, and toggle states                                                                                                                                 |
| Modify | `apps/desktop/src/main/index.ts`                                                        | Register `registerDiarizationModelIpc({ userData, broadcast: broadcastToAllWindows })`                                                                                                                            |
| Modify | `THIRD_PARTY_NOTICES.md`                                                                | Add verified CAM++ (Apache-2.0) and Pyannote segmentation 3.0 (MIT) sections                                                                                                                                      |

### Contracts, interfaces and options

```ts
// Exact contracts from Issues 02 & 04:
// DIARIZATION_CATALOG.files: [{ role: "embedding"|"segmentation", file, url, bytes, sha256, license }] (download directly from `entry.url`)
// DiarizationModelState = { id: string; installed: boolean; totalBytes: number; binaryReady: boolean; progress: { receivedBytes: number; totalBytes: number } | null }
// IPC_CHANNELS: diarizationModelStatus ("diarization:model-status"), diarizationModelDownload ("diarization:model-download"), diarizationModelCancel ("diarization:model-cancel"), diarizationModelProgressChanged ("diarization:model-progress-changed")
// IPC handler semantics (no arguments on status/download/cancel):
// - `diarization:model-status` -> Promise<DiarizationModelState>
// - `diarization:model-download` -> if already downloading OR already installed, return `{ started: false }`; if disk check fails (reusing `main/models/disk-space.ts`), throw `Error("diarization-model: not enough free disk space")`; else kick off background `downloadDiarizationModels`, broadcast `diarization:model-progress-changed` with updated `DiarizationModelState` on progress/done/error/cancel, and return `{ started: true }` immediately.
// - `diarization:model-cancel` -> aborts active controller if any and resolves `void`.

// apps/desktop/src/main/diarization/diarization-download.ts
export function diarizationModelDirectory(userData: string): string;
// returns join(userData, "models", "diarization", DIARIZATION_CATALOG.directory)
export function diarizationModelPath(userData: string, role: DiarizationModelRole): string;
// returns join(diarizationModelDirectory(userData), diarizationFileByRole(DIARIZATION_CATALOG, role).file)
export function diarizationModelsInstalled(userData: string): boolean;
// returns DIARIZATION_CATALOG.files.every((f) => existsSync(join(dir, f.file)) && statSync(join(dir, f.file)).size === f.bytes)
export async function downloadDiarizationModels(options: {
  catalog?: DiarizationCatalog;
  modelDirectory: string;
  signal: AbortSignal;
  onProgress: (progress: DownloadProgress) => void; // cumulative: before + progress.receivedBytes out of diarizationTotalBytes(catalog)
  fetchImpl?: typeof fetch;
  downloadFile?: (options: DownloadModelOptions) => Promise<DownloadOutcome>;
}): Promise<DownloadOutcome>;
```

- **Settings UI (`SpeakerSeparationRow` in `transcription-engine-section.tsx`):**
  - Uses `SettingsRow`, `StatusPill`, and `Switch` from `./settings-primitives` (`settings-primitives.tsx:36-94`), plus a lightweight inline download/cancel button & progress bar (no need to force-fit `DiarizationModelState` into `LlmModelInfo` for `ModelDownloadPanel`).
  - `control` slot: renders `<StatusPill>` + `<Switch checked={speakerDiarizationEnabled !== false} onCheckedChange={setSpeakerDiarizationEnabled} label={t("speakers.settingsToggleLabel")} />` (toggle stays enabled even before download so user can opt out beforehand).
  - `description` slot: `t("speakers.settingsDescription")`, `formatModelSize(state.totalBytes)`, `t("speakers.settingsCredit")`, and when `!state.installed`, an inline Download / Cancel button with progress bar (allowed even when `binaryReady === false` since Stage A WASM needs only ONNX weights).
- **`DiarizationModelState.binaryReady`:** `existsSync(join(dirname(sherpaBinaryPath(userData)), "sherpa-onnx-offline-speaker-diarization"))`.
- **Exact `THIRD_PARTY_NOTICES.md` additions under `## Speaker diarization models (downloaded, not bundled)`:**
  - `### 3D-Speaker CAM++ (zh/en, 16 kHz)`: Apache-2.0 (text in `licenses/Apache-2.0.txt`), upstream `https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models` (`3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`, SHA-256 `53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b`, verified via GitHub API).
  - `### Pyannote Segmentation 3.0 (int8 ONNX)`: MIT License, `Copyright (c) 2022 CNRS` (verified from raw `LICENSE`), upstream `https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0` at revision `9403a6902bb58e3d5ae8c7e77c3422de279db2e0` (`model.int8.onnx`, SHA-256 `d582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d`).
- **i18n keys used by `SpeakerSeparationRow`:** `speakers.settingsTitle`, `speakers.settingsDescription`, `speakers.settingsToggleLabel`, `speakers.settingsCredit` (Issue `02`), plus existing `transcriptionEngine.ready` / `downloading` / `notDownloaded` / `checking` and `models.download` / `models.cancel` / `models.retry` / `models.downloading` (`packages/i18n/messages/en.json:227-239`).
- **Test mocking (`transcription-engine-section.test.tsx`):** Use `installFakeApi({ diarization?: Partial<DesktopApi["diarization"]> })` method overrides provided by Issue `04` (never edit `fake-api.ts` in this issue).

### Edge cases

| Case                                                                 | Expected behavior                                                                                                                  |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Download invoked twice while in flight                               | Second `diarization:model-download` returns `{ started: false }` without spawning a duplicate download                             |
| Network drops after CAM++ finishes and before Pyannote finishes      | `.partial` directory retains verified CAM++; retry fetches only Pyannote (1.54 MB) with cumulative progress starting at `28281165` |
| Existing `settings.json` has no `speakerDiarizationEnabled` key      | `sanitize` returns `speakerDiarizationEnabled: true`                                                                               |
| `speakerDiarizationEnabled: false` stored in `settings.json`         | Preserved as `false`; Settings toggle renders off; manual labeling in Replay stays unaffected                                      |
| `generate-notices.ts --check` after editing `THIRD_PARTY_NOTICES.md` | Only verifies npm dependency table (`licenses/npm-dependencies.txt`), not manual sections; still run `--check` to confirm exit `0` |

### Existing code to reuse

- `apps/desktop/src/main/transcription/parakeet-download.ts:15-100`: reuse `downloadModel` and mirror staging/cumulative-progress/rename logic verbatim.
- `apps/desktop/src/main/ipc/transcription-model.ipc.ts:47-135`: mirror download lifecycle, disk-space check, and progress broadcast.
- `apps/desktop/src/renderer/src/features/settings/transcription-engine-section.tsx:42-112` (`ModelDownloadPanel`, `SettingsRow`, `StatusPill`): reuse Settings primitives.

## Decisions

| Decision                                                                         | Chosen                                                                              | Rejected                                                          | Owner         | Status  |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------- | ------- |
| Default `speakerDiarizationEnabled` to `true` (active once models are installed) | Matches automatic diarization on both channels; still opt-outable for older Macs    | Defaulting to `false` forces two setup steps                      | agent-default | settled |
| Download CAM++ and Pyannote together as one atomic ~29.8 MB pack                 | Single progress bar, single install check, tiny overhead (Pyannote int8 is 1.54 MB) | Separate downloads for Stage A vs Stage B complicates Settings UX | agent-default | settled |

## Execution units

### U1 — Implement `diarization-download.ts` and `diarization-model.ipc.ts` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `apps/desktop/src/main/transcription/model-download.ts:1-60`, `apps/desktop/src/main/transcription/parakeet-download.ts:1-100`, `apps/desktop/src/main/transcription/sherpa-process.ts:60-85`, `apps/desktop/src/main/ipc/transcription-model.ipc.ts:47-135`, `apps/desktop/src/main/index.ts:635-655`
- **TDD first:** Create `diarization-download.test.ts` and `diarization-model.ipc.test.ts` testing atomic staging, resume, cumulative progress, cancel, single-flight guard, and checksum failure. Confirm failure.
- **Edit:** Create `diarization-download.ts` and `diarization-model.ipc.ts`; register in `apps/desktop/src/main/index.ts`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/main/diarization/diarization-download.test.ts src/main/ipc/diarization-model.ipc.test.ts` → exit `0`.
- **Stop & escalate if:** `downloadModel` in `model-download.ts` rejects GitHub release redirect URLs (`https://github.com/...`).

### U2 — Persist `speakerDiarizationEnabled`, mount `SpeakerSeparationRow`, and update notices (`Haiku high` / `Hydrogen low`)

- **Read:** `apps/desktop/src/shared/types/settings.ts:35-137`, `apps/desktop/src/shared/types/settings-validation.ts:95-140`, `apps/desktop/src/shared/types/settings-validation.test.ts:150-175`, `apps/desktop/src/main/infrastructure/settings-store.ts:99-147`, `apps/desktop/src/renderer/src/app/settings-store.ts:47-140`, `apps/desktop/src/renderer/src/features/settings/settings-primitives.tsx:35-95`, `apps/desktop/src/renderer/src/features/settings/transcription-engine-section.tsx:42-112`, `apps/desktop/src/renderer/src/features/settings/transcription-section.tsx:1-85`, `apps/desktop/src/renderer/src/features/settings/transcription-engine-section.test.tsx:1-115`, `THIRD_PARTY_NOTICES.md:11-35`
- **TDD first:** Add tests in `settings-validation.test.ts` and `transcription-engine-section.test.tsx` for `speakerDiarizationEnabled` validation and `SpeakerSeparationRow` ready, not-downloaded, downloading, and toggle states. Confirm failure.
- **Edit:** Add `speakerDiarizationEnabled?: boolean` to `AppSettings` and `settings-validation.ts`, default/sanitize in main & renderer settings stores, export `SpeakerSeparationRow` in `transcription-engine-section.tsx`, mount it in `transcription-section.tsx`, and append the two verified model sections to `THIRD_PARTY_NOTICES.md`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/shared/types/settings-validation.test.ts src/renderer/src/features/settings/transcription-engine-section.test.tsx && bun --cwd apps/desktop exec bun scripts/generate-notices.ts --check` → exit `0`.
- **Stop & escalate if:** `apps/desktop/src/main/ipc/settings.ipc.ts` performs validation outside `validateSettingsPatch`.

## Acceptance criteria

- [ ] **AC1** `downloadDiarizationModels` downloads both pinned models into `.partial` with cumulative progress, verifies SHA-256, and renames atomically to `models/diarization/sherpa-diarization-v1`.
- [ ] **AC2** `diarization:model-status`, `diarization:model-download`, and `diarization:model-cancel` work with single-flight protection and `diarization:model-progress-changed` broadcasts.
- [ ] **AC3** `speakerDiarizationEnabled` defaults to `true`, persists across restarts, and toggles cleanly in Settings → Transcription.
- [ ] **AC4** `THIRD_PARTY_NOTICES.md` includes CAM++ (Apache-2.0) and Pyannote 3.0 (MIT) and `generate-notices.ts --check` exits `0`.

## Verification

```sh
bun --cwd packages/i18n run build
bun --cwd apps/desktop run check-types
bun --cwd apps/desktop exec vitest run src/main/diarization/diarization-download.test.ts src/main/ipc/diarization-model.ipc.test.ts src/renderer/src/features/settings/transcription-engine-section.test.tsx
bun --cwd apps/desktop exec bun scripts/generate-notices.ts --check
bun run lint
```

- **Before fix:** New download, IPC, and Settings row tests fail (modules/UI missing).
- **After fix:** All five commands exit `0`; capture before/after screenshots of Settings → Transcription via `cs-capture-evidence`.

## Risks & gotchas

- **Non-blocking startup:** Never block starting a live session if `diarizationModelsInstalled(userData)` is `false`.
- **Settings IPC whitelist:** Confirm during U2 whether `settings:update` forwards arbitrary `AppSettings` fields through `SettingsStore.sanitize` or has an explicit allowlist.
