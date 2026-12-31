import * as THREE from 'three';
import { SHIP_CLASSES } from '../core/config/ships';
import {
  TELEGRAPH_LABEL, TELEGRAPH_ORDER, simulatePath, type HelmOrder, type MotionOrders,
} from '../core/kinematics';
import { currentPlayer, playerById, shipsOf, type DamageControlFocus, type GameState, type LogEntry, type ShipState } from '../core/state';
import { RuleError, endTurn, executeMovement, setOrders } from '../core/turn';
import { CAPSIZE_LIST_DEG, FOCUS_LABEL, SINK_CAUSE_LABEL, floodFraction, listDegrees, motionLimits, setDamageControlFocus } from '../core/damage';
import { HIT_CLASS_LABEL, hitClass, hitSymbol, hitText, listGauge, repairText, sideView, statusColor, topView, type HitClass } from '../ui/damageDiagram';
import { DEG, headingToDegrees, msToKnots, wrapAngle } from '../core/units';
import type { Engine } from '../render/engine';
import { WorldView } from '../render/world';
import { Effects } from '../render/effects';
import { toWorld } from '../render/shipView';
import { button, el, repeatButton } from '../ui/dom';
import type { Screen } from './screen';
import { FirePanel, impactKey } from './firePanel';
import { HINTS } from '../ui/tutorial';
import { saveSettings } from '../platform/settings';
import { music } from '../platform/music';
import { isSubmarine, type TorpedoHitEvent } from '../core/underwater';
import type { DiveOrder } from '../core/kinematics';
import type { FlightEvent, PlayerId, RoundEvent, TorpedoRunEvent } from '../core/state';
import { weatherText } from '../core/weather';
import { canSee } from '../core/visibility';
import { SQUADRON_LABEL } from '../core/air';
import type { Settings } from '../platform/settings';

export interface GameScreenDeps {
  save: (state: GameState) => Promise<void>;
  settings: () => Settings;
  openSettings: () => void;
  exitToMenu: () => void;
  gameFinished: () => void;
  /** Video-Rückblick der beendeten Partie öffnen */
  replay: (state: GameState) => void;
}

type UiMode = 'handover' | 'plan' | 'animating' | 'fire' | 'over' | 'cutscene' | 'finale';

/** Dauer der Bewegungsanimation (Echtzeit) für eine Spielminute. */
const MOVE_ANIM_SECONDS = 5;

export function colorCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

/**
 * Spielbildschirm für eine laufende Partie (Hot-Seat). Hält den aktuellen Zustand,
 * ruft die reinen Logikfunktionen auf und speichert nach jeder Aktion.
 */
export class GameScreen implements Screen {
  state: GameState;
  readonly world: WorldView;
  readonly effects: Effects;
  private mode: UiMode = 'handover';
  private selected: string | null = null;
  private readonly root = el('div', {});
  private readonly status = el('div', { class: 'panel status' });
  private readonly left = el('div', { class: 'hud-info' });
  private readonly right = el('div', { class: 'hud-rightcol' });
  private readonly action = el('div', { class: 'hud-action' });
  private readonly bottom = el('div', { class: 'hud-bar' });
  private readonly topRight: HTMLElement;
  private overlay: HTMLElement | null = null;
  private readonly tools = el('span', { class: 'row' });
  /** Erscheint, wenn die Kamera weit weg ist: zurück zum gewählten Schiff */
  private readonly homeBtn = button('⌖ Zum Schiff', () => this.goHome(), 'small primary home-btn');
  private toastBox = el('div', { class: 'col', style: 'position:absolute;top:calc(var(--safe-t) + 104px);left:50%;transform:translateX(-50%);align-items:center;pointer-events:none' });
  private saveTimer = 0;
  private firePanel: FirePanel | null = null;
  private pendingRoundSummary: LogEntry[] = [];
  /** Im Rundenende gesunkene Schiffe, deren Sinken nach der Übergabe gezeigt wird */
  private pendingSinks: string[] = [];
  /** Torpedotreffer während der Fahrt, die beim passenden Animationszeitpunkt gezeigt werden */
  private pendingMoveHits: (TorpedoHitEvent & { t: number })[] = [];

  constructor(private readonly engine: Engine, ui: HTMLElement, state: GameState, private readonly deps: GameScreenDeps) {
    this.state = state;
    this.world = new WorldView(engine);
    this.world.sync(state);
    this.effects = new Effects(engine, this.root);
    this.topRight = el('div', { class: 'hud-top-right row' },
      this.tools,
      button('Karte', () => { this.firePanel?.closeScope(); if (this.engine.rig.isOverview) this.goHome(); else this.engine.rig.toggleOverview(); }, 'small'),
      button('☰', () => this.openPauseMenu(), 'small'));
    this.homeBtn.style.display = 'none';
    this.root.append(
      el('div', { class: 'hud-top-left' }, this.status),
      this.homeBtn, this.left, this.right, this.action, this.bottom, this.topRight, this.toastBox);
    ui.append(this.root);
    engine.rig.onTap = (x, y) => this.handleTap(x, y);
    engine.rig.onDoubleTap = (x, y) => this.handleDoubleTap(x, y);
    engine.rig.onManualPan = null;
    this.applyWeather();
    engine.prewarm();
    if (state.phase === 'gameOver') this.showGameOver(true);
    else this.showHandover();
  }

  private weatherKey = '';

  /** Himmel, Licht, Nebel und Seegang an das Wetter der Partie anpassen (nur bei Änderung). */
  private applyWeather(): void {
    const w = this.state.weather;
    const key = `${w.time}|${w.fog.toFixed(2)}|${w.rain.toFixed(2)}|${w.seaState}|${w.windFrom.toFixed(2)}`;
    if (key === this.weatherKey) return;
    this.weatherKey = key;
    this.engine.setEnvironment(w.time, w.fog, w.rain, w.seaState, w.windFrom);
  }

  // ---- Zustand & Speichern --------------------------------------------------

  private hiddenImpacts: ReadonlySet<string> = new Set();

  private commit(next: GameState, immediate = true): void {
    this.state = next;
    this.world.sync(next);
    this.refreshImpactMarkers();
    window.clearTimeout(this.saveTimer);
    const doSave = (): void => {
      this.deps.save(this.state).catch(() => this.toast('Speichern fehlgeschlagen'));
    };
    if (immediate) doSave();
    else this.saveTimer = window.setTimeout(doSave, 250);
  }

  /** Einschlagsmarkierungen des aktiven Spielers (nicht während der Übergabe). */
  private refreshImpactMarkers(): void {
    if (this.mode === 'handover' || this.mode === 'over') {
      this.world.setImpactMarkers([]);
      return;
    }
    const me = this.me;
    this.world.setImpactMarkers(this.state.impacts.filter((m) => m.owner === me && !this.hiddenImpacts.has(impactKey(m)))
      .map((m) => ({ x: m.x, y: m.y, hit: m.hit, recent: m.round === this.state.round })));
  }

  private get me(): number {
    return currentPlayer(this.state).id;
  }

  private ownShips(): ShipState[] {
    return shipsOf(this.state, this.me);
  }

  private selectedShip(): ShipState | null {
    const s = this.state.ships.find((x) => x.id === this.selected);
    return s && !s.sunk ? s : null;
  }

  // ---- Übergabe ------------------------------------------------------------

