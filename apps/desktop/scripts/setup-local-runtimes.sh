#!/usr/bin/env bash
# Builds whisper-server from the pinned whisper.cpp tag and places Whisper
# model weights, plus the Silero VAD model whisper-server's speech gate loads
# (ADR-0016), where the app's runtime locator looks (ADR-0012 Stage 1).
# macOS arm64 only. Usage:
#   scripts/setup-local-runtimes.sh --user-data "<userData>" [--model large-v3-turbo] [--model small.en] [--from-old-config <dir>]
set -euo pipefail

# The catalog is the single source of truth for model ids, checksums and the
# Hugging Face revision every download URL pins (src/shared/models/catalog.ts
# validates the same JSON on the app side). Read with `bun`, which the repo
# already requires, rather than duplicating any of it here.
CATALOG="$(cd "$(dirname "$0")/.." && pwd)/src/shared/models/whisper-catalog.json"
WHISPER_TAG="$(bun -e 'const m=await import(process.argv[1]);console.log(m.WHISPER_SERVER_VERSION)' "$(dirname "$CATALOG")/../../main/transcription/runtime-locator.ts")"
model_field() {
  bun -e 'const c=require(process.argv[1]);const m=c.models.find(m=>m.id===process.argv[2]);
    if(!m){process.exit(1)};console.log(m[process.argv[3]])' "$CATALOG" "$1" "$2"
}
LOCATOR="$(dirname "$CATALOG")/../../main/transcription/runtime-locator.ts"
vad_field() {
  bun -e 'const m=await import(process.argv[1]);console.log(m.SILERO_VAD_MODEL[process.argv[2]])' "$LOCATOR" "$1"
}
catalog_field() {
  bun -e 'const c=require(process.argv[1]);console.log(c[process.argv[2]])' "$CATALOG" "$1"
}

USER_DATA=""; MODELS=(); FROM_OLD_CONFIG=""; REBUILD=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --rebuild) REBUILD=1; shift ;;
    --user-data|--model|--from-old-config)
      [[ $# -ge 2 && -n "$2" && "$2" != --* ]] || { echo "missing value for $1" >&2; exit 2; }
      case "$1" in
        --user-data) USER_DATA="$2" ;;
        --model) MODELS+=("$2") ;;
        --from-old-config) FROM_OLD_CONFIG="$2" ;;
      esac
      shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[[ -n "$USER_DATA" ]] || { echo "--user-data is required (Electron's app.getPath('userData'))" >&2; exit 2; }
[[ ${#MODELS[@]} -gt 0 ]] || MODELS=("large-v3-turbo")
[[ "$(uname -s)-$(uname -m)" == "Darwin-arm64" ]] || { echo "this script targets macOS arm64 only" >&2; exit 1; }
for TOOL in bun cmake git curl shasum; do
  command -v "$TOOL" >/dev/null || { echo "$TOOL is required" >&2; exit 1; }
done
for MODEL in "${MODELS[@]}"; do
  model_field "$MODEL" sha256 >/dev/null || { echo "unknown model: $MODEL" >&2; exit 2; }
done

RUNTIME_DIR="$USER_DATA/runtimes/whisper-server/$WHISPER_TAG"
MODEL_DIR="$USER_DATA/models/whisper"
mkdir -p "$RUNTIME_DIR" "$MODEL_DIR"

if [[ ! -x "$RUNTIME_DIR/whisper-server" || "$REBUILD" == 1 ]]; then
  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT
  git clone --depth 1 --branch "$WHISPER_TAG" https://github.com/ggml-org/whisper.cpp.git "$WORK/whisper.cpp"
  cmake -S "$WORK/whisper.cpp" -B "$WORK/build" -DWHISPER_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DGGML_METAL_EMBED_LIBRARY=ON -DCMAKE_BUILD_TYPE=Release
  cmake --build "$WORK/build" --config Release --target whisper-server -j "$(sysctl -n hw.logicalcpu)"
  cp "$WORK/build/bin/whisper-server" "$RUNTIME_DIR/whisper-server.partial"
  chmod +x "$RUNTIME_DIR/whisper-server.partial"
  "$RUNTIME_DIR/whisper-server.partial" --help >/dev/null 2>&1
  mv "$RUNTIME_DIR/whisper-server.partial" "$RUNTIME_DIR/whisper-server"
fi
echo "whisper-server: $RUNTIME_DIR/whisper-server"

SOURCE_REVISION="$(catalog_field sourceRevision)"

for MODEL in "${MODELS[@]}"; do
  FILE="ggml-$MODEL.bin"; TARGET="$MODEL_DIR/$FILE"
  EXPECTED="$(model_field "$MODEL" sha256)" || { echo "no pinned checksum for model $MODEL" >&2; exit 1; }
  if [[ -f "$TARGET" ]]; then
    ACTUAL="$(shasum -a 256 "$TARGET" | cut -d' ' -f1)"
    [[ "$ACTUAL" == "$EXPECTED" ]] || { echo "checksum mismatch: $TARGET; move it aside and rerun setup" >&2; exit 1; }
  fi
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

# Silero VAD: small, optional for the app (it runs without the gate), and
# pinned exactly like a model — same revision-pinned URL and checksum rule.
VAD_DIR="$USER_DATA/models/vad"; mkdir -p "$VAD_DIR"
VAD_FILE="$(vad_field file)"; VAD_TARGET="$VAD_DIR/$VAD_FILE"; VAD_SHA="$(vad_field sha256)"
if [[ -f "$VAD_TARGET" ]]; then
  ACTUAL="$(shasum -a 256 "$VAD_TARGET" | cut -d' ' -f1)"
  [[ "$ACTUAL" == "$VAD_SHA" ]] || { echo "checksum mismatch: $VAD_TARGET; move it aside and rerun setup" >&2; exit 1; }
else
  curl -L --fail -o "$VAD_TARGET.partial" "https://huggingface.co/$(vad_field repository)/resolve/$(vad_field revision)/$VAD_FILE"
  ACTUAL="$(shasum -a 256 "$VAD_TARGET.partial" | cut -d' ' -f1)"
  if [[ "$ACTUAL" != "$VAD_SHA" ]]; then rm -f "$VAD_TARGET.partial"; echo "checksum mismatch for $VAD_FILE: $ACTUAL" >&2; exit 1; fi
  mv "$VAD_TARGET.partial" "$VAD_TARGET"
fi
echo "vad model: $VAD_TARGET"
