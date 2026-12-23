import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES } from '../src/core/config/ships';
import { makeGame } from './helpers';
import { endTurn, executeMovement, resolveRoundEnd, RuleError } from '../src/core/turn';
import {
  CAPSIZE_LIST_DEG, addLeak, applyHit, floodFraction, listDegrees, motionLimits, resolveDamage,
  setDamageControlFocus, startFire, recordHole, MAX_HOLES, type HitInput,
} from '../src/core/damage';
import { deserializeGame, serializeGame } from '../src/core/serialize';
import { createRng } from '../src/core/rng';
import type { GameState, ShipState } from '../src/core/state';

function game(fleet: Parameters<typeof makeGame>[1] = ['battleship'], seed = 3): GameState {
  return makeGame(2, fleet, seed);
}
function target(g: GameState): ShipState {
  return g.ships.find((s) => s.owner === 1)!;
}
function hit(partial: Partial<HitInput>): HitInput {
  return { zone: 'midship', mountIndex: null, outcome: 'penetration', damage: 30, local: { x: 0, y: 5, z: 6 }, ...partial };
}

describe('Trefferfolgen nach Zone', () => {
  it('Durchschlag in die Maschine senkt die erreichbare Fahrt', () => {
    const g = game();
    const t = target(g);
    const fx = applyHit(g, t, hit({ zone: 'engine' }), 0, 'AP', 381);
    expect(fx).toContain('engine');
    expect(t.damage.engine).toBeGreaterThan(0.15);
    expect(motionLimits(t).speedFactor).toBeLessThan(0.85);
  });

  it('Ruderblockade hält das Schiff in der Kurve', () => {
    for (let seed = 1; seed < 40; seed++) {
      const g = game(['destroyer'], seed);
      const t = target(g);
      t.motion.rudder = 1;
      const fx = applyHit(g, t, hit({ zone: 'rudder', damage: 5 }), 0, 'AP', 381);
      if (!fx.includes('rudder')) continue;
      expect(t.damage.rudderJam).toBe(1);
      expect(motionLimits(t).jammedRudder).toBe(1);
      return;
    }
    throw new Error('Ruder wurde nie blockiert');
  });

  it('Turmtreffer kann eine Lafette zerstören', () => {
    let destroyed = 0;
    for (let seed = 1; seed < 30; seed++) {
      const g = game(['battleship'], seed);
      const t = target(g);
      applyHit(g, t, hit({ zone: 'turret', mountIndex: 0, damage: 5 }), 0, 'AP', 381);
      if (t.destroyedMounts.includes(0)) destroyed++;
    }
    expect(destroyed).toBeGreaterThan(8);
    expect(destroyed).toBeLessThan(29);
  });

  it('Munitionskammer kann explodieren – Schiff sinkt sofort, Tonnage wird gutgeschrieben', () => {
    for (let seed = 1; seed < 80; seed++) {
      const g = game(['battleship'], seed);
      const t = target(g);
      const fx = applyHit(g, t, hit({ zone: 'magazine', damage: 1 }), 0, 'AP', 381);
      if (!fx.includes('magazine')) continue;
      expect(t.sunk).toBe(true);
      expect(t.damage.sinkCause).toBe('magazine');
      expect(g.players[0]!.sunkTonnage).toBe(SHIP_CLASSES.battleship.displacement);
      return;
    }
    throw new Error('keine Explosion in 80 Versuchen');
  });

  it('Treffer an der Wasserlinie schlägt ein Leck auf der getroffenen Seite', () => {
    const g = game();
    const t = target(g);
    applyHit(g, t, hit({ local: { x: 10, y: -15, z: 1 } }), 0, 'AP', 381);
    expect(t.damage.leaks).toHaveLength(1);
    expect(t.damage.leaks[0]!.compartment).toBe('midP');
  });

  it('Hoher Treffer schlägt kein Leck', () => {
    const g = game();
    const t = target(g);
    applyHit(g, t, hit({ local: { x: 10, y: -15, z: 12 } }), 0, 'AP', 381);
    expect(t.damage.leaks).toHaveLength(0);
  });

  it('Sprenggranaten entfachen häufiger Brände als Panzergranaten', () => {
    let he = 0, ap = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g1 = game(['battleship'], seed);
      if (applyHit(g1, target(g1), hit({ outcome: 'heHit', damage: 5, local: { x: 0, y: 0, z: 15 } }), 0, 'HE', 152).includes('fire')) he++;
      const g2 = game(['battleship'], seed);
      if (applyHit(g2, target(g2), hit({ outcome: 'penetration', damage: 5, local: { x: 0, y: 0, z: 15 } }), 0, 'AP', 152).includes('fire')) ap++;
    }
    expect(he).toBeGreaterThan(ap);
  });
});

