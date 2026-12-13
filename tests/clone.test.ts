import { describe, expect, it } from 'vitest';
import { createGame } from '../src/core/setup';
import { endTurn, executeMovement } from '../src/core/turn';
import { cloneState } from '../src/core/state';

describe('cloneState', () => {
  let s = createGame({ seed: 5, options: { roundLimit: 10, weather: 'clear', time: 'day' },
    players: [
      { name: 'A', color: 0xd04040, nation: 'rn', fleet: ['battleship', 'destroyer'] },
      { name: 'B', color: 0x4070d0, nation: 'usn', fleet: ['battleship', 'destroyer'] },
    ] });
  for (let i = 0; i < 5; i++) { s = executeMovement(s).state; s = endTurn(s).state; }
  s.ships[0]!.damage.hitLog.push({ round: 1, kind: 'shell', x: 1, y: 2, z: 3, face: 'side', outcome: null, zone: null, caliber: 100, by: 1, damage: 5 } as never);

  it('liefert eine inhaltsgleiche, unabhängige Kopie', () => {
    const c = cloneState(s);
    expect(c).toEqual(s);
    const before = JSON.stringify(s);
    c.ships[0]!.motion.x += 100;
    c.ships[0]!.damage.hitLog.push({ ...c.ships[0]!.damage.hitLog[0]! });
    c.ships[0]!.damage.fires.push({ x: 0, intensity: 1, nearMagazine: false, inEngine: false } as never);
    const cur = c.history.find((h) => h.round === c.round);
    cur?.shots.push({ s: 'x', c: 1, x: 0, y: 0, i: [] });
    c.history.push({ round: 99, paths: {}, shots: [], torps: [], dc: [], events: [] });
    c.players[0]!.name = 'Z';
    expect(JSON.stringify(s)).toBe(before);
  });

  it('teilt nur abgeschlossene Runden des Verlaufs', () => {
    const c = cloneState(s);
    for (let i = 0; i < s.history.length; i++) {
      if (s.history[i]!.round < s.round) expect(c.history[i]).toBe(s.history[i]);
      else expect(c.history[i]).not.toBe(s.history[i]);
    }
    expect(c.ships[0]!.damage.hitLog).not.toBe(s.ships[0]!.damage.hitLog);
  });
});
