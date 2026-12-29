import * as THREE from 'three';

/** A small display on a turntable: the song and its time, or bars that move with it */
export class Screen {
  private canvas = document.createElement('canvas');
  private texture = new THREE.CanvasTexture(this.canvas);
  private shown = '';
  private mesh: THREE.Mesh;
  private bars: boolean;
  private ink: string;

  constructor(mesh: THREE.Mesh, style: string, ink: string) {
    this.mesh = mesh; this.bars = style === 'bars'; this.ink = ink;
    // The picture is laid over the glass from corner to corner, whether it lies flat or stands at the front
    mesh.updateWorldMatrix(true, false);
    const p = mesh.geometry.attributes.position, v = new THREE.Vector3(), box = new THREE.Box3(), all: THREE.Vector3[] = [];
    for (let i = 0; i < p.count; i++) { all.push(v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).clone()); box.expandByPoint(all[i]); }
    const size = box.getSize(new THREE.Vector3()), front = size.y > size.z, high = front ? size.y : size.z;
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(all.flatMap(a => [(a.x - box.min.x) / size.x, front ? (box.max.y - a.y) / high : (a.z - box.min.z) / high]), 2));
    this.canvas.width = 1024; this.canvas.height = Math.round((1024 * high) / size.x);
    this.texture.flipY = false; this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
    mesh.material = new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.16, clearcoat: 1, emissive: 0xffffff, emissiveMap: this.texture, emissiveIntensity: 1 });
  }

  draw(title: string, clock: string, levels: number[], playing: boolean) {
    const key = this.bars ? (playing ? levels.join() : title) : title + clock + playing;
    if (key === this.shown) return;
    this.shown = key;
    const { width: w, height: h } = this.canvas, g = this.canvas.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = this.ink;
    if (this.bars) {
      const n = levels.length, step = w / n;
      levels.forEach((l, i) => { const rows = Math.max(1, Math.round(l * 5)); for (let r = 0; r < 5; r++) { g.globalAlpha = r < rows ? 1 : 0.1; g.fillRect(i * step + 3, h - (r + 1) * (h / 5) + 2, step - 6, h / 5 - 3); } });
      g.globalAlpha = 1;
    } else {
      const size = h * 0.46; g.textBaseline = 'middle'; g.font = `500 ${size}px "Geist Mono Variable", monospace`;
      const right = g.measureText(clock).width; g.fillText(clock, w - right - h * 0.22, h * 0.53);
      g.font = `500 ${size}px "Geist Variable", sans-serif`; let text = title; const room = w - right - h * 0.95;
      while (text.length > 1 && g.measureText(text).width > room) text = text.slice(0, -2).trimEnd() + '…';
      g.fillText(text, h * 0.24, h * 0.53);
    }
    this.texture.needsUpdate = true;
  }

  dispose() { this.texture.dispose(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
