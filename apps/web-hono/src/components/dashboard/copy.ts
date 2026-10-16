/** Copy carried over verbatim from the Claude Design prototype "Yui Dashboard". */

export type RunTone = "local" | "cloud";

export interface RunRow {
  key: string;
  label: string;
  value: string;
  tone: RunTone;
}

/** "What runs where", per plan kind. */
export function runsFor(kind: "license" | "cloud"): RunRow[] {
  const cloud = kind === "cloud";
  return [
    { key: "transcription", label: "Transcription", value: "Your Mac", tone: "local" },
    {
      key: "reasoning",
      label: "Reasoning (answers)",
      value: cloud ? "Yui Cloud" : "Your Mac or your keys",
      tone: cloud ? "cloud" : "local",
    },
    { key: "threads", label: "Threads, recaps, memory", value: "Your Mac", tone: "local" },
    {
      key: "screen",
      label: "Screen captures",
      value: cloud ? "Sent only when you ask" : "Your Mac or your keys",
      tone: cloud ? "cloud" : "local",
    },
  ];
}

export const FAQ: ReadonlyArray<{ q: string; a: string }> = [
  {
    q: "What am I paying for with License?",
    a: "The software: the rail, the panel, threads, recaps and updates. Models are yours — local ones on Apple silicon are free; API keys are billed by their providers.",
  },
  {
    q: "What does Yui Cloud add?",
    a: "The reasoning models. We run them, pick the best one per question, and include the cost. Transcription still happens on your Mac, so audio never leaves it.",
  },
  {
    q: "Does my account see my calls?",
    a: "No. The account knows your plan, your Macs and billing. On Cloud, only the text you ask about is sent to answer that question, and it isn’t stored.",
  },
  {
    q: "Can I switch?",
    a: "Any time, from Plan. Switching to Cloud charges the difference pro rata; switching to License credits it. Nothing on your Mac changes.",
  },
  {
    q: "What if I’m offline?",
    a: "Local models keep working. The license stays valid for 14 days between checks, then asks to reconnect once.",
  },
];
