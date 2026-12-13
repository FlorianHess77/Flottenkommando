# Flottenkommando

Rundenbasiertes 3D-Seekriegsspiel im Zweiten Weltkrieg, als installierbare Web-App (PWA)
für **Android** (Chrome). Auf dem iPhone über Safari läuft sie ebenfalls. 2–4 Spieler spielen jeder gegen jeden an einem Gerät (Hot-Seat).

> **Stand: Meilenstein 5 von 8.** Hot-Seat-Partien für 2–4 Spieler mit Bewegungsplanung,
> Artillerie mit echter Ballistik und Panzerdurchschlag, einem Schadensmodell mit
> Bränden, Wassereinbruch, Schlagseite, Schadenskontrolle und sichtbarem Sinken sowie
> Torpedos, die über mehrere Runden laufen, tauchenden U-Booten, Sonar und Wasserbomben.

## Spielen

Online: `https://florianhess77.github.io/Flottenkommando/`

### Installation auf Android

1. Die Adresse oben in **Chrome** öffnen.
2. Entweder unten links auf **App installieren** tippen (der Knopf erscheint, sobald Chrome die
   App für installierbar hält), oder im Chrome-Menü **⋮** den Eintrag **App installieren**
   (bzw. **Zum Startbildschirm hinzufügen**) wählen.
3. Die App über das neue Symbol starten. Sie läuft dann im Vollbild, fest im Querformat und
   auch **offline**: Beim ersten Start werden alle Dateien zwischengespeichert.

Ohne Installation schaltet der Knopf **Vollbild** im Browser-Tab Vollbild und
Querformat-Sperre ein.

<details><summary>Installation auf dem iPhone (optional)</summary>

Die Adresse in **Safari** öffnen, auf **Teilen** tippen, **Zum Home-Bildschirm** wählen und die
App über das neue Symbol starten.
</details>

Das Spiel ist für das **Querformat** gebaut. Ist das Querformat nicht gesperrt (etwa im Browser-Tab), erscheint im Hochformat der Hinweis, das Gerät zu drehen.

### Spielablauf

1. **Hauptmenü → Neue Partie:** Spielerzahl (2–4), Namen, Farben, Nationen und optional ein
   Rundenlimit wählen.
2. **Übergabe:** Vor jedem Zug verdeckt ein Bildschirm alles: „Gib das Gerät an …“. Erst wenn
   der richtige Spieler tippt, geht es weiter.
3. **Bewegung planen:** Für jedes eigene Schiff (Wechsel mit ◀ ▶ oder durch Antippen des
   Schiffs) Fahrtstufe (rechts) und Ruder (unten) einstellen: **‹ ›** ändern die Ruderlage um 1°,
   **« »** um 5°, gedrückt halten wiederholt; **Bb 35 / Mitte / Stb 35** setzen sie direkt.
   Alternativ aufs Wasser tippen: Das Schiff steuert dann diesen Kurs an, und die Pfeile
   verstellen den Kurs um 1° bzw. 10°. **Ruder** schaltet zurück auf feste Ruderlage. Die **gelbe Linie** zeigt den Weg der nächsten Minute
   inklusive Beschleunigung und Wendekreis, die gestrichelte Linie die Minute danach.
4. **Ausführen ▶:** Alle eigenen Schiffe fahren gleichzeitig. Die Animation dauert etwa 9 Sekunden
   und lässt sich überspringen. Bei Kollisionen erhalten beide Schiffe Schaden.
