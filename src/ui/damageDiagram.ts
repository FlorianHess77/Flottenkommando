/**
 * Schadensbild als SVG: Seitenriss und Draufsicht eines Schiffs, erzeugt aus der
 * Schiffskonfiguration, mit Wasser in den Abteilungen, Bränden, Trefferspuren,
 * zerstörten Lafetten, Maschine, Ruder und einer Anzeige der Schlagseite.
 */
import { SHIP_CLASSES, type GunSpec } from '../core/config/ships';
import { floodFraction, listDegrees, trimDegrees, CAPSIZE_LIST_DEG } from '../core/damage';
import type { HitRecord, RepairRecord, ShipState } from '../core/state';
import { OUTCOME_LABEL, ZONE_LABEL } from '../core/armor';

const W = 520;
const PAD = 12;
const WATER = '#3a8fd6';

const f = (n: number): string => n.toFixed(1);

function svg(viewW: number, viewH: number, body: string, cls: string): SVGSVGElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = `<svg class="${cls}" viewBox="0 0 ${viewW} ${viewH}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  return wrap.firstElementChild as SVGSVGElement;
}

function statusColor(level: number): string {
  // 0 = gut … 1 = schlecht
  return level <= 0.01 ? '#5fd08a' : level < 0.45 ? '#f0b440' : '#ff5a4a';
}

const PEN = new Set(['penetration', 'heHit']);

/** Art eines Treffers für Symbol und Legende. */
export type HitClass = 'pen' | 'through' | 'stopped' | 'torpedo' | 'bomb' | 'depthCharge' | 'collision';

export function hitClass(h: HitRecord): HitClass {
  if (h.kind === 'torpedo' || h.kind === 'airTorpedo') return 'torpedo';
  if (h.kind === 'depthCharge') return 'depthCharge';
  if (h.kind === 'collision') return 'collision';
  if (h.kind === 'bomb') return h.outcome === 'penetration' ? 'pen' : 'bomb';
  if (h.outcome && PEN.has(h.outcome)) return 'pen';
  if (h.outcome === 'overpenetration') return 'through';
  return 'stopped';
}

export const HIT_CLASS_LABEL: Record<HitClass, string> = {
  pen: 'Durchschlag', through: 'Durchschuss', stopped: 'abgewehrt', torpedo: 'Torpedo',
  bomb: 'Bombe', depthCharge: 'Wasserbombe', collision: 'Kollision',
};

/** SVG-Symbol eines Treffers; `latest` = in der letzten Runde (hervorgehoben). */
export function hitSymbol(c: HitClass, x: number, y: number, s: number, latest = false): string {
  const glow = latest ? `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 1.9)}" fill="none" stroke="#ffd34d" stroke-width="1.5" opacity="0.9"/>` : '';
  switch (c) {
    case 'pen':
      return glow + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s)}" fill="#0a0a0a" stroke="#ff5a4a" stroke-width="1.6"/>`;
    case 'through':
      return glow + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 0.85)}" fill="none" stroke="#ff9a6a" stroke-width="1.6"/>`;
    case 'stopped':
      return glow + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 0.75)}" fill="#c9d3dc" stroke="#2b3238" stroke-width="1"/>`;
    case 'torpedo':
      return glow + `<path d="M${f(x)},${f(y - s * 1.6)} L${f(x + s * 0.5)},${f(y - s * 0.5)} L${f(x + s * 1.6)},${f(y)} L${f(x + s * 0.5)},${f(y + s * 0.5)} L${f(x)},${f(y + s * 1.6)} L${f(x - s * 0.5)},${f(y + s * 0.5)} L${f(x - s * 1.6)},${f(y)} L${f(x - s * 0.5)},${f(y - s * 0.5)} Z" fill="#ff5a4a" stroke="#fff" stroke-width="1"/>`;
    case 'bomb':
      return glow + `<path d="M${f(x)},${f(y - s * 1.1)} L${f(x + s * 1.1)},${f(y)} L${f(x)},${f(y + s * 1.1)} L${f(x - s * 1.1)},${f(y)} Z" fill="#f0b440" stroke="#2b2622" stroke-width="1"/>`;
    case 'depthCharge':
      return glow + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 1.2)}" fill="none" stroke="#7fd4ff" stroke-width="2" stroke-dasharray="2 2"/>`;
    case 'collision':
      return glow + `<path d="M${f(x)},${f(y - s * 1.2)} L${f(x + s * 1.1)},${f(y + s * 0.8)} L${f(x - s * 1.1)},${f(y + s * 0.8)} Z" fill="#ffd34d" stroke="#2b2622" stroke-width="1"/>`;
  }
}

