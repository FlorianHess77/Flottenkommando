import * as THREE from 'three';
import { SHIP_CLASSES, SHIP_CLASS_ORDER, type ShipClassId } from '../core/config/ships';
import { NATIONS, PLAYER_COLORS, NATION_ORDER, type NationId } from '../core/config/nations';
import {
  TELEGRAPH_LABEL, TELEGRAPH_ORDER, stepMotion, type MotionOrders, type MotionState, type Telegraph,
} from '../core/kinematics';
import { SIM_DT, headingToDegrees, msToKnots } from '../core/units';
import type { Engine } from '../render/engine';
import { ShipView, toWorld } from '../render/shipView';
import { button, el } from '../ui/dom';
import type { Screen } from './screen';

/**
 * Meilenstein 1: Testfahrt mit einem frei steuerbaren Schiff (Echtzeit).
 * Nutzt bereits die deterministische Fahrdynamik der Spiellogik.
 */
export class Sandbox implements Screen {
  private classId: ShipClassId = 'destroyer';
  private nationId: NationId = 'km';
  private state: MotionState = { x: 0, y: 0, heading: 0, speed: 0, rudder: 0 };
  private orders: MotionOrders = { telegraph: 'half', helm: { mode: 'rudder', rudder: 0 } };
  private view: ShipView;
  private acc = 0;
  private timeScale = 1;
  private following = true;
  private readonly root: HTMLElement;
  private readonly info = el('div', { class: 'panel info' });
  private readonly telegraphBtns = new Map<Telegraph, HTMLButtonElement>();
  private readonly rudderBtns = new Map<number, HTMLButtonElement>();
  private readonly followBtn: HTMLButtonElement;
  private readonly scaleBtn: HTMLButtonElement;
  private toastEl: HTMLElement | null = null;
  private toastTimer = 0;

  constructor(private readonly engine: Engine, ui: HTMLElement, private readonly openSettings: () => void, private readonly exit: () => void) {
    engine.prewarm();
    this.view = this.createView();
    this.engine.rig.setTarget(this.view.position, true);
    this.engine.rig.onDoubleTap = (x, y) => this.pick(x, y);
    this.engine.rig.onManualPan = () => { this.following = false; this.updateButtons(); };

    this.followBtn = button('Folgen', () => { this.following = !this.following; if (this.following) this.engine.rig.focus(this.view.position); this.updateButtons(); }, 'small');
    this.scaleBtn = button('×1', () => { this.timeScale = this.timeScale === 1 ? 4 : this.timeScale === 4 ? 10 : 1; this.updateButtons(); }, 'small');

    const classRow = el('div', { class: 'row' }, ...SHIP_CLASS_ORDER.map((id) =>
      button(SHIP_CLASSES[id].name.replace('Leichter ', 'L. ').replace('Schwerer ', 'S. '), () => this.switchShip(id, this.nationId), 'small')));
    const nationRow = el('div', { class: 'row' }, ...NATION_ORDER.map((id) =>
      button(NATIONS[id].short, () => this.switchShip(this.classId, id), 'small')));

    const telegraph = el('div', { class: 'col' }, ...TELEGRAPH_ORDER.slice().reverse().map((t) => {
      const b = button(TELEGRAPH_LABEL[t], () => { this.orders.telegraph = t; this.updateButtons(); }, 'small');
      this.telegraphBtns.set(t, b);
      return b;
    }));
    const rudderValues: [number, string][] = [[-1, '◀◀ Bb'], [-0.5, '◀ Bb'], [0, 'Mitte'], [0.5, 'Stb ▶'], [1, 'Stb ▶▶']];
    const rudder = el('div', { class: 'row' }, ...rudderValues.map(([v, l]) => {
      const b = button(l, () => { this.orders.helm = { mode: 'rudder', rudder: v }; this.updateButtons(); }, 'small');
      this.rudderBtns.set(v, b);
      return b;
    }));

    const selector = el('div', { class: 'panel col', style: 'align-items:flex-end;display:none' },
      el('div', { class: 'label', text: 'Testfahrt – Schiff wählen' }), classRow, nationRow);
    const telegraphPanel = el('div', { class: 'panel col telegraph' }, el('div', { class: 'label', text: 'Fahrt' }), telegraph);
    this.root = el('div', {},
      el('div', { class: 'hud-top-left col' }, this.info),
      el('div', { class: 'hud-top-right col', style: 'align-items:flex-end' },
        el('div', { class: 'row' },
          button('Schiff', () => { selector.style.display = selector.style.display === 'none' ? 'flex' : 'none'; }, 'small'),
          button('Karte', () => { this.engine.rig.toggleOverview(); if (!this.engine.rig.isOverview && this.following) this.engine.rig.focus(this.view.position); }, 'small'),
          this.followBtn, this.scaleBtn, button('⚙', () => this.openSettings(), 'small'), button('✕', () => this.exit(), 'small')),
        selector),
      el('div', { class: 'hud-bottom-right' }, telegraphPanel),
      el('div', { class: 'hud-bottom-center' }, el('div', { class: 'panel row' }, el('div', { class: 'label', text: 'Ruder' }), rudder)),
    );
    ui.append(this.root);
    this.updateButtons();
  }

