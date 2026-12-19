import * as THREE from 'three';

/**
 * Leichtgewichtiges Partikelsystem (ein Draw Call je System) für Rauch, Flammen, Gischt und
 * Funken. Feste Kapazität, Ringpuffer – auf Mobilgeräten deutlich günstiger als einzelne Sprites.
 *
 * Jedes Teilchen kann Schwerkraft haben (Gischt, Funken), wird durch Luftwiderstand gebremst
 * (Mündungsfeuer, Druckwelle) und wechselt über seine Lebenszeit die Farbe (weißglühend → rot →
 * rußig). Der Fragment-Shader macht die Ränder wolkig (Rauschen je Teilchen), damit Rauch und
 * Feuerbälle nicht wie Kreisscheiben aussehen.
 */
const vert = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSeed;
  attribute vec3 aColor;
  uniform float uScale;
  uniform float uMaxPx;
  varying float vAlpha;
  varying float vSeed;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float px = aSize * uScale / max(1.0, -mv.z);
    // Bildschirmfüllende Teilchen (Rauch direkt vor der Kamera) ausblenden statt zeichnen: sie
    // kosten auf dem Handy fast die ganze Füllrate, sieht man aber kaum noch als Wolke.
    float fade = 1.0 - smoothstep(uMaxPx * 0.45, uMaxPx, px);
    vAlpha = aAlpha * fade;
    // Tote oder ausgeblendete Teilchen gar nicht erst rastern
    gl_PointSize = vAlpha < 0.004 ? 0.0 : min(px, uMaxPx);
    if (vAlpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vColor = aColor;
    vSeed = aSeed;
  }
