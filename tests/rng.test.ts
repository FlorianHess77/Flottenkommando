import { describe, expect, it } from 'vitest';
import { createRng, nextFloat, nextGaussian, nextInt, seedFromString } from '../src/core/rng';

describe('Zufallsgenerator', () => {
  it('ist bei gleichem Seed deterministisch', () => {
    const a = createRng(1234);
    const b = createRng(1234);
    for (let i = 0; i < 100; i++) expect(nextFloat(a)).toBe(nextFloat(b));
  });

  it('lässt sich über JSON serialisieren und fortsetzen', () => {
    const a = createRng(42);
    for (let i = 0; i < 10; i++) nextFloat(a);
    const copy = JSON.parse(JSON.stringify(a));
    expect(nextFloat(copy)).toBe(nextFloat(a));
  });

  it('liefert Werte im gültigen Bereich', () => {
    const r = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const f = nextFloat(r);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = nextInt(r, 3, 5);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
    }
  });

  it('Gaussverteilung hat ungefähr Mittelwert 0 und Streuung 1', () => {
    const r = createRng(99);
    let sum = 0, sq = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) { const g = nextGaussian(r); sum += g; sq += g * g; }
    expect(Math.abs(sum / n)).toBeLessThan(0.05);
    expect(Math.abs(Math.sqrt(sq / n) - 1)).toBeLessThan(0.05);
  });

  it('erzeugt aus Text einen stabilen Seed', () => {
    expect(seedFromString('Flottenkommando')).toBe(seedFromString('Flottenkommando'));
    expect(seedFromString('a')).not.toBe(seedFromString('b'));
  });
});
