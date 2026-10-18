/**
 * One automatic Parakeet download attempt per app session. It outlives the
 * wizard on purpose: a download that was cancelled or failed must not start
 * again the next time the wizard opens ("Run setup again"); the person retries
 * it from Get ready. Kept import-free so test setup can reset it.
 */
export const autoDownloadSession = { attempted: false };

/** Test seam: each test starts a fresh app session. */
export function resetParakeetAutoDownload(): void {
  autoDownloadSession.attempted = false;
}
