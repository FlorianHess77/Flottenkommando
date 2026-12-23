/**
 * Speichern/Laden des Spielzustands als JSON mit Plausibilitätsprüfung.
 */
import { SHIP_CLASSES } from './config/ships';
import { NATIONS } from './config/nations';
import { COMPARTMENTS, STATE_VERSION, emptyDamage, type GameState } from './state';
import { createSquadrons } from './air';
import { SMOKE_SECONDS } from './setup';

export class SaveFormatError extends Error {}

export function serializeGame(state: GameState): string {
  return JSON.stringify(state);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function num(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Liest einen gespeicherten Zustand ein. Wirft SaveFormatError bei ungültigen Daten. */
export function deserializeGame(json: string): GameState {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new SaveFormatError('Spielstand ist kein gültiges JSON.');
  }
  if (!isObj(data)) throw new SaveFormatError('Spielstand hat ein ungültiges Format.');
  // Ältere Spielstände hochstufen
  if (data.version === 3 && Array.isArray(data.ships)) {
    for (const s of data.ships) if (isObj(s) && !('damage' in s)) s.damage = emptyDamage();
    data.version = 4;
  }
  if (data.version === 4) {
    for (const s of Array.isArray(data.ships) ? data.ships : []) {
      if (!isObj(s)) continue;
      s.depth ??= 0;
      s.torpedoAim ??= null;
      s.dcDepth ??= 30;
    }
    data.torpedoes ??= [];
    data.lastRoundEvents ??= [];
    data.version = 5;
  }
  if (data.version === 5) {
    for (const s of Array.isArray(data.ships) ? data.ships : []) {
      if (!isObj(s)) continue;
      const spec = SHIP_CLASSES[String(s.classId) as keyof typeof SHIP_CLASSES];
      s.smokeLeft ??= spec?.smoke ? SMOKE_SECONDS : 0;
      s.firedRound ??= null;
    }
    if (isObj(data.weather)) {
      data.weather.time ??= 'day';
      data.weather.fog ??= 0;
      data.weather.rain ??= 0;
    }
    data.smoke ??= [];
    data.contacts ??= [];
    if (!Array.isArray(data.squadrons)) {
      // Träger aus älteren Spielständen bekommen ihre Staffeln an Deck
      const st = data as unknown as GameState;
      st.squadrons = [];
      for (const ship of st.ships) if (!ship.sunk && SHIP_CLASSES[ship.classId]?.squadrons) st.squadrons.push(...createSquadrons(st, ship));
    }
    data.version = 6;
  }
  if (data.version === 6) {
    // Rückblick zeichnet erst ab jetzt auf
    data.history ??= [];
    data.version = 7;
  }
  if (data.version === 7) {
    // Trefferprotokoll: vorhandene Trefferspuren übernehmen (Runde unbekannt = 0)
    for (const ship of (Array.isArray(data.ships) ? data.ships : []) as Record<string, unknown>[]) {
      const d = ship.damage as Record<string, unknown> | undefined;
      if (!isObj(d) || Array.isArray(d.hitLog)) continue;
      const holes = Array.isArray(d.holes) ? d.holes as Record<string, unknown>[] : [];
      d.hitLog = holes.map((h) => ({
        round: 0, kind: 'shell', x: h.x, y: h.y, z: h.z, face: h.face, outcome: h.pen ? 'penetration' : 'noPenetration',
        zone: null, caliber: 0, by: null, damage: 0,
      }));
    }
    data.version = 8;
  }
  if (data.version !== STATE_VERSION) throw new SaveFormatError(`Spielstand-Version ${String(data.version)} wird nicht unterstützt.`);
  if (!num(data.round) || !num(data.current) || !isObj(data.rng) || !num((data.rng as Record<string, unknown>).s)) {
    throw new SaveFormatError('Spielstand unvollständig (Runde/Zufallsgenerator).');
  }
  if (!['move', 'fire', 'gameOver'].includes(String(data.phase))) throw new SaveFormatError('Unbekannte Phase.');
  if (!Array.isArray(data.players) || data.players.length < 2) throw new SaveFormatError('Spielerliste fehlt.');
  for (const p of data.players) {
    if (!isObj(p) || !num(p.id) || typeof p.name !== 'string' || !(String(p.nation) in NATIONS)) {
      throw new SaveFormatError('Ungültiger Spielereintrag.');
    }
  }
  if (!Array.isArray(data.ships)) throw new SaveFormatError('Schiffsliste fehlt.');
  if (!isObj(data.weather) || !Array.isArray(data.impacts)) throw new SaveFormatError('Wetter/Einschläge fehlen.');
  if (!Array.isArray(data.torpedoes) || !Array.isArray(data.lastRoundEvents)) throw new SaveFormatError('Torpedoliste fehlt.');
  if (!Array.isArray(data.history)) throw new SaveFormatError('Schlachtverlauf fehlt.');
  if (!Array.isArray(data.smoke) || !Array.isArray(data.contacts) || !Array.isArray(data.squadrons)) throw new SaveFormatError('Rauch/Kontakte/Staffeln fehlen.');
  for (const q of data.squadrons) {
    if (!isObj(q) || typeof q.id !== 'string' || !num(q.x) || !num(q.y) || !num(q.planes) || !['deck', 'outbound', 'patrol', 'returning'].includes(String(q.status))) {
      throw new SaveFormatError('Ungültige Staffel.');
    }
  }
  const w = data.weather as Record<string, unknown>;
  if (!['dawn', 'day', 'dusk', 'night'].includes(String(w.time)) || !num(w.fog) || !num(w.rain)) throw new SaveFormatError('Ungültiges Wetter.');
  for (const t of data.torpedoes) {
    if (!isObj(t) || typeof t.id !== 'string' || !num(t.x) || !num(t.y) || !num(t.heading) || !num(t.speed) || !num(t.run) || !num(t.range)) {
      throw new SaveFormatError('Ungültiger Torpedo.');
    }
  }
  for (const s of data.ships) {
    if (!isObj(s) || typeof s.id !== 'string' || !(String(s.classId) in SHIP_CLASSES) || !isObj(s.motion) || !isObj(s.weapons) || !isObj(s.aim)) {
      throw new SaveFormatError('Ungültiger Schiffseintrag.');
    }
    const m = s.motion;
    if (!num(m.x) || !num(m.y) || !num(m.heading) || !num(m.speed)) throw new SaveFormatError('Ungültige Schiffsposition.');
    if (!num(s.depth)) throw new SaveFormatError('Ungültige Tauchtiefe.');
    const d = s.damage;
    // Trefferspuren kamen nachträglich hinzu: fehlende Liste ergänzen
    if (isObj(d) && !Array.isArray(d.holes)) d.holes = [];
    if (isObj(d) && !Array.isArray(d.hitLog)) d.hitLog = [];
    // Verklemmte Lafetten kamen nachträglich hinzu
    if (!Array.isArray(s.jammedMounts)) s.jammedMounts = [];
    // Reparaturprotokoll kam nachträglich hinzu
    if (isObj(d) && !Array.isArray(d.repairLog)) d.repairLog = [];
    if (!isObj(d) || !Array.isArray(d.fires) || !Array.isArray(d.leaks) || !isObj(d.water) || !num(d.engine)
      || !COMPARTMENTS.every((c) => num((d.water as Record<string, unknown>)[c]))
      || !['balanced', 'fires', 'flooding', 'repair'].includes(String(d.focus))) {
      throw new SaveFormatError('Ungültiger Schadenszustand.');
    }
  }
  if ((data.current as number) < 0 || (data.current as number) >= data.players.length) {
    throw new SaveFormatError('Ungültiger aktueller Spieler.');
  }
  return data as unknown as GameState;
}
