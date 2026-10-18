/** What every call card needs from the page: which one is open and the digest actions. */
export interface CallProps {
  openCallId: string | null;
  onToggle: (sessionId: string) => void;
  busy: (sessionId: string) => boolean;
  onGenerateDigest: (sessionId: string) => void;
  /** Queues these calls for a fresh summary, one after another (`session.resummarize`). */
  onResummarize: (sessionIds: string[]) => void;
  /** A bulk summarize in progress: which one is running now, of how many. `null` when idle. */
  bulkProgress: { current: number; total: number } | null;
}
