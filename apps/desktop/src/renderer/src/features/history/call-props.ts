/** What every call card needs from the page: which one is open and the digest actions. */
export interface CallProps {
  openCallId: string | null;
  onToggle: (sessionId: string) => void;
  busy: (sessionId: string) => boolean;
  onGenerateDigest: (sessionId: string) => void;
}
