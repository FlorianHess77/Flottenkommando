/**
 * Schadensmodell: Trefferfolgen nach Zone (Türme, Brücke, Maschine, Ruder,
 * Munitionskammer), Brände, Wassereinbruch mit Schlagseite, Schadenskontrolle und Sinken.
 *
 * Alle Funktionen arbeiten auf einem bereits kopierten Zustand (siehe `cloneState`) und
 * nutzen ausschließlich den Zufallsgenerator im Zustand – dadurch deterministisch.
 */
import { SHIP_CLASSES, type ShipClassSpec } from './config/ships';
import type { AmmoType, HitOutcome } from './armor';
import type { Vec3 } from './ballistics';
import type { HitZone } from './config/ships';
import { RuleError } from './errors';
import type { MotionLimits } from './kinematics';
import { chance, nextFloat } from './rng';
import {
  COMPARTMENTS, addLog, type Compartment, type DamageControlFocus, type GameState, type HitRecord, type HoleMark, type RepairRecord, type PlayerId,
  type ShipState, type SinkCause,
} from './state';
import { clamp } from './units';

/** Sichtbare Folgen eines Treffers (für Texte in der Animation). */
export type DamageEffect = 'fire' | 'leak' | 'engine' | 'rudder' | 'fireControl' | 'turret' | 'turretJam' | 'magazine';

export const EFFECT_LABEL: Readonly<Record<DamageEffect, string>> = {
  fire: 'Brand!',
  leak: 'Wassereinbruch!',
  engine: 'Maschinenschaden!',
  rudder: 'Ruder blockiert!',
  fireControl: 'Feuerleitung beschädigt!',
  turret: 'Turm zerstört!',
  turretJam: 'Turm verklemmt!',
  magazine: 'Munitionskammer explodiert!',
};

export const FOCUS_LABEL: Readonly<Record<DamageControlFocus, string>> = {
  balanced: 'Ausgewogen',
  fires: 'Brände',
  flooding: 'Lecks',
  repair: 'Reparatur',
};

export const SINK_CAUSE_LABEL: Readonly<Record<SinkCause, string>> = {
  structure: 'schwer beschädigt',
  flooding: 'vollgelaufen',
  capsize: 'gekentert',
  magazine: 'Munitionskammer explodiert',
  collision: 'Kollision',
};

// ---- Stellschrauben -------------------------------------------------------------

/** Chance, dass ein Durchschlag in die Munitionskammer sie zur Explosion bringt. */
export const MAGAZINE_DETONATION_CHANCE = 0.22;
/** Ab dieser Schlagseite (Grad) kentert das Schiff. */
export const CAPSIZE_LIST_DEG = 30;
/** Schlagseite in Grad bei Wasser auf nur einer Seite in Höhe der gesamten Auftriebsreserve. */
const LIST_PER_BUOYANCY = 120;
const TRIM_PER_BUOYANCY = 25;
const MAX_FIRES = 5;
/** Höchstzahl gespeicherter Trefferspuren je Schiff. */
export const MAX_HOLES = 40;

/** Wirkung der Schadenskontrolle je Schwerpunkt (Brände, Lecks, Reparatur). */
const FOCUS_FACTORS: Readonly<Record<DamageControlFocus, { fires: number; flooding: number; repair: number }>> = {
  balanced: { fires: 1, flooding: 1, repair: 1 },
  fires: { fires: 1.8, flooding: 0.5, repair: 0.4 },
  flooding: { fires: 0.5, flooding: 1.8, repair: 0.4 },
  repair: { fires: 0.5, flooding: 0.5, repair: 2 },
};

// ---- Abfragen -------------------------------------------------------------------

export function totalWater(ship: ShipState): number {
  let w = 0;
  for (const c of COMPARTMENTS) w += ship.damage.water[c];
  return w;
}

/** Anteil der Auftriebsreserve, der verbraucht ist (≥ 1 → Schiff sinkt). */
export function floodFraction(ship: ShipState): number {
  return totalWater(ship) / SHIP_CLASSES[ship.classId].buoyancy;
}

