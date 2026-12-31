#!/usr/bin/env bash
# Installs the sherpa-onnx offline websocket server and the Parakeet TDT 0.6B
# v3 (int8) weights where `sherpa-process.ts` looks. The app downloads the
# weights itself (Home or Settings); this script is the development path, and
# how a development machine gets the engine binary. Weights are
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
# The engine is built from the pinned v1.13.8 tag with a loopback-only patch by
# build-sherpa-from-source.sh (ADR-0012 amendment 2026-10-27). The server is built
# from pinned, patched source; libonnxruntime.dylib stays the prebuilt library that
# upstream's CMake downloads (hash-pinned in its cmake file, not rebuilt here).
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
for TOOL in curl shasum python3; do
  command -v "$TOOL" >/dev/null || { echo "$TOOL is required" >&2; exit 1; }
done

RUNTIME_DIR="$USER_DATA/runtimes/sherpa-onnx/$SHERPA_VERSION"
MODEL_DIR="$USER_DATA/models/parakeet/$MODEL_DIR_NAME"
mkdir -p "$RUNTIME_DIR" "$MODEL_DIR"

# The engine binaries (websocket server and offline speaker diarization) are
# built from source with the loopback patch, never downloaded prebuilt:
# upstream's server listens on all interfaces (backlog R05).
bash "$(dirname "$0")/build-sherpa-from-source.sh" --user-data "$USER_DATA"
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