  private showHandover(): void {
    this.mode = 'handover';
    music.setMood('calm');
    this.applyWeather();
    this.clearHud();
    // Meldungen des vorigen Spielers nicht an den nächsten weitergeben
    this.toastBox.replaceChildren();
    this.hintBox?.remove();
    this.hintBox = null;
    this.world.clearPreviews();
    this.effects.clear();
    this.refreshImpactMarkers();
    const p = currentPlayer(this.state);
    const summary = this.pendingRoundSummary;
    this.pendingRoundSummary = [];
    const card = el('div', { class: 'card title-card', style: 'min-width:320px' },
      el('div', { class: 'label', text: `Runde ${this.state.round}${this.state.options.roundLimit ? ` von ${this.state.options.roundLimit}` : ''}` }),
      el('p', { text: 'Gib das Gerät an', style: 'margin:10px 0 0' }),
      el('div', { class: 'handover-name' }, el('span', { class: 'dot', style: `background:${colorCss(p.color)};width:18px;height:18px` }), p.name),
      summary.length > 0 ? el('div', {}, el('div', { class: 'label', text: 'Rundenende' }),
        el('ul', { class: 'log-list' }, ...summary.map((l) => el('li', { text: l.text })))) : null,
      button(`Ich bin ${p.name} – los geht's`, () => this.beginTurn(), 'primary big-action'),
    );
    this.setOverlay(el('div', { class: 'overlay opaque' }, card));
  }

  private beginTurn(): void {
    this.mode = 'plan';
    this.setOverlay(null);
    this.refreshImpactMarkers();
    const sinking = this.pendingSinks[0];
    this.showRoundEndEvents();
    const own = this.ownShips();
    this.selected = own[0]?.id ?? null;
    const sel = this.selectedShip();
    if (sel) {
      const pos = toWorld(sel.motion.x, sel.motion.y, new THREE.Vector3());
      this.engine.rig.setTarget(pos, true);
      this.engine.rig.setView(-sel.motion.heading + 0.5, 0.42, Math.max(450, SHIP_CLASSES[sel.classId].length * 3.2), true);
    }
    // Im Rundenende gesunkenes Schiff zeigen
    const sinkPos = sinking ? this.world.positionOf(sinking) : null;
    if (sinkPos && sinking) {
      const spec = SHIP_CLASSES[this.state.ships.find((x) => x.id === sinking)!.classId];
      this.engine.rig.setTarget(sinkPos, true);
      this.engine.rig.setView(this.engine.rig.yaw + 0.6, 0.3, Math.max(350, spec.length * 2.8), true);
    }
    if (this.state.phase === 'move') this.enterPlan();
    else this.enterFire();
  }

  // ---- Zwischensequenz Rundenende ------------------------------------------

  private cutsceneSkip = false;
  /** Wer während der Zwischensequenz am Gerät ist (der Spieler, der die Runde beendet hat) */
  private cutsceneViewer: PlayerId = 0;

