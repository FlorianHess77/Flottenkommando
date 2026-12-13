import * as THREE from 'three';
import { SHIP_CLASSES } from '../core/config/ships';
import { NATIONS } from '../core/config/nations';
import { samplePath, type MotionState, type PathSample } from '../core/kinematics';
import type { GameState, PlayerId, ShipState } from '../core/state';
import type { Engine } from './engine';
import { PathRibbon } from './pathRibbon';
import { ShipView, toWorld } from './shipView';
import { ParticleSystem } from './particles';
import { attachDecal, holeKey } from './decals';
import { floodFraction, listDegrees, trimDegrees } from '../core/damage';
import { windVector } from '../core/state';
import { DEG } from '../core/units';

interface Entry {
  view: ShipView;
  ship: ShipState;
  display: MotionState;
  /** Fortschritt der Sinkanimation in Sekunden (null = schwimmt) */
  sinking: number | null;
  /** Bereits als zerstört dargestellte Lafetten */
  wrecked: Set<number>;
  /** Akkumulatoren für die Partikelerzeugung */
  emitSmoke: number;
  emitFlame: number;
  /** Sichtbare Trefferspuren nach Schlüssel */
  decals: Map<string, THREE.Mesh>;
  /** Während einer Salve: bereits vorher sichtbare Spuren; neue erst beim Einschlag */
  holdKeys: Set<string> | null;
  revealCount: number;
}

const SMOKE_COLORS = [new THREE.Color(0x26241f), new THREE.Color(0x3a3733), new THREE.Color(0x4a4640)];
const FLAME_COLORS = [new THREE.Color(0xff8a1e), new THREE.Color(0xffc040), new THREE.Color(0xff5a10)];
let wreckMaterial: THREE.MeshLambertMaterial | null = null;
function wreckMat(): THREE.MeshLambertMaterial {
  wreckMaterial ??= new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x3a3632, flatShading: true });
  return wreckMaterial;
}

interface Preview {
  solid: PathRibbon;
  dashed: PathRibbon;
}

/**
 * Bindeglied zwischen Spielzustand und 3D-Szene: erzeugt/entfernt Schiffsdarstellungen,
 * spielt Bewegungsanimationen ab und zeigt Vorschaulinien. Liest den Zustand nur.
 */
const markerRingGeo = new THREE.RingGeometry(0.75, 1, 20).rotateX(-Math.PI / 2);
const crossGeo = (() => {
  const g = new THREE.BufferGeometry();
  const v = [-1, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 1];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
})();

