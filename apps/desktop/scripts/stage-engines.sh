#!/usr/bin/env bash
# Copies the engines the app launches into apps/desktop/engines/, which
# electron-builder ships as Contents/Resources/engines/ (ADR-0024).
#
# Only what is actually spawned is copied (plus BUILD.json, the build record): llama-server, and the sherpa-onnx
# offline websocket server with libonnxruntime.dylib, the one library it links
# (through its @loader_path/../lib rpath). The rest of the sherpa-onnx release,
# ~25 demo binaries and two unused API dylibs, stays out.
#
# Fails when an engine is missing or is not arm64, because a DMG built without
# its engines looks like a working app and silently has no local models.
#
# Usage:
#   bash apps/desktop/scripts/stage-engines.sh [--user-data "<userData>"]
# The sources are the development installs that setup-local-llama.sh and
# setup-local-sherpa.sh put under <userData>/runtimes/.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
USER_DATA="$HOME/Library/Application Support/desktop"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --user-data) USER_DATA="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

version_of() {
  bun -e 'const m=await import(process.argv[1]);console.log(m[process.argv[2]])' "$ROOT/$1" "$2"
}
LLAMA_VERSION="$(version_of src/main/transcription/runtime-locator.ts LLAMA_SERVER_VERSION)"
SHERPA_VERSION="$(version_of src/main/transcription/sherpa-process.ts SHERPA_VERSION)"

LLAMA_SRC="$USER_DATA/runtimes/llama-server/$LLAMA_VERSION/llama-server"
SHERPA_SRC="$USER_DATA/runtimes/sherpa-onnx/$SHERPA_VERSION"
SOURCES=(
  "$LLAMA_SRC"
  "$SHERPA_SRC/bin/sherpa-onnx-offline-websocket-server"
  "$SHERPA_SRC/bin/sherpa-onnx-offline-speaker-diarization"
  "$SHERPA_SRC/lib/libonnxruntime.dylib"
  "$SHERPA_SRC/BUILD.json"
)
for FILE in "${SOURCES[@]}"; do
  [[ -f "$FILE" ]] || {
    echo "missing engine: $FILE" >&2
    echo "run: bash apps/desktop/scripts/setup-local-llama.sh --user-data \"$USER_DATA\"" >&2
    echo " and: bash apps/desktop/scripts/setup-local-sherpa.sh --runtime-only --user-data \"$USER_DATA\"" >&2
    exit 1
  }
  [[ "$FILE" == *.json || "$(lipo -archs "$FILE")" == *arm64* ]] || { echo "not arm64: $FILE" >&2; exit 1; }
done
# Only the loopback build from build-sherpa-from-source.sh may ship (R05): the
# upstream prebuilt listens on every network interface.
grep -q '"patch": "loopback"' "$SHERPA_SRC/BUILD.json" || { echo "sherpa-onnx is not the loopback build: $SHERPA_SRC/BUILD.json" >&2; exit 1; }

OUT="$ROOT/engines"
rm -rf "$OUT"
mkdir -p "$OUT/llama-server" "$OUT/sherpa-onnx/bin" "$OUT/sherpa-onnx/lib"
cp "$LLAMA_SRC" "$OUT/llama-server/llama-server"
cp "$SHERPA_SRC/bin/sherpa-onnx-offline-websocket-server" "$OUT/sherpa-onnx/bin/"
cp "$SHERPA_SRC/bin/sherpa-onnx-offline-speaker-diarization" "$OUT/sherpa-onnx/bin/"
cp "$SHERPA_SRC/lib/libonnxruntime.dylib" "$OUT/sherpa-onnx/lib/"
cp "$SHERPA_SRC/BUILD.json" "$OUT/sherpa-onnx/BUILD.json"
chmod 755 "$OUT/llama-server/llama-server" \
  "$OUT/sherpa-onnx/bin/sherpa-onnx-offline-websocket-server" \
  "$OUT/sherpa-onnx/bin/sherpa-onnx-offline-speaker-diarization"

# The record of what is inside the bundle (ADR-0024 decision 5): which
# upstream version each file came from (sherpa-onnx: tag commit and patch hash), and its hash.
{
  echo "{"
  echo "  \"llama-server\": { \"version\": \"$LLAMA_VERSION\" },"
  echo "  \"sherpa-onnx\": $(tr -d '\n' < "$SHERPA_SRC/BUILD.json"),"
  echo "  \"files\": {"
  FIRST=1
  while IFS= read -r FILE; do
    [[ $FIRST -eq 1 ]] || echo ","
    FIRST=0
    printf '    "%s": "%s"' "${FILE#"$OUT/"}" "$(shasum -a 256 "$FILE" | cut -d' ' -f1)"
  done < <(find "$OUT" -type f ! -name manifest.json | sort)
  echo
  echo "  }"
  echo "}"
} > "$OUT/manifest.json"

du -sh "$OUT"
cat "$OUT/manifest.json"
