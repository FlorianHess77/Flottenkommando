import * as THREE from 'three';
import { SHIP_CLASSES, SHIP_CLASS_ORDER, type ShipClassId, type WeaponGroupId } from '../core/config/ships';
import { NATIONS, PLAYER_COLORS, NATION_ORDER, type NationId } from '../core/config/nations';
import { TELEGRAPH_LABEL, TELEGRAPH_ORDER, stepMotion, telegraphSpeed, type MotionState, type Telegraph } from '../core/kinematics';
import { DEG, MAP_HALF, SIM_DT, headingToDegrees, msToKnots, wrapAngle } from '../core/units';
import { createGame } from '../core/setup';
import { initialWeapons, gunSpec, GUN_GROUPS } from '../core/artillery';
import { motionLimits, resolveDamage, SINK_CAUSE_LABEL } from '../core/damage';
import { advanceTorpedoes, isSubmarine, stepDepth } from '../core/underwater';
import type { GameState, ShipState, WeaponGroupState } from '../core/state';
import type { Engine } from '../render/engine';
import { WorldView } from '../render/world';
import { Effects } from '../render/effects';
import { toWorld, type ShipView } from '../render/shipView';
import type { Settings } from '../platform/settings';
import { button, el } from '../ui/dom';
import { FirePanel, impactKey } from './firePanel';
import type { Screen } from './screen';

/** Entfernungen, in denen das Zielschiff erscheinen kann (m). */
const TARGET_DISTANCES = [2000, 5000, 10000, 15000];
const TARGET_SPEEDS: [Telegraph, string][] = [['stop', 'Steht'], ['half', 'Halbe Fahrt'], ['full', 'Volle Fahrt']];
/** Nachladezeit der Wasserbomben in der Schießübung (s) */
const DC_RELOAD = 20;
/** Nachladen in der Schießübung: eine Salve je (GUN_RELOAD / Salven pro Runde) Sekunden */
const GUN_RELOAD = 20;
/** Auswahlkarten: auch auf niedrigen Handys vollständig erreichbar */
const CARD_STYLE = 'max-width:640px;max-height:calc(100% - 24px);overflow-y:auto';

interface TargetConfig {
  classId: ShipClassId;
  nationId: NationId;
  distance: number;
  telegraph: Telegraph;
  submerged: boolean;
}

/**
 * Testfahrt und Schießübung (Echtzeit): ein frei steuerbares Schiff und ein wählbares
 * Zielschiff. Im Modus „Schießen“ gibt es das normale Waffenpanel der Partie, aber mit
 * Echtzeit-Nachladen und unbegrenzter Munition. Das Ziel nimmt echten Schaden und kann sinken.
 * Nutzt dieselbe deterministische Spiellogik und Darstellung wie die Partie.
 */
export class Sandbox implements Screen {
  private classId: ShipClassId = 'destroyer';
  private nationId: NationId = 'km';
  private targetCfg: TargetConfig = { classId: 'heavyCruiser', nationId: 'rn', distance: 5000, telegraph: 'half', submerged: false };
  state: GameState;
  readonly world: WorldView;
  readonly effects: Effects;
  private ownId = '';
  private targetId: string | null = null;
  private mode: 'drive' | 'fire' = 'drive';
  firePanel: FirePanel | null = null;
  private acc = 0;
  private torpAcc = 0;
  private minuteAcc = 0;
  private timeScale = 1;
  private following = true;
  private maxAmmo: Partial<Record<WeaponGroupId, WeaponGroupState>> = {};
  /** Ladefortschritt (s) je Waffengruppe */
  private reload: Partial<Record<WeaponGroupId, number>> = {};
  private hiddenImpacts: ReadonlySet<string> = new Set();
  private targetSunkShown = false;
  private infoTimer = 0;
  private aimTimer = 0;

