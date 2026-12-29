import { DECKS, PRESSINGS, WEAR, type DeckId, type PressingId } from './options';
import { Icon, Panel } from './parts';

export interface Look { deck: DeckId; pressing: PressingId | null; wear: number | null; light: boolean; shuffleDeck: boolean; sounds: boolean }

interface Props { look: Look; autoPressing: PressingId; autoWear: number; device: string | null; cover: string; onSound: () => void; onChange: (change: Partial<Look>) => void; onClose: () => void }

const word = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Settings({ look, autoPressing, autoWear, device, cover, onSound, onChange, onClose }: Props) {
  const nearest = WEAR.reduce((a, b) => (Math.abs(b.value - autoWear) < Math.abs(a.value - autoWear) ? b : a));
  return (
    <Panel title="Look" onClose={onClose}>
      <h2>Look</h2>

      <fieldset>
        <legend>Turntable</legend>
        <div className="decks">
          {DECKS.map(d => (
            <label key={d.id}>
              <input type="radio" name="deck" checked={look.deck === d.id} onChange={() => onChange({ deck: d.id })} />
              <span className="card"><img src={`/decks/${d.id}.webp`} alt="" width="300" loading="lazy" /><span>{d.label}</span></span>
            </label>
          ))}
        </div>
        <label className="switch"><input type="checkbox" checked={look.shuffleDeck} onChange={e => onChange({ shuffleDeck: e.target.checked })} /><span>Another turntable for every song</span></label>
      </fieldset>

      <fieldset>
        <legend>Vinyl</legend>
        <div className="vinyls">
          {[null, ...PRESSINGS].map(p => (
            <label key={p ?? 'auto'}>
              <input type="radio" name="vinyl" checked={look.pressing === p} onChange={() => onChange({ pressing: p })} />
              <span className="card"><i className={`swatch ${p ?? autoPressing}`} style={(p ?? autoPressing) === 'picture' && cover ? { backgroundImage: `url("${cover}")` } : undefined} /><span>{p ? word(p) : 'Auto'}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Wear</legend>
        <div className="list">
          <label><input type="radio" name="wear" checked={look.wear === null} onChange={() => onChange({ wear: null })} /><span>Auto, more with every play <small>now {nearest.label}</small></span></label>
          {WEAR.map(w => <label key={w.value}><input type="radio" name="wear" checked={look.wear === w.value} onChange={() => onChange({ wear: w.value })} /><span>{w.label}</span></label>)}
        </div>
        <label className="switch"><input type="checkbox" checked={look.sounds} onChange={e => onChange({ sounds: e.target.checked })} /><span>Hear it: crackle, needle and turning by hand</span></label>
      </fieldset>

      <fieldset>
        <legend>Room</legend>
        <div className="segments">
          {[false, true].map(l => <label key={String(l)}><input type="radio" name="room" checked={look.light === l} onChange={() => onChange({ light: l })} /><span>{l ? 'Light' : 'Dark'}</span></label>)}
        </div>
      </fieldset>

      <button type="button" className="device" onClick={onSound}><Icon name="speaker" /><span><strong>Device output</strong><span className="muted">{device ?? 'Ready to play'}</span></span></button>
    </Panel>
  );
}
