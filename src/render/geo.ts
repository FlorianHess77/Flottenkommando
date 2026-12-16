import * as THREE from 'three';

type V = THREE.Vector3Like;

/** Grundabdunklung der Unterkanten (einfache „Umgebungsverdeckung“ in den Vertexfarben). */
const AO = 0.74;

/**
 * Kleiner Baukasten für Low-Poly-Geometrie mit Vertexfarben. Alle Teile werden zu
 * einer einzigen Geometrie zusammengefasst (wenige Draw Calls → gut für Mobilgeräte).
 * Senkrechte Flächen werden nach unten leicht abgedunkelt, das gibt den Modellen Tiefe
 * ohne Schatten oder Texturen.
 */
export class GeoBuilder {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly surf: number[] = [];
  private readonly tmp = new THREE.Color();
  /**
   * Oberflächenart der folgenden Flächen (für den Schiffs-Shader): 0 = schlicht, 1 = Holzdeck,
   * 2 = Bordwand (Tarnanstrich, Plattennähte, Rost), 3 = Aufbau/Turm (Tarnanstrich).
   */
  surface = 0;
  /** Oberflächenart für Deckel (Oberseiten mit eigener Farbe); null = wie `surface`. */
  topSurface: number | null = null;

  private pushColor(hex: number, f = 1): void {
    this.tmp.setHex(hex);
    this.col.push(this.tmp.r * f, this.tmp.g * f, this.tmp.b * f);
    this.surf.push(this.surface);
  }

  /** Führt `fn` mit einer anderen Oberflächenart aus. */
  withSurface(surface: number, fn: () => void, top: number | null = null): void {
    const s = this.surface, t = this.topSurface;
    this.surface = surface;
    this.topSurface = top;
    fn();
    this.surface = s;
    this.topSurface = t;
  }

  private topTri(a: V, b: V, c: V, color: number, hasTop: boolean): void {
    if (!hasTop || this.topSurface === null) { this.tri(a, b, c, color); return; }
    const s = this.surface;
    this.surface = this.topSurface;
    this.tri(a, b, c, color);
    this.surface = s;
  }

