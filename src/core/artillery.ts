/**
 * Artillerie: Zielen, Salven abfeuern, Treffer auswerten.
 */
import { canSee, updateContacts } from './visibility';
import { recordShot } from './history';
import {
  SHIP_CLASSES, type GunSpec, type HitZone, type MountSpec, type ShipClassSpec, type WeaponGroupId,
} from './config/ships';
import {
  classifyHit, dirToLocal, impactAngle, internalZone, resolvePenetration, segmentShipHit, toLocal,
  type HitOutcome,
} from './armor';
import { dragConstant, simulateTrajectory, type TrajectoryPoint, type Vec3 } from './ballistics';
import { nextFloat, nextGaussian } from './rng';
import {
  addLog, cloneState, currentPlayer, windVector, type AimState, type GameState, type GunGroupId,
  type ShipState, type WeaponGroupState,
} from './state';
import { applyHit, applyNearMiss, logHit, recordHole, listDispersionFactor, type DamageEffect } from './damage';
import { RuleError, checkGameOver, updateEliminations } from './turn';
import { DEG, angleDiff, wrapAngle } from './units';

export const GUN_GROUPS: readonly GunGroupId[] = ['main', 'secondary'];
export const GROUP_LABEL: Readonly<Record<WeaponGroupId, string>> = {
  main: 'Hauptartillerie',
  secondary: 'Mittelartillerie',
  torpedo: 'Torpedorohre',
  depthCharge: 'Wasserbomben',
};

export function initialWeapons(spec: ShipClassSpec): Partial<Record<WeaponGroupId, WeaponGroupState>> {
  const result: Partial<Record<WeaponGroupId, WeaponGroupState>> = {};
  for (const [group, w] of Object.entries(spec.weapons) as [WeaponGroupId, NonNullable<ShipClassSpec['weapons'][WeaponGroupId]>][]) {
    let ammo = 0;
    if (w.kind === 'gun') {
      const barrels = spec.mounts.filter((m) => m.group === group).reduce((s, m) => s + m.barrels, 0);
      ammo = barrels * w.ammoPerBarrel;
    } else {
      ammo = w.ammo;
    }
    result[group] = { ammo, salvosFired: 0 };
  }
  return result;
}

export function gunSpec(ship: ShipState, group: GunGroupId): GunSpec | null {
  const w = SHIP_CLASSES[ship.classId].weapons[group];
  return w && w.kind === 'gun' ? w : null;
}

/** Position einer Lafette in Weltkoordinaten. */
export function mountWorldPosition(ship: ShipState, mount: MountSpec): Vec3 {
  const spec = SHIP_CLASSES[ship.classId];
  const u = mount.x * spec.length, v = mount.y * spec.beam;
  const s = Math.sin(ship.motion.heading), c = Math.cos(ship.motion.heading);
  return { x: ship.motion.x + u * s + v * c, y: ship.motion.y + u * c - v * s, z: Math.max(mount.z, spec.freeboard) + 1 };
}

/** Kann die Lafette in diese (rechtweisende) Richtung schwenken? */
export function mountCanBear(ship: ShipState, mount: MountSpec, bearing: number): boolean {
  const center = ship.motion.heading + mount.facing * DEG;
  return Math.abs(angleDiff(center, bearing)) <= mount.arc * DEG + 1e-6;
}

export interface GroupStatus {
  mounts: { index: number; mount: MountSpec; canBear: boolean; destroyed: boolean; jammed: boolean }[];
  barrelsReady: number;
  salvosLeft: number;
  ammo: number;
}

export function groupStatus(ship: ShipState, group: GunGroupId, bearing: number): GroupStatus | null {
  const gun = gunSpec(ship, group);
  const ws = ship.weapons[group];
  if (!gun || !ws) return null;
  const spec = SHIP_CLASSES[ship.classId];
  const mounts = spec.mounts
    .map((mount, index) => ({ index, mount }))
    .filter((m) => m.mount.group === group)
    .map((m) => ({ ...m, canBear: mountCanBear(ship, m.mount, bearing), destroyed: ship.destroyedMounts.includes(m.index) || ship.jammedMounts.includes(m.index), jammed: ship.jammedMounts.includes(m.index) }));
  const barrelsReady = mounts.filter((m) => m.canBear && !m.destroyed).reduce((s, m) => s + m.mount.barrels, 0);
  return { mounts, barrelsReady, salvosLeft: Math.max(0, gun.salvosPerRound - ws.salvosFired), ammo: ws.ammo };
}

