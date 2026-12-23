import * as THREE from 'three';
import { SHIP_CLASSES } from '../core/config/ships';
import { NATIONS } from '../core/config/nations';
import { AIR_ALTITUDE } from '../core/air';
import type { HistoryRound } from '../core/history';
import type { FlightEvent, GameState, HitKind, HitRecord, PlayerId, TorpedoRunEvent } from '../core/state';
import { OUTCOME_LABEL, ZONE_LABEL } from '../core/armor';
import type { FloatingTextStyle } from './effects';
import type { Engine } from './engine';
import type { Effects } from './effects';
import { ShipView, toWorld } from './shipView';
import type { TurretRig } from './shipModel';
import { PathRibbon } from './pathRibbon';
import { MAX_PLANES, placeFormation, planeGeo, samplePolyline } from './aircraft';

/** Echtzeit-Sekunden je Spielrunde im Rückblick (bei Tempo 1×). */
/** Dauer einer Runde im Rückblick bei 1× (s). */
export const REPLAY_ROUND_SECONDS = 10;
const INTRO = 1.5;
const OUTRO = 4;

/** Zustand eines Turms im Rückblick: Ziel der Drehung/Erhöhung und Rückstoß */
interface TurretState {
  rig: TurretRig;
  yawGoal: number;
  pitchGoal: number;
  recoil: number;
  /** Rohrlänge (Rückstoßweg) */
  len: number;
}

interface ShipTrack {
  id: string;
  name: string;
  owner: PlayerId;
  view: ShipView;
  /** aktueller Kurs (rad) aus dem Fahrweg */
  heading: number;
  turrets: TurretState[];
  /** je Rückblick-Runde der Fahrweg oder null (Schiff hat in dieser Runde nicht gefahren) */
  paths: ([number, number, number][] | null)[];
  /** Position am Ende jeder Runde (fortgeschrieben) */
  ends: [number, number, number][];
  start: [number, number, number];
  /** Index der Runde, in der das Schiff sinkt (−1 = vor Beginn gesunken, null = schwimmt) */
  sinkAt: number | null;
  color: number;
  classId: keyof typeof SHIP_CLASSES;
}

interface Shell {
  mesh: THREE.Mesh;
  trail: THREE.Line;
  trailPos: Float32Array;
  /** Start an der Mündung (Welt) */
  from: THREE.Vector3;
  x1: number; y1: number;
  t0: number; dur: number; h: number;
  hit: boolean; caliber: number; done: boolean;
  /** Runde (Spielrunde) und Spieler des Schützen – für die Treffermeldung */
  round: number; owner: PlayerId | null;
}

const TRAIL_N = 12;
/** Kamerarichtung im Verfolgermodus: schräg von hinten */
const FOLLOW_YAW = 0.6;
/** Drehgeschwindigkeit der Türme (rad je Rückblick-Sekunde) */
const TRAVERSE_RATE = 1.1;
const ELEVATE_RATE = 0.6;
/** Vorlauf: so lange vor dem Schuss beginnen die Türme zu schwenken */
const AIM_LEAD = 2;

interface Action {
  t: number;
  run: () => void;
}

const shellGeo = new THREE.SphereGeometry(1, 6, 4);

/** Rohrerhöhung für eine Schussweite (flache Näherung, sichtbar überhöht) */
function elevationFor(range: number, v: number, maxDeg: number): number {
  const a = 0.5 * Math.asin(Math.min(1, (9.81 * range) / (v * v)));
  return Math.min((maxDeg * Math.PI) / 180, a * 1.2 + 0.02);
}

/**
 * Video-Rückblick: spielt die ganze Schlacht ohne Pausen ab. Alle Züge einer Runde laufen
 * gleichzeitig (so wie sie „wirklich“ in derselben Minute stattfanden), danach Salven,
 * Torpedoläufe und Luftangriffe. Liest nur den gespeicherten Schlachtverlauf.
 */
