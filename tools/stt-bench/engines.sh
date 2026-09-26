#!/usr/bin/env bash
# Starts and stops throwaway engine servers for the benchmark.
#
# It never touches the engines the app itself runs: each server gets its own
# spare port and its own PID file under the run directory, and it reads the
# binaries and weights the app installed without writing into that directory.
#
# Usage:
#   tools/stt-bench/engines.sh start whisper [--port 18095] [--no-vad]
#   tools/stt-bench/engines.sh start parakeet [--port 18200] [--parakeet-model-dir NAME]
#   tools/stt-bench/engines.sh stop [whisper|parakeet|all]
#
# The run directory defaults to .stt-bench/ (git-ignored); override with
# STT_BENCH_DIR.
set -euo pipefail

USER_DATA="${STT_BENCH_USER_DATA:-$HOME/Library/Application Support/desktop}"
RUN_DIR="${STT_BENCH_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/.stt-bench}"
WHISPER_VERSION="v1.9.2"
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

start_whisper() {
  local port="$1" vad="$2"
  local binary="$USER_DATA/runtimes/whisper-server/$WHISPER_VERSION/whisper-server"
  local model="$USER_DATA/models/whisper/ggml-large-v3-turbo.bin"
  local vad_model="$USER_DATA/models/vad/ggml-silero-v5.1.2.bin"
  [[ -x "$binary" ]] || { echo "whisper-server is not installed: $binary" >&2; exit 1; }
  local args=(-m "$model" --host 127.0.0.1 --port "$port" -t 4)
  # The gate is on by default because that is what the app ships (ADR-0016);
  # --no-vad is how the hallucination measurements get their control arm.
  # Fail rather than quietly drop the gate. This line used to be a silent
  # `&& -f`, and on a machine without the Silero weights it started Whisper with
  # no neural gate while the readiness message still said `vad=1` — so a
  # hallucination measurement would have compared a gated engine against an
  # ungated one and called the difference a model property. `--no-vad` is how a
  # control arm is asked for, explicitly.
  if [[ "$vad" == "1" ]]; then
    [[ -f "$vad_model" ]] || {
      echo "the Silero VAD model is missing: $vad_model" >&2
      echo "Install it with apps/desktop/scripts/setup-local-runtimes.sh, or pass" >&2
      echo "--no-vad to measure the ungated control arm on purpose." >&2
      exit 1
    }
    args+=(--vad --vad-model "$vad_model")
  fi
  "$binary" "${args[@]}" > "$RUN_DIR/whisper.log" 2>&1 &
  echo $! > "$RUN_DIR/whisper.pid"
  for _ in $(seq 1 120); do
    curl -s -o /dev/null "http://127.0.0.1:$port/" && { echo "whisper ready on $port (vad=$vad, gate=$([[ "$vad" == "1" ]] && echo silero || echo none))"; return; }
    sleep 1
  done
  echo "whisper-server was not ready in time; see $RUN_DIR/whisper.log" >&2; exit 1
}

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
    PORT=""; VAD=1
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --port) PORT="$2"; shift 2 ;;
        --no-vad) VAD=0; shift ;;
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
      whisper) start_whisper "${PORT:-18095}" "$VAD" ;;
          parakeet) start_parakeet "${PORT:-18200}" ;;
      *) echo "usage: engines.sh start [whisper|parakeet]" >&2; exit 2 ;;
    esac ;;
  stop)
    case "${1:-all}" in
      whisper) stop_one whisper ;;
      # Every parakeet, whatever port it took.
      parakeet) stop_all_parakeet ;;
      all) stop_one whisper; stop_all_parakeet ;;
      *) echo "usage: engines.sh stop [whisper|parakeet|all]" >&2; exit 2 ;;
    esac ;;
  *) echo "usage: engines.sh [start|stop] …" >&2; exit 2 ;;
esac
