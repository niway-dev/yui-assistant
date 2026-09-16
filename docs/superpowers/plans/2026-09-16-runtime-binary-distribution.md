# Runtime Binary Distribution (ADR-0012 Stage 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fresh machine gets a working local transcription engine from `bun run dev` → Settings → **Install engine**, with the binary built once by CI, signed, published to the project's R2 bucket, and verified against a checksum pinned inside the app.

**Architecture:** A new `release-runtimes.yml` workflow runs the existing `setup-local-runtimes.sh` in binary-only mode, smoke-tests the result (Metal must initialise from an empty directory), signs and notarises it when the signing secrets exist, and uploads it under `runtimes/<name>/<version>/darwin-arm64/`. In the app, `model-download.ts`'s verified-download core is extracted into an engine-agnostic `downloadArtifact`; a pinned `runtime-catalog.json` says what to fetch and what it must hash to; `runtimes.ipc.ts` clones `models.ipc.ts`; a **Transcription engine** row in Settings and a call to action in the session's engine status line drive it. `resolveWhisperRuntime` keeps its signature and reports whether the missing binary is installable.

**Tech Stack:** TypeScript, Bun, Turborepo, Electron 44.1.1, Vitest (`main` project node, `renderer` project jsdom), React, `@invisible-assistant/i18n`, bash, GitHub Actions (`macos-latest`), Cloudflare R2 via `aws s3`, `codesign` / `xcrun notarytool`.

**Spec:** `docs/superpowers/specs/2026-09-16-runtime-binary-distribution-design.md`. Decision record: `docs/adr/0012-local-runtime-binaries.md` (amended in Task 16).

## Global Constraints

- Everything committed is English: code, comments, tests, commit messages, PR text. Spanish appears only as product copy in `packages/i18n/messages/es.json`.
- **macOS arm64 only.** The catalog has one platform key, `darwin-arm64`. Every other `process.platform-process.arch` pair reports `unavailable`, never an error and never a button.
- **A file at a final path is verified.** Downloads land in `<final>.partial`; only a SHA-256 match earns `chmod` (when asked) and then `rename`. A checksum failure deletes the partial; a cancel keeps it.
- **No download while a session is active, and one download at a time** — the same two rules `models.ipc.ts` already enforces.
- **The catalog never ships placeholders.** `bytes > 0`, `sha256` is 64 hex chars and not all zeros. A test enforces it; PR 2 cannot merge until PR 1's workflow has published a real artifact.
- `setup-local-runtimes.sh` stays the **only** definition of the cmake flags and the whisper.cpp tag (`WHISPER_TAG="v1.9.2"`). CI calls the script; it never re-declares the build.
- Never open, read, grep or copy anything under `cheating-daddy-cris/` or `kaipu-record-monorepo/` (ADR-0002). The R2 publish pattern was already adopted in `.github/workflows/release-desktop.yml`; copy from there.
- `WHISPER_SERVER_VERSION` is derived from the catalog after Task 7; nothing else may hard-code `v1.9.2` in `src/`.
- Existing model-download behaviour and tests do not change: `model-download.test.ts` keeps passing as written until Task 5 moves it, and after the move every case still passes.
- Commands: `bun run --cwd apps/desktop test`; from the repo root `bun run build --filter='@invisible-assistant/*'`, `bun run check-types`, `bun run verify`. Lint `oxlint --deny-warnings`, formatter `oxfmt` (pre-commit hook runs it on staged files).
- A new i18n key goes in BOTH `packages/i18n/messages/en.json` and `es.json` (a parity test enforces it), then `bun run build --filter=@invisible-assistant/i18n`.
- Renderer-facing types live in `src/shared/types` and are exported from `src/shared/types/index.ts`; the renderer never imports from `src/main`.
- One conventional commit per task, ending with the attribution line the dispatch gives you.
- Four PRs, in order: **Part 1 (Tasks 1–4)** pipeline, **Part 2 (Tasks 5–10)** main process, **Part 3 (Tasks 11–15)** renderer, **Part 4 (Task 16)** docs. Each part is a branch off `main` opened as its own PR when its last task is committed.

---

## Part 1 — Producer pipeline (PR 1: `feat/runtime-release-pipeline`)

### Task 1: `setup-local-runtimes.sh --binary-only --output <dir>`

**Files:**

- Modify: `apps/desktop/scripts/setup-local-runtimes.sh`
- Test: `apps/desktop/scripts/setup-local-runtimes.test.ts`

**Interfaces:**

- Produces: the script accepts `--binary-only` (skip model download, `--user-data` no longer required) and `--output <dir>` (write `whisper-server` directly into `<dir>` instead of `<userData>/runtimes/whisper-server/<tag>/`). Prints `whisper-server: <path>` and `whisper-tag: v1.9.2` on success. Exit `2` on bad arguments, with the message on stderr.

- [ ] **Step 1: Write the failing argument-parsing tests**

```ts
// apps/desktop/scripts/setup-local-runtimes.test.ts
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const script = resolve(import.meta.dirname, "setup-local-runtimes.sh");

function run(args: string[]) {
  return spawnSync("bash", [script, ...args], { encoding: "utf8" });
}

describe("setup-local-runtimes.sh arguments", () => {
  it("requires --user-data unless --binary-only is given", () => {
    const result = run([]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/--user-data is required/);
  });

  it("requires --output when --binary-only is given without --user-data", () => {
    const result = run(["--binary-only"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/--output is required with --binary-only/);
  });

  it("rejects --model together with --binary-only", () => {
    const result = run(["--binary-only", "--output", "/tmp/x", "--model", "small.en"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/--model cannot be combined with --binary-only/);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd apps/desktop && bun run test -- scripts/setup-local-runtimes.test.ts`
Expected: FAIL — the first passes already (existing behaviour), the second and third fail because the script does not know `--binary-only`/`--output` ("unknown argument").

- [ ] **Step 3: Implement the flags**

Replace the argument block and the runtime-dir/model sections of `apps/desktop/scripts/setup-local-runtimes.sh` so the file reads:

```bash
#!/usr/bin/env bash
# Builds whisper-server from the pinned whisper.cpp tag and places Whisper
# model weights where the app's runtime locator looks (ADR-0012 Stage 1), or,
# with --binary-only --output <dir>, builds just the binary for the release
# pipeline (ADR-0012 Stage 2, .github/workflows/release-runtimes.yml).
# macOS arm64 only. Usage:
#   scripts/setup-local-runtimes.sh --user-data "<userData>" [--model large-v3-turbo] [--model small.en] [--from-old-config <dir>]
#   scripts/setup-local-runtimes.sh --binary-only --output <dir>
set -euo pipefail

WHISPER_TAG="v1.9.2"

CATALOG="$(cd "$(dirname "$0")/.." && pwd)/src/shared/models/whisper-catalog.json"
model_field() {
  bun -e 'const c=require(process.argv[1]);const m=c.models.find(m=>m.id===process.argv[2]);
    if(!m){process.exit(1)};console.log(m[process.argv[3]])' "$CATALOG" "$1" "$2"
}
catalog_field() {
  bun -e 'const c=require(process.argv[1]);console.log(c[process.argv[2]])' "$CATALOG" "$1"
}

USER_DATA=""; MODELS=(); FROM_OLD_CONFIG=""; BINARY_ONLY=0; OUTPUT=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --user-data) USER_DATA="$2"; shift 2 ;;
    --model) MODELS+=("$2"); shift 2 ;;
    --from-old-config) FROM_OLD_CONFIG="$2"; shift 2 ;;
    --binary-only) BINARY_ONLY=1; shift ;;
    --output) OUTPUT="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [[ "$BINARY_ONLY" == 1 ]]; then
  [[ ${#MODELS[@]} -eq 0 ]] || { echo "--model cannot be combined with --binary-only" >&2; exit 2; }
  [[ -n "$OUTPUT" || -n "$USER_DATA" ]] || { echo "--output is required with --binary-only" >&2; exit 2; }
else
  [[ -n "$USER_DATA" ]] || { echo "--user-data is required (Electron's app.getPath('userData'))" >&2; exit 2; }
  [[ ${#MODELS[@]} -gt 0 ]] || MODELS=("large-v3-turbo")
fi
[[ "$(uname -s)-$(uname -m)" == "Darwin-arm64" ]] || { echo "this script targets macOS arm64 only" >&2; exit 1; }
command -v cmake >/dev/null || { echo "cmake is required: brew install cmake" >&2; exit 1; }

if [[ -n "$OUTPUT" ]]; then
  RUNTIME_DIR="$OUTPUT"
else
  RUNTIME_DIR="$USER_DATA/runtimes/whisper-server/$WHISPER_TAG"
fi
mkdir -p "$RUNTIME_DIR"

if [[ ! -x "$RUNTIME_DIR/whisper-server" ]]; then
  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT
  git clone --depth 1 --branch "$WHISPER_TAG" https://github.com/ggml-org/whisper.cpp.git "$WORK/whisper.cpp"
  cmake -S "$WORK/whisper.cpp" -B "$WORK/build" -DWHISPER_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DCMAKE_BUILD_TYPE=Release
  cmake --build "$WORK/build" --config Release --target whisper-server -j
  cp "$WORK/build/bin/whisper-server" "$RUNTIME_DIR/whisper-server"
  chmod +x "$RUNTIME_DIR/whisper-server"
fi
echo "whisper-server: $RUNTIME_DIR/whisper-server"
echo "whisper-tag: $WHISPER_TAG"

[[ "$BINARY_ONLY" == 1 ]] && exit 0

MODEL_DIR="$USER_DATA/models/whisper"
mkdir -p "$MODEL_DIR"
SOURCE_REVISION="$(catalog_field sourceRevision)"

for MODEL in "${MODELS[@]}"; do
  FILE="ggml-$MODEL.bin"; TARGET="$MODEL_DIR/$FILE"
  EXPECTED="$(model_field "$MODEL" sha256)" || { echo "no pinned checksum for model $MODEL" >&2; exit 1; }
  if [[ ! -f "$TARGET" ]]; then
    if [[ -n "$FROM_OLD_CONFIG" && -f "$FROM_OLD_CONFIG/models/whisper/$FILE" ]]; then
      cp "$FROM_OLD_CONFIG/models/whisper/$FILE" "$TARGET.partial"
    else
      curl -L -C - --fail -o "$TARGET.partial" "https://huggingface.co/ggerganov/whisper.cpp/resolve/$SOURCE_REVISION/$FILE"
    fi
    ACTUAL="$(shasum -a 256 "$TARGET.partial" | cut -d' ' -f1)"
    if [[ "$ACTUAL" != "$EXPECTED" ]]; then rm -f "$TARGET.partial"; echo "checksum mismatch for $FILE: $ACTUAL" >&2; exit 1; fi
    mv "$TARGET.partial" "$TARGET"
  fi
  echo "model: $TARGET"
done
```

Keep the model loop exactly as it is today (only moved below the early exit). The argument checks run **before** the `uname`/`cmake` checks so the tests pass on any machine.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd apps/desktop && bun run test -- scripts/setup-local-runtimes.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/scripts/setup-local-runtimes.sh apps/desktop/scripts/setup-local-runtimes.test.ts
git commit -m "feat(desktop): let setup-local-runtimes.sh build only the binary into a chosen directory"
```

---

### Task 2: The Metal smoke gate, `scripts/runtime-smoke.sh`

**Files:**

- Create: `apps/desktop/scripts/runtime-smoke.sh`
- Test: `apps/desktop/scripts/runtime-smoke.test.ts`

**Interfaces:**

- Produces: `bash scripts/runtime-smoke.sh <path-to-whisper-server>` exits `0` when the binary, copied alone into an empty temp directory, starts with a tiny model, answers `GET /` on its port, and its stderr contains `ggml_metal_init` (whisper.cpp v1.9.2's Metal backend log line) without `default.metallib` errors; exits `1` otherwise with the captured log on stderr. This is the pipeline's gate and the local check that decides the artifact format (spec §2.3).

- [ ] **Step 1: Write the failing tests (argument handling only — the real gate needs a real binary)**

```ts
// apps/desktop/scripts/runtime-smoke.test.ts
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const script = resolve(import.meta.dirname, "runtime-smoke.sh");

