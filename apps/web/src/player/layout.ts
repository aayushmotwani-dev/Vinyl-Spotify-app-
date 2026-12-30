import * as THREE from 'three';
import type { DeckId } from '../options';

type Mount = {
  x: number; z: number; width: number; depth: number;
  targetX: number; targetZ: number; scale: number;
};

// The GLBs combine the fixed sockets, trim and case by material. Only move
// complete connected pieces inside a socket, never a segment of the platter rim.
function alignSockets(mesh: THREE.Mesh, mounts: Mount[]) {
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position');
  const index = geo.index;
  if (!index) return;
  const point = new THREE.Vector3();
  const ids = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    if (point.y < -.001 || point.y > .021) continue;
    ids[i] = 1 + mounts.findIndex(m => Math.abs(point.x - m.x) <= m.width && Math.abs(point.z - m.z) <= m.depth);
  }
  if (!ids.some(Boolean)) return;

  // A connected component belongs to a mount only if all its vertices agree.
  const parent = Uint32Array.from(ids, (_, i) => i);
  function root(i: number) {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = root(index.getX(i));
    for (let j = 1; j <= 2; j++) {
      const b = root(index.getX(i + j));
      if (ids[b] !== ids[a]) ids[a] = 0;
      parent[b] = a;
    }
  }
  const inverse = mesh.matrixWorld.clone().invert();
  const next = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(pos, i);
    const m = mounts[ids[root(i)] - 1];
    if (m) {
      point.applyMatrix4(mesh.matrixWorld);
      point.x = m.targetX + (point.x - m.x) * m.scale;
      point.z = m.targetZ + (point.z - m.z) * m.scale;
      point.applyMatrix4(inverse);
    }
    next.setXYZ(i, point.x, point.y, point.z);
  }
  geo.setAttribute('position', next);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

/** Adjust once before caching the imported model. Three's +Z is the front. */
export function spaceControls(model: THREE.Object3D, id: DeckId) {
  if (id === 'field') return; // separate keypad
  const mounts: Mount[] = [];
  function place(name: string, targetX: number, targetZ: number, width: number, depth: number, scale = 1, offset = 0) {
    const part = model.children.find(o => o.name === name);
    if (!part?.userData.origin) return;
    const [x, y, height] = part.userData.origin;
    const z = -y + offset;
    part.position.x = targetX + (part.position.x - x) * scale;
    part.position.z = targetZ + (part.position.z - z) * scale;
    part.scale.x *= scale;
    part.scale.z *= scale;
    part.userData.origin = [targetX, -targetZ, height];
    if (width) mounts.push({ x, z, width, depth, targetX, targetZ, scale });
  }

  // Keep the lamp clear of both the rotating rim and the start bezel.
  const scale = id === 'classic' ? .72 : .82;
  place('Lamp', -2.04, 1.105, .178, .178, scale);
  if (id === 'classic') {
    place('LedLamp', -2.04, 1.105, 0, 0, scale);
    place('Shuffle', 1.96, -1.02, .154, .154);
  }
  if (id === 'neon') place('Start', -1.93, 1.48, .228, .196);

  // The left bank has less space than the right. Put its indicators on
  // the listener's side of the keys, clear of the decorative light rings.
  if (id !== 'retro' && id !== 'jaipur') {
    for (const [speed, x] of [['33', -1.51], ['45', -1.23]] as const) {
      place('Speed' + speed, x, 1.66, .13, .087);
      place('Led' + speed, x, 1.775, .03, .03, 1, -.1175);
    }
  }
  model.updateMatrixWorld(true);
  model.children.find(o => o.name === 'Deck')?.traverse(o => {
    if (o instanceof THREE.Mesh) alignSockets(o, mounts);
  });
}
