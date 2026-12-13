import * as THREE from 'three';

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // immer auf der fernen Ebene
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uSky;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFog;
uniform float uFogAmount;
uniform float uStars;
varying vec3 vDir;

float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(uHorizon, uSky, pow(max(h, 0.0), 0.45));
  if (h < 0.0) col = uHorizon;
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.25);
  if (uStars > 0.0 && h > 0.05) {
    vec3 cell = floor(d * 300.0);
    float s = step(0.997, hash(cell));
    col += vec3(s) * uStars * smoothstep(0.05, 0.3, h);
  }
  col = mix(col, uFog, uFogAmount * (1.0 - smoothstep(0.0, 0.35, h)));
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSky: { value: new THREE.Color(0.3, 0.5, 0.78) },
        uHorizon: { value: new THREE.Color(0.75, 0.82, 0.88) },
        uSunDir: { value: new THREE.Vector3(0.3, 0.4, -0.8).normalize() },
        uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
        uFog: { value: new THREE.Color(0.75, 0.82, 0.88) },
        uFogAmount: { value: 0.3 },
        uStars: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -2;
  }

  set(sky: THREE.Color, horizon: THREE.Color, sunDir: THREE.Vector3, sunColor: THREE.Color, fog: THREE.Color, fogAmount: number, stars: number): void {
    const u = this.material.uniforms;
    (u.uSky!.value as THREE.Color).copy(sky);
    (u.uHorizon!.value as THREE.Color).copy(horizon);
    (u.uSunDir!.value as THREE.Vector3).copy(sunDir);
    (u.uSunColor!.value as THREE.Color).copy(sunColor);
    (u.uFog!.value as THREE.Color).copy(fog);
    u.uFogAmount!.value = fogAmount;
    u.uStars!.value = stars;
  }

  update(camera: THREE.Camera): void {
    this.mesh.position.copy(camera.position);
  }
}
