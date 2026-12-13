import './style.css';
import { Engine } from './render/engine';
import { Sandbox } from './app/sandbox';
import { loadSettings, saveSettings, type Settings } from './platform/settings';
import { watchLifecycle } from './platform/lifecycle';
import { canInstall, enterFullscreenLandscape, initInstall, isStandalone, onInstallChange, promptInstall } from './platform/install';
import { button, el } from './ui/dom';
import type { Quality } from './render/ocean';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const settings: Settings = loadSettings();

let engine = new Engine(canvas, settings.quality);
let sandbox = new Sandbox(engine, ui, openSettings);
let running = true;
let last = performance.now();
let raf = 0;
const fpsEl = el('div', { class: 'fps' });
const installBtn = button('App installieren', () => void promptInstall(), 'small primary');
const fullscreenBtn = button('Vollbild', () => void enterFullscreenLandscape(), 'small');
ui.append(el('div', { class: 'hud-bottom-left col', style: 'align-items:flex-start' }, installBtn, fullscreenBtn, fpsEl));
function updatePlatformButtons(): void {
  installBtn.style.display = canInstall() && !isStandalone() ? '' : 'none';
  fullscreenBtn.style.display = !isStandalone() && document.fullscreenEnabled && !document.fullscreenElement ? '' : 'none';
}
initInstall();
onInstallChange(updatePlatformButtons);
document.addEventListener('fullscreenchange', () => { updatePlatformButtons(); window.setTimeout(onResizeLater, 100); });
updatePlatformButtons();
function onResizeLater(): void { engine.resize(); }
let frames = 0;
let fpsTime = 0;

function frame(now: number): void {
  raf = 0;
  if (!running) return;
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  sandbox.update(dt);
  engine.render(dt);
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

watchLifecycle({ onPause: stop, onResume: start });

const onResize = (): void => engine.resize();
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => window.setTimeout(onResize, 250));

function rebuildEngine(quality: Quality): void {
  stop();
  sandbox.dispose();
  engine.dispose();
  engine = new Engine(canvas, quality);
  sandbox = new Sandbox(engine, ui, openSettings);
  start();
}

function openSettings(): void {
  const qualities: [Quality, string][] = [['low', 'Niedrig'], ['medium', 'Mittel'], ['high', 'Hoch']];
  const overlay = el('div', { class: 'panel', style: 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);min-width:280px' },
    el('h3', { text: 'Einstellungen', style: 'margin:0 0 8px' }),
    el('div', { class: 'label', text: 'Grafikqualität' }),
    el('div', { class: 'row', style: 'margin:6px 0 12px' }, ...qualities.map(([q, label]) =>
      button(label, () => {
        settings.quality = q;
        saveSettings(settings);
        overlay.remove();
        rebuildEngine(q);
      }, q === settings.quality ? 'active' : ''))),
    button('Schließen', () => overlay.remove(), 'primary'),
  );
  ui.append(overlay);
}

if (import.meta.env.PROD) {
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true }));
}

start();
