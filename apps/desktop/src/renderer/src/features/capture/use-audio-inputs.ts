import { useEffect, useState } from "react";
import { listAudioInputs, onAudioDeviceChange, type AudioInput } from "./mic-capture";

/** The audio inputs the OS lists, kept current as devices come and go. */
export function useAudioInputs(): AudioInput[] {
  const [inputs, setInputs] = useState<AudioInput[]>([]);
  useEffect(() => {
    let cancelled = false;
    const refresh = (): void => {
      void listAudioInputs()
        .then((list) => {
          if (!cancelled) setInputs(list);
        })
        .catch(() => {});
    };
    refresh();
    const unsubscribe = onAudioDeviceChange(refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
  return inputs;
}
