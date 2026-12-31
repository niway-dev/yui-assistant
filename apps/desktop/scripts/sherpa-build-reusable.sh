#!/usr/bin/env bash
# Sourced by build-sherpa-from-source.sh. Decides whether an installed sherpa-onnx
# build can be reused: only when BUILD.json records exactly the pinned commit, the
# current patch hash and the current build-script hash. Anything else, including a
# missing BUILD.json (an old upstream prebuilt), means rebuild.
#   sherpa_build_reusable <target-dir> <commit> <patch-sha256> <script-sha256>
sherpa_build_reusable() {
  local target="$1" commit="$2" patch_sha="$3" script_sha="$4" record="$1/BUILD.json"
  [[ -x "$target/bin/sherpa-onnx-offline-websocket-server" \
    && -x "$target/bin/sherpa-onnx-offline-speaker-diarization" \
    && -f "$record" ]] || return 1
  grep -qF "\"commit\": \"$commit\"" "$record" \
    && grep -qF "\"patchSha256\": \"$patch_sha\"" "$record" \
    && grep -qF "\"scriptSha256\": \"$script_sha\"" "$record"
}
