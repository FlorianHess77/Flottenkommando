import * as THREE from 'three';
import type { Wave } from './waves';
import { MAP_HALF } from '../core/units';

export type Quality = 'low' | 'medium' | 'high';

const vertexShader = /* glsl */ `
uniform float uTime;
uniform vec4 uWaveA[4]; // dirX, dirZ, k, amp
uniform vec4 uWaveB[4]; // steep, c, wavelength, -
uniform vec3 uCamPos;
uniform float uGridScale;
varying vec3 vWorld;
varying vec2 vPlanar;
varying float vCrest;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec3 p = world.xyz;
  vPlanar = p.xz;
  float dist = length(p.xz - uCamPos.xz) + abs(uCamPos.y) * 0.5;
  vec3 disp = vec3(0.0);
  float crest = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 a = uWaveA[i];
    vec4 b = uWaveB[i];
    float k = a.z;
    // Wellen ausblenden, bevor das Gitter sie nicht mehr auflösen kann
    float fade = 1.0 - smoothstep(b.z * 5.0 * uGridScale, b.z * 14.0 * uGridScale, dist);
    float amp = a.w * fade;
    float ph = k * dot(a.xy, p.xz) - k * b.y * uTime;
    float s = sin(ph);
    float c = cos(ph);
    float q = b.x / max(k * a.w * 4.0, 0.0001);
    disp.x += q * amp * a.x * c;
    disp.z += q * amp * a.y * c;
    disp.y += amp * s;
    crest += s * amp;
  }
  p += disp;
  vWorld = p;
  vCrest = crest;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uHorizonColor;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uDetail;
uniform float uFoam;
uniform float uMaxCrest;
uniform vec4 uWaveA[4];
uniform vec4 uWaveB[4];
uniform float uMapMode;
uniform float uMapHalf;
varying vec3 vWorld;
varying vec2 vPlanar;
varying float vCrest;

void main() {
  float dist = length(vWorld.xz - uCamPos.xz);
  float pixDist = dist + abs(uCamPos.y);
  // Normalen pro Pixel aus den Gerstner-Wellen (vermeidet Gittermuster)
  vec3 n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < 4; i++) {
    vec4 a = uWaveA[i];
    vec4 b = uWaveB[i];
    float k = a.z;
    float fade = 1.0 - smoothstep(b.z * 12.0, b.z * 40.0, pixDist);
    float amp = a.w * fade;
    float ph = k * dot(a.xy, vPlanar) - k * b.y * uTime;
    float c = cos(ph);
    n.x -= a.x * k * amp * c;
    n.z -= a.y * k * amp * c;
  }
  // Feine Kräuselwellen, mit Entfernung ausgeblendet
  if (uDetail > 0.0) {
    float df = uDetail * (1.0 - smoothstep(150.0, 1200.0, pixDist));
    vec2 q = vPlanar;
    float t = uTime;
    vec2 r1 = mat2(0.8, -0.6, 0.6, 0.8) * q;
    vec2 r2 = mat2(0.28, 0.96, -0.96, 0.28) * q;
    float d1 = sin(r1.x * 0.19 + t * 1.1) + sin(r1.y * 0.23 - t * 0.9);
    float d2 = sin(r2.x * 0.47 - t * 1.7) * sin(r2.y * 0.31 + t * 1.3);
    float d3 = sin(q.x * 0.071 + q.y * 0.053 + t * 0.6);
    n += df * vec3(d1 * 0.03 + d2 * 0.04 + d3 * 0.025, 0.0, d2 * 0.035 - d1 * 0.025 + d3 * 0.02);
  }
  n = normalize(n);
  vec3 V = normalize(uCamPos - vWorld);
  float ndv = max(dot(n, V), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, n);
  float up = clamp(R.y, 0.0, 1.0);
  vec3 sky = mix(uHorizonColor, uSkyColor, pow(up, 0.5));
  float sunDiffuse = max(dot(n, uSunDir), 0.0);
  vec3 water = mix(uDeepColor, uShallowColor, 0.25 + 0.35 * sunDiffuse * (1.0 - fresnel));
  vec3 col = mix(water, sky, fresnel);
  // Sonnenglanz
  vec3 H = normalize(uSunDir + V);
  float nh = max(dot(n, H), 0.0);
  float spec = pow(nh, 280.0) * 2.5 + pow(nh, 40.0) * 0.08;
  col += uSunColor * spec * (1.0 - uMapMode);
  // Schaumkronen auf hohen Wellen
  float n1 = sin(vPlanar.x * 0.37 + uTime * 0.8) * sin(vPlanar.y * 0.41 - uTime * 0.6);
  float foam = smoothstep(uMaxCrest * 0.62, uMaxCrest * 0.92, vCrest + n1 * uMaxCrest * 0.12) * uFoam;
  col = mix(col, vec3(0.88, 0.92, 0.95), foam * 0.6);
  // Nebel
  float fog = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0) * (1.0 - uMapMode));
  // Kartenmodus: aufgehelltes Wasser mit 1-km-Gitter und Kartenrand
  if (uMapMode > 0.0) {
    vec2 g = abs(fract(vPlanar / 1000.0 + 0.5) - 0.5) * 1000.0;
    float lw = max(6.0, uCamPos.y * 0.004);
    float line = 1.0 - smoothstep(lw * 0.5, lw, min(g.x, g.y));
    vec2 e = abs(vPlanar);
    float inside = step(max(e.x, e.y), uMapHalf);
    float border = 1.0 - smoothstep(lw, lw * 2.5, abs(max(e.x, e.y) - uMapHalf));
    vec3 mapCol = mix(vec3(0.10, 0.22, 0.32), vec3(0.06, 0.12, 0.18), 1.0 - inside);
    mapCol = mix(mapCol, vec3(0.35, 0.5, 0.62), line * 0.5 * inside);
    mapCol = mix(mapCol, vec3(0.9, 0.7, 0.3), border);
    col = mix(col, mapCol, uMapMode * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Polares Gitter: fein um den Mittelpunkt, grob nach außen, bis weit hinter den Horizont. */
function createPolarGrid(rings: number, segments: number, innerStep: number, outerRadius: number): THREE.BufferGeometry {
  // Ringradien geometrisch wachsend, so dass der letzte Ring outerRadius erreicht
  let growth = 1.02;
  for (let it = 0; it < 60; it++) {
    const r = (innerStep * (Math.pow(growth, rings) - 1)) / (growth - 1);
    growth *= r < outerRadius ? 1.004 : 0.998;
  }
  const positions: number[] = [0, 0, 0];
  const indices: number[] = [];
  for (let i = 1; i <= rings; i++) {
    const r = Math.min(outerRadius, (innerStep * (Math.pow(growth, i) - 1)) / (growth - 1));
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
  }
  // Zentrum
  for (let j = 0; j < segments; j++) {
    indices.push(0, 1 + ((j + 1) % segments), 1 + j);
  }
  for (let i = 0; i < rings - 1; i++) {
    const a0 = 1 + i * segments;
    const b0 = 1 + (i + 1) * segments;
    for (let j = 0; j < segments; j++) {
      const j1 = (j + 1) % segments;
      indices.push(a0 + j, a0 + j1, b0 + j);
      indices.push(a0 + j1, b0 + j1, b0 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}

export interface OceanColors {
  sky: THREE.Color;
  horizon: THREE.Color;
  deep: THREE.Color;
  shallow: THREE.Color;
  sun: THREE.Color;
  fog: THREE.Color;
}

export class Ocean {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly snap: number;

  constructor(quality: Quality) {
    const cfg = {
      low: { rings: 60, segments: 72, inner: 6, detail: 0 },
      medium: { rings: 90, segments: 110, inner: 4, detail: 1 },
      high: { rings: 130, segments: 160, inner: 2.5, detail: 1 },
    }[quality];
    this.snap = cfg.inner * 2;
    const geometry = createPolarGrid(cfg.rings, cfg.segments, cfg.inner, 40000);
    const waveA: THREE.Vector4[] = [];
    const waveB: THREE.Vector4[] = [];
    for (let i = 0; i < 4; i++) {
      waveA.push(new THREE.Vector4());
      waveB.push(new THREE.Vector4());
    }
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uWaveA: { value: waveA },
        uWaveB: { value: waveB },
        uCamPos: { value: new THREE.Vector3() },
        uGridScale: { value: cfg.inner / 4 < 1 ? 1 : 0.7 },
        uMapMode: { value: 0 },
        uMapHalf: { value: MAP_HALF },
        uSunDir: { value: new THREE.Vector3(0.3, 0.5, -0.8).normalize() },
        uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
        uSkyColor: { value: new THREE.Color(0.35, 0.55, 0.8) },
        uHorizonColor: { value: new THREE.Color(0.75, 0.82, 0.88) },
        uDeepColor: { value: new THREE.Color(0.02, 0.09, 0.15) },
        uShallowColor: { value: new THREE.Color(0.06, 0.24, 0.3) },
        uFogColor: { value: new THREE.Color(0.75, 0.82, 0.88) },
        uFogDensity: { value: 0.00006 },
        uDetail: { value: cfg.detail },
        uFoam: { value: 1 },
        uMaxCrest: { value: 1 },
      },
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  setWaves(waves: readonly Wave[], seaState: number): void {
    const a = this.material.uniforms.uWaveA!.value as THREE.Vector4[];
    const b = this.material.uniforms.uWaveB!.value as THREE.Vector4[];
    let maxCrest = 0;
    waves.forEach((w, i) => {
      const k = (2 * Math.PI) / w.length;
      a[i]!.set(w.dirX, w.dirZ, k, w.amp);
      b[i]!.set(w.steep, Math.sqrt(9.81 / k), w.length, 0);
      maxCrest += w.amp;
    });
    this.material.uniforms.uMaxCrest!.value = Math.max(0.05, maxCrest);
    this.material.uniforms.uFoam!.value = Math.min(1, Math.max(0, (seaState - 1.5) / 3));
  }

  setColors(c: OceanColors, sunDir: THREE.Vector3, fogDensity: number): void {
    const u = this.material.uniforms;
    (u.uSkyColor!.value as THREE.Color).copy(c.sky);
    (u.uHorizonColor!.value as THREE.Color).copy(c.horizon);
    (u.uDeepColor!.value as THREE.Color).copy(c.deep);
    (u.uShallowColor!.value as THREE.Color).copy(c.shallow);
    (u.uSunColor!.value as THREE.Color).copy(c.sun);
    (u.uFogColor!.value as THREE.Color).copy(c.fog);
    (u.uSunDir!.value as THREE.Vector3).copy(sunDir);
    u.uFogDensity!.value = fogDensity;
  }

  update(time: number, camera: THREE.Camera, focus: THREE.Vector3): void {
    // Gitter folgt dem Kameraziel, auf Rasterweite eingerastet, damit es nicht "schwimmt".
    const s = this.snap;
    this.mesh.position.set(Math.round(focus.x / s) * s, 0, Math.round(focus.z / s) * s);
    this.material.uniforms.uTime!.value = time;
    (this.material.uniforms.uCamPos!.value as THREE.Vector3).copy(camera.position);
  }

  /** Kartenmodus 0 … 1 (weich überblenden). */
  setMapMode(v: number): void {
    this.material.uniforms.uMapMode!.value = v;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
