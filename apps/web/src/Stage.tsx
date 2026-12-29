import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Part, Player, PlayerEvents, PlayerState } from './player/player';
import type { DeckId, PressingId } from './options';

interface Props extends Omit<PlayerEvents, 'onPoint'> {
  deck: DeckId; pressing: PressingId; cover: string; light: boolean;
  /** Read for every picture, so the position does not have to go through React */
  read: () => PlayerState;
  /** The part of the page the turntable may fill */
  free: RefObject<HTMLElement | null>;
  /** For the buttons that move the turntable itself */
  player: RefObject<Player | null>;
}

/** What a part is called, with its state */
function nameOf(part: Part, s: PlayerState, light: boolean) {
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  switch (part) {
    case 'record': return s.hasRecord ? 'Turn the record by hand' : '';
    case 'arm': return s.hasRecord ? 'Take the needle and put it down anywhere' : '';
    case 'Start': return s.isPlaying ? 'Stop' : 'Start';
    case 'Lever': return s.isPlaying ? 'Lift the needle' : 'Lower the needle';
    case 'Volume': case 'VolumeKnob': return `Volume ${percent(s.volume)}`;
    case 'Wear': return `Wear ${percent(s.wear)}`;
    case 'Lamp': return light ? 'Light off' : 'Light on';
    case 'Needlelight': return 'Needle lamp';
    case 'Shuffle': return s.shuffle ? 'Shuffle is on' : 'Shuffle is off';
    case 'Previous': return 'Previous song';
    case 'Next': return 'Next song';
    default: return `${part.slice(5)} rpm`;
  }
}

/** The 3D turntable behind the page. Loaded after the page itself, because three.js is large. */
export function Stage(props: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const [player, setPlayer] = useState<Player | null>(null);
  const [problem, setProblem] = useState(false);
  const [ready, setReady] = useState(false);
  const { deck, pressing, cover, light, free } = props;
  const [point, setPoint] = useState<{ part: Part; x: number; y: number } | null>(null);

  useEffect(() => { latest.current = props; });

  useEffect(() => {
    let made: Player | null = null, gone = false;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');       // everything on it can also be done with the buttons
    holder.current!.append(canvas);
    import('./player/player').then(({ Player }) => {
      if (gone) return;
      const now = () => latest.current;
      made = new Player(canvas, () => now().read(), {
        onNeedle: p => now().onNeedle(p), onNeedleMove: p => now().onNeedleMove(p), onPark: () => now().onPark(),
        onScrub: ms => now().onScrub(ms), onScrubEnd: () => now().onScrubEnd(), onControl: (c, v) => now().onControl(c, v),
        onPoint: (part, x, y) => setPoint(p => (part ? { part, x, y } : p && null)),
      });
      now().player.current = made; setPlayer(made);
    }).catch(e => { console.warn('No 3D here', e); if (!gone) setProblem(true); });
    return () => { gone = true; made?.dispose(); canvas.remove(); setPlayer(null); };
  }, []);

  useEffect(() => {
    if (!player || !free.current) return;
    const area = free.current;
    const measure = () => {
      const a = area.getBoundingClientRect();
      player.setRegion({ left: a.left, top: a.top, right: window.innerWidth - a.right, bottom: window.innerHeight - a.bottom });
    };
    measure();
    const observer = new ResizeObserver(measure); observer.observe(area); observer.observe(document.body);
    return () => observer.disconnect();
  }, [player, free]);

  useEffect(() => { player?.setLight(light); }, [player, light]);
  useEffect(() => { player?.setDeck(deck).then(() => setReady(true), e => { console.warn('Turntable not loaded', e); setProblem(true); }); }, [player, deck]);
  useEffect(() => { player?.setRecord(pressing, cover).catch(e => console.warn('Record not loaded', e)); }, [player, pressing, cover]);

  const name = point && nameOf(point.part, props.read(), light);

  return (
    <>
      <div ref={holder} className={`stage ${ready ? 'ready' : ''}`} />
      {point && name && <span className="hint" aria-hidden="true" style={{ left: Math.max(90, Math.min(window.innerWidth - 90, point.x)), top: Math.max(50, point.y) }}>{name}</span>}
      {problem && <img className="stage-picture" src={`/decks/${deck}.webp`} alt="" />}
    </>
  );
}
