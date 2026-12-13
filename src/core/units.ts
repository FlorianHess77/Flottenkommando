/** Grundlegende Einheiten und Konstanten. Alle Spielwerte in SI-Einheiten (Meter, Sekunden). */
export const KNOT = 0.514444; // m/s
export const DEG = Math.PI / 180;

/** Kantenlänge der quadratischen Karte in Metern. Die Karte reicht von -HALF bis +HALF. */
export const MAP_SIZE = 12000;
export const MAP_HALF = MAP_SIZE / 2;

/** Eine Runde entspricht einer Minute Spielzeit. */
export const ROUND_SECONDS = 60;
/** Fester Simulationsschritt für Bewegungen (deterministisch). */
export const SIM_DT = 0.25;

export const GRAVITY = 9.81;

export function knotsToMs(kn: number): number {
  return kn * KNOT;
}
export function msToKnots(ms: number): number {
  return ms / KNOT;
}

/** Winkel auf [0, 2π) normalisieren. */
export function wrapAngle(a: number): number {
  const t = Math.PI * 2;
  return ((a % t) + t) % t;
}

/** Kleinste vorzeichenbehaftete Differenz b - a im Bereich (-π, π]. */
export function angleDiff(a: number, b: number): number {
  let d = wrapAngle(b) - wrapAngle(a);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Kurs in Grad (0 = Nord, im Uhrzeigersinn) für die Anzeige. */
export function headingToDegrees(h: number): number {
  return Math.round(wrapAngle(h) / DEG) % 360;
}
