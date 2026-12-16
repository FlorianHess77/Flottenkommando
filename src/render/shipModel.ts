import * as THREE from 'three';
import type { GunSpec, MountSpec, ShipClassSpec } from '../core/config/ships';
import type { NationSpec } from '../core/config/nations';
import { GeoBuilder, shadeHex as shade } from './geo';
import { shipMaterialFor } from './shipMaterial';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Schiffsmodelle, vollständig im Code erzeugt (keine Modelldateien).
 * Lokales Modell-Koordinatensystem: Bug zeigt nach -Z, Steuerbord ist +X, oben ist +Y,
 * Wasserlinie bei Y = 0.
 *
 * Detailstufe: ausgestellter Bug mit Steven-Neigung, Back (erhöhtes Vorschiff), Sprung,
 * Wasserpass, Bullaugen, Reling, gestufte Aufbauten mit Fensterbändern und Brückennocken,
 * Dreibeinmasten mit Rahen, Krähennest und Radar, geneigte Schornsteine mit Kappe,
 * Feuerleitstände mit Entfernungsmessern, Flak, Beiboote, Kräne, Katapulte mit
 * Bordflugzeug, beim Träger Hangar, Flugdeckmarkierungen, Insel und abgestellte Flugzeuge.
 * Alles (bis auf die drehbaren Türme) liegt in einer Geometrie → ein Draw Call je Rumpf.
 */

export interface TurretRig {
  mountIndex: number;
  mount: MountSpec;
  /** Dreht um Y (Seitenrichtung). */
  yaw: THREE.Group;
  /** Dreht um X (Rohrerhöhung). */
  pitch: THREE.Group;
  /** Mündungsposition im Turm-Koordinatensystem. */
  muzzle: THREE.Vector3;
}

export interface ShipModel {
  /** Wird auf Position/Kurs gesetzt. */
  root: THREE.Group;
  /** Wird für Rollen/Stampfen/Schlagseite/Sinken bewegt. */
  body: THREE.Group;
  turrets: TurretRig[];
  /** Schornsteinöffnungen für Rauch (lokale Koordinaten). */
  funnelTops: THREE.Vector3[];
  /** Ring in Spielerfarbe zur Markierung. */
  marker: THREE.Mesh;
  dispose(): void;
}

const BOTTOM = 0x6b2a22;
const BOOT = 0x22262b;
const BLACK = 0x15191d;
const DARK = 0x3a3f45;
const METAL = 0x50565c;
const WINDOW = 0x101820;
const CANVAS = 0xb9b29c;
const BOAT = 0xd9d6cc;
const RAIL = 0xc4c9cc;
const PLANE = 0x56626c;
const RAFT = 0xc9a55a;


const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Rumpfbreite an der Wasserlinie (Anteil der halben Breite), t = 0 Heck … 1 Bug. */
function hullWidth(t: number): number {
  if (t < 0.08) return 0.62 + (t / 0.08) * 0.33;
  if (t < 0.55) return Math.min(1, 0.95 + (t - 0.08) * 0.2);
  const u = (t - 0.55) / 0.45;
  return Math.max(0, Math.pow(1 - u * u, 0.75));
}

/** Klassenabhängige Rumpfform. */
interface HullStyle {
  /** Beginn der Back (erhöhtes Vorschiff) als t (0 Heck … 1 Bug), null = Glattdeck */
  fcStart: number | null;
  fcStep: number;
  /** Sprung am Bug (Anteil der Deckshöhe) */
  sheer: number;
  /** Ausfall des Bugs (seitlich) */
  flare: number;
}

const HULL_STYLE: Record<ShipClassSpec['id'], HullStyle> = {
  destroyer: { fcStart: 0.6, fcStep: 1.7, sheer: 0.28, flare: 0.4 },
  lightCruiser: { fcStart: 0.45, fcStep: 2.2, sheer: 0.22, flare: 0.35 },
  heavyCruiser: { fcStart: 0.37, fcStep: 2.2, sheer: 0.22, flare: 0.35 },
  battleship: { fcStart: null, fcStep: 0, sheer: 0.3, flare: 0.3 },
  submarine: { fcStart: null, fcStep: 0, sheer: 0, flare: 0 },
  carrier: { fcStart: null, fcStep: 0, sheer: 0.12, flare: 0.25 },
};

interface Ctx {
  g: GeoBuilder;
  spec: ShipClassSpec;
  nation: NationSpec;
  color: number;
  L: number;
  B: number;
  sup: number;
  deckH: number;
  style: HullStyle;
  funnelTops: THREE.Vector3[];
  /** Teile, die auf das Darunterliegende „gestellt“ werden (Sockel bis zur Fläche darunter). */
  ground: GroundReq[];
  /** Grundrisse der Aufbauten (für die Platzierung von Decksausrüstung) */
  boxes: { x: number; z: number; hw: number; hl: number }[];
}

interface GroundReq {
  x: number;
  /** Unterkante des Teils */
  y: number;
  z: number;
  /** Radius des Sockels */
  r: number;
  color: number;
  /** Eigene Dreiecke [von, bis) – werden beim Abtasten ignoriert */
  own?: [number, number];
}

/** z im Modell für einen Längsanteil (+0.5 = Bug). */
const Z = (c: Ctx, fx: number): number => -fx * c.L;

/** Deckshöhe an einer Längsposition (Anteil, + = Bug). */
function deckTop(c: Ctx, fx: number): number {
  const t = fx + 0.5;
  const st = c.style;
  let top = c.deckH + c.deckH * st.sheer * Math.max(0, (t - 0.7) / 0.3) ** 2 + 0.5 * Math.max(0, (0.08 - t) / 0.08);
  if (st.fcStart !== null && t >= st.fcStart) top += st.fcStep;
  return top;
}

/** Halbe Breite des Decks an einer Längsposition. */
function deckHalfWidth(c: Ctx, fx: number): number {
  const t = fx + 0.5;
  return (hullWidth(t) * c.B) / 2 * (1 + c.style.flare * smooth(0.7, 1, t));
}

// ---------------------------------------------------------------------------
// Rumpf

