/**
 * Flugzeugträger und Staffeln (Meilenstein 7). Staffeln starten in der Feuerphase und
 * fliegen – wie Torpedos – in der Rundenende-Phase: hin zum Ziel, Angriff, Rückflug,
 * Landung. Flak und Jäger schießen dabei Flugzeuge ab. Reine, deterministische Logik.
 */
import { SHIP_CLASSES } from './config/ships';
import { applyHit, logHit, recordHole, type DamageEffect } from './damage';
import { RuleError } from './errors';
import { chance, nextFloat } from './rng';
import {
  addLog, cloneState, currentPlayer, type FlightEvent, type GameState, type ShipState, type SquadronState, type SquadronType,
} from './state';
import { applyTorpedoHit } from './underwater';
import { canSee } from './visibility';
import { MAP_HALF, clamp } from './units';
import type { HitZone } from './config/ships';

export const SQUADRON_LABEL: Readonly<Record<SquadronType, string>> = {
  torpedoBomber: 'Torpedobomber', diveBomber: 'Sturzkampfbomber', fighter: 'Jäger',
};
export const STATUS_LABEL: Readonly<Record<SquadronState['status'], string>> = {
  deck: 'an Deck', outbound: 'im Anflug', patrol: 'auf Patrouille', returning: 'auf dem Rückflug',
};

/** Reisegeschwindigkeit in m/s. */
export const AIR_SPEED: Readonly<Record<SquadronType, number>> = { torpedoBomber: 72, diveBomber: 80, fighter: 95 };
/** Flughöhe für die Darstellung (m). */
export const AIR_ALTITUDE: Readonly<Record<SquadronType, number>> = { torpedoBomber: 180, diveBomber: 420, fighter: 520 };
/** Starts je Träger und Runde. */
export const LAUNCHES_PER_ROUND = 2;
/** Flakreichweite um ein Schiff (m). */
export const FLAK_RANGE = 1800;
/** Abschusswahrscheinlichkeit je Flugzeug und Sekunde in Flakreichweite, pro Punkt Flakstärke. */
const FLAK_PER_SECOND = 0.0022;
/** Zusätzliches Abwehrfeuer beim Angriffsanflug, pro Flugzeug und Punkt Flakstärke. */
const FLAK_ATTACK = 0.035;
/** Abwurfentfernung zum Ziel (m). */
const ATTACK_RANGE: Readonly<Record<SquadronType, number>> = { torpedoBomber: 800, diveBomber: 150, fighter: 0 };
/** Suchradius um den Zielpunkt (m). */
const SEARCH_RADIUS = 1500;
/** Jäger fangen Bomber in diesem Umkreis ab (m). */
const INTERCEPT_RANGE = 2200;
/** Höchstens so viele Runden in der Luft, dann Rückflug bzw. Verlust. */
const MAX_ALOFT = 4;
const DITCH_ALOFT = 8;
/** Patrouillendauer der Jäger in Runden. */
export const PATROL_ROUNDS = 3;
/** Schaden eines Lufttorpedos bzw. einer Bombe. */
const AERIAL_TORPEDO_DAMAGE = 55;
const BOMB_DAMAGE = 34;
const BOMB_PENETRATION = 110;

/** Staffeln eines neuen Trägers (alle an Deck). */
export function createSquadrons(state: GameState, ship: ShipState): SquadronState[] {
  const spec = SHIP_CLASSES[ship.classId];
  return (spec.squadrons ?? []).map((sq) => ({
    id: `a${state.nextId++}`,
    owner: ship.owner,
    carrier: ship.id,
    type: sq.type,
    planes: sq.count,
    maxPlanes: sq.count,
    status: 'deck',
    x: ship.motion.x,
    y: ship.motion.y,
    heading: ship.motion.heading,
    targetX: ship.motion.x,
    targetY: ship.motion.y,
    targetShip: null,
    launchedRound: 0,
    aloft: 0,
    patrolLeft: 0,
  }));
}

export function squadronsOf(state: GameState, carrierId: string): SquadronState[] {
  return state.squadrons.filter((q) => q.carrier === carrierId);
}

