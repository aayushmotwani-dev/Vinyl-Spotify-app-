import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { ARM, DEG_PER_MS, END, PARKED, PIVOT, PIVOT_HEIGHT, RECORD, SPINDLE, angleAt, angleTo, progressAt } from './geometry';
import { spaceControls } from './layout';
import { Screen } from './screen';
import { time } from '../format';
import { sounds } from '../sounds';
import type { DeckId, PressingId, Speed } from '../options';

export interface PlayerState {
  isPlaying: boolean; progressMs: number; durationMs: number; hasRecord: boolean;
  title: string; speed: Speed;
  /** 0 to 1 */
  volume: number; wear: number; shuffle: boolean;
}
/** Everything on a turntable that can be pressed, turned or pushed. The parts in the models have the same names. */
export type Control = 'Start' | 'Volume' | 'VolumeKnob' | 'Speed33' | 'Speed45' | 'Speed78' | 'Lamp' | 'Needlelight' | 'Shuffle' | 'Lever' | 'Wear' | 'Previous' | 'Next';
export type Part = 'record' | 'arm' | Control;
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
  /** value is given for things that are pushed or turned, from 0 to 1 */
  onControl: (control: Control, value?: number) => void;
  /** What is under the pointer, to show its name */
  onPoint: (part: Part | null, x: number, y: number) => void;
}
export interface Region { left: number; top: number; right: number; bottom: number }

const RAD = Math.PI / 180;
const BASE = import.meta.env.BASE_URL + 'decks/';
const LIFTED = 3.4;
const SLIDES = ['Volume', 'VolumeKnob', 'Wear'];
const CONTROLS = ['Start', 'Volume', 'VolumeKnob', 'Speed33', 'Speed45', 'Speed78', 'Lamp', 'Needlelight', 'Shuffle', 'Lever', 'Wear', 'Previous', 'Next'];
/** Speed of the platter compared to 33 1/3 */
const SPEEDS: Record<Speed, number> = { 33: 1, 45: 1.35, 78: 2.34 };
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

/** The lever lifts around this line, square to the way it points */
const LEVER_AXIS = new THREE.Vector3(0.232, 0, -0.19).normalize();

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
  panel(34, 12, 0, -9, 15, light ? 1.5 : 0.75, 0xfff3e4);          // the table in front, seen in the metal of the front
  panel(11, 6, 8, 12, -9, light ? 3 : 2.1, 0xfff6ea);
  panel(12, 9, 2, 15, -3, light ? 2 : 1.1);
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

/** Damage in three stages: hairlines, then scuffs, then deep scratches */
function damage(map: THREE.Texture, channel: number) {
  const amount = { value: 0 };
  map.channel = channel; map.flipY = false; map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ roughness: 0.42, transparent: true, alphaMap: map, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  material.onBeforeCompile = shader => {
    shader.uniforms.wear = amount;
    shader.fragmentShader = 'uniform float wear;\n' + shader.fragmentShader.replace('#include <alphamap_fragment>', `
      vec3 marks = texture2D(alphaMap, vAlphaMapUv).rgb;
      diffuseColor.a *= clamp(marks.r * smoothstep(0.0, 0.2, wear) + marks.g * smoothstep(0.15, 0.6, wear) + marks.b * smoothstep(0.5, 1.0, wear), 0.0, 1.0);`);
  };
  return { material, amount };
}

