/**
 * Unterwasserkrieg: Torpedos (laufen in der Rundenende-Phase über mehrere Runden),
 * U-Boote (Tauchen), Ortung (Sonar, Sehrohr) und Wasserbomben.
 * Reine Logik, deterministisch über den Zufallsgenerator im Zustand.
 */
import { SHIP_CLASSES, type DepthChargeSpec, type TorpedoSpec } from './config/ships';
import { pointSegDist, shipCapsule } from './collision';
import {
  addLeak, applyStructureDamage, compartmentAt, detonateMagazine, logHit, nearMagazine, recordHole, startFire,
  type DamageEffect,
} from './damage';
import { RuleError } from './errors';
import { recordDepthCharge, recordTorpedoLaunch } from './history';
import { canSee } from './visibility';
import { visibilityRange } from './weather';
import { chance, nextFloat } from './rng';
import {
  addLog, cloneState, currentPlayer, type GameState, type PlayerId, type TorpedoRunEvent, type ShipState,
  type TorpedoAim, type TorpedoState,
} from './state';
import { DEG, angleDiff, clamp, knotsToMs, wrapAngle } from './units';
import type { DiveOrder } from './kinematics';

// ---- U-Boote ----------------------------------------------------------------------

export const DIVE_DEPTH: Readonly<Record<DiveOrder, number>> = { surface: 0, periscope: 12, deep: 45 };
export const DIVE_LABEL: Readonly<Record<DiveOrder, string>> = { surface: 'Aufgetaucht', periscope: 'Sehrohrtiefe', deep: 'Tief getaucht' };
/** Tauch-/Auftauchgeschwindigkeit in m/s. */
export const DIVE_RATE = 0.8;
/** Ab dieser Tiefe ist ein U-Boot für Granaten und Torpedos nicht mehr treffbar. */
export const SUBMERGED_DEPTH = 3;
/** Bis zu dieser Tiefe kann ein U-Boot Torpedos schießen (Sehrohrtiefe). */
export const PERISCOPE_MAX = 13;
/** Sichtweite auf ein Sehrohr (m). */
export const PERISCOPE_SIGHT = 1200;
/** Sichtweite auf Torpedolaufbahnen (m). */
export const TORPEDO_SIGHT = 2500;

export function isSubmarine(ship: ShipState): boolean {
  return SHIP_CLASSES[ship.classId].submarine !== undefined;
}

export function isSubmerged(ship: ShipState): boolean {
  return ship.depth >= SUBMERGED_DEPTH;
}

/** Tiefe nach `seconds` Sekunden Richtung Tauchbefehl. */
export function stepDepth(ship: ShipState, seconds: number): number {
  if (!isSubmarine(ship)) return 0;
  const target = DIVE_DEPTH[ship.orders.dive ?? 'surface'];
  const d = target - ship.depth;
  return ship.depth + clamp(d, -DIVE_RATE * seconds, DIVE_RATE * seconds);
}

// ---- Ortung -----------------------------------------------------------------------

/** Kann `viewer` dieses Schiff sehen bzw. orten? (Sicht, Rauch, Sonar, Aufklärung) */
export function canDetect(state: GameState, viewer: PlayerId, ship: ShipState): boolean {
  return canSee(state, viewer, ship);
}

/** Ortung per Sonar (statt Sicht)? Für die Darstellung als Sonarkontakt. */
export function sonarContact(state: GameState, viewer: PlayerId, ship: ShipState): boolean {
  return ship.owner !== viewer && isSubmarine(ship) && ship.depth >= 2 && canDetect(state, viewer, ship);
}

export function canSeeTorpedo(state: GameState, viewer: PlayerId, t: TorpedoState): boolean {
  if (t.owner === viewer) return true;
  const r = Math.min(TORPEDO_SIGHT, visibilityRange(state.weather));
  return state.ships.some((o) => !o.sunk && o.owner === viewer && Math.hypot(o.motion.x - t.x, o.motion.y - t.y) <= r);
}

// ---- Torpedos ---------------------------------------------------------------------

