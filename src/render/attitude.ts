import { DEG } from '../core/units';

/**
 * Schwimmlage eines beschädigten, noch schwimmenden Schiffs für die Darstellung.
 * Vertrimmung wird über die Eintauchung der Schiffsenden bestimmt (höchstens halber Freibord
 * bei voller Vertrimmung), nicht als roher Winkel: Ein 250-m-Schiff mit 12° Trimm hätte den Bug
 * 25 m unter Wasser. Zusätzlich darf die tiefste Ecke (Absinken + Trimm + Schlagseite) erst kurz
 * vor dem Untergang die Decksoberkante erreichen. Erst wenn das Schiff laut Regeln sinkt, geht
 * es tiefer.
 */
export function floatAttitude(length: number, beam: number, freeboard: number, flood: number, listDeg: number, trimDeg: number): { sink: number; list: number; trim: number } {
  const sink = flood * freeboard * 0.55;
  let trim = -Math.atan(((Math.max(-20, Math.min(20, trimDeg)) / 20) * freeboard * 0.5) / (length / 2));
  let list = -listDeg * DEG;
  const imm = sink + (length / 2) * Math.abs(Math.sin(trim)) + (beam / 2) * Math.abs(Math.sin(list));
  const allowed = freeboard * (0.75 + 0.3 * flood);
  if (imm > allowed && imm - sink > 1e-6) {
    const f = Math.max(0, (allowed - sink) / (imm - sink));
    trim = Math.asin(Math.sin(trim) * f);
    list = Math.asin(Math.sin(list) * f);
  }
  return { sink, list, trim };
}
