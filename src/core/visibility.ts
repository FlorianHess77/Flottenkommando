/**
 * Sicht und Ortung (Nebel des Krieges): wer sieht welches Schiff? Berücksichtigt Wetter,
 * Tageszeit, Schiffsgröße, Mündungsfeuer, Rauchschirme, Sonar und Aufklärung aus der Luft.
 */
import { SHIP_CLASSES } from './config/ships';
import type { GameState, PlayerId, ShipState, SmokeCloud } from './state';
import { clamp } from './units';
import { visibilityRange } from './weather';

/** Sonar/Sehrohr: wie in Meilenstein 5. */
const PERISCOPE_SIGHT = 1200;
const PERISCOPE_MAX = 13;
/** Durch Rauch sieht man nur auf kurze Entfernung. */
export const SMOKE_CLOSE_RANGE = 500;
/** Aufklärungsradius einer Staffel in der Luft (begrenzt durch die Sichtweite). */
export const AIR_SPOTTING = 4000;
/** Rauchwolken: Lebensdauer in Runden, Radius, Wachstum. */
export const SMOKE_LIFE = 3;
export const SMOKE_RADIUS = 110;

/** Größenfaktor: große Schiffe sind weiter zu sehen. */
export function sizeFactor(ship: ShipState): number {
  const spec = SHIP_CLASSES[ship.classId];
  return clamp(0.55 + (spec.length + spec.superstructureHeight * 3) / 450, 0.6, 1.25);
}

/** Entfernung, ab der `viewer` das Schiff `target` sieht (ohne Rauch). */
export function detectionRange(state: GameState, viewer: ShipState, target: ShipState): number {
  const vis = visibilityRange(state.weather);
  const sight = SHIP_CLASSES[viewer.classId].sightRange;
  let r = Math.min(sight, vis) * sizeFactor(target);
  // Mündungsfeuer verrät ein Schiff (nachts besonders weit)
  if (target.firedRound === state.round) {
    const flash = state.weather.time === 'night' ? 3 : state.weather.time === 'day' ? 1.4 : 2;
    r = Math.max(r, Math.min(sight * 1.5, vis * flash));
  }
  if (viewer.depth > 1) r = viewer.depth <= PERISCOPE_MAX ? r * 0.6 : 0;
  return r;
}

/** Verdeckt eine Rauchwolke die Sichtlinie von a nach b? */
export function smokeBlocks(clouds: readonly SmokeCloud[], ax: number, ay: number, bx: number, by: number): boolean {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  for (const c of clouds) {
    let t = len2 > 0 ? ((c.x - ax) * dx + (c.y - ay) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    const px = ax + dx * t - c.x, py = ay + dy * t - c.y;
    if (px * px + py * py < c.radius * c.radius) return true;
  }
  return false;
}

/** Sieht ein bestimmtes Schiff ein anderes (Sicht, Rauch, Sonar)? */
export function shipSees(state: GameState, o: ShipState, ship: ShipState): boolean {
  const d = Math.hypot(o.motion.x - ship.motion.x, o.motion.y - ship.motion.y);
  if (ship.depth >= 2) {
    // Getauchtes U-Boot: nur Sonar (ortendes Schiff aufgetaucht) oder Sehrohr aus nächster Nähe
    const sonar = SHIP_CLASSES[o.classId].sonarRange;
    if (sonar > 0 && d <= sonar && o.depth < 2) return true;
    return ship.depth <= PERISCOPE_MAX && d <= PERISCOPE_SIGHT;
  }
  if (d > detectionRange(state, o, ship)) return false;
  return d <= SMOKE_CLOSE_RANGE || !smokeBlocks(state.smoke, o.motion.x, o.motion.y, ship.motion.x, ship.motion.y);
}

/** Kann Spieler `viewer` dieses Schiff sehen bzw. orten? */
export function canSee(state: GameState, viewer: PlayerId, ship: ShipState): boolean {
  if (ship.owner === viewer || ship.sunk) return true;
  const fog = state.options.fogOfWar !== false;
  if (!fog && ship.depth < 2) return true;
  for (const o of state.ships) {
    if (o.sunk || o.owner !== viewer) continue;
    if (shipSees(state, o, ship)) return true;
  }
  if (ship.depth < 2) {
    const r = Math.min(AIR_SPOTTING, visibilityRange(state.weather));
    for (const q of state.squadrons) {
      if (q.owner !== viewer || q.status === 'deck' || q.planes <= 0) continue;
      if (Math.hypot(q.x - ship.motion.x, q.y - ship.motion.y) <= r) return true;
    }
  }
  return false;
}

/** Sieht `viewer` einen Punkt in der Luft (Staffel)? Sichtweite der Schiffe, Flak-Entfernung. */
export function canSeePoint(state: GameState, viewer: PlayerId, x: number, y: number): boolean {
  if (state.options.fogOfWar === false) return true;
  const vis = visibilityRange(state.weather);
  for (const o of state.ships) {
    if (o.sunk || o.owner !== viewer || o.depth > 1) continue;
    if (Math.hypot(o.motion.x - x, o.motion.y - y) <= Math.max(2500, Math.min(SHIP_CLASSES[o.classId].sightRange, vis))) return true;
  }
  for (const q of state.squadrons) {
    if (q.owner !== viewer || q.status === 'deck') continue;
    if (Math.hypot(q.x - x, q.y - y) <= Math.min(AIR_SPOTTING, vis)) return true;
  }
  return false;
}

/**
 * Letzte bekannte Positionen aktualisieren: Für jeden Spieler wird jedes gerade gesehene
 * gegnerische Schiff eingetragen; versenkte Schiffe fallen heraus.
 */
export function updateContacts(state: GameState): void {
  const sunk = new Set(state.ships.filter((s) => s.sunk).map((s) => s.id));
  state.contacts = state.contacts.filter((c) => !sunk.has(c.shipId));
  for (const p of state.players) {
    if (p.eliminated) continue;
    for (const s of state.ships) {
      if (s.sunk || s.owner === p.id || s.depth >= 2) continue;
      if (!canSee(state, p.id, s)) continue;
      const c = state.contacts.find((k) => k.player === p.id && k.shipId === s.id);
      if (c) {
        c.x = s.motion.x; c.y = s.motion.y; c.heading = s.motion.heading; c.round = state.round;
      } else {
        state.contacts.push({ player: p.id, shipId: s.id, x: s.motion.x, y: s.motion.y, heading: s.motion.heading, round: state.round });
      }
    }
  }
}

/** Rundenende: Rauch treibt mit dem Wind, breitet sich aus und verzieht sich nach einigen Runden. */
export function advanceSmoke(state: GameState): void {
  const to = state.weather.windFrom + Math.PI;
  const drift = state.weather.windSpeed * 60 * 0.5;
  for (const c of state.smoke) {
    c.x += Math.sin(to) * drift;
    c.y += Math.cos(to) * drift;
    c.radius = Math.min(SMOKE_RADIUS * 2, c.radius + 35);
    c.age += 1;
  }
  state.smoke = state.smoke.filter((c) => c.age < SMOKE_LIFE);
}
