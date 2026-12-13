/**
 * Zugablauf: Bewegungsplanung → Bewegung ausführen → Feuer → Zug beenden → nächster Spieler.
 * Nachdem alle Spieler gezogen haben, wird die Rundenende-Phase aufgelöst.
 *
 * Alle Funktionen sind rein: Sie bekommen einen Zustand und liefern einen NEUEN Zustand
 * (der Eingabezustand bleibt unverändert) sowie ggf. Ergebnisdaten für die Animation.
 */
import { SHIP_CLASSES } from './config/ships';
import { capsulesCollide, collisionDamage, shipCapsule } from './collision';
import { stepMotion, type MotionOrders, type MotionState, type PathSample } from './kinematics';
import {
  addLog, cloneState, currentPlayer, shipsOf, type GameState, type PlayerId,
} from './state';
import { ROUND_SECONDS, SIM_DT } from './units';
import { RuleError } from './errors';
import { advanceAircraft } from './air';
import { SMOKE_RADIUS, advanceSmoke, updateContacts } from './visibility';
import { evolveWeather } from './weather';
import { recordPaths, recordRoundEvents } from './history';
import { advanceTorpedoes, checkTorpedoContacts, stepDepth, type TorpedoHitEvent } from './underwater';
import { applyCollisionLeak, applyStructureDamage, logHit, motionLimits, resolveDamage, sinkShip } from './damage';

export { RuleError };
export { applyStructureDamage, sinkShip };

/** Abstand der aufgezeichneten Pfadpunkte für die Animation (s). */
const SAMPLE_INTERVAL = 0.5;

export interface CollisionEvent {
  t: number;
  a: string;
  b: string;
  x: number;
  y: number;
  damageA: number;
  damageB: number;
}

export interface MoveResult {
  state: GameState;
  /** Pfad je bewegtem Schiff (für die Animation) */
  paths: Record<string, PathSample[]>;
  collisions: CollisionEvent[];
  edgeStops: string[];
  /** Schiffe, die während der Fahrt in einen Torpedo gelaufen sind */
  torpedoHits: (TorpedoHitEvent & { t: number })[];
}

export function setOrders(state: GameState, shipId: string, orders: MotionOrders): GameState {
  if (state.phase !== 'move') throw new RuleError('Bewegungsbefehle nur in der Bewegungsphase.');
  const next = cloneState(state);
  const ship = next.ships.find((s) => s.id === shipId);
  if (!ship || ship.sunk) throw new RuleError('Schiff nicht gefunden.');
  if (ship.owner !== currentPlayer(next).id) throw new RuleError('Nicht dein Schiff.');
  ship.orders = structuredClone(orders);
  return next;
}

/**
 * Führt die Bewegung aller Schiffe des aktuellen Spielers für eine Runde (60 s) aus.
 * Die Schiffe fahren gleichzeitig; Schiffe anderer Spieler stehen in diesem Zug still
 * (sie haben in ihrem eigenen Zug bewegt).
 */