  private readonly root = el('div', {});
  private readonly status = el('div', { class: 'panel status' });
  private readonly info = el('div', { class: 'panel info compact' });
  private readonly left = el('div', { class: 'hud-info' });
  private readonly right = el('div', { class: 'hud-rightcol' });
  private readonly action = el('div', { class: 'hud-action' });
  private readonly bottom = el('div', { class: 'hud-bar' });
  private readonly tools = el('span', { class: 'row' });
  private readonly toastBox = el('div', { class: 'col', style: 'position:absolute;top:calc(var(--safe-t) + 104px);left:50%;transform:translateX(-50%);align-items:center;pointer-events:none' });
  private readonly telegraphBtns = new Map<Telegraph, HTMLButtonElement>();
  private readonly rudderBtns = new Map<number, HTMLButtonElement>();
  private readonly telegraphPanel: HTMLElement;
  private readonly rudderPanel: HTMLElement;
  private readonly followBtn: HTMLButtonElement;
  private readonly scaleBtn: HTMLButtonElement;
  private readonly modeBtn: HTMLButtonElement;
  private overlay: HTMLElement | null = null;

  constructor(private readonly engine: Engine, ui: HTMLElement, private readonly settings: () => Settings, private readonly openSettings: () => void, private readonly exit: () => void) {
    this.state = this.buildState({ x: 0, y: 0, heading: 0, speed: 0, rudder: 0 }, 'half', 0);
    this.world = new WorldView(engine);
    this.world.sync(this.state);
    this.effects = new Effects(engine, this.root);
    engine.setEnvironment('day', 0, 0, 2, this.state.weather.windFrom);
    engine.prewarm();
    const own = this.ownShip()!;
    this.engine.rig.setTarget(toWorld(own.motion.x, own.motion.y, new THREE.Vector3()), true);
    this.engine.rig.setView(-own.motion.heading + 0.9, 0.35, 900, true);
    this.engine.rig.onTap = (x, y) => this.handleTap(x, y);
    this.engine.rig.onDoubleTap = (x, y) => this.handleDoubleTap(x, y);
    this.engine.rig.onManualPan = () => { this.following = false; this.updateButtons(); };

    this.followBtn = button('Kamera folgt dem Schiff', () => { this.following = !this.following; if (this.following) this.focusOwn(); this.updateButtons(); }, 'small');
    this.scaleBtn = button('Zeitraffer ×1', () => { this.timeScale = this.timeScale === 1 ? 4 : this.timeScale === 4 ? 10 : 1; this.updateButtons(); this.renderStatus(); }, 'small');
    this.modeBtn = button('🎯 Schießen', () => this.setMode(this.mode === 'drive' ? 'fire' : 'drive'), 'small primary');

    const telegraph = el('div', { class: 'col' }, ...TELEGRAPH_ORDER.slice().reverse().map((t) => {
      const b = button(TELEGRAPH_LABEL[t], () => { const s = this.ownShip(); if (s) s.orders = { ...s.orders, telegraph: t }; this.updateButtons(); }, 'small');
      this.telegraphBtns.set(t, b);
      return b;
    }));
    const rudderValues: [number, string][] = [[-1, '◀◀ Bb'], [-0.5, '◀ Bb'], [0, 'Mitte'], [0.5, 'Stb ▶'], [1, 'Stb ▶▶']];
    const rudder = el('div', { class: 'row' }, ...rudderValues.map(([v, l]) => {
      const b = button(l, () => { const s = this.ownShip(); if (s) s.orders = { ...s.orders, helm: { mode: 'rudder', rudder: v } }; this.updateButtons(); }, 'small');
      this.rudderBtns.set(v, b);
      return b;
    }));
    this.telegraphPanel = el('div', { class: 'panel col telegraph' }, el('div', { class: 'label', text: 'Fahrt' }), telegraph);
    this.rudderPanel = el('div', { class: 'panel row' }, el('div', { class: 'label', text: 'Ruder' }), rudder);

    this.root.append(
      el('div', { class: 'hud-top-left' }, this.status),
      this.left, this.right, this.action, this.bottom,
      el('div', { class: 'hud-top-right row' },
        this.tools,
        this.modeBtn,
        button('Schiff', () => this.openShipCard(), 'small'),
        button('Ziel', () => this.openTargetCard(), 'small'),
        button('Karte', () => { this.firePanel?.closeScope(); this.engine.rig.toggleOverview(); if (!this.engine.rig.isOverview) this.focusOwn(); }, 'small'),
        button('☰', () => this.openMenu(), 'small')),
      this.toastBox);
    ui.append(this.root);
    this.setMode('drive');
  }

  // ---- Zustand -----------------------------------------------------------------