/** Ab dieser Laufstrecke ist ein Torpedo scharf (schützt das eigene Schiff beim Abschuss). */
export const ARMING_DISTANCE = 150;
/** Lauftiefe: trifft nur Schiffe und aufgetauchte U-Boote. */
const TORPEDO_HIT_DEPTH = 5;

export function torpedoSpec(ship: ShipState): TorpedoSpec | null {
  const w = SHIP_CLASSES[ship.classId].weapons.torpedo;
  return w && w.kind === 'torpedo' ? w : null;
}

export interface TorpedoGroupStatus {
  /** Rohre, die in Richtung `bearing` schwenken können */
  tubesReady: number;
  tubesTotal: number;
  ammo: number;
  launched: boolean;
  /** Grund, warum gerade nicht geschossen werden kann */
  blocked: string | null;
}

function torpedoMounts(ship: ShipState): { index: number; mount: (typeof SHIP_CLASSES)['destroyer']['mounts'][number] }[] {
  return SHIP_CLASSES[ship.classId].mounts.map((mount, index) => ({ index, mount })).filter((m) => m.mount.group === 'torpedo');
}

function mountBears(ship: ShipState, facing: number, arc: number, bearing: number): boolean {
  return Math.abs(angleDiff(ship.motion.heading + facing * DEG, bearing)) <= arc * DEG + 1e-6;
}

export function torpedoStatus(ship: ShipState, bearing: number): TorpedoGroupStatus | null {
  const spec = torpedoSpec(ship);
  const ws = ship.weapons.torpedo;
  if (!spec || !ws) return null;
  const mounts = torpedoMounts(ship).filter((m) => !ship.destroyedMounts.includes(m.index));
  const tubesReady = mounts.filter((m) => mountBears(ship, m.mount.facing, m.mount.arc, bearing)).reduce((s, m) => s + m.mount.barrels, 0);
  const tubesTotal = torpedoMounts(ship).reduce((s, m) => s + m.mount.barrels, 0);
  let blocked: string | null = null;
  if (isSubmarine(ship) && ship.depth > PERISCOPE_MAX) blocked = 'Zu tief – erst auf Sehrohrtiefe gehen.';
  else if (ws.salvosFired > 0) blocked = 'Torpedos in diesem Zug schon abgefeuert.';
  else if (ws.ammo <= 0) blocked = 'Keine Torpedos mehr.';
  else if (tubesReady === 0) blocked = 'Kein Torpedorohr zeigt in diese Richtung.';
  return { tubesReady, tubesTotal, ammo: ws.ammo, launched: ws.salvosFired > 0, blocked };
}

export function defaultTorpedoAim(ship: ShipState, bearing: number): TorpedoAim {
  const spec = torpedoSpec(ship);
  return { bearing: wrapAngle(bearing), spread: Math.min(8, spec?.maxSpread ?? 8) * DEG, count: 3 };
}

export function setTorpedoAim(state: GameState, shipId: string, aim: TorpedoAim): GameState {
  if (state.phase !== 'fire') throw new RuleError('Zielen nur in der Feuerphase.');
  const next = cloneState(state);
  const ship = next.ships.find((s) => s.id === shipId);
  if (!ship || ship.sunk || ship.owner !== currentPlayer(next).id) throw new RuleError('Nicht dein Schiff.');
  const spec = torpedoSpec(ship);
  if (!spec) throw new RuleError('Dieses Schiff hat keine Torpedos.');
  ship.torpedoAim = {
    bearing: wrapAngle(aim.bearing),
    spread: clamp(aim.spread, 0, spec.maxSpread * DEG),
    count: Math.max(1, Math.round(aim.count)),
  };
  return next;
}

/** Kurse der einzelnen Torpedos eines Fächers. */
export function fanHeadings(aim: TorpedoAim, count: number): number[] {
  if (count <= 1) return [aim.bearing];
  return Array.from({ length: count }, (_, i) => wrapAngle(aim.bearing + aim.spread * (i / (count - 1) - 0.5)));
}

export interface TorpedoLaunch {
  state: GameState;
  launched: TorpedoState[];
}

