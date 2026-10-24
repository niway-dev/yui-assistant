import type { MessageKey } from "@invisible-assistant/i18n";
import type { ContinueRefusal } from "@shared/types";

/** What each `session:continue` refusal says, inline where Continue was pressed (ADR-0083). */
export const CONTINUE_REFUSAL_KEY = {
  open: "session.continueRefused.open",
  "window-passed": "session.continueRefused.windowPassed",
  "max-parts": "session.continueRefused.maxParts",
  "max-audio": "session.continueRefused.maxAudio",
  "another-active": "session.continueRefused.anotherActive",
  "not-found": "session.continueRefused.notFound",
} as const satisfies Record<ContinueRefusal, MessageKey>;
