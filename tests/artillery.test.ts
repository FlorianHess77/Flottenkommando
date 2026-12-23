import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES, type GunSpec } from '../src/core/config/ships';
import { makeGame } from './helpers';
import { executeMovement, endTurn } from '../src/core/turn';
import { fireSalvo, setAim, groupStatus, mountCanBear } from '../src/core/artillery';
import { elevationForRange } from '../src/core/ballistics';
import {
  apPenetration, classifyHit, resolvePenetration, segmentShipHit, impactAngle,
} from '../src/core/armor';
import { DEG } from '../src/core/units';
import type { GameState } from '../src/core/state';

const bbGun = SHIP_CLASSES.battleship.weapons.main as GunSpec;
const ddGun = SHIP_CLASSES.destroyer.weapons.main as GunSpec;

/** Zwei Schiffe in definierter Lage, Spieler 0 in der Feuerphase, ohne Wind/Seegang. */
function duel(shooter: 'battleship' | 'destroyer', target: 'battleship' | 'destroyer', distance: number, targetHeading = Math.PI / 2): GameState {
  const g = makeGame(2, [shooter]);
  const t = makeGame(2, [target]).ships.find((s) => s.owner === 1)!;
  g.ships = [g.ships.find((s) => s.owner === 0)!, t];
  const me = g.ships[0]!;
  me.motion = { x: 0, y: 0, heading: Math.PI / 2, speed: 0, rudder: 0 }; // Kurs Ost, Breitseite nach Norden
  me.orders = { telegraph: 'stop', helm: { mode: 'rudder', rudder: 0 } };
  t.motion = { x: 0, y: distance, heading: targetHeading, speed: 0, rudder: 0 };
  t.orders = { telegraph: 'stop', helm: { mode: 'rudder', rudder: 0 } };
  g.weather = { time: 'day', fog: 0, rain: 0, windFrom: 0, windSpeed: 0, seaState: 0 };
  return executeMovement(g).state;
}

