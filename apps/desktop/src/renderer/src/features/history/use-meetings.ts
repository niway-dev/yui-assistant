import { useCallback, useEffect, useState } from "react";
import type { MeetingDto } from "@shared/types";

export interface UseMeetingsResult {
  meetings: MeetingDto[];
  /** `false` until the first list has arrived. */
  loaded: boolean;
  refresh: () => Promise<void>;
}

/** The threads (code name: meetings), re-read whenever main says one changed. */
export function useMeetings(): UseMeetingsResult {
  const [meetings, setMeetings] = useState<MeetingDto[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setMeetings(await window.api.meetings.list());
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => window.api.meetings.onChanged(() => void refresh()), [refresh]);

  return { meetings, loaded, refresh };
}
