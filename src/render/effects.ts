import { audio } from '../platform/audio';
import * as THREE from 'three';
import type { Engine } from './engine';

/**
 * Kurzlebige Effekte: Wasserfontänen, Trefferexplosionen, Mündungsfeuer, Rauch,
 * schwebende Texte. Alle Geometrien werden geteilt, damit kaum Speicher anfällt.
 */
interface Effect {
  obj: THREE.Object3D;
  age: number;
  life: number;
  update: (e: Effect, dt: number) => void;
  dispose?: () => void;
}

const splashGeo = new THREE.CylinderGeometry(0.25, 1, 1, 10, 1, true).translate(0, 0.5, 0);
const ringGeo = new THREE.RingGeometry(0.7, 1, 24).rotateX(-Math.PI / 2);
const sphereGeo = new THREE.IcosahedronGeometry(1, 1);

export type FloatingTextStyle = 'good' | 'bad' | 'neutral' | 'info';

export class Effects {
  private readonly list: Effect[] = [];
  private readonly labels: { el: HTMLElement; pos: THREE.Vector3; age: number; life: number }[] = [];
  private readonly labelLayer: HTMLElement;

  constructor(private readonly engine: Engine, uiRoot: HTMLElement) {
    this.labelLayer = document.createElement('div');
    this.labelLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    uiRoot.append(this.labelLayer);
  }

  private camDist(pos: THREE.Vector3): number {
    return this.engine.rig.camera.position.distanceTo(pos);
  }

  private add(e: Effect): void {
    this.engine.scene.add(e.obj);
    this.list.push(e);
  }

  /** Wasserfontäne; Größe nach Kaliber (mm). Position in Weltkoordinaten (Three.js). */
  splash(pos: THREE.Vector3, caliber: number): void {
    audio.splash(caliber, this.camDist(pos));
    const h = 8 + (caliber / 381) * 55;
    const w = 2 + (caliber / 381) * 9;
    const mat = new THREE.MeshBasicMaterial({ color: 0xe8f0f6, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    const column = new THREE.Mesh(splashGeo, mat);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.4;
    const group = new THREE.Group();
    group.position.set(pos.x, 0, pos.z);
    group.add(column, ring);
    this.add({
      obj: group, age: 0, life: 3.2,
      update: (e) => {
        const t = e.age;
        const rise = Math.min(1, t / 0.45);
        const fall = t > 1.2 ? Math.min(1, (t - 1.2) / 2) : 0;
        const spread = w * (1 + t * 0.4);
        column.scale.set(spread, Math.max(0.01, h * rise * (1 - fall * 0.85)), spread);
        mat.opacity = 0.9 * (1 - fall);
        ring.scale.set(w * (1 + t * 2.5), 1, w * (1 + t * 2.5));
        ringMat.opacity = 0.7 * (1 - Math.min(1, t / e.life));
      },
      dispose: () => { mat.dispose(); ringMat.dispose(); },
    });
  }

  /** Explosion/Treffer mit Feuerball und Rauch. `size` ≈ Radius in m. */
  explosion(pos: THREE.Vector3, size: number, strong: boolean): void {
    audio.explosion(strong ? size * 1.5 : size, this.camDist(pos));
    const fireMat = new THREE.MeshBasicMaterial({ color: strong ? 0xffb030 : 0xffd27a, transparent: true, opacity: 1, depthWrite: false });
    const fire = new THREE.Mesh(sphereGeo, fireMat);
    fire.position.copy(pos);
    const smokeMat = new THREE.MeshLambertMaterial({ color: 0x2a2826, transparent: true, opacity: 0.85, depthWrite: false });
    const smoke = new THREE.Mesh(sphereGeo, smokeMat);
    smoke.position.copy(pos);
    const group = new THREE.Group();
    group.add(fire, smoke);
    this.add({
      obj: group, age: 0, life: 4,
      update: (e) => {
        const t = e.age;
        const f = Math.min(1, t / 0.25);
        fire.scale.setScalar(size * (0.4 + f * 1.2));
        fireMat.opacity = Math.max(0, 1 - t / 0.6);
        fire.visible = fireMat.opacity > 0.01;
        smoke.scale.setScalar(size * (0.6 + t * 0.7));
        smoke.position.y = pos.y + t * size * 1.2;
        smokeMat.opacity = Math.max(0, 0.85 * (1 - t / e.life));
      },
      dispose: () => { fireMat.dispose(); smokeMat.dispose(); },
    });
  }

  /** Mündungsfeuer. */
  muzzle(pos: THREE.Vector3, dir: THREE.Vector3, caliber: number): void {
    audio.gun(caliber, this.camDist(pos));
    const s = 2 + caliber / 40;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffc860, transparent: true, opacity: 1, depthWrite: false });
    const flash = new THREE.Mesh(sphereGeo, mat);
    flash.position.copy(pos).addScaledVector(dir, s);
    const smokeMat = new THREE.MeshLambertMaterial({ color: 0x9a9690, transparent: true, opacity: 0.6, depthWrite: false });
    const smoke = new THREE.Mesh(sphereGeo, smokeMat);
    smoke.position.copy(flash.position);
    const g = new THREE.Group();
    g.add(flash, smoke);
    this.add({
      obj: g, age: 0, life: 3,
      update: (e) => {
        const t = e.age;
        flash.scale.setScalar(s * (1 + t * 6));
        mat.opacity = Math.max(0, 1 - t / 0.15);
        flash.visible = mat.opacity > 0.01;
        smoke.scale.setScalar(s * (1.2 + t * 2.5));
        smoke.position.addScaledVector(dir, s * 0.02);
        smokeMat.opacity = Math.max(0, 0.6 * (1 - t / e.life));
      },
      dispose: () => { mat.dispose(); smokeMat.dispose(); },
    });
  }

