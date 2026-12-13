import * as THREE from 'three';
import { MAP_HALF, clamp } from '../core/units';

/**
 * Orbit-Kamera mit Touch-Steuerung:
 * - Ein Finger wischen: drehen (Azimut/Neigung)
 * - Zwei Finger: Pinch = Zoom, gemeinsam verschieben = Kamera verschieben
 * - Doppeltipp: Callback (z. B. Schiff fokussieren)
 * - Maus: linke Taste drehen, rechte Taste verschieben, Rad zoomen
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Blickziel in Weltkoordinaten (Three.js). */
  readonly target = new THREE.Vector3();
  private readonly goalTarget = new THREE.Vector3();
  yaw = Math.PI * 0.8;
  pitch = 0.32;
  distance = 280;
  private goalYaw = this.yaw;
  private goalPitch = this.pitch;
  private goalDistance = this.distance;
  private overview = false;
  private saved: { yaw: number; pitch: number; distance: number } | null = null;
  /** Objekt, dem die Kamera folgt (wird pro Frame vom Aufrufer gesetzt). */
  follow: THREE.Vector3 | null = null;
  /** Nachführrate der Kamera (1/s). Für ruhige Kamerafahrten kleiner setzen. */
  rate = 8;
  minDistance = 40;
  maxDistance = 16000;

  onDoubleTap: ((clientX: number, clientY: number) => void) | null = null;
  onTap: ((clientX: number, clientY: number) => void) | null = null;
  /** Wird aufgerufen, wenn der Nutzer die Kamera manuell verschiebt (Folgen beenden). */
  onManualPan: (() => void) | null = null;
  enabled = true;

  private readonly pointers = new Map<number, { x: number; y: number; startX: number; startY: number; t: number }>();
  private lastPinch = 0;
  private lastMid = { x: 0, y: 0 };
  private lastTapTime = 0;
  private lastTapPos = { x: 0, y: 0 };
  private moved = false;

  constructor(private readonly element: HTMLElement, aspect: number) {
    this.camera = new THREE.PerspectiveCamera(50, aspect, 1, 60000);
    element.addEventListener('pointerdown', this.onDown);
    element.addEventListener('pointermove', this.onMove);
    element.addEventListener('pointerup', this.onUp);
    element.addEventListener('pointercancel', this.onUp);
    element.addEventListener('wheel', this.onWheel, { passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get isOverview(): boolean {
    return this.overview;
  }

  setTarget(v: THREE.Vector3, instant = false): void {
    this.goalTarget.copy(v);
    if (instant) this.target.copy(v);
  }

  /** Fokussiert ein Objekt mit passendem Abstand. */
  focus(v: THREE.Vector3, distance?: number): void {
    if (this.overview) this.toggleOverview();
    this.goalTarget.copy(v);
    if (distance !== undefined) this.goalDistance = distance;
  }

  /** Blickwinkel setzen (ohne Animation, falls `instant`). */
  setView(yaw: number, pitch: number, distance?: number, instant = false): void {
    if (this.overview) this.overview = false;
    this.goalYaw = yaw;
    this.goalPitch = pitch;
    if (distance !== undefined) this.goalDistance = distance;
    if (instant) {
      this.yaw = yaw;
      this.pitch = pitch;
      if (distance !== undefined) this.distance = distance;
    }
  }

  toggleOverview(): void {
    if (!this.overview) {
      this.saved = { yaw: this.goalYaw, pitch: this.goalPitch, distance: this.goalDistance };
      this.goalPitch = 1.553;
      this.goalDistance = 14800;
      this.goalYaw = Math.round(this.goalYaw / (Math.PI * 2)) * Math.PI * 2; // Norden oben
      this.goalTarget.set(0, 0, 0);
      this.follow = null;
      this.overview = true;
    } else {
      const s = this.saved ?? { yaw: Math.PI * 0.8, pitch: 0.32, distance: 400 };
      this.goalYaw = s.yaw;
      this.goalPitch = s.pitch;
      this.goalDistance = s.distance;
      this.overview = false;
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, groundHeight = 0): void {
    if (this.follow) this.goalTarget.copy(this.follow);
    const k = 1 - Math.exp(-dt * this.rate);
    this.yaw += (this.goalYaw - this.yaw) * k;
    this.pitch += (this.goalPitch - this.pitch) * k;
    this.distance += (this.goalDistance - this.distance) * k;
    this.target.lerp(this.goalTarget, this.follow ? 1 - Math.exp(-dt * this.rate * 1.5) : k);
    const cp = Math.cos(this.pitch);
    const pos = new THREE.Vector3(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * cp * this.distance,
    );
    pos.y = Math.max(pos.y, groundHeight + 4);
    this.camera.position.copy(pos);
    this.camera.lookAt(this.target);
    // Nahe Ebene an Entfernung anpassen (bessere Tiefenauflösung)
    const near = clamp(this.distance / 200, 0.5, 20);
    if (Math.abs(near - this.camera.near) > 0.1) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  // ---- Eingabe ---------------------------------------------------------------

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    this.element.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, t: performance.now() });
    this.moved = false;
    if (this.pointers.size === 2) {
      const [a, b] = this.twoPointers();
      this.lastPinch = Math.hypot(a.x - b.x, a.y - b.y);
      this.lastMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p || !this.enabled) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.startX, p.y - p.startY) > 8) this.moved = true;
    const h = this.element.clientHeight || 1;
    if (this.pointers.size === 1) {
      if (e.pointerType === 'mouse' && (e.buttons & 2) !== 0) {
        this.pan(dx, dy);
      } else {
        this.goalYaw -= (dx / h) * Math.PI * 1.2;
        if (!this.overview) this.goalPitch = clamp(this.goalPitch + (dy / h) * 1.6, 0.03, 1.5);
      }
    } else if (this.pointers.size === 2) {
      const [a, b] = this.twoPointers();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.lastPinch > 0) this.zoomBy(this.lastPinch / Math.max(d, 1));
      this.lastPinch = d;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.pan(mid.x - this.lastMid.x, mid.y - this.lastMid.y);
      this.lastMid = mid;
    }
  };

  private readonly onUp = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.lastPinch = 0;
    if (!p || this.moved || this.pointers.size > 0 || e.type === 'pointercancel') return;
    const now = performance.now();
    if (now - p.t > 400) return;
    if (now - this.lastTapTime < 320 && Math.hypot(e.clientX - this.lastTapPos.x, e.clientY - this.lastTapPos.y) < 40) {
      this.lastTapTime = 0;
      this.onDoubleTap?.(e.clientX, e.clientY);
    } else {
      this.lastTapTime = now;
      this.lastTapPos = { x: e.clientX, y: e.clientY };
      this.onTap?.(e.clientX, e.clientY);
    }
  };

  private twoPointers(): [{ x: number; y: number }, { x: number; y: number }] {
    const v = [...this.pointers.values()];
    const a = v[0] ?? { x: 0, y: 0 };
    return [a, v[1] ?? a];
  }

  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.enabled) return;
    e.preventDefault();
    this.zoomBy(Math.exp(e.deltaY * 0.0012));
  };

  private zoomBy(f: number): void {
    this.goalDistance = clamp(this.goalDistance * f, this.minDistance, this.maxDistance);
  }

  private pan(dx: number, dy: number): void {
    const h = this.element.clientHeight || 1;
    const scale = (this.distance / h) * 1.1;
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    // In Draufsicht entspricht vertikales Wischen der Vorwärtsrichtung
    this.goalTarget.addScaledVector(right, -dx * scale);
    this.goalTarget.addScaledVector(fwd, dy * scale);
    this.goalTarget.x = clamp(this.goalTarget.x, -MAP_HALF * 1.2, MAP_HALF * 1.2);
    this.goalTarget.z = clamp(this.goalTarget.z, -MAP_HALF * 1.2, MAP_HALF * 1.2);
    if (this.follow) {
      this.follow = null;
      this.onManualPan?.();
    }
  }

  dispose(): void {
    this.element.removeEventListener('pointerdown', this.onDown);
    this.element.removeEventListener('pointermove', this.onMove);
    this.element.removeEventListener('pointerup', this.onUp);
    this.element.removeEventListener('pointercancel', this.onUp);
    this.element.removeEventListener('wheel', this.onWheel);
  }
}
