/**
 * Schadensmodell (Grundstufe, Meilenstein 3). Meilenstein 4 ergänzt Ausfälle einzelner
 * Systeme, Brände, Wassereinbruch und Munitionskammerexplosionen.
 */
import type { AmmoType } from './armor';
import type { ShellHit } from './artillery';
import type { GameState, PlayerId, ShipState } from './state';
import { applyStructureDamage } from './turn';

export function applyHit(state: GameState, ship: ShipState, hit: ShellHit, by: PlayerId, _ammo: AmmoType): void {
  applyStructureDamage(state, ship, hit.damage, by);
}
