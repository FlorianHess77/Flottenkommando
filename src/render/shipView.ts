import * as THREE from 'three';
import type { ShipClassSpec } from '../core/config/ships';
import type { NationSpec } from '../core/config/nations';
import type { MotionState } from '../core/kinematics';
import { buildShipModel, type ShipModel } from './shipModel';
import { Wake } from './wake';
import type { Engine } from './engine';

/** Umrechnung Spielkoordinaten (x Ost, y Nord) → Three.js (x, z = -y). */
export function toWorld(x: number, y: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(x, 0, -y);
}

/**
 * Darstellung eines Schiffs: Modell, Kielwasser, Seegangsbewegung.
 * Liest nur einen Bewegungszustand – schreibt nie in die Spiellogik.
 */
export class ShipView {
  readonly model: ShipModel;
  readonly wake: Wake;
  private pitch = 0;
  private roll = 0;
  private heave = 0;
  /** Zusätzliche Schlagseite/Trimm/Absinken durch Schäden (Meilenstein 4). */
  listAngle = 0;
  trimAngle = 0;
  sink = 0;

  constructor(readonly spec: ShipClassSpec, nation: NationSpec, playerColor: number, private readonly engine: Engine) {
    this.model = buildShipModel(spec, nation, playerColor);
    this.wake = new Wake(spec.beam);
    engine.scene.add(this.model.root, this.wake.mesh);
  }

  get position(): THREE.Vector3 {
    return this.model.root.position;
  }

  update(state: MotionState, dt: number, time: number): void {
    const root = this.model.root;
    toWorld(state.x, state.y, root.position);
    root.rotation.y = -state.heading;
    const L = this.spec.length, B = this.spec.beam;
    const fx = Math.sin(state.heading), fz = -Math.cos(state.heading);
    const rx = -fz, rz = fx; // Steuerbord
    const e = this.engine;
    const p = root.position;
    const hBow = e.heightAt(p.x + fx * L * 0.4, p.z + fz * L * 0.4);
    const hStern = e.heightAt(p.x - fx * L * 0.4, p.z - fz * L * 0.4);
    const hStb = e.heightAt(p.x + rx * B * 0.5, p.z + rz * B * 0.5);
    const hPort = e.heightAt(p.x - rx * B * 0.5, p.z - rz * B * 0.5);
    const hMid = e.heightAt(p.x, p.z);
    // Große Schiffe reagieren träger auf kurze Wellen
    const inertia = Math.min(1, 60 / L);
    const k = 1 - Math.exp(-dt * (1.5 + 3 * inertia));
    const targetPitch = Math.atan2(hBow - hStern, L * 0.8) * (0.6 + inertia * 0.4);
    const targetRoll = Math.atan2(hStb - hPort, B) * (0.25 + inertia * 0.35);
    const targetHeave = ((hBow + hStern + hMid * 2) / 4) * (0.5 + 0.5 * inertia);
    this.pitch += (targetPitch - this.pitch) * k;
    this.roll += (targetRoll - this.roll) * k;
    this.heave += (targetHeave - this.heave) * k;
    // Krängung in der Kurve
    const turnHeel = -state.rudder * Math.min(1, Math.abs(state.speed) / 15) * 0.04;
    const body = this.model.body;
    body.rotation.order = 'YXZ';
    body.rotation.x = this.pitch + this.trimAngle;
    body.rotation.z = this.roll + turnHeel + this.listAngle;
    body.position.y = this.heave - this.sink;

    if (Math.abs(state.speed) > 0.5) {
      const sternX = p.x - fx * L * 0.45, sternZ = p.z - fz * L * 0.45;
      this.wake.push(sternX, sternZ, time, Math.abs(state.speed), Math.max(10, L * 0.12));
    }
    this.wake.update(time);
  }

  dispose(): void {
    this.engine.scene.remove(this.model.root, this.wake.mesh);
    this.model.dispose();
    this.wake.dispose();
  }
}