/** Seitenriss (Bug rechts). */
export function sideView(ship: ShipState): SVGSVGElement {
  const spec = SHIP_CLASSES[ship.classId];
  const L = spec.length, fb = spec.freeboard, dr = spec.draft;
  const top = fb + spec.superstructureHeight + 5;
  const H = 150;
  const sy = (H - 2 * PAD) / (top + dr);
  const yw = PAD + top * sy;
  const X = (x: number): number => PAD + (x / L + 0.5) * (W - 2 * PAD);
  const Y = (z: number): number => yw - z * sy;
  const d = ship.damage;
  const isSub = spec.id === 'submarine';

  const hull = [
    [-0.5 * L, fb * 0.95], [0.5 * L, fb * 1.15], [0.45 * L, -dr * 0.6], [0.38 * L, -dr],
    [-0.44 * L, -dr], [-0.5 * L, -dr * 0.2],
  ].map(([x, z]) => `${f(X(x!))},${f(Y(z!))}`).join(' ');

  // Wasser je Abschnitt (Bug/Mitte/Heck), Füllhöhe nach Anteil
  const cap = spec.buoyancy / 3;
  const sections: [string, number, number, number][] = [
    ['stern', -0.5, -0.17, (d.water.sternP + d.water.sternS) / cap],
    ['mid', -0.17, 0.17, (d.water.midP + d.water.midS) / cap],
    ['bow', 0.17, 0.5, (d.water.bowP + d.water.bowS) / cap],
  ];
  let water = '';
  for (const [, a, b, frac] of sections) {
    const fr = Math.min(1, frac);
    if (fr <= 0.005) continue;
    const zTop = -dr + (dr + fb) * fr;
    water += `<rect x="${f(X(a * L))}" y="${f(Y(zTop))}" width="${f(X(b * L) - X(a * L))}" height="${f(Y(-dr) - Y(zTop))}" fill="${WATER}" opacity="0.75"/>`;
  }
  const bulkheads = [-0.17, 0.17].map((x) => `<line x1="${f(X(x * L))}" y1="${f(Y(fb))}" x2="${f(X(x * L))}" y2="${f(Y(-dr))}" stroke="#8aa0b4" stroke-width="1" stroke-dasharray="3 3"/>`).join('');

  // Maschine, Munitionskammern, Ruder
  const engCol = statusColor(d.engine / 0.8);
  const engine = `<rect x="${f(X(-0.12 * L))}" y="${f(Y(fb * 0.45))}" width="${f(X(0.12 * L) - X(-0.12 * L))}" height="${f(Y(-dr * 0.85) - Y(fb * 0.45))}" fill="none" stroke="${engCol}" stroke-width="2" rx="3"/>`
    + `<text x="${f(X(0))}" y="${f(Y((fb * 0.45 - dr * 0.85) / 2) + 6)}" font-size="16" text-anchor="middle" fill="${engCol}">⚙</text>`;
  const mags = spec.mounts.filter((m) => m.group === 'main').map((m) => {
    const hot = d.fires.some((fi) => fi.nearMagazine && Math.abs(fi.x - m.x) < 0.1);
    return `<rect x="${f(X(m.x * L) - 7)}" y="${f(Y(-dr * 0.2))}" width="14" height="${f(Y(-dr * 0.85) - Y(-dr * 0.2))}" fill="${hot ? '#ff5a4a' : '#6b5a3a'}" opacity="${hot ? 0.9 : 0.6}" rx="2"/>`;
  }).join('');
  const rudCol = d.rudderJam === null ? '#9fb3c4' : '#ff5a4a';
  const rudder = `<path d="M${f(X(-0.46 * L))},${f(Y(-dr * 0.3))} l-8,0 l0,${f(dr * 0.75 * sy)} l8,0 z" fill="${rudCol}"/>`;

  // Aufbauten und Schornstein
  const supH = spec.superstructureHeight;
  const sup = isSub
    ? `<rect x="${f(X(0.02 * L))}" y="${f(Y(fb + supH))}" width="${f(X(0.12 * L) - X(0.02 * L))}" height="${f(supH * sy)}" fill="#5d6b78" rx="3"/>`
    : `<rect x="${f(X(-0.14 * L))}" y="${f(Y(fb + supH * 0.55))}" width="${f(X(0.16 * L) - X(-0.14 * L))}" height="${f(supH * 0.55 * sy)}" fill="#5d6b78"/>`
      + `<rect x="${f(X(0.06 * L))}" y="${f(Y(fb + supH))}" width="${f(X(0.14 * L) - X(0.06 * L))}" height="${f(supH * 0.45 * sy)}" fill="#6c7a87"/>`
      + `<rect x="${f(X(-0.06 * L))}" y="${f(Y(fb + supH + 4))}" width="${f(X(0.02 * L) - X(-0.06 * L))}" height="${f((supH * 0.45 + 4) * sy)}" fill="#3e4650"/>`;

  // Lafetten (Profil: nur Mittellinie und Steuerbord, damit nichts doppelt erscheint)
  const turrets = spec.mounts.map((m, i) => {
    if (m.group !== 'main' && m.group !== 'secondary') return '';
    if (m.y < -0.01) return '';
    const g = spec.weapons[m.group] as GunSpec;
    const w = Math.max(10, (g.caliber / 381) * 34);
    const h = Math.max(6, (g.caliber / 381) * 13);
    const x = X(m.x * L), y = Y(Math.max(m.z, fb));
    const dead = ship.destroyedMounts.includes(i);
    const jam = !dead && ship.jammedMounts.includes(i);
    const dir = Math.cos((m.facing * Math.PI) / 180) >= 0 ? 1 : -1;
    return `<g><line x1="${f(x)}" y1="${f(y - h * 0.55)}" x2="${f(x + dir * w * 0.95)}" y2="${f(y - h * (dead ? 0.1 : 0.75))}" stroke="${dead ? '#7a3a30' : '#9fb3c4'}" stroke-width="${f(Math.max(2, h * 0.28))}"/>`
      + `<rect x="${f(x - w / 2)}" y="${f(y - h)}" width="${f(w)}" height="${f(h)}" rx="3" fill="${dead ? '#a8342a' : jam ? '#c08a1e' : '#7d8c99'}"/>`
      + (dead || jam ? `<text x="${f(x)}" y="${f(y - h / 2 + 5)}" font-size="14" font-weight="800" text-anchor="middle" fill="#fff">${dead ? '✕' : '!'}</text>` : '') + '</g>';
  }).join('');

  // Alle Treffer: Seitentreffer an ihrer Höhe, Decktreffer auf Deckshöhe
  const lastRound = Math.max(0, ...d.hitLog.map((h) => h.round));
  const holes = d.hitLog.map((h) => {
    const z = h.face === 'top' ? Math.min(h.z, fb + 1) : Math.max(-dr * 0.9, Math.min(fb, h.z));
    const s = Math.max(3, Math.min(6, 2.5 + h.caliber / 120));
    return hitSymbol(hitClass(h), X(Math.max(-L / 2, Math.min(L / 2, h.x))), Y(z), s, h.round === lastRound && lastRound > 0);
  }).join('');
  const fires = d.fires.map((fi) =>
    `<text x="${f(X(fi.x * L))}" y="${f(Y(fb + 1))}" font-size="${12 + fi.intensity * 6}" text-anchor="middle">🔥</text>`).join('');

  const trim = trimDegrees(ship);
  const sink = Math.min(1, floodFraction(ship)) * fb * 0.55 * sy;
  const body = `<defs><clipPath id="hc-${ship.id}"><polygon points="${hull}"/></clipPath></defs>`
    + `<rect x="0" y="${f(yw)}" width="${W}" height="${f(H - yw)}" fill="#163650" opacity="0.6"/>`
    + `<g transform="translate(0 ${f(sink)}) rotate(${f(trim)} ${f(X(0))} ${f(yw)})">`
    + sup + turrets
    + `<polygon points="${hull}" fill="#4a5560" stroke="#b8c7d4" stroke-width="1.5"/>`
    + `<g clip-path="url(#hc-${ship.id})">${water}${mags}${engine}${bulkheads}</g>`
    + rudder + holes + fires + '</g>'
    + `<line x1="0" y1="${f(yw)}" x2="${W}" y2="${f(yw)}" stroke="#7fc4ff" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.8"/>`;
  return svg(W, H, body, 'dmg-side');
}

