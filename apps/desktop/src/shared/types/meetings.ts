/**
 * A thread (meeting) as the renderer sees it: the slug is the id every
 * meetings/session IPC call takes, never a path. `revision` stays in main.
 */
export interface MeetingDto {
  slug: string;
  name: string;
  /** Epoch ms. */
  createdAt: number;
}
