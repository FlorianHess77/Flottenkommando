/**
 * Trefferberechnung gegen Schiffe und Panzerdurchschlag.
 *
 * Jedes Schiff besteht aus zwei Quadern im Schiffskoordinatensystem
 * (u = voraus, v = Steuerbord, h = Höhe über Wasser):
 *  - Rumpf: Länge × Breite, von -Tiefgang bis Freibord
 *  - Aufbauten: mittig, schmaler, vom Deck bis Deck + Aufbautenhöhe
 */
import { SHIP_CLASSES, type ArmorSpec, type GunSpec, type HitZone, type ShipClassSpec } from './config/ships';
import type { Vec3 } from './ballistics';
import type { ShipState } from './state';

export type AmmoType = 'AP' | 'HE';

export type HitOutcome =
  | 'penetration' // Durchschlag
  | 'overpenetration' // Durchschuss ohne Detonation im Schiff
  | 'noPenetration' // Panzer hält
  | 'ricochet' // Abpraller
  | 'heHit' // Sprenggranate wirkt
  | 'heNoEffect'; // Sprenggranate zerschellt am Panzer

export const OUTCOME_LABEL: Readonly<Record<HitOutcome, string>> = {
  penetration: 'Durchschlag!',
  overpenetration: 'Durchschuss',
  noPenetration: 'Kein Durchschlag',
  ricochet: 'Abpraller',
  heHit: 'Treffer (Sprenggranate)',
  heNoEffect: 'Wirkungslos am Panzer',
};

export const ZONE_LABEL: Readonly<Record<HitZone, string>> = {
  bow: 'Bug',
  midship: 'Mittschiff',
  stern: 'Heck',
  turret: 'Geschützturm',
  bridge: 'Brücke/Feuerleitung',
  engine: 'Maschine',
  rudder: 'Ruder',
  magazine: 'Munitionskammer',
};

type Face = 'side' | 'top' | 'end';

interface Box {
  u0: number; u1: number; v0: number; v1: number; h0: number; h1: number;
  part: 'hull' | 'superstructure' | 'turret';
  /** Lafette (nur bei part = 'turret') */
  mount?: number;
}

/** Grundriss-Halbmesser und Höhe eines Geschützturms (m). */
export function turretSize(spec: ShipClassSpec, group: 'main' | 'secondary'): { r: number; h: number } {
  const B = spec.beam;
  return group === 'main' ? { r: Math.max(3, B * 0.2), h: Math.max(1.8, B * 0.1) } : { r: Math.max(2, B * 0.1), h: Math.max(1.4, B * 0.06) };
}

export function shipBoxes(spec: ShipClassSpec, submerged = false): Box[] {
  const L = spec.length, B = spec.beam;
  const top = submerged ? -spec.draft : spec.freeboard;
  const boxes: Box[] = [{ u0: -L / 2, u1: L / 2, v0: -B / 2, v1: B / 2, h0: -spec.draft, h1: top, part: 'hull' }];
  if (!submerged) {
    boxes.push({
      u0: -0.18 * L, u1: 0.22 * L, v0: -0.3 * B, v1: 0.3 * B,
      h0: spec.freeboard, h1: spec.freeboard + spec.superstructureHeight, part: 'superstructure',
    });
    // Geschütztürme als eigene Körper über dem Deck: auch seitliche Treffer treffen den Turm
    spec.mounts.forEach((m, i) => {
      if (m.group !== 'main' && m.group !== 'secondary') return;
      const { r, h } = turretSize(spec, m.group);
      const u = m.x * L, v = m.y * B;
      boxes.push({ u0: u - r, u1: u + r, v0: v - r, v1: v + r, h0: spec.freeboard, h1: Math.max(m.z, spec.freeboard) + h, part: 'turret', mount: i });
    });
  }
  return boxes;
}

