# Flottenkommando

Rundenbasiertes 3D-Seekriegsspiel im Zweiten Weltkrieg, als installierbare Web-App (PWA)
fürs iPhone. 2–4 Spieler spielen jeder gegen jeden an einem Gerät (Hot-Seat).

> **Stand: Meilenstein 1 von 8.** Projektgerüst, 3D-Meer, Kamera, ein steuerbares Schiff im
> Testmodus („Testfahrt“), PWA-Grundlage und automatisches Deployment.

## Spielen

Online (nach dem ersten erfolgreichen Deployment): `https://florianhess77.github.io/flottenkommando/`

### Installation auf dem iPhone

1. Die Adresse oben in **Safari** öffnen.
2. Unten auf **Teilen** (Quadrat mit Pfeil) tippen.
3. **Zum Home-Bildschirm** wählen und bestätigen.
4. Die App über das neue Symbol starten. Sie läuft dann im Vollbild und auch **offline**:
   Beim ersten Start werden alle Dateien zwischengespeichert.

Das Spiel ist für das **Querformat** gebaut. Im Hochformat erscheint der Hinweis, das Gerät zu drehen.

### Bedienung (Stand Meilenstein 1)

| Geste / Taste | Wirkung |
| --- | --- |
| Ein Finger wischen | Kamera drehen und neigen |
| Zwei Finger auseinander/zusammen | Zoomen |
| Zwei Finger gemeinsam schieben | Kamera verschieben (beendet „Folgen“) |
| Doppeltipp auf ein Schiff | Schiff fokussieren |
| **Karte** | Übersichtskarte von oben (Norden oben, 1-km-Gitter) |
| **Folgen** | Kamera folgt dem Schiff |
| **×1 / ×4 / ×10** | Zeitraffer im Testmodus |
| **Schiff** | Schiffsklasse und Nation für die Testfahrt wählen |
| **Fahrt** (rechts) | Maschinentelegraf: Voll, 3/4, 1/2, 1/4, Stopp, Rückwärts |
| **Ruder** (unten) | hart Backbord … mittschiffs … hart Steuerbord |
| ⚙ | Einstellungen (Grafikqualität) |

Am Desktop gilt: linke Maustaste dreht, rechte Maustaste verschiebt, das Mausrad zoomt.

## Entwicklung

```bash
npm install
npm run dev        # Entwicklungsserver (im WLAN auch vom iPhone erreichbar)
npm test           # Unit-Tests (Vitest)
npm run build      # Typprüfung + Produktions-Build nach dist/
npm run preview    # Produktions-Build lokal ansehen
npm run icons      # App-Icons neu erzeugen (scripts/gen-icons.mjs)
```

### Deployment

Jeder Push auf `main` startet `.github/workflows/deploy.yml`. Der Workflow testet, baut mit
`BASE_PATH=/<repo-name>/` und veröffentlicht auf GitHub Pages.
**Einmalig nötig:** Im Repo unter *Settings → Pages → Build and deployment → Source* den Eintrag
**GitHub Actions** auswählen.

### Projektstruktur

```
src/
  core/            Reine Spiellogik: deterministisch, serialisierbar, ohne DOM und Three.js
    config/        ZENTRALE KONFIGURATION: ships.ts (Schiffsklassen), nations.ts
    kinematics.ts  Fahrdynamik (Telegraf, Ruder, Wendekreis, Kartenrand)
    rng.ts         Seed-Zufallsgenerator (Zustand = eine Zahl, im Spielstand speicherbar)
    units.ts       Einheiten, Kartengröße, Rundenlänge
  render/          Darstellung (Three.js): liest nur Zustände, schreibt nie in die Logik
  ui/              DOM-Oberfläche
  platform/        Lebenszyklus (Pause im Hintergrund), Einstellungen, später Speicher
  app/             Spielmodi (aktuell: Testfahrt)
tests/             Vitest-Unit-Tests
```

### Schiffswerte ändern

Alle Klassenwerte stehen in **`src/core/config/ships.ts`**: Punktkosten, Höchstfahrt,
Beschleunigung, Wendekreis, Abmessungen, Panzerung je Zone, Strukturpunkte, Auftrieb, Sichtweite,
Flak, Sonar sowie Bewaffnung und Lafetten (Position, Richtbereich, Rohrzahl). Die 3D-Modelle
werden aus diesen Werten erzeugt, so dass zum Beispiel ein zusätzlicher Turm automatisch sichtbar wird.

## Designentscheidungen