/** Standard-Zielwerte: Richtung auf den nächsten Gegner, mittlere Erhöhung. */
export function defaultAim(state: GameState, ship: ShipState): AimState {
  let best: { d: number; b: number } | null = null;
  for (const o of state.ships) {
    if (o.sunk || o.owner === ship.owner || o.depth >= 3 || !canSee(state, ship.owner, o)) continue;
    const d = Math.hypot(o.motion.x - ship.motion.x, o.motion.y - ship.motion.y);
    if (!best || d < best.d) best = { d, b: Math.atan2(o.motion.x - ship.motion.x, o.motion.y - ship.motion.y) };
  }
  return { bearing: wrapAngle(best?.b ?? ship.motion.heading + Math.PI / 2), elevation: 5 * DEG, ammo: 'AP' };
}

export function setAim(state: GameState, shipId: string, group: GunGroupId, aim: AimState): GameState {
  if (state.phase !== 'fire') throw new RuleError('Zielen nur in der Feuerphase.');
  const next = cloneState(state);
  const ship = next.ships.find((s) => s.id === shipId);
  if (!ship || ship.sunk || ship.owner !== currentPlayer(next).id) throw new RuleError('Nicht dein Schiff.');
  const gun = gunSpec(ship, group);
  if (!gun) throw new RuleError('Diese Waffe hat das Schiff nicht.');
  ship.aim[group] = {
    bearing: wrapAngle(aim.bearing),
    elevation: Math.max(gun.minElevation * DEG, Math.min(gun.maxElevation * DEG, aim.elevation)),
    ammo: aim.ammo,
  };
  return next;
}

/** Streuung (Standardabweichung der Seitenrichtung, Radiant). */
export function dispersionSigma(state: GameState, ship: ShipState, gun: GunSpec): number {
  // Regen und Dunkelheit erschweren das Richten
  const w = state.weather;
  const dark = w.time === 'night' ? 1.25 : w.time === 'day' ? 1 : 1.1;
  return (gun.dispersion * 0.5 / 1000) * ship.fireControlPenalty * (1 + w.seaState * 0.08) * (1 + (w.rain ?? 0) * 0.25) * dark * listDispersionFactor(ship);
}

export interface ShellHit {
  shipId: string;
  zone: HitZone;
  mountIndex: number | null;
  outcome: HitOutcome;
  damage: number;
  armor: number;
  effectiveArmor: number;
  penetration: number;
  /** Einschlagpunkt */
  point: Vec3;
  /** Einschlagpunkt in Schiffskoordinaten */
  local: Vec3;
  /** Folgen des Treffers (Brand, Leck, …) */
  effects: DamageEffect[];
}

export interface ShellResult {
  mountIndex: number;
  trajectory: TrajectoryPoint[];
  impact: TrajectoryPoint;
  hit: ShellHit | null;
  /** Nahtreffer (Wasserfontäne direkt neben einem Schiff) */
  nearMissShip: string | null;
  /** Folgen eines Nahtreffers (z. B. Leck) */
  nearMissEffects: DamageEffect[];
  ammo: AimState['ammo'];
  caliber: number;
}

export interface SalvoResult {
  state: GameState;
  shells: ShellResult[];
  sunk: string[];
}

/**
 * Feuert eine Salve der Waffengruppe mit den aktuellen Zielwerten. Jedes Rohr jeder
 * Lafette, die in Zielrichtung schwenken kann, verschießt eine Granate.
 */
