/** 215000 becomes 3:35 */
export function time(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(s % 60).padStart(2, '0');
}

/** Width of a spine in pixels. Long records are thicker. */
export function spineWidth(record: { durationMs: number; tracks: number }) {
  const size = record.durationMs ? record.durationMs / 60000 : record.tracks * 1.5;      // playlists come without a duration
  if (!size) return 30;
  return size < 20 ? 24 : size <= 45 ? 30 : 38;
}

/** The same text always gives the same choice */
export function pick<T>(list: readonly T[], text: string): T {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = text.charCodeAt(i) + ((hash << 5) - hash);
  return list[Math.abs(hash) % list.length];
}
