import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { handleCallback, getValidAccessToken, login } from './auth';
import { getLikedSongs, getPlaylists, getSavedAlbums, getTracks, useNowPlaying, useTrackWear, useTransportControls, type CrateRecord, type Problem, type Track } from './api';
import { demo } from './demo';
import { pick, time } from './format';
import { Shelf, Sleeve } from './Library';
import { DECKS, PRESSINGS, type Speed } from './options';
import { Icon, IconButton } from './parts';
import { Settings, type Look } from './Settings';
import { NoPlayer, Sound } from './Sound';
import { sounds } from './sounds';
import { speaker, useSpeaker } from './speaker';
import { Stage } from './Stage';
import type { Control, Player } from './player/player';

const FIRST_LOOK: Look = { deck: 'retro', pressing: null, wear: null, light: false, shuffleDeck: false, sounds: true };

function savedLook(): Look {
  try {
    const look = { ...FIRST_LOOK, ...JSON.parse(localStorage.getItem('look') ?? '{}') };
    if (!DECKS.some(d => d.id === look.deck)) look.deck = FIRST_LOOK.deck;
    if (!PRESSINGS.includes(look.pressing)) look.pressing = null;
    return look;
  } catch { return FIRST_LOOK; }
}

/** The needle in the groove */
const thump = new Audio('/thump.wav');
thump.volume = 0.03;
const PHONE = 'ontouchstart' in window;

const noop = () => {};

/** Position and length of the song. Counts on its own, so the rest of the page is not redrawn. */
function Progress({ position, duration, needle, onSeek }: { position: () => number; duration: number; needle: number | null; onSeek: (ms: number) => void }) {
  const [now, setNow] = useState(position);
  const [held, setHeld] = useState<number | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(position()), 250); return () => clearInterval(t); }, [position]);
  const shown = held ?? (needle !== null ? needle * duration : Math.min(now, duration));
  const drop = () => { if (held !== null) { onSeek(held); setNow(held); setHeld(null); } };
  return (
    <div className="progress">
      <input type="range" min={0} max={Math.max(1, duration)} step={1000} value={shown} disabled={!duration} aria-label="Position in the song" aria-valuetext={`${time(shown)} of ${time(duration)}`}
        style={{ '--done': `${duration ? (shown / duration) * 100 : 0}%` } as React.CSSProperties}
        onChange={e => setHeld(Number(e.target.value))} onPointerUp={drop} onKeyUp={drop} onBlur={drop} />
      <span>{time(shown)}</span><span>{time(duration)}</span>
    </div>
  );
}

