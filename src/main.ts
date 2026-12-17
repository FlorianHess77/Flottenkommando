import './style.css';
import { App } from './app/app';
import { watchLifecycle } from './platform/lifecycle';
import { canInstall, enterFullscreenLandscape, initInstall, isStandalone, onInstallChange, promptInstall } from './platform/install';
import { button, el } from './ui/dom';
import { audio } from './platform/audio';
import { music } from './platform/music';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const app = new App(canvas, ui);

let running = true;
let last = performance.now();
let raf = 0;
let frames = 0;
let fpsTime = 0;

/** Messwerte für Tests (nur mit `?debug` in der Adresse). */
const debug = new URLSearchParams(location.search).has('debug')
  ? { app, audio, music, cpuMs: 0, cpuMax: 0, samples: 0, reset(): void { this.cpuMs = 0; this.cpuMax = 0; this.samples = 0; } }
  : null;
if (debug) (window as unknown as { __fk: typeof debug }).__fk = debug;

const fpsEl = el('div', { class: 'fps fps-top' });
document.body.append(fpsEl);
const installBtn = button('App installieren', () => void promptInstall(), 'small primary');
const fullscreenBtn = button('Vollbild', () => void enterFullscreenLandscape(), 'small');
const platformBar = el('div', { class: 'col platform-buttons', style: 'position:absolute;left:calc(var(--safe-l) + 8px);bottom:calc(var(--safe-b) + 8px);align-items:flex-start;z-index:30;pointer-events:none' },
  installBtn, fullscreenBtn);
installBtn.style.pointerEvents = 'auto';
fullscreenBtn.style.pointerEvents = 'auto';
document.body.append(platformBar);

function updatePlatformButtons(): void {
  installBtn.style.display = canInstall() && !isStandalone() ? '' : 'none';
  fullscreenBtn.style.display = !isStandalone() && document.fullscreenEnabled && !document.fullscreenElement ? '' : 'none';
}
initInstall();
onInstallChange(updatePlatformButtons);
document.addEventListener('fullscreenchange', () => {
  updatePlatformButtons();
  window.setTimeout(() => app.engine.resize(), 100);
});
updatePlatformButtons();

function frame(now: number): void {
  raf = 0;
  if (!running) return;
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  const t0 = debug ? performance.now() : 0;
  app.update(dt);
  app.engine.render(dt);
  if (debug) {
    const ms = performance.now() - t0;
    debug.cpuMs += ms;
    debug.cpuMax = Math.max(debug.cpuMax, ms);
    debug.samples++;
  }
  frames++;
  fpsTime += dt;
  if (fpsTime >= 1) {
    fpsEl.textContent = `${Math.round(frames / fpsTime)} fps`;
    frames = 0;
    fpsTime = 0;
  }
  raf = requestAnimationFrame(frame);
}

function start(): void {
  running = true;
  last = performance.now();
  if (!raf) raf = requestAnimationFrame(frame);
}

function stop(): void {
  running = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

watchLifecycle({ onPause: () => { stop(); audio.suspend(); }, onResume: () => { start(); audio.resume(); } });
// Ton erst nach der ersten Berührung (Vorgabe der Browser)
audio.setVolume(app.settings.volume);
audio.setMusicVolume(app.settings.musicVolume);
window.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
const onResize = (): void => app.engine.resize();
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => window.setTimeout(onResize, 250));

if (import.meta.env.PROD) {
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true }));
}

void app.showMenu();
start();
