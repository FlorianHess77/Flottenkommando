import * as THREE from 'three';

/**
 * Flaches Band auf dem Wasser (Vorschaulinie für Kurs, Torpedolauf usw.).
 * Breite in Bildschirmpixeln: wird pro Frame an die Kameraentfernung angepasst.
 */
export class PathRibbon {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat: THREE.MeshBasicMaterial;
  private pts: { x: number; z: number }[] = [];
  private lastWidth = -1;
  private dashed: boolean;

  constructor(color: number, opacity = 0.9, dashed = false, private readonly pixelWidth = 4) {
    this.dashed = dashed;
    this.mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, vertexColors: true,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  setColor(color: number, opacity?: number): void {
    this.mat.color.setHex(color);
    if (opacity !== undefined) this.mat.opacity = opacity;
  }

  /** Punkte in Three.js-Weltkoordinaten (x, z). Unveränderte Punkte lösen keinen Neuaufbau aus. */
  setPoints(points: { x: number; z: number }[]): void {
    if (samePoints(points, this.pts)) return;
    this.pts = points;
    this.lastWidth = -1;
  }

  private cap = 0;
  private posAttr: THREE.BufferAttribute | null = null;
  private colAttr: THREE.BufferAttribute | null = null;

  /** Puffer nur bei Bedarf vergrößern; sonst werden sie in place beschrieben (kein GPU-Leck). */
  private ensure(n: number): void {
    if (n <= this.cap) return;
    this.cap = Math.max(n, this.cap * 2, 8);
    this.geo.dispose();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(this.cap * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(new Float32Array(this.cap * 8), 4).setUsage(THREE.DynamicDrawUsage);
    const idx = new Uint32Array((this.cap - 1) * 6);
    for (let i = 0; i < this.cap - 1; i++) {
      const k = i * 2;
      idx.set([k, k + 1, k + 2, k + 1, k + 3, k + 2], i * 6);
    }
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('color', this.colAttr);
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }

  update(camera: THREE.PerspectiveCamera): void {
    const n = this.pts.length;
    this.mesh.visible = n >= 2;
    if (n < 2) return;
    // Breite anhand der Entfernung zur Bahnmitte
    const mid = this.pts[Math.floor(n / 2)]!;
    const cp = camera.position;
    const d = Math.hypot(cp.x - mid.x, cp.y, cp.z - mid.z);
    const pxScale = (Math.tan((camera.fov * Math.PI) / 360) * 2) / (window.innerHeight || 1);
    const w = Math.max(1.5, d * pxScale * this.pixelWidth);
    if (Math.abs(w - this.lastWidth) / Math.max(w, 1e-3) < 0.08) return;
    this.lastWidth = w;
    this.ensure(n);
    const pos = this.posAttr!.array as Float32Array;
    const col = this.colAttr!.array as Float32Array;
    let dist = 0;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i]!;
      const a = this.pts[Math.max(0, i - 1)]!;
      const b = this.pts[Math.min(n - 1, i + 1)]!;
      let dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      if (i > 0) dist += Math.hypot(p.x - a.x, p.z - a.z);
      const nx = -dz * w / 2, nz = dx * w / 2;
      const o = i * 6;
      pos[o] = p.x + nx; pos[o + 1] = 1.2; pos[o + 2] = p.z + nz;
      pos[o + 3] = p.x - nx; pos[o + 4] = 1.2; pos[o + 5] = p.z - nz;
      const on = !this.dashed || Math.floor(dist / (w * 6)) % 2 === 0 ? 1 : 0;
      const c = i * 8;
      col[c] = 1; col[c + 1] = 1; col[c + 2] = 1; col[c + 3] = on;
      col[c + 4] = 1; col[c + 5] = 1; col[c + 6] = 1; col[c + 7] = on;
    }
    this.posAttr!.needsUpdate = true;
    this.colAttr!.needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

function samePoints(a: { x: number; z: number }[], b: { x: number; z: number }[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i]!.x - b[i]!.x) > 1e-3 || Math.abs(a[i]!.z - b[i]!.z) > 1e-3) return false;
  }
  return true;
}

interface Strip { pts: { x: number; z: number }[]; r: number; g: number; b: number; px: number; dashed: boolean; fade: boolean }

