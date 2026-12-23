import { audio } from '../platform/audio';
import * as THREE from 'three';
import type { Engine } from './engine';
import { ParticleSystem } from './particles';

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

const ringGeo = new THREE.RingGeometry(0.7, 1, 24).rotateX(-Math.PI / 2);
const debrisGeo = new THREE.BoxGeometry(1, 0.6, 1.6);

/** Art des Granatentreffers für die Darstellung. */
export type ShellHitKind = 'penetration' | 'he' | 'over' | 'blocked';

/** Zufällige Richtung auf der Einheitskugel. */
function randDir(): THREE.Vector3 {
  const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
  return new THREE.Vector3(r * Math.cos(a), u, r * Math.sin(a));
}

export type FloatingTextStyle = 'good' | 'bad' | 'neutral' | 'info';

/** Höchstens so viele schwebende Texte gleichzeitig */
const MAX_LABELS = 7;

export class Effects {
  private readonly list: Effect[] = [];
  private readonly labels: { el: HTMLElement; pos: THREE.Vector3; age: number; life: number; text: string; count: number; w: number; h: number; lift: number }[] = [];
  private readonly labelLayer: HTMLElement;

  constructor(private readonly engine: Engine, uiRoot: HTMLElement) {
    this.labelLayer = document.createElement('div');
    this.labelLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    uiRoot.append(this.labelLayer);
    engine.scene.add(this.spray.points, this.fire.points, this.smokeP.points, this.sparks.points);
  }

  private camDist(pos: THREE.Vector3): number {
    return this.engine.rig.camera.position.distanceTo(pos);
  }

  private add(e: Effect): void {
    this.engine.scene.add(e.obj);
    this.list.push(e);
  }

  // ---- Partikel-Bausteine ---------------------------------------------------

  /** Gischt (Wasser), fällt mit Schwerkraft zurück */
  private readonly spray = new ParticleSystem(3200, false, 0.3, { noise: 0.55, drag: 0.15 });
  /** Feuer und Blitze (additiv, heller Kern) */
  private readonly fire = new ParticleSystem(1600, true, 0.05, { core: 1.1, noise: 0.5, drag: 1.5 });
  /** Pulverdampf und Brandrauch (wolkig) */
  private readonly smokeP = new ParticleSystem(1800, false, 0.12, { noise: 0.85, drag: 0.6 });
  /** Funken und glühende Splitter */
  private readonly sparks = new ParticleSystem(1400, true, 0.0, { core: 0.6 });
  private lightPower = 0;

  /** Lässt das Effektlicht aufblitzen (beleuchtet Schiffe in der Nähe orange). */
  private flashLight(pos: THREE.Vector3, power: number): void {
    if (power < this.lightPower * 0.6) return;
    this.engine.fxLight.position.copy(pos);
    this.lightPower = power;
  }


