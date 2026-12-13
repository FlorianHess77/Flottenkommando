/**
 * Deterministischer, serialisierbarer Zufallsgenerator (mulberry32).
 * Der komplette Zustand ist eine einzige 32-Bit-Zahl und kann im Spielstand gespeichert werden.
 */
export interface RngState {
  s: number;
}

export function createRng(seed: number): RngState {
  return { s: seed >>> 0 };
}

/** Gleichverteilte Zahl in [0, 1). Verändert den übergebenen Zustand. */
export function nextFloat(rng: RngState): number {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function nextRange(rng: RngState, min: number, max: number): number {
  return min + (max - min) * nextFloat(rng);
}

export function nextInt(rng: RngState, minInclusive: number, maxInclusive: number): number {
  return minInclusive + Math.floor(nextFloat(rng) * (maxInclusive - minInclusive + 1));
}

/** Normalverteilte Zahl (Box-Muller), Mittelwert 0, Standardabweichung 1. */
export function nextGaussian(rng: RngState): number {
  const u = Math.max(nextFloat(rng), 1e-12);
  const v = nextFloat(rng);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function chance(rng: RngState, p: number): boolean {
  return nextFloat(rng) < p;
}

export function pick<T>(rng: RngState, items: readonly T[]): T {
  if (items.length === 0) throw new Error('pick: leere Liste');
  return items[Math.floor(nextFloat(rng) * items.length)] as T;
}

/** Erzeugt einen Seed aus beliebigem Text (z. B. für reproduzierbare Partien). */
export function seedFromString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