/**
 * Viele Bänder in einem einzigen Mesh (ein Zeichenaufruf für alle), z. B. die Blasenspuren aller
 * Torpedos. Pro Frame: `clear()`, `add(...)` je Band, dann `update(camera)`.
 */
export class RibbonBatch {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat: THREE.MeshBasicMaterial;
  private strips: Strip[] = [];
  private vcap = 0;
  private icap = 0;
  private pos: THREE.BufferAttribute | null = null;
  private col: THREE.BufferAttribute | null = null;
  private idx: THREE.BufferAttribute | null = null;

  constructor(opacity = 0.8) {
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, vertexColors: true });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  clear(): void {
    this.strips = [];
  }

  /** `fade`: Deckkraft läuft vom ersten zum letzten Punkt aus. */
  add(pts: { x: number; z: number }[], color: number, pixelWidth: number, dashed = false, fade = false): void {
    if (pts.length < 2) return;
    this.strips.push({ pts, r: ((color >> 16) & 255) / 255, g: ((color >> 8) & 255) / 255, b: (color & 255) / 255, px: pixelWidth, dashed, fade });
  }

  private ensure(verts: number, indices: number): void {
    if (verts > this.vcap || indices > this.icap) {
      this.vcap = Math.max(verts, this.vcap * 2, 64);
      this.icap = Math.max(indices, this.icap * 2, 192);
      this.geo.dispose();
      this.pos = new THREE.BufferAttribute(new Float32Array(this.vcap * 3), 3).setUsage(THREE.DynamicDrawUsage);
      this.col = new THREE.BufferAttribute(new Float32Array(this.vcap * 4), 4).setUsage(THREE.DynamicDrawUsage);
      this.idx = new THREE.BufferAttribute(new Uint32Array(this.icap), 1).setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute('position', this.pos);
      this.geo.setAttribute('color', this.col);
      this.geo.setIndex(this.idx);
    }
  }

  update(camera: THREE.PerspectiveCamera): void {
    let verts = 0, indices = 0;
    for (const s of this.strips) { verts += s.pts.length * 2; indices += (s.pts.length - 1) * 6; }
    this.mesh.visible = indices > 0;
    if (indices === 0) return;
    this.ensure(verts, indices);
    const pos = this.pos!.array as Float32Array, col = this.col!.array as Float32Array, idx = this.idx!.array as Uint32Array;
    const pxScale = (Math.tan((camera.fov * Math.PI) / 360) * 2) / (window.innerHeight || 1);
    const cp = camera.position;
    let v = 0, k = 0;
    for (const s of this.strips) {
      const n = s.pts.length;
      const mid = s.pts[Math.floor(n / 2)]!;
      const w = Math.max(1.5, Math.hypot(cp.x - mid.x, cp.y, cp.z - mid.z) * pxScale * s.px);
      let dist = 0;
      const v0 = v;
      for (let i = 0; i < n; i++) {
        const p = s.pts[i]!, a = s.pts[Math.max(0, i - 1)]!, b = s.pts[Math.min(n - 1, i + 1)]!;
        let dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        dx /= len; dz /= len;
        if (i > 0) dist += Math.hypot(p.x - a.x, p.z - a.z);
        const nx = -dz * w / 2, nz = dx * w / 2;
        let al = s.dashed && Math.floor(dist / (w * 6)) % 2 !== 0 ? 0 : 1;
        if (s.fade) al *= 1 - i / (n - 1);
        for (const sg of [1, -1]) {
          pos[v * 3] = p.x + nx * sg; pos[v * 3 + 1] = 1.2; pos[v * 3 + 2] = p.z + nz * sg;
          col[v * 4] = s.r; col[v * 4 + 1] = s.g; col[v * 4 + 2] = s.b; col[v * 4 + 3] = al;
          v++;
        }
      }
      for (let i = 0; i < n - 1; i++) {
        const q = v0 + i * 2;
        idx[k++] = q; idx[k++] = q + 1; idx[k++] = q + 2;
        idx[k++] = q + 1; idx[k++] = q + 3; idx[k++] = q + 2;
      }
    }
    this.pos!.needsUpdate = true;
    this.col!.needsUpdate = true;
    this.idx!.needsUpdate = true;
    this.geo.setDrawRange(0, indices);
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