export function executeMovement(state: GameState): MoveResult {
  if (state.phase !== 'move') throw new RuleError('Bewegung wurde bereits ausgeführt.');
  const next = cloneState(state);
  const player = currentPlayer(next);
  const movers = shipsOf(next, player.id);
  const others = next.ships.filter((s) => !s.sunk && s.owner !== player.id);
  const paths: Record<string, PathSample[]> = {};
  const collisions: CollisionEvent[] = [];
  const edgeStops = new Set<string>();
  const hitPairs = new Set<string>();
  const torpedoHits: (TorpedoHitEvent & { t: number })[] = [];
  for (const s of movers) paths[s.id] = [{ ...s.motion, t: 0 }];
  // Schäden (Maschine, Ruder, Wasser) begrenzen die Fahrt für die ganze Runde
  const limits = new Map(movers.map((s) => [s.id, motionLimits(s)]));

  const steps = Math.round(ROUND_SECONDS / SIM_DT);
  const every = Math.round(SAMPLE_INTERVAL / SIM_DT);
  for (let i = 1; i <= steps; i++) {
    const t = i * SIM_DT;
    const proposed = new Map<string, MotionState>();
    for (const s of movers) {
      if (s.sunk) continue;
      const r = stepMotion(s.motion, s.orders, SHIP_CLASSES[s.classId], SIM_DT, limits.get(s.id));
      if (r.hitEdge && !edgeStops.has(s.id)) {
        edgeStops.add(s.id);
        addLog(next, `${s.name} hat den Kartenrand erreicht und stoppt.`, player.id);
      }
      proposed.set(s.id, r.state);
    }
    // Kollisionen prüfen (bewegte gegen alle anderen, bewegte untereinander)
    const blocked = new Set<string>();
    const all = [...movers.filter((s) => !s.sunk), ...others.filter((s) => !s.sunk)];
    for (let a = 0; a < all.length; a++) {
      const sa = all[a]!;
      const ma = proposed.get(sa.id) ?? sa.motion;
      for (let b = a + 1; b < all.length; b++) {
        const sb = all[b]!;
        if (!proposed.has(sa.id) && !proposed.has(sb.id)) continue;
        // Getauchte U-Boote laufen unter Schiffen durch
        if (sa.depth >= 8 || sb.depth >= 8) continue;
        const mb = proposed.get(sb.id) ?? sb.motion;
        if (!capsulesCollide(shipCapsule(sa, ma), shipCapsule(sb, mb))) continue;
        if (proposed.has(sa.id)) blocked.add(sa.id);
        if (proposed.has(sb.id)) blocked.add(sb.id);
        const key = sa.id < sb.id ? `${sa.id}|${sb.id}` : `${sb.id}|${sa.id}`;
        if (hitPairs.has(key)) continue;
        hitPairs.add(key);
        const rvx = Math.sin(ma.heading) * sa.motion.speed - Math.sin(mb.heading) * sb.motion.speed;
        const rvy = Math.cos(ma.heading) * sa.motion.speed - Math.cos(mb.heading) * sb.motion.speed;
        const rel = Math.hypot(rvx, rvy);
        const dA = collisionDamage(sa, sb, rel);
        const dB = collisionDamage(sb, sa, rel);
        applyCollisionLeak(sa, mb.x, mb.y, dA);
        applyCollisionLeak(sb, ma.x, ma.y, dB);
        applyStructureDamage(next, sa, dA, null, 'collision');
        applyStructureDamage(next, sb, dB, null, 'collision');
        for (const [s1, m1, m2, dmg] of [[sa, ma, mb, dA], [sb, mb, ma, dB]] as const) {
          const sp1 = SHIP_CLASSES[s1.classId];
          const dx = m2.x - m1.x, dy = m2.y - m1.y;
          const sn = Math.sin(m1.heading), cs = Math.cos(m1.heading);
          const u = Math.max(-sp1.length / 2, Math.min(sp1.length / 2, dx * sn + dy * cs));
          const v = dx * cs - dy * sn;
          logHit(next, s1, { kind: 'collision', x: u, y: Math.sign(v || 1) * sp1.beam / 2, z: 1, face: 'side', outcome: null, zone: null, caliber: 0, by: null, damage: dmg });
        }
        collisions.push({ t, a: sa.id, b: sb.id, x: (ma.x + mb.x) / 2, y: (ma.y + mb.y) / 2, damageA: dA, damageB: dB });
        addLog(next, `Kollision: ${sa.name} und ${sb.name}!`, player.id);
      }
    }
    for (const s of movers) {
      if (s.sunk) continue;
      const m = proposed.get(s.id);
      if (!m) continue;
      // Blockierte Schiffe bleiben stehen und verlieren ihre Fahrt
      s.motion = blocked.has(s.id) ? { ...s.motion, speed: 0 } : m;
      s.depth = stepDepth(s, SIM_DT);
      // Rauchschirm: alle 6 s eine Wolke am Heck, solange Vorrat reicht
      if (s.orders.smoke && s.smokeLeft > 0) {
        s.smokeLeft = Math.max(0, s.smokeLeft - SIM_DT);
        if (i % Math.round(6 / SIM_DT) === 0) {
          const L = SHIP_CLASSES[s.classId].length / 2;
          next.smoke.push({ id: `k${next.nextId++}`, owner: s.owner, x: s.motion.x - Math.sin(s.motion.heading) * L, y: s.motion.y - Math.cos(s.motion.heading) * L, radius: SMOKE_RADIUS, age: 0 });
        }
        if (s.smokeLeft <= 0) {
          s.orders = { ...s.orders, smoke: false };
          addLog(next, `${s.name}: Rauchvorrat erschöpft.`, player.id);
        }
      }
      if (i % every === 0 || i === steps || blocked.has(s.id)) paths[s.id]!.push({ ...s.motion, t });
    }
    if (next.torpedoes.length > 0) {
      for (const h of checkTorpedoContacts(next, movers)) torpedoHits.push({ ...h, t });
    }
  }

  // Staffeln an Deck fahren mit ihrem Träger
  for (const q of next.squadrons) {
    if (q.status !== 'deck') continue;
    const c = next.ships.find((s) => s.id === q.carrier);
    if (c) { q.x = c.motion.x; q.y = c.motion.y; q.heading = c.motion.heading; }
  }
  updateContacts(next);
  recordPaths(next, paths);
  next.phase = 'fire';
  updateEliminations(next);
  if (checkGameOver(next)) next.phase = 'gameOver';
  return { state: next, paths, collisions, edgeStops: [...edgeStops], torpedoHits };
}

