#!/usr/bin/env bash
# Installs the sherpa-onnx offline websocket server and the Parakeet TDT 0.6B
# v3 (int8) weights where `sherpa-process.ts` looks. The app downloads the
# weights itself (Home or Settings); this script is the development path, and
# the only way to get the engine binary until ADR-0024 bundles it. Weights are
# checked against `src/shared/models/parakeet-catalog.json`.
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
# The checkpoint comes from the catalog the app's in-app download also reads,
# so the two cannot disagree about which bytes are right.
CATALOG="$(cd "$(dirname "$0")/.." && pwd)/src/shared/models/parakeet-catalog.json"
catalog() { python3 -c "import json,sys; c=json.load(open(sys.argv[1])); print(eval(sys.argv[2]))" "$CATALOG" "$1"; }
MODEL_REPO="$(catalog 'c["source"]["repository"]')"
MODEL_REVISION="$(catalog 'c["source"]["revision"]')"
MODEL_DIR_NAME="$(catalog 'c["directory"]')"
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
for TOOL in curl tar shasum python3; do
  command -v "$TOOL" >/dev/null || { echo "$TOOL is required" >&2; exit 1; }
done

RUNTIME_DIR="$USER_DATA/runtimes/sherpa-onnx/$SHERPA_VERSION"
MODEL_DIR="$USER_DATA/models/parakeet/$MODEL_DIR_NAME"
mkdir -p "$RUNTIME_DIR" "$MODEL_DIR"

if [[ ! -x "$RUNTIME_DIR/bin/sherpa-onnx-offline-websocket-server" || ! -x "$RUNTIME_DIR/bin/sherpa-onnx-offline-speaker-diarization" ]]; then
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

while read -r FILE SHA256; do
  TARGET="$MODEL_DIR/$FILE"
  if [[ ! -f "$TARGET" ]]; then
    echo "downloading $FILE"
    curl -L --fail -o "$TARGET.partial" \
      "https://huggingface.co/$MODEL_REPO/resolve/$MODEL_REVISION/$FILE"
    ACTUAL="$(shasum -a 256 "$TARGET.partial" | cut -d' ' -f1)"
    if [[ "$ACTUAL" != "$SHA256" ]]; then
      rm -f "$TARGET.partial"
      echo "$FILE: checksum mismatch (expected $SHA256, got $ACTUAL)" >&2
      exit 1
    fi
    mv "$TARGET.partial" "$TARGET"
  fi
  echo "model: $TARGET"
done < <(catalog '"\n".join(f["file"] + " " + f["sha256"] for f in c["files"])')
