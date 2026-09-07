# In-App Model Download Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app fetches, verifies and manages its own Whisper model weights, instead of handing the person a shell command.

**Architecture:** One catalog file that both TypeScript and the setup script read. A main-process downloader that resumes, verifies by SHA-256 and only then renames into place. A `models` IPC subsystem. A control in Settings showing what is on disk, what is downloading, and what the next session will use.

**Tech Stack:** Electron 44.1.1 (pinned), electron-vite, React 19, TypeScript strict, vitest (`main` node / `renderer` jsdom), bun/Turborepo, oxlint `--deny-warnings`, oxfmt.

**Spec:** `docs/superpowers/specs/2026-09-07-in-app-model-download-design.md`

## Global Constraints

- Clean-room policy (ADR-0002): never open, list, grep or search `cheating-daddy-cris/src`, `test/` or `tools/`.
- The renderer never touches Node. Every main↔renderer call crosses `IPC_CHANNELS` + `DesktopApi` + the preload.
- `packages/overlay-core` keeps zero Electron imports.
- Every window stays invisible to screen capture — nothing here touches content protection.
- **The `whisper-server` binary is out of scope.** ADR-0012 Stage 2. This plan downloads model weights only.
- **The interface may not claim one model is better than another.** Download size and on-disk state are facts; accuracy is not, until the benchmark the roadmap requires has run.
- Every artifact — code, comments, test names, i18n keys, commit messages, PR text — is English.
- No measured claim before something measures it.
- Commits end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.

## The catalog's real values

Both files were verified on this machine: the SHA-256 of each matches what `setup-local-runtimes.sh` already pins, so these byte sizes belong to those exact artifacts and are not estimates.

| Id               | File                      | Bytes      | SHA-256                                                            |
| ---------------- | ------------------------- | ---------- | ------------------------------------------------------------------ |
| `small.en`       | `ggml-small.en.bin`       | 487614201  | `c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d` |
| `large-v3-turbo` | `ggml-large-v3-turbo.bin` | 1624555275 | `1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69` |

Host: `https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/<file>` — the revision the script already pins.

## File structure (locked decisions)

- `apps/desktop/src/shared/models/whisper-catalog.json` (new) — the catalog itself, data not code.
- `apps/desktop/src/shared/models/catalog.ts` (new) — its types, its loader and its validation.
- `apps/desktop/src/main/transcription/model-download.ts` (new) — the transfer. Injectable `fetch` and injectable filesystem root, so its tests need no network.
- `apps/desktop/src/main/ipc/models.ipc.ts` (new) — the subsystem.
- `apps/desktop/src/renderer/src/features/settings/model-section.tsx` (new) — the control.
- `apps/desktop/scripts/setup-local-runtimes.sh` — loses `model_sha256()`, reads the catalog.

---

# Block 1 — The app downloads its own model (PR `feat/model-download`)

### Task 1: One catalog, two readers

**Files:**

- Create: `apps/desktop/src/shared/models/whisper-catalog.json`, `apps/desktop/src/shared/models/catalog.ts`, `catalog.test.ts`
- Modify: `apps/desktop/scripts/setup-local-runtimes.sh`, `apps/desktop/src/shared/types/index.ts`

**Interfaces:**

```ts
export interface WhisperModelEntry {
  id: string;
  file: string;
  /** Exact size on disk. Progress is a fraction of this, so a wrong value is a lying progress bar. */
  bytes: number;
  sha256: string;
  /** BCP-47 tags, or ["*"] for the multilingual models. */
  languages: string[];
  /** The whisper.cpp tag this weight file is known to run under. */
  runtime: string;
  license: string;
  /** Null until the benchmark the roadmap requires has run. Never rendered as a claim. */
  benchmark: null;
}
export interface WhisperCatalog {
  /** Bumped whenever an entry changes, so a stored selection can be reviewed against the catalog it was made from. */
  revision: number;
  /** The Hugging Face revision every entry's URL pins. */
  sourceRevision: string;
  models: WhisperModelEntry[];
}
export const WHISPER_CATALOG: WhisperCatalog;
export function catalogEntry(id: string): WhisperModelEntry | null;
export function modelDownloadUrl(entry: WhisperModelEntry): string;
```

- [ ] **Step 1: Write the failing tests** — `catalog.test.ts`:

