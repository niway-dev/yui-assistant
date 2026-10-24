export interface ProfileAnswersCardProps {
  model: string | undefined;
  confidential: boolean;
  disabled?: boolean;
  onModelChange: (model: string | undefined) => void;
  onConfidentialChange: (confidential: boolean) => void;
  onFlush?: () => void;
}

/** "Answers for this profile" + "Keep on this Mac": the profile's model override and confidential flag. Skeleton: owner F fills it in. */
export function ProfileAnswersCard(_props: ProfileAnswersCardProps) {
  return null;
}
