import { SHIP_CLASSES, type GunSpec } from '../core/config/ships';
import {
  GROUP_LABEL, GUN_GROUPS, defaultAim, fireSalvo, groupStatus, gunSpec, setAim,
} from '../core/artillery';
import {
  dragConstant, elevationForRange, maxRange, rangeForElevation, simulateTrajectory, NO_WIND,
} from '../core/ballistics';
import { RuleError } from '../core/turn';
import { windVector, type AimState, type GameState, type GunGroupId, type ShipState } from '../core/state';
import { DEG, wrapAngle } from '../core/units';
import type { Engine } from '../render/engine';
import type { WorldView } from '../render/world';
import type { Effects } from '../render/effects';
import { SalvoAnimation } from '../render/shellAnimation';
import type { Settings } from '../platform/settings';
import { button, el, repeatButton } from '../ui/dom';

export interface FirePanelDeps {
  engine: Engine;
  world: WorldView;
  effects: Effects;
  getState: () => GameState;
  commit: (s: GameState, immediate?: boolean) => void;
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
  setStatus: (text: string) => void;
  /** Einschlagmarkierungen, die (noch) nicht gezeigt werden. */
  setHiddenImpacts: (keys: ReadonlySet<string>) => void;
}

export function impactKey(m: { x: number; y: number; round: number }): string {
  return `${m.round}|${m.x.toFixed(2)}|${m.y.toFixed(2)}`;
}

/** Seitenrichtung mit einer Nachkommastelle, z. B. „047.3“. */
function bearingText(b: number): string {
  let d = Math.round(((b / DEG) % 360 + 360) % 360 * 10) / 10;
  if (d >= 360) d -= 360;
  return d.toFixed(1).padStart(5, '0');
}

const maxRangeCache = new Map<GunSpec, number>();
function cachedMaxRange(g: GunSpec): number {
  let r = maxRangeCache.get(g);
  if (r === undefined) { r = maxRange(g); maxRangeCache.set(g, r); }
  return r;
}

/** Feuerphase: Zielen und Schießen mit allen Geschützgruppen. */
export class FirePanel {
  private group: GunGroupId = 'main';
  private target: string | null = null;
  private salvo: SalvoAnimation | null = null;
  private readonly valueEls = { bearing: el('span'), elevation: el('span'), range: el('div', { class: 'rudder-value', style: 'min-width:120px' }) };
  private rangeCache = { key: '', range: 0 };

  constructor(private readonly d: FirePanelDeps) {
    this.ensureGroup();
    this.render();
  }

  private ship(): ShipState | null {
    const s = this.d.getState().ships.find((x) => x.id === this.d.selected());
    return s && !s.sunk ? s : null;
  }

  private ensureGroup(): void {
    const ship = this.ship();
    if (!ship) return;
    if (!gunSpec(ship, this.group)) this.group = GUN_GROUPS.find((g) => gunSpec(ship, g)) ?? 'main';
    if (gunSpec(ship, this.group) && !ship.aim[this.group]) {
      const st = this.d.getState();
      const aim = defaultAim(st, ship);
      // Bestehende Zielwerte anderer Gruppe übernehmen
      const other = GUN_GROUPS.map((g) => ship.aim[g]).find((a) => a);
      this.d.commit(setAim(st, ship.id, this.group, other ? { ...other } : aim), false);
    }
  }

  private aim(): AimState | null {
    const ship = this.ship();
    return ship?.aim[this.group] ?? null;
  }

  private changeAim(patch: Partial<AimState>): void {
    const ship = this.ship();
    const aim = this.aim();
    if (!ship || !aim || this.salvo) return;
    try {
      this.d.commit(setAim(this.d.getState(), ship.id, this.group, { ...aim, ...patch }), false);
    } catch (e) {
      if (e instanceof RuleError) this.d.toast(e.message);
    }
    // Munitionswahl ändert die Knöpfe → ganz neu zeichnen; Richtung/Höhe nur die Werte
    if (patch.ammo !== undefined) this.render();
    else this.refreshValues();
  }

  // ---- Darstellung -----------------------------------------------------------

