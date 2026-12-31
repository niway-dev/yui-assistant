/**
 * Waits until the IPC reply that started this run has gone out. A refusal is
 * decided without any I/O, so without this wait its event reaches the renderer
 * before the run id does: the renderer drops it and stays busy forever.
 */
export function afterStartReply(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
