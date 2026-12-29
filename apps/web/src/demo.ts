// The demo: a small invented record collection that plays without Spotify.
// It answers the same requests as Spotify, so the rest of the app does not know the difference.
// The music is made in the browser from a few chords. No recordings are used.

interface Song { name: string; bars: number }
interface Album { name: string; artist: string; art: string; key: number; bpm: number; mood: Mood; songs: Song[] }
type Mood = 'raga' | 'pulse' | 'slow' | 'bright';

const P = (d: string, fill: string, more = '') => `<path d="${d}" fill="${fill}" ${more}/>`;
const C = (x: number, y: number, r: number, fill: string, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');
const cover = (bg: string, art: string, title: string, artist: string, ink: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><rect width="600" height="600" fill="${bg}"/>${art}<g fill="${ink}" font-family="Helvetica Neue,Arial,sans-serif"><text x="36" y="66" font-size="34" font-weight="700" letter-spacing="-.6">${title}</text><text x="36" y="98" font-size="22">${artist}</text></g></svg>`)}`;

const songs = (names: string, bars = 26): Song[] => names.split('|').map((name, i) => ({ name, bars: bars + ((i * 7) % 5) * 3 }));

const ALBUMS: Album[] = [
  { name: 'Monsoon Radio', artist: 'The Verandah Trio', key: 50, bpm: 84, mood: 'raga', songs: songs('First Rain|Tin Roof|Chai at Four|Umbrella Man|Wet Platform|Clearing Sky'),
    art: cover('#0e4a4a', many(9, i => P(`M${-40 + i * 80} 640 L${120 + i * 80} 150`, 'none', `stroke="#e8a13a" stroke-width="${3 + i * 2.4}"`)) + C(430, 250, 92, '#e4572e'), 'Monsoon Radio', 'The Verandah Trio', '#f5e6cc') },
  { name: 'Amber Fort', artist: 'Gulmohar', key: 52, bpm: 72, mood: 'raga', songs: songs('Elephant Gate|Mirror Hall|Lamp by Lamp|Stepwell|Sand Wind', 30),
    art: cover('#d9694a', many(6, i => P(`M${90 + i * 30} 600 V${340 + i * 26} C${90 + i * 30} ${230 + i * 28} ${220 + i * 10} ${240 + i * 24} 300 ${150 + i * 36} C${380 - i * 10} ${240 + i * 24} ${510 - i * 30} ${230 + i * 28} ${510 - i * 30} ${340 + i * 26} V600Z`, ['#8f2f2b', '#e9b872', '#5c1a24', '#f2d9a8', '#30121f', '#f4a63b'][i])), 'Amber Fort', 'Gulmohar', '#fff1dc') },
  { name: 'Field Notes 01', artist: 'OPERATOR 16', key: 57, bpm: 112, mood: 'pulse', songs: songs('Power On|Step Sixteen|Knob Twist|Battery Low|Swing 58|Save Pattern'),
    art: cover('#d8d7d2', many(16, i => `<rect x="${36 + (i % 4) * 134}" y="${150 + Math.floor(i / 4) * 106}" width="122" height="94" rx="8" fill="${{ 2: '#ff5a1f', 7: '#1d1d1d', 9: '#1d1d1d', 12: '#ff5a1f' }[i] ?? '#f4f3ef'}"/>`), 'Field Notes 01', 'OPERATOR 16', '#1d1d1d') },
  { name: 'Orbit Insertion', artist: 'Mare Tranquil', key: 45, bpm: 66, mood: 'slow', songs: songs('Pad 39|Max Q|Second Stage|Far Side|Earthrise', 24),
    art: cover('#101218', C(300, 640, 330, '#e6e2d8') + C(210, 480, 34, '#c9c4b8') + C(360, 420, 20, '#c9c4b8') + C(410, 540, 46, '#c9c4b8') + C(456, 190, 40, '#3f78c9') + `<ellipse cx="300" cy="330" rx="250" ry="70" fill="none" stroke="#e4572e" stroke-width="4" transform="rotate(-18 300 330)"/>`, 'Orbit Insertion', 'Mare Tranquil', '#f2efe6') },
  { name: 'Neon District', artist: 'Kowloon Rain', key: 48, bpm: 100, mood: 'pulse', songs: songs('Rooftop 23|Wet Asphalt|Vending Machine|Last Train|Holo Garden|Static'),
    art: cover('#14091f', many(11, i => `<rect x="${20 + i * 52}" y="${430 - ((i * 97) % 250)}" width="44" height="500" fill="${['#ff2e88', '#19d3f3', '#5b2bd1', '#2b1540'][i % 4]}" opacity="${0.92 - (i % 3) * 0.2}"/>`), 'Neon District', 'Kowloon Rain', '#e7dcff') },
  { name: 'Slow Machinery', artist: 'Elsa Brandt Quartet', key: 53, bpm: 58, mood: 'slow', songs: songs('Escapement|Mainspring|Eleven Jewels|Winding Down', 22),
    art: cover('#efe9dc', many(9, i => C(300, 350, 214 - i * 24, i % 2 ? '#efe9dc' : '#24324a')) + `<path d="M300 350 L430 200" stroke="#d23b1e" stroke-width="12" stroke-linecap="round"/>`, 'Slow Machinery', 'Elsa Brandt Quartet', '#24324a') },
  { name: 'Marine Drive', artist: 'Bombay Yacht Club', key: 55, bpm: 104, mood: 'bright', songs: songs('Queen’s Necklace|Ambassador Taxi|Falooda|Sea Link|Art Deco|Nariman Point'),
    art: cover('#f0b63f', many(7, i => P(`M0 ${360 + i * 38} Q75 ${320 + i * 38} 150 ${360 + i * 38} T300 ${360 + i * 38} T450 ${360 + i * 38} T600 ${360 + i * 38} V640 H0Z`, ['#f7e3b0', '#ef7b45', '#d94e41', '#8c2f52', '#4b2a63', '#23305e', '#141f3d'][i])) + C(430, 210, 80, '#fff4d6'), 'Marine Drive', 'Bombay Yacht Club', '#23170a') },
  { name: 'Glasshouse', artist: 'Ines Morel', key: 50, bpm: 76, mood: 'bright', songs: songs('Fern|Condensation|Pane by Pane|Greenhouse Radio|North Light'),
    art: cover('#d7e4da', many(8, i => P(`M300 620 C${300 + (i - 3.5) * 40} 460 ${300 + (i - 3.5) * 110} 380 ${300 + (i - 3.5) * 74} ${190 + Math.abs(i - 3.5) * 34} C${300 + (i - 3.5) * 40} 330 ${300 + (i - 3.5) * 14} 460 300 620Z`, ['#1f5a43', '#2f7d5b', '#58a07b', '#174434'][i % 4])), 'Glasshouse', 'Ines Morel', '#173b2d') },
  { name: 'Night Mail', artist: 'Deccan Express', key: 47, bpm: 96, mood: 'pulse', songs: songs('Platform Three|Signal Yellow|Pantry Car|Tunnel Fourteen|Whistle|Junction|Arrival'),
    art: cover('#f2c230', `<rect x="36" y="150" width="528" height="300" rx="10" fill="none" stroke="#141414" stroke-width="12"/>` + many(5, i => `<rect x="${70 + i * 96}" y="190" width="70" height="110" rx="12" fill="#141414"/>`) + `<rect x="70" y="340" width="460" height="26" fill="#c3271b"/>` + C(150, 490, 46, '#141414') + C(450, 490, 46, '#141414'), 'Night Mail', 'Deccan Express', '#141414') },
  { name: 'Paper Lanterns', artist: 'Haru & Finch', key: 57, bpm: 70, mood: 'raga', songs: songs('Folding|River of Lights|Tea Steam|Paper Moon|Quiet Bridge'),
    art: cover('#b3261a', many(5, i => `<ellipse cx="${110 + i * 95}" cy="${300 + ((i * 67) % 130)}" rx="44" ry="56" fill="${i % 2 ? '#ffe9bf' : '#ffcf73'}"/><path d="M${110 + i * 95} 0V${246 + ((i * 67) % 130)}" stroke="#4a0d0a" stroke-width="3"/>`), 'Paper Lanterns', 'Haru &amp; Finch', '#ffe9bf') },
  { name: 'Test Pressing', artist: 'Room 23', key: 52, bpm: 120, mood: 'pulse', songs: songs('Side A|Locked Groove|1 kHz|Side B'),
    art: cover('#f6f5f1', C(300, 350, 190, '#111') + C(300, 350, 66, '#f6f5f1') + C(300, 350, 8, '#111'), 'Test Pressing', 'Room 23', '#111') },
  { name: 'Sunday Cricket', artist: 'Gully Eleven', key: 55, bpm: 108, mood: 'bright', songs: songs('Tennis Ball|One Tip One Hand|Terrace Six|Bad Light|Lost Ball', 20),
    art: cover('#3f8f5f', P('M0 430 H600 V600 H0Z', '#d8b27a') + `<rect x="250" y="210" width="16" height="250" fill="#f6efe0"/><rect x="292" y="210" width="16" height="250" fill="#f6efe0"/><rect x="334" y="210" width="16" height="250" fill="#f6efe0"/>` + C(450, 240, 34, '#c3271b'), 'Sunday Cricket', 'Gully Eleven', '#f6efe0') },
];
const PLAYLISTS = [
  { name: 'Late Train Home', mix: [8, 4, 3, 5], art: 8 }, { name: 'Balcony, 6 pm', mix: [0, 6, 7], art: 6 }, { name: 'Focus, no lyrics', mix: [2, 5, 10, 3], art: 5 }, { name: 'Diwali Dinner', mix: [1, 9, 0, 11], art: 9 },
];
const LIKED: [number, number][] = [[0, 0], [2, 1], [6, 2], [3, 4], [8, 1], [1, 2], [7, 0]];

const barMs = (a: Album) => (60000 / a.bpm) * 4;
interface Item { uri: string; album: Album; song: number }
const item = (a: number, s: number): Item => ({ uri: `demo:track:${a}-${s}`, album: ALBUMS[a], song: s });
const albumItems = (a: number) => ALBUMS[a].songs.map((_, s) => item(a, s));
const length = (i: Item) => Math.round(i.album.songs[i.song].bars * barMs(i.album));
const find = (uri: string) => { const [a, s] = uri.split(':')[2].split('-').map(Number); return item(a, s); };
const asTrack = (i: Item) => ({ id: i.uri, uri: i.uri, name: i.album.songs[i.song].name, duration_ms: length(i), artists: [{ name: i.album.artist }], album: { images: [{ url: i.album.art }] } });
const playlistItems = (n: number) => PLAYLISTS[n].mix.flatMap((a, k) => [item(a, k % ALBUMS[a].songs.length), item(a, (k + 2) % ALBUMS[a].songs.length)]);

// ---------- the band ----------

const SCALES: Record<Mood, number[]> = { raga: [0, 1, 4, 5, 7, 8, 11], pulse: [0, 2, 3, 5, 7, 8, 10], slow: [0, 2, 4, 5, 7, 9, 11], bright: [0, 2, 4, 6, 7, 9, 11] };
const CHORDS: Record<Mood, number[]> = { raga: [0, 0, 3, 0], pulse: [0, 5, 3, 6], slow: [0, 3, 1, 4], bright: [0, 4, 5, 3] };
/** 1 at 33 rpm. A faster platter plays faster and higher, as on a real one. */
let rate = 1, volume = 80;
const hz = (note: number) => 440 * rate * 2 ** ((note - 69) / 12);
/** The same number for the same place in the same song, so a song always sounds the same */
const dice = (...n: number[]) => { let x = 7; for (const v of n) x = Math.imul(x ^ (v + 0x9e37), 0x5bd1e995) >>> 0; return ((x ^ (x >>> 13)) >>> 0) / 2 ** 32; };

class Band {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private hiss!: AudioBuffer;
  private timer = 0;
  private next = 0;

  start(i: Item, from: number) {
    this.stop();
    try { this.ctx ??= new AudioContext(); } catch { return; }
    const ctx = this.ctx; void ctx.resume();
    if (!this.hiss) { this.hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = this.hiss.getChannelData(0); for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1; }
    this.out = ctx.createGain(); this.out.gain.setValueAtTime(0, ctx.currentTime); this.out.gain.linearRampToValueAtTime(this.loud(), ctx.currentTime + 0.4);
    const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 5200; const level = ctx.createDynamicsCompressor(); this.out.connect(warm).connect(level).connect(ctx.destination);
    const step = barMs(i.album) / 16000 / rate; const zero = ctx.currentTime + 0.12 - from / 1000 / rate; this.next = Math.ceil(from / 1000 / rate / step);
    const plan = () => { while (zero + this.next * step < ctx.currentTime + 0.5) { this.play(i, this.next, zero + this.next * step, step); this.next++; } };
    plan(); this.timer = window.setInterval(plan, 120);
  }

  private loud() { return 0.6 * (volume / 100) ** 1.6; }
  turnTo() { if (this.ctx && this.out) this.out.gain.setTargetAtTime(this.loud(), this.ctx.currentTime, 0.04); }

  stop() {
    clearInterval(this.timer);
    if (!this.ctx || !this.out) return;
    const o = this.out; o.gain.cancelScheduledValues(this.ctx.currentTime); o.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); setTimeout(() => o.disconnect(), 400);
  }

  private note(note: number, at: number, long: number, loud: number, type: OscillatorType, soft = 0.01, detune = 0) {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = hz(note); o.detune.value = detune;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(loud, at + soft); g.gain.exponentialRampToValueAtTime(0.0008, at + long); o.connect(g).connect(this.out); o.start(at); o.stop(at + long + 0.05);
  }
  private noise(at: number, long: number, loud: number, tone: number, type: BiquadFilterType = 'highpass') {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.hiss; f.type = type; f.frequency.value = tone;
    g.gain.setValueAtTime(loud, at); g.gain.exponentialRampToValueAtTime(0.0006, at + long); s.connect(f).connect(g).connect(this.out); s.start(at, Math.random() * 0.8, long + 0.05);
  }

  private play({ album, song }: Item, step: number, at: number, len: number) {
    const { mood, key } = album, bar = Math.floor(step / 16), s = step % 16, scale = SCALES[mood], seed = key * 100 + song * 17 + album.bpm;
    if (step >= album.songs[song].bars * 16) return;
    const degree = (d: number) => scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7); const root = CHORDS[mood][(bar + song) % 4]; const intro = bar < 2;
    if (s === 0) for (const d of [0, 2, 4]) { this.note(key + 12 + degree(root + d), at, len * 17, 0.055, 'triangle', len * 3, 4); this.note(key + 12 + degree(root + d), at, len * 17, 0.04, 'sine', len * 3, -5); }
    if (mood === 'raga' && s % 8 === 0) { this.note(key, at, len * 9, 0.10, 'sawtooth', 0.02); this.note(key + 7, at + len * 2, len * 7, 0.035, 'sawtooth', 0.02); }
    const beat = { raga: [0, 6, 10], pulse: [0, 4, 8, 12], slow: [0, 10], bright: [0, 7, 8] }[mood];
    if (!intro && beat.includes(s)) { const c = this.ctx!, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(mood === 'raga' ? 190 : 130, at); o.frequency.exponentialRampToValueAtTime(48, at + 0.11); g.gain.setValueAtTime(0.42, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.28); o.connect(g).connect(this.out); o.start(at); o.stop(at + 0.3); }
    if (!intro && mood !== 'raga' && s % 8 === 4) this.noise(at, 0.13, mood === 'slow' ? 0.05 : 0.13, 1700, 'bandpass');
    if (!intro && (s % 2 === 0 || dice(seed, step) > 0.8)) this.noise(at + (s % 4 === 2 ? len * 0.12 : 0), 0.035, s % 4 === 2 ? 0.05 : 0.025, 7000);
    if (s % 8 === 0 || (mood === 'pulse' && s % 4 === 2 && dice(seed, bar, s) > 0.4)) this.note(key - 12 + degree(root) + (s === 8 && dice(seed, bar) > 0.6 ? 12 : 0), at, len * 5, 0.22, 'triangle');
    const phrase = bar % 4 === 3 ? bar : bar % 2; const sing = dice(seed, phrase, s); const busy = { raga: 0.62, pulse: 0.55, slow: 0.80, bright: 0.58 }[mood];
    if (bar > 1 && s % 2 === 0 && sing > busy) { const d = root + Math.floor(dice(seed, phrase, s, 3) * 8); const n = key + 24 + degree(d); this.note(n, at, len * (mood === 'slow' ? 9 : 5), 0.10, mood === 'pulse' ? 'square' : 'triangle', 0.006); this.note(n + 12, at, len * 3, 0.03, 'sine', 0.004); }
  }
}

