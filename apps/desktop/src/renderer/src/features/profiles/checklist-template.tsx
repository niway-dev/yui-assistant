export interface ChecklistTemplateProps {
  /** One "- item" line per entry, the same shape `checklist.md` is written in. */
  text: string;
  disabled?: boolean;
  onChange: (text: string) => void;
  /** Called on blur of any item, so the autosave region can flush. */
  onFlush?: () => void;
}

/** "Checklist template": the profile checklist as an editable, reorderable item list. Skeleton: owner E fills it in. */
export function ChecklistTemplate(_props: ChecklistTemplateProps) {
  return null;
}
