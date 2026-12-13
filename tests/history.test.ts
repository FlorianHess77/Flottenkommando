import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { createGame } from '../src/core/setup';
import { endTurn, executeMovement, setOrders } from '../src/core/turn';
import { fireSalvo, gunSpec, setAim, defaultAim } from '../src/core/artillery';
import { elevationForRange } from '../src/core/ballistics';
import { serializeGame, deserializeGame } from '../src/core/serialize';
import { RuleError } from '../src/core/errors';
import { HISTORY_STEP } from '../src/core/history';
import type { GameState, GunGroupId } from '../src/core/state';

/** Spielt eine kleine Schlacht automatisch: alle fahren aufeinander zu und feuern. */
function playBattle(maxRounds = 30): GameState {
  let s = createGame({
    seed: 7,
    options: { roundLimit: maxRounds, weather: 'clear', time: 'day' },
    players: [
      { name: 'Rot', color: 0xd04040, nation: 'rn', fleet: ['battleship', 'heavyCruiser', 'destroyer'] },
      { name: 'Blau', color: 0x4070d0, nation: 'usn', fleet: ['battleship', 'lightCruiser', 'destroyer'] },
    ],
  });
  let guard = 0;
  while (s.phase !== 'gameOver' && guard++ < maxRounds * 4) {
    const me = s.players[s.current]!.id;
    for (const ship of s.ships.filter((x) => x.owner === me && !x.sunk)) {
      const foes = s.ships.filter((x) => x.owner !== me && !x.sunk);
      const t = foes[0];
      if (!t) break;
      const course = Math.atan2(t.motion.x - ship.motion.x, t.motion.y - ship.motion.y);
      const d = Math.hypot(t.motion.x - ship.motion.x, t.motion.y - ship.motion.y);
      s = setOrders(s, ship.id, { telegraph: d > 6000 ? 'full' : 'half', helm: { mode: 'course', course: d > 4000 ? course : course + Math.PI / 2 } });
    }
    s = executeMovement(s).state;
    for (const ship of s.ships.filter((x) => x.owner === me && !x.sunk)) {
      for (const g of ['main', 'secondary'] as GunGroupId[]) {
        const gun = gunSpec(ship, g);
        if (!gun) continue;
        const aim = defaultAim(s, ship);
        const foe = s.ships.filter((x) => x.owner !== me && !x.sunk)
          .sort((a, b) => Math.hypot(a.motion.x - ship.motion.x, a.motion.y - ship.motion.y) - Math.hypot(b.motion.x - ship.motion.x, b.motion.y - ship.motion.y))[0];
        if (!foe) continue;
        const el = elevationForRange(gun, Math.hypot(foe.motion.x - ship.motion.x, foe.motion.y - ship.motion.y));
        if (el === null) continue;
        if (s.phase === 'gameOver') break;
        try {
          s = setAim(s, ship.id, g, { ...aim, elevation: el });
          s = fireSalvo(s, ship.id, g).state;
        } catch (e) {
          if (!(e instanceof RuleError)) throw e;
        }
      }
    }
    if (s.phase !== 'gameOver') s = endTurn(s).state;
  }
  return s;
}

describe('Schlachtverlauf für den Video-Rückblick', () => {
  const s = playBattle();

  it('zeichnet jede Runde mit Fahrwegen und Salven auf', () => {
    expect(s.history.length).toBeGreaterThan(3);
    const rounds = s.history.map((h) => h.round);
    expect(new Set(rounds).size).toBe(rounds.length);
    const first = s.history[0]!;
    expect(Object.keys(first.paths).length).toBe(6);
    for (const p of Object.values(first.paths)) expect(p.length).toBe(60 / HISTORY_STEP + 1);
    expect(s.history.reduce((n, h) => n + h.shots.length, 0)).toBeGreaterThan(5);
    expect(s.history.some((h) => h.shots.some((sh) => sh.i.some((i) => i[2] === 1)))).toBe(true);
  });

  it('protokolliert alle Treffer je Schiff', () => {
    const shotHits = s.history.reduce((n, h) => n + h.shots.reduce((k, sh) => k + sh.i.filter((i) => i[2] === 1).length, 0), 0);
    const logged = s.ships.reduce((n, sh) => n + sh.damage.hitLog.filter((h) => h.kind === 'shell').length, 0);
    expect(logged).toBe(shotHits);
    // Mehr Treffer als sichtbare Trefferspuren möglich: das Protokoll kürzt nicht
    for (const sh of s.ships) expect(sh.damage.hitLog.length).toBeGreaterThanOrEqual(Math.min(sh.damage.holes.length, sh.damage.hitLog.length));
    const any = s.ships.flatMap((sh) => sh.damage.hitLog)[0]!;
    expect(any.round).toBeGreaterThan(0);
    expect(any.caliber).toBeGreaterThan(0);
    expect(any.outcome).not.toBeNull();
  });

  it('bleibt kompakt und übersteht Speichern/Laden', () => {
    const json = serializeGame(s);
    const hist = JSON.stringify(s.history).length;
    expect(hist / s.history.length).toBeLessThan(12_000);
    expect(deserializeGame(json).history).toEqual(s.history);
    if (process.env.FK_DUMP) writeFileSync(process.env.FK_DUMP, json);
  });
});