describe("runtime-smoke.sh arguments", () => {
  it("requires the binary path", () => {
    const result = spawnSync("bash", [script], { encoding: "utf8" });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/usage: runtime-smoke.sh <whisper-server>/);
  });

  it("fails clearly when the binary does not exist", () => {
    const result = spawnSync("bash", [script, "/nonexistent/whisper-server"], { encoding: "utf8" });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/not an executable/);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd apps/desktop && bun run test -- scripts/runtime-smoke.test.ts`
Expected: FAIL — `bash: .../runtime-smoke.sh: No such file or directory`.

- [ ] **Step 3: Write the script**

```bash
#!/usr/bin/env bash
# Proves a whisper-server binary runs on its own (ADR-0012 Stage 2 gate):
# copied alone into an empty directory, it must start with a tiny model,
# answer HTTP on its port, and initialise Metal — i.e. the shader library is
# embedded, not looked up beside the executable. Used by
# .github/workflows/release-runtimes.yml before anything is published, and by
# hand to decide the artifact format (spec 2026-09-16 §2.3).
set -euo pipefail

BINARY="${1:-}"
[[ -n "$BINARY" ]] || { echo "usage: runtime-smoke.sh <whisper-server>" >&2; exit 2; }
[[ -x "$BINARY" ]] || { echo "not an executable: $BINARY" >&2; exit 2; }

CATALOG="$(cd "$(dirname "$0")/.." && pwd)/src/shared/models/whisper-catalog.json"
SOURCE_REVISION="$(bun -e 'console.log(require(process.argv[1]).sourceRevision)' "$CATALOG")"
# tiny.en is not in the app's catalog on purpose (it is not a product model);
# it is the smallest weight file that lets the server come up, ~75 MB.
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/$SOURCE_REVISION/ggml-tiny.en.bin"

WORK="$(mktemp -d)"
LOG="$WORK/server.log"
cleanup() {
  [[ -n "${SERVER_PID:-}" ]] && kill "$SERVER_PID" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

cp "$BINARY" "$WORK/whisper-server"
curl -L --fail -sS -o "$WORK/ggml-tiny.en.bin" "$MODEL_URL"

PORT="$(bun -e 'const s=require("net").createServer();s.listen(0,()=>{console.log(s.address().port);s.close()})')"
(cd "$WORK" && ./whisper-server --model ggml-tiny.en.bin --host 127.0.0.1 --port "$PORT" >"$LOG" 2>&1) &
SERVER_PID=$!

for _ in $(seq 1 60); do
  if curl -sS -o /dev/null "http://127.0.0.1:$PORT/"; then READY=1; break; fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then break; fi
  sleep 1
done

if [[ "${READY:-0}" != 1 ]]; then
  echo "whisper-server did not answer on port $PORT" >&2; cat "$LOG" >&2; exit 1
fi
if ! grep -q "ggml_metal_init" "$LOG"; then
  echo "Metal was not initialised (no ggml_metal_init in the log)" >&2; cat "$LOG" >&2; exit 1
fi
if grep -qi "metallib" "$LOG" && grep -qiE "error|failed|not found" "$LOG"; then
  echo "Metal reported a shader library problem — the binary needs default.metallib beside it; switch the artifact format (spec §2.3)" >&2
  cat "$LOG" >&2; exit 1
fi

echo "smoke: ok (Metal initialised, HTTP answered on $PORT)"
```

`chmod +x apps/desktop/scripts/runtime-smoke.sh`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd apps/desktop && bun run test -- scripts/runtime-smoke.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Run the real gate once, locally, and record the outcome**

Run (this builds whisper.cpp; needs cmake and a few minutes):

```bash
cd apps/desktop
bash scripts/setup-local-runtimes.sh --binary-only --output /tmp/whisper-smoke
bash scripts/runtime-smoke.sh /tmp/whisper-smoke/whisper-server
```

Expected: `smoke: ok (Metal initialised, HTTP answered on <port>)`.

If instead it reports a `metallib` problem, **stop and raise it**: the spec's fallback is a `tar.gz` artifact with `default.metallib` beside the binary, which changes Tasks 3, 5 and 9. Do not continue on the raw-binary path without confirming.

Write the exact result (the `smoke:` line, or the failure) into the PR description for Part 1.

- [ ] **Step 6: Commit**

```bash
git add apps/desktop/scripts/runtime-smoke.sh apps/desktop/scripts/runtime-smoke.test.ts
git commit -m "feat(desktop): add runtime-smoke.sh, the standalone Metal gate for whisper-server"
```

---

### Task 3: `release-runtimes.yml`

**Files:**

- Create: `.github/workflows/release-runtimes.yml`

**Interfaces:**

- Consumes: Task 1's `--binary-only --output`, Task 2's `runtime-smoke.sh`.
- Produces: objects at `s3://$R2_RELEASES_BUCKET/runtimes/whisper-server/<version>/darwin-arm64/{whisper-server,whisper-server.sha256,provenance.json}` and a job summary containing the catalog JSON block. Environment `production` must define variable `R2_RELEASES_BUCKET` and secrets `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_ACCOUNT_ID`; signing secrets `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` are optional.

- [ ] **Step 1: Write the workflow**

````yaml
name: Release Runtimes

# Builds a local engine binary from its pinned upstream tag, proves it runs on
# its own (scripts/runtime-smoke.sh), signs + notarises it when the signing
# secrets exist, and publishes it to the project's R2 bucket under
# runtimes/<name>/<version>/darwin-arm64/. ADR-0012 Stage 2; design in
# docs/superpowers/specs/2026-09-16-runtime-binary-distribution-design.md.
#
# Separate from release-desktop.yml on purpose: an engine is versioned by its
# upstream tag, not by the app version. The app pins what it installs in
# apps/desktop/src/shared/models/runtime-catalog.json; this workflow's job
# summary prints the block to paste there.
#
# Trigger: push a `runtime-whisper-server-v*` tag, or run manually with inputs.
# Secrets live in the `production` Environment — the same ones
# release-desktop.yml documents, plus the variable R2_RELEASES_BUCKET.

on:
  push:
    tags:
      - "runtime-whisper-server-v*.*.*"
  workflow_dispatch:
    inputs:
      runtime:
        description: "Runtime name"
        required: true
        default: "whisper-server"
        type: choice
        options: [whisper-server]
      publish:
        description: "Upload to R2 (manual runs default to a dry run)"
        required: true
        default: false
        type: boolean

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  build-macos-arm64:
    name: Build, gate, sign & publish (macOS arm64)
    runs-on: macos-latest
    timeout-minutes: 45
    environment: production
    env:
      RUNTIME: ${{ github.event.inputs.runtime || 'whisper-server' }}
      PLATFORM: darwin-arm64
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Setup Bun
        uses: oven-sh/setup-bun@v2
        with:
          bun-version: 1.3.4

      - name: Build from the pinned tag
        working-directory: apps/desktop
        run: |
          test "$RUNTIME" = "whisper-server" || { echo "::error::only whisper-server is wired so far"; exit 1; }
          bash scripts/setup-local-runtimes.sh --binary-only --output "$RUNNER_TEMP/out" | tee "$RUNNER_TEMP/build.log"
          VERSION="$(grep '^whisper-tag: ' "$RUNNER_TEMP/build.log" | cut -d' ' -f2)"
          echo "VERSION=$VERSION" >> "$GITHUB_ENV"
          echo "BINARY=$RUNNER_TEMP/out/whisper-server" >> "$GITHUB_ENV"

      - name: Tag must match the pinned version
        if: startsWith(github.ref, 'refs/tags/')
        run: |
          TAG_VERSION="${GITHUB_REF_NAME#runtime-${RUNTIME}-}"
          test "$TAG_VERSION" = "$VERSION" || {
            echo "::error::tag says $TAG_VERSION but setup-local-runtimes.sh pins $VERSION — bump WHISPER_TAG first"
            exit 1
          }

      - name: Smoke gate (standalone, Metal)
        working-directory: apps/desktop
        run: bash scripts/runtime-smoke.sh "$BINARY"

      - name: Import signing certificate
        if: ${{ env.CSC_LINK != '' }}
        env:
          CSC_LINK: ${{ secrets.CSC_LINK }}
          CSC_KEY_PASSWORD: ${{ secrets.CSC_KEY_PASSWORD }}
        run: |
          KEYCHAIN="$RUNNER_TEMP/signing.keychain-db"
          security create-keychain -p "" "$KEYCHAIN"
          security set-keychain-settings -lut 21600 "$KEYCHAIN"
          security unlock-keychain -p "" "$KEYCHAIN"
          printf '%s' "$CSC_LINK" | base64 --decode > "$RUNNER_TEMP/cert.p12"
          security import "$RUNNER_TEMP/cert.p12" -P "$CSC_KEY_PASSWORD" -A -t cert -f pkcs12 -k "$KEYCHAIN"
          security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "" "$KEYCHAIN"
          security list-keychain -d user -s "$KEYCHAIN"
          IDENTITY="$(security find-identity -v -p codesigning "$KEYCHAIN" | grep 'Developer ID Application' | head -1 | sed -E 's/.*"(.*)"/\1/')"
          test -n "$IDENTITY" || { echo "::error::no Developer ID Application identity in CSC_LINK"; exit 1; }
          echo "SIGN_IDENTITY=$IDENTITY" >> "$GITHUB_ENV"

      - name: Sign and notarise
        if: ${{ env.SIGN_IDENTITY != '' }}
        env:
          APPLE_API_KEY_SECRET: ${{ secrets.APPLE_API_KEY }}
          APPLE_API_KEY_ID: ${{ secrets.APPLE_API_KEY_ID }}
          APPLE_API_ISSUER: ${{ secrets.APPLE_API_ISSUER }}
        run: |
          codesign --force --sign "$SIGN_IDENTITY" --options runtime --timestamp "$BINARY"
          codesign --verify --strict --verbose=2 "$BINARY"
          KEY_PATH="$RUNNER_TEMP/apple_api_key.p8"
          if printf '%s' "$APPLE_API_KEY_SECRET" | grep -q "BEGIN PRIVATE KEY"; then
            printf '%s' "$APPLE_API_KEY_SECRET" > "$KEY_PATH"
          else
            printf '%s' "$APPLE_API_KEY_SECRET" | base64 --decode > "$KEY_PATH"
          fi
          # A bare Mach-O cannot be submitted or stapled; the zip is only the
          # submission vehicle. The published object is the signed binary itself.
          ditto -c -k --keepParent "$BINARY" "$RUNNER_TEMP/submit.zip"
          xcrun notarytool submit "$RUNNER_TEMP/submit.zip" --key "$KEY_PATH" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER" --wait
          echo "SIGNED=true" >> "$GITHUB_ENV"

      - name: Checksum and provenance
        run: |
          SHA="$(shasum -a 256 "$BINARY" | cut -d' ' -f1)"
          BYTES="$(stat -f%z "$BINARY")"
          COMMIT="$(git ls-remote https://github.com/ggml-org/whisper.cpp.git "refs/tags/$VERSION^{}" | cut -f1)"
          echo "$SHA  whisper-server" > "$RUNNER_TEMP/out/whisper-server.sha256"
          cat > "$RUNNER_TEMP/out/provenance.json" <<EOF
          {
            "name": "$RUNTIME",
            "version": "$VERSION",
            "platform": "$PLATFORM",
            "upstream": "https://github.com/ggml-org/whisper.cpp",
            "upstreamCommit": "$COMMIT",
            "cmakeFlags": "-DWHISPER_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DCMAKE_BUILD_TYPE=Release",
            "builtAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
            "builtBy": "github-actions run ${{ github.run_id }}",
            "signed": ${SIGNED:-false},
            "sha256": "$SHA",
            "bytes": $BYTES
          }
          EOF
          echo "SHA=$SHA" >> "$GITHUB_ENV"
          echo "BYTES=$BYTES" >> "$GITHUB_ENV"

      - name: Publish to R2
        if: ${{ startsWith(github.ref, 'refs/tags/') || github.event.inputs.publish == 'true' }}
        env:
          AWS_ACCESS_KEY_ID: ${{ secrets.R2_ACCESS_KEY_ID }}
          AWS_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}
          AWS_DEFAULT_REGION: auto
          R2_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          R2_BUCKET: ${{ vars.R2_RELEASES_BUCKET }}
        run: |
          test -n "$R2_BUCKET" || { echo "::error::R2_RELEASES_BUCKET is not set in the production Environment"; exit 1; }
          ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
          PREFIX="runtimes/${RUNTIME}/${VERSION}/${PLATFORM}"
          # Never overwrite a published version: a catalog somewhere may pin its hash.
          if aws s3 ls "s3://${R2_BUCKET}/${PREFIX}/whisper-server" --endpoint-url "$ENDPOINT" >/dev/null 2>&1; then
            echo "::error::${PREFIX}/whisper-server already exists — bump the version instead of republishing"
            exit 1
          fi
          aws s3 cp "$RUNNER_TEMP/out/whisper-server" "s3://${R2_BUCKET}/${PREFIX}/whisper-server" --content-type application/octet-stream --endpoint-url "$ENDPOINT"
          aws s3 cp "$RUNNER_TEMP/out/whisper-server.sha256" "s3://${R2_BUCKET}/${PREFIX}/whisper-server.sha256" --content-type text/plain --endpoint-url "$ENDPOINT"
          aws s3 cp "$RUNNER_TEMP/out/provenance.json" "s3://${R2_BUCKET}/${PREFIX}/provenance.json" --content-type application/json --endpoint-url "$ENDPOINT"

      - name: Job summary (catalog block)
        run: |
          {
            echo "## $RUNTIME $VERSION ($PLATFORM)"
            echo
            echo "- signed: ${SIGNED:-false}"
            echo "- published: ${{ startsWith(github.ref, 'refs/tags/') || github.event.inputs.publish == 'true' }}"
            echo
            echo '```json'
            cat <<EOF
          {
            "name": "$RUNTIME",
            "version": "$VERSION",
            "platform": "$PLATFORM",
            "path": "runtimes/$RUNTIME/$VERSION/$PLATFORM/whisper-server",
            "bytes": $BYTES,
            "sha256": "$SHA",
            "license": "MIT",
            "source": "https://github.com/ggml-org/whisper.cpp/tree/$VERSION"
          }
          EOF
            echo '```'
          } >> "$GITHUB_STEP_SUMMARY"

      - name: Upload build as workflow artifact (dry runs)
        if: ${{ !startsWith(github.ref, 'refs/tags/') && github.event.inputs.publish != 'true' }}
        uses: actions/upload-artifact@v4
        with:
          name: ${{ env.RUNTIME }}-${{ env.VERSION }}-${{ env.PLATFORM }}
          path: ${{ runner.temp }}/out/
          if-no-files-found: error
          retention-days: 3
````

Notes for the implementer:

- `env.CSC_LINK != ''` in an `if:` needs the secret mapped into `env` at job level to be readable; if the runner rejects the expression, add `CSC_LINK_PRESENT: ${{ secrets.CSC_LINK != '' }}` to the job `env` and test that instead.
- `aws` is preinstalled on `macos-latest`; if not, add `brew install awscli` before the publish step.

- [ ] **Step 2: Validate the YAML**

Run: `bunx yaml-lint .github/workflows/release-runtimes.yml` (or `bun -e 'require("yaml").parse(require("fs").readFileSync(".github/workflows/release-runtimes.yml","utf8"))'` if `yaml` is already in `node_modules`).
Expected: no parse errors.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/release-runtimes.yml
git commit -m "ci: add release-runtimes workflow that builds, gates, signs and publishes whisper-server"
```

---

### Task 4: Open PR 1, run the workflow, capture the catalog values

**Files:** none (process task).

- [ ] **Step 1: Push the branch and open the PR**

```bash
git push -u origin feat/runtime-release-pipeline
gh pr create --title "feat: release pipeline for local runtime binaries (ADR-0012 Stage 2, part 1)" --body-file - <<'EOF'
## Summary
- `setup-local-runtimes.sh --binary-only --output <dir>` — the one build definition, now callable by CI
- `scripts/runtime-smoke.sh` — proves the binary runs standalone with Metal (result of the local run: <paste the `smoke:` line from Task 2>)
- `.github/workflows/release-runtimes.yml` — build → gate → sign/notarise when secrets exist → publish to R2 `runtimes/`

Spec: `docs/superpowers/specs/2026-09-16-runtime-binary-distribution-design.md`

## Before merging (product owner)
- [ ] R2 bucket `invisible-assistant-releases` exists with public access (r2.dev for now)
- [ ] Environment `production`: variable `R2_RELEASES_BUCKET`, secrets `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_ACCOUNT_ID`
- [ ] `workflow_dispatch` dry run green (no publish)

## Test plan
- [ ] `bun run --cwd apps/desktop test` green
- [ ] Dry run of the workflow from this branch: build + smoke gate pass
- [ ] After merge: push tag `runtime-whisper-server-v1.9.2`; the job summary's JSON block is what PR 2 pastes into `runtime-catalog.json`
EOF
```

- [ ] **Step 2: Dry run from the branch**

In GitHub → Actions → Release Runtimes → Run workflow (branch: `feat/runtime-release-pipeline`, publish: false). Expected: green; artifact `whisper-server-v1.9.2-darwin-arm64` attached; summary shows `signed: false` unless the signing secrets exist.

- [ ] **Step 3: After merge — publish**

```bash
git checkout main && git pull
git tag runtime-whisper-server-v1.9.2
git push origin runtime-whisper-server-v1.9.2
```

Expected: the tag run publishes three objects. Confirm from any machine:

```bash
curl -fsSL "https://<bucket-public-host>/runtimes/whisper-server/v1.9.2/darwin-arm64/whisper-server.sha256"
curl -fsSL -o /tmp/ws "https://<bucket-public-host>/runtimes/whisper-server/v1.9.2/darwin-arm64/whisper-server" && shasum -a 256 /tmp/ws
```

Both hashes must match the summary. Keep the summary's JSON block and the public host — Task 6 needs them.

---

## Part 2 — Main process (PR 2: `feat/runtime-install-main`)

### Task 5: Extract `downloadArtifact` from `downloadModel`

**Files:**

- Create: `apps/desktop/src/main/downloads/artifact-download.ts`
- Create: `apps/desktop/src/main/downloads/artifact-download.test.ts` (moved from `src/main/transcription/model-download.test.ts`, generalised)
- Modify: `apps/desktop/src/main/transcription/model-download.ts`
- Modify: `apps/desktop/src/main/transcription/model-download.test.ts` (shrinks to the wrapper's mapping)

**Interfaces:**

- Produces:

  ```ts
  export interface ArtifactProgress { receivedBytes: number; totalBytes: number }
  export interface DownloadArtifactOptions {
    url: string; bytes: number; sha256: string; finalPath: string;
    mode?: number; signal: AbortSignal;
    onProgress: (progress: ArtifactProgress) => void; fetchImpl?: typeof fetch;
  }
  export type DownloadOutcome =
    | { status: "done"; path: string } | { status: "cancelled" }
    | { status: "checksum-failed"; expected: string; actual: string }
    | { status: "failed"; message: string };
  export function downloadArtifact(options: DownloadArtifactOptions): Promise<DownloadOutcome>;
  ```

  `model-download.ts` keeps exporting `DownloadProgress`, `DownloadOutcome` (re-export), `DownloadModelOptions`, `downloadModel`.

- [ ] **Step 1: Move the test file and rewrite it against `downloadArtifact`**

`git mv apps/desktop/src/main/transcription/model-download.test.ts apps/desktop/src/main/downloads/artifact-download.test.ts`, then change the fixture and calls. The server fixture stays identical; the entry becomes plain options:

```ts
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { downloadArtifact, type DownloadArtifactOptions } from "./artifact-download";

const body = Buffer.from("a".repeat(64), "utf8");
const corrupted = Buffer.concat([Buffer.from("Z"), body.subarray(1)]);
const sha256 = createHash("sha256").update(body).digest("hex");

// ...keep the existing server fixture (rangeHeaders, servedBytes, ignoreRange,
// stallAfterBytes, responseBody) exactly as it is today...

function options(overrides: Partial<DownloadArtifactOptions> = {}): DownloadArtifactOptions {
  return {
    url: `${baseUrl}/artifact.bin`,
    bytes: body.length,
    sha256,
    finalPath: join(dir, "artifact.bin"),
    signal: new AbortController().signal,
    onProgress: () => {},
    ...overrides,
  };
}

// Port every existing `it(...)` case 1:1, replacing `downloadModel({ entry, directory, ... })`
// with `downloadArtifact(options({ ... }))` and `join(dir, entry.file)` with `join(dir, "artifact.bin")`.

describe("downloadArtifact mode", () => {
  it("applies the requested mode before the file appears at its final path", async () => {
    const finalPath = join(dir, "bin");
    const outcome = await downloadArtifact(options({ finalPath, mode: 0o755 }));
    expect(outcome.status).toBe("done");
    expect(statSync(finalPath).mode & 0o777).toBe(0o755);
    expect(existsSync(`${finalPath}.partial`)).toBe(false);
  });

  it("leaves the default mode alone when none is requested", async () => {
    const finalPath = join(dir, "plain");
    await downloadArtifact(options({ finalPath }));
    expect(statSync(finalPath).mode & 0o111).toBe(0);
  });
});
```

Also write the new, smaller `src/main/transcription/model-download.test.ts`:

```ts
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WhisperModelEntry } from "../../shared/models/catalog";
import { downloadModel } from "./model-download";

const body = Buffer.from("model", "utf8");
const entry: WhisperModelEntry = {
  id: "test-model",
  file: "ggml-test-model.bin",
  verified: true,
  bytes: body.length,
  sha256: createHash("sha256").update(body).digest("hex"),
  languages: ["en"],
  runtime: "v1.9.2",
  license: "MIT",
  accepts: ["text"],
  benchmark: null,
};

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "model-download-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe("downloadModel", () => {
  it("maps a catalog entry onto the artifact downloader and reports progress with the model id", async () => {
    const fetchImpl = vi.fn(async () => new Response(body, { status: 200 }));
    const progress: Array<{ modelId: string; receivedBytes: number; totalBytes: number }> = [];
    const outcome = await downloadModel({
      entry,
      directory: dir,
      signal: new AbortController().signal,
      onProgress: (p) => progress.push(p),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(entry.file);
    expect(progress.at(-1)).toEqual({ modelId: "test-model", receivedBytes: body.length, totalBytes: body.length });
  });
});
```

- [ ] **Step 2: Run both files to verify they fail**

Run: `cd apps/desktop && bun run test -- src/main/downloads src/main/transcription/model-download.test.ts`
Expected: FAIL — `./artifact-download` does not exist; wrapper test fails on progress shape only after Step 3 if the mapping is wrong.

- [ ] **Step 3: Create `artifact-download.ts` and shrink `model-download.ts`**

`apps/desktop/src/main/downloads/artifact-download.ts` — move the whole body of today's `downloadModel` here, with these changes: take `url`, `bytes`, `sha256`, `finalPath` from options instead of `entry`/`directory`; `mkdirSync(dirname(finalPath), { recursive: true })`; `onProgress({ receivedBytes, totalBytes: bytes })`; after the hash matches and before `renameSync`: `if (options.mode !== undefined) chmodSync(partialPath, options.mode);`. Move `discardBody`, `writeChunk`, `endStream`, `hashFile`, `describeError` with it. Keep every comment that explains an invariant.

`apps/desktop/src/main/transcription/model-download.ts` becomes:

```ts
import { join } from "node:path";
import { modelDownloadUrl, type WhisperModelEntry } from "../../shared/models/catalog";
import { downloadArtifact, type DownloadOutcome } from "../downloads/artifact-download";

export type { DownloadOutcome } from "../downloads/artifact-download";

export interface DownloadProgress {
  modelId: string;
  receivedBytes: number;
  totalBytes: number;
}

export interface DownloadModelOptions {
  entry: WhisperModelEntry;
  /** `<userData>/models/whisper` — the layout `runtime-locator.ts` already resolves. */
  directory: string;
  signal: AbortSignal;
  onProgress: (progress: DownloadProgress) => void;
  fetchImpl?: typeof fetch;
}

/** A catalog model is one artifact: the verified-download rules live in `downloadArtifact`. */
export function downloadModel(options: DownloadModelOptions): Promise<DownloadOutcome> {
  const { entry } = options;
  return downloadArtifact({
    url: modelDownloadUrl(entry),
    bytes: entry.bytes,
    sha256: entry.sha256,
    finalPath: join(options.directory, entry.file),
    signal: options.signal,
    fetchImpl: options.fetchImpl,
    onProgress: ({ receivedBytes, totalBytes }) =>
      options.onProgress({ modelId: entry.id, receivedBytes, totalBytes }),
  });
}
```

- [ ] **Step 4: Run the whole main suite**

Run: `cd apps/desktop && bun run test`
Expected: PASS — every former `model-download` case passes under `artifact-download.test.ts`, the two `mode` cases pass, `models.ipc.test.ts` untouched and green.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/downloads apps/desktop/src/main/transcription/model-download.ts apps/desktop/src/main/transcription/model-download.test.ts
git commit -m "refactor(desktop): extract the verified artifact downloader from model-download"
```

---

### Task 6: The runtime catalog

**Files:**

- Create: `apps/desktop/src/shared/models/runtime-catalog.json`
- Create: `apps/desktop/src/shared/models/runtime-catalog.ts`
- Create: `apps/desktop/src/shared/models/runtime-catalog.test.ts`
- Modify: `apps/desktop/src/shared/types/index.ts` (re-export)

**Interfaces:**

- Produces:

  ```ts
  export type RuntimePlatform = "darwin-arm64";
  export interface RuntimeEntry { name: string; version: string; platform: RuntimePlatform; path: string; bytes: number; sha256: string; license: string; source: string }
  export interface RuntimeCatalog { revision: number; host: string; runtimes: RuntimeEntry[] }
  export const RUNTIME_CATALOG: RuntimeCatalog;
  export const RUNTIME_NAMES: readonly string[];               // distinct names, catalog order
  export function platformKey(platform: string, arch: string): string;  // `${platform}-${arch}`
  export function runtimeEntry(name: string, platform: string): RuntimeEntry | null;
  export function runtimeVersion(name: string): string;        // throws for an unknown name
  export function runtimeDownloadUrl(entry: RuntimeEntry): string;  // `${host}/${path}`
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// apps/desktop/src/shared/models/runtime-catalog.test.ts
import { describe, expect, it } from "vitest";
import {
  RUNTIME_CATALOG,
  RUNTIME_NAMES,
  platformKey,
  runtimeDownloadUrl,
  runtimeEntry,
  runtimeVersion,
} from "./runtime-catalog";

describe("runtime catalog", () => {
  it("ships whisper-server for darwin-arm64 with real, non-placeholder values", () => {
    const entry = runtimeEntry("whisper-server", "darwin-arm64");
    expect(entry).not.toBeNull();
    expect(entry!.bytes).toBeGreaterThan(0);
    expect(entry!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(entry!.sha256).not.toMatch(/^0+$/);
  });

  it("builds the download URL under the catalog host", () => {
    const entry = runtimeEntry("whisper-server", "darwin-arm64")!;
    expect(runtimeDownloadUrl(entry)).toBe(`${RUNTIME_CATALOG.host}/${entry.path}`);
    expect(RUNTIME_CATALOG.host).toMatch(/^https:\/\/[^/]+$/);
  });

  it("keeps one version per runtime name", () => {
    expect(runtimeVersion("whisper-server")).toBe("v1.9.2");
    expect(() => runtimeVersion("nope")).toThrow(/unknown runtime/);
  });

  it("returns null for a platform it does not ship", () => {
    expect(runtimeEntry("whisper-server", "win32-x64")).toBeNull();
    expect(runtimeEntry("whisper-server", "darwin-x64")).toBeNull();
  });

  it("lists distinct names in catalog order", () => {
    expect(RUNTIME_NAMES).toEqual(["whisper-server"]);
  });

  it("derives the platform key from process values", () => {
    expect(platformKey("darwin", "arm64")).toBe("darwin-arm64");
    expect(platformKey("win32", "x64")).toBe("win32-x64");
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/desktop && bun run test -- src/shared/models/runtime-catalog.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the JSON with the values from Task 4's job summary**

```json
{
  "revision": 1,
  "host": "https://releases.invisibleassistant.example",
  "runtimes": [
    {
      "name": "whisper-server",
      "version": "v1.9.2",
      "platform": "darwin-arm64",
      "path": "runtimes/whisper-server/v1.9.2/darwin-arm64/whisper-server",
      "bytes": <BYTES from the job summary>,
      "sha256": "<SHA from the job summary>",
      "license": "MIT",
      "source": "https://github.com/ggml-org/whisper.cpp/tree/v1.9.2"
    }
  ]
}
```

Set `host` to the bucket's real public host (r2.dev URL for now, no trailing slash). The placeholder `releases.invisibleassistant.example` is only for reading the spec — a real URL must be here before this task's commit, because Task 15's e2e downloads from it.

- [ ] **Step 4: Write `runtime-catalog.ts`**

Same hand-written `assert*` style as `catalog.ts` (this repo validates catalogs with explicit checks, not zod):

```ts
import rawCatalog from "./runtime-catalog.json";

/** The only platform any runtime ships for today (spec 2026-09-16 §2.4). */
export type RuntimePlatform = "darwin-arm64";
const RUNTIME_PLATFORMS: readonly RuntimePlatform[] = ["darwin-arm64"];

export interface RuntimeEntry {
  name: string;
  version: string;
  platform: RuntimePlatform;
  /** Object key under `host`; the on-disk path is derived from `name`/`version`, never from this. */
  path: string;
  bytes: number;
  sha256: string;
  license: string;
  source: string;
}

export interface RuntimeCatalog {
  revision: number;
  /** Public host of the release bucket, no trailing slash. One place to change when the domain changes. */
  host: string;
  runtimes: RuntimeEntry[];
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const HOST_PATTERN = /^https:\/\/[^/]+$/;

function fail(index: number, message: string): never {
  throw new Error(`runtime-catalog.json: runtimes[${index}].${message}`);
}

function assertEntry(value: unknown, index: number): asserts value is RuntimeEntry {
  if (typeof value !== "object" || value === null) throw new Error(`runtime-catalog.json: runtimes[${index}] is not an object`);
  const entry = value as Record<string, unknown>;
  if (typeof entry.name !== "string" || !/^[a-z][a-z0-9-]*$/.test(entry.name)) fail(index, "name is not a lowercase slug");
  if (typeof entry.version !== "string" || entry.version.length === 0) fail(index, "version is not a non-empty string");
  if (!RUNTIME_PLATFORMS.includes(entry.platform as RuntimePlatform)) fail(index, `platform is not one of ${RUNTIME_PLATFORMS.join("/")}`);
  if (typeof entry.path !== "string" || entry.path.startsWith("/") || entry.path.includes("..")) fail(index, "path must be a relative object key without '..'");
  if (typeof entry.bytes !== "number" || !Number.isInteger(entry.bytes) || entry.bytes <= 0) fail(index, "bytes is not a positive integer");
  if (typeof entry.sha256 !== "string" || !SHA256_PATTERN.test(entry.sha256) || /^0+$/.test(entry.sha256)) fail(index, "sha256 is not a real 64-char hex digest");
  if (typeof entry.license !== "string" || entry.license.length === 0) fail(index, "license is not a non-empty string");
  if (typeof entry.source !== "string" || !entry.source.startsWith("https://")) fail(index, "source is not an https URL");
}

function assertCatalog(value: unknown): asserts value is RuntimeCatalog {
  if (typeof value !== "object" || value === null) throw new Error("runtime-catalog.json: root is not an object");
  const catalog = value as Record<string, unknown>;
  if (typeof catalog.revision !== "number" || !Number.isInteger(catalog.revision)) throw new Error("runtime-catalog.json: revision is not an integer");
  if (typeof catalog.host !== "string" || !HOST_PATTERN.test(catalog.host)) throw new Error("runtime-catalog.json: host is not an https origin without a path");
  if (!Array.isArray(catalog.runtimes) || catalog.runtimes.length === 0) throw new Error("runtime-catalog.json: runtimes is not a non-empty array");
  catalog.runtimes.forEach((entry, index) => assertEntry(entry, index));
  // One version per name: the on-disk layout `runtimes/<name>/<version>/` and
  // the locator both assume it.
  const versions = new Map<string, string>();
  (catalog.runtimes as RuntimeEntry[]).forEach((entry, index) => {
    const seen = versions.get(entry.name);
    if (seen !== undefined && seen !== entry.version) fail(index, `version ${entry.version} differs from ${seen} for the same name`);
    versions.set(entry.name, entry.version);
  });
}

assertCatalog(rawCatalog);

export const RUNTIME_CATALOG: RuntimeCatalog = rawCatalog;

export const RUNTIME_NAMES: readonly string[] = [
  ...new Set(RUNTIME_CATALOG.runtimes.map((entry) => entry.name)),
];

export function platformKey(platform: string, arch: string): string {
  return `${platform}-${arch}`;
}

export function runtimeEntry(name: string, platform: string): RuntimeEntry | null {
  return (
    RUNTIME_CATALOG.runtimes.find((entry) => entry.name === name && entry.platform === platform) ??
    null
  );
}

export function runtimeVersion(name: string): string {
  const entry = RUNTIME_CATALOG.runtimes.find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`runtime-catalog: unknown runtime "${name}"`);
  return entry.version;
}

export function runtimeDownloadUrl(entry: RuntimeEntry): string {
  return `${RUNTIME_CATALOG.host}/${entry.path}`;
}
```

Add to `src/shared/types/index.ts`, next to the existing catalog re-exports:

```ts
export {
  RUNTIME_CATALOG,
  RUNTIME_NAMES,
  platformKey,
  runtimeDownloadUrl,
  runtimeEntry,
  runtimeVersion,
  type RuntimeCatalog,
  type RuntimeEntry,
  type RuntimePlatform,
} from "../models/runtime-catalog";
```

- [ ] **Step 5: Run tests**

Run: `cd apps/desktop && bun run test -- src/shared/models/runtime-catalog.test.ts && bun run check-types`
Expected: PASS (6 tests); types clean (`resolveJsonModule` is already on for `whisper-catalog.json`).

- [ ] **Step 6: Commit**

```bash
git add apps/desktop/src/shared/models/runtime-catalog.json apps/desktop/src/shared/models/runtime-catalog.ts apps/desktop/src/shared/models/runtime-catalog.test.ts apps/desktop/src/shared/types/index.ts
git commit -m "feat(desktop): add the pinned runtime catalog for whisper-server darwin-arm64"
```

---

### Task 7: Locator: version from the catalog, `installable` on each missing piece

**Files:**

- Modify: `apps/desktop/src/main/transcription/runtime-locator.ts`
- Modify: `apps/desktop/src/main/transcription/runtime-locator.test.ts`
- Modify: `apps/desktop/src/main/transcription/transcription-service.ts:198-206` (the `fail` message — only if the test in Step 1 needs the instructions string shape; the message text itself is unchanged)

**Interfaces:**

- Produces:

  ```ts
  export interface MissingPiece { what: "binary" | "model"; expectedPath: string; installable: boolean }
  export type RuntimeResolution =
    | { ok: true; binaryPath: string; modelPath: string; modelId: string }
    | { ok: false; missing: MissingPiece[]; instructions: string };
  export function runtimeBinaryPath(userData: string, name: string, version: string): string; // now exported
  export function resolveWhisperRuntime(userData: string, modelId: string, platform?: string): Promise<RuntimeResolution>;
  // `platform` defaults to platformKey(process.platform, process.arch)
  export function setupInstructions(userData: string, modelId: string, missing: ReadonlyArray<MissingPiece>, platform: string): string;
  ```

  `WHISPER_SERVER_VERSION` becomes `runtimeVersion("whisper-server")`.

- [ ] **Step 1: Add failing tests**

Append to `runtime-locator.test.ts` (keep every existing case; if one asserts the old instructions text about the script, update its expectation to the new text below):

```ts
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  WHISPER_SERVER_VERSION,
  resolveWhisperRuntime,
  setupInstructions,
  whisperBinaryPath,
} from "./runtime-locator";

