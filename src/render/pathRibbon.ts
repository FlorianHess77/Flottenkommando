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

  /** Punkte in Three.js-Weltkoordinaten (x, z). */
  setPoints(points: { x: number; z: number }[]): void {
    this.pts = points;
    this.lastWidth = -1;
  }

  update(camera: THREE.PerspectiveCamera): void {
    const n = this.pts.length;
    this.mesh.visible = n >= 2;
    if (n < 2) return;
    // Breite anhand der Entfernung zur Bahnmitte
    const mid = this.pts[Math.floor(n / 2)]!;
    const d = camera.position.distanceTo(new THREE.Vector3(mid.x, 0, mid.z));
    const pxScale = (Math.tan((camera.fov * Math.PI) / 360) * 2) / (window.innerHeight || 1);
    const w = Math.max(1.5, d * pxScale * this.pixelWidth);
    if (Math.abs(w - this.lastWidth) / Math.max(w, 1e-3) < 0.08) return;
    this.lastWidth = w;
    const pos = new Float32Array(n * 2 * 3);
    const col = new Float32Array(n * 2 * 4);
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
      pos.set([p.x + nx, 1.2, p.z + nz, p.x - nx, 1.2, p.z - nz], i * 6);
      const on = !this.dashed || Math.floor(dist / (w * 6)) % 2 === 0 ? 1 : 0;
      col.set([1, 1, 1, on, 1, 1, 1, on], i * 8);
    }
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    this.geo.setIndex(idx);
    this.geo.computeBoundingSphere();
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
