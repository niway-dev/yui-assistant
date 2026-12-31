#!/usr/bin/env bash
# Builds the sherpa-onnx offline websocket server from source with the
# loopback patch (ADR-0012 amendment 2026-10-27, backlog R05).
#
# Why not the upstream prebuilt: sherpa-onnx's server calls
# `server_.listen(asio::ip::tcp::v4(), port)`, which binds 0.0.0.0, and has no
# host option. Every shipped Yui would expose its transcription engine to the
# local network. patches/sherpa-onnx-v1.13.8-loopback.patch binds 127.0.0.1.
#
# Flags follow upstream's macOS "shared, no TTS" release (shared libs,
# Release, arm64) so the layout stays what stage-engines.sh expects:
# bin/<server> with an rpath to ../lib/libonnxruntime.dylib. onnxruntime itself
# is the prebuilt dylib upstream's CMake downloads, not compiled here.
#
# macOS arm64 only. Usage:
#   bash apps/desktop/scripts/build-sherpa-from-source.sh --user-data <dir> [--rebuild]
# Installs to <dir>/runtimes/sherpa-onnx/<version>/{bin,lib,BUILD.json}.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PATCH="$ROOT/scripts/patches/sherpa-onnx-v1.13.8-loopback.patch"
# Tag commit, verified 2026-10-27 against github.com/k2-fsa/sherpa-onnx.
SHERPA_COMMIT="11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf"
[[ $# -ge 2 && $# -le 3 && "$1" == --user-data && -n "$2" && "${3:-}" =~ ^(--rebuild)?$ ]] || { echo 'usage: build-sherpa-from-source.sh --user-data <directory> [--rebuild]' >&2; exit 2; }
[[ "$(uname -s)-$(uname -m)" == Darwin-arm64 ]] || { echo 'macOS arm64 is required' >&2; exit 1; }
for TOOL in bun cmake git shasum; do
  command -v "$TOOL" >/dev/null || { echo "$TOOL is required" >&2; exit 1; }
done
VERSION="$(bun -e 'const m=await import(process.argv[1]);console.log(m.SHERPA_VERSION)' "$ROOT/src/main/transcription/sherpa-process.ts")"
[[ "$VERSION" == v1.13.8 ]] || { echo "patch targets v1.13.8, app pins $VERSION: regenerate the patch" >&2; exit 1; }
TARGET="$2/runtimes/sherpa-onnx/$VERSION"
PATCH_SHA="$(shasum -a 256 "$PATCH" | cut -d' ' -f1)"
# The build flags live in this script, so its hash (and the guard's) stands in for them.
SCRIPT_SHA="$(cat "$ROOT/scripts/build-sherpa-from-source.sh" "$ROOT/scripts/sherpa-build-reusable.sh" | shasum -a 256 | cut -d' ' -f1)"
# shellcheck source=sherpa-build-reusable.sh
source "$ROOT/scripts/sherpa-build-reusable.sh"
# Reused only when BUILD.json matches the pinned commit, patch and script; a
# directory without BUILD.json is an old upstream prebuilt and is rebuilt.
if sherpa_build_reusable "$TARGET" "$SHERPA_COMMIT" "$PATCH_SHA" "$SCRIPT_SHA" && [[ "${3:-}" != --rebuild ]]; then
  echo "sherpa-onnx (loopback build): $TARGET"
  exit 0
fi
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
git clone --quiet --depth 1 --branch "$VERSION" https://github.com/k2-fsa/sherpa-onnx.git "$WORK/source"
[[ "$(git -C "$WORK/source" rev-parse HEAD)" == "$SHERPA_COMMIT" ]] || { echo "tag $VERSION does not point at $SHERPA_COMMIT" >&2; exit 1; }
git -C "$WORK/source" apply --check "$PATCH"
git -C "$WORK/source" apply "$PATCH"
cmake -S "$WORK/source" -B "$WORK/build" -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=ON -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DSHERPA_ONNX_ENABLE_TTS=OFF -DSHERPA_ONNX_ENABLE_PORTAUDIO=OFF \
  -DSHERPA_ONNX_ENABLE_C_API=ON -DSHERPA_ONNX_ENABLE_WEBSOCKET=ON \
  -DSHERPA_ONNX_ENABLE_TESTS=OFF -DSHERPA_ONNX_ENABLE_BINARY=ON \
  -DSHERPA_ONNX_BUILD_C_API_EXAMPLES=OFF
cmake --build "$WORK/build" \
  --target sherpa-onnx-offline-websocket-server sherpa-onnx-offline-speaker-diarization \
  -j "$(sysctl -n hw.logicalcpu)"
# `cmake --install` is not used: it also installs the demo binaries, which this
# build skips. Both binaries link sherpa-onnx statically and need only onnxruntime.
BINARIES=(
  sherpa-onnx-offline-websocket-server
  sherpa-onnx-offline-speaker-diarization
)
ONNXRUNTIME="$WORK/build/_deps/onnxruntime-src/lib/libonnxruntime.dylib"
[[ -f "$ONNXRUNTIME" ]] || { echo 'build did not produce libonnxruntime.dylib' >&2; exit 1; }
STAGE="$WORK/stage"
mkdir -p "$STAGE/bin" "$STAGE/lib"
cp "$ONNXRUNTIME" "$STAGE/lib/"
for NAME in "${BINARIES[@]}"; do
  BUILD_BIN="$WORK/build/bin/$NAME"
  [[ -x "$BUILD_BIN" ]] || { echo "build did not produce $NAME" >&2; exit 1; }
  cp "$BUILD_BIN" "$STAGE/bin/"
  BIN="$STAGE/bin/$NAME"
  # Drop every rpath that points into the build tree, keep the one the bundle uses.
  for RPATH in $(otool -l "$BIN" | awk '/LC_RPATH/{f=1} f&&/path /{print $2; f=0}'); do
    [[ "$RPATH" == "@loader_path/../lib" ]] || install_name_tool -delete_rpath "$RPATH" "$BIN"
  done
  otool -l "$BIN" | grep -q "path @loader_path/../lib " || install_name_tool -add_rpath "@loader_path/../lib" "$BIN"
  # Must resolve its libraries through the bundle, never Homebrew or the temp dir.
  LINKS="$(otool -L "$BIN" | tail -n +2; otool -l "$BIN" | grep ' path ')"
  case "$LINKS" in
    *"/opt/homebrew/"*|*"/usr/local/"*|*"$WORK"*) echo "$NAME references paths outside lib/" >&2; echo "$LINKS" >&2; exit 1 ;;
  esac
done
codesign --force --sign - \
  "$STAGE/bin/sherpa-onnx-offline-websocket-server" \
  "$STAGE/bin/sherpa-onnx-offline-speaker-diarization" \
  "$STAGE/lib/libonnxruntime.dylib" >/dev/null 2>&1
mkdir -p "$TARGET.partial/bin" "$TARGET.partial/lib"
cp "$STAGE/bin/sherpa-onnx-offline-websocket-server" "$TARGET.partial/bin/"
cp "$STAGE/bin/sherpa-onnx-offline-speaker-diarization" "$TARGET.partial/bin/"
cp "$STAGE/lib/libonnxruntime.dylib" "$TARGET.partial/lib/"
# Record what this directory is, for stage-engines.sh's manifest.
printf '{ "version": "%s", "commit": "%s", "patch": "loopback", "patchSha256": "%s", "scriptSha256": "%s" }\n' \
  "$VERSION" "$SHERPA_COMMIT" "$PATCH_SHA" "$SCRIPT_SHA" > "$TARGET.partial/BUILD.json"
rm -rf "$TARGET"
mv "$TARGET.partial" "$TARGET"
echo "sherpa-onnx (loopback build): $TARGET"