  private render(): void {
    const ship = this.ship();
    this.d.left.replaceChildren(ship ? this.d.infoPanel(ship) : el('div'));
    if (this.salvo) return;
    this.d.action.replaceChildren(el('div', { class: 'col', style: 'align-items:flex-end' },
      button('Zug beenden ✓', () => this.d.endTurn(), 'small'),
      button('FEUER!', () => this.fire(), 'danger big-action')));
    if (!ship || !gunSpec(ship, this.group)) {
      this.d.right.replaceChildren(el('div', { class: 'panel', text: ship ? 'Keine Geschütze' : 'Kein Schiff gewählt' }));
      this.d.bottom.replaceChildren();
      return;
    }
    const aim = this.aim()!;
    const groups = GUN_GROUPS.filter((g) => gunSpec(ship, g)).map((g) => {
      const st = groupStatus(ship, g, (ship.aim[g] ?? aim).bearing)!;
      const gun = gunSpec(ship, g)!;
      const b = button('', () => { this.group = g; this.ensureGroup(); this.render(); }, `small ${g === this.group ? 'active' : ''}`);
      b.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;line-height:1.15;padding:4px 10px;min-width:150px';
      b.append(el('span', { text: `${GROUP_LABEL[g]} ${gun.caliber} mm` }),
        el('span', { style: 'font-size:11px;font-weight:500;opacity:.85', text: `Salven ${st.salvosLeft}/${gun.salvosPerRound} · ${st.ammo} Schuss` }));
      return b;
    });
    const st = groupStatus(ship, this.group, aim.bearing)!;
    const bearing = st.mounts.filter((m) => m.canBear && !m.destroyed).length;
    const w = this.d.getState().weather;
    this.d.right.replaceChildren(el('div', { class: 'panel col', style: 'gap:4px' },
      ...groups,
      el('div', { class: 'row' },
        button('AP', () => this.changeAim({ ammo: 'AP' }), `small ${aim.ammo === 'AP' ? 'active' : ''}`),
        button('HE', () => this.changeAim({ ammo: 'HE' }), `small ${aim.ammo === 'HE' ? 'active' : ''}`),
        el('span', { class: 'label', style: 'font-size:10px', text: aim.ammo === 'AP' ? 'Panzer-\nsprenggr.' : 'Spreng-\ngranate' })),
      el('div', { class: 'sub', style: 'font-size:12px;color:var(--muted)', text: `${bearing}/${st.mounts.length} Lafetten schwenkbar` }),
      el('div', { class: 'sub', style: 'font-size:12px;color:var(--muted)' }, windArrow(w.windFrom), ` Wind ${w.windSpeed.toFixed(0)} m/s · See ${w.seaState}`)));

    const assist = this.d.settings().aimAssist;
    this.d.bottom.replaceChildren(el('div', { class: 'panel rudder-panel', style: 'gap:4px;flex-wrap:wrap;justify-content:center' },
      el('span', { class: 'label', text: 'Seite' }),
      repeatButton('«', () => this.changeAim({ bearing: this.aim()!.bearing - 1 * DEG })),
      repeatButton('‹', () => this.changeAim({ bearing: this.aim()!.bearing - 0.1 * DEG })),
      el('div', { class: 'rudder-value', style: 'min-width:54px' }, this.valueEls.bearing),
      repeatButton('›', () => this.changeAim({ bearing: this.aim()!.bearing + 0.1 * DEG })),
      repeatButton('»', () => this.changeAim({ bearing: this.aim()!.bearing + 1 * DEG })),
      el('span', { class: 'label', style: 'margin-left:6px', text: 'Höhe' }),
      repeatButton('«', () => this.changeAim({ elevation: this.aim()!.elevation - 0.5 * DEG })),
      repeatButton('‹', () => this.changeAim({ elevation: this.aim()!.elevation - 0.02 * DEG })),
      el('div', { class: 'rudder-value', style: 'min-width:54px' }, this.valueEls.elevation),
      repeatButton('›', () => this.changeAim({ elevation: this.aim()!.elevation + 0.02 * DEG })),
      repeatButton('»', () => this.changeAim({ elevation: this.aim()!.elevation + 0.5 * DEG })),
      this.valueEls.range,
      assist && this.target ? button('Auf Ziel', () => this.autoElevation(), 'small primary') : null));
    this.refreshValues();
  }