5. **Feuer:** Rechts eine Waffengruppe wählen (Haupt-/Mittelartillerie) und die Munition
   (**AP** = Panzergranate, **HE** = Sprenggranate). Unten **Seite** (Richtung, ±1° / ±0,1°) und
   **Höhe** (Rohrerhöhung, ±0,5° / ±0,02°) einstellen; die Knöpfe lassen sich gedrückt halten
   und werden dabei schneller. Die
   dünne weiße Linie (1,2 km) zeigt nur die Schussrichtung (immer gleich lang, sie verrät die Weite nicht). Antippen
   eines Gegners richtet die Seite auf ihn aus. **FEUER!** schießt eine Salve; die Kamera folgt den
   Granaten (überspringbar). Jede Gruppe hat pro Zug eine begrenzte Zahl Salven. Die eigenen
   Einschläge bleiben als Markierungen stehen (orange = Treffer, weiß = Fehlschuss), so dass man sich
   wie bei echtem Einschießen herantasten kann. Sie erscheinen erst, wenn die Granate einschlägt. Dann **Zug beenden ✓**.

   **Torpedos** (Zerstörer, Kreuzer, U-Boote): rechts „Torpedos“ wählen, dann **Richtung**,
   **Fächer** (Winkel zwischen äußerem und innerem Torpedo) und **Anzahl** (− / +) einstellen.
   Der gelbe Fächer zeigt durchgezogen, wie weit die Torpedos in einer Runde kommen, gestrichelt
   die volle Reichweite. Rot heißt: kein Rohr schwenkt dorthin. Antippen eines Gegners richtet den
   Fächer aus, mit Zielhilfe sogar mit Vorhalt für Kurs und Fahrt des Gegners. **LOS!** setzt die
   Torpedos ins Wasser. Sie laufen erst im Rundenende, und zwar über mehrere Runden, bis sie
   treffen oder ihre Reichweite erschöpft ist. Eigene Torpedos zeigen ihren nächsten Laufweg
   gestrichelt in der Spielerfarbe. Ein Torpedosatz pro Zug.

   **Wasserbomben** (Zerstörer): „Wasserbomben“ wählen, **Zündtiefe** 15 / 30 / 60 m einstellen
   und **WERFEN!**. Vier Bomben fallen ums Heck, die Ringe zeigen den Wirkradius. Nach der Sinkzeit
   detonieren sie. Ein Wurf pro Zug.
6. Haben alle Spieler gezogen, wird das **Rundenende** aufgelöst: Brände wüten, Wasser dringt
   durch Lecks ein, die Schadenskontrolle löscht, dichtet ab, pumpt, flutet gegen und repariert
   und alle Torpedos laufen eine Minute weiter. Dann beginnt die nächste Runde. Nach der
   Übergabe sieht jeder Spieler die Torpedoläufe des Rundenendes als kurze Wiedergabe mit den
   Treffern, und Schiffe, die dabei sinken, gehen unter.
   **U-Boote** haben in der Bewegungsplanung die Leiste **Tauchen**: Auftauchen,
   Sehrohrtiefe (12 m) oder Tief (45 m). Getaucht fahren sie höchstens 7,5 kn, sind für Granaten
   unerreichbar und für den Gegner unsichtbar. Ausnahmen: Sonar eines Zerstörers (1,5 km) und auf
   Sehrohrtiefe die Sicht aus nächster Nähe (1,2 km). Geortete U-Boote erscheinen als pulsierender
   hellblauer Umriss. Torpedos schießen U-Boote nur bis Sehrohrtiefe, das Deckgeschütz nur aufgetaucht.
7. **Schäden:** Im Infopanel zeigt die Zeile „Schäden“ Symbole: 🔥 Brände, 💧 Wasser im Schiff,
   ↘/↙ Schlagseite, ⚙ Maschinenleistung, „Ruder!“ (blockiert), ✕ zerstörte Lafetten. **🔧** öffnet
   den Schadensbericht mit Seitenriss und Draufsicht des Schiffs: Wasser in den Abteilungen,
   Brände, Trefferlöcher, zerstörte Türme, Maschine, Ruder und Schlagseite auf einen Blick. Dort wählst du den **Schwerpunkt der Schadenskontrolle**: Ausgewogen,
   Brände, Lecks oder Reparatur.
8. **Sieg:** Es gewinnt, wer als Letzter schwimmende Schiffe hat. Mit Rundenlimit gewinnt nach der
   letzten Runde die meiste versenkte Tonnage (bei Gleichstand die meiste verbliebene).

Der Spielstand wird nach **jeder Aktion** gespeichert (IndexedDB). Wird die App geschlossen, auch
mitten in einer Animation, geht es über **Partie fortsetzen** an derselben Stelle weiter. Zuerst
kommt dann der Übergabebildschirm.

