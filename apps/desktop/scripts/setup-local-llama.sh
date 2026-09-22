#!/usr/bin/env bash
# Build the app's pinned llama.cpp runtime with embedded Metal shaders.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[[ $# -ge 2 && $# -le 3 && "$1" == --user-data && -n "$2" && "${3:-}" =~ ^(--rebuild)?$ ]] || { echo 'usage: setup-local-llama.sh --user-data <directory> [--rebuild]' >&2; exit 2; }
[[ "$(uname -s)-$(uname -m)" == Darwin-arm64 ]] || { echo 'macOS arm64 is required' >&2; exit 1; }
for TOOL in bun cmake git; do
  command -v "$TOOL" >/dev/null || { echo "$TOOL is required" >&2; exit 1; }
done
# Read the locator rather than maintaining a second runtime version.
VERSION="$(bun -e 'const m=await import(process.argv[1]);console.log(m.LLAMA_SERVER_VERSION)' "$ROOT/src/main/transcription/runtime-locator.ts")"
TARGET="$2/runtimes/llama-server/$VERSION/llama-server"
if [[ -x "$TARGET" && "${3:-}" != --rebuild ]]; then
  "$TARGET" --version
  exit 0
fi
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
git clone --depth 1 --branch "$VERSION" https://github.com/ggml-org/llama.cpp.git "$WORK/source"
cmake -S "$WORK/source" -B "$WORK/build" -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF \
  -DLLAMA_BUILD_SERVER=ON -DLLAMA_OPENSSL=OFF -DGGML_METAL_EMBED_LIBRARY=ON \
  -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF
cmake --build "$WORK/build" --target llama-server -j "$(sysctl -n hw.logicalcpu)"
mkdir -p "$(dirname "$TARGET")"
cp "$WORK/build/bin/llama-server" "$TARGET.partial"
chmod 755 "$TARGET.partial"
"$TARGET.partial" --version
# The local HTTP server needs no TLS client and must not inherit Homebrew dylibs.
LINKS="$(otool -L "$TARGET.partial")"
case "$LINKS" in
  *"/opt/homebrew/"*|*"/usr/local/"*|*"@rpath/"*) echo 'runtime has non-system dylib dependencies' >&2; exit 1 ;;
esac
mv "$TARGET.partial" "$TARGET"
echo "llama-server: $TARGET"