function buildHull(c: Ctx): void {
  const { g, L, B, spec } = c;
  const D = spec.draft;
  const N = 40;
  const ts: number[] = [];
  for (let i = 0; i <= N; i++) ts.push(i / N);
  if (c.style.fcStart !== null) {
    ts.push(c.style.fcStart - 0.0005, c.style.fcStart);
    ts.sort((a, b) => a - b);
  }
  const hullCol = c.nation.hull;
  const deckCol = c.nation.deck;
  interface St { t: number; z: number; zd: number; zk: number; wd: number; ww: number; top: number; bot: number; kw: number }
  const st: St[] = ts.map((t) => {
    const fx = t - 0.5;
    const ww = (hullWidth(t) * B) / 2;
    const u = smooth(0.85, 1, t);
    return {
      t,
      z: -fx * L,
      zd: -fx * L - L * 0.03 * u * u - (t < 0.03 ? L * 0.006 * (1 - t / 0.03) : 0),
      zk: -fx * L + L * 0.025 * Math.pow(u, 1.5),
      wd: deckHalfWidth(c, fx),
      ww,
      top: deckTop(c, fx),
      bot: -D * (t > 0.9 ? 1 - smooth(0.9, 1, t) * 0.7 : t < 0.06 ? 0.75 + (t / 0.06) * 0.25 : 1),
      kw: ww * 0.42,
    };
  });
  const BT = 0.9; // Oberkante Wasserpass
  const beltTop = spec.id === 'battleship' || spec.id === 'heavyCruiser' || spec.id === 'lightCruiser' ? Math.min(c.deckH * 0.5, 4.2) : 0;
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!, b = st[i + 1]!;
    const step = Math.abs(a.z - b.z) < 0.1;
    for (const s of [-1, 1]) {
      const wAt = (p: St, y: number): number => p.ww + (p.wd - p.ww) * Math.max(0, y / p.top);
      const zAt = (p: St, y: number): number => p.z + (p.zd - p.z) * Math.max(0, y / p.top);
      // Bordwand oberhalb des Wasserpasses (oben heller, unten dunkler)
      g.surface = 2;
      g.quadF(
        { x: s * a.wd, y: a.top, z: a.zd }, { x: s * b.wd, y: b.top, z: b.zd },
        { x: s * wAt(b, BT), y: BT, z: zAt(b, BT) }, { x: s * wAt(a, BT), y: BT, z: zAt(a, BT) },
        hullCol, 1.08, 1.08, 0.82, 0.82,
      );
      g.surface = 0;
      // Wasserpass (schwarz) bis knapp unter die Wasserlinie
      g.quad(
        { x: s * wAt(a, BT), y: BT, z: zAt(a, BT) }, { x: s * wAt(b, BT), y: BT, z: zAt(b, BT) },
        { x: s * b.ww, y: -0.6, z: b.z }, { x: s * a.ww, y: -0.6, z: a.z }, BOOT,
      );
      // Panzergürtel mittschiffs (leicht vorstehend, mit Oberkante)
      if (beltTop > 0 && a.t >= 0.22 && b.t <= 0.8) {
        const o = 0.28;
        g.surface = 2;
        g.quadF(
          { x: s * (wAt(a, beltTop) + o), y: beltTop, z: zAt(a, beltTop) }, { x: s * (wAt(b, beltTop) + o), y: beltTop, z: zAt(b, beltTop) },
          { x: s * (wAt(b, BT) + o), y: BT - 0.4, z: zAt(b, BT) }, { x: s * (wAt(a, BT) + o), y: BT - 0.4, z: zAt(a, BT) },
          hullCol, 0.84, 0.84, 0.72, 0.72,
        );
        g.quad(
          { x: s * wAt(a, beltTop), y: beltTop, z: zAt(a, beltTop) }, { x: s * wAt(b, beltTop), y: beltTop, z: zAt(b, beltTop) },
          { x: s * (wAt(b, beltTop) + o), y: beltTop, z: zAt(b, beltTop) }, { x: s * (wAt(a, beltTop) + o), y: beltTop, z: zAt(a, beltTop) }, shade(hullCol, 1.15),
        );
        g.surface = 0;
      }
      // Unterwasserschiff: Kimm und Kiel
      const ya = a.bot * 0.62, yb = b.bot * 0.62;
      g.quad({ x: s * a.ww, y: -0.6, z: a.z }, { x: s * b.ww, y: -0.6, z: b.z }, { x: s * b.ww * 0.93, y: yb, z: b.z }, { x: s * a.ww * 0.93, y: ya, z: a.z }, BOTTOM);
      g.quad({ x: s * a.ww * 0.93, y: ya, z: a.z }, { x: s * b.ww * 0.93, y: yb, z: b.z }, { x: s * b.kw, y: b.bot, z: b.zk }, { x: s * a.kw, y: a.bot, z: a.zk }, shade(BOTTOM, 0.8));
      if (!step) {
        // Wasserlauf (dunkle Kante) und Reling
        const inner = Math.max(0, Math.min(a.wd, b.wd) - 0.45);
        g.quad({ x: s * a.wd, y: a.top + 0.03, z: a.zd }, { x: s * b.wd, y: b.top + 0.03, z: b.zd }, { x: s * Math.min(inner, b.wd), y: b.top + 0.03, z: b.zd }, { x: s * Math.min(inner, a.wd), y: a.top + 0.03, z: a.zd }, shade(deckCol, 0.72));
        if (spec.id !== 'carrier' && a.t > 0.02 && b.t < 0.97 && a.wd > 0.8) {
          const r = 0.15;
          g.quad({ x: s * (a.wd - r), y: a.top + 1.05, z: a.zd }, { x: s * (b.wd - r), y: b.top + 1.05, z: b.zd }, { x: s * (b.wd - r), y: b.top + 0.9, z: b.zd }, { x: s * (a.wd - r), y: a.top + 0.9, z: a.zd }, RAIL);
        }
      }
    }
    // Deck (am Absatz der Back: senkrechte Stufe in Rumpffarbe)
    g.surface = step ? 3 : 1;
    g.quadF({ x: -a.wd, y: a.top, z: a.zd }, { x: a.wd, y: a.top, z: a.zd }, { x: b.wd, y: b.top, z: b.zd }, { x: -b.wd, y: b.top, z: b.zd },
      step ? c.sup : deckCol, step ? 0.8 : 1, step ? 0.8 : 1, 1, 1);
    g.surface = 0;
    // Boden
    g.quad({ x: -a.kw, y: a.bot, z: a.zk }, { x: a.kw, y: a.bot, z: a.zk }, { x: b.kw, y: b.bot, z: b.zk }, { x: -b.kw, y: b.bot, z: b.zk }, BOTTOM);
  }
  // Heckspiegel
  const s0 = st[0]!;
  g.withSurface(2, () => g.quadF({ x: -s0.wd, y: s0.top, z: s0.zd }, { x: s0.wd, y: s0.top, z: s0.zd }, { x: s0.ww, y: 0, z: s0.z }, { x: -s0.ww, y: 0, z: s0.z }, hullCol, 1, 1, 0.8, 0.8));
  g.quad({ x: -s0.ww, y: 0, z: s0.z }, { x: s0.ww, y: 0, z: s0.z }, { x: s0.kw, y: s0.bot, z: s0.zk }, { x: -s0.kw, y: s0.bot, z: s0.zk }, BOTTOM);

  // Bullaugen in einer Reihe unter dem Deck
  const spacing = Math.max(3.5, L / 42);
  for (let z = -L * 0.42; z < L * 0.38; z += spacing) {
    const fx = -z / L;
    const top = deckTop(c, fx) - (c.style.fcStart !== null && fx + 0.5 >= c.style.fcStart ? c.style.fcStep : 0);
    const y = top - Math.min(1.6, top * 0.3);
    if (y < 1.8) continue;
    const t = fx + 0.5;
    const w = (hullWidth(t) * B) / 2;
    const wd = deckHalfWidth(c, fx);
    const x = w + (wd - w) * (y / deckTop(c, fx)) + 0.04;
    for (const s of [-1, 1]) g.quad({ x: s * x, y: y + 0.25, z: z - 0.25 }, { x: s * x, y: y + 0.25, z: z + 0.25 }, { x: s * x, y: y - 0.25, z: z + 0.25 }, { x: s * x, y: y - 0.25, z: z - 0.25 }, WINDOW);
  }
  // Ankerklüsen und Anker
  const fxA = 0.43;
  const yA = deckTop(c, fxA) - 1.4;
  const xA = deckHalfWidth(c, fxA) * 0.93 + 0.05;
  for (const s of [-1, 1]) g.box(s * xA, yA, Z(c, fxA), 0.3, 1.6, 1.4, BLACK, 0);
  // Gösch- und Flaggenstock, Flagge in Spielerfarbe
  const bowZ = st[st.length - 1]!.zd;
  const bowTop = st[st.length - 1]!.top;
  g.rod({ x: 0, y: bowTop, z: bowZ + 1.5 }, { x: 0, y: bowTop + 4, z: bowZ + 1.3 }, 0.08, 0.06, 4, DARK);
  g.rod({ x: 0, y: s0.top, z: s0.zd - 1 }, { x: 0, y: s0.top + 6, z: s0.zd - 0.6 }, 0.1, 0.07, 4, DARK);
  const fl = Math.max(2, B * 0.18);
  g.quad({ x: 0, y: s0.top + 6, z: s0.zd - 0.6 }, { x: 0, y: s0.top + 6, z: s0.zd - 0.6 + fl * 1.5 }, { x: 0, y: s0.top + 6 - fl, z: s0.zd - 0.5 + fl * 1.5 }, { x: 0, y: s0.top + 6 - fl, z: s0.zd - 0.5 }, c.color);
  // Ankerspill auf der Back
  const fxW = 0.4;
  for (const s of [-1, 1]) {
    g.cylinder(s * B * 0.08, deckTop(c, fxW) + 0.4, Z(c, fxW), 0.6, 0.5, 0.8, 8, DARK);
    // Ankerkette vom Spill zur Klüse
    g.rod({ x: s * B * 0.08, y: deckTop(c, fxW) + 0.12, z: Z(c, fxW) }, { x: s * (xA - 0.6), y: deckTop(c, fxA) + 0.1, z: Z(c, fxA) }, 0.14, 0.14, 4, BLACK, false);
  }
}

