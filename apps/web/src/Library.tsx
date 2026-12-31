import { useEffect, useRef, useState, type RefObject, type CSSProperties } from 'react';
import { getTracks, type CrateRecord, type Track } from './api';
import { mainColor, spineWidth, time } from './format';
import { Icon, Panel } from './parts';

// ---------- the colour of a spine ----------

const PAPER = '#6d655a';

// Sample the thumbnail the browser already loaded. Offscreen sleeves stay lazy.
function edgeColor(img: HTMLImageElement) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 40;
    const g = canvas.getContext('2d')!;
    g.drawImage(img, 0, 0, 40, 40);
    return mainColor(g.getImageData(0, 0, 7, 40).data);
  } catch { return PAPER; }
}

/** Black or white, whichever is easier to read on this colour */
function inkOn(color: string) {
  const [r, g, b] = (color.startsWith('#') ? [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)) : color.match(/\d+/g)!.map(Number)).map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#0d0b0a' : '#fff';
}

// ---------- the shelf ----------

/** A sleeve on the shelf, turned a little, with its record half out and its name on the edge of the board */
function Spine({ record, selected, onSelect }: { record: CrateRecord; selected: boolean; onSelect: () => void }) {
  const [cover, setCover] = useState(PAPER);
  const [broken, setBroken] = useState('');
  const place = useRef<HTMLLIElement>(null);
  // The panel makes the shelf shorter, so the chosen sleeve moves back into view
  useEffect(() => { if (selected) place.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }, [selected]);
  const color = record.kind === 'liked' ? '#4b2fd6' : cover;
  return (
    <li ref={place} style={{ '--spine': color, '--ink': inkOn(color), '--thick': `${spineWidth(record)}px` } as CSSProperties}>
      <button type="button" className="spine" aria-pressed={selected} aria-label={record.by ? `${record.name}, ${record.by}` : record.name} title={record.by ? `${record.name}, ${record.by}` : record.name} onClick={onSelect}>
        <span className="back" />
        {record.thumb && broken !== record.thumb ? <img decoding="async" onLoad={e => setCover(edgeColor(e.currentTarget))} onError={() => setBroken(record.thumb)} className="front" src={record.thumb} alt="" crossOrigin="anonymous" loading="lazy" draggable={false} /> : <span aria-hidden="true" className={`front none ${record.kind}`}>{record.kind === 'liked' ? '♥' : record.name}</span>}
        <span className="plate">{record.name}</span>
      </button>
    </li>
  );
}

/** null means still loading */
export function Shelf({ rail, covers, records, failed, selected, empty, onSelect, onRetry }: { rail: RefObject<HTMLUListElement | null>; covers: boolean; records: CrateRecord[] | null; failed: boolean; selected: string | null; empty: string; onSelect: (r: CrateRecord) => void; onRetry: () => void }) {
  if (failed) return <p className="shelf-note">Your records could not be loaded. <button type="button" className="text" onClick={onRetry}>Try again</button></p>;
  if (records && !records.length) return <p className="shelf-note">{empty}</p>;
  return (
    <ul ref={rail} className={covers ? 'spines covers' : 'spines'} aria-busy={!records}
      onWheel={e => {
        if (e.ctrlKey || e.shiftKey || e.deltaX) return;
        const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? e.currentTarget.clientWidth : 1;
        e.currentTarget.scrollLeft += e.deltaY * unit;
      }}
      onKeyDown={e => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation(); // arrows normally seek the playing track
        const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
        const i = buttons.indexOf(e.target as HTMLButtonElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : i + (e.key === 'ArrowLeft' ? -1 : 1);
        buttons[next]?.focus({ preventScroll: true });
        buttons[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }}>
      {records ? records.map(r => <Spine key={r.kind + r.id} record={r} selected={r.id === selected} onSelect={() => onSelect(r)} />)
        : Array.from({ length: 24 }, (_, i) => <li key={i} style={{ '--thick': `${[24, 30, 38][(i * 7) % 3]}px` } as CSSProperties}><div className="spine waiting"><span className="back" /><span className="front none" /></div></li>)}
    </ul>
  );
}

// ---------- one record ----------

interface SleeveProps { record: CrateRecord; playing: string; onPlay: (shuffle: boolean) => void; onTrack: (t: Track) => void; onClose: () => void }

export function Sleeve({ record, playing, onPlay, onTrack, onClose }: SleeveProps) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let here = true;
    getTracks(record).then(t => { if (here) setTracks(t); }, () => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [record]);
  const length = record.durationMs || (tracks && tracks.length >= record.tracks ? tracks.reduce((sum, t) => sum + t.durationMs, 0) : 0);

  return (
    <Panel title={record.name} onClose={onClose}>
      <button type="button" className="sleeve" aria-label={`Play ${record.name}`} onClick={() => onPlay(false)}>
        <span className="disc"><span style={record.image ? { backgroundImage: `url("${record.image}")` } : undefined} /></span>
        {record.image ? <img src={record.image} alt="" /> : <span className={`blank ${record.kind}`}>{record.name}</span>}
      </button>
      <h2>{record.name}</h2>
      <p className="muted">{record.by}{record.by && ' · '}{record.tracks} {record.tracks === 1 ? 'song' : 'songs'}{length > 0 && ` · ${Math.round(length / 60000)} min`}</p>
      <div className="row">
        <button type="button" className="main" onClick={() => onPlay(false)}><Icon name="play" />Play</button>
        <button type="button" className="second" aria-label={`Shuffle ${record.name}`} onClick={() => onPlay(true)}><Icon name="shuffle" />Shuffle</button>
      </div>
      {failed && <p className="muted">Spotify does not share the songs of this record. You can still play it.</p>}
      {!failed && !tracks && <p role="status" className="muted">Loading tracks…</p>}
      <ol className="tracks" aria-label="Songs">
        {tracks?.map((t, i) => (
          <li key={t.id + i}>
            <button type="button" aria-current={t.id === playing || undefined} onClick={() => onTrack(t)}><span className="number">{i + 1}</span><span className="name">{t.name}</span><span className="number">{time(t.durationMs)}</span></button>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