  private refreshValues(): void {
    const ship = this.ship();
    const aim = this.aim();
    if (!ship || !aim) return;
    const gun = gunSpec(ship, this.group)!;
    this.valueEls.bearing.textContent = `${bearingText(aim.bearing)}°`;
    this.valueEls.elevation.textContent = `${(aim.elevation / DEG).toFixed(2)}°`;
    const key = `${ship.classId}|${this.group}|${aim.elevation.toFixed(5)}`;
    if (this.rangeCache.key !== key) {
      this.rangeCache = { key, range: rangeForElevation(gun, aim.elevation, NO_WIND, 0, this.muzzleHeight(ship)) };
    }
    const r = this.rangeCache.range;
    const tgt = this.target ? this.d.getState().ships.find((s) => s.id === this.target && !s.sunk) : null;
    // Ohne Zielhilfe wird die Schussweite nicht verraten: man schießt sich über die Einschläge ein
    const assist = this.d.settings().aimAssist;
    const lines = assist ? [`Schussweite ≈ ${(r / 1000).toFixed(3)} km`] : [];
    if (tgt) {
      const dist = Math.hypot(tgt.motion.x - ship.motion.x, tgt.motion.y - ship.motion.y);
      lines.push(`Ziel ${tgt.name}: ${(dist / 1000).toFixed(3)} km`);
    }
    this.valueEls.range.replaceChildren(...lines.map((l) => el('div', { text: l })));
    // Richtungslinie mit fester Länge (maximale Reichweite) – unabhängig von der Rohrerhöhung
    const len = cachedMaxRange(gun);
    this.d.world.setAimLine({ x: ship.motion.x, y: ship.motion.y }, aim.bearing, len, len);
    this.d.world.setCrosshair(assist ? this.predictImpact(ship, gun, aim) : null);
  }

  private muzzleHeight(ship: ShipState): number {
    const spec = SHIP_CLASSES[ship.classId];
    const m = spec.mounts.find((mm) => mm.group === this.group);
    return Math.max(m?.z ?? spec.freeboard, spec.freeboard) + 1;
  }

  /** Zielhilfe: vorhergesagter Einschlagpunkt (mit Wind, ohne Streuung). */
  private predictImpact(ship: ShipState, gun: GunSpec, aim: AimState): { x: number; y: number } {
    const tr = simulateTrajectory({ x: ship.motion.x, y: ship.motion.y, z: this.muzzleHeight(ship) }, aim.bearing, aim.elevation,
      gun.muzzleVelocity, dragConstant(gun), windVector(this.d.getState().weather));
    return { x: tr.impact.x, y: tr.impact.y };
  }

  private autoElevation(): void {
    const ship = this.ship();
    const aim = this.aim();
    const tgt = this.d.getState().ships.find((s) => s.id === this.target && !s.sunk);
    if (!ship || !aim || !tgt) return;
    const gun = gunSpec(ship, this.group)!;
    const dist = Math.hypot(tgt.motion.x - ship.motion.x, tgt.motion.y - ship.motion.y);
    const bearing = Math.atan2(tgt.motion.x - ship.motion.x, tgt.motion.y - ship.motion.y);
    const e = elevationForRange(gun, dist, windVector(this.d.getState().weather), bearing, this.muzzleHeight(ship), SHIP_CLASSES[tgt.classId].freeboard / 2);
    if (e === null) {
      this.d.toast('Ziel außer Reichweite');
      return;
    }
    this.changeAim({ bearing: wrapAngle(bearing), elevation: e });
  }

  // ---- Eingaben von außen ------------------------------------------------------

  selectShip(_id: string): void {
    if (this.salvo) return;
    this.ensureGroup();
    this.render();
  }

