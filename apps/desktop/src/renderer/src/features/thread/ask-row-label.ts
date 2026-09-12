import type { AskActionKind } from "@invisible-assistant/overlay-core/session-context";

/**
 * The i18n key for a no-text ask row's question line (`row.question === null`
 * — the `askAboutTheCall` shortcut, `AskEvent.question`). Older events carry
 * no `action` at all and keep reading as "Assist me" (`panel.aboutTheCall`);
 * an `action` of `"analyze-screen"` reads as "Analyze screen" instead, so the
 * label names what actually produced the answer rather than always claiming
 * it was about the call. Shared by `AskBubble` and `AnswersTab` so the two
 * views never drift on this mapping.
 */
export function askRowLabelKey(
  action: AskActionKind | undefined,
): "panel.aboutTheCall" | "panel.analyzeScreenRow" {
  return action === "analyze-screen" ? "panel.analyzeScreenRow" : "panel.aboutTheCall";
}
