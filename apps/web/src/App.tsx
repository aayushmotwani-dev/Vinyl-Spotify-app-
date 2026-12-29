import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { handleCallback, getValidAccessToken, login } from './auth';
import { getLikedSongs, getPlaylists, getSavedAlbums, useNowPlaying, useTrackWear, useTransportControls, type CrateRecord, type Track } from './api';
import { demo } from './demo';
import { pick, time } from './format';
import { Shelf, Sleeve } from './Library';
import { DECKS, PRESSINGS } from './options';
import { Icon, IconButton } from './parts';
import { Settings, type Look } from './Settings';
import { Stage } from './Stage';

const FIRST_LOOK: Look = { deck: 'retro', pressing: null, wear: null, light: false, shuffleDeck: false };

function savedLook(): Look {
  try {
    const look = { ...FIRST_LOOK, ...JSON.parse(localStorage.getItem('look') ?? '{}') };
    if (!DECKS.some(d => d.id === look.deck)) look.deck = FIRST_LOOK.deck;
    if (!PRESSINGS.includes(look.pressing)) look.pressing = null;
    return look;
  } catch { return FIRST_LOOK; }
}

/** The needle in the groove. Only on computers: on a phone, web sound would pause the Spotify app. */
const thump = 'ontouchstart' in window ? null : new Audio('/thump.wav');
if (thump) thump.volume = 0.03;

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
  const { state, refetch, positionMs, setPosition, setPlaying } = useNowPlaying(true);
  const [problem, setProblem] = useState('');
  const controls = useTransportControls(setProblem);
  const [tab, setTab] = useState<'albums' | 'playlists'>('albums');
  const [albums, setAlbums] = useState<CrateRecord[] | null>(null);
  const [playlists, setPlaylists] = useState<CrateRecord[] | null>(null);
  const [failed, setFailed] = useState({ albums: false, playlists: false });
  const [open, setOpen] = useState<CrateRecord | 'look' | null>(null);
  const [needle, setNeedle] = useState<number | null>(null);
  const [clean, setClean] = useState(false);
  const free = useRef<HTMLDivElement>(null);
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

  const after = useCallback(async (request: Promise<void>, wait = 600) => { setProblem(''); await request; setTimeout(refetch, wait); }, [refetch]);
  const setPlay = useCallback((go: boolean) => { if (!nothingPlaying) setPlaying(go); after(go ? controls.play() : controls.pause(), 1000); }, [after, controls, nothingPlaying, setPlaying]);
  const seek = useCallback((ms: number) => { setPosition(ms); after(controls.seek(ms), 3600); }, [after, controls, setPosition]);
  const putOn = useCallback((record: CrateRecord, track?: Track) =>
    after(record.uri ? controls.playContext(record.uri, track?.uri) : controls.playTracks(record.songs!.map(t => t.uri), track?.uri)), [after, controls]);
  const playRecord = async (record: CrateRecord, shuffle: boolean) => {
    if (shuffle || shuffled.current) { await controls.toggleShuffle(shuffle); shuffled.current = shuffle; }      // only turned off again if it was turned on here
    putOn(record);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(null); setClean(false); }
      if (e.key !== ' ' || (e.target as HTMLElement).closest('button, input, label')) return;
      e.preventDefault(); setPlay(!isPlaying);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [isPlaying, setPlay]);

  const was = useRef(isPlaying);
  useEffect(() => {
    if (was.current === isPlaying) return;
    was.current = isPlaying;
    if (thump) { thump.currentTime = 0; thump.play().catch(noop); }
  }, [isPlaying]);

  // A song counts as played after 15 seconds. Played records wear.
  useEffect(() => {
    if (!trackId || !isPlaying) return;
    const timer = setTimeout(() => {
      const plays = JSON.parse(localStorage.getItem('local_track_plays') || '{}');
      plays[trackId] = (plays[trackId] || 0) + 1;
      localStorage.setItem('local_track_plays', JSON.stringify(plays));
    }, 15000);
    return () => clearTimeout(timer);
  }, [trackId, isPlaying]);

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

  const { wearGrade } = useTrackWear(trackId);
  const autoPressing = useMemo(() => (albumArtUrl ? pick(PRESSINGS, albumArtUrl) : 'classic'), [albumArtUrl]);
  const deck = DECKS.find(d => d.id === look.deck)!;
  const read = useCallback(() => ({ isPlaying, durationMs, progressMs: positionMs(), hasRecord: !nothingPlaying }), [isPlaying, durationMs, positionMs, nothingPlaying]);

  return (
    <>
      <Stage deck={look.deck} pressing={look.pressing ?? autoPressing} cover={albumArtUrl} wear={look.wear ?? wearGrade} light={look.light} read={read} free={free}
        onNeedleMove={setNeedle} onNeedle={p => { seek(p * durationMs); if (!isPlaying) setPlay(true); }} onPark={() => { if (isPlaying) setPlay(false); }}
        onScrub={ms => { scrub.current = Math.max(0, Math.min(durationMs, (scrub.current ?? positionMs()) + ms)); setPosition(scrub.current); }}
        onScrubEnd={() => { if (scrub.current !== null) seek(scrub.current); scrub.current = null; }} onStartStop={() => setPlay(!isPlaying)} />

      <div className={`page ${open ? 'with-panel' : ''} ${clean ? 'clean' : ''}`}>
        <header>
          <div className="brand"><h1>Vinyl Deck</h1>{demo.on && <span className="tag">Demo</span>}<p className="deck-name">{deck.label}</p></div>
          <div className="tools">
            {demo.on && <button type="button" className="text" onClick={onLeave}>Leave demo</button>}
            <IconButton icon="look" label="Look" pressed={open === 'look'} onClick={() => setOpen(open === 'look' ? null : 'look')} />
            <IconButton icon={look.light ? 'moon' : 'sun'} label={look.light ? 'Dark room' : 'Light room'} onClick={() => change({ light: !look.light })} />
            <IconButton icon="full" label="Full screen" onClick={toggleClean} />
          </div>
        </header>
        {clean && <button type="button" className="leave" onClick={toggleClean}><Icon name="leave" />Exit full screen</button>}

        <section className="now" aria-label="Now playing">
          <h2 aria-live="polite">{nothingPlaying ? 'Pick a record' : state.trackName}</h2>
          <p className="muted">{nothingPlaying ? 'Nothing is playing. Choose one from the shelf.' : state.artistName}</p>
          <Progress key={trackId} position={positionMs} duration={nothingPlaying ? 0 : durationMs} needle={needle} onSeek={seek} />
          <div className="buttons">
            <IconButton icon="previous" label="Previous song" onClick={() => after(controls.skipToPrevious())} />
            <IconButton icon={isPlaying ? 'pause' : 'play'} label={isPlaying ? 'Pause' : 'Play'} big onClick={() => setPlay(!isPlaying)} />
            <IconButton icon="next" label="Next song" onClick={() => after(controls.skipToNext())} />
          </div>
          {problem && <p className="problem" role="alert">{problem}</p>}
        </section>

        <div className="free" ref={free} />

        <nav className="shelf" aria-label="Your records">
          <div className="segments">
            {(['albums', 'playlists'] as const).map(t => <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t === 'albums' ? 'Albums' : 'Playlists'}</button>)}
          </div>
          <Shelf key={tab} records={tab === 'albums' ? albums : playlists} failed={failed[tab]} onRetry={load} onSelect={r => setOpen(open === r ? null : r)} selected={open && open !== 'look' ? open.id : null}
            empty={tab === 'albums' ? 'No albums yet. Save one in Spotify and it stands here.' : 'No playlists yet.'} />
        </nav>

        {open === 'look' && <Settings look={look} autoPressing={autoPressing} autoWear={wearGrade} device={state.deviceName} cover={albumArtUrl} onChange={change} onClose={() => setOpen(null)} />}
        {open && open !== 'look' && <Sleeve key={open.kind + open.id} record={open} playing={trackId} onPlay={s => playRecord(open, s)} onTrack={t => putOn(open, t)} onClose={() => setOpen(null)} />}
      </div>
    </>
  );
}

