import { describe, expect, it } from 'vitest';
import { makeGame } from './helpers';
import { createGame } from '../src/core/setup';
import { executeMovement, endTurn, resolveRoundEnd, RuleError } from '../src/core/turn';
import { fireSalvo, setAim } from '../src/core/artillery';
import { canSee, advanceSmoke, updateContacts, SMOKE_LIFE } from '../src/core/visibility';
import { createWeather, evolveWeather, visibilityRange } from '../src/core/weather';
import {
  LAUNCHES_PER_ROUND, advanceAircraft, launchSquadron, recallSquadron, squadronsOf,
} from '../src/core/air';
import { deserializeGame, serializeGame } from '../src/core/serialize';
import { createRng } from '../src/core/rng';
import { SHIP_CLASSES, type ShipClassId } from '../src/core/config/ships';
import { DEG, knotsToMs } from '../src/core/units';
import type { GameState, ShipState } from '../src/core/state';

function place(s: ShipState, x: number, y: number, headingDeg: number, speed = 0): void {
  s.motion = { ...s.motion, x, y, heading: headingDeg * DEG, speed, rudder: 0 };
  s.orders = { ...s.orders, telegraph: 'stop', helm: { mode: 'rudder', rudder: 0 } };
}

/** Zwei Spieler mit je einer Flotte; alle Schiffe weit weg, außer den zurückgegebenen. */
function duel(a: ShipClassId[], b: ShipClassId[], seed = 1): GameState {
  const g = createGame({
    seed,
    options: { roundLimit: 0, weather: 'clear', time: 'day' },
    players: [
      { name: 'A', color: 1, nation: 'rn', fleet: a },
      { name: 'B', color: 2, nation: 'usn', fleet: b },
    ],
  });
  g.ships.forEach((s, i) => place(s, (s.owner ? 1 : -1) * 5500, -5000 + i * 600, 0));
  return g;
}
const own = (g: GameState, p: number, c: ShipClassId): ShipState => g.ships.find((s) => s.owner === p && s.classId === c)!;

describe('Wetter und Sichtweite', () => {
  it('Nacht und Nebel verringern die Sichtweite', () => {
    const rng = createRng(4);
    const day = createWeather(rng, 'clear', 'day');
    const night = { ...day, time: 'night' as const };
    const fog = createWeather(rng, 'fog', 'day');
    expect(visibilityRange(night)).toBeLessThan(visibilityRange(day));
    expect(visibilityRange(fog)).toBeLessThan(visibilityRange(day) / 2);
  });

  it('das Wetter ändert sich nur langsam', () => {
    const g = makeGame(2, ['destroyer'], 3);
    const before = { ...g.weather };
    evolveWeather(g);
    expect(Math.abs(g.weather.windSpeed - before.windSpeed)).toBeLessThanOrEqual(0.61);
    expect(Math.abs(g.weather.fog - before.fog)).toBeLessThanOrEqual(0.031);
    expect(g.weather.time).toBe(before.time);
  });
});

