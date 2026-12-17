import type { Quality } from '../render/ocean';

/** Benutzereinstellungen (lokal im Browser gespeichert). */
export interface Settings {
  /** Lautstärke der Effekte */
  volume: number;
  /** Lautstärke der Musik (0 = aus) */
  musicVolume: number;
  aimAssist: boolean;
  quality: Quality;
  shellCamera: boolean;
  tutorialDone: boolean;
  /** Bereits gezeigte Einsteigerhinweise */
  hintsSeen: string[];
}

const KEY = 'flottenkommando.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.7,
  musicVolume: 0.5,
  aimAssist: false,
  quality: 'medium',
  shellCamera: true,
  tutorialDone: false,
  hintsSeen: [],
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, hintsSeen: [] };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed, hintsSeen: Array.isArray(parsed.hintsSeen) ? parsed.hintsSeen.filter((x) => typeof x === 'string') : [] };
  } catch {
    return { ...DEFAULT_SETTINGS, hintsSeen: [] };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Speicher nicht verfügbar (privater Modus) – Einstellungen gelten nur für diese Sitzung.
  }
}
