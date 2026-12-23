/**
 * Spielzustand – vollständig serialisierbar (reines JSON), keine Klassen, keine Funktionen.
 * Die Darstellung liest diesen Zustand nur; Änderungen erfolgen ausschließlich über die
 * Funktionen in `turn.ts` (und später weiteren Logikmodulen).
 */
import type { HitZone, ShipClassId, WeaponGroupId } from './config/ships';
import type { HitOutcome } from './armor';
import type { NationId } from './config/nations';
import type { MotionOrders, MotionState } from './kinematics';
import type { RngState } from './rng';
import type { HistoryRound } from './history';

export const STATE_VERSION = 8;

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
  /** Verklemmte Lafetten: fallen aus, bis die Schadenskontrolle sie frei bekommt */
  jammedMounts: number[];
  /** Zustand der Feuerleitung: 1 = intakt; größere Werte = mehr Streuung */
  fireControlPenalty: number;
  damage: DamageState;
  /** Tauchtiefe in m (0 = aufgetaucht; nur U-Boote) */
  depth: number;
  /** Torpedo-Zielwerte (Richtung, Fächerwinkel, Anzahl) */
  torpedoAim: TorpedoAim | null;
  /** Eingestellte Wasserbombentiefe in m */
  dcDepth: number;
  /** Verbleibender Rauchvorrat in Sekunden (nur Schiffe mit Rauchanlage) */
  smokeLeft: number;
  /** Runde, in der das Schiff zuletzt gefeuert hat (Mündungsfeuer verrät es) */
  firedRound: number | null;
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
export interface TorpedoRunEvent { kind: 'torpedoRun'; id: string; owner: PlayerId; fromX: number; fromY: number; toX: number; toY: number; heading: number; hit: string | null }

export type RoundEvent = TorpedoRunEvent | FlightEvent;

/** Flug einer Staffel im Rundenende (für die Wiedergabe). */
export interface FlightEvent {
  kind: 'flight';
  id: string;
  owner: PlayerId;
  type: SquadronType;
  /** Wegpunkte im Abstand von 5 s (x, y) */
  path: [number, number][];
  planesFrom: number;
  planesTo: number;
  /** Angriff: Zeitpunkt als Anteil am Pfad (0 … 1) */
  attack: { at: number; x: number; y: number; shipId: string | null; drops: number; hits: number } | null;
  /** Luftkampf mit Jägern: Zeitpunkt als Anteil */
  dogfight: number | null;
  landed: boolean;
  lost: boolean;
}

export type SquadronType = 'torpedoBomber' | 'diveBomber' | 'fighter';
export type SquadronStatus = 'deck' | 'outbound' | 'patrol' | 'returning';

export interface SquadronState {
  id: string;
  owner: PlayerId;
  /** Trägerschiff */
  carrier: string;
  type: SquadronType;
  planes: number;
  maxPlanes: number;
  status: SquadronStatus;
  x: number;
  y: number;
  heading: number;
  /** Zielpunkt (Angriff) bzw. Patrouillenpunkt (Jäger) */
  targetX: number;
  targetY: number;
  /** Angriffsziel (Schiff), dessen Position verfolgt wird, solange es gesehen wird */
  targetShip: string | null;
  launchedRound: number;
  /** Runden in der Luft (Treibstoff) */
  aloft: number;
  /** Jäger: verbleibende Patrouillenrunden */
  patrolLeft: number;
}

/** Rauchwolke (Rauchschirm eines Zerstörers). */
export interface SmokeCloud {
  id: string;
  owner: PlayerId;
  x: number;
  y: number;
  radius: number;
  /** Alter in Runden */
  age: number;
}

/** Letzte bekannte Position eines gegnerischen Schiffs (Nebel des Krieges). */
export interface Contact {
  player: PlayerId;
  shipId: string;
  x: number;
  y: number;
  heading: number;
  round: number;
}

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
  /** Alle Treffer der Partie (für den Schadensbericht) */
  hitLog: HitRecord[];
  /** Erfolge der Schadenskontrolle (für den Schadensbericht) */
  repairLog: RepairRecord[];
}

export type RepairKind = 'fireOut' | 'fireDown' | 'leakSealed' | 'leakSlowed' | 'pump' | 'counterflood' | 'engine' | 'fireControl' | 'rudder' | 'turret';

/** Eine Maßnahme der Schadenskontrolle am Rundenende. */
export interface RepairRecord {
  round: number;
  kind: RepairKind;
  /** Anzahl (Brände/Lecks) bzw. Prozentpunkte (Pumpen, Maschine, Feuerleitung) bzw. Grad (Gegenfluten) */
  amount: number;
}

export type HitKind = 'shell' | 'torpedo' | 'airTorpedo' | 'bomb' | 'depthCharge' | 'collision';

/** Ein Treffer am Schiff (lokale Koordinaten wie HoleMark). */
export interface HitRecord {
  round: number;
  kind: HitKind;
  x: number;
  y: number;
  z: number;
  face: 'top' | 'side' | 'end';
  /** Ergebnis bei Granaten/Bomben, sonst null */
  outcome: HitOutcome | null;
  zone: HitZone | null;
  /** Kaliber (mm) bei Granaten, sonst 0 */
  caliber: number;
  ammo?: Ammo;
  by: PlayerId | null;
  damage: number;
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

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';

export interface WeatherState {
  /** Tageszeit (bleibt während der Partie gleich: eine Runde ist eine Minute) */
  time: TimeOfDay;
  /** Nebel 0 … 1 */
  fog: number;
  /** Regen 0 … 1 */
  rain: number;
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

export type WeatherPreset = 'random' | 'clear' | 'overcast' | 'rain' | 'fog' | 'storm';

export interface GameOptions {
  /** 0 = kein Rundenlimit */
  roundLimit: number;
  /** Nebel des Krieges: Gegner nur in Sichtweite sichtbar (Standard: an) */
  fogOfWar?: boolean;
  weather?: WeatherPreset;
  time?: TimeOfDay | 'random';
  /** Punktebudget des Flottenbaus (nur zur Anzeige/Prüfung beim Start) */
  budget?: number;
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
  smoke: SmokeCloud[];
  contacts: Contact[];
  squadrons: SquadronState[];
  /** Schlachtverlauf für den Rückblick */
  history: HistoryRound[];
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
    hitLog: [],
    repairLog: [],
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
  // Schlachtverlauf und Trefferprotokolle wachsen nur durch Anhängen: abgeschlossene Runden
  // und einzelne Treffereinträge werden nie verändert und können geteilt werden. Das spart
  // im späten Spiel den Großteil der Kopierzeit (jede Zieländerung erzeugt einen neuen Stand).
  const history = state.history;
  const logs = state.ships.map((s) => s.damage.hitLog);
  const repairs = state.ships.map((s) => s.damage.repairLog);
  const shell = { ...state, history: [] as HistoryRound[], ships: state.ships.map((s) => ({ ...s, damage: { ...s.damage, hitLog: [] as HitRecord[], repairLog: [] as RepairRecord[] } })) };
  const next = structuredClone(shell);
  next.history = history.map((h) => (h.round < state.round ? h : structuredClone(h)));
  next.ships.forEach((s, i) => { s.damage.hitLog = logs[i]!.slice(); s.damage.repairLog = repairs[i]!.slice(); });
  return next;
}

/** Windvektor (m/s), Richtung IN die der Wind weht. */
export function windVector(w: WeatherState): { vx: number; vy: number } {
  const to = w.windFrom + Math.PI;
  return { vx: Math.sin(to) * w.windSpeed, vy: Math.cos(to) * w.windSpeed };
}
