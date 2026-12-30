import { SHIP_CLASSES, type GunSpec, type WeaponGroupId } from '../core/config/ships';
import {
  GROUP_LABEL, GUN_GROUPS, defaultAim, fireSalvo, groupStatus, gunSpec, setAim,
} from '../core/artillery';
import {
  dragConstant, elevationForRange, rangeForElevation, simulateTrajectory, NO_WIND,
} from '../core/ballistics';
import { RuleError } from '../core/turn';
import { windVector, type AimState, type GameState, type GunGroupId, type ShipState } from '../core/state';
import { DEG, knotsToMs, wrapAngle } from '../core/units';
import {
  DC_DEPTHS, defaultTorpedoAim, depthChargeSpec, dropDepthCharges, fireTorpedoes, setTorpedoAim,
  torpedoSpec, torpedoStatus,
} from '../core/underwater';
import type { TorpedoAim } from '../core/state';
import { STATUS_LABEL, SQUADRON_LABEL, etaRounds, launchSquadron, launchesLeft, recallSquadron, squadronsOf } from '../core/air';
import { toWorld } from '../render/shipView';
import * as THREE from 'three';
import type { Engine } from '../render/engine';
import type { WorldView } from '../render/world';
import { AIM_RED } from '../render/world';
import type { Effects } from '../render/effects';
import { SalvoAnimation } from '../render/shellAnimation';
import type { Settings } from '../platform/settings';
import { button, el, repeatButton } from '../ui/dom';
import { Binoculars } from './binoculars';
import { audio } from '../platform/audio';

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
  /** Einmaliger Hinweis (Anleitung) */
  hint: (key: string) => void;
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
  /** Ebene für Vollbild-Einblendungen (Fernglas) unter dem HUD */
  hudRoot: HTMLElement;
  /** Platz für den Fernglas-Knopf (oben rechts) */
  tools: HTMLElement;
  /**
   * Schießübung (Testfahrt): Echtzeit-Nachladen statt Zügen, unbegrenzte Munition, keine
   * Flugzeuge und kein „Zug beenden“. Liefert die Restladezeit (s) einer Waffengruppe.
   */
  practice?: { reloadLeft: (group: WeaponGroupId) => number };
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

/** Länge der Richtungslinie (m): für alle Geschütze gleich, verrät also keine Schussweite. */
const AIM_LINE_LENGTH = 1200;

/** Feuerphase: Zielen und Schießen mit allen Geschützgruppen. */
export class FirePanel {
  private group: GunGroupId = 'main';
  /** Torpedos bzw. Wasserbomben statt Geschützen */
  private special: 'torpedo' | 'depthCharge' | 'air' | null = null;
  /** Träger: Geschütze ausdrücklich gewählt (sonst zuerst Flugzeuge) */
  private gunsPicked = false;
  private airSel: string | null = null;
  private airTarget: { x: number; y: number; shipId: string | null } | null = null;
  private dcDepth = 30;
  private dcTimers: number[] = [];
  private target: string | null = null;
  private salvo: SalvoAnimation | null = null;
  private readonly valueEls = { bearing: el('span'), elevation: el('span'), range: el('div', { class: 'rudder-value', style: 'min-width:120px' }) };
  private rangeCache = { key: '', range: 0 };
  private scope: Binoculars | null = null;

  constructor(private readonly d: FirePanelDeps) {
    d.right.classList.add('fire');
    this.ensureGroup();
    this.render();
  }

  /** Salve fliegt gerade (Kamera gehört der Granate) */
  get busy(): boolean {
    return this.salvo !== null;
  }

  private ship(): ShipState | null {
    const s = this.d.getState().ships.find((x) => x.id === this.d.selected());
    return s && !s.sunk ? s : null;
  }