/** Decksausrüstung: Poller, Lüfter und Luken – nur auf freien Flächen (Planken macht der Shader). */
function deckFittings(c: Ctx): void {
  const { g, L, spec } = c;
  const free = (x: number, z: number, r: number): boolean =>
    !c.ground.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + r + 0.4) &&
    !c.boxes.some((b) => Math.abs(x - b.x) < b.hw + r + 0.2 && Math.abs(z - b.z) < b.hl + r + 0.2);
  const s0 = Math.max(0.25, spec.beam / 60);
  for (const fx of [0.4, 0.3, 0.12, -0.12, -0.3, -0.42]) {
    const y = deckTop(c, fx);
    const xw = deckHalfWidth(c, fx);
    for (const s of [-1, 1]) {
      // Pollerpaar an der Bordkante
      const xp = s * (xw - 0.9 - s0 * 2);
      if (xw > 2 && free(xp, Z(c, fx), 1.2)) {
        for (const d of [-0.7, 0.7]) g.cylinder(xp, y + 0.35, Z(c, fx) + d, s0, s0, 0.7, 6, DARK, 1, 0, BLACK);
      }
      // Pilzlüfter weiter innen
      const xv = s * xw * 0.5, zv = Z(c, fx) + L * 0.02;
      if (free(xv, zv, 1)) {
        g.cylinder(xv, y + 0.6, zv, 0.32 + s0 * 0.6, 0.3 + s0 * 0.6, 1.2, 8, shade(c.sup, 0.9));
        g.cylinder(xv, y + 1.3, zv, 0.6 + s0, 0.45 + s0, 0.3, 8, shade(c.sup, 0.8));
      }
    }
    // Luke auf der Mittellinie
    if (free(0, Z(c, fx) - L * 0.015, 1.4)) g.box(0, y + 0.08, Z(c, fx) - L * 0.015, 1.6 + s0 * 2, 0.16, 1.4 + s0 * 2, shade(c.nation.deck, 0.55));
  }
}

/** U-Boot-Rumpf: Druckkörper mit rundem Querschnitt, flaches Oberdeck. */
function buildSubHull(c: Ctx): void {
  const { g, L, B, spec } = c;
  const D = spec.draft, fb = spec.freeboard;
  const N = 32, R = 14;
  const cy = (fb - D) / 2;
  const ry = (fb + D) / 2;
  const prof = (t: number): number => {
    if (t < 0.12) return 0.2 + 0.8 * Math.sqrt(t / 0.12);
    if (t > 0.82) return Math.sqrt(Math.max(0, 1 - ((t - 0.82) / 0.18) ** 2)) * 0.95 + 0.05;
    return 1;
  };
  const ring = (t: number): THREE.Vector3[] => {
    const p = prof(t);
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k < R; k++) {
      const a = (k / R) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * (B / 2) * p, cy + Math.sin(a) * ry * p * 0.92, -(t - 0.5) * L));
    }
    return pts;
  };
  let prev = ring(0);
  for (let i = 1; i <= N; i++) {
    const cur = ring(i / N);
    for (let k = 0; k < R; k++) {
      const k1 = (k + 1) % R;
      const ya = (prev[k]!.y + prev[k1]!.y) / 2;
      const col = ya > 0.25 ? c.nation.hull : ya > -0.5 ? BOOT : shade(c.nation.hull, 0.55);
      g.surface = ya > 0.25 ? 2 : 0;
      g.quad(prev[k]!, prev[k1]!, cur[k1]!, cur[k]!, col);
      g.surface = 0;
    }
    prev = cur;
  }
  // Oberdeck (Holzgräting) auf dem Druckkörper
  g.withSurface(0, () => g.box(0, fb + 0.2, Z(c, 0.02), B * 0.36, 0.5, L * 0.72, shade(c.nation.deck, 0.85), 0, shade(c.nation.deck, 0.85)), 1);
  // Turm (stromlinienförmig) mit Brückenkranz
  const zt = Z(c, 0.08), hT = spec.superstructureHeight;
  g.cylinder(0, fb + hT / 2, zt, B * 0.24, B * 0.2, hT, 14, c.sup, 2.6, 0.4);
  g.cylinder(0, fb + hT + 0.25, zt + 0.4, B * 0.21, B * 0.21, 0.5, 14, shade(c.sup, 0.8), 2.6);
  // Sehrohre, Antennenmast
  g.rod({ x: 0, y: fb + hT, z: zt - 0.6 }, { x: 0, y: fb + hT + 4.2, z: zt - 0.6 }, 0.18, 0.12, 6, DARK);
  g.rod({ x: 0, y: fb + hT, z: zt + 0.8 }, { x: 0, y: fb + hT + 3.4, z: zt + 0.8 }, 0.16, 0.1, 6, DARK);
  g.rod({ x: 0, y: fb + hT, z: zt + 2.2 }, { x: 0, y: fb + hT + 2.6, z: zt + 2.4 }, 0.1, 0.06, 4, DARK);
  // Netzabweiser (Seile vom Bug über den Turm zum Heck)
  g.rod({ x: 0, y: fb + 0.6, z: Z(c, 0.47) }, { x: 0, y: fb + hT + 3, z: zt - 0.6 }, 0.04, 0.04, 3, BLACK, false);
  g.rod({ x: 0, y: fb + hT + 3, z: zt + 2.2 }, { x: 0, y: fb + 0.4, z: Z(c, -0.45) }, 0.04, 0.04, 3, BLACK, false);
  // Tiefenruder vorn und hinten, Seitenruder
  for (const s of [-1, 1]) {
    g.box(s * B * 0.62, -0.6, Z(c, 0.42), B * 0.4, 0.2, 2.2, BOOT);
    g.box(s * B * 0.5, cy, Z(c, -0.47), B * 0.45, 0.2, 2, BOOT);
  }
  g.box(0, cy, Z(c, -0.49), 0.2, ry * 1.1, 2.4, BOOT);
  c.funnelTops.push(new THREE.Vector3(0, fb + hT, zt));
}

// ---------------------------------------------------------------------------
// Bausteine