  /** Neuer Übungszustand: eigenes Schiff an der gegebenen Stelle, Ziel nach den Einstellungen. */
  private buildState(motion: MotionState, telegraph: Telegraph, rudder: number): GameState {
    const st = createGame({
      players: [
        { name: 'Testfahrt', color: PLAYER_COLORS[0]!.hex, nation: this.nationId, fleet: [this.classId] },
        { name: 'Zielschiff', color: PLAYER_COLORS[1]!.hex, nation: this.targetCfg.nationId, fleet: [this.targetCfg.classId] },
      ],
      seed: (Math.random() * 2 ** 31) >>> 0,
      options: { roundLimit: 0, fogOfWar: false, weather: 'clear', time: 'day' },
    });
    st.weather = { ...st.weather, fog: 0, rain: 0, seaState: 2, windSpeed: 3 };
    st.phase = 'fire';
    st.squadrons = [];
    const own = st.ships.find((s) => s.owner === 0)!;
    own.motion = { ...motion };
    own.orders = { telegraph, helm: { mode: 'rudder', rudder } };
    this.ownId = own.id;
    this.maxAmmo = structuredClone(initialWeapons(SHIP_CLASSES[own.classId]));
    this.reload = {};
    const target = st.ships.find((s) => s.owner === 1)!;
    this.placeTarget(target, own);
    this.targetId = target.id;
    this.targetSunkShown = false;
    return st;
  }

  /** Setzt das Ziel querab (Steuerbord) in der eingestellten Entfernung, Breitseite zum Schützen. */
  private placeTarget(target: ShipState, own: ShipState): void {
    const c = this.targetCfg;
    const b = own.motion.heading + Math.PI / 2;
    const lim = MAP_HALF - 600;
    const x = Math.max(-lim, Math.min(lim, own.motion.x + Math.sin(b) * c.distance));
    const y = Math.max(-lim, Math.min(lim, own.motion.y + Math.cos(b) * c.distance));
    const spec = SHIP_CLASSES[target.classId];
    const sub = isSubmarine(target) && c.submerged;
    target.motion = { x, y, heading: wrapAngle(b + Math.PI / 2), speed: telegraphSpeed(spec, c.telegraph), rudder: 0 };
    target.orders = { telegraph: c.telegraph, helm: { mode: 'rudder', rudder: 0 }, dive: sub ? 'periscope' : 'surface' };
    target.depth = sub ? 12 : 0;
  }

  /** Neues, unbeschädigtes Ziel nach den aktuellen Einstellungen (das alte verschwindet). */
  private respawnTarget(): void {
    this.firePanel?.closeScope();
    const own = this.ownShip();
    if (!own) { this.rebuild(); return; }
    const tmp = this.buildState({ ...own.motion }, own.orders.telegraph, own.orders.helm.mode === 'rudder' ? own.orders.helm.rudder : 0);
    const target = tmp.ships.find((s) => s.owner === 1)!;
    // Eigenes Schiff bleibt wie es ist (ownId und Munition aus dem alten Zustand behalten)
    this.ownId = own.id;
    this.maxAmmo = structuredClone(initialWeapons(SHIP_CLASSES[own.classId]));
    target.id = `s${this.state.nextId++}`;
    this.state.ships = this.state.ships.filter((s) => s.owner === 0);
    this.state.ships.push(target);
    this.state.players[1]!.nation = this.targetCfg.nationId;
    this.state.torpedoes = [];
    this.targetId = target.id;
    this.targetSunkShown = false;
    this.world.sync(this.state);
    this.refreshImpactMarkers();
    this.renderMode();
    this.toast(`Ziel: ${target.name} (${SHIP_CLASSES[target.classId].name}), ${(this.targetCfg.distance / 1000).toFixed(0)} km`);
  }

  /** Alles neu (z. B. nach Schiffswechsel), eigenes Schiff an derselben Stelle. */
  private rebuild(): void {
    const own = this.ownShip();
    const motion = own ? { ...own.motion } : { x: 0, y: 0, heading: 0, speed: 0, rudder: 0 };
    const telegraph = own?.orders.telegraph ?? 'half';
    const rudder = own && own.orders.helm.mode === 'rudder' ? own.orders.helm.rudder : 0;
    this.firePanel?.dispose();
    this.firePanel = null;
    this.state = this.buildState(motion, telegraph, rudder);
    this.world.sync(this.state);
    this.effects.clear();
    this.refreshImpactMarkers();
    this.renderMode();
  }