/** Draufsicht (Bug rechts, Steuerbord unten). */
export function topView(ship: ShipState): SVGSVGElement {
  const spec = SHIP_CLASSES[ship.classId];
  const L = spec.length, B = spec.beam;
  const H = 86, cy = H / 2, half = 30;
  const X = (x: number): number => PAD + (x / L + 0.5) * (W - 2 * PAD);
  const Y = (y: number): number => cy + (y / (B / 2)) * half;
  const d = ship.damage;
  const outline = [
    [0.5 * L, 0], [0.3 * L, B / 2], [-0.38 * L, B / 2], [-0.47 * L, B * 0.36], [-0.5 * L, B * 0.2],
    [-0.5 * L, -B * 0.2], [-0.47 * L, -B * 0.36], [-0.38 * L, -B / 2], [0.3 * L, -B / 2],
  ].map(([x, y]) => `${f(X(x!))},${f(Y(y!))}`).join(' ');
  const cap = spec.buoyancy / 6;
  const cells: [keyof typeof d.water, number, number, number][] = [
    ['sternP', -0.5, -0.17, -1], ['sternS', -0.5, -0.17, 1], ['midP', -0.17, 0.17, -1],
    ['midS', -0.17, 0.17, 1], ['bowP', 0.17, 0.5, -1], ['bowS', 0.17, 0.5, 1],
  ];
  const water = cells.map(([c, a, b, side]) => {
    const fr = Math.min(1, d.water[c] / cap);
    const leak = d.leaks.some((l) => l.compartment === c);
    const y0 = side < 0 ? Y(-B / 2) : cy;
    return (fr > 0.005 ? `<rect x="${f(X(a * L))}" y="${f(y0)}" width="${f(X(b * L) - X(a * L))}" height="${half}" fill="${WATER}" opacity="${f(0.15 + fr * 0.7)}"/>` : '')
      + (leak ? `<text x="${f((X(a * L) + X(b * L)) / 2)}" y="${f(y0 + half / 2 + 6)}" font-size="15" text-anchor="middle">💧</text>` : '');
  }).join('');
  const grid = [-0.17, 0.17].map((x) => `<line x1="${f(X(x * L))}" y1="${f(Y(-B / 2))}" x2="${f(X(x * L))}" y2="${f(Y(B / 2))}" stroke="#8aa0b4" stroke-dasharray="3 3"/>`).join('')
    + `<line x1="${f(X(-0.5 * L))}" y1="${cy}" x2="${f(X(0.5 * L))}" y2="${cy}" stroke="#8aa0b4" stroke-dasharray="3 3" opacity="0.6"/>`;
  const turrets = spec.mounts.map((m, i) => {
    if (m.group !== 'main' && m.group !== 'secondary') return '';
    const g = spec.weapons[m.group] as GunSpec;
    const r = Math.max(4.5, (g.caliber / 381) * 12);
    const x = X(m.x * L), y = Y(m.y * B);
    const dead = ship.destroyedMounts.includes(i);
    const jam = !dead && ship.jammedMounts.includes(i);
    const a = (m.facing * Math.PI) / 180;
    return `<line x1="${f(x)}" y1="${f(y)}" x2="${f(x + Math.cos(a) * r * 2.2)}" y2="${f(y + Math.sin(a) * r * 2.2)}" stroke="${dead ? '#7a3a30' : '#c3d0db'}" stroke-width="${f(Math.max(2, r * 0.35))}"/>`
      + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${dead ? '#a8342a' : jam ? '#c08a1e' : '#7d8c99'}" stroke="#20262c"/>`
      + (dead || jam ? `<text x="${f(x)}" y="${f(y + 4.5)}" font-size="12" font-weight="800" text-anchor="middle" fill="#fff">${dead ? '✕' : '!'}</text>` : '');
  }).join('');
  const lastRound = Math.max(0, ...d.hitLog.map((h) => h.round));
  const holes = d.hitLog.map((h) => {
    const y = h.face === 'side' ? Math.sign(h.y || 1) * B * 0.42 : h.y;
    const s = Math.max(2.6, Math.min(5, 2.2 + h.caliber / 140));
    return hitSymbol(hitClass(h), X(Math.max(-L / 2, Math.min(L / 2, h.x))), Y(Math.max(-B / 2, Math.min(B / 2, y))), s, h.round === lastRound && lastRound > 0);
  }).join('');
  const fires = d.fires.map((fi) => `<text x="${f(X(fi.x * L))}" y="${f(cy + 7)}" font-size="${12 + fi.intensity * 5}" text-anchor="middle">🔥</text>`).join('');
  const body = `<defs><clipPath id="tc-${ship.id}"><polygon points="${outline}"/></clipPath></defs>`
    + `<polygon points="${outline}" fill="#4a5560" stroke="#b8c7d4" stroke-width="1.5"/>`
    + `<g clip-path="url(#tc-${ship.id})">${water}${grid}</g>` + turrets + holes + fires
    + `<text x="${W - 4}" y="12" font-size="11" text-anchor="end" fill="#8aa0b4">Bug ▸</text>`
    + `<text x="${W - 4}" y="${H - 3}" font-size="11" text-anchor="end" fill="#8aa0b4">Stb</text>`;
  return svg(W, H, body, 'dmg-top');
}

