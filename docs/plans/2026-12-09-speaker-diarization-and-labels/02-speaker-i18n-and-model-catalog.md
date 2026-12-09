# 02 — Add speaker EN/ES i18n keys and pinned diarization model catalog

| Field                  | Value                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| **ID**                 | `02`                                                                                           |
| **Priority**           | `P0`                                                                                           |
| **Wave**               | `Wave 1`                                                                                       |
| **Risk**               | 🟢 Low                                                                                         |
| **Depends on**         | `None`                                                                                         |
| **Blocks**             | `06`, `07`, `08`                                                                               |
| **Surface / Evidence** | `None (non-UI)`                                                                                |
| **Workers**            | `Sonnet low` / `Haiku high` (catalog + i18n) — Antigravity: `Hydrogen medium` + `Hydrogen low` |
| **Suggested branch**   | `feat/speaker-i18n-and-catalog`                                                                |

## Problem & evidence

UI surfaces for speaker naming, merging, filtering, and Settings model management have no EN/ES translation keys, and there is no checksum-pinned catalog for the local diarization models (CAM++ embedding + Pyannote segmentation 3.0).

**Verified on HEAD (`55a1db7b`):**

- `packages/i18n/messages/en.json:635-694` and `packages/i18n/messages/es.json:635-694`: `"thread"` only defines `speakerMe` (`:643`), `speakerThem` (`:644`), and `speakerAssistant` (`:646`).
- `packages/i18n/messages/en.json:1631-1721` and `packages/i18n/messages/es.json:1631-1721`: `"replay"` only defines `speakerMe` (`:1652`), `speakerThem` (`:1653`), `filterMe` (`:1684`), `filterThem` (`:1685`).
- `apps/desktop/src/shared/models/parakeet-catalog.json:1-31` and `apps/desktop/src/shared/models/parakeet-catalog.ts:1-84`: establish the SHA-256 pinned catalog pattern; no diarization catalog exists beside them.

**Concrete failure:** Wave 3 UI issues (`06`, `07`, `08`) would collide editing `en.json`/`es.json` in parallel or invent mismatched key names and unpinned model URLs.

## Objective & scope

**Goal:** Land all speaker-labeling and diarization i18n keys (EN + ES) and a validated, SHA-256-pinned `diarization-catalog.json` + `diarization-catalog.ts` in Wave 1 so Wave 3 issues consume them cleanly in parallel.

**In scope:**

- Add complete EN + ES translation keys under top-level `"speakers"` in `packages/i18n/messages/en.json` and `es.json`.
- Create `apps/desktop/src/shared/models/diarization-catalog.json` pinning CAM++ (`28281165` bytes, Apache-2.0) and Pyannote segmentation 3.0 `model.int8.onnx` (`1540506` bytes, MIT) with exact verified URLs and SHA-256 digests.
- Create `apps/desktop/src/shared/models/diarization-catalog.ts` and `diarization-catalog.test.ts` with complete runtime schema validation.

**Out of scope:**

- Model downloader, IPC handlers, or Settings UI — owned by Issue `08`.
- Updating `THIRD_PARTY_NOTICES.md` — owned by Issue `08`.
- Re-exporting from `apps/desktop/src/shared/types/index.ts` — owned by Issue `04` (keeps Wave 1 disjoint).

## Solution design

### Files to touch

| Action | Path                                                         | Responsibility                                                                                                        |
| ------ | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Modify | `packages/i18n/messages/en.json`                             | Add `"speakers"` top-level namespace with all 26 EN keys                                                              |
| Modify | `packages/i18n/messages/es.json`                             | Add matching `"speakers"` top-level namespace in Spanish                                                              |
| Create | `apps/desktop/src/shared/models/diarization-catalog.json`    | Verified URLs, byte sizes, SHA-256 hashes, and licenses for CAM++ + Pyannote 3.0 int8                                 |
| Create | `apps/desktop/src/shared/models/diarization-catalog.ts`      | Runtime validator `assertDiarizationCatalog`, `DIARIZATION_CATALOG`, `diarizationTotalBytes`, `diarizationFileByRole` |
| Create | `apps/desktop/src/shared/models/diarization-catalog.test.ts` | Unit tests verifying schema validation, URLs, SHA-256 format, roles, and total bytes                                  |

### Contracts, interfaces and options

Exact pinned `apps/desktop/src/shared/models/diarization-catalog.json`:

```json
{
  "id": "sherpa-diarization-v1",
  "directory": "sherpa-diarization-v1",
  "files": [
    {
      "role": "embedding",
      "file": "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
      "url": "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
      "bytes": 28281165,
      "sha256": "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b",
      "license": "Apache-2.0"
    },
    {
      "role": "segmentation",
      "file": "pyannote-segmentation-3-0.int8.onnx",
      "url": "https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.int8.onnx",
      "bytes": 1540506,
      "sha256": "d582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d",
      "license": "MIT"
    }
  ]
}
```

Upstream GitHub tag is literally spelled `speaker-recongition-models` (verified via GitHub API).

`diarization-catalog.ts` exports and exact validation rules:

