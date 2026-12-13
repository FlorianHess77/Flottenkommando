import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { makeGame } from './helpers';
import { deserializeGame, serializeGame, SaveFormatError } from '../src/core/serialize';
import { GameStorage } from '../src/platform/storage';
import { executeMovement } from '../src/core/turn';
import { nextFloat } from '../src/core/rng';

describe('Speichern und Laden', () => {
  it('Zustand übersteht JSON-Rundreise unverändert', () => {
    const s = executeMovement(makeGame(3, ['battleship', 'destroyer'])).state;
    expect(deserializeGame(serializeGame(s))).toEqual(s);
  });

  it('Zufallsgenerator läuft nach dem Laden identisch weiter', () => {
    const s = makeGame(2);
    nextFloat(s.rng);
    const loaded = deserializeGame(serializeGame(s));
    expect(nextFloat(loaded.rng)).toBe(nextFloat(s.rng));
  });

  it('lehnt beschädigte oder fremde Daten ab', () => {
    expect(() => deserializeGame('kaputt')).toThrow(SaveFormatError);
    expect(() => deserializeGame('{"version":1}')).toThrow(SaveFormatError);
    const s = makeGame(2);
    const bad = JSON.parse(serializeGame(s));
    bad.ships[0].classId = 'yacht';
    expect(() => deserializeGame(JSON.stringify(bad))).toThrow(SaveFormatError);
    const bad2 = JSON.parse(serializeGame(s));
    bad2.current = 7;
    expect(() => deserializeGame(JSON.stringify(bad2))).toThrow(SaveFormatError);
  });

  it('speichert in IndexedDB und lädt wieder', async () => {
    const store = new GameStorage();
    expect(await store.load()).toBeNull();
    const s = executeMovement(makeGame(2)).state;
    await store.save(s);
    expect(await store.load()).toEqual(s);
    await store.clear();
    expect(await store.load()).toBeNull();
  });
});