let userData: string;
beforeEach(async () => { userData = await mkdtemp(join(tmpdir(), "locator-")); });
afterEach(async () => { await rm(userData, { recursive: true, force: true }); });

describe("resolveWhisperRuntime and the catalog", () => {
  it("derives the binary version from the runtime catalog", () => {
    expect(WHISPER_SERVER_VERSION).toBe("v1.9.2");
    expect(whisperBinaryPath(userData)).toBe(join(userData, "runtimes", "whisper-server", "v1.9.2", "whisper-server"));
  });

  it("marks a missing binary installable on darwin-arm64", async () => {
    const resolution = await resolveWhisperRuntime(userData, "small.en", "darwin-arm64");
    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.missing).toContainEqual({ what: "binary", expectedPath: whisperBinaryPath(userData), installable: true });
    expect(resolution.instructions).toMatch(/Settings/);
    expect(resolution.instructions).not.toMatch(/setup-local-runtimes/);
  });

  it("marks a missing binary not installable elsewhere and keeps the developer command", async () => {
    const resolution = await resolveWhisperRuntime(userData, "small.en", "win32-x64");
    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    const binary = resolution.missing.find((piece) => piece.what === "binary");
    expect(binary?.installable).toBe(false);
    expect(resolution.instructions).toMatch(/not available for this platform yet \(win32-x64\)/);
    expect(resolution.instructions).toMatch(/setup-local-runtimes\.sh/);
  });

  it("a missing model is always installable (Settings can download it)", async () => {
    await mkdir(join(userData, "runtimes", "whisper-server", "v1.9.2"), { recursive: true });
    await writeFile(whisperBinaryPath(userData), "");
    const resolution = await resolveWhisperRuntime(userData, "small.en", "darwin-arm64");
    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.missing).toEqual([
      { what: "model", expectedPath: join(userData, "models", "whisper", "ggml-small.en.bin"), installable: true },
    ]);
  });
});

