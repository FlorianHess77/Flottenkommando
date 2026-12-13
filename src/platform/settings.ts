import type { Quality } from '../render/ocean';

/** Benutzereinstellungen (lokal im Browser gespeichert). */
export interface Settings {
  volume: number;
  aimAssist: boolean;
  quality: Quality;
  shellCamera: boolean;
  tutorialDone: boolean;
}

const KEY = 'flottenkommando.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.7,
  aimAssist: false,
  quality: 'medium',
  shellCamera: true,
  tutorialDone: false,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Speicher nicht verfügbar (privater Modus) – Einstellungen gelten nur für diese Sitzung.
  }
}
