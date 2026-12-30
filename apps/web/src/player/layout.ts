import * as THREE from 'three';
import type { DeckId } from '../options';

type Mount = {
  name: string; x: number; z: number; width: number; depth: number;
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
    if (point.y < -.001 || point.y > .023) continue;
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
    if (width) mounts.push({ name, x, z, width, depth, targetX, targetZ, scale });
  }

  // Keep the lamp clear of both the rotating rim and the start bezel.
  const scale = id === 'classic' ? .72 : .82;
  place('Lamp', -2.04, 1.105, .178, .178, scale);
  if (id === 'classic') {
    place('LedLamp', -2.04, 1.105, 0, 0, scale);
    place('Shuffle', 1.96, -1.02, .154, .154);
  }
  if (id === 'neon') place('Start', -1.86, 1.48, .228, .196);
  if (id === 'cyberpunk') {
    // Clear the case chamfer and move the exposed corner screw beside RUN.
    mounts.push({ name: 'Screw', x: -1.85, z: 1.68, width: .049, depth: .049, targetX: -1.42, targetZ: 1.71, scale: 1 });
    place('Start', -1.83, 1.48, .248, .212, .85);
  }
  if (id === 'transparent') place('Start', -1.61, 1.61, .248, .212, .8);

  // Match the right-hand key bank on Retro, leaving room for Classic's needle light.
  if (id !== 'retro' && id !== 'jaipur') {
    const first = id === 'classic' ? 1.33 : .81;
    const front = id === 'cyberpunk' ? 1.565 : 1.60;
    for (const [speed, x] of [['33', first], ['45', first + .315]] as const) {
      place('Speed' + speed, x, front, .13, .087, 1.1);
      place('Led' + speed, x, front - .13, .03, .03, 1, -.1175);
    }
  }
  model.updateMatrixWorld(true);
  for (const part of model.children) {
    // The start surround is exported separately by start() after the Deck
    // group is closed. It has no pivot metadata, unlike the button itself.
    if (part.name === 'Deck') {
      part.traverse(o => { if (o instanceof THREE.Mesh) alignSockets(o, mounts); });
    } else if (!part.userData.origin) {
      const mount = mounts.find(m => m.name === 'Start');
      if (!mount) continue;
      const bounds = new THREE.Box3().setFromObject(part, true);
      const center = bounds.getCenter(new THREE.Vector3());
      if (Math.abs(center.x - mount.x) > .01 || Math.abs(center.z - mount.z) > .01) continue;
      part.position.x = mount.targetX + (part.position.x - mount.x) * mount.scale;
      part.position.z = mount.targetZ + (part.position.z - mount.z) * mount.scale;
      part.scale.x *= mount.scale;
      part.scale.z *= mount.scale;
    }
  }
}
