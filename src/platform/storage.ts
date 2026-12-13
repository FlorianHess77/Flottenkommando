/**
 * Spielstand-Speicher in IndexedDB. Die laufende Partie liegt unter dem Schlüssel "current".
 */
import { deserializeGame, serializeGame } from '../core/serialize';
import type { GameState } from '../core/state';

const DB_NAME = 'flottenkommando';
const STORE = 'saves';
const KEY = 'current';

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB nicht verfügbar'));
  });
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error ?? new Error('Speicherfehler'));
    t.onabort = () => reject(t.error ?? new Error('Speichervorgang abgebrochen'));
  });
}

export class GameStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory | undefined = globalThis.indexedDB) {}

  private db(): Promise<IDBDatabase> {
    if (!this.factory) return Promise.reject(new Error('IndexedDB nicht verfügbar'));
    this.dbPromise ??= openDb(this.factory);
    return this.dbPromise;
  }

  async save(state: GameState): Promise<void> {
    const db = await this.db();
    await tx(db, 'readwrite', (s) => s.put(serializeGame(state), KEY));
  }

  /** Lädt die laufende Partie; null, wenn keine (gültige) vorhanden ist. */
  async load(): Promise<GameState | null> {
    const db = await this.db();
    const raw = await tx<unknown>(db, 'readonly', (s) => s.get(KEY));
    if (typeof raw !== 'string') return null;
    try {
      return deserializeGame(raw);
    } catch {
      return null;
    }
  }

  async clear(): Promise<void> {
    const db = await this.db();
    await tx(db, 'readwrite', (s) => s.delete(KEY));
  }
}
