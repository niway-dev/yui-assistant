import type { SessionEvent } from "@shared/types";

/**
 * The invented call for the videos that show the app's own rail and panel. The people, the company
 * and the dates are made up, and the answer follows from what was said: a
 * launch on March 12 less two weeks is February 26.
 */
const STARTED_AT = new Date(2027, 0, 14, 10, 0, 0).getTime();
const at = (minutes: number, seconds: number): number =>
  STARTED_AT + (minutes * 60 + seconds) * 1000;

export const CALL = {
  sessionId: "video-call",
  startedAt: STARTED_AT,
  profile: { slug: "launch-planning", name: "Launch planning" },
  checklist: ["Agree on the launch date", "Name an owner for the review", "Book the next check-in"],
  checklistDone: 1,
  /** Where the timer stands when a video opens. */
  openedAtSeconds: 18 * 60 + 42,
} as const;

/** What had been said before the video opens. */
export const EARLIER: readonly SessionEvent[] = [
  {
    kind: "speech",
    speaker: "them",
    t: at(17, 52),
    text: "Marketing wants the launch on March 12.",
  },
  { kind: "speech", speaker: "me", t: at(18, 1), text: "That works for us. What about security?" },
];

/** Heard on camera: a live caption first, then this turn. */
export const HEARD = {
  startedAt: at(18, 46),
  text: "They need two full weeks before the launch. Priya's team owns the review.",
};

export const QUESTION = {
  t: at(18, 54),
  askId: "video-question",
  text: "When does the security review have to start?",
  answer:
    "**By February 26.** The launch is March 12 and security needs two full weeks before it. Priya's team owns the review.",
};
