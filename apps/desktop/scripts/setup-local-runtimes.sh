#!/usr/bin/env bash
# Builds whisper-server from the pinned whisper.cpp tag and places Whisper
# model weights where the app's runtime locator looks (ADR-0012 Stage 1).
# macOS arm64 only. Usage:
#   scripts/setup-local-runtimes.sh --user-data "<userData>" [--model large-v3-turbo] [--model small.en] [--from-old-config <dir>]
set -euo pipefail

WHISPER_TAG="v1.9.2"
# Hugging Face revision of ggerganov/whisper.cpp pinned at implementation time
# (git commit SHA of the model repo, from the file's page). Update deliberately.
HF_REVISION="5359861c739e955e79d9a303bcbc70fb988958b1"

# SHA-256 per model file, from the Hugging Face LFS metadata for that exact
# revision. A `case` lookup rather than an associative array: macOS ships bash
# 3.2, which has no `declare -A`. An unknown model returns the empty string and
# the caller refuses, so a model can never be installed unverified.
model_sha256() {
  case "$1" in
    large-v3-turbo) echo "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69" ;;
    small.en) echo "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d" ;;
    *) echo "" ;;
  esac
}

USER_DATA=""; MODELS=(); FROM_OLD_CONFIG=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --user-data) USER_DATA="$2"; shift 2 ;;
    --model) MODELS+=("$2"); shift 2 ;;
    --from-old-config) FROM_OLD_CONFIG="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[[ -n "$USER_DATA" ]] || { echo "--user-data is required (Electron's app.getPath('userData'))" >&2; exit 2; }
[[ ${#MODELS[@]} -gt 0 ]] || MODELS=("large-v3-turbo")
[[ "$(uname -s)-$(uname -m)" == "Darwin-arm64" ]] || { echo "this script targets macOS arm64 only" >&2; exit 1; }
command -v cmake >/dev/null || { echo "cmake is required: brew install cmake" >&2; exit 1; }

RUNTIME_DIR="$USER_DATA/runtimes/whisper-server/$WHISPER_TAG"
MODEL_DIR="$USER_DATA/models/whisper"
mkdir -p "$RUNTIME_DIR" "$MODEL_DIR"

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

for MODEL in "${MODELS[@]}"; do
  FILE="ggml-$MODEL.bin"; TARGET="$MODEL_DIR/$FILE"; EXPECTED="$(model_sha256 "$MODEL")"
  [[ -n "$EXPECTED" ]] || { echo "no pinned checksum for model $MODEL" >&2; exit 1; }
  if [[ ! -f "$TARGET" ]]; then
    if [[ -n "$FROM_OLD_CONFIG" && -f "$FROM_OLD_CONFIG/models/whisper/$FILE" ]]; then
      cp "$FROM_OLD_CONFIG/models/whisper/$FILE" "$TARGET.partial"
    else
      curl -L -C - --fail -o "$TARGET.partial" "https://huggingface.co/ggerganov/whisper.cpp/resolve/$HF_REVISION/$FILE"
    fi
    ACTUAL="$(shasum -a 256 "$TARGET.partial" | cut -d' ' -f1)"
    if [[ "$ACTUAL" != "$EXPECTED" ]]; then rm -f "$TARGET.partial"; echo "checksum mismatch for $FILE: $ACTUAL" >&2; exit 1; fi
    mv "$TARGET.partial" "$TARGET"
  fi
  echo "model: $TARGET"
done
