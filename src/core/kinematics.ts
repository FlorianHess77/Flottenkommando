/**
 * Fahrdynamik der Schiffe – reine, deterministische Funktionen ohne Darstellung.
 *
 * Koordinatensystem: x = Osten, y = Norden (Meter). Kurs (heading) in Radiant,
 * 0 = Nord, im Uhrzeigersinn positiv. Die Bewegungsrichtung ist (sin h, cos h).
 */
import type { ShipClassSpec } from './config/ships';
import { MAP_HALF, ROUND_SECONDS, SIM_DT, angleDiff, clamp, knotsToMs, wrapAngle } from './units';

/** Maschinentelegraf. */
export type Telegraph = 'reverse' | 'stop' | 'quarter' | 'half' | 'threeQuarter' | 'full';

export const TELEGRAPH_ORDER: readonly Telegraph[] = ['reverse', 'stop', 'quarter', 'half', 'threeQuarter', 'full'];

export const TELEGRAPH_LABEL: Readonly<Record<Telegraph, string>> = {
  reverse: 'Rückwärts',
  stop: 'Stopp',
  quarter: '1/4',
  half: '1/2',
  threeQuarter: '3/4',
  full: 'Voll',
};

const TELEGRAPH_FACTOR: Readonly<Record<Telegraph, number>> = {
  reverse: -1,
  stop: 0,
  quarter: 0.25,
  half: 0.5,
  threeQuarter: 0.75,
  full: 1,
};

/**
 * Steuerbefehl: entweder feste Ruderlage (-1 = hart Backbord … +1 = hart Steuerbord)
 * oder ein Zielkurs, den der Rudergänger selbstständig ansteuert.
 */
export type HelmOrder = { mode: 'rudder'; rudder: number } | { mode: 'course'; course: number };

/** Tauchbefehl für U-Boote. */
export type DiveOrder = 'surface' | 'periscope' | 'deep';

export interface MotionOrders {
  telegraph: Telegraph;
  helm: HelmOrder;
  /** nur U-Boote */
  dive?: DiveOrder;
  /** Rauchschirm legen (nur Schiffe mit Rauchanlage) */
  smoke?: boolean;
}

export interface MotionState {
  x: number;
  y: number;
  heading: number;
  /** Fahrt in m/s (negativ = rückwärts). */
  speed: number;
  /** Tatsächliche Ruderlage -1 … +1. */
  rudder: number;
}

/** Einschränkungen durch Schäden (werden ab Meilenstein 4 genutzt). */
export interface MotionLimits {
  /** Anteil der Höchstfahrt, der noch erreichbar ist (0 … 1). */
  speedFactor: number;
  /** Ist das Ruder blockiert, bleibt es in dieser Lage stehen. */
  jammedRudder: number | null;
  /** Getauchtes U-Boot: andere Höchstfahrt. */
  maxSpeedOverrideKn: number | null;
}

export const NO_LIMITS: MotionLimits = { speedFactor: 1, jammedRudder: null, maxSpeedOverrideKn: null };

export interface StepResult {
  state: MotionState;
  /** Schiff hat den Kartenrand berührt und wurde gestoppt. */
  hitEdge: boolean;
}

/** Zielgeschwindigkeit für eine Fahrtstufe in m/s. */
export function telegraphSpeed(spec: ShipClassSpec, telegraph: Telegraph, limits: MotionLimits = NO_LIMITS): number {
  const f = TELEGRAPH_FACTOR[telegraph];
  const maxKn = limits.maxSpeedOverrideKn ?? spec.maxSpeedKn;
  if (f < 0) return -knotsToMs(Math.min(spec.reverseSpeedKn, maxKn)) * limits.speedFactor;
  return knotsToMs(maxKn) * f * limits.speedFactor;
}

/** Gewünschte Ruderlage für den aktuellen Befehl. */
export function desiredRudder(state: MotionState, helm: HelmOrder, spec: ShipClassSpec): number {
  if (helm.mode === 'rudder') return clamp(helm.rudder, -1, 1);
  const diff = angleDiff(state.heading, helm.course);
  // Proportionalregler: ab ca. 25° Abweichung volle Ruderlage; rückwärts invertiert.
  const sign = state.speed < -0.05 ? -1 : 1;
  const r = clamp((diff / (25 * Math.PI / 180)) * sign, -1, 1);
  // Kleine Abweichungen weich auslaufen lassen, um Pendeln zu vermeiden.
  if (Math.abs(diff) < 0.003) return 0;
  // Bei großen Schiffen Gegenruder etwas früher: grob nach Wendekreis skaliert.
  const damping = clamp(400 / spec.turnRadius, 0.5, 1);
  return r * (Math.abs(diff) < 0.2 ? damping : 1);
}

