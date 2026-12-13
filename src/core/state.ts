/**
 * Spielzustand – vollständig serialisierbar (reines JSON), keine Klassen, keine Funktionen.
 * Die Darstellung liest diesen Zustand nur; Änderungen erfolgen ausschließlich über die
 * Funktionen in `turn.ts` (und später weiteren Logikmodulen).
 */
import type { ShipClassId, WeaponGroupId } from './config/ships';
import type { NationId } from './config/nations';
import type { MotionOrders, MotionState } from './kinematics';
import type { RngState } from './rng';

export const STATE_VERSION = 5;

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

export type GunGroupId = 'main' | 'secondary';
export type Ammo = 'AP' | 'HE';

export interface WeaponGroupState {
  /** Verbleibende Munition (Schuss) für diese Waffengruppe */
  ammo: number;
  /** In diesem Zug bereits abgefeuerte Salven */
  salvosFired: number;
}

export interface AimState {
  /** Seitenrichtung (rechtweisend, Radiant, 0 = Nord) */
  bearing: number;
  /** Rohrerhöhung (Radiant) */
  elevation: number;
  ammo: Ammo;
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
  weapons: Partial<Record<WeaponGroupId, WeaponGroupState>>;
  aim: Partial<Record<GunGroupId, AimState>>;
  /** Indizes zerstörter Lafetten (siehe ShipClassSpec.mounts) */
  destroyedMounts: number[];
  /** Zustand der Feuerleitung: 1 = intakt; größere Werte = mehr Streuung */
  fireControlPenalty: number;
  damage: DamageState;
  /** Tauchtiefe in m (0 = aufgetaucht; nur U-Boote) */
  depth: number;
  /** Torpedo-Zielwerte (Richtung, Fächerwinkel, Anzahl) */
  torpedoAim: TorpedoAim | null;
  /** Eingestellte Wasserbombentiefe in m */
  dcDepth: number;
}

export interface TorpedoAim {
  bearing: number;
  /** Fächer: Winkel zwischen äußeren Torpedos (Radiant) */
  spread: number;
  count: number;
}

/** Ein laufender Torpedo. Er bewegt sich nur in der Rundenende-Phase. */
export interface TorpedoState {
  id: string;
  owner: PlayerId;
  shooter: string;
  x: number;
  y: number;
  heading: number;
  /** m/s */
  speed: number;
  /** bereits zurückgelegte Strecke (m) */
  run: number;
  range: number;
  damage: number;
}

/** Ereignisse der letzten Rundenende-Phase (für die Wiedergabe nach der Übergabe). */
export type RoundEvent =
  | { kind: 'torpedoRun'; id: string; owner: PlayerId; fromX: number; fromY: number; toX: number; toY: number; heading: number; hit: string | null };

/** Abteilungen für Wassereinbruch: Bug/Mitte/Heck × Backbord/Steuerbord. */
export type Compartment = 'bowP' | 'bowS' | 'midP' | 'midS' | 'sternP' | 'sternS';
export const COMPARTMENTS: readonly Compartment[] = ['bowP', 'bowS', 'midP', 'midS', 'sternP', 'sternS'];

/** Schwerpunkt der Schadenskontrolle. */
export type DamageControlFocus = 'balanced' | 'fires' | 'flooding' | 'repair';

export interface FireState {
  /** Längsposition als Anteil der Schiffslänge (+0.5 = Bug) */
  x: number;
  /** Stärke 1 … 3 */
  intensity: number;
  /** Brand in der Nähe einer Munitionskammer */
  nearMagazine: boolean;
  /** Brand im Maschinenraum */
  inEngine: boolean;
}

export interface LeakState {
  compartment: Compartment;
  /** Wassereinbruch in Auftriebspunkten pro Runde */
  rate: number;
}

/** Bleibende Trefferspur am Rumpf (Loch oder Brandfleck), in Schiffskoordinaten. */
export interface HoleMark {
  /** längs (+ = Bug), quer (+ = Steuerbord), Höhe über der Wasserlinie (m) */
  x: number;
  y: number;
  z: number;
  /** Radius in m */
  r: number;
  /** getroffene Fläche */
  face: 'top' | 'side' | 'end';
  /** Durchschlag (Loch) oder nur Brandfleck */
  pen: boolean;
}

export type SinkCause = 'structure' | 'flooding' | 'capsize' | 'magazine' | 'collision';

export interface DamageState {
  fires: FireState[];
  leaks: LeakState[];
  /** Eingedrungenes Wasser je Abteilung (Auftriebspunkte) */
  water: Record<Compartment, number>;
  /** Maschinenschaden 0 (intakt) … 0.8 */
  engine: number;
  /** Blockiertes Ruder (Ruderlage −1 … 1) oder null */
  rudderJam: number | null;
  focus: DamageControlFocus;
  sinkCause: SinkCause | null;
  /** Wer zuletzt getroffen hat (für die Wertung, wenn Brand/Wasser das Schiff versenken) */
  lastHitBy: PlayerId | null;
  /** Sichtbare Trefferspuren (höchstens MAX_HOLES, älteste fallen weg) */
  holes: HoleMark[];
}

/** Einschlagsmarkierung eigener Schüsse (zum Einschießen). */
export interface ImpactMarker {
  owner: PlayerId;
  round: number;
  x: number;
  y: number;
  hit: boolean;
  shooter: string;
}

export interface WeatherState {
  /** Richtung, AUS der der Wind weht (Radiant, 0 = Nord) */
  windFrom: number;
  /** Windgeschwindigkeit m/s */
  windSpeed: number;
  /** Seegang 0 (glatt) … 6 (sehr schwer) */
  seaState: number;
}

export type Phase = 'move' | 'fire' | 'gameOver';

export interface LogEntry {
  round: number;
  player: PlayerId | null;
  text: string;
  /** Eintrag stammt aus der Rundenende-Phase (Brände, Wasser, Schadenskontrolle) */
  roundEnd?: boolean;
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
  weather: WeatherState;
  impacts: ImpactMarker[];
  torpedoes: TorpedoState[];
  /** Ereignisse des letzten Rundenendes */
  lastRoundEvents: RoundEvent[];
  /** Gewinner (Spieler-ID) oder null bei Unentschieden; nur in Phase gameOver gesetzt */
  winner: PlayerId | null;
  /** Fortlaufender Zähler für eindeutige IDs */
  nextId: number;
}

export function emptyDamage(): DamageState {
  return {
    fires: [],
    leaks: [],
    water: { bowP: 0, bowS: 0, midP: 0, midS: 0, sternP: 0, sternS: 0 },
    engine: 0,
    rudderJam: null,
    focus: 'balanced',
    sinkCause: null,
    lastHitBy: null,
    holes: [],
  };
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

/** Windvektor (m/s), Richtung IN die der Wind weht. */
export function windVector(w: WeatherState): { vx: number; vy: number } {
  const to = w.windFrom + Math.PI;
  return { vx: Math.sin(to) * w.windSpeed, vy: Math.cos(to) * w.windSpeed };
}
