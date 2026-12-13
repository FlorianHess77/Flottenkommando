import { audio } from '../platform/audio';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIR_ALTITUDE } from '../core/air';
import type { FlightEvent, GameState, PlayerId, SquadronState } from '../core/state';
import { canSeePoint } from '../core/visibility';
import type { Engine } from './engine';
import { PathRibbon } from './pathRibbon';

/** Einfaches Flugzeug (Rumpf, Tragflächen, Leitwerk), Bug in −Z; doppelt so groß wie echt für die Lesbarkeit. */
export const planeGeo = (() => {
  const parts = [
    new THREE.BoxGeometry(1.3, 1.3, 10),
    new THREE.BoxGeometry(13, 0.3, 2).translate(0, 0, -0.8),
    new THREE.BoxGeometry(4.5, 0.25, 1.2).translate(0, 0.2, 4.4),
    new THREE.BoxGeometry(0.25, 1.8, 1.2).translate(0, 1, 4.4),
  ];
  const g = mergeGeometries(parts)!;
  g.scale(2, 2, 2);
  return g;
})();

export const MAX_PLANES = 8;
/** V-Formation: Versatz (quer, längs) in m. */
const FORMATION: [number, number][] = [[0, 0], [-32, 34], [32, 34], [-64, 68], [64, 68], [-96, 102], [96, 102], [0, 70]];

interface View {
  mesh: THREE.InstancedMesh;
  route: PathRibbon;
  orbit: number;
}

interface Replay {
  flights: FlightEvent[];
  t: number;
  duration: number;
  attacked: Set<string>;
  fought: Set<string>;
  onAttack: (f: FlightEvent) => void;
  onDogfight: (f: FlightEvent, x: number, y: number) => void;
  resolve: () => void;
}

/**
 * Staffeln in der Luft: Formationen kleiner Flugzeuge in Spielerfarbe. Zwischen den
 * Rundenenden kreisen sie über ihrer Position; im Rundenende wird der Flug abgespielt.
 */
export class AircraftLayer {
  private readonly views = new Map<string, View>();
  private readonly mats = new Map<number, THREE.MeshLambertMaterial>();
  private replay: Replay | null = null;
  private readonly v = new THREE.Vector3();

  constructor(private readonly engine: Engine) {}

  get replaying(): boolean {
    return this.replay !== null;
  }

  /** Zwischensequenz: Wiedergabe-Flüge unabhängig von der Sicht des Betrachters zeigen */
  publicReplay = false;

  playFlights(flights: FlightEvent[], duration: number, onAttack: Replay['onAttack'], onDogfight: Replay['onDogfight']): Promise<void> {
    this.finishReplay();
    if (flights.length === 0) return Promise.resolve();
    audio.drone(duration);
    return new Promise((resolve) => {
      this.replay = { flights, t: 0, duration, attacked: new Set(), fought: new Set(), onAttack, onDogfight, resolve };
    });
  }

  finishReplay(): void {
    const r = this.replay;
    if (!r) return;
    this.replay = null;
    for (const f of r.flights) if (f.attack && !r.attacked.has(f.id)) r.onAttack(f);
    r.resolve();
  }

