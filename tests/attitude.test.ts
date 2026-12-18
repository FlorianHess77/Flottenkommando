import { describe, expect, it } from 'vitest';
import { floatAttitude } from '../src/render/attitude';

/** Tiefste Eintauchung (Bug/Heck bzw. Bordkante) unter die Wasserlinie */
function immersion(L: number, B: number, a: { sink: number; list: number; trim: number }): number {
  return a.sink + (L / 2) * Math.abs(Math.sin(a.trim)) + (B / 2) * Math.abs(Math.sin(a.list));
}

describe('Schwimmlage beschädigter Schiffe', () => {
  it('Schlagseite und Trimm drücken das Deck nie tiefer als erlaubt unter Wasser', () => {
    const L = 250, B = 33, F = 9;
    for (const flood of [0, 0.3, 0.6, 0.95]) {
      for (const list of [-29, -15, 0, 15, 29]) {
        for (const trim of [-20, 0, 20]) {
          const a = floatAttitude(L, B, F, flood, list, trim);
          expect(immersion(L, B, a)).toBeLessThanOrEqual(F * (0.75 + 0.3 * flood) + 1e-6);
          expect(Math.sign(a.list)).toBe(Math.sign(-list));
        }
      }
    }
  });

  it('Kleine Schlagseite bleibt unverändert', () => {
    const a = floatAttitude(110, 11, 6, 0.1, 5, 0);
    expect(a.list).toBeCloseTo(-5 * Math.PI / 180, 6);
  });
});
