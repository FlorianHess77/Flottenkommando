import * as THREE from 'three';
import { SHIP_CLASSES, type ShipClassId } from '../core/config/ships';
import { currentPlayer, type GameState, type ShipState } from '../core/state';
import { DEG } from '../core/units';
import type { Engine } from '../render/engine';
import type { WorldView } from '../render/world';
import { SCOPE_BASE_FOV } from '../render/cameraRig';
import { el } from '../ui/dom';

/** Augenhöhe über der Wasserlinie (m) – etwa Brücke bzw. Turm. */
const EYE_HEIGHT: Record<ShipClassId, number> = {
  destroyer: 13,
  lightCruiser: 19,
  heavyCruiser: 23,
  battleship: 30,
  carrier: 27,
  submarine: 6,
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Die beiden Sehkreise: Radius und seitlicher Versatz zur Bildmitte (Pixel). */
function eyepieces(w: number, h: number): { r: number; off: number } {
  const r = Math.min(h * 0.56, w * 0.3);
  return { r, off: r * 0.64 };
}

/** Seitenrichtung mit einer Nachkommastelle. */
function bearingText(b: number): string {
  let d = Math.round(((b / DEG) % 360 + 360) % 360 * 10) / 10;
  if (d >= 360) d -= 360;
  return d.toFixed(1).padStart(5, '0');
}

/**
 * Fernglas-Zielansicht: Blick von der Brücke in Zielrichtung mit Vergrößerung,
 * Strichplatte (Strich = 1/1000 rad) und Entfernungsmesser für das Schiff im Fadenkreuz.
 */
export class Binoculars {
  readonly overlay: HTMLElement;
  private readonly svgEl: SVGSVGElement;
  private readonly reticle: SVGGElement;
  private readonly vignette: SVGGElement;
  private readonly topText = el('div', { class: 'scope-top' });
  private readonly rangeText = el('div', { class: 'scope-range' });
  private readonly eye = new THREE.Vector3();
  private shipId: string;
  private layoutKey = '';

  constructor(private readonly engine: Engine, private readonly world: WorldView, ship: ShipState, bearing: number, parent: HTMLElement) {
    this.shipId = ship.id;
    this.svgEl = svg('svg', { class: 'scope-svg' });
    this.vignette = svg('g', {});
    this.reticle = svg('g', { class: 'scope-reticle' });
    this.svgEl.append(this.vignette, this.reticle);
    this.overlay = el('div', { class: 'scope-overlay' }, this.svgEl, this.topText, this.rangeText,
      el('div', { class: 'scope-help', text: 'Wischen: umsehen · Zwei Finger / Mausrad: Zoom · Tippen: Linie ausrichten' }));
    parent.prepend(this.overlay);
    this.placeEye(ship);
    engine.rig.scope = { eye: this.eye.clone(), bearing, pitch: -0.002, zoom: 8, shownZoom: 8 };
    world.scopeShip = ship.id;
  }

  get bearing(): number {
    return this.engine.rig.scope?.bearing ?? 0;
  }

  setBearing(b: number): void {
    const s = this.engine.rig.scope;
    if (!s) return;
    // Gleichwertige Winkel nicht springen lassen (wrapAngle)
    const d = Math.atan2(Math.sin(b - s.bearing), Math.cos(b - s.bearing));
    if (Math.abs(d) > 1e-7) s.bearing += d;
  }

  /** Glas auf die Peilung `b` (Ziellinie) richten, falls sie außerhalb des Bildes liegt (Schiffswechsel). */
  keepInView(b: number): void {
    const s = this.engine.rig.scope;
    if (!s) return;
    const d = Math.atan2(Math.sin(b - s.bearing), Math.cos(b - s.bearing));
    if (Math.abs(d) > this.engine.rig.scopeHorizontalFov * 0.35) this.setBearing(b);
  }

  /** Peilung der angetippten Bildstelle; null außerhalb der beiden Sehkreise (schwarzer Rand). */
  bearingAt(clientX: number, clientY: number): number | null {
    const w = window.innerWidth, h = window.innerHeight;
    const { r, off } = eyepieces(w, h);
    const dy = clientY - h / 2;
    if (Math.min(Math.hypot(clientX - w / 2 - off, dy), Math.hypot(clientX - w / 2 + off, dy)) > r) return null;
    const cam = this.engine.rig.camera;
    // Das Auge steht genau über dem Ursprung der Linie: Die Blickrichtung ist die Peilung
    const dir = new THREE.Vector3((clientX / w) * 2 - 1, 1 - (clientY / h) * 2, 0.5).unproject(cam).sub(cam.position);
    return Math.atan2(dir.x, -dir.z);
  }

  setShip(ship: ShipState): void {
    this.shipId = ship.id;
    this.world.scopeShip = ship.id;
    this.placeEye(ship);
  }

  private placeEye(ship: ShipState): void {
    const p = this.world.positionOf(ship.id);
    if (p) this.eye.set(p.x, 0, p.z);
    const h = ship.depth > 1 ? 1.5 : EYE_HEIGHT[ship.classId];
    const wave = this.engine.heightAt(this.eye.x, this.eye.z);
    this.eye.y = Math.max(h + wave * 0.6, wave + 2);
  }

  update(state: GameState): void {
    const s = this.engine.rig.scope;
    const ship = state.ships.find((x) => x.id === this.shipId);
    if (!s || !ship) return;
    this.placeEye(ship);
    s.eye.lerp(this.eye, 0.5);
    this.layout(s.shownZoom);
    this.topText.textContent = `Peilung ${bearingText(s.bearing)}° · ${s.shownZoom.toFixed(1)}×`;
    this.rangeText.textContent = this.rangefinder(state, ship, s.bearing);
  }

  /** Entfernungsmesser: nächstes sichtbares fremdes Schiff im Fadenkreuz. */
  private rangefinder(state: GameState, own: ShipState, bearing: number): string {
    const hfov = this.engine.rig.scopeHorizontalFov;
    let best: { ship: ShipState; d: number; off: number } | null = null;
    for (const t of state.ships) {
      if (t.sunk || t.id === own.id || !this.world.isShown(t.id)) continue;
      const dx = t.motion.x - own.motion.x, dy = t.motion.y - own.motion.y;
      const d = Math.hypot(dx, dy);
      const b = Math.atan2(dx, dy);
      const off = Math.abs(Math.atan2(Math.sin(b - bearing), Math.cos(b - bearing)));
      const half = Math.atan2(SHIP_CLASSES[t.classId].length / 2, d) + hfov * 0.02;
      if (off <= half && (!best || off < best.off)) best = { ship: t, d, off };
    }
    if (!best) return 'Entfernungsmesser: kein Ziel im Fadenkreuz';
    const km = Math.round(best.d / 50) * 50 / 1000;
    const tag = best.ship.owner === currentPlayer(state).id ? ' (eigenes)' : '';
    return `${best.ship.name}${tag} · ${km.toFixed(2).replace('.', ',')} km`;
  }

  /** Vignette und Strichplatte neu zeichnen, wenn sich Größe oder Zoom ändern. */
  private layout(zoom: number): void {
    const w = window.innerWidth, h = window.innerHeight;
    const key = `${w}|${h}|${zoom.toFixed(1)}`;
    if (key === this.layoutKey) return;
    const sizeChanged = !this.layoutKey.startsWith(`${w}|${h}|`);
    this.layoutKey = key;
    this.svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const cx = w / 2, cy = h / 2;
    if (sizeChanged) {
      const { r, off } = eyepieces(w, h);
      this.vignette.replaceChildren();
      const defs = svg('defs', {});
      const blur = svg('filter', { id: 'scope-blur', x: '-20%', y: '-20%', width: '140%', height: '140%' });
      blur.append(svg('feGaussianBlur', { stdDeviation: Math.max(4, r * 0.05) }));
      const mask = svg('mask', { id: 'scope-mask' });
      mask.append(svg('rect', { x: 0, y: 0, width: w, height: h, fill: 'white' }));
      const holes = svg('g', { filter: 'url(#scope-blur)' });
      holes.append(svg('circle', { cx: cx - off, cy, r, fill: 'black' }), svg('circle', { cx: cx + off, cy, r, fill: 'black' }));
      mask.append(holes);
      defs.append(blur, mask);
      this.vignette.append(defs, svg('rect', { x: 0, y: 0, width: w, height: h, fill: '#020406', 'fill-opacity': 0.94, mask: 'url(#scope-mask)' }));
    }
    // Strichplatte: Pixel pro Strich (1/1000 rad)
    const fovRad = (SCOPE_BASE_FOV / zoom) * DEG;
    const pxPerMil = (h / (2 * Math.tan(fovRad / 2))) * 0.001;
    let step = 1;
    while (pxPerMil * step < 9) step *= 2;
    const g = this.reticle;
    g.replaceChildren();
    const span = Math.min(w * 0.42, h * 0.75);
    g.append(svg('line', { x1: cx - span, y1: cy, x2: cx - 10, y2: cy }), svg('line', { x1: cx + 10, y1: cy, x2: cx + span, y2: cy }));
    g.append(svg('line', { x1: cx, y1: cy + 10, x2: cx, y2: cy + h * 0.3 }));
    g.append(svg('circle', { cx, cy, r: 3, class: 'dot' }));
    const n = Math.floor(span / (pxPerMil * step));
    for (let i = 1; i <= n; i++) {
      const big = (i * step) % (step * 5) === 0;
      const len = big ? 9 : 5;
      for (const sgn of [-1, 1]) {
        const x = cx + sgn * i * step * pxPerMil;
        g.append(svg('line', { x1: x, y1: cy - len, x2: x, y2: cy + (big ? len : 0) }));
        if (big && sgn > 0) {
          const t = svg('text', { x, y: cy - 13 });
          t.textContent = String(i * step);
          g.append(t);
        }
      }
    }
    // Senkrechte Teilung (Höhe abschätzen)
    for (let i = 1; i * step * pxPerMil < h * 0.3; i++) {
      const y = cy + i * step * pxPerMil;
      g.append(svg('line', { x1: cx - 4, y1: y, x2: cx + 4, y2: y }));
    }
  }

  dispose(): void {
    this.engine.rig.exitScope();
    this.world.scopeShip = null;
    this.overlay.remove();
  }
}
