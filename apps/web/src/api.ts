import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { getValidAccessToken } from './auth';
import { demo } from './demo';

const API = 'https://api.spotify.com/v1';
const NO_DEVICE = 'No active device found on Spotify. Please open Spotify on your phone or laptop and play a track first.';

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
  deviceName: string | null;
  nothingPlaying: boolean;
}

const NOTHING: NowPlayingState = { isPlaying: false, progressMs: 0, durationMs: 0, trackId: '', trackName: '', artistName: '', albumArtUrl: '', deviceName: null, nothingPlaying: true };

export function useNowPlaying(active: boolean) {
  const [state, setState] = useState<NowPlayingState>(NOTHING);
  // The position runs on between two answers from Spotify. Reading it does not redraw the page.
  const clock = useRef({ at: 0, since: 0, running: false, length: 0 });
  const lastTouch = useRef(0);

  const positionMs = useCallback(() => {
    const c = clock.current;
    return Math.max(0, Math.min(c.length, c.at + (c.running ? Date.now() - c.since : 0)));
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

  const refetch = useCallback(async () => {
    try {
      const response = await spotify('/me/player');
      if (!response) return;
      if (response.status !== 204 && !response.ok) throw new Error(`Spotify answered ${response.status}`);
      const data = response.status === 204 ? null : await response.json();
      if (!data?.item) {
        clock.current.running = false;
        setState(s => (s.nothingPlaying && !s.isPlaying ? s : { ...s, nothingPlaying: true, isPlaying: false }));
        return;
      }
      if (data.device?.id) localStorage.setItem('last_spotify_device_id', data.device.id);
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
        deviceName: data.device?.name || null,
        nothingPlaying: false,
      };
      setState(s => {
        const sameTrack = s.trackId === next.trackId;
        if (touched && sameTrack) next.isPlaying = s.isPlaying;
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

  return { state, refetch, positionMs, setPosition, setPlaying };
}

/** The buttons. Every function returns a message when Spotify refuses. */
export function useTransportControls(onProblem: (message: string) => void) {
  return useMemo(() => {
    const send = async (method: 'PUT' | 'POST', path: string, params: Record<string, string> = {}, body?: object) => {
      const device = localStorage.getItem('last_spotify_device_id');
      const query = new URLSearchParams(device ? { device_id: device, ...params } : params).toString();
      try {
        const response = await spotify(`/me/player/${path}${query ? `?${query}` : ''}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
        if (!response || response.ok) return;
        if (response.status === 404) { localStorage.removeItem('last_spotify_device_id'); onProblem(NO_DEVICE); }
        else if (response.status === 403) onProblem('Spotify refused this. Playing music needs a Premium account.');
        else if (response.status === 429) onProblem('Too many requests to Spotify. Wait a moment and try again.');
        else onProblem('Spotify could not do this. Please try again.');
      } catch { onProblem('No connection to Spotify.'); }
    };
    return {
      play: () => send('PUT', 'play'),
      pause: () => send('PUT', 'pause'),
      seek: (positionMs: number) => send('PUT', 'seek', { position_ms: String(Math.round(positionMs)) }),
      skipToNext: () => send('POST', 'next'),
      skipToPrevious: () => send('POST', 'previous'),
      toggleShuffle: (on: boolean) => send('PUT', 'shuffle', { state: String(on) }),
      playContext: (context_uri: string, track?: string) => send('PUT', 'play', {}, { context_uri, ...(track ? { offset: { uri: track } } : {}) }),
      playTracks: (uris: string[], track?: string) => send('PUT', 'play', {}, { uris, ...(track ? { offset: { uri: track } } : {}) }),
    };
  }, [onProblem]);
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
const track = (t: any): Track => ({ id: t.id ?? t.uri, uri: t.uri, name: t.name, durationMs: t.duration_ms });

export async function getSavedAlbums(): Promise<CrateRecord[]> {
  return (await list('/me/albums?limit=50')).filter(i => i.album).map(({ album }) => ({
    id: album.id, uri: album.uri, name: album.name, by: artists(album.artists), image: album.images?.[0]?.url || '', thumb: album.images?.at(-1)?.url || '', kind: 'album',
    tracks: album.total_tracks || 0, durationMs: (album.tracks?.items ?? []).reduce((sum: number, t: any) => sum + (t.duration_ms || 0), 0),
  }));
}

export async function getPlaylists(): Promise<CrateRecord[]> {
  return (await list('/me/playlists?limit=50')).map(p => ({
    id: p.id, uri: p.uri, name: p.name, by: p.owner?.display_name || '', image: p.images?.[0]?.url || '', thumb: p.images?.at(-1)?.url || '', kind: 'playlist',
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

export function useTrackWear(trackId?: string) {
  const baseWear = useMemo(() => {
    if (!trackId) return 0;
    
    // Generate a deterministic random value based on trackId
    let hash = 0;
    for (let i = 0; i < trackId.length; i++) {
      hash = trackId.charCodeAt(i) + ((hash << 5) - hash);
    }
    
    // Convert hash to a 0.0 - 1.0 wear grade (weighted towards lighter wear)
    const normalized = Math.abs(hash) % 100 / 100;
    
    // Distribute randomly across the spectrum
    let randomWear;
    if (normalized < 0.5) randomWear = normalized * 0.4;
    else if (normalized < 0.8) randomWear = 0.4 + (normalized - 0.5) * 1.0;
    else randomWear = 0.7 + (normalized - 0.8) * 1.5;
    
    return Math.min(1.0, Math.max(0, randomWear));
  }, [trackId]);

  const localWear = useMemo(() => {
    if (!trackId) return 0;
    const storedPlays = JSON.parse(localStorage.getItem('local_track_plays') || '{}');
    const plays = storedPlays[trackId] || 0;
    
    return Math.min(0.5, plays * 0.05);
  }, [trackId]);

  return { wearGrade: Math.min(1.0, baseWear + localWear) };
}
