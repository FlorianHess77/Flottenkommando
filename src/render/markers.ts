import * as THREE from 'three';

/**
 * Kartensymbole: bildschirmfeste Pfeile in Spielerfarbe für die Übersichtskarte und
 * für große Zoomstufen. Rein visuell.
 */
export type MarkerShape = 'ship' | 'ghost' | 'sub' | 'plane' | 'torpedo';

const textureCache = new Map<string, THREE.CanvasTexture>();

function markerTexture(color: number, shape: MarkerShape): THREE.CanvasTexture {
  const key = `${color}-${shape}`;
  const cached = textureCache.get(key);
  if (cached) return cached;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) throw new Error('Canvas 2D nicht verfügbar');
  const css = `#${color.toString(16).padStart(6, '0')}`;
  g.translate(size / 2, size / 2);
  g.lineJoin = 'round';
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.fillStyle = css;
  g.beginPath();
  if (shape === 'plane') {
    g.moveTo(0, -24); g.lineTo(6, -4); g.lineTo(24, 4); g.lineTo(6, 6); g.lineTo(4, 20);
    g.lineTo(-4, 20); g.lineTo(-6, 6); g.lineTo(-24, 4); g.lineTo(-6, -4);
  } else if (shape === 'torpedo') {
    g.rect(-4, -20, 8, 40);
  } else {
    g.moveTo(0, -26); g.lineTo(14, 18); g.lineTo(0, 10); g.lineTo(-14, 18);
  }
  g.closePath();
  if (shape === 'ghost') {
    g.setLineDash([6, 5]);
    g.strokeStyle = css;
    g.stroke();
  } else {
    g.stroke();
    g.fill();
    if (shape === 'sub') {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.beginPath(); g.arc(0, 2, 5, 0, Math.PI * 2); g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(key, tex);
  return tex;
}

interface Marker {
  sprite: THREE.Sprite;
  heading: number;
  scale: number;
  opacity: number;
}

export class MarkerLayer {
  readonly group = new THREE.Group();
  private readonly markers = new Map<string, Marker>();
  /** 0 = aus, 1 = voll sichtbar */
  visibility = 0;

  set(id: string, color: number, shape: MarkerShape, pos: THREE.Vector3, heading: number, scale = 1, opacity = 1): void {
    let m = this.markers.get(id);
    if (!m) {
      const mat = new THREE.SpriteMaterial({ map: markerTexture(color, shape), depthTest: false, depthWrite: false, transparent: true });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 10;
      this.group.add(sprite);
      m = { sprite, heading, scale, opacity };
      this.markers.set(id, m);
    }
    const mat = m.sprite.material;
    const tex = markerTexture(color, shape);
    if (mat.map !== tex) { mat.map = tex; mat.needsUpdate = true; }
    m.sprite.position.set(pos.x, 5, pos.z);
    m.heading = heading;
    m.scale = scale;
    m.opacity = opacity;
  }

  remove(id: string): void {
    const m = this.markers.get(id);
    if (!m) return;
    this.group.remove(m.sprite);
    m.sprite.material.dispose();
    this.markers.delete(id);
  }

  keepOnly(ids: Set<string>): void {
    for (const id of [...this.markers.keys()]) if (!ids.has(id)) this.remove(id);
  }

  update(camera: THREE.PerspectiveCamera, cameraYaw: number): void {
    this.group.visible = this.visibility > 0.02;
    if (!this.group.visible) return;
    const pxScale = Math.tan((camera.fov * Math.PI) / 360) * 2 / (window.innerHeight || 1);
    for (const m of this.markers.values()) {
      const d = camera.position.distanceTo(m.sprite.position);
      const s = d * pxScale * 26 * m.scale;
      m.sprite.scale.set(s, s, 1);
      m.sprite.material.rotation = cameraYaw - m.heading;
      m.sprite.material.opacity = m.opacity * this.visibility;
    }
  }
}
