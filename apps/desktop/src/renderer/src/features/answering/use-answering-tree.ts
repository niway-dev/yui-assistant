import { useMemo } from "react";
import { answeringTreeFor, type AnsweringTree } from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";

/** The answering tree for the stored answer preferences: what each surface draws and may offer. */
export function useAnsweringTree(): AnsweringTree {
  const { settings } = useSettings();
  return useMemo(() => answeringTreeFor(settings.answers), [settings.answers]);
}
