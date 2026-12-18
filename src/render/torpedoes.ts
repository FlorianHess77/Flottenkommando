import * as THREE from 'three';
import type { GameState, PlayerId, RoundEvent, TorpedoState } from '../core/state';
import { canSeeTorpedo } from '../core/underwater';
import type { Engine } from './engine';
import { RibbonBatch } from './pathRibbon';

const bodyGeo = new THREE.CylinderGeometry(0.35, 0.35, 7, 6).rotateX(Math.PI / 2);
const bodyMat = new THREE.MeshBasicMaterial({ color: 0x1c1f22 });

type TorpedoRun = Extract<RoundEvent, { kind: 'torpedoRun' }>;

interface Replay {
  runs: TorpedoRun[];
  t: number;
  duration: number;
  done: Set<string>;
  onHit: (run: TorpedoRun) => void;
  resolve: () => void;
}

const TRAIL_LENGTH = 420;

const MAX_BODIES = 256;

/**
 * Darstellung der Torpedos: dunkler Körper knapp unter der Oberfläche, weiße Blasenspur,
 * für eigene Torpedos die Vorschau der nächsten Runde. Spielt im Rundenende die Läufe ab.
 *
 * Leistung: Alle Körper sind ein InstancedMesh, alle Blasenspuren und alle Vorschaulinien je
 * ein gemeinsames Mesh. Egal wie viele Torpedos laufen, kostet das drei Zeichenaufrufe.
 */
export class TorpedoLayer {
  private readonly bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, MAX_BODIES);
  private readonly trails = new RibbonBatch(0.75);
  private readonly aheads = new RibbonBatch(0.6);
  /** Torpedos mit Kartensymbol (zum Aufräumen) */
  private readonly marked = new Set<string>();
  private replay: Replay | null = null;
  private readonly tmp = new THREE.Object3D();
  private count = 0;

  constructor(private readonly engine: Engine) {
    this.bodies.count = 0;
    this.bodies.frustumCulled = false;
    this.bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    engine.scene.add(this.bodies, this.trails.mesh, this.aheads.mesh);
  }

  get replaying(): boolean {
    return this.replay !== null;
  }

  /** Läufe der Rundenende-Phase abspielen; `onHit` beim Erreichen eines Treffers. */
  /** Zwischensequenz: Wiedergabe-Läufe unabhängig von der Sicht des Betrachters zeigen */
  publicReplay = false;

  playRuns(runs: TorpedoRun[], duration: number, onHit: (run: TorpedoRun) => void): Promise<void> {
    this.finishReplay();
    if (runs.length === 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.replay = { runs, t: 0, duration, done: new Set(), onHit, resolve };
    });
  }

  finishReplay(): void {
    const r = this.replay;
    if (!r) return;
    this.replay = null;
    for (const run of r.runs) if (run.hit && !r.done.has(run.id)) r.onHit(run);
    r.resolve();
  }

  /** Körper und Blasenspur eines Torpedos einreihen. */
  private place(x: number, y: number, heading: number, run: number): void {
    if (this.count < MAX_BODIES) {
      const o = this.tmp;
      o.position.set(x, 0.15, -y);
      o.rotation.set(0, -heading, 0);
      o.updateMatrix();
      this.bodies.setMatrixAt(this.count++, o.matrix);
    }
    const len = Math.min(TRAIL_LENGTH, Math.max(0, run));
    if (len <= 5) return;
    const sx = Math.sin(heading), sy = Math.cos(heading);
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i <= 8; i++) {
      const d = (len * i) / 8;
      pts.push({ x: x - sx * d, z: -(y - sy * d) });
    }
    this.trails.add(pts, 0xf4fbff, 3, false, true);
  }

  update(dt: number, state: GameState, viewer: PlayerId | null): void {
    const seen = new Set<string>();
    const cam = this.engine.rig.camera;
    const r = this.replay;
    if (r) r.t += dt;
    this.count = 0;
    this.trails.clear();
    this.aheads.clear();
    const colors = new Map(state.players.map((p) => [p.id, p.color]));
    const mpos = new THREE.Vector3();
    const showOne = (id: string, owner: PlayerId, x: number, y: number, heading: number, run: number, aheadLen: number): void => {
      const color = colors.get(owner) ?? 0xffffff;
      seen.add(id);
      this.place(x, y, heading, run);
      if (aheadLen > 1) {
        const sx = Math.sin(heading), sy = Math.cos(heading);
        this.aheads.add([{ x, z: -y }, { x: x + sx * aheadLen, z: -(y + sy * aheadLen) }], color, 2.5, true);
      }
      this.engine.markers.set(`torp-${id}`, color, 'torpedo', mpos.set(x, 0, -y), heading, 0.55);
      this.marked.add(id);
    };

    if (r) {
      const f = Math.min(1, r.t / r.duration);
      for (const run of r.runs) {
        if (r.done.has(run.id)) continue;
        const x = run.fromX + (run.toX - run.fromX) * f;
        const y = run.fromY + (run.toY - run.fromY) * f;
        if (!this.publicReplay && viewer !== null && !canSeeTorpedo(state, viewer, { x, y } as TorpedoState) && !canSeeTorpedo(state, viewer, { x: run.fromX, y: run.fromY } as TorpedoState) && run.owner !== viewer) continue;
        if (f >= 1 && run.hit) {
          r.done.add(run.id);
          r.onHit(run);
          continue;
        }
        const t = state.torpedoes.find((tt) => tt.id === run.id);
        const traveled = Math.hypot(x - run.fromX, y - run.fromY) + (t ? t.run - Math.hypot(run.toX - run.fromX, run.toY - run.fromY) : TRAIL_LENGTH);
        showOne(run.id, run.owner, x, y, run.heading, traveled, 0);
      }
      if (r.t >= r.duration) this.finishReplay();
    } else if (viewer !== null) {
      for (const t of state.torpedoes) {
        if (!canSeeTorpedo(state, viewer, t)) continue;
        const ahead = t.owner === viewer ? Math.min(t.speed * 60, t.range - t.run) : 0;
        showOne(t.id, t.owner, t.x, t.y, t.heading, t.run, ahead);
      }
    }
    this.bodies.count = this.count;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.trails.update(cam);
    this.aheads.update(cam);
    for (const id of this.marked) {
      if (seen.has(id)) continue;
      this.marked.delete(id);
      this.engine.markers.remove(`torp-${id}`);
    }
  }

  dispose(): void {
    this.finishReplay();
    for (const id of this.marked) this.engine.markers.remove(`torp-${id}`);
    this.marked.clear();
    this.engine.scene.remove(this.bodies, this.trails.mesh, this.aheads.mesh);
    this.bodies.dispose();
    this.trails.dispose();
    this.aheads.dispose();
  }
}
