import { button, el } from './dom';

interface Page {
  title: string;
  lines: string[];
}

const PAGES: Page[] = [
  { title: 'Willkommen, Kommandant', lines: [
    'Flottenkommando ist ein rundenbasiertes Seegefecht für 2 – 4 Spieler an einem Gerät.',
    'Ziel: die gegnerischen Flotten versenken – oder nach dem Rundenlimit die meiste Tonnage versenkt haben.',
    'Eine Runde entspricht einer Minute Gefecht. Jeder Spieler bewegt und feuert nacheinander; danach folgt das Rundenende mit Torpedos, Flugzeugen, Bränden und Wassereinbruch.',
  ] },
  { title: 'Kamera', lines: [
    'Ein Finger wischen: Kamera drehen.',
    'Zwei Finger: auseinander/zusammen zum Zoomen, gemeinsam ziehen zum Verschieben.',
    'Tippen: eigenes Schiff wählen. Doppeltippen: Kamera auf ein Schiff richten.',
    '„Karte“ schaltet auf die Draufsicht um.',
  ] },
  { title: 'Bewegung', lines: [
    'Wähle für jedes Schiff Fahrstufe (rechts) und Ruder bzw. Kurs (unten). Die Linie zeigt den Weg der nächsten Minute.',
    'Große Schiffe sind träge: Sie brauchen Zeit, um Fahrt aufzunehmen und zu drehen. Plane voraus!',
    '„Ausführen ▶“ fährt alle eigenen Schiffe gleichzeitig.',
  ] },
  { title: 'Feuern', lines: [
    'Nach der Bewegung kommt die Feuerphase: Richtung und Rohrerhöhung einstellen, Munition wählen (AP gegen Panzer, HE für Brände) und „FEUER“.',
    'Die Granaten fliegen ballistisch – Wind, Entfernung und Seegang streuen. Einschläge bleiben als Markierung stehen, damit du dich einschießen kannst.',
    '„🔭 Fernglas“ vergrößert den Blick von der Brücke (wischen schaut umher, zwei Finger zoomen). Tippen richtet die Linie auf die angetippte Stelle aus, das Glas bleibt dabei stehen; der Entfernungsmesser zeigt die Distanz zum Schiff im Fadenkreuz.',
    'Treffer verursachen Schäden an Türmen, Maschine, Ruder; Brände und Lecks wirken im Rundenende weiter.',
  ] },
  { title: 'Torpedos und U-Boote', lines: [
    'Zerstörer, Kreuzer und U-Boote schießen Torpedos einzeln – so viele die Munition hergibt, jeden in eigener Richtung (rote Linie). Torpedos laufen im Rundenende – in einer eigenen Zwischensequenz mit Torpedokamera.',
    'U-Boote tauchen auf Sehrohrtiefe oder tief und sind dann schwer zu entdecken. Zerstörer werfen Wasserbomben.',
  ] },
  { title: 'Flugzeugträger', lines: [
    'Träger starten Jäger, Torpedobomber und Sturzkampfbomber auf ein Zielgebiet. Die Staffeln fliegen im Rundenende und greifen an.',
    'Flak schießt Flugzeuge ab, Jäger fangen Bomber ab. Staffeln haben begrenzten Treibstoff – rechtzeitig zurückrufen!',
  ] },
  { title: 'Sicht, Wetter, Rauch', lines: [
    'Mit Nebel des Krieges siehst du Gegner nur in Sichtweite deiner Schiffe. Nacht, Regen und Nebel verkürzen die Sicht; Mündungsfeuer verrät dich.',
    'Zuletzt gesehene Gegner bleiben als gestrichelte Umrisse stehen. Rauchwände blockieren die Sicht.',
  ] },
  { title: 'Schäden und Sieg', lines: [
    'Mit 🔧 öffnest du den Schadensbericht und setzt den Schwerpunkt der Schadenskontrolle.',
    'Am Ende der Partie zeigt der Video-Rückblick die ganze Schlacht ohne Pausen – auch als Video zum Teilen.',
    'Viel Erfolg, Kommandant!',
  ] },
];

/** Anleitung als blätterbare Karten. */
export function openTutorial(parent: HTMLElement, onClose: () => void): void {
  let i = 0;
  const overlay = el('div', { class: 'overlay' });
  const close = (): void => { overlay.remove(); onClose(); };
  const render = (): void => {
    const p = PAGES[i]!;
    const back = button('◀ Zurück', () => { i--; render(); });
    back.disabled = i === 0;
    overlay.replaceChildren(el('div', { class: 'card tutorial-card' },
      el('div', { class: 'label', text: `Anleitung ${i + 1} / ${PAGES.length}` }),
      el('h2', { text: p.title }),
      ...p.lines.map((l) => el('p', { text: l })),
      el('div', { class: 'row', style: 'justify-content:space-between;margin-top:12px' },
        button('Schließen', close),
        el('div', { class: 'row' }, back,
          i < PAGES.length - 1 ? button('Weiter ▶', () => { i++; render(); }, 'primary') : button('Los geht\'s', close, 'primary')))));
  };
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  render();
  parent.append(overlay);
}

/** Einmalige Hinweise im Spiel (je Schlüssel nur einmal, Zurücksetzen in den Einstellungen). */
export const HINTS: Record<string, string> = {
  plan: 'Wähle Fahrstufe und Ruder. Die Linie zeigt den Weg der nächsten Minute. Dann „Ausführen ▶“.',
  fire: 'Richtung und Erhöhung einstellen, bis die Einschlagsmarke auf dem Ziel liegt – dann FEUER. Die Markierungen helfen beim Einschießen.',
  torpedo: 'Jeder Druck auf „Torpedo los!“ schießt einen Torpedo entlang der roten Linie. Dazwischen neu ausrichten – so baust du deinen eigenen Fächer. Ziele vor das gegnerische Schiff: Torpedos laufen im Rundenende.',
  air: 'Tippe ein Zielgebiet auf der Karte an und starte eine Staffel. Sie fliegt im Rundenende dorthin.',
  binoculars: 'Fernglas: vergrößert nur die Sicht. Wischen schaut umher, zwei Finger zoomen. Tippen richtet die Linie auf die angetippte Stelle aus. Der Entfernungsmesser zeigt das Schiff im Fadenkreuz.',
  cutscene: 'Rundenende: Torpedos und Flugzeuge bewegen sich jetzt. Die Kamera folgt automatisch.',
};
