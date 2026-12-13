/**
 * Spielzustand – vollständig serialisierbar (reines JSON), keine Klassen, keine Funktionen.
 * Die Darstellung liest diesen Zustand nur; Änderungen erfolgen ausschließlich über die
 * Funktionen in `turn.ts` (und später weiteren Logikmodulen).
 */
import type { ShipClassId } from './config/ships';
import type { NationId } from './config/nations';
import type { MotionOrders, MotionState } from './kinematics';
import type { RngState } from './rng';

export const STATE_VERSION = 2;

export type PlayerId = number;

export interface PlayerState {
  id: PlayerId;
  name: string;
  /** Farbe als Zahl (0xRRGGBB) */
  color: number;
  nation: NationId;
  /** Ausgeschieden (keine schwimmenden Schiffe mehr) */
  eliminated: boolean;
  /** Versenkte gegnerische Tonnage (Punktewertung) */
  sunkTonnage: number;
}

export interface ShipState {
  id: string;
  owner: PlayerId;
  classId: ShipClassId;
  name: string;
  motion: MotionState;
  orders: MotionOrders;
  structure: number;
  buoyancy: number;
  sunk: boolean;
  /** Runde, in der das Schiff gesunken ist */
  sunkRound: number | null;
}

export type Phase = 'move' | 'fire' | 'gameOver';

export interface LogEntry {
  round: number;
  player: PlayerId | null;
  text: string;
}

export interface GameOptions {
  /** 0 = kein Rundenlimit */
  roundLimit: number;
}

export interface GameState {
  version: number;
  seed: number;
  rng: RngState;
  round: number;
  /** Index in `players` des Spielers, der am Zug ist */
  current: number;
  phase: Phase;
  players: PlayerState[];
  ships: ShipState[];
  options: GameOptions;
  log: LogEntry[];
  /** Gewinner (Spieler-ID) oder null bei Unentschieden; nur in Phase gameOver gesetzt */
  winner: PlayerId | null;
  /** Fortlaufender Zähler für eindeutige IDs */
  nextId: number;
}

export function currentPlayer(state: GameState): PlayerState {
  const p = state.players[state.current];
  if (!p) throw new Error('Ungültiger Spielerindex');
  return p;
}

export function shipsOf(state: GameState, player: PlayerId): ShipState[] {
  return state.ships.filter((s) => s.owner === player && !s.sunk);
}

export function findShip(state: GameState, id: string): ShipState | undefined {
  return state.ships.find((s) => s.id === id);
}

export function playerById(state: GameState, id: PlayerId): PlayerState | undefined {
  return state.players.find((p) => p.id === id);
}

export function addLog(state: GameState, text: string, player: PlayerId | null = null): void {
  state.log.push({ round: state.round, player, text });
  if (state.log.length > 200) state.log.splice(0, state.log.length - 200);
}

/** Tiefe Kopie eines Zustands (die Logikfunktionen arbeiten auf Kopien). */
export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}