  /** Übungsregeln: immer Feuerphase des Spielers, keine Siegprüfung, Munition unbegrenzt. */
  private normalize(): void {
    const st = this.state;
    st.phase = 'fire';
    st.current = 0;
    st.winner = null;
    for (const p of st.players) p.eliminated = false;
    const own = this.ownShip();
    if (own) {
      for (const [g, w] of Object.entries(own.weapons) as [WeaponGroupId, WeaponGroupState][]) {
        const max = this.maxAmmo[g];
        if (max) w.ammo = max.ammo;
      }
    }
  }

  private commit(next: GameState): void {
    this.state = next;
    this.normalize();
    this.world.sync(next);
    this.refreshImpactMarkers();
    this.checkTargetSunk();
  }

  private ownShip(): ShipState | null {
    const s = this.state.ships.find((x) => x.id === this.ownId);
    return s && !s.sunk ? s : null;
  }

  private targetShip(): ShipState | null {
    return this.state.ships.find((x) => x.id === this.targetId) ?? null;
  }

  private refreshImpactMarkers(): void {
    this.world.setImpactMarkers(this.state.impacts.filter((m) => m.owner === 0 && !this.hiddenImpacts.has(impactKey(m)))
      .map((m) => ({ x: m.x, y: m.y, hit: m.hit, recent: m.round === this.state.round })));
  }

  private checkTargetSunk(): void {
    const t = this.targetShip();
    if (!t || !t.sunk || this.targetSunkShown) return;
    this.targetSunkShown = true;
    // Sinken ggf. erst beim Granateneinschlag zeigen
    window.setTimeout(() => this.toast(`${t.name} sinkt – ${SINK_CAUSE_LABEL[t.damage.sinkCause ?? 'structure']}. „Ziel“ → neues Ziel`), this.firePanel?.busy ? 4000 : 600);
    this.renderStatus();
  }

  // ---- Bedienung -----------------------------------------------------------------

  private setMode(mode: 'drive' | 'fire'): void {
    this.mode = mode;
    this.renderMode();
  }

  private renderMode(): void {
    this.firePanel?.dispose();
    this.firePanel = null;
    this.left.replaceChildren(this.info);
    this.right.replaceChildren();
    this.bottom.replaceChildren();
    this.action.replaceChildren();
    this.tools.replaceChildren();
    this.modeBtn.textContent = this.mode === 'drive' ? '🎯 Schießen' : '⎈ Fahren';
    this.world.selected = this.ownId;
    if (this.mode === 'drive' || !this.ownShip()) {
      this.right.append(this.telegraphPanel);
      this.bottom.append(this.rudderPanel);
    } else {
      this.firePanel = new FirePanel({
        engine: this.engine,
        world: this.world,
        effects: this.effects,
        getState: () => this.state,
        commit: (s) => this.commit(s),
        selected: () => this.ownId,
        select: () => undefined,
        settings: this.settings,
        toast: (t) => this.toast(t),
        hint: () => undefined,
        left: this.left,
        right: this.right,
        action: this.action,
        bottom: this.bottom,
        infoPanel: () => this.info,
        endTurn: () => undefined,
        gameOver: () => undefined,
        setStatus: () => this.renderStatus(),
        setHiddenImpacts: (keys) => { this.hiddenImpacts = keys; this.refreshImpactMarkers(); },
        hudRoot: this.root,
        tools: this.tools,
        practice: { reloadLeft: (g) => this.reloadLeft(g) },
      });
      const t = this.targetShip();
      if (t && !t.sunk) this.firePanel.tapEnemy(t.id);
    }
    this.updateButtons();
    this.renderStatus();
    this.renderInfo();
  }

  private reloadTime(g: WeaponGroupId): number {
    if (g === 'depthCharge') return DC_RELOAD;
    const own = this.ownShip();
    const gun = own && (g === 'main' || g === 'secondary') ? gunSpec(own, g) : null;
    return gun ? GUN_RELOAD / gun.salvosPerRound : 0;
  }

  private reloadLeft(g: WeaponGroupId): number {
    return Math.max(0, this.reloadTime(g) - (this.reload[g] ?? 0));
  }

