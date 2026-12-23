/**
 * Erzeugen einer neuen Partie: Spieler, Flotten, Startaufstellung.
 */
import { SHIP_CLASSES, type ShipClassId } from './config/ships';
import { NATIONS, type NationId } from './config/nations';
import { telegraphSpeed } from './kinematics';
import { createRng } from './rng';
import { STATE_VERSION, type GameOptions, type GameState, type ShipState, emptyDamage } from './state';
import { MAP_HALF, wrapAngle } from './units';
import { initialWeapons } from './artillery';
import { createWeather } from './weather';
import { createSquadrons } from './air';

/** Rauchvorrat eines Zerstörers in Sekunden (drei volle Runden). */
export const SMOKE_SECONDS = 180;

export interface PlayerSetup {
  name: string;
  color: number;
  nation: NationId;
  fleet: ShipClassId[];
}

export interface GameSetup {
  players: PlayerSetup[];
  seed: number;
  options: GameOptions;
}

/** Wählbare Punktebudgets für den Flottenbau (gleich für alle Spieler). */
export const FLEET_BUDGETS = [800, 1000, 1250, 1500] as const;
/** Standardbudget */
export const FLEET_BUDGET = 1250;
/** Höchstzahl Schiffe je Flotte (Übersicht, Leistung auf dem Handy) */
export const MAX_FLEET_SIZE = 8;

/** Standardflotte: von jeder Gattung etwas (1240 Punkte). */
export const DEFAULT_FLEET: ShipClassId[] = ['carrier', 'battleship', 'heavyCruiser', 'destroyer', 'submarine'];

/** Vorgefertigte Flotten für den Flottenbau. */
export const FLEET_PRESETS: { name: string; fleet: ShipClassId[] }[] = [
  { name: 'Ausgewogen', fleet: DEFAULT_FLEET },
  { name: 'Schlachtlinie', fleet: ['battleship', 'battleship', 'heavyCruiser', 'destroyer', 'destroyer'] },
  { name: 'Trägerverband', fleet: ['carrier', 'carrier', 'lightCruiser', 'destroyer', 'destroyer'] },
  { name: 'Kreuzergeschwader', fleet: ['heavyCruiser', 'heavyCruiser', 'lightCruiser', 'lightCruiser', 'destroyer', 'destroyer'] },
  { name: 'Wolfsrudel', fleet: ['lightCruiser', 'destroyer', 'destroyer', 'submarine', 'submarine', 'submarine', 'submarine'] },
  { name: 'Kleiner Verband', fleet: ['heavyCruiser', 'lightCruiser', 'destroyer', 'destroyer', 'submarine'] },
];

export function fleetCost(fleet: readonly ShipClassId[]): number {
  return fleet.reduce((sum, id) => sum + SHIP_CLASSES[id].points, 0);
}

/** Prüft eine Flotte; gibt eine Fehlermeldung oder null zurück. */
export function fleetProblem(fleet: readonly ShipClassId[], budget?: number): string | null {
  if (fleet.length === 0) return 'Mindestens ein Schiff wählen.';
  if (fleet.length > MAX_FLEET_SIZE) return `Höchstens ${MAX_FLEET_SIZE} Schiffe.`;
  if (budget !== undefined && fleetCost(fleet) > budget) return `Budget überschritten (${fleetCost(fleet)} / ${budget}).`;
  return null;
}

/** Abstand der Startgruppen vom Kartenrand (Mitte der Formation). */
const EDGE_OFFSET = 900;
/** Abstand der Schiffe in der Startformation (Dwarslinie). */
const FORMATION_SPACING = 750;

/**
 * Startpunkt (Mitte der Formation) für Spieler i von n: gleichmäßig verteilte Peilungen
 * vom Kartenmittelpunkt aus, auf den quadratischen Kartenrand projiziert.
 * Spieler 1 beginnt im Süden.
 */
