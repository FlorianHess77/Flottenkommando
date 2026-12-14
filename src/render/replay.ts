import * as THREE from 'three';
import { SHIP_CLASSES } from '../core/config/ships';
import { NATIONS } from '../core/config/nations';
import { AIR_ALTITUDE } from '../core/air';
import type { HistoryRound } from '../core/history';
import type { FlightEvent, GameState, TorpedoRunEvent } from '../core/state';
import type { Engine } from './engine';
import type { Effects } from './effects';
import { ShipView, toWorld } from './shipView';
import { PathRibbon } from './pathRibbon';
import { MAX_PLANES, placeFormation, planeGeo, samplePolyline } from './aircraft';

/** Echtzeit-Sekunden je Spielrunde im Rückblick (bei Tempo 1×). */
/** Dauer einer Runde im Rückblick bei 1× (s). */
export const REPLAY_ROUND_SECONDS = 10;
const INTRO = 1.5;
const OUTRO = 4;

interface ShipTrack {
  id: string;
  view: ShipView;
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
  x0: number; y0: number; x1: number; y1: number;
  t0: number; dur: number; h: number;
  hit: boolean; caliber: number; done: boolean;
}

interface Action {
  t: number;
  run: () => void;
}

const shellGeo = new THREE.SphereGeometry(1, 6, 4);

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
  private readonly tracks: ShipTrack[] = [];
  private actions: Action[] = [];
  private next = 0;
  private shells: Shell[] = [];
  private readonly shellMat = new THREE.MeshBasicMaterial({ color: 0xffc070 });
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
      const view = new ShipView(SHIP_CLASSES[ship.classId], NATIONS[owner?.nation ?? 'rn'], owner?.color ?? 0xffffff, engine);
      this.tracks.push({ id: ship.id, view, paths, ends, start, sinkAt, color: owner?.color ?? 0xffffff, classId: ship.classId });
    }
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
        acts.push({ t: tf, run: () => this.fireShot(sh.s, sh.c, sh.x, sh.y, sh.i, tf) });
      });
      for (const [x, y] of r.torps) acts.push({ t: t0 + D * 0.4, run: () => this.effects.splash(toWorld(x, y, new THREE.Vector3()), 70) });
      r.dc.forEach(([x, y], i) => {
        acts.push({ t: t0 + D * 0.45 + i * 0.1, run: () => this.effects.splash(toWorld(x, y, new THREE.Vector3()), 40) });
        acts.push({ t: t0 + D * 0.7 + i * 0.12, run: () => this.effects.splash(toWorld(x, y, new THREE.Vector3()), 300) });
      });
      for (const e of r.events) {
        if (e.kind === 'torpedoRun' && e.hit) {
          acts.push({ t: t0 + D, run: () => { const p = toWorld(e.toX, e.toY, new THREE.Vector3()); this.effects.explosion(p.clone().setY(3), 14, true); this.effects.splash(p, 380); } });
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

  private fireShot(shooter: string, caliber: number, x: number, y: number, impacts: [number, number, number][], t: number): void {
    const tr = this.tracks.find((s) => s.id === shooter);
    const from = tr ? tr.view.position : toWorld(x, y, new THREE.Vector3());
    const fx = from.x, fy = -from.z;
    if (impacts[0]) {
      const dir = new THREE.Vector3(impacts[0][0] - fx, 0.3, -(impacts[0][1] - fy)).normalize();
      this.effects.muzzle(from.clone().setY(12), dir, caliber);
    }
    const first = impacts[0];
    if (first) {
      const target = new THREE.Vector3(fx + (first[0] - fx) * 0.85, 0, -(fy + (first[1] - fy) * 0.85));
      const span = Math.hypot(first[0] - fx, first[1] - fy);
      this.setFocus(target, Math.min(2200, Math.max(1000, span * 0.5)), t + 2.2, 1);
    }
    impacts.forEach(([ix, iy, hit], i) => {
      const dist = Math.hypot(ix - fx, iy - fy);
      const mesh = new THREE.Mesh(shellGeo, this.shellMat);
      mesh.scale.setScalar(2 + caliber / 80);
      this.engine.scene.add(mesh);
      this.shells.push({ mesh, x0: fx, y0: fy, x1: ix, y1: iy, t0: t + i * 0.05, dur: 0.8 + dist / 6000, h: Math.max(60, dist * 0.12), hit: hit === 1, caliber, done: false });
    });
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
    for (const s of this.shells) this.engine.scene.remove(s.mesh);
    this.shells = [];
    this.effects.clear();
    this.focus = null;
    for (const tr of this.tracks) { tr.view.sink = 0; tr.view.listAngle = 0; tr.view.trimAngle = 0; tr.view.wake.reset(); }
    this.frameCamera(true);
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
      v.update({ x: pos.x, y: pos.y, heading: pos.h, speed: Math.min(18, sp / Math.max(1, this.speed * 10)), rudder: 0 }, dt, this.engine.time);
      v.model.marker.visible = false;
      if (v.model.root.visible) this.engine.markers.set(`rp-${tr.id}`, tr.color, 'ship', v.position, pos.h, 0.9);
      else this.engine.markers.remove(`rp-${tr.id}`);
    }
    // Granaten
    for (const s of this.shells) {
      if (s.done) continue;
      const u = (t - s.t0) / s.dur;
      if (u < 0) { s.mesh.visible = false; continue; }
      s.mesh.visible = true;
      if (u >= 1) {
        s.done = true;
        this.engine.scene.remove(s.mesh);
        const p = toWorld(s.x1, s.y1, new THREE.Vector3());
        if (s.hit) this.effects.shellHit(p.clone().setY(6), s.caliber, 'penetration');
        else this.effects.splash(p, s.caliber);
        continue;
      }
      s.mesh.position.set(s.x0 + (s.x1 - s.x0) * u, 12 + 4 * s.h * u * (1 - u), -(s.y0 + (s.y1 - s.y0) * u));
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

  /** Kamera: kreist langsam über allen schwimmenden Schiffen. */
  private frameCamera(instant: boolean, dt = 0): void {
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
    // Abwechselnd: Übersicht (jede dritte Runde) oder ein Schiff begleiten
    const k = Math.floor((this.time - INTRO) / REPLAY_ROUND_SECONDS);
    if (k >= 0 && k % 3 !== 0 && alive.length > 0 && !this.finished) {
      const subject = alive[(k * 7) % alive.length]!;
      goal = subject.view.position.clone().setY(0);
      goalDist = 1100;
    }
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

  dispose(): void {
    for (const tr of this.tracks) { tr.view.dispose(); this.engine.markers.remove(`rp-${tr.id}`); }
    for (const s of this.shells) this.engine.scene.remove(s.mesh);
    for (const r of this.ribbons.values()) { this.engine.scene.remove(r.mesh); r.dispose(); }
    for (const [id, m] of this.planes) { this.engine.scene.remove(m); m.dispose(); this.engine.markers.remove(`rpa-${id}`); }
    for (const m of this.planeMats.values()) m.dispose();
    this.shellMat.dispose();
  }
}
