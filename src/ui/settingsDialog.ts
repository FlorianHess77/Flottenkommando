import type { Settings } from '../platform/settings';
import type { Quality } from '../render/ocean';
import { button, el } from './dom';

/**
 * Einstellungsdialog. `onChange` wird bei jeder Änderung aufgerufen; `qualityChanged`
 * meldet, dass die Grafik neu aufgebaut werden muss.
 */
export function openSettingsDialog(
  parent: HTMLElement,
  settings: Settings,
  onChange: (s: Settings, qualityChanged: boolean) => void,
): () => void {
  const overlay = el('div', { class: 'overlay' });
  const render = (): void => {
    const qualities: [Quality, string][] = [['low', 'Niedrig'], ['medium', 'Mittel'], ['high', 'Hoch']];
    const toggle = (label: string, value: boolean, set: (v: boolean) => void): HTMLElement =>
      el('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' },
        el('span', { text: label }),
        el('div', { class: 'row' },
          button('An', () => { set(true); onChange(settings, false); render(); }, `small ${value ? 'active' : ''}`),
          button('Aus', () => { set(false); onChange(settings, false); render(); }, `small ${!value ? 'active' : ''}`)));
    const volume = el('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(settings.volume * 100), style: 'width:160px' });
    volume.addEventListener('input', () => { settings.volume = Number(volume.value) / 100; onChange(settings, false); });
    overlay.replaceChildren(el('div', { class: 'card', style: 'min-width:300px' },
      el('h2', { text: 'Einstellungen' }),
      el('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' }, el('span', { text: 'Lautstärke' }), volume),
      toggle('Zielhilfe für Anfänger', settings.aimAssist, (v) => (settings.aimAssist = v)),
      toggle('Kamera folgt Granaten', settings.shellCamera, (v) => (settings.shellCamera = v)),
      el('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' },
        el('span', { text: 'Grafikqualität' }),
        el('div', { class: 'row' }, ...qualities.map(([q, label]) =>
          button(label, () => {
            if (settings.quality === q) return;
            settings.quality = q;
            onChange(settings, true);
            render();
          }, `small ${q === settings.quality ? 'active' : ''}`)))),
      el('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, button('Schließen', close, 'primary')),
    ));
  };
  const close = (): void => overlay.remove();
  render();
  parent.append(overlay);
  return close;
}