describe('Trefferberechnung', () => {
  it('Strecke durch die Bordwand trifft den Rumpf an der Seite', () => {
    const g = duel('destroyer', 'battleship', 3000);
    const target = g.ships[1]!;
    const y = target.motion.y;
    const hit = segmentShipHit(target, { x: 0, y: y - 30, z: 5 }, { x: 0, y: y + 30, z: 4 });
    expect(hit).not.toBeNull();
    expect(hit!.face).toBe('side');
    const z = classifyHit(SHIP_CLASSES.battleship, hit!);
    expect(z.zone === 'midship' || z.zone === 'turret').toBe(true);
  });

  it('Strecke über das Schiff hinweg trifft nicht', () => {
    const g = duel('destroyer', 'destroyer', 3000);
    const t = g.ships[1]!;
    expect(segmentShipHit(t, { x: 0, y: t.motion.y - 30, z: 40 }, { x: 0, y: t.motion.y + 30, z: 40 })).toBeNull();
  });

  it('Treffer am Bug und Heck werden als solche erkannt', () => {
    const g = duel('destroyer', 'battleship', 3000, Math.PI / 2);
    const t = g.ships[1]!;
    const L = SHIP_CLASSES.battleship.length;
    // Ziel fährt nach Osten: Bug liegt bei +x
    const bow = segmentShipHit(t, { x: L * 0.42, y: t.motion.y - 30, z: 3 }, { x: L * 0.42, y: t.motion.y, z: 3 })!;
    expect(classifyHit(SHIP_CLASSES.battleship, bow).zone).toBe('bow');
    const stern = segmentShipHit(t, { x: -L * 0.4, y: t.motion.y - 30, z: 7 }, { x: -L * 0.4, y: t.motion.y, z: 7 })!;
    expect(classifyHit(SHIP_CLASSES.battleship, stern).zone).toBe('stern');
  });

  it('Seitliche Treffer in Turmhöhe treffen den Turm, Mittelartillerie ist dünn gepanzert', () => {
    const g = duel('destroyer', 'battleship', 3000, Math.PI / 2);
    const t = g.ships[1]!;
    const spec = SHIP_CLASSES.battleship;
    const L = spec.length, B = spec.beam;
    const mi = spec.mounts.findIndex((m) => m.group === 'main');
    const m = spec.mounts[mi]!;
    // Ziel fährt nach Osten: Bug bei +x, Steuerbord bei −y (Welt)
    const z = Math.max(m.z, spec.freeboard) + 1;
    const hit = segmentShipHit(t, { x: m.x * L, y: t.motion.y - 60, z }, { x: m.x * L, y: t.motion.y + 60, z })!;
    expect(hit.part).toBe('turret');
    const info = classifyHit(spec, hit);
    expect(info.zone).toBe('turret');
    expect(info.mountIndex).toBe(mi);
    expect(info.armor).toBe(spec.armor.turret);
    const si = spec.mounts.findIndex((mm) => mm.group === 'secondary');
    const sm = spec.mounts[si]!;
    const sz = Math.max(sm.z, spec.freeboard) + 0.7;
    // von außen auf die Seite der Lafette (Lafette liegt bei lokalem y = sm.y·B)
    const wy = t.motion.y - sm.y * B * 3;
    const sh = segmentShipHit(t, { x: sm.x * L, y: wy, z: sz }, { x: sm.x * L, y: t.motion.y, z: sz })!;
    const sinfo = classifyHit(spec, sh);
    expect(sinfo.zone).toBe('turret');
    expect(spec.mounts[sinfo.mountIndex!]!.group).toBe('secondary');
    expect(sinfo.armor).toBe(spec.armor.secondary);
  });

  it('gezielte Salve mit richtiger Erhöhung trifft ein breitseitiges Ziel', () => {
    let g = duel('battleship', 'battleship', 6000);
    const e = elevationForRange(bbGun, 6000, undefined, 0, 11.5, 5)!;
    g = setAim(g, g.ships[0]!.id, 'main', { bearing: 0, elevation: e, ammo: 'AP' });
    let hits = 0;
    for (let seed = 0; seed < 4; seed++) {
      g.rng.s = seed * 977;
      const r = fireSalvo(g, g.ships[0]!.id, 'main');
      hits += r.shells.filter((s) => s.hit).length;
    }
    expect(hits).toBeGreaterThan(4);
  });

  it('Salve auf leeres Wasser erzeugt nur Einschläge und Markierungen', () => {
    let g = duel('destroyer', 'destroyer', 3000);
    g = setAim(g, g.ships[0]!.id, 'main', { bearing: Math.PI, elevation: 0.1, ammo: 'HE' });
    // Heck-Turm schwenkt nach Süden? Schiff fährt nach Osten: Süden = 90° Steuerbord
    const r = fireSalvo(g, g.ships[0]!.id, 'main');
    expect(r.shells.length).toBeGreaterThan(0);
    expect(r.shells.every((s) => s.hit === null)).toBe(true);
    expect(r.state.impacts.length).toBe(r.shells.length);
  });
});

describe('Feuerregeln', () => {
  it('begrenzt Salven pro Zug und verbraucht Munition', () => {
    let g = duel('battleship', 'destroyer', 5000);
    const id = g.ships[0]!.id;
    const ammo0 = g.ships[0]!.weapons.main!.ammo;
    g = setAim(g, id, 'main', { bearing: 0, elevation: 5 * DEG, ammo: 'AP' });
    const r = fireSalvo(g, id, 'main');
    expect(r.state.ships[0]!.weapons.main!.ammo).toBe(ammo0 - r.shells.length);
    expect(() => fireSalvo(r.state, id, 'main')).toThrow(); // Schlachtschiff: 1 Salve pro Runde
  });

  it('nach dem Zug sind die Geschütze wieder geladen', () => {
    let g = duel('battleship', 'destroyer', 5000);
    const id = g.ships[0]!.id;
    g = setAim(g, id, 'main', { bearing: 0, elevation: 5 * DEG, ammo: 'AP' });
    g = fireSalvo(g, id, 'main').state;
    g = endTurn(g).state; // Spieler 2
    g = endTurn(executeMovement(g).state).state; // zurück zu Spieler 1
    g = executeMovement(g).state;
    expect(groupStatus(g.ships[0]!, 'main', 0)!.salvosLeft).toBe(1);
  });

  it('Türme schwenken nur innerhalb ihres Richtbereichs', () => {
    const g = duel('battleship', 'destroyer', 5000);
    const ship = g.ships[0]!; // Kurs Ost
    const spec = SHIP_CLASSES.battleship;
    const fwd = spec.mounts[0]!; // vorderer Turm, ±145°
    expect(mountCanBear(ship, fwd, Math.PI / 2)).toBe(true); // voraus
    expect(mountCanBear(ship, fwd, -Math.PI / 2)).toBe(false); // genau achteraus
    expect(() => {
      const a = setAim(g, ship.id, 'secondary', { bearing: Math.PI / 2, elevation: 0.05, ammo: 'HE' });
      fireSalvo(a, ship.id, 'secondary'); // Seitengeschütze können nicht nach voraus
    }).toThrow();
  });

  it('nur in der Feuerphase und nur mit eigenen Schiffen', () => {
    const g = makeGame(2, ['destroyer']);
    expect(() => fireSalvo(g, g.ships[0]!.id, 'main')).toThrow();
    const moved = executeMovement(g).state;
    const enemy = moved.ships.find((s) => s.owner === 1)!;
    expect(() => fireSalvo(moved, enemy.id, 'main')).toThrow();
  });

  it('ist bei gleichem Zufallszustand deterministisch', () => {
    let g = duel('destroyer', 'destroyer', 3000);
    g = setAim(g, g.ships[0]!.id, 'main', { bearing: 0, elevation: 4 * DEG, ammo: 'AP' });
    const a = fireSalvo(g, g.ships[0]!.id, 'main');
    const b = fireSalvo(g, g.ships[0]!.id, 'main');
    expect(a.state).toEqual(b.state);
  });
});

