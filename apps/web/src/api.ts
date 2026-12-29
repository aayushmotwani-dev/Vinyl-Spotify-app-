import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { getValidAccessToken } from './auth';
import { demo } from './demo';
import { firstWear } from './format';
import { speaker } from './speaker';

const API = 'https://api.spotify.com/v1';

/** All calls to Spotify go through here. In the demo they are answered on this page. Null means not logged in. */
async function spotify(path: string, init: RequestInit = {}): Promise<Response | null> {
  if (demo.on) return demo.answer(path, init);
  const token = await getValidAccessToken();
  if (!token) return null;
  return fetch(API + path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
}

const artists = (list?: { name: string }[]) => (list ?? []).map(a => a.name).join(', ');

export interface NowPlayingState {
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  trackId: string;
  trackName: string;
  artistName: string;
  albumArtUrl: string;
  deviceId: string | null;
  deviceName: string | null;
  /** 0 to 100, null when the device does not let others change it */
  volume: number | null;
  shuffle: boolean;
  nothingPlaying: boolean;
}

const NOTHING: NowPlayingState = { isPlaying: false, progressMs: 0, durationMs: 0, trackId: '', trackName: '', artistName: '', albumArtUrl: '', deviceId: null, deviceName: null, volume: null, shuffle: false, nothingPlaying: true };

/** The device that plays right now, or played last */
let playingOn: string | null = null;

export function useNowPlaying(active: boolean) {
  const [state, setState] = useState<NowPlayingState>(NOTHING);
  // The position runs on between two answers from Spotify. Reading it does not redraw the page.
  const clock = useRef({ at: 0, since: 0, running: false, length: 0 });
  const lastTouch = useRef(0);

  const positionMs = useCallback(() => {
    const c = clock.current;
    return Math.max(0, Math.min(c.length, c.at + (c.running ? (Date.now() - c.since) * (demo.on ? demo.rate : 1) : 0)));
  }, []);

  const setPosition = useCallback((ms: number) => {
    Object.assign(clock.current, { at: ms, since: Date.now() });
    lastTouch.current = Date.now();
  }, []);

  const setPlaying = useCallback((isPlaying: boolean) => {
    Object.assign(clock.current, { at: positionMs(), since: Date.now(), running: isPlaying });
    lastTouch.current = Date.now();
    setState(s => ({ ...s, isPlaying }));
  }, [positionMs]);

  /** Shows a change at once. Spotify needs a moment until it reports it. */
  const assume = useCallback((change: Partial<Pick<NowPlayingState, 'volume' | 'shuffle'>>) => { lastTouch.current = Date.now(); setState(s => ({ ...s, ...change })); }, []);

  const refetch = useCallback(async () => {
    try {
      const response = await spotify('/me/player');
      if (!response) return;
      if (response.status !== 204 && !response.ok) throw new Error(`Spotify answered ${response.status}`);
      const data = response.status === 204 ? null : await response.json();
      if (!data?.item) {
        clock.current.running = false; playingOn = null;
        setState(s => (s.nothingPlaying && !s.isPlaying ? s : { ...s, nothingPlaying: true, isPlaying: false }));
        return;
      }
      playingOn = data.device?.id ?? null;
      if (playingOn) localStorage.setItem('last_spotify_device_id', playingOn);
      // Right after a click Spotify still reports the old position and state for a moment
      const touched = Date.now() - lastTouch.current < 3500;
      const next: NowPlayingState = {
        isPlaying: data.is_playing,
        progressMs: data.progress_ms || 0,
        durationMs: data.item.duration_ms,
        trackId: data.item.id || data.item.uri,
        trackName: data.item.name,
        artistName: artists(data.item.artists) || data.item.show?.name || '',
        albumArtUrl: (data.item.album ?? data.item).images?.[0]?.url || '',
        deviceId: playingOn,
        deviceName: data.device?.name || null,
        volume: data.device?.supports_volume === false ? null : (data.device?.volume_percent ?? null),
        shuffle: !!data.shuffle_state,
        nothingPlaying: false,
      };
      setState(s => {
        const sameTrack = s.trackId === next.trackId;
        if (touched) { next.volume = s.volume ?? next.volume; next.shuffle = s.shuffle; if (sameTrack) next.isPlaying = s.isPlaying; }
        if (!touched || !sameTrack) clock.current = { at: next.progressMs, since: Date.now(), running: next.isPlaying, length: next.durationMs };
        return next;
      });
    } catch (e) {
      console.warn('Could not read the player', e);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const first = setTimeout(refetch, 0);
    const timer = setInterval(refetch, 3000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [active, refetch]);

  return { state, refetch, positionMs, setPosition, setPlaying, assume };
}

export interface Device { id: string; name: string; type: string; is_active: boolean; is_restricted: boolean }

export async function getDevices(): Promise<Device[]> {
  const response = await spotify('/me/player/devices');
  return response?.ok ? ((await response.json()).devices ?? []).filter((d: Device) => d.id && !d.is_restricted) : [];
}

/** Where music can start when nothing plays yet: in this page, or in a Spotify app that is open somewhere */
async function findDevice(): Promise<string | null> {
  const here = await speaker.settled();
  if (here) return here;
  const all = await getDevices(), last = localStorage.getItem('last_spotify_device_id');
  return (all.find(d => d.is_active) ?? all.find(d => d.id === last) ?? all.find(d => d.type === 'Computer') ?? all[0])?.id ?? null;
}

/** device: there is nothing that could play. The wish is kept and carried out as soon as there is. */
export interface Problem { text: string; kind?: 'device' }
const say = (text: string): Problem => ({ text });

/** The buttons. They tell onProblem when Spotify refuses. */
export function useTransportControls(onProblem: (problem: Problem) => void, onDone: () => void) {
  const waiting = useRef(0);
  useEffect(() => () => clearInterval(waiting.current), []);
  return useMemo(() => {
    const send = async (method: 'PUT' | 'POST', path: string, params: Record<string, string> = {}, body?: object): Promise<void> => {
      clearInterval(waiting.current);
      const ask = (device: string | null) => {
        const query = new URLSearchParams(device ? { device_id: device, ...params } : params).toString();
        return spotify(`/me/player/${path}${query ? `?${query}` : ''}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
      };
      try {
        const starts = path === 'play' && !demo.on; let device = playingOn, response: Response | null = null;
        if (starts && !device) device = await findDevice();
        if (!starts || device) response = await ask(device);
        if (starts && response?.status === 404) { playingOn = null; device = await findDevice(); response = device ? await ask(device) : null; }
        if (starts && !response && await getValidAccessToken()) {
          onProblem({ kind: 'device', text: '' });
          const until = Date.now() + 180000;
          waiting.current = window.setInterval(async () => {
            if (Date.now() > until) return clearInterval(waiting.current);
            const found = await findDevice().catch(() => null);
            if (found) { clearInterval(waiting.current); const r = await ask(found).catch(() => null); if (r?.ok) onDone(); }
          }, 2500);
          return;
        }
        if (!response) return onProblem(say('You are no longer logged in to Spotify. Please reload the page.'));
        if (response.ok) { if (starts) playingOn = device; return; }
        if (response.status === 404) onProblem(say('Nothing is playing on Spotify right now. Pick a record first.'));
        else if (response.status === 403) onProblem(say('Spotify refused this. Playing music needs a Premium account.'));
        else if (response.status === 429) onProblem(say('Too many requests to Spotify. Wait a moment and try again.'));
        else onProblem(say('Spotify could not do this. Please try again.'));
      } catch { onProblem(say('No connection to Spotify.')); }
    };
    return {
      play: () => send('PUT', 'play'),
      pause: () => send('PUT', 'pause'),
      seek: (positionMs: number) => send('PUT', 'seek', { position_ms: String(Math.round(positionMs)) }),
      skipToNext: () => send('POST', 'next'),
      skipToPrevious: () => send('POST', 'previous'),
      toggleShuffle: (on: boolean) => send('PUT', 'shuffle', { state: String(on) }),
      setVolume: (percent: number) => send('PUT', 'volume', { volume_percent: String(Math.round(percent)) }),
      playContext: (context_uri: string, track?: string) => send('PUT', 'play', {}, { context_uri, ...(track ? { offset: { uri: track } } : {}) }),
      playTracks: (uris: string[], track?: string) => send('PUT', 'play', {}, { uris, ...(track ? { offset: { uri: track } } : {}) }),
      /** Moves the music to another device */
      moveTo: async (device: string, play: boolean) => {
        const response = await spotify('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [device], play }), headers: { 'Content-Type': 'application/json' } }).catch(() => null);
        if (response?.ok) playingOn = device; else onProblem(say('Spotify could not move the music there.'));
      },
    };
  }, [onProblem, onDone]);
}

export interface Track { id: string; uri: string; name: string; durationMs: number }
/** A record in the crate: an album, a playlist or the liked songs */
export interface CrateRecord { id: string; uri: string | null; name: string; by: string; image: string; thumb: string; tracks: number; durationMs: number; kind: 'album' | 'playlist' | 'liked'; songs?: Track[] }

async function list(path: string): Promise<any[]> {
  const response = await spotify(path);
  if (!response) return [];
  if (!response.ok) throw new Error(`Spotify answered ${response.status}`);
  return ((await response.json()).items ?? []).filter(Boolean);
}
/** The smallest picture that is still sharp on the shelf */
const small = (images?: { url: string; width?: number | null }[] | null) => (images?.filter(i => (i.width ?? 0) >= 200).at(-1) ?? images?.[0])?.url || '';
const track = (t: any): Track => ({ id: t.id ?? t.uri, uri: t.uri, name: t.name, durationMs: t.duration_ms });

export async function getSavedAlbums(): Promise<CrateRecord[]> {
  return (await list('/me/albums?limit=50')).filter(i => i.album).map(({ album }) => ({
    id: album.id, uri: album.uri, name: album.name, by: artists(album.artists), image: album.images?.[0]?.url || '', thumb: small(album.images), kind: 'album',
    tracks: album.total_tracks || 0, durationMs: (album.tracks?.items ?? []).reduce((sum: number, t: any) => sum + (t.duration_ms || 0), 0),
  }));
}

export async function getPlaylists(): Promise<CrateRecord[]> {
  return (await list('/me/playlists?limit=50')).map(p => ({
    id: p.id, uri: p.uri, name: p.name, by: p.owner?.display_name || '', image: p.images?.[0]?.url || '', thumb: small(p.images), kind: 'playlist',
    tracks: (p.items ?? p.tracks)?.total || 0, durationMs: 0,      // called tracks until February 2026
  }));
}

export async function getLikedSongs(): Promise<Track[]> {
  return (await list('/me/tracks?limit=50')).filter(i => i.track).map(i => track(i.track));
}

/** The songs of a record. Entries that are no longer on Spotify come without data and are left out. */
export async function getTracks(record: CrateRecord): Promise<Track[]> {
  if (record.songs) return record.songs;
  if (record.kind === 'album') return (await list(`/albums/${record.id}/tracks?limit=50`)).map(track);
  return (await list(`/playlists/${record.id}/items?limit=50`)).map(i => i.item ?? i.track).filter(Boolean).map(track);
}

// ---------- wear ----------

const plays = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem('local_track_plays') || '{}'); } catch { return {}; } };

/** The wear of this song. It counts as played after 15 seconds, and every play wears it a little more. */
export function useTrackWear(trackId: string, isPlaying: boolean) {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!trackId || !isPlaying) return;
    const timer = setTimeout(() => {
      const all = plays(); all[trackId] = (all[trackId] || 0) + 1;
      localStorage.setItem('local_track_plays', JSON.stringify(all)); redraw(n => n + 1);
    }, 15000);
    return () => clearTimeout(timer);
  }, [trackId, isPlaying]);
  return trackId ? Math.min(1, firstWear(trackId) + Math.min(0.5, (plays()[trackId] || 0) * 0.05)) : 0;
}
