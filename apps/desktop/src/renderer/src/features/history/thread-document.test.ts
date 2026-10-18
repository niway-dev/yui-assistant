import { describe, expect, it } from "vitest";
import { buildThreadDocument, type ThreadDocumentCall } from "./thread-document";

const LABELS = {
  noSummary: "No summary for this call.",
  transcriptHeading: "Transcript",
  noTranscript: "No transcript.",
};

const call = (
  startedAt: number,
  heading: string,
  summary: string | null,
  transcript: string | null = null,
): ThreadDocumentCall => ({ startedAt, heading, summary, transcript });

describe("buildThreadDocument", () => {
  it("F6: lists every call of the thread, oldest first, with the placeholder for a call without a summary", () => {
    // Illustrative calls, handed over newest first on purpose.
    const doc = buildThreadDocument(
      "Weekly sync",
      [
        call(300, "C · Sales", "Third summary."),
        call(100, "A · Sales", "First summary."),
        call(200, "B · Sales", null),
      ],
      LABELS,
      { withTranscripts: false },
    );

    expect(doc).toBe(
      [
        "# Weekly sync",
        "## A · Sales",
        "First summary.",
        "## B · Sales",
        "_No summary for this call._",
        "## C · Sales",
        "Third summary.",
      ].join("\n\n") + "\n",
    );
  });

  it("F6: does not contain a call it was not given", () => {
    const doc = buildThreadDocument("Weekly", [call(1, "Mine · Sales", "Mine.")], LABELS, {
      withTranscripts: false,
    });
    expect(doc).not.toContain("Other");
    expect(doc.match(/^## /gm)).toHaveLength(1);
  });

  it("F6: with transcripts, puts each call's transcript under its own summary, or a placeholder", () => {
    const doc = buildThreadDocument(
      "Weekly",
      [call(1, "A", "Sum A.", "[10:00] Me: hi"), call(2, "B", "Sum B.", null)],
      LABELS,
      { withTranscripts: true },
    );

    expect(doc).toBe(
      [
        "# Weekly",
        "## A",
        "Sum A.",
        "### Transcript",
        "[10:00] Me: hi",
        "## B",
        "Sum B.",
        "### Transcript",
        "_No transcript._",
      ].join("\n\n") + "\n",
    );
  });

  it("leaves transcripts out when not asked for them", () => {
    const doc = buildThreadDocument("W", [call(1, "A", "S", "secret words")], LABELS, {
      withTranscripts: false,
    });
    expect(doc).not.toContain("secret words");
    expect(doc).not.toContain("### Transcript");
  });
});
