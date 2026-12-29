import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Player, PlayerEvents, PlayerState } from './player/player';
import type { DeckId, PressingId } from './options';

interface Props extends PlayerEvents {
  deck: DeckId; pressing: PressingId; cover: string; wear: number; light: boolean;
  /** Read for every picture, so the position does not have to go through React */
  read: () => PlayerState;
  /** The part of the page the turntable may fill */
  free: RefObject<HTMLElement | null>;
}

/** The 3D turntable behind the page. Loaded after the page itself, because three.js is large. */
export function Stage(props: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const [player, setPlayer] = useState<Player | null>(null);
  const [problem, setProblem] = useState(false);
  const [ready, setReady] = useState(false);
  const { deck, pressing, cover, wear, light, free } = props;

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
        onScrub: ms => now().onScrub(ms), onScrubEnd: () => now().onScrubEnd(), onStartStop: () => now().onStartStop(),
      });
      setPlayer(made);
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
  useEffect(() => { player?.setWear(wear); }, [player, wear]);
  useEffect(() => { player?.setDeck(deck).then(() => setReady(true), e => { console.warn('Turntable not loaded', e); setProblem(true); }); }, [player, deck]);
  useEffect(() => { player?.setRecord(pressing, cover).catch(e => console.warn('Record not loaded', e)); }, [player, pressing, cover]);

  return (
    <>
      <div ref={holder} className={`stage ${ready ? 'ready' : ''}`} />
      {problem && <img className="stage-picture" src={`/decks/${deck}.webp`} alt="" />}
    </>
  );
}