/** Aufbaublock; gibt die Oberkante zurück. */
function block(c: Ctx, fx: number, w: number, l: number, h: number, base: number, opts: { windows?: boolean; color?: number; x?: number; slope?: number; rafts?: boolean } = {}): number {
  const col = opts.color ?? c.sup;
  const z = Z(c, fx);
  const x = opts.x ?? 0;
  c.boxes.push({ x, z, hw: w / 2, hl: l / 2 });
  if (opts.rafts && h > 2) {
    // Rettungsflöße (Carley-Flöße) an den Seitenwänden
    const n = Math.max(1, Math.floor(l / 9));
    for (const s of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const zz = z + (i - (n - 1) / 2) * Math.min(5, l / n);
        c.g.box(x + s * (w / 2 + 0.2), base + h * 0.45, zz, 0.35, 0.8, 2.4, RAFT);
        c.g.box(x + s * (w / 2 + 0.38), base + h * 0.45, zz, 0.05, 0.4, 1.8, shade(RAFT, 0.7));
      }
    }
  }
  const slope = opts.slope ?? 0.04;
  c.g.withSurface(3, () => c.g.frustum(x, base + h / 2, z, w, l, w * (1 - slope), l * (1 - slope * 1.5), h, col, 0, shade(c.nation.deck, 0.95), l * slope * 0.4), 1);
  if (w > 3 && l > 3) {
    // Reling rund um die Oberkante
    const top = base + h, wt = (w * (1 - slope)) / 2 - 0.12, lt = (l * (1 - slope * 1.5)) / 2 - 0.12;
    const zc = z + l * slope * 0.4;
    const q = (ax: number, az: number, bx: number, bz: number): void =>
      c.g.quad({ x: x + ax, y: top + 1.0, z: zc + az }, { x: x + bx, y: top + 1.0, z: zc + bz }, { x: x + bx, y: top + 0.85, z: zc + bz }, { x: x + ax, y: top + 0.85, z: zc + az }, RAIL);
    q(-wt, -lt, wt, -lt); q(wt, -lt, wt, lt); q(wt, lt, -wt, lt); q(-wt, lt, -wt, -lt);
  }
  if (opts.windows) {
    // Fensterband rundum, knapp unter der Oberkante
    c.g.box(x, base + h * 0.72, z, w * (1 - slope * 0.4) + 0.08, Math.min(0.9, h * 0.22), l * (1 - slope * 0.6) + 0.08, WINDOW);
  }
  return base + h;
}

/** Feuerleitstand mit Entfernungsmesser (quer). */
function director(c: Ctx, x: number, y: number, z: number, size: number): void {
  c.g.cylinder(x, y + size * 0.25, z, size * 0.45, size * 0.4, size * 0.5, 10, shade(c.sup, 0.95));
  c.g.box(x, y + size * 0.75, z, size * 0.8, size * 0.55, size * 0.7, shade(c.sup, 1.05));
  c.g.rod({ x: x - size * 1.1, y: y + size * 0.85, z: z + size * 0.1 }, { x: x + size * 1.1, y: y + size * 0.85, z: z + size * 0.1 }, size * 0.13, size * 0.13, 8, DARK);
}

/** Brückennocken (seitliche Plattformen). */
function bridgeWings(c: Ctx, fx: number, y: number, width: number, depth: number): void {
  c.g.box(0, y, Z(c, fx), width, 0.35, depth, shade(c.sup, 0.95));
  for (const s of [-1, 1]) c.g.box(s * width * 0.48, y + 0.55, Z(c, fx), 0.15, 0.9, depth, shade(c.sup, 0.9));
}

/** Schornstein mit Kappe, Kennungsring und Dampfrohr. */
function funnel(c: Ctx, fx: number, r: number, h: number, base: number, opts: { rake?: number; oval?: number; x?: number } = {}): void {
  const g = c.g;
  g.surface = 3;
  const z = Z(c, fx), x = opts.x ?? 0;
  const rake = (opts.rake ?? 0.12) * h;
  const oval = opts.oval ?? 1.35;
  g.cylinder(x, base + 0.6, z, r * 1.25, r * 1.15, 1.2, 12, shade(c.sup, 0.9), oval);
  g.cylinder(x, base + h / 2, z, r, r * 0.95, h, 14, c.sup, oval, rake);
  const ty = base + h, tz = z + rake;
  g.cylinder(x, ty - 1.3, tz - 0.12, r * 0.97, r * 0.97, 0.9, 14, c.color, oval);
  g.cylinder(x, ty + 0.35, tz + 0.05, r * 1.04, r * 1.04, 0.7, 14, BLACK, oval, 0, 0x2b2e31);
  // Rohre an der Rückseite
  g.rod({ x: x + r * 0.45, y: base + 1, z: z + r * oval * 0.95 }, { x: x + r * 0.45, y: ty + 0.9, z: tz + r * oval * 0.9 }, 0.18, 0.18, 5, METAL);
  g.rod({ x: x - r * 0.45, y: base + 1, z: z + r * oval * 0.95 }, { x: x - r * 0.45, y: ty + 0.6, z: tz + r * oval * 0.9 }, 0.14, 0.14, 5, METAL);
  c.g.surface = 0;
  c.funnelTops.push(new THREE.Vector3(x, ty + 0.8, tz));
}

/** Dreibeinmast mit Rah, Krähennest, Toppstenge und Radar. */
function tripod(c: Ctx, fx: number, h: number, base: number, opts: { x?: number; radar?: boolean } = {}): void {
  const g = c.g;
  const z = Z(c, fx), x = opts.x ?? 0;
  const lean = h * 0.06;
  const top = { x, y: base + h, z: z + lean };
  const legBase = Math.max(1.6, c.B * 0.09);
  g.rod({ x, y: base, z }, top, 0.45, 0.25, 6, DARK);
  g.rod({ x: x - legBase, y: base, z: z + legBase * 1.3 }, { x, y: base + h * 0.68, z: z + lean * 0.68 }, 0.25, 0.2, 5, DARK);
  g.rod({ x: x + legBase, y: base, z: z + legBase * 1.3 }, { x, y: base + h * 0.68, z: z + lean * 0.68 }, 0.25, 0.2, 5, DARK);
  // Krähennest
  g.cylinder(x, base + h * 0.7, z + lean * 0.7, 1.0, 1.2, 1.4, 8, shade(c.sup, 0.95));
  // Rah
  const yr = base + h * 0.82;
  g.rod({ x: x - c.B * 0.32, y: yr, z: z + lean * 0.82 }, { x: x + c.B * 0.32, y: yr, z: z + lean * 0.82 }, 0.12, 0.12, 4, DARK);
  // Toppstenge
  g.rod(top, { x, y: base + h + h * 0.18, z: z + lean * 1.2 }, 0.15, 0.08, 4, DARK);
  if (opts.radar ?? true) {
    // Radarantenne (Gitterrahmen angedeutet)
    const ry = base + h * 0.94;
    g.box(x, ry, z + lean * 0.94 - 0.4, Math.max(2.2, c.B * 0.14), 1.2, 0.15, METAL);
    g.box(x, ry, z + lean * 0.94 - 0.2, 0.3, 0.3, 0.6, METAL);
  }
}

/** Einfacher Pfahlmast. */
function pole(c: Ctx, fx: number, h: number, base: number, x = 0): void {
  const z = Z(c, fx);
  c.g.rod({ x, y: base, z }, { x, y: base + h, z: z + h * 0.05 }, 0.3, 0.14, 5, DARK);
  c.g.rod({ x: x - c.B * 0.2, y: base + h * 0.8, z: z + h * 0.04 }, { x: x + c.B * 0.2, y: base + h * 0.8, z: z + h * 0.04 }, 0.09, 0.09, 4, DARK);
}

/** Flakgeschütz (Zwilling/Vierling) mit Schild, Rohre schräg nach oben. */
function aa(c: Ctx, x: number, y: number, z: number, dir: number, n = 2, size = 1): void {
  const g = c.g;
  const req: GroundReq = { x, y, z, r: 0.95 * size, color: shade(c.sup, 0.8), own: [g.triangleCount, 0] };
  c.ground.push(req);
  g.cylinder(x, y + 0.3 * size, z, 1.1 * size, 1.1 * size, 0.6 * size, 8, shade(c.sup, 0.85));
  const dx = Math.sin(dir), dz = -Math.cos(dir);
  g.frustum(x, y + 1.0 * size, z, 1.6 * size, 1.4 * size, 1.4 * size, 1.0 * size, 0.9 * size, shade(c.sup, 1.0), -dir);
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * 0.45 * size;
    const ox = Math.cos(dir) * off, oz = Math.sin(dir) * off;
    const sx = x + ox, sy = y + 1.2 * size, sz = z + oz;
    const len = 3.2 * size;
    g.rod({ x: sx, y: sy, z: sz }, { x: sx + dx * len * 0.8, y: sy + len * 0.55, z: sz + dz * len * 0.8 }, 0.11 * size, 0.08 * size, 4, DARK, false);
  }
  req.own![1] = g.triangleCount;
}