/** Weltpunkt → Schiffskoordinaten. */
export function toLocal(ship: ShipState, p: Vec3): Vec3 {
  const dx = p.x - ship.motion.x, dy = p.y - ship.motion.y;
  const s = Math.sin(ship.motion.heading), c = Math.cos(ship.motion.heading);
  return { x: dx * s + dy * c, y: dx * c - dy * s, z: p.z }; // x=u, y=v, z=h
}

/** Weltrichtung → Schiffskoordinaten. */
export function dirToLocal(ship: ShipState, d: Vec3): Vec3 {
  const s = Math.sin(ship.motion.heading), c = Math.cos(ship.motion.heading);
  return { x: d.x * s + d.y * c, y: d.x * c - d.y * s, z: d.z };
}

export interface BoxHit {
  t: number;
  face: Face;
  part: Box['part'];
  /** getroffene Lafette (part = 'turret') */
  mount?: number;
  local: Vec3;
}

/** Schnitt Strecke a→b (Schiffskoordinaten) mit Quader (Slab-Verfahren). */
function segmentBox(a: Vec3, b: Vec3, box: Box): { t: number; face: Face } | null {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  let tmin = 0, tmax = 1;
  let face: Face = 'side';
  const axes: [number, number, number, number, Face][] = [
    [a.x, d.x, box.u0, box.u1, 'end'],
    [a.y, d.y, box.v0, box.v1, 'side'],
    [a.z, d.z, box.h0, box.h1, 'top'],
  ];
  for (const [o, dd, lo, hi, f] of axes) {
    if (Math.abs(dd) < 1e-12) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / dd, t2 = (hi - o) / dd;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) { tmin = t1; face = f; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  // Startpunkt innerhalb des Quaders zählt nicht (z. B. eigenes Schiff)
  if (tmin <= 0) return null;
  return { t: tmin, face };
}

export function segmentShipHit(ship: ShipState, a: Vec3, b: Vec3, submerged = false): BoxHit | null {
  const spec = SHIP_CLASSES[ship.classId];
  const la = toLocal(ship, a), lb = toLocal(ship, b);
  let best: BoxHit | null = null;
  for (const box of shipBoxes(spec, submerged)) {
    const r = segmentBox(la, lb, box);
    if (r && (!best || r.t < best.t)) {
      best = {
        t: r.t, face: r.face, part: box.part, mount: box.mount,
        local: { x: la.x + (lb.x - la.x) * r.t, y: la.y + (lb.y - la.y) * r.t, z: la.z + (lb.z - la.z) * r.t },
      };
    }
  }
  return best;
}

export interface ZoneInfo {
  zone: HitZone;
  mountIndex: number | null;
  armor: number;
  /** Plattennormale in Schiffskoordinaten */
  normal: Vec3;
}

/** Bestimmt Trefferzone und getroffene Panzerplatte (vor der Durchschlagsprüfung). */
export function classifyHit(spec: ShipClassSpec, hit: BoxHit): ZoneInfo {
  const L = spec.length;
  const p = hit.local;
  const a: ArmorSpec = spec.armor;
  const normal: Vec3 = hit.face === 'top' ? { x: 0, y: 0, z: 1 } : hit.face === 'side' ? { x: 0, y: Math.sign(p.y) || 1, z: 0 } : { x: Math.sign(p.x) || 1, y: 0, z: 0 };
  if (hit.part === 'superstructure') {
    if (p.x > 0.05 * L) return { zone: 'bridge', mountIndex: null, armor: a.bridge, normal };
    return { zone: 'midship', mountIndex: null, armor: Math.round(a.bridge * 0.4), normal };
  }
  if (hit.part === 'turret' && hit.mount !== undefined) {
    const m = spec.mounts[hit.mount]!;
    return { zone: 'turret', mountIndex: hit.mount, armor: m.group === 'secondary' ? a.secondary : a.turret, normal };
  }
  if (p.x > 0.32 * L) return { zone: 'bow', mountIndex: null, armor: hit.face === 'top' ? Math.round(a.deck * 0.5) : a.ends, normal };
  if (p.x < -0.32 * L) {
    const zone: HitZone = p.x < -0.44 * L && p.z < spec.freeboard * 0.6 ? 'rudder' : 'stern';
    return { zone, mountIndex: null, armor: hit.face === 'top' ? Math.round(a.deck * 0.5) : a.ends, normal };
  }
  const armor = hit.face === 'top' ? a.deck : hit.face === 'side' ? a.belt : a.ends;
  return { zone: 'midship', mountIndex: null, armor, normal };
}

/**
 * Nach einem Durchschlag in der Schiffsmitte: Treffer in Maschine oder Munitionskammer
 * hängen davon ab, wo die Granate eindringt. `roll` ∈ [0,1).
 */
export function internalZone(spec: ShipClassSpec, local: Vec3, roll: number): HitZone {
  const L = spec.length;
  const nearTurret = spec.mounts.some((m) => m.group === 'main' && Math.abs(local.x - m.x * L) < 0.07 * L);
  if (nearTurret && roll < 0.25) return 'magazine';
  if (Math.abs(local.x) < 0.16 * L && roll < 0.55) return 'engine';
  return 'midship';
}

/** Panzerdurchschlag einer AP-Granate (mm) bei gegebener Auftreffgeschwindigkeit. */
export function apPenetration(gun: GunSpec, impactSpeed: number): number {
  const ref = gun.muzzleVelocity * 0.9;
  return gun.penetrationAt1km * Math.pow(Math.max(0, impactSpeed) / ref, 1.4);
}

/** Durchschlagsleistung einer Sprenggranate (mm). */
export function hePenetration(gun: GunSpec): number {
  return gun.caliber / 6;
}

/** Winkel zwischen Granatenflug und Plattennormale (0 = senkrechtes Auftreffen). */
export function impactAngle(dirLocal: Vec3, normal: Vec3): number {
  const len = Math.hypot(dirLocal.x, dirLocal.y, dirLocal.z) || 1;
  const cos = Math.abs(dirLocal.x * normal.x + dirLocal.y * normal.y + dirLocal.z * normal.z) / len;
  return Math.acos(Math.min(1, cos));
}

export interface PenetrationResult {
  outcome: HitOutcome;
  effectiveArmor: number;
  penetration: number;
  angle: number;
  /** Schadensfaktor relativ zum Grundschaden der Granate */
  damageFactor: number;
}

/**
 * Durchschlagsberechnung. `roll` ∈ [0,1) entscheidet Grenzfälle (Abpraller-Zone).
 */
export function resolvePenetration(
  gun: GunSpec, ammo: AmmoType, armor: number, angle: number, impactSpeed: number, roll: number,
): PenetrationResult {
  const cos = Math.max(0.05, Math.cos(angle));
  const effectiveArmor = armor / cos;
  if (ammo === 'HE') {
    const pen = hePenetration(gun);
    return pen >= armor
      ? { outcome: 'heHit', effectiveArmor, penetration: pen, angle, damageFactor: 0.55 }
      : { outcome: 'heNoEffect', effectiveArmor, penetration: pen, angle, damageFactor: 0.12 };
  }
  const pen = apPenetration(gun, impactSpeed);
  const deg = (angle * 180) / Math.PI;
  const overmatch = gun.caliber >= armor * 14;
  if (!overmatch && (deg > 70 || (deg > 60 && roll < (deg - 60) / 10))) {
    return { outcome: 'ricochet', effectiveArmor, penetration: pen, angle, damageFactor: 0 };
  }
  if (pen < effectiveArmor) {
    return { outcome: 'noPenetration', effectiveArmor, penetration: pen, angle, damageFactor: 0.08 };
  }
  // Sehr dünner Panzer gegen großes Kaliber: Zünder spricht nicht an
  if (gun.caliber >= 200 && effectiveArmor < pen * 0.08) {
    return { outcome: 'overpenetration', effectiveArmor, penetration: pen, angle, damageFactor: 0.35 };
  }
  return { outcome: 'penetration', effectiveArmor, penetration: pen, angle, damageFactor: 1 };
}
