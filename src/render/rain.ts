import * as THREE from 'three';
import type { Engine } from './engine';

const COUNT = 900;
const BOX = 260;

/** Regenschlieren in einem Kasten um die Kamera (eine Draw Call, Liniensegmente). */
export class Rain {
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(COUNT * 6);
  private readonly mat = new THREE.LineBasicMaterial({ color: 0xc8d4de, transparent: true, opacity: 0.35, depthWrite: false });
  readonly lines: THREE.LineSegments;
  private intensity = 0;

  constructor(private readonly engine: Engine) {
    for (let i = 0; i < COUNT; i++) this.respawn(i, true);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(this.geo, this.mat);
    this.lines.frustumCulled = false;
    engine.scene.add(this.lines);
  }

  private respawn(i: number, anyHeight: boolean): void {
    const x = (Math.random() - 0.5) * BOX, z = (Math.random() - 0.5) * BOX;
    const y = anyHeight ? Math.random() * BOX : BOX * 0.5 + Math.random() * BOX * 0.5;
    this.pos.set([x, y, z, x + 0.6, y + 7, z], i * 6);
  }

  /** `rain` 0 … 1 */
  set(rain: number): void {
    this.intensity = rain;
    this.lines.visible = rain > 0.15;
    this.geo.setDrawRange(0, Math.floor(COUNT * Math.min(1, rain) * 2));
    this.mat.opacity = 0.18 + rain * 0.3;
  }

  update(dt: number): void {
    if (!this.lines.visible) return;
    const cam = this.engine.rig.camera.position;
    this.lines.position.set(cam.x, cam.y - BOX * 0.5, cam.z);
    const fall = dt * (60 + this.intensity * 20);
    for (let i = 0; i < COUNT; i++) {
      const o = i * 6;
      this.pos[o + 1]! -= fall;
      this.pos[o + 4]! -= fall;
      if (this.pos[o + 1]! < 0) this.respawn(i, false);
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.engine.scene.remove(this.lines);
    this.geo.dispose();
    this.mat.dispose();
  }
}
