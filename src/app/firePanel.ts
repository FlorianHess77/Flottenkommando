import type { GameState, ShipState } from '../core/state';
import type { Engine } from '../render/engine';
import type { WorldView } from '../render/world';
import type { Settings } from '../platform/settings';
import { button, el } from '../ui/dom';

export interface FirePanelDeps {
  engine: Engine;
  world: WorldView;
  getState: () => GameState;
  commit: (s: GameState) => void;
  selected: () => string | null;
  select: (id: string) => void;
  settings: () => Settings;
  toast: (t: string) => void;
  left: HTMLElement;
  right: HTMLElement;
  action: HTMLElement;
  bottom: HTMLElement;
  infoPanel: (s: ShipState) => HTMLElement;
  endTurn: () => void;
  gameOver: () => void;
}

/** Feuerphase (Meilenstein 2: Platzhalter – Artillerie folgt in Meilenstein 3). */
export class FirePanel {
  constructor(private readonly d: FirePanelDeps) {
    this.render();
  }

  private render(): void {
    const state = this.d.getState();
    const ship = state.ships.find((s) => s.id === this.d.selected() && !s.sunk);
    this.d.left.replaceChildren(ship ? this.d.infoPanel(ship) : el('div'));
    this.d.bottom.replaceChildren(el('div', { class: 'panel', text: 'Artillerie folgt in Meilenstein 3.' }));
    this.d.action.replaceChildren(button('Zug beenden ✓', () => this.d.endTurn(), 'primary big-action'));
  }

  selectShip(_id: string): void {
    this.render();
  }

  tapEnemy(_id: string): void {}

  tapWater(_p: { x: number; y: number }): void {}

  update(_dt: number): void {}

  dispose(): void {
    this.d.left.replaceChildren();
    this.d.right.replaceChildren();
    this.d.action.replaceChildren();
    this.d.bottom.replaceChildren();
  }
}