/** Beiboot (Kutter) mit Persenning, auf Bootsklampen. */
function boat(c: Ctx, x: number, y: number, z: number, len: number): void {
  const w = len * 0.28;
  c.boxes.push({ x, z, hw: w / 2, hl: len / 2 });
  c.g.frustum(x, y + w * 0.3, z, w * 0.55, len * 0.8, w, len, w * 0.6, BOAT, 0, shade(CANVAS, 0.85));
  c.g.box(x, y + w * 0.62, z, w * 0.7, 0.12, len * 0.75, shade(CANVAS, 0.9));
  for (const s of [-0.3, 0.3]) c.g.box(x, y - 0.1, z + s * len, w * 0.8, 0.4, 0.3, DARK);
}

/** Bordkran: Säule und Ausleger. */
function crane(c: Ctx, x: number, y: number, z: number, h: number, dir: number): void {
  c.boxes.push({ x, z, hw: 1, hl: 1 });
  c.g.rod({ x, y, z }, { x, y: y + h, z }, 0.5, 0.4, 6, DARK);
  const l = h * 1.3;
  c.g.rod({ x, y: y + h * 0.35, z }, { x: x + Math.sin(dir) * l, y: y + h * 1.05, z: z - Math.cos(dir) * l }, 0.3, 0.2, 4, DARK);
}

/** Bordflugzeug (Schwimmerflugzeug) oder Trägerflugzeug, Rumpf entlang `dir`. */
function plane(c: Ctx, x: number, y: number, z: number, dir: number, size: number, floats: boolean, color = PLANE): void {
  const g = c.g;
  g.frustum(x, y + 1.0 * size, z, 1.1 * size, 8 * size, 0.7 * size, 6 * size, 1.2 * size, color, -dir);
  g.box(x - Math.sin(dir) * 0.6 * size, y + 1.3 * size, z + Math.cos(dir) * 0.6 * size, 11 * size, 0.18 * size, 1.8 * size, shade(color, 1.1), -dir);
  g.box(x + Math.sin(dir) * 3.4 * size, y + 1.4 * size, z - Math.cos(dir) * -3.4 * size, 3.6 * size, 0.15 * size, 1.0 * size, shade(color, 1.1), -dir);
  g.box(x + Math.sin(dir) * 3.6 * size, y + 2.1 * size, z + Math.cos(dir) * 3.6 * size, 0.15 * size, 1.4 * size, 1.0 * size, color, -dir);
  if (floats) {
    g.box(x, y + 0.1 * size, z, 0.6 * size, 0.5 * size, 5 * size, shade(color, 0.9), -dir);
    for (const s of [-1, 1]) g.box(x + Math.cos(dir) * s * 3.2 * size, y + 0.4 * size, z + Math.sin(dir) * s * 3.2 * size, 0.4 * size, 0.4 * size, 1.6 * size, shade(color, 0.9), -dir);
  }
}

/** Flugzeugkatapult mit Bordflugzeug. */
function catapult(c: Ctx, x: number, y: number, z: number, dir: number, len: number): void {
  c.boxes.push({ x, z, hw: Math.abs(Math.sin(dir)) * len * 0.6 + 1.5, hl: Math.abs(Math.cos(dir)) * len * 0.6 + 1.5 });
  c.g.cylinder(x, y + 0.4, z, 1.4, 1.4, 0.8, 8, DARK);
  c.g.box(x + Math.sin(dir) * len * 0.1, y + 1.0, z - Math.cos(dir) * len * 0.1, 0.9, 0.7, len, METAL, -dir);
  plane(c, x + Math.sin(dir) * len * 0.15, y + 1.4, z - Math.cos(dir) * len * 0.15, dir, 0.9, true);
}

/** Wellenbrecher (V-förmiges Schott) vor dem vorderen Turm. */
function breakwater(c: Ctx, fx: number, width: number): void {
  const y = deckTop(c, fx);
  const z = Z(c, fx);
  for (const s of [-1, 1]) c.g.box(s * width * 0.25, y + 0.6, z + width * 0.12, 0.2, 1.2, width * 0.6, shade(c.nation.hull, 1.05), s * 1.15);
}

/** Suchscheinwerfer auf Plattform. */
function searchlight(c: Ctx, x: number, y: number, z: number): void {
  const start = c.g.triangleCount;
  c.g.cylinder(x, y + 0.15, z, 1.1, 1.1, 0.3, 8, shade(c.sup, 0.9));
  c.g.cylinder(x, y + 0.8, z, 0.5, 0.55, 1.0, 8, DARK, 1, 0, 0xe8e4c8);
  c.ground.push({ x, y, z, r: 0.9, color: shade(c.sup, 0.85), own: [start, c.g.triangleCount] });
}

// ---------------------------------------------------------------------------
// Aufbauten je Klasse

function destroyerTop(c: Ctx): void {
  const { B, L } = c;
  const d0 = deckTop(c, 0.17);
  breakwater(c, 0.41, B * 0.55);
  // Brücke auf der Back
  let y = block(c, 0.17, B * 0.5, L * 0.09, 2.6, d0);
  y = block(c, 0.175, B * 0.42, L * 0.065, 2.2, y, { windows: true, slope: 0.12 });
  bridgeWings(c, 0.18, y - 0.3, B * 0.72, 2.2);
  director(c, 0, y, Z(c, 0.165), 1.6);
  tripod(c, 0.135, 13, d0 + 2.6);
  // Schornsteine und Mittschiffshaus
  const dm = deckTop(c, 0);
  block(c, -0.015, B * 0.34, L * 0.15, 2.0, dm, { rafts: true });
  funnel(c, 0.04, 1.4, 6.5, dm + 2, { rake: 0.14 });
  funnel(c, -0.115, 1.35, 6, dm + 0.8, { rake: 0.14 });
  // Beiboote neben dem vorderen Schornstein
  for (const s of [-1, 1]) boat(c, s * B * 0.36, dm + 1.4, Z(c, 0.0), 6.5);
  // Achteres Deckshaus mit Flak und Scheinwerfer
  const da = deckTop(c, -0.27);
  const ya = block(c, -0.27, B * 0.46, L * 0.09, 2.4, da);
  aa(c, 0, ya, Z(c, -0.255), Math.PI, 2, 0.9);
  searchlight(c, 0, ya, Z(c, -0.295));
  for (const s of [-1, 1]) aa(c, s * B * 0.33, dm, Z(c, -0.04), s * Math.PI / 2, 1, 0.8);
  pole(c, -0.3, 7, ya);
}

function lightCruiserTop(c: Ctx): void {
  const { B, L } = c;
  breakwater(c, 0.37, B * 0.5);
  const d0 = deckTop(c, 0.14);
  let y = block(c, 0.135, B * 0.56, L * 0.1, 3.4, d0);
  y = block(c, 0.14, B * 0.46, L * 0.08, 3.0, y, { windows: true, slope: 0.1 });
  y = block(c, 0.145, B * 0.38, L * 0.05, 2.4, y, { windows: true, slope: 0.15 });
  bridgeWings(c, 0.15, y - 0.4, B * 0.75, 3);
  director(c, 0, y, Z(c, 0.14), 2.2);
  tripod(c, 0.115, 20, d0 + 3.4);
  // Mittschiffs: Deckshaus, zwei Schornsteine, Katapult, Kräne
  const dm = deckTop(c, -0.02);
  const ym = block(c, -0.02, B * 0.5, L * 0.18, 3.2, dm, { rafts: true });
  funnel(c, 0.04, 2.1, 8.5, ym, { rake: 0.1 });
  funnel(c, -0.07, 2.1, 8, ym, { rake: 0.1 });
  for (const s of [-1, 1]) {
    aa(c, s * B * 0.3, ym, Z(c, 0.07), s * Math.PI / 2, 2, 1.1);
    aa(c, s * B * 0.3, ym, Z(c, -0.1), s * Math.PI / 2, 2, 1.1);
    boat(c, s * B * 0.38, dm + 1.6, Z(c, -0.0), 8);
  }
  searchlight(c, B * 0.15, ym, Z(c, -0.02));
  searchlight(c, -B * 0.15, ym, Z(c, -0.02));
  const dc = deckTop(c, -0.16);
  catapult(c, 0, dc, Z(c, -0.16), Math.PI / 2, 15);
  crane(c, B * 0.28, dc, Z(c, -0.14), 7, Math.PI * 0.25);
  // Achterer Leitstand und Großmast
  const da = deckTop(c, -0.2);
  let ya = block(c, -0.2, B * 0.42, L * 0.06, 3.2, da, { rafts: true });
  ya = block(c, -0.2, B * 0.3, L * 0.04, 2.2, ya, { windows: true });
  director(c, 0, ya, Z(c, -0.2), 1.8);
  pole(c, -0.185, 15, ya);
}

