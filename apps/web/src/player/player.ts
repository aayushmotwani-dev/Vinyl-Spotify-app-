import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DEG_PER_MS, END, PARKED, PIVOT, PIVOT_HEIGHT, RECORD, SPINDLE, angleAt, angleTo, progressAt } from './geometry';
import type { DeckId, PressingId } from '../options';

export interface PlayerState { isPlaying: boolean; progressMs: number; durationMs: number; hasRecord: boolean }
export interface PlayerEvents {
  /** The needle was put down at this part of the track, from 0 to 1 */
  onNeedle: (progress: number) => void;
  /** While the needle is being moved. Null means beside the record or let go. */
  onNeedleMove: (progress: number | null) => void;
  /** The arm was put back on its rest */
  onPark: () => void;
  /** The record was turned by hand */
  onScrub: (deltaMs: number) => void;
  onScrubEnd: () => void;
  onStartStop: () => void;
}
export interface Region { left: number; top: number; right: number; bottom: number }

const RAD = Math.PI / 180;
const BASE = import.meta.env.BASE_URL + 'decks/';
const LIFTED = 3.4;
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Moves a value towards a target at the same speed on every screen */
const ease = (from: number, to: number, speed: number, dt: number) => to + (from - to) * Math.exp(-speed * dt);

/** A dark photo studio with soft boxes. Everything shiny reflects this room. */
function studio(renderer: THREE.WebGLRenderer, light: boolean) {
  const room = new THREE.Scene();
  const panel = (w: number, h: number, x: number, y: number, z: number, power: number, color = 0xffffff) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    mesh.position.set(x, y, z); mesh.lookAt(0, 0, 0); room.add(mesh);
  };
  room.background = new THREE.Color(light ? 0x8d8b87 : 0x1d1d21);
  panel(60, 60, 0, -14, 0, light ? 0.5 : 0.07);
  panel(40, 40, 0, 18, 6, light ? 1 : 0.6);
  panel(9, 6, -7, 11, -9, light ? 6 : 7, 0xfff6ea);
  panel(2.4, 13, 12, 8, -2, light ? 5 : 7, 0xeaf2ff);
  panel(18, 3, 0, 5, 14, light ? 2.6 : 2.2, 0xfff1e0);
  panel(2, 9, -13, 5, 5, light ? 3 : 3);
  panel(7, 3, 5, 13, 6, light ? 2.4 : 2.4);
  const maker = new THREE.PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.012).texture;
  maker.dispose();
  room.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
  return map;
}

/** The soft shadow on the table */
function contactShadow() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  // The box itself is drawn outside the picture, only its blurred shadow lands inside
  g.shadowColor = '#000'; g.shadowOffsetX = 600; g.shadowBlur = 40; g.fillRect(80 - 600, 92, 96, 80); g.shadowBlur = 10; g.globalAlpha = 0.7; g.fillRect(79 - 600, 91, 98, 80);
  return new THREE.CanvasTexture(c);
}

