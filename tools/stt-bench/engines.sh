#!/usr/bin/env bash
# Starts and stops throwaway engine servers for the benchmark.
#
# It never touches the engines the app itself runs: each server gets its own
# spare port and its own PID file under the run directory, and it reads the
# binaries and weights the app installed without writing into that directory.
#
# Usage:
#   tools/stt-bench/engines.sh start whisper [--port 18095] [--no-vad]
#   tools/stt-bench/engines.sh start parakeet [--port 18200]
#   tools/stt-bench/engines.sh stop [whisper|parakeet|all]
#
# The run directory defaults to .stt-bench/ (git-ignored); override with
# STT_BENCH_DIR.
set -euo pipefail

USER_DATA="${STT_BENCH_USER_DATA:-$HOME/Library/Application Support/desktop}"
RUN_DIR="${STT_BENCH_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/.stt-bench}"
WHISPER_VERSION="v1.9.2"
SHERPA_VERSION="v1.13.8"
PARAKEET_MODEL_DIR="$USER_DATA/models/parakeet/parakeet-tdt-0.6b-v2-int8"

mkdir -p "$RUN_DIR"

start_whisper() {
  local port="$1" vad="$2"
  local binary="$USER_DATA/runtimes/whisper-server/$WHISPER_VERSION/whisper-server"
  local model="$USER_DATA/models/whisper/ggml-large-v3-turbo.bin"
  local vad_model="$USER_DATA/models/vad/ggml-silero-v5.1.2.bin"
  [[ -x "$binary" ]] || { echo "whisper-server is not installed: $binary" >&2; exit 1; }
  local args=(-m "$model" --host 127.0.0.1 --port "$port" -t 4)
  # The gate is on by default because that is what the app ships (ADR-0016);
  # --no-vad is how the hallucination measurements get their control arm.
  if [[ "$vad" == "1" && -f "$vad_model" ]]; then args+=(--vad --vad-model "$vad_model"); fi
  "$binary" "${args[@]}" > "$RUN_DIR/whisper.log" 2>&1 &
  echo $! > "$RUN_DIR/whisper.pid"
  for _ in $(seq 1 120); do
    curl -s -o /dev/null "http://127.0.0.1:$port/" && { echo "whisper ready on $port (vad=$vad)"; return; }
    sleep 1
  done
  echo "whisper-server was not ready in time; see $RUN_DIR/whisper.log" >&2; exit 1
}

start_parakeet() {
  local port="$1"
  local dir="$USER_DATA/runtimes/sherpa-onnx/$SHERPA_VERSION"
  local binary="$dir/bin/sherpa-onnx-offline-websocket-server"
  [[ -x "$binary" ]] || { echo "sherpa-onnx is not installed; run apps/desktop/scripts/setup-local-sherpa.sh" >&2; exit 1; }
  # 4, not the upstream example's 2: measured on an M5 Pro, two work threads
  # put the median segment at 278 ms and four at 84 ms on the same audio.
  DYLD_LIBRARY_PATH="$dir/lib" "$binary" \
    --port="$port" --num-work-threads="${STT_BENCH_THREADS:-4}" \
    --tokens="$PARAKEET_MODEL_DIR/tokens.txt" \
    --encoder="$PARAKEET_MODEL_DIR/encoder.int8.onnx" \
    --decoder="$PARAKEET_MODEL_DIR/decoder.int8.onnx" \
    --joiner="$PARAKEET_MODEL_DIR/joiner.int8.onnx" \
    --model-type=nemo_transducer \
    --log-file="$RUN_DIR/sherpa-internal.log" > "$RUN_DIR/parakeet.log" 2>&1 &
  echo $! > "$RUN_DIR/parakeet.pid"
  # No /health on this server: it prints "Started!" before it can answer, so
  # readiness is that line plus a decode the runner itself will confirm.
  for _ in $(seq 1 120); do
    grep -q "Started!" "$RUN_DIR/parakeet.log" 2>/dev/null && { sleep 2; echo "parakeet ready on $port"; return; }
    sleep 1
  done
  echo "sherpa-onnx was not ready in time; see $RUN_DIR/parakeet.log" >&2; exit 1
}

stop_one() {
  local name="$1"
  local pid_file="$RUN_DIR/$name.pid"
  [[ -f "$pid_file" ]] || return 0
  local pid; pid="$(cat "$pid_file")"
  if kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null || true; echo "stopped $name ($pid)"; fi
  rm -f "$pid_file"
}

COMMAND="${1:-}"; shift || true
case "$COMMAND" in
  start)
    ENGINE="${1:-}"; shift || true
    PORT=""; VAD=1
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --port) PORT="$2"; shift 2 ;;
        --no-vad) VAD=0; shift ;;
        *) echo "unknown argument: $1" >&2; exit 2 ;;
      esac
    done
    case "$ENGINE" in
      whisper) start_whisper "${PORT:-18095}" "$VAD" ;;
      parakeet) start_parakeet "${PORT:-18200}" ;;
      *) echo "usage: engines.sh start [whisper|parakeet]" >&2; exit 2 ;;
    esac ;;
  stop)
    case "${1:-all}" in
      whisper) stop_one whisper ;;
      parakeet) stop_one parakeet ;;
      all) stop_one whisper; stop_one parakeet ;;
      *) echo "usage: engines.sh stop [whisper|parakeet|all]" >&2; exit 2 ;;
    esac ;;
  *) echo "usage: engines.sh [start|stop] …" >&2; exit 2 ;;
esac
