#!/usr/bin/env python3
"""Benchmark whisper-server's /inference against a set of WAV clips.

For each clip and each requested language, posts a multipart request
(matching apps/desktop/src/main/transcription/whisper-server-transcription.ts:
response_format=verbose_json, temperature=0, an explicit language) and prints
one JSON line with wall time, CPU time (if --pid is given), per-segment
no_speech_prob and avg_logprob, and the transcribed text.

See README.md in this directory for how to start whisper-server standalone
and generate the clips.
"""

import argparse
import json
import subprocess
import time
import urllib.request
import uuid


def cpu_seconds(pid: int) -> float:
    """Process CPU time from `ps -o time=`, formatted [[hh:]mm:]ss.ss, as seconds."""
    raw = subprocess.check_output(["ps", "-o", "time=", "-p", str(pid)]).decode().strip()
    parts = raw.split(":")
    seconds = float(parts[-1])
    if len(parts) > 1:
        seconds += 60 * float(parts[-2])
    if len(parts) > 2:
        seconds += 3600 * float(parts[-3])
    return seconds


def post(base_url: str, wav_path: str, language: str) -> dict:
    boundary = uuid.uuid4().hex
    data = open(wav_path, "rb").read()
    fields = [("response_format", "verbose_json"), ("temperature", "0"), ("language", language)]
    body = b"".join(
        [
            f'--{boundary}\r\n'
            f'Content-Disposition: form-data; name="file"; filename="clip.wav"\r\n'
            f'Content-Type: audio/wav\r\n\r\n'.encode(),
            data,
            b"\r\n",
        ]
        + [
            f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
            for key, value in fields
        ]
        + [f"--{boundary}--\r\n".encode()]
    )
    request = urllib.request.Request(
        f"{base_url}/inference",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    return json.load(urllib.request.urlopen(request))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8090, help="whisper-server port (default: 8090)")
    parser.add_argument(
        "--pid",
        type=int,
        default=None,
        help="whisper-server PID, for CPU-time deltas via `ps`; omit to skip CPU timing",
    )
    parser.add_argument(
        "--langs",
        default="en,auto",
        help="comma-separated languages to send per clip (default: en,auto)",
    )
    parser.add_argument("clips", nargs="+", help="WAV clip paths")
    args = parser.parse_args()
    base_url = f"http://127.0.0.1:{args.port}"
    languages = args.langs.split(",")

    for clip in args.clips:
        for language in languages:
            cpu_before = cpu_seconds(args.pid) if args.pid is not None else None
            start = time.time()
            result = post(base_url, clip, language)
            wall_s = time.time() - start
            cpu_s = (cpu_seconds(args.pid) - cpu_before) if cpu_before is not None else None
            segments = result.get("segments", [])
            print(
                json.dumps(
                    {
                        "file": clip,
                        "lang": language,
                        "detected": result.get("language"),
                        "wall_s": round(wall_s, 2),
                        "cpu_s": round(cpu_s, 2) if cpu_s is not None else None,
                        "no_speech": [round(s.get("no_speech_prob", 0), 2) for s in segments],
                        "avg_logprob": [round(s.get("avg_logprob", 0), 2) for s in segments],
                        "text": result.get("text", "").strip()[:400],
                    },
                    ensure_ascii=False,
                )
            )


if __name__ == "__main__":
    main()