function heavyCruiserTop(c: Ctx): void {
  const { B, L } = c;
  breakwater(c, 0.36, B * 0.5);
  const d0 = deckTop(c, 0.12);
  let y = block(c, 0.12, B * 0.56, L * 0.11, 4, d0);
  y = block(c, 0.125, B * 0.46, L * 0.085, 3.4, y, { windows: true, slope: 0.1 });
  y = block(c, 0.13, B * 0.36, L * 0.06, 3, y, { windows: true, slope: 0.12 });
  bridgeWings(c, 0.135, y - 0.5, B * 0.78, 3.4);
  y = block(c, 0.125, B * 0.22, L * 0.035, 2.6, y, { windows: true });
  director(c, 0, y, Z(c, 0.125), 2.6);
  tripod(c, 0.09, 23, d0 + 4);
  // Großer Schornstein (zusammengezogen)
  const dm = deckTop(c, -0.01);
  const ym = block(c, -0.03, B * 0.5, L * 0.2, 3.4, dm, { rafts: true });
  funnel(c, -0.01, 2.7, 9.5, ym, { rake: 0.08, oval: 1.75 });
  for (const s of [-1, 1]) {
    aa(c, s * B * 0.3, ym, Z(c, 0.06), s * Math.PI / 2, 2, 1.2);
    aa(c, s * B * 0.3, ym, Z(c, -0.11), s * Math.PI / 2, 4, 1.0);
    boat(c, s * B * 0.37, dm + 1.8, Z(c, -0.05), 9);
    searchlight(c, s * B * 0.18, ym, Z(c, -0.07));
  }
  // Hangar, zwei Katapulte, Kräne
  const dh = deckTop(c, -0.2);
  const yh = block(c, -0.2, B * 0.42, L * 0.07, 4, dh, { color: shade(c.sup, 0.95) });
  for (const s of [-1, 1]) {
    catapult(c, s * B * 0.22, yh, Z(c, -0.2), s * Math.PI * 0.42, 14);
    crane(c, s * B * 0.3, dh, Z(c, -0.24), 8, s * Math.PI * 0.3);
  }
  // Achterer Leitstand und Großmast
  const da = deckTop(c, -0.245);
  const ya = block(c, -0.245, B * 0.32, L * 0.04, 3, da, { windows: true });
  director(c, 0, ya, Z(c, -0.245), 2);
  pole(c, -0.23, 17, ya);
}

function battleshipTop(c: Ctx): void {
  const { B, L } = c;
  const d0 = deckTop(c, 0);
  // Breites Deckshaus mittschiffs (Basis der Mittelartillerie)
  const yb = block(c, -0.025, B * 0.62, L * 0.33, 3.2, d0);
  // Turmartiger Brückenaufbau
  let y = block(c, 0.11, B * 0.44, L * 0.085, 5, yb, { windows: true, slope: 0.06, rafts: true });
  y = block(c, 0.112, B * 0.37, L * 0.068, 4.2, y, { windows: true, slope: 0.08 });
  bridgeWings(c, 0.12, y - 0.6, B * 0.72, 3.6);
  y = block(c, 0.115, B * 0.3, L * 0.052, 3.6, y, { windows: true, slope: 0.1 });
  y = block(c, 0.115, B * 0.2, L * 0.036, 3, y, { windows: true, slope: 0.12 });
  director(c, 0, y, Z(c, 0.115), 3.2);
  tripod(c, 0.085, 26, yb + 5);
  // Schornstein mit Scheinwerferplattform
  funnel(c, -0.03, 3.6, 11.5, yb, { rake: 0.07, oval: 1.55 });
  for (const s of [-1, 1]) searchlight(c, s * B * 0.17, yb + 5, Z(c, -0.03));
  c.g.box(0, yb + 4.85, Z(c, -0.03), B * 0.44, 0.3, 5, shade(c.sup, 0.9));
  // Flugzeugeinrichtung zwischen Schornstein und achterem Aufbau
  catapult(c, 0, yb, Z(c, -0.1), Math.PI / 2, 20);
  for (const s of [-1, 1]) crane(c, s * B * 0.26, yb, Z(c, -0.12), 10, s * Math.PI * 0.35);
  // Achterer Aufbau mit Leitstand und Großmast
  let ya = block(c, -0.17, B * 0.38, L * 0.06, 4.5, yb, { windows: true, rafts: true });
  ya = block(c, -0.17, B * 0.26, L * 0.04, 3, ya, { windows: true });
  director(c, 0, ya, Z(c, -0.17), 2.6);
  tripod(c, -0.15, 20, yb + 4.5, { radar: true });
  // Flak rund um die Aufbauten, Beiboote
  for (const s of [-1, 1]) {
    aa(c, s * B * 0.27, yb, Z(c, 0.15), s * Math.PI * 0.4, 4, 1.25);
    aa(c, s * B * 0.27, yb, Z(c, 0.0), s * Math.PI / 2, 4, 1.25);
    aa(c, s * B * 0.27, yb, Z(c, -0.2), s * Math.PI * 0.6, 4, 1.25);
    aa(c, s * B * 0.19, yb + 9.2, Z(c, 0.09), s * Math.PI / 2, 2, 1);
    boat(c, s * B * 0.34, yb + 0.2, Z(c, -0.055), 10);
    boat(c, s * B * 0.34, yb + 0.2, Z(c, -0.085), 9);
  }
  breakwater(c, 0.37, B * 0.45);
}

