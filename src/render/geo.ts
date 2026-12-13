import * as THREE from 'three';

/**
 * Kleiner Baukasten für Low-Poly-Geometrie mit Vertexfarben. Alle Teile werden zu
 * einer einzigen Geometrie zusammengefasst (wenige Draw Calls → gut für Mobilgeräte).
 */
export class GeoBuilder {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly tmp = new THREE.Color();

  tri(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, color: number): void {
    this.tmp.setHex(color);
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let i = 0; i < 3; i++) this.col.push(this.tmp.r, this.tmp.g, this.tmp.b);
  }

  quad(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, color: number): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Quader; Mittelpunkt (x,y,z), Größe (w = quer, h = hoch, l = längs), optional um Y gedreht. */
  box(x: number, y: number, z: number, w: number, h: number, l: number, color: number, rotY = 0, topColor?: number): void {
    const hw = w / 2, hh = h / 2, hl = l / 2;
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const p = (dx: number, dy: number, dz: number): THREE.Vector3 =>
      new THREE.Vector3(x + dx * c + dz * s, y + dy, z - dx * s + dz * c);
    const v = [
      p(-hw, -hh, -hl), p(hw, -hh, -hl), p(hw, hh, -hl), p(-hw, hh, -hl),
      p(-hw, -hh, hl), p(hw, -hh, hl), p(hw, hh, hl), p(-hw, hh, hl),
    ] as const;
    const top = topColor ?? color;
    this.quad(v[0], v[3], v[2], v[1], color); // vorn (-z)
    this.quad(v[4], v[5], v[6], v[7], color); // hinten
    this.quad(v[0], v[4], v[7], v[3], color); // links
    this.quad(v[1], v[2], v[6], v[5], color); // rechts
    this.quad(v[3], v[7], v[6], v[2], top); // oben
    this.quad(v[0], v[1], v[5], v[4], color); // unten
  }

  /** Senkrechter Zylinder (bzw. Kegelstumpf). */
  cylinder(x: number, y: number, z: number, rBottom: number, rTop: number, h: number, seg: number, color: number, scaleZ = 1): void {
    const y0 = y - h / 2, y1 = y + h / 2;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const b0 = new THREE.Vector3(x + Math.cos(a0) * rBottom, y0, z + Math.sin(a0) * rBottom * scaleZ);
      const b1 = new THREE.Vector3(x + Math.cos(a1) * rBottom, y0, z + Math.sin(a1) * rBottom * scaleZ);
      const t0 = new THREE.Vector3(x + Math.cos(a0) * rTop, y1, z + Math.sin(a0) * rTop * scaleZ);
      const t1 = new THREE.Vector3(x + Math.cos(a1) * rTop, y1, z + Math.sin(a1) * rTop * scaleZ);
      this.quad(b0, t0, t1, b1, color);
      this.tri(new THREE.Vector3(x, y1, z), t1, t0, color);
    }
  }

  /** Waagerechtes Rohr entlang -Z (Geschützrohr, Torpedorohr). */
  tube(x: number, y: number, z: number, r: number, length: number, seg: number, color: number): void {
    const z0 = z, z1 = z - length;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const p = (a: number, zz: number, rr: number): THREE.Vector3 =>
        new THREE.Vector3(x + Math.cos(a) * rr, y + Math.sin(a) * rr, zz);
      this.quad(p(a0, z0, r), p(a1, z0, r), p(a1, z1, r * 0.85), p(a0, z1, r * 0.85), color);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
