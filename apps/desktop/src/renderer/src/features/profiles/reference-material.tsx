import type { ProfileNoteDto } from "@shared/types";

export interface ReferenceMaterialProps {
  slug: string;
  notes: ProfileNoteDto[];
  onNotesChange: (notes: ProfileNoteDto[]) => void;
  disabled?: boolean;
}

/** "Reference material": the profile's `context/*.md` notes as a file list. Skeleton: owner D fills it in. */
export function ReferenceMaterial(_props: ReferenceMaterialProps) {
  return null;
}