### Bedienung

| Geste / Taste | Wirkung |
| --- | --- |
| Ein Finger wischen | Kamera drehen und neigen |
| Zwei Finger auseinander/zusammen | Zoomen |
| Zwei Finger gemeinsam schieben | Kamera verschieben |
| Tippen auf eigenes Schiff | Schiff auswählen |
| Tippen aufs Wasser (Planung) | Zielkurs auf diesen Punkt |
| Doppeltipp auf ein Schiff | Kamera fokussiert das Schiff |
| **Karte** | Übersichtskarte von oben (Norden oben, 1-km-Gitter) |
| **☰** / Android-Zurück-Taste | Pausenmenü (Einstellungen, Hauptmenü) |

Am Desktop gilt: linke Maustaste dreht, rechte Maustaste verschiebt, das Mausrad zoomt.
Im Hauptmenü gibt es außerdem die **Testfahrt**, in der man ein einzelnes Schiff in Echtzeit fährt.

## Entwicklung

```bash
npm install
npm run dev        # Entwicklungsserver (im WLAN auch vom Handy erreichbar)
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
    state.ts       Spielzustand (reines JSON)
    setup.ts       Neue Partie, Startaufstellung
    turn.ts        Zugablauf, Bewegung ausführen, Rundenende, Sieg
    collision.ts   Kollisionen (Kapsel-Modell) und Kollisionsschaden
    damage.ts      Schadensmodell: Treffer, Brände, Lecks, Schlagseite, Schadenskontrolle
    underwater.ts  Torpedos, U-Boote (Tauchen), Ortung (Sonar), Wasserbomben
    serialize.ts   Speichern/Laden mit Prüfung
    rng.ts         Seed-Zufallsgenerator (Zustand = eine Zahl, im Spielstand speicherbar)
    units.ts       Einheiten, Kartengröße, Rundenlänge
  render/          Darstellung (Three.js): liest nur Zustände, schreibt nie in die Logik
  ui/              DOM-Oberfläche
  platform/        Lebenszyklus (Pause im Hintergrund), Einstellungen, später Speicher
  app/             Bildschirme: Menü, Partie einrichten, Spiel (Hot-Seat), Testfahrt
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

**Zugsystem (Meilenstein 2)**
- In seinem Zug bewegt nur der aktive Spieler seine Schiffe. Die Schiffe der anderen stehen still,
  denn sie haben in ihrem eigenen Zug bewegt. Das entspricht dem Ablauf von Atlantic Fleet.
- Befehle bleiben über die Runden erhalten. Wer nichts ändert, fährt mit den alten Befehlen weiter.
- Die Bewegung wird vollständig berechnet und gespeichert, **bevor** die Animation läuft. Ein
  Schließen der App mitten in der Animation verliert deshalb nichts.
- Kollision: Schiffe sind Kapseln (Länge × Breite). Beide Schiffe nehmen Schaden, abhängig von
  der Relativgeschwindigkeit und dem Massenverhältnis. Bewegte Schiffe bleiben stehen.
  Kollisionen sinken nicht automatisch, können ein Schiff aber über die Struktur versenken.
- Start: Jeder Spieler beginnt am Kartenrand (Spieler 1 im Süden, die anderen gleichmäßig
  verteilt) in Dwarslinie mit 750 m Abstand, alle mit halber Fahrt Richtung Kartenmitte.
- Standardflotte bis zum Flottenbau (Meilenstein 8): Schlachtschiff, Schwerer Kreuzer,
  Zerstörer, U-Boot (seit Meilenstein 5, damit sich U-Boote testen lassen).
- Der Übergabebildschirm ist undurchsichtig. Nach einem Neustart der App erscheint immer zuerst
  die Übergabe, damit niemand fremde Planungen sieht.
- Die Android-Zurück-Taste öffnet das Pausenmenü, statt die App zu schließen.
- Keine Schieberegler: Wischbewegungen am unteren Bildschirmrand lösen auf Android die
  Systemgeste aus (App verlassen). Alle Einstellungen laufen über Tasten, und die untere
  Leiste hält Abstand zum Rand.

**Artillerie (Meilenstein 3)**
- Echte Flugbahn: Schwerkraft, quadratischer Luftwiderstand (abhängig von Kaliber und
  Geschossmasse) und Wind, in 0,02-s-Schritten integriert. Die Mündungsgeschwindigkeiten sind so
  gewählt, dass die Reichweiten auf die 12-km-Karte passen: Zerstörer 5,7 km, Leichter Kreuzer
  7,3 km, Schwerer Kreuzer 9,1 km, Schlachtschiff 11,1 km, Mittelartillerie 5–6 km.
- Streuung: Jede Granate erhält eine zufällige Abweichung in Richtung und Erhöhung, abhängig von
  der Waffe, dem Seegang und Schäden an der Feuerleitung, dazu ±0,6 % Schwankung der
  Mündungsgeschwindigkeit. Der Zufall kommt aus dem gespeicherten Seed und ist reproduzierbar.
- Es feuern nur Türme, deren Schwenkbereich die gewählte Richtung abdeckt („2/3 Lafetten
  schwenkbar“).
- Salven pro Zug: Hauptartillerie des Schlachtschiffs 1, sonst 2 pro Waffengruppe. Munition ist begrenzt.
- Trefferprüfung gegen zwei Quader pro Schiff (Rumpf und Aufbauten). Die Trefferzone ergibt sich
  aus der Lage: Bug, Heck/Ruder, Mittschiff (Gürtel oder Deck), Brücke, Türme; dahinter Maschine
  und Munitionskammer.
- Durchschlag (AP): Durchschlagskraft sinkt mit der Auftreffgeschwindigkeit; die wirksame
  Panzerdicke wächst mit dem Auftreffwinkel. Flache Treffer prallen ab (Abpraller), außer das
  Kaliber ist mindestens 14-mal so dick wie die Panzerung. Zu dünne Ziele werden glatt
  durchschlagen (Durchschuss, wenig Schaden). HE durchschlägt nur etwa Kaliber/6, richtet aber auch
  ohne Durchschlag Schaden an.
- Eigenbeschuss ist möglich: Granaten treffen jedes Schiff auf ihrer Bahn.
- Ohne Zielhilfe wird die Schussweite nirgends angezeigt; nur die Entfernung zu einem angetippten
  Ziel steht unten. Die Schusslinie hat immer die Länge der maximalen Reichweite.
- Zielhilfe (Einstellungen, standardmäßig aus): zeigt die Schussweite und den berechneten Einschlagpunkt als
  Fadenkreuz und bietet den Knopf „Auf Ziel“. Ohne sie schießt man sich wie in Atlantic Fleet
  über die Einschlagmarkierungen ein.
- Einschlagmarkierungen sind nur für ihren Besitzer sichtbar und bleiben bis zum Ende der folgenden Runde stehen.
- Jede Salve wird vor der Animation berechnet und gespeichert.

**Schadensmodell (Meilenstein 4)**
- Zwei Lebenslinien: **Struktur** (fällt sie auf 0, sinkt das Schiff) und **Auftriebsreserve**
  (Wasser im Schiff zehrt sie auf; ist sie verbraucht, läuft das Schiff voll und sinkt).
- Trefferfolgen nach Zone, nur bei wirksamen Treffern (Durchschlag, HE-Treffer, teils Durchschuss):
  - **Turm:** Lafette fällt aus (Durchschlag 60 %, HE 20 %). Sie feuert nicht mehr und erscheint
    verrußt mit herabhängenden Rohren.
  - **Brücke:** Feuerleitung beschädigt (mehr Streuung), selten Ruder blockiert.
  - **Maschine:** weniger Höchstfahrt (bis 20 % Restleistung).
  - **Ruder/Heck:** Ruder klemmt in der aktuellen Lage, bis es repariert ist.
  - **Munitionskammer:** Explosion mit 22 % Wahrscheinlichkeit je Durchschlag, das Schiff ist sofort
    verloren. Brände nahe einer Munitionskammer können sie ebenfalls zünden (3 % je Stufe und Runde).
- **Lecks** entstehen bei Treffern nahe der Wasserlinie (unteres knappes Drittel des Freibords),
  durch Nahtreffer schwerer Granaten (ab 200 mm, 20 %) und bei Kollisionen. Das Wasser läuft in eine
  von sechs Abteilungen (Bug, Mitte, Heck × Backbord, Steuerbord). Einseitiges Wasser erzeugt
  **Schlagseite**, Wasser vorn oder achtern **Vertrimmung**. Ab 30° Schlagseite **kentert** das
  Schiff. Wasser im Schiff kostet Fahrt, Schlagseite kostet Treffgenauigkeit.
- **Brände** entstehen vor allem durch Sprenggranaten (je nach Kaliber bis 60 %). Sie haben Stufe 1–3,
  kosten pro Runde Struktur, können wachsen und überspringen. Brände im Maschinenraum schwächen
  zusätzlich die Maschine.
- **Schadenskontrolle** wirkt im Rundenende. Ihre Stärke hängt von der Klasse ab (Zerstörer 0,5 bis
  Schlachtschiff 0,7). Der Schwerpunkt verteilt die Mannschaft: Ausgewogen (alles normal), Brände,
  Lecks (abdichten, lenzen, gegenfluten) oder Reparatur (Maschine, Ruder, Feuerleitung). Der gewählte
  Bereich arbeitet etwa 1,8- bis 2-mal so gut, die anderen nur halb so gut. Gegenfluten verringert die
  Schlagseite, kostet aber Auftrieb. Zerstörte Lafetten und verlorene Struktur lassen sich nicht
  reparieren.
- Sinkt ein Schiff durch Brand oder Wasser, bekommt der Spieler die Tonnage, der es zuletzt getroffen hat.
- Sinkarten sind sichtbar unterschiedlich: Kentern (rollt auf die Seite, geht kieloben unter),
  Vollaufen (sackt langsam über den Bug oder das Heck weg), Munitionsexplosion (riesige Explosion,
  schneller Untergang) und Strukturversagen.
- Rauch und Flammen laufen über ein eigenes Partikelsystem mit einem Draw Call, damit auch mehrere
  brennende Schiffe flüssig bleiben. Der Rauch zieht mit dem Wind.
- Alle Werte stehen als Konstanten oben in `src/core/damage.ts` und in der Schiffskonfiguration
  (`damageControl`).
- **Trefferspuren:** Jeder Treffer hinterlässt am Modell eine bleibende Spur: ein schwarzes Loch
  mit Brandrand bei Durchschlag, Durchschuss oder HE-Treffer, sonst einen Brandfleck. Die Spur wird
  per Strahl auf die echte Modelloberfläche gesetzt (Rumpf, Aufbauten oder Turm) und dreht mit dem
  Turm mit. Spuren sind Teil des Spielstands (höchstens 40 je Schiff) und erscheinen erst, wenn die
  Granate einschlägt.
- Der Schadensbericht zeichnet das Schiff als SVG direkt aus der Schiffskonfiguration. Neue oder
  geänderte Klassen erscheinen dort also automatisch richtig.
- Spielstände aus Meilenstein 2/3 werden beim Laden automatisch übernommen (ohne Schäden).

**Torpedos, U-Boote, Wasserbomben (Meilenstein 5)**
- Zeitmodell: Schiffe fahren in ihrem Zug eine Minute, Torpedos laufen ihre Minute in der
  Rundenende-Phase, wie bei den Bränden. In den Zügen der Spieler stehen Torpedos still. Fährt ein
  Schiff in seinem Zug durch einen scharfen Torpedo, wird es getroffen (Explosion zum passenden
  Zeitpunkt der Fahrtanimation).
- Torpedos sind erst nach 150 m Laufstrecke scharf, damit das eigene Schiff sicher ist. Sie treffen
  alle Schiffe, auch eigene (ohne Versenkungsgutschrift), und laufen unter U-Booten ab 5 m Tiefe
  hindurch.
- Ein Torpedotreffer reißt ein großes Leck in die getroffene Abteilung (Unterwassertreffer), kann
  die Maschine (mittschiffs) oder das Ruder (achtern) beschädigen und mit 10 % ein Magazin zünden.
  Er hinterlässt ein Loch an der Wasserlinie.
- Rohre: Jede Torpedolafette hat Schwenkbereich und Rohrzahl aus der Schiffskonfiguration.
  Feuern können nur die Rohre, die in die gewählte Richtung zeigen. Ein Fächer verteilt die
  Torpedos gleichmäßig.
- U-Boote tauchen mit 0,8 m/s (Tiefe ändert sich während der Bewegung). Ab 8 m Tiefe gibt es
  keine Kollisionen mit Überwasserschiffen.
- Wasserbomben wirken über die 3D-Entfernung zur Detonation: volle Wirkung im Wirkradius (25 m),
  darüber linear abnehmend bis zum doppelten Radius. Die richtige Zündtiefe ist also entscheidend.
  Treffer erzeugen Strukturschaden und Lecks.
- Ortung: Getauchte U-Boote sind für den Gegner nicht sichtbar und nicht anwählbar. Sonar
  funktioniert nur, wenn das ortende Schiff nicht selbst getaucht ist. Fremde Torpedos sieht man in
  2,5 km Umkreis eigener Schiffe. Mit Meilenstein 6 (Nebel des Krieges) kommt die Sichtweite für
  Überwasserschiffe hinzu.
- Spielstände aus Meilenstein 4 werden beim Laden übernommen (ohne Torpedos, alle Schiffe aufgetaucht).

**Nationen**
- Alle vier Nationen haben **identische Schiffswerte**, damit das Spiel ausgeglichen bleibt. Sie
  unterscheiden sich in Anstrich und Schiffsnamen. Die Spielerfarbe erscheint als Band am
  Schornstein und als Kartensymbol.

**Grafik und Leistung**
- Meer: Gerstner-Wellen auf einem polaren Gitter, das der Kamera folgt. Die Normalen werden pro
  Pixel berechnet, und kurze Wellen werden mit der Entfernung ausgeblendet (keine Gittermuster).
  Dieselbe Wellenformel läuft in TypeScript für das Schaukeln der Schiffe.
- Schiffe sind zur Laufzeit erzeugte Low-Poly-Modelle mit Vertexfarben: ein Draw Call für den
  Rumpf, dazu je einer pro drehbarem Turm. Das hält die Last auch auf schwächeren
  Android-Geräten gering.
- Qualitätsstufen ändern Pixeldichte (1 / 1,5 / 2), Antialiasing, Feinheit des Meeresgitters und
  die Kräuselwellen.
- Keine Schatten (zu teuer auf Mittelklasse-Handys).
- Kartenmodus: Das Meer wird zur Seekarte mit 1-km-Gitter und Rand, Schiffe erscheinen als
  bildschirmfeste Pfeile. Die Pfeile erscheinen auch, wenn man weit herauszoomt.

**Plattform**
- **Zielplattform ist Chrome auf Android.** Getestet wird in einer Pixel-7-Emulation im
  Querformat. Da nur Web-Standards zum Einsatz kommen, läuft das Spiel auch in Safari auf iOS.
- Das Manifest verlangt `display: fullscreen` und `orientation: landscape`: Die installierte App
  verdeckt die Systemleisten und bleibt im Querformat. Im Browser-Tab übernimmt das der Knopf
  „Vollbild“ (Fullscreen-API plus `screen.orientation.lock`).
- Chromes Installationsaufforderung (`beforeinstallprompt`) wird abgefangen und als eigener
  Knopf „App installieren“ angeboten.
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
2. ✅ Zugsystem mit Bewegungsplanung und -ausführung, 2–4 Spieler, Übergabebildschirm, Speichern
3. ✅ Artillerie mit Ballistik, Zielsystem, Granatenkamera
4. ✅ Schadensmodell, Brände, Wassereinbruch, Sinken, Siegbedingung
5. ✅ Torpedos, U-Boote, Sonar, Wasserbomben
6. ⬜ Wetter, Wind, Sichtweite, Nebel des Krieges, Rauch
7. ⬜ Flugzeugträger und Staffeln, Flak
8. ⬜ Flottenbau, Menüs, Einstellungen, Tutorial, Sound, Feinschliff
