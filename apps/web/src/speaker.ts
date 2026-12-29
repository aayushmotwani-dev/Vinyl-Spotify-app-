// Spotify's own web player. With it this page is a Spotify device like a phone or a laptop,
// so the music plays right here. It needs Premium and a browser that can play protected music.

import { useSyncExternalStore } from 'react';
import { canStream, getValidAccessToken } from './auth';

export type SpeakerStatus = 'off' | 'starting' | 'ready' | 'unsupported' | 'login' | 'premium' | 'failed';

interface WebPlayer {
  connect(): Promise<boolean>;
  activateElement(): Promise<void>;
  addListener(event: string, listener: (data: { device_id?: string; message?: string } | null) => void): void;
}
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: { Player: new (options: { name: string; volume: number; enableMediaSession: boolean; getOAuthToken: (give: (token: string) => void) => void }) => WebPlayer };
  }
}

let status: SpeakerStatus = 'off';
let device: string | null = null;
let player: WebPlayer | null = null;
let onMusic = () => {};
const listeners = new Set<() => void>();

function become(next: SpeakerStatus) { status = next; listeners.forEach(l => l()); }

/** Some browsers inside other programs have no protected music at all. Safari is left to Spotify's own check. */
async function canPlay() {
  if ('WebKitMediaKeys' in window) return true;
  if (!navigator.requestMediaKeySystemAccess) return false;
  const config = [{ initDataTypes: ['cenc'], audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }] }];
  for (const system of ['com.widevine.alpha', 'com.microsoft.playready.recommendation', 'com.apple.fps']) {
    if (await navigator.requestMediaKeySystemAccess(system, config).then(() => true, () => false)) return true;
  }
  return false;
}

export const speaker = {
  get id() { return status === 'ready' ? device : null; },
  get status() { return status; },

  /** music is called whenever something changes in the player */
  async start(music: () => void) {
    onMusic = music;
    if (status !== 'off') return;
    if (!canStream()) return become('login');
    become('starting');
    if (!(await canPlay())) return become('unsupported');
    window.onSpotifyWebPlaybackSDKReady = () => {
      player = new window.Spotify!.Player({ name: 'Vinyl Deck', volume: 0.8, enableMediaSession: true, getOAuthToken: give => { void getValidAccessToken().then(t => { if (t) give(t); }); } });
      player.addListener('ready', d => { device = d?.device_id ?? null; become('ready'); });
      player.addListener('not_ready', () => become('starting'));
      player.addListener('player_state_changed', () => onMusic());
      player.addListener('initialization_error', () => become('unsupported'));
      player.addListener('authentication_error', () => become('login'));
      player.addListener('account_error', () => become('premium'));
      player.addListener('playback_error', e => console.warn('Spotify could not play this', e?.message));
      void player.connect().then(ok => { if (!ok && status === 'starting') become('failed'); });
    };
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js'; script.async = true; script.onerror = () => become('failed');
    document.head.append(script);
  },

  /** Browsers only allow sound after a click, so this is called in every click that starts music */
  touch() { void player?.activateElement().catch(() => {}); },

  /** Waits a moment for a player that is still starting */
  async settled(ms = 5000) {
    for (const end = Date.now() + ms; status === 'starting' && Date.now() < end;) await new Promise(r => setTimeout(r, 100));
    return speaker.id;
  },
};

export const useSpeaker = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => status);
