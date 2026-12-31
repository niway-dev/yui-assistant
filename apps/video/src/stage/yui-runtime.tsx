import { useEffect, useLayoutEffect, useMemo, type ReactNode } from "react";
import { CaptureVisibilityProvider } from "@renderer/app/capture-visibility-context";
import { ClickThroughProvider } from "@renderer/app/click-through-context";
import { I18nRoot } from "@renderer/app/i18n-root";
import { PlatformProvider } from "@renderer/app/platform-context";
import { hydrateSettings } from "@renderer/app/settings-store";
import { ShortcutsProvider } from "@renderer/app/shortcuts-context";
import { ThemeEffect } from "@renderer/app/theme";
import {
  captureEngine,
  type CaptureEngineSnapshot,
} from "@renderer/features/capture/capture-engine";
import { SessionProvider, useSession } from "@renderer/features/session/session-context";
import { installFakeApi } from "@renderer/test/fake-api";
import {
  SHORTCUT_DEFINITIONS,
  type CaptureChannel,
  type LiveCaption,
  type ShortcutAction,
} from "@shared/types";
import { STOPPED_HEALTH } from "@invisible-assistant/overlay-core/transcription-health";
import { CALL } from "../call";

/** What Yui is doing about a question at a frame; the rail's status follows it. */
export type AskPhase = "idle" | "answering" | "ready";

/**
 * The desktop renderer talks to the rest of the app only through `window.api`,
 * so its own test double is all the videos need to run its components. Nothing
 * here records, transcribes or calls a model: every word on screen is `CALL`.
 */
const api = installFakeApi({
  platform: "mac",
  currentSession: {
    sessionId: CALL.sessionId,
    profileSlug: CALL.profile.slug,
    startedAt: CALL.startedAt,
  },
  profiles: [
    {
      name: CALL.profile.name,
      checklistText: CALL.checklist.join("\n"),
    },
  ],
  settings: { liveCaptions: true },
  transcriptionState: {
    status: "ready",
    health: { ...STOPPED_HEALTH, state: "live", channels: { mic: "live", system: "live" } },
  },
});
hydrateSettings(api.settings);

const SHORTCUT_STATUS = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, true]),
) as Record<ShortcutAction, boolean>;

/**
 * The capture engine is a module-level object that opens the microphone. The
 * videos keep the object and replace what it reports, so the rail's meters move
 * with the script.
 */
let snapshot: CaptureEngineSnapshot = {
  ...captureEngine.getSnapshot(),
  captureState: { mic: "active", system: "active" },
  isRunning: true,
};
const listeners = new Set<() => void>();
captureEngine.getSnapshot = () => snapshot;
captureEngine.subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function setLevels(micLevel: number, systemLevel: number): void {
  snapshot = { ...snapshot, micLevel, systemLevel };
  for (const listener of listeners) listener();
}

let askRun = 0;

/** Tells the rail about the question the way main does: a new run, and how far it got. */
function announceAsk(phase: AskPhase): void {
  askRun += 1;
  const askId = `video-${askRun}`;
  if (phase === "answering") api.emitAskChunk(askId, { type: "text-delta", text: "" });
  if (phase === "ready")
    api.emitAskChunk(askId, { type: "done", text: "", finishReason: "stop", model: "" });
}

export interface YuiRuntimeProps {
  /** "Visible in screen share": what the real switch in Settings decides. */
  visible: boolean;
  ask: AskPhase;
  micLevel: number;
  systemLevel: number;
  captions: Partial<Record<CaptureChannel, LiveCaption>>;
  /** What is typed in the panel's composer. */
  typed: string;
  children: ReactNode;
}

/** The desktop app's own provider tree (`main.tsx`), driven by the frame instead of by main. */
export function YuiRuntime(props: YuiRuntimeProps) {
  const { visible, ask, micLevel, systemLevel, captions, typed } = props;
  // These providers read their first value once, so a new state is a new tree.
  // That also makes a frame independent of the frames rendered before it.
  const phase = `${visible}-${ask}`;
  return (
    <PlatformProvider initialPlatform="mac">
      <ThemeEffect />
      <I18nRoot>
        <CaptureVisibilityProvider key={phase} initialStatus={{ visible, canHide: true }}>
          <ClickThroughProvider initialClickThrough={false}>
            <ShortcutsProvider
              initialShortcuts={api.settings.shortcuts}
              initialStatus={SHORTCUT_STATUS}
            >
              <SessionProvider>
                <Signals
                  ask={ask}
                  micLevel={micLevel}
                  systemLevel={systemLevel}
                  captions={captions}
                  typed={typed}
                >
                  {props.children}
                </Signals>
              </SessionProvider>
            </ShortcutsProvider>
          </ClickThroughProvider>
        </CaptureVisibilityProvider>
      </I18nRoot>
    </PlatformProvider>
  );
}

/**
 * The composer keeps its text to itself, so the script types into it the way a
 * person does: through the input, with the event React listens for.
 */
function typeInComposers(text: string): void {
  const inputs = [
    ...document.querySelectorAll<HTMLInputElement>('[data-testid="panel-footer"] input'),
  ].filter((input) => input.type === "text");
  for (const input of inputs) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/** Sends the frame's signals after the components below have subscribed. */
function Signals({
  ask,
  micLevel,
  systemLevel,
  captions,
  typed,
  children,
}: Omit<YuiRuntimeProps, "visible">) {
  useLayoutEffect(() => setLevels(micLevel, systemLevel), [micLevel, systemLevel]);
  // The session arrives a moment after the tree mounts, and the rail forgets its
  // status when it does, so the question is announced once the session is there.
  const { currentSession } = useSession();
  const sessionId = currentSession?.sessionId;
  useEffect(() => {
    if (sessionId) announceAsk(ask);
  }, [ask, sessionId]);
  useEffect(() => typeInComposers(typed), [typed]);
  const captionKey = JSON.stringify(captions);
  const current = useMemo(() => captions, [captionKey]);
  useEffect(() => {
    for (const channel of ["mic", "system"] as const) {
      api.emitLiveCaption({
        sessionId: CALL.sessionId,
        channel,
        caption: current[channel] ?? null,
      });
    }
  }, [current]);
  return children;
}