describe('Rundenende: Brände, Wasser, Schadenskontrolle', () => {
  it('Brände verursachen Schaden und werden mit der Zeit gelöscht', () => {
    const g = game();
    const t = target(g);
    startFire(t, 0.1, false);
    const s0 = t.structure;
    resolveDamage(g);
    expect(t.structure).toBeLessThan(s0);
    for (let i = 0; i < 20; i++) resolveDamage(g);
    expect(t.damage.fires.length).toBe(0);
  });

  it('Schwerpunkt "Brände" löscht schneller als "Lecks"', () => {
    const rounds = (focus: 'fires' | 'flooding'): number => {
      let sum = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const g = game(['destroyer'], seed);
        const t = target(g);
        t.damage.focus = focus;
        startFire(t, 0.1, false);
        t.damage.fires[0]!.intensity = 3;
        let n = 0;
        while (t.damage.fires.length > 0 && n < 30 && !t.sunk) { resolveDamage(g); n++; }
        sum += n;
      }
      return sum;
    };
    expect(rounds('fires')).toBeLessThan(rounds('flooding'));
  });

  it('Turmtreffer ohne Durchschlag kann den Turm verklemmen, die Reparatur macht ihn frei', () => {
    const g = game(['battleship'], 5);
    const t = target(g);
    const mi = SHIP_CLASSES.battleship.mounts.findIndex((m) => m.group === 'main');
    let n = 0;
    while (!t.jammedMounts.includes(mi) && n < 200) { applyHit(g, t, hit({ zone: 'turret', mountIndex: mi, outcome: 'noPenetration', damage: 2 }), 0, 'AP', 381); n++; }
    expect(t.jammedMounts).toContain(mi);
    expect(t.destroyedMounts).not.toContain(mi);
    t.damage.focus = 'repair';
    for (let i = 0; i < 15 && t.jammedMounts.length > 0; i++) resolveDamage(g);
    expect(t.jammedMounts).toEqual([]);
    expect(t.damage.repairLog.some((r) => r.kind === 'turret')).toBe(true);
  });

  it('Reparaturen landen im Reparaturprotokoll', () => {
    const g = game(['destroyer']);
    const t = target(g);
    t.damage.focus = 'repair';
    t.damage.engine = 0.5;
    t.fireControlPenalty = 2;
    t.damage.rudderJam = 0.5;
    for (let i = 0; i < 10; i++) resolveDamage(g);
    const kinds = new Set(t.damage.repairLog.map((r) => r.kind));
    expect(kinds.has('engine')).toBe(true);
    expect(kinds.has('fireControl')).toBe(true);
    expect(kinds.has('rudder')).toBe(true);
    expect(t.damage.repairLog.every((r) => r.amount > 0 && r.round === g.round)).toBe(true);
    // alte Spielstände ohne Protokoll laden
    const raw = JSON.parse(serializeGame(g));
    for (const s of raw.state?.ships ?? raw.ships) delete s.damage.repairLog;
    const back = deserializeGame(JSON.stringify(raw));
    expect(back.ships[0]!.damage.repairLog).toEqual([]);
  });

  it('Einseitiger Wassereinbruch erzeugt Schlagseite, Gegenfluten verringert sie', () => {
    const g = game(['heavyCruiser']);
    const t = target(g);
    t.damage.water.midS = SHIP_CLASSES.heavyCruiser.buoyancy * 0.1;
    const list0 = listDegrees(t);
    expect(list0).toBeGreaterThan(8);
    resolveDamage(g);
    expect(listDegrees(t)).toBeLessThan(list0);
  });

  it('Starke Schlagseite lässt das Schiff kentern', () => {
    const g = game(['destroyer']);
    const t = target(g);
    t.damage.water.midS = SHIP_CLASSES.destroyer.buoyancy * ((CAPSIZE_LIST_DEG + 10) / 120);
    t.damage.focus = 'repair'; // kaum Gegenfluten
    resolveDamage(g);
    expect(t.sunk).toBe(true);
    expect(t.damage.sinkCause).toBe('capsize');
  });

  it('Ein schweres Leck lässt ein Schiff über mehrere Runden volllaufen', () => {
    const g = game(['destroyer']);
    const t = target(g);
    t.damage.lastHitBy = 0;
    addLeak(t, 'midP', 40);
    addLeak(t, 'midS', 40);
    let n = 0;
    while (!t.sunk && n < 10) { resolveDamage(g); n++; }
    expect(t.sunk).toBe(true);
    expect(t.damage.sinkCause).toBe('flooding');
    expect(n).toBeGreaterThan(1);
    expect(g.players[0]!.sunkTonnage).toBe(SHIP_CLASSES.destroyer.displacement);
    expect(floodFraction(t)).toBeGreaterThanOrEqual(1);
  });

  it('Rundenende wird nach dem letzten Spieler aufgelöst', () => {
    let g = game(['destroyer']);
    const t = target(g);
    startFire(t, 0, false);
    const s0 = t.structure;
    g = executeMovement(g).state;
    g = endTurn(g).state; // Spieler 1
    expect(g.ships.find((s) => s.id === t.id)!.structure).toBe(s0);
    g = executeMovement(g).state;
    const r = endTurn(g);
    expect(r.roundEnded).toBe(true);
    expect(r.state.ships.find((s) => s.id === t.id)!.structure).toBeLessThan(s0);
  });

  it('Gleicher Zustand und Seed ergeben dasselbe Rundenende (deterministisch)', () => {
    const make = (): GameState => {
      const g = game(['heavyCruiser'], 9);
      const t = target(g);
      startFire(t, 0.2, false);
      addLeak(t, 'bowS', 6);
      return g;
    };
    const a = make(), b = make();
    for (let i = 0; i < 5; i++) { resolveRoundEnd(a); resolveRoundEnd(b); }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('Trefferspuren', () => {
  it('Durchschlag hinterlässt ein Loch, Abpraller einen kleineren Brandfleck; Anzahl begrenzt', () => {
    const g = game();
    const t = target(g);
    recordHole(t, { x: 10, y: 15, z: 4 }, 'side', 'penetration', 381);
    recordHole(t, { x: -20, y: -15, z: 6 }, 'side', 'ricochet', 381);
    expect(t.damage.holes[0]!.pen).toBe(true);
    expect(t.damage.holes[1]!.pen).toBe(false);
    expect(t.damage.holes[1]!.r).toBeLessThan(t.damage.holes[0]!.r * 1.2);
    for (let i = 0; i < MAX_HOLES + 5; i++) recordHole(t, { x: i, y: 0, z: 8 }, 'top', 'heHit', 152);
    expect(t.damage.holes).toHaveLength(MAX_HOLES);
    expect(deserializeGame(serializeGame(g)).ships.find((s) => s.id === t.id)!.damage.holes).toEqual(t.damage.holes);
  });
});

describe('Schäden beim Fahren', () => {
  it('Maschinenschaden verkürzt die gefahrene Strecke', () => {
    const run = (engine: number): number => {
      const g = game(['destroyer']);
      g.rng = createRng(5);
      const me = g.ships.find((s) => s.owner === 0)!;
      me.orders = { telegraph: 'full', helm: { mode: 'rudder', rudder: 0 } };
      me.damage.engine = engine;
      const r = executeMovement(g);
      const p = r.paths[me.id]!;
      return Math.hypot(p[p.length - 1]!.x - p[0]!.x, p[p.length - 1]!.y - p[0]!.y);
    };
    expect(run(0.5)).toBeLessThan(run(0) * 0.8);
  });
});

describe('Schadenskontrolle als Befehl und Speichern', () => {
  it('Schwerpunkt nur für eigene Schiffe', () => {
    const g = game();
    const mine = g.ships.find((s) => s.owner === 0)!;
    expect(setDamageControlFocus(g, mine.id, 'fires').ships.find((s) => s.id === mine.id)!.damage.focus).toBe('fires');
    expect(() => setDamageControlFocus(g, target(g).id, 'fires')).toThrow(RuleError);
  });

  it('Schadenszustand übersteht Speichern/Laden', () => {
    const g = game();
    const t = target(g);
    startFire(t, 0.1, true);
    addLeak(t, 'sternP', 3);
    t.damage.rudderJam = -0.5;
    const back = deserializeGame(serializeGame(g));
    expect(back).toEqual(g);
  });

  it('Spielstände der Version 3 werden hochgestuft', () => {
    const g = game() as unknown as Record<string, unknown>;
    const old = structuredClone(g) as { version: number; ships: Record<string, unknown>[] };
    old.version = 3;
    for (const s of old.ships) delete s.damage;
    const back = deserializeGame(JSON.stringify(old));
    expect(back.version).toBe(8);
    expect(back.ships[0]!.damage.fires).toEqual([]);
  });
});