  /**
   * Eigene Zwischensequenz nach dem Rundenende (vor der Übergabe): Torpedoläufe mit
   * Torpedokamera, danach Luftangriffe. Bei Nebel des Krieges nur, was ohnehin alle
   * merken (Treffer und Luftangriffe) und die eigenen Torpedos des Spielers am Gerät, damit
   * niemand fremde Fehlschüsse sieht. Torpedoläufe erscheinen nur hier.
   */
  private async playCutscene(events: RoundEvent[]): Promise<void> {
    const fog = this.state.options.fogOfWar !== false;
    // Mit Nebel: Treffer (bemerkt jeder) und alle eigenen Torpedos des Spielers am Gerät
    const runs = events.filter((e): e is TorpedoRunEvent => e.kind === 'torpedoRun' && (!fog || e.hit !== null || e.owner === this.cutsceneViewer));
    const flights = events.filter((e): e is FlightEvent => e.kind === 'flight' && (!fog || e.attack !== null));
    if (runs.length === 0 && flights.length === 0) return;
    this.mode = 'cutscene';
    music.setMood('battle');
    this.cutsceneSkip = false;
    // Getroffene Schiffe sind für alle sichtbar (Explosionen bemerkt jeder)
    for (const r of runs) if (r.hit) this.world.revealed.add(r.hit);
    for (const f of flights) if (f.attack?.shipId) this.world.revealed.add(f.attack.shipId);
    this.world.torpedoes.publicReplay = true;
    this.world.aircraft.publicReplay = true;
    this.hint('cutscene');
    this.setOverlay(null);
    this.topRight.style.visibility = 'hidden';
    this.clearHud();
    this.toastBox.replaceChildren();
    this.world.clearPreviews();
    this.status.replaceChildren(el('span', { text: `Rundenende ${this.state.round - 1}` }), el('span', { class: 'phase', text: 'Torpedos und Flugzeuge' }));
    this.action.replaceChildren(button('Überspringen ⏭', () => {
      this.cutsceneSkip = true;
      this.cutsceneCam = null;
      this.world.torpedoes.finishReplay();
      this.world.aircraft.finishReplay();
    }, 'big-action'));
    // Torpedos derselben Salve (gleicher Abschusspunkt) zusammen zeigen, Salven nacheinander
    const groups: TorpedoRunEvent[][] = [];
    for (const r of runs) {
      const g = groups.find((q) => q[0]!.owner === r.owner && Math.hypot(q[0]!.fromX - r.fromX, q[0]!.fromY - r.fromY) < 600);
      if (g) g.push(r); else groups.push([r]);
    }
    groups.sort((a, b) => Number(b.some((r) => r.hit)) - Number(a.some((r) => r.hit)));
    const shown = groups.slice(0, 4);
    if (groups.length > 4) shown[3] = groups.slice(3).flat();
    for (const g of shown) {
      if (this.cutsceneSkip) { this.world.torpedoes.finishReplay(); break; }
      const len = Math.max(...g.map((r) => Math.hypot(r.toX - r.fromX, r.toY - r.fromY)));
      const duration = Math.min(12, Math.max(5, len / 220));
      this.renderStatusCutscene('Torpedokamera');
      this.cutsceneCam = { kind: 'torpedo', runs: g, t: 0, duration, x: 0, y: 0 };
      await this.world.torpedoes.playRuns(g, duration, (run) => this.torpedoImpact(run.toX, run.toY, run.hit));
      // Einschlag kurz zeigen
      if (!this.cutsceneSkip) await this.wait(g.some((r) => r.hit) ? 1600 : 500);
    }
    if (flights.length > 0 && !this.cutsceneSkip) {
      this.renderStatusCutscene('Luftangriffe');
      const focus = flights.find((f) => f.attack) ?? flights[0]!;
      this.cutsceneCam = { kind: 'air', flight: focus, t: 0, duration: 5, x: 0, y: 0 };
      await this.world.aircraft.playFlights(flights, 5,
        (f) => this.airStrike(f),
        (_f, x, y) => this.effects.floatingText(new THREE.Vector3(x, 450, -y), 'Luftkampf!', 'info', 2));
      if (!this.cutsceneSkip) await this.wait(1500);
    }
    this.cutsceneCam = null;
    this.effects.clear();
    this.world.revealed.clear();
    this.world.torpedoes.publicReplay = false;
    this.world.aircraft.publicReplay = false;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => window.setTimeout(r, ms));
  }

  private renderStatusCutscene(what: string): void {
    this.status.replaceChildren(el('span', { text: `Rundenende ${this.state.round - 1}` }), el('span', { class: 'phase', text: what }));
  }

  private cutsceneCam:
    | { kind: 'torpedo'; runs: TorpedoRunEvent[]; t: number; duration: number; x: number; y: number }
    | { kind: 'air'; flight: FlightEvent; t: number; duration: number; x: number; y: number }
    | null = null;

  /** Torpedokamera: tief hinter den laufenden Torpedos mit Blick in Laufrichtung. */
  private updateCutsceneCamera(dt: number): void {
    const c = this.cutsceneCam;
    if (!c) return;
    c.t += dt;
    const f = Math.min(1, c.t / c.duration);
    if (c.kind === 'torpedo') {
      const lead = c.runs.find((r) => r.hit) ?? c.runs[0]!;
      let x = 0, y = 0;
      for (const r of c.runs) { x += r.fromX + (r.toX - r.fromX) * f; y += r.fromY + (r.toY - r.fromY) * f; }
      x /= c.runs.length; y /= c.runs.length;
      const spread = Math.max(...c.runs.map((r) => Math.hypot(r.fromX + (r.toX - r.fromX) * f - x, r.fromY + (r.toY - r.fromY) * f - y)));
      // Hinter den Torpedos, knapp über dem Wasser, Blick in Laufrichtung (etwas voraus)
      const h = lead.heading;
      const ahead = 120 + spread * 0.5;
      const dist = Math.max(110, spread * 1.6 + 90);
      this.engine.rig.setTarget(new THREE.Vector3(x + Math.sin(h) * ahead, 0, -(y + Math.cos(h) * ahead)), true);
      this.engine.rig.setView(-h + 0.12, 0.1 + 0.06 * f, dist + ahead, c.t < dt * 1.5);
    } else {
      const a = c.flight.attack;
      const p = a ? { x: a.x, y: a.y } : { x: c.flight.path[0]![0], y: c.flight.path[0]![1] };
      this.engine.rig.setTarget(new THREE.Vector3(p.x, 0, -p.y), c.t < dt * 1.5);
      this.engine.rig.setView(this.engine.rig.yaw + dt * 0.08, 0.3, 1500, c.t < dt * 1.5);
    }
  }

  private strikeTexts = 0;
  private readonly lastHitText = new Map<string, number>();

  /** Angriff einer Staffel in der Wiedergabe: Abwürfe, Treffer, ggf. Sinken freigeben. */
  private airStrike(f: FlightEvent): void {
    const a = f.attack;
    if (!a) return;
    const ship = a.shipId ? this.state.ships.find((s) => s.id === a.shipId) : null;
    // Nebel des Krieges: fremde Angriffe auf ungesehene Schiffe nicht zeigen
    if (this.mode !== 'cutscene' && ship && f.owner !== this.me && !canSee(this.state, this.me, ship)) {
      this.world.releaseSinking(ship.id);
      return;
    }
    const base = toWorld(a.x, a.y, new THREE.Vector3());
    const len = ship ? SHIP_CLASSES[ship.classId].length : 100;
    for (let i = 0; i < a.drops; i++) {
      const p = base.clone().add(new THREE.Vector3((Math.random() - 0.5) * len, 0, (Math.random() - 0.5) * len));
      window.setTimeout(() => {
        if (i < a.hits) { this.effects.explosion(p.clone().setY(f.type === 'diveBomber' ? 12 : 3), f.type === 'diveBomber' ? 16 : 13, true); this.effects.shellHit(p.clone().setY(f.type === 'diveBomber' ? 12 : 3), 300, 'he'); }
        this.effects.splash(p, f.type === 'diveBomber' ? 260 : 330);
      }, i * 160);
    }
    if (ship) {
      const own = ship.owner === this.me;
      const text = a.hits > 0 ? `${a.hits} ${f.type === 'diveBomber' ? 'Bomben' : 'Lufttorpedo'}treffer: ${ship.name}!` : `${SQUADRON_LABEL[f.type]}: kein Treffer auf ${ship.name}`;
      // Mehrere gleichzeitige Angriffe nacheinander melden, damit sich die Texte nicht überdecken
      const style = this.mode === 'cutscene' ? (a.hits > 0 ? 'info' : 'neutral') : a.hits > 0 ? (own ? 'bad' : 'good') : 'neutral';
      window.setTimeout(() => this.effects.floatingText(base.clone().setY(60), text, style), (this.strikeTexts++ % 4) * 1300);
      window.setTimeout(() => this.world.releaseSinking(ship.id), a.drops * 160 + 300);
    }
  }

  /** Torpedoexplosion an einem Schiff; gibt ein ggf. zurückgehaltenes Sinken frei. */
  private torpedoImpact(x: number, y: number, shipId: string | null): void {
    const hidden = shipId ? this.state.ships.find((s) => s.id === shipId) : null;
    if (this.mode !== 'cutscene' && hidden && !canSee(this.state, this.me, hidden)) {
      this.world.releaseSinking(hidden.id);
      return;
    }
    const p = toWorld(x, y, new THREE.Vector3());
    this.effects.explosion(p.clone().setY(3), 14, true);
    this.effects.shellHit(p.clone().setY(3), 381, 'he');
    this.effects.splash(p, 380);
    const ship = shipId ? this.state.ships.find((s) => s.id === shipId) : null;
    // Mehrere Treffer desselben Torpedofächers nur einmal melden
    const now = performance.now();
    if (ship && now - (this.lastHitText.get(ship.id) ?? -1e9) < 2000) {
      this.world.releaseSinking(ship.id);
      return;
    }
    if (ship) this.lastHitText.set(ship.id, now);
    if (ship) {
      this.effects.floatingText(p.clone().setY(45), `Torpedotreffer: ${ship.name}!`, this.mode === 'cutscene' ? 'info' : ship.owner === this.me ? 'bad' : 'good');
      this.world.releaseSinking(ship.id);
    }
  }

  /** Nach der Übergabe: im Rundenende gesunkene Schiffe zeigen, eigenen Schadensbericht melden. */
  private showRoundEndEvents(torpedoHits: ReadonlySet<string> = new Set()): void {
    for (const id of this.pendingSinks) {
      const ship = this.state.ships.find((x) => x.id === id);
      const pos = this.world.positionOf(id);
      if (ship && pos && ship.damage.sinkCause === 'magazine') {
        this.effects.explosion(pos.clone().setY(8), 45, true);
        this.effects.explosion(pos.clone().setY(30), 30, true);
      }
      // Bei Treffern im Rundenende erst nach der Wiedergabe melden
      if (ship) {
        const msg = `${ship.name} sinkt – ${SINK_CAUSE_LABEL[ship.damage.sinkCause ?? 'structure']}.`;
        if (torpedoHits.has(id)) window.setTimeout(() => { if (this.mode !== 'handover') this.toast(msg); }, 5200);
        else this.toast(msg);
      }
      // Von einem Torpedo versenkt: erst beim Einschlag in der Wiedergabe sinken lassen
      if (!torpedoHits.has(id)) this.world.releaseSinking(id);
    }
    this.pendingSinks = [];
    if (torpedoHits.size === 0) this.world.releaseSinking();
    const me = this.me;
    const report = this.state.log.filter((l) => l.roundEnd && l.player === me && l.round === this.state.round - 1);
    const delay = torpedoHits.size > 0 ? 5200 : 0;
    window.setTimeout(() => { if (this.mode !== 'handover') for (const l of report.slice(-4)) this.toast(l.text); }, delay);
  }

  // ---- Bewegungsplanung ----------------------------------------------------

  private enterPlan(): void {
    this.mode = 'plan';
    music.setMood('tension');
    this.hint('plan');
    this.world.selected = this.selected;
    this.renderStatus('Bewegung planen');
    this.renderPlanHud();
    this.updatePreviews();
  }

  private renderStatus(phase: string): void {
    const p = currentPlayer(this.state);
    this.status.replaceChildren(
      el('span', { text: `Runde ${this.state.round}` }), ' · ',
      el('span', { class: 'dot', style: `background:${colorCss(p.color)}` }), p.name,
      el('span', { class: 'phase', text: phase }),
      el('span', { class: 'weather', text: ` · ${weatherText(this.state.weather)}` }));
  }

  /** Nächstes/vorheriges eigenes Schiff wählen. */
  private cycleShip(dir: number): void {
    const own = this.ownShips();
    if (own.length === 0) return;
    const i = Math.max(0, own.findIndex((s) => s.id === this.selected));
    const next = own[(i + dir + own.length) % own.length]!;
    this.select(next.id, true);
  }

  private renderPlanHud(): void {
    const ship = this.selectedShip();
    this.left.replaceChildren(ship ? this.infoPanel(ship) : el('div'));
    this.action.replaceChildren(button('Ausführen ▶', () => this.execute(), 'primary big-action'));
    if (!ship) {
      this.right.replaceChildren();
      this.bottom.replaceChildren();
      return;
    }
    const orders = ship.orders;
    const telegraph = el('div', { class: 'panel col telegraph' },
      ...TELEGRAPH_ORDER.slice().reverse().map((t) =>
        button(TELEGRAPH_LABEL[t], () => this.changeOrders({ ...orders, telegraph: t }), `small ${orders.telegraph === t ? 'active' : ''}`)));
    this.right.replaceChildren(telegraph);
    // Rauchschirm (Zerstörer)
    const smokePanel = SHIP_CLASSES[ship.classId].smoke ? el('div', { class: 'panel rudder-panel', style: 'gap:6px' },
      el('span', { class: 'label', text: 'Rauch' }),
      button(orders.smoke ? 'Rauch legen: AN' : 'Rauch legen: aus', () => this.changeOrders({ ...orders, smoke: !orders.smoke }), `small ${orders.smoke ? 'active' : ''}`),
      el('span', { class: 'sub', style: 'font-size:12px;color:var(--muted)', text: ship.smokeLeft > 0 ? `Vorrat ${Math.round(ship.smokeLeft)} s` : 'Vorrat leer' })) : null;
    // U-Boot: Tauchbefehl als eigene Leiste über dem Ruder
    const divePanel = isSubmarine(ship) ? el('div', { class: 'panel rudder-panel', style: 'gap:6px' },
      el('span', { class: 'label', text: 'Tauchen' }),
      ...(['surface', 'periscope', 'deep'] as DiveOrder[]).map((dv) =>
        button(DIVE_SHORT[dv], () => this.changeOrders({ ...orders, dive: dv }), `small ${(orders.dive ?? 'surface') === dv ? 'active' : ''}`))) : null;

    // Ruder bzw. Zielkurs in feinen Schritten (kein Schieberegler: Wischen am unteren
    // Bildschirmrand löst auf Android sonst die Systemgeste aus).
    const valueLabel = el('div', { class: 'rudder-value', text: helmText(orders.helm) });
    const step = (fine: number, coarse: number, big: boolean, dir: number): void => {
      const cur = this.selectedShip()?.orders;
      if (!cur) return;
      let helm: HelmOrder;
      if (cur.helm.mode === 'course') {
        helm = { mode: 'course', course: wrapAngle(cur.helm.course + dir * (big ? coarse : fine) * DEG) };
      } else {
        const deg = Math.max(-35, Math.min(35, Math.round(cur.helm.rudder * 35) + dir * (big ? 5 : 1)));
        helm = { mode: 'rudder', rudder: deg / 35 };
      }
      valueLabel.textContent = helmText(helm);
      this.changeOrders({ ...cur, helm }, false);
    };
    if (ship.damage.rudderJam !== null) {
      this.bottom.replaceChildren(...(divePanel ? [divePanel] : []), ...(smokePanel ? [smokePanel] : []), el('div', { class: 'panel rudder-panel' },
        el('span', { class: 'label', text: 'Ruder' }),
        el('div', { class: 'rudder-value', style: 'min-width:0;color:var(--danger)', text: `blockiert: ${helmText({ mode: 'rudder', rudder: ship.damage.rudderJam })}` }),
        el('span', { class: 'sub', style: 'font-size:12px;color:var(--muted)', text: 'Reparatur über 🔧' })));
      return;
    }
    const courseMode = orders.helm.mode === 'course';
    this.bottom.replaceChildren(...(divePanel ? [divePanel] : []), ...(smokePanel ? [smokePanel] : []), el('div', { class: 'panel rudder-panel' },
      courseMode ? null : el('span', { class: 'label', text: 'Ruder' }),
      repeatButton('«', () => step(1, 10, true, -1)),
      repeatButton('‹', () => step(1, 10, false, -1)),
      valueLabel,
      repeatButton('›', () => step(1, 10, false, 1)),
      repeatButton('»', () => step(1, 10, true, 1)),
      courseMode ? null : button('Bb 35', () => this.changeOrders({ ...orders, helm: { mode: 'rudder', rudder: -1 } }), 'small'),
      button(courseMode ? 'Ruder' : 'Mitte', () => this.changeOrders({ ...orders, helm: { mode: 'rudder', rudder: 0 } }), 'small'),
      courseMode ? null : button('Stb 35', () => this.changeOrders({ ...orders, helm: { mode: 'rudder', rudder: 1 } }), 'small')));
  }

  private infoPanel(ship: ShipState): HTMLElement {
    const spec = SHIP_CLASSES[ship.classId];
    const owner = playerById(this.state, ship.owner);
    const pct = Math.round((ship.structure / spec.structure) * 100);
    const m = this.world.displayMotion(ship.id) ?? ship.motion;
    const own = ship.owner === this.me && this.ownShips().length > 1;
    return el('div', { class: 'panel info compact' },
      el('div', { class: 'ship-switch' },
        own ? button('◀', () => this.cycleShip(-1), 'small') : null,
        el('h3', { text: ship.name }),
        own ? button('▶', () => this.cycleShip(1), 'small') : null),
      el('div', { class: 'sub', text: `${spec.name}${owner && owner.id !== this.me ? ` · ${owner.name}` : ''}` }),
      el('table', {},
        tr('Zustand', el('span', {}, el('span', { class: 'bar' }, el('i', { style: `width:${pct}%;background:${pct > 60 ? 'var(--ok)' : pct > 30 ? 'var(--accent)' : 'var(--danger)'}` })), ` ${pct}%`)),
        tr('Fahrt', `${msToKnots(m.speed).toFixed(1)} kn`),
        tr('Kurs', `${pad3(headingToDegrees(m.heading))}°`),
        isSubmarine(ship) && (ship.owner === this.me || ship.depth > 1) ? tr('Tiefe', ship.depth < 1 ? 'aufgetaucht' : `${Math.round(ship.depth)} m`) : null,
        ship.owner === this.me ? tr('Munition', ammoText(ship)) : null,
        tr('Schäden', el('span', { class: 'dmg-row' }, ...damageBadges(ship),
          ship.owner === this.me && this.mode !== 'animating' ? button('🔧', () => this.openDamageCard(ship.id), 'tiny') : null)),
        ship.owner === this.me ? this.sunkRow() : null));
  }

  /** Eigene versenkte Schiffe: Schadensbericht bleibt einsehbar. */
  private sunkRow(): HTMLElement | null {
    if (this.mode === 'animating') return null;
    const sunk = this.state.ships.filter((s) => s.owner === this.me && s.sunk);
    if (sunk.length === 0) return null;
    return tr('Versenkt', el('span', { class: 'dmg-row sunk-list' },
      ...sunk.map((s) => button(`⚓ ${s.name}`, () => this.openDamageCard(s.id), 'tiny'))));
  }

  /** Schadensbericht mit Schiffsdiagramm und Schwerpunkt der Schadenskontrolle. */
  private openDamageCard(shipId: string): void {
    const ship = this.state.ships.find((s) => s.id === shipId);
    // Nach Spielende sind alle Berichte offen (auch die des Gegners), aber nur zum Ansehen
    const over = this.mode === 'over';
    if (!ship || (ship.sunk && ship.owner !== this.me && !over)) return;
    const spec = SHIP_CLASSES[ship.classId];
    const d = ship.damage;
    const sunk = ship.sunk;
    const readOnly = sunk || over;
    const close = (): void => overlay.remove();
    const flood = floodFraction(ship);
    const leakRate = d.leaks.reduce((a, l) => a + l.rate, 0);
    const guns = spec.mounts.map((m, i) => ({ m, i })).filter((x) => x.m.group === 'main' || x.m.group === 'secondary');
    const lost = guns.filter((x) => ship.destroyedMounts.includes(x.i)).length;
    const jammed = guns.filter((x) => ship.jammedMounts.includes(x.i)).length;
    const pct = Math.round((ship.structure / spec.structure) * 100);
    const fireLevel = d.fires.reduce((a, fi) => a + fi.intensity, 0);
    const row = (icon: string, label: string, value: string, level: number): HTMLElement =>
      el('div', { class: 'dmg-stat' },
        el('span', { class: 'dmg-icon', text: icon }),
        el('span', { class: 'dmg-label', text: label }),
        el('span', { class: 'dmg-value', style: `color:${statusColor(level)}`, text: value }));
    const stats = el('div', { class: 'dmg-stats' },
      el('div', { class: 'dmg-stat' },
        el('span', { class: 'dmg-icon', text: '🛡' }),
        el('span', { class: 'dmg-label', text: 'Struktur' }),
        el('span', { class: 'dmg-value' },
          el('span', { class: 'bar wide' }, el('i', { style: `width:${pct}%;background:${statusColor(pct > 60 ? 0 : pct > 30 ? 0.3 : 1)}` })),
          ` ${pct} %`)),
      row('🔥', 'Brände', d.fires.length === 0 ? 'keine' : `${d.fires.length}${d.fires.some((fi) => fi.nearMagazine) ? ' · Munition in Gefahr!' : ''}`, Math.min(1, fireLevel / 3)),
      row('💧', 'Wasser', d.leaks.length === 0 && flood < 0.005 ? 'trocken' : `${Math.round(flood * 100)} %${d.leaks.length ? ` · ${d.leaks.length} Leck${d.leaks.length > 1 ? 's' : ''} (+${Math.round((leakRate / spec.buoyancy) * 100)} %/Rd.)` : ''}`, Math.min(1, flood * 1.6 + (d.leaks.length ? 0.2 : 0))),
      row('⚙', 'Maschine', d.engine <= 0.01 ? 'volle Leistung' : `${Math.round((1 - d.engine) * 100)} % Leistung`, d.engine / 0.8),
      row('⎈', 'Ruder', d.rudderJam === null ? 'klar' : `klemmt: ${helmText({ mode: 'rudder', rudder: d.rudderJam })}`, d.rudderJam === null ? 0 : 1),
      row('🎯', 'Feuerleitung', ship.fireControlPenalty <= 1.01 ? 'intakt' : `+${Math.round((ship.fireControlPenalty - 1) * 100)} % Streuung`, Math.min(1, (ship.fireControlPenalty - 1) / 1.2)),
      row('💥', 'Geschütze', lost + jammed === 0 ? `alle ${guns.length} bereit`
        : [lost ? `${lost} zerstört` : '', jammed ? `${jammed} verklemmt` : ''].filter(Boolean).join(' · ') + ` (von ${guns.length})`,
      guns.length ? Math.min(1, (lost + jammed * 0.6) / guns.length) : 0));
    const setFocus = (fc: DamageControlFocus): void => {
      try {
        this.commit(setDamageControlFocus(this.state, shipId, fc));
      } catch (e) {
        if (e instanceof RuleError) this.toast(e.message); else throw e;
      }
      close();
      this.openDamageCard(shipId);
    };
    const overlay = el('div', { class: 'overlay' }, el('div', { class: 'card damage-card' },
      el('div', { class: 'dmg-head' },
        el('div', {}, el('h2', { text: ship.name }), el('span', { class: 'sub', text: `${spec.name}${playerById(this.state, ship.owner) && ship.owner !== this.me ? ` · ${playerById(this.state, ship.owner)!.name}` : ''} · ${readOnly ? 'Abschlussbericht' : 'Schadensbericht'}` })),
        button('✕', close, 'small')),
      el('div', { class: 'dmg-layout' },
        el('div', { class: 'dmg-left' }, sideView(ship), topView(ship), this.hitLegend(ship)),
        el('div', { class: 'dmg-right' },
          el('div', { class: 'dmg-gauge-wrap' }, listGauge(ship),
            el('span', { class: 'sub', text: `Schlagseite · kentert ab ${CAPSIZE_LIST_DEG}°` })),
          stats)),
      readOnly
        ? el('div', { class: `dmg-dc ${sunk ? 'dmg-sunk' : ''}` },
          el('span', { class: 'label', text: sunk ? '⚓ Versenkt' : 'Überstanden' }),
          el('span', { class: 'dmg-hint', text: sunk ? `${ship.sunkRound !== null ? `Runde ${ship.sunkRound} · ` : ''}${SINK_CAUSE_LABEL[d.sinkCause ?? 'structure']}` : 'Zustand bei Spielende' }))
        : el('div', { class: 'dmg-dc' },
          el('span', { class: 'label', text: 'Schadenskontrolle' }),
          ...(['balanced', 'fires', 'flooding', 'repair'] as const).map((fc) =>
            button(FOCUS_LABEL[fc], () => setFocus(fc), `small ${d.focus === fc ? 'active' : ''}`)),
          el('span', { class: 'dmg-hint', text: FOCUS_HINT[d.focus] })),
      this.hitList(ship)));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    this.root.append(overlay);
  }

  /** Legende mit Anzahl je Trefferart (nur vorkommende Arten). */
  private hitLegend(ship: ShipState): HTMLElement {
    const counts = new Map<HitClass, number>();
    for (const h of ship.damage.hitLog) counts.set(hitClass(h), (counts.get(hitClass(h)) ?? 0) + 1);
    const total = ship.damage.hitLog.length;
    const items = [...counts.entries()].map(([c, n]) => {
      const icon = document.createElement('span');
      icon.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16">${hitSymbol(c, 8, 8, 4.5)}</svg>`;
      return el('span', { class: 'dmg-legend-item' }, icon, `${n}× ${HIT_CLASS_LABEL[c]}`);
    });
    return el('div', { class: 'dmg-legend' },
      el('b', { text: total === 0 ? 'Keine Treffer' : `${total} Treffer` }),
      ...items,
      total > 0 ? el('span', { class: 'dmg-legend-item sub' }, el('span', { class: 'dmg-latest' }), 'letzte Runde') : null);
  }

  /** Vollständige Trefferliste mit Reparaturen, neueste zuerst. */
  private hitList(ship: ShipState): HTMLElement | null {
    const log = ship.damage.hitLog;
    const repairs = ship.damage.repairLog;
    if (log.length === 0 && repairs.length === 0) return null;
    const L = SHIP_CLASSES[ship.classId].length;
    // Reparaturen geschehen am Rundenende, also nach den Treffern derselben Runde
    const entries: ({ t: 'hit'; round: number; i: number } | { t: 'rep'; round: number; i: number })[] = [
      ...log.map((h, i) => ({ t: 'hit' as const, round: h.round, i })),
      ...repairs.map((r, i) => ({ t: 'rep' as const, round: r.round + 0.5, i })),
    ];
    entries.sort((a, b) => a.round - b.round || (a.t === b.t ? a.i - b.i : a.t === 'hit' ? -1 : 1));
    const rows = entries.reverse().map((e) => {
      if (e.t === 'rep') {
        const r = repairs[e.i]!;
        const t = repairText(r);
        return el('tr', { class: 'dmg-repair' },
          el('td', { text: String(r.round) }),
          el('td', { text: '🔧' }),
          el('td', { text: 'Reparatur' }),
          el('td', { text: t.what }),
          el('td', { text: t.effect }),
          el('td', {}),
          el('td', {}));
      }
      const h = log[e.i]!;
      const t = hitText(h, L);
      const by = h.by !== null ? this.state.players.find((p) => p.id === h.by) : null;
      const icon = document.createElement('span');
      icon.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14">${hitSymbol(hitClass(h), 8, 8, 4.2)}</svg>`;
      return el('tr', {},
        el('td', { text: h.round > 0 ? String(h.round) : '–' }),
        el('td', {}, icon),
        el('td', { text: t.weapon }),
        el('td', { text: t.where }),
        el('td', { text: t.effect }),
        el('td', { class: 'num', text: h.damage > 0 ? String(h.damage) : '' }),
        el('td', {}, by ? el('span', { class: 'dot', style: `background:${colorCss(by.color)}` }) : null));
    });
    const title = [log.length ? `${log.length} Treffer` : 'keine Treffer', repairs.length ? `${repairs.length} Reparaturen` : null].filter(Boolean).join(' · ');
    return el('details', { class: 'dmg-hits' },
      el('summary', { text: `Protokoll (${title})` }),
      el('div', { class: 'dmg-hits-scroll' },
        el('table', { class: 'info' },
          el('tr', {}, ...['Rd.', '', 'Art', 'Ort', 'Wirkung', 'Schaden', 'von'].map((x) => el('th', { text: x }))),
          ...rows)));
  }

  private changeOrders(orders: MotionOrders, rerender = true): void {
    const ship = this.selectedShip();
    if (!ship || this.mode !== 'plan') return;
    this.commit(setOrders(this.state, ship.id, orders), false);
    this.updatePreviews();
    if (rerender) this.renderPlanHud();
  }

  private updatePreviews(): void {
    if (this.mode !== 'plan') return;
    const color = currentPlayer(this.state).color;
    for (const s of this.ownShips()) {
      const spec = SHIP_CLASSES[s.classId];
      const lim = motionLimits(s);
      const a = simulatePath(s.motion, s.orders, spec, 60, lim, 1);
      const b = simulatePath(a.final, s.orders, spec, 60, lim, 1);
      this.world.setPreview(s.id, a.samples, b.samples, color, s.id === this.selected);
    }
  }

  private select(id: string, focus: boolean): void {
    this.selected = id;
    this.world.selected = id;
    if (focus) {
      const pos = this.world.positionOf(id);
      const ship = this.selectedShip();
      if (pos && ship) this.engine.rig.focus(pos, Math.max(350, SHIP_CLASSES[ship.classId].length * 3));
    }
    if (this.mode === 'plan') { this.renderPlanHud(); this.updatePreviews(); }
    if (this.mode === 'fire') this.firePanel?.selectShip(id);
  }

  // ---- Tippen ----------------------------------------------------------------

  private handleTap(x: number, y: number): void {
    if (this.mode !== 'plan' && this.mode !== 'fire') return;
    const hit = this.world.pick(x, y);
    // Im Fernglas wechselt Tippen auf ein eigenes Schiff dorthin, alles andere richtet die Linie aus
    const ownHit = this.state.ships.some((s) => s.id === hit.shipId && s.owner === this.me);
    if (this.mode === 'fire' && !ownHit && this.firePanel?.tapScope(x, y)) return;
    if (hit.shipId) {
      const ship = this.state.ships.find((s) => s.id === hit.shipId);
      if (!ship) return;
      if (ship.owner === this.me) this.select(ship.id, false);
      else if (this.mode === 'fire') this.firePanel?.tapEnemy(ship.id);
      else this.toast(`${ship.name} (${SHIP_CLASSES[ship.classId].name}, ${playerById(this.state, ship.owner)?.name ?? ''})`);
      return;
    }
    const contact = hit.water ? this.world.contactAt(this.state, this.me, hit.water.x, hit.water.y) : null;
    if (contact && this.mode === 'plan') {
      const ship = this.state.ships.find((s) => s.id === contact.shipId);
      this.toast(`${ship?.name ?? 'Gegner'}: zuletzt gesehen in Runde ${contact.round}`);
    }
    if (this.mode === 'plan' && hit.water) {
      // Kurs auf den angetippten Punkt
      const ship = this.selectedShip();
      if (!ship) return;
      const course = wrapAngle(Math.atan2(hit.water.x - ship.motion.x, hit.water.y - ship.motion.y));
      this.changeOrders({ ...ship.orders, helm: { mode: 'course', course } });
    } else if (this.mode === 'fire' && hit.water) {
      this.firePanel?.tapWater(hit.water);
    }
  }

  private handleDoubleTap(x: number, y: number): void {
    const hit = this.world.pick(x, y);
    if (!hit.shipId) return;
    const pos = this.world.positionOf(hit.shipId);
    const ship = this.state.ships.find((s) => s.id === hit.shipId);
    if (pos && ship) this.engine.rig.focus(pos, Math.max(300, SHIP_CLASSES[ship.classId].length * 2.6));
  }

  // ---- Ausführen -------------------------------------------------------------

  private execute(): void {
    if (this.mode !== 'plan') return;
    const wasAfloat = new Set(this.state.ships.filter((x) => !x.sunk).map((x) => x.id));
    const result = executeMovement(this.state);
    this.mode = 'animating';
    this.pendingMoveHits = [...result.torpedoHits];
    this.world.deferSinking(result.state.ships.filter((x) => x.sunk && wasAfloat.has(x.id) && result.torpedoHits.some((h) => h.shipId === x.id)).map((x) => x.id));
    this.world.clearPreviews();
    this.commit(result.state);
    this.renderStatus('Schiffe fahren …');
    this.left.replaceChildren();
    this.bottom.replaceChildren();
    this.right.replaceChildren();
    this.action.replaceChildren(button('Überspringen ⏭', () => this.world.finishAnimation(), 'big-action'));
    void this.world.playMovement(result.paths, MOVE_ANIM_SECONDS).then(() => {
      // Kamera auf die Endposition des gewählten Schiffs (auch nach „Überspringen“)
      this.engine.rig.follow = null;
      const m = this.selected ? this.world.displayMotion(this.selected) : null;
      if (m) this.engine.rig.setTarget(toWorld(m.x, m.y, new THREE.Vector3()));
      this.flushMoveHits(Infinity);
      for (const c of result.collisions) {
        const a = this.state.ships.find((s) => s.id === c.a), b = this.state.ships.find((s) => s.id === c.b);
        this.toast(`Kollision: ${a?.name ?? '?'} und ${b?.name ?? '?'}!`);
      }
      for (const id of result.edgeStops) {
        this.toast(`${this.state.ships.find((s) => s.id === id)?.name ?? 'Schiff'} hat den Kartenrand erreicht.`);
      }
      if (this.state.phase === 'gameOver') this.showGameOver();
      else this.enterFire();
    });
  }

  private flushMoveHits(gameT: number): void {
    const due = this.pendingMoveHits.filter((h) => h.t <= gameT);
    if (due.length === 0) return;
    this.pendingMoveHits = this.pendingMoveHits.filter((h) => h.t > gameT);
    for (const h of due) {
      this.torpedoImpact(h.x, h.y, h.shipId);
      const ship = this.state.ships.find((s) => s.id === h.shipId);
      if (ship) this.toast(`${ship.name} läuft in einen Torpedo!`);
    }
  }

  // ---- Feuer ---------------------------------------------------------------

  private enterFire(): void {
    this.mode = 'fire';
    music.setMood('tension');
    this.hint('fire');
    this.renderStatus('Feuer');
    this.world.selected = this.selected;
    this.firePanel?.dispose();
    this.firePanel = new FirePanel({
      engine: this.engine,
      world: this.world,
      effects: this.effects,
      getState: () => this.state,
      commit: (s, immediate) => this.commit(s, immediate ?? true),
      setHiddenImpacts: (keys) => {
        this.hiddenImpacts = keys;
        this.refreshImpactMarkers();
      },
      selected: () => this.selected,
      select: (id) => this.select(id, true),
      settings: this.deps.settings,
      toast: (t) => this.toast(t),
      hint: (k) => this.hint(k),
      left: this.left,
      right: this.right,
      action: this.action,
      bottom: this.bottom,
      infoPanel: (s) => this.infoPanel(s),
      endTurn: () => this.finishTurn(),
      gameOver: () => this.showGameOver(),
      setStatus: (t) => this.renderStatus(t),
      hudRoot: this.root,
      tools: this.tools,
    });
  }

  private finishTurn(): void {
    if (this.mode !== 'fire') return;
    this.firePanel?.dispose();
    this.firePanel = null;
    const before = this.state.round;
    this.cutsceneViewer = this.me;
    const wasAfloat = new Set(this.state.ships.filter((x) => !x.sunk).map((x) => x.id));
    const r = endTurn(this.state);
    // Im Rundenende gesunkene Schiffe erst nach der Übergabe sinken lassen
    const newlySunk = r.state.ships.filter((x) => x.sunk && wasAfloat.has(x.id)).map((x) => x.id);
    this.world.deferSinking(newlySunk);
    this.pendingSinks = newlySunk;
    this.commit(r.state);
    if (r.roundEnded) {
      this.pendingRoundSummary = this.state.log.filter((l) => l.round === before && l.player === null);
    }
    const after = (): void => {
      if (this.state.phase === 'gameOver') this.showGameOver();
      else this.showHandover();
    };
    if (r.roundEnded) void this.playCutscene(this.state.lastRoundEvents).then(after);
    else after();
  }

  // ---- Spielende -------------------------------------------------------------

  /** Schiff, dem die Kamera im Finale (Versinken vor dem Siegbildschirm) folgt */
  private finaleShip: string | null = null;

  /**
   * Spielende: Zuerst das Versinken des zuletzt getroffenen Schiffs zeigen; „Fertig ✓“ führt
   * zum Ergebnis. `direct` (geladener, schon beendeter Spielstand) überspringt das Finale.
   */
  private showGameOver(direct = false): void {
    if (this.mode === 'finale' || this.mode === 'over') return;
    const sinking = direct ? [] : this.world.sinkingShips();
    if (sinking.length === 0) {
      this.showResult();
      return;
    }
    this.mode = 'finale';
    this.firePanel?.dispose();
    this.firePanel = null;
    this.world.releaseSinking();
    this.clearHud();
    this.world.clearPreviews();
    this.setOverlay(null);
    const id = sinking[0]!;
    this.finaleShip = id;
    const ship = this.state.ships.find((x) => x.id === id);
    const spec = ship ? SHIP_CLASSES[ship.classId] : null;
    const pos = this.world.positionOf(id);
    const rig = this.engine.rig;
    if (rig.isOverview) rig.toggleOverview();
    if (pos) {
      rig.setTarget(pos);
      rig.setView(rig.yaw, 0.2, Math.max(260, (spec?.length ?? 150) * 2.4));
    }
    rig.rate = 2.5;
    const names = sinking.map((x) => this.state.ships.find((y) => y.id === x)?.name ?? 'Schiff');
    this.renderStatus(`${names.join(', ')} ${names.length > 1 ? 'sinken' : 'sinkt'} …`);
    this.action.replaceChildren(button('Fertig ✓', () => this.showResult(), 'primary big-action'));
  }

  private showResult(): void {
    if (this.mode !== 'over') {
      music.setMood('calm');
      music.victory();
    }
    this.mode = 'over';
    this.finaleShip = null;
    this.engine.rig.rate = 8;
    this.world.releaseSinking();
    this.clearHud();
    this.world.clearPreviews();
    const winner = this.state.winner !== null ? playerById(this.state, this.state.winner) : null;
    const rows = [...this.state.players].sort((a, b) => b.sunkTonnage - a.sunkTonnage).map((p) =>
      el('tr', {},
        el('td', {}, el('span', { class: 'dot', style: `background:${colorCss(p.color)}` }), p.name),
        el('td', { text: `${p.sunkTonnage.toLocaleString('de-DE')} t versenkt` }),
        el('td', { text: `${shipsOf(this.state, p.id).length} ${shipsOf(this.state, p.id).length === 1 ? 'Schiff' : 'Schiffe'} übrig` })));
    this.setOverlay(el('div', { class: 'overlay' }, el('div', { class: 'card title-card' },
      el('div', { class: 'label', text: `Partie beendet nach Runde ${Math.min(this.state.round, this.state.options.roundLimit || this.state.round)}` }),
      el('div', { class: 'handover-name' }, winner
        ? el('span', {}, el('span', { class: 'dot', style: `background:${colorCss(winner.color)};width:18px;height:18px` }), `${winner.name} gewinnt!`)
        : 'Unentschieden'),
      el('table', { class: 'info', style: 'margin:0 auto 14px;text-align:left' }, ...rows),
      el('div', { class: 'label', text: 'Schadensberichte' }),
      el('div', { class: 'result-ships' }, ...this.state.players.map((p) => el('div', { class: 'row wrap result-ship-row' },
        el('span', { class: 'dot', style: `background:${colorCss(p.color)}` }),
        ...this.state.ships.filter((s) => s.owner === p.id).map((s) =>
          button(`${s.sunk ? '⚓ ' : ''}${s.name}`, () => this.openDamageCard(s.id), `small ${s.sunk ? 'sunk' : ''}`))))),
      el('div', { class: 'row', style: 'justify-content:center' },
        button('▶ Video-Rückblick', () => this.deps.replay(this.state), 'primary'),
        button('Karte ansehen', () => { this.setOverlay(null); this.engine.rig.toggleOverview(); this.action.replaceChildren(button('Zum Hauptmenü', () => this.deps.gameFinished(), 'primary')); }),
        button('Zum Hauptmenü', () => this.deps.gameFinished())))));
  }

  // ---- Allgemein -------------------------------------------------------------

  private openPauseMenu(): void {
    if (this.overlay && this.mode === 'handover') return;
    const close = (): void => pause.remove();
    const pause = el('div', { class: 'overlay' }, el('div', { class: 'card title-card' },
      el('h2', { text: 'Pause' }),
      el('div', { class: 'menu-buttons' },
        button('Weiterspielen', close, 'primary'),
        button('Einstellungen', () => { close(); this.deps.openSettings(); }),
        button('Hauptmenü (Partie bleibt gespeichert)', () => { close(); this.deps.exitToMenu(); }))));
    this.root.append(pause);
  }

  onBack(): void {
    const existing = this.root.querySelector('.overlay:not(.opaque)');
    if (existing && existing !== this.overlay) existing.remove();
    else if (this.mode !== 'handover' && this.mode !== 'over') this.openPauseMenu();
  }

  private setOverlay(o: HTMLElement | null): void {
    this.overlay?.remove();
    this.overlay = o;
    if (o) this.root.append(o);
    this.topRight.style.visibility = this.mode === 'handover' ? 'hidden' : '';
  }

  private clearHud(): void {
    this.action.replaceChildren();
    this.left.replaceChildren();
    this.right.replaceChildren();
    this.bottom.replaceChildren();
    this.status.replaceChildren();
  }

  private hintBox: HTMLElement | null = null;

  /** Einmaliger Hinweis für Einsteiger (in den Einstellungen zurücksetzbar). */
  hint(key: string): void {
    const settings = this.deps.settings();
    const text = HINTS[key];
    if (!text || settings.hintsSeen.includes(key) || this.hintBox) return;
    settings.hintsSeen.push(key);
    saveSettings(settings);
    const box = el('div', { class: 'panel hint-box' },
      el('span', { text: `💡 ${text}` }),
      button('OK', () => { box.remove(); this.hintBox = null; }, 'small'));
    this.hintBox = box;
    this.root.append(box);
    window.setTimeout(() => { if (this.hintBox === box) { box.remove(); this.hintBox = null; } }, 12000);
  }

  toast(text: string): void {
    const t = el('div', { class: 'toast', style: 'position:static;transform:none;margin-bottom:6px', text });
    this.toastBox.append(t);
    window.setTimeout(() => { t.style.opacity = '0'; }, 2600);
    window.setTimeout(() => t.remove(), 3000);
  }

  private infoTimer = 0;

  /** Kamera zurück zum gewählten Schiff (aus Karte oder weit herausgezoomt). */
  private goHome(): void {
    const rig = this.engine.rig;
    if (rig.isOverview) rig.toggleOverview();
    const ship = this.selectedShip();
    const pos = ship ? this.world.positionOf(ship.id) : null;
    if (ship && pos) rig.focus(pos, Math.max(450, SHIP_CLASSES[ship.classId].length * 3.2));
  }

  private homeTimer = 0;

  private updateHomeButton(dt: number): void {
    const rig = this.engine.rig;
    const ship = this.mode === 'plan' || this.mode === 'fire' ? this.selectedShip() : null;
    const pos = ship ? this.world.positionOf(ship.id) : null;
    let show = false;
    if (ship && pos && !rig.scope && !this.firePanel?.busy) {
      const near = Math.max(450, SHIP_CLASSES[ship.classId].length * 3.2);
      const off = Math.hypot(rig.target.x - pos.x, rig.target.z - pos.z);
      show = rig.isOverview || rig.distance > near * 2.5 || off > Math.max(400, rig.distance * 0.6);
    }
    // Erst nach kurzer Zeit zeigen, damit er bei Kamerafahrten nicht aufblitzt
    this.homeTimer = show ? this.homeTimer + dt : 0;
    const want = show && this.homeTimer > 0.6 ? '' : 'none';
    if (this.homeBtn.style.display !== want) this.homeBtn.style.display = want;
  }

  update(dt: number): void {
    this.updateHomeButton(dt);
    this.world.update(dt, this.state, this.mode === 'handover' || this.mode === 'finale' || this.mode === 'over' ? null : this.mode === 'cutscene' ? this.cutsceneViewer : this.me);
    if (this.mode === 'finale' && this.finaleShip) {
      // Langsam um das sinkende Schiff kreisen
      const pos = this.world.positionOf(this.finaleShip);
      if (pos) this.engine.rig.setTarget(pos.setY(0));
      this.engine.rig.setView(this.engine.rig.yaw + dt * 0.08, 0.2);
    }
    if (this.mode === 'cutscene') this.updateCutsceneCamera(dt);
    if (this.mode === 'animating' && this.selected) {
      const pos = this.world.positionOf(this.selected);
      this.engine.rig.follow = pos;
    } else if (this.engine.rig.follow) {
      this.engine.rig.follow = null;
    }
    if (this.pendingMoveHits.length > 0) {
      const gt = this.world.animGameTime;
      if (gt !== null) this.flushMoveHits(gt);
    }
    this.firePanel?.update(dt);
    this.effects.update(dt);
    // Infopanel während der Animation regelmäßig aktualisieren
    this.infoTimer += dt;
    if (this.mode === 'animating' && this.infoTimer > 0.25) {
      this.infoTimer = 0;
      const s = this.selectedShip();
      if (s) this.left.replaceChildren(this.infoPanel(s));
    }
  }

  dispose(): void {
    window.clearTimeout(this.saveTimer);
    this.engine.setEnvironment('day', 0, 0, 2, 0);
    this.firePanel?.dispose();
    this.effects.dispose();
    this.world.dispose();
    this.engine.rig.onTap = null;
    this.engine.rig.onDoubleTap = null;
    this.engine.rig.follow = null;
    this.root.remove();
  }
}