function carrierTop(c: Ctx): void {
  const { B, L, g, spec } = c;
  const hullTop = c.deckH;
  const fd = spec.freeboard;
  // Hangar mit Toröffnungen
  g.withSurface(3, () => g.box(0, (hullTop + fd) / 2, Z(c, -0.02), B * 0.8, fd - hullTop, L * 0.8, c.sup, 0));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const fx = 0.3 - i * 0.1;
      g.box(s * B * 0.405, hullTop + (fd - hullTop) * 0.45, Z(c, fx), 0.15, (fd - hullTop) * 0.55, L * 0.06, WINDOW);
    }
  }
  // Flugdeck mit Überhang
  const deckY = fd + 0.4;
  g.withSurface(3, () => g.box(0, deckY, Z(c, -0.03), B * 1.02, 0.8, L * 0.98, shade(c.nation.deck, 0.9), 0, 0x8a7a62), 1);
  // Stützen unter dem Überhang
  for (const fz of [0.4, -0.45]) for (const s of [-1, 1]) g.rod({ x: s * B * 0.38, y: hullTop, z: Z(c, fz) }, { x: s * B * 0.48, y: fd, z: Z(c, fz) }, 0.3, 0.3, 4, DARK);
  // Markierungen: Randlinien, Mittellinie (gestrichelt), Aufzüge
  const top = deckY + 0.42;
  for (const s of [-1, 1]) g.box(s * B * 0.47, top, Z(c, -0.03), 0.5, 0.04, L * 0.94, 0xd8d2c4);
  for (let i = 0; i < 14; i++) g.box(0, top, Z(c, 0.44 - i * 0.068), 0.6, 0.04, L * 0.035, 0xd8d2c4);
  for (const fx of [0.3, 0.02, -0.3]) {
    g.box(0, top - 0.01, Z(c, fx), B * 0.42, 0.04, B * 0.42, shade(c.nation.deck, 0.72));
    g.box(0, top + 0.005, Z(c, fx), B * 0.38, 0.04, B * 0.38, shade(c.nation.deck, 0.82));
  }
  // Insel an Steuerbord
  const ix = B * 0.43;
  let y = block(c, 0.06, B * 0.13, L * 0.13, 4.5, top, { x: ix, windows: true });
  y = block(c, 0.065, B * 0.11, L * 0.1, 3.6, y, { x: ix, windows: true });
  y = block(c, 0.075, B * 0.12, L * 0.045, 2.6, y, { x: ix, windows: true });
  director(c, ix, y, Z(c, 0.075), 2.2);
  funnel(c, -0.01, 2.6, 7, top + 4.5, { x: ix, rake: 0.05, oval: 2.2 });
  tripod(c, 0.035, 14, top + 8.1, { x: ix });
  // Flak-Galerien an den Seiten
  for (const s of [-1, 1]) {
    for (const fx of [0.42, 0.15, -0.15, -0.42]) {
      g.box(s * B * 0.53, fd - 0.6, Z(c, fx), B * 0.09, 0.4, L * 0.05, shade(c.sup, 0.85));
      aa(c, s * B * 0.54, fd - 0.4, Z(c, fx), s * Math.PI / 2, 4, 1.1);
    }
  }
  // Abgestellte Flugzeuge auf dem Achterdeck (Flügel teils angeklappt)
  const pc = shade(PLANE, 0.95);
  for (let row = 0; row < 3; row++) {
    for (let k = 0; k < 3; k++) {
      const px = (k - 1) * B * 0.26 - B * 0.06;
      plane(c, px, top, Z(c, -0.3 - row * 0.055), 0, 0.85, false, pc);
    }
  }
  plane(c, -B * 0.2, top, Z(c, 0.18), 0, 0.85, false, pc);
}

function submarineTop(_c: Ctx): void {
  // Alles im U-Boot-Rumpf enthalten
}

const TOPS: Record<ShipClassSpec['id'], (c: Ctx) => void> = {
  destroyer: destroyerTop,
  lightCruiser: lightCruiserTop,
  heavyCruiser: heavyCruiserTop,
  battleship: battleshipTop,
  submarine: submarineTop,
  carrier: carrierTop,
};

/**
 * Weiche Normalen für runde Formen (Rumpfspanten, Zylinder, Rohre), harte Kanten bleiben ab 40°
 * Knick erhalten (Aufbauten, Decks).
 */
function smoothGeo(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return toCreasedNormals(g, (40 * Math.PI) / 180);
}

// ---------------------------------------------------------------------------
// Türme

function gunTurret(spec: ShipClassSpec, mount: MountSpec, color: number): { geo: THREE.BufferGeometry; barrels: THREE.BufferGeometry; muzzle: THREE.Vector3; pivot: number } {
  const w = spec.weapons[mount.group] as GunSpec;
  const cal = w.caliber;
  const tb = new GeoBuilder();
  tb.surface = 3;
  const bb = new GeoBuilder();
  const barrelLen = Math.max(3, (cal / 1000) * 48);
  const r = Math.max(0.12, (cal / 1000) * 0.55);
  if (spec.id === 'submarine') {
    // Offenes Deckgeschütz mit Sockel und kleinem Schild
    tb.cylinder(0, 0.5, 0, 0.5, 0.4, 1.0, 8, shade(color, 0.8));
    tb.frustum(0, 1.4, -0.6, 1.8, 0.2, 1.4, 0.2, 1.2, color);
    bb.tube(0, 0, 0, r * 1.4, 1.2, 8, DARK);
    bb.tube(0, 0, -1.2, r, barrelLen, 8, DARK);
    return { geo: smoothGeo(tb.build()), barrels: smoothGeo(bb.build()), muzzle: new THREE.Vector3(0, 0, -1.2 - barrelLen), pivot: 1.3 };
  }
  const { width, len, h } = gunDims(spec, mount);
  // Barbette
  tb.cylinder(0, h * 0.05, 0, width * 0.46, width * 0.46, h * 0.5, 16, shade(color, 0.78));
  // Turmhaus mit schräger Front und abgeschrägten Seiten
  tb.frustum(0, h * 0.6, 0.06 * len, width, len, width * 0.86, len * 0.78, h * 0.8, color, 0, shade(color, 1.08), len * 0.1);
  // Rückseite überhängend (Turmhinterteil)
  tb.box(0, h * 0.62, len * 0.52, width * 0.9, h * 0.66, len * 0.12, shade(color, 0.95));
  // Entfernungsmesser-„Ohren“ bei großen Kalibern
  if (cal >= 200) {
    const ry = h * 0.82, rz = len * 0.3;
    tb.rod({ x: -width * 0.66, y: ry, z: rz }, { x: width * 0.66, y: ry, z: rz }, 0.3 + cal / 1600, 0.3 + cal / 1600, 8, DARK);
    for (const s of [-1, 1]) tb.box(s * width * 0.62, ry, rz, 0.9, 0.9, 0.9, shade(color, 0.9));
  }
  // Luken / Periskophauben auf dem Dach
  for (const s of [-1, 1]) tb.box(s * width * 0.25, h * 1.02, -len * 0.08, width * 0.14, 0.35, len * 0.14, shade(color, 0.9));
  // Rohre mit Mantel (Segeltuch) und Mündung
  const spacing = Math.max(0.7, (cal / 1000) * 4.5);
  const z0 = -len * 0.38;
  for (let i = 0; i < mount.barrels; i++) {
    const x = (i - (mount.barrels - 1) / 2) * spacing;
    const bag = Math.max(0.6, cal / 300);
    bb.rod({ x, y: 0, z: z0 }, { x, y: 0, z: z0 - bag }, r * 1.9, r * 1.5, 8, CANVAS);
    bb.rod({ x, y: 0, z: z0 - bag }, { x, y: 0, z: z0 - barrelLen }, r * 1.05, r * 0.78, 8, DARK, false);
    bb.rod({ x, y: 0, z: z0 - barrelLen + 0.25 }, { x, y: 0, z: z0 - barrelLen - 0.05 }, r * 0.95, r * 0.95, 8, BLACK);
  }
  return { geo: smoothGeo(tb.build()), barrels: smoothGeo(bb.build()), muzzle: new THREE.Vector3(0, 0, z0 - barrelLen), pivot: h * 0.55 };
}

function torpedoMount(mount: MountSpec, color: number): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.cylinder(0, 0.3, 0, 1.3, 1.3, 0.6, 10, DARK);
  g.box(0, 1.2, 2.2, 0.9, 1.2, 1.2, color);
  for (let i = 0; i < mount.barrels; i++) {
    const x = (i - (mount.barrels - 1) / 2) * 0.72;
    g.rod({ x, y: 0.95, z: 3.4 }, { x, y: 0.95, z: -3.6 }, 0.3, 0.3, 8, 0x50565c);
    g.rod({ x, y: 0.95, z: -3.6 }, { x, y: 0.95, z: -3.8 }, 0.32, 0.32, 8, BLACK);
  }
  return g.build();
}

/** Turmmaße, die Turm und Barbette gemeinsam nutzen. */
function gunDims(spec: ShipClassSpec, mount: MountSpec): { width: number; len: number; h: number } {
  const cal = (spec.weapons[mount.group] as GunSpec).caliber;
  const width = Math.max(2.2, (cal / 1000) * 6 * mount.barrels + 2.2);
  return { width, len: width * 1.15, h: Math.max(1.6, cal / 120) };
}

