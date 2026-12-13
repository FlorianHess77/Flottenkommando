import { audio } from '../platform/audio';
import * as THREE from 'three';
import { CameraRig } from './cameraRig';
import { Ocean, type Quality } from './ocean';
import { Sky } from './sky';
import { computeLook, type EnvironmentLook, type TimeOfDay } from './environment';
import { MarkerLayer } from './markers';
import { makeWaves, waveHeight, waveSlope, type Wave } from './waves';

/**
 * Grundgerüst der 3D-Darstellung: Renderer, Szene, Licht, Meer, Himmel, Kamera.
 * Enthält keine Spiellogik.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  ocean: Ocean;
  readonly sky = new Sky();
  readonly sun = new THREE.DirectionalLight(0xffffff, 1.5);
  readonly hemi = new THREE.HemisphereLight(0xbcd0e0, 0x203040, 1);
  readonly markers = new MarkerLayer();
  private mapMode = 0;
  waves: Wave[] = makeWaves(2, 0);
  look: EnvironmentLook = computeLook('day', 0, 0);
  time = 0;
  quality: Quality;

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality !== 'low',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.applyPixelRatio();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.rig = new CameraRig(canvas, 1);
    this.ocean = new Ocean(quality);
    this.scene.add(this.sky.mesh, this.ocean.mesh, this.sun, this.sun.target, this.hemi, this.markers.group);
    this.scene.fog = new THREE.FogExp2(0xc4d6e4, 0.00005);
    this.setEnvironment('day', 0, 0, 2, 0);
    this.resize();
  }

  private applyPixelRatio(): void {
    const maxRatio = this.quality === 'low' ? 1 : this.quality === 'medium' ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio));
  }

  /** Grafikqualität ändern (Kantenglättung wirkt erst nach Neustart der App). */
  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.applyPixelRatio();
    this.scene.remove(this.ocean.mesh);
    this.ocean.dispose();
    this.ocean = new Ocean(q);
    this.scene.add(this.ocean.mesh);
    this.setEnvironment(this.env.time, this.env.fog, this.env.rain, this.env.seaState, this.env.windDir);
    this.resize();
  }

  private env = { time: 'day' as TimeOfDay, fog: 0, rain: 0, seaState: 2, windDir: 0 };

  setEnvironment(time: TimeOfDay, fog: number, rain: number, seaState: number, windDir: number): void {
    this.env = { time, fog, rain, seaState, windDir };
    audio.setAmbience(seaState, rain);
    this.look = computeLook(time, fog, rain);
    const l = this.look;
    this.waves = makeWaves(seaState, windDir);
    this.ocean.setWaves(this.waves, seaState);
    this.ocean.setColors({ sky: l.sky, horizon: l.horizon, deep: l.deep, shallow: l.shallow, sun: l.sunColor, fog: l.fog }, l.sunDir, l.fogDensity);
    this.sky.set(l.sky, l.horizon, l.sunDir, l.sunColor, l.fog, 0.4 + Math.min(0.6, l.fogDensity * 2000), l.stars);
    this.sun.color.copy(l.sunColor);
    this.sun.intensity = l.sunIntensity;
    this.sun.position.copy(l.sunDir).multiplyScalar(1000);
    this.hemi.color.copy(l.ambient);
    this.hemi.groundColor.copy(l.deep).multiplyScalar(2);
    this.hemi.intensity = l.ambientIntensity;
    const fogObj = this.scene.fog as THREE.FogExp2;
    fogObj.color.copy(l.fog);
    fogObj.density = l.fogDensity;
  }

  heightAt(x: number, z: number): number {
    return waveHeight(this.waves, x, z, this.time);
  }

  slopeAt(x: number, z: number): { dx: number; dz: number } {
    return waveSlope(this.waves, x, z, this.time);
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.rig.resize(w / Math.max(1, h));
  }

  render(dt: number): void {
    this.time += dt;
    this.rig.update(dt, this.heightAt(this.rig.camera.position.x, this.rig.camera.position.z));
    this.sky.update(this.rig.camera);
    this.ocean.update(this.time, this.rig.camera, this.rig.target);
    // Kartenmodus weich einblenden; Symbole auch bei weitem Herauszoomen
    const goal = this.rig.isOverview ? 1 : 0;
    this.mapMode += (goal - this.mapMode) * (1 - Math.exp(-dt * 6));
    this.ocean.setMapMode(this.mapMode);
    this.markers.visibility = Math.max(this.mapMode, Math.min(1, Math.max(0, (this.rig.distance - 2500) / 2500)));
    this.markers.update(this.rig.camera, this.rig.yaw);
    this.sun.target.position.copy(this.rig.target);
    this.sun.position.copy(this.rig.target).addScaledVector(this.look.sunDir, 1000);
    this.renderer.render(this.scene, this.rig.camera);
  }

  dispose(): void {
    this.rig.dispose();
    this.ocean.dispose();
    this.renderer.dispose();
  }
}
