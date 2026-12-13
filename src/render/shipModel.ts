import * as THREE from 'three';
import type { GunSpec, MountSpec, ShipClassSpec } from '../core/config/ships';
import type { NationSpec } from '../core/config/nations';
import { GeoBuilder } from './geo';

/**
 * Low-Poly-Schiffsmodelle, vollständig im Code erzeugt.
 * Lokales Modell-Koordinatensystem: Bug zeigt nach -Z, Steuerbord ist +X, oben ist +Y,
 * Wasserlinie bei Y = 0.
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
const BLACK = 0x1d2126;
const DARK = 0x3a3f45;

let sharedMaterial: THREE.MeshLambertMaterial | null = null;
export function shipMaterial(): THREE.MeshLambertMaterial {
  sharedMaterial ??= new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
  return sharedMaterial;
}

function shade(hex: number, f: number): number {
  const c = new THREE.Color(hex).multiplyScalar(f);
  return c.getHex();
}

/** Rumpfbreite (Anteil der halben Breite) entlang der Länge, t = 0 Heck … 1 Bug. */
function hullWidth(t: number, sub: boolean): number {
  if (sub) {
    if (t < 0.15) return 0.25 + (t / 0.15) * 0.75;
    if (t > 0.8) return Math.sqrt(Math.max(0, 1 - ((t - 0.8) / 0.2) ** 2)) * 0.9 + 0.1 * (1 - (t - 0.8) / 0.2);
    return 1;
  }
  if (t < 0.1) return 0.72 + (t / 0.1) * 0.25;
  if (t < 0.6) return Math.min(1, 0.97 + (t - 0.1) * 0.3);
  const u = (t - 0.6) / 0.4;
  return Math.max(0, Math.pow(1 - u * u, 0.8));
}

function buildHull(g: GeoBuilder, spec: ShipClassSpec, nation: NationSpec, deckHeight: number): void {
  const L = spec.length, B = spec.beam, D = spec.draft;
  const sub = spec.id === 'submarine';
  const n = 16;
  const st: { z: number; w: number; top: number; bot: number; kw: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const w = (hullWidth(t, sub) * B) / 2;
    const sheer = sub ? 0 : deckHeight * 0.35 * Math.max(0, (t - 0.65) / 0.35) ** 2;
    st.push({
      z: L / 2 - t * L, // t=0 Heck (+z), t=1 Bug (-z)
      w,
      top: deckHeight + sheer,
      bot: -D * (t > 0.92 ? 1 - (t - 0.92) * 4 : 1),
      kw: w * (sub ? 0.8 : 0.45),
    });
  }
  const hullCol = nation.hull;
  const deckCol = nation.deck;
  for (let i = 0; i < n; i++) {
    const a = st[i]!, b = st[i + 1]!;
    for (const side of [-1, 1]) {
      // Bordwand oberhalb Wasserlinie
      g.quad(
        { x: side * a.w, y: a.top, z: a.z }, { x: side * b.w, y: b.top, z: b.z },
        { x: side * b.w, y: 0, z: b.z }, { x: side * a.w, y: 0, z: a.z }, hullCol,
      );
      // Unterwasserschiff
      g.quad(
        { x: side * a.w, y: 0, z: a.z }, { x: side * b.w, y: 0, z: b.z },
        { x: side * b.kw, y: b.bot, z: b.z }, { x: side * a.kw, y: a.bot, z: a.z }, BOTTOM,
      );
    }
    // Deck
    g.quad({ x: -a.w, y: a.top, z: a.z }, { x: a.w, y: a.top, z: a.z }, { x: b.w, y: b.top, z: b.z }, { x: -b.w, y: b.top, z: b.z }, deckCol);
    // Boden
    g.quad({ x: -a.kw, y: a.bot, z: a.z }, { x: a.kw, y: a.bot, z: a.z }, { x: b.kw, y: b.bot, z: b.z }, { x: -b.kw, y: b.bot, z: b.z }, BOTTOM);
  }
  // Heckspiegel
  const s = st[0]!;
  g.quad({ x: -s.w, y: s.top, z: s.z }, { x: s.w, y: s.top, z: s.z }, { x: s.w, y: 0, z: s.z }, { x: -s.w, y: 0, z: s.z }, hullCol);
  g.quad({ x: -s.w, y: 0, z: s.z }, { x: s.w, y: 0, z: s.z }, { x: s.kw, y: s.bot, z: s.z }, { x: -s.kw, y: s.bot, z: s.z }, BOTTOM);
}