/** Feuert einen Torpedofächer. Die Torpedos laufen erst im Rundenende los. */
export function fireTorpedoes(state: GameState, shipId: string): TorpedoLaunch {
  if (state.phase !== 'fire') throw new RuleError('Torpedos nur in der Feuerphase.');
  const next = cloneState(state);
  const player = currentPlayer(next);
  const ship = next.ships.find((s) => s.id === shipId);
  if (!ship || ship.sunk || ship.owner !== player.id) throw new RuleError('Nicht dein Schiff.');
  const spec = torpedoSpec(ship);
  const ws = ship.weapons.torpedo;
  if (!spec || !ws) throw new RuleError('Dieses Schiff hat keine Torpedos.');
  const aim = ship.torpedoAim ?? defaultTorpedoAim(ship, ship.motion.heading);
  const st = torpedoStatus(ship, aim.bearing)!;
  if (st.blocked) throw new RuleError(st.blocked);
  const count = Math.min(aim.count, st.tubesReady, ws.ammo);
  const headings = fanHeadings(aim, count);
  const sp = SHIP_CLASSES[ship.classId];
  const mounts = torpedoMounts(ship).filter((m) => !ship.destroyedMounts.includes(m.index) && mountBears(ship, m.mount.facing, m.mount.arc, aim.bearing));
  const launched: TorpedoState[] = [];
  headings.forEach((h, i) => {
    const m = mounts[i % mounts.length]!.mount;
    const u = m.x * sp.length, v = m.y * sp.beam;
    const s = Math.sin(ship.motion.heading), c = Math.cos(ship.motion.heading);
    const x = ship.motion.x + u * s + v * c, y = ship.motion.y + u * c - v * s;
    const t: TorpedoState = {
      id: `t${next.nextId++}`, owner: player.id, shooter: ship.id,
      x: x + Math.sin(h) * 12, y: y + Math.cos(h) * 12, heading: h,
      speed: knotsToMs(spec.speedKn), run: 0, range: spec.range, damage: spec.damage,
    };
    next.torpedoes.push(t);
    launched.push(t);
    recordTorpedoLaunch(next, t.x, t.y, t.heading);
  });
  ws.ammo -= count;
  ws.salvosFired += 1;
  addLog(next, `${ship.name} feuert ${count} Torpedo${count > 1 ? 's' : ''}.`, player.id);
  return { state: next, launched };
}

/** Prüft, ob ein Torpedo an Punkt (x, y) ein Schiff trifft. */
export function torpedoTouches(t: { x: number; y: number }, ship: ShipState): boolean {
  if (ship.sunk || ship.depth >= TORPEDO_HIT_DEPTH) return false;
  const cap = shipCapsule(ship);
  return pointSegDist(t.x, t.y, cap) <= cap.r;
}

/** Torpedotreffer: schwerer Unterwasserschaden mit Wassereinbruch. */
export function applyTorpedoHit(state: GameState, ship: ShipState, t: TorpedoState, kind: 'torpedo' | 'airTorpedo' = 'torpedo'): DamageEffect[] {
  const spec = SHIP_CLASSES[ship.classId];
  const rng = state.rng;
  const fx: DamageEffect[] = ['leak'];
  const by = t.owner !== ship.owner ? t.owner : null;
  const dx = t.x - ship.motion.x, dy = t.y - ship.motion.y;
  const s = Math.sin(ship.motion.heading), c = Math.cos(ship.motion.heading);
  const u = dx * s + dy * c, v = dx * c - dy * s;
  const xf = clamp(u / spec.length, -0.5, 0.5);
  const side = v === 0 ? (nextFloat(rng) < 0.5 ? -1 : 1) : Math.sign(v);
  const dmg = t.damage * (0.85 + nextFloat(rng) * 0.3);
  if (by !== null) ship.damage.lastHitBy = by;
  addLeak(ship, compartmentAt(xf, side), dmg * 0.45);
  recordHole(ship, { x: u, y: side * spec.beam / 2, z: 0.4 }, 'side', 'penetration', 600);
  logHit(state, ship, {
    kind, x: u, y: side * spec.beam / 2, z: -spec.draft * 0.4, face: 'side', outcome: null,
    zone: xf > 0.3 ? 'bow' : xf < -0.32 ? 'stern' : Math.abs(xf) < 0.16 ? 'engine' : 'midship', caliber: 0, by, damage: dmg,
  });
  if (Math.abs(xf) < 0.16 && chance(rng, 0.35)) {
    ship.damage.engine = Math.min(0.8, ship.damage.engine + 0.25);
    fx.push('engine');
  }
  if (xf < -0.36 && ship.damage.rudderJam === null && chance(rng, 0.6)) {
    ship.damage.rudderJam = ship.motion.rudder;
    fx.push('rudder');
  }
  if (nearMagazine(spec, xf) && chance(rng, 0.1)) {
    fx.push('magazine');
    detonateMagazine(state, ship, by);
    return fx;
  }
  if (chance(rng, 0.12)) {
    startFire(ship, xf, Math.abs(xf) < 0.16);
    fx.push('fire');
  }
  addLog(state, `Torpedotreffer auf ${ship.name}!`);
  applyStructureDamage(state, ship, dmg, by);
  return fx;
}