  private material(color: number): THREE.MeshLambertMaterial {
    let m = this.mats.get(color);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0x6a7068), 0.45) });
      this.mats.set(color, m);
    }
    return m;
  }

  private view(id: string, color: number): View {
    let v = this.views.get(id);
    if (!v) {
      const mesh = new THREE.InstancedMesh(planeGeo, this.material(color), MAX_PLANES);
      mesh.frustumCulled = false;
      v = { mesh, route: new PathRibbon(color, 0.55, true, 2), orbit: Math.random() * Math.PI * 2 };
      this.engine.scene.add(mesh, v.route.mesh);
      this.views.set(id, v);
    }
    return v;
  }

  private place(v: View, x: number, y: number, alt: number, heading: number, planes: number, bank: number): void {
    placeFormation(v.mesh, x, y, alt, heading, planes, bank);
    this.v.set(x, 0, -y);
  }

  update(dt: number, state: GameState, viewer: PlayerId | null): void {
    const seen = new Set<string>();
    const color = (owner: PlayerId): number => state.players.find((p) => p.id === owner)?.color ?? 0xffffff;
    const cam = this.engine.rig.camera;
    const r = this.replay;
    if (r) {
      r.t += dt;
      const f = Math.min(1, r.t / r.duration);
      for (const fl of r.flights) {
        const pos = samplePolyline(fl.path, f);
        const visible = this.publicReplay || viewer === null || fl.owner === viewer || canSeePoint(state, viewer, pos.x, pos.y);
        if (fl.attack && f >= fl.attack.at && !r.attacked.has(fl.id)) { r.attacked.add(fl.id); r.onAttack(fl); }
        if (fl.dogfight !== null && f >= fl.dogfight && !r.fought.has(fl.id)) { r.fought.add(fl.id); r.onDogfight(fl, pos.x, pos.y); }
        if (!visible) continue;
        const after = fl.attack && f > fl.attack.at;
        const planes = f >= 1 && fl.planesTo === 0 ? 0 : after || (fl.dogfight !== null && f > fl.dogfight) ? fl.planesTo : fl.planesFrom;
        if (planes <= 0 || (fl.landed && f >= 0.999)) continue;
        const v = this.view(fl.id, color(fl.owner));
        seen.add(fl.id);
        const attacking = fl.attack && fl.type === 'torpedoBomber' && Math.abs(f - fl.attack.at) < 0.12;
        this.place(v, pos.x, pos.y, attacking ? 40 : AIR_ALTITUDE[fl.type], pos.heading, planes, 0);
        v.route.setPoints([]);
        v.route.update(cam);
        this.engine.markers.set(`air-${fl.id}`, color(fl.owner), 'plane', this.v.set(pos.x, 0, -pos.y), pos.heading, 0.7);
      }
      if (r.t >= r.duration) this.finishReplay();
    } else if (viewer !== null) {
      for (const q of state.squadrons) {
        if (q.status === 'deck' || q.planes <= 0) continue;
        if (q.owner !== viewer && !canSeePoint(state, viewer, q.x, q.y)) continue;
        const v = this.view(q.id, color(q.owner));
        seen.add(q.id);
        // Zwischen den Rundenenden kreist die Staffel über ihrer Position
        v.orbit += dt * (q.status === 'patrol' ? 0.12 : 0.25);
        const rad = q.status === 'patrol' ? 600 : 220;
        const cx = q.status === 'patrol' ? q.targetX : q.x, cy = q.status === 'patrol' ? q.targetY : q.y;
        const x = cx + Math.sin(v.orbit) * rad, y = cy + Math.cos(v.orbit) * rad;
        this.place(v, x, y, AIR_ALTITUDE[q.type], v.orbit + Math.PI / 2, q.planes, -0.35);
        if (q.owner === viewer && q.status === 'outbound') {
          v.route.setPoints([{ x: q.x, z: -q.y }, { x: (q.x + q.targetX) / 2, z: -(q.y + q.targetY) / 2 }, { x: q.targetX, z: -q.targetY }]);
        } else if (q.owner === viewer && q.status === 'returning') {
          const c = state.ships.find((s) => s.id === q.carrier);
          v.route.setPoints(c ? [{ x: q.x, z: -q.y }, { x: c.motion.x, z: -c.motion.y }] : []);
        } else v.route.setPoints([]);
        v.route.update(cam);
        this.engine.markers.set(`air-${q.id}`, color(q.owner), 'plane', this.v.set(cx, 0, -cy), q.heading, 0.7);
      }
    }
    for (const [id, v] of this.views) {
      if (seen.has(id)) continue;
      this.remove(id, v);
    }
  }

  /** Position der Staffel in der Darstellung (für die Kamera). */
  positionOf(sq: SquadronState): THREE.Vector3 {
    return new THREE.Vector3(sq.x, AIR_ALTITUDE[sq.type], -sq.y);
  }

  private remove(id: string, v: View): void {
    this.engine.scene.remove(v.mesh, v.route.mesh);
    v.mesh.dispose();
    v.route.dispose();
    this.views.delete(id);
    this.engine.markers.remove(`air-${id}`);
  }

  dispose(): void {
    this.finishReplay();
    for (const [id, v] of this.views) this.remove(id, v);
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }
}

/** Punkt und Kurs auf einem Polygonzug bei Anteil f (gleichmäßig nach Wegpunkten). */
export function samplePolyline(path: [number, number][], f: number): { x: number; y: number; heading: number } {
  if (path.length === 0) return { x: 0, y: 0, heading: 0 };
  if (path.length === 1) return { x: path[0]![0], y: path[0]![1], heading: 0 };
  const u = Math.min(path.length - 1 - 1e-6, Math.max(0, f * (path.length - 1)));
  const i = Math.floor(u), k = u - i;
  const a = path[i]!, b = path[i + 1]!;
  let heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
  if (a[0] === b[0] && a[1] === b[1] && i > 0) {
    const p = path[i - 1]!;
    heading = Math.atan2(a[0] - p[0], a[1] - p[1]);
  }
  return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, heading };
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

/** Formation an Position (x, y) mit Kurs `heading` (Spielkoordinaten) in ein InstancedMesh legen. */
export function placeFormation(mesh: THREE.InstancedMesh, x: number, y: number, alt: number, heading: number, planes: number, bank = 0): void {
  const n = Math.max(0, Math.min(MAX_PLANES, planes));
  mesh.count = n;
  const sh = Math.sin(heading), ch = Math.cos(heading);
  tmpQ.setFromEuler(new THREE.Euler(0, -heading, bank, 'YXZ'));
  for (let i = 0; i < n; i++) {
    const [side, back] = FORMATION[i]!;
    // quer: Steuerbord = (cos h, −sin h); zurück: −(sin h, cos h)
    const gx = x + side * ch - back * sh;
    const gy = y - side * sh - back * ch;
    tmpV.set(gx, alt + ((i * 37) % 11) - 5, -gy);
    tmpM.compose(tmpV, tmpQ, ONE);
    mesh.setMatrixAt(i, tmpM);
  }
  mesh.instanceMatrix.needsUpdate = true;
}
