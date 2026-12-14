import * as THREE from 'three';
import type { HoleMark } from '../core/state';

/**
 * Bleibende Trefferspuren: Löcher und Brandflecken, die auf die tatsächliche
 * Modelloberfläche projiziert werden (per Strahl von außen auf den Rumpf).
 */
const VARIANTS = 4;
const SEG = 14;

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Unregelmäßige Scheibe (Radius 1) in der XY-Ebene mit RGBA-Vertexfarben. */
function buildDecalGeometry(variant: number, hole: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  // Ringe: Radius, Farbe (Graustufe), Deckkraft
  const rings = hole
    ? [[0, 0.0, 1], [0.32, 0.01, 1], [0.42, 0.06, 0.95], [0.7, 0.1, 0.75], [1, 0.14, 0]]
    : [[0, 0.05, 0.85], [0.45, 0.09, 0.7], [0.75, 0.13, 0.4], [1, 0.16, 0]];
  const jag = (ring: number, i: number): number => 1 + (hash(variant * 97 + ring * 13 + i) - 0.5) * (ring === 0 ? 0 : 0.45);
  const point = (ring: number, i: number): [number, number] => {
    const r = rings[ring]![0]! * jag(ring, i % SEG);
    const a = (i / SEG) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const push = (ring: number, i: number): void => {
    const [x, y] = point(ring, i);
    pos.push(x, y, 0);
    const c = rings[ring]![1]!;
    col.push(c * 1.1, c * 0.95, c * 0.85, rings[ring]![2]!);
  };
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let i = 0; i < SEG; i++) {
      if (ring === 0) {
        push(0, 0); push(1, i); push(1, i + 1);
      } else {
        push(ring, i); push(ring + 1, i); push(ring + 1, i + 1);
        push(ring, i); push(ring + 1, i + 1); push(ring, i + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return g;
}

let geos: { hole: THREE.BufferGeometry[]; scorch: THREE.BufferGeometry[] } | null = null;
let material: THREE.MeshBasicMaterial | null = null;

function shared(): { geos: NonNullable<typeof geos>; material: THREE.MeshBasicMaterial } {
  geos ??= {
    hole: Array.from({ length: VARIANTS }, (_, i) => buildDecalGeometry(i, true)),
    scorch: Array.from({ length: VARIANTS }, (_, i) => buildDecalGeometry(i + 10, false)),
  };
  material ??= new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  return { geos, material };
}

export function holeKey(h: HoleMark): string {
  return `${h.x}|${h.y}|${h.z}|${h.face}`;
}

const raycaster = new THREE.Raycaster();
const Z = new THREE.Vector3(0, 0, 1);

/**
 * Erzeugt die Spur und hängt sie an das getroffene Teil des Modells (Rumpf oder Turm).
 * Liefert null, wenn der Strahl das Modell nicht trifft.
 */
export function attachDecal(body: THREE.Object3D, hole: HoleMark, beam: number): THREE.Mesh | null {
  const { geos: g, material: mat } = shared();
  // Schiffskoordinaten → Modellkoordinaten (x = Steuerbord, y = oben, z = achteraus)
  const p = new THREE.Vector3(hole.y, hole.z, -hole.x);
  const n = hole.face === 'top' ? new THREE.Vector3(0, 1, 0)
    : hole.face === 'side' ? new THREE.Vector3(Math.sign(hole.y) || 1, 0, 0)
      : new THREE.Vector3(0, 0, -(Math.sign(hole.x) || 1));
  body.updateMatrixWorld(true);
  const tryRay = (normal: THREE.Vector3, dist: number): THREE.Intersection | null => {
    const origin = body.localToWorld(p.clone().addScaledVector(normal, dist));
    const target = body.localToWorld(p.clone().addScaledVector(normal, -dist));
    raycaster.set(origin, target.sub(origin).normalize());
    raycaster.far = dist * 2.5;
    const hits = raycaster.intersectObject(body, true).filter((h) => h.object instanceof THREE.Mesh && h.object.userData.decal !== true && h.face);
    return hits[0] ?? null;
  };
  const hit = tryRay(n, Math.max(6, beam)) ?? tryRay(new THREE.Vector3(0, 1, 0), 40);
  if (!hit || !hit.face) return null;
  const obj = hit.object;
  const localPoint = obj.worldToLocal(hit.point.clone());
  const localNormal = hit.face.normal.clone();
  // Normale nach außen (zum Strahlursprung) ausrichten
  const toOrigin = obj.worldToLocal(raycaster.ray.origin.clone()).sub(localPoint);
  if (localNormal.dot(toOrigin) < 0) localNormal.negate();
  const variant = Math.floor(hash(hole.x * 3.1 + hole.y * 7.7 + hole.z) * VARIANTS) % VARIANTS;
  const mesh = new THREE.Mesh((hole.pen ? g.hole : g.scorch)[variant]!, mat);
  mesh.userData.decal = true;
  mesh.quaternion.setFromUnitVectors(Z, localNormal);
  mesh.rotateZ(hash(hole.x + hole.z * 5) * Math.PI * 2);
  mesh.position.copy(localPoint).addScaledVector(localNormal, 0.06);
  const s = hole.r * (hole.pen ? 3.2 : 2.8);
  mesh.scale.set(s, s, 1);
  mesh.renderOrder = 3;
  // Platzhalter: bestimmt Lage und Größe, wird aber nicht selbst gezeichnet (siehe rebuildBatch)
  mesh.visible = false;
  mesh.updateMatrix();
  obj.add(mesh);
  rebuildBatch(obj);
  return mesh;
}

/** Spur entfernen und die Sammelgeometrie ihres Bauteils neu aufbauen. */
export function detachDecal(mesh: THREE.Mesh): void {
  const parent = mesh.parent;
  mesh.removeFromParent();
  if (parent) rebuildBatch(parent);
}

/**
 * Alle Spuren eines Bauteils (Rumpf oder Turm) zu EINER Geometrie zusammenfassen:
 * ein Draw Call pro Bauteil statt einer pro Loch – wichtig, wenn sich Treffer ansammeln.
 */
function rebuildBatch(parent: THREE.Object3D): void {
  const parts = parent.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh && c.userData.decal === true && c.userData.batch !== true);
  let batch = parent.children.find((c) => c.userData.batch === true) as THREE.Mesh | undefined;
  if (parts.length === 0) {
    if (batch) {
      batch.geometry.dispose();
      batch.removeFromParent();
    }
    return;
  }
  let count = 0;
  for (const m of parts) count += m.geometry.attributes.position!.count;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 4);
  const v = new THREE.Vector3();
  let o = 0;
  for (const m of parts) {
    const gp = m.geometry.attributes.position!;
    const gc = m.geometry.attributes.color!;
    for (let i = 0; i < gp.count; i++, o++) {
      v.fromBufferAttribute(gp, i).applyMatrix4(m.matrix);
      pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
      col[o * 4] = gc.getX(i); col[o * 4 + 1] = gc.getY(i); col[o * 4 + 2] = gc.getZ(i); col[o * 4 + 3] = gc.getW(i);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  geo.computeBoundingSphere();
  if (batch) {
    batch.geometry.dispose();
    batch.geometry = geo;
  } else {
    batch = new THREE.Mesh(geo, shared().material);
    batch.userData.decal = true;
    batch.userData.batch = true;
    batch.renderOrder = 3;
    parent.add(batch);
  }
}

/** Sammelgeometrien unterhalb eines Modells freigeben (beim Entfernen des Schiffs). */
export function disposeDecalBatches(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o.userData.batch === true) (o as THREE.Mesh).geometry.dispose();
  });
}