Diese kleineren Entscheidungen habe ich selbst getroffen. Alle lassen sich ändern.

**Mit dir abgestimmt**
- **Zeitmodell:** Alle Spieler ziehen nacheinander, danach wird eine gemeinsame
  **Rundenende-Phase** aufgelöst: Torpedos laufen, Staffeln fliegen, Brände und Lecks wirken.
- Entwicklung in Meilensteinen, mit Feedback nach jedem Meilenstein.

**Welt und Maßstab**
- Karte 12 × 12 km, Koordinaten in Metern, Mittelpunkt (0, 0). 1 Runde = 60 s Spielzeit.
- Höchstgeschwindigkeiten sind realistisch (ein Zerstörer mit 36 kn legt etwa 1,1 km pro Runde
  zurück). Waffenreichweiten werden ab Meilenstein 3 auf die Karte herunterskaliert, zum Beispiel
  über geringere Mündungsgeschwindigkeiten.
- **Kartenrand:** Schiffe können die Karte nicht verlassen. Am Rand werden sie gestoppt, und es
  erscheint ein Hinweis.
- Die Bewegung wird mit festem Zeitschritt (0,25 s) deterministisch simuliert. Vorschaulinie und
  Ausführung nutzen dieselbe Funktion, so dass das Schiff genau den angezeigten Weg fährt.
- Ruder: Entweder eine feste Ruderlage (−1 … +1) oder ein Zielkurs, den ein einfacher Regler
  selbstständig ansteuert. Die Ruderlage stellt sich mit klassenabhängiger Geschwindigkeit ein,
  und in Kurven verliert das Schiff etwas Fahrt.

**Nationen**
- Alle vier Nationen haben **identische Schiffswerte**, damit das Spiel ausgeglichen bleibt. Sie
  unterscheiden sich in Anstrich und Schiffsnamen. Die Spielerfarbe erscheint als Band am
  Schornstein und als Kartensymbol.

**Grafik und Leistung**
- Meer: Gerstner-Wellen auf einem polaren Gitter, das der Kamera folgt. Die Normalen werden pro
  Pixel berechnet, und kurze Wellen werden mit der Entfernung ausgeblendet (keine Gittermuster).
  Dieselbe Wellenformel läuft in TypeScript für das Schaukeln der Schiffe.
- Schiffe sind zur Laufzeit erzeugte Low-Poly-Modelle mit Vertexfarben: ein Draw Call für den
  Rumpf, dazu je einer pro drehbarem Turm.
- Qualitätsstufen ändern Pixeldichte (1 / 1,5 / 2), Antialiasing, Feinheit des Meeresgitters und
  die Kräuselwellen.
- Keine Schatten (zu teuer auf dem iPhone).
- Kartenmodus: Das Meer wird zur Seekarte mit 1-km-Gitter und Rand, Schiffe erscheinen als
  bildschirmfeste Pfeile. Die Pfeile erscheinen auch, wenn man weit herauszoomt.

**Plattform**
- Geht die App in den Hintergrund (`visibilitychange`, `pagehide`), stoppt die Render-Schleife
  sofort. Ab Meilenstein 8 wird dann auch der Ton angehalten.
- Einstellungen werden in `localStorage` gespeichert, Spielstände ab Meilenstein 2 in IndexedDB.
- Der Service Worker (Workbox) speichert alle Dateien vorab für den Offline-Betrieb und
  aktualisiert sich automatisch.

## Bekannte Hinweise

- `npm audit` meldet 4 mittelschwere Lücken in `glob`/`minimatch`. Sie stecken in
  `workbox-build`, einem reinen Build-Werkzeug von `vite-plugin-pwa`, und landen nicht in der
  ausgelieferten App.

## Meilensteine

1. ✅ Projektgerüst, 3D-Meer, Kamera, ein steuerbares Schiff, PWA-Grundlage, Deployment
2. ⬜ Zugsystem mit Bewegungsplanung und -ausführung, 2–4 Spieler, Übergabebildschirm, Speichern
3. ⬜ Artillerie mit Ballistik, Zielsystem, Granatenkamera
4. ⬜ Schadensmodell, Brände, Wassereinbruch, Sinken, Siegbedingung
5. ⬜ Torpedos, U-Boote, Sonar, Wasserbomben
6. ⬜ Wetter, Wind, Sichtweite, Nebel des Krieges, Rauch
7. ⬜ Flugzeugträger und Staffeln, Flak
8. ⬜ Flottenbau, Menüs, Einstellungen, Tutorial, Sound, Feinschliff