// ---------- the player ----------

const band = new Band();
let queue: Item[] = [], place = 0, playing = false, at = 0, since = 0;
const position = () => at + (playing ? (Date.now() - since) * rate : 0);
const now = () => queue[place];
function run(go: boolean, from = position()) { at = from; since = Date.now(); playing = go && !!now(); if (playing) band.start(now(), at); else band.stop(); }
function step(by: number) { place = (place + by + queue.length) % queue.length; run(playing, 0); }
const mixed = <T,>(a: T[]) => a.map(v => [Math.random(), v] as const).sort((x, y) => x[0] - y[0]).map(v => v[1]);
let shuffle = false;

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const done = () => new Response(null, { status: 204 });

const DEVICE = () => ({ id: 'demo', name: 'This browser', type: 'Computer', is_active: true, is_restricted: false, supports_volume: true, volume_percent: volume });

export const demo = {
  on: false,

  get rate() { return rate; },
  setSpeed(rpm: number) { const from = position(); rate = rpm === 33 ? 1 : rpm / 33.33; run(playing, from); },

  begin() { demo.on = true; queue = albumItems(0); place = 0; run(true, 0); },
  end() { run(false); demo.on = false; queue = []; at = 0; rate = 1; shuffle = false; },

  async answer(path: string, init: RequestInit): Promise<Response> {
    const [route, query] = path.split('?'); const q = new URLSearchParams(query); const parts = route.split('/').slice(1);
    if (now() && position() >= length(now())) step(1);
    if (route === '/me/player') return now() ? json({ is_playing: playing, progress_ms: position(), shuffle_state: shuffle, item: asTrack(now()), device: DEVICE() }) : done();
    if (route === '/me/player/devices') return json({ devices: [DEVICE()] });
    if (route === '/me/albums') return json({ items: ALBUMS.map((a, i) => ({ album: { id: String(i), uri: `demo:album:${i}`, name: a.name, artists: [{ name: a.artist }], images: [{ url: a.art }], total_tracks: a.songs.length, tracks: { items: albumItems(i).map(asTrack) } } })) });
    if (route === '/me/playlists') return json({ items: PLAYLISTS.map((p, i) => ({ id: String(i), uri: `demo:playlist:${i}`, name: p.name, owner: { display_name: 'Demo' }, images: [{ url: ALBUMS[p.art].art }], items: { total: playlistItems(i).length } })) });
    if (route === '/me/tracks') return json({ items: LIKED.map(([a, s]) => ({ track: asTrack(item(a, s)) })) });
    if (parts[0] === 'albums') return json({ items: albumItems(Number(parts[1])).map(asTrack) });
    if (parts[0] === 'playlists') return json({ items: playlistItems(Number(parts[1])).map(i => ({ item: asTrack(i) })) });
    switch (parts[2]) {
      case 'pause': run(false); break;
      case 'seek': run(playing, Number(q.get('position_ms'))); break;
      case 'next': step(1); break;
      case 'previous': if (position() > 3000) run(playing, 0); else step(-1); break;
      case 'volume': volume = Number(q.get('volume_percent')); band.turnTo(); break;
      case 'shuffle': shuffle = q.get('state') === 'true'; break;
      case 'play': {
        const body = init.body ? JSON.parse(String(init.body)) : null;
        if (!body) { run(true); break; }
        const [, kind, id] = (body.context_uri ?? '').split(':');
        const all: Item[] = body.uris ? body.uris.map(find) : kind === 'album' ? albumItems(Number(id)) : playlistItems(Number(id));
        const first = body.offset?.uri;
        queue = shuffle && !first ? mixed(all) : all; place = Math.max(0, queue.findIndex(i => i.uri === first)); run(true, 0);
      }
    }
    return done();
  },
};