/** Schlagseite in Grad (positiv = nach Steuerbord). */
export function listDegrees(ship: ShipState): number {
  const w = ship.damage.water;
  const stb = w.bowS + w.midS + w.sternS;
  const port = w.bowP + w.midP + w.sternP;
  return clamp(((stb - port) / SHIP_CLASSES[ship.classId].buoyancy) * LIST_PER_BUOYANCY, -90, 90);
}

/** Vertrimmung in Grad (positiv = Bug tiefer). */
export function trimDegrees(ship: ShipState): number {
  const w = ship.damage.water;
  const bow = w.bowP + w.bowS, stern = w.sternP + w.sternS;
  return clamp(((bow - stern) / SHIP_CLASSES[ship.classId].buoyancy) * TRIM_PER_BUOYANCY, -20, 20);
}

/** Einschränkungen der Fahrt durch Schäden – gilt für Vorschau und Ausführung. */
export function motionLimits(ship: ShipState): MotionLimits {
  const d = ship.damage;
  const speedFactor = Math.max(0.1, (1 - d.engine) * (1 - 0.6 * Math.min(1, floodFraction(ship))));
  const sub = SHIP_CLASSES[ship.classId].submarine;
  const submerged = sub && (ship.depth > 2 || (ship.orders.dive ?? 'surface') !== 'surface');
  return { speedFactor, jammedRudder: d.rudderJam, maxSpeedOverrideKn: submerged ? sub.submergedSpeedKn : null };
}

/** Zusätzliche Streuung durch Schlagseite. */
export function listDispersionFactor(ship: ShipState): number {
  return 1 + Math.abs(listDegrees(ship)) / 15;
}

/** Ist eine Waffenlafette in der Nähe dieser Längsposition (Munitionskammer)? */
export function nearMagazine(spec: ShipClassSpec, xf: number): boolean {
  return spec.mounts.some((m) => m.group === 'main' && Math.abs(m.x - xf) < 0.08);
}

export function compartmentAt(xf: number, side: number): Compartment {
  const s = side >= 0 ? 'S' : 'P';
  if (xf > 0.17) return `bow${s}`;
  if (xf < -0.17) return `stern${s}`;
  return `mid${s}`;
}

// ---- Schaden anwenden ------------------------------------------------------------

/** Strukturschaden anwenden; fällt die Struktur auf 0, sinkt das Schiff. */
export function applyStructureDamage(state: GameState, ship: ShipState, amount: number, by: PlayerId | null = null, cause: SinkCause = 'structure'): void {
  if (ship.sunk || amount <= 0) return;
  if (by !== null) ship.damage.lastHitBy = by;
  ship.structure = Math.max(0, ship.structure - amount);
  if (ship.structure <= 0) sinkShip(state, ship, by ?? ship.damage.lastHitBy, cause);
}

export function sinkShip(state: GameState, ship: ShipState, by: PlayerId | null, cause: SinkCause = 'structure'): void {
  if (ship.sunk) return;
  ship.sunk = true;
  ship.sunkRound = state.round;
  ship.damage.sinkCause = cause;
  ship.damage.fires = [];
  ship.damage.leaks = [];
  ship.motion = { ...ship.motion, speed: 0 };
  addLog(state, `${ship.name} ist gesunken (${SINK_CAUSE_LABEL[cause]})!`);
  const credit = by ?? ship.damage.lastHitBy;
  if (credit !== null && credit !== ship.owner) {
    const p = state.players.find((pl) => pl.id === credit);
    if (p) p.sunkTonnage += SHIP_CLASSES[ship.classId].displacement;
  }
}

export function detonateMagazine(state: GameState, ship: ShipState, by: PlayerId | null): void {
  addLog(state, `Die Munitionskammer der ${ship.name} explodiert!`);
  ship.structure = 0;
  sinkShip(state, ship, by, 'magazine');
}

