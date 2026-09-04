/** Echo-detection accuracy benchmark against the hand-authored synthetic transcript-pair fixtures (D23). */

import { detectEcho, type EchoCandidateTurn } from "../src/echo-filter";
import { ECHO_FIXTURES } from "../src/testing/text-fixtures";

export interface EchoBenchCase {
  label: string;
  expected: boolean;
  actual: boolean;
  correct: boolean;
  similarity: number;
}

export interface EchoBenchResult {
  cases: EchoBenchCase[];
  accuracy: number;
}

export function runEchoBench(): EchoBenchResult {
  const cases = ECHO_FIXTURES.map((fixture) => {
    const other: EchoCandidateTurn = { t: 0, speaker: "them", text: fixture.otherChannelText };
    const mic: EchoCandidateTurn = { t: 3000, speaker: "me", text: fixture.micText };
    const result = detectEcho(mic, [other]);
    return {
      label: fixture.label,
      expected: fixture.expectedEcho,
      actual: result.isEcho,
      correct: result.isEcho === fixture.expectedEcho,
      similarity: result.similarity,
    };
  });

  const accuracy = cases.filter((c) => c.correct).length / cases.length;
  return { cases, accuracy };
}
