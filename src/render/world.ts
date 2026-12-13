import * as THREE from 'three';
import { SHIP_CLASSES } from '../core/config/ships';
import { NATIONS } from '../core/config/nations';
import { samplePath, type MotionState, type PathSample } from '../core/kinematics';
import type { GameState, PlayerId, ShipState } from '../core/state';
import type { Engine } from './engine';
import { PathRibbon } from './pathRibbon';
import { ShipView, toWorld } from './shipView';

interface Entry {
  view: ShipView;
  ship: ShipState;
  display: MotionState;
  /** Fortschritt der Sinkanimation in Sekunden (null = schwimmt) */
  sinking: number | null;
}

interface Preview {
  solid: PathRibbon;
  dashed: PathRibbon;
}

/**
 * Bindeglied zwischen Spielzustand und 3D-Szene: erzeugt/entfernt Schiffsdarstellungen,
 * spielt Bewegungsanimationen ab und zeigt Vorschaulinien. Liest den Zustand nur.
 */
export class WorldView {
  private readonly entries = new Map<string, Entry>();
  private readonly previews = new Map<string, Preview>();
  private anim: { paths: Record<string, PathSample[]>; t: number; duration: number; resolve: () => void } | null = null;
  selected: string | null = null;

  constructor(private readonly engine: Engine) {}

  /** Übernimmt den Zustand (ohne laufende Animation zu stören). */
  sync(state: GameState): void {
    const seen = new Set<string>();
    for (const ship of state.ships) {
      seen.add(ship.id);
      let e = this.entries.get(ship.id);
      if (!e) {
        const owner = state.players.find((p) => p.id === ship.owner);
        const nation = NATIONS[owner?.nation ?? 'rn'];
        const view = new ShipView(SHIP_CLASSES[ship.classId], nation, owner?.color ?? 0xffffff, this.engine);
        e = { view, ship, display: { ...ship.motion }, sinking: ship.sunk ? 999 : null };
        this.entries.set(ship.id, e);
      }
      e.ship = ship;
      if (!this.anim || !this.anim.paths[ship.id]) e.display = { ...ship.motion };
      if (ship.sunk && e.sinking === null) e.sinking = 0;
    }
    for (const [id, e] of this.entries) {
      if (!seen.has(id)) {
        e.view.dispose();
        this.entries.delete(id);
        this.engine.markers.remove(id);
      }
    }
  }

  get animating(): boolean {
    return this.anim !== null;
  }

  /** Spielt die Bewegung ab: `duration` Sekunden Echtzeit für eine Runde. */
  playMovement(paths: Record<string, PathSample[]>, duration: number): Promise<void> {
    this.finishAnimation();
    return new Promise((resolve) => {
      this.anim = { paths, t: 0, duration, resolve };
    });
  }

  finishAnimation(): void {
    if (!this.anim) return;
    const a = this.anim;
    this.anim = null;
    for (const [id, path] of Object.entries(a.paths)) {
      const e = this.entries.get(id);
      const last = path[path.length - 1];
      if (e && last) e.display = { ...last };
    }
    a.resolve();
  }

  // ---- Vorschau ------------------------------------------------------------

  setPreview(id: string, solid: PathSample[], dashed: PathSample[], color: number, highlight: boolean): void {
    let p = this.previews.get(id);
    if (!p) {
      p = { solid: new PathRibbon(color, 0.9, false, 4), dashed: new PathRibbon(color, 0.55, true, 3) };
      this.engine.scene.add(p.solid.mesh, p.dashed.mesh);
      this.previews.set(id, p);
    }
    p.solid.setColor(highlight ? 0xffe08a : color, highlight ? 0.95 : 0.7);
    p.dashed.setColor(highlight ? 0xffe08a : color, highlight ? 0.6 : 0.35);
    p.solid.setPoints(solid.map((s) => ({ x: s.x, z: -s.y })));
    p.dashed.setPoints(dashed.map((s) => ({ x: s.x, z: -s.y })));
  }