export function addLeak(ship: ShipState, compartment: Compartment, rate: number): void {
  if (rate < 0.3) return;
  const existing = ship.damage.leaks.find((l) => l.compartment === compartment);
  if (existing) existing.rate += rate;
  else ship.damage.leaks.push({ compartment, rate });
}

export function startFire(ship: ShipState, xf: number, inEngine: boolean): void {
  const spec = SHIP_CLASSES[ship.classId];
  const fires = ship.damage.fires;
  const near = fires.find((f) => Math.abs(f.x - xf) < 0.08);
  if (near) {
    near.intensity = Math.min(3, near.intensity + 1);
    return;
  }
  if (fires.length >= MAX_FIRES) {
    const f = fires[0]!;
    f.intensity = Math.min(3, f.intensity + 1);
    return;
  }
  fires.push({ x: clamp(xf, -0.45, 0.45), intensity: 1, nearMagazine: nearMagazine(spec, xf), inEngine });
}

/** Ein Granatentreffer, wie ihn `fireSalvo` liefert. */
export interface HitInput {
  zone: HitZone;
  mountIndex: number | null;
  outcome: HitOutcome;
  damage: number;
  /** Trefferpunkt in Schiffskoordinaten (x längs, y quer nach Steuerbord, z Höhe) */
  local: Vec3;
}

/**
 * Chance, dass ein Turmtreffer die Lafette verklemmt (wenn sie nicht zerstört wird).
 * Nur Granaten ab 150 mm erschüttern einen Turm spürbar.
 */
export function turretJamChance(outcome: HitOutcome, caliber: number): number {
  if (outcome === 'penetration' || outcome === 'heHit' || outcome === 'overpenetration') return 0.3;
  if (caliber < 150) return 0;
  if (outcome === 'noPenetration' || outcome === 'ricochet') return 0.15;
  if (outcome === 'heNoEffect') return 0.1;
  return 0;
}

/**
 * Wendet einen Granatentreffer an und liefert die sichtbaren Folgen.
 * Reihenfolge: Systemschäden → Wassereinbruch → Brand → Strukturschaden.
 */
export function applyHit(state: GameState, ship: ShipState, hit: HitInput, by: PlayerId, ammo: AmmoType, caliber: number): DamageEffect[] {
  const fx: DamageEffect[] = [];
  if (ship.sunk) return fx;
  const spec = SHIP_CLASSES[ship.classId];
  const rng = state.rng;
  const d = ship.damage;
  const o = hit.outcome;
  const pen = o === 'penetration';
  const effective = pen || o === 'heHit' || o === 'overpenetration';
  const xf = clamp(hit.local.x / spec.length, -0.5, 0.5);
  d.lastHitBy = by;

  switch (hit.zone) {
    case 'turret': {
      const m = hit.mountIndex;
      if (m === null || ship.destroyedMounts.includes(m)) break;
      if (chance(rng, pen ? 0.6 : o === 'heHit' ? 0.2 : 0)) {
        ship.destroyedMounts.push(m);
        ship.jammedMounts = ship.jammedMounts.filter((j) => j !== m);
        fx.push('turret');
      } else if (!ship.jammedMounts.includes(m) && chance(rng, turretJamChance(o, caliber))) {
        // Erschütterung ohne Durchschlag: Drehkranz oder Ladegerät klemmt
        ship.jammedMounts.push(m);
        fx.push('turretJam');
      }
      break;
    }
    case 'bridge':
      if (effective) {
        ship.fireControlPenalty = Math.min(2.5, ship.fireControlPenalty + (pen ? 0.35 : 0.15));
        fx.push('fireControl');
        if (d.rudderJam === null && chance(rng, pen ? 0.2 : 0.05)) {
          d.rudderJam = ship.motion.rudder;
          fx.push('rudder');
        }
      }
      break;
    case 'engine':
      if (pen) {
        d.engine = Math.min(0.8, d.engine + 0.2 + nextFloat(rng) * 0.15);
        fx.push('engine');
      }
      break;
    case 'rudder':
      if (effective && d.rudderJam === null && chance(rng, pen ? 0.55 : 0.25)) {
        // Ruder klemmt in der aktuellen Lage
        d.rudderJam = Math.round(ship.motion.rudder * 7) / 7;
        fx.push('rudder');
      }
      break;
    case 'magazine':
      if (pen && chance(rng, MAGAZINE_DETONATION_CHANCE)) {
        fx.push('magazine');
        detonateMagazine(state, ship, by);
        return fx;
      }
      break;
    default:
      break;
  }

  // Wassereinbruch bei Treffern nahe der Wasserlinie
  const low = hit.local.z < spec.freeboard * 0.45;
  if (low && (pen || o === 'overpenetration' || (o === 'heHit' && caliber >= 150))) {
    const rate = hit.damage * (pen ? 0.35 : o === 'overpenetration' ? 0.2 : 0.15);
    if (rate >= 0.3) {
      addLeak(ship, compartmentAt(xf, hit.local.y), rate);
      fx.push('leak');
    }
  }

  // Brand: vor allem Sprenggranaten
  let fireP = 0;
  if (ammo === 'HE') fireP = o === 'heHit' ? Math.min(0.6, 0.12 + caliber / 700) : o === 'heNoEffect' ? Math.min(0.3, 0.05 + caliber / 1400) : 0;
  else if (pen) fireP = hit.zone === 'magazine' ? 0.5 : 0.12;
  if (fireP > 0 && chance(rng, fireP)) {
    startFire(ship, xf, hit.zone === 'engine');
    fx.push('fire');
  }

  applyStructureDamage(state, ship, hit.damage, by);
  return fx;
}