```ts
it("carries every field each entry needs, with no placeholder values", () => {
  expect(WHISPER_CATALOG.models.length).toBeGreaterThan(0);
  for (const entry of WHISPER_CATALOG.models) {
    expect(entry.file).toBe(`ggml-${entry.id}.bin`);
    expect(entry.bytes).toBeGreaterThan(0);
    expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(entry.languages.length).toBeGreaterThan(0);
    expect(entry.license.length).toBeGreaterThan(0);
    expect(entry.benchmark).toBeNull();
  }
});

it("ships exactly the two entries the roadmap names, with their verified sizes", () => {
  expect(WHISPER_CATALOG.models.map((m) => m.id).sort()).toEqual(["large-v3-turbo", "small.en"]);
  expect(catalogEntry("small.en")?.bytes).toBe(487614201);
  expect(catalogEntry("large-v3-turbo")?.bytes).toBe(1624555275);
});

it("builds a URL against the pinned revision, never a branch", () => {
  const url = modelDownloadUrl(catalogEntry("small.en")!);
  expect(url).toBe(
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/" +
      "5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.en.bin",
  );
  expect(url).not.toContain("/main/");
});

// The failure this design exists to prevent: two lists of checksums drifting apart.
it("is the only place a model checksum is written down", () => {
  const script = readFileSync(
    join(__dirname, "../../../scripts/setup-local-runtimes.sh"),
    "utf8",
  );
  expect(script).not.toMatch(/model_sha256/);
  for (const entry of WHISPER_CATALOG.models) {
    expect(script).not.toContain(entry.sha256);
  }
});
```

- [ ] **Step 2: Run** `cd apps/desktop && bunx vitest run src/shared/models --project main` → FAIL, module missing.

- [ ] **Step 3: Implement.** Write the JSON with the values from the table above, `revision: 1`, `sourceRevision: "5359861c739e955e79d9a303bcbc70fb988958b1"`, `runtime: "v1.9.2"`, `license: "MIT"` for both, `benchmark: null`. `languages` is `["en"]` for `small.en` and `["*"]` for `large-v3-turbo`. `catalog.ts` imports the JSON (`resolveJsonModule` is already on), validates its shape once at module load and throws on a malformed catalog — a broken catalog must fail loudly at startup, not silently offer nothing.

  In the script: delete `model_sha256()` and read the catalog with `bun`, which the repo already requires:

```bash
CATALOG="$(cd "$(dirname "$0")/.." && pwd)/src/shared/models/whisper-catalog.json"
model_field() {
  bun -e 'const c=require(process.argv[1]);const m=c.models.find(m=>m.id===process.argv[2]);
    if(!m){process.exit(1)};console.log(m[process.argv[3]])' "$CATALOG" "$1" "$2"
}
```

Then `EXPECTED="$(model_field "$MODEL" sha256)"` and the URL from `sourceRevision` and `file`. Keep the script's existing "no pinned checksum → exit 1" behaviour for an unknown model.

- [ ] **Step 4: Run** the tests → PASS, then run the script's own path once with an already-present model to confirm it still short-circuits rather than re-downloading.

- [ ] **Step 5: Commit** `feat(desktop): one model catalog, read by both the app and the setup script`.

---

### Task 2: main — the download

**Files:**

- Create: `apps/desktop/src/main/transcription/model-download.ts`, `model-download.test.ts`

**Interfaces:**

```ts
export interface DownloadProgress { modelId: string; receivedBytes: number; totalBytes: number }
export type DownloadOutcome =
  | { status: "done"; path: string }
  | { status: "cancelled" }
  | { status: "checksum-failed"; expected: string; actual: string }
  | { status: "failed"; message: string };

export interface DownloadModelOptions {
  entry: WhisperModelEntry;
  /** `<userData>/models/whisper` — the layout `runtime-locator.ts` already resolves. */
  directory: string;
  signal: AbortSignal;
  onProgress: (progress: DownloadProgress) => void;
  fetchImpl?: typeof fetch;
}
export function downloadModel(options: DownloadModelOptions): Promise<DownloadOutcome>;
```

- [ ] **Step 1: Write the failing tests** against a `node:http` server, the way `whisper-server-transcription.test.ts` already does — never Hugging Face. Four cases:

