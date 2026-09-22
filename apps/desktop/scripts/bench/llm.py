#!/usr/bin/env python3
"""Benchmark llama-server's /v1/chat/completions and its memory footprint.

Runs two cases against a running llama-server: a short "Ask" (arithmetic,
minimal generation) and a longer bilingual-transcript "Ask" built by
interleaving en_long.txt / es_long.txt into a synthetic 22-turn transcript,
matching the shape a real session's Ask sends. Prints one JSON line per case
with prompt/generation timings and token rates (from llama-server's own
`timings`), then one line with the process's physical footprint (`footprint
-p`, includes Metal allocations) and RSS.

See README.md in this directory for how to start llama-server standalone.
"""

import argparse
import json
import subprocess
import time
import urllib.request
from pathlib import Path


def build_transcript(transcript_dir: Path, turns: int = 22) -> str:
    en = (transcript_dir / "en_long.txt").read_text().strip()
    es = (transcript_dir / "es_long.txt").read_text().strip()
    lines = [("them: " + en) if i % 2 == 0 else ("me: " + es) for i in range(turns)]
    return "\n".join(lines)


def ask(base_url: str, content: str, max_tokens: int) -> dict:
    body = json.dumps(
        {
            "messages": [
                {"role": "system", "content": "You are a concise meeting assistant."},
                {"role": "user", "content": content},
            ],
            "max_tokens": max_tokens,
            "temperature": 0,
        }
    ).encode()
    request = urllib.request.Request(
        f"{base_url}/v1/chat/completions",
        data=body,
        headers={"Content-Type": "application/json"},
    )
    start = time.time()
    response = json.load(urllib.request.urlopen(request))
    response["_wall_s"] = time.time() - start
    return response


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=18732, help="llama-server port (default: 18732)")
    parser.add_argument("--pid", type=int, required=True, help="llama-server PID, for footprint/RSS")
    parser.add_argument(
        "--transcript-dir",
        type=Path,
        default=Path(__file__).parent,
        help="directory holding en_long.txt / es_long.txt (default: this script's directory)",
    )
    args = parser.parse_args()
    base_url = f"http://127.0.0.1:{args.port}"
    transcript = build_transcript(args.transcript_dir)

    cases = [
        ("short_ask", "What is two plus two? Answer in one word.", 64),
        (
            "ask_es",
            "## Transcript\n"
            + transcript
            + "\n\nQuestion: ¿Qué tareas mencionó la otra persona y cuándo es la reunión?"
            " Responde en español en 3 viñetas.",
            400,
        ),
    ]
    for name, content, max_tokens in cases:
        response = ask(base_url, content, max_tokens)
        timings = response.get("timings", {})
        message = response["choices"][0]["message"]
        print(
            json.dumps(
                {
                    "case": name,
                    "wall_s": round(response["_wall_s"], 2),
                    "prompt_n": timings.get("prompt_n"),
                    "prompt_tok_s": round(timings.get("prompt_per_second", 0)),
                    "gen_n": timings.get("predicted_n"),
                    "gen_tok_s": round(timings.get("predicted_per_second", 0), 1),
                    "finish": response["choices"][0].get("finish_reason"),
                    "reasoning_len": len(message.get("reasoning_content") or ""),
                    "answer": (message.get("content") or "")[:600],
                },
                ensure_ascii=False,
            )
        )

    footprint_raw = subprocess.check_output(["footprint", "-p", str(args.pid)]).decode()
    phys_footprint = footprint_raw.split("phys_footprint:")[1].split("\n")[0].strip()
    rss_kb = int(subprocess.check_output(["ps", "-o", "rss=", "-p", str(args.pid)]).decode())
    print(f"footprint {phys_footprint} rss_MB {rss_kb // 1024}")


if __name__ == "__main__":
    main()
