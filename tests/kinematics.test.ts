import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES } from '../src/core/config/ships';
import { simulatePath, samplePath, telegraphSpeed, type MotionState } from '../src/core/kinematics';
import { MAP_HALF, knotsToMs, angleDiff } from '../src/core/units';

const dd = SHIP_CLASSES.destroyer;
const bb = SHIP_CLASSES.battleship;
const still: MotionState = { x: 0, y: 0, heading: 0, speed: 0, rudder: 0 };

describe('Fahrdynamik', () => {
  it('beschleunigt auf die befohlene Fahrtstufe und nicht darüber', () => {
    const p = simulatePath(still, { telegraph: 'half', helm: { mode: 'rudder', rudder: 0 } }, dd, 120);
    expect(p.final.speed).toBeCloseTo(telegraphSpeed(dd, 'half'), 3);
    expect(p.final.speed).toBeLessThanOrEqual(knotsToMs(dd.maxSpeedKn) / 2 + 1e-9);
  });

  it('fährt bei Kurs 0 geradeaus nach Norden', () => {
    const start = { ...still, speed: telegraphSpeed(dd, 'full') };
    const p = simulatePath(start, { telegraph: 'full', helm: { mode: 'rudder', rudder: 0 } }, dd, 60);
    expect(p.final.x).toBeCloseTo(0, 6);
    expect(p.final.y).toBeCloseTo(knotsToMs(36) * 60, 0);
  });

  it('dreht bei Ruder Steuerbord im Uhrzeigersinn auf einem Kreis mit dem Wendekreisradius', () => {
    const v = telegraphSpeed(dd, 'half');
    const start = { ...still, speed: v, rudder: 1 };
    const p = simulatePath(start, { telegraph: 'half', helm: { mode: 'rudder', rudder: 1 } }, dd, 30);
    expect(p.final.x).toBeGreaterThan(0); // nach Osten abgebogen
    // Kreismittelpunkt liegt bei (R, 0); Abstand ≈ R (Fahrtverlust verkleinert den Kreis leicht nicht)
    const dist = Math.hypot(p.final.x - dd.turnRadius, p.final.y);
    expect(Math.abs(dist - dd.turnRadius) / dd.turnRadius).toBeLessThan(0.02);
  });

  it('Schlachtschiff hat einen größeren Wendekreis als ein Zerstörer', () => {
    const o = { telegraph: 'full' as const, helm: { mode: 'rudder' as const, rudder: 1 } };
    const d = simulatePath({ ...still, speed: telegraphSpeed(dd, 'full') }, o, dd, 20);
    const b = simulatePath({ ...still, speed: telegraphSpeed(bb, 'full') }, o, bb, 20);
    expect(Math.abs(d.final.heading)).toBeGreaterThan(0);
    expect(dd.turnRadius).toBeLessThan(bb.turnRadius);
    const rateD = d.final.heading / 20, rateB = b.final.heading / 20;
    expect(rateD).toBeGreaterThan(rateB);
  });

  it('steuert einen Zielkurs an und hält ihn', () => {
    const start = { ...still, speed: telegraphSpeed(dd, 'full') };
    const course = Math.PI / 2; // Ost
    const p = simulatePath(start, { telegraph: 'full', helm: { mode: 'course', course } }, dd, 120);
    expect(Math.abs(angleDiff(p.final.heading, course))).toBeLessThan(0.02);
  });

  it('ist deterministisch', () => {
    const o = { telegraph: 'threeQuarter' as const, helm: { mode: 'course' as const, course: 2 } };
    const a = simulatePath(still, o, dd, 60);
    const b = simulatePath(still, o, dd, 60);
    expect(a.final).toEqual(b.final);
  });

  it('hält ein Schiff am Kartenrand an', () => {
    const start = { ...still, y: MAP_HALF - 200, speed: telegraphSpeed(dd, 'full') };
    const p = simulatePath(start, { telegraph: 'full', helm: { mode: 'rudder', rudder: 0 } }, dd, 60);
    expect(p.hitEdge).toBe(true);
    expect(p.final.y).toBeLessThanOrEqual(MAP_HALF);
    expect(p.final.speed).toBeLessThan(2);
  });

  it('fährt rückwärts', () => {
    const p = simulatePath(still, { telegraph: 'reverse', helm: { mode: 'rudder', rudder: 0 } }, dd, 60);
    expect(p.final.y).toBeLessThan(0);
  });

  it('interpoliert Pfadpunkte', () => {
    const start = { ...still, speed: 10 };
    const p = simulatePath(start, { telegraph: 'stop', helm: { mode: 'rudder', rudder: 0 } }, dd, 10);
    const mid = samplePath(p.samples, 5);
    expect(mid.y).toBeGreaterThan(0);
    expect(mid.y).toBeLessThan(p.final.y);
  });
});
