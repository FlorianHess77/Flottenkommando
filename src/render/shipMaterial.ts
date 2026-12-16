import * as THREE from 'three';
import type { NationId } from '../core/config/nations';

/**
 * Material der Schiffe im „realistischen“ Stil: physikalisch basiertes Licht mit Glanz, dazu im
 * Shader erzeugte Oberflächen – ganz ohne Texturdateien, auflösungsunabhängig und mobilfreundlich:
 *
 * - Holzdeck (surf 1): Planken mit Fugen, versetzten Stößen, Farbschwankung und Maserung.
 * - Bordwand (surf 2): Tarnanstrich der Nation, Plattennähte, Rostfahnen, dunklere Wasserlinie.
 * - Aufbau/Turm (surf 3): Tarnanstrich, leichte Verschmutzung.
 *
 * Feine Muster blenden mit der Entfernung aus (über die Bildschirmableitung), damit nichts flimmert.
 * Die Oberflächenart kommt als Vertex-Attribut `surf` aus dem GeoBuilder.
 */

/** Tarnschema je Nation: 0 = Splitter (KM), 1 = Measure 22 (USN), 2 = Admiralty-Muster (RN), 3 = einfarbig (IJN). */
const CAMO: Record<NationId, number> = { km: 0, usn: 1, rn: 2, ijn: 3 };

/** Anteil Teakholz im Deckston (USN: Decks blaugrau gebeizt). */
const TEAK: Record<NationId, number> = { km: 0.65, usn: 0.2, rn: 0.6, ijn: 0.55 };

const cache = new Map<string, THREE.MeshStandardMaterial>();
let envTex: THREE.Texture | null = null;

/** Himmels-Spiegelung (vorgefilterte Umgebung) für den Glanz auf Stahl und Holz. */
export function setShipEnvironment(tex: THREE.Texture | null): void {
  envTex = tex;
  for (const m of cache.values()) m.envMap = tex;
}

const VERT_DECL = /* glsl */ `
attribute float surf;
varying float vSurf;
varying vec3 vLocal;
`;

const FRAG_DECL = /* glsl */ `
varying float vSurf;
varying vec3 vLocal;
float fkH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fkN(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fkH(i), fkH(i + vec2(1.0, 0.0)), f.x), mix(fkH(i + vec2(0.0, 1.0)), fkH(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Linienmaske 0..1 (1 = auf der Linie), weich ausgeblendet, sobald die Linie kleiner als ein Pixel wird
float fkLine(float v, float width) {
  float fw = fwidth(v);
  float d = min(fract(v), 1.0 - fract(v));
  float m = 1.0 - smoothstep(width, width + fw * 1.5, d);
  return m * (1.0 - smoothstep(0.12, 0.45, fw));
}
vec3 fkCamo(vec3 p, float hull) {
#if FK_CAMO == 0
  // Splitter: schräg geschnittene Felder in drei Grautönen (gerade Kanten)
  vec2 uv = vec2(p.z + p.y * 0.9, p.y * 1.6 - p.z * 0.35) / 11.0;
  float t = fkH(floor(uv) + vec2(3.0, 7.0));
  float k = t < 0.33 ? 0.74 : t < 0.66 ? 0.9 : 1.04;
  return vec3(k, k, k * 1.01);
#elif FK_CAMO == 1
  // Measure 22: Navy Blue bis zur Linie, darüber Haze Gray
  float dark = hull > 0.5 ? 1.0 - smoothstep(3.6, 3.9, p.y) : 0.0;
  return mix(vec3(1.05), vec3(0.36, 0.42, 0.58), dark);
#elif FK_CAMO == 3
  // Einheitsgrau (Kure-Grau), nur leicht fleckig verwittert
  float n = fkN(vec2(p.z * 0.05, p.y * 0.12));
  return vec3(0.96 + 0.08 * n);
#else
  // Admiralty: weiche, große Flecken in Blaugrau auf hellem Grund
  float n = fkN(vec2(p.z * 0.035 + 4.0, p.y * 0.09 + p.x * 0.02)) * 0.7 + fkN(vec2(p.z * 0.09, p.y * 0.2)) * 0.3;
  float m = smoothstep(0.5, 0.56, n);
  float m2 = smoothstep(0.66, 0.7, n);
  return mix(mix(vec3(1.08, 1.08, 1.06), vec3(0.8, 0.88, 0.98), m), vec3(0.62, 0.7, 0.8), m2);
#endif
}
`;