export class ReplayPlayer {
  readonly rounds: HistoryRound[];
  readonly duration: number;
  time = 0;
  speed = 1;
  paused = false;
  autoCamera = true;
  /** Auto-Kamera: Übersicht über alle Schiffe oder einem Schiff folgen */
  cameraMode: 'overview' | 'follow' = 'follow';
  private followId: string | null = null;
  /** Das verfolgte Schiff feuert: Blick über die Schulter in Schussrichtung */
  private followAim: { bearing: number; until: number } | null = null;
  onFollowChange: (() => void) | null = null;
  private readonly tracks: ShipTrack[] = [];
  private actions: Action[] = [];
  private next = 0;
  private shells: Shell[] = [];
  private readonly shellMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0 });
  private readonly trailMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly ribbons = new Map<string, PathRibbon>();
  private readonly planes = new Map<string, THREE.InstancedMesh>();
  private readonly planeMats = new Map<number, THREE.MeshLambertMaterial>();
  private camYaw = 0.6;
  private readonly camTarget = new THREE.Vector3();
  private camDist = 3000;
  /** Kurzzeitiger Kamerafokus auf ein Ereignis (Salve, Versenkung) */
  private focus: { pos: THREE.Vector3; dist: number; until: number; prio: number } | null = null;
  onRound: ((roundIndex: number) => void) | null = null;
  private lastRound = -1;
  /** Eigene Kameraführung beim Folgen: Wischen dreht/neigt, Zoomen ändert den Abstand */
  private userYaw = 0;
  private userPitch = 0;
  private userZoom = 1;
  private lastView: { yaw: number; pitch: number; distance: number } | null = null;
  /** Bereits gezeigte Einträge der Trefferprotokolle (jeder Treffer wird nur einmal gemeldet) */
  private readonly shownHits = new Set<HitRecord>();

  constructor(private readonly engine: Engine, private readonly effects: Effects, private readonly state: GameState) {
    this.rounds = state.history;
    this.duration = INTRO + this.rounds.length * REPLAY_ROUND_SECONDS + OUTRO;
    for (const ship of state.ships) {
      const owner = state.players.find((p) => p.id === ship.owner);
      const paths = this.rounds.map((r) => r.paths[ship.id] ?? null);
      const firstPath = paths.find((p) => p);
      const start: [number, number, number] = firstPath ? firstPath[0]! : [ship.motion.x, ship.motion.y, ship.motion.heading * 100];
      const ends: [number, number, number][] = [];
      let cur = start;
      for (const p of paths) { if (p) cur = p[p.length - 1]!; ends.push(cur); }
      let sinkAt: number | null = null;
      if (ship.sunk && ship.sunkRound !== null) {
        const k = this.rounds.findIndex((r) => r.round >= ship.sunkRound!);
        sinkAt = this.rounds.length === 0 || ship.sunkRound < (this.rounds[0]?.round ?? 0) ? -1 : k === -1 ? this.rounds.length - 1 : k;
      }
      const spec = SHIP_CLASSES[ship.classId];
      const view = new ShipView(spec, NATIONS[owner?.nation ?? 'rn'], owner?.color ?? 0xffffff, engine);
      const turrets: TurretState[] = view.model.turrets.filter((t) => t.mount.group !== 'torpedo').map((rig) => {
        const w = spec.weapons[rig.mount.group];
        const cal = w?.kind === 'gun' ? w.caliber : 100;
        return { rig, yawGoal: rig.yaw.rotation.y, pitchGoal: 0, recoil: 0, len: Math.max(1, (cal / 1000) * 48) };
      });
      this.tracks.push({ id: ship.id, name: ship.name, owner: ship.owner, view, heading: start[2] / 100, turrets, paths, ends, start, sinkAt, color: owner?.color ?? 0xffffff, classId: ship.classId });
    }
    // Zuerst einem Schiff des ersten Spielers folgen
    this.followId = this.tracks.find((t) => t.owner === state.players[0]?.id && t.sinkAt !== -1)?.id ?? this.tracks[0]?.id ?? null;
    this.buildActions();
    this.frameCamera(true);
  }

  private roundStart(k: number): number {
    return INTRO + k * REPLAY_ROUND_SECONDS;
  }

  private shipPos(tr: ShipTrack, k: number, f: number): { x: number; y: number; h: number } {
    if (k < 0) return { x: tr.start[0], y: tr.start[1], h: tr.start[2] / 100 };
    if (k >= this.rounds.length) {
      const e = tr.ends[tr.ends.length - 1] ?? tr.start;
      return { x: e[0], y: e[1], h: e[2] / 100 };
    }
    const p = tr.paths[k];
    if (!p) {
      const e = k > 0 ? tr.ends[k - 1]! : tr.start;
      return { x: e[0], y: e[1], h: e[2] / 100 };
    }
    const u = Math.min(p.length - 1 - 1e-6, Math.max(0, f * (p.length - 1)));
    const i = Math.floor(u), a = p[i]!, b = p[i + 1] ?? a, w = u - i;
    let dh = (b[2] - a[2]) / 100;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    return { x: a[0] + (b[0] - a[0]) * w, y: a[1] + (b[1] - a[1]) * w, h: a[2] / 100 + dh * w };
  }

  private buildActions(): void {
    const acts: Action[] = [];
    this.rounds.forEach((r, k) => {
      const t0 = this.roundStart(k), D = REPLAY_ROUND_SECONDS;
      const n = r.shots.length;
      r.shots.forEach((sh, i) => {
        const tf = t0 + D * (0.3 + 0.5 * (n > 1 ? i / (n - 1) : 0));
        acts.push({ t: Math.max(0, tf - AIM_LEAD), run: () => this.aim(sh.s, sh.c, sh.i[0]) });
        acts.push({ t: tf, run: () => this.fireShot(sh.s, sh.c, sh.x, sh.y, sh.i, tf, r.round) });
      });
      for (const [x, y] of r.torps) acts.push({ t: t0 + D * 0.4, run: () => this.effects.splash(toWorld(x, y, new THREE.Vector3()), 70) });
      r.dc.forEach(([x, y], i) => {
        acts.push({ t: t0 + D * 0.45 + i * 0.1, run: () => this.effects.splash(toWorld(x, y, new THREE.Vector3()), 40) });
        acts.push({ t: t0 + D * 0.7 + i * 0.12, run: () => this.effects.splash(toWorld(x, y, new THREE.Vector3()), 300) });
      });
      for (const e of r.events) {
        if (e.kind === 'torpedoRun' && e.hit) {
          acts.push({ t: t0 + D, run: () => {
            const p = toWorld(e.toX, e.toY, new THREE.Vector3());
            this.effects.explosion(p.clone().setY(3), 14, true);
            this.effects.splash(p, 380);
            this.showHit(e.hit!, r.round, 'torpedo', null, e.owner);
          } });
        } else if (e.kind === 'flight' && e.attack) {
          const a = e.attack;
          acts.push({ t: t0 + D * (0.45 + 0.55 * a.at), run: () => this.airStrike(e) });
        }
      }
    });
    for (const tr of this.tracks) {
      if (tr.sinkAt === null || tr.sinkAt < 0) continue;
      const tr2 = tr;
      acts.push({ t: this.roundStart(tr.sinkAt) + REPLAY_ROUND_SECONDS * 0.92, run: () => {
        const p = tr2.view.position;
        this.effects.explosion(p.clone().setY(10), 22, true);
        this.setFocus(p.clone().setY(0), 750, this.time + 3.5, 2);
      } });
    }
    this.actions = acts.sort((a, b) => a.t - b.t);
  }

  /** Türme der Waffengruppe mit diesem Kaliber (Hauptartillerie bevorzugt). */
  private gunTurrets(tr: ShipTrack, caliber: number): { list: TurretState[]; v: number; maxEl: number } {
    const spec = SHIP_CLASSES[tr.classId];
    for (const g of ['main', 'secondary'] as const) {
      const w = spec.weapons[g];
      if (w?.kind === 'gun' && w.caliber === caliber) {
        return { list: tr.turrets.filter((t) => t.rig.mount.group === g), v: w.muzzleVelocity, maxEl: w.maxElevation };
      }
    }
    const w = spec.weapons.main;
    return { list: tr.turrets.filter((t) => t.rig.mount.group === 'main'), v: w?.kind === 'gun' ? w.muzzleVelocity : 350, maxEl: w?.kind === 'gun' ? w.maxElevation : 40 };
  }

  /**
   * Türme auf ein Ziel richten. Gibt die Türme zurück, die das Ziel erfassen können
   * (Seitenrichtbereich); die übrigen bleiben in Grundstellung.
   */
  private aim(shooter: string, caliber: number, target: [number, number, number] | undefined): TurretState[] {
    const tr = this.tracks.find((s) => s.id === shooter);
    if (!tr || !target) return [];
    const p = tr.view.position;
    const fx = p.x, fy = -p.z;
    const bearing = Math.atan2(target[0] - fx, target[1] - fy);
    const range = Math.hypot(target[0] - fx, target[1] - fy);
    const { list, v, maxEl } = this.gunTurrets(tr, caliber);
    const el = elevationFor(range, v, maxEl);
    const able: TurretState[] = [];
    for (const t of list) {
      const center = (t.rig.mount.facing * Math.PI) / 180;
      let rel = bearing - tr.heading - center;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const arc = (t.rig.mount.arc * Math.PI) / 180;
      if (Math.abs(rel) <= arc + 0.05) {
        t.yawGoal = -(center + rel);
        t.pitchGoal = el;
        able.push(t);
      } else {
        t.yawGoal = -center;
        t.pitchGoal = 0;
      }
    }
    return able.length > 0 ? able : list;
  }

  private fireShot(shooter: string, caliber: number, x: number, y: number, impacts: [number, number, number][], t: number, round: number): void {
    const tr = this.tracks.find((s) => s.id === shooter);
    const origin = tr ? tr.view.position : toWorld(x, y, new THREE.Vector3());
    const fx = origin.x, fy = -origin.z;
    const first = impacts[0];
    if (!first) return;
    // Mündungen: Türme sofort auf Endstellung (falls das Schwenken nicht fertig wurde)
    const muzzles: { pos: THREE.Vector3; dir: THREE.Vector3 }[] = [];
    if (tr && tr.view.model.root.visible) {
      const turrets = this.aim(shooter, caliber, first);
      for (const ts of turrets) {
        ts.rig.yaw.rotation.y = ts.yawGoal;
        ts.rig.pitch.rotation.x = ts.pitchGoal;
      }
      tr.view.model.root.updateMatrixWorld(true);
      for (const ts of turrets) {
        const pos = ts.rig.pitch.localToWorld(ts.rig.muzzle.clone());
        const back = ts.rig.pitch.localToWorld(ts.rig.muzzle.clone().add(new THREE.Vector3(0, 0, 4)));
        muzzles.push({ pos, dir: pos.clone().sub(back).normalize() });
        ts.recoil = 1;
      }
    }
    if (muzzles.length === 0) {
      const dir = new THREE.Vector3(first[0] - fx, 0.3, -(first[1] - fy)).normalize();
      muzzles.push({ pos: origin.clone().setY(12), dir });
    }
    for (const m of muzzles) this.effects.muzzle(m.pos, m.dir, caliber, Math.min(1, 0.9 / muzzles.length));
    const target = new THREE.Vector3(fx + (first[0] - fx) * 0.85, 0, -(fy + (first[1] - fy) * 0.85));
    const span = Math.hypot(first[0] - fx, first[1] - fy);
    this.setFocus(target, Math.min(2200, Math.max(1000, span * 0.5)), t + 2.2, 1);
    if (shooter === this.followId) this.followAim = { bearing: Math.atan2(first[0] - fx, first[1] - fy), until: t + 2.6 };
    impacts.forEach(([ix, iy, hit], i) => {
      const m = muzzles[i % muzzles.length]!;
      const dist = Math.hypot(ix - fx, iy - fy);
      const mesh = new THREE.Mesh(shellGeo, this.shellMat);
      mesh.scale.setScalar(1 + caliber / 120);
      mesh.visible = false;
      const trailPos = new Float32Array(TRAIL_N * 3);
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
      const col = new Float32Array(TRAIL_N * 3);
      for (let k = 0; k < TRAIL_N; k++) {
        const f = Math.pow(1 - k / (TRAIL_N - 1), 1.5);
        col[k * 3] = f; col[k * 3 + 1] = (0.55 + 0.4 * f) * f; col[k * 3 + 2] = 0.25 * f * f;
      }
      tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const trail = new THREE.Line(tg, this.trailMat);
      trail.frustumCulled = false;
      trail.visible = false;
      this.engine.scene.add(mesh, trail);
      this.shells.push({ mesh, trail, trailPos, from: m.pos.clone(), x1: ix, y1: iy, t0: t + i * 0.04, dur: 0.8 + dist / 6000, h: Math.max(60, dist * 0.12), hit: hit === 1, caliber, done: false, round, owner: tr?.owner ?? null });
    });
  }

  /** Schiff am Einschlagpunkt (nächstes sichtbares innerhalb seiner Länge). */
  private shipAt(x: number, y: number): ShipTrack | null {
    let best: { tr: ShipTrack; d: number } | null = null;
    for (const tr of this.tracks) {
      if (!tr.view.model.root.visible) continue;
      const p = tr.view.position;
      const d = Math.hypot(p.x - x, -p.z - y);
      if (d < SHIP_CLASSES[tr.classId].length * 0.8 && (!best || d < best.d)) best = { tr, d };
    }
    return best?.tr ?? null;
  }

  /**
   * Treffermeldung über dem Schiff wie im Spiel. Die Einzelheiten stammen aus dem
   * Trefferprotokoll des Ziels (Runde, Waffe, Schütze); fehlt ein passender Eintrag, steht nur
   * „Treffer!“ da.
   */
  private showHit(shipId: string, round: number, kind: HitKind, caliber: number | null, by: PlayerId | null): HitRecord | null {
    const tr = this.tracks.find((t) => t.id === shipId);
    const ship = this.state.ships.find((s) => s.id === shipId);
    if (!tr || !ship) return null;
    const rec = ship.damage.hitLog.find((h) => !this.shownHits.has(h) && h.round === round && h.kind === kind
      && (caliber === null || h.caliber === caliber) && (by === null || h.by === by)) ?? null;
    if (rec) this.shownHits.add(rec);
    const pos = tr.view.position.clone().setY(30);
    let text = kind === 'torpedo' ? `Torpedotreffer: ${tr.name}` : 'Treffer!';
    let style: FloatingTextStyle = 'bad';
    if (rec && kind === 'shell' && rec.outcome && rec.zone) {
      text = `${OUTCOME_LABEL[rec.outcome]} – ${ZONE_LABEL[rec.zone]}`;
      style = rec.outcome === 'penetration' || rec.outcome === 'heHit' ? 'bad' : rec.outcome === 'overpenetration' ? 'neutral' : 'info';
    }
    this.effects.floatingText(pos, text, style);
    return rec;
  }

  private setFocus(pos: THREE.Vector3, dist: number, until: number, prio: number): void {
    if (this.focus && this.focus.until > this.time && this.focus.prio > prio) return;
    if (this.focus && this.focus.until > this.time && this.focus.prio === prio && prio === 1) return;
    this.focus = { pos, dist, until, prio };
  }

  private airStrike(e: FlightEvent): void {
    const a = e.attack!;
    const base = toWorld(a.x, a.y, new THREE.Vector3());
    this.setFocus(base.clone(), 1300, this.time + 2.5, 1);
    for (let i = 0; i < a.drops; i++) {
      const p = base.clone().add(new THREE.Vector3((Math.random() - 0.5) * 120, 0, (Math.random() - 0.5) * 120));
      if (i < a.hits) this.effects.explosion(p.clone().setY(6), 14, true);
      this.effects.splash(p, e.type === 'diveBomber' ? 260 : 330);
    }
  }

  /** Zurück auf Anfang (alle Effekte und Animationen zurücksetzen). */
  restart(): void {
    this.time = 0;
    this.next = 0;
    this.lastRound = -1;
    for (const s of this.shells) this.removeShell(s);
    this.shells = [];
    this.effects.clear();
    this.focus = null;
    this.followAim = null;
    this.shownHits.clear();
    for (const tr of this.tracks) {
      tr.view.sink = 0; tr.view.listAngle = 0; tr.view.trimAngle = 0; tr.view.wake.reset();
      for (const t of tr.turrets) {
        t.yawGoal = -(t.rig.mount.facing * Math.PI) / 180;
        t.pitchGoal = 0;
        t.recoil = 0;
        t.rig.yaw.rotation.y = t.yawGoal;
        t.rig.pitch.rotation.x = 0;
        t.rig.pitch.position.z = 0;
      }
    }
    this.frameCamera(true);
  }

  private removeShell(s: Shell): void {
    this.engine.scene.remove(s.mesh, s.trail);
    s.trail.geometry.dispose();
  }

  // ---- Verfolgerkamera -----------------------------------------------------------

  /** Schiffe, denen man folgen kann (noch nicht untergegangen) */
  private followable(): ShipTrack[] {
    const alive = this.tracks.filter((tr) => tr.view.model.root.visible);
    return alive.length > 0 ? alive : this.tracks;
  }

  get followed(): { name: string; color: number } | null {
    const tr = this.tracks.find((t) => t.id === this.followId);
    return tr ? { name: tr.name, color: tr.color } : null;
  }

  /** Nächstes/vorheriges Schiff verfolgen. */
  followNext(dir: 1 | -1): void {
    const list = this.followable();
    if (list.length === 0) return;
    const i = list.findIndex((t) => t.id === this.followId);
    const next = list[(i + dir + list.length) % list.length]!;
    this.follow(next.id);
  }

  follow(id: string): void {
    this.followId = id;
    this.followAim = null;
    this.cameraMode = 'follow';
    this.autoCamera = true;
    this.onFollowChange?.();
  }

  /** Schiff unter einem Bildschirmpunkt (für Antippen), sonst null. */
  pickShip(clientX: number, clientY: number): string | null {
    const cam = this.engine.rig.camera;
    const rect = this.engine.canvas.getBoundingClientRect();
    let best: string | null = null, bestD = 60;
    const v = new THREE.Vector3();
    for (const tr of this.tracks) {
      if (!tr.view.model.root.visible) continue;
      v.copy(tr.view.position).setY(8).project(cam);
      if (v.z > 1) continue;
      const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width, sy = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(sx - clientX, sy - clientY);
      if (d < bestD) { bestD = d; best = tr.id; }
    }
    return best;
  }

  get finished(): boolean {
    return this.time >= this.duration;
  }

  get roundIndex(): number {
    return Math.max(0, Math.min(this.rounds.length - 1, Math.floor((this.time - INTRO) / REPLAY_ROUND_SECONDS)));
  }

  update(dt: number): void {
    if (!this.paused && !this.finished) this.time = Math.min(this.duration, this.time + dt * this.speed);
    const t = this.time;
    const step = this.paused ? 0 : dt * this.speed;
    while (this.next < this.actions.length && this.actions[this.next]!.t <= t) this.actions[this.next++]!.run();
    const k = Math.floor((t - INTRO) / REPLAY_ROUND_SECONDS);
    const f = Math.min(1, Math.max(0, ((t - INTRO) - k * REPLAY_ROUND_SECONDS) / REPLAY_ROUND_SECONDS));
    if (k !== this.lastRound && k >= 0 && k < this.rounds.length) {
      this.lastRound = k;
      this.onRound?.(k);
    }
    // Schiffe
    for (const tr of this.tracks) {
      const v = tr.view;
      const pos = this.shipPos(tr, Math.min(k, this.rounds.length), f);
      const sinkStart = tr.sinkAt === null ? Infinity : tr.sinkAt < 0 ? -Infinity : this.roundStart(tr.sinkAt) + REPLAY_ROUND_SECONDS * 0.92;
      const spec = SHIP_CLASSES[tr.classId];
      const depth = spec.draft + spec.freeboard + 30;
      if (t >= sinkStart) {
        const st = t - sinkStart;
        v.sink = sinkStart === -Infinity ? depth : Math.min(depth, st * 3);
        v.listAngle = Math.min(0.5, st * 0.1);
        v.trimAngle = -Math.min(0.3, st * 0.05);
      } else {
        v.sink = 0; v.listAngle = 0; v.trimAngle = 0;
      }
      v.model.root.visible = v.sink < depth - 4;
      const prev = { x: v.position.x, y: -v.position.z };
      const sp = step > 0 ? Math.hypot(pos.x - prev.x, pos.y - prev.y) / Math.max(1e-3, dt) : 0;
      tr.heading = pos.h;
      v.update({ x: pos.x, y: pos.y, heading: pos.h, speed: Math.min(18, sp / Math.max(1, this.speed * 10)), rudder: 0 }, dt, this.engine.time);
      // Türme schwenken zum Ziel, Rohre federn nach dem Schuss zurück
      for (const ts of tr.turrets) {
        const y = ts.rig.yaw.rotation.y;
        let d = ts.yawGoal - y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const my = TRAVERSE_RATE * step;
        ts.rig.yaw.rotation.y = y + Math.max(-my, Math.min(my, d));
        const pd = ts.pitchGoal - ts.rig.pitch.rotation.x;
        const mp = ELEVATE_RATE * step;
        ts.rig.pitch.rotation.x += Math.max(-mp, Math.min(mp, pd));
        if (ts.recoil > 0) ts.recoil = Math.max(0, ts.recoil - step * 1.6);
        // schneller Rückstoß, langsamer Vorlauf
        const r = ts.recoil > 0.85 ? (1 - ts.recoil) / 0.15 : ts.recoil / 0.85;
        ts.rig.pitch.position.z = ts.len * 0.18 * r;
      }
      v.model.marker.visible = false;
      if (v.model.root.visible) this.engine.markers.set(`rp-${tr.id}`, tr.color, 'ship', v.position, pos.h, 0.9);
      else this.engine.markers.remove(`rp-${tr.id}`);
    }
    // Granaten
    for (const s of this.shells) {
      if (s.done) continue;
      const u = (t - s.t0) / s.dur;
      if (u < 0) { s.mesh.visible = false; continue; }
      if (!s.mesh.visible) {
        // Spur beginnt an der Mündung
        for (let k = 0; k < TRAIL_N; k++) s.trailPos.set([s.from.x, s.from.y, s.from.z], k * 3);
      }
      s.mesh.visible = true;
      s.trail.visible = true;
      if (u >= 1) {
        s.done = true;
        this.removeShell(s);
        const p = toWorld(s.x1, s.y1, new THREE.Vector3());
        if (s.hit) {
          const ship = this.shipAt(s.x1, s.y1);
          const rec = ship ? this.showHit(ship.id, s.round, 'shell', s.caliber, s.owner) : null;
          const o = rec?.outcome;
          const dir = new THREE.Vector3(s.x1 - s.from.x, -s.h * 0.5, -s.y1 - s.from.z);
          this.effects.shellHit(p.clone().setY(6), s.caliber, !o || o === 'penetration' ? 'penetration' : o === 'heHit' ? 'he' : o === 'overpenetration' ? 'over' : 'blocked', dir);
        }
        else this.effects.splash(p, s.caliber);
        continue;
      }
      const ex = s.x1, ez = -s.y1;
      s.mesh.position.set(s.from.x + (ex - s.from.x) * u, s.from.y * (1 - u) + 4 * s.h * u * (1 - u), s.from.z + (ez - s.from.z) * u);
      if (step > 0) {
        s.trailPos.copyWithin(3, 0, (TRAIL_N - 1) * 3);
        s.trailPos.set([s.mesh.position.x, s.mesh.position.y, s.mesh.position.z], 0);
        (s.trail.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }
    }
    this.shells = this.shells.filter((s) => !s.done);
    // Torpedoläufe und Flüge des Rundenendes
    const activeRibbons = new Set<string>();
    const activePlanes = new Set<string>();
    if (k >= 0 && k < this.rounds.length) {
      for (const e of this.rounds[k]!.events) {
        if (e.kind === 'torpedoRun') this.drawTorpedo(e, f, activeRibbons);
        else this.drawFlight(e, f, activePlanes);
      }
    }
    for (const [id, r] of this.ribbons) {
      if (activeRibbons.has(id)) { r.update(this.engine.rig.camera); continue; }
      this.engine.scene.remove(r.mesh); r.dispose(); this.ribbons.delete(id);
    }
    for (const [id, m] of this.planes) {
      if (activePlanes.has(id)) continue;
      this.engine.scene.remove(m); m.dispose(); this.planes.delete(id);
      this.engine.markers.remove(`rpa-${id}`);
    }
    if (this.autoCamera) this.frameCamera(false, dt);
    else this.lastView = null;
  }

  private drawTorpedo(e: TorpedoRunEvent, f: number, active: Set<string>): void {
    const u = (f - 0.5) / 0.5;
    if (u <= 0 || (u >= 1 && e.hit)) return;
    const x = e.fromX + (e.toX - e.fromX) * Math.min(1, u), y = e.fromY + (e.toY - e.fromY) * Math.min(1, u);
    let r = this.ribbons.get(e.id);
    if (!r) { r = new PathRibbon(0xf4fbff, 0.8, false, 2.5); this.engine.scene.add(r.mesh); this.ribbons.set(e.id, r); }
    const back = Math.max(0, Math.min(1, u) - 0.35);
    r.setPoints([{ x: e.fromX + (e.toX - e.fromX) * back, z: -(e.fromY + (e.toY - e.fromY) * back) }, { x, z: -y }]);
    active.add(e.id);
  }

  private drawFlight(e: FlightEvent, f: number, active: Set<string>): void {
    const u = (f - 0.45) / 0.55;
    if (u <= 0 || u >= 1) return;
    const planes = e.attack && u > e.attack.at ? e.planesTo : e.planesFrom;
    if (planes <= 0) return;
    let m = this.planes.get(e.id);
    if (!m) {
      const color = this.state.players.find((p) => p.id === e.owner)?.color ?? 0xffffff;
      let mat = this.planeMats.get(color);
      if (!mat) { mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0x6a7068), 0.45) }); this.planeMats.set(color, mat); }
      m = new THREE.InstancedMesh(planeGeo, mat, MAX_PLANES);
      m.frustumCulled = false;
      this.engine.scene.add(m);
      this.planes.set(e.id, m);
    }
    const p = samplePolyline(e.path, u);
    placeFormation(m, p.x, p.y, AIR_ALTITUDE[e.type], p.heading, planes);
    const color = this.state.players.find((pl) => pl.id === e.owner)?.color ?? 0xffffff;
    this.engine.markers.set(`rpa-${e.id}`, color, 'plane', new THREE.Vector3(p.x, 0, -p.y), p.heading, 0.7);
    active.add(e.id);
  }

  /**
   * Auto-Kamera. Verfolgermodus: schräg hinter dem gewählten Schiff, beim Feuern Blick über die
   * Schulter in Schussrichtung; sinkt es, bleibt die Kamera bis zum Untergang und wechselt dann
   * zum nächsten Schiff. Übersicht: kreist über allen Schiffen und springt zu Ereignissen.
   */
  /** Eigene Kameraführung beim Folgen zurücksetzen. */
  resetFollowView(): void {
    this.userYaw = 0;
    this.userPitch = 0;
    this.userZoom = 1;
  }

  private frameCamera(instant: boolean, dt = 0): void {
    if (this.cameraMode === 'follow' && this.frameFollow(instant, dt)) return;
    this.lastView = null;
    const alive = this.tracks.filter((tr) => tr.view.model.root.visible);
    const list = alive.length > 0 ? alive : this.tracks;
    if (list.length === 0) return;
    const c = new THREE.Vector3();
    for (const tr of list) c.add(tr.view.position);
    c.divideScalar(list.length).setY(0);
    let spread = 0;
    for (const tr of list) spread = Math.max(spread, tr.view.position.distanceTo(c));
    let goalDist = Math.min(4800, Math.max(900, spread * 1.6 + 500));
    let goal = c;
    if (this.focus && this.focus.until > this.time) { goal = this.focus.pos; goalDist = this.focus.dist; }
    if (instant) { this.camTarget.copy(goal); this.camDist = goalDist; }
    else {
      const f = Math.min(1, dt * 1.1 * Math.min(3, this.speed));
      this.camTarget.lerp(goal, f);
      this.camDist += (goalDist - this.camDist) * f;
      this.camYaw += dt * 0.05 * Math.min(2, this.speed);
    }
    this.engine.rig.setTarget(this.camTarget, true);
    this.engine.rig.setView(this.camYaw, 0.32 + 0.18 * Math.min(1, this.camDist / 4800), this.camDist, true);
  }

  private followSwitchAt = 0;

  private frameFollow(instant: boolean, dt: number): boolean {
    let tr = this.tracks.find((t) => t.id === this.followId);
    if (tr && !tr.view.model.root.visible) {
      // Untergegangen: kurz verweilen, dann zum nächsten Schiff
      if (this.followSwitchAt === 0) this.followSwitchAt = this.time + 1.5;
      if (this.time >= this.followSwitchAt) {
        const next = this.tracks.find((t) => t.view.model.root.visible && t.owner === tr!.owner) ?? this.tracks.find((t) => t.view.model.root.visible);
        if (next) { this.followSwitchAt = 0; this.follow(next.id); tr = next; }
      }
    } else this.followSwitchAt = 0;
    if (!tr) return false;
    const spec = SHIP_CLASSES[tr.classId];
    let goalDist = Math.max(170, Math.min(560, spec.length * 1.7 + 60));
    let yawGoal = -tr.heading + FOLLOW_YAW;
    let pitch = 0.2;
    if (this.followAim && this.followAim.until > this.time) {
      // seitlich zur Schussrichtung: Mündungsfeuer und abfliegende Granaten im Bild
      yawGoal = -this.followAim.bearing + 1.15;
      goalDist *= 1.25;
      pitch = 0.14;
    }
    if (tr.view.sink > 0) { goalDist *= 1.4; pitch = 0.26; }
    // Hat der Spieler gewischt oder gezoomt? Die Kamera hat dann andere Zielwerte als zuletzt gesetzt.
    const rig = this.engine.rig;
    if (this.lastView) {
      const g = rig.goalView;
      this.userYaw += g.yaw - this.lastView.yaw;
      this.userPitch += g.pitch - this.lastView.pitch;
      if (this.lastView.distance > 0) this.userZoom = Math.min(8, Math.max(0.25, this.userZoom * (g.distance / this.lastView.distance)));
    }
    const goal = tr.view.position.clone().setY(0);
    if (instant) {
      this.camTarget.copy(goal);
      this.camDist = goalDist;
      this.camYaw = yawGoal;
    } else {
      const sp = Math.min(3, Math.max(0.5, this.speed));
      const f = Math.min(1, dt * 3 * sp);
      this.camTarget.lerp(goal, f);
      this.camDist += (goalDist - this.camDist) * Math.min(1, dt * 1.2 * sp);
      let d = yawGoal - this.camYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.camYaw += d * Math.min(1, dt * 1.1 * sp);
    }
    const yaw = this.camYaw + this.userYaw;
    const p = Math.min(1.45, Math.max(0.03, pitch + this.userPitch));
    this.userPitch = p - pitch;
    const dist = this.camDist * this.userZoom;
    rig.setTarget(this.camTarget, true);
    rig.setView(yaw, p, dist, true);
    this.lastView = { yaw, pitch: p, distance: dist };
    return true;
  }

  dispose(): void {
    for (const tr of this.tracks) { tr.view.dispose(); this.engine.markers.remove(`rp-${tr.id}`); }
    for (const s of this.shells) this.removeShell(s);
    for (const r of this.ribbons.values()) { this.engine.scene.remove(r.mesh); r.dispose(); }
    for (const [id, m] of this.planes) { this.engine.scene.remove(m); m.dispose(); this.engine.markers.remove(`rpa-${id}`); }
    for (const m of this.planeMats.values()) m.dispose();
    this.shellMat.dispose();
    this.trailMat.dispose();
  }
}
