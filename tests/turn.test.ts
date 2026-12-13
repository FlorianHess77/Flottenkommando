import { describe, expect, it } from 'vitest';
import { makeGame } from './helpers';
import { endTurn, executeMovement, setOrders, RuleError } from '../src/core/turn';
import { startPosition } from '../src/core/setup';
import { MAP_HALF } from '../src/core/units';
import { currentPlayer, shipsOf } from '../src/core/state';

function fullTurn(s: ReturnType<typeof makeGame>) {
  return endTurn(executeMovement(s).state);
}

describe('Aufstellung', () => {
  it('verteilt Startpunkte gleichmäßig an den Kartenrändern', () => {
    for (const n of [2, 3, 4]) {
      for (let i = 0; i < n; i++) {
        const p = startPosition(i, n);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeCloseTo(MAP_HALF - 900, 3);
      }
    }
    expect(startPosition(0, 2).y).toBeLessThan(0); // Spieler 1 im Süden
    expect(startPosition(1, 2).y).toBeGreaterThan(0);
  });

  it('erzeugt Flotten für 2–4 Spieler und lehnt andere Zahlen ab', () => {
    const g = makeGame(4, ['battleship', 'destroyer']);
    expect(g.players).toHaveLength(4);
    expect(g.ships).toHaveLength(8);
    expect(() => makeGame(1)).toThrow();
    expect(() => makeGame(5)).toThrow();
  });
});

describe('Zugreihenfolge', () => {
  it('Spieler ziehen nacheinander, nach dem letzten beginnt eine neue Runde', () => {
    let s = makeGame(3);
    expect(s.round).toBe(1);
    expect(currentPlayer(s).id).toBe(0);
    let r = fullTurn(s); s = r.state;
    expect(currentPlayer(s).id).toBe(1);
    expect(r.roundEnded).toBe(false);
    r = fullTurn(s); s = r.state;
    expect(currentPlayer(s).id).toBe(2);
    r = fullTurn(s); s = r.state;
    expect(r.roundEnded).toBe(true);
    expect(s.round).toBe(2);
    expect(currentPlayer(s).id).toBe(0);
    expect(s.phase).toBe('move');
  });

  it('Phasen: erst bewegen, dann feuern, dann Zug beenden', () => {
    const s = makeGame(2);
    expect(() => endTurn(s)).toThrow(RuleError);
    const moved = executeMovement(s).state;
    expect(moved.phase).toBe('fire');
    expect(() => executeMovement(moved)).toThrow(RuleError);
  });

  it('überspringt ausgeschiedene Spieler', () => {
    let s = makeGame(3);
    for (const sh of s.ships) if (sh.owner === 1) sh.sunk = true;
    s = fullTurn(s).state;
    expect(currentPlayer(s).id).toBe(2);
  });

  it('nur eigene Schiffe dürfen Befehle bekommen', () => {
    const s = makeGame(2);
    const enemy = s.ships.find((x) => x.owner === 1)!;
    expect(() => setOrders(s, enemy.id, { telegraph: 'full', helm: { mode: 'rudder', rudder: 0 } })).toThrow(RuleError);
    const own = s.ships.find((x) => x.owner === 0)!;
    const n = setOrders(s, own.id, { telegraph: 'full', helm: { mode: 'rudder', rudder: 1 } });
    expect(n.ships.find((x) => x.id === own.id)!.orders.telegraph).toBe('full');
    expect(s.ships.find((x) => x.id === own.id)!.orders.telegraph).toBe('half'); // Eingabe unverändert
  });

  it('bewegt nur die Schiffe des aktuellen Spielers', () => {
    const s = makeGame(2);
    const r = executeMovement(s);
    const before = s.ships.find((x) => x.owner === 1)!;
    const after = r.state.ships.find((x) => x.id === before.id)!;
    expect(after.motion).toEqual(before.motion);
    const mine = s.ships.find((x) => x.owner === 0)!;
    expect(r.state.ships.find((x) => x.id === mine.id)!.motion.y).toBeGreaterThan(mine.motion.y);
    expect(r.paths[mine.id]!.length).toBeGreaterThan(10);
  });

  it('ist deterministisch', () => {
    const a = executeMovement(makeGame(2, ['destroyer', 'battleship'], 5)).state;
    const b = executeMovement(makeGame(2, ['destroyer', 'battleship'], 5)).state;
    expect(a).toEqual(b);
  });
});

describe('Kollisionen', () => {
  it('erkennt Zusammenstoß, verursacht Schaden und stoppt das Schiff', () => {
    const s = makeGame(2, ['destroyer']);
    const mine = s.ships.find((x) => x.owner === 0)!;
    const other = s.ships.find((x) => x.owner === 1)!;
    mine.motion = { x: 0, y: 0, heading: 0, speed: 15, rudder: 0 };
    mine.orders = { telegraph: 'full', helm: { mode: 'rudder', rudder: 0 } };
    other.motion = { x: 0, y: 400, heading: Math.PI / 2, speed: 0, rudder: 0 };
    const r = executeMovement(s);
    expect(r.collisions).toHaveLength(1);
    const m2 = r.state.ships.find((x) => x.id === mine.id)!;
    const o2 = r.state.ships.find((x) => x.id === other.id)!;
    expect(m2.structure).toBeLessThan(mine.structure);
    expect(o2.structure).toBeLessThan(other.structure);
    expect(m2.motion.y).toBeLessThan(400);
  });

  it('schweres Schiff nimmt beim Rammen weniger Schaden', () => {
    const s = makeGame(2, ['battleship']);
    s.ships = s.ships.filter((x) => x.owner === 0);
    const bb = s.ships[0]!;
    const enemy = makeGame(2, ['destroyer']).ships.find((x) => x.owner === 1)!;
    s.ships.push(enemy);
    bb.motion = { x: 0, y: 0, heading: 0, speed: 14, rudder: 0 };
    bb.orders = { telegraph: 'full', helm: { mode: 'rudder', rudder: 0 } };
    enemy.motion = { x: 0, y: 500, heading: Math.PI / 2, speed: 0, rudder: 0 };
    const r = executeMovement(s);
    const c = r.collisions[0]!;
    const dd = 100, bbs = 600;
    expect(c.damageB / dd).toBeGreaterThan(c.damageA / bbs);
  });
});

describe('Siegbedingung', () => {
  it('letzter Spieler mit schwimmenden Schiffen gewinnt', () => {
    const s = makeGame(2);
    for (const sh of s.ships) if (sh.owner === 1) sh.sunk = true;
    const r = executeMovement(s);
    expect(r.state.phase).toBe('gameOver');
    expect(r.state.winner).toBe(0);
  });

  it('Rundenlimit wertet versenkte Tonnage', () => {
    let s = makeGame(2, ['destroyer'], 1, 1);
    s.players[1]!.sunkTonnage = 5000;
    s = fullTurn(s).state;
    s = fullTurn(s).state;
    expect(s.phase).toBe('gameOver');
    expect(s.winner).toBe(1);
  });

  it('shipsOf liefert nur schwimmende Schiffe', () => {
    const s = makeGame(2, ['destroyer', 'destroyer']);
    s.ships[0]!.sunk = true;
    expect(shipsOf(s, 0)).toHaveLength(1);
  });
});
