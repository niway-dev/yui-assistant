import { useCallback, useEffect, useState } from "react";
import {
  QUICK_CALL_SLUG,
  type CreateProfileInput,
  type ProfileOperationResult,
  type ProfileSummaryDto,
} from "@shared/types";

export interface UseProfilesResult {
  profiles: ProfileSummaryDto[];
  loading: boolean;
  refresh: () => Promise<void>;
  createProfile: (input: CreateProfileInput) => Promise<ProfileOperationResult<{ slug: string }>>;
}

/** The profile list — `docs/execution-plan.md` Phase 6's editor screen. */
export function useProfiles(): UseProfilesResult {
  const [profiles, setProfiles] = useState<ProfileSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const all = await window.api.profiles.list();
      // The reserved quick-call profile is plumbing, not something to pick, edit or count.
      setProfiles(all.filter((profile) => profile.slug !== QUICK_CALL_SLUG));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createProfile = useCallback(
    async (input: CreateProfileInput): Promise<ProfileOperationResult<{ slug: string }>> => {
      const result = await window.api.profiles.create(input);
      if (result.ok) await refresh();
      return result.ok ? { ok: true, value: { slug: result.value.slug } } : result;
    },
    [refresh],
  );

  return { profiles, loading, refresh, createProfile };
}
