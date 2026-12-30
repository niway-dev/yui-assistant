/**
 * The speaker-embedding port (ADR-0095, Stage A). Product-owned, no SDK or
 * ONNX types — the same role `transcription-port.ts` plays for transcription.
 *
 * `extract` turns 16 kHz mono PCM16 into one speaker embedding (an L2-normalized
 * float vector, or `null` when the implementation has no embedding for the
 * audio). The runtime adapter lives in the desktop app behind this interface,
 * so everything in `overlay-core` stays pure and unit-testable.
 */

export interface SpeakerEmbeddingPort {
  /**
   * Embed one utterance of `pcm16` (mono 16-bit PCM at `sampleRate`). Resolves
   * `null` when no embedding can be produced; rejecting is an extraction
   * failure the caller accounts for. Aborting `signal` must stop the work.
   */
  extract(
    pcm16: Int16Array,
    sampleRate: number,
    signal?: AbortSignal,
  ): Promise<Float32Array | null>;
}

/**
 * Unit L2 norm of `vector`, always as a new `Float32Array` — the input is
 * never mutated. A zero (or non-finite) vector yields a new all-zero array of
 * the same length (`zero copy` of the zero vector, not the input).
 */
export function l2Normalize(vector: Float32Array): Float32Array {
  let sumSquares = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const value = vector[i]!;
    sumSquares += value * value;
  }
  const norm = Math.sqrt(sumSquares);
  const out = new Float32Array(vector.length);
  if (norm === 0 || !Number.isFinite(norm)) return out;
  for (let i = 0; i < vector.length; i += 1) {
    out[i] = vector[i]! / norm;
  }
  return out;
}

/**
 * Cosine similarity of two vectors in `[-1, 1]`. Length mismatch, an empty
 * vector, a zero norm or non-finite components read as `0` (no similarity)
 * rather than `NaN`, so callers can compare the result without guards.
 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  if (denominator === 0 || !Number.isFinite(denominator) || !Number.isFinite(dot)) return 0;
  return dot / denominator;
}
