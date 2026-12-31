/** Copy carried over verbatim from the Claude Design prototype "Yui Dashboard". */

export type RunTone = "local" | "cloud";

export interface RunRow {
  key: string;
  label: string;
  value: string;
  tone: RunTone;
}

/** "What runs where", per plan kind. The dashboard shows `license` (Local or own keys) during early access. */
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
    q: "What does Yui cost?",
    a: "Nothing during early access. Yui gives you 3 free sessions without an account, then 5 more with your account; after that, Yui stays free until licenses open, and we’ll tell you before that changes. Local models or your own AI keys are free during early access.",
  },
  {
    q: "Can I pick a plan?",
    a: "Not yet. Plans open when billing starts, and nothing is charged until then.",
  },
  {
    q: "Where do models run?",
    a: "Transcription happens on your Mac, so audio never leaves it. Local models run on Apple silicon; if you use your own API keys, those providers bill you directly.",
  },
  {
    q: "Does my account see my calls?",
    a: "No. The account knows your sign-in and your Macs. Everything Yui hears stays on your Mac.",
  },
  {
    q: "What if I’m offline?",
    a: "Local models keep working. The license stays valid for 14 days between checks, then asks to reconnect once.",
  },
];
