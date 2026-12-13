import { createGame, type GameSetup } from '../src/core/setup';
import type { ShipClassId } from '../src/core/config/ships';
import type { GameState } from '../src/core/state';

export function makeGame(players = 2, fleet: ShipClassId[] = ['destroyer'], seed = 1, roundLimit = 0): GameState {
  const setup: GameSetup = {
    seed,
    options: { roundLimit, weather: 'clear', time: 'day' },
    players: Array.from({ length: players }, (_, i) => ({
      name: `P${i + 1}`,
      color: 0xff0000 + i,
      nation: (['rn', 'usn', 'km', 'ijn'] as const)[i]!,
      fleet,
    })),
  };
  return createGame(setup);
}
