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
    const level = (get: () => number, set: (v: number) => void): HTMLElement => {
      const change = (v: number): void => { set(Math.round(Math.max(0, Math.min(1, v)) * 10) / 10); onChange(settings, false); render(); };
      return el('div', { class: 'row' },
        button('−', () => change(get() - 0.1), 'small'),
        el('span', { style: 'min-width:52px;text-align:center;font-weight:700', text: get() <= 0 ? 'Aus' : `${Math.round(get() * 100)} %` }),
        button('+', () => change(get() + 0.1), 'small'));
    };
    const volume = level(() => settings.volume, (v) => (settings.volume = v));
    const musicVolume = level(() => settings.musicVolume, (v) => (settings.musicVolume = v));
    const hintsBtn = button(settings.hintsSeen.length === 0 && !settings.tutorialDone ? 'Zurückgesetzt' : 'Zurücksetzen', () => {
      settings.hintsSeen = [];
      settings.tutorialDone = false;
      onChange(settings, false);
      render();
    }, 'small');
    overlay.replaceChildren(el('div', { class: 'card', style: 'min-width:300px' },
      el('h2', { text: 'Einstellungen' }),
      el('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' }, el('span', { text: 'Effekte' }), volume),
      el('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' }, el('span', { text: 'Musik' }), musicVolume),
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
      el('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' }, el('span', { text: 'Einsteigerhinweise' }), hintsBtn),
      el('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, button('Schließen', close, 'primary')),
    ));
  };
  const close = (): void => overlay.remove();
  render();
  parent.append(overlay);
  return close;
}