describe("setupInstructions", () => {
  it("says exactly one sentence per missing piece", () => {
    const text = setupInstructions(userData, "small.en", [
      { what: "binary", expectedPath: "x", installable: true },
      { what: "model", expectedPath: "y", installable: true },
    ], "darwin-arm64");
    expect(text.split("\n")).toEqual([
      'The local Whisper engine is not installed yet. Open Settings, find "Transcription engine", and install it there.',
      'The small.en model is not on this machine yet. Open Settings, find "Transcription model", and download it there.',
    ]);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/desktop && bun run test -- src/main/transcription/runtime-locator.test.ts`
Expected: FAIL — `installable` missing, third argument ignored, old instructions text.

- [ ] **Step 3: Implement**

In `runtime-locator.ts`:

```ts
import { access } from "node:fs/promises";
import { join } from "node:path";
import { platformKey, runtimeEntry, runtimeVersion } from "../../shared/models/runtime-catalog";

export const WHISPER_SERVER_VERSION = runtimeVersion("whisper-server");
export const DEFAULT_WHISPER_MODEL_ID = "large-v3-turbo";

const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9.-]*$/i;

export interface MissingPiece {
  what: "binary" | "model";
  expectedPath: string;
  /** Whether the app itself can put this piece in place from Settings (spec 2026-09-16 §4.3). */
  installable: boolean;
}

export type RuntimeResolution =
  | { ok: true; binaryPath: string; modelPath: string; modelId: string }
  | { ok: false; missing: MissingPiece[]; instructions: string };

export function runtimeBinaryPath(userData: string, name: string, version: string): string {
  return join(userData, "runtimes", name, version, name);
}
```

(`runtimeBinaryPath` was private; it is now exported — Task 9 needs it. Keep `modelsDirectory`, `whisperBinaryPath`, `whisperModelsDirectory`, `whisperModelPath`, the llama helpers and their comments as they are, except `LLAMA_SERVER_VERSION`, which stays a hand-maintained constant until llama-server joins the catalog.)

Replace `setupInstructions` and `resolveWhisperRuntime`:

```ts
/**
 * What to tell the person, per missing piece. Both halves now have an in-app
 * answer on a supported platform; the script survives only as the developer
 * path for platforms the catalog does not ship (spec 2026-09-16 §4.3).
 * Literal strings, not i18n keys — see the previous version of this comment:
 * the renderer frames this text with the translated `transcription.error`.
 */
export function setupInstructions(
  userData: string,
  modelId: string,
  missing: ReadonlyArray<MissingPiece>,
  platform: string,
): string {
  const lines: string[] = [];
  const binary = missing.find((piece) => piece.what === "binary");
  if (binary?.installable) {
    lines.push(
      'The local Whisper engine is not installed yet. Open Settings, find "Transcription engine", and install it there.',
    );
  } else if (binary) {
    lines.push(
      `The local Whisper engine is not available for this platform yet (${platform}). Developers can build it from the repository root:`,
      `  bash apps/desktop/scripts/setup-local-runtimes.sh --user-data "${userData}" --model ${modelId}`,
    );
  }
  if (missing.some((piece) => piece.what === "model")) {
    lines.push(
      `The ${modelId} model is not on this machine yet. Open Settings, find "Transcription model", and download it there.`,
    );
  }
  return lines.join("\n");
}

export async function resolveWhisperRuntime(
  userData: string,
  modelId: string,
  platform: string = platformKey(process.platform, process.arch),
): Promise<RuntimeResolution> {
  if (!MODEL_ID_PATTERN.test(modelId)) {
    throw new Error(`runtime-locator: invalid model id "${modelId}"`);
  }
  const binaryPath = whisperBinaryPath(userData);
  const modelPath = whisperModelPath(userData, modelId);
  const missing: MissingPiece[] = [];
  if (!(await exists(binaryPath))) {
    missing.push({
      what: "binary",
      expectedPath: binaryPath,
      installable: runtimeEntry("whisper-server", platform) !== null,
    });
  }
  if (!(await exists(modelPath))) {
    missing.push({ what: "model", expectedPath: modelPath, installable: true });
  }
  if (missing.length > 0) {
    return { ok: false, missing, instructions: setupInstructions(userData, modelId, missing, platform) };
  }
  return { ok: true, binaryPath, modelPath, modelId };
}
```

- [ ] **Step 4: Run tests and types**

Run: `cd apps/desktop && bun run test && bun run check-types`
Expected: PASS. `transcription-service.test.ts` fixtures that build a `RuntimeResolution` by hand need `installable` added — do that in the same commit.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/transcription/runtime-locator.ts apps/desktop/src/main/transcription/runtime-locator.test.ts apps/desktop/src/main/transcription/transcription-service.test.ts
git commit -m "feat(desktop): locator derives the engine version from the catalog and says whether a missing piece is installable"
```

---

### Task 8: Shared types, IPC channels, `DesktopApi.runtimes`, preload, fake API

**Files:**

- Create: `apps/desktop/src/shared/types/runtimes.ts`
- Modify: `apps/desktop/src/shared/types/index.ts`
- Modify: `apps/desktop/src/shared/types/ipc.ts:230-236` (after the `models*` block)
- Modify: `apps/desktop/src/shared/types/electron-api.ts:322-328` (after `models`)
- Modify: `apps/desktop/src/preload/index.ts:253-264` (after `models`)
- Modify: `apps/desktop/src/renderer/src/test/fake-api.ts`
- Test: `apps/desktop/src/renderer/src/test/fake-api.test.ts` if it exists; otherwise the compile step is the test

**Interfaces:**

- Produces:

  ```ts
  // src/shared/types/runtimes.ts
  export type RuntimeInstallStatus = "installed" | "missing" | "downloading" | "unavailable";
  export interface RuntimeProgress { name: string; receivedBytes: number; totalBytes: number }
  export interface RuntimeState { name: string; version: string; status: RuntimeInstallStatus; bytes: number | null; progress: RuntimeProgress | null }
  // IPC_CHANNELS
  runtimesList: "runtimes:list", runtimesDownload: "runtimes:download", runtimesCancel: "runtimes:cancel", runtimesProgressChanged: "runtimes:progress-changed"
  // DesktopApi
  runtimes: { list(): Promise<RuntimeState[]>; download(name: string): Promise<DownloadOutcome>; cancel(name: string): Promise<void>; onProgress(listener: (p: RuntimeProgress) => void): () => void }
  ```

- [ ] **Step 1: Write `runtimes.ts`**

```ts
// apps/desktop/src/shared/types/runtimes.ts
/**
 * What the renderer knows about one local engine (spec 2026-09-16 §4.4).
 * `unavailable` is a platform fact — the catalog ships nothing for this
 * `process.platform-arch` — not a failure, and it never comes with a button.
 */
export type RuntimeInstallStatus = "installed" | "missing" | "downloading" | "unavailable";

/** Structurally the model progress shape, keyed by runtime name — see `DownloadProgress`'s comment in `models.ts` for why shared types carry their own copy. */
export interface RuntimeProgress {
  name: string;
  receivedBytes: number;
  totalBytes: number;
}

export interface RuntimeState {
  name: string;
  version: string;
  status: RuntimeInstallStatus;
  /** Catalog size for the current platform; null when `unavailable`. */
  bytes: number | null;
  /** Present only while `downloading`. */
  progress: RuntimeProgress | null;
}
```

Add `export * from "./runtimes";` to `src/shared/types/index.ts`.

- [ ] **Step 2: Add the channels**

In `ipc.ts`, directly after `modelsProgressChanged`:

```ts
  /**
   * Local engine binaries (ADR-0012 Stage 2, spec 2026-09-16 §4.4). Same
   * rules as `models*`: a name is resolved through the runtime catalog before
   * it ever becomes a path, one download at a time, none during a session.
   */
  runtimesList: "runtimes:list",
  runtimesDownload: "runtimes:download",
  runtimesCancel: "runtimes:cancel",
  /** main -> all windows, every progress tick of the one live runtime download. */
  runtimesProgressChanged: "runtimes:progress-changed",
```

- [ ] **Step 3: Add the API surface**

In `electron-api.ts`, after `models`:

```ts
  /** Local engine install state and download — `src/main/ipc/runtimes.ipc.ts`. */
  runtimes: {
    list(): Promise<RuntimeState[]>;
    download(name: string): Promise<DownloadOutcome>;
    cancel(name: string): Promise<void>;
    onProgress(listener: (progress: RuntimeProgress) => void): () => void;
  };
```

Import `RuntimeProgress`, `RuntimeState` from `./runtimes`.

In `preload/index.ts`, after `models`:

```ts
  runtimes: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.runtimesList),
    download: (name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.runtimesDownload, name) as Promise<DownloadOutcome>,
    cancel: (name: string) => ipcRenderer.invoke(IPC_CHANNELS.runtimesCancel, name),
    onProgress: (listener: (progress: RuntimeProgress) => void) => {
      const handler = (_event: unknown, progress: RuntimeProgress): void => listener(progress);
      ipcRenderer.on(IPC_CHANNELS.runtimesProgressChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.runtimesProgressChanged, handler);
    },
  },
```

- [ ] **Step 4: Extend the renderer fake API**

In `src/renderer/src/test/fake-api.ts`, mirror how `models` is faked: add to the fake state `runtimes: RuntimeState[]` (default `[{ name: "whisper-server", version: "v1.9.2", status: "missing", bytes: 5_000_000, progress: null }]`), `runtimeDownloadCalls: string[]`, `runtimeCancelCalls: string[]`, a `runtimeProgressListeners` set, and helper `emitRuntimeProgress(progress)`. Implement `runtimes.list` (returns the state array), `runtimes.download(name)` (pushes to calls, resolves `{ status: "done", path: "/fake/whisper-server" }` and flips that entry to `installed` unless a test overrode `runtimeDownloadOutcome`), `runtimes.cancel(name)` (pushes to calls), `runtimes.onProgress` (register/unregister).

- [ ] **Step 5: Compile**

Run: `cd apps/desktop && bun run check-types && bun run test`
Expected: clean — `DesktopApi` and the preload object are checked against each other, so a missing method is a type error.

- [ ] **Step 6: Commit**

```bash
git add apps/desktop/src/shared/types/runtimes.ts apps/desktop/src/shared/types/index.ts apps/desktop/src/shared/types/ipc.ts apps/desktop/src/shared/types/electron-api.ts apps/desktop/src/preload/index.ts apps/desktop/src/renderer/src/test/fake-api.ts
git commit -m "feat(desktop): runtimes IPC contract, preload bridge and renderer fake"
```

---

### Task 9: `runtimes.ipc.ts`

**Files:**

- Create: `apps/desktop/src/main/ipc/runtimes.ipc.ts`
- Create: `apps/desktop/src/main/ipc/runtimes.ipc.test.ts`
- Modify: `apps/desktop/src/main/index.ts:370-374` (register after `registerModelsIpc`)

**Interfaces:**

- Consumes: `downloadArtifact`/`DownloadArtifactOptions`/`DownloadOutcome` (Task 5), `RUNTIME_NAMES`/`runtimeEntry`/`runtimeVersion`/`runtimeDownloadUrl` (Task 6), `runtimeBinaryPath` (Task 7), `RuntimeState`/`RuntimeProgress`/`IPC_CHANNELS` (Task 8).
- Produces:

  ```ts
  export interface RegisterRuntimesIpcOptions {
    userData: string;
    platform: string;                       // platformKey(process.platform, process.arch)
    isSessionActive: () => boolean;
    broadcast: (channel: string, payload: unknown) => void;
    download?: (options: DownloadArtifactOptions) => Promise<DownloadOutcome>;
  }
  export function registerRuntimesIpc(options: RegisterRuntimesIpcOptions): void;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// apps/desktop/src/main/ipc/runtimes.ipc.test.ts
import { ipcMain } from "electron";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type RuntimeState } from "@shared/types";
import type { DownloadArtifactOptions, DownloadOutcome } from "../downloads/artifact-download";
import { registerRuntimesIpc, type RegisterRuntimesIpcOptions } from "./runtimes.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;
function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

let userData: string;
beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  userData = await mkdtemp(join(tmpdir(), "runtimes-ipc-"));
});
afterEach(async () => { await rm(userData, { recursive: true, force: true }); });

function fakeDownload() {
  const calls: DownloadArtifactOptions[] = [];
  let resolveWith: (outcome: DownloadOutcome) => void = () => { throw new Error("no download in flight"); };
  const download = (options: DownloadArtifactOptions): Promise<DownloadOutcome> => {
    calls.push(options);
    return new Promise((resolve) => {
      resolveWith = resolve;
      options.signal.addEventListener("abort", () => resolve({ status: "cancelled" }));
    });
  };
  return { download, calls, resolveWith: (o: DownloadOutcome) => resolveWith(o) };
}

function options(overrides: Partial<RegisterRuntimesIpcOptions> = {}): RegisterRuntimesIpcOptions {
  return {
    userData,
    platform: "darwin-arm64",
    isSessionActive: () => false,
    broadcast: vi.fn(),
    download: fakeDownload().download,
    ...overrides,
  };
}

const list = async (): Promise<RuntimeState[]> =>
  (await handlerFor(IPC_CHANNELS.runtimesList)({})) as RuntimeState[];

describe("runtimes IPC", () => {
  it("reports missing when the binary is absent, installed when present", async () => {
    registerRuntimesIpc(options());
    expect((await list())[0]).toMatchObject({ name: "whisper-server", version: "v1.9.2", status: "missing" });
    await mkdir(join(userData, "runtimes", "whisper-server", "v1.9.2"), { recursive: true });
    await writeFile(join(userData, "runtimes", "whisper-server", "v1.9.2", "whisper-server"), "");
    expect((await list())[0].status).toBe("installed");
  });

  it("reports unavailable, with no size, on a platform the catalog does not ship", async () => {
    registerRuntimesIpc(options({ platform: "win32-x64" }));
    expect((await list())[0]).toMatchObject({ status: "unavailable", bytes: null });
    await expect(handlerFor(IPC_CHANNELS.runtimesDownload)({}, "whisper-server")).rejects.toThrow(/not available/i);
  });

  it("rejects an unknown runtime name before touching any path", async () => {
    registerRuntimesIpc(options());
    await expect(handlerFor(IPC_CHANNELS.runtimesDownload)({}, "../../etc/passwd")).rejects.toThrow(/unknown runtime/i);
  });

  it("refuses to download while a session is running", async () => {
    registerRuntimesIpc(options({ isSessionActive: () => true }));
    await expect(handlerFor(IPC_CHANNELS.runtimesDownload)({}, "whisper-server")).rejects.toThrow(/session/i);
  });

  it("downloads to the locator's path with an executable mode, and reports progress by name", async () => {
    const fake = fakeDownload();
    const broadcast = vi.fn();
    registerRuntimesIpc(options({ download: fake.download, broadcast }));
    const pending = handlerFor(IPC_CHANNELS.runtimesDownload)({}, "whisper-server") as Promise<DownloadOutcome>;
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    expect(fake.calls[0]).toMatchObject({
      finalPath: join(userData, "runtimes", "whisper-server", "v1.9.2", "whisper-server"),
      mode: 0o755,
    });
    expect(fake.calls[0].url).toMatch(/^https:\/\/.+\/runtimes\/whisper-server\/v1\.9\.2\/darwin-arm64\/whisper-server$/);
    fake.calls[0].onProgress({ receivedBytes: 10, totalBytes: 100 });
    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.runtimesProgressChanged, { name: "whisper-server", receivedBytes: 10, totalBytes: 100 });
    expect((await list())[0]).toMatchObject({ status: "downloading", progress: { receivedBytes: 10 } });
    fake.resolveWith({ status: "done", path: fake.calls[0].finalPath });
    await expect(pending).resolves.toEqual({ status: "done", path: fake.calls[0].finalPath });
  });

  it("allows one download at a time and cancel aborts it", async () => {
    const fake = fakeDownload();
    registerRuntimesIpc(options({ download: fake.download }));
    const first = handlerFor(IPC_CHANNELS.runtimesDownload)({}, "whisper-server") as Promise<DownloadOutcome>;
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    await expect(handlerFor(IPC_CHANNELS.runtimesDownload)({}, "whisper-server")).rejects.toThrow(/in progress/i);
    await handlerFor(IPC_CHANNELS.runtimesCancel)({}, "whisper-server");
    await expect(first).resolves.toEqual({ status: "cancelled" });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/desktop && bun run test -- src/main/ipc/runtimes.ipc.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```ts
// apps/desktop/src/main/ipc/runtimes.ipc.ts
import { existsSync } from "node:fs";
import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  RUNTIME_NAMES,
  runtimeDownloadUrl,
  runtimeEntry,
  runtimeVersion,
  type RuntimeProgress,
  type RuntimeState,
} from "@shared/types";
import { downloadArtifact, type DownloadArtifactOptions, type DownloadOutcome } from "../downloads/artifact-download";
import { runtimeBinaryPath } from "../transcription/runtime-locator";

export interface RegisterRuntimesIpcOptions {
  userData: string;
  /** `platformKey(process.platform, process.arch)` — injected so tests can be any platform. */
  platform: string;
  /** Live, re-read on every download attempt. */
  isSessionActive: () => boolean;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload: unknown) => void;
  /** Injected so tests never touch the network. */
  download?: (options: DownloadArtifactOptions) => Promise<DownloadOutcome>;
}

/**
 * The local-engine counterpart of `models.ipc.ts` (spec 2026-09-16 §4.4).
 * A runtime name over IPC is untrusted input: it is checked against
 * `RUNTIME_NAMES` before anything is joined onto `userData`. A platform with
 * no catalog entry lists as `unavailable` and refuses to download — a fact,
 * not an error. Same two rules as models: no download during a session, one
 * download at a time.
 */
export function registerRuntimesIpc(options: RegisterRuntimesIpcOptions): void {
  const { userData, platform, isSessionActive, broadcast } = options;
  const download = options.download ?? downloadArtifact;

  const controllers = new Map<string, AbortController>();
  const lastProgress = new Map<string, RuntimeProgress>();

  function assertKnown(name: string): void {
    if (!RUNTIME_NAMES.includes(name)) throw new Error(`runtimes: unknown runtime "${name}"`);
  }

  function stateFor(name: string): RuntimeState {
    const version = runtimeVersion(name);
    const entry = runtimeEntry(name, platform);
    const progress = lastProgress.get(name) ?? null;
    let status: RuntimeState["status"];
    if (!entry) status = "unavailable";
    else if (progress) status = "downloading";
    else if (existsSync(runtimeBinaryPath(userData, name, version))) status = "installed";
    else status = "missing";
    return { name, version, status, bytes: entry?.bytes ?? null, progress };
  }

  ipcMain.handle(IPC_CHANNELS.runtimesList, (): RuntimeState[] => RUNTIME_NAMES.map(stateFor));

  ipcMain.handle(
    IPC_CHANNELS.runtimesDownload,
    async (_event, name: string): Promise<DownloadOutcome> => {
      assertKnown(name);
      const entry = runtimeEntry(name, platform);
      if (!entry) throw new Error(`runtimes: ${name} is not available for ${platform}`);
      if (isSessionActive()) throw new Error("runtimes: cannot download while a session is running");
      if (controllers.size > 0) throw new Error("runtimes: a download is already in progress");

      const controller = new AbortController();
      controllers.set(name, controller);
      try {
        return await download({
          url: runtimeDownloadUrl(entry),
          bytes: entry.bytes,
          sha256: entry.sha256,
          finalPath: runtimeBinaryPath(userData, name, entry.version),
          mode: 0o755,
          signal: controller.signal,
          onProgress: ({ receivedBytes, totalBytes }) => {
            const progress = { name, receivedBytes, totalBytes };
            lastProgress.set(name, progress);
            broadcast(IPC_CHANNELS.runtimesProgressChanged, progress);
          },
        });
      } finally {
        controllers.delete(name);
        lastProgress.delete(name);
      }
    },
  );

  ipcMain.handle(IPC_CHANNELS.runtimesCancel, (_event, name: string): void => {
    assertKnown(name);
    controllers.get(name)?.abort();
  });
}
```

Register in `src/main/index.ts` right after `registerModelsIpc(...)`:

```ts
  // The local-engine counterpart (ADR-0012 Stage 2): same session/concurrency
  // rules, same broadcast, the catalog decides what this platform can install.
  registerRuntimesIpc({
    userData,
    platform: platformKey(process.platform, process.arch),
    isSessionActive: () => sessionManager.isSessionActive(),
    broadcast: broadcastToAllWindows,
  });
```

with `import { registerRuntimesIpc } from "./ipc/runtimes.ipc";` and `platformKey` from `@shared/types`.

- [ ] **Step 4: Run**

Run: `cd apps/desktop && bun run test && bun run check-types`
Expected: PASS (6 new tests).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/ipc/runtimes.ipc.ts apps/desktop/src/main/ipc/runtimes.ipc.test.ts apps/desktop/src/main/index.ts
git commit -m "feat(desktop): runtimes IPC installs the engine from the pinned catalog"
```

---

### Task 10: Structured "setup needed" on the engine state

**Files:**

- Modify: `apps/desktop/src/shared/types/transcription.ts:38-49`
- Modify: `apps/desktop/src/main/transcription/transcription-service.ts` (fields next to `detail`; `prepare` and `fail`)
- Modify: `apps/desktop/src/main/transcription/transcription-service.test.ts`

**Interfaces:**

- Produces:

  ```ts
  export interface TranscriptionSetupNeeded { binary: "installable" | "unavailable" | null; model: boolean }
  // TranscriptionEngineState gains: setup: TranscriptionSetupNeeded | null
  ```

  Non-null only when the run failed in `prepare` because the locator found something missing; null otherwise (including every other error).

- [ ] **Step 1: Failing test**

Add to `transcription-service.test.ts`, using the existing pattern for injecting `locate` (see how the file already fakes `deps.locate`):

```ts
  it("exposes what is missing, structurally, when the locator fails", async () => {
    const service = makeService({
      locate: async () => ({
        ok: false,
        missing: [
          { what: "binary", expectedPath: "/x/whisper-server", installable: true },
          { what: "model", expectedPath: "/x/ggml-small.en.bin", installable: true },
        ],
        instructions: "…",
      }),
    });
    service.start({ modelId: "small.en" });
    await vi.waitFor(() => expect(lastState(service).status).toBe("error"));
    expect(lastState(service).setup).toEqual({ binary: "installable", model: true });
  });

  it("reports an unavailable binary as such", async () => {
    const service = makeService({
      locate: async () => ({
        ok: false,
        missing: [{ what: "binary", expectedPath: "/x/whisper-server", installable: false }],
        instructions: "…",
      }),
    });
    service.start({ modelId: "small.en" });
    await vi.waitFor(() => expect(lastState(service).status).toBe("error"));
    expect(lastState(service).setup).toEqual({ binary: "unavailable", model: false });
  });

  it("clears setup on the next start and leaves it null for other errors", async () => {
    // reuse the existing "whisper-server exited unexpectedly" fixture
    // and assert `lastState(service).setup` is null there.
  });
```

(`makeService`/`lastState` are whatever helper names the file already uses to build the service with fake deps and read the last broadcast state — reuse them, do not invent parallel ones.)

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/desktop && bun run test -- src/main/transcription/transcription-service.test.ts`
Expected: FAIL — `setup` undefined.

- [ ] **Step 3: Implement**

`transcription.ts`:

```ts
/** Why the engine could not start, when the reason is something Settings can fix (spec 2026-09-16 §5). */
export interface TranscriptionSetupNeeded {
  binary: "installable" | "unavailable" | null;
  model: boolean;
}

export interface TranscriptionEngineState {
  status: TranscriptionEngineStatus;
  engineRunId: string | null;
  modelId: string;
  detail: string | null;
  /** Non-null only when `status` is `error` because the runtime locator found pieces missing. */
  setup: TranscriptionSetupNeeded | null;
  queueDepth: number;
  inFlight: boolean;
  speakingChannels: CaptureChannel[];
  droppedCount: number;
}
```

`transcription-service.ts`: add `private setup: TranscriptionSetupNeeded | null = null;` beside `detail`; set `this.setup = null` where `start` resets `this.detail = null`; include `setup: this.setup` wherever the emitted state object sets `detail: this.detail`; in `prepare`, before the `this.fail(run, …)` for `!resolution.ok`:

```ts
        const binary = resolution.missing.find((piece) => piece.what === "binary");
        this.setup = {
          binary: binary ? (binary.installable ? "installable" : "unavailable") : null,
          model: resolution.missing.some((piece) => piece.what === "model"),
        };
```

Every other `fail(...)` call leaves `setup` as it was reset at start (null). Update the renderer's `use-transcription-state.ts` initial state and `fake-api.ts` default engine state with `setup: null`.

- [ ] **Step 4: Run**

Run: `cd apps/desktop && bun run test && bun run check-types`
Expected: PASS.

- [ ] **Step 5: Commit and open PR 2**

```bash
git add -A apps/desktop/src
git commit -m "feat(desktop): engine state says structurally what Settings must install"
git push -u origin feat/runtime-install-main
gh pr create --title "feat: install the local engine from the pinned runtime catalog (main process)" --body-file - <<'EOF'
## Summary
- `downloadArtifact` extracted from `downloadModel` (behaviour and tests preserved), with an optional executable mode applied before rename
- `runtime-catalog.json` pins `whisper-server v1.9.2` for `darwin-arm64` — values from the `release-runtimes` run of <run id>
- Locator derives the version from the catalog and marks each missing piece `installable`
- `runtimes:list|download|cancel` IPC with the models subsystem's rules
- `TranscriptionEngineState.setup` — structured reason the renderer's CTA (PR 3) will read

Spec: `docs/superpowers/specs/2026-09-16-runtime-binary-distribution-design.md` §4

## Test plan
- [ ] `bun run --cwd apps/desktop test`, `bun run check-types`, `bun run verify` green
- [ ] Manually: `bun run dev` on a machine without the binary → DevTools → `await window.api.runtimes.download("whisper-server")` → `{status:"done"}`; `ls -l "$HOME/Library/Application Support/desktop/runtimes/whisper-server/v1.9.2/"` shows `-rwxr-xr-x whisper-server`; start a session → transcription runs
EOF
```

---

## Part 3 — Renderer (PR 3: `feat/runtime-install-ui`)

### Task 11: i18n keys

**Files:**

- Modify: `packages/i18n/messages/en.json` (new `runtimes` block after `models`; new keys under `transcription`)
- Modify: `packages/i18n/messages/es.json` (same)

- [ ] **Step 1: Add the English keys**

After the `"models": { … }` block:

```json
  "runtimes": {
    "title": "Transcription engine",
    "hint": "The local Whisper engine, installed once and kept on this machine.",
    "name": "Local Whisper engine",
    "installed": "Installed ({version})",
    "notInstalled": "Not installed",
    "downloading": "{received} of {total}",
    "unavailable": "Not available for this platform yet.",
    "install": "Install",
    "resume": "Resume",
    "cancel": "Cancel",
    "checksumFailed": "The downloaded engine did not match its verified checksum. Nothing was installed.",
    "failed": "The download failed: {message}",
    "blockedBySession": "Downloads pause while a session is running."
  },
```

Under the existing `"transcription": { … }` block add:

```json
    "setupEngine": "Local transcription engine is not installed.",
    "installEngine": "Install engine",
    "setupModel": "Transcription model {model} is not downloaded.",
    "downloadModel": "Download model",
    "engineUnavailable": "Local transcription is not available on this platform yet."
```

- [ ] **Step 2: Add the Spanish keys**

```json
  "runtimes": {
    "title": "Motor de transcripción",
    "hint": "El motor local de Whisper, se instala una vez y se queda en esta máquina.",
    "name": "Motor local de Whisper",
    "installed": "Instalado ({version})",
    "notInstalled": "No instalado",
    "downloading": "{received} de {total}",
    "unavailable": "Todavía no está disponible para esta plataforma.",
    "install": "Instalar",
    "resume": "Reanudar",
    "cancel": "Cancelar",
    "checksumFailed": "El motor descargado no coincidió con su suma de verificación. No se instaló nada.",
    "failed": "La descarga falló: {message}",
    "blockedBySession": "Las descargas esperan mientras hay una sesión activa."
  },
```

```json
    "setupEngine": "El motor local de transcripción no está instalado.",
    "installEngine": "Instalar motor",
    "setupModel": "El modelo de transcripción {model} no está descargado.",
    "downloadModel": "Descargar modelo",
    "engineUnavailable": "La transcripción local todavía no está disponible en esta plataforma."
```

- [ ] **Step 3: Run the parity test and rebuild**

Run: `bun run --cwd packages/i18n test && bun run build --filter=@invisible-assistant/i18n`
Expected: PASS; build ok.

- [ ] **Step 4: Commit**

```bash
git add packages/i18n/messages/en.json packages/i18n/messages/es.json
git commit -m "feat(i18n): copy for the transcription engine install flow"
```

---

### Task 12: `EngineSection` in Settings, focusable

**Files:**

- Create: `apps/desktop/src/renderer/src/features/settings/engine-section.tsx`
- Create: `apps/desktop/src/renderer/src/features/settings/engine-section.test.tsx`
- Modify: `apps/desktop/src/renderer/src/features/settings/settings-page.tsx:58` (`SettingsSection`), `:451` (mount above `<ModelSection />`), focus effect near `:103`

**Interfaces:**

- Consumes: `window.api.runtimes` (Task 8), keys from Task 11, `formatModelSize` from `./model-size`, `Card`/`Button`, `catalog-row.module.css`.
- Produces: `export function EngineSection()`; `SettingsSection = "geminiKey" | "transcriptionEngine"`; the section root has `id="transcription-engine"` and `data-testid="engine-section"`.

- [ ] **Step 1: Failing tests**

```tsx
// engine-section.test.tsx
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderWithProviders, fakeApiState } from "@renderer/test/render"; // whatever model-section.test.tsx uses
import { EngineSection } from "./engine-section";