```ts
export type DiarizationModelRole = "embedding" | "segmentation";
export interface DiarizationModelFile {
  role: DiarizationModelRole; file: string; url: string; bytes: number; sha256: string; license: string;
}
export interface DiarizationCatalog { id: string; directory: string; files: DiarizationModelFile[]; }
export function assertDiarizationCatalog(value: unknown): asserts value is DiarizationCatalog;
export const DIARIZATION_CATALOG: DiarizationCatalog;
export function diarizationTotalBytes(catalog: DiarizationCatalog): number;
export function diarizationFileByRole(catalog: DiarizationCatalog, role: DiarizationModelRole): DiarizationModelFile;
```

`assertDiarizationCatalog` checks (every failure throws `Error("diarization-catalog: <reason>")` mirroring `parakeet-catalog.ts`):

- non-null object (`invalid catalog`); non-empty string `id` (`invalid id`); `directory` matches `/^[A-Za-z0-9][A-Za-z0-9._-]*$/` and `!directory.includes("..")` (`invalid directory`); non-empty `files` array (`invalid files`).
- Each file: `role` in `["embedding", "segmentation"]` (`invalid role`) with no duplicate roles (`duplicate role <role>`); `file` matches `/^[A-Za-z0-9][A-Za-z0-9._-]*$/` and `!file.includes("..")` (`invalid file`); `url` parses via `new URL(url)` with `protocol === "https:"` (`invalid url for <file>`); `bytes` is positive safe integer (`invalid bytes for <file>`); `sha256` matches `/^[0-9a-f]{64}$/` (`invalid sha256 for <file>`); `license` is non-empty string (`invalid license for <file>`).
- Both `"embedding"` and `"segmentation"` roles must be present (else throw `Error("diarization-catalog: missing role <role>")`).
- `diarizationFileByRole(catalog, role)` throws `Error("diarization-catalog: missing role " + role)` if absent.

Exact 26 `"speakers"` i18n keys added identically in `en.json` and `es.json`:

- `numbered`: `"Speaker {number}"` / `"Persona {number}"`
- `renameTitle`: `"Name this speaker"` / `"Nombrar a esta persona"`
- `renamePlaceholder`: `"Enter name…"` / `"Escribe un nombre…"`
- `renameSave`: `"Save"` / `"Guardar"`
- `renameClear`: `"Reset name"` / `"Quitar nombre"`
- `suggestionsHeading`: `"From recent calls"` / `"De llamadas recientes"`
- `mergeHeading`: `"Merge into another speaker"` / `"Combinar con otra persona"`
- `mergeAction`: `"Merge into {name}"` / `"Combinar con {name}"`
- `undoMerge`: `"Undo merge"` / `"Deshacer combinación"`
- `reassignAction`: `"Change speaker"` / `"Cambiar persona"`
- `newSpeaker`: `"+ New speaker"` / `"+ Nueva persona"`
- `filterAll`: `"All speakers"` / `"Todas las personas"`
- `refining`: `"Refining speakers…"` / `"Refinando voces…"`
- `redetectAction`: `"Re-detect speakers…"` / `"Re-detectar voces…"`
- `redetectAuto`: `"Auto"` / `"Automático"`
- `redetectCount`: `"{count} speakers"` / `"{count} personas"`
- `redetectRunning`: `"Re-detecting speakers…"` / `"Re-detectando voces…"`
- `redetectDone`: `"Speakers updated"` / `"Voces actualizadas"`
- `redetectFailed`: `"Could not re-detect speakers"` / `"No se pudieron re-detectar las voces"`
- `toastRenamed`: `"Speaker named {name}"` / `"Persona nombrada {name}"`
- `toastMerged`: `"Merged into {name}"` / `"Combinado con {name}"`
- `toastReassigned`: `"Speaker updated"` / `"Persona actualizada"`
- `settingsTitle`: `"Speaker separation"` / `"Separación de voces"`
- `settingsDescription`: `"Identify different voices in your mic and call audio on this Mac."` / `"Diferencia voces en tu micrófono y en el audio de la llamada en este Mac."`
- `settingsToggleLabel`: `"Separate voices automatically"` / `"Separar voces automáticamente"`
- `settingsCredit`: `"Voice models: 3D-Speaker CAM++ (Apache-2.0) & Pyannote 3.0 (MIT)"` / `"Modelos de voz: 3D-Speaker CAM++ (Apache-2.0) y Pyannote 3.0 (MIT)"`

### Edge cases

| Case                                                                                          | Expected behavior                                                                                                                        |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Missing or duplicate `embedding` / `segmentation` role, or unknown role                       | `assertDiarizationCatalog` throws `Error("diarization-catalog: ...")` (`missing role <role>` / `duplicate role <role>` / `invalid role`) |
| Non-HTTPS URL, non-integer/zero `bytes`, empty `id`/`license`, bad SHA-256, or `..` in `file` | `assertDiarizationCatalog` throws `Error("diarization-catalog: invalid <field>")` at load time                                           |
| `diarizationFileByRole` called with a catalog missing that role                               | Throws `Error("diarization-catalog: missing role <role>")`                                                                               |
| Key or placeholder mismatch between `en.json` and `es.json`                                   | Caught by `bun --cwd packages/i18n run test`                                                                                             |

