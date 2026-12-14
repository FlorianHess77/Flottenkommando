import { describe, expect, it } from 'vitest';
import { makeGame } from './helpers';
import { executeMovement, resolveRoundEnd, RuleError } from '../src/core/turn';
import { fireSalvo } from '../src/core/artillery';
import {
  ARMING_DISTANCE, DIVE_DEPTH, advanceTorpedoes, canDetect, canSeeTorpedo, dropDepthCharges, fanHeadings,
  fireTorpedoes, setTorpedoAim, torpedoStatus,
} from '../src/core/underwater';
import { motionLimits } from '../src/core/damage';
import { deserializeGame, serializeGame } from '../src/core/serialize';
import { SHIP_CLASSES } from '../src/core/config/ships';
import { DEG, knotsToMs } from '../src/core/units';
import type { GameState, ShipState } from '../src/core/state';

function place(s: ShipState, x: number, y: number, headingDeg: number, speed = 0): void {
  s.motion = { ...s.motion, x, y, heading: headingDeg * DEG, speed, rudder: 0 };
  s.orders = { ...s.orders, telegraph: 'stop', helm: { mode: 'rudder', rudder: 0 } };
}

/** Zerstörer (Spieler 1) bei (0,0) Kurs Ost, Schlachtschiff (Spieler 2) 1500 m nördlich, breitseits. */
function torpedoDuel(seed = 1): { g: GameState; dd: ShipState; bb: ShipState } {
  const g = makeGame(2, ['destroyer', 'battleship'], seed);
  const dd = g.ships.find((s) => s.owner === 0 && s.classId === 'destroyer')!;
  const bb = g.ships.find((s) => s.owner === 1 && s.classId === 'battleship')!;
  for (const s of g.ships) if (s !== dd && s !== bb) place(s, s.owner === 0 ? -5000 : 5000, s.owner === 0 ? -5000 : 5000, 0);
  place(dd, 0, 0, 90);
  place(bb, 0, 1500, 90);
  g.phase = 'fire';
  return { g, dd, bb };
}

