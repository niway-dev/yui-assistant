/**
 * `YYYY-MM-DD HH.MM` in local time, the stamp a new script's title is
 * prefilled with. A dot, not a colon, between hours and minutes: the title
 * becomes the filename, and `:` is not valid in one.
 */
export function formatScriptStamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}.${pad(date.getMinutes())}`;
}

/** Bytes as the profile editor shows a note's size: "812 B", "4.2 KB", "36 KB". */
export function formatScriptSize(content: string): string {
  const bytes = new TextEncoder().encode(content).length;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb < 10 ? Math.round(kb * 10) / 10 : Math.round(kb)} KB`;
}