  private fireBurst(pos: THREE.Vector3, n: number, speed: number, size: number, life: number, dir?: THREE.Vector3, up = 0.3): void {
    const hot = new THREE.Color(1.7, 1.05, 0.45), mid = new THREE.Color(1.3, 0.45, 0.1), end = new THREE.Color(0.18, 0.04, 0.01);
    for (let i = 0; i < n; i++) {
      const v = randDir().multiplyScalar(speed * (0.3 + Math.random() * 0.9));
      if (dir) v.addScaledVector(dir, speed * (0.4 + Math.random() * 1.2));
      v.y += speed * up * Math.random();
      this.fire.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z,
        size: size * (0.6 + Math.random() * 0.8), grow: size * (1.2 + Math.random()), life: life * (0.6 + Math.random() * 0.7), alpha: 0.95,
        color: Math.random() < 0.4 ? hot : mid, endColor: end, drag: 2.5,
      });
    }
  }

  private sparkBurst(pos: THREE.Vector3, n: number, speed: number, size: number, color = new THREE.Color(2.0, 1.2, 0.45)): void {
    const end = new THREE.Color(0.9, 0.18, 0.02);
    for (let i = 0; i < n; i++) {
      const v = randDir().multiplyScalar(speed * (0.4 + Math.random()));
      v.y = Math.abs(v.y) * 0.8 + speed * 0.3 * Math.random();
      this.sparks.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z,
        size: size * (0.5 + Math.random()), grow: -size * 0.2, life: 0.8 + Math.random() * 1.4, alpha: 1,
        color, endColor: end, gravity: 12, drag: 0.4,
      });
    }
  }

  private smokeBurst(pos: THREE.Vector3, n: number, size: number, rise: number, life: number, color: THREE.Color, endColor: THREE.Color, alpha: number, spread = 1): void {
    for (let i = 0; i < n; i++) {
      const v = randDir().multiplyScalar(size * spread * (0.3 + Math.random()));
      this.smokeP.spawn({
        x: pos.x + v.x * 0.3, y: pos.y + Math.abs(v.y) * 0.3, z: pos.z + v.z * 0.3,
        vx: v.x * 0.5, vy: rise * (0.5 + Math.random()), vz: v.z * 0.5,
        size: size * (0.6 + Math.random() * 0.7), grow: size * (0.25 + Math.random() * 0.35), life: life * (0.7 + Math.random() * 0.6), alpha,
        color, endColor, drag: 0.35,
      });
    }
  }

  /** Wassersäule aus Gischt: steigt auf, fällt zurück, zerstäubt; Gischtkranz und Nebel. */
  private waterColumn(pos: THREE.Vector3, h: number, w: number): void {
    const v0 = Math.sqrt(2 * 9.81 * h);
    const white = new THREE.Color(0.95, 0.97, 1.0), grey = new THREE.Color(0.78, 0.84, 0.9);
    const nCol = Math.round(16 + w * 4.5);
    for (let i = 0; i < nCol; i++) {
      const a = Math.random() * Math.PI * 2, r = w * 0.35 * Math.sqrt(Math.random());
      const vy = v0 * (0.5 + Math.random() * 0.55);
      const out = 0.6 + Math.random() * 2.5;
      this.spray.spawn({
        x: pos.x + Math.cos(a) * r, y: 0.5, z: pos.z + Math.sin(a) * r,
        vx: Math.cos(a) * out, vy, vz: Math.sin(a) * out,
        size: w * (0.45 + Math.random() * 0.5), grow: w * (0.25 + Math.random() * 0.3), life: (2 * vy) / 9.81 + 0.6, alpha: 0.85,
        color: white, endColor: grey, gravity: 9.81,
      });
    }
    // Kranz: schräg nach außen geworfene Gischt
    const nCrown = Math.round(10 + w * 2);
    for (let i = 0; i < nCrown; i++) {
      const a = (i / nCrown) * Math.PI * 2 + Math.random() * 0.3;
      const out = v0 * (0.18 + Math.random() * 0.2), vy = v0 * (0.3 + Math.random() * 0.3);
      this.spray.spawn({
        x: pos.x + Math.cos(a) * w * 0.4, y: 0.5, z: pos.z + Math.sin(a) * w * 0.4,
        vx: Math.cos(a) * out, vy, vz: Math.sin(a) * out,
        size: w * (0.3 + Math.random() * 0.3), grow: w * 0.4, life: (2 * vy) / 9.81 + 0.4, alpha: 0.75,
        color: white, endColor: grey, gravity: 9.81,
      });
    }
    // Sprühnebel, der stehen bleibt und verweht
    for (let i = 0; i < Math.round(4 + w * 0.8); i++) {
      this.smokeP.spawn({
        x: pos.x + (Math.random() - 0.5) * w, y: h * (0.15 + Math.random() * 0.6), z: pos.z + (Math.random() - 0.5) * w,
        vx: (Math.random() - 0.5) * 2, vy: 0.5 + Math.random(), vz: (Math.random() - 0.5) * 2,
        size: w * (0.8 + Math.random()), grow: w * 0.5, life: 4 + Math.random() * 3, alpha: 0.28,
        color: white, endColor: grey, drag: 0.5,
      });
    }
    // Schaumring auf dem Wasser
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(pos.x, 0.4, pos.z);
    this.add({
      obj: ring, age: 0, life: 4,
      update: (e) => {
        const t = e.age;
        ring.scale.set(w * (0.8 + t * 2.2), 1, w * (0.8 + t * 2.2));
        ringMat.opacity = 0.7 * (1 - t / e.life);
      },
      dispose: () => ringMat.dispose(),
    });
  }

  /** Wegfliegende Trümmer (ein InstancedMesh = ein Draw Call), fallen ins Wasser. */
  private debris(pos: THREE.Vector3, n: number, speed: number, size: number, color = 0x2b2622): void {
    if (n <= 0) return;
    const debMat = new THREE.MeshLambertMaterial({ color });
    const deb = new THREE.InstancedMesh(debrisGeo, debMat, n);
    deb.frustumCulled = false;
    deb.position.copy(pos);
    const parts = Array.from({ length: n }, () => {
      const a = Math.random() * Math.PI * 2;
      const up = 0.35 + Math.random() * 0.9;
      const sp = speed * (0.5 + Math.random());
      return {
        p: new THREE.Vector3(), v: new THREE.Vector3(Math.cos(a) * sp, up * sp, Math.sin(a) * sp),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), w: (Math.random() - 0.5) * 14, s: size * (0.5 + Math.random() * 1.1),
      };
    });
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), mtx = new THREE.Matrix4();
    this.add({
      obj: deb, age: 0, life: 5,
      update: (_e, dt) => {
        for (let i = 0; i < n; i++) {
          const d = parts[i]!;
          d.v.y -= 9.81 * 1.6 * dt;
          d.p.addScaledVector(d.v, dt);
          d.r.x += d.w * dt; d.r.y += d.w * 0.7 * dt;
          q.setFromEuler(d.r);
          sc.setScalar(pos.y + d.p.y < -0.5 ? 0 : d.s);
          mtx.compose(d.p, q, sc);
          deb.setMatrixAt(i, mtx);
        }
        deb.instanceMatrix.needsUpdate = true;
      },
      dispose: () => { debMat.dispose(); deb.dispose(); },
    });
  }

  // ---- Effekte -------------------------------------------------------------------

  /** Wasserfontäne; Größe nach Kaliber (mm). Position in Weltkoordinaten (Three.js). */
  splash(pos: THREE.Vector3, caliber: number): void {
    audio.splash(caliber, this.camDist(pos));
    const k = caliber / 381;
    this.waterColumn(pos, 8 + k * 55, 2 + k * 9);
  }

  /** Große Explosion (Magazin, Bombe, Torpedo): Feuerball, Funken, Trümmer, Rauchpilz. `size` ≈ Radius in m. */
  explosion(pos: THREE.Vector3, size: number, strong: boolean): void {
    audio.explosion(strong ? size * 1.5 : size, this.camDist(pos));
    this.flashLight(pos, 6000 * size * size * (strong ? 1 : 0.5));
    this.engine.rig.shake(Math.min(5, 0.8 + size / 8), pos);
    // Blitz
    this.fire.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0, vz: 0, size: size * 2, grow: size * 3, life: 0.18, alpha: 0.9, color: new THREE.Color(2.2, 1.7, 1.1), endColor: new THREE.Color(1.5, 0.6, 0.2), drag: 0 });
    this.fireBurst(pos, Math.round(10 + size * 0.5), size * 0.9, size * 0.5, strong ? 1.8 : 1.2, undefined, 0.6);
    this.sparkBurst(pos, Math.round(16 + size * 1.2), size * 1.6, 0.6 + size * 0.03);
    this.debris(pos, Math.round(6 + size * 0.25), 10 + size * 0.6, 0.4 + size * 0.02);
    // Rauchpilz: dunkel, steigt hoch und bleibt lange stehen
    this.smokeBurst(pos.clone().setY(pos.y + size * 0.3), Math.round(8 + size * 0.4), size * 0.55, size * 0.35, strong ? 14 : 9,
      new THREE.Color(0.06, 0.05, 0.045), new THREE.Color(0.2, 0.19, 0.18), 0.8, 0.8);
    this.smokeBurst(pos.clone().setY(pos.y + size * 1.2), Math.round(4 + size * 0.2), size * 0.7, size * 0.18, strong ? 16 : 10,
      new THREE.Color(0.1, 0.09, 0.08), new THREE.Color(0.28, 0.27, 0.26), 0.6, 1.4);
  }

  /**
   * Granatentreffer am Schiff: greller Blitz (beleuchtet das Schiff), Feuerball, glühende Funken,
   * Trümmer und Rauchsäule. Die Art unterscheidet sich deutlich:
   * Durchschlag = großer Feuerball + Trümmer + dicker schwarzer Rauch; Sprenggranate = breiter
   * Feuerball; Durchschuss = schmaler Blitz; abgewehrt = Funkenregen und kleine graue Wolke.
   */
  shellHit(pos: THREE.Vector3, caliber: number, kind: ShellHitKind): void {
    const k = Math.max(0.25, caliber / 381);
    const strong = kind === 'penetration' || kind === 'he';
    audio.explosion(strong ? 6 + 18 * k : 3 + 6 * k, this.camDist(pos));
    if (kind === 'blocked') audio.clang(this.camDist(pos));
    const base = 0.6 + k;
    this.flashLight(pos, (strong ? 5000 : 1800) * base * base * 4);
    if (strong) this.engine.rig.shake(0.6 + 2 * k, pos);
    // Blitz
    this.fire.spawn({
      x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0, vz: 0, size: (kind === 'blocked' ? 5 : kind === 'over' ? 7 : 11) * base, grow: 20 * base,
      life: 0.12, alpha: 0.9, color: new THREE.Color(2, 1.6, 1.1), endColor: new THREE.Color(1.2, 0.5, 0.15), drag: 0,
    });
    const nFire = kind === 'penetration' ? 14 : kind === 'he' ? 18 : kind === 'over' ? 5 : 0;
    this.fireBurst(pos, nFire, (kind === 'he' ? 16 : 12) * base, (kind === 'he' ? 4.5 : 3.6) * base, kind === 'over' ? 0.6 : 1.3);
    this.sparkBurst(pos, kind === 'blocked' ? 40 : kind === 'over' ? 12 : 28, (kind === 'blocked' ? 30 : 22) * base, 0.45 * base,
      kind === 'blocked' ? new THREE.Color(2.2, 1.9, 1.2) : undefined);
    if (kind !== 'blocked') this.debris(pos, kind === 'penetration' ? 10 : kind === 'he' ? 7 : 3, 14 * base, 0.3 * base);
    // Rauch: nach Durchschlag/Sprengtreffer schwarz und lange, sonst eine kleine graue Wolke
    if (strong) {
      this.smokeBurst(pos.clone().setY(pos.y + 2), 12, 5 * base, 5 + 3 * k, 10,
        new THREE.Color(0.05, 0.045, 0.04), new THREE.Color(0.22, 0.21, 0.2), 0.75, 0.7);
    } else {
      this.smokeBurst(pos, 4, 2.8 * base, 2, 4, new THREE.Color(0.45, 0.44, 0.42), new THREE.Color(0.7, 0.7, 0.7), 0.45, 0.6);
    }
  }

  /**
   * Mündungsfeuer: gerichteter Feuerstoß aus dem Rohr, seitliche Flammen, eine große Wolke
   * Pulverdampf, die nach vorn geschleudert wird und langsam verweht, Druckwelle auf dem Wasser,
   * Lichtblitz auf dem eigenen Schiff und eine spürbare Erschütterung.
   */
  /** `smoke`: Anteil des Pulverdampfs (mehrere Türme gleichzeitig: weniger je Turm). */
  muzzle(pos: THREE.Vector3, dir: THREE.Vector3, caliber: number, smoke = 1): void {
    audio.gun(caliber, this.camDist(pos));
    const k = Math.max(0.15, caliber / 381);
    const s = 2 + caliber / 40;
    const at = pos.clone().addScaledVector(dir, s * 0.5);
    this.flashLight(at, 30000 * k * k + 3000);
    this.engine.rig.shake(0.4 + 2.4 * k, pos);
    // Kern
    this.fire.spawn({ x: at.x, y: at.y, z: at.z, vx: dir.x * 20, vy: dir.y * 20, vz: dir.z * 20, size: s * 3, grow: s * 12, life: 0.14, alpha: 1,
      color: new THREE.Color(2.4, 2, 1.3), endColor: new THREE.Color(1.8, 0.7, 0.2), drag: 0 });
    // Feuerstoß nach vorn
    const hot = new THREE.Color(2.0, 1.2, 0.45), end = new THREE.Color(0.5, 0.1, 0.02);
    for (let i = 0; i < 22; i++) {
      const v = dir.clone().multiplyScalar((60 + Math.random() * 180) * (0.5 + k)).add(randDir().multiplyScalar(15 * (0.5 + k)));
      this.fire.spawn({
        x: at.x, y: at.y, z: at.z, vx: v.x, vy: v.y, vz: v.z,
        size: s * (0.9 + Math.random() * 1.2), grow: s * 5, life: 0.25 + Math.random() * 0.3, alpha: 0.95,
        color: hot, endColor: end, drag: 7,
      });
    }
    // Seitliche Flammenzungen
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    for (const sg of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const v = side.clone().multiplyScalar(sg * (30 + Math.random() * 50) * (0.5 + k)).addScaledVector(dir, 30 * k);
        this.fire.spawn({ x: at.x, y: at.y, z: at.z, vx: v.x, vy: v.y + 5, vz: v.z, size: s * 0.8, grow: s * 3, life: 0.2, alpha: 0.8, color: hot, endColor: end, drag: 8 });
      }
    }
    // Pulverdampf: bräunlich-grau, wird weit nach vorn geschleudert, bremst, steigt und verweht
    const smoke0 = new THREE.Color(0.42, 0.4, 0.37), smoke1 = new THREE.Color(0.7, 0.7, 0.7);
    for (let i = 0, n = Math.round(26 * smoke); i < n; i++) {
      const v = dir.clone().multiplyScalar((15 + Math.random() * 70) * (0.5 + k)).add(randDir().multiplyScalar(6));
      this.smokeP.spawn({
        x: at.x, y: at.y, z: at.z, vx: v.x, vy: v.y + 2 + Math.random() * 3, vz: v.z,
        size: s * (0.8 + Math.random() * 1.1), grow: s * (1 + Math.random() * 1.6), life: 4.5 + Math.random() * 3.5, alpha: 0.42,
        color: smoke0, endColor: smoke1, drag: 1.4,
      });
    }
    // Druckwelle drückt das Wasser unter der Mündung weg
    if (caliber >= 150) {
      const white = new THREE.Color(0.9, 0.93, 0.96);
      const c = at.clone().addScaledVector(new THREE.Vector3(dir.x, 0, dir.z).normalize(), s * 2);
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2, sp = (12 + Math.random() * 25) * (0.5 + k);
        this.spray.spawn({
          x: c.x, y: 0.6, z: c.z, vx: Math.cos(a) * sp + dir.x * 15, vy: 2 + Math.random() * 5, vz: Math.sin(a) * sp + dir.z * 15,
          size: s * (0.6 + Math.random() * 0.6), grow: s * 1.5, life: 1.2 + Math.random() * 0.8, alpha: 0.55, color: white, gravity: 9.81,
        });
      }
    }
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
    this.labels.push({ el, pos: pos.clone(), age: 0, life, text, count: 1, w: el.offsetWidth || text.length * 9, h: el.offsetHeight || 22, lift: 0 });
    // Zu viele gleichzeitig: die ältesten zügig ausblenden
    const alive = this.labels.filter((l) => l.life - l.age > 0.6);
    for (let i = 0; i < alive.length - MAX_LABELS; i++) alive[i]!.life = Math.min(alive[i]!.life, alive[i]!.age + 0.6);
  }

  update(dt: number): void {
    const scale = this.engine.canvas.height / (2 * Math.tan((this.engine.rig.camera.fov * Math.PI) / 360));
    this.spray.update(dt, scale, this.engine.canvas.height);
    this.fire.update(dt, scale, this.engine.canvas.height);
    this.smokeP.update(dt, scale, this.engine.canvas.height);
    this.sparks.update(dt, scale, this.engine.canvas.height);
    this.lightPower *= Math.exp(-dt * 14);
    if (this.lightPower < 50) this.lightPower = 0;
    this.engine.fxLight.intensity = this.lightPower;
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
    // Erst alle Ankerpunkte projizieren, dann überlappende Texte nach oben schieben: ältere
    // Texte behalten ihren Platz, neuere weichen aus. Der Versatz folgt weich, damit nichts springt.
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    for (let i = 0; i < this.labels.length; i++) {
      const l = this.labels[i]!;
      l.age += dt;
      if (l.age >= l.life) {
        l.el.remove();
        this.labels.splice(i--, 1);
        continue;
      }
      v.copy(l.pos);
      v.project(cam);
      const visible = v.z < 1 && v.z > -1;
      l.el.style.display = visible ? '' : 'none';
      if (!visible) continue;
      if (l.w === 0) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
      const x = (v.x * 0.5 + 0.5) * w;
      const y0 = (-v.y * 0.5 + 0.5) * h - l.age * 18;
      // gewünschte Unterkante y; Rechteck [x−w/2, x+w/2] × [y−h, y]
      let y = y0;
      for (let tries = 0; tries < 12; tries++) {
        const hit = placed.find((r) => Math.abs(r.x - x) < (r.w + l.w) / 2 + 6 && y > r.y - r.h - 2 && y - l.h < r.y + 2);
        if (!hit) break;
        y = hit.y - hit.h - 3;
      }
      const target = y0 - y;
      l.lift = l.age < dt * 1.5 ? target : l.lift + (target - l.lift) * (1 - Math.exp(-dt * 12));
      const yy = y0 - l.lift;
      placed.push({ x, y: Math.min(yy, y), w: l.w, h: l.h });
      l.el.style.transform = `translate(${x}px, ${yy}px) translate(-50%, -100%)`;
      l.el.style.opacity = String(Math.min(1, (l.life - l.age) / 0.6));
    }
  }

  clear(): void {
    for (const e of this.list) {
      this.engine.scene.remove(e.obj);
      e.dispose?.();
    }
    this.list.length = 0;
    for (const p of [this.spray, this.fire, this.smokeP, this.sparks]) p.clear();
    this.lightPower = 0;
    this.engine.fxLight.intensity = 0;
    for (const l of this.labels) l.el.remove();
    this.labels.length = 0;
  }

  dispose(): void {
    this.clear();
    for (const p of [this.spray, this.fire, this.smokeP, this.sparks]) {
      this.engine.scene.remove(p.points);
      p.dispose();
    }
    this.labelLayer.remove();
  }
}
