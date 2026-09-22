#!/usr/bin/env bash
# SPIKE SCRIPT (`spike/streaming-stt`), not a shipped setup step. Installs the
# sherpa-onnx offline websocket server and the Parakeet TDT 0.6B v2 (int8)
# weights where `sherpa-process.ts` looks, so the engine can be tried inside
# the running app with INVISIBLE_STT_ENGINE=parakeet.
#
# macOS arm64 only. Usage:
#   bash apps/desktop/scripts/setup-local-sherpa.sh [--user-data "<userData>"]
#
# Unlike `setup-local-runtimes.sh` this does NOT build from source and pins no
# checksum for the prebuilt archive: a shipped version would have to (ADR-0012
# is explicit that running a downloaded binary needs more than a URL). It is
# deliberately the smallest thing that lets the engine be judged.
set -euo pipefail

SHERPA_VERSION="v1.13.8"
MODEL_REVISION="1ab9323565ddb038682214b292f588070a538ce2"
MODEL_REPO="csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8"
USER_DATA="$HOME/Library/Application Support/desktop"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --user-data) USER_DATA="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[[ "$(uname -s)-$(uname -m)" == "Darwin-arm64" ]] || { echo "this script targets macOS arm64 only" >&2; exit 1; }
for TOOL in curl tar shasum; do
  command -v "$TOOL" >/dev/null || { echo "$TOOL is required" >&2; exit 1; }
done

RUNTIME_DIR="$USER_DATA/runtimes/sherpa-onnx/$SHERPA_VERSION"
MODEL_DIR="$USER_DATA/models/parakeet/parakeet-tdt-0.6b-v2-int8"
mkdir -p "$RUNTIME_DIR" "$MODEL_DIR"

if [[ ! -x "$RUNTIME_DIR/bin/sherpa-onnx-offline-websocket-server" ]]; then
  ARCHIVE="sherpa-onnx-$SHERPA_VERSION-osx-arm64-shared-no-tts.tar.bz2"
  WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
  echo "downloading $ARCHIVE"
  curl -L --fail -o "$WORK/$ARCHIVE" \
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/$SHERPA_VERSION/$ARCHIVE"
  tar xjf "$WORK/$ARCHIVE" -C "$WORK"
  cp -R "$WORK/sherpa-onnx-$SHERPA_VERSION-osx-arm64-shared-no-tts/." "$RUNTIME_DIR/"
fi
echo "sherpa-onnx: $RUNTIME_DIR/bin/sherpa-onnx-offline-websocket-server"

for FILE in encoder.int8.onnx decoder.int8.onnx joiner.int8.onnx tokens.txt; do
  TARGET="$MODEL_DIR/$FILE"
  if [[ ! -f "$TARGET" ]]; then
    echo "downloading $FILE"
    curl -L --fail -o "$TARGET.partial" \
      "https://huggingface.co/$MODEL_REPO/resolve/$MODEL_REVISION/$FILE"
    mv "$TARGET.partial" "$TARGET"
  fi
  echo "model: $TARGET"
done
