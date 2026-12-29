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

/** The colour that covers most of a picture. An average would mix red and white into a pink that is nowhere on it. */
export function mainColor(pixels: ArrayLike<number>) {
  const groups = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]], key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5), c = groups.get(key) ?? [0, 0, 0, 0];
    groups.set(key, [c[0] + r, c[1] + g, c[2] + b, c[3] + 1]);
  }
  const [r, g, b, n] = [...groups.values()].sort((a, c) => c[3] - a[3])[0];
  return `rgb(${[r, g, b].map(v => Math.round(v / n)).join(' ')})`;
}

/** Every song starts somewhere between new and well used. The same song always starts the same. */
export function firstWear(trackId: string) {
  let hash = 0;
  for (let i = 0; i < trackId.length; i++) hash = trackId.charCodeAt(i) + ((hash << 5) - hash);
  const n = (Math.abs(hash) % 100) / 100;
  return n < 0.5 ? n * 0.4 : n < 0.8 ? 0.4 + (n - 0.5) : 0.7 + (n - 0.8) * 1.5;
}