/** Label for a record without a cover */
function plainLabel() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e6572b'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#efe8da'; g.fillRect(0, 262, 512, 250);
  g.fillStyle = '#1b1917'; g.textAlign = 'center'; g.font = '600 44px "Geist Variable", sans-serif'; g.fillText('vinyl deck', 256, 370); g.font = '400 24px "Geist Variable", sans-serif'; g.fillText('33 1/3 rpm', 256, 412);
  return finish(new THREE.CanvasTexture(c));
}
// Models from Blender expect pictures that are not flipped
function finish(t: THREE.Texture) { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

type Part = 'record' | 'arm' | 'start';

export class Player {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(24, 1, 0.5, 80);
  private key = new THREE.DirectionalLight(0xfff4e6, 2.6);
  private glow = [new THREE.PointLight(0xff2a8c, 0, 6), new THREE.PointLight(0x18d8ff, 0, 6)];
  private table = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 11.6), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.62 }));
  private platter = new THREE.Group();
  private arm = new THREE.Group();
  private record = new THREE.Group();
  private deck: THREE.Object3D | null = null;
  private vinyl!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  private label!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private wear!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private rooms: Partial<Record<'dark' | 'light', THREE.Texture>> = {};
  private textures = new THREE.TextureLoader().setCrossOrigin('anonymous');
  private models = new Map<string, Promise<THREE.Object3D>>();
  private turntables = new Map<DeckId, Promise<THREE.Object3D>>();
  /** A wider, invisible sleeve makes the thin arm easy to grab, also with a finger */
  private grip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 1.5), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  private pictures = new Map<string, Promise<THREE.Texture | null>>();

  private region: Region = { left: 0, top: 0, right: 0, bottom: 0 };
  private view = { turn: 0, tilt: 52, wantTurn: 0, wantTilt: 52, distance: 0, x: 0, y: 0, wantDistance: 14, wantX: 0, wantY: 0 };
  private angle = 0;
  private speed = 0;
  private armTurn = PARKED;
  private armLift = 0;
  private lift = 0;                    // how far the record is off the platter, 0 to 1
  private wantLift = 1;
  private onLifted: (() => void) | null = null;
  private drag: { part: Part | 'view'; x: number; y: number; angle: number; moved: boolean } | null = null;
  private dragTurn: number | null = null;
  private frame = 0;
  private last = 0;
  private wake = 6;
  private deckRequest = 0;
  private recordRequest = '';
  private stopped = false;
  private observer: ResizeObserver;

  private canvas: HTMLCanvasElement;
  private read: () => PlayerState;
  private events: PlayerEvents;

  constructor(canvas: HTMLCanvasElement, read: () => PlayerState, events: PlayerEvents) {
    this.canvas = canvas; this.read = read; this.events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.key.position.set(-3.6, 8.5, -4.6); this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow.camera, { left: -3.4, right: 3.4, top: 3.4, bottom: -3.4, near: 2, far: 20 });
    this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.012; this.key.shadow.radius = 5;
    this.glow[0].position.set(-1.6, 1.1, 2.1); this.glow[1].position.set(2.5, 1.3, 0.2);
    this.table.rotation.x = -Math.PI / 2; this.table.position.set(0.1, -1.05, 0.12); this.table.material.map = contactShadow();
    this.platter.position.set(SPINDLE.x, 0, -SPINDLE.y);
    this.record.position.set(SPINDLE.x, RECORD.height, -SPINDLE.y);
    this.arm.position.set(PIVOT.x, PIVOT_HEIGHT, -PIVOT.y); this.arm.rotation.order = 'YXZ';
    this.grip.position.set(0.02, -0.08, 1.75); this.grip.userData.part = 'arm';
    this.scene.add(this.key, ...this.glow, this.table, this.platter, this.record, this.arm);

    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(canvas);
    canvas.addEventListener('pointerdown', this.down); canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up); canvas.addEventListener('pointercancel', this.up); canvas.addEventListener('dblclick', this.home);
    this.frame = requestAnimationFrame(this.loop);
  }

  dispose() {
    this.stopped = true; cancelAnimationFrame(this.frame); this.observer.disconnect();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.down); c.removeEventListener('pointermove', this.move); c.removeEventListener('pointerup', this.up); c.removeEventListener('pointercancel', this.up); c.removeEventListener('dblclick', this.home);
    this.scene.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose(); } });
    for (const r of Object.values(this.rooms)) r?.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss();      // browsers only keep a few 3D pages alive
  }

  /** Asks for a few more frames after something changed */
  refresh() { this.wake = 6; }

  // ---------- what is on the table ----------

  private model(name: string) {
    let m = this.models.get(name);
    if (!m) { m = this.load(name).then(r => (r.complete ? r : this.load(name))).then(r => r.scene); this.models.set(name, m); m.catch(() => this.models.delete(name)); }
    return m;
  }

  /** The loader leaves out pictures that fail, for example when a phone is short of memory. Then complete is false. */
  private async load(name: string) {
    let complete = true;
    const manager = new THREE.LoadingManager(); manager.onError = () => { complete = false; };
    const { scene } = await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).loadAsync(`${BASE}${name}.glb`);
    return { scene, complete };
  }

  /** Loads a picture once. A cover that cannot be loaded gives null. */
  private picture(url: string) {
    let p = this.pictures.get(url);
    if (!p) {
      p = this.textures.loadAsync(url).then(finish, () => { this.pictures.delete(url); return null; }); this.pictures.set(url, p);
      if (this.pictures.size > 40) { const [old, t] = this.pictures.entries().next().value!; this.pictures.delete(old); t.then(x => x?.dispose()); }
    }
    return p;
  }

  /** A turntable is loaded and prepared once, however often it is chosen */
  private turntable(id: DeckId) {
    let t = this.turntables.get(id);
    if (!t) {
      t = Promise.all([this.model(id), this.textures.loadAsync(`${BASE}${id}-ao.webp`)]).then(([model, shade]) => {
        shade.flipY = false; shade.channel = 1;
        for (const part of model.children) part.traverse(o => {
          if (!(o instanceof THREE.Mesh)) return;
          const m = o.material as THREE.MeshPhysicalMaterial;
          o.castShadow = !m.transparent; o.receiveShadow = true;
          if (part.name === 'Deck' && !m.transparent) m.aoMap = shade;
          if (m.transparent) { m.depthWrite = false; m.side = THREE.FrontSide; }
          m.emissiveIntensity = Math.min(m.emissiveIntensity, 1.15);      // brighter would turn the colour into white
          for (const map of [m.map, m.normalMap]) if (map) map.anisotropy = 8;
          if (part.name.startsWith('Start')) o.userData.part = 'start';
          if (part.name === 'Arm') o.userData.part = 'arm';
        });
        return model;
      });
      this.turntables.set(id, t); t.catch(() => this.turntables.delete(id));
    }
    return t;
  }

  async setDeck(id: DeckId) {
    const request = ++this.deckRequest;
    const model = await this.turntable(id);
    if (this.stopped || request !== this.deckRequest) return;
    if (this.deck) this.scene.remove(this.deck);
    this.platter.clear(); this.arm.clear();
    this.arm.rotation.set(0, 0, 0); this.platter.rotation.set(0, 0, 0);
    this.platter.updateMatrixWorld(); this.arm.updateMatrixWorld();
    const deck = model.clone(true); this.scene.add(deck); deck.updateMatrixWorld(true);
    for (const part of [...deck.children]) {
      if (part.name === 'Platter') this.platter.attach(part);
      if (part.name === 'Arm') this.arm.attach(part);
    }
    this.arm.add(this.grip);
    this.deck = deck;
    this.glow[0].intensity = id === 'cyberpunk' ? 7 : id === 'neon' ? 8 : 0;
    this.glow[1].intensity = id === 'cyberpunk' ? 7 : id === 'neon' ? 7 : 0; this.glow[1].color.set(id === 'neon' ? 0x7a2cff : 0x18d8ff);
    this.refresh();
  }

  private async prepareRecord() {
    if (this.vinyl) return;
    const [model, normal, rough, scratches] = await Promise.all([this.model('record'), this.textures.loadAsync(BASE + 'groove-normal.png'), this.textures.loadAsync(BASE + 'groove-rough.png'), this.textures.loadAsync(BASE + 'scratches.webp')]);
    if (this.vinyl || this.stopped) return;
    // The groove pictures show one radius. This turns them so that they run from the spindle to the rim.
    for (const t of [normal, rough]) { t.matrixAutoUpdate = false; t.matrix.set(0, -1, 1, 1, 0, 0, 0, 0, 1); t.anisotropy = 16; }
    const find = (n: string) => model.getObjectByName(n) as THREE.Mesh;
    const take = (n: string) => { const o = find(n); o.updateWorldMatrix(true, false); const g = o.geometry.clone(); return { o, g }; };
    const v = take('Vinyl'), l = take('Label');
    this.vinyl = new THREE.Mesh(v.g, new THREE.MeshPhysicalMaterial({ roughness: 1, roughnessMap: rough, normalMap: normal, anisotropy: 0.9, specularIntensity: 1 }));
    this.label = new THREE.Mesh(l.g, new THREE.MeshStandardMaterial({ roughness: 0.62 }));
    this.wear = new THREE.Mesh(v.g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, transparent: true, opacity: 0, alphaMap: scratches, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    scratches.channel = 1; scratches.flipY = false;
    for (const [m, o] of [[this.vinyl, v.o], [this.label, l.o], [this.wear, v.o]] as const) { o.matrixWorld.decompose(m.position, m.quaternion, m.scale); m.receiveShadow = true; m.userData.part = 'record'; this.record.add(m); }
    this.vinyl.castShadow = true;
  }

  /** Puts a record on. A new cover lifts the old record off first. */
  async setRecord(pressing: PressingId, cover: string) {
    const request = pressing + cover; const newCover = !this.recordRequest.endsWith(cover) || !this.recordRequest;
    if (request === this.recordRequest) return;
    this.recordRequest = request;
    const art = pressing === 'splatter' || pressing === 'cosmic' ? this.picture(`${BASE}${pressing}.webp`) : pressing === 'picture' && cover ? this.picture(cover) : null;
    const [, label, face] = await Promise.all([this.prepareRecord(), cover ? this.picture(cover) : null, art]);
    if (this.stopped || request !== this.recordRequest) return;
    const change = () => { this.press(pressing, label ?? plainLabel(), face); this.wantLift = this.read().hasRecord ? 0 : 1; this.refresh(); };
    if (newCover && this.lift < 0.9 && !calm.matches) { this.wantLift = 1; this.onLifted = change; } else change();
    this.refresh();
  }

  private press(pressing: PressingId, label: THREE.Texture, face: THREE.Texture | null) {
    const m = this.vinyl.material;
    const colors: Record<PressingId, number> = { classic: 0x0a0a0b, clear: 0x2c3940, red: 0xb00d18, blue: 0x0b3fb5, picture: 0xffffff, gold: 0xe0a53e, splatter: 0xffffff, cosmic: 0xffffff };
    m.color.set(colors[pressing]);
    m.metalness = pressing === 'gold' ? 1 : 0;
    m.transparent = pressing === 'clear' || pressing === 'red' || pressing === 'blue'; m.opacity = pressing === 'clear' ? 0.5 : m.transparent ? 0.9 : 1;
    m.anisotropy = face || pressing === 'gold' ? 0.75 : 0.9; m.specularIntensity = pressing === 'clear' ? 1.6 : face ? 0.5 : 0.7;      // see-through material also fades its reflections
    const on = (t: THREE.Texture | null, channel: number, size: number) => {
      if (!t) return null;
      const c = t.clone(); c.channel = channel;
      const w = (t.image as HTMLImageElement).width || 1, h = (t.image as HTMLImageElement).height || 1, s = Math.min(w, h);   // covers that are not square are cut to the middle
      c.repeat.set((s / w) * size, (s / h) * size); c.offset.set(0.5 - c.repeat.x / 2, 0.5 - c.repeat.y / 2); c.needsUpdate = true; return c;
    };
    m.map?.dispose(); m.map = on(face, 1, 1); m.needsUpdate = true;
    const l = this.label.material; l.map?.dispose(); l.map = pressing === 'picture' && face ? on(face, 0, 0.335) : on(label, 0, 1);      // on a picture disc the label continues the picture
    l.needsUpdate = true;
  }

  setWear(amount: number) { this.wearAmount = amount; this.refresh(); }
  private wearAmount = 0;

  setLight(light: boolean) {
    const name = light ? 'light' : 'dark';
    this.rooms[name] ??= studio(this.renderer, light);
    this.scene.environment = this.rooms[name]; this.scene.environmentIntensity = light ? 0.85 : 0.95;
    this.key.intensity = light ? 2 : 1.7; this.table.material.opacity = light ? 0.5 : 0.85; this.renderer.toneMappingExposure = light ? 1.02 : 1.05;
    this.refresh();
  }

  /** The part of the window that is not covered by text and panels, in pixels from each side */
  setRegion(r: Region) { this.region = r; this.frameView(); }

  home = () => { this.view.wantTurn = 0; this.view.wantTilt = this.restTilt(); this.refresh(); };

  // ---------- camera ----------

  private restTilt() { return this.canvas.clientWidth < this.canvas.clientHeight ? 64 : 50; }

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); this.renderer.setSize(w, h, false);
    if (Math.abs(this.view.wantTurn) < 0.01) this.view.wantTilt = this.restTilt();
    this.frameView();
  }

  /** Finds the distance at which the turntable just fits into the free part of the window */
  private frameView() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    const r = this.region, fw = Math.max(80, w - r.left - r.right), fh = Math.max(80, h - r.top - r.bottom);
    this.camera.clearViewOffset(); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const p = new THREE.Vector3(); let near = 6, far = 70, box = { x0: 0, x1: 0, y0: 0, y1: 0 };
    for (let i = 0; i < 18; i++) {
      const d = (near + far) / 2; this.place(d, this.view.wantTurn, this.view.wantTilt); box = { x0: 9, x1: -9, y0: 9, y1: -9 };
      for (const x of [-2.3, 2.3]) for (const y of [-1.05, 0.45]) for (const z of [-1.95, 1.9]) {
        p.set(x, y, z).project(this.camera); box = { x0: Math.min(box.x0, p.x), x1: Math.max(box.x1, p.x), y0: Math.min(box.y0, p.y), y1: Math.max(box.y1, p.y) };
      }
      if ((box.x1 - box.x0) * w / 2 > fw || (box.y1 - box.y0) * h / 2 > fh) near = d; else far = d;
    }
    const cx = ((box.x0 + box.x1) / 2) * w / 2, cy = -((box.y0 + box.y1) / 2) * h / 2;
    const v = this.view; v.wantDistance = far; v.wantX = cx - (r.left - r.right) / 2; v.wantY = cy - (r.top - r.bottom) / 2;
    if (!v.distance || calm.matches) Object.assign(v, { distance: far, x: v.wantX, y: v.wantY });
    this.refresh();
  }

  private place(distance: number, turn: number, tilt: number) {
    const t = turn * RAD, e = tilt * RAD;
    this.camera.position.set(Math.sin(t) * Math.cos(e) * distance, Math.sin(e) * distance - 0.3, Math.cos(t) * Math.cos(e) * distance);
    this.camera.lookAt(0, -0.3, 0); this.camera.updateMatrixWorld();
  }

  // ---------- hands ----------

  private ray(e: PointerEvent) {
    const b = this.canvas.getBoundingClientRect(); const c = new THREE.Raycaster();
    c.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.camera); return c;
  }
  private partAt(e: PointerEvent): Part | null {
    const hits = this.ray(e).intersectObjects([this.arm, this.record, ...(this.deck ? [this.deck] : [])], true);
    return (hits.find(h => h.object.userData.part)?.object === hits[0]?.object ? hits[0]?.object.userData.part : null) ?? null;
  }
  /** The point on the table plane at this height, x to the right and y away from you */
  private onPlane(e: PointerEvent, height: number) {
    const p = new THREE.Vector3(); this.ray(e).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), p); return { x: p.x, y: -p.z };
  }
  private turnAt(e: PointerEvent) { const p = this.onPlane(e, RECORD.height); return Math.atan2(p.y - SPINDLE.y, p.x - SPINDLE.x) / RAD; }

  private down = (e: PointerEvent) => {
    if (e.button || this.drag) return;
    let part: Part | 'view' = this.partAt(e) ?? 'view';
    if ((part === 'record' || part === 'arm') && !this.read().hasRecord) part = 'view';
    this.drag = { part, x: e.clientX, y: e.clientY, angle: part === 'arm' ? this.armTurn - angleTo(...this.xy(e)) : this.turnAt(e), moved: false };
    if (part === 'arm') this.dragTurn = this.armTurn;
    this.canvas.setPointerCapture(e.pointerId); this.canvas.style.cursor = 'grabbing'; this.refresh();
  };
  private xy(e: PointerEvent): [number, number] { const p = this.onPlane(e, 0.36); return [p.x, p.y]; }

  private move = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) { this.canvas.style.cursor = { record: 'grab', arm: 'grab', start: 'pointer', none: '' }[this.partAt(e) ?? 'none']; return; }
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true;
    if (d.part === 'record') {
      const a = this.turnAt(e); let delta = a - d.angle; if (delta > 180) delta -= 360; if (delta < -180) delta += 360;
      d.angle = a; this.angle += delta; this.events.onScrub((-delta * 5000) / 360);        // records turn clockwise, one turn is five seconds
    } else if (d.part === 'arm') {
      this.dragTurn = Math.max(END - 1, Math.min(PARKED, angleTo(...this.xy(e)) + d.angle)); this.events.onNeedleMove(progressAt(this.dragTurn));
    } else if (d.part === 'view') {
      this.view.wantTurn = Math.max(-42, Math.min(42, this.view.wantTurn - e.movementX * 0.22)); this.view.wantTilt = Math.max(26, Math.min(88, this.view.wantTilt + e.movementY * 0.2));
    }
    this.refresh();
  };

  private up = (e: PointerEvent) => {
    const d = this.drag; if (!d) return;
    this.drag = null; this.canvas.style.cursor = '';
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (d.part === 'record') { if (d.moved) this.events.onScrubEnd(); }
    if (d.part === 'start' && e.type === 'pointerup' && this.partAt(e) === 'start') this.events.onStartStop();
    if (d.part === 'arm' && this.dragTurn !== null) {
      const at = progressAt(this.dragTurn); this.dragTurn = null; this.events.onNeedleMove(null);
      if (d.moved) { if (at === null) this.events.onPark(); else this.events.onNeedle(at); }
    }
    this.refresh();
  };

  // ---------- movement ----------

  private loop = (now: number) => {
    this.frame = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    const s = this.read(), v = this.view, quick = calm.matches;
    const settled = (a: number, b: number, e = 0.002) => Math.abs(a - b) < e;

    // Record on and off the platter
    const steady = settled(this.lift, this.wantLift, 0.01);
    this.lift = quick ? this.wantLift : ease(this.lift, this.wantLift, this.wantLift ? 7 : 5, dt); if (steady) this.lift = this.wantLift;
    if (steady && this.wantLift === 1 && this.onLifted) { const f = this.onLifted; this.onLifted = null; f(); }
    if (steady && !this.onLifted) this.wantLift = s.hasRecord ? 0 : 1;

    // Platter
    const holding = this.drag?.part === 'record';
    this.speed = holding ? 0 : ease(this.speed, s.isPlaying && !quick ? DEG_PER_MS * 1000 : 0, s.isPlaying ? 2.6 : 3.4, dt); if (this.speed < 0.3 && !s.isPlaying) this.speed = 0;
    this.angle -= this.speed * dt;

    // Arm: parked without a record, on the groove otherwise. Up while paused or being moved.
    const onRecord = s.hasRecord && this.wantLift === 0 && this.lift < 0.06;
    const turn = this.dragTurn ?? (onRecord ? angleAt(s.durationMs ? s.progressMs / s.durationMs : 0) : PARKED);
    const down = onRecord && s.isPlaying && this.dragTurn === null && Math.abs(this.armTurn - turn) < 0.4;
    const parked = turn === PARKED && settled(this.armTurn, PARKED, 0.6);
    this.armTurn = this.dragTurn ?? (quick ? turn : ease(this.armTurn, turn, 3.6, dt));
    const wantArm = down || parked ? 0 : LIFTED; this.armLift = quick ? wantArm : ease(this.armLift, wantArm, wantArm ? 9 : 4.5, dt);

    v.turn = quick ? v.wantTurn : ease(v.turn, v.wantTurn, 9, dt); v.tilt = quick ? v.wantTilt : ease(v.tilt, v.wantTilt, 9, dt);
    const zooming = !settled(v.distance, v.wantDistance, 0.01) || !settled(v.x, v.wantX, 0.3) || !settled(v.y, v.wantY, 0.3);
    v.distance = ease(v.distance, v.wantDistance, 7, dt); v.x = ease(v.x, v.wantX, 7, dt); v.y = ease(v.y, v.wantY, 7, dt);
    const busy = zooming || this.speed > 0 || !steady || !!this.drag || !settled(this.armTurn, turn, 0.01) || !settled(this.armLift, wantArm, 0.01) || !settled(v.turn, v.wantTurn, 0.01) || !settled(v.tilt, v.wantTilt, 0.01);
    if (!busy && this.wake <= 0) return;                // nothing moves, so the graphics chip can rest
    if (!busy) this.wake--;

    this.platter.rotation.y = this.angle * RAD;
    const off = this.lift * this.lift * (3 - 2 * this.lift);
    this.record.position.set(SPINDLE.x - off * 0.9, RECORD.height + off * 3.4, -SPINDLE.y - off * 1.6);
    this.record.rotation.set(off * -0.7, this.angle * RAD, 0.0016, 'XYZ'); this.record.visible = this.lift < 0.995 && !!this.vinyl;
    if (this.vinyl) { const fade = 1 - Math.max(0, off - 0.55) / 0.45; this.record.scale.setScalar(0.7 + 0.3 * fade); this.wear.material.opacity = this.wearAmount * 0.5; this.wear.visible = this.wearAmount > 0.01; }
    this.arm.rotation.set(-this.armLift * RAD, this.armTurn * RAD, 0);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.camera.setViewOffset(w, h, v.x, v.y, w, h); this.place(v.distance, v.turn, v.tilt);
    this.renderer.render(this.scene, this.camera);
  };
}