export interface TorpedoHitEvent {
  torpedoId: string;
  shipId: string;
  x: number;
  y: number;
  effects: DamageEffect[];
}

/** Während der Fahrt: Läuft ein Schiff in einen (stehenden) scharfen Torpedo? */
export function checkTorpedoContacts(state: GameState, movers: ShipState[]): TorpedoHitEvent[] {
  const hits: TorpedoHitEvent[] = [];
  for (const t of [...state.torpedoes]) {
    if (t.run < ARMING_DISTANCE) continue;
    const ship = movers.find((s) => torpedoTouches(t, s));
    if (!ship) continue;
    state.torpedoes = state.torpedoes.filter((x) => x.id !== t.id);
    hits.push({ torpedoId: t.id, shipId: ship.id, x: t.x, y: t.y, effects: applyTorpedoHit(state, ship, t) });
  }
  return hits;
}

/** Rundenende: alle Torpedos laufen 60 s weiter. Liefert die Wiedergabe-Ereignisse. */
export function advanceTorpedoes(state: GameState, seconds = 60): TorpedoRunEvent[] {
  const events: TorpedoRunEvent[] = [];
  const dt = 0.5;
  const steps = Math.round(seconds / dt);
  for (const t of [...state.torpedoes]) {
    const fromX = t.x, fromY = t.y;
    let hit: ShipState | null = null;
    const sx = Math.sin(t.heading), sy = Math.cos(t.heading);
    for (let i = 0; i < steps && t.run < t.range; i++) {
      const step = Math.min(t.speed * dt, t.range - t.run);
      t.x += sx * step;
      t.y += sy * step;
      t.run += step;
      if (t.run < ARMING_DISTANCE) continue;
      hit = state.ships.find((s) => torpedoTouches(t, s)) ?? null;
      if (hit) break;
    }
    events.push({ kind: 'torpedoRun', id: t.id, owner: t.owner, fromX, fromY, toX: t.x, toY: t.y, heading: t.heading, hit: hit?.id ?? null });
    if (hit) {
      state.torpedoes = state.torpedoes.filter((x) => x.id !== t.id);
      applyTorpedoHit(state, hit, t);
    } else if (t.run >= t.range - 0.01) {
      state.torpedoes = state.torpedoes.filter((x) => x.id !== t.id);
    }
  }
  return events;
}

// ---- Wasserbomben -------------------------------------------------------------------

export const DC_DEPTHS: readonly number[] = [15, 30, 60];

export function depthChargeSpec(ship: ShipState): DepthChargeSpec | null {
  const w = SHIP_CLASSES[ship.classId].weapons.depthCharge;
  return w && w.kind === 'depthCharge' ? w : null;
}

export interface DepthChargeBlast {
  x: number;
  y: number;
  depth: number;
  /** Verzögerung bis zur Detonation (s), aus Tiefe und Sinkgeschwindigkeit */
  delay: number;
  hits: { shipId: string; damage: number }[];
}

export interface DepthChargeResult {
  state: GameState;
  blasts: DepthChargeBlast[];
  sunk: string[];
}