  clearPreviews(): void {
    for (const p of this.previews.values()) {
      this.engine.scene.remove(p.solid.mesh, p.dashed.mesh);
      p.solid.dispose();
      p.dashed.dispose();
    }
    this.previews.clear();
    this.engine.markers.remove('ghost');
  }

  // ---- Abfragen ------------------------------------------------------------

  positionOf(id: string): THREE.Vector3 | null {
    const e = this.entries.get(id);
    return e ? e.view.position.clone() : null;
  }

  displayMotion(id: string): MotionState | null {
    return this.entries.get(id)?.display ?? null;
  }

  shipView(id: string): ShipView | null {
    return this.entries.get(id)?.view ?? null;
  }

  /** Bildschirmpunkt → getroffenes Schiff oder Wasserpunkt (Spielkoordinaten). */
  pick(clientX: number, clientY: number): { shipId: string | null; water: { x: number; y: number } | null } {
    const canvas = this.engine.canvas;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.engine.rig.camera);
    let best: { id: string; d: number } | null = null;
    for (const [id, e] of this.entries) {
      if (e.ship.sunk) continue;
      const hits = ray.intersectObject(e.view.model.body, true);
      const h = hits[0];
      if (h && (!best || h.distance < best.d)) best = { id, d: h.distance };
    }
    // Großzügige Auswahl in der Karte/Ferne: nächstes Schiff zum Strahl-Wasser-Schnittpunkt
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const water = ray.ray.intersectPlane(plane, hit) ? { x: hit.x, y: -hit.z } : null;
    if (!best && water) {
      const pxScale = (Math.tan((this.engine.rig.camera.fov * Math.PI) / 360) * 2) / (window.innerHeight || 1);
      const tol = this.engine.rig.camera.position.distanceTo(hit) * pxScale * 28;
      for (const [id, e] of this.entries) {
        if (e.ship.sunk) continue;
        const d = Math.hypot(e.display.x - water.x, e.display.y - water.y);
        if (d < Math.max(tol, SHIP_CLASSES[e.ship.classId].length * 0.6) && (!best || d < best.d)) best = { id, d };
      }
    }
    return { shipId: best?.id ?? null, water };
  }

  // ---- Bildaufbau ----------------------------------------------------------

  update(dt: number, state: GameState, viewer: PlayerId | null): void {
    if (this.anim) {
      this.anim.t += dt;
      const gameT = Math.min(1, this.anim.t / this.anim.duration) * 60;
      for (const [id, path] of Object.entries(this.anim.paths)) {
        const e = this.entries.get(id);
        if (e) e.display = samplePath(path, gameT);
      }
      if (this.anim.t >= this.anim.duration) this.finishAnimation();
    }
    const time = this.engine.time;
    for (const [id, e] of this.entries) {
      const v = e.view;
      if (e.sinking !== null) {
        e.sinking += dt;
        const spec = v.spec;
        v.sink = Math.min(spec.draft + spec.freeboard + 30, e.sinking * 1.5);
        v.listAngle = Math.min(0.5, e.sinking * 0.06);
        v.trimAngle = Math.min(0.25, e.sinking * 0.02);
        v.model.root.visible = v.sink < spec.draft + spec.freeboard + 25;
        this.engine.markers.remove(id);
      }
      v.update(e.display, dt, time);
      v.model.marker.visible = id === this.selected && !e.ship.sunk;
      if (!e.ship.sunk) {
        const owner = state.players.find((p) => p.id === e.ship.owner);
        const own = viewer === null || e.ship.owner === viewer;
        this.engine.markers.set(id, owner?.color ?? 0xffffff, 'ship', v.position, e.display.heading, id === this.selected ? 1.3 : own ? 1 : 0.9);
      }
    }
    for (const p of this.previews.values()) {
      p.solid.update(this.engine.rig.camera);
      p.dashed.update(this.engine.rig.camera);
    }
  }

  dispose(): void {
    this.finishAnimation();
    this.clearPreviews();
    for (const [id, e] of this.entries) {
      e.view.dispose();
      this.engine.markers.remove(id);
    }
    this.entries.clear();
  }
}

export { toWorld };