export class WorldView {
  private readonly entries = new Map<string, Entry>();
  private readonly impactGroup = new THREE.Group();
  private readonly impactMats = {
    hit: new THREE.MeshBasicMaterial({ color: 0xff7a3d, transparent: true, opacity: 0.9, depthWrite: false }),
    miss: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }),
    old: new THREE.MeshBasicMaterial({ color: 0xa9c4d8, transparent: true, opacity: 0.4, depthWrite: false }),
  };
  private readonly aimLine = new PathRibbon(0xffffff, 0.8, false, 2.5);
  private readonly aimLineFar = new PathRibbon(0xffffff, 0.35, true, 2);
  private readonly crosshair = new THREE.Group();
  private readonly previews = new Map<string, Preview>();
  private readonly smoke = new ParticleSystem(1400, false, 0.15);
  private readonly flames = new ParticleSystem(500, true, 0.05);
  private readonly tmpV = new THREE.Vector3();
  private anim: { paths: Record<string, PathSample[]>; t: number; duration: number; resolve: () => void } | null = null;
  selected: string | null = null;

  constructor(private readonly engine: Engine) {
    engine.scene.add(this.impactGroup, this.aimLine.mesh, this.aimLineFar.mesh, this.crosshair, this.smoke.points, this.flames.points);
    this.aimLine.mesh.visible = false;
    this.aimLineFar.mesh.visible = false;
    const ring = new THREE.Mesh(markerRingGeo, new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, depthWrite: false }));
    const cross = new THREE.LineSegments(crossGeo, new THREE.LineBasicMaterial({ color: 0xffe08a }));
    this.crosshair.add(ring, cross);
    this.crosshair.visible = false;
  }

  // ---- Einschlagsmarkierungen, Schusslinie, Fadenkreuz -------------------------

  setImpactMarkers(markers: { x: number; y: number; hit: boolean; recent: boolean }[]): void {
    while (this.impactGroup.children.length > markers.length) this.impactGroup.remove(this.impactGroup.children[this.impactGroup.children.length - 1]!);
    while (this.impactGroup.children.length < markers.length) this.impactGroup.add(new THREE.Mesh(markerRingGeo, this.impactMats.miss));
    markers.forEach((m, i) => {
      const mesh = this.impactGroup.children[i] as THREE.Mesh;
      mesh.material = !m.recent ? this.impactMats.old : m.hit ? this.impactMats.hit : this.impactMats.miss;
      mesh.position.set(m.x, 0.8, -m.y);
    });
  }

  /** Schusslinie vom Schiff in Richtung `bearing`: durchgezogen bis `range`, gestrichelt bis `maxRange`. */
  setAimLine(from: { x: number; y: number } | null, bearing: number, range: number, maxRange: number): void {
    if (!from) {
      this.aimLine.setPoints([]);
      this.aimLineFar.setPoints([]);
      return;
    }
    const pts = (r0: number, r1: number): { x: number; z: number }[] => {
      const out: { x: number; z: number }[] = [];
      for (let i = 0; i <= 20; i++) {
        const r = r0 + ((r1 - r0) * i) / 20;
        out.push({ x: from.x + Math.sin(bearing) * r, z: -(from.y + Math.cos(bearing) * r) });
      }
      return out;
    };
    this.aimLine.setPoints(pts(0, range));
    this.aimLineFar.setPoints(range < maxRange ? pts(range, maxRange) : []);
  }

  setCrosshair(p: { x: number; y: number } | null): void {
    this.crosshair.visible = p !== null;
    if (p) this.crosshair.position.set(p.x, 1, -p.y);
  }

  /** Türme eines Schiffs auf Seitenrichtung/Erhöhung drehen (nur Darstellung). */
  aimTurrets(shipId: string, group: string, bearing: number, elevation: number): void {
    const e = this.entries.get(shipId);
    if (!e) return;
    const heading = e.display.heading;
    for (const tr of e.view.model.turrets) {
      if (tr.mount.group !== group || e.wrecked.has(tr.mountIndex)) continue;
      const center = (tr.mount.facing * Math.PI) / 180;
      let rel = bearing - heading - center;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const arc = (tr.mount.arc * Math.PI) / 180;
      rel = Math.max(-arc, Math.min(arc, rel));
      tr.yaw.rotation.y = -(center + rel);
      tr.pitch.rotation.x = elevation;
    }
  }

  // ---- Trefferspuren ----------------------------------------------------------

  /** Neue Trefferspuren erst beim Einschlag zeigen (siehe revealHole). */
  holdHoles(): void {
    for (const e of this.entries.values()) {
      e.holdKeys = new Set(e.decals.keys());
      e.revealCount = 0;
    }
  }

  revealHole(shipId: string): void {
    const e = this.entries.get(shipId);
    if (!e) return;
    e.revealCount++;
    this.updateDecals(e);
  }

  releaseHoles(): void {
    for (const e of this.entries.values()) {
      e.holdKeys = null;
      this.updateDecals(e);
    }
  }

  private updateDecals(e: Entry): void {
    const holes = e.ship.damage.holes;
    let allowed = holes;
    if (e.holdKeys) {
      const hold = e.holdKeys;
      const fresh = holes.filter((h) => !hold.has(holeKey(h))).slice(0, e.revealCount);
      allowed = holes.filter((h) => hold.has(holeKey(h))).concat(fresh);
    }
    const want = new Set(allowed.map(holeKey));
    for (const [k, m] of e.decals) {
      if (!want.has(k)) {
        m.removeFromParent();
        e.decals.delete(k);
      }
    }
    for (const h of allowed) {
      const k = holeKey(h);
      if (e.decals.has(k)) continue;
      const m = attachDecal(e.view.model.body, h, e.view.spec.beam);
      if (m) e.decals.set(k, m);
    }
  }

  /** Versenkte Schiffe, deren Sinken erst beim Granateneinschlag beginnen soll. */
  private readonly deferredSink = new Set<string>();

  deferSinking(ids: Iterable<string>): void {
    for (const id of ids) this.deferredSink.add(id);
  }

  /** Startet das zurückgehaltene Sinken (bzw. alle, ohne Argument). */
  releaseSinking(id?: string): void {
    const ids = id === undefined ? [...this.deferredSink] : [id];
    for (const i of ids) {
      this.deferredSink.delete(i);
      const e = this.entries.get(i);
      if (e && e.ship.sunk && e.sinking === null) e.sinking = 0;
    }
  }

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
        e = { view, ship, display: { ...ship.motion }, sinking: ship.sunk ? 999 : null, wrecked: new Set(), emitSmoke: 0, emitFlame: 0, decals: new Map(), holdKeys: null, revealCount: 0 };
        this.entries.set(ship.id, e);
      }
      e.ship = ship;
      if (!this.anim || !this.anim.paths[ship.id]) e.display = { ...ship.motion };
      if (ship.sunk && e.sinking === null && !this.deferredSink.has(ship.id)) e.sinking = 0;
      this.updateDecals(e);
      for (const m of ship.destroyedMounts) {
        if (e.wrecked.has(m)) continue;
        e.wrecked.add(m);
        const tr = e.view.model.turrets.find((t) => t.mountIndex === m);
        if (!tr) continue;
        // Zerstörter Turm: verrußt, Rohre hängen herab, leicht verdreht
        tr.yaw.traverse((o) => { if (o instanceof THREE.Mesh) o.material = wreckMat(); });
        tr.pitch.rotation.x = -0.12;
        tr.yaw.rotation.y += 0.35;
      }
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
      const spec = v.spec;
      if (e.sinking !== null) {
        e.sinking += dt;
        const t = e.sinking;
        const cause = e.ship.damage.sinkCause;
        const depth = spec.draft + spec.freeboard + 30;
        if (cause === 'capsize') {
          // Kentern: rollt auf die Seite, dann geht es kieloben unter
          const dir = v.listAngle >= 0 ? 1 : -1;
          v.listAngle += (dir * 2.2 - v.listAngle) * Math.min(1, dt * 0.35);
          v.sink = Math.min(depth, Math.max(0, t - 6) * 1.2);
        } else if (cause === 'magazine') {
          v.sink = Math.min(depth, t * 3.2);
          v.trimAngle += (-0.55 - v.trimAngle) * Math.min(1, dt * 0.8);
          v.listAngle += (0.25 - v.listAngle) * Math.min(1, dt * 0.5);
        } else if (cause === 'flooding') {
          v.sink = Math.min(depth, t * 0.9);
          const dir = v.trimAngle <= 0 ? -1 : 1;
          v.trimAngle += (dir * 0.4 - v.trimAngle) * Math.min(1, dt * 0.15);
        } else {
          v.sink = Math.min(depth, t * 1.5);
          v.listAngle = Math.min(0.5, Math.max(v.listAngle, t * 0.06));
          v.trimAngle = Math.max(-0.25, Math.min(v.trimAngle, -t * 0.02));
        }
        v.model.root.visible = v.sink < depth - 5;
        this.engine.markers.remove(id);
      } else {
        // Schlagseite, Vertrimmung und Absinken durch Wassereinbruch (weich nachgeführt)
        const k = Math.min(1, dt * 0.8);
        v.listAngle += (-listDegrees(e.ship) * DEG - v.listAngle) * k;
        v.trimAngle += (-trimDegrees(e.ship) * DEG - v.trimAngle) * k;
        v.sink += (Math.min(1, floodFraction(e.ship)) * spec.freeboard * 0.55 - v.sink) * k;
      }
      if (!e.ship.sunk && e.ship.damage.fires.length > 0) this.emitFires(e, dt, state);
      v.update(e.display, dt, time);
      v.model.marker.visible = id === this.selected && !e.ship.sunk;
      if (!e.ship.sunk) {
        const owner = state.players.find((p) => p.id === e.ship.owner);
        const own = viewer === null || e.ship.owner === viewer;
        this.engine.markers.set(id, owner?.color ?? 0xffffff, 'ship', v.position, e.display.heading, id === this.selected ? 1.3 : own ? 1 : 0.9);
      }
    }
    const scale = this.engine.canvas.height / (2 * Math.tan((this.engine.rig.camera.fov * Math.PI) / 360));
    this.smoke.update(dt, scale);
    this.flames.update(dt, scale);
    for (const p of this.previews.values()) {
      p.solid.update(this.engine.rig.camera);
      p.dashed.update(this.engine.rig.camera);
    }
    this.aimLine.update(this.engine.rig.camera);
    this.aimLineFar.update(this.engine.rig.camera);
    // Markierungen bildschirmfest skalieren
    const cam = this.engine.rig.camera;
    const pxScale = (Math.tan((cam.fov * Math.PI) / 360) * 2) / (window.innerHeight || 1);
    for (const m of this.impactGroup.children) {
      const r = Math.max(12, cam.position.distanceTo(m.position) * pxScale * 7);
      m.scale.set(r, 1, r);
    }
    if (this.crosshair.visible) {
      const r = Math.max(15, cam.position.distanceTo(this.crosshair.position) * pxScale * 14);
      this.crosshair.scale.set(r, 1, r);
    }
  }

  /** Rauch und Flammen der Brände eines Schiffs. */
  private emitFires(e: Entry, dt: number, state: GameState): void {
    const spec = e.view.spec;
    const body = e.view.model.body;
    const w = windVector(state.weather);
    const windX = w.vx * 0.7, windZ = -w.vy * 0.7;
    const total = e.ship.damage.fires.reduce((a, f) => a + f.intensity, 0);
    e.emitSmoke += dt * 2.2 * total;
    e.emitFlame += dt * 9 * total;
    const scale = 0.6 + spec.length / 250;
    const pickFire = (): { x: number; intensity: number } => {
      let r = Math.random() * total;
      for (const f of e.ship.damage.fires) { r -= f.intensity; if (r <= 0) return f; }
      return e.ship.damage.fires[0]!;
    };
    const at = (x: number): THREE.Vector3 =>
      body.localToWorld(this.tmpV.set((Math.random() - 0.5) * spec.beam * 0.5, spec.freeboard + 1.5, -x * spec.length + (Math.random() - 0.5) * 6));
    while (e.emitSmoke >= 1) {
      e.emitSmoke -= 1;
      const f = pickFire();
      const p = at(f.x);
      this.smoke.spawn({
        x: p.x, y: p.y + 2, z: p.z,
        vx: windX + (Math.random() - 0.5) * 1.5, vy: 3 + Math.random() * 2 + f.intensity, vz: windZ + (Math.random() - 0.5) * 1.5,
        size: (5 + f.intensity * 3) * scale, grow: (2.5 + f.intensity) * scale, life: 7 + Math.random() * 3, alpha: 0.75,
        color: SMOKE_COLORS[Math.floor(Math.random() * SMOKE_COLORS.length)]!,
      });
    }
    while (e.emitFlame >= 1) {
      e.emitFlame -= 1;
      const f = pickFire();
      const p = at(f.x);
      this.flames.spawn({
        x: p.x, y: p.y, z: p.z,
        vx: (Math.random() - 0.5) * 1.5, vy: 3 + Math.random() * 3, vz: (Math.random() - 0.5) * 1.5,
        size: (2.5 + f.intensity * 1.5) * scale * (0.7 + Math.random() * 0.6), grow: -1.5 * scale, life: 0.5 + Math.random() * 0.4, alpha: 0.9,
        color: FLAME_COLORS[Math.floor(Math.random() * FLAME_COLORS.length)]!,
      });
    }
  }

  dispose(): void {
    this.finishAnimation();
    this.engine.scene.remove(this.smoke.points, this.flames.points);
    this.smoke.dispose();
    this.flames.dispose();
    this.clearPreviews();
    this.engine.scene.remove(this.impactGroup, this.aimLine.mesh, this.aimLineFar.mesh, this.crosshair);
    this.aimLine.dispose();
    this.aimLineFar.dispose();
    for (const m of Object.values(this.impactMats)) m.dispose();
    for (const [id, e] of this.entries) {
      e.view.dispose();
      this.engine.markers.remove(id);
    }
    this.entries.clear();
  }
}

export { toWorld };
