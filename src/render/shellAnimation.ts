import * as THREE from 'three';
import { audio } from '../platform/audio';
import type { ShellResult } from '../core/artillery';
import { OUTCOME_LABEL, ZONE_LABEL } from '../core/armor';
import { EFFECT_LABEL } from '../core/damage';
import type { TrajectoryPoint } from '../core/ballistics';
import type { Engine } from './engine';
import type { Effects, FloatingTextStyle } from './effects';

/** Spielkoordinaten (x Ost, y Nord, z Höhe) → Three.js. */
export function gameToWorld(p: { x: number; y: number; z: number }, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(p.x, p.z, -p.y);
}

/** Stützpunkte der Leuchtspur */
/** Dauer der Zeitlupe nach dem ersten Treffer (echte Sekunden) */
const SLOWMO_SECONDS = 1.3;
const TRAIL_N = 24;

let glowTexture: THREE.CanvasTexture | null = null;
function glow(): THREE.CanvasTexture {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,230,1)');
  grad.addColorStop(0.25, 'rgba(255,200,90,0.9)');
  grad.addColorStop(1, 'rgba(255,120,30,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(c);
  return glowTexture;
}

function pointAt(points: readonly TrajectoryPoint[], t: number): TrajectoryPoint {
  if (t <= points[0]!.t) return points[0]!;
  for (let i = 1; i < points.length; i++) {
    const b = points[i]!;
    if (t <= b.t) {
      const a = points[i - 1]!;
      const k = (t - a.t) / (b.t - a.t || 1);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, t };
    }
  }
  return points[points.length - 1]!;
}

interface FlyingShell {
  result: ShellResult;
  delay: number;
  sprite: THREE.Sprite;
  trail: THREE.Line;
  trailPos: Float32Array;
  done: boolean;
}

export interface SalvoAnimationOptions {
  followCamera: boolean;
  /** Namen der Schiffe für Texte */
  shipName: (id: string) => string;
  /** Wurde das Schiff durch diese Salve versenkt? */
  sunk: Set<string>;
  /** Wird beim Einschlag jeder Granate aufgerufen (Index in der Ergebnisliste). */
  onImpact?: (index: number, shell: ShellResult) => void;
}

/**
 * Spielt eine Salve ab: Granaten fliegen entlang der vorberechneten Bahnen; die Kamera
 * folgt (optional) der ersten Granate bis zum Einschlag.
 */
export class SalvoAnimation {
  private readonly shells: FlyingShell[] = [];
  private t = 0;
  private readonly speed: number;
  private readonly end: number;
  private hold = 0;
  private resolve: (() => void) | null = null;
  readonly finished: Promise<void>;
  private readonly lead: FlyingShell | null;
  private whistled = false;
  private readonly tmp = new THREE.Vector3();