/** Trefferspur speichern: Loch bei Durchschlag/Durchschuss, sonst Brandfleck. */
export function recordHole(ship: ShipState, local: Vec3, face: HoleMark['face'], outcome: HitOutcome, caliber: number): void {
  const pen = outcome === 'penetration' || outcome === 'overpenetration' || outcome === 'heHit';
  const r = (pen ? 0.5 + caliber / 140 : 0.6 + caliber / 110) * (outcome === 'ricochet' ? 0.6 : 1);
  const round = (v: number): number => Math.round(v * 100) / 100;
  ship.damage.holes.push({ x: round(local.x), y: round(local.y), z: round(local.z), r: round(r), face, pen });
  if (ship.damage.holes.length > MAX_HOLES) ship.damage.holes.splice(0, ship.damage.holes.length - MAX_HOLES);
}

/** Höchstzahl gespeicherter Treffer je Schiff (praktisch nie erreicht) */
export const MAX_HIT_LOG = 400;
export const MAX_REPAIR_LOG = 400;

/** Treffer ins Protokoll des Schiffs eintragen (gerundet). */
export function logHit(state: GameState, ship: ShipState, rec: Omit<HitRecord, 'round'>): void {
  const r1 = (v: number): number => Math.round(v * 10) / 10 + 0;
  ship.damage.hitLog.push({ ...rec, round: state.round, x: r1(rec.x), y: r1(rec.y), z: r1(rec.z), damage: Math.round(rec.damage) });
  if (ship.damage.hitLog.length > MAX_HIT_LOG) ship.damage.hitLog.splice(0, ship.damage.hitLog.length - MAX_HIT_LOG);
}

/** Nahtreffer schwerer Granaten können Lecks schlagen. */
export function applyNearMiss(state: GameState, ship: ShipState, caliber: number, local: Vec3, by: PlayerId): DamageEffect[] {
  if (ship.sunk || caliber < 200 || !chance(state.rng, 0.2)) return [];
  const spec = SHIP_CLASSES[ship.classId];
  ship.damage.lastHitBy = by;
  addLeak(ship, compartmentAt(clamp(local.x / spec.length, -0.5, 0.5), local.y), caliber / 45);
  return ['leak'];
}