/**
 * Wirft ein Wasserbombenmuster (bis zu 4 Bomben: zwei achteraus, zwei seitlich geworfen),
 * das auf der eingestellten Tiefe detoniert. Wirkt auf alle U-Boote in Reichweite.
 */
export function dropDepthCharges(state: GameState, shipId: string, depth: number): DepthChargeResult {
  if (state.phase !== 'fire') throw new RuleError('Wasserbomben nur in der Feuerphase.');
  const next = cloneState(state);
  const player = currentPlayer(next);
  const ship = next.ships.find((s) => s.id === shipId);
  if (!ship || ship.sunk || ship.owner !== player.id) throw new RuleError('Nicht dein Schiff.');
  const dc = depthChargeSpec(ship);
  const ws = ship.weapons.depthCharge;
  if (!dc || !ws) throw new RuleError('Dieses Schiff hat keine Wasserbomben.');
  if (ws.salvosFired > 0) throw new RuleError('Wasserbomben in diesem Zug schon geworfen.');
  if (ws.ammo <= 0) throw new RuleError('Keine Wasserbomben mehr.');
  ship.dcDepth = depth;
  const spec = SHIP_CLASSES[ship.classId];
  const s = Math.sin(ship.motion.heading), c = Math.cos(ship.motion.heading);
  const at = (u: number, v: number): { x: number; y: number } => ({ x: ship.motion.x + u * s + v * c, y: ship.motion.y + u * c - v * s });
  const stern = -spec.length / 2;
  const pattern = [at(stern - 15, 0), at(stern - 60, 0), at(stern + 10, dc.throwRange), at(stern + 10, -dc.throwRange)];
  const n = Math.min(pattern.length, ws.ammo);
  ws.ammo -= n;
  ws.salvosFired += 1;
  const blasts: DepthChargeBlast[] = [];
  const sunk: string[] = [];
  const R = dc.lethalRadius;
  for (let i = 0; i < n; i++) {
    const p = pattern[i]!;
    const blast: DepthChargeBlast = { x: p.x, y: p.y, depth, delay: depth / dc.sinkRate, hits: [] };
    for (const sub of next.ships) {
      if (sub.sunk || !isSubmarine(sub)) continue;
      const subSpec = SHIP_CLASSES[sub.classId];
      const d = Math.hypot(sub.motion.x - p.x, sub.motion.y - p.y, depth - (sub.depth + subSpec.draft / 2));
      if (d >= 2 * R) continue;
      const factor = d <= R ? 1 : 1 - (d - R) / R;
      const dmg = dc.damage * factor * (0.85 + nextFloat(next.rng) * 0.3);
      const by = sub.owner !== player.id ? player.id : null;
      // Druckwelle: Strukturschaden und Lecks
      const dx = p.x - sub.motion.x, dy = p.y - sub.motion.y;
      const ss = Math.sin(sub.motion.heading), cc = Math.cos(sub.motion.heading);
      const u = dx * ss + dy * cc, v = dx * cc - dy * ss;
      addLeak(sub, compartmentAt(clamp(u / subSpec.length, -0.5, 0.5), v), dmg * 0.35);
      logHit(next, sub, {
        kind: 'depthCharge', x: clamp(u, -subSpec.length / 2, subSpec.length / 2), y: clamp(v, -subSpec.beam / 2, subSpec.beam / 2), z: -subSpec.draft / 2,
        face: 'side', outcome: null, zone: null, caliber: 0, by, damage: dmg,
      });
      const was = sub.sunk;
      applyStructureDamage(next, sub, dmg, by);
      if (!was && sub.sunk) sunk.push(sub.id);
      blast.hits.push({ shipId: sub.id, damage: dmg });
    }
    blasts.push(blast);
    recordDepthCharge(next, p.x, p.y);
  }
  const hits = blasts.reduce((a, b) => a + b.hits.length, 0);
  addLog(next, `${ship.name} wirft ${n} Wasserbomben auf ${depth} m${hits ? ' – Treffer!' : '.'}`, player.id);
  return { state: next, blasts, sunk };
}