describe('Torpedos', () => {
  it('Fächer verteilt die Kurse gleichmäßig um die Zielrichtung', () => {
    const h = fanHeadings({ bearing: 0, spread: 10 * DEG, count: 3 }, 3);
    expect(h[1]).toBeCloseTo(0);
    expect(Math.abs(h[0]! - 2 * Math.PI) + Math.abs(h[2]!)).toBeCloseTo(10 * DEG);
  });

  it('nur Rohre, die in Richtung schwenken können, feuern', () => {
    const { dd } = torpedoDuel();
    expect(torpedoStatus(dd, 0)!.tubesReady).toBe(4); // Backbordsatz zeigt nach Norden
    expect(torpedoStatus(dd, 90 * DEG)!.tubesReady).toBe(0); // voraus: keiner
    expect(torpedoStatus(dd, 90 * DEG)!.blocked).toMatch(/Kein Torpedorohr/);
  });

  it('beliebig viele einzeln, nur durch die Munition begrenzt', () => {
    let { g, dd } = torpedoDuel();
    const ammo = dd.weapons.torpedo!.ammo;
    for (let i = 0; i < ammo; i++) {
      g = setTorpedoAim(g, dd.id, { bearing: (i - 2) * DEG, spread: 0, count: 1 });
      g = fireTorpedoes(g, dd.id).state;
    }
    expect(g.torpedoes).toHaveLength(ammo);
    expect(new Set(g.torpedoes.map((t) => t.heading.toFixed(4))).size).toBe(ammo);
    expect(() => fireTorpedoes(g, dd.id)).toThrow(/Keine Torpedos/);
  });

  it('laufen über mehrere Rundenenden und treffen dann', () => {
    let { g, dd, bb } = torpedoDuel();
    g = setTorpedoAim(g, dd.id, { bearing: 0, spread: 0, count: 1 });
    const r = fireTorpedoes(g, dd.id);
    g = r.state;
    expect(r.launched).toHaveLength(1);
    // Einzeln: ein zweiter Torpedo im selben Zug in leicht anderer Richtung
    g = setTorpedoAim(g, dd.id, { bearing: 1 * DEG, spread: 0, count: 1 });
    g = fireTorpedoes(g, dd.id).state;
    expect(g.torpedoes).toHaveLength(2);
    expect(g.torpedoes[1]!.heading).toBeCloseTo(1 * DEG);
    expect(g.ships.find((s) => s.id === dd.id)!.weapons.torpedo!.ammo).toBe(6);

    const before = g.ships.find((s) => s.id === bb.id)!.structure;
    const ev1 = advanceTorpedoes(g);
    expect(ev1.every((e) => e.hit === null)).toBe(true);
    expect(g.torpedoes).toHaveLength(2);
    const ran = Math.hypot(ev1[0]!.toX - ev1[0]!.fromX, ev1[0]!.toY - ev1[0]!.fromY);
    expect(ran).toBeCloseTo(knotsToMs(45) * 60, 0);

    const ev2 = advanceTorpedoes(g);
    expect(ev2.some((e) => e.hit === bb.id)).toBe(true);
    const hitShip = g.ships.find((s) => s.id === bb.id)!;
    expect(hitShip.structure).toBeLessThan(before);
    expect(hitShip.damage.leaks.length).toBeGreaterThan(0);
    expect(g.torpedoes.length).toBeLessThan(2);
  });

  it('verschwinden am Ende ihrer Laufstrecke', () => {
    let { g, dd, bb } = torpedoDuel();
    place(bb, 3000, -3000, 0);
    g = setTorpedoAim(g, dd.id, { bearing: 0, spread: 0, count: 1 });
    g = fireTorpedoes(g, dd.id).state;
    const range = SHIP_CLASSES.destroyer.weapons.torpedo!.kind === 'torpedo' ? SHIP_CLASSES.destroyer.weapons.torpedo!.range : 0;
    const rounds = Math.ceil(range / (knotsToMs(45) * 60));
    for (let i = 0; i < rounds; i++) advanceTorpedoes(g);
    expect(g.torpedoes).toHaveLength(0);
  });

  it('sind erst nach der Scharfmachstrecke wirksam', () => {
    let { g, dd, bb } = torpedoDuel();
    place(bb, 0, 60, 90); // direkt neben dem Zerstörer
    g = setTorpedoAim(g, dd.id, { bearing: 0, spread: 0, count: 1 });
    g = fireTorpedoes(g, dd.id).state;
    const ev = advanceTorpedoes(g);
    expect(ev[0]!.hit).toBeNull();
    expect(ARMING_DISTANCE).toBeGreaterThan(60);
  });

  it('ein Schiff, das in einen Torpedo fährt, wird getroffen', () => {
    let { g, dd, bb } = torpedoDuel();
    g = setTorpedoAim(g, dd.id, { bearing: 0, spread: 0, count: 1 });
    g = fireTorpedoes(g, dd.id).state;
    advanceTorpedoes(g);
    const t = g.torpedoes[0]!;
    // Gegner ist am Zug und fährt quer durch die Torpedoposition
    g.current = 1;
    g.phase = 'move';
    const b = g.ships.find((s) => s.id === bb.id)!;
    place(b, t.x - 300, t.y, 90, knotsToMs(20));
    b.orders = { ...b.orders, telegraph: 'full' };
    const res = executeMovement(g);
    expect(res.torpedoHits.map((h) => h.shipId)).toContain(bb.id);
    expect(res.state.torpedoes).toHaveLength(0);
  });

  it('ist deterministisch', () => {
    const run = (): string => {
      let { g, dd } = torpedoDuel(7);
      g = setTorpedoAim(g, dd.id, { bearing: 0, spread: 12 * DEG, count: 4 });
      g = fireTorpedoes(g, dd.id).state;
      resolveRoundEnd(g);
      resolveRoundEnd(g);
      return JSON.stringify(g);
    };
    expect(run()).toBe(run());
  });

  it('Rundenende speichert die Laufwege für die Wiedergabe', () => {
    let { g, dd } = torpedoDuel();
    g = fireTorpedoes(setTorpedoAim(g, dd.id, { bearing: 0, spread: 0, count: 1 }), dd.id).state;
    resolveRoundEnd(g);
    expect(g.lastRoundEvents.filter((e) => e.kind === 'torpedoRun')).toHaveLength(1);
  });
});

function subDuel(): { g: GameState; dd: ShipState; sub: ShipState } {
  const g = makeGame(2, ['destroyer', 'submarine'], 2);
  const dd = g.ships.find((s) => s.owner === 0 && s.classId === 'destroyer')!;
  const sub = g.ships.find((s) => s.owner === 1 && s.classId === 'submarine')!;
  for (const s of g.ships) if (s !== dd && s !== sub) place(s, s.owner === 0 ? -5000 : 5000, s.owner === 0 ? -5000 : 5000, 0);
  place(dd, 0, 0, 0);
  place(sub, 0, -120, 0);
  return { g, dd, sub };
}