export function launchesLeft(state: GameState, carrierId: string): number {
  return Math.max(0, LAUNCHES_PER_ROUND - squadronsOf(state, carrierId).filter((q) => q.launchedRound === state.round && q.status !== 'deck').length);
}

/** Geschätzte Flugzeit zum Ziel in Runden (für die Anzeige). */
export function etaRounds(q: SquadronState, x: number, y: number): number {
  return Math.hypot(x - q.x, y - q.y) / (AIR_SPEED[q.type] * 60);
}

export interface LaunchTarget {
  x: number;
  y: number;
  shipId?: string | null;
}

/** Startet eine Staffel vom Träger. Sie fliegt erst im Rundenende los. */
export function launchSquadron(state: GameState, squadronId: string, target: LaunchTarget): GameState {
  if (state.phase !== 'fire') throw new RuleError('Starts nur in der Feuerphase.');
  const next = cloneState(state);
  const player = currentPlayer(next);
  const q = next.squadrons.find((s) => s.id === squadronId);
  if (!q || q.owner !== player.id) throw new RuleError('Nicht deine Staffel.');
  const carrier = next.ships.find((s) => s.id === q.carrier);
  if (!carrier || carrier.sunk) throw new RuleError('Der Träger ist gesunken.');
  if (q.status !== 'deck') throw new RuleError('Die Staffel ist schon in der Luft.');
  if (q.planes <= 0) throw new RuleError('Keine Flugzeuge mehr in dieser Staffel.');
  if (launchesLeft(next, carrier.id) <= 0) throw new RuleError(`Pro Runde starten höchstens ${LAUNCHES_PER_ROUND} Staffeln.`);
  if (carrier.damage.fires.length >= 2) throw new RuleError('Brände auf dem Flugdeck – kein Start möglich.');
  const tx = clamp(target.x, -MAP_HALF, MAP_HALF), ty = clamp(target.y, -MAP_HALF, MAP_HALF);
  q.status = 'outbound';
  q.x = carrier.motion.x;
  q.y = carrier.motion.y;
  q.heading = Math.atan2(tx - q.x, ty - q.y);
  q.targetX = tx;
  q.targetY = ty;
  q.targetShip = q.type === 'fighter' ? null : target.shipId ?? null;
  q.launchedRound = next.round;
  q.aloft = 0;
  q.patrolLeft = q.type === 'fighter' ? PATROL_ROUNDS : 0;
  const tgt = q.targetShip ? next.ships.find((s) => s.id === q.targetShip) : null;
  addLog(next, `${carrier.name}: ${SQUADRON_LABEL[q.type]} gestartet${tgt ? ` – Ziel ${tgt.name}` : q.type === 'fighter' ? ' – Patrouille' : ''}.`, player.id);
  return next;
}

/** Ruft eine Staffel zum Träger zurück. */
export function recallSquadron(state: GameState, squadronId: string): GameState {
  const next = cloneState(state);
  const q = next.squadrons.find((s) => s.id === squadronId);
  if (!q || q.owner !== currentPlayer(next).id) throw new RuleError('Nicht deine Staffel.');
  if (q.status === 'deck' || q.status === 'returning') throw new RuleError('Die Staffel ist nicht im Einsatz.');
  q.status = 'returning';
  q.targetShip = null;
  return next;
}

// ---- Rundenende ---------------------------------------------------------------------

function sizeOf(ship: ShipState): number {
  return clamp(SHIP_CLASSES[ship.classId].length / 200, 0.5, 1.25);
}

/** Ausweichfähigkeit: schnelle, wendige Schiffe sind schwerer zu treffen (0.6 … 1). */
function evasion(ship: ShipState, weight: number): number {
  const spec = SHIP_CLASSES[ship.classId];
  const frac = clamp(Math.abs(ship.motion.speed) / (spec.maxSpeedKn * 0.5144), 0, 1);
  return 1 - frac * weight;
}

interface AttackResult {
  drops: number;
  hits: number;
  effects: DamageEffect[];
}