`;
const frag = /* glsl */ `
  varying float vAlpha;
  varying float vSeed;
  varying vec3 vColor;
  uniform float uSoft;
  uniform float uNoise;
  uniform float uCore;
  float pH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float pN(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(pH(i), pH(i + vec2(1.0, 0.0)), f.x), mix(pH(i + vec2(0.0, 1.0)), pH(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    float a = smoothstep(1.0, uSoft, r);
    if (uNoise > 0.0) {
      // wolkiger Rand: Rauschen, das je Teilchen anders liegt
      vec2 q = d * 3.2 + vec2(vSeed * 17.0, vSeed * 31.0);
      float n = pN(q);
      a *= mix(1.0, smoothstep(0.15, 0.75, n + 0.55 - r * 0.55), uNoise);
    }
    a *= vAlpha;
    if (a < 0.01) discard;
    vec3 c = vColor * (1.0 + uCore * (1.0 - r) * (1.0 - r));
    gl_FragColor = vec4(c, a);
  }
`;

export interface ParticleSpawn {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  size: number;
  /** Größenzuwachs pro Sekunde (m/s) */
  grow: number;
  life: number;
  alpha: number;
  color: THREE.Color;
  /** Farbe am Lebensende (sonst gleichbleibend) */
  endColor?: THREE.Color;
  /** Schwerkraft in m/s² (positiv = fällt), Standard 0 */
  gravity?: number;
  /** Auftrieb/Bremsung: Luftwiderstand je Teilchen (1/s), Standard = Systemwert */
  drag?: number;
}

export interface ParticleOptions {
  /** Wolkiger Rand (0 = runde, weiche Scheibe) */
  noise?: number;
  /** Heller Kern (Feuer) */
  core?: number;
  /** Standard-Luftwiderstand (1/s) */
  drag?: number;
}

export class ParticleSystem {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly seed: Float32Array;
  private readonly color: Float32Array;
  private readonly c0: Float32Array;
  private readonly c1: Float32Array;
  private readonly vel: Float32Array;
  private readonly grow: Float32Array;
  private readonly grav: Float32Array;
  private readonly drag: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly baseAlpha: Float32Array;
  private next = 0;
  private live = 0;
  private readonly material: THREE.ShaderMaterial;
  private readonly defaultDrag: number;

  constructor(private readonly capacity: number, additive: boolean, soft = 0.2, opts: ParticleOptions = {}) {
    this.pos = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.seed = new Float32Array(capacity).map(() => Math.random());
    this.color = new Float32Array(capacity * 3);
    this.c0 = new Float32Array(capacity * 3);
    this.c1 = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.grow = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.age = new Float32Array(capacity).fill(1);
    this.life = new Float32Array(capacity).fill(1);
    this.baseAlpha = new Float32Array(capacity);
    this.defaultDrag = opts.drag ?? 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { uScale: { value: 400 }, uMaxPx: { value: 500 }, uSoft: { value: soft }, uNoise: { value: opts.noise ?? 0 }, uCore: { value: opts.core ?? 0 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 7 : 6;
  }

  spawn(p: ParticleSpawn): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = p.vx; this.vel[i * 3 + 1] = p.vy; this.vel[i * 3 + 2] = p.vz;
    this.size[i] = p.size;
    this.grow[i] = p.grow;
    this.grav[i] = p.gravity ?? 0;
    this.drag[i] = p.drag ?? this.defaultDrag;
    this.age[i] = 0;
    this.life[i] = p.life;
    this.baseAlpha[i] = p.alpha;
    const e = p.endColor ?? p.color;
    this.c0[i * 3] = p.color.r; this.c0[i * 3 + 1] = p.color.g; this.c0[i * 3 + 2] = p.color.b;
    this.c1[i * 3] = e.r; this.c1[i * 3 + 1] = e.g; this.c1[i * 3 + 2] = e.b;
    this.color[i * 3] = p.color.r; this.color[i * 3 + 1] = p.color.g; this.color[i * 3 + 2] = p.color.b;
    this.live = this.capacity;
  }

  /**
   * `scale` = Bildschirmhöhe in Pixeln / (2·tan(fov/2)) – für perspektivische Punktgröße.
   * `heightPx` = Bildschirmhöhe in Pixeln; größere Teilchen als die Hälfte davon blenden aus.
   */
  update(dt: number, scale: number, heightPx = 1000): void {
    this.material.uniforms.uScale!.value = scale;
    this.material.uniforms.uMaxPx!.value = heightPx * 0.8;
    if (this.live === 0) return;
    let alive = 0;
    for (let i = 0; i < this.capacity; i++) {
      const life = this.life[i]!;
      let age = this.age[i]!;
      if (age >= life) {
        this.alpha[i] = 0;
        continue;
      }
      alive++;
      age += dt;
      this.age[i] = age;
      const dr = this.drag[i]!;
      if (dr > 0) {
        const f = Math.exp(-dr * dt);
        this.vel[i * 3]! *= f; this.vel[i * 3 + 1]! *= f; this.vel[i * 3 + 2]! *= f;
      }
      this.vel[i * 3 + 1]! -= this.grav[i]! * dt;
      this.pos[i * 3]! += this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1]! += this.vel[i * 3 + 1]! * dt;
      this.pos[i * 3 + 2]! += this.vel[i * 3 + 2]! * dt;
      // Gischt, die ins Wasser fällt, verschwindet
      if (this.grav[i]! > 0 && this.pos[i * 3 + 1]! < -1 && this.vel[i * 3 + 1]! < 0) this.age[i] = life;
      this.size[i]! += this.grow[i]! * dt;
      const t = Math.min(1, age / life);
      for (let c = 0; c < 3; c++) this.color[i * 3 + c] = this.c0[i * 3 + c]! + (this.c1[i * 3 + c]! - this.c0[i * 3 + c]!) * t;
      // schnell einblenden, langsam ausblenden
      this.alpha[i] = this.baseAlpha[i]! * Math.min(1, t * 8) * (1 - t);
    }
    if (alive === 0) this.live = 0;
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.age.fill(1);
    this.life.fill(1);
    this.alpha.fill(0);
    (this.points.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