export function fireSalvo(state: GameState, shipId: string, group: GunGroupId): SalvoResult {
  if (state.phase !== 'fire') throw new RuleError('Feuern nur in der Feuerphase.');
  const next = cloneState(state);
  const player = currentPlayer(next);
  const ship = next.ships.find((s) => s.id === shipId);
  if (!ship || ship.sunk || ship.owner !== player.id) throw new RuleError('Nicht dein Schiff.');
  const gun = gunSpec(ship, group);
  const ws = ship.weapons[group];
  if (!gun || !ws) throw new RuleError('Diese Waffe hat das Schiff nicht.');
  const aim = ship.aim[group] ?? defaultAim(next, ship);
  ship.aim[group] = aim;
  const status = groupStatus(ship, group, aim.bearing)!;
  if (ship.depth > 1) throw new RuleError('Das Deckgeschütz ist nur aufgetaucht einsatzbereit.');
  if (status.salvosLeft <= 0) throw new RuleError('Keine Salve mehr in diesem Zug (Nachladen).');
  if (ws.ammo <= 0) throw new RuleError('Keine Munition mehr.');
  if (status.barrelsReady === 0) throw new RuleError('Kein Geschütz kann in diese Richtung schwenken.');

  const wind = windVector(next.weather);
  const k = dragConstant(gun);
  const sigma = dispersionSigma(next, ship, gun);
  // Getauchte U-Boote sind für Granaten nicht erreichbar
  const targets = next.ships.filter((s) => !s.sunk && s.id !== ship.id && s.depth < 3);
  const shells: ShellResult[] = [];
  const sunk: string[] = [];

  for (const m of status.mounts) {
    if (!m.canBear || m.destroyed) continue;
    const origin = mountWorldPosition(ship, m.mount);
    for (let b = 0; b < m.mount.barrels && ws.ammo > 0; b++) {
      ws.ammo -= 1;
      const az = aim.bearing + nextGaussian(next.rng) * sigma;
      const el = aim.elevation + nextGaussian(next.rng) * sigma * 0.3;
      const v0 = gun.muzzleVelocity * (1 + nextGaussian(next.rng) * 0.006);
      let hitShip: ShipState | null = null;
      let hitInfo: ReturnType<typeof segmentShipHit> = null;
      const tr = simulateTrajectory(origin, az, el, v0, k, wind, (a, bb) => {
        let best: { f: number; s: ShipState; h: NonNullable<ReturnType<typeof segmentShipHit>> } | null = null;
        for (const t of targets) {
          // Grobe Vorprüfung über den Abstand
          const spec = SHIP_CLASSES[t.classId];
          const r = spec.length / 2 + 40;
          if (Math.abs(bb.x - t.motion.x) > r || Math.abs(bb.y - t.motion.y) > r) continue;
          const h = segmentShipHit(t, a, bb);
          if (h && (!best || h.t < best.f)) best = { f: h.t, s: t, h };
        }
        if (!best) return null;
        hitShip = best.s;
        hitInfo = best.h;
        return best.f;
      });
      const shell: ShellResult = {
        mountIndex: m.index, trajectory: tr.points, impact: tr.impact, hit: null, nearMissShip: null, nearMissEffects: [], ammo: aim.ammo, caliber: gun.caliber,
      };
      const target = hitShip as ShipState | null;
      const info = hitInfo as ReturnType<typeof segmentShipHit>;
      if (target && info) {
        const tspec = SHIP_CLASSES[target.classId];
        const zoneInfo = classifyHit(tspec, info);
        const dirLocal = dirToLocal(target, tr.impactVelocity);
        const angle = impactAngle(dirLocal, zoneInfo.normal);
        const speed = Math.hypot(tr.impactVelocity.x, tr.impactVelocity.y, tr.impactVelocity.z);
        const pen = resolvePenetration(gun, aim.ammo, zoneInfo.armor, angle, speed, nextFloat(next.rng));
        let zone = zoneInfo.zone;
        if (pen.outcome === 'penetration' && zone === 'midship') zone = internalZone(tspec, info.local, nextFloat(next.rng));
        const damage = gun.damage * pen.damageFactor * (0.85 + nextFloat(next.rng) * 0.3);
        const hit: ShellHit = {
          shipId: target.id, zone, mountIndex: zoneInfo.mountIndex, outcome: pen.outcome, damage,
          armor: zoneInfo.armor, effectiveArmor: pen.effectiveArmor, penetration: pen.penetration,
          point: { x: tr.impact.x, y: tr.impact.y, z: tr.impact.z },
          local: { ...info.local },
          effects: [],
        };
        shell.hit = hit;
        const wasSunk = target.sunk;
        recordHole(target, info.local, info.face, pen.outcome, gun.caliber);
        hit.effects = applyHit(next, target, hit, player.id, aim.ammo, gun.caliber);
        logHit(next, target, {
          kind: 'shell', ...info.local, face: info.face, outcome: pen.outcome, zone, caliber: gun.caliber, ammo: aim.ammo,
          by: player.id, damage,
        });
        if (!wasSunk && target.sunk) sunk.push(target.id);
      } else {
        // Nahtreffer: Einschlag dicht neben einem Schiff
        for (const t of targets) {
          const spec = SHIP_CLASSES[t.classId];
          const d = Math.hypot(tr.impact.x - t.motion.x, tr.impact.y - t.motion.y);
          if (d < spec.length / 2 + 25) {
            shell.nearMissShip = t.id;
            shell.nearMissEffects = applyNearMiss(next, t, gun.caliber, toLocal(t, tr.impact), player.id);
            break;
          }
        }
      }
      next.impacts.push({ owner: player.id, round: next.round, x: tr.impact.x, y: tr.impact.y, hit: shell.hit !== null, shooter: ship.id });
      shells.push(shell);
    }
  }
  ws.salvosFired += 1;
  // Mündungsfeuer: das Schiff ist in dieser Runde weithin sichtbar
  ship.firedRound = next.round;
  recordShot(next, {
    s: ship.id, c: gun.caliber, x: Math.round(ship.motion.x), y: Math.round(ship.motion.y),
    i: shells.map((sh) => [Math.round(sh.impact.x), Math.round(sh.impact.y), sh.hit ? 1 : 0]),
  });
  updateContacts(next);
  const hits = shells.filter((s) => s.hit).length;
  addLog(next, `${ship.name} feuert ${shells.length} Granaten (${GROUP_LABEL[group]}): ${hits} Treffer.`, player.id);
  if (sunk.length > 0) {
    updateEliminations(next);
    checkGameOver(next);
  }
  return { state: next, shells, sunk };
}
