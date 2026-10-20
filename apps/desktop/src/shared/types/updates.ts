/**
 * Auto-update state surfaced to the renderer (ADR-0061). `ready` means a build
 * is downloaded and installable.
 *
 * `checkedAt` (epoch ms) rides only on the variants that follow a completed
 * check. `checking`, `downloading` and `ready` carry no timestamp, so the UI
 * can never render a stale "last checked" line for them.
 */
export type UpdateStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "up-to-date"; checkedAt: number }
  | { state: "available"; version: string; checkedAt: number }
  | { state: "downloading"; version: string; percent: number }
  | { state: "ready"; version: string }
  | { state: "error"; message: string; checkedAt: number };
