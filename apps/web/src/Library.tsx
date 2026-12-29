import { useEffect, useState, type CSSProperties } from 'react';
import { getTracks, type CrateRecord, type Track } from './api';
import { mainColor, spineWidth, time } from './format';
import { Icon, Panel } from './parts';

// ---------- the colour of a spine ----------

const colors = new Map<string, Promise<string>>();
const PAPER = '#6d655a';

/** The sleeve is folded at its left side, so the spine has the colour that is found there */
function coverColor(url: string) {
  let c = colors.get(url);
  if (!c) {
    c = (async () => {
      const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url; await img.decode();
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 40;
      const g = canvas.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0, 40, 40);
      return mainColor(g.getImageData(0, 0, 7, 40).data);
    })().catch(() => PAPER);
    colors.set(url, c);
  }
  return c;
}

function useCoverColor(url: string) {
  const [color, setColor] = useState(PAPER);
  useEffect(() => { let here = true; if (url) coverColor(url).then(c => { if (here) setColor(c); }); return () => { here = false; }; }, [url]);
  return color;
}

/** Black or white, whichever is easier to read on this colour */
function inkOn(color: string) {
  const [r, g, b] = (color.startsWith('#') ? [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)) : color.match(/\d+/g)!.map(Number)).map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#0d0b0a' : '#fff';
}

// ---------- the shelf ----------

/** A sleeve on the shelf, turned a little so that its spine and its cover can be seen */
function Spine({ record, selected, onSelect }: { record: CrateRecord; selected: boolean; onSelect: () => void }) {
  const cover = useCoverColor(record.thumb), color = record.kind === 'liked' ? '#4b2fd6' : cover;
  return (
    <li style={{ '--spine': color, '--ink': inkOn(color), '--thick': `${spineWidth(record)}px` } as CSSProperties}>
      <button type="button" className="spine" aria-pressed={selected} aria-label={record.by ? `${record.name}, ${record.by}` : record.name} title={record.by ? `${record.name}, ${record.by}` : record.name} onClick={onSelect}>
        <span className="back"><span>{record.name}</span></span>
        {record.thumb ? <img className="front" src={record.thumb} alt="" crossOrigin="anonymous" loading="lazy" draggable={false} /> : <span aria-hidden="true" className={`front none ${record.kind}`}>{record.kind === 'liked' ? '♥' : ''}</span>}
      </button>
    </li>
  );
}

/** null means still loading */
export function Shelf({ records, failed, selected, empty, onSelect, onRetry }: { records: CrateRecord[] | null; failed: boolean; selected: string | null; empty: string; onSelect: (r: CrateRecord) => void; onRetry: () => void }) {
  if (failed) return <p className="shelf-note">Your records could not be loaded. <button type="button" className="text" onClick={onRetry}>Try again</button></p>;
  if (records && !records.length) return <p className="shelf-note">{empty}</p>;
  return (
    <ul className="spines" aria-busy={!records} onWheel={e => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>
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
