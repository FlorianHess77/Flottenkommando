import * as THREE from 'three';
import type { GameState, PlayerId, RoundEvent, TorpedoState } from '../core/state';
import { canSeeTorpedo } from '../core/underwater';
import type { Engine } from './engine';
import { PathRibbon } from './pathRibbon';

const bodyGeo = new THREE.CylinderGeometry(0.35, 0.35, 7, 6).rotateX(Math.PI / 2);
const bodyMat = new THREE.MeshBasicMaterial({ color: 0x1c1f22 });

interface View {
  body: THREE.Mesh;
  /** Blasenspur hinter dem Torpedo */
  trail: PathRibbon;
  /** Eigene Torpedos: Laufweg der nächsten Runde (gestrichelt) */
  ahead: PathRibbon;
}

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

/**
 * Darstellung der Torpedos: dunkler Körper knapp unter der Oberfläche, weiße Blasenspur,
 * für eigene Torpedos die Vorschau der nächsten Runde. Spielt im Rundenende die Läufe ab.
 */
export class TorpedoLayer {
  private readonly views = new Map<string, View>();
  private replay: Replay | null = null;

  constructor(private readonly engine: Engine) {}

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

  private view(id: string, color: number): View {
    let v = this.views.get(id);
    if (!v) {
      v = { body: new THREE.Mesh(bodyGeo, bodyMat), trail: new PathRibbon(0xf4fbff, 0.75, false, 3), ahead: new PathRibbon(color, 0.6, true, 2.5) };
      this.engine.scene.add(v.body, v.trail.mesh, v.ahead.mesh);
      this.views.set(id, v);
    }
    return v;
  }

  private place(v: View, x: number, y: number, heading: number, run: number): void {
    v.body.position.set(x, 0.15, -y);
    v.body.rotation.y = -heading;
    const len = Math.min(TRAIL_LENGTH, Math.max(0, run));
    const sx = Math.sin(heading), sy = Math.cos(heading);
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i <= 8; i++) {
      const d = (len * i) / 8;
      pts.push({ x: x - sx * d, z: -(y - sy * d) });
    }
    v.trail.setPoints(len > 5 ? pts : []);
  }

  update(dt: number, state: GameState, viewer: PlayerId | null): void {
    const seen = new Set<string>();
    const cam = this.engine.rig.camera;
    const r = this.replay;
    if (r) r.t += dt;
    const showOne = (id: string, owner: PlayerId, x: number, y: number, heading: number, run: number, aheadLen: number): void => {
      const color = state.players.find((p) => p.id === owner)?.color ?? 0xffffff;
      const v = this.view(id, color);
      seen.add(id);
      this.place(v, x, y, heading, run);
      if (aheadLen > 1) {
        const sx = Math.sin(heading), sy = Math.cos(heading);
        v.ahead.setPoints([{ x, z: -y }, { x: x + sx * aheadLen, z: -(y + sy * aheadLen) }]);
      } else v.ahead.setPoints([]);
      v.trail.update(cam);
      v.ahead.update(cam);
      this.engine.markers.set(`torp-${id}`, color, 'torpedo', v.body.position, heading, 0.55);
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
    for (const [id, v] of this.views) {
      if (seen.has(id)) continue;
      this.engine.scene.remove(v.body, v.trail.mesh, v.ahead.mesh);
      v.trail.dispose();
      v.ahead.dispose();
      this.views.delete(id);
      this.engine.markers.remove(`torp-${id}`);
    }
  }

  dispose(): void {
    this.finishReplay();
    for (const [id, v] of this.views) {
      this.engine.scene.remove(v.body, v.trail.mesh, v.ahead.mesh);
      v.trail.dispose();
      v.ahead.dispose();
      this.engine.markers.remove(`torp-${id}`);
    }
    this.views.clear();
  }
}