```ts
it("downloads, verifies and renames into place", async () => {
  const outcome = await downloadModel(opts());
  expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
  expect(createHash("sha256").update(readFileSync(join(dir, entry.file))).digest("hex"))
    .toBe(entry.sha256);
  expect(existsSync(join(dir, `${entry.file}.partial`))).toBe(false);
});

it("resumes from the byte it reached rather than starting over", async () => {
  writeFileSync(join(dir, `${entry.file}.partial`), body.subarray(0, 10));
  await downloadModel(opts());
  expect(rangeHeaders).toEqual(["bytes=10-"]);       // the server saw a range request
  expect(servedBytes).toBe(body.length - 10);        // and sent only the remainder
});

it("rejects a corrupted body and leaves nothing at the real path", async () => {
  const outcome = await downloadModel(opts({ body: corrupted }));
  expect(outcome.status).toBe("checksum-failed");
  expect(existsSync(join(dir, entry.file))).toBe(false);
  expect(existsSync(join(dir, `${entry.file}.partial`))).toBe(false);
});

it("keeps the partial when cancelled, so cancelling is not discarding", async () => {
  const controller = new AbortController();
  const promise = downloadModel(opts({ signal: controller.signal, stallAfter: 16 }));
  controller.abort();
  expect((await promise).status).toBe("cancelled");
  expect(existsSync(join(dir, `${entry.file}.partial`))).toBe(true);
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** Stat the `.partial` if present and send `Range: bytes=<size>-`; a `206` continues, a `200` means the server ignored the range so the partial is truncated and started again. Append each chunk, call `onProgress` with the running total (existing partial size included, so the fraction is of the whole file). On completion hash the whole `.partial`, compare, then `renameSync` onto the real path — the same write-then-rename shape `overlay-window-state.ts` uses. On a checksum failure delete the partial: a body that hashed wrong is not a resumption point. On abort, leave it.

- [ ] **Step 4: Run** → PASS.

- [ ] **Step 5: Commit** `feat(desktop): a resumable, checksum-verified model download`.

---

### Task 3: main — the models subsystem

**Files:**

- Create: `apps/desktop/src/main/ipc/models.ipc.ts`, `models.ipc.test.ts`
- Modify: `apps/desktop/src/main/index.ts`, `apps/desktop/src/shared/types/ipc.ts`, `electron-api.ts`, `apps/desktop/src/preload/index.ts`

**Interfaces:**

```ts
export interface ModelState {
  entry: WhisperModelEntry;
  onDisk: boolean;
  /** Present only while this model is downloading. */
  progress: DownloadProgress | null;
}
// DesktopApi.models
list(): Promise<ModelState[]>;
download(modelId: string): Promise<DownloadOutcome>;
cancel(modelId: string): Promise<void>;
remove(modelId: string): Promise<void>;
onProgress(listener: (progress: DownloadProgress) => void): () => void;
```

- [ ] **Step 1: Write the failing tests** — `models.ipc.test.ts` with a fake `downloadModel` and a temp directory:

```ts
it("reports what is on disk and what is not", async () => { /* one file present, one absent */ });
it("refuses to download while a session is running, and says so", async () => {
  const ipc = register({ isSessionActive: () => true });
  await expect(ipc.download("small.en")).rejects.toThrow(/session/i);
});
it("runs one download at a time", async () => { /* second call while the first is live rejects */ });
it("broadcasts progress to every window", async () => { /* the fake sends two ticks */ });
it("refuses an unknown model id rather than building a path from it", async () => {
  await expect(ipc.download("../../etc/passwd")).rejects.toThrow(/unknown model/i);
});
it("deletes a model that is on disk, and is a no-op for one that is not", async () => {});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** `registerModelsIpc({ modelsDirectory, isSessionActive, broadcast, download = downloadModel })`. Every id is resolved through `catalogEntry` before it becomes a path — the traversal test above is why. One `AbortController` at a time, held in a module-scoped map keyed by model id. `cancel` aborts it. `remove` unlinks the real file and leaves any partial alone.

  In `index.ts`: register it with `isSessionActive: () => router.isSessionActive()` and the existing `broadcastToAllWindows`.

- [ ] **Step 4: Run** `bun run verify` → PASS.

- [ ] **Step 5: Commit** `feat(desktop): the models IPC subsystem`.

---

### Task 4: renderer — the control

**Files:**

- Create: `apps/desktop/src/renderer/src/features/settings/model-section.tsx`, `model-section.module.css`, `model-section.test.tsx`
- Modify: `apps/desktop/src/renderer/src/features/settings/settings-page.tsx`, `packages/i18n/messages/en.json`, `es.json`