  private createView(): ShipView {
    const spec = SHIP_CLASSES[this.classId];
    const nation = NATIONS[this.nationId];
    return new ShipView(spec, nation, PLAYER_COLORS[0]!.hex, this.engine);
  }

  private switchShip(id: ShipClassId, nation: NationId): void {
    this.view.dispose();
    this.classId = id;
    this.nationId = nation;
    this.view = this.createView();
    const spec = SHIP_CLASSES[id];
    this.engine.rig.focus(this.view.position, Math.max(220, spec.length * 2));
    this.toast(`${NATIONS[nation].name}: ${spec.name}`);
  }

  private pick(cx: number, cy: number): void {
    const rect = this.engine.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.engine.rig.camera);
    const hits = ray.intersectObject(this.view.model.root, true);
    if (hits.length > 0) {
      this.following = true;
      this.engine.rig.focus(this.view.position, Math.max(250, this.view.spec.length * 2.6));
      this.updateButtons();
    }
  }

  private updateButtons(): void {
    for (const [t, b] of this.telegraphBtns) b.classList.toggle('active', t === this.orders.telegraph);
    const r = this.orders.helm.mode === 'rudder' ? this.orders.helm.rudder : NaN;
    for (const [v, b] of this.rudderBtns) b.classList.toggle('active', v === r);
    this.followBtn.classList.toggle('active', this.following);
    this.scaleBtn.textContent = `×${this.timeScale}`;
  }

  toast(text: string): void {
    this.toastEl?.remove();
    this.toastEl = el('div', { class: 'toast', text });
    this.root.append(this.toastEl);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl?.remove(), 2200);
  }

  update(dt: number): void {
    const spec = SHIP_CLASSES[this.classId];
    this.acc += dt * this.timeScale;
    let edge = false;
    while (this.acc >= SIM_DT) {
      const r = stepMotion(this.state, this.orders, spec, SIM_DT);
      this.state = r.state;
      edge ||= r.hitEdge;
      this.acc -= SIM_DT;
    }
    if (edge) this.toast('Kartenrand erreicht – Schiff gestoppt');
    this.view.update(this.state, dt, this.engine.time);
    this.engine.markers.set('ship', PLAYER_COLORS[0]!.hex, 'ship', this.view.position, this.state.heading);
    if (this.following && !this.engine.rig.isOverview) {
      this.engine.rig.follow = toWorld(this.state.x, this.state.y, new THREE.Vector3());
    } else {
      this.engine.rig.follow = null;
    }
    // Türme leicht hin- und herschwenken als Lebenszeichen
    const t = this.engine.time;
    for (const tr of this.view.model.turrets) {
      tr.yaw.rotation.y = (-tr.mount.facing * Math.PI) / 180 + Math.sin(t * 0.3 + tr.mountIndex) * 0.4;
      tr.pitch.rotation.x = 0.05 + Math.max(0, Math.sin(t * 0.2 + tr.mountIndex)) * 0.25;
    }
    this.info.replaceChildren(
      el('h3', { text: NATIONS[this.nationId].shipNames[this.classId][0] ?? spec.name }),
      el('div', { class: 'sub', text: `${spec.name} · ${spec.displacement.toLocaleString('de-DE')} t · ${spec.points} Punkte` }),
      el('table', {},
        row('Fahrt', `${msToKnots(this.state.speed).toFixed(1)} kn (${TELEGRAPH_LABEL[this.orders.telegraph]})`),
        row('Kurs', `${headingToDegrees(this.state.heading).toString().padStart(3, '0')}°`),
        row('Ruder', rudderText(this.state.rudder)),
        row('Position', `${(this.state.x / 1000).toFixed(2)} / ${(this.state.y / 1000).toFixed(2)} km`)),
    );
  }

  onBack(): void {
    this.exit();
  }

  dispose(): void {
    this.engine.rig.onDoubleTap = null;
    this.engine.rig.onManualPan = null;
    this.engine.rig.follow = null;
    this.engine.markers.remove('ship');
    this.view.dispose();
    this.root.remove();
  }
}

function row(k: string, v: string): HTMLTableRowElement {
  return el('tr', {}, el('td', { text: k }), el('td', { text: v }));
}

function rudderText(r: number): string {
  const deg = Math.round(Math.abs(r) * 35);
  if (deg === 0) return 'mittschiffs';
  return `${deg}° ${r < 0 ? 'Backbord' : 'Steuerbord'}`;
}