/** Querschnitt von achtern mit Schlagseite. */
export function listGauge(ship: ShipState): SVGSVGElement {
  const list = listDegrees(ship);
  const danger = Math.abs(list) / CAPSIZE_LIST_DEG;
  const col = statusColor(Math.min(1, danger * 1.3));
  const body = `<rect x="0" y="52" width="120" height="38" fill="#163650" opacity="0.6"/>`
    + `<g transform="rotate(${f(list)} 60 52)">`
    + `<path d="M28,34 L92,34 L86,66 Q60,80 34,66 Z" fill="#4a5560" stroke="#b8c7d4" stroke-width="1.5"/>`
    + `<rect x="50" y="18" width="20" height="16" fill="#5d6b78"/></g>`
    + `<line x1="0" y1="52" x2="120" y2="52" stroke="#7fc4ff" stroke-width="1.5" stroke-dasharray="5 3"/>`
    + `<text x="60" y="14" font-size="15" font-weight="700" text-anchor="middle" fill="${col}">${Math.abs(list) < 0.5 ? '0°' : `${Math.abs(list).toFixed(0)}° ${list > 0 ? 'Stb' : 'Bb'}`}</text>`;
  return svg(120, 90, body, 'dmg-gauge');
}

export { statusColor };

const KIND_LABEL: Record<HitRecord['kind'], string> = {
  shell: 'Granate', torpedo: 'Torpedo', airTorpedo: 'Lufttorpedo', bomb: 'Bombe', depthCharge: 'Wasserbombe', collision: 'Kollision',
};

