/**
 * Kollisionserkennung zwischen Schiffen. Jedes Schiff wird als "Kapsel" modelliert:
 * Strecke vom Heck zum Bug mit einem Radius von halber Schiffsbreite.
 */
import { SHIP_CLASSES } from './config/ships';
import type { MotionState } from './kinematics';
import type { ShipState } from './state';

export interface Capsule {
  ax: number; ay: number; bx: number; by: number; r: number;
}

export function shipCapsule(ship: ShipState, motion: MotionState = ship.motion): Capsule {
  const spec = SHIP_CLASSES[ship.classId];
  const half = spec.length / 2 - spec.beam / 2;
  const fx = Math.sin(motion.heading), fy = Math.cos(motion.heading);
  return {
    ax: motion.x - fx * half, ay: motion.y - fy * half,
    bx: motion.x + fx * half, by: motion.y + fy * half,
    r: spec.beam / 2,
  };
}

/** Kürzester Abstand zweier Strecken in der Ebene. */
export function segmentDistance(a: Capsule, b: Capsule): number {
  if (segmentsIntersect(a, b)) return 0;
  return Math.min(
    pointSegDist(a.ax, a.ay, b), pointSegDist(a.bx, a.by, b),
    pointSegDist(b.ax, b.ay, a), pointSegDist(b.bx, b.by, a),
  );
}

export function pointSegDist(px: number, py: number, s: Capsule): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (s.ax + dx * t), py - (s.ay + dy * t));
}

function cross(ox: number, oy: number, ax: number, ay: number, bx: number, by: number): number {
  return (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
}

function segmentsIntersect(a: Capsule, b: Capsule): boolean {
  const d1 = cross(b.ax, b.ay, b.bx, b.by, a.ax, a.ay);
  const d2 = cross(b.ax, b.ay, b.bx, b.by, a.bx, a.by);
  const d3 = cross(a.ax, a.ay, a.bx, a.by, b.ax, b.ay);
  const d4 = cross(a.ax, a.ay, a.bx, a.by, b.bx, b.by);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function capsulesCollide(a: Capsule, b: Capsule): boolean {
  return segmentDistance(a, b) < a.r + b.r;
}

/**
 * Kollisionsschaden als Anteil der eigenen Strukturpunkte: abhängig von der
 * Relativgeschwindigkeit und dem Massenverhältnis (das schwerere Schiff leidet weniger).
 */
export function collisionDamage(self: ShipState, other: ShipState, relativeSpeed: number): number {
  const a = SHIP_CLASSES[self.classId], b = SHIP_CLASSES[other.classId];
  const massShare = b.displacement / (a.displacement + b.displacement);
  const frac = Math.min(1, (relativeSpeed / 20) * massShare) * 0.6;
  return frac * a.structure;
}
