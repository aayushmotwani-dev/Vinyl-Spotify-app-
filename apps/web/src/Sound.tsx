import { useEffect, useState } from 'react';
import { getDevices, type Device } from './api';
import { login } from './auth';
import { demo } from './demo';
import { SPEEDS, type Speed } from './options';
import { Icon, Panel } from './parts';
import { useSpeaker, speaker } from './speaker';

/** Shown when nothing can play the music yet. Says what is missing and offers the way out. */
export function NoPlayer() {
  const status = useSpeaker();
  if (status === 'login') return (
    <div className="problem" role="alert">
      <p>The music can play right in this page. Spotify has to ask you for that once.</p>
      <button type="button" className="second" onClick={login}>Allow it on Spotify</button>
    </div>
  );
  return (
    <div className="problem" role="alert">
      <p>{status === 'unsupported' ? 'This browser cannot play Spotify music itself. Chrome, Edge, Firefox and Safari can.' : status === 'premium' ? 'Spotify only plays here with a Premium account.' : 'No Spotify player was found.'} Or open the Spotify app: your record starts as soon as it is there.</p>
      <a className="second" href="spotify:">Open the Spotify app</a>
    </div>
  );
}

const HERE: Record<string, string> = { starting: 'getting ready', unsupported: 'not possible in this browser', login: 'needs your OK on Spotify', premium: 'needs Spotify Premium', failed: 'not reachable', off: '', ready: '' };

interface Props { volume: number | null; speed: Speed; current: string | null; onVolume: (v: number) => void; onSpeed: (s: Speed) => void; onDevice: (id: string) => void; onClose: () => void }

export function Sound({ volume, speed, current, onVolume, onSpeed, onDevice, onClose }: Props) {
  const status = useSpeaker();
  const [devices, setDevices] = useState<Device[]>([]);
  useEffect(() => {
    const look = () => { getDevices().then(setDevices, () => {}); };
    look(); const t = setInterval(look, 3000); return () => clearInterval(t);
  }, []);
  const others = devices.filter(d => d.id !== speaker.id);
  return (
    <Panel title="Sound" onClose={onClose}>
      <h2>Sound</h2>

      <fieldset>
        <legend>Volume</legend>
        <div className="volume"><Icon name="speaker" />
          <input type="range" min={0} max={100} value={volume ?? 100} disabled={volume === null} aria-label="Volume" style={{ '--done': `${volume ?? 100}%` } as React.CSSProperties} onChange={e => onVolume(Number(e.target.value))} />
          <span className="number">{volume === null ? '' : Math.round(volume)}</span></div>
        {volume === null && <p className="muted">{current ? 'This device does not let other apps change its volume.' : 'Play something first.'}</p>}
      </fieldset>

      <fieldset>
        <legend>Where the music plays</legend>
        <div className="list">
          {!demo.on && <label className={status === 'ready' ? '' : 'off'}><input type="radio" name="device" disabled={status !== 'ready'} checked={!!current && current === speaker.id} onChange={() => onDevice(speaker.id!)} /><span>This page <small>{HERE[status]}</small></span></label>}
          {others.map(d => <label key={d.id}><input type="radio" name="device" checked={demo.on || current === d.id} onChange={() => onDevice(d.id)} /><span>{d.name} <small>{d.type}</small></span></label>)}
        </div>
        {status === 'login' && !demo.on && <button type="button" className="second" onClick={login}>Allow this page to play</button>}
        {!demo.on && !others.length && <p className="muted small-print">Phones, computers and speakers appear here while Spotify is open on them.</p>}
      </fieldset>

      <fieldset>
        <legend>Platter</legend>
        <div className="segments">
          {SPEEDS.map(s => <label key={s}><input type="radio" name="speed" checked={speed === s} onChange={() => onSpeed(s)} /><span>{s} rpm</span></label>)}
        </div>
        <p className="muted small-print">{demo.on ? 'Faster also means higher, as on a real turntable.' : 'Spotify always plays at its own speed, only the platter turns faster.'}</p>
      </fieldset>
    </Panel>
  );
}