interface Layout {
  /** Aufbauten: [z-Anteil (+ = Bug), Breite-Anteil, Höhe, Länge-Anteil] */
  blocks: [number, number, number, number][];
  /** Brücke/Turm: [z-Anteil, Breite-Anteil, Höhe, Länge-Anteil] */
  bridge: [number, number, number, number];
  /** Schornsteine: [z-Anteil, Radius, Höhe] */
  funnels: [number, number, number][];
  /** Masten: [z-Anteil, Höhe] */
  masts: [number, number][];
}

const LAYOUTS: Record<ShipClassSpec['id'], Layout> = {
  destroyer: {
    blocks: [[0.1, 0.55, 2.6, 0.22], [-0.24, 0.45, 2.2, 0.12]],
    bridge: [0.17, 0.45, 5.5, 0.08],
    funnels: [[0.02, 1.4, 6], [-0.1, 1.4, 5.5]],
    masts: [[0.12, 14]],
  },
  lightCruiser: {
    blocks: [[0.02, 0.6, 4, 0.34], [-0.15, 0.5, 2.5, 0.1]],
    bridge: [0.13, 0.45, 9, 0.08],
    funnels: [[0.03, 2.2, 9], [-0.07, 2.2, 8.5]],
    masts: [[0.11, 22], [-0.14, 16]],
  },
  heavyCruiser: {
    blocks: [[0.02, 0.6, 4.2, 0.32], [-0.17, 0.48, 2.8, 0.09]],
    bridge: [0.12, 0.5, 11, 0.08],
    funnels: [[0.0, 2.6, 9.5]],
    masts: [[0.09, 25], [-0.13, 18]],
  },
  battleship: {
    blocks: [[0.0, 0.62, 5, 0.33], [-0.16, 0.45, 3.5, 0.08]],
    bridge: [0.11, 0.42, 18, 0.07],
    funnels: [[-0.02, 3.6, 11]],
    masts: [[0.11, 32], [-0.12, 24]],
  },
  submarine: {
    blocks: [],
    bridge: [0.08, 0.45, 3.4, 0.14],
    funnels: [],
    masts: [[0.09, 7]],
  },
  carrier: {
    blocks: [],
    bridge: [0.05, 0.12, 12, 0.12],
    funnels: [[-0.05, 3, 8]],
    masts: [[0.06, 22]],
  },
};

function gunTurret(spec: ShipClassSpec, mount: MountSpec, color: number): { geo: THREE.BufferGeometry; barrels: THREE.BufferGeometry; muzzle: THREE.Vector3 } {
  const w = spec.weapons[mount.group] as GunSpec;
  const cal = w.caliber;
  const tb = new GeoBuilder();
  const width = Math.max(2.2, (cal / 1000) * 6 * mount.barrels + 2.2);
  const len = width * 1.1;
  const h = Math.max(1.6, cal / 120);
  tb.cylinder(0, h * 0.1, 0, width * 0.42, width * 0.42, h * 0.2, 10, shade(color, 0.8));
  tb.box(0, h * 0.6, 0.05 * len, width, h * 0.8, len, color, 0, shade(color, 1.1));
  // schräge Front
  tb.box(0, h * 0.55, -len * 0.5, width * 0.9, h * 0.7, len * 0.12, shade(color, 0.95));
  const bb = new GeoBuilder();
  const barrelLen = Math.max(3, (cal / 1000) * 48);
  const r = Math.max(0.12, (cal / 1000) * 0.55);
  const spacing = Math.max(0.7, (cal / 1000) * 4.5);
  for (let i = 0; i < mount.barrels; i++) {
    const x = (i - (mount.barrels - 1) / 2) * spacing;
    bb.tube(x, 0, -len * 0.45, r, barrelLen, 6, DARK);
  }
  return { geo: tb.build(), barrels: bb.build(), muzzle: new THREE.Vector3(0, 0, -len * 0.45 - barrelLen) };
}

function torpedoMount(mount: MountSpec): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.cylinder(0, 0.3, 0, 1.2, 1.2, 0.6, 8, DARK);
  for (let i = 0; i < mount.barrels; i++) {
    const x = (i - (mount.barrels - 1) / 2) * 0.7;
    g.tube(x, 0.9, 3, 0.3, 7, 6, 0x50565c);
  }
  return g.build();
}

