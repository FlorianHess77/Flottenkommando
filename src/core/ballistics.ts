/**
 * Ballistik ohne Physik-Engine: Punktmasse mit Schwerkraft, quadratischem Luftwiderstand
 * und Wind (Luftwiderstand wirkt auf die Geschwindigkeit relativ zur Luft).
 *
 * Koordinaten: x = Ost, y = Nord, z = Höhe über dem Meeresspiegel (m).
 * Seitenrichtung (azimuth) wie Kurs: 0 = Nord, im Uhrzeigersinn.
 */
import type { GunSpec } from './config/ships';
import { GRAVITY } from './units';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Wind {
  /** Windgeschwindigkeit nach Osten bzw. Norden (m/s) – Richtung, IN die der Wind weht. */
  vx: number;
  vy: number;
}

export const NO_WIND: Wind = { vx: 0, vy: 0 };

/** Luftdichte (kg/m³) und Formbeiwert der Granaten. */
const AIR_DENSITY = 1.2;
const DRAG_CD = 0.32;
/** Integrationsschritt (s). */
export const BALLISTIC_DT = 0.02;

/** Widerstandskonstante k (1/m) einer Granate: a = -k·|v|·v. */
export function dragConstant(gun: GunSpec): number {
  const r = gun.caliber / 2000;
  const area = Math.PI * r * r;
  return (AIR_DENSITY * DRAG_CD * area) / (2 * gun.shellMass);
}

export interface TrajectoryPoint extends Vec3 {
  t: number;
}

export interface Trajectory {
  /** Stützpunkte etwa alle 0,1 s, letzter Punkt = Einschlag auf der Wasseroberfläche. */
  points: TrajectoryPoint[];
  impact: TrajectoryPoint;
  /** Geschwindigkeitsvektor beim Einschlag. */
  impactVelocity: Vec3;
  flightTime: number;
}

/**
 * Simuliert eine Flugbahn bis zum Auftreffen auf das Wasser (z = 0) oder bis `maxTime`.
 * `onStep(a, b)` erlaubt es, jedes Bahnsegment auf Treffer zu prüfen; gibt der Callback
 * einen Bruchteil t ∈ [0,1] zurück, endet die Bahn dort.
 */
export function simulateTrajectory(
  origin: Vec3,
  azimuth: number,
  elevation: number,
  muzzleVelocity: number,
  k: number,
  wind: Wind = NO_WIND,
  onStep?: (a: Vec3, b: Vec3) => number | null,
  maxTime = 120,
): Trajectory {
  const ch = Math.cos(elevation);
  let vx = Math.sin(azimuth) * ch * muzzleVelocity;
  let vy = Math.cos(azimuth) * ch * muzzleVelocity;
  let vz = Math.sin(elevation) * muzzleVelocity;
  let x = origin.x, y = origin.y, z = origin.z, t = 0;
  const points: TrajectoryPoint[] = [{ x, y, z, t }];
  const dt = BALLISTIC_DT;
  let sinceSample = 0;
  while (t < maxTime) {
    // Semi-implizites Euler-Verfahren (ausreichend genau bei dt = 0,02 s)
    const rx = vx - wind.vx, ry = vy - wind.vy, rz = vz;
    const sp = Math.sqrt(rx * rx + ry * ry + rz * rz);
    vx += -k * sp * rx * dt;
    vy += -k * sp * ry * dt;
    vz += (-k * sp * rz - GRAVITY) * dt;
    const nx = x + vx * dt, ny = y + vy * dt, nz = z + vz * dt;
    t += dt;
    if (onStep) {
      const f = onStep({ x, y, z }, { x: nx, y: ny, z: nz });
      if (f !== null) {
        const hit = { x: x + (nx - x) * f, y: y + (ny - y) * f, z: z + (nz - z) * f, t: t - dt + dt * f };
        points.push(hit);
        return { points, impact: hit, impactVelocity: { x: vx, y: vy, z: vz }, flightTime: hit.t };
      }
    }
    if (nz <= 0 && vz < 0) {
      const f = z / (z - nz || 1);
      const imp = { x: x + (nx - x) * f, y: y + (ny - y) * f, z: 0, t: t - dt + dt * f };
      points.push(imp);
      return { points, impact: imp, impactVelocity: { x: vx, y: vy, z: vz }, flightTime: imp.t };
    }
    x = nx; y = ny; z = nz;
    sinceSample += dt;
    if (sinceSample >= 0.1 - 1e-9) {
      points.push({ x, y, z, t });
      sinceSample = 0;
    }
  }
  const last = { x, y, z, t };
  points.push(last);
  return { points, impact: last, impactVelocity: { x: vx, y: vy, z: vz }, flightTime: t };
}

/** Schussweite (horizontal) bei gegebener Rohrerhöhung, ohne Streuung. */
export function rangeForElevation(gun: GunSpec, elevation: number, wind: Wind = NO_WIND, azimuth = 0, muzzleHeight = 10): number {
  const tr = simulateTrajectory({ x: 0, y: 0, z: muzzleHeight }, azimuth, elevation, gun.muzzleVelocity, dragConstant(gun), wind);
  return Math.hypot(tr.impact.x, tr.impact.y);
}

/** Größte Schussweite (bei maximaler Rohrerhöhung bzw. dem Optimum darunter). */
export function maxRange(gun: GunSpec): number {
  let best = 0;
  const maxE = (gun.maxElevation * Math.PI) / 180;
  for (let i = 1; i <= 24; i++) best = Math.max(best, rangeForElevation(gun, (maxE * i) / 24));
  return best;
}

/**
 * Benötigte Rohrerhöhung für eine Entfernung (Bisektion auf dem aufsteigenden Ast).
 * Liefert null, wenn das Ziel außer Reichweite ist. Berücksichtigt optional Wind.
 */
export function elevationForRange(
  gun: GunSpec, distance: number, wind: Wind = NO_WIND, azimuth = 0, muzzleHeight = 10, targetHeight = 0,
): number | null {
  const maxE = (gun.maxElevation * Math.PI) / 180;
  const minE = (gun.minElevation * Math.PI) / 180;
  // Reichweite entlang der Schussrichtung (Wind kann verlängern/verkürzen)
  const along = (e: number): number => {
    const tr = simulateTrajectory({ x: 0, y: 0, z: muzzleHeight - targetHeight }, azimuth, e, gun.muzzleVelocity, dragConstant(gun), wind);
    return tr.impact.x * Math.sin(azimuth) + tr.impact.y * Math.cos(azimuth);
  };
  // Optimum suchen (Reichweite steigt bis dahin monoton)
  let hiE = maxE, best = -Infinity;
  for (let i = 0; i <= 20; i++) {
    const e = minE + ((maxE - minE) * i) / 20;
    const r = along(e);
    if (r > best) { best = r; hiE = e; }
  }
  if (distance > best) return null;
  let lo = minE, hi = hiE;
  if (along(lo) > distance) return lo;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (along(mid) < distance) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