/** Ein deterministischer Simulationsschritt. */
export function stepMotion(
  state: MotionState,
  orders: MotionOrders,
  spec: ShipClassSpec,
  dt: number = SIM_DT,
  limits: MotionLimits = NO_LIMITS,
): StepResult {
  // Ruder
  const wanted = limits.jammedRudder ?? desiredRudder(state, orders.helm, spec);
  const rudderRate = dt / spec.rudderTime;
  const rudder = limits.jammedRudder ?? state.rudder + clamp(wanted - state.rudder, -rudderRate, rudderRate);

  // Fahrt: Beschleunigung Richtung Zielgeschwindigkeit, Bremsen etwas stärker.
  const target = telegraphSpeed(spec, orders.telegraph, limits);
  const accel = spec.acceleration * (Math.sign(target - state.speed) !== Math.sign(state.speed) ? 1.3 : 1);
  let speed = state.speed + clamp(target - state.speed, -accel * dt, accel * dt);
  // Fahrtverlust in der Kurve (bis zu 20 % bei hart Ruder).
  speed -= speed * 0.2 * Math.abs(rudder) * (dt / 30);

  // Drehrate: v / R bei voller Ruderlage. Rückwärts dreht das Schiff entgegengesetzt.
  const yawRate = (speed / spec.turnRadius) * rudder;
  const heading = wrapAngle(state.heading + yawRate * dt);

  const midHeading = state.heading + yawRate * dt * 0.5;
  let x = state.x + Math.sin(midHeading) * speed * dt;
  let y = state.y + Math.cos(midHeading) * speed * dt;

  // Kartenrand: Schiff wird am Rand angehalten (es kann die Karte nicht verlassen).
  const margin = spec.length / 2;
  const lim = MAP_HALF - margin;
  let hitEdge = false;
  if (x < -lim || x > lim || y < -lim || y > lim) {
    x = clamp(x, -lim, lim);
    y = clamp(y, -lim, lim);
    speed = 0;
    hitEdge = true;
  }

  return { state: { x, y, heading, speed, rudder }, hitEdge };
}

export interface PathSample extends MotionState {
  t: number;
}

export interface SimulatedPath {
  samples: PathSample[];
  final: MotionState;
  hitEdge: boolean;
}

/**
 * Simuliert eine komplette Runde (oder eine andere Dauer) und liefert Stützpunkte.
 * Wird sowohl für die Vorschaulinie als auch für die Ausführung genutzt – dadurch
 * fährt das Schiff exakt den angezeigten Weg.
 */
export function simulatePath(
  start: MotionState,
  orders: MotionOrders,
  spec: ShipClassSpec,
  seconds: number = ROUND_SECONDS,
  limits: MotionLimits = NO_LIMITS,
  sampleEvery = 1,
): SimulatedPath {
  const steps = Math.round(seconds / SIM_DT);
  const every = Math.max(1, Math.round(sampleEvery / SIM_DT));
  const samples: PathSample[] = [{ ...start, t: 0 }];
  let s = start;
  let hitEdge = false;
  for (let i = 1; i <= steps; i++) {
    const r = stepMotion(s, orders, spec, SIM_DT, limits);
    s = r.state;
    hitEdge ||= r.hitEdge;
    if (i % every === 0 || i === steps) samples.push({ ...s, t: i * SIM_DT });
  }
  return { samples, final: s, hitEdge };
}

/** Interpoliert eine Position entlang eines simulierten Pfades. */
export function samplePath(samples: readonly PathSample[], t: number): MotionState {
  const first = samples[0];
  if (!first) throw new Error('samplePath: leerer Pfad');
  if (t <= first.t) return first;
  for (let i = 1; i < samples.length; i++) {
    const b = samples[i] as PathSample;
    if (t <= b.t) {
      const a = samples[i - 1] as PathSample;
      const k = (t - a.t) / (b.t - a.t || 1);
      return {
        x: a.x + (b.x - a.x) * k,
        y: a.y + (b.y - a.y) * k,
        heading: wrapAngle(a.heading + angleDiff(a.heading, b.heading) * k),
        speed: a.speed + (b.speed - a.speed) * k,
        rudder: a.rudder + (b.rudder - a.rudder) * k,
      };
    }
  }
  return samples[samples.length - 1] as PathSample;
}
