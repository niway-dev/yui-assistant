#!/usr/bin/env bash
# Starts and stops throwaway engine servers for the benchmark.
#
# One engine since ADR-0025. The `whisper` arm and its `--no-vad` control
# (which measured the ungated hallucination baseline) went with it; the
# confidence gate that replaced Silero is measured from the runner's own
# `ys_log_probs` instead (ADR-0023), with no server flag to toggle.
#
# It never touches the engines the app itself runs: each server gets its own
# spare port and its own PID file under the run directory, and it reads the
# binaries and weights the app installed without writing into that directory.
#
# Usage:
#   tools/stt-bench/engines.sh start parakeet [--port 18200] [--parakeet-model-dir NAME] [--num-threads N]
#   tools/stt-bench/engines.sh stop [parakeet|all]
#
# The run directory defaults to .stt-bench/ (git-ignored); override with
# STT_BENCH_DIR.
set -euo pipefail

USER_DATA="${STT_BENCH_USER_DATA:-$HOME/Library/Application Support/desktop}"
RUN_DIR="${STT_BENCH_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/.stt-bench}"
SHERPA_VERSION="v1.13.8"

# The Parakeet checkpoint directory is read from the app's own source, not
# copied here. A copy silently drifts: this file said `v2-int8` for hours after
# ADR-0022 moved the app to v3, so a benchmark would have measured the old
# weights and reported them as the new ones. `--parakeet-model-dir` overrides
# it, which is how two checkpoints get compared in one session.
SHERPA_PROCESS_TS="$(cd "$(dirname "$0")/../.." && pwd)/apps/desktop/src/main/transcription/sherpa-process.ts"
PARAKEET_MODEL_NAME="$(sed -n 's/^export const PARAKEET_MODEL_DIR = "\(.*\)";$/\1/p' "$SHERPA_PROCESS_TS")"
[[ -n "$PARAKEET_MODEL_NAME" ]] || {
  echo "could not read PARAKEET_MODEL_DIR from $SHERPA_PROCESS_TS" >&2
  exit 1
}
PARAKEET_MODEL_DIR="$USER_DATA/models/parakeet/$PARAKEET_MODEL_NAME"
# What the readiness line reports, so a run says which checkpoint answered.
PARAKEET_MODEL_NAME_EFFECTIVE="$PARAKEET_MODEL_NAME"

mkdir -p "$RUN_DIR"
NUM_THREADS=""

start_parakeet() {
  local port="$1"
  # Named by port, not by engine: comparing two checkpoints means two servers
  # alive at once, and a single `parakeet.pid` would leave the first one
  # running after `stop` reported success.
  local tag="parakeet-$port"
  local dir="$USER_DATA/runtimes/sherpa-onnx/$SHERPA_VERSION"
  local binary="$dir/bin/sherpa-onnx-offline-websocket-server"
  [[ -x "$binary" ]] || { echo "sherpa-onnx is not installed; run apps/desktop/scripts/setup-local-sherpa.sh" >&2; exit 1; }
  # 4, not the upstream example's 2: measured on an M5 Pro, two work threads
  # put the median segment at 278 ms and four at 84 ms on the same audio.
  DYLD_LIBRARY_PATH="$dir/lib" "$binary" \
    --port="$port" --num-work-threads="${STT_BENCH_THREADS:-4}" \
    ${NUM_THREADS:+--num-threads="$NUM_THREADS"} \
    --tokens="$PARAKEET_MODEL_DIR/tokens.txt" \
    --encoder="$PARAKEET_MODEL_DIR/encoder.int8.onnx" \
    --decoder="$PARAKEET_MODEL_DIR/decoder.int8.onnx" \
    --joiner="$PARAKEET_MODEL_DIR/joiner.int8.onnx" \
    --model-type=nemo_transducer \
    --log-file="$RUN_DIR/$tag-internal.log" > "$RUN_DIR/$tag.log" 2>&1 &
  echo $! > "$RUN_DIR/$tag.pid"
  # No /health on this server: it prints "Started!" before it can answer, so
  # readiness is that line plus a decode the runner itself will confirm.
  for _ in $(seq 1 120); do
    grep -q "Started!" "$RUN_DIR/$tag.log" 2>/dev/null && { sleep 2; echo "parakeet ready on $port ($PARAKEET_MODEL_NAME_EFFECTIVE)"; return; }
    sleep 1
  done
  echo "sherpa-onnx was not ready in time; see $RUN_DIR/$tag.log" >&2; exit 1
}

stop_one() {
  local name="$1"
  local pid_file="$RUN_DIR/$name.pid"
  [[ -f "$pid_file" ]] || return 0
  local pid; pid="$(cat "$pid_file")"
  if kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null || true; echo "stopped $name ($pid)"; fi
  rm -f "$pid_file"
}

stop_all_parakeet() {
  local found=0
  for pid_file in "$RUN_DIR"/parakeet-*.pid; do
    [[ -f "$pid_file" ]] || continue
    found=1
    stop_one "$(basename "$pid_file" .pid)"
  done
  [[ "$found" == 1 ]] || return 0
}

COMMAND="${1:-}"; shift || true
case "$COMMAND" in
  start)
    ENGINE="${1:-}"; shift || true
    PORT=""
    NUM_THREADS=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --port) PORT="$2"; shift 2 ;;
        # ONNX Runtime threads per decode. The app does not set it (server default 2).
        --num-threads) NUM_THREADS="$2"; shift 2 ;;
        # A checkpoint directory name under models/parakeet/, for comparing two
        # checkpoints in one session (ADR-0022's v2-against-v3 measurement).
        --parakeet-model-dir)
          PARAKEET_MODEL_DIR="$USER_DATA/models/parakeet/$2"
          PARAKEET_MODEL_NAME_EFFECTIVE="$2"
          shift 2 ;;
        *) echo "unknown argument: $1" >&2; exit 2 ;;
      esac
    done
    case "$ENGINE" in
          parakeet) start_parakeet "${PORT:-18200}" ;;
      *) echo "usage: engines.sh start parakeet" >&2; exit 2 ;;
    esac ;;
  stop)
    case "${1:-all}" in
      # Every parakeet, whatever port it took.
      parakeet) stop_all_parakeet ;;
      all) stop_all_parakeet ;;
      *) echo "usage: engines.sh stop [parakeet|all]" >&2; exit 2 ;;
    esac ;;
  *) echo "usage: engines.sh [start|stop] …" >&2; exit 2 ;;
esac
