import * as THREE from 'three';
import { SHIP_CLASSES, SHIP_CLASS_ORDER, type ShipClassId } from '../core/config/ships';
import { NATIONS, NATION_ORDER, PLAYER_COLORS, type NationId } from '../core/config/nations';
import {
  DEFAULT_FLEET, FLEET_BUDGET, FLEET_BUDGETS, FLEET_PRESETS, MAX_FLEET_SIZE, fleetCost, fleetProblem,
  type GameSetup, type PlayerSetup,
} from '../core/setup';
import type { Engine } from '../render/engine';
import { ShipView } from '../render/shipView';
import { button, el } from '../ui/dom';
import type { Screen } from './screen';
import { TIME_LABEL, WEATHER_LABEL } from '../core/weather';
import type { TimeOfDay, WeatherPreset } from '../core/state';

/** Hauptmenü mit langsam kreisender Kamera um ein Schlachtschiff. */
export class MenuScreen implements Screen {
  private readonly root: HTMLElement;
  private readonly view: ShipView;
  private angle = 0;

  constructor(
    private readonly engine: Engine,
    ui: HTMLElement,
    actions: { hasSave: boolean; tutorialDone: boolean; onNew: () => void; onResume: () => void; onSandbox: () => void; onSettings: () => void; onTutorial: () => void },
  ) {
    this.view = new ShipView(SHIP_CLASSES.battleship, NATIONS.km, PLAYER_COLORS[1]!.hex, engine);
    engine.rig.setTarget(new THREE.Vector3(0, 10, 0), true);
    engine.rig.focus(new THREE.Vector3(0, 10, 0), 420);
    engine.rig.enabled = false;
    this.root = el('div', { class: 'overlay', style: 'background:transparent;justify-content:flex-start' },
      el('div', { class: 'card title-card', style: 'margin-left:4vw;background:rgba(10,22,36,0.82)' },
        el('h1', { text: 'FLOTTENKOMMANDO' }),
        el('div', { class: 'subtitle', text: 'Seekrieg 1939 – 1945' }),
        el('div', { class: 'menu-buttons' },
          actions.hasSave ? button('Partie fortsetzen', actions.onResume, 'primary') : null,
          button('Neue Partie', actions.onNew, actions.hasSave ? '' : 'primary'),
          button(actions.tutorialDone ? 'Anleitung' : 'Anleitung ★ neu hier?', actions.onTutorial, actions.tutorialDone ? '' : 'highlight'),
          button('Testfahrt', actions.onSandbox),
          button('Einstellungen', actions.onSettings))));
    ui.append(this.root);
  }

  update(dt: number): void {
    this.angle += dt * 0.06;
    this.engine.rig.setView(this.angle + 2.2, 0.12, 420, true);
    this.view.update({ x: 0, y: 0, heading: 0, speed: 1, rudder: 0 }, dt, this.engine.time);
  }

  dispose(): void {
    this.engine.rig.enabled = true;
    this.view.dispose();
    this.root.remove();
  }
}

/** Partie einrichten: Spielerzahl, Namen, Farben, Nationen, Rundenlimit. */
export class SetupScreen implements Screen {
  private readonly root: HTMLElement;
  private count = 2;
  private roundLimit = 0;
  private weather: WeatherPreset = 'random';
  private time: TimeOfDay | 'random' = 'random';
  private fogOfWar = true;
  private budget: number = FLEET_BUDGET;
  private readonly players: PlayerSetup[] = NATION_ORDER.map((nation, i) => ({
    name: `Spieler ${i + 1}`,
    color: PLAYER_COLORS[i]!.hex,
    nation: nation as NationId,
    fleet: [...DEFAULT_FLEET],
  }));

  constructor(ui: HTMLElement, private readonly onStart: (setup: GameSetup) => void, private readonly onBackToMenu: () => void) {
    this.root = el('div', { class: 'overlay opaque' });
    ui.append(this.root);
    this.render();
  }

