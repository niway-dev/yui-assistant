import { useEffect, useState } from "react";

/** Milliseconds left until `expiresAt` (epoch ms), re-read every second; never below 0. */
export function useCountdown(expiresAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const handle = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(handle);
  }, [expiresAt]);
  return Math.max(0, expiresAt - now);
}

/** `2:05`. Rounds up, so the clock never reads 0:00 while a second is still left. */
export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