describe('Nebel des Krieges', () => {
  it('Gegner jenseits der Sichtweite bleiben verborgen; ohne Nebel des Krieges nicht', () => {
    const g = duel(['destroyer'], ['battleship']);
    const dd = own(g, 0, 'destroyer'), bb = own(g, 1, 'battleship');
    place(dd, 0, 0, 0);
    place(bb, 0, 9000, 90);
    expect(canSee(g, 0, bb)).toBe(false);
    place(bb, 0, 3000, 90);
    expect(canSee(g, 0, bb)).toBe(true);
    place(bb, 0, 9000, 90);
    g.options.fogOfWar = false;
    expect(canSee(g, 0, bb)).toBe(true);
  });

  it('Nachts sieht man weniger weit, aber Mündungsfeuer verrät den Schützen', () => {
    const g = duel(['destroyer'], ['battleship']);
    g.weather.time = 'night';
    const dd = own(g, 0, 'destroyer'), bb = own(g, 1, 'battleship');
    place(dd, 0, 0, 0);
    place(bb, 0, 5000, 90);
    expect(canSee(g, 0, bb)).toBe(false);
    bb.firedRound = g.round;
    expect(canSee(g, 0, bb)).toBe(true);
  });

  it('Rauch verdeckt die Sicht, außer auf kurze Entfernung', () => {
    const g = duel(['destroyer'], ['heavyCruiser']);
    const dd = own(g, 0, 'destroyer'), ca = own(g, 1, 'heavyCruiser');
    place(dd, 0, 0, 0);
    place(ca, 0, 3000, 90);
    expect(canSee(g, 0, ca)).toBe(true);
    g.smoke.push({ id: 'k1', owner: 1, x: 0, y: 1500, radius: 150, age: 0 });
    expect(canSee(g, 0, ca)).toBe(false);
    place(ca, 0, 400, 90);
    g.smoke[0]!.y = 200;
    expect(canSee(g, 0, ca)).toBe(true);
  });

  it('letzte bekannte Positionen bleiben stehen, wenn der Gegner verschwindet', () => {
    const g = duel(['destroyer'], ['battleship']);
    const dd = own(g, 0, 'destroyer'), bb = own(g, 1, 'battleship');
    place(dd, 0, 0, 0);
    place(bb, 0, 3000, 90);
    updateContacts(g);
    const c = g.contacts.find((k) => k.player === 0 && k.shipId === bb.id)!;
    expect(c.y).toBe(3000);
    place(bb, 0, 10000, 90);
    updateContacts(g);
    expect(g.contacts.find((k) => k.player === 0 && k.shipId === bb.id)!.y).toBe(3000);
  });
});

describe('Rauchschirm', () => {
  it('Zerstörer legt Rauch und verbraucht Vorrat; Rauch treibt ab und verzieht sich', () => {
    const g = duel(['destroyer'], ['destroyer']);
    const dd = own(g, 0, 'destroyer');
    place(dd, 0, 0, 0, knotsToMs(25));
    dd.orders = { telegraph: 'full', helm: { mode: 'rudder', rudder: 0 }, smoke: true };
    const r = executeMovement(g);
    const after = r.state.ships.find((s) => s.id === dd.id)!;
    expect(r.state.smoke.length).toBe(10);
    expect(after.smokeLeft).toBe(120);
    const g2 = r.state;
    g2.weather.windSpeed = 5;
    const x0 = g2.smoke[0]!.x, y0 = g2.smoke[0]!.y;
    advanceSmoke(g2);
    expect(Math.hypot(g2.smoke[0]!.x - x0, g2.smoke[0]!.y - y0)).toBeGreaterThan(100);
    for (let i = 1; i < SMOKE_LIFE; i++) advanceSmoke(g2);
    expect(g2.smoke).toHaveLength(0);
  });

  it('Schiffe ohne Rauchanlage legen keinen Rauch', () => {
    const g = duel(['battleship'], ['destroyer']);
    const bb = own(g, 0, 'battleship');
    bb.orders = { ...bb.orders, smoke: true };
    expect(executeMovement(g).state.smoke).toHaveLength(0);
  });
});