  /** Echtzeit-Nachladen: je Ladezeit (20 s / Salven pro Runde) wird eine Salve wieder bereit. */
  private stepReload(dt: number): void {
    const own = this.ownShip();
    if (!own) return;
    let changed = false;
    for (const g of [...GUN_GROUPS, 'depthCharge'] as WeaponGroupId[]) {
      const ws = own.weapons[g];
      if (!ws || ws.salvosFired <= 0) { this.reload[g] = 0; continue; }
      const t = (this.reload[g] ?? 0) + dt;
      const per = this.reloadTime(g);
      if (t >= per) {
        ws.salvosFired = g === 'depthCharge' ? 0 : ws.salvosFired - 1;
        this.reload[g] = 0;
        changed = true;
      } else this.reload[g] = t;
    }
    if (changed) this.firePanel?.refresh();
  }

  private openShipCard(): void {
    const card = el('div', { class: 'card title-card', style: CARD_STYLE },
      el('div', { class: 'dmg-head' }, el('h2', { text: 'Eigenes Schiff' }), button('✕', () => this.setOverlay(null), 'small')),
      el('div', { class: 'label', text: 'Klasse' }),
      el('div', { class: 'row', style: 'flex-wrap:wrap;justify-content:center' }, ...SHIP_CLASS_ORDER.map((id) =>
        button(SHIP_CLASSES[id].name, () => { this.switchShip(id, this.nationId); this.openShipCard(); }, `small ${id === this.classId ? 'active' : ''}`))),
      el('div', { class: 'label', text: 'Nation' }),
      el('div', { class: 'row', style: 'justify-content:center' }, ...NATION_ORDER.map((id) =>
        button(NATIONS[id].name, () => { this.switchShip(this.classId, id); this.openShipCard(); }, `small ${id === this.nationId ? 'active' : ''}`))));
    this.setOverlay(el('div', { class: 'overlay' }, card));
  }

  private openTargetCard(): void {
    const c = this.targetCfg;
    const set = (patch: Partial<TargetConfig>): void => { Object.assign(this.targetCfg, patch); this.openTargetCard(); };
    const sub = SHIP_CLASSES[c.classId].submarine !== undefined;
    const card = el('div', { class: 'card title-card', style: CARD_STYLE },
      el('div', { class: 'dmg-head' }, el('h2', { text: 'Zielschiff' }), button('✕', () => this.setOverlay(null), 'small')),
      el('div', { class: 'label', text: 'Klasse' }),
      el('div', { class: 'row', style: 'flex-wrap:wrap;justify-content:center' }, ...SHIP_CLASS_ORDER.map((id) =>
        button(SHIP_CLASSES[id].name, () => set({ classId: id }), `small ${id === c.classId ? 'active' : ''}`))),
      el('div', { class: 'label', text: 'Nation' }),
      el('div', { class: 'row', style: 'justify-content:center' }, ...NATION_ORDER.map((id) =>
        button(NATIONS[id].name, () => set({ nationId: id }), `small ${id === c.nationId ? 'active' : ''}`))),
      el('div', { class: 'label', text: 'Entfernung (querab an Steuerbord)' }),
      el('div', { class: 'row', style: 'justify-content:center' }, ...TARGET_DISTANCES.map((d) =>
        button(`${d / 1000} km`, () => set({ distance: d }), `small ${d === c.distance ? 'active' : ''}`))),
      el('div', { class: 'label', text: 'Fahrt des Ziels' }),
      el('div', { class: 'row', style: 'justify-content:center' },
        ...TARGET_SPEEDS.map(([t, l]) => button(l, () => set({ telegraph: t }), `small ${t === c.telegraph ? 'active' : ''}`)),
        sub ? button(c.submerged ? 'Getaucht (Sehrohrtiefe)' : 'Aufgetaucht', () => set({ submerged: !c.submerged }), `small ${c.submerged ? 'active' : ''}`) : null),
      el('div', { class: 'row', style: 'justify-content:center;margin-top:10px' },
        button('⟳ Neues Ziel setzen', () => { this.setOverlay(null); this.respawnTarget(); }, 'primary')));
    this.setOverlay(el('div', { class: 'overlay' }, card));
  }

  private openMenu(): void {
    const card = el('div', { class: 'card title-card', style: CARD_STYLE },
      el('div', { class: 'dmg-head' }, el('h2', { text: 'Testfahrt' }), button('✕', () => this.setOverlay(null), 'small')),
      el('div', { class: 'menu-buttons' },
        this.followBtn, this.scaleBtn,
        button('Einstellungen', () => { this.setOverlay(null); this.openSettings(); }),
        button('Testfahrt beenden', () => { this.setOverlay(null); this.exit(); })));
    this.setOverlay(el('div', { class: 'overlay' }, card));
  }