/** Kollision: Leck auf der Seite, auf der das andere Schiff liegt. */
export function applyCollisionLeak(ship: ShipState, otherX: number, otherY: number, damage: number): void {
  const spec = SHIP_CLASSES[ship.classId];
  const dx = otherX - ship.motion.x, dy = otherY - ship.motion.y;
  const s = Math.sin(ship.motion.heading), c = Math.cos(ship.motion.heading);
  const u = dx * s + dy * c, v = dx * c - dy * s;
  const xf = clamp(u / spec.length, -0.5, 0.5);
  addLeak(ship, compartmentAt(xf, v), damage * 0.3);
}

// ---- Schadenskontrolle -------------------------------------------------------------

/**
 * Rundenende: Brände wüten und breiten sich aus, Wasser dringt ein, die
 * Schadenskontrolle löscht, dichtet ab, pumpt, flutet gegen und repariert.
 */
export function resolveDamage(state: GameState): void {
  const rng = state.rng;
  for (const ship of state.ships) {
    if (ship.sunk) continue;
    const spec = SHIP_CLASSES[ship.classId];
    const d = ship.damage;
    const f = FOCUS_FACTORS[d.focus];
    const dc = spec.damageControl;
    // Meldungen der Schadenskontrolle nur, wenn das Schiff die Runde übersteht
    const notes: string[] = [];
    const repairs: Omit<RepairRecord, 'round'>[] = [];

    // Brände
    let fireDamage = 0;
    let firesDown = 0;
    const spread: { x: number; inEngine: boolean }[] = [];
    for (const fire of d.fires) {
      fireDamage += Math.max(1.5, spec.structure * 0.02) * fire.intensity;
      if (fire.inEngine) d.engine = Math.min(0.8, d.engine + 0.04 * fire.intensity);
      if (fire.nearMagazine && chance(rng, 0.03 * fire.intensity)) {
        detonateMagazine(state, ship, d.lastHitBy);
        break;
      }
      if (chance(rng, Math.min(0.9, dc * 0.55 * f.fires))) { fire.intensity -= 1; if (fire.intensity > 0) firesDown++; }
      else if (chance(rng, 0.2)) fire.intensity = Math.min(3, fire.intensity + 1);
      if (fire.intensity >= 2 && chance(rng, 0.08)) spread.push({ x: fire.x + (nextFloat(rng) < 0.5 ? -0.1 : 0.1), inEngine: false });
    }
    if (ship.sunk) continue;
    const before = d.fires.length;
    d.fires = d.fires.filter((fi) => fi.intensity > 0);
    if (before > d.fires.length) notes.push(`${ship.name}: ${before - d.fires.length === 1 ? 'Brand' : `${before - d.fires.length} Brände`} gelöscht.`);
    if (before > d.fires.length) repairs.push({ kind: 'fireOut', amount: before - d.fires.length });
    if (firesDown > 0) repairs.push({ kind: 'fireDown', amount: firesDown });
    for (const sp of spread) startFire(ship, sp.x, sp.inEngine);

    // Wassereinbruch und Abdichten
    let leaksSlowed = 0;
    for (const leak of d.leaks) {
      d.water[leak.compartment] += leak.rate;
      if (chance(rng, Math.min(0.9, dc * 0.45 * f.flooding))) { leak.rate *= 0.4; leaksSlowed++; }
    }
    const leaksBefore = d.leaks.length;
    d.leaks = d.leaks.filter((l) => l.rate >= 0.4);
    if (leaksBefore > d.leaks.length) notes.push(`${ship.name}: Leck abgedichtet.`);
    const sealed = leaksBefore - d.leaks.length;
    if (sealed > 0) repairs.push({ kind: 'leakSealed', amount: sealed });
    if (leaksSlowed - sealed > 0) repairs.push({ kind: 'leakSlowed', amount: leaksSlowed - sealed });

    // Pumpen
    const water = totalWater(ship);
    if (water > 0) {
      const pump = Math.min(water, spec.buoyancy * 0.012 * dc * f.flooding);
      for (const c of COMPARTMENTS) d.water[c] = Math.max(0, d.water[c] - pump * (d.water[c] / water));
      const pct = Math.round((pump / spec.buoyancy) * 100);
      if (pct >= 1) repairs.push({ kind: 'pump', amount: pct });
    }

    // Gegenfluten bei Schlagseite
    const list = listDegrees(ship);
    if (Math.abs(list) > 4) {
      const w = d.water;
      const asym = Math.abs((w.bowS + w.midS + w.sternS) - (w.bowP + w.midP + w.sternP));
      const amount = asym * Math.min(0.6, 0.35 * dc * f.flooding);
      if (list > 0) w.midP += amount; else w.midS += amount;
      if (amount > spec.buoyancy * 0.01) {
        notes.push(`${ship.name}: Gegenfluten gegen ${Math.abs(list).toFixed(0)}° Schlagseite.`);
        repairs.push({ kind: 'counterflood', amount: Math.round(Math.abs(list)) });
      }
    }

    // Reparaturen
    const engineBefore = d.engine;
    const fcBefore = ship.fireControlPenalty;
    d.engine = Math.max(0, d.engine - 0.08 * dc * f.repair);
    ship.fireControlPenalty = Math.max(1, ship.fireControlPenalty - 0.15 * dc * f.repair);
    if (d.rudderJam !== null && chance(rng, Math.min(0.9, 0.35 * dc * f.repair))) {
      d.rudderJam = null;
      notes.push(`${ship.name}: Ruder wieder klar.`);
      repairs.push({ kind: 'rudder', amount: 1 });
    }
    if (ship.jammedMounts.length > 0) {
      const freed = ship.jammedMounts.filter(() => chance(rng, Math.min(0.9, 0.4 * dc * f.repair)));
      if (freed.length > 0) {
        ship.jammedMounts = ship.jammedMounts.filter((j) => !freed.includes(j));
        notes.push(`${ship.name}: ${freed.length === 1 ? 'Turm' : `${freed.length} Türme`} wieder einsatzbereit.`);
        repairs.push({ kind: 'turret', amount: freed.length });
      }
    }
    const enginePts = Math.round((engineBefore - d.engine) * 100);
    if (enginePts >= 1) repairs.push({ kind: 'engine', amount: enginePts });
    const fcPts = Math.round((fcBefore - ship.fireControlPenalty) * 100);
    if (fcPts >= 1) repairs.push({ kind: 'fireControl', amount: fcPts });
    for (const r of repairs) d.repairLog.push({ ...r, round: state.round });
    if (d.repairLog.length > MAX_REPAIR_LOG) d.repairLog.splice(0, d.repairLog.length - MAX_REPAIR_LOG);

    applyStructureDamage(state, ship, fireDamage, null, 'structure');
    if (ship.sunk) continue;
    ship.buoyancy = Math.max(0, spec.buoyancy - totalWater(ship));
    if (floodFraction(ship) >= 1) sinkShip(state, ship, null, 'flooding');
    else if (Math.abs(listDegrees(ship)) >= CAPSIZE_LIST_DEG) sinkShip(state, ship, null, 'capsize');
    else for (const n of notes) addLog(state, n, ship.owner);
  }
}

/** Schwerpunkt der Schadenskontrolle setzen (in Bewegungs- und Feuerphase erlaubt). */
export function setDamageControlFocus(state: GameState, shipId: string, focus: DamageControlFocus): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((s) => s.id === shipId);
  if (!ship || ship.sunk) throw new RuleError('Schiff nicht gefunden.');
  const cur = next.players[next.current];
  if (!cur || ship.owner !== cur.id) throw new RuleError('Nicht dein Schiff.');
  if (next.phase === 'gameOver') throw new RuleError('Die Partie ist beendet.');
  ship.damage.focus = focus;
  return next;
}