describe('Flugzeugträger und Staffeln', () => {
  function carrierDuel(target: ShipClassId[] = ['battleship'], seed = 1): { g: GameState; cv: ShipState; tgt: ShipState } {
    const g = duel(['carrier'], target, seed);
    const cv = own(g, 0, 'carrier');
    const tgt = own(g, 1, target[0]!);
    place(cv, 0, -3000, 0);
    place(tgt, 0, 3000, 90);
    for (const q of g.squadrons) { q.x = cv.motion.x; q.y = cv.motion.y; }
    g.phase = 'fire';
    return { g, cv, tgt };
  }

  it('Träger beginnt mit seinen Staffeln an Deck', () => {
    const { g, cv } = carrierDuel();
    const sq = squadronsOf(g, cv.id);
    expect(sq.map((q) => q.type)).toEqual(SHIP_CLASSES.carrier.squadrons!.map((s) => s.type));
    expect(sq.every((q) => q.status === 'deck')).toBe(true);
  });

  it('höchstens zwei Starts pro Runde', () => {
    let { g, cv, tgt } = carrierDuel();
    const ids = squadronsOf(g, cv.id).map((q) => q.id);
    for (let i = 0; i < LAUNCHES_PER_ROUND; i++) g = launchSquadron(g, ids[i]!, { x: tgt.motion.x, y: tgt.motion.y, shipId: tgt.id });
    expect(() => launchSquadron(g, ids[LAUNCHES_PER_ROUND]!, { x: 0, y: 0 })).toThrow(RuleError);
    expect(() => launchSquadron(g, ids[0]!, { x: 0, y: 0 })).toThrow(/schon in der Luft/);
  });

  it('Angriff: Torpedobomber fliegen hin, greifen an, kehren zurück und landen', () => {
    let { g, cv, tgt } = carrierDuel(['heavyCruiser'], 5);
    const tb = squadronsOf(g, cv.id).find((q) => q.type === 'torpedoBomber')!;
    g = launchSquadron(g, tb.id, { x: tgt.motion.x, y: tgt.motion.y, shipId: tgt.id });
    const before = g.ships.find((s) => s.id === tgt.id)!.structure;
    let attacked = false, landed = false;
    for (let r = 0; r < 6 && !landed; r++) {
      const ev = advanceAircraft(g);
      const e = ev.find((x) => x.id === tb.id);
      if (e?.attack) { attacked = true; expect(e.attack.shipId).toBe(tgt.id); }
      if (e?.landed) landed = true;
    }
    expect(attacked).toBe(true);
    expect(landed).toBe(true);
    const q = g.squadrons.find((x) => x.id === tb.id);
    expect(q?.status ?? 'deck').toBe('deck');
    // In der Regel gibt es Treffer; über viele Seeds geprüft unten
    expect(g.ships.find((s) => s.id === tgt.id)!.structure).toBeLessThanOrEqual(before);
  });

  it('Angriffe treffen im Mittel, Flak schießt Flugzeuge ab', () => {
    let hits = 0, lost = 0, drops = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let { g, cv, tgt } = carrierDuel(['battleship'], seed);
      const db = squadronsOf(g, cv.id).find((q) => q.type === 'diveBomber')!;
      g = launchSquadron(g, db.id, { x: tgt.motion.x, y: tgt.motion.y, shipId: tgt.id });
      for (let r = 0; r < 3; r++) {
        for (const e of advanceAircraft(g)) {
          if (e.attack) { hits += e.attack.hits; drops += e.attack.drops; }
          lost += e.planesFrom - e.planesTo;
        }
      }
    }
    expect(hits).toBeGreaterThan(10);
    expect(hits).toBeLessThan(drops);
    expect(lost).toBeGreaterThan(5);
  });

  it('Jäger auf Patrouille fangen Bomber ab', () => {
    let killed = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const g = duel(['carrier'], ['carrier'], seed);
      const a = own(g, 0, 'carrier'), b = own(g, 1, 'carrier');
      place(a, 0, -4000, 0);
      place(b, 0, 4000, 180);
      for (const q of g.squadrons) { const c = q.owner === 0 ? a : b; q.x = c.motion.x; q.y = c.motion.y; }
      g.phase = 'fire';
      const fighter = g.squadrons.find((q) => q.owner === 1 && q.type === 'fighter')!;
      const bomber = g.squadrons.find((q) => q.owner === 0 && q.type === 'torpedoBomber')!;
      // Jäger patrouillieren schon über ihrem Träger
      fighter.status = 'patrol'; fighter.targetX = b.motion.x; fighter.targetY = b.motion.y; fighter.patrolLeft = 3;
      g.current = 0;
      const g2 = launchSquadron(g, bomber.id, { x: b.motion.x, y: b.motion.y, shipId: b.id });
      for (let r = 0; r < 3; r++) {
        for (const e of advanceAircraft(g2)) if (e.id === bomber.id && e.dogfight !== null) killed += e.planesFrom - e.planesTo;
      }
    }
    expect(killed).toBeGreaterThan(10);
  });

  it('Rückruf und Verlust bei versenktem Träger', () => {
    let { g, cv, tgt } = carrierDuel();
    const f = squadronsOf(g, cv.id).find((q) => q.type === 'fighter')!;
    g = launchSquadron(g, f.id, { x: 0, y: 0 });
    g = recallSquadron(g, f.id);
    expect(g.squadrons.find((q) => q.id === f.id)!.status).toBe('returning');
    g.ships.find((s) => s.id === cv.id)!.sunk = true;
    const ev = advanceAircraft(g);
    expect(ev.find((e) => e.id === f.id)!.lost).toBe(true);
    expect(g.squadrons.some((q) => q.carrier === cv.id)).toBe(false);
    void tgt;
  });

  it('Rundenende ist mit Staffeln, Torpedos, Rauch und Wetter deterministisch', () => {
    const run = (): string => {
      let { g, cv, tgt } = carrierDuel(['heavyCruiser'], 9);
      for (const q of squadronsOf(g, cv.id).slice(0, 2)) g = launchSquadron(g, q.id, { x: tgt.motion.x, y: tgt.motion.y, shipId: tgt.id });
      g.smoke.push({ id: 'k1', owner: 1, x: 0, y: 0, radius: 110, age: 0 });
      for (let i = 0; i < 4; i++) resolveRoundEnd(g);
      return JSON.stringify(g);
    };
    expect(run()).toBe(run());
  });
});

