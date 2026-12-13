import * as THREE from 'three';

/**
 * Kielwasser als Band aus den letzten Positionen des Schiffs.
 * Breite wächst mit dem Alter, Deckkraft nimmt ab.
 */
export class Wake {
  readonly mesh: THREE.Mesh;
  private readonly points: { x: number; z: number; t: number; speed: number }[] = [];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly maxPoints: number;

  constructor(private readonly beam: number, maxPoints = 40) {
    this.maxPoints = maxPoints;
    this.positions = new Float32Array(maxPoints * 2 * 3);
    this.colors = new Float32Array(maxPoints * 2 * 4);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 4));
    const idx: number[] = [];
    for (let i = 0; i < maxPoints - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  reset(): void {
    this.points.length = 0;
  }

  /** Fügt einen Punkt hinzu (Three.js-Koordinaten), höchstens alle `minDist` Meter. */
  push(x: number, z: number, time: number, speed: number, minDist = 12): void {
    const last = this.points[0];
    if (last && Math.hypot(last.x - x, last.z - z) < minDist) {
      last.x = x; last.z = z; last.t = time; last.speed = speed;
      return;
    }
    this.points.unshift({ x, z, t: time, speed });
    if (this.points.length > this.maxPoints) this.points.pop();
  }

  update(time: number): void {
    const n = this.points.length;
    const pos = this.positions, col = this.colors;
    for (let i = 0; i < this.maxPoints; i++) {
      const p = this.points[Math.min(i, n - 1)];
      if (!p || n < 2) {
        for (let k = 0; k < 6; k++) pos[i * 6 + k] = 0;
        for (let k = 0; k < 8; k++) col[i * 8 + k] = 0;
        continue;
      }
      const prev = this.points[Math.max(0, Math.min(i, n - 1) - 1)]!;
      const next = this.points[Math.min(n - 1, Math.min(i, n - 1) + 1)]!;
      let dx = prev.x - next.x, dz = prev.z - next.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const age = Math.max(0, time - p.t);
      const w = this.beam * (0.5 + age * 0.06);
      const nx = -dz * w, nz = dx * w;
      pos[i * 6] = p.x + nx; pos[i * 6 + 1] = 0.3; pos[i * 6 + 2] = p.z + nz;
      pos[i * 6 + 3] = p.x - nx; pos[i * 6 + 4] = 0.3; pos[i * 6 + 5] = p.z - nz;
      const speedF = Math.min(1, p.speed / 8);
      const a = i >= n ? 0 : Math.max(0, 1 - age / 50) * 0.55 * speedF * Math.min(1, i / 2);
      for (let s = 0; s < 2; s++) {
        col[i * 8 + s * 4] = 0.9; col[i * 8 + s * 4 + 1] = 0.94; col[i * 8 + s * 4 + 2] = 0.97; col[i * 8 + s * 4 + 3] = a;
      }
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
