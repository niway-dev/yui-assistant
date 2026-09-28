#!/usr/bin/env bash
# Fetches a public benchmark corpus and verifies it against a pinned SHA-256.
#
# This step used to live in the README, which meant it lived in whoever last ran
# it. A corpus fetched by hand cannot be checked: the numbers in
# docs/learning/ were produced from archives nobody had hashed.
#
# The hashes below are the publishers' own. For FLEURS they are the git-LFS oids
# Hugging Face serves in its file listing (`/api/datasets/google/fleurs/tree/...`),
# which is a stronger claim than a locally computed digest — it says the bytes
# match what the publisher indexed, not merely what this machine downloaded.
# LibriSpeech publishes no per-file hash, so its value is pinned from the first
# verified download and is a change-detector, not an authenticity proof.
#
# Usage:
#   tools/stt-bench/fetch-corpus.sh librispeech
#   tools/stt-bench/fetch-corpus.sh fleurs es_419
#   tools/stt-bench/fetch-corpus.sh fleurs en_us
#
# Everything lands in .stt-bench/ (git-ignored); override with STT_BENCH_DIR.
set -euo pipefail

RUN_DIR="${STT_BENCH_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/.stt-bench}"
mkdir -p "$RUN_DIR"
for TOOL in curl shasum tar; do
  command -v "$TOOL" >/dev/null || { echo "$TOOL is required" >&2; exit 1; }
done

# FLEURS is pinned to a dataset revision, not `main`: `main` is a moving target
# and a corpus that changes under a benchmark invalidates every number measured
# against it.
FLEURS_REVISION="70bb2e84b976b7e960aa89f1c648e09c59f894dd"

fleurs_sha() {
  case "$1" in
    es_419) echo 981802f6c828fd214fcf8bfc1036d80c9184b6eeb5650b3f7882f8affec046c9 ;;
    en_us)  echo d9c2e37b41aacd41bc283554a0a82b5476b36887049774ecb2819dcaaa55a356 ;;
    *) echo "no pinned hash for FLEURS config '$1'; add it from" >&2
       echo "  https://huggingface.co/api/datasets/google/fleurs/tree/$FLEURS_REVISION/data/$1/audio" >&2
       exit 2 ;;
  esac
}

# Downloads to `.partial` and only then renames, so an interrupted fetch can
# never look like a complete corpus on the next run.
fetch_verified() {
  local url="$1" target="$2" expected="$3"
  if [[ -f "$target" ]]; then
    if printf '%s  %s\n' "$expected" "$target" | shasum -a 256 -c - >/dev/null 2>&1; then
      echo "cached and verified: $target"
      return
    fi
    echo "cached copy of $target failed its hash; refetching" >&2
    rm -f "$target"
  fi
  echo "downloading $(basename "$target")"
  curl -L --fail --retry 3 -o "$target.partial" "$url"
  printf '%s  %s\n' "$expected" "$target.partial" | shasum -a 256 -c - >/dev/null || {
    echo "HASH MISMATCH for $url" >&2
    echo "  expected $expected" >&2
    echo "  actual   $(shasum -a 256 "$target.partial" | cut -d' ' -f1)" >&2
    echo "The publisher's bytes changed, or the download is corrupt. Not renaming." >&2
    exit 1
  }
  mv "$target.partial" "$target"
  echo "verified: $target"
}

case "${1:-}" in
  librispeech)
    fetch_verified \
      "https://www.openslr.org/resources/12/test-clean.tar.gz" \
      "$RUN_DIR/test-clean.tar.gz" \
      "39fde525e59672dc6d1551919b1478f724438a95aa55f874b576be21967e6c23"
    if [[ ! -d "$RUN_DIR/LibriSpeech/test-clean" ]]; then
      echo "extracting"
      tar xzf "$RUN_DIR/test-clean.tar.gz" -C "$RUN_DIR"
    fi
    echo "ready: $RUN_DIR/LibriSpeech/test-clean"
    ;;
  fleurs)
    LANG_CONFIG="${2:-}"
    [[ -n "$LANG_CONFIG" ]] || { echo "usage: fetch-corpus.sh fleurs <config>  (es_419, en_us, …)" >&2; exit 2; }
    mkdir -p "$RUN_DIR/fleurs"
    BASE="https://huggingface.co/datasets/google/fleurs/resolve/$FLEURS_REVISION/data/$LANG_CONFIG"
    fetch_verified "$BASE/audio/test.tar.gz" \
      "$RUN_DIR/fleurs/$LANG_CONFIG-test.tar.gz" "$(fleurs_sha "$LANG_CONFIG")"
    # The TSV is small and its hash is not pinned: it is the reference text, and
    # `manifest.json` hashes it per prepared corpus, which is where a drift
    # would actually change a score.
    curl -L --fail --retry 3 -o "$RUN_DIR/fleurs/$LANG_CONFIG-test.tsv" "$BASE/test.tsv"
    echo "ready: $RUN_DIR/fleurs/$LANG_CONFIG-test.{tar.gz,tsv}"
    ;;
  *)
    echo "usage: fetch-corpus.sh [librispeech|fleurs <config>]" >&2
    exit 2
    ;;
esac