const DIVE_SHORT: Record<DiveOrder, string> = { surface: 'Auftauchen', periscope: 'Sehrohrtiefe 12 m', deep: 'Tief 45 m' };

const FOCUS_HINT: Record<DamageControlFocus, string> = {
  balanced: 'Die Mannschaft verteilt sich auf Brände, Lecks und Reparaturen.',
  fires: 'Vorrangig Brände löschen – Lecks und Reparaturen kommen langsamer voran.',
  flooding: 'Vorrangig Lecks abdichten, lenzen und gegenfluten.',
  repair: 'Vorrangig Maschine, Ruder und Feuerleitung instand setzen.',
};

/** Kurze Schadenssymbole für das Infopanel. */
function damageBadges(ship: ShipState): (HTMLElement | string)[] {
  const d = ship.damage;
  const out: HTMLElement[] = [];
  const badge = (text: string, cls = ''): HTMLElement => el('span', { class: `dmg-badge ${cls}`, text });
  const fires = d.fires.reduce((a, f) => a + f.intensity, 0);
  if (fires > 0) out.push(badge(`🔥${d.fires.length}`, 'bad'));
  const flood = floodFraction(ship);
  if (d.leaks.length > 0 || flood > 0.02) out.push(badge(`💧${Math.round(flood * 100)}%`, d.leaks.length > 0 ? 'bad' : ''));
  const list = listDegrees(ship);
  if (Math.abs(list) >= 1) out.push(badge(`${list > 0 ? '↘' : '↙'}${Math.abs(list).toFixed(0)}°`, Math.abs(list) > 15 ? 'bad' : ''));
  if (d.engine > 0.01) out.push(badge(`⚙${Math.round((1 - d.engine) * 100)}%`));
  if (d.rudderJam !== null) out.push(badge('Ruder!', 'bad'));
  if (ship.destroyedMounts.length > 0) out.push(badge(`✕${ship.destroyedMounts.length}`));
  if (ship.jammedMounts.length > 0) out.push(badge(ship.jammedMounts.length === 1 ? 'Turm!' : `Türme ${ship.jammedMounts.length}!`, 'bad'));
  return out.length > 0 ? out : ['keine'];
}

function ammoText(ship: ShipState): string {
  const parts: string[] = [];
  const w = ship.weapons;
  if (w.main) parts.push(`H ${w.main.ammo}`);
  if (w.secondary) parts.push(`M ${w.secondary.ammo}`);
  if (w.torpedo) parts.push(`T ${w.torpedo.ammo}`);
  if (w.depthCharge) parts.push(`W ${w.depthCharge.ammo}`);
  return parts.join(' · ') || '–';
}

function tr(k: string, v: string | Node): HTMLTableRowElement {
  return el('tr', {}, el('td', { text: k }), el('td', {}, v));
}

function pad3(n: number): string {
  return n.toString().padStart(3, '0');
}

export function helmText(h: HelmOrder): string {
  if (h.mode === 'course') return `Kurs ${pad3(headingToDegrees(h.course))}°`;
  const deg = Math.round(Math.abs(h.rudder) * 35);
  if (deg === 0) return 'Ruder mittschiffs';
  return `${deg}° ${h.rudder < 0 ? 'Backbord' : 'Steuerbord'}`;
}