/** Beschreibung einer Reparatur für die Trefferliste (Spalten wie bei hitText). */
export function repairText(r: RepairRecord): { what: string; effect: string } {
  const n = r.amount;
  switch (r.kind) {
    case 'fireOut': return { what: 'Brand', effect: n === 1 ? 'gelöscht' : `${n} gelöscht` };
    case 'fireDown': return { what: 'Brand', effect: n === 1 ? 'eingedämmt' : `${n} eingedämmt` };
    case 'leakSealed': return { what: 'Leck', effect: n === 1 ? 'abgedichtet' : `${n} abgedichtet` };
    case 'leakSlowed': return { what: 'Leck', effect: n === 1 ? 'teilweise abgedichtet' : `${n} teilweise abgedichtet` };
    case 'pump': return { what: 'Pumpen', effect: `−${n} % Wasser` };
    case 'counterflood': return { what: 'Gegenfluten', effect: `gegen ${n}° Schlagseite` };
    case 'engine': return { what: 'Maschine', effect: `+${n} % Leistung` };
    case 'fireControl': return { what: 'Feuerleitung', effect: `−${n} % Streuung` };
    case 'rudder': return { what: 'Ruder', effect: 'wieder klar' };
    case 'turret': return { what: n === 1 ? 'Turm' : 'Türme', effect: n === 1 ? 'wieder einsatzbereit' : `${n} wieder einsatzbereit` };
  }
}

/** Beschreibung eines Treffers für die Liste. */
export function hitText(h: HitRecord, length: number): { weapon: string; where: string; effect: string } {
  const weapon = h.kind === 'shell' ? `${h.caliber} mm ${h.ammo ?? ''}`.trim() : KIND_LABEL[h.kind];
  const pos = h.x > length * 0.17 ? 'vorn' : h.x < -length * 0.17 ? 'achtern' : 'mittschiffs';
  const side = h.face === 'top' ? 'Deck' : h.face === 'end' ? (h.x > 0 ? 'von vorn' : 'von achtern') : h.y >= 0 ? 'Stb' : 'Bb';
  const where = h.zone ? `${ZONE_LABEL[h.zone]} (${side})` : `${pos}, ${side}`;
  const effect = h.outcome ? OUTCOME_LABEL[h.outcome].replace('!', '') : h.kind === 'collision' ? 'Rammstoß' : 'Leck';
  return { weapon, where, effect };
}