  private ensureGroup(): void {
    const ship = this.ship();
    if (!ship) return;
    if (this.special === 'torpedo' && !torpedoSpec(ship)) this.special = null;
    if (this.special === 'depthCharge' && !depthChargeSpec(ship)) this.special = null;
    const carrier = SHIP_CLASSES[ship.classId].squadrons !== undefined && !this.d.practice;
    if (this.special === 'air' && !carrier) this.special = null;
    if (!this.special && carrier && !this.gunsPicked) this.special = 'air';
    if (this.special === 'air' || this.special === 'torpedo') this.d.hint(this.special);
    if (this.special === 'air') {
      const sq = squadronsOf(this.d.getState(), ship.id);
      if (!sq.some((q) => q.id === this.airSel)) {
        this.airSel = sq.find((q) => q.status === 'deck')?.id ?? sq[0]?.id ?? null;
        this.airTarget = null;
      }
      return;
    }
    // Getauchtes U-Boot oder Schiff ohne Geschütze: gleich Torpedos
    if (!this.special && (ship.depth > 1 || !GUN_GROUPS.some((g) => gunSpec(ship, g))) && torpedoSpec(ship)) this.special = 'torpedo';
    if (this.special === 'torpedo') {
      this.d.hint('torpedo');
      if (!ship.torpedoAim) {
        const st = this.d.getState();
        const gunAim = GUN_GROUPS.map((g) => ship.aim[g]).find((a) => a);
        const bearing = gunAim?.bearing ?? (ship.depth > 1 ? ship.motion.heading : defaultAim(st, ship).bearing);
        this.d.commit(setTorpedoAim(st, ship.id, defaultTorpedoAim(ship, bearing)), false);
      }
      return;
    }
    if (this.special === 'depthCharge') {
      this.dcDepth = ship.dcDepth;
      return;
    }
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
    this.d.left.replaceChildren(ship && !this.scope ? this.d.infoPanel(ship) : el('div'));
    this.d.tools.replaceChildren(ship ? button(this.scope ? 'Fernglas ✕' : '🔭 Fernglas', () => this.toggleScope(), `small ${this.scope ? 'active' : ''}`) : '');
    if (this.salvo) return;
    if (!this.d.practice) this.d.tools.append(button('Zug beenden ✓', () => this.d.endTurn(), 'small'));
    this.d.action.replaceChildren(el('div', { class: 'col', style: 'align-items:flex-end' },
      button(this.special === 'depthCharge' ? 'WERFEN!' : this.special === 'torpedo' ? 'TORPEDO LOS!' : this.special === 'air' ? this.airButtonLabel() : 'FEUER!', () => this.fire(), 'danger big-action')));
    if (this.special !== 'torpedo') this.d.world.setTorpedoFan(null, [], 0, 0);
    if (this.special !== 'depthCharge') this.d.world.setDepthChargePattern(null, 0);
    if (ship && this.special) {
      if (this.special !== 'air') {
        this.d.world.setAimLine(null, 0, 0, 0);
        this.d.world.setCrosshair(null);
      }
      if (this.special === 'torpedo') this.renderTorpedo(ship);
      else if (this.special === 'air') this.renderAir(ship);
      else this.renderDepthCharge(ship);
      return;
    }
    this.d.world.setTorpedoFan(null, [], 0, 0);
    this.d.world.setDepthChargePattern(null, 0);
    if (!ship || !gunSpec(ship, this.group)) {
      this.d.right.replaceChildren(el('div', { class: 'panel', text: ship ? 'Keine Geschütze' : 'Kein Schiff gewählt' }));
      this.d.bottom.replaceChildren();
      return;
    }
    const aim = this.aim()!;
    const groups = this.weaponButtons(ship);
    const st = groupStatus(ship, this.group, aim.bearing)!;
    const bearing = st.mounts.filter((m) => m.canBear && !m.destroyed).length;
    const w = this.d.getState().weather;
    this.d.right.replaceChildren(el('div', { class: 'panel col', style: 'gap:4px' },
      ...groups,
      el('div', { class: 'row' },
        button('AP', () => this.changeAim({ ammo: 'AP' }), `small ${aim.ammo === 'AP' ? 'active' : ''}`),
        button('HE', () => this.changeAim({ ammo: 'HE' }), `small ${aim.ammo === 'HE' ? 'active' : ''}`),
        el('span', { class: 'label', style: 'font-size:10px', text: aim.ammo === 'AP' ? 'Panzer-\nsprenggr.' : 'Spreng-\ngranate' })),
      el('div', { class: 'sub', style: 'font-size:12px;color:var(--muted)' },
        `${bearing}/${st.mounts.length} Lafetten${st.mounts.some((m) => m.jammed) ? ` (${st.mounts.filter((m) => m.jammed).length} verklemmt)` : ''} · `, windArrow(w.windFrom), ` ${w.windSpeed.toFixed(0)} m/s · See ${w.seaState}`)));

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

  /** Auswahlknöpfe aller Waffen des Schiffs (Geschützgruppen, Torpedos, Wasserbomben). */
  private weaponButtons(ship: ShipState): HTMLElement[] {
    const mk = (title: string, sub: string, active: boolean, onClick: () => void): HTMLElement => {
      const b = button('', onClick, `small ${active ? 'active' : ''}`);
      b.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;line-height:1.15;padding:4px 10px;min-width:150px';
      b.append(el('span', { text: title }), el('span', { style: 'font-size:11px;font-weight:500;opacity:.85', text: sub }));
      return b;
    };
    const out = GUN_GROUPS.filter((g) => gunSpec(ship, g)).map((g) => {
      const gun = gunSpec(ship, g)!;
      const a = ship.aim[g];
      const st = groupStatus(ship, g, a?.bearing ?? ship.motion.heading)!;
      const sub = ship.depth > 1 ? 'nur aufgetaucht'
        : this.d.practice ? (st.salvosLeft > 0 ? 'feuerbereit' : 'lädt nach …')
        : `Salven ${st.salvosLeft}/${gun.salvosPerRound} · ${st.ammo} Schuss`;
      return mk(`${GROUP_LABEL[g]} ${gun.caliber} mm`, sub,
        !this.special && g === this.group, () => { this.special = null; this.gunsPicked = true; this.group = g; this.ensureGroup(); this.render(); });
    });
    if (SHIP_CLASSES[ship.classId].squadrons && !this.d.practice) {
      const st = this.d.getState();
      const sq = squadronsOf(st, ship.id);
      out.unshift(mk('Flugzeuge', `${sq.filter((q) => q.status === 'deck').length} Staffeln an Deck · ${launchesLeft(st, ship.id)} Starts`, this.special === 'air',
        () => { this.special = 'air'; this.ensureGroup(); this.render(); }));
    }
    const tp = torpedoSpec(ship);
    if (tp && ship.weapons.torpedo) {
      const ws = ship.weapons.torpedo;
      out.push(mk('Torpedos', this.d.practice ? 'bereit · unbegrenzt' : `${ws.salvosFired > 0 ? `${ws.salvosFired} los` : 'bereit'} · ${ws.ammo} übrig`, this.special === 'torpedo',
        () => { this.special = 'torpedo'; this.ensureGroup(); this.render(); }));
    }
    const dc = depthChargeSpec(ship);
    if (dc && ship.weapons.depthCharge) {
      const ws = ship.weapons.depthCharge;
      const dcSub = this.d.practice ? (ws.salvosFired > 0 ? 'lädt nach …' : 'bereit')
        : `${ws.salvosFired > 0 ? 'geworfen' : 'bereit'} · ${ws.ammo} übrig`;
      out.push(mk('Wasserbomben', dcSub, this.special === 'depthCharge',
        () => { this.special = 'depthCharge'; this.ensureGroup(); this.render(); }));
    }
    return out;
  }

  // ---- Torpedos ----------------------------------------------------------------

  private readonly torpEls = { bearing: el('span'), status: el('div', { class: 'sub', style: 'font-size:12px;color:var(--muted);max-width:220px' }) };

  private changeTorpedo(patch: Partial<TorpedoAim>): void {
    const ship = this.ship();
    if (!ship || this.salvo) return;
    const aim = ship.torpedoAim ?? defaultTorpedoAim(ship, ship.motion.heading);
    try {
      this.d.commit(setTorpedoAim(this.d.getState(), ship.id, { ...aim, ...patch }), false);
    } catch (e) {
      if (e instanceof RuleError) this.d.toast(e.message); else throw e;
    }
    this.refreshTorpedo();
  }

  private renderTorpedo(ship: ShipState): void {
    const spec = torpedoSpec(ship)!;
    this.d.right.replaceChildren(el('div', { class: 'panel col', style: 'gap:4px' },
      ...this.weaponButtons(ship),
      el('div', { class: 'sub', style: 'font-size:12px;color:var(--muted)', text: `${spec.speedKn} kn · ${(spec.range / 1000).toFixed(1)} km · ${(knotsToMs(spec.speedKn) * 60 / 1000).toFixed(2)} km/Rd.` }),
      this.torpEls.status));
    const t = (): TorpedoAim => this.ship()?.torpedoAim ?? defaultTorpedoAim(ship, ship.motion.heading);
    this.d.bottom.replaceChildren(el('div', { class: 'panel rudder-panel', style: 'gap:4px;flex-wrap:wrap;justify-content:center' },
      el('span', { class: 'label', text: 'Richtung' }),
      repeatButton('«', () => this.changeTorpedo({ bearing: t().bearing - 5 * DEG })),
      repeatButton('‹', () => this.changeTorpedo({ bearing: t().bearing - 0.5 * DEG })),
      el('div', { class: 'rudder-value', style: 'min-width:54px' }, this.torpEls.bearing),
      repeatButton('›', () => this.changeTorpedo({ bearing: t().bearing + 0.5 * DEG })),
      repeatButton('»', () => this.changeTorpedo({ bearing: t().bearing + 5 * DEG })),
      el('span', { class: 'sub', style: 'font-size:12px;color:var(--muted);margin-left:6px', text: 'Je Schuss ein Torpedo – dazwischen neu ausrichten' })));
    this.refreshTorpedo();
  }

  private refreshTorpedo(): void {
    const ship = this.ship();
    if (!ship || this.special !== 'torpedo') return;
    const spec = torpedoSpec(ship);
    const aim = ship.torpedoAim;
    if (!spec || !aim) return;
    const st = torpedoStatus(ship, aim.bearing)!;
    this.torpEls.bearing.textContent = `${bearingText(aim.bearing)}°`;
    const ws = ship.weapons.torpedo!;
    const fired = ws.salvosFired > 0 && !this.d.practice ? `${ws.salvosFired} in diesem Zug abgefeuert · ` : '';
    const left = this.d.practice ? '' : `${st.ammo} übrig · `;
    this.torpEls.status.textContent = st.blocked ?? `${fired}${left}${st.tubesReady}/${st.tubesTotal} Rohre schwenkbar`;
    this.torpEls.status.style.color = st.blocked ? 'var(--danger)' : 'var(--muted)';
    this.d.world.setTorpedoFan(st.ammo > 0 ? { x: ship.motion.x, y: ship.motion.y } : null, [aim.bearing],
      knotsToMs(spec.speedKn) * 60, spec.range, st.blocked ? 0x8a8f96 : AIM_RED);
  }

  /** Vorhalt: Kurs, auf dem ein Torpedo das Ziel bei gleichbleibender Fahrt trifft. */
  private interceptBearing(ship: ShipState, tgt: ShipState): number {
    const spec = torpedoSpec(ship)!;
    const v = knotsToMs(spec.speedKn);
    const px = tgt.motion.x - ship.motion.x, py = tgt.motion.y - ship.motion.y;
    const vx = Math.sin(tgt.motion.heading) * tgt.motion.speed, vy = Math.cos(tgt.motion.heading) * tgt.motion.speed;
    const a = vx * vx + vy * vy - v * v, b = 2 * (px * vx + py * vy), c = px * px + py * py;
    let t = -1;
    if (Math.abs(a) < 1e-6) t = -c / b;
    else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const t1 = (-b - Math.sqrt(disc)) / (2 * a), t2 = (-b + Math.sqrt(disc)) / (2 * a);
        t = Math.min(...[t1, t2].filter((x) => x > 0), Infinity);
      }
    }
    if (!(t > 0 && Number.isFinite(t))) return Math.atan2(px, py);
    return Math.atan2(px + vx * t, py + vy * t);
  }

  // ---- Flugzeuge ----------------------------------------------------------------

  private airButtonLabel(): string {
    const q = this.d.getState().squadrons.find((x) => x.id === this.airSel);
    return q && q.status !== 'deck' ? 'RÜCKRUF' : 'STARTEN';
  }

  private renderAir(ship: ShipState): void {
    const st = this.d.getState();
    const sq = squadronsOf(st, ship.id);
    const sel = sq.find((q) => q.id === this.airSel) ?? null;
    this.d.right.replaceChildren(el('div', { class: 'panel col', style: 'gap:4px' },
      ...this.weaponButtons(ship),
      el('div', { class: 'sub', style: 'font-size:12px;color:var(--muted);max-width:220px', text: 'Staffel wählen, Ziel antippen, starten. Sie fliegt im Rundenende.' })));
    const short: Record<string, string> = { torpedoBomber: 'Torpedo', diveBomber: 'Sturzkampf', fighter: 'Jäger' };
    const chips = sq.map((q) => {
      const b = button('', () => { this.airSel = q.id; this.airTarget = null; this.render(); }, `small ${q.id === this.airSel ? 'active' : ''}`);
      b.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;line-height:1.1;padding:3px 8px';
      b.append(el('span', { text: `${short[q.type]} ${q.planes}/${q.maxPlanes}` }),
        el('span', { style: 'font-size:10px;font-weight:500;opacity:.85', text: q.status === 'deck' ? 'an Deck' : `✈ ${STATUS_LABEL[q.status]}` }));
      return b;
    });
    let info: string;
    if (!sel) info = 'Keine Staffeln mehr.';
    else if (sel.status !== 'deck') info = `${SQUADRON_LABEL[sel.type]}: ${STATUS_LABEL[sel.status]} – „Rückruf“ holt sie zum Träger.`;
    else if (!this.airTarget) info = sel.type === 'fighter' ? 'Patrouillenpunkt auf der Karte antippen (Jäger schützen den Luftraum).' : 'Ziel antippen: gegnerisches Schiff oder Wasserpunkt.';
    else {
      const tgt = this.airTarget.shipId ? st.ships.find((s) => s.id === this.airTarget!.shipId) : null;
      const d = Math.hypot(this.airTarget.x - ship.motion.x, this.airTarget.y - ship.motion.y);
      const eta = etaRounds(sel, this.airTarget.x, this.airTarget.y);
      info = `${tgt ? `Ziel ${tgt.name}` : sel.type === 'fighter' ? 'Patrouille' : 'Zielgebiet'} · ${(d / 1000).toFixed(1)} km · ${eta <= 1 ? 'Ankunft im nächsten Rundenende' : `≈ ${Math.ceil(eta)} Runden`}`;
    }
    if (launchesLeft(st, ship.id) <= 0 && sel?.status === 'deck') info = 'In dieser Runde starten keine weiteren Staffeln.';
    this.d.bottom.replaceChildren(
      el('div', { class: 'panel rudder-panel', style: 'gap:4px;flex-wrap:wrap;justify-content:center' }, ...chips),
      el('div', { class: 'panel rudder-panel', style: 'min-height:0;padding:6px 12px' }, el('span', { class: 'sub', style: 'font-size:13px', text: info })));
    if (this.airTarget && sel?.status === 'deck') {
      const b = Math.atan2(this.airTarget.x - ship.motion.x, this.airTarget.y - ship.motion.y);
      const d = Math.hypot(this.airTarget.x - ship.motion.x, this.airTarget.y - ship.motion.y);
      this.d.world.setAimLine({ x: ship.motion.x, y: ship.motion.y }, b, d, d);
      this.d.world.setCrosshair(this.airTarget);
    } else {
      this.d.world.setAimLine(null, 0, 0, 0);
      this.d.world.setCrosshair(null);
    }
  }

  private launchAir(ship: ShipState): void {
    const st = this.d.getState();
    const q = st.squadrons.find((x) => x.id === this.airSel);
    if (!q) return;
    try {
      if (q.status !== 'deck') {
        this.d.commit(recallSquadron(st, q.id), true);
        this.d.toast(`${SQUADRON_LABEL[q.type]} kehren zum Träger zurück.`);
      } else {
        if (!this.airTarget) { this.d.toast('Erst ein Ziel auf der Karte antippen.'); return; }
        this.d.commit(launchSquadron(st, q.id, this.airTarget), true);
        this.d.toast(`${SQUADRON_LABEL[q.type]} gestartet – sie fliegen im Rundenende.`);
        this.airTarget = null;
        this.airSel = squadronsOf(this.d.getState(), ship.id).find((x) => x.status === 'deck')?.id ?? this.airSel;
      }
    } catch (e) {
      if (e instanceof RuleError) this.d.toast(e.message); else throw e;
      return;
    }
    this.render();
  }

  // ---- Wasserbomben -------------------------------------------------------------

  private dcPattern(ship: ShipState): { x: number; y: number }[] {
    const dc = depthChargeSpec(ship)!;
    const spec = SHIP_CLASSES[ship.classId];
    const s = Math.sin(ship.motion.heading), c = Math.cos(ship.motion.heading);
    const at = (u: number, v: number): { x: number; y: number } => ({ x: ship.motion.x + u * s + v * c, y: ship.motion.y + u * c - v * s });
    const stern = -spec.length / 2;
    return [at(stern - 15, 0), at(stern - 60, 0), at(stern + 10, dc.throwRange), at(stern + 10, -dc.throwRange)];
  }

  private renderDepthCharge(ship: ShipState): void {
    const dc = depthChargeSpec(ship)!;
    const ws = ship.weapons.depthCharge!;
    const sonar = SHIP_CLASSES[ship.classId].sonarRange;
    this.d.right.replaceChildren(el('div', { class: 'panel col', style: 'gap:4px' },
      ...this.weaponButtons(ship),
      el('div', { class: 'sub', style: 'font-size:12px;color:var(--muted)', text: `4 Bomben · ±${dc.throwRange} m · Radius ${dc.lethalRadius} m` }),
      sonar > 0 ? el('div', { class: 'sub', style: 'font-size:12px;color:var(--muted)', text: `Sonar ${(sonar / 1000).toFixed(1)} km` }) : null));
    this.d.bottom.replaceChildren(el('div', { class: 'panel rudder-panel', style: 'gap:6px;flex-wrap:wrap;justify-content:center' },
      el('span', { class: 'label', text: 'Zündtiefe' }),
      ...DC_DEPTHS.map((d) => button(`${d} m`, () => { this.dcDepth = d; this.render(); }, `small ${this.dcDepth === d ? 'active' : ''}`)),
      el('span', { class: 'sub', style: 'font-size:12px;color:var(--muted);margin-left:6px', text: 'Sehrohrtiefe ≈ 12 m · tief ≈ 45 m' })));
    this.d.world.setDepthChargePattern(ws.salvosFired > 0 ? null : this.dcPattern(ship), dc.lethalRadius);
  }

  private dropCharges(ship: ShipState): void {
    let result;
    try {
      result = dropDepthCharges(this.d.getState(), ship.id, this.dcDepth);
    } catch (e) {
      if (e instanceof RuleError) this.d.toast(e.message); else throw e;
      return;
    }
    const pendingSink = new Set(result.sunk);
    this.d.world.deferSinking(pendingSink);
    this.d.commit(result.state, true);
    this.d.world.setDepthChargePattern(null, 0);
    const v = new THREE.Vector3();
    result.blasts.forEach((b, i) => {
      // Wurf, dann Detonation nach der Sinkzeit (zeitlich gerafft)
      this.dcTimers.push(window.setTimeout(() => this.d.effects.splash(toWorld(b.x, b.y, v).clone(), 40), i * 180));
      const delay = 900 + Math.min(2600, b.delay * 140) + i * 220;
      this.dcTimers.push(window.setTimeout(() => {
        const p = toWorld(b.x, b.y, new THREE.Vector3());
        this.d.effects.splash(p, 300);
        if (b.hits.length > 0) {
          this.d.effects.floatingText(p.clone().setY(40), 'Treffer! Öl und Trümmer', 'good');
          for (const h of b.hits) if (pendingSink.delete(h.shipId)) this.d.world.releaseSinking(h.shipId);
        }
      }, delay));
    });
    const total = 900 + 2600 + result.blasts.length * 400;
    this.dcTimers.push(window.setTimeout(() => {
      this.d.world.releaseSinking();
      const hits = result.blasts.reduce((a, b) => a + b.hits.length, 0);
      if (hits === 0) this.d.toast('Wasserbomben detoniert – kein Kontakt');
      if (this.d.getState().phase === 'gameOver') this.d.gameOver();
    }, total));
    this.render();
  }

  private refreshValues(): void {
    const ship = this.ship();
    const aim = this.aim();
    if (!ship || !aim || this.special) return;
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
    // Richtungslinie mit fester Länge – unabhängig von Geschütz und Rohrerhöhung
    const len = AIM_LINE_LENGTH;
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
    const ship = this.ship();
    if (this.scope && ship) {
      this.scope.setShip(ship);
      this.scope.keepInView(this.scopeBearing(ship));
    } else if (this.scope) this.closeScope();
    this.render();
  }

  /**
   * Tippen im Fernglas: richtet die Linie genau auf die angetippte Stelle aus (auch auf einen
   * Punkt vor dem Ziel). Das Glas bleibt stehen. Liefert false, wenn das Fernglas zu ist.
   */
  tapScope(clientX: number, clientY: number): boolean {
    if (!this.scope) return false;
    const b = this.scope.bearingAt(clientX, clientY);
    if (b === null || this.salvo) return true;
    if (this.special === 'torpedo') this.changeTorpedo({ bearing: wrapAngle(b) });
    else if (!this.special && this.aim()) {
      this.changeAim({ bearing: wrapAngle(b) });
      this.render();
    }
    return true;
  }

  tapEnemy(id: string): void {
    const ship = this.ship();
    const tgt = this.d.getState().ships.find((s) => s.id === id);
    if (!ship || !tgt || this.salvo) return;
    this.target = id;
    if (this.special === 'air') {
      this.airTarget = { x: tgt.motion.x, y: tgt.motion.y, shipId: tgt.id };
      this.render();
      return;
    }
    if (this.special === 'torpedo') {
      const b = this.d.settings().aimAssist ? this.interceptBearing(ship, tgt) : Math.atan2(tgt.motion.x - ship.motion.x, tgt.motion.y - ship.motion.y);
      this.changeTorpedo({ bearing: wrapAngle(b) });
      return;
    }
    if (this.special) return;
    const bearing = wrapAngle(Math.atan2(tgt.motion.x - ship.motion.x, tgt.motion.y - ship.motion.y));
    this.changeAim({ bearing });
    if (this.d.settings().aimAssist) this.autoElevation();
    this.render();
  }

  tapWater(p: { x: number; y: number }): void {
    const ship = this.ship();
    if (!ship || this.salvo) return;
    this.target = null;
    if (this.special === 'torpedo') {
      this.changeTorpedo({ bearing: wrapAngle(Math.atan2(p.x - ship.motion.x, p.y - ship.motion.y)) });
      return;
    }
    if (this.special === 'air') {
      this.airTarget = { x: p.x, y: p.y, shipId: null };
      this.render();
      return;
    }
    if (this.special) return;
    this.changeAim({ bearing: wrapAngle(Math.atan2(p.x - ship.motion.x, p.y - ship.motion.y)) });
    this.render();
  }

  // ---- Feuern ------------------------------------------------------------------

  private launchTorpedoes(ship: ShipState): void {
    let r;
    try {
      r = fireTorpedoes(this.d.getState(), ship.id);
    } catch (e) {
      if (e instanceof RuleError) this.d.toast(e.message); else throw e;
      return;
    }
    this.d.commit(r.state, true);
    for (const t of r.launched) {
      const p = toWorld(t.x, t.y, new THREE.Vector3());
      this.d.effects.splash(p, 60);
      audio.torpedoLaunch(this.d.engine.rig.camera.position.distanceTo(p));
    }
    const n = r.state.ships.find((x) => x.id === ship.id)?.weapons.torpedo?.salvosFired ?? 1;
    if (this.d.practice) this.d.toast('Torpedo läuft!');
    else this.d.toast(n === 1 ? 'Torpedo im Wasser – er läuft im Rundenende. Neu ausrichten und weiter schießen.' : `${n}. Torpedo im Wasser.`);
    this.render();
  }

  private fire(): void {
    const ship = this.ship();
    if (!ship || this.salvo) return;
    if (this.d.practice && this.special !== 'torpedo') {
      const g: WeaponGroupId = this.special === 'depthCharge' ? 'depthCharge' : this.group;
      const ws = ship.weapons[g];
      const gun = gunSpec(ship, this.group);
      const empty = g === 'depthCharge' ? (ws?.salvosFired ?? 0) > 0 : !!gun && !!ws && ws.salvosFired >= gun.salvosPerRound;
      if (empty) {
        this.d.toast(`Lädt nach – noch ${Math.ceil(this.d.practice.reloadLeft(g))} s`);
        return;
      }
    }
    if (this.special === 'torpedo') { this.launchTorpedoes(ship); return; }
    if (this.special === 'depthCharge') { this.dropCharges(ship); return; }
    if (this.special === 'air') { this.launchAir(ship); return; }
    // Mit Granatenkamera das Fernglas schließen, sonst die Einschläge darin beobachten
    if (this.scope && this.d.settings().shellCamera) this.closeScope();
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
      if (this.scope) { this.d.setStatus('Feuer'); this.render(); return; }
      const pos = this.d.world.positionOf(ship.id);
      if (pos) this.d.engine.rig.focus(pos, Math.max(450, SHIP_CLASSES[ship.classId].length * 3.2));
      this.d.setStatus('Feuer');
      this.render();
    });
  }

  // ---- Fernglas ---------------------------------------------------------------

  private scopeBearing(ship: ShipState): number {
    if (this.special === 'torpedo' && ship.torpedoAim) return ship.torpedoAim.bearing;
    if (!this.special && ship.aim[this.group]) return ship.aim[this.group]!.bearing;
    if (this.special === 'air' && this.airTarget) return Math.atan2(this.airTarget.x - ship.motion.x, this.airTarget.y - ship.motion.y);
    return ship.motion.heading;
  }

  private toggleScope(): void {
    if (this.scope) {
      this.closeScope();
      const ship = this.ship();
      const pos = ship ? this.d.world.positionOf(ship.id) : null;
      if (ship && pos) this.d.engine.rig.focus(pos, Math.max(450, SHIP_CLASSES[ship.classId].length * 3.2));
    } else {
      const ship = this.ship();
      if (!ship) return;
      this.d.hint('binoculars');
      this.scope = new Binoculars(this.d.engine, this.d.world, ship, this.scopeBearing(ship), this.d.hudRoot);
    }
    this.render();
  }

  /** Fernglas schließen (z. B. für die Kartenansicht). */
  closeScope(): void {
    if (!this.scope) return;
    this.scope.dispose();
    this.scope = null;
    this.d.engine.rig.onScopeTurn = null;
    if (!this.salvo) this.render();
  }

  /** Neu zeichnen (z. B. wenn in der Schießübung eine Waffe nachgeladen ist). */
  refresh(): void {
    if (!this.salvo) this.render();
  }

  /** Richtungslinie, Torpedolinie bzw. Wasserbombenmuster dem fahrenden Schiff nachführen. */
  followShip(): void {
    const ship = this.ship();
    if (!ship || this.salvo) return;
    if (this.special === 'torpedo') this.refreshTorpedo();
    else if (this.special === 'depthCharge') {
      const ws = ship.weapons.depthCharge;
      const dc = depthChargeSpec(ship);
      if (ws && dc) this.d.world.setDepthChargePattern(ws.salvosFired > 0 ? null : this.dcPattern(ship), dc.lethalRadius);
    } else if (!this.special) this.refreshValues();
  }

  update(dt: number): void {
    this.salvo?.update(dt);
    this.scope?.update(this.d.getState());
    const ship = this.ship();
    const aim = this.aim();
    if (ship && aim && !this.special) this.d.world.aimTurrets(ship.id, this.group, aim.bearing, aim.elevation);
  }

  dispose(): void {
    this.scope?.dispose();
    this.scope = null;
    this.d.engine.rig.onScopeTurn = null;
    this.salvo?.finish();
    for (const t of this.dcTimers) window.clearTimeout(t);
    this.d.world.releaseSinking();
    this.d.world.setTorpedoFan(null, [], 0, 0);
    this.d.world.setDepthChargePattern(null, 0);
    this.d.world.setAimLine(null, 0, 0, 0);
    this.d.world.setCrosshair(null);
    this.d.left.replaceChildren();
    this.d.tools.replaceChildren();
    this.d.right.classList.remove('fire');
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

