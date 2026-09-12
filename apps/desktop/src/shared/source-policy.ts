import type { AskAction, AskMode, AskRequest } from "./types/ask";

/** What a request may read, decided in main from the action alone; no prompt text can widen it (spec §4.2). */
export interface SourcePolicy {
  profileInstructions: boolean;
  profileMaterial: boolean;
  transcript: "none" | "bounded";
  image: "forbidden" | "required" | "optional";
  waitForCutoff: boolean;
}

export function resolveSourcePolicy(action: AskAction, mode: AskMode): SourcePolicy {
  switch (action) {
    case "ask":
      return mode === "general"
        ? {
            profileInstructions: false,
            profileMaterial: false,
            transcript: "none",
            image: "optional",
            waitForCutoff: false,
          }
        : {
            profileInstructions: true,
            profileMaterial: true,
            transcript: "bounded",
            image: "optional",
            waitForCutoff: true,
          };
    case "assist-me":
      return {
        profileInstructions: true,
        profileMaterial: true,
        transcript: "bounded",
        image: "forbidden",
        waitForCutoff: true,
      };
    case "analyze-screen":
      return {
        profileInstructions: true,
        profileMaterial: false,
        transcript: "none",
        image: "required",
        waitForCutoff: false,
      };
    case "explain":
      return {
        profileInstructions: false,
        profileMaterial: false,
        transcript: "none",
        image: "forbidden",
        waitForCutoff: false,
      };
  }
}

export function effectiveAction(request: Pick<AskRequest, "action" | "question">): AskAction {
  if (request.action) return request.action;
  return request.question === null ? "assist-me" : "ask";
}