  private setOverlay(o: HTMLElement | null): void {
    this.overlay?.remove();
    this.overlay = o;
    if (o) {
      o.addEventListener('click', (e) => { if (e.target === o) this.setOverlay(null); });
      this.root.append(o);
    }
  }

  /** Eigenes Schiff wechseln (für Tests auch von außen aufrufbar). */
  switchShip(id: ShipClassId, nation: NationId): void {
    this.classId = id;
    this.nationId = nation;
    this.rebuild();
    const spec = SHIP_CLASSES[id];
    this.focusOwn(Math.max(220, spec.length * 2));
    this.toast(`${NATIONS[nation].name}: ${spec.name}`);
  }

  /** Ansicht des eigenen Schiffs (für Tests) */
  get view(): ShipView | null {
    return this.world.shipView(this.ownId);
  }

  private focusOwn(dist?: number): void {
    const pos = this.world.positionOf(this.ownId);
    const own = this.ownShip();
    if (pos && own) this.engine.rig.focus(pos, dist ?? Math.max(450, SHIP_CLASSES[own.classId].length * 3.2));
  }

  private handleTap(x: number, y: number): void {
    if (this.mode !== 'fire' || !this.firePanel) return;
    if (this.firePanel.tapScope(x, y)) return;
    const hit = this.world.pick(x, y);
    if (hit.shipId && hit.shipId !== this.ownId) this.firePanel.tapEnemy(hit.shipId);
    else if (!hit.shipId && hit.water) this.firePanel.tapWater(hit.water);
  }

  private handleDoubleTap(x: number, y: number): void {
    const hit = this.world.pick(x, y);
    if (!hit.shipId) return;
    const pos = this.world.positionOf(hit.shipId);
    const ship = this.state.ships.find((s) => s.id === hit.shipId);
    if (!pos || !ship) return;
    this.following = hit.shipId === this.ownId;
    this.engine.rig.focus(pos, Math.max(300, SHIP_CLASSES[ship.classId].length * 2.6));
    this.updateButtons();
  }

  private updateButtons(): void {
    const own = this.ownShip();
    for (const [t, b] of this.telegraphBtns) b.classList.toggle('active', t === own?.orders.telegraph);
    const r = own && own.orders.helm.mode === 'rudder' ? own.orders.helm.rudder : NaN;
    for (const [v, b] of this.rudderBtns) b.classList.toggle('active', v === r);
    this.followBtn.classList.toggle('active', this.following);
    this.scaleBtn.textContent = `Zeitraffer ×${this.timeScale}`;
  }

  private renderStatus(): void {
    const t = this.targetShip();
    const sunk = t?.sunk ?? false;
    this.status.replaceChildren(
      el('span', { text: this.mode === 'drive' ? 'Testfahrt' : 'Schießübung' }),
      el('span', { class: 'phase', text: `${this.firePanel?.busy ? 'Feuer!' : this.mode === 'drive' ? 'Fahren' : 'Echtzeit'}${this.timeScale > 1 ? ` · ×${this.timeScale}` : ''}` }),
      ...(sunk ? [button('⟳ Neues Ziel', () => this.respawnTarget(), 'tiny')] : []));
  }

  private renderInfo(): void {
    const own = this.state.ships.find((x) => x.id === this.ownId);
    if (!own) return;
    const spec = SHIP_CLASSES[own.classId];
    const m = own.motion;
    const t = this.targetShip();
    const tspec = t ? SHIP_CLASSES[t.classId] : null;
    const pct = t && tspec ? Math.max(0, Math.round((t.structure / tspec.structure) * 100)) : 0;
    const dist = t ? Math.hypot(t.motion.x - m.x, t.motion.y - m.y) : 0;
    const brg = t ? Math.round(((Math.atan2(t.motion.x - m.x, t.motion.y - m.y) / DEG) % 360 + 360) % 360) : 0;
    this.info.replaceChildren(
      el('h3', { text: own.name }),
      el('div', { class: 'sub', text: `${spec.name} · ${spec.displacement.toLocaleString('de-DE')} t` }),
      el('table', {},
        row('Fahrt', `${msToKnots(m.speed).toFixed(1)} kn`),
        row('Kurs', `${headingToDegrees(m.heading).toString().padStart(3, '0')}°`),
        row('Ruder', rudderText(m.rudder)),
        own.sunk ? row('Zustand', 'gesunken – „Schiff“ wählen') : null,
        t ? row('Ziel', t.sunk ? `${t.name} – versenkt` : `${t.name} ${pct} %`) : null,
        t && !t.sunk ? row('', `${(dist / 1000).toFixed(2)} km · ${String(brg).padStart(3, '0')}°`) : null));
  }