i18n `models` (EN / ES): `title` "Transcription model"/"Modelo de transcripción", `hint` "Downloaded once and kept on this machine."/"Se descarga una vez y se queda en esta máquina.", `nextSession` "Next session uses: {model}"/"La próxima sesión usa: {model}", `download` "Download"/"Descargar", `cancel` "Cancel"/"Cancelar", `remove` "Delete"/"Borrar", `onDisk` "On this machine"/"En esta máquina", `notDownloaded` "Not downloaded"/"Sin descargar", `downloading` "{received} of {total}"/"{received} de {total}", `checksumFailed` "The download did not match its checksum and was discarded."/"La descarga no coincidió con su suma de verificación y se descartó.", `blockedBySession` "Downloads pause while a session is running."/"Las descargas esperan mientras hay una sesión activa.", `multilingual` "All languages"/"Todos los idiomas", `englishOnly` "English only"/"Solo inglés".

- [ ] **Step 1: Write the failing tests** — `model-section.test.tsx`: each entry renders its size and its language scope; an entry on disk offers Delete and one that is not offers Download; a downloading entry shows a progress figure and offers Cancel; the "next session uses" line names the selected model; with a session running every action is disabled and `models.blockedBySession` is shown. And the rule that outlives this task:

```ts
it("never says one model is better than another", () => {
  render(<ModelSection />);
  const text = screen.getByTestId("model-section").textContent ?? "";
  for (const word of ["accurate", "better", "best", "recommended", "faster"]) {
    expect(text.toLowerCase()).not.toContain(word);
  }
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** `ModelSection` reads `window.api.models.list()` on mount, subscribes to `onProgress`, and re-lists after any action settles. Sizes are formatted from the catalog's byte count. Mount it in `settings-page.tsx` beside the existing transcription-mode control.

- [ ] **Step 4: Run** `bun run verify` → PASS. Then build and look: Settings shows both models, the one on disk reads "On this machine", the other offers Download.

- [ ] **Step 5: Commit** `feat(desktop): the transcription model control`.

---

### Task 5: the instruction, and the records

**Files:**

- Modify: `apps/desktop/src/main/transcription/runtime-locator.ts`, its test, `packages/i18n/messages/en.json`, `es.json`, `docs/progress.md`, `docs/execution-plan.md`, the spec, this plan's checkboxes

- [ ] **Step 1: Point the instruction at the app.** `setupInstructions` currently prints one shell command for both the binary and the model. Split it: a missing **model** says to open Settings and download it; a missing **binary** still prints the script, because that is still true. A missing pair says both. Update the test that pins the message.

- [ ] **Step 2: Run** `bun run verify` and every e2e suite → green; report the real numbers, and report a skip as a skip.

- [ ] **Step 3: Write the records** — a `docs/progress.md` entry in the shape of the existing ones: what the catalog is and why one file feeds both readers, how the download resumes and verifies, what the control shows, what is still missing (the binary, and why that is Stage 2 rather than an oversight), every gate with its real output, and what was not verified. Tick Phase 11's "download with SHA-256 verification and resumable transfers" deliverable in `docs/execution-plan.md`, and note that the transcription half of the two-controls deliverable is done while the reasoning half is not. Mark the spec implemented with this PR's number.

- [ ] **Step 4: Commit** `docs: in-app model download — progress entry, spec marked implemented`.

**Block ends:** push, open the PR, detach the worktree.

---

## Self-review (run by the plan author before handoff)

**Spec coverage.** Catalog → Task 1, including the one-source-of-truth test the spec asks for by name. Download (resume, verify, cancel, atomic rename, progress against a known total) → Task 2. The session guard, deletion and the id-to-path safety → Task 3. The control, its states and the "next session uses" line → Task 4. The missing-model instruction → Task 5. The "may not claim" rule → a test in Task 4 that outlives the task. Migration (someone who already ran the script) → covered by Task 3's on-disk reporting; no code needed, and Task 5's records say so.

**Type consistency.** `WhisperModelEntry` (Task 1) is consumed by `downloadModel` (Task 2), `ModelState` (Task 3) and the control (Task 4). `DownloadProgress` (Task 2) is what Task 3 broadcasts and Task 4 renders. `catalogEntry` (Task 1) is the only id-to-entry resolver, and Task 3's traversal test depends on that being true.

**No forward references.** Every task compiles and passes on its own.