function Deck({ look, change, onLeave }: { look: Look; change: (c: Partial<Look>) => void; onLeave: () => void }) {
  const { state, refetch, positionMs, setPosition, setPlaying, assume } = useNowPlaying(true);
  const [problem, setProblem] = useState<Problem | null>(null);
  const done = useCallback(() => { setProblem(null); setTimeout(refetch, 700); }, [refetch]);
  const controls = useTransportControls(setProblem, done);
  const station = useSpeaker();
  const [tab, setTab] = useState<'albums' | 'playlists'>('albums');
  const [albums, setAlbums] = useState<CrateRecord[] | null>(null);
  const [playlists, setPlaylists] = useState<CrateRecord[] | null>(null);
  const [failed, setFailed] = useState({ albums: false, playlists: false });
  const [open, setOpen] = useState<CrateRecord | 'look' | 'sound' | null>(null);
  const [speed, setSpeed] = useState<Speed>(33);
  const [needle, setNeedle] = useState<number | null>(null);
  const [clean, setClean] = useState(false);
  const [covers, setCovers] = useState(() => localStorage.getItem('shelf-layout-v2') === 'covers');
  const rail = useRef<HTMLUListElement>(null);
  const collection = tab === 'albums' ? albums : playlists;
  const browse = (direction: number) => {
    const list = rail.current;
    if (list) list.scrollBy({ left: direction * list.clientWidth * .78, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  const free = useRef<HTMLDivElement>(null);
  const player = useRef<Player>(null);
  const scrub = useRef<number | null>(null);
  const shuffled = useRef(false);
  const { trackId, isPlaying, albumArtUrl, durationMs, nothingPlaying } = state;

  // ---------- the records ----------

  const load = useCallback(() => {
    getSavedAlbums().then(a => { setAlbums(a); setFailed(f => ({ ...f, albums: false })); }, () => setFailed(f => ({ ...f, albums: true })));
    Promise.all([getPlaylists(), getLikedSongs()]).then(([lists, songs]) => {
      const liked: CrateRecord = { id: 'liked', uri: null, name: 'Liked Songs', by: '', image: '', thumb: '', kind: 'liked', tracks: songs.length, durationMs: songs.reduce((sum, t) => sum + t.durationMs, 0), songs };
      setPlaylists(songs.length ? [liked, ...lists] : lists); setFailed(f => ({ ...f, playlists: false }));
    }, () => setFailed(f => ({ ...f, playlists: true })));
  }, []);
  useEffect(load, [load]);

  // ---------- the player ----------

  const after = useCallback(async (request: Promise<void>, wait = 600) => { setProblem(null); await request; setTimeout(refetch, wait); }, [refetch]);
  const seek = useCallback((ms: number) => { setPosition(ms); after(controls.seek(ms), 3600); }, [after, controls, setPosition]);
  /** Moves to another place in the song, and winds the record there */
  const wind = useCallback((ms: number) => { const to = Math.max(0, Math.min(durationMs, ms)); player.current?.wind(to < positionMs() ? -1 : 1); seek(to); }, [durationMs, positionMs, seek]);
  const skip = useCallback((by: 1 | -1) => { speaker.touch(); player.current?.wind(by); after(by > 0 ? controls.skipToNext() : controls.skipToPrevious()); }, [after, controls]);
  const putOn = useCallback((record: CrateRecord, track?: Track) => {
    speaker.touch();
    return after(record.uri ? controls.playContext(record.uri, track?.uri) : controls.playTracks(record.songs!.map(t => t.uri), track?.uri));
  }, [after, controls]);
  // Play always plays something: what was on, the record that is open, or the first one on the shelf
  const setPlay = useCallback((go: boolean) => {
    speaker.touch();
    const record = nothingPlaying && go ? (open && typeof open === 'object' ? open : (albums?.[0] ?? playlists?.[0])) : null;
    if (record) { putOn(record); return; }
    if (!nothingPlaying) setPlaying(go);
    after(go ? controls.play() : controls.pause(), 1000);
  }, [after, controls, nothingPlaying, setPlaying, putOn, open, albums, playlists]);
  const playRecord = async (record: CrateRecord, shuffle: boolean) => {
    speaker.touch();
    if (nothingPlaying && shuffle) {                 // shuffle can only be switched on once something plays
      const songs = await getTracks(record).catch(() => []);
      await putOn(record, songs[Math.floor(Math.random() * songs.length)]); setTimeout(() => controls.toggleShuffle(true), 900);
      shuffled.current = true; assume({ shuffle: true }); return;
    }
    if (shuffle || shuffled.current) { await controls.toggleShuffle(shuffle); shuffled.current = shuffle; assume({ shuffle }); }      // only turned off again if it was turned on here
    putOn(record);
  };
  const setShuffle = (on: boolean) => { shuffled.current = false; assume({ shuffle: on }); after(controls.toggleShuffle(on), 3600); };

  const volumeTimer = useRef(0);
  const setVolume = (percent: number) => {
    if (state.volume === null) { setProblem({ text: nothingPlaying ? 'Play something first, then the volume can be changed.' : 'This device does not let other apps change its volume.' }); return; }
    assume({ volume: percent }); clearTimeout(volumeTimer.current);
    volumeTimer.current = window.setTimeout(() => controls.setVolume(percent), demo.on ? 0 : 160);
  };
  const setRpm = (rpm: Speed) => { setSpeed(rpm); if (demo.on) { demo.setSpeed(rpm); refetch(); } };

  // The page is a Spotify player of its own
  useEffect(() => { if (!demo.on) void speaker.start(() => { void refetch(); }); }, [refetch]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(null); setClean(false); }
      if ((e.target as HTMLElement).closest('input') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { if (!nothingPlaying) wind(positionMs() + (e.key === 'ArrowRight' ? 10000 : -10000)); return; }
      if (e.key !== ' ' || (e.target as HTMLElement).closest('button, label, a')) return;
      e.preventDefault(); setPlay(!isPlaying);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [isPlaying, setPlay, wind, nothingPlaying, positionMs]);

  const was = useRef(isPlaying);
  useEffect(() => {
    if (was.current === isPlaying) return;
    was.current = isPlaying;
    if (sounds.on) { thump.currentTime = 0; thump.play().catch(noop); }
  }, [isPlaying]);

  // Another turntable for every song, if wanted
  const song = useRef('');
  useEffect(() => {
    const before = song.current; song.current = trackId;
    if (!look.shuffleDeck || !before || !trackId || before === trackId) return;
    const others = DECKS.filter(d => d.id !== look.deck);
    change({ deck: others[Math.floor(Math.random() * others.length)].id });
  }, [trackId, look.shuffleDeck, look.deck, change]);

  // ---------- full screen ----------

  const toggleClean = () => {
    setClean(!clean); setOpen(null);
    if (clean) { if (document.fullscreenElement) document.exitFullscreen().catch(noop); }
    else document.documentElement.requestFullscreen?.().catch(noop);        // iPhones only hide the panels
  };
  useEffect(() => {
    const left = () => { if (!document.fullscreenElement) setClean(false); };
    document.addEventListener('fullscreenchange', left);
    return () => document.removeEventListener('fullscreenchange', left);
  }, []);

  // ---------- the look ----------

  const wearGrade = useTrackWear(trackId, isPlaying), wear = look.wear ?? wearGrade;
  const here = !!state.deviceId && state.deviceId === speaker.id, loud = (state.volume ?? 100) / 100;
  useEffect(() => { sounds.on = look.sounds && (!PHONE || demo.on || here); sounds.crackle(isPlaying && !nothingPlaying ? wear * loud : 0); }, [look.sounds, here, isPlaying, nothingPlaying, wear, loud]);
  useEffect(() => () => sounds.crackle(0), []);
  const autoPressing = useMemo(() => (albumArtUrl ? pick(PRESSINGS, albumArtUrl) : 'classic'), [albumArtUrl]);
  const deck = DECKS.find(d => d.id === look.deck)!;
  const currentAlbum = albumArtUrl && albums?.find(r => r.image === albumArtUrl);
  const read = useCallback(() => ({ isPlaying, durationMs, progressMs: positionMs(), hasRecord: !nothingPlaying, title: state.trackName, speed, volume: loud, wear, shuffle: state.shuffle }), [isPlaying, durationMs, positionMs, nothingPlaying, state.trackName, state.shuffle, speed, loud, wear]);
  const onControl = (control: Control, value = 0) => {
    switch (control) {
      case 'Start': case 'Lever': setPlay(!isPlaying); break;
      case 'Volume': case 'VolumeKnob': setVolume(Math.round(value * 100)); break;
      case 'Speed33': case 'Speed45': case 'Speed78': setRpm(Number(control.slice(5)) as Speed); break;
      case 'Lamp': change({ light: !look.light }); break;
      case 'Shuffle': setShuffle(!state.shuffle); break;
      case 'Wear': change({ wear: Math.round(value * 100) / 100 }); break;
      case 'Previous': skip(-1); break;
      case 'Next': skip(1); break;
    }
  };

  return (
    <>
      <Stage deck={look.deck} pressing={look.pressing ?? autoPressing} cover={albumArtUrl} light={look.light} read={read} free={free} player={player}
        onNeedleMove={setNeedle} onNeedle={p => { seek(p * durationMs); if (!isPlaying) setPlay(true); }} onPark={() => { if (isPlaying) setPlay(false); }}
        onScrub={ms => { scrub.current = Math.max(0, Math.min(durationMs, (scrub.current ?? positionMs()) + ms)); setPosition(scrub.current); }}
        onScrubEnd={() => { if (scrub.current !== null) seek(scrub.current); scrub.current = null; }} onControl={onControl} />

      <div className={`page ${open ? 'with-panel' : ''} ${clean ? 'clean' : ''}`}>
        <header>
          <div className="brand"><h1>Vinyl Deck</h1>{demo.on && <span className="tag">Demo</span>}<p className="deck-name">{deck.label}</p></div>
          <div className="tools">
            {demo.on && <button type="button" className="text" onClick={onLeave}>Leave demo</button>}
            <IconButton icon="centre" label="Centre the turntable" onClick={() => player.current?.home()} />
            <IconButton icon="look" label="Look" pressed={open === 'look'} onClick={() => setOpen(open === 'look' ? null : 'look')} />
            <IconButton icon={look.light ? 'moon' : 'sun'} label={look.light ? 'Dark room' : 'Light room'} onClick={() => change({ light: !look.light })} />
            <IconButton icon="full" label="Full screen" onClick={toggleClean} />
          </div>
        </header>
        {clean && <div className="leave"><button type="button" onClick={() => player.current?.home()}><Icon name="centre" />Centre</button><button type="button" onClick={toggleClean}><Icon name="leave" />Exit full screen</button></div>}

        <section className="now" aria-label="Now playing">
          {currentAlbum && <button className="now-cover" type="button" aria-label={`Open ${currentAlbum.name}`} onClick={() => setOpen(currentAlbum)}>
            <img src={currentAlbum.image} alt="" draggable={false} />
          </button>}
          <h2 aria-live="polite">{nothingPlaying ? 'Pick a record' : state.trackName}</h2>
          <p className="muted">{nothingPlaying ? 'Nothing is playing. Choose one from the shelf.' : state.artistName}</p>
          <Progress key={trackId} position={positionMs} duration={nothingPlaying ? 0 : durationMs} needle={needle} onSeek={wind} />
          <div className="buttons">
            <IconButton icon="shuffle" label="Shuffle" pressed={state.shuffle} onClick={() => setShuffle(!state.shuffle)} />
            <IconButton icon="previous" label="Previous song" onClick={() => skip(-1)} />
            <IconButton icon={isPlaying ? 'pause' : 'play'} label={isPlaying ? 'Pause' : 'Play'} big onClick={() => setPlay(!isPlaying)} />
            <IconButton icon="next" label="Next song" onClick={() => skip(1)} />
            <IconButton icon="speaker" label={state.deviceName ? `Sound, playing on ${here ? 'this page' : state.deviceName}` : 'Sound'} pressed={open === 'sound'} onClick={() => setOpen(open === 'sound' ? null : 'sound')} />
          </div>
          {problem?.kind === 'device' || (!demo.on && station === 'login' && !problem && nothingPlaying) ? <NoPlayer /> : problem && <p className="problem" role="alert">{problem.text}</p>}
        </section>

        <div className="free" ref={free} />

        <nav className="shelf" aria-label="Your records">
          <div className="shelf-tools">
            <div className="segments">
            {(['albums', 'playlists'] as const).map(t => <button type="button" key={t} aria-pressed={tab === t} onClick={() => { setTab(t); if (typeof open === 'object') setOpen(null); }}>{t === 'albums' ? 'Albums' : 'Playlists'}</button>)}
            </div>
            <div className="browse">
              <IconButton icon={covers ? 'spines' : 'covers'} label={covers ? 'Show spines' : 'Show covers'} onClick={() => {
                localStorage.setItem('shelf-layout-v2', covers ? 'spines' : 'covers');
                setCovers(!covers);
              }} />
              <IconButton icon="left" label="Scroll left" onClick={() => browse(-1)} />
              <IconButton icon="right" label="Scroll right" onClick={() => browse(1)} />
            </div>
          </div>
          <Shelf key={tab} rail={rail} covers={covers} records={collection} failed={failed[tab]} onRetry={load} onSelect={r => setOpen(open === r ? null : r)} selected={open && typeof open === 'object' && collection?.includes(open) ? open.id : null}
            empty={tab === 'albums' ? 'No albums yet. Save one in Spotify and it stands here.' : 'No playlists yet.'} />
        </nav>

        {open === 'look' && <Settings look={look} autoPressing={autoPressing} autoWear={wearGrade} device={state.deviceName} cover={albumArtUrl} onSound={() => setOpen('sound')} onChange={change} onClose={() => setOpen(null)} />}
        {open === 'sound' && <Sound volume={nothingPlaying ? null : state.volume} speed={speed} current={state.deviceId} onVolume={setVolume} onSpeed={setRpm} onDevice={id => { speaker.touch(); after(controls.moveTo(id, isPlaying), 900); }} onClose={() => setOpen(null)} />}
        {open && typeof open === 'object' && <Sleeve key={open.kind + open.id} record={open} playing={trackId} onPlay={s => playRecord(open, s)} onTrack={t => putOn(open, t)} onClose={() => setOpen(null)} />}
      </div>
    </>
  );
}

function Welcome({ look, change, message, onDemo }: { look: Look; change: (c: Partial<Look>) => void; message: string; onDemo: () => void }) {
  const free = useRef<HTMLDivElement>(null);
  const [spinning, setSpinning] = useState(true);
  const [at, setAt] = useState(0.3);
  const [bench, setBench] = useState({ speed: 33 as Speed, volume: 0.8, shuffle: false, wear: 0 });      // nothing plays here yet, but everything can be tried
  const player = useRef<Player>(null);
  const onControl = (control: Control, value = 0) => {
    if (control === 'Start' || control === 'Lever') setSpinning(!spinning);
    else if (control === 'Lamp') change({ light: !look.light });
    else if (control.startsWith('Speed')) setBench({ ...bench, speed: Number(control.slice(5)) as Speed });
    else if (control === 'Shuffle') setBench({ ...bench, shuffle: !bench.shuffle });
    else if (control === 'Wear') setBench({ ...bench, wear: value });
    else if (control === 'Previous' || control === 'Next') player.current?.wind(control === 'Next' ? 1 : -1);
    else setBench({ ...bench, volume: value });
  };
  return (
    <>
      <Stage deck={look.deck} pressing="classic" cover="" light={look.light} free={free} player={player} read={() => ({ isPlaying: spinning, progressMs: at, durationMs: 1, hasRecord: true, title: 'Vinyl Deck', ...bench })}
        onNeedle={p => { setAt(p); setSpinning(true); }} onPark={() => setSpinning(false)} onControl={onControl} onNeedleMove={noop} onScrub={noop} onScrubEnd={noop} />
      <main className="page welcome">
        <section>
          <h1>Vinyl Deck</h1>
          <p>A record player for Spotify. Take an album from the shelf, put the needle down, turn the record by hand.</p>
          <div className="row">
            <button type="button" className="main" onClick={login}>Connect Spotify</button>
            <button type="button" className="second" onClick={onDemo}>Try it without Spotify</button>
          </div>
          {message && <p className="problem" role="alert">{message}</p>}
          <p className="small">The music plays right here or on any device where Spotify is open. This needs Spotify Premium. The demo has its own records and needs no account.</p>
        </section>
        <div className="free" ref={free} />
      </main>
    </>
  );
}

export default function App() {
  const [where, setWhere] = useState<'loading' | 'welcome' | 'deck'>('loading');
  const [message, setMessage] = useState('');
  const [look, setLook] = useState(savedLook);
  const change = useCallback((c: Partial<Look>) => setLook(l => ({ ...l, ...c })), []);

  useEffect(() => { localStorage.setItem('look', JSON.stringify(look)); }, [look]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const start = query.has('code') ? handleCallback().then(() => true) : query.has('error') ? Promise.reject(new Error(query.get('error')!)) : getValidAccessToken().then(Boolean);
    start.then(ok => setWhere(ok ? 'deck' : 'welcome'), e => {
      console.warn('Login failed', e); window.history.replaceState({}, '', '/');
      setMessage('Spotify did not log you in. Please try again.'); setWhere('welcome');
    });
  }, []);

  const deck = DECKS.find(d => d.id === look.deck)!;
  const [top, bottom] = look.light ? deck.light : deck.dark;
  return (
    <div className={`app ${look.light ? 'light' : 'dark'}`} style={{ '--top': top, '--bottom': bottom } as React.CSSProperties}>
      {where === 'welcome' && <Welcome look={look} change={change} message={message} onDemo={() => { demo.begin(); setWhere('deck'); }} />}
      {where === 'deck' && <Deck look={look} change={change} onLeave={() => { demo.end(); setWhere('welcome'); }} />}
    </div>
  );
}
