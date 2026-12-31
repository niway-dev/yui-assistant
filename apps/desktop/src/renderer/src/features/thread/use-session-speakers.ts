import { useCallback, useEffect, useState } from "react";
import type {
  SessionSpeakers,
  SessionSpeakersPatchBody,
  SpeakerSuggestionsRequest,
  VoiceId,
} from "@shared/types";

export interface SessionSpeakersQuery {
  /** Same Profile as the call, used for rename suggestion pills. */
  profileSlug?: string | null;
  /** Same Thread as the call, ranked ahead of Profile names when present. */
  meetingSlug?: string | null;
}

export interface SessionSpeakersState {
  /** `null` while the sidecar has not loaded yet (or with no session). */
  speakers: SessionSpeakers | null;
  /** Recent speaker names from the same Thread and Profile. */
  suggestions: readonly string[];
  /** Rename one voice, or clear its name with `null`. */
  rename(voiceId: VoiceId, name: string | null): Promise<void>;
  /** Apply any validated sidecar patch (rename, override, merge, unmerge). */
  patch(body: SessionSpeakersPatchBody): Promise<void>;
}

interface LoadedSpeakers {
  sessionId: string;
  value: SessionSpeakers;
}

interface LoadedSuggestions {
  key: string;
  names: readonly string[];
}

/** Stable empty list so callers (and memoized bubbles) do not see a fresh array every render. */
const NO_SUGGESTIONS: readonly string[] = [];

function suggestionKey(
  sessionId: string,
  profileSlug: string | null,
  meetingSlug: string | null,
): string {
  return `${sessionId}\u0000${profileSlug ?? ""}\u0000${meetingSlug ?? ""}`;
}

/**
 * One call's speaker sidecar (`speakers.json`, ADR-0096) as this window sees
 * it. Reads it once on mount, follows `session:speakers-changed` so a rename
 * or Stage B refinement made anywhere repaints every window, and re-reads
 * suggestions alongside the sidecar. `rename` and `patch` return promises so a
 * caller can await them; the broadcast still drives the authoritative state.
 */
export function useSessionSpeakers(
  sessionId: string | null,
  query?: SessionSpeakersQuery | null,
): SessionSpeakersState {
  const profileSlug = query?.profileSlug?.trim() || null;
  const meetingSlug = query?.meetingSlug?.trim() || null;
  const [speakers, setSpeakers] = useState<LoadedSpeakers | null>(null);
  const [suggestions, setSuggestions] = useState<LoadedSuggestions | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    const key = suggestionKey(sessionId, profileSlug, meetingSlug);
    const loadSpeakers = (): void => {
      void window.api.sessionSpeakers
        .get(sessionId)
        .then((value) => {
          if (!cancelled) setSpeakers({ sessionId, value });
        })
        .catch(() => {
          // A failed read leaves the previous state; labels stay plain channel names.
        });
    };
    const loadSuggestions = (): void => {
      if (!profileSlug) return;
      const request: SpeakerSuggestionsRequest = { profileSlug, meetingSlug };
      void window.api.sessionSpeakers
        .suggestions(request)
        .then((names) => {
          if (!cancelled) setSuggestions({ key, names });
        })
        .catch(() => {
          // Suggestions are an optional convenience.
        });
    };
    loadSpeakers();
    loadSuggestions();
    const unsubscribe = window.api.sessionSpeakers.onChanged((changedSessionId) => {
      if (changedSessionId !== sessionId) return;
      loadSpeakers();
      loadSuggestions();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessionId, profileSlug, meetingSlug]);

  const applyPatch = useCallback(
    async (body: SessionSpeakersPatchBody): Promise<void> => {
      if (!sessionId) return;
      const next = await window.api.sessionSpeakers.patch({ ...body, sessionId });
      setSpeakers((current) =>
        current && current.sessionId !== sessionId ? current : { sessionId, value: next },
      );
    },
    [sessionId],
  );

  const patch = useCallback(
    (body: SessionSpeakersPatchBody): Promise<void> => applyPatch(body),
    [applyPatch],
  );
  const rename = useCallback(
    (voiceId: VoiceId, name: string | null): Promise<void> =>
      applyPatch({ op: "rename", voiceId, name }),
    [applyPatch],
  );

  const key = sessionId ? suggestionKey(sessionId, profileSlug, meetingSlug) : null;
  return {
    speakers: sessionId && speakers?.sessionId === sessionId ? speakers.value : null,
    suggestions: key && suggestions?.key === key ? suggestions.names : NO_SUGGESTIONS,
    rename,
    patch,
  };
}