/** A part of the turntable that moves, turning around its own axle */
interface Moving { group: THREE.Group; home: THREE.Vector3; travel: number; front: boolean; value: number }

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
  private marks: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; amount: { value: number } }[] = [];
  private moving = new Map<string, Moving>();
  private lamps: { material: THREE.MeshStandardMaterial; name: string; color: THREE.Color }[] = [];
  private screens: Screen[] = [];
  private needleLight = new THREE.PointLight(0xffd9a0, 0, 1.5);
  private lit = false;
  private bright = false;
  private lastState = '';
  private rooms: Partial<Record<'dark' | 'light', THREE.Texture>> = {};
  private textures = new THREE.TextureLoader().setCrossOrigin('anonymous');
  private models = new Map<string, Promise<THREE.Object3D>>();
  private turntables = new Map<DeckId, Promise<THREE.Object3D>>();
  /** A wider, invisible sleeve makes the thin arm easy to grab, also with a finger */
  private grip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 1.5), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  private pictures = new Map<string, Promise<THREE.Texture | null>>();

  private region: Region = { left: 0, top: 0, right: 0, bottom: 0 };
  private view = { turn: 0, tilt: 52, wantTurn: 0, wantTilt: 52, distance: 0, x: 0, y: 0, wantDistance: 14, wantX: 0, wantY: 0 };
  /** Where the whole turntable just fits. zoom 1 is that, 0.3 is close. */
  private fit = { distance: 14, x: 0, y: 0 };
  private zoom = 1;
  private pan = { x: 0, y: 0 };
  private fingers = new Map<number, { x: number; y: number }>();
  private angle = 0;
  private speed = 0;                   // degrees a second, below 0 is backwards
  private flung = 0;                   // seconds since the record was let go or wound, while it is not back at its speed
  private hand = 0;
  private scratched = false;
  private armTurn = PARKED;
  private armLift = 0;
  private lift = 0;                    // how far the record is off the platter, 0 to 1
  private wantLift = 1;
  private onLifted: (() => void) | null = null;
  private drag: { part: Part | 'view'; x: number; y: number; angle: number; moved: boolean; value: number } | null = null;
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
    this.scene.add(this.key, ...this.glow, this.table, this.platter, this.record, this.arm, this.needleLight);

    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(canvas);
    canvas.addEventListener('pointerdown', this.down); canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up); canvas.addEventListener('pointercancel', this.up); canvas.addEventListener('dblclick', this.home); canvas.addEventListener('wheel', this.wheel, { passive: false }); canvas.addEventListener('pointerleave', this.leave);
    this.frame = requestAnimationFrame(this.loop);
  }

  dispose() {
    this.stopped = true; cancelAnimationFrame(this.frame); this.observer.disconnect();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.down); c.removeEventListener('pointermove', this.move); c.removeEventListener('pointerup', this.up); c.removeEventListener('pointercancel', this.up); c.removeEventListener('dblclick', this.home); c.removeEventListener('wheel', this.wheel); c.removeEventListener('pointerleave', this.leave);
    sounds.scratch(0, 0); this.screens.forEach(x => x.dispose());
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
        spaceControls(model, id);
        shade.flipY = false; shade.channel = 1;
        for (const part of model.children) part.traverse(o => {
          if (!(o instanceof THREE.Mesh)) return;
          // The shadow picture only fits the base. The other parts share its materials, so they get their own copy.
          if (part.name !== 'Deck') { const own = (o.material as THREE.MeshStandardMaterial).clone(); own.aoMap = null; o.material = own; }
          const m = o.material as THREE.MeshPhysicalMaterial;
          o.castShadow = !m.transparent; o.receiveShadow = true;
          if (part.name === 'Deck' && !m.transparent) m.aoMap = shade;
          // Frosted key faces need to mask the electronics below their labels.
          if (id === 'transparent' && (part.name === 'Start' || part.name.startsWith('Speed')) && m.transparent) {
            m.transparent = false; m.opacity = 1; m.depthWrite = true;
          }
          if (m.transparent) { m.depthWrite = false; m.side = THREE.FrontSide; }
          m.emissiveIntensity = Math.min(m.emissiveIntensity, 1.15);      // brighter would turn the colour into white
          for (const map of [m.map, m.normalMap]) if (map) map.anisotropy = 8;
          const control = part.name.replace('Mark', '');
          if (CONTROLS.includes(control)) o.userData.part = control;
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
    this.moving.clear(); this.lamps.forEach(l => l.material.dispose()); this.lamps = []; this.screens.forEach(x => x.dispose()); this.screens = [];
    for (const part of [...deck.children]) {
      const { origin, travel = 0, style, ink } = part.userData as { origin?: number[]; travel?: number; style?: string; ink?: string };
      if (part.name === 'Platter') this.platter.attach(part);
      else if (part.name === 'Arm') this.arm.attach(part);
      else if (part.name === 'Screen') part.traverse(o => { if (o instanceof THREE.Mesh) this.screens.push(new Screen(o, style ?? 'text', ink ?? '#fff')); });
      else if (part.name.startsWith('Led')) part.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        const material = (o.material as THREE.MeshStandardMaterial).clone(); o.material = material; this.lamps.push({ material, name: part.name.slice(3), color: material.color.clone() });
      });
      else if (part.name !== 'Deck' && origin) {
        // Compressing the model moves the zero point of each part, so the axle comes with it as numbers
        const group = new THREE.Group(); group.position.set(origin[0], origin[2], -origin[1]); deck.add(group); group.updateMatrixWorld(true); group.attach(part);
        this.moving.set(part.name, { group, home: group.position.clone(), travel, front: part.name.startsWith('Needle') && part.name !== 'Needlelight', value: NaN });
      }
    }
    this.lastState = '';
    this.arm.add(this.grip);
    this.deck = deck;
    this.glow[0].intensity = id === 'cyberpunk' ? 7 : id === 'neon' ? 8 : 0;
    this.glow[1].intensity = id === 'cyberpunk' ? 7 : id === 'neon' ? 7 : 0; this.glow[1].color.set(id === 'neon' ? 0x7a2cff : 0x18d8ff);
    this.refresh();
  }

  private async prepareRecord() {
    if (this.vinyl) return;
    const [model, normal, rough, scratches, torn] = await Promise.all([this.model('record'), this.textures.loadAsync(BASE + 'groove-normal.png'), this.textures.loadAsync(BASE + 'groove-rough.png'), this.textures.loadAsync(BASE + 'wear.webp'), this.textures.loadAsync(BASE + 'wear-label.webp')]);
    if (this.vinyl || this.stopped) return;
    // The groove pictures show one radius. This turns them so that they run from the spindle to the rim.
    for (const t of [normal, rough]) { t.matrixAutoUpdate = false; t.matrix.set(0, -1, 1, 1, 0, 0, 0, 0, 1); t.anisotropy = 16; }
    const find = (n: string) => model.getObjectByName(n) as THREE.Mesh;
    const take = (n: string) => { const o = find(n); o.updateWorldMatrix(true, false); const g = o.geometry.clone(); return { o, g }; };
    const v = take('Vinyl'), l = take('Label');
    this.vinyl = new THREE.Mesh(v.g, new THREE.MeshPhysicalMaterial({ roughness: 1, roughnessMap: rough, normalMap: normal, anisotropy: 0.9, specularIntensity: 1 }));
    this.label = new THREE.Mesh(l.g, new THREE.MeshStandardMaterial({ roughness: 0.62 }));
    this.marks = [[v.g, damage(scratches, 1)] as const, [l.g, damage(torn, 0)] as const].map(([g, d]) => ({ mesh: new THREE.Mesh(g, d.material), amount: d.amount }));
    for (const [m, o] of [[this.vinyl, v.o], [this.label, l.o], [this.marks[0].mesh, v.o], [this.marks[1].mesh, l.o]] as const) { o.matrixWorld.decompose(m.position, m.quaternion, m.scale); m.receiveShadow = true; m.userData.part = 'record'; this.record.add(m); }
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
    // Scratches are light on dark vinyl and dark on light vinyl
    this.marks[0].mesh.material.color.set(pressing === 'gold' ? 0x3a2408 : pressing === 'splatter' ? 0x3c4148 : 0xe6e9ee); this.marks[0].mesh.material.opacity = pressing === 'splatter' ? 0.7 : 0.85;
    m.map?.dispose(); m.map = on(face, 1, 1); m.needsUpdate = true;
    const l = this.label.material; l.map?.dispose(); l.map = pressing === 'picture' && face ? on(face, 0, 0.335) : on(label, 0, 1);      // on a picture disc the label continues the picture
    l.needsUpdate = true;
  }

  setLight(light: boolean) {
    const name = light ? 'light' : 'dark'; this.bright = light;
    this.rooms[name] ??= studio(this.renderer, light);
    this.scene.environment = this.rooms[name]; this.scene.environmentIntensity = light ? 0.85 : 0.95;
    this.key.intensity = light ? 2 : 1.7; this.table.material.opacity = light ? 0.5 : 0.85; this.renderer.toneMappingExposure = light ? 1.02 : 1.05;
    this.refresh();
  }

  /** The part of the window that is not covered by text and panels, in pixels from each side */
  setRegion(r: Region) { this.region = r; this.frameView(); }

  /** Back to the middle, straight and at full size */
  home = () => { this.zoom = 1; this.pan = { x: 0, y: 0 }; this.view.wantTurn = 0; this.view.wantTilt = this.restTilt(); this.frameView(); };

  /** The record is wound forwards or backwards for a moment, for the next or the previous song */
  wind(direction: 1 | -1) { if (this.read().hasRecord && !calm.matches) { this.speed = direction * 1100; this.flung = 0.01; this.refresh(); } }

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
    this.fit = { distance: far, x: cx - (r.left - r.right) / 2, y: cy - (r.top - r.bottom) / 2 };
    this.applyZoom();
  }

  private applyZoom() {
    const v = this.view, near = 1 / this.zoom, w = this.canvas.clientWidth, h = this.canvas.clientHeight, far = (near - 1) * 0.5;
    this.pan.x = Math.max(-w * far, Math.min(w * far, this.pan.x)); this.pan.y = Math.max(-h * far, Math.min(h * far, this.pan.y));
    v.wantDistance = this.fit.distance * this.zoom; v.wantX = this.fit.x + this.pan.x; v.wantY = this.fit.y + this.pan.y;
    if (!v.distance || calm.matches) Object.assign(v, { distance: v.wantDistance, x: v.wantX, y: v.wantY });
    this.refresh();
  }

  /** Comes closer to the point under the pointer, like a map */
  private zoomAt(x: number, y: number, by: number) {
    const zoom = Math.max(0.28, Math.min(1, this.zoom * by)), k = this.zoom / zoom, b = this.canvas.getBoundingClientRect(); if (zoom === this.zoom) return;
    const px = x - b.left - b.width / 2, py = y - b.top - b.height / 2;
    this.pan.x = (px + this.fit.x + this.pan.x) * k - px - this.fit.x; this.pan.y = (py + this.fit.y + this.pan.y) * k - py - this.fit.y; this.zoom = zoom;
    if (zoom === 1) this.pan = { x: 0, y: 0 };
    this.applyZoom();
  }

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const part = this.partAt(e), step = Math.sign(e.deltaY) * -0.04;
    if (part && SLIDES.includes(part)) { this.events.onControl(part as Control, Math.max(0, Math.min(1, this.valueOf(part) + step))); return; }
    this.zoomAt(e.clientX, e.clientY, Math.exp(Math.max(-80, Math.min(80, e.deltaY)) * 0.0022));
  };

  private place(distance: number, turn: number, tilt: number) {
    const t = turn * RAD, e = tilt * RAD;
    this.camera.position.set(Math.sin(t) * Math.cos(e) * distance, Math.sin(e) * distance - 0.3, Math.cos(t) * Math.cos(e) * distance);
    this.camera.lookAt(0, -0.3, 0); this.camera.updateMatrixWorld();
  }

  // ---------- hands ----------

  private ray(e: MouseEvent) {
    const b = this.canvas.getBoundingClientRect(); const c = new THREE.Raycaster();
    c.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.camera); return c;
  }

  private partAt(e: MouseEvent): Part | null {
    const hit = this.ray(e).intersectObjects([this.arm, this.record, ...(this.deck ? [this.deck] : [])], true)[0]?.object.userData.part as Part | undefined;
    if (hit && hit !== 'record' && hit !== 'arm') return hit;
    // Small knobs can also be hit a little beside them, with a finger more than with a mouse
    const b = this.canvas.getBoundingClientRect(), p = new THREE.Vector3(); let best: Part | null = null, near = hit ? 0 : (e as PointerEvent).pointerType === 'touch' ? 24 : 6;
    for (const [name, m] of this.moving) {
      if (!CONTROLS.includes(name)) continue;
      m.group.getWorldPosition(p); p.y += 0.06; p.project(this.camera);
      const d = Math.hypot(((p.x + 1) / 2) * b.width + b.left - e.clientX, ((1 - p.y) / 2) * b.height + b.top - e.clientY);
      if (d < near) { near = d; best = name as Part; }
    }
    return best ?? hit ?? null;
  }
  /** The point on the table plane at this height, x to the right and y away from you */
  private onPlane(e: PointerEvent, height: number) {
    const p = new THREE.Vector3(); this.ray(e).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), p); return { x: p.x, y: -p.z };
  }
  private turnAt(e: PointerEvent) { const p = this.onPlane(e, RECORD.height); return Math.atan2(p.y - SPINDLE.y, p.x - SPINDLE.x) / RAD; }
  private valueOf(part: Part) { const s = this.read(); return part === 'Wear' ? s.wear : s.volume; }

  private down = (e: PointerEvent) => {
    if (e.button) return;
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.fingers.size === 2) { this.drop(); this.canvas.setPointerCapture(e.pointerId); return; }      // two fingers move and zoom
    if (this.drag || this.fingers.size > 2) return;
    let part: Part | 'view' = this.partAt(e) ?? 'view';
    if ((part === 'record' || part === 'arm') && !this.read().hasRecord) part = 'view';
    const angle = part === 'arm' ? this.armTurn - angleTo(...this.xy(e)) : part === 'Volume' ? this.onPlane(e, 0.08).y : this.turnAt(e);
    this.drag = { part, x: e.clientX, y: e.clientY, angle, moved: false, value: this.valueOf(part as Part) };
    if (part === 'arm') this.dragTurn = this.armTurn;
    if (part === 'record') this.hand = 0;
    if (part !== 'view') this.events.onPoint(part, e.clientX, e.clientY);
    this.canvas.setPointerCapture(e.pointerId); this.canvas.style.cursor = part === 'view' || part === 'record' || part === 'arm' || SLIDES.includes(part) ? 'grabbing' : 'pointer'; this.refresh();
  };
  private xy(e: PointerEvent): [number, number] { const p = this.onPlane(e, 0.36); return [p.x, p.y]; }

  /** Lets go of whatever was held, without doing anything */
  private drop() {
    const d = this.drag; this.drag = null; this.dragTurn = null;
    if (d?.part === 'record') this.events.onScrubEnd();
    if (d?.part === 'arm') this.events.onNeedleMove(null);
  }

  private move = (e: PointerEvent) => {
    const before = this.fingers.get(e.pointerId);
    if (before && this.fingers.size === 2) {
      const other = [...this.fingers].find(([id]) => id !== e.pointerId)![1];
      const was = Math.hypot(before.x - other.x, before.y - other.y), is = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.pan.x -= (e.clientX - before.x) / 2; this.pan.y -= (e.clientY - before.y) / 2;
      if (is > 10) this.zoomAt((e.clientX + other.x) / 2, (e.clientY + other.y) / 2, was / is);
      this.applyZoom(); return;
    }
    const d = this.drag;
    if (!d) {
      if (e.pointerType === 'touch') return;
      const part = this.partAt(e); this.canvas.style.cursor = !part ? '' : part === 'record' || part === 'arm' || SLIDES.includes(part) ? 'grab' : 'pointer'; this.events.onPoint(part, e.clientX, e.clientY); return;
    }
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true;
    if (d.part === 'record') {
      const a = this.turnAt(e); let delta = a - d.angle; if (delta > 180) delta -= 360; if (delta < -180) delta += 360;
      d.angle = a; this.angle += delta; this.hand -= delta; this.events.onScrub((-delta * 5000) / 360);        // records turn clockwise, one turn is five seconds
    } else if (d.part === 'arm') {
      this.dragTurn = Math.max(END - 1, Math.min(PARKED, angleTo(...this.xy(e)) + d.angle)); this.events.onNeedleMove(progressAt(this.dragTurn));
    } else if (d.part === 'view') {
      this.view.wantTurn = Math.max(-60, Math.min(60, this.view.wantTurn - e.movementX * 0.22)); this.view.wantTilt = Math.max(14, Math.min(89, this.view.wantTilt + e.movementY * 0.2));
    } else if (SLIDES.includes(d.part)) {
      const by = d.part === 'Volume' ? (this.onPlane(e, 0.08).y - d.angle) / (2 * (this.moving.get('Volume')?.travel || 0.5)) : (e.clientX - d.x - (e.clientY - d.y)) / 150;
      this.events.onControl(d.part as Control, Math.max(0, Math.min(1, d.value + by))); this.events.onPoint(d.part, e.clientX, e.clientY);
    }
    this.refresh();
  };

  private up = (e: PointerEvent) => {
    this.fingers.delete(e.pointerId);
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    const d = this.drag; if (!d) return;
    this.drag = null; this.canvas.style.cursor = '';
    if (e.pointerType === 'touch') this.events.onPoint(null, 0, 0);
    if (d.part === 'record') { this.flung = d.moved ? 0.01 : 0; if (d.moved) this.events.onScrubEnd(); }
    else if (d.part === 'arm') {
      const at = progressAt(this.dragTurn ?? this.armTurn); this.dragTurn = null; this.events.onNeedleMove(null);
      if (d.moved && e.type === 'pointerup') { if (at === null) this.events.onPark(); else this.events.onNeedle(at); }
    } else if (d.part !== 'view' && !SLIDES.includes(d.part) && e.type === 'pointerup' && this.partAt(e) === d.part) {
      sounds.click(d.part === 'Start' || d.part === 'Lever');
      if (d.part === 'Needlelight') this.lit = !this.lit; else this.events.onControl(d.part as Control);
    }
    this.refresh();
  };
  private leave = () => { if (!this.drag) this.events.onPoint(null, 0, 0); };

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
    const holding = this.drag?.part === 'record', normal = DEG_PER_MS * 1000 * SPEEDS[s.speed], motor = s.isPlaying && !quick ? normal : 0;
    if (holding) { this.speed = ease(this.speed, dt ? this.hand / dt : 0, 28, dt); this.hand = 0; }        // how fast the hand turns it
    else {
      this.speed = ease(this.speed, motor, this.flung ? 3.2 : s.isPlaying ? 2.6 : 3.4, dt); if (Math.abs(this.speed - motor) < 0.3) this.speed = motor;
      this.angle -= this.speed * dt;
      if (this.flung && (Math.abs(this.speed - motor) < 12 || (this.flung += dt) > 2.5)) this.flung = 0;
    }
    const scratching = holding || this.flung > 0; if (scratching || this.scratched) sounds.scratch(this.speed / normal, holding ? 1 : scratching ? 0.55 * Math.min(1, Math.abs(this.speed - motor) / 200) : 0); this.scratched = scratching;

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
    const state = [s.isPlaying, s.hasRecord, s.title, s.speed, s.volume, s.wear, s.shuffle, this.lit, this.drag?.part].join(); if (state !== this.lastState) { this.lastState = state; this.wake = 45; }
    const busy = zooming || this.speed !== 0 || !steady || !!this.drag || !settled(this.armTurn, turn, 0.01) || !settled(this.armLift, wantArm, 0.01) || !settled(v.turn, v.wantTurn, 0.01) || !settled(v.tilt, v.wantTilt, 0.01);
    if (!busy && this.wake <= 0) return;                // nothing moves, so the graphics chip can rest
    if (!busy) this.wake--;

    this.platter.rotation.y = this.angle * RAD;
    const off = this.lift * this.lift * (3 - 2 * this.lift);
    this.record.position.set(SPINDLE.x - off * 0.9, RECORD.height + off * 3.4, -SPINDLE.y - off * 1.6);
    this.record.rotation.set(off * -0.7, this.angle * RAD, 0.0016, 'XYZ'); this.record.visible = this.lift < 0.995 && !!this.vinyl;
    if (this.vinyl) { const fade = 1 - Math.max(0, off - 0.55) / 0.45; this.record.scale.setScalar(0.7 + 0.3 * fade); this.showWear(s.wear); }
    this.moveParts(s, now, dt, down);
    this.arm.rotation.set(-this.armLift * RAD, this.armTurn * RAD, 0);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.camera.setViewOffset(w, h, v.x, v.y, w, h); this.place(v.distance, v.turn, v.tilt);
    this.renderer.render(this.scene, this.camera);
  };

  private showWear(wear: number) {
    for (const m of this.marks) { m.amount.value = wear; m.mesh.visible = wear > 0.005; }
    this.vinyl.material.roughness = 1 + wear * 0.9;                 // a worn groove no longer shines
  }

  /** Puts every knob, key, lamp and display where it belongs */
  private moveParts(s: PlayerState, now: number, dt: number, down: boolean) {
    const held = this.drag?.part, up = this.armLift / LIFTED;
    const to = (name: string, want: number) => { const m = this.moving.get(name); if (!m) return null; m.value = Number.isNaN(m.value) || calm.matches ? want : ease(m.value, want, 16, dt); return m; };
    const slide = to('Volume', s.volume); if (slide) slide.group.position.z = slide.home.z - slide.travel * (2 * slide.value - 1);
    for (const [name, value] of [['VolumeKnob', s.volume], ['Wear', s.wear]] as const) { const m = to(name, value); if (m) m.group.rotation.y = (135 - 270 * m.value) * RAD; }
    const lamp = to('Lamp', this.bright ? 1 : 0); if (lamp) lamp.group.rotation.y = (45 - 90 * lamp.value) * RAD;
    const dial = this.moving.has('Previous') ? null : to('Shuffle', s.shuffle ? 1 : 0); if (dial) dial.group.rotation.y = (60 - 120 * dial.value) * RAD;
    for (const name of ['Start', 'Speed33', 'Speed45', 'Speed78', 'Previous', 'Next', ...(dial ? [] : ['Shuffle'])]) {
      const on = name === `Speed${s.speed}` || (name === 'Shuffle' && s.shuffle), m = to(name, held === name ? 0.026 : on ? 0.014 : 0); if (m) m.group.position.y = m.home.y - m.value;
      if (name === 'Start' && m) { const mark = this.moving.get('StartMark'); if (mark) mark.group.position.y = mark.home.y - m.value; }
    }
    const lever = to('Lever', up); if (lever) lever.group.quaternion.setFromAxisAngle(LEVER_AXIS, lever.value * 34 * RAD);
    const bar = this.moving.get('Lift'); if (bar) bar.group.position.y = bar.home.y + up * 0.034;
    const light = to('Needlelight', this.lit ? 1 : 0); if (light) light.group.position.y = light.home.y - 0.09 + light.value * 0.09;
    this.needleLight.intensity = light && this.lit ? 1.6 : 0; this.needleLight.position.set(PIVOT.x + Math.sin(this.armTurn * RAD) * -ARM * 0.98 + 0.25, 0.62, -PIVOT.y + Math.cos(this.armTurn * RAD) * ARM * 0.98 + 0.2);

    const t = now / 1000, beat = (k: number) => (down ? Math.max(0.04, Math.min(1, (0.46 + 0.30 * Math.sin(t * (5.1 + k * 0.37) + k * 2.1) + 0.24 * Math.sin(t * (11.7 - k * 0.21) + k)) * (0.35 + 0.65 * s.volume))) : 0);
    for (const n of [1, 2]) { const m = to(`Needle${n}`, beat(n)); if (m) m.group.rotation.z = (46 - 82 * m.value) * RAD; }
    for (const l of this.lamps) { const on = /^\d/.test(l.name) ? l.name === String(s.speed) : s.isPlaying; l.material.emissiveIntensity = on ? 1.15 : 0; l.material.color.copy(l.color).multiplyScalar(on ? 1 : 0.22); }
    for (const x of this.screens) x.draw(s.hasRecord ? s.title : 'Pick a record', time(s.hasRecord ? s.progressMs : 0), Array.from({ length: 48 }, (_, k) => Math.round(beat(k % 13 + k * 0.31) * 5) / 5), down);
  }
}
