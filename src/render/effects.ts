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
const debrisGeo = new THREE.BoxGeometry(1, 0.6, 1.6);
const roundGeo = new THREE.IcosahedronGeometry(1, 2);

/** Art des Granatentreffers für die Darstellung. */
export type ShellHitKind = 'penetration' | 'he' | 'over' | 'blocked';

export type FloatingTextStyle = 'good' | 'bad' | 'neutral' | 'info';

export class Effects {
  private readonly list: Effect[] = [];
  private readonly labels: { el: HTMLElement; pos: THREE.Vector3; age: number; life: number; text: string; count: number }[] = [];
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

  /**
   * Granatentreffer am Schiff: greller Blitz, Feuerball, wegfliegende Trümmer bzw. Funken,
   * Druckring und Rauchsäule. Die Art unterscheidet sich deutlich:
   * Durchschlag = großer Feuerball + Trümmer + dicker Rauch; Sprenggranate = breiter Feuerball;
   * Durchschuss = schmaler Blitz; abgewehrt = Funkenregen und kleine graue Wolke.
   */
  shellHit(pos: THREE.Vector3, caliber: number, kind: ShellHitKind): void {
    const k = Math.max(0.25, caliber / 381);
    const strong = kind === 'penetration' || kind === 'he';
    audio.explosion(strong ? 6 + 18 * k : 3 + 6 * k, this.camDist(pos));
    const group = new THREE.Group();
    group.position.copy(pos);
    const mats: THREE.Material[] = [];
    const mat = <M extends THREE.Material>(m: M): M => { mats.push(m); return m; };
    // Blitz
    const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const flashMat = mat(new THREE.MeshBasicMaterial({ color: kind === 'blocked' ? 0xfff2b0 : 0xfff6e0, ...glow }));
    const flash = new THREE.Mesh(roundGeo, flashMat);
    group.add(flash);
    const flashSize = (kind === 'blocked' ? 4 : kind === 'over' ? 5 : 9) * (0.6 + k);
    // Feuerball aus mehreren Kugeln
    const fireballs: { m: THREE.Mesh; off: THREE.Vector3; s: number }[] = [];
    const fireMat = mat(new THREE.MeshBasicMaterial({ color: 0xff9a2a, ...glow }));
    const nFire = kind === 'penetration' ? 5 : kind === 'he' ? 6 : kind === 'over' ? 2 : 0;
    for (let i = 0; i < nFire; i++) {
      const m = new THREE.Mesh(roundGeo, fireMat);
      const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(6 * (0.5 + k));
      fireballs.push({ m, off, s: (kind === 'he' ? 5 : 4) * (0.6 + k) * (0.7 + Math.random() * 0.6) });
      group.add(m);
    }
    // Druckring
    const ringMat = mat(new THREE.MeshBasicMaterial({ color: 0xffe0a0, side: THREE.DoubleSide, ...glow }));
    const ring = new THREE.Mesh(ringGeo, ringMat);
    group.add(ring);
    // Trümmer bzw. Funken (ein InstancedMesh = ein Draw Call)
    const nDeb = kind === 'penetration' ? 22 : kind === 'he' ? 16 : kind === 'over' ? 8 : 14;
    const debMat = mat(new THREE.MeshBasicMaterial({ color: kind === 'blocked' ? 0xffd25a : 0x2b2622 }));
    const deb = new THREE.InstancedMesh(debrisGeo, debMat, nDeb);
    deb.frustumCulled = false;
    const parts = Array.from({ length: nDeb }, () => {
      const a = Math.random() * Math.PI * 2;
      const up = 0.35 + Math.random() * 0.9;
      const sp = (kind === 'blocked' ? 25 : 16) * (0.6 + k) * (0.5 + Math.random());
      return {
        p: new THREE.Vector3(),
        v: new THREE.Vector3(Math.cos(a) * sp, up * sp, Math.sin(a) * sp),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
        w: (Math.random() - 0.5) * 14,
        s: (kind === 'blocked' ? 0.25 : 0.5 + Math.random() * 1.1) * (0.6 + k),
      };
    });
    group.add(deb);
    // Rauch
    const smokeMat = mat(new THREE.MeshLambertMaterial({ color: strong ? 0x3a3532 : 0x8a8784, transparent: true, depthWrite: false }));
    const puffs = Array.from({ length: strong ? 4 : 2 }, (_, i) => {
      const m = new THREE.Mesh(roundGeo, smokeMat);
      group.add(m);
      return { m, delay: i * 0.25, drift: new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3) };
    });
    const smokeSize = (strong ? 4.5 : 2.5) * (0.6 + k);
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), mtx = new THREE.Matrix4();
    const fireCol = new THREE.Color(), hot = new THREE.Color(0xffc040), dark = new THREE.Color(0x4a1c08);
    this.add({
      obj: group, age: 0, life: strong ? 6 : 3.5,
      update: (e, dt) => {
        const t = e.age;
        // Blitz: sehr kurz und grell
        const ft = Math.min(1, t / 0.07);
        flash.scale.setScalar(flashSize * (0.3 + ft));
        flashMat.opacity = Math.max(0, 1 - t / 0.22);
        flash.visible = flashMat.opacity > 0.01;
        // Feuerball: aufblähen, von gelb nach dunkelrot, verlöschen
        const life = kind === 'over' ? 0.5 : 1.3;
        fireCol.copy(hot).lerp(dark, Math.min(1, t / life));
        fireMat.color.copy(fireCol);
        fireMat.opacity = Math.max(0, 1 - t / life);
        for (const f of fireballs) {
          f.m.visible = fireMat.opacity > 0.01;
          f.m.scale.setScalar(f.s * (0.4 + Math.min(1, t / 0.3) * 0.9 + t * 0.3));
          f.m.position.copy(f.off).multiplyScalar(1 + t * 0.6).setY(f.off.y + t * 4);
        }
        // Druckring
        ring.scale.setScalar(flashSize * (0.5 + t * 7));
        ringMat.opacity = Math.max(0, 0.8 * (1 - t / 0.4));
        ring.visible = ringMat.opacity > 0.01;
        // Trümmer: ballistisch mit Schwerkraft; im Wasser verschwinden sie
        for (let i = 0; i < nDeb; i++) {
          const d = parts[i]!;
          d.v.y -= 9.81 * 1.6 * dt;
          d.p.addScaledVector(d.v, dt);
          d.r.x += d.w * dt; d.r.y += d.w * 0.7 * dt;
          const gone = pos.y + d.p.y < -0.5 || (kind === 'blocked' && t > 0.7);
          q.setFromEuler(d.r);
          sc.setScalar(gone ? 0 : d.s * (kind === 'blocked' ? Math.max(0, 1 - t / 0.7) : 1));
          mtx.compose(d.p, q, sc);
          deb.setMatrixAt(i, mtx);
        }
        deb.instanceMatrix.needsUpdate = true;
        // Rauch steigt auf und wird breiter
        for (const p of puffs) {
          const pt = Math.max(0, t - p.delay);
          p.m.visible = pt > 0;
          p.m.scale.setScalar(smokeSize * (0.35 + pt * 0.5));
          p.m.position.copy(p.drift).multiplyScalar(pt).setY(2 + pt * smokeSize * 1.1);
        }
        // Rauch erst nach dem Feuerball dicht werden lassen, dann ausdünnen
        smokeMat.opacity = Math.max(0, (strong ? 0.6 : 0.45) * Math.min(1, t / 0.6) * (1 - t / e.life));
      },
      dispose: () => { for (const m of mats) m.dispose(); deb.dispose(); },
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
    // Gleicher Text kurz zuvor in der Nähe (z. B. zwei Granaten derselben Salve): zusammenfassen
    const same = this.labels.find((l) => l.text === text && l.age < 1.2 && l.pos.distanceTo(pos) < 60);
    if (same) {
      same.count++;
      same.el.textContent = `${text} ×${same.count}`;
      same.age = Math.min(same.age, 0.3);
      return;
    }
    const colors: Record<FloatingTextStyle, string> = { good: '#ffd34d', bad: '#ff6b5e', neutral: '#d8e2ea', info: '#8fd3ff' };
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:absolute;left:0;top:0;font-weight:800;font-size:17px;color:${colors[style]};text-shadow:0 1px 3px #000,0 0 8px rgba(0,0,0,.7);white-space:nowrap;will-change:transform`;
    this.labelLayer.append(el);
    this.labels.push({ el, pos: pos.clone(), age: 0, life, text, count: 1 });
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
