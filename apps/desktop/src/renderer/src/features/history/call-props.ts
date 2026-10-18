/** What every call card needs from the page: how to open one and the digest actions. */
export interface CallProps {
  /** Opens the call's own page in the right pane. */
  onOpen: (sessionId: string) => void;
  busy: (sessionId: string) => boolean;
  onGenerateDigest: (sessionId: string) => void;
  /** Queues these calls for a fresh summary, one after another (`session.resummarize`). */
  onResummarize: (sessionIds: string[]) => void;
  /** A bulk summarize in progress: which one is running now, of how many. `null` when idle. */
  bulkProgress: { current: number; total: number } | null;
}
