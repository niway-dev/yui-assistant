import { useCallback, useEffect, useState } from "react";
import type { MeetingThread, ProfileDefaultThreads } from "@shared/types";

export interface UseMeetingThreadsResult {
  threads: MeetingThread[];
  /** Profile slug → the thread it preselects. */
  profileDefaults: ProfileDefaultThreads;
  loading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Every meeting thread and the profile shortcuts, re-read whenever main
 * announces a change (`meeting-threads:changed`) — so History, Home and
 * Profiles never disagree, whoever made the change.
 */
export function useMeetingThreads(): UseMeetingThreadsResult {
  const [threads, setThreads] = useState<MeetingThread[]>([]);
  const [profileDefaults, setProfileDefaults] = useState<ProfileDefaultThreads>({});
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [listed, defaults] = await Promise.all([
        window.api.meetingThreads.list(),
        window.api.meetingThreads.getProfileDefaults(),
      ]);
      setThreads(listed);
      setProfileDefaults(defaults);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => window.api.meetingThreads.onChanged(() => void refresh()), [refresh]);

  return { threads, profileDefaults, loading, refresh };
}
