import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARM, END, PARKED, PIVOT, RECORD, SPINDLE, START, angleAt, angleTo, armAngle, progressAt } from '../src/player/geometry.ts';
import { firstWear, mainColor, pick, spineWidth, time } from '../src/format.ts';

/** Where the needle is for a turn of the arm. At 0 the arm points to the front. */
const needle = (angle: number) => { const a = ((angle - 90) * Math.PI) / 180; return { x: PIVOT.x + ARM * Math.cos(a), y: PIVOT.y + ARM * Math.sin(a) }; };
const fromSpindle = (angle: number) => { const n = needle(angle); return Math.hypot(n.x - SPINDLE.x, n.y - SPINDLE.y); };

test('the needle stands on the groove that the angle was made for', () => {
  for (const radius of [0.62, 0.9, 1.2, 1.45]) assert.ok(Math.abs(fromSpindle(armAngle(radius)) - radius) < 1e-9);
});
test('the arm moves from the rest over the first to the last groove without turning back', () => {
  assert.ok(PARKED > START && START > END);
  for (let p = 0.01; p <= 1; p += 0.01) assert.ok(angleAt(p) < angleAt(p - 0.01));
});
test('the parked needle is beside the record', () => {
  assert.ok(fromSpindle(PARKED) > RECORD.radius + 0.04);
  assert.equal(progressAt(PARKED), null);
});
test('putting the needle down gives back the same place in the song', () => {
  for (const p of [0, 0.25, 0.5, 0.99]) assert.ok(Math.abs(progressAt(angleAt(p))! - p) < 1e-9);
  assert.equal(progressAt(END - 1), 1);
  assert.equal(angleAt(-3), START);
  assert.equal(angleAt(7), END);
});
test('pointing at the needle gives the turn of the arm', () => {
  for (const a of [PARKED, START, END]) { const n = needle(a); assert.ok(Math.abs(angleTo(n.x, n.y) - a) < 1e-9); }
});

test('times are written like on a record sleeve', () => {
  assert.equal(time(0), '0:00');
  assert.equal(time(239_600), '3:59');      // used to be shown as 3:60
  assert.equal(time(600_000), '10:00');
  assert.equal(time(3_725_000), '1:02:05');
  assert.equal(time(-5), '0:00');
});
test('longer records have thicker spines', () => {
  const w = (min: number, tracks = 10) => spineWidth({ durationMs: min * 60000, tracks });
  assert.deepEqual([w(10), w(40), w(80)], [24, 30, 38]);
  assert.deepEqual([w(0, 5), w(0, 20), w(0, 100), w(0, 0)], [24, 30, 38, 30]);
});
test('a cover always gets the same vinyl', () => {
  const list = ['a', 'b', 'c'];
  assert.equal(pick(list, 'https://cover/1'), pick(list, 'https://cover/1'));
  assert.ok(new Set(Array.from({ length: 40 }, (_, i) => pick(list, 'cover' + i))).size === 3);
  assert.ok(list.includes(pick(list, '')));
});
test('the spine takes the colour that covers most of the cover, not a mix', () => {
  const px = (...c: number[][]) => c.flatMap(v => [...v, 255]);
  const white = [250, 250, 250], red = [200, 20, 20];
  assert.equal(mainColor(px(white, white, white, red, red)), 'rgb(250 250 250)');
  assert.equal(mainColor(px(red, red, white)), 'rgb(200 20 20)');
  assert.equal(mainColor(px([100, 10, 10], [102, 12, 12])), 'rgb(101 11 11)');
});
test('records on the shelf are used differently, most of them only a little', () => {
  const all = Array.from({ length: 400 }, (_, i) => firstWear('song' + i * 7919));
  assert.ok(all.every(w => w >= 0 && w <= 1));
  assert.ok(all.filter(w => w < 0.25).length > 120 && all.some(w => w > 0.7));
  assert.equal(firstWear('abc'), firstWear('abc'));
});
