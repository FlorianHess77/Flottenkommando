/**
 * Schlachtverlauf für den Video-Rückblick: Während der Partie werden Fahrwege, Salven,
 * Torpedos, Wasserbomben und die Ereignisse des Rundenendes kompakt mitgeschrieben
 * (ganze Meter, Kurs in Hundertstel-Radiant), damit der Spielstand klein bleibt.
 */
import type { PathSample } from './kinematics';
import type { GameState, RoundEvent } from './state';

/** Abstand der gespeicherten Wegpunkte (s). */
export const HISTORY_STEP = 5;

/** Gerundet, ohne −0 (damit Speichern/Laden identische Werte liefert). */
const rnd = (v: number): number => Math.round(v) + 0;

export interface HistoryShot {
  /** Schütze */
  s: string;
  /** Kaliber (mm) */
  c: number;
  x: number;
  y: number;
  /** Einschläge: x, y, Treffer (1) / Fehlschuss (0) */
  i: [number, number, number][];
}

export interface HistoryRound {
  round: number;
  /** je Schiff: [x, y, Kurs×100] alle HISTORY_STEP Sekunden über die Runde */
  paths: Record<string, [number, number, number][]>;
  shots: HistoryShot[];
  /** Torpedostarts: x, y, Kurs×100 */
  torps: [number, number, number][];
  /** Wasserbomben: x, y */
  dc: [number, number][];
  /** Torpedoläufe und Flüge des Rundenendes */
  events: RoundEvent[];
}

function roundEntry(state: GameState): HistoryRound {
  let h = state.history[state.history.length - 1];
  if (!h || h.round !== state.round) {
    h = { round: state.round, paths: {}, shots: [], torps: [], dc: [], events: [] };
    state.history.push(h);
  }
  return h;
}

/** Fahrwege eines Zugs (aus der Bewegungsausführung) übernehmen. */
export function recordPaths(state: GameState, paths: Record<string, PathSample[]>): void {
  const h = roundEntry(state);
  for (const [id, samples] of Object.entries(paths)) {
    const out: [number, number, number][] = [];
    let k = 0;
    for (let t = 0; t <= 60 + 1e-6; t += HISTORY_STEP) {
      while (k < samples.length - 1 && samples[k + 1]!.t <= t) k++;
      const a = samples[k]!, b = samples[Math.min(samples.length - 1, k + 1)]!;
      const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
      let dh = b.heading - a.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      out.push([rnd(a.x + (b.x - a.x) * f), rnd(a.y + (b.y - a.y) * f), rnd((a.heading + dh * f) * 100)]);
    }
    h.paths[id] = out;
  }
}

export function recordShot(state: GameState, shot: HistoryShot): void {
  roundEntry(state).shots.push({ ...shot, x: rnd(shot.x), y: rnd(shot.y), i: shot.i.map(([x, y, h]) => [rnd(x), rnd(y), h]) });
}

export function recordTorpedoLaunch(state: GameState, x: number, y: number, heading: number): void {
  roundEntry(state).torps.push([rnd(x), rnd(y), rnd(heading * 100)]);
}

export function recordDepthCharge(state: GameState, x: number, y: number): void {
  roundEntry(state).dc.push([rnd(x), rnd(y)]);
}

/** Ereignisse des Rundenendes gehören zur Runde, die gerade endet. */
export function recordRoundEvents(state: GameState, events: RoundEvent[]): void {
  const h = roundEntry(state);
  h.events = events.map((e) => e.kind === 'flight'
    ? { ...e, path: e.path.map(([x, y]) => [rnd(x), rnd(y)] as [number, number]) }
    : { ...e, fromX: rnd(e.fromX), fromY: rnd(e.fromY), toX: rnd(e.toX), toY: rnd(e.toY) });
}
