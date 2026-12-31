import * as THREE from 'three';
import { MAP_HALF, clamp } from '../core/units';

export interface Scope {
  /** Augpunkt (Welt) – wird vom Aufrufer pro Frame nachgeführt */
  eye: THREE.Vector3;
  bearing: number;
  /** Neigung (rad, + = nach oben) */
  pitch: number;
  zoom: number;
  shownZoom: number;
}

/** Vertikales Sichtfeld bei Vergrößerung 1 (Grad). */
export const SCOPE_BASE_FOV = 50;
export const SCOPE_MIN_ZOOM = 4;
export const SCOPE_MAX_ZOOM = 24;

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
  /** Kamerawackeln (Meter), klingt von selbst ab */
  private shakeAmp = 0;

  /** Erschütterung durch Abschuss oder Explosion; schwächer mit der Entfernung zur Kamera. */
  shake(amount: number, at?: THREE.Vector3): void {
    const d = at ? this.camera.position.distanceTo(at) : 0;
    const a = amount * Math.min(1, 400 / Math.max(80, d));
    this.shakeAmp = Math.min(6, Math.max(this.shakeAmp, a));
  }
  /** Nachführrate der Kamera (1/s). Für ruhige Kamerafahrten kleiner setzen. */
  rate = 8;
  minDistance = 40;
  maxDistance = 16000;

  onDoubleTap: ((clientX: number, clientY: number) => void) | null = null;
  onTap: ((clientX: number, clientY: number) => void) | null = null;
  /** Wird aufgerufen, wenn der Nutzer die Kamera manuell verschiebt (Folgen beenden). */
  onManualPan: (() => void) | null = null;
  enabled = true;
  /**
   * Fernglas: Kamera sitzt auf der Brücke und blickt in Richtung `bearing`
   * (Spielwinkel, 0 = Nord, im Uhrzeigersinn). Wischen schwenkt, Pinch zoomt.
   */
  scope: Scope | null = null;
  /** Wird beim Schwenken des Fernglases mit der neuen Seitenrichtung aufgerufen. */
  onScopeTurn: ((bearing: number) => void) | null = null;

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

  /** Zielwerte der Kamera (Wischen und Zoomen ändern sie sofort, die Kamera folgt weich). */
  get goalView(): { yaw: number; pitch: number; distance: number } {
    return { yaw: this.goalYaw, pitch: this.goalPitch, distance: this.goalDistance };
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
    // Kürzesten Weg drehen: gleichwertigen Winkel nächst der aktuellen Blickrichtung wählen
    this.goalYaw = instant ? yaw : this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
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
    if (this.scope) {
      this.updateScope(dt);
      return;
    }
    if (this.camera.fov !== 50) {
      // nach dem Fernglas sanft auf den normalen Bildwinkel zurückzoomen
      const f = this.camera.fov + (50 - this.camera.fov) * (1 - Math.exp(-dt * 4));
      this.camera.fov = Math.abs(f - 50) < 0.05 ? 50 : f;
      this.camera.updateProjectionMatrix();
    }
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
    if (this.shakeAmp > 0.01) {
      const a = this.shakeAmp * Math.min(1, this.distance / 300 + 0.3);
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a));
      this.camera.rotateZ((Math.random() - 0.5) * this.shakeAmp * 0.004);
      this.shakeAmp *= Math.exp(-dt * 7);
    } else this.shakeAmp = 0;
    // Nahe Ebene an Entfernung anpassen (bessere Tiefenauflösung)
    const near = clamp(this.distance / 200, 0.5, 20);
    if (Math.abs(near - this.camera.near) > 0.1) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateScope(dt: number): void {
    const s = this.scope!;
    const k = 1 - Math.exp(-dt * 10);
    s.shownZoom += (s.zoom - s.shownZoom) * k;
    const fov = SCOPE_BASE_FOV / s.shownZoom;
    if (Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (this.camera.near !== 1) {
      this.camera.near = 1;
      this.camera.updateProjectionMatrix();
    }
    const dir = new THREE.Vector3(Math.sin(s.bearing), 0, -Math.cos(s.bearing));
    this.camera.position.copy(s.eye);
    const look = s.eye.clone().addScaledVector(dir, 1000);
    look.y += Math.tan(s.pitch) * 1000;
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(look);
    // Meer, Sonnenschatten usw. auf einen Punkt voraus ausrichten
    this.target.copy(s.eye).addScaledVector(dir, 1500).setY(0);
  }

  /**
   * Fernglas verlassen, ohne Sprung: Die Bahnkamera übernimmt genau Standort und Blickrichtung
   * des Glases und gleitet von dort zur nächsten Ansicht (Bildwinkel zoomt sanft auf).
   */
  exitScope(): void {
    const s = this.scope;
    if (!s) return;
    this.scope = null;
    const d = 40;
    const dir = new THREE.Vector3(Math.sin(s.bearing), Math.tan(s.pitch), -Math.cos(s.bearing));
    this.target.copy(s.eye).addScaledVector(dir, d);
    this.goalTarget.copy(this.target);
    this.follow = null;
    this.overview = false;
    this.yaw = this.goalYaw = -s.bearing;
    this.pitch = this.goalPitch = Math.max(-0.05, -s.pitch);
    this.distance = this.goalDistance = d;
  }

  /** Fernglas-Zoom ändern (Faktor). */
  scopeZoomBy(f: number): void {
    if (!this.scope) return;
    this.scope.zoom = clamp(this.scope.zoom * f, SCOPE_MIN_ZOOM, SCOPE_MAX_ZOOM);
  }

  /** Horizontales Sichtfeld des Fernglases (Radiant). */
  get scopeHorizontalFov(): number {
    const vf = (this.camera.fov * Math.PI) / 180;
    return 2 * Math.atan(Math.tan(vf / 2) * this.camera.aspect);
  }

  private scopeDrag(dx: number, dy: number): void {
    const s = this.scope!;
    const h = this.element.clientHeight || 1;
    const radPerPx = ((SCOPE_BASE_FOV / s.shownZoom) * Math.PI / 180) / h;
    s.bearing -= dx * radPerPx;
    s.pitch = clamp(s.pitch + dy * radPerPx, -0.06, 0.05);
    this.onScopeTurn?.(s.bearing);
  }

  // ---- Eingabe ---------------------------------------------------------------

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    this.element.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, t: performance.now() });
    // Mehrere Finger sind nie ein Tippen
    this.moved = this.pointers.size > 1;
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
    if (this.scope) {
      if (this.pointers.size === 1) this.scopeDrag(dx, dy);
      else if (this.pointers.size === 2) {
        const [a, b] = this.twoPointers();
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.lastPinch > 0) this.scopeZoomBy(d / Math.max(this.lastPinch, 1));
        this.lastPinch = d;
      }
      return;
    }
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
    if (this.scope) {
      // Im Fernglas zählt jedes Tippen einzeln (Linie schnell nachsetzen), kein Doppeltipp
      this.onTap?.(e.clientX, e.clientY);
      return;
    }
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
    if (this.scope) {
      this.scopeZoomBy(Math.exp(-e.deltaY * 0.0015));
      return;
    }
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