  tapEnemy(id: string): void {
    const ship = this.ship();
    const tgt = this.d.getState().ships.find((s) => s.id === id);
    if (!ship || !tgt || this.salvo) return;
    this.target = id;
    const bearing = wrapAngle(Math.atan2(tgt.motion.x - ship.motion.x, tgt.motion.y - ship.motion.y));
    this.changeAim({ bearing });
    if (this.d.settings().aimAssist) this.autoElevation();
    this.render();
  }

  tapWater(p: { x: number; y: number }): void {
    const ship = this.ship();
    if (!ship || this.salvo) return;
    this.target = null;
    this.changeAim({ bearing: wrapAngle(Math.atan2(p.x - ship.motion.x, p.y - ship.motion.y)) });
    this.render();
  }

  // ---- Feuern ------------------------------------------------------------------

  private fire(): void {
    const ship = this.ship();
    if (!ship || this.salvo) return;
    let result;
    try {
      result = fireSalvo(this.d.getState(), ship.id, this.group);
    } catch (e) {
      if (e instanceof RuleError) this.d.toast(e.message);
      else throw e;
      return;
    }
    // Einschläge und Sinken erst zeigen, wenn die jeweilige Granate ankommt
    const newImpacts = result.state.impacts.slice(-result.shells.length);
    const hidden = new Set(newImpacts.map(impactKey));
    const pendingSink = new Set(result.sunk);
    this.d.setHiddenImpacts(hidden);
    this.d.world.deferSinking(pendingSink);
    this.d.world.holdHoles();
    this.d.commit(result.state, true);
    const names = new Map(result.state.ships.map((s) => [s.id, s.name]));
    this.d.world.setAimLine(null, 0, 0, 0);
    this.d.world.setCrosshair(null);
    this.d.right.replaceChildren();
    this.d.bottom.replaceChildren();
    this.d.setStatus('Feuer!');
    this.salvo = new SalvoAnimation(this.d.engine, this.d.effects, result.shells, {
      followCamera: this.d.settings().shellCamera,
      shipName: (id) => names.get(id) ?? 'Schiff',
      sunk: new Set(result.sunk),
      onImpact: (i, shell) => {
        const m = newImpacts[i];
        if (m) hidden.delete(impactKey(m));
        this.d.setHiddenImpacts(hidden);
        if (shell.hit) this.d.world.revealHole(shell.hit.shipId);
        if (shell.hit && pendingSink.delete(shell.hit.shipId)) this.d.world.releaseSinking(shell.hit.shipId);
      },
    });
    this.d.action.replaceChildren(button('Überspringen ⏭', () => this.salvo?.finish(), 'big-action'));
    void this.salvo.finished.then(() => {
      this.salvo = null;
      this.d.setHiddenImpacts(new Set());
      this.d.world.releaseSinking();
      this.d.world.releaseHoles();
      const hits = result.shells.filter((s) => s.hit).length;
      if (hits === 0) this.d.toast(`${result.shells.length} Granaten – kein Treffer`);
      if (this.d.getState().phase === 'gameOver') {
        this.d.gameOver();
        return;
      }
      // Kamera zurück zum eigenen Schiff
      const pos = this.d.world.positionOf(ship.id);
      if (pos) this.d.engine.rig.focus(pos, Math.max(450, SHIP_CLASSES[ship.classId].length * 3.2));
      this.d.setStatus('Feuer');
      this.render();
    });
  }

  update(dt: number): void {
    this.salvo?.update(dt);
    const ship = this.ship();
    const aim = this.aim();
    if (ship && aim) this.d.world.aimTurrets(ship.id, this.group, aim.bearing, aim.elevation);
  }

  dispose(): void {
    this.salvo?.finish();
    this.d.world.setAimLine(null, 0, 0, 0);
    this.d.world.setCrosshair(null);
    this.d.left.replaceChildren();
    this.d.right.replaceChildren();
    this.d.action.replaceChildren();
    this.d.bottom.replaceChildren();
  }
}

function windArrow(windFrom: number): HTMLElement {
  // Pfeil zeigt, wohin der Wind weht (in Kartenansicht: Norden oben)
  const deg = (windFrom / DEG + 180) % 360;
  return el('span', { style: `display:inline-block;transform:rotate(${deg}deg)`, text: '↑' });
}