export function startPosition(i: number, n: number): { x: number; y: number; heading: number } {
  const bearing = Math.PI + (i * 2 * Math.PI) / n;
  const dx = Math.sin(bearing), dy = Math.cos(bearing);
  const r = (MAP_HALF - EDGE_OFFSET) / Math.max(Math.abs(dx), Math.abs(dy));
  const x = dx * r, y = dy * r;
  // Blick zur Kartenmitte
  const heading = wrapAngle(Math.atan2(-x, -y));
  return { x, y, heading };
}

export function createGame(setup: GameSetup): GameState {
  if (setup.players.length < 2 || setup.players.length > 4) {
    throw new Error('Es werden 2 bis 4 Spieler benötigt.');
  }
  for (const p of setup.players) {
    const problem = fleetProblem(p.fleet, setup.options.budget);
    if (problem) throw new Error(`${p.name}: ${problem}`);
  }
  const state: GameState = {
    version: STATE_VERSION,
    seed: setup.seed >>> 0,
    rng: createRng(setup.seed),
    round: 1,
    current: 0,
    phase: 'move',
    players: setup.players.map((p, i) => ({
      id: i,
      name: p.name.trim() || `Spieler ${i + 1}`,
      color: p.color,
      nation: p.nation,
      eliminated: false,
      sunkTonnage: 0,
    })),
    ships: [],
    options: { ...setup.options },
    log: [],
    weather: { time: 'day', fog: 0, rain: 0, windFrom: 0, windSpeed: 0, seaState: 2 },
    impacts: [],
    torpedoes: [],
    lastRoundEvents: [],
    smoke: [],
    contacts: [],
    squadrons: [],
    history: [],
    winner: null,
    nextId: 1,
  };

  // Wetter und Tageszeit nach den Partieoptionen
  state.weather = createWeather(state.rng, setup.options.weather ?? 'random', setup.options.time ?? 'random');

  setup.players.forEach((p, i) => {
    const start = startPosition(i, setup.players.length);
    // Größte Schiffe in die Mitte der Formation
    const fleet = [...p.fleet].sort((a, b) => SHIP_CLASSES[b].length - SHIP_CLASSES[a].length);
    const order: ShipClassId[] = [];
    fleet.forEach((c, k) => (k % 2 === 0 ? order.push(c) : order.unshift(c)));
    const used = new Map<ShipClassId, number>();
    const rightX = Math.cos(start.heading), rightY = -Math.sin(start.heading);
    order.forEach((classId, k) => {
      const offset = (k - (order.length - 1) / 2) * FORMATION_SPACING;
      const spec = SHIP_CLASSES[classId];
      const n = used.get(classId) ?? 0;
      used.set(classId, n + 1);
      const names = NATIONS[p.nation].shipNames[classId];
      const name = names[n % names.length] ?? spec.name;
      const ship: ShipState = {
        id: `s${state.nextId++}`,
        owner: i,
        classId,
        name: n >= names.length ? `${name} ${Math.floor(n / names.length) + 1}` : name,
        motion: {
          x: start.x + rightX * offset,
          y: start.y + rightY * offset,
          heading: start.heading,
          speed: telegraphSpeed(spec, 'half'),
          rudder: 0,
        },
        orders: { telegraph: 'half', helm: { mode: 'rudder', rudder: 0 } },
        structure: spec.structure,
        buoyancy: spec.buoyancy,
        sunk: false,
        sunkRound: null,
        weapons: initialWeapons(spec),
        aim: {},
        destroyedMounts: [],
        jammedMounts: [],
        fireControlPenalty: 1,
        damage: emptyDamage(),
        depth: 0,
        torpedoAim: null,
        dcDepth: 30,
        smokeLeft: spec.smoke ? SMOKE_SECONDS : 0,
        firedRound: null,
      };
      state.ships.push(ship);
      if (spec.squadrons) state.squadrons.push(...createSquadrons(state, ship));
    });
  });
  return state;
}
