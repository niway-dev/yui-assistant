Talk with me in Spanish. Anything that goes into the repo (docs, ADRs, code) must be written in English.

## Context

I'm building `invisible-assistant`: an Electron 44.1.1 desktop overlay that works as a memory assistant during live conversations. The repo is a bun/Turborepo monorepo; the app lives in `apps/desktop` and the pure logic in `packages/overlay-core`. Everything runs locally on a MacBook M5 Pro, and I also use an M4 Pro with 24 GB and less disk.

- Transcription: whisper.cpp v1.9.2 (`whisper-server`) with `large-v3-turbo`. The language is locked to English.
- Reasoning: llama.cpp b10865 with Qwen3.5 Q4_K_M in three tiers (2B/4B/9B, 4B by default).
- Read `docs/progress.md` first; it is the source of truth for the project's state.
- ADRs live in `docs/adr/`. `docs/execution-plan.md` is the plan and holds the decisions (Dxx, Nxx).
- Measured baseline: `docs/learning/2026-09-21-transcription-quality-baseline.md`.

### How audio flows today (verified in the code)

- **Two separate channels:** `CAPTURE_CHANNELS = ["mic", "system"]` (`apps/desktop/src/shared/types/capture.ts`). On macOS, system audio comes from `desktopCapturer` + ScreenCaptureKit (ADR-0011).
- **Labels by channel:** the transcript's `me`/`them` labels come from the physical channel, never from diarization. That is decision **D6 / N5** in `docs/execution-plan.md`: "Channel labelling, not diarisation."
- **VAD is energy-only:** `packages/overlay-core/src/vad.ts` is an RMS state machine per channel, with onset/offset hysteresis and `onsetConfirmFrames` to reject single clicks. Its own comment admits it was never validated against real speech.
- **Hallucination filter:** `packages/overlay-core/src/transcript-filter.ts` (D25) has three checks:
  - `no_speech_prob >= 0.6`: measured inert, because whisper-server v1.9.2 reports ~1e-10 for both silence and speech;
  - bracketed tags such as `[BLANK_AUDIO]`;
  - exact junk phrases such as "thanks for watching". A bare "Thank you" is **not** on the list.
- **Echo filter:** `packages/overlay-core/src/echo-filter.ts` (D23) flags a mic turn that repeats what the system channel said.
- **No audio stored:** sessions save only text, in `~/Library/Application Support/desktop/sessions/<id>/events.jsonl`.

## Problem 1: Whisper invents text from noise

In real meetings, "Thank you." (and similar phrases) shows up out of nowhere. I found the cause: noises I make myself, such as typing or tapping the table.

- It is not a problem of clips shorter than a second; it is noise leaking through.
- The RMS VAD can't tell a keystroke or a knock from a voice, so it sends that audio to Whisper.
- Whisper was trained on subtitles and fills non-speech with its most frequent phrase.
- The junk filter doesn't catch it, because "Thank you" isn't on the list (on purpose: it is also something people really say).

This problem worries me a lot, because it pollutes the transcript that the LLM then uses to answer.

Ideas so far, from strongest to cheapest:

1. **Silero VAD before Whisper:** it detects voice, not volume. whisper.cpp v1.9.2 already supports it (`--vad` + `ggml-silero` model, about 1 MB). It could replace or complement our RMS VAD. Open questions:
   - should it run on the server or in our pipeline?
   - what does it cost in latency?
   - does it cut off short answers ("ok", "perfect")?
2. **Context-aware junk filter:** drop "Thank you." and similar phrases only when they are the whole segment and the segment is short or low-energy. The risk is deleting a real "thank you".
3. **Word confidence:** use the per-token probability (`avg_logprob`) or the compression ratio that whisper-server returns; hallucinations usually come with low confidence.

## Problem 2: telling apart people in the meeting

In meetings with several people, everyone on the other side comes out as `them`. I'd like to tell them apart.

- **Level 1, "me" vs "the others":** it already exists through the mic/system channels. Worth checking that it works well: echo when I'm not wearing headphones, and bleed from my mic into the system channel.
- **Level 2, "Person 1 / Person 2 / …" within the system channel:** this needs real diarization:
  - speaker embeddings (for example sherpa-onnx with 3D-Speaker / TitaNet / ECAPA models, about 30 MB, local) plus clustering per segment;
  - known weak spots: overlapping speech, very short phrases, similar voices;
  - names don't come out automatically: I'd assign "Person 2 = Ana" once, and it could remember the voice per profile;
  - whisper.cpp's tinydiarize doesn't work for us (only `small.en-tdrz`, worse than turbo);
  - **this collides with D6/N5:** it would need a new ADR that explains why, and what changes compared with "labels by channel".
- **The link to problem 1:** a good VAD produces clean speech segments, which is exactly what embeddings need. That is why the proposed order is: 1) Silero VAD, 2) validate me/them, 3) diarization.

## What I want to discuss

1. For problem 1:
   - which option or combination has the best cost/benefit?
   - should Silero replace our RMS VAD or run as an extra filter?
   - how do we measure improvement without storing real audio? (maybe an opt-in debug mode that saves WAVs, or fixtures recorded with typing and knocks)
2. For problem 2:
   - is level 2 worth it now, or later?
   - which local embedding stack fits Electron/Node without Python?
   - what latency and RAM does it add next to Whisper + Qwen?
   - how should it be shown in the UI and in the transcript the LLM consumes?
3. What evidence would I need to collect in my next meetings to decide?
4. A proposed order of PRs, each small and verifiable.

Don't write code yet: first the analysis and the plan. If an idea changes a structural decision (D6, D25, VAD), tell me which ADR it would need.