/** Abwehrfeuer beim Angriffsanflug: alle Schiffe des Zielspielers in der Nähe schießen mit. */
function attackFlak(state: GameState, q: SquadronState, target: ShipState): number {
  let aa = 0;
  for (const s of state.ships) {
    if (s.sunk || s.owner === q.owner || s.depth > 1) continue;
    if (Math.hypot(s.motion.x - target.motion.x, s.motion.y - target.motion.y) > FLAK_RANGE) continue;
    aa += SHIP_CLASSES[s.classId].aa;
  }
  let lost = 0;
  for (let i = 0; i < q.planes; i++) if (chance(state.rng, Math.min(0.6, aa * FLAK_ATTACK))) lost++;
  return lost;
}

function attack(state: GameState, q: SquadronState, target: ShipState): AttackResult {
  const res: AttackResult = { drops: 0, hits: 0, effects: [] };
  q.planes -= attackFlak(state, q, target);
  if (q.planes <= 0) return res;
  const spec = SHIP_CLASSES[target.classId];
  const rng = state.rng;
  res.drops = q.planes;
  for (let i = 0; i < q.planes && !target.sunk; i++) {
    if (q.type === 'torpedoBomber') {
      const p = clamp(0.42 * sizeOf(target) * evasion(target, 0.4), 0.08, 0.6);
      if (!chance(rng, p)) continue;
      res.hits++;
      // Lufttorpedo: trifft eine zufällige Stelle der dem Anflug zugewandten Seite
      const u = (nextFloat(rng) - 0.5) * spec.length * 0.8;
      const side = Math.sign(Math.sin(Math.atan2(q.x - target.motion.x, q.y - target.motion.y) - target.motion.heading)) || 1;
      const s = Math.sin(target.motion.heading), c = Math.cos(target.motion.heading);
      const v = side * spec.beam / 2;
      const fake = {
        id: `${q.id}-t${i}`, owner: q.owner, shooter: q.carrier, heading: 0, speed: 0, run: 1000, range: 1000, damage: AERIAL_TORPEDO_DAMAGE,
        x: target.motion.x + u * s + v * c, y: target.motion.y + u * c - v * s,
      };
      res.effects.push(...applyTorpedoHit(state, target, fake, 'airTorpedo'));
    } else {
      const p = clamp(0.32 * sizeOf(target) * evasion(target, 0.25), 0.06, 0.5);
      if (!chance(rng, p)) continue;
      res.hits++;
      const xf = nextFloat(rng) - 0.5;
      const local = { x: xf * spec.length * 0.85, y: (nextFloat(rng) - 0.5) * spec.beam * 0.6, z: spec.freeboard };
      const pen = spec.armor.deck < BOMB_PENETRATION;
      let zone: HitZone = xf > 0.3 ? 'bow' : xf < -0.32 ? 'stern' : 'midship';
      let mountIndex: number | null = null;
      if (Math.abs(xf) < 0.15 && chance(rng, 0.4)) zone = 'engine';
      const m = spec.mounts.findIndex((mm, k) => mm.group === 'main' && !target.destroyedMounts.includes(k) && Math.abs(mm.x - xf) < 0.05);
      if (m >= 0 && chance(rng, 0.5)) { zone = 'turret'; mountIndex = m; }
      recordHole(target, local, 'top', pen ? 'penetration' : 'heHit', 450);
      const bombDamage = BOMB_DAMAGE * (pen ? 1 : 0.55) * (0.85 + nextFloat(rng) * 0.3);
      res.effects.push(...applyHit(state, target, {
        zone, mountIndex, outcome: pen ? 'penetration' : 'heHit', damage: bombDamage, local,
      }, q.owner, pen ? 'AP' : 'HE', 450));
      logHit(state, target, { kind: 'bomb', ...local, face: 'top', outcome: pen ? 'penetration' : 'heHit', zone, caliber: 0, by: q.owner, damage: bombDamage });
    }
  }
  return res;
}

