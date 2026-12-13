import * as THREE from 'three';

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';

export interface EnvironmentLook {
  sky: THREE.Color;
  horizon: THREE.Color;
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
  ambient: THREE.Color;
  ambientIntensity: number;
  sunIntensity: number;
  deep: THREE.Color;
  shallow: THREE.Color;
  fog: THREE.Color;
  /** Dichte für exponentiellen Nebel (1/m) */
  fogDensity: number;
  stars: number;
}

/**
 * Berechnet das Aussehen von Himmel, Licht und Wasser aus Tageszeit und Wetter.
 * `fog` 0 … 1 (Nebel), `rain` 0 … 1, `cloud` 0 … 1.
 */
export function computeLook(time: TimeOfDay, fog: number, rain: number, sunAzimuth = 0.6): EnvironmentLook {
  const presets: Record<TimeOfDay, { sky: number; horizon: number; sun: number; elev: number; amb: number; ambI: number; sunI: number; deep: number; shallow: number; stars: number }> = {
    dawn: { sky: 0x4d6a9a, horizon: 0xe8b48a, sun: 0xffc28a, elev: 0.08, amb: 0x8a8fa8, ambI: 0.7, sunI: 1.1, deep: 0x0a1a28, shallow: 0x23424f, stars: 0 },
    day: { sky: 0x3f78bd, horizon: 0xc4d6e4, sun: 0xfff2dc, elev: 0.75, amb: 0xbcd0e0, ambI: 1.0, sunI: 1.6, deep: 0x05202f, shallow: 0x115262, stars: 0 },
    dusk: { sky: 0x34406e, horizon: 0xe0906a, sun: 0xff9a5a, elev: 0.06, amb: 0x8a7f95, ambI: 0.6, sunI: 1.0, deep: 0x0a1622, shallow: 0x2a3a48, stars: 0.1 },
    night: { sky: 0x050a18, horizon: 0x1a2438, sun: 0x9fb4d8, elev: 0.5, amb: 0x34405a, ambI: 0.55, sunI: 0.35, deep: 0x02060c, shallow: 0x0a1824, stars: 0.9 },
  };
  const p = presets[time];
  const sky = new THREE.Color(p.sky);
  const horizon = new THREE.Color(p.horizon);
  const grey = new THREE.Color(time === 'night' ? 0x1a1f28 : 0x9aa3ab);
  const overcast = Math.min(1, rain * 0.8 + fog * 0.6);
  sky.lerp(grey, overcast);
  horizon.lerp(grey, overcast * 0.8);
  const fogColor = horizon.clone().lerp(grey, fog * 0.6);
  const sunDir = new THREE.Vector3(Math.sin(sunAzimuth), Math.sin(p.elev) + 0.02, -Math.cos(sunAzimuth)).normalize();
  // Grunddunst + Nebel + Regen; bei 0 ist die Sicht weit (Dunst bei ~15 km)
  const fogDensity = 0.000045 + fog * 0.00045 + rain * 0.00012 + (time === 'night' ? 0.00008 : 0);
  return {
    sky,
    horizon,
    sunColor: new THREE.Color(p.sun).multiplyScalar(1 - overcast * 0.7),
    sunDir,
    ambient: new THREE.Color(p.amb),
    ambientIntensity: p.ambI,
    sunIntensity: p.sunI * (1 - overcast * 0.5),
    deep: new THREE.Color(p.deep),
    shallow: new THREE.Color(p.shallow).lerp(grey, overcast * 0.3),
    fog: fogColor,
    fogDensity,
    stars: p.stars * (1 - overcast),
  };
}