  private render(): void {
    const active = this.players.slice(0, this.count);
    const problems = active.map((p, i) => {
      const pr = fleetProblem(p.fleet, this.budget);
      return pr ? `${p.name.trim() || `Spieler ${i + 1}`}: ${pr}` : null;
    }).filter((x): x is string => x !== null);
    const startBtn = button('Partie starten', () => this.start(), 'primary big-action');
    startBtn.disabled = problems.length > 0;
    const playerRows = this.players.slice(0, this.count).map((p, i) => {
      const name = el('input', { class: 'text', type: 'text', value: p.name, maxlength: 16, enterkeyhint: 'done', autocomplete: 'off' });
      name.addEventListener('input', () => (p.name = name.value));
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
      const usedColors = new Set(this.players.slice(0, this.count).filter((_, k) => k !== i).map((q) => q.color));
      return el('div', { class: 'setup-player' },
        el('div', { class: 'label', text: `Spieler ${i + 1}` }), name,
        el('div', { class: 'label', text: 'Farbe' }),
        el('div', { class: 'row wrap' }, ...PLAYER_COLORS.map((c) => {
          const b = button('', () => { p.color = c.hex; this.render(); }, `swatch ${p.color === c.hex ? 'active' : ''}`);
          b.style.background = `#${c.hex.toString(16).padStart(6, '0')}`;
          b.setAttribute('aria-label', c.name);
          b.disabled = usedColors.has(c.hex);
          return b;
        })),
        el('div', { class: 'label', text: 'Nation' }),
        el('div', { class: 'row wrap' }, ...NATION_ORDER.map((n) =>
          button(NATIONS[n].name, () => { p.nation = n; this.render(); }, `small ${p.nation === n ? 'active' : ''}`))),
        this.fleetEditor(p, i),
      );
    });
    const scroll = this.root.querySelector('.card')?.scrollTop ?? 0;
    this.root.replaceChildren(el('div', { class: 'card', style: 'width:min(720px,100%)' },
      el('h2', { text: 'Neue Partie' }),
      el('div', { class: 'row wrap', style: 'margin-bottom:10px;justify-content:space-between' },
        el('div', { class: 'row' }, el('span', { class: 'label', text: 'Spieler' }),
          ...[2, 3, 4].map((n) => button(String(n), () => { this.count = n; this.render(); }, `small ${this.count === n ? 'active' : ''}`))),
        el('div', { class: 'row' }, el('span', { class: 'label', text: 'Rundenlimit' }),
          ...[0, 10, 15, 20].map((n) => button(n === 0 ? 'Aus' : String(n), () => { this.roundLimit = n; this.render(); }, `small ${this.roundLimit === n ? 'active' : ''}`)))),
      el('div', { class: 'row wrap', style: 'margin-bottom:10px;gap:6px' },
        el('span', { class: 'label', text: 'Wetter' }),
        ...(['random', 'clear', 'overcast', 'rain', 'fog', 'storm'] as WeatherPreset[]).map((w) =>
          button(WEATHER_LABEL[w], () => { this.weather = w; this.render(); }, `small ${this.weather === w ? 'active' : ''}`))),
      el('div', { class: 'row wrap', style: 'margin-bottom:10px;gap:6px' },
        el('span', { class: 'label', text: 'Tageszeit' }),
        ...(['random', 'dawn', 'day', 'dusk', 'night'] as (TimeOfDay | 'random')[]).map((t) =>
          button(t === 'random' ? 'Zufall' : TIME_LABEL[t], () => { this.time = t; this.render(); }, `small ${this.time === t ? 'active' : ''}`)),
        el('span', { class: 'label', style: 'margin-left:10px', text: 'Nebel des Krieges' }),
        button(this.fogOfWar ? 'An' : 'Aus', () => { this.fogOfWar = !this.fogOfWar; this.render(); }, `small ${this.fogOfWar ? 'active' : ''}`)),
      el('div', { class: 'row wrap', style: 'margin-bottom:10px;gap:6px' },
        el('span', { class: 'label', text: 'Flottenbudget' }),
        ...FLEET_BUDGETS.map((b) => button(`${b} Pkt`, () => { this.budget = b; this.render(); }, `small ${this.budget === b ? 'active' : ''}`))),
      ...playerRows,
      problems.length > 0 ? el('p', { class: 'fleet-problem', text: problems.join(' ') }) : el('span', {}),
      el('div', { class: 'row', style: 'justify-content:space-between' },
        button('Zurück', this.onBackToMenu),
        startBtn),
    ));
    const card = this.root.querySelector('.card');
    if (card) card.scrollTop = scroll;
  }