// Follow model-section.test.tsx for provider setup and fake-api access; the
// names above must match that file exactly.

describe("EngineSection", () => {
  it("offers Install when the engine is missing and shows its size", async () => {
    renderWithProviders(<EngineSection />);
    expect(await screen.findByText("Not installed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install" })).toBeEnabled();
  });

  it("installs on click and then reports the installed version", async () => {
    renderWithProviders(<EngineSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Install" }));
    await waitFor(() => expect(fakeApiState().runtimeDownloadCalls).toEqual(["whisper-server"]));
    expect(await screen.findByText("Installed (v1.9.2)")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows progress and a Cancel button while downloading", async () => {
    fakeApiState().runtimes[0].status = "downloading";
    fakeApiState().runtimes[0].progress = { name: "whisper-server", receivedBytes: 1_000_000, totalBytes: 5_000_000 };
    renderWithProviders(<EngineSection />);
    expect(await screen.findByText(/1\.0 MB of 5\.0 MB|1 MB of 5 MB/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(fakeApiState().runtimeCancelCalls).toEqual(["whisper-server"]);
  });

  it("explains a checksum failure and offers Install again", async () => {
    fakeApiState().runtimeDownloadOutcome = { status: "checksum-failed", expected: "a", actual: "b" };
    renderWithProviders(<EngineSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Install" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/did not match its verified checksum/);
    expect(screen.getByRole("button", { name: "Install" })).toBeEnabled();
  });

  it("shows no control on an unsupported platform", async () => {
    fakeApiState().runtimes[0] = { name: "whisper-server", version: "v1.9.2", status: "unavailable", bytes: null, progress: null };
    renderWithProviders(<EngineSection />);
    expect(await screen.findByText("Not available for this platform yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("disables Install while a session is running", async () => {
    fakeApiState().currentSession = { id: "s1" } as never; // mirror model-section.test.tsx's way of faking a live session
    renderWithProviders(<EngineSection />);
    expect(await screen.findByRole("button", { name: "Install" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/pause while a session/);
  });
});
```

Adjust the size assertion to whatever `formatModelSize(1_000_000)` actually renders (check `model-size.ts`).

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/desktop && bun run test -- src/renderer/src/features/settings/engine-section.test.tsx`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```tsx
// engine-section.tsx
import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { RuntimeState } from "@shared/types";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { formatModelSize } from "./model-size";
import styles from "./catalog-row.module.css";

const WHISPER_SERVER = "whisper-server";

type Issue = { kind: "checksum-failed" } | { kind: "failed"; message: string } | null;

/**
 * The local engine control (spec 2026-09-16 §5): the binary half of what the
 * model section already does for weights. One row today; `unavailable` is a
 * platform fact rendered as a sentence with no button.
 */
export function EngineSection() {
  const t = useTranslations();
  const { currentSession } = useSession();
  const [runtime, setRuntime] = useState<RuntimeState | null>(null);
  const [issue, setIssue] = useState<Issue>(null);
  const [pending, setPending] = useState(false);
  const blockedBySession = currentSession !== null;

  const refresh = async (): Promise<void> => {
    const states = await window.api.runtimes.list();
    setRuntime(states.find((state) => state.name === WHISPER_SERVER) ?? null);
  };

  useEffect(() => {
    void refresh();
    const onFocus = (): void => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(
    () =>
      window.api.runtimes.onProgress((progress) => {
        if (progress.name !== WHISPER_SERVER) return;
        setRuntime((current) => (current ? { ...current, status: "downloading", progress } : current));
      }),
    [],
  );

  const run = async (action: () => Promise<void>): Promise<void> => {
    setPending(true);
    try {
      await action();
    } finally {
      setPending(false);
      await refresh();
    }
  };

  const install = (): void => {
    void run(async () => {
      const outcome = await window.api.runtimes.download(WHISPER_SERVER);
      if (outcome.status === "checksum-failed") setIssue({ kind: "checksum-failed" });
      else if (outcome.status === "failed") setIssue({ kind: "failed", message: outcome.message });
      else setIssue(null);
    });
  };

  const cancel = (): void => {
    void run(() => window.api.runtimes.cancel(WHISPER_SERVER));
  };

  const disabled = blockedBySession || pending;

  return (
    <Card title={t("runtimes.title")} description={t("runtimes.hint")}>
      <div id="transcription-engine" data-testid="engine-section">
        {blockedBySession && (
          <p className={styles.warning} role="alert">
            {t("runtimes.blockedBySession")}
          </p>
        )}
        {runtime && (
          <div className={styles.row}>
            <div className={styles.content}>
              <div>
                <div className={styles.label}>{t("runtimes.name")}</div>
                {runtime.bytes !== null && (
                  <p className={styles.meta}>{formatModelSize(runtime.bytes)}</p>
                )}
                <p className={styles.status}>
                  {runtime.status === "downloading" && runtime.progress
                    ? t("runtimes.downloading", {
                        received: formatModelSize(runtime.progress.receivedBytes),
                        total: formatModelSize(runtime.progress.totalBytes),
                      })
                    : runtime.status === "installed"
                      ? t("runtimes.installed", { version: runtime.version })
                      : runtime.status === "unavailable"
                        ? t("runtimes.unavailable")
                        : t("runtimes.notInstalled")}
                </p>
                {issue?.kind === "checksum-failed" && (
                  <p className={styles.warning} role="alert">{t("runtimes.checksumFailed")}</p>
                )}
                {issue?.kind === "failed" && (
                  <p className={styles.warning} role="alert">
                    {t("runtimes.failed", { message: issue.message })}
                  </p>
                )}
              </div>
            </div>
            <div className={styles.actions}>
              {runtime.status === "downloading" ? (
                <Button variant="secondary" disabled={disabled} onClick={cancel}>
                  {t("runtimes.cancel")}
                </Button>
              ) : runtime.status === "missing" ? (
                <Button variant="primary" disabled={disabled} onClick={install}>
                  {issue?.kind === "failed" ? t("runtimes.resume") : t("runtimes.install")}
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
```

In `settings-page.tsx`: `export type SettingsSection = "geminiKey" | "transcriptionEngine";`; mount `<EngineSection />` immediately above `<ModelSection />`; add a focus effect mirroring the `geminiKey` one:

```tsx
  useEffect(() => {
    if (focusSection !== "transcriptionEngine") return;
    document.getElementById("transcription-engine")?.scrollIntoView({ block: "start" });
  }, [focusSection]);
```

- [ ] **Step 4: Run**

Run: `cd apps/desktop && bun run test -- src/renderer/src/features/settings && bun run check-types`
Expected: PASS, including `settings-page.test.tsx` (add `runtimes` to any fake it builds by hand if it fails to compile).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/features/settings
git commit -m "feat(desktop): Transcription engine section installs whisper-server from Settings"
```

---

### Task 13: Open Settings at a section from another window

**Files:**

- Modify: `apps/desktop/src/shared/types/ipc.ts` (channel `appNavigateRequested`)
- Modify: `apps/desktop/src/shared/types/electron-api.ts:65` (`showBase(target?)`, `onNavigateRequested`)
- Modify: `apps/desktop/src/preload/index.ts:54`
- Modify: `apps/desktop/src/main/ipc/app.ipc.ts`
- Modify: `apps/desktop/src/main/index.ts:173`
- Modify: `apps/desktop/src/renderer/src/features/base/base-app.tsx:54-58`
- Modify: `apps/desktop/src/renderer/src/test/fake-api.ts`
- Test: `apps/desktop/src/main/ipc/app.ipc.test.ts` (create if absent), `apps/desktop/src/renderer/src/features/base/base-app.test.tsx` (extend or create)

**Interfaces:**

- Produces:

  ```ts
  export interface BaseNavigationTarget { settingsSection: "geminiKey" | "transcriptionEngine" }
  // IPC_CHANNELS.appNavigateRequested: "app:navigate-requested"   (main -> base window)
  // DesktopApi.app.showBase(target?: BaseNavigationTarget): Promise<void>
  // DesktopApi.app.onNavigateRequested(listener: (target: BaseNavigationTarget) => void): () => void
  ```

  `BaseNavigationTarget` lives in `src/shared/types/app.ts` (create) so `SettingsSection` in the renderer is defined as `BaseNavigationTarget["settingsSection"]` — one definition.

- [ ] **Step 1: Failing tests**

```ts
// src/main/ipc/app.ipc.test.ts
import { ipcMain } from "electron";
import { describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import { registerAppIpc } from "./app.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

function handlerFor(channel: string) {
  const call = vi.mocked(ipcMain.handle).mock.calls.find((c) => c[0] === channel);
  if (!call) throw new Error(`no handler for ${channel}`);
  return call[1] as (event: unknown, ...args: unknown[]) => unknown;
}

describe("app IPC", () => {
  it("shows the base window and forwards a navigation target when given one", async () => {
    const showBase = vi.fn();
    const sendToBase = vi.fn();
    registerAppIpc({ showBase, sendToBase });
    await handlerFor(IPC_CHANNELS.appShowBase)({}, { settingsSection: "transcriptionEngine" });
    expect(showBase).toHaveBeenCalledOnce();
    expect(sendToBase).toHaveBeenCalledWith(IPC_CHANNELS.appNavigateRequested, { settingsSection: "transcriptionEngine" });
  });

  it("only shows the base window when no target is given", async () => {
    const showBase = vi.fn();
    const sendToBase = vi.fn();
    registerAppIpc({ showBase, sendToBase });
    await handlerFor(IPC_CHANNELS.appShowBase)({});
    expect(sendToBase).not.toHaveBeenCalled();
  });

  it("ignores a malformed target", async () => {
    const sendToBase = vi.fn();
    registerAppIpc({ showBase: vi.fn(), sendToBase });
    await handlerFor(IPC_CHANNELS.appShowBase)({}, { settingsSection: "../../x" });
    expect(sendToBase).not.toHaveBeenCalled();
  });
});
```

```tsx
// base-app.test.tsx — add
  it("navigates to the requested Settings section when main asks", async () => {
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);
    fakeApiState().emitNavigateRequested({ settingsSection: "transcriptionEngine" });
    expect(await screen.findByTestId("engine-section")).toBeInTheDocument();
  });
```

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/desktop && bun run test -- src/main/ipc/app.ipc.test.ts src/renderer/src/features/base`
Expected: FAIL.

- [ ] **Step 3: Implement**

`src/shared/types/app.ts`:

```ts
/** Where the base window should land when another window asks it to come forward (spec 2026-09-16 §5). */
export interface BaseNavigationTarget {
  settingsSection: "geminiKey" | "transcriptionEngine";
}
const SETTINGS_SECTIONS: ReadonlyArray<BaseNavigationTarget["settingsSection"]> = ["geminiKey", "transcriptionEngine"];
export function isBaseNavigationTarget(value: unknown): value is BaseNavigationTarget {
  return (
    typeof value === "object" && value !== null &&
    SETTINGS_SECTIONS.includes((value as Record<string, unknown>).settingsSection as never)
  );
}
```

Export from `index.ts`. `ipc.ts`: add `/** main -> base window: land on this page/section after `appShowBase` carried a target. */ appNavigateRequested: "app:navigate-requested",`.

`app.ipc.ts`:

```ts
export interface RegisterAppIpcOptions {
  showBase: () => void;
  /** main -> the base window only. */
  sendToBase: (channel: string, payload: unknown) => void;
}
export function registerAppIpc(options: RegisterAppIpcOptions): void {
  ipcMain.handle(IPC_CHANNELS.appShowBase, (_event, target?: unknown) => {
    options.showBase();
    if (isBaseNavigationTarget(target)) options.sendToBase(IPC_CHANNELS.appNavigateRequested, target);
  });
}
```

`index.ts:173`: `registerAppIpc({ showBase: () => router.showBase(), sendToBase: (channel, payload) => mainWindow?.webContents.send(channel, payload) });` — use whatever the base window's variable is called in that file.

`electron-api.ts`: `showBase(target?: BaseNavigationTarget): Promise<void>; onNavigateRequested(listener: (target: BaseNavigationTarget) => void): () => void;`. Preload:

```ts
    showBase: (target?: BaseNavigationTarget) => ipcRenderer.invoke(IPC_CHANNELS.appShowBase, target),
    onNavigateRequested: (listener: (target: BaseNavigationTarget) => void) => {
      const handler = (_event: unknown, target: BaseNavigationTarget): void => listener(target);
      ipcRenderer.on(IPC_CHANNELS.appNavigateRequested, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.appNavigateRequested, handler);
    },
```

`base-app.tsx`: `import type { BaseNavigationTarget } from "@shared/types"; export type SettingsSection = BaseNavigationTarget["settingsSection"];` (remove the definition from `settings-page.tsx` and import it from here, or keep it in settings-page but define it as the alias — one definition). Add:

```tsx
  useEffect(
    () => window.api.app.onNavigateRequested((target) => openSettings(target.settingsSection)),
    [openSettings],
  );
```

`fake-api.ts`: `showBase(target?)` records `showBaseTargets.push(target ?? null)`; `onNavigateRequested` registers listeners; `emitNavigateRequested(target)` helper.

- [ ] **Step 4: Run**

Run: `cd apps/desktop && bun run test && bun run check-types`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A apps/desktop/src
git commit -m "feat(desktop): app.showBase can land the base window on a Settings section"
```

---

### Task 14: The call to action in the engine status line

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/thread/engine-status-line.tsx`
- Modify: `apps/desktop/src/renderer/src/features/thread/engine-status-line.module.css` (a `.actions` row)
- Test: `apps/desktop/src/renderer/src/features/thread/engine-status-line.test.tsx` (extend or create)

**Interfaces:**

- Consumes: `engine.setup` (Task 10), `window.api.app.showBase({ settingsSection })` (Task 13), keys from Task 11.

- [ ] **Step 1: Failing tests**

```tsx
  it("offers Install engine when the binary is installable and missing", async () => {
    fakeApiState().engineState = { ...baseEngineState, status: "error", detail: "binary missing", setup: { binary: "installable", model: false } };
    renderWithProviders(<EngineStatusLine />);
    expect(screen.getByText("Local transcription engine is not installed.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Install engine" }));
    expect(fakeApiState().showBaseTargets).toEqual([{ settingsSection: "transcriptionEngine" }]);
  });

  it("offers both buttons when engine and model are missing", () => {
    fakeApiState().engineState = { ...baseEngineState, status: "error", modelId: "large-v3-turbo", setup: { binary: "installable", model: true } };
    renderWithProviders(<EngineStatusLine />);
    expect(screen.getByRole("button", { name: "Install engine" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download model" })).toBeInTheDocument();
    expect(screen.getByText("Transcription model large-v3-turbo is not downloaded.")).toBeInTheDocument();
  });

  it("says unavailable, without a button, on an unsupported platform", () => {
    fakeApiState().engineState = { ...baseEngineState, status: "error", setup: { binary: "unavailable", model: false } };
    renderWithProviders(<EngineStatusLine />);
    expect(screen.getByText("Local transcription is not available on this platform yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the plain error line for any other error", () => {
    fakeApiState().engineState = { ...baseEngineState, status: "error", detail: "exited with code 1", setup: null };
    renderWithProviders(<EngineStatusLine />);
    expect(screen.getByTestId("engine-status")).toHaveTextContent(/exited with code 1/);
    expect(screen.queryByRole("button")).toBeNull();
  });
```

(`baseEngineState` / `engineState` / `showBaseTargets`: reuse how the existing test feeds `useTranscriptionState`; if it drives it through `transcription:state-changed` events on the fake API, emit the state that way instead of assigning.)

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/desktop && bun run test -- src/renderer/src/features/thread/engine-status-line.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement**

In `engine-status-line.tsx`, when `engine.status === "error" && engine.setup`, render the setup block instead of `transcription.error`:

```tsx
  const setup = engine.status === "error" ? engine.setup : null;
  const openEngine = (): void => void window.api.app.showBase({ settingsSection: "transcriptionEngine" });
  const openModel = (): void => void window.api.app.showBase({ settingsSection: "transcriptionEngine" });

  if (setup) {
    return (
      <div className={styles.engineStatus} role="status" data-testid="engine-status" data-status="error">
        {setup.binary === "unavailable" && <p>{t("transcription.engineUnavailable")}</p>}
        {setup.binary === "installable" && (
          <p>
            {t("transcription.setupEngine")}{" "}
            <button type="button" className={styles.action} onClick={openEngine}>
              {t("transcription.installEngine")}
            </button>
          </p>
        )}
        {setup.model && (
          <p>
            {t("transcription.setupModel", { model: engine.modelId })}{" "}
            <button type="button" className={styles.action} onClick={openModel}>
              {t("transcription.downloadModel")}
            </button>
          </p>
        )}
        {engine.speakingChannels.length > 0 && <p>{t("transcription.speaking")}</p>}
      </div>
    );
  }
```

Both buttons land on `transcriptionEngine`: the model row sits directly under the engine row, and the Settings page has no separate anchor for it today — adding one is not in scope. Keep the existing `<p>` path for every other state unchanged. Add `.action` (inline button styled as a link, using existing tokens) to the module CSS.

- [ ] **Step 4: Run**

Run: `cd apps/desktop && bun run test && bun run check-types`
Expected: PASS; the e2e replay suite's selectors (`data-testid="engine-status"`, `data-status`) still resolve.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/features/thread
git commit -m "feat(desktop): session shows Install engine / Download model instead of a shell command"
```

---

### Task 15: Real install e2e, self-skipping

**Files:**

- Create: `apps/desktop/e2e/runtime-install.spec.ts`
- Modify: `apps/desktop/package.json` (script `test:e2e:runtime-install`)

**Interfaces:**

- Consumes: the launch helper `e2e/capture.spec.ts` uses to start the built app with a fresh `userData` (reuse it; if it hard-codes `userData`, extend it to accept one — the test must never touch the developer's real `~/Library/Application Support/desktop`).

- [ ] **Step 1: Write the spec**

```ts
// apps/desktop/e2e/runtime-install.spec.ts
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { launchBuiltApp } from "./helpers/launch"; // the helper capture.spec.ts uses — match its real name/path

/**
 * Installs the real engine from the real bucket through the real Settings UI,
 * then proves the binary is where the locator looks and is executable.
 * Network + a published artifact are prerequisites nobody's CI has by default,
 * so this self-skips honestly unless RUNTIME_E2E=1 (same rule as capture.spec.ts).
 */
test.skip(process.env.RUNTIME_E2E !== "1", "set RUNTIME_E2E=1 to run the real install against the bucket");

test("installs whisper-server from Settings", async () => {
  const { app, page, userData } = await launchBuiltApp({ skipOnboarding: true });
  try {
    await page.getByRole("link", { name: /settings/i }).click();
    const section = page.getByTestId("engine-section");
    await expect(section).toContainText("Not installed");
    await section.getByRole("button", { name: "Install" }).click();
    await expect(section).toContainText("Installed (v1.9.2)", { timeout: 180_000 });

    const binary = join(userData, "runtimes", "whisper-server", "v1.9.2", "whisper-server");
    expect(existsSync(binary)).toBe(true);
    expect(statSync(binary).mode & 0o111).not.toBe(0);
    expect(existsSync(`${binary}.partial`)).toBe(false);
  } finally {
    await app.close();
  }
});
```

Add to `package.json` scripts: `"test:e2e:runtime-install": "bun run build && playwright test e2e/runtime-install.spec.ts"`.

- [ ] **Step 2: Run it for real, once**

Run: `cd apps/desktop && RUNTIME_E2E=1 bun run test:e2e:runtime-install`
Expected: 1 passed. Without the variable: 1 skipped with the reason printed.

- [ ] **Step 3: Commit and open PR 3**

```bash
git add apps/desktop/e2e/runtime-install.spec.ts apps/desktop/package.json
git commit -m "test(desktop): real engine install e2e against the release bucket, self-skipping"
git push -u origin feat/runtime-install-ui
gh pr create --title "feat: install the local engine from Settings and from the session's error" --body-file - <<'EOF'
## Summary
- Settings → **Transcription engine**: Install / progress / Cancel / Installed (vX) / unavailable
- Session engine status: "Local transcription engine is not installed" + **Install engine** (opens Settings in the base window at that section); model CTA alongside when both are missing
- `app.showBase({ settingsSection })` — cross-window navigation target
- i18n en/es; e2e `test:e2e:runtime-install` (RUNTIME_E2E=1)

Spec: `docs/superpowers/specs/2026-09-16-runtime-binary-distribution-design.md` §5–§7

## Test plan
- [ ] `bun run --cwd apps/desktop test`, `bun run check-types`, `bun run verify` green
- [ ] `RUNTIME_E2E=1 bun run --cwd apps/desktop test:e2e:runtime-install` — 1 passed (paste output)
- [ ] By hand on a clean userData: start a session without the engine → click **Install engine** → base window opens Settings at the engine row → Install → back to the session → transcription works
EOF
```

---

## Part 4 — Documentation (PR 4: `docs/runtime-binary-distribution`)

### Task 16: ADR-0012 amendment, README, progress, ledger

**Files:**

- Modify: `docs/adr/0012-local-runtime-binaries.md` (append under `## Amendments`)
- Modify: `apps/desktop/README.md` (new "Setting up a new machine" section; setup script re-described)
- Modify: `docs/progress.md` (new entry, same shape as the neighbours)
- Modify: `docs/provenance-ledger.md` (one row)

- [ ] **Step 1: ADR amendment**

Append to `docs/adr/0012-local-runtime-binaries.md` under `## Amendments`:

```markdown
- **2026-09-16 — Stage 2 designed and built (spec
  `docs/superpowers/specs/2026-09-16-runtime-binary-distribution-design.md`).**
  The release channel is the project's Cloudflare R2 bucket
  (`invisible-assistant-releases`, prefix `runtimes/<name>/<version>/<platform>/`),
  published by `.github/workflows/release-runtimes.yml`, which runs
  `scripts/setup-local-runtimes.sh --binary-only` — still the only definition
  of the build — then proves the binary runs standalone with Metal
  (`scripts/runtime-smoke.sh`), signs and notarises it when the Developer ID
  secrets exist, and refuses to overwrite a published version. What the app
  installs is pinned in `src/shared/models/runtime-catalog.json` (URL, size,
  SHA-256), so a compromised bucket cannot substitute an executable: the
  same threat model Stage 1 applies to weights. The artifact is the signed
  Mach-O itself; the downloader applies `0755` after verification, before the
  rename. **macOS arm64 only**; other platforms read `unavailable`. The
  install is explicit (Settings → Transcription engine) and the session's
  missing-engine error links to it. `llama-server` is not published yet; it
  joins as a catalog entry. **Reopens** if the app release cycle becomes the
  blocker for shipping engine versions: then a *signed* remote manifest
  (public key in the app) layers on top of this catalog as its fallback.
```

- [ ] **Step 2: README**

Add near the top of `apps/desktop/README.md`'s development section:

```markdown
## Setting up a new machine

1. `bun install`, then `bun run dev`.
2. Settings → **Transcription engine** → Install. The app downloads the
   signed `whisper-server` pinned in `src/shared/models/runtime-catalog.json`
   and verifies it before it is ever executable.
3. Settings → **Transcription model** → Download.

`scripts/setup-local-runtimes.sh` is no longer a setup step. It is the build
definition CI runs (`.github/workflows/release-runtimes.yml`) and the way to
try a whisper.cpp tag that has not been published yet:
`bash scripts/setup-local-runtimes.sh --binary-only --output <dir>`, then
`bash scripts/runtime-smoke.sh <dir>/whisper-server`. A broken install is
recovered by deleting `<userData>/runtimes/whisper-server/<version>/` and
installing again.
```

- [ ] **Step 3: progress.md entry**

Add an entry titled **"ADR-0012 Stage 2 — the engine installs itself"** following the file's existing structure (what changed, evidence, still not exercised). Evidence must be real command output from Parts 1–3: the workflow run id and its `smoke:` line, the test counts, the e2e result. "Still not exercised": notarisation if the signing secrets were absent on the first run; x64/Windows/Linux; `llama-server`.

- [ ] **Step 4: Provenance ledger**

Add a row: `whisper-server v1.9.2 darwin-arm64` — built by `release-runtimes` run `<id>` from `ggml-org/whisper.cpp` tag `v1.9.2` (commit from `provenance.json`), MIT, signed: yes/no, sha256 from the catalog.

- [ ] **Step 5: Commit and open PR 4**

```bash
git add docs/adr/0012-local-runtime-binaries.md apps/desktop/README.md docs/progress.md docs/provenance-ledger.md
git commit -m "docs: record ADR-0012 Stage 2 — in-app engine install, release pipeline, new-machine setup"
git push -u origin docs/runtime-binary-distribution
gh pr create --title "docs: ADR-0012 Stage 2 amendment, new-machine setup, provenance" --body "Closes the documentation for the runtime distribution work (spec docs/superpowers/specs/2026-09-16-runtime-binary-distribution-design.md). No code."
```

---

## Self-review against the spec

- §2.1 hosting → Task 3 (publish step), Task 6 (`host`). §2.2 pinned catalog → Task 6; reopening condition → Task 16. §2.3 raw Mach-O, mode before rename, notarise via zip → Tasks 2, 3, 5, 9. Metal gate with both outcomes → Task 2 Step 5. §2.4 arm64 only → Tasks 6, 7, 9 (`unavailable`). §2.5 explicit install + CTA → Tasks 12, 14.
- §3 producer: trigger, `--binary-only`, gate, sign-if-secrets, publish layout, no `latest/`, no overwrite, summary → Tasks 1–3; manual prerequisites → Task 4 PR body.
- §4.1–4.5 → Tasks 5, 6, 7, 9; `llama-server` untouched (Global Constraints).
- §5 renderer: engine row states, refocus re-list, CTA, i18n → Tasks 11–14. Cross-window navigation needed a mechanism the spec assumed existed; Task 13 adds it (`app.showBase(target)`), recorded here as the one addition beyond the spec's file list.
- §6 error table → Tasks 9 (`unavailable`, refusals), 12 (`checksum-failed`, `failed` → Resume), 5 (partial kept on cancel). "Binary present but does not start" stays on the existing `whisper-process` path; the `provenance.json` version-in-log line was **dropped**: nothing installs `provenance.json` locally (only the binary is downloaded), so there is nothing to read — README documents recovery instead.
- §7 tests → each task; e2e → Task 15; workflow dry run → Task 4.
- §8 docs → Task 16. §9 order → Parts 1–4.
- Names cross-checked: `downloadArtifact`/`DownloadArtifactOptions`/`ArtifactProgress` (5 → 9); `RUNTIME_NAMES`/`runtimeEntry`/`runtimeVersion`/`runtimeDownloadUrl`/`platformKey` (6 → 7, 9); `runtimeBinaryPath` exported (7 → 9); `MissingPiece.installable` (7 → 10); `RuntimeState`/`RuntimeProgress`/`RuntimeInstallStatus` (8 → 9, 12); `TranscriptionSetupNeeded` (10 → 14); `BaseNavigationTarget`/`SettingsSection` (13 → 12, 14); channel strings identical across `ipc.ts`, preload and tests.