### Existing code to reuse

- `apps/desktop/src/shared/models/parakeet-catalog.ts:32-84` (`assertParakeetCatalog`, `SHA256_PATTERN`, `FILE_NAME_PATTERN`): mirror validation helpers.
- `apps/desktop/src/shared/models/parakeet-catalog.test.ts:1-60`: mirror catalog validation test structure.
- `packages/i18n/messages/en.json:1631-1721` and `packages/i18n/messages/es.json:1631-1721`: match JSON formatting and `{param}` syntax.

## Decisions

| Decision                                                             | Chosen                                                                                        | Rejected                                                               | Owner         | Status       |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------- | ------------ |
| Use Pyannote `model.int8.onnx` (1.54 MB) over `model.onnx` (5.99 MB) | Cuts segmentation download 4×; total diarization pack ~29.8 MB                                | Full FP32 `model.onnx` adds 4.5 MB for marginal CPU benefit            | agent-default | review-in-PR |
| Single shared `"speakers"` i18n namespace                            | Avoids key duplication across live panel, Replay, and Settings and keeps Wave 3 file-disjoint | Scattering keys across namespaces during Wave 3 causes merge conflicts | agent-default | settled      |

## Execution units

### U1 — Add `"speakers"` namespace to `en.json` and `es.json` (`Haiku high` / `Hydrogen low`)

- **Read:** `packages/i18n/package.json:1-40`, `packages/i18n/src/index.ts:1-40`, `packages/i18n/messages/en.json:1700-1770`, `packages/i18n/messages/es.json:1700-1770`
- **TDD first:** Run `bun --cwd packages/i18n run test` to confirm existing key-parity suite runs.
- **Edit:** Add the exact 26 `"speakers"` keys listed above to both `en.json` and `es.json` (confirm `packages/i18n/src/index.ts` auto-types messages from `en.json`).
- **Check:** `bun --cwd packages/i18n run build && bun --cwd packages/i18n run test` → exit `0`.
- **Stop & escalate if:** `packages/i18n` already contains a `"speakers"` namespace or requires manual registration outside `en.json`/`es.json`.

### U2 — Create `diarization-catalog.json`, `diarization-catalog.ts`, and unit tests (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `apps/desktop/src/shared/models/parakeet-catalog.ts:1-84`, `apps/desktop/src/shared/models/parakeet-catalog.test.ts:1-60`, `apps/desktop/tsconfig.node.json:1-30`, `apps/desktop/tsconfig.web.json:1-30`
- **TDD first:** Create `apps/desktop/src/shared/models/diarization-catalog.test.ts` asserting `diarizationTotalBytes(DIARIZATION_CATALOG) === 29821671`, both roles, HTTPS URLs, `diarizationFileByRole`, and all invalid-input rejections in `### Edge cases`. Confirm failure.
- **Edit:** Create `diarization-catalog.json` and `diarization-catalog.ts`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/shared/models/diarization-catalog.test.ts` → exit `0`.
- **Stop & escalate if:** `apps/desktop/tsconfig.node.json` or `tsconfig.web.json` rejects importing `.json` files from `src/shared/models/`.

### U3 — Independent verification (`Sonnet medium` / `Hydrogen medium`)

- **Read:** Full branch diff against `AC1..AC3`.
- **Edit:** Fix any finding within `### Files to touch` and re-run `## Verification`.
- **Check:** All commands in `## Verification` exit `0`.
- **Stop & escalate if:** Any fix touches files outside `### Files to touch`.

## Acceptance criteria

- [ ] **AC1** `packages/i18n/messages/en.json` and `es.json` contain identical 26 `"speakers"` keys and placeholders, and `packages/i18n` build + tests pass.
- [ ] **AC2** `DIARIZATION_CATALOG` pins CAM++ (`28281165` bytes) and Pyannote 3.0 int8 (`1540506` bytes) with verified SHA-256 digests and HTTPS URLs (`diarizationTotalBytes === 29821671`).
- [ ] **AC3** `assertDiarizationCatalog` and `diarizationFileByRole` reject malformed SHA-256, missing/duplicate/unknown roles, non-HTTPS URLs, invalid bytes/license, and `..` filenames.

## Verification

```sh
bun --cwd packages/i18n run build
bun --cwd packages/i18n run test
bun --cwd apps/desktop exec vitest run src/shared/models/diarization-catalog.test.ts
bun --cwd apps/desktop run check-types
```

- **Before fix:** `diarization-catalog.test.ts` fails (module missing); `speakers.*` keys absent from `en.json`/`es.json`.
- **After fix:** All four commands exit `0`.

## Risks & gotchas

- **Upstream tag typo:** GitHub release tag is literally `speaker-recongition-models`; keep spelling verbatim or download returns 404.
- **Downstream i18n build:** Always run `bun --cwd packages/i18n run build` so generated message types reflect `"speakers"`.