  /** Flottenbau eines Spielers: Anzahl je Schiffsklasse, Punkte, Vorlagen. */
  private fleetEditor(p: PlayerSetup, index: number): HTMLElement {
    const cost = fleetCost(p.fleet);
    const over = cost > this.budget;
    const count = (id: ShipClassId): number => p.fleet.filter((c) => c === id).length;
    const setCount = (id: ShipClassId, n: number): void => {
      const others = p.fleet.filter((c) => c !== id);
      // Reihenfolge der Formation: Gattungen in der Reihenfolge des ersten Auftretens
      const at = p.fleet.indexOf(id);
      const add = Array.from({ length: n }, () => id);
      p.fleet = at < 0 ? [...others, ...add] : [...others.slice(0, at), ...add, ...others.slice(at)];
      this.render();
    };
    const classRows = SHIP_CLASS_ORDER.map((id) => {
      const spec = SHIP_CLASSES[id];
      const n = count(id);
      const minus = button('−', () => setCount(id, n - 1), 'small fleet-step');
      minus.disabled = n === 0;
      const plus = button('+', () => setCount(id, n + 1), 'small fleet-step');
      plus.disabled = p.fleet.length >= MAX_FLEET_SIZE || cost + spec.points > this.budget;
      return el('div', { class: `fleet-class ${n > 0 ? 'has' : ''}` },
        el('div', { class: 'fleet-class-name' }, el('b', { text: spec.name.replace('Leichter ', 'L. ').replace('Schwerer ', 'S. ').replace('Flugzeugträger', 'Träger') }), el('span', { class: 'label', text: `${spec.points} Pkt` })),
        el('div', { class: 'row' }, minus, el('span', { class: 'fleet-count', text: String(n) }), plus));
    });
    const presets = FLEET_PRESETS.map((pr) => {
      const b = button(pr.name, () => { p.fleet = [...pr.fleet]; this.render(); }, 'small');
      b.disabled = fleetCost(pr.fleet) > this.budget;
      return b;
    });
    if (index > 0) presets.push(button('wie Spieler 1', () => { p.fleet = [...this.players[0]!.fleet]; this.render(); }, 'small'));
    return el('div', { class: 'fleet-editor' },
      el('div', { class: 'row', style: 'justify-content:space-between' },
        el('span', { class: 'label', text: 'Flotte' }),
        el('span', { class: `fleet-points ${over ? 'over' : ''}`, text: `${cost} / ${this.budget} Pkt · ${p.fleet.length} ${p.fleet.length === 1 ? 'Schiff' : 'Schiffe'}` })),
      el('div', { class: 'fleet-grid' }, ...classRows),
      el('div', { class: 'row wrap' }, el('span', { class: 'label', text: 'Vorlagen' }), ...presets));
  }

  private start(): void {
    const players = this.players.slice(0, this.count).map((p, i) => ({ ...p, name: p.name.trim() || `Spieler ${i + 1}` }));
    const seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    this.onStart({ players, seed, options: { roundLimit: this.roundLimit, weather: this.weather, time: this.time, fogOfWar: this.fogOfWar, budget: this.budget } });
  }

  onBack(): void {
    this.onBackToMenu();
  }

  update(): void {}

  dispose(): void {
    this.root.remove();
  }
}
