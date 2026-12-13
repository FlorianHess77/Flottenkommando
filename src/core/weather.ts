/**
 * Wetter und Tageszeit: Voreinstellungen, langsame Veränderung im Rundenende und die
 * daraus folgende Sichtweite. Reine Logik.
 */
import { nextFloat, nextRange, pick, type RngState } from './rng';
import type { GameState, TimeOfDay, WeatherPreset, WeatherState } from './state';
import { clamp } from './units';

export const TIME_LABEL: Readonly<Record<TimeOfDay, string>> = {
  dawn: 'Morgengrauen', day: 'Tag', dusk: 'Abenddämmerung', night: 'Nacht',
};

export const WEATHER_LABEL: Readonly<Record<WeatherPreset, string>> = {
  random: 'Zufall', clear: 'Klar', overcast: 'Bewölkt', rain: 'Regen', fog: 'Nebel', storm: 'Sturm',
};

interface PresetSpec {
  fog: number;
  rain: number;
  wind: [number, number];
  sea: [number, number];
}

const PRESETS: Readonly<Record<Exclude<WeatherPreset, 'random'>, PresetSpec>> = {
  clear: { fog: 0, rain: 0, wind: [1, 6], sea: [1, 2] },
  overcast: { fog: 0.12, rain: 0.1, wind: [4, 9], sea: [2, 3] },
  rain: { fog: 0.15, rain: 0.7, wind: [7, 12], sea: [3, 4] },
  fog: { fog: 0.75, rain: 0, wind: [0, 3], sea: [1, 1] },
  storm: { fog: 0.1, rain: 0.9, wind: [14, 18], sea: [5, 5] },
};

/** Grundsichtweite je Tageszeit bei klarem Wetter (m). */
const BASE_VISIBILITY: Readonly<Record<TimeOfDay, number>> = { dawn: 8000, day: 12000, dusk: 7000, night: 3000 };

export function createWeather(rng: RngState, preset: WeatherPreset = 'random', time: TimeOfDay | 'random' = 'random'): WeatherState {
  const p: Exclude<WeatherPreset, 'random'> = preset === 'random'
    ? pick(rng, ['clear', 'clear', 'clear', 'overcast', 'overcast', 'rain', 'fog', 'storm'] as const)
    : preset;
  const t: TimeOfDay = time === 'random' ? pick(rng, ['day', 'day', 'day', 'dawn', 'dusk', 'night'] as const) : time;
  const spec = PRESETS[p];
  return {
    time: t,
    fog: spec.fog,
    rain: spec.rain,
    windFrom: nextFloat(rng) * Math.PI * 2,
    windSpeed: Math.round(nextRange(rng, spec.wind[0], spec.wind[1]) * 10) / 10,
    seaState: Math.round(nextRange(rng, spec.sea[0], spec.sea[1])),
  };
}

/** Sichtweite in m (wie weit ein großes Schiff bei diesem Wetter zu sehen ist). */
export function visibilityRange(w: WeatherState): number {
  return Math.max(800, BASE_VISIBILITY[w.time ?? 'day'] * (1 - 0.8 * (w.fog ?? 0)) * (1 - 0.4 * (w.rain ?? 0)));
}

/** Rundenende: Wind dreht und schwankt leicht, Regen und Nebel ziehen langsam auf oder ab. */
export function evolveWeather(state: GameState): void {
  const w = state.weather;
  const rng = state.rng;
  w.windFrom = (w.windFrom + (nextFloat(rng) - 0.5) * 0.12 + Math.PI * 2) % (Math.PI * 2);
  w.windSpeed = Math.round(clamp(w.windSpeed + (nextFloat(rng) - 0.5) * 1.2, 0, 20) * 10) / 10;
  w.fog = Math.round(clamp(w.fog + (nextFloat(rng) - 0.5) * 0.06, 0, 1) * 100) / 100;
  w.rain = Math.round(clamp(w.rain + (nextFloat(rng) - 0.5) * 0.08, 0, 1) * 100) / 100;
}

export function weatherText(w: WeatherState): string {
  const parts = [TIME_LABEL[w.time]];
  if (w.fog >= 0.5) parts.push('dichter Nebel');
  else if (w.fog >= 0.25) parts.push('Dunst');
  if (w.rain >= 0.6) parts.push('starker Regen');
  else if (w.rain >= 0.25) parts.push('Regen');
  if (w.windSpeed >= 13) parts.push('Sturm');
  return parts.join(', ');
}
