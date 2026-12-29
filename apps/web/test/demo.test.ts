import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demo } from '../src/demo.ts';

// Node has no speakers. The player has to work without them, too.
Object.assign(globalThis, { window: globalThis });
const get = async (path: string, init: RequestInit = {}) => { const r = await demo.answer(path, init); return r.status === 204 ? null : r.json(); };
const put = (path: string, body?: object) => get(path, { method: 'PUT', body: body && JSON.stringify(body) });

test('the demo answers like Spotify', async () => {
  demo.begin();
  const first = await get('/me/player');
  assert.equal(first.is_playing, true);
  assert.equal(first.item.name, 'First Rain');
  assert.ok(first.item.album.images[0].url.startsWith('data:image/svg+xml'));

  const albums = (await get('/me/albums?limit=50')).items;
  assert.equal(new Set(albums.map((a: { album: { name: string } }) => a.album.name)).size, 12);
  for (const { album } of albums) {
    const songs = (await get(`/albums/${album.id}/tracks`)).items;
    assert.equal(songs.length, album.total_tracks);
    assert.ok(songs.every((t: { duration_ms: number }) => t.duration_ms > 30_000));
  }
  for (const p of (await get('/me/playlists')).items) assert.equal((await get(`/playlists/${p.id}/items`)).items.length, p.items.total);
});

test('pause, seek, next and previous do what they say', async () => {
  demo.begin();
  await put('/me/player/pause');
  await put('/me/player/seek?position_ms=30000');
  let now = await get('/me/player');
  assert.deepEqual([now.is_playing, now.progress_ms], [false, 30000]);
  await put('/me/player/previous');                       // later than 3 seconds: back to the start of the song
  now = await get('/me/player');
  assert.deepEqual([now.item.name, now.progress_ms], ['First Rain', 0]);
  await put('/me/player/next');
  assert.equal((await get('/me/player')).item.name, 'Tin Roof');
  await put('/me/player/play');
  assert.equal((await get('/me/player')).is_playing, true);
});

test('a song from a record starts that record at that song', async () => {
  demo.begin();
  const { uri, id } = (await get('/me/albums')).items[3].album;
  const songs = (await get(`/albums/${id}/tracks`)).items;
  await put('/me/player/play', { context_uri: uri, offset: { uri: songs[2].uri } });
  assert.equal((await get('/me/player')).item.name, songs[2].name);
  await put('/me/player/next');
  assert.equal((await get('/me/player')).item.name, songs[3].name);
  demo.end();
  assert.equal(await get('/me/player'), null);
});

test('volume, shuffle and the speed of the platter', async () => {
  demo.begin();
  await put('/me/player/volume?volume_percent=35');
  await put('/me/player/shuffle?state=true');
  const now = await get('/me/player');
  assert.deepEqual([now.device.volume_percent, now.shuffle_state], [35, true]);
  assert.equal((await get('/me/player/devices')).devices[0].volume_percent, 35);

  await put('/me/player/pause');
  await put('/me/player/seek?position_ms=20000');
  demo.setSpeed(45);                                        // changing gear must not jump in the song
  assert.equal((await get('/me/player')).progress_ms, 20000);
  await put('/me/player/play');
  const start = performance.now(); await new Promise(r => setTimeout(r, 400));
  const moved = (await get('/me/player')).progress_ms - 20000, real = performance.now() - start;
  assert.ok(moved / real > 1.2 && moved / real < 1.5, `${moved / real}`);
  demo.end();
  assert.equal(demo.rate, 1);
});