/** Grundfläche eines drehbaren Teils: Sockelradius und Unterkante relativ zum Drehpunkt. */
function mountFootprint(spec: ShipClassSpec, mount: MountSpec): { r: number; bottom: number } {
  if (mount.group === 'torpedo') return { r: 1.2, bottom: 0 };
  const d = gunDims(spec, mount);
  return { r: d.width * 0.46, bottom: -d.h * 0.2 };
}

/**
 * Stellt Türme, Flak und Scheinwerfer auf das, was unter ihnen liegt: Ein Strahl nach unten
 * findet Deck oder Aufbau, die Lücke wird mit Barbette bzw. Sockel geschlossen.
 */
function groundParts(c: Ctx): void {
  if (!c.ground.length) return;
  const probe = new THREE.Mesh(c.g.build(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  ray.far = 60;
  const down = new THREE.Vector3(0, -1, 0);
  const o = new THREE.Vector3();
  const hitY = (x: number, y: number, z: number, own?: [number, number]): number | null => {
    ray.set(o.set(x, y + 0.6, z), down);
    for (const h of ray.intersectObject(probe, false)) {
      const f = h.faceIndex ?? -1;
      if (own && f >= own[0] && f < own[1]) continue;
      return h.point.y;
    }
    return null;
  };
  for (const q of c.ground) {
    // Mitte und vier Punkte am Rand: der höchste Treffer trägt (kein Einsinken in Aufbaukanten)
    let top: number | null = null;
    for (const [dx, dz] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]] as const) {
      const y = hitY(q.x + dx * q.r, q.y, q.z + dz * q.r, q.own);
      if (y !== null && (top === null || y > top)) top = y;
    }
    const gap = top === null ? Infinity : q.y - top;
    if (gap < 0.08) continue;
    const seg = q.r > 2 ? 18 : 8;
    if (q.r > 1.5 && gap < 20) {
      // Barbette: leicht konisch, dunkler Abschlussring, bei hohen Barbetten ein Panzerring
      const h = gap + 0.15;
      c.g.cylinder(q.x, top! + h / 2 - 0.05, q.z, q.r * 1.06, q.r, h, seg, q.color);
      c.g.cylinder(q.x, q.y - 0.06, q.z, q.r * 1.04, q.r * 1.04, 0.14, seg, shade(q.color, 0.7));
      if (gap > 2.5) c.g.cylinder(q.x, top! + gap * 0.5, q.z, q.r * 1.08, q.r * 1.08, 0.3, seg, shade(q.color, 0.85));
    } else if (gap < 1.2) {
      c.g.cylinder(q.x, q.y - gap / 2, q.z, q.r * 1.05, q.r, gap + 0.1, seg, q.color);
    } else {
      // Plattform („Wanne“) mit Konsole; bei großer Höhe zusätzlich eine Stütze bis aufs Deck
      c.g.cylinder(q.x, q.y - 0.3, q.z, q.r * 1.2, q.r * 1.2, 0.6, seg, q.color);
      const cone = Math.min(gap - 0.6, 2.4);
      c.g.cylinder(q.x, q.y - 0.6 - cone / 2, q.z, q.r * 0.25, q.r * 1.15, cone, seg, shade(q.color, 0.85));
      if (top !== null && gap - 0.6 - cone > 0.05) {
        c.g.rod({ x: q.x, y: top, z: q.z }, { x: q.x, y: q.y - 0.6 - cone + 0.1, z: q.z }, q.r * 0.3, q.r * 0.25, 6, shade(q.color, 0.8));
      }
    }
  }
  probe.geometry.dispose();
  (probe.material as THREE.Material).dispose();
}

// ---------------------------------------------------------------------------

export function buildShipModel(spec: ShipClassSpec, nation: NationSpec, playerColor: number): ShipModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const mat = shipMaterialFor(nation.id);
  const g = new GeoBuilder();
  const isCarrier = spec.id === 'carrier';
  const isSub = spec.id === 'submarine';
  const c: Ctx = {
    g, spec, nation, color: playerColor, L: spec.length, B: spec.beam, sup: nation.superstructure,
    deckH: isCarrier ? 9 : spec.freeboard, style: HULL_STYLE[spec.id], funnelTops: [], ground: [], boxes: [],
  };
  if (isSub) buildSubHull(c);
  else buildHull(c);
  TOPS[spec.id](c);

  // Wasserbombenablaufgestelle
  for (const m of spec.mounts) {
    if (m.group === 'depthCharge') {
      const y = deckTop(c, -0.47);
      for (const s of [-1, 1]) {
        g.box(s * spec.beam * 0.28, y + 0.5, spec.length * 0.46, 0.9, 1.0, 4.5, DARK);
        for (let k = 0; k < 4; k++) g.cylinder(s * spec.beam * 0.28, y + 1.25, spec.length * 0.46 - 1.6 + k * 1.05, 0.35, 0.35, 0.5, 6, 0x2c3238);
      }
    }
  }

  // Lage der drehbaren Teile; ihre Barbetten/Sockel gehören zum Rumpf
  const placed = spec.mounts.map((mount) => {
    if (mount.group === 'depthCharge' || (isSub && mount.group === 'torpedo')) return null; // U-Boot: Rohre im Rumpf
    const deckHere = isSub ? spec.freeboard + 0.45 : isCarrier ? mount.z : deckTop(c, mount.x);
    const pos = new THREE.Vector3(mount.y * spec.beam, Math.max(mount.z, deckHere), -mount.x * spec.length);
    if (!isSub) {
      const f = mountFootprint(spec, mount);
      c.ground.push({ x: pos.x, y: pos.y + f.bottom, z: pos.z, r: f.r, color: shade(nation.superstructure, 0.72) });
    }
    return pos;
  });
  if (!isSub && !isCarrier) deckFittings(c);
  groundParts(c);

  const hullMesh = new THREE.Mesh(smoothGeo(g.build()), mat);
  body.add(hullMesh);

  // Türme und Torpedorohre als eigene, drehbare Objekte
  const turrets: TurretRig[] = [];
  const disposables: THREE.BufferGeometry[] = [hullMesh.geometry];
  spec.mounts.forEach((mount, mountIndex) => {
    const pos = placed[mountIndex];
    if (!pos) return;
    const yaw = new THREE.Group();
    const pitch = new THREE.Group();
    yaw.add(pitch);
    yaw.position.copy(pos);
    yaw.rotation.y = (-mount.facing * Math.PI) / 180;
    let muzzle = new THREE.Vector3(0, 0, -4);
    if (mount.group === 'torpedo') {
      const geo = smoothGeo(torpedoMount(mount, shade(nation.superstructure, 0.92)));
      disposables.push(geo);
      yaw.add(new THREE.Mesh(geo, mat));
    } else {
      const t = gunTurret(spec, mount, shade(nation.superstructure, 0.92));
      disposables.push(t.geo, t.barrels);
      yaw.add(new THREE.Mesh(t.geo, mat));
      pitch.position.set(0, t.pivot, 0);
      pitch.add(new THREE.Mesh(t.barrels, mat));
      muzzle = t.muzzle;
    }
    body.add(yaw);
    turrets.push({ mountIndex, mount, yaw, pitch, muzzle });
  });

  // Markierungsring in Spielerfarbe (auf dem Wasser)
  const L = spec.length, B = spec.beam;
  const ringGeo = new THREE.RingGeometry(L * 0.62, L * 0.66, 48);
  ringGeo.rotateX(-Math.PI / 2);
  ringGeo.scale(B / L * 2.2 + 0.25, 1, 1);
  const ringMat = new THREE.MeshBasicMaterial({ color: playerColor, transparent: true, opacity: 0.5, depthWrite: false });
  const marker = new THREE.Mesh(ringGeo, ringMat);
  marker.position.y = 0.6;
  marker.visible = false;
  root.add(marker);

  return {
    root,
    body,
    turrets,
    funnelTops: c.funnelTops,
    marker,
    dispose() {
      for (const d of disposables) d.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    },
  };
}
