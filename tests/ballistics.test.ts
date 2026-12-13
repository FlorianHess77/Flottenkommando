import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES, type GunSpec } from '../src/core/config/ships';
import {
  dragConstant, elevationForRange, maxRange, rangeForElevation, simulateTrajectory,
} from '../src/core/ballistics';
import { DEG, GRAVITY } from '../src/core/units';

const bb = SHIP_CLASSES.battleship.weapons.main as GunSpec;
const dd = SHIP_CLASSES.destroyer.weapons.main as GunSpec;

describe('Ballistik', () => {
  it('ohne Luftwiderstand entspricht die Reichweite der Wurfparabel', () => {
    const v = 300, e = 20 * DEG;
    const tr = simulateTrajectory({ x: 0, y: 0, z: 0.0001 }, 0, e, v, 0);
    const ideal = (v * v * Math.sin(2 * e)) / GRAVITY;
    expect(Math.abs(tr.impact.y - ideal) / ideal).toBeLessThan(0.005);
    expect(tr.flightTime).toBeCloseTo((2 * v * Math.sin(e)) / GRAVITY, 0);
  });

  it('Luftwiderstand verkürzt die Reichweite', () => {
    const e = 15 * DEG;
    const vac = simulateTrajectory({ x: 0, y: 0, z: 10 }, 0, e, dd.muzzleVelocity, 0);
    const air = simulateTrajectory({ x: 0, y: 0, z: 10 }, 0, e, dd.muzzleVelocity, dragConstant(dd));
    expect(air.impact.y).toBeLessThan(vac.impact.y * 0.9);
  });

  it('größere Rohrerhöhung bringt bis zum Optimum mehr Reichweite', () => {
    let last = 0;
    for (const d of [2, 5, 10, 15, 20, 25]) {
      const r = rangeForElevation(dd, d * DEG);
      expect(r).toBeGreaterThan(last);
      last = r;
    }
  });

  it('Reichweiten sind auf die Karte skaliert', () => {
    expect(maxRange(dd)).toBeGreaterThan(4500);
    expect(maxRange(dd)).toBeLessThan(7000);
    expect(maxRange(bb)).toBeGreaterThan(9500);
    expect(maxRange(bb)).toBeLessThan(13000);
  });

  it('Seitenwind versetzt die Granate in Windrichtung', () => {
    const e = 10 * DEG;
    const east = simulateTrajectory({ x: 0, y: 0, z: 10 }, 0, e, dd.muzzleVelocity, dragConstant(dd), { vx: 10, vy: 0 });
    const calm = simulateTrajectory({ x: 0, y: 0, z: 10 }, 0, e, dd.muzzleVelocity, dragConstant(dd));
    expect(east.impact.x).toBeGreaterThan(5);
    expect(calm.impact.x).toBeCloseTo(0, 6);
  });

  it('Rückenwind verlängert, Gegenwind verkürzt', () => {
    const e = 10 * DEG;
    const k = dragConstant(dd);
    const tail = simulateTrajectory({ x: 0, y: 0, z: 10 }, 0, e, dd.muzzleVelocity, k, { vx: 0, vy: 10 });
    const head = simulateTrajectory({ x: 0, y: 0, z: 10 }, 0, e, dd.muzzleVelocity, k, { vx: 0, vy: -10 });
    expect(tail.impact.y).toBeGreaterThan(head.impact.y);
  });

  it('Rohrerhöhung für eine Entfernung trifft diese Entfernung', () => {
    for (const dist of [1500, 3000, 4500]) {
      const e = elevationForRange(dd, dist)!;
      expect(e).not.toBeNull();
      expect(Math.abs(rangeForElevation(dd, e) - dist)).toBeLessThan(5);
    }
    expect(elevationForRange(dd, 20000)).toBeNull();
  });

  it('ist deterministisch', () => {
    const a = simulateTrajectory({ x: 1, y: 2, z: 10 }, 1, 0.2, 350, 5e-5, { vx: 3, vy: -2 });
    const b = simulateTrajectory({ x: 1, y: 2, z: 10 }, 1, 0.2, 350, 5e-5, { vx: 3, vy: -2 });
    expect(a).toEqual(b);
  });
});