  toast(text: string): void {
    const t = el('div', { class: 'toast', style: 'position:static;transform:none;margin-bottom:6px', text });
    this.toastBox.append(t);
    window.setTimeout(() => { t.style.opacity = '0'; }, 2600);
    window.setTimeout(() => t.remove(), 3000);
  }

  // ---- Simulation ----------------------------------------------------------------

  private simulate(dt: number): void {
    const st = this.state;
    this.acc += dt;
    let edge = false;
    while (this.acc >= SIM_DT) {
      this.acc -= SIM_DT;
      for (const s of st.ships) {
        if (s.sunk) continue;
        const r = stepMotion(s.motion, s.orders, SHIP_CLASSES[s.classId], SIM_DT, motionLimits(s));
        s.motion = r.state;
        if (isSubmarine(s)) s.depth = stepDepth(s, SIM_DT);
        if (r.hitEdge && s.id === this.ownId) edge = true;
      }
    }
    if (edge) this.toast('Kartenrand erreicht – Schiff gestoppt');
    this.stepReload(dt);
    // Torpedos laufen in Echtzeit
    this.torpAcc += dt;
    while (this.torpAcc >= 0.5) {
      this.torpAcc -= 0.5;
      if (st.torpedoes.length === 0) continue;
      for (const ev of advanceTorpedoes(st, 0.5)) {
        if (!ev.hit) continue;
        const p = toWorld(ev.toX, ev.toY, new THREE.Vector3());
        this.effects.explosion(p.clone().setY(3), 14, true);
        this.effects.shellHit(p.clone().setY(3), 381, 'he');
        this.effects.splash(p, 380);
        const ship = st.ships.find((s) => s.id === ev.hit);
        if (ship) this.effects.floatingText(p.clone().setY(45), `Torpedotreffer: ${ship.name}!`, ship.id === this.ownId ? 'bad' : 'good');
      }
    }
    // Brände, Wassereinbruch und Schadenskontrolle wirken je Spielminute
    this.minuteAcc += dt;
    if (this.minuteAcc >= 60) {
      this.minuteAcc -= 60;
      resolveDamage(st);
      st.round += 1;
      st.impacts = st.impacts.filter((m) => m.round >= st.round - 1);
      this.refreshImpactMarkers();
    }
    this.normalize();
    this.world.sync(st);
    this.checkTargetSunk();
  }

  update(dt: number): void {
    const busy = this.firePanel?.busy ?? false;
    // Während eine Salve fliegt, steht die Zeit (Treffer sind beim Abfeuern berechnet)
    if (!busy) this.simulate(dt * this.timeScale);
    this.world.update(dt, this.state, 0);
    this.firePanel?.update(dt);
    this.effects.update(dt);
    const rig = this.engine.rig;
    const pos = this.world.positionOf(this.ownId);
    if (this.following && !rig.isOverview && !busy && !rig.scope && pos && this.ownShip()) rig.follow = pos.setY(0);
    else rig.follow = null;
    this.aimTimer += dt;
    if (this.aimTimer > 0.1 && !busy) {
      this.aimTimer = 0;
      this.firePanel?.followShip();
    }
    this.infoTimer += dt;
    if (this.infoTimer > 0.25) {
      this.infoTimer = 0;
      this.renderInfo();
    }
  }

  onBack(): void {
    if (this.overlay) this.setOverlay(null);
    else this.exit();
  }

  dispose(): void {
    this.firePanel?.dispose();
    this.firePanel = null;
    this.effects.dispose();
    this.world.dispose();
    this.engine.rig.onTap = null;
    this.engine.rig.onDoubleTap = null;
    this.engine.rig.onManualPan = null;
    this.engine.rig.follow = null;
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