describe('U-Boote', () => {
  it('tauchen mit begrenzter Geschwindigkeit und fahren getaucht langsamer', () => {
    const g = makeGame(2, ['submarine'], 1);
    const sub = g.ships.find((s) => s.owner === 0)!;
    sub.orders = { ...sub.orders, telegraph: 'full', dive: 'deep' };
    const res = executeMovement(g);
    const s = res.state.ships.find((x) => x.id === sub.id)!;
    expect(s.depth).toBe(DIVE_DEPTH.deep);
    expect(motionLimits(s).maxSpeedOverrideKn).toBe(SHIP_CLASSES.submarine.submarine!.submergedSpeedKn);
    expect(s.motion.speed).toBeLessThanOrEqual(knotsToMs(SHIP_CLASSES.submarine.submarine!.submergedSpeedKn) + 0.01);
  });

  it('getaucht sind sie für Granaten unerreichbar und nur per Sonar zu orten', () => {
    const { g, dd, sub } = subDuel();
    sub.depth = 45;
    expect(canDetect(g, 0, sub)).toBe(true); // 120 m – im Sonarbereich
    place(sub, 0, -3000, 0);
    expect(canDetect(g, 0, sub)).toBe(false);
    sub.depth = 0;
    expect(canDetect(g, 0, sub)).toBe(true);
    void dd;
  });

  it('Deckgeschütz nur aufgetaucht, Torpedos nur bis Sehrohrtiefe', () => {
    const { g, sub } = subDuel();
    g.current = 1;
    g.phase = 'fire';
    sub.depth = 12;
    expect(() => fireSalvo(g, sub.id, 'main')).toThrow(/aufgetaucht/);
    expect(torpedoStatus(sub, sub.motion.heading)!.blocked).toBeNull();
    sub.depth = 45;
    expect(torpedoStatus(sub, sub.motion.heading)!.blocked).toMatch(/Zu tief/);
  });

  it('Torpedos laufen unter getauchten U-Booten durch', () => {
    let { g, dd, bb } = torpedoDuel();
    void bb;
    const g2 = makeGame(2, ['submarine'], 1);
    const sub = structuredClone(g2.ships.find((s) => s.owner === 1)!);
    sub.id = 'u1';
    g.ships.push(sub);
    place(sub, 0, 900, 90);
    sub.depth = 45;
    g = fireTorpedoes(setTorpedoAim(g, dd.id, { bearing: 0, spread: 0, count: 1 }), dd.id).state;
    const ev = advanceTorpedoes(g);
    expect(ev[0]!.hit).toBeNull();
  });
});

describe('Wasserbomben', () => {
  it('beschädigen ein U-Boot auf passender Tiefe, nicht auf falscher', () => {
    const { g, dd, sub } = subDuel();
    sub.depth = 30;
    g.phase = 'fire';
    const before = sub.structure;
    const good = dropDepthCharges(g, dd.id, 30);
    const s1 = good.state.ships.find((s) => s.id === sub.id)!;
    expect(s1.structure).toBeLessThan(before);
    expect(good.blasts.length).toBe(4);
    expect(good.state.ships.find((s) => s.id === dd.id)!.weapons.depthCharge!.ammo).toBe(8);
    expect(() => dropDepthCharges(good.state, dd.id, 30)).toThrow(RuleError);

    const bad = dropDepthCharges(g, dd.id, 60);
    expect(bad.state.ships.find((s) => s.id === sub.id)!.structure).toBeGreaterThan(s1.structure);
  });

  it('wirken nicht auf weit entfernte U-Boote', () => {
    const { g, dd, sub } = subDuel();
    place(sub, 0, -800, 0);
    sub.depth = 30;
    g.phase = 'fire';
    const r = dropDepthCharges(g, dd.id, 30);
    expect(r.state.ships.find((s) => s.id === sub.id)!.structure).toBe(sub.structure);
  });
});

describe('Sichtbarkeit von Torpedos und Speicherstand', () => {
  it('fremde Torpedos sind nur in der Nähe sichtbar', () => {
    let { g, dd } = torpedoDuel();
    g = fireTorpedoes(setTorpedoAim(g, dd.id, { bearing: 0, spread: 0, count: 1 }), dd.id).state;
    const t = g.torpedoes[0]!;
    expect(canSeeTorpedo(g, 0, t)).toBe(true);
    expect(canSeeTorpedo(g, 1, t)).toBe(true); // Schlachtschiff 1500 m entfernt
    for (const s of g.ships) if (s.owner === 1) place(s, 5000, 5000, 0);
    expect(canSeeTorpedo(g, 1, t)).toBe(false);
  });

  it('Torpedos und Tiefe überstehen Speichern/Laden', () => {
    let { g, dd } = torpedoDuel();
    g = fireTorpedoes(setTorpedoAim(g, dd.id, { bearing: 0, spread: 0, count: 2 }), dd.id).state;
    const back = deserializeGame(serializeGame(g));
    expect(back.torpedoes).toEqual(g.torpedoes);
  });

  it('migriert Spielstände von Version 4', () => {
    const g = makeGame(2, ['destroyer'], 1);
    const raw = JSON.parse(serializeGame(g));
    raw.version = 4;
    delete raw.torpedoes;
    delete raw.lastRoundEvents;
    for (const s of raw.ships) { delete s.depth; delete s.torpedoAim; delete s.dcDepth; }
    const back = deserializeGame(JSON.stringify(raw));
    expect(back.torpedoes).toEqual([]);
    expect(back.ships[0]!.depth).toBe(0);
  });
});