  constructor(
    private readonly engine: Engine,
    private readonly effects: Effects,
    results: ShellResult[],
    private readonly opts: SalvoAnimationOptions,
  ) {
    this.finished = new Promise((r) => (this.resolve = r));
    const maxFlight = Math.max(0.5, ...results.map((r) => r.impact.t));
    // Ruhiges Tempo: lange Flüge werden gerafft, aber nie hektisch (ca. 6–9 s mit Kamera).
    this.speed = opts.followCamera ? Math.min(3.5, Math.max(1.4, maxFlight / 8)) : Math.max(2, maxFlight / 4);
    results.forEach((r, i) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      sprite.visible = false;
      sprite.renderOrder = 8;
      const trailPos = new Float32Array(TRAIL_N * 3);
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
      // Glühende Spur: vorn hell gelb-weiß, nach hinten orange und verlöschend (additiv → Schwarz = unsichtbar)
      const col = new Float32Array(TRAIL_N * 3);
      for (let k = 0; k < TRAIL_N; k++) {
        const f = Math.pow(1 - k / (TRAIL_N - 1), 1.6);
        col[k * 3] = 1.0 * f; col[k * 3 + 1] = (0.55 + 0.4 * f) * f; col[k * 3 + 2] = 0.25 * f * f;
      }
      tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      trail.frustumCulled = false;
      trail.visible = false;
      engine.scene.add(sprite, trail);
      this.shells.push({ result: r, delay: i * 0.12, sprite, trail, trailPos, done: false });
    });
    this.lead = this.shells[0] ?? null;
    this.end = Math.max(0, ...this.shells.map((s) => s.delay + s.result.impact.t));
    // Mündungsfeuer je Lafette
    const seen = new Set<number>();
    const mounts = new Set(this.shells.map((s) => s.result.mountIndex)).size;
    // Mehrere Türme: weniger Pulverdampf je Turm (die Wolken überlagern sich ohnehin)
    const smoke = Math.min(1, 1.4 / Math.sqrt(Math.max(1, mounts)));
    for (const s of this.shells) {
      if (seen.has(s.result.mountIndex)) continue;
      seen.add(s.result.mountIndex);
      const p0 = s.result.trajectory[0]!, p1 = s.result.trajectory[Math.min(2, s.result.trajectory.length - 1)]!;
      const dir = gameToWorld({ x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z }).normalize();
      effects.muzzle(gameToWorld(p0), dir, s.result.caliber, smoke);
    }
    if (opts.followCamera && this.lead) {
      const p0 = this.lead.result.trajectory[0]!;
      const imp = this.lead.result.impact;
      const bearing = Math.atan2(imp.x - p0.x, imp.y - p0.y);
      // Kamera seitlich hinter der Granate
      this.engine.rig.rate = 2.5;
      this.engine.rig.setView(-bearing + 0.55, 0.2, 190);
    }
  }

  get done(): boolean {
    return this.resolve === null;
  }

  /** Zeitlupe nach dem ersten Treffer (Granatenkamera): verbleibende Sekunden */
  private slowmo = 0;
  private slowDone = false;
  private finishing = false;

  update(dt: number): void {
    if (this.done) return;
    let f = 1;
    if (this.slowmo > 0) {
      const u = 1 - this.slowmo / SLOWMO_SECONDS;
      f = 0.28 + 0.72 * u * u;
      this.slowmo -= dt;
    }
    this.effects.timeScale = f;
    this.t += dt * this.speed * f;
    for (const s of this.shells) {
      const lt = this.t - s.delay;
      if (s.done) continue;
      if (lt < 0) continue;
      if (lt >= s.result.impact.t) {
        this.impact(s);
        continue;
      }
      const p = pointAt(s.result.trajectory, lt);
      gameToWorld(p, this.tmp);
      s.sprite.visible = true;
      s.sprite.position.copy(this.tmp);
      const d = this.engine.rig.camera.position.distanceTo(this.tmp);
      const sz = Math.max(1.5, d * 0.012) * (0.6 + s.result.caliber / 600);
      s.sprite.scale.set(sz, sz, 1);
      // Leuchtspur: letzte 2,4 s der Bahn
      s.trail.visible = true;
      for (let k = 0; k < TRAIL_N; k++) {
        const q = pointAt(s.result.trajectory, Math.max(0, lt - k * 0.1));
        s.trailPos[k * 3] = q.x; s.trailPos[k * 3 + 1] = q.z; s.trailPos[k * 3 + 2] = -q.y;
      }
      (s.trail.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      if (s === this.lead && this.opts.followCamera) {
        this.engine.rig.follow = this.tmp.clone();
      }
      // Pfeifen der anfliegenden Granate kurz vor dem Einschlag
      const left = (s.result.impact.t - lt) / this.speed;
      if (s === this.lead && !this.whistled && left < 1.6 && left > 0.3) {
        this.whistled = true;
        const imp = gameToWorld(s.result.impact);
        audio.whistle(left, this.engine.rig.camera.position.distanceTo(imp));
      }
    }
    if (this.t >= this.end) {
      this.hold += dt;
      if (this.hold > (this.opts.followCamera ? 2.8 : 1.6)) this.finish();
    }
  }

  private impact(s: FlyingShell): void {
    s.done = true;
    this.opts.onImpact?.(this.shells.indexOf(s), s.result);
    s.sprite.visible = false;
    s.trail.visible = false;
    const r = s.result;
    const pos = gameToWorld(r.impact);
    if (r.hit) {
      const strong = r.hit.outcome === 'penetration';
      const magazine = r.hit.effects.includes('magazine');
      const o = r.hit.outcome;
      const tr = r.trajectory, a = tr[Math.max(0, tr.length - 2)]!, b = tr[tr.length - 1]!;
      const dir = gameToWorld({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }).sub(gameToWorld({ x: 0, y: 0, z: 0 }));
      this.effects.shellHit(pos, r.caliber, o === 'penetration' ? 'penetration' : o === 'heHit' ? 'he' : o === 'overpenetration' ? 'over' : 'blocked', dir);
      // Kino-Moment: der erste Treffer läuft in Zeitlupe (nur mit Granatenkamera)
      if (this.opts.followCamera && !this.slowDone && !this.finishing) { this.slowDone = true; this.slowmo = SLOWMO_SECONDS; }
      if (magazine) this.effects.explosion(pos, 45, true);
      if (magazine) this.effects.explosion(pos.clone().add(new THREE.Vector3(0, 25, 0)), 30, true);
      const style: FloatingTextStyle = strong || r.hit.outcome === 'heHit' ? 'good' : r.hit.outcome === 'overpenetration' ? 'neutral' : 'bad';
      this.effects.floatingText(pos.clone().add(new THREE.Vector3(0, 10, 0)), `${OUTCOME_LABEL[r.hit.outcome]} – ${ZONE_LABEL[r.hit.zone]}`, style);
      r.hit.effects.forEach((fx, k) => {
        this.effects.floatingText(pos.clone().add(new THREE.Vector3(0, 22 + k * 11, 0)), EFFECT_LABEL[fx], 'info', 3.2);
      });
      if (this.opts.sunk.has(r.hit.shipId)) {
        this.opts.sunk.delete(r.hit.shipId);
        this.effects.floatingText(pos.clone().add(new THREE.Vector3(0, 40, 0)), `${this.opts.shipName(r.hit.shipId)} versenkt!`, 'good', 4);
      }
    } else {
      this.effects.splash(pos, r.caliber);
      if (r.nearMissEffects.length > 0) this.effects.floatingText(pos.clone().add(new THREE.Vector3(0, 14, 0)), `Nahtreffer – ${EFFECT_LABEL[r.nearMissEffects[0]!]}`, 'info', 3);
    }
    if (s === this.lead && this.opts.followCamera) {
      this.engine.rig.follow = null;
      this.engine.rig.focus(pos, 520);
    }
  }

  /** Sofort beenden (Überspringen): alle restlichen Einschläge auslösen. */
  finish(): void {
    if (this.done) return;
    this.finishing = true;
    this.effects.timeScale = 1;
    for (const s of this.shells) if (!s.done) this.impact(s);
    for (const s of this.shells) {
      this.engine.scene.remove(s.sprite, s.trail);
      s.sprite.material.dispose();
      s.trail.geometry.dispose();
      (s.trail.material as THREE.Material).dispose();
    }
    this.engine.rig.follow = null;
    this.engine.rig.rate = 8;
    const r = this.resolve;
    this.resolve = null;
    r?.();
  }
}