function Welcome({ look, message, onDemo }: { look: Look; message: string; onDemo: () => void }) {
  const free = useRef<HTMLDivElement>(null);
  const [spinning, setSpinning] = useState(true);
  const [at, setAt] = useState(0.3);
  return (
    <>
      <Stage deck={look.deck} pressing="classic" cover="" wear={0} light={look.light} free={free} read={() => ({ isPlaying: spinning, progressMs: at, durationMs: 1, hasRecord: true })}
        onNeedle={p => { setAt(p); setSpinning(true); }} onPark={() => setSpinning(false)} onStartStop={() => setSpinning(!spinning)} onNeedleMove={noop} onScrub={noop} onScrubEnd={noop} />
      <main className="page welcome">
        <section>
          <h1>Vinyl Deck</h1>
          <p>A record player for Spotify. Take an album from the shelf, put the needle down, turn the record by hand.</p>
          <div className="row">
            <button type="button" className="main" onClick={login}>Connect Spotify</button>
            <button type="button" className="second" onClick={onDemo}>Try it without Spotify</button>
          </div>
          {message && <p className="problem" role="alert">{message}</p>}
          <p className="small">The music plays in your Spotify app, this page is the turntable. Starting and stopping needs Spotify Premium. The demo has its own records and plays right here.</p>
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
      {where === 'welcome' && <Welcome look={look} message={message} onDemo={() => { demo.begin(); setWhere('deck'); }} />}
      {where === 'deck' && <Deck look={look} change={change} onLeave={() => { demo.end(); setWhere('welcome'); }} />}
    </div>
  );
}
