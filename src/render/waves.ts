/**
 * Wellenmodell (Gerstner-Wellen). Dieselben Parameter werden im Shader und hier in
 * TypeScript ausgewertet, damit Schiffe passend zu den sichtbaren Wellen schaukeln.
 * Rein visuell – die Spiellogik nutzt nur den abstrakten Seegang.
 */
export interface Wave {
  dirX: number;
  dirZ: number;
  /** Wellenlänge in m */
  length: number;
  /** Amplitude in m */
  amp: number;
  /** Steilheit 0 … 1 */
  steep: number;
}

const BASE_WAVES: ReadonlyArray<{ angle: number; length: number; amp: number; steep: number }> = [
  { angle: 0, length: 120, amp: 0.55, steep: 0.45 },
  { angle: 0.6, length: 70, amp: 0.32, steep: 0.4 },
  { angle: -0.5, length: 42, amp: 0.18, steep: 0.35 },
  { angle: 1.3, length: 23, amp: 0.08, steep: 0.3 },
];

/**
 * Erzeugt die Wellen für einen Seegang (0 = glatt … 6 = sehr schwer) und eine
 * Windrichtung (Radiant, Richtung in die der Wind weht, 0 = Nord).
 */
export function makeWaves(seaState: number, windDirection: number): Wave[] {
  const ampScale = 0.15 + seaState * 0.55;
  const lenScale = 0.8 + seaState * 0.12;
  return BASE_WAVES.map((w) => {
    const a = windDirection + w.angle;
    // Spielrichtung (sin, cos) → Three.js-Weltachsen: x = Ost, z = -Nord
    return {
      dirX: Math.sin(a),
      dirZ: -Math.cos(a),
      length: w.length * lenScale,
      amp: w.amp * ampScale,
      steep: w.steep,
    };
  });
}

/** Wellenhöhe an einer Weltposition (Three.js-Koordinaten x, z) zum Zeitpunkt t. */
export function waveHeight(waves: readonly Wave[], x: number, z: number, t: number): number {
  let h = 0;
  for (const w of waves) {
    const k = (2 * Math.PI) / w.length;
    const c = Math.sqrt(9.81 / k);
    h += w.amp * Math.sin(k * (w.dirX * x + w.dirZ * z) - k * c * t);
  }
  return h;
}

/** Neigung der Wasseroberfläche (dh/dx, dh/dz). */
export function waveSlope(waves: readonly Wave[], x: number, z: number, t: number): { dx: number; dz: number } {
  let dx = 0, dz = 0;
  for (const w of waves) {
    const k = (2 * Math.PI) / w.length;
    const c = Math.sqrt(9.81 / k);
    const d = w.amp * k * Math.cos(k * (w.dirX * x + w.dirZ * z) - k * c * t);
    dx += d * w.dirX;
    dz += d * w.dirZ;
  }
  return { dx, dz };
}