/** Wählt das Angriffsziel: das befohlene Schiff, sonst das nächste Schiff eines Gegners. */
function pickTarget(state: GameState, q: SquadronState): ShipState | null {
  const ordered = q.targetShip ? state.ships.find((s) => s.id === q.targetShip && !s.sunk) : null;
  if (ordered && Math.hypot(ordered.motion.x - q.x, ordered.motion.y - q.y) <= SEARCH_RADIUS) return ordered;
  let best: ShipState | null = null;
  let bd = SEARCH_RADIUS;
  for (const s of state.ships) {
    if (s.sunk || s.owner === q.owner || s.depth > 1) continue;
    const d = Math.hypot(s.motion.x - q.x, s.motion.y - q.y);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

/** Luftkampf zwischen zwei Staffeln (Jäger gegen Bomber oder Jäger). */
function dogfight(state: GameState, fighters: SquadronState, other: SquadronState): void {
  const rng = state.rng;
  const vsFighter = other.type === 'fighter';
  let killsOnOther = 0, killsOnFighters = 0;
  for (let i = 0; i < fighters.planes; i++) if (chance(rng, vsFighter ? 0.28 : 0.4)) killsOnOther++;
  for (let i = 0; i < other.planes; i++) if (chance(rng, vsFighter ? 0.28 : 0.06)) killsOnFighters++;
  other.planes = Math.max(0, other.planes - killsOnOther);
  fighters.planes = Math.max(0, fighters.planes - killsOnFighters);
}

/**
 * Rundenende: alle Staffeln in der Luft fliegen 60 s. Liefert die Flugereignisse für die
 * Wiedergabe. Reihenfolge der Staffeln ist fest (Liste im Zustand) → deterministisch.
 */
export function advanceAircraft(state: GameState, seconds = 60): FlightEvent[] {
  const events: FlightEvent[] = [];
  const flying = state.squadrons.filter((q) => q.status !== 'deck' && q.planes > 0);
  if (flying.length === 0) return events;
  const ev = new Map<string, FlightEvent>();
  for (const q of flying) {
    q.aloft += 1;
    ev.set(q.id, { kind: 'flight', id: q.id, owner: q.owner, type: q.type, path: [[q.x, q.y]], planesFrom: q.planes, planesTo: q.planes, attack: null, dogfight: null, landed: false, lost: false });
  }
  const engaged = new Set<string>();
  const dt = 1;
  const steps = Math.round(seconds / dt);
  for (let i = 1; i <= steps; i++) {
    for (const q of flying) {
      if (q.status === 'deck' || q.planes <= 0) continue;
      const e = ev.get(q.id)!;
      // Ziel verfolgen, solange es gesehen wird
      if (q.status === 'outbound' && q.targetShip) {
        const t = state.ships.find((s) => s.id === q.targetShip);
        if (t && !t.sunk && canSee(state, q.owner, t)) { q.targetX = t.motion.x; q.targetY = t.motion.y; }
      }
      let gx = q.targetX, gy = q.targetY;
      if (q.status === 'returning') {
        const c = state.ships.find((s) => s.id === q.carrier);
        if (c && !c.sunk) { gx = c.motion.x; gy = c.motion.y; }
      }
      const dx = gx - q.x, dy = gy - q.y;
      const dist = Math.hypot(dx, dy);
      const speed = AIR_SPEED[q.type];
      if (q.status === 'patrol') {
        // Kreisen um den Patrouillenpunkt
        q.heading += (speed * dt) / 600;
        q.x = q.targetX + Math.sin(q.heading) * 600;
        q.y = q.targetY + Math.cos(q.heading) * 600;
      } else if (dist > 1) {
        const step = Math.min(dist, speed * dt);
        q.x += (dx / dist) * step;
        q.y += (dy / dist) * step;
        q.heading = Math.atan2(dx, dy);
      }
      // Flak aller gegnerischen Schiffe in Reichweite
      for (const s of state.ships) {
        if (s.sunk || s.owner === q.owner || s.depth > 1) continue;
        if (Math.abs(s.motion.x - q.x) > FLAK_RANGE || Math.abs(s.motion.y - q.y) > FLAK_RANGE) continue;
        if (Math.hypot(s.motion.x - q.x, s.motion.y - q.y) > FLAK_RANGE) continue;
        const p = SHIP_CLASSES[s.classId].aa * FLAK_PER_SECOND * dt;
        let lost = 0;
        for (let k = 0; k < q.planes; k++) if (chance(state.rng, p)) lost++;
        q.planes -= lost;
      }
      if (q.planes <= 0) continue;
      const remaining = Math.hypot(gx - q.x, gy - q.y);
      if (q.status === 'outbound') {
        if (q.type === 'fighter') {
          if (remaining < 50) { q.status = 'patrol'; q.heading = 0; }
        } else if (remaining <= ATTACK_RANGE[q.type]) {
          const target = pickTarget(state, q);
          if (target) {
            const r = attack(state, q, target);
            e.attack = { at: i / steps, x: target.motion.x, y: target.motion.y, shipId: target.id, drops: r.drops, hits: r.hits };
            const name = target.name;
            addLog(state, r.hits > 0
              ? `${SQUADRON_LABEL[q.type]} greifen ${name} an: ${r.hits} Treffer!`
              : `${SQUADRON_LABEL[q.type]} greifen ${name} an – kein Treffer.`, q.owner);
          } else {
            e.attack = { at: i / steps, x: q.x, y: q.y, shipId: null, drops: 0, hits: 0 };
          }
          q.status = 'returning';
          q.targetShip = null;
        }
      } else if (q.status === 'returning') {
        const c = state.ships.find((s) => s.id === q.carrier);
        if (c && !c.sunk && remaining < 300) {
          q.status = 'deck';
          q.x = c.motion.x; q.y = c.motion.y;
          e.landed = true;
        }
      }
      if (i % 5 === 0 || q.status === 'deck') e.path.push([q.x, q.y]);
    }
    // Jäger fangen gegnerische Staffeln in ihrer Nähe ab (je Paar einmal pro Runde)
    for (const f of flying) {
      if (f.type !== 'fighter' || f.status === 'deck' || f.planes <= 0) continue;
      for (const o of flying) {
        if (o.owner === f.owner || o.status === 'deck' || o.planes <= 0) continue;
        const key = f.id < o.id ? `${f.id}|${o.id}` : `${o.id}|${f.id}`;
        if (engaged.has(key)) continue;
        if (Math.hypot(o.x - f.x, o.y - f.y) > INTERCEPT_RANGE) continue;
        engaged.add(key);
        dogfight(state, f, o);
        ev.get(f.id)!.dogfight = i / steps;
        ev.get(o.id)!.dogfight = i / steps;
      }
    }
  }
  for (const q of flying) {
    const e = ev.get(q.id)!;
    const last = e.path[e.path.length - 1];
    if (!last || last[0] !== q.x || last[1] !== q.y) e.path.push([q.x, q.y]);
    if (q.status === 'patrol') {
      q.patrolLeft -= 1;
      if (q.patrolLeft <= 0) q.status = 'returning';
    }
    if ((q.status === 'outbound' || q.status === 'patrol') && q.aloft >= MAX_ALOFT) q.status = 'returning';
    const carrier = state.ships.find((s) => s.id === q.carrier);
    // Ohne Träger (auf dem Rückflug) oder ohne Treibstoff: Notwasserung, Staffel verloren
    const noCarrier = !carrier || carrier.sunk;
    if (q.planes > 0 && q.status !== 'deck' && ((noCarrier && q.status === 'returning') || q.aloft >= DITCH_ALOFT)) {
      q.planes = 0;
      e.lost = true;
      addLog(state, `${SQUADRON_LABEL[q.type]} müssen notwassern – Staffel verloren.`, q.owner);
    }
    e.planesTo = Math.max(0, q.planes);
    if (q.planes <= 0 && !e.lost) {
      e.lost = true;
      addLog(state, `${SQUADRON_LABEL[q.type]}-Staffel abgeschossen.`, q.owner);
    }
    if (e.landed && q.planes > 0) addLog(state, `${SQUADRON_LABEL[q.type]} gelandet (${q.planes}/${q.maxPlanes}).`, q.owner);
    events.push(e);
  }
  // Staffeln ohne Flugzeuge und Staffeln versenkter Träger an Deck entfallen
  state.squadrons = state.squadrons.filter((q) => {
    if (q.planes <= 0) return false;
    const c = state.ships.find((s) => s.id === q.carrier);
    return !(q.status === 'deck' && (!c || c.sunk));
  });
  return events;
}
