import { DEFAULT_VAD_CONFIG } from "@invisible-assistant/overlay-core/vad";
import { SEGMENT_SAMPLE_RATE } from "@shared/types/transcription";

/**
 * 320 samples — one 20 ms VAD frame at 16 kHz.
 *
 * The worklet accumulates Web Audio's 128-sample render quanta into exactly
 * this many samples, and the engine converts sample positions back into audio
 * time with the same number. They are the two sides of one frame, so the
 * number lives in one place: a worklet with its own literal would keep posting
 * frames the engine silently mis-times, with nothing failing to say so.
 */
export const FRAME_SAMPLES = Math.round(
  (SEGMENT_SAMPLE_RATE * DEFAULT_VAD_CONFIG.frameDurationMs) / 1000,
);
