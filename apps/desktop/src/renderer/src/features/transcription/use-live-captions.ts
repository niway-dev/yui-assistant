import { useEffect, useMemo, useState } from "react";
import { useSettingsStore } from "@renderer/app/settings-store";
import { CAPTURE_CHANNELS, type CaptureChannel, type LiveCaption } from "@shared/types";

export interface ChannelCaption extends LiveCaption {
  channel: CaptureChannel;
}

type Entries = Partial<Record<CaptureChannel, { sessionId: string; caption: LiveCaption | null }>>;

/**
 * The provisional captions on screen for one session, oldest first: what main
 * last said each channel's open sentence reads so far. Main decides when one
 * appears and goes (`transcription:live-caption`); this only keeps the latest
 * per channel, ignores other sessions, and shows none while the setting is off.
 *
 * Nothing seeds it: a tab mounted mid-sentence shows the line from the next
 * preview on.
 */
export function useLiveCaptions(sessionId: string | null): readonly ChannelCaption[] {
  const enabled = useSettingsStore((state) => state.settings?.liveCaptions ?? false);
  const [entries, setEntries] = useState<Entries>({});

  useEffect(
    () =>
      window.api.transcription.onLiveCaption((update) => {
        setEntries((current) => ({
          ...current,
          [update.channel]: { sessionId: update.sessionId, caption: update.caption },
        }));
      }),
    [],
  );

  return useMemo(
    () =>
      CAPTURE_CHANNELS.flatMap((channel) => {
        const entry = entries[channel];
        if (!enabled || !entry?.caption || entry.sessionId !== sessionId) return [];
        return [{ channel, ...entry.caption }];
      }).sort((a, b) => a.startedAt - b.startedAt),
    [enabled, entries, sessionId],
  );
}