const FRAG_APPLY = /* glsl */ `
#include <color_fragment>
{
  vec3 p = vLocal;
  if (vSurf > 0.5 && vSurf < 1.5) {
    // Holzdeck: Planken quer 0,6 m breit, längs 7–11 m lang, versetzt gestoßen
    float px = p.x / 0.6;
    float pi = floor(px);
    float len = 7.0 + 4.0 * fkH(vec2(pi, 3.1));
    float pz = p.z / len + fkH(vec2(pi, 1.7));
    float bi = floor(pz);
    float tone = 0.84 + 0.26 * fkH(vec2(pi, bi));
    float grain = 0.92 + 0.08 * fkN(vec2(p.x * 7.0, p.z * 0.45 + pi * 13.0));
    float seam = fkLine(px, 0.05);
    float butt = fkLine(pz, 0.012);
    float far = smoothstep(0.1, 0.5, fwidth(px));
    float k = mix(tone * grain, 0.97, far) * (1.0 - 0.45 * max(seam, butt));
    vec3 teak = vec3(0.56, 0.36, 0.17);
    diffuseColor.rgb = mix(diffuseColor.rgb, teak * (diffuseColor.r + diffuseColor.g + diffuseColor.b) / 1.05, FK_TEAK) * k;
  } else if (vSurf > 1.5) {
    float hull = vSurf < 2.5 ? 1.0 : 0.0;
    diffuseColor.rgb *= fkCamo(p, hull) * 1.12;
    // Verschmutzung / Rostfahnen (senkrechte Schlieren)
    float streak = fkN(vec2((p.z + p.x) * 0.9, p.y * 0.06));
    float grime = 1.0 - 0.12 * smoothstep(0.55, 0.95, streak) * (0.4 + hull * 0.6);
    vec3 rust = mix(vec3(1.0), vec3(1.06, 0.86, 0.7), hull * smoothstep(0.78, 0.98, fkN(vec2((p.z + p.x) * 0.55 + 9.0, p.y * 0.04))) * 0.6);
    diffuseColor.rgb *= grime * rust;
    if (hull > 0.5) {
      // Plattennähte und dunklere Zone über der Wasserlinie
      float plates = max(fkLine(p.y / 2.3, 0.02), fkLine(p.z / 7.5, 0.008));
      diffuseColor.rgb *= 1.0 - 0.14 * plates;
      diffuseColor.rgb *= mix(0.82, 1.0, smoothstep(0.9, 2.2, p.y));
    }
  }
}
`;

/** Gemeinsames Material aller Schiffe einer Nation (Rumpf und Türme). */
export function shipMaterialFor(nation: NationId): THREE.MeshStandardMaterial {
  const key = nation;
  let m = cache.get(key);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.08, envMap: envTex, envMapIntensity: 0.9 });
  m.defines = { FK_CAMO: CAMO[nation], FK_TEAK: TEAK[nation].toFixed(2) };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;\nvLocal = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
      .replace('#include <color_fragment>', FRAG_APPLY)
      // Holz matter als Stahl
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vSurf > 0.5 && vSurf < 1.5) roughnessFactor = 0.88;');
  };
  m.customProgramCacheKey = () => `fkShip${CAMO[nation]}`;
  cache.set(key, m);
  return m;
}

/** Alle Varianten (für das Shader-Vorwärmen). */
export function allShipMaterials(): THREE.Material[] {
  return (Object.keys(CAMO) as NationId[]).map(shipMaterialFor);
}