export function buildShipModel(spec: ShipClassSpec, nation: NationSpec, playerColor: number): ShipModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const mat = shipMaterial();
  const g = new GeoBuilder();
  const L = spec.length, B = spec.beam;
  const isCarrier = spec.id === 'carrier';
  const isSub = spec.id === 'submarine';
  const deckH = isCarrier ? 9 : spec.freeboard;
  buildHull(g, spec, nation, deckH);
  const sup = nation.superstructure;
  const layout = LAYOUTS[spec.id];

  for (const [zf, wf, h, lf] of layout.blocks) {
    g.box(0, deckH + h / 2, -zf * L, B * wf, h, L * lf, sup, 0, shade(nation.deck, 0.95));
  }
  // Brücke
  const [bz, bw, bh, bl] = layout.bridge;
  const bridgeX = isCarrier ? B * 0.42 : 0;
  const bridgeBase = isCarrier ? spec.freeboard + 1 : deckH;
  if (isSub) {
    g.box(0, deckH + bh / 2, -bz * L, B * bw, bh, L * bl, sup);
  } else {
    g.box(bridgeX, bridgeBase + bh * 0.35, -bz * L, B * bw, bh * 0.7, L * bl, sup);
    g.box(bridgeX, bridgeBase + bh * 0.8, -bz * L - L * bl * 0.1, B * bw * 0.8, bh * 0.25, L * bl * 0.7, shade(sup, 0.9));
    g.box(bridgeX, bridgeBase + bh * 0.97, -bz * L - L * bl * 0.15, B * bw * 0.5, bh * 0.1, L * bl * 0.4, BLACK);
  }
  // Flugdeck des Trägers
  if (isCarrier) {
    g.box(0, deckH + 3, 0, B * 0.75, 6, L * 0.8, sup);
    g.box(0, spec.freeboard + 0.4, -L * 0.03, B * 1.05, 0.8, L * 0.98, 0x5c5248, 0, 0x6d6152);
    // Mittellinie
    g.box(0, spec.freeboard + 0.85, -L * 0.03, 0.6, 0.05, L * 0.9, 0xd8d2c4);
  }
  // Schornsteine
  const funnelTops: THREE.Vector3[] = [];
  for (const [fz, r, h] of layout.funnels) {
    const fx = isCarrier ? B * 0.42 : 0;
    const base = isCarrier ? spec.freeboard + 1 : deckH + 2;
    g.cylinder(fx, base + h / 2, -fz * L, r, r * 0.95, h, 8, sup, 1.4);
    g.cylinder(fx, base + h + 0.4, -fz * L, r * 0.98, r * 0.98, 0.8, 8, playerColor, 1.4);
    g.cylinder(fx, base + h + 1.0, -fz * L, r * 0.98, r * 0.98, 0.4, 8, BLACK, 1.4);
    funnelTops.push(new THREE.Vector3(fx, base + h + 1.2, -fz * L));
  }
  // Masten
  for (const [mz, h] of layout.masts) {
    const mx = isCarrier ? B * 0.42 : 0;
    const base = isCarrier ? spec.freeboard + 1 : deckH;
    g.cylinder(mx, base + h / 2, -mz * L, 0.35, 0.18, h, 5, DARK);
    g.box(mx, base + h * 0.8, -mz * L, B * 0.35, 0.25, 0.25, DARK);
  }
  // Wasserbombenablaufgestelle
  for (const m of spec.mounts) {
    if (m.group === 'depthCharge') {
      for (const side of [-1, 1]) g.box(side * B * 0.3, deckH + 0.6, L * 0.47, 1, 1.2, 4, DARK);
    }
  }

  const hullMesh = new THREE.Mesh(g.build(), mat);
  body.add(hullMesh);

  // Türme und Torpedorohre als eigene, drehbare Objekte
  const turrets: TurretRig[] = [];
  const disposables: THREE.BufferGeometry[] = [hullMesh.geometry];
  spec.mounts.forEach((mount, mountIndex) => {
    if (mount.group === 'depthCharge') return;
    if (isSub && mount.group === 'torpedo') return; // Bug-/Heckrohre unsichtbar im Rumpf
    const yaw = new THREE.Group();
    const pitch = new THREE.Group();
    yaw.add(pitch);
    yaw.position.set(mount.y * B, Math.max(mount.z, deckH * 0.9), -mount.x * L);
    yaw.rotation.y = (-mount.facing * Math.PI) / 180;
    let muzzle = new THREE.Vector3(0, 0, -4);
    if (mount.group === 'torpedo') {
      const geo = torpedoMount(mount);
      disposables.push(geo);
      yaw.add(new THREE.Mesh(geo, mat));
    } else {
      const t = gunTurret(spec, mount, shade(sup, 0.92));
      disposables.push(t.geo, t.barrels);
      yaw.add(new THREE.Mesh(t.geo, mat));
      const h = Math.max(1.6, (spec.weapons[mount.group] as GunSpec).caliber / 120);
      pitch.position.set(0, h * 0.55, 0);
      pitch.add(new THREE.Mesh(t.barrels, mat));
      muzzle = t.muzzle;
    }
    body.add(yaw);
    turrets.push({ mountIndex, mount, yaw, pitch, muzzle });
  });

  // Markierungsring in Spielerfarbe (auf dem Wasser)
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
    funnelTops,
    marker,
    dispose() {
      for (const d of disposables) d.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    },
  };
}
