import type { ProfileOperationResult, ProfileSummaryDto } from "@shared/types";

export interface ProfileUsage {
  calls: number;
  lastAt: number | null;
}

export interface ProfilesSidebarProps {
  /** The quick-call profile is already filtered out by `useProfiles`. */
  profiles: ProfileSummaryDto[];
  loading: boolean;
  selectedSlug: string | null;
  onSelect: (slug: string) => void;
  onCreate: (name: string) => Promise<ProfileOperationResult<{ slug: string }>>;
  /** Open with the inline name field showing and focused. */
  startCreating?: boolean;
  usage: ReadonlyMap<string, ProfileUsage>;
}

/** The Profiles v2 left column: title, "+ New", hint, search, one row per profile. Skeleton: owner B fills it in. */
export function ProfilesSidebar(_props: ProfilesSidebarProps) {
  return null;
}
