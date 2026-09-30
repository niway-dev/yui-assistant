#!/usr/bin/env bash
# Installs the sherpa-onnx offline websocket server and the Parakeet TDT 0.6B
# v3 (int8) weights where `sherpa-process.ts` looks, so a session can choose
# the Parakeet engine on Home (ADR-0017).
#
# v3 replaces the English-only v2 checkpoint with the 25-language one. The four
# files are one unit: a v3 encoder with v2's tokens decodes to noise, so the
# model directory is named after the checkpoint and never updated in place.
#
# macOS arm64 only. Usage:
#   bash apps/desktop/scripts/setup-local-sherpa.sh [--runtime-only] [--user-data "<userData>"]
# --runtime-only skips the 642 MB of weights: packaging needs the engine alone
# (stage-engines.sh), and the app downloads the weights itself.
#
# KNOWN GAP: unlike `setup-local-runtimes.sh`, this does NOT build from source
# and pins no checksum for the prebuilt archive. ADR-0012 is explicit that
# running a downloaded binary needs more than a URL, and ADR-0017 records this
# as the gap to close before any packaged release.
set -euo pipefail

SHERPA_VERSION="v1.13.8"
MODEL_REVISION="2bda32ec70b097a55adaa07d9a7173915b43cc78"
MODEL_REPO="csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
USER_DATA="$HOME/Library/Application Support/desktop"
RUNTIME_ONLY=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --user-data) USER_DATA="$2"; shift 2 ;;
    --runtime-only) RUNTIME_ONLY=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[[ "$(uname -s)-$(uname -m)" == "Darwin-arm64" ]] || { echo "this script targets macOS arm64 only" >&2; exit 1; }
for TOOL in curl tar shasum; do
  command -v "$TOOL" >/dev/null || { echo "$TOOL is required" >&2; exit 1; }
done

RUNTIME_DIR="$USER_DATA/runtimes/sherpa-onnx/$SHERPA_VERSION"
MODEL_DIR="$USER_DATA/models/parakeet/parakeet-tdt-0.6b-v3-int8"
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
[[ $RUNTIME_ONLY -eq 1 ]] && exit 0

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