describe('Panzerdurchschlag', () => {
  it('Durchschlag sinkt mit der Auftreffgeschwindigkeit', () => {
    expect(apPenetration(bbGun, 400)).toBeGreaterThan(apPenetration(bbGun, 250));
  });

  it('Zerstörerkanone durchschlägt keinen Schlachtschiffgürtel, Schlachtschiff schon', () => {
    const dd = resolvePenetration(ddGun, 'AP', 330, 0, 250, 0.5);
    expect(dd.outcome).toBe('noPenetration');
    const bb = resolvePenetration(bbGun, 'AP', 330, 0.2, 330, 0.5);
    expect(bb.outcome).toBe('penetration');
  });

  it('schräges Auftreffen erhöht die wirksame Panzerstärke', () => {
    const a = resolvePenetration(bbGun, 'AP', 200, 0, 330, 0.5);
    const b = resolvePenetration(bbGun, 'AP', 200, 50 * DEG, 330, 0.5);
    expect(b.effectiveArmor).toBeGreaterThan(a.effectiveArmor * 1.5);
  });

  it('sehr flaches Auftreffen führt zum Abpraller (ohne Overmatch)', () => {
    const r = resolvePenetration(ddGun, 'AP', 50, 75 * DEG, 280, 0.5);
    expect(r.outcome).toBe('ricochet');
    expect(r.damageFactor).toBe(0);
    // Großes Kaliber gegen dünnes Blech: kein Abpraller (Overmatch)
    expect(resolvePenetration(bbGun, 'AP', 12, 75 * DEG, 330, 0.5).outcome).not.toBe('ricochet');
  });

  it('Schlachtschiff-AP schlägt durch dünne Zerstörerbordwand ohne Detonation durch', () => {
    expect(resolvePenetration(bbGun, 'AP', 12, 0.1, 330, 0.5).outcome).toBe('overpenetration');
  });

  it('Sprenggranaten wirken nur gegen dünnen Panzer', () => {
    expect(resolvePenetration(ddGun, 'HE', 12, 0, 280, 0.5).outcome).toBe('heHit');
    expect(resolvePenetration(ddGun, 'HE', 300, 0, 280, 0.5).outcome).toBe('heNoEffect');
  });

  it('Auftreffwinkel: senkrecht = 0, streifend ≈ 90°', () => {
    expect(impactAngle({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 })).toBeCloseTo(0);
    expect(impactAngle({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })).toBeCloseTo(Math.PI / 2);
  });
});

describe('Schaden durch Treffer', () => {
  it('Treffer verringern die Struktur, Versenkung zählt für den Schützen', () => {
    let g = duel('battleship', 'destroyer', 4000);
    const target = g.ships[1]!;
    target.structure = 1;
    const e = elevationForRange(bbGun, 4000, undefined, 0, 11.5, 3)!;
    g = setAim(g, g.ships[0]!.id, 'main', { bearing: 0, elevation: e, ammo: 'HE' });
    let sunk = false;
    for (let seed = 1; seed < 20 && !sunk; seed++) {
      g.rng.s = seed * 7919;
      const r = fireSalvo(g, g.ships[0]!.id, 'main');
      if (r.sunk.length > 0) {
        sunk = true;
        expect(r.state.players[0]!.sunkTonnage).toBe(SHIP_CLASSES.destroyer.displacement);
      }
    }
    expect(sunk).toBe(true);
  });
});