  tri(a: V, b: V, c: V, color: number): void {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let i = 0; i < 3; i++) this.pushColor(color);
  }

  /** Dreieck mit Helligkeitsfaktor je Ecke. */
  triF(a: V, b: V, c: V, color: number, fa: number, fb: number, fc: number): void {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.pushColor(color, fa);
    this.pushColor(color, fb);
    this.pushColor(color, fc);
  }

  quad(a: V, b: V, c: V, d: V, color: number): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Viereck mit Helligkeitsfaktor je Ecke. */
  quadF(a: V, b: V, c: V, d: V, color: number, fa: number, fb: number, fc: number, fd: number): void {
    this.triF(a, b, c, color, fa, fb, fc);
    this.triF(a, c, d, color, fa, fc, fd);
  }

  /** Quader; Mittelpunkt (x,y,z), Größe (w = quer, h = hoch, l = längs), optional um Y gedreht. */
  box(x: number, y: number, z: number, w: number, h: number, l: number, color: number, rotY = 0, topColor?: number): void {
    this.frustum(x, y, z, w, l, w, l, h, color, rotY, topColor);
  }

  /**
   * Pyramidenstumpf: unten w×l, oben wt×lt (Mittelpunkt), Höhe h; `shiftZ` verschiebt die
   * Oberseite längs (für schräge Fronten, z. B. Geschütztürme und Brücken).
   */
  frustum(x: number, y: number, z: number, w: number, l: number, wt: number, lt: number, h: number, color: number, rotY = 0, topColor?: number, shiftZ = 0, ao = AO): void {
    const hh = h / 2;
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const p = (dx: number, dy: number, dz: number): THREE.Vector3 =>
      new THREE.Vector3(x + dx * c + dz * s, y + dy, z - dx * s + dz * c);
    const v = [
      p(-w / 2, -hh, -l / 2), p(w / 2, -hh, -l / 2), p(wt / 2, hh, -lt / 2 + shiftZ), p(-wt / 2, hh, -lt / 2 + shiftZ),
      p(-w / 2, -hh, l / 2), p(w / 2, -hh, l / 2), p(wt / 2, hh, lt / 2 + shiftZ), p(-wt / 2, hh, lt / 2 + shiftZ),
    ] as const;
    const top = topColor ?? color;
    this.quadF(v[0], v[3], v[2], v[1], color, ao, 1, 1, ao); // vorn (-z)
    this.quadF(v[4], v[5], v[6], v[7], color, ao, ao, 1, 1); // hinten
    this.quadF(v[0], v[4], v[7], v[3], color, ao, ao, 1, 1); // links
    this.quadF(v[1], v[2], v[6], v[5], color, ao, 1, 1, ao); // rechts
    this.topTri(v[3], v[7], v[6], top, topColor !== undefined); // oben
    this.topTri(v[3], v[6], v[2], top, topColor !== undefined);
    this.quad(v[0], v[1], v[5], v[4], shadeHex(color, 0.5)); // unten
  }

  /** Senkrechter Zylinder (bzw. Kegelstumpf); `scaleZ` macht ihn oval, `shiftZ` neigt ihn. */
  cylinder(x: number, y: number, z: number, rBottom: number, rTop: number, h: number, seg: number, color: number, scaleZ = 1, shiftZ = 0, topColor?: number): void {
    const y0 = y - h / 2, y1 = y + h / 2;
    const top = topColor ?? color;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const b0 = new THREE.Vector3(x + Math.cos(a0) * rBottom, y0, z + Math.sin(a0) * rBottom * scaleZ);
      const b1 = new THREE.Vector3(x + Math.cos(a1) * rBottom, y0, z + Math.sin(a1) * rBottom * scaleZ);
      const t0 = new THREE.Vector3(x + Math.cos(a0) * rTop, y1, z + Math.sin(a0) * rTop * scaleZ + shiftZ);
      const t1 = new THREE.Vector3(x + Math.cos(a1) * rTop, y1, z + Math.sin(a1) * rTop * scaleZ + shiftZ);
      this.quadF(b0, t0, t1, b1, color, AO, 1, 1, AO);
      this.topTri(new THREE.Vector3(x, y1, z + shiftZ), t1, t0, top, topColor !== undefined);
    }
  }

  /** Waagerechtes Rohr entlang -Z (Geschützrohr, Torpedorohr). */
  tube(x: number, y: number, z: number, r: number, length: number, seg: number, color: number, rEnd = r * 0.85): void {
    this.rod({ x, y, z }, { x, y, z: z - length }, r, rEnd, seg, color, false);
  }

  /** Stab/Zylinder zwischen zwei Punkten (beliebige Richtung), optional mit Deckeln. */
  rod(a: V, b: V, rA: number, rB: number, seg: number, color: number, caps = true): void {
    const A = new THREE.Vector3(a.x, a.y, a.z), B = new THREE.Vector3(b.x, b.y, b.z);
    const d = B.clone().sub(A);
    if (d.lengthSq() < 1e-9) return;
    d.normalize();
    const ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(d, ref).normalize();
    const w = new THREE.Vector3().crossVectors(d, u).normalize();
    const ring = (C: THREE.Vector3, r: number, i: number): THREE.Vector3 => {
      const ang = (i / seg) * Math.PI * 2;
      return C.clone().addScaledVector(u, Math.cos(ang) * r).addScaledVector(w, Math.sin(ang) * r);
    };
    for (let i = 0; i < seg; i++) {
      const a0 = ring(A, rA, i), a1 = ring(A, rA, i + 1), b0 = ring(B, rB, i), b1 = ring(B, rB, i + 1);
      // Unterseite (w zeigt bei waagerechten Rohren grob nach unten/oben) leicht dunkler
      const f0 = 0.82 + 0.18 * (0.5 + 0.5 * Math.sin(((i + 0.5) / seg) * Math.PI * 2));
      this.quadF(a0, a1, b1, b0, color, f0, f0, f0, f0);
      if (caps) {
        this.tri(A, a1, a0, color);
        this.tri(B, b0, b1, color);
      }
    }
  }

  /** Waagerechte Scheibe (z. B. Markierung auf dem Deck), leicht angehoben. */
  disc(x: number, y: number, z: number, r: number, seg: number, color: number): void {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      this.tri({ x, y, z }, { x: x + Math.cos(a1) * r, y, z: z + Math.sin(a1) * r }, { x: x + Math.cos(a0) * r, y, z: z + Math.sin(a0) * r }, color);
    }
  }

  get triangleCount(): number {
    return this.pos.length / 9;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('surf', new THREE.Float32BufferAttribute(this.surf, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

export function shadeHex(hex: number, f: number): number {
  return new THREE.Color(hex).multiplyScalar(f).getHex();
}