describe('Integration und Speicherstand', () => {
  it('kompletter Zug mit Feuer verrät den Schützen und speichert Kontakte', () => {
    let g = duel(['battleship'], ['battleship']);
    const a = own(g, 0, 'battleship'), b = own(g, 1, 'battleship');
    place(a, 0, 0, 90);
    place(b, 0, 7000, 90);
    g.weather.time = 'night';
    g = executeMovement(g).state;
    expect(canSee(g, 1, g.ships.find((s) => s.id === a.id)!)).toBe(false);
    g = setAim(g, a.id, 'main', { bearing: 0, elevation: 8 * DEG, ammo: 'AP' });
    g = fireSalvo(g, a.id, 'main').state;
    expect(canSee(g, 1, g.ships.find((s) => s.id === a.id)!)).toBe(true);
    expect(g.contacts.some((c) => c.player === 1 && c.shipId === a.id)).toBe(true);
    g = endTurn(g).state;
    expect(g.current).toBe(1);
  });

  it('Spielstände der Version 5 werden übernommen (Träger bekommen Staffeln)', () => {
    const g = duel(['carrier', 'destroyer'], ['destroyer']);
    const raw = JSON.parse(serializeGame(g));
    raw.version = 5;
    delete raw.smoke; delete raw.contacts; delete raw.squadrons;
    delete raw.weather.time; delete raw.weather.fog; delete raw.weather.rain;
    for (const s of raw.ships) { delete s.smokeLeft; delete s.firedRound; }
    const back = deserializeGame(JSON.stringify(raw));
    expect(back.version).toBe(7);
    expect(back.weather.time).toBe('day');
    expect(back.squadrons.length).toBe(SHIP_CLASSES.carrier.squadrons!.length);
    expect(back.ships.find((s) => s.classId === 'destroyer')!.smokeLeft).toBe(180);
  });

  it('Speichern/Laden mit Staffeln in der Luft', () => {
    const g = duel(['carrier'], ['destroyer']);
    g.phase = 'fire';
    const q = g.squadrons[0]!;
    const g2 = launchSquadron(g, q.id, { x: 0, y: 0 });
    advanceAircraft(g2);
    expect(deserializeGame(serializeGame(g2))).toEqual(g2);
  });
});
