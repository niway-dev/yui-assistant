# Spike fixtures

Audio is never committed. This directory holds the scripts that were read, so
any recording made from them has an exact reference transcript, and the
commands that turn a recording into the format every runner takes.

Every runner reads **16 kHz mono 16-bit WAV** — the same format the app sends
whisper-server (`wav.ts`), so nothing is resampled twice.

## 1. `own-voice.wav` — the owner's own voice, one take, ~2 minutes

Read `monologue-script.md` aloud, then the short answers in
`short-answers.md`. Record with anything (Kaipu, QuickTime, Voice Memos); the
conversion below takes video too.

What it measures: word error rate on a Latin American accent, proper nouns and
numbers, false positives from typing and knocks, and recall on short answers.

Rules that keep the reference honest:

- **One take.** A retake is fine, but keep only one file.
- Read the script as written. A stumble is acceptable and expected; mark it in
  `own-voice.notes.md` (untracked) if a whole sentence was skipped.
- **Type and knock on the desk while reading the marked paragraph**, and only
  there, so false positives can be attributed.
- Leave about 2 seconds of silence between each short answer.
- Do not edit the audio afterwards.

## 2. Meeting audio from a public video

Long-form multi-speaker audio for the `them` channel, with accents and
overlap. A video whose captions are human-written also provides a reference
transcript for free; auto-generated captions do not (they are another ASR's
output, so they measure agreement, not accuracy).

## 3. `contention-es.txt` / `contention-en.txt` — synthetic two-person speech

Invented sentences, one utterance per line, read by macOS `say`. They feed
`contention-probe.ts`, which needs many segments of mixed length rather than a
reference transcript. No download, no real call.

```sh
mkdir -p .stt-bench
for l in es:Paulina en:Samantha; do
  sed 's/$/ [[slnc 1200]]/' tools/stt-bench/fixtures/contention-${l%:*}.txt |
    say -v "${l#*:}" -f - -o .stt-bench/contention-${l%:*}.wav \
      --file-format=WAVE --data-format=LEI16@16000
done
```

## Turning a recording into a runner fixture

```sh
# Video or audio, any container, to the format every runner takes.
ffmpeg -i <input> -vn -ac 1 -ar 16000 -c:a pcm_s16le own-voice.wav

# Check what came out: should print 16000 Hz, 1 channel, pcm_s16le.
ffprobe -hide_banner own-voice.wav
```

Trim a range (start at 1:30, keep 3 minutes) before converting:

```sh
ffmpeg -ss 00:01:30 -t 00:03:00 -i <input> -vn -ac 1 -ar 16000 -c:a pcm_s16le meeting.wav
```