  /** Text, der an einer Weltposition aufsteigt und verblasst. */
  floatingText(pos: THREE.Vector3, text: string, style: FloatingTextStyle, life = 2.6): void {
    const colors: Record<FloatingTextStyle, string> = { good: '#ffd34d', bad: '#ff6b5e', neutral: '#d8e2ea', info: '#8fd3ff' };
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:absolute;left:0;top:0;font-weight:800;font-size:17px;color:${colors[style]};text-shadow:0 1px 3px #000,0 0 8px rgba(0,0,0,.7);white-space:nowrap;will-change:transform`;
    this.labelLayer.append(el);
    this.labels.push({ el, pos: pos.clone(), age: 0, life });
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i]!;
      e.age += dt;
      if (e.age >= e.life) {
        this.engine.scene.remove(e.obj);
        e.dispose?.();
        this.list.splice(i, 1);
      } else {
        e.update(e, dt);
      }
    }
    const cam = this.engine.rig.camera;
    const w = this.engine.canvas.clientWidth, h = this.engine.canvas.clientHeight;
    const v = new THREE.Vector3();
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i]!;
      l.age += dt;
      if (l.age >= l.life) {
        l.el.remove();
        this.labels.splice(i, 1);
        continue;
      }
      v.copy(l.pos);
      v.project(cam);
      const visible = v.z < 1 && v.z > -1;
      l.el.style.display = visible ? '' : 'none';
      if (!visible) continue;
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h - l.age * 22;
      l.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      l.el.style.opacity = String(Math.min(1, (l.life - l.age) / 0.6));
    }
  }

  clear(): void {
    for (const e of this.list) {
      this.engine.scene.remove(e.obj);
      e.dispose?.();
    }
    this.list.length = 0;
    for (const l of this.labels) l.el.remove();
    this.labels.length = 0;
  }

  dispose(): void {
    this.clear();
    this.labelLayer.remove();
  }
}