/** Markiert Spieler ohne schwimmende Schiffe als ausgeschieden. */
export function updateEliminations(state: GameState): void {
  for (const p of state.players) {
    if (!p.eliminated && shipsOf(state, p.id).length === 0) {
      p.eliminated = true;
      addLog(state, `${p.name} hat keine Schiffe mehr und scheidet aus.`, p.id);
    }
  }
}

/** Prüft Siegbedingungen und setzt ggf. den Gewinner. */
export function checkGameOver(state: GameState): boolean {
  const alive = state.players.filter((p) => !p.eliminated);
  if (alive.length <= 1) {
    state.winner = alive[0]?.id ?? null;
    state.phase = 'gameOver';
    return true;
  }
  if (state.options.roundLimit > 0 && state.round > state.options.roundLimit) {
    // Punktewertung: versenkte Tonnage, bei Gleichstand verbleibende Tonnage
    const score = (id: PlayerId): [number, number] => {
      const p = state.players.find((pl) => pl.id === id)!;
      const remaining = shipsOf(state, id).reduce((s, sh) => s + SHIP_CLASSES[sh.classId].displacement, 0);
      return [p.sunkTonnage, remaining];
    };
    const ranked = [...alive].sort((a, b) => {
      const [sa, ra] = score(a.id), [sb, rb] = score(b.id);
      return sb - sa || rb - ra;
    });
    const [first, second] = ranked;
    const tie = first && second && score(first.id)[0] === score(second.id)[0] && score(first.id)[1] === score(second.id)[1];
    state.winner = tie ? null : (first?.id ?? null);
    state.phase = 'gameOver';
    return true;
  }
  return false;
}

/**
 * Beendet den Zug des aktuellen Spielers. Gibt den neuen Zustand zurück; `roundEnded`
 * ist true, wenn danach die Rundenende-Phase aufgelöst wurde.
 */
export function endTurn(state: GameState): { state: GameState; roundEnded: boolean } {
  if (state.phase === 'gameOver') throw new RuleError('Die Partie ist beendet.');
  if (state.phase === 'move') throw new RuleError('Erst die Bewegung ausführen.');
  const next = cloneState(state);
  updateEliminations(next);
  if (checkGameOver(next)) return { state: next, roundEnded: false };
  let idx = next.current;
  let roundEnded = false;
  for (let k = 0; k < next.players.length; k++) {
    idx++;
    if (idx >= next.players.length) {
      idx = 0;
      if (!roundEnded) {
        roundEnded = true;
        resolveRoundEnd(next);
        updateEliminations(next);
        if (checkGameOver(next)) return { state: next, roundEnded };
      }
    }
    if (!next.players[idx]!.eliminated) break;
  }
  next.current = idx;
  next.phase = 'move';
  // Zugbeginn: Geschütze nachgeladen, alte Einschlagsmarkierungen entfernen
  const pid = next.players[idx]!.id;
  for (const s of next.ships) {
    if (s.owner !== pid) continue;
    for (const w of Object.values(s.weapons)) if (w) w.salvosFired = 0;
  }
  next.impacts = next.impacts.filter((m) => m.round >= next.round - 1);
  updateContacts(next);
  return { state: next, roundEnded };
}

/**
 * Rundenende-Phase: Alles, was unabhängig von einzelnen Spielern über die Zeit wirkt
 * (Brände, Wassereinbruch, Schadenskontrolle; ab Meilenstein 5/7 Torpedos und Flugzeuge).
 */
export function resolveRoundEnd(state: GameState): void {
  const logStart = state.log.length;
  // Staffeln fliegen und greifen an, Torpedos laufen weiter (je 60 s),
  // danach wirken Brände und Wassereinbruch; Rauch treibt ab, das Wetter ändert sich.
  const flights = advanceAircraft(state);
  const runs = advanceTorpedoes(state);
  state.lastRoundEvents = [...flights, ...runs];
  recordRoundEvents(state, state.lastRoundEvents);
  resolveDamage(state);
  advanceSmoke(state);
  evolveWeather(state);
  // Einträge dieser Phase kennzeichnen (für den Schadensbericht beim Zugbeginn).
  // Das Log ist auf 200 Einträge begrenzt; markiert werden nur die neuen am Ende.
  const added = Math.max(0, state.log.length - logStart);
  for (let i = state.log.length - added; i < state.log.length; i++) state.log[i]!.roundEnd = true;
  state.round += 1;
}
