# Flottenkommando

Rundenbasiertes 3D-Seekriegsspiel im Zweiten Weltkrieg, als installierbare Web-App (PWA)
für **Android** (Chrome). Auf dem iPhone über Safari läuft sie ebenfalls. 2–4 Spieler spielen jeder gegen jeden an einem Gerät (Hot-Seat).

> **Stand: alle 8 Meilensteine fertig.** Hot-Seat-Partien für 2–4 Spieler mit Flottenbau nach Punktebudget, Bewegungsplanung,
> Artillerie mit echter Ballistik und Panzerdurchschlag, einem Schadensmodell mit
> Bränden, Wassereinbruch, Schlagseite, Schadenskontrolle und sichtbarem Sinken,
> Torpedos, die über mehrere Runden laufen, tauchenden U-Booten, Sonar und Wasserbomben,
> Wetter, Tageszeit, Nebel des Krieges und Rauchschirmen sowie Flugzeugträgern mit
> Torpedobombern, Sturzkampfbombern, Jägern und Flak. Am Rundenende laufen Torpedos und
> Flugzeuge in einer eigenen Zwischensequenz mit Torpedokamera; am Ende der Partie gibt es einen
> Video-Rückblick der ganzen Schlacht. Dazu Anleitung, Einsteigerhinweise und Ton nach echten Aufnahmen.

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

1. **Hauptmenü → Neue Partie:** Spielerzahl (2–4), Namen, Farben, Nationen, Wetter, Tageszeit,
   Nebel des Krieges und optional ein Rundenlimit wählen. **Flottenbau:** Budget wählen
   (800 / 1000 / 1250 / 1500 Punkte), dann je Spieler mit **− / +** die Anzahl jeder Schiffsklasse
   einstellen (Zerstörer 100, Leichter Kreuzer 180, Schwerer Kreuzer 240, Schlachtschiff 400,
   U-Boot 120, Flugzeugträger 380 Punkte; höchstens 8 Schiffe) oder eine **Vorlage** wählen
   (Ausgewogen, Schlachtlinie, Trägerverband, Kreuzergeschwader, Wolfsrudel, Kleiner Verband).
   „wie Spieler 1“ übernimmt die Flotte des ersten Spielers. Zu Beginn ist keine Flotte gewählt
   („Partie starten“ geht erst, wenn jeder Spieler mindestens ein Schiff hat). Wer neu ist: **Anleitung** im Hauptmenü.
2. **Übergabe:** Vor jedem Zug verdeckt ein Bildschirm alles: „Gib das Gerät an …“. Erst wenn
   der richtige Spieler tippt, geht es weiter.
3. **Bewegung planen:** Für jedes eigene Schiff (Wechsel mit ◀ ▶ oder durch Antippen des
   Schiffs) Fahrtstufe (rechts) und Ruder (unten) einstellen: **‹ ›** ändern die Ruderlage um 1°,
   **« »** um 5°, gedrückt halten wiederholt; **Bb 35 / Mitte / Stb 35** setzen sie direkt.
   Alternativ aufs Wasser tippen: Das Schiff steuert dann diesen Kurs an, und die Pfeile
   verstellen den Kurs um 1° bzw. 10°. **Ruder** schaltet zurück auf feste Ruderlage. Die **gelbe Linie** zeigt den Weg der nächsten Minute
   inklusive Beschleunigung und Wendekreis, die gestrichelte Linie die Minute danach.
4. **Ausführen ▶:** Alle eigenen Schiffe fahren gleichzeitig. Die Animation dauert etwa 5 Sekunden
   und lässt sich überspringen. Bei Kollisionen erhalten beide Schiffe Schaden.
5. **Feuer:** Rechts eine Waffengruppe wählen (Haupt-/Mittelartillerie) und die Munition
   (**AP** = Panzergranate, **HE** = Sprenggranate). Unten **Seite** (Richtung, ±1° / ±0,1°) und
   **Höhe** (Rohrerhöhung, ±0,5° / ±0,02°) einstellen; die Knöpfe lassen sich gedrückt halten
   und werden dabei schneller. Die
   dünne rote Linie (1,2 km) zeigt nur die Schussrichtung (immer gleich lang, sie verrät die Weite nicht). Antippen
   eines Gegners richtet die Seite auf ihn aus (im Fernglas richtet Tippen die Linie genau auf die angetippte Stelle). **FEUER!** schießt eine Salve; die Kamera folgt den
   Granaten (überspringbar). Jede Gruppe hat pro Zug eine begrenzte Zahl Salven. Die eigenen
   Einschläge bleiben als Markierungen stehen (orange = Treffer, weiß = Fehlschuss), so dass man sich
   wie bei echtem Einschießen herantasten kann. Sie erscheinen erst, wenn die Granate einschlägt. Dann **Zug beenden ✓** (oben rechts).

   **Torpedos** (Zerstörer, Kreuzer, U-Boote): rechts „Torpedos“ wählen und die **Richtung**
   einstellen. Torpedos werden **einzeln** geschossen: Jedes **TORPEDO LOS!** setzt genau einen
   Torpedo entlang der roten Linie ins Wasser. Dazwischen lässt sich die Richtung neu einstellen –
   so entsteht z. B. eine 5-Schuss-Salve, jeder Torpedo mit eigenem Winkel. Pro Zug beliebig viele,
   begrenzt nur durch die Munition. Die rote Linie zeigt durchgezogen, wie weit ein Torpedo in einer
   Runde kommt, gestrichelt die volle Reichweite; grau heißt: kein Rohr schwenkt dorthin. Antippen
   eines Gegners richtet die Linie aus, mit Zielhilfe sogar mit Vorhalt für Kurs und Fahrt des
   Gegners. Torpedos laufen erst im Rundenende, und zwar über mehrere Runden, bis sie treffen oder
   ihre Reichweite erschöpft ist. Bereits abgefeuerte eigene Torpedos zeigen ihren nächsten Laufweg
   gestrichelt in der Spielerfarbe.

   **Wasserbomben** (Zerstörer): „Wasserbomben“ wählen, **Zündtiefe** 15 / 30 / 60 m einstellen
   und **WERFEN!**. Vier Bomben fallen ums Heck, die Ringe zeigen den Wirkradius. Nach der Sinkzeit
   detonieren sie. Ein Wurf pro Zug.
6. Haben alle Spieler gezogen, wird das **Rundenende** aufgelöst: Brände wüten, Wasser dringt
   durch Lecks ein, die Schadenskontrolle löscht, dichtet ab, pumpt, flutet gegen und repariert
   und alle Torpedos laufen eine Minute weiter. Das zeigt eine **eigene Zwischensequenz** direkt
   nach dem Zug des letzten Spielers (vor der Übergabe): Die **Torpedokamera** schaltet sich
   automatisch ein, folgt den Torpedos langsam, knapp über dem Wasser mit Blick in Laufrichtung, und zeigt die Einschläge.
   Ohne Nebel des Krieges sieht man alle Läufe, auch Fehlläufe und noch laufende Torpedos; mit
   Nebel alle Treffer und zusätzlich die eigenen Torpedos des Spielers am Gerät. Torpedoläufe
   werden nur hier gezeigt, nie ein zweites Mal zu Zugbeginn;
   danach folgen die Luftangriffe. **Überspringen ⏭** beendet sie sofort. Dann beginnt die nächste
   Runde.
   **U-Boote** haben in der Bewegungsplanung die Leiste **Tauchen**: Auftauchen,
   Sehrohrtiefe (12 m) oder Tief (45 m). Getaucht fahren sie höchstens 7,5 kn, sind für Granaten
   unerreichbar und für den Gegner unsichtbar. Ausnahmen: Sonar eines Zerstörers (1,5 km) und auf
   Sehrohrtiefe die Sicht aus nächster Nähe (1,2 km). Geortete U-Boote erscheinen als pulsierender
   hellblauer Umriss. Torpedos schießen U-Boote nur bis Sehrohrtiefe, das Deckgeschütz nur aufgetaucht.
7. **Schäden:** Im Infopanel zeigt die Zeile „Schäden“ Symbole: 🔥 Brände, 💧 Wasser im Schiff,
   ↘/↙ Schlagseite, ⚙ Maschinenleistung, „Ruder!“ (blockiert), ✕ zerstörte Lafetten, „Turm!“ (verklemmt). **🔧** öffnet
   den Schadensbericht mit Seitenriss und Draufsicht des Schiffs: Wasser in den Abteilungen,
   Brände, Trefferlöcher, zerstörte Türme, Maschine, Ruder und Schlagseite auf einen Blick. Dort wählst du den **Schwerpunkt der Schadenskontrolle**: Ausgewogen,
   Brände, Lecks oder Reparatur. Der Bericht zeigt **alle Treffer** der Partie als Symbole im
   Seitenriss und in der Draufsicht (Granate, Bombe, Torpedo, Wasserbombe, Kollision; die der
   letzten Runde gelb umrandet) und darunter das aufklappbare **Protokoll** mit Runde,
   Waffe, Ort, Wirkung, Schaden und Schütze. Dazwischen stehen grün die **Reparaturen** des
   Rundenendes: Brand gelöscht oder eingedämmt, Leck (teilweise) abgedichtet, gelenztes Wasser,
   Gegenfluten, Maschinenleistung, Feuerleitung und Ruder.
   **Versenkte Schiffe** stehen im Infopanel unter „Versenkt“ (⚓ Name). Ein Tipp öffnet ihren
   Abschlussbericht: derselbe Bericht mit Runde und Ursache des Untergangs, ohne Schadenskontrolle.
8. **Wetter und Sicht:** Beim Einrichten der Partie wählst du Wetter (Klar, Bewölkt, Regen, Nebel,
   Sturm oder Zufall), Tageszeit (Morgengrauen, Tag, Abenddämmerung, Nacht oder Zufall) und ob der
   **Nebel des Krieges** gilt (Standard: an). Dann siehst du Gegner nur in Sichtweite deiner Schiffe
   und Flugzeuge. Wer feuert, verrät sich durch das Mündungsfeuer, nachts besonders weit. Gegner,
   die aus der Sicht verschwinden, bleiben als grauer gestrichelter Umriss an ihrer **letzten
   bekannten Position** stehen (Antippen zeigt, in welcher Runde sie gesehen wurden). Oben in der
   Statuszeile stehen Tageszeit und Wetter. Wind und Wetter ändern sich langsam von Runde zu Runde.
9. **Rauchschirm:** Zerstörer haben in der Bewegungsplanung den Knopf **Rauch legen**. Solange er an
   ist, legt das Schiff eine Rauchwand hinter sich (Vorrat: 3 Runden). Rauch versperrt die Sicht,
   außer auf kurze Entfernung (500 m), treibt mit dem Wind und verzieht sich nach 3 Runden.
10. **Flugzeugträger:** In der Feuerphase ist beim Träger „Flugzeuge“ gewählt. Unten wählst du eine
   Staffel (2× Torpedobomber, 2× Sturzkampfbomber, 1× Jäger, je 6 Flugzeuge), tippst ein Ziel an
   (gegnerisches Schiff oder Wasserpunkt) und drückst **STARTEN**. Höchstens 2 Starts pro Runde.
   Die Staffeln fliegen im Rundenende (rund 4–6 km pro Runde), greifen an, fliegen zurück und
   landen. Ein angetipptes Schiff wird verfolgt, solange es gesehen wird. Kommt die Staffel an und
   findet kein Ziel im Umkreis von 1,5 km, kehrt sie um. Jäger patrouillieren 3 Runden über dem
   angetippten Punkt und fangen gegnerische Staffeln ab. Eine Staffel in der Luft wählst du aus und
   holst sie mit **RÜCKRUF** zurück. Die Flüge und Angriffe siehst du in der Zwischensequenz des
   Rundenendes. **Flak:** Alle Schiffe schießen automatisch auf gegnerische Flugzeuge in 1,8 km
   Umkreis, beim Angriffsanflug besonders stark. Begleitschiffe schützen also ihren Verband.
11. **Sieg:** Es gewinnt, wer als Letzter schwimmende Schiffe hat. Mit Rundenlimit gewinnt nach der
   letzten Runde die meiste versenkte Tonnage (bei Gleichstand die meiste verbliebene). Sinkt
   zum Schluss noch ein Schiff, zeigt die Kamera erst in Ruhe den Untergang (langsame Fahrt um das
   Wrack); **Fertig ✓** führt dann zum Ergebnis.
12. **Video-Rückblick:** Am Ende zeigt **▶ Video-Rückblick** die ganze Schlacht ohne Pausen: Alle
   Züge einer Runde laufen gleichzeitig (10 s je Runde), dann Salven, Torpedos und Flugzeuge,
   versenkte Schiffe gehen unter. Zwei Auto-Kameras:
   - **🎥 Folgen** (Standard): Die Kamera fährt schräg hinter einem Schiff mit. **◀ / ▶** wechselt
     das Schiff, Antippen eines Schiffs im Bild ebenso. Feuert es, schwenkt die Kamera quer zur
     Schussrichtung, damit Mündungsfeuer und Granaten im Bild sind. Geht es unter, bleibt sie bis
     zum Untergang und wechselt dann zum nächsten Schiff (bevorzugt derselbe Spieler).
   - **Übersicht:** kreist über allen Schiffen, mit Nahaufnahmen von Salven und Versenkungen.
   - Beim **Folgen** dreht und neigt Wischen die Verfolgerkamera, zwei Finger bzw. das Mausrad
     zoomen. Die Kamera bleibt dabei am Schiff. Der eigene Blickwinkel bleibt auch beim
     Schiffswechsel erhalten, erneutes Tippen auf **🎥 Folgen** setzt ihn zurück.
   - In der **Übersicht** übernimmt Wischen die Kamera von Hand; ein Kamera-Knopf gibt sie zurück.
   - **Treffer** erscheinen wie im Spiel als Text über dem getroffenen Schiff, z. B. „Durchschlag –
     Brücke“ oder „Torpedotreffer: …“. Die Einzelheiten kommen aus dem Trefferprotokoll des
     Ziels (gleiche Runde, Waffe, Kaliber und Schütze). Findet sich kein passender Eintrag, steht
     nur „Treffer!“ da. Auch der Einschlag sieht je nach Wirkung unterschiedlich aus.
   - Die Türme schwenken vor jeder Salve auf das Ziel und heben die Rohre an. Granaten fliegen
     mit Leuchtspur aus den Mündungen, die Rohre federn zurück.
   Tempo ½× / 1× / 2× / 4×, Pause, Spulen durch Tippen auf den Fortschrittsbalken.
   **Als Video speichern** nimmt den Rückblick von vorn als WebM-Video auf und bietet es zum
   Teilen an (bzw. lädt es herunter).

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
| **🔭 Fernglas** (Feuerphase) | Vergrößerter Blick von der Brücke: wischen schaut umher, zwei Finger / Mausrad zoomen (4–24×). Tippen richtet die Linie (Geschütze, Torpedos) genau auf die angetippte Stelle aus. Das Glas bleibt stehen, wenn sich die Linie bewegt, auch wenn sie aus dem Bild läuft. Tippen auf ein anderes eigenes Schiff wechselt dorthin. Der Entfernungsmesser zeigt das Schiff im Fadenkreuz |
| **⌖ Zum Schiff** | Erscheint oben mittig, wenn die Kamera weit herausgezoomt oder weggeschoben ist (auch in der Karte): zurück zum gewählten Schiff |
| **Karte** | Übersichtskarte von oben (Norden oben, 1-km-Gitter). Erneut tippen kehrt zum gewählten Schiff zurück |
| **☰** / Android-Zurück-Taste | Pausenmenü (Einstellungen, Hauptmenü) |

Am Desktop gilt: linke Maustaste dreht, rechte Maustaste verschiebt, das Mausrad zoomt.
Im Hauptmenü gibt es außerdem die **Testfahrt**, in der man ein einzelnes Schiff in Echtzeit fährt.
Mit **🎯 Schießen** wird sie zur **Schießübung**:
- Es gibt dasselbe Waffenpanel wie in der Partie: Artillerie mit AP/HE, Torpedos, Wasserbomben
  und Fernglas.
- Man feuert auf ein wählbares Zielschiff.
- Mit **⎈ Fahren** schaltet man zurück auf Maschinentelegraf und Ruder. Das Schiff fährt in
  beiden Modi weiter.

## Entwicklung

```bash
npm install
npm run dev        # Entwicklungsserver (im WLAN auch vom Handy erreichbar)
npm test           # Unit-Tests (Vitest)
npm run build      # Typprüfung + Produktions-Build nach dist/
npm run preview    # Produktions-Build lokal ansehen
npm run icons      # App-Icons neu erzeugen (scripts/gen-icons.mjs)
```

Mit `?debug` in der Adresse (z. B. `http://localhost:4173/?debug`) stellt das Spiel unter
`window.__fk` Messwerte bereit: die App (Renderer-Statistik über `app.engine.renderer.info`) sowie
die CPU-Zeit pro Bild (`cpuMs / samples`, `cpuMax`, `reset()`). Die automatischen Browser-Tests
spielen damit ganze Partien durch und prüfen Bildzeit, Draw Calls und Speicher.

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
    setup.ts       Neue Partie, Startaufstellung, Flottenbau (Budget, Vorlagen)
    turn.ts        Zugablauf, Bewegung ausführen, Rundenende, Sieg
    collision.ts   Kollisionen (Kapsel-Modell) und Kollisionsschaden
    damage.ts      Schadensmodell: Treffer, Brände, Lecks, Schlagseite, Schadenskontrolle
    underwater.ts  Torpedos, U-Boote (Tauchen), Ortung (Sonar), Wasserbomben
    weather.ts     Wetter, Tageszeit, Sichtweite
    visibility.ts  Nebel des Krieges: Sicht, Rauch, letzte bekannte Positionen
    air.ts         Flugzeugträger, Staffeln, Luftangriffe, Luftkampf, Flak
    history.ts     Schlachtverlauf für den Video-Rückblick
    serialize.ts   Speichern/Laden mit Prüfung
    rng.ts         Seed-Zufallsgenerator (Zustand = eine Zahl, im Spielstand speicherbar)
    units.ts       Einheiten, Kartengröße, Rundenlänge
  render/          Darstellung (Three.js): liest nur Zustände, schreibt nie in die Logik
                   (replay.ts: Abspieler des Video-Rückblicks)
  ui/              DOM-Oberfläche, Anleitung und Hinweise (tutorial.ts)
  platform/        Lebenszyklus, Einstellungen, Speicher (IndexedDB), Ton (audio.ts)
  app/             Bildschirme: Menü, Partie einrichten, Spiel (Hot-Seat), Rückblick, Testfahrt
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
- Vorlage „Ausgewogen“: Flugzeugträger, Schlachtschiff, Schwerer Kreuzer, Zerstörer, U-Boot
  (1240 Punkte, daher Standardbudget 1250). Eine neue Partie beginnt mit leerer Flotte.
- Ergebnisbildschirm: Unter „Schadensberichte“ steht jedes Schiff aller Spieler (versenkte mit ⚓).
  Ein Tipp öffnet den Abschlussbericht. Nach Spielende darf jeder auch die Berichte des Gegners
  sehen. Die Schadenskontrolle ist dort ausgeblendet.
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
- Trefferprüfung gegen Quader: Rumpf, Aufbauten und ein Quader je Geschützturm über dem Deck.
  Haupttürme haben einen Grundriss von ±20 % der Breite (mindestens 3 m) und eine Höhe von 10 % der
  Breite (mindestens 1,8 m) über ihrer Barbette. Bei der Mittelartillerie sind es 10 % und 6 %.
  Granaten treffen Türme also auch von der Seite, nicht nur von oben. Sonst ergibt sich die
  Trefferzone aus der Lage: Bug, Heck/Ruder, Mittschiff (Gürtel oder Deck), Brücke; dahinter
  Maschine und Munitionskammer.
- Die Mittelartillerie hat eigene, dünne Panzerung (Splitterschutz): Zerstörer 10 mm, Leichter
  Kreuzer 15, Schwerer Kreuzer 25, Schlachtschiff 40, Träger 25. Vorher galt die Panzerung der
  Haupttürme (beim Schlachtschiff 400 mm). Dadurch war sie praktisch unzerstörbar.
- Simulation (Schlachtschiff gegen Schlachtschiff, je 400 Salven): Rund 10 % der Treffer landen auf
  Türmen. Auf 8 km mit HE verklemmen sich dabei rund 9 % der getroffenen Türme. Auf 11 km mit AP
  fallen rund 20 % aus, als zerstört oder verklemmt.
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
  - **Turm:** Lafette wird zerstört (Durchschlag 60 %, HE 20 %). Sie feuert nicht mehr und erscheint
    verrußt mit herabhängenden Rohren.
  - **Turm verklemmt** (auch ohne Durchschlag): Bleibt der Turm heil, kann er sich verklemmen. Das
    passiert bei wirksamen Treffern mit 30 %. Ab 150 mm Kaliber genügen auch Abpraller und Treffer
    ohne Durchschlag: 15 %, bei HE ohne Wirkung 10 %. Der Turm feuert dann nicht, bis die
    Schadenskontrolle ihn frei bekommt. Das gelingt je Runde mit 0,4 × Klassenwert ×
    Reparaturfaktor (höchstens 90 %). Es steht als Reparatur im Protokoll. Im Infopanel erscheint
    „Turm!“, im Waffenpanel „(n verklemmt)“, im Schiffsriss ein gelber Turm mit „!“.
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
- Reparaturprotokoll: Jede wirksame Maßnahme am Rundenende wird mit Runde und Menge gespeichert
  (höchstens 400 Einträge, `damage.repairLog`). Ins Protokoll kommen nur spürbare Änderungen:
  Pumpen und Maschine ab 1 Prozentpunkt, Feuerleitung ab 1 % weniger Streuung, Gegenfluten wie die
  Meldung ab 1 % des Auftriebs. Ältere Spielstände bekommen eine leere Liste. Die Spielstand-Version
  bleibt 8, weil nur ein Feld ergänzt wird.
- Schwimmlage beschädigter Schiffe (`render/attitude.ts`): Schlagseite und Vertrimmung werden für
  die Darstellung so begrenzt, dass die tiefste Stelle (Bugspitze, Bordkante) höchstens 75 % des
  Freibords unter Wasser liegt, bei vollgelaufenem Schiff bis 105 %. Vorher sah ein Schiff mit
  20° Schlagseite halb versunken aus, obwohl es laut Schadensmodell noch sicher schwimmt. Die
  Winkel werden dabei gemeinsam verkleinert, die Richtung bleibt gleich.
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
- **Einschlagseffekte** laufen in Stufen ab, wie im Kino. Die Größen sind auf das Kaliber
  skaliert (Faktor 0,6 + Kaliber/381 mm).
  - **Durchschlag:**
    - Einschlagblitz mit Funken an der Bordwand.
    - Nach 0,1 s Zünderverzögerung folgt die Explosion im Schiff: ein greller Blitz, der das
      Schiff anstrahlt, und eine leuchtende Druckwelle (zur Kamera gedreht) plus ein Ring auf dem
      Wasser.
    - Ein Feuerball schlägt aus dem Einschussloch zurück, gegen die Flugrichtung der Granate. Er
      glüht von weiß über orange nach dunkelrot und geht dann in schwarzen Rauch über.
    - Brennende Splitter fliegen im Bogen davon und ziehen Rauchfahnen; fallen sie ins Wasser,
      spritzt es.
    - Zwei bis vier Sekunden züngeln danach Flammen aus dem Loch, darüber steigt eine Rauchsäule.
  - **Sprenggranate:** sofortiger, breiter Feuerball mit Druckwelle, brennenden Splittern,
    Nachglühen und schwarzem Rauch.
  - **Durchschuss:** Blitz am Einschuss und kurz darauf ein Austrittsblitz mit Splittern auf der
    anderen Schiffsseite.
  - **Abgewehrt/Abpraller:** greller Funkenschlag und ein kurzer Feuerstoß der außen zerplatzten
    Ladung. Die abprallende Granate saust als Funkenspur davon, dazu eine graue Wolke.
  - **Zeitlupe:** Mit Granatenkamera läuft der erste Treffer einer Salve 1,3 s in Zeitlupe. Sie
    beginnt bei 28 % Tempo und läuft auf volle Geschwindigkeit hoch. Granaten und alle Effekte
    werden gemeinsam langsamer.
  - Technik: Verzögerte Teilschritte und Splitterspuren laufen über Effekt-Zeitgeber. Sie folgen
    Zeitlupe und Wiedergabetempo des Rekorders. Die Druckwelle ist ein kleiner eigener Shader
    (weicher Ring) und wird beim Partiestart mit vorgewärmt. Die Kapazität der Partikelsysteme
    wurde erhöht (Feuer 2400, Rauch 2600, Funken 2000). Teure Füllrate entsteht dadurch nicht, weil
    tote Teilchen nicht gerastert werden.
  - Bomben- und Torpedotreffer zeigen zusätzlich einen Feuerball, ein Magazintreffer eine
  zweite, große Explosion. Gleiche Schadenstexte am selben Ort werden zu „×n“ zusammengefasst,
  statt sich zu stapeln.
- **Abschuss und Einschläge (Partikeleffekte):** Alle Feuer-, Rauch-, Gischt- und Funkeneffekte
  laufen über vier geteilte Partikelsysteme mit Schwerkraft, Luftwiderstand, Farbverlauf über die
  Lebenszeit und wolkigem Rand. Das hält sie auf dem Handy bei wenigen Draw Calls.
  - Mündungsfeuer: greller Kern, gerichteter Feuerstoß mit seitlichen Flammenzungen und eine große
    graue Wolke Pulverdampf, die nach vorn geschleudert wird, bremst und einige Sekunden stehen
    bleibt. Ab 150 mm drückt die Druckwelle zusätzlich das Wasser unter der Mündung weg.
  - Fontänen sind echte Wassersäulen aus Gischt: Die Höhe richtet sich nach dem Kaliber (381 mm ≈
    60 m). Das Wasser steigt auf und fällt zurück. Dazu kommen ein Gischtkranz, ein
    stehenbleibender Sprühnebel und ein Schaumring.
  - Treffer zeigen Blitz, Feuerball, glühende Funken mit Schwerkraft, Trümmer und bei
    Durchschlag/HE eine lange schwarze Rauchsäule.
  - Ein kurzes orangefarbenes Licht an der Abschuss- bzw. Trefferstelle beleuchtet Schiff und
    Wasser. Das Licht wird wiederverwendet, damit nichts neu kompiliert werden muss.
  - Die Kamera wackelt beim Abfeuern schwerer Geschütze und bei nahen Treffern. Das Wackeln wird
    mit dem Abstand schwächer.
  - Die Leuchtspur der Granaten ist länger und glüht von gelb-weiß nach orange aus.
  - Auch Rauch von Bränden und Nebelwänden hat jetzt einen wolkigen Rand.
- **Schießübung (Testfahrt):**
  - Sie läuft in Echtzeit mit derselben Spiellogik wie die Partie: Ballistik, Panzerung,
    Schadensmodell und Torpedos.
  - **Zielschiff:** Klasse, Nation, Entfernung (2/5/10/15 km) und Fahrt (steht/halbe/volle)
    sind wählbar. U-Boote können auch getaucht auf Sehrohrtiefe fahren; dann treffen nur die
    Wasserbomben.
  - Das Ziel erscheint querab an Steuerbord auf Gegenkurs, also mit der Breitseite zum
    Schützen. Es nimmt echten Schaden: Brände und Wassereinbruch wirken je Spielminute, und es
    kann sinken. „⟳ Neues Ziel“ setzt ein frisches Ziel.
  - **Waffen:** Die Munition ist unbegrenzt. Geschütze laden in Echtzeit nach, im Übungstempo
    eine Salve je 20 s ÷ Salven pro Runde (Schlachtschiff 20 s, Zerstörer wenige Sekunden).
    Wasserbomben laden 20 s nach. Torpedos sind sofort wieder bereit und laufen in Echtzeit.
    Flugzeuge gibt es in der Übung nicht.
  - Während eine Salve fliegt, steht die Zeit. Die Treffer werden beim Abfeuern berechnet, das
    Ziel soll im Bild dort sein, wo die Granaten einschlagen.
  - Der Zeitraffer (×4/×10) beschleunigt Fahrt, Torpedos und Nachladen. Er liegt mit „Kamera
    folgt“ im Menü ☰, damit die obere Leiste auch auf kleinen Handys passt.
  - Die Übung wird nicht gespeichert.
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
  Ein Torpedo kann nur in eine Richtung geschossen werden, in die ein intakter Rohrsatz schwenkt;
  die Schüsse wechseln reihum zwischen den passenden Rohrsätzen. Nachladezeiten gibt es bewusst
  nicht (Spielbarkeit) – die Munition ist die einzige Grenze. Fächerwinkel und Anzahl aus älteren
  Spielständen werden ignoriert.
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

**Wetter, Sicht und Nebel des Krieges (Meilenstein 6)**
- Sichtweite = Grundwert der Tageszeit (Tag 12 km, Morgengrauen 8 km, Dämmerung 7 km, Nacht 3 km),
  verringert durch Nebel (bis −80 %) und Regen (bis −40 %), mindestens 800 m. Ein Schiff sieht
  höchstens so weit wie seine eigene Sichtweite aus der Schiffskonfiguration. Große Schiffe sind
  weiter zu sehen (Größenfaktor 0,6–1,25 aus Länge und Aufbauten).
- Mündungsfeuer: Wer in einer Runde gefeuert hat, ist für den Rest der Runde auf das 1,4-Fache
  (Tag), 2-Fache (Dämmerung) bzw. 3-Fache (Nacht) der Sichtweite zu sehen.
- Regen (bis +25 %) und Dunkelheit (Dämmerung +10 %, Nacht +25 %) vergrößern die Streuung.
- Die Tageszeit bleibt die ganze Partie gleich (eine Runde ist nur eine Minute). Wind, Regen und
  Nebel ändern sich im Rundenende leicht. Der Seegang bleibt, damit die Wellen nicht springen.
  Das neue Wetter wird während der Übergabe übernommen.
- Gegner außerhalb der Sicht sind weder zu sehen noch anzutippen, man kann aber blind auf ihre
  vermutete Position schießen. Treffer zählen trotzdem. Fremde Explosionen bei ungesehenen
  Schiffen werden nicht gezeigt.
- Rauch: Ein Zerstörer setzt beim Rauchlegen alle 6 s eine Wolke (Radius 110 m) am Heck ab. Eine
  Sichtlinie, die eine Wolke schneidet, ist blockiert. Wolken treiben mit halber
  Windgeschwindigkeit, wachsen bis 220 m und verschwinden nach 3 Rundenenden.
- Ohne Nebel des Krieges ist alles sichtbar, außer getauchten U-Booten.

**Flugzeugträger und Staffeln (Meilenstein 7)**
- Staffeln fliegen wie Torpedos nur im Rundenende (60 s in 1-s-Schritten): Torpedobomber 72 m/s,
  Sturzkampfbomber 80 m/s, Jäger 95 m/s. Zwischen den Rundenenden kreisen sie über ihrer Position.
- Angriff: Torpedobomber werfen in 800 m Entfernung ab, Sturzkampfbomber direkt über dem Ziel.
  Trefferchance je Flugzeug nach Zielgröße und Fahrt (schnelle Schiffe weichen aus):
  Torpedobomber 42 %, Sturzkampfbomber 32 % (Grundwert). Lufttorpedos wirken wie Torpedotreffer
  (Schaden 55). Bomben (Schaden 34) durchschlagen Decks unter 110 mm, sonst zünden sie oft einen
  Brand. Treffer können Türme, Maschine oder Magazine treffen.
- Flak: Jedes Schiff schießt in 1,8 km Umkreis (0,22 % je Flugzeug, Sekunde und Punkt Flakstärke).
  Beim Angriffsanflug feuern alle Schiffe in 1,8 km um das Ziel zusammen (3,5 % je Flugzeug und
  Punkt Flakstärke, höchstens 60 %).
- Jäger: patrouillieren 3 Runden über einem Punkt und greifen gegnerische Staffeln in 2,2 km
  Umkreis einmal pro Runde an (je Jäger 40 % Abschuss gegen Bomber, Bordschützen 6 %;
  Jäger gegen Jäger je 28 %).
- Treibstoff: Nach 4 Runden in der Luft kehrt eine Staffel um, nach 8 muss sie notwassern. Ist der
  Träger gesunken, gehen heimkehrende Staffeln verloren. Starten geht nicht bei zwei oder mehr
  Bränden an Bord. Gelandete Staffeln sind sofort wieder einsatzbereit, Verluste werden nicht ersetzt.
- Flugzeuge klären auf: Was eine Staffel in 4 km Umkreis sieht (begrenzt durch die Sichtweite),
  sieht auch ihr Spieler.
- Spielstände aus Meilenstein 5 werden übernommen (Tag, klares Wetter, Träger mit vollen Staffeln).

**Flottenbau, Zwischensequenz, Rückblick, Ton (Meilenstein 8)**
- Punktebudget gilt für alle Spieler gleich; höchstens 8 Schiffe je Flotte (Übersicht und
  Leistung auf dem Handy). Die Startformation folgt der Reihenfolge im Flottenbau.
- Zwischensequenz Rundenende: Torpedos derselben Salve werden zusammen gezeigt, Salven
  nacheinander (Treffer zuerst, höchstens 4 Abschnitte). **Mit Nebel des Krieges** zeigt sie nur
  Torpedoläufe mit Treffer und Luftangriffe, also was ohnehin jeder bemerkt, und dazu die eigenen
  Torpedoläufe des Spielers am Gerät (auch Fehlläufe) – fremde Fehlschüsse und Positionen sieht er
  nicht. Getroffene Schiffe sind dabei kurz für
  alle sichtbar. Ohne Nebel des Krieges zeigt sie alle Läufe und Flüge.
- Schlachtverlauf: Für den Rückblick speichert das Spiel je Runde die Fahrwege (alle 5 s eine
  Position), Salven mit Einschlägen, Torpedostarts, Wasserbomben und die Ereignisse des
  Rundenendes (gerundet, rund 1,5 kB je Runde). Er steckt im Spielstand (Version 7); ältere
  Spielstände bekommen einen leeren Verlauf.
- Trefferprotokoll: Jedes Schiff speichert seine Treffer (höchstens 400, Koordinaten auf 0,1 m
  gerundet) im Spielstand (Version 8). Bei älteren Spielständen werden die vorhandenen
  Trefferlöcher als Treffer „Runde 0“ übernommen.
- Rückblick, Türme: Der Verlauf speichert nur das Kaliber einer Salve. Daraus wird die
  Waffengruppe bestimmt (Haupt- oder Mittelartillerie). Es feuern die Türme, deren
  Seitenrichtbereich das Ziel erfasst; kann keiner, feuern alle der Gruppe. Schwenken beginnt 2 s
  vor dem Schuss (1,1 rad/s seitlich, 0,6 rad/s Höhe). Die Rohrerhöhung ist eine sichtbar
  überhöhte Näherung aus Schussweite und Mündungsgeschwindigkeit, gedeckelt auf die maximale
  Erhöhung. Bei mehreren Türmen gibt es weniger Pulverdampf je Turm, damit er das Schiff nicht
  verdeckt.
- Das Video enthält nur die 3D-Szene (ohne Bedienleisten). Format WebM (VP9/VP8), 30 Bilder/s;
  Chrome auf Android kann es teilen oder speichern.
- **Ton:** komplett mit Web Audio erzeugt, ohne Audiodateien im Spiel.
  Er startet erst nach der ersten Berührung (Browser-Vorgabe).
  - **Geschütze, Treffer, Explosionen und Fontänen sind echten Aufnahmen nachgebildet.**
    - Quellen (alle CC0 / gemeinfrei): SSE Library der USC (8-Zoll- und 6-Zoll-Schiffsgeschütz,
      schwere Kanone mit Hall), Red Library der USC (Granateinschläge, große Explosion) und
      OpenGameArt, Thimras „Battle at sea“ (Fehlschuss ins Wasser).
    - Die Aufnahmen selbst werden nicht mitgeliefert. Ein Analyseskript hat daraus Klangprofile
      gemacht (`src/platform/soundProfiles.ts`, zusammen ca. 48 KB): Energie in 28 Frequenzbändern
      über die Zeit plus Lautstärkehülle in 5-ms-Schritten. Ein Bandsperren-Loch der alten
      Bandaufnahmen bei 450 Hz wurde dabei geglättet.
    - `src/platform/resynth.ts` erzeugt daraus beim Start Rauschen mit genau diesem Klangbild
      (Kurzzeit-Spektren mit Zufallsphase, Overlap-Add, danach Hülle aufprägen). Zwei Varianten
      je Klang bei 24 kHz, stückweise im Hintergrund (am Rechner ca. 1,3 s).
    - Kaliber ab 250 mm nutzen die schweren Aufnahmen, kleinere das 6-Zoll-Geschütz. Größeres
      Kaliber spielt tiefer und länger, kleineres höher und kürzer, jeweils ±4 % Zufall. Ein
      zusätzlicher tiefer Sinus-Stoß gibt Druck im Bauch.
    - Treffer nutzen den Granateinschlag; große Explosionen legen die lange Detonation darüber.
    - Bis die Puffer fertig sind, springen die alten synthetischen Schichten ein (Knall,
      Druckwelle, Wummern, Donnergrollen bzw. Wassermasse und Gischt).
  - Weitere Geräusche: Abpraller mit metallischem Klingen und Querschläger-Heulen, pfeifende
    Granate kurz vor dem Einschlag (einmal je Salve), Ächzen und Luftblasen sinkender Schiffe,
    Pressluftstoß beim Torpedoausstoß.
  - Dazu kommen Flugzeugmotoren, Meeres- und Regenrauschen nach Seegang und Wetter und ein Klick
    bei Tasten.
  - Entfernung zur Kamera: Ferne Geräusche sind leiser, dumpfer (Luftdämpfung) und halliger.
    Sie kommen leicht verzögert an (Schalllaufzeit, gedeckelt).
  - Ein künstlicher Hall gibt dem Meer Weite: Faltung mit einer erzeugten Impulsantwort von
    2,8 s.
- **Musik** (`src/platform/music.ts`): ebenfalls live erzeugt. **Sieben eigene Stücke**, jedes
  mit eigener Tonart, eigenem Tempo, Thema, Ostinato-Rhythmus und Schlagwerk:
  - *Flottenmarsch* (d-Moll, 100 BPM, Horn, 3-3-2-Ostinato): Menü, Spannung, Gefecht.
  - *Nebel* (a-Moll, 72 BPM, Flöte über Harfe, Herzschlag-Trommel): Menü, ruhig, Spannung.
  - *Angriff* (e-Moll, 116 BPM, galoppierendes Ostinato, heroisches Blech): nur Gefecht.
  - *Wache* (c-Moll, 88 BPM, pochender Achtelpuls, Solostreicher): Spannung, Gefecht.
  - *Heimkehr* (F-Dur, 92 BPM, Horn mit Harfe): Menü, ruhig.
  - *Tiefe* (fis-Moll, 80 BPM, Sonar-Pings mit Echo, dunkler neapolitanischer Akkord):
    Spannung, Gefecht.
  - *Abendwind* (Es-Dur, 84 BPM, Flöte und Harfe): Menü, ruhig.
  - Nach jedem Durchlauf folgt ein anderes passendes Stück; die letzten drei werden gemieden.
    Passt das laufende Stück nicht mehr zur Stimmung (auch wenn Kampfhitze sie zum Gefecht
    macht), wird an der nächsten Zwei-Takt-Grenze gewechselt, ab mittlerer Intensität mit
    Beckenschlag und Pauke.
  - **Gegen Eintönigkeit bei langen Partien:** Der erste Durchlauf eines Stücks klingt im
    Original (Form A-A-B-A). Jeder weitere würfelt eine eigene Spielweise aus:
    - andere Tonart (±2, ±3 oder ±5 Halbtöne) und Tempo ±6 %
    - Thema in anderer Stimme (Horn, Flöte, Solostreicher oder Chor)
    - anderes Ostinato-Muster (6 Varianten) und anderes Schlagwerk
    - andere Form (A-A-B-A, A-B-A-B, A-B-B-A, A-A-B-B-A oder B-A-A)
    - mit 20 % Wahrscheinlichkeit je Abschnitt ein ausgedünnter, leiserer Teil ohne Thema,
      Blech und Chor
  - In ruhiger Lage folgt nach einem Stück mit 35 % Wahrscheinlichkeit ein **Zwischenspiel**
    (8 Takte, 60 BPM): nur Streicherfläche und vereinzelte Harfentöne, in zufälliger Tonart.
  - Variation innerhalb eines Durchlaufs: im zweiten Abschnitt spielen Solostreicher das Thema,
    im letzten Abschnitt mit Oktavverdopplung im Blech.
  - Instrumente: Streicher, Horn/Blech, Flöte, Harfe, Chor, Bass-Ostinato, Pauken, große
    Trommel, Marschtrommel, Becken und Sonar.
  - **Dynamisch:** Die Ebenen setzen nach Intensität ein. Die Grundstimmung kommt vom
    Bildschirm: Menü mit Thema, Übergabe ruhig, Planen/Feuern spannungsvoll, Rundenende-Sequenz
    episch.
  - Geschützdonner und Explosionen heizen die Musik auf. Nach etwa 14 s ohne Gefecht beruhigt
    sie sich langsam wieder.
  - Unter lauten Effekten wird die Musik kurz abgesenkt (Ducking).
  - Eigene Motive: Untergang eines Schiffs (fallendes Blech in Moll, Paukenwirbel) und
    Siegfanfare in D-Dur auf dem Ergebnisbildschirm.
- Einstellungen: getrennte Lautstärke für **Effekte** und **Musik**; Musik auf „Aus“ schaltet sie
  ab.
- Einstellungen: Lautstärke in 10-%-Schritten mit − / + (keine Schieberegler, siehe oben),
  Einsteigerhinweise zurücksetzen. Hinweise erscheinen je Thema einmal (Planung, Feuer, Torpedos,
  Flugzeuge, Zwischensequenz).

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
- **Realistischer Schiffsstil:** physikalisch basiertes Material mit Glanz; der Himmel spiegelt
  sich im Stahl (vorgefilterte Umgebung, nur bei Wetter-/Tageszeitwechsel neu berechnet). Alle
  Oberflächen entstehen im Shader, ohne Texturdateien: Holzdeck mit Planken, Fugen, versetzten
  Stößen und Maserung; Bordwand mit Plattennähten, Rostfahnen und dunklerer Zone über der
  Wasserlinie; Tarnanstrich je Nation – Kriegsmarine Splittertarnung, US Navy Measure 22 (Navy
  Blue unten, Haze Gray oben), Royal Navy Admiralty-Fleckenmuster, IJN einheitliches Grau; Decks
  der US Navy blaugrau gebeizt. Feine Muster blenden mit der Entfernung aus (kein Flimmern).
  Rundungen (Rumpf, Zylinder, Rohre) sind weich schattiert, Kanten über 40° bleiben scharf.
  Aufbauten haben Relings. Die Spielerfarbe bleibt am Schornsteinband und am Markierungsring.
- Detailstufe der Schiffe (rund 1.300 Dreiecke beim U-Boot bis 8.000 beim Schweren Kreuzer):
  Rumpf mit Sprung, ausfallendem Steven, Back, Wasserpass, Bullaugen, Reling, Ankerklüsen und
  -ketten, Panzergürtel (Kreuzer, Schlachtschiff); Deck mit Plankennähten, Pollern, Pilzlüftern
  und Luken (nur auf freien Flächen); Rettungsflöße an den Deckshäusern;
  Aufbauten mit Fensterbändern, Brückennocken und Feuerleitständen; schräg gestellte ovale
  Schornsteine mit Kappe und Spielerfarbband; Dreibeinmasten mit Rah, Krähennest und Radar;
  Flak, Beiboote, Kräne, Bordflugzeuge mit Katapult, Scheinwerfer; Türme mit Barbette,
  geneigter Front, Entfernungsmesser-Ohren (ab 200 mm) und Rohren mit Mündung. Träger mit
  Hangaröffnungen, Decksmarkierungen, Aufzügen, Insel und abgestellten Flugzeugen. Die unteren
  Teile senkrechter Flächen werden leicht abgedunkelt (einfache Umgebungsverdeckung in den
  Vertexfarben), das gibt Tiefe ohne Schatten.
- **Nichts schwebt:** Beim Bau des Modells tastet ein Strahl unter jedem Turm, jeder Flak und
  jedem Scheinwerfer nach unten bis zum Deck oder Aufbau. Türme bekommen eine Barbette bis dorthin
  (hohe mit Panzerring), kleine Lücken werden mit einem Sockel geschlossen, Flak über großer Höhe
  steht auf einer Wanne mit Konsole und Stütze, beim Träger als Seitenbalkon.
- Fernglas: eigene Kamerastellung in Augenhöhe der Brücke (Zerstörer 13 m bis Schlachtschiff
  30 m), Sichtfeld 50°/Zoom. Das eigene Schiff wird dabei ausgeblendet, damit die Aufbauten nicht
  im Bild stehen. Die Strichplatte ist in Strich (1/1000 rad) geteilt; damit lassen sich Ziele
  auch ohne Zielhilfe vermessen. Der Entfernungsmesser zeigt das sichtbare Schiff im Fadenkreuz
  auf 50 m gerundet – das entspricht den optischen Entfernungsmessern der Zeit und verrät nichts,
  was man nicht ohnehin sieht. Mit eingeschalteter Granatenkamera schließt sich das Fernglas beim
  Feuern; ohne sie beobachtet man die Einschläge im Glas. Beim Schließen übernimmt die
  Orbitkamera Blickrichtung und Standort des Glases. Sie dreht den kürzesten Weg und blendet das
  Sichtfeld weich auf 50° zurück. Vorher sprang sie je nach Blickrichtung zur alten Stellung
  zurück und drehte teils fast einmal im Kreis. Im Fernglas wählt Antippen kein Ziel, sondern
  richtet die Linie auf die angetippte Stelle; nur ein anderes eigenes Schiff wird ausgewählt. Wischen, zwei Finger und Tippen
  auf den schwarzen Rand verstellen sie nicht.
- Qualitätsstufen ändern Pixeldichte (1 / 1,5 / 2), Antialiasing, Feinheit des Meeresgitters und
  die Kräuselwellen.
- Keine Schatten (zu teuer auf Mittelklasse-Handys).
- Optimierungen (gemessen in einer automatisch gespielten Partie, Pixel-7-Emulation):
  - Einschlagsmarkierungen sind ein `InstancedMesh` je Art (Treffer, Fehlschuss, älter): höchstens
    drei Draw Calls, egal wie viele Einschläge sich ansammeln.
  - Trefferlöcher und Brandflecken werden je Bauteil (Rumpf, Turm) zu einer Geometrie
    zusammengefasst. Zusammen mit den Markierungen sinken die Draw Calls im späten Gefecht von
    rund 210 auf rund 150.
  - Shader-Vorwärmen beim Start einer Partie: Alle Materialvarianten der Effekte werden einmal
    kompiliert und gezeichnet. Die erste Salve ruckelt dadurch nicht mehr (Spitze 27 ms → 6 ms).
  - `cloneState` teilt abgeschlossene Runden des Schlachtverlaufs und die (unveränderlichen)
    Treffereinträge, statt sie tief zu kopieren. Jede Zieländerung – auch jedes Wischen im
    Fernglas-Zielen – erzeugt einen neuen Spielstand; im späten 4-Spieler-Gefecht sinkt das von 4,2 ms
    auf 0,3 ms.
  - Torpedos: Alle Torpedokörper sind ein `InstancedMesh`, alle Kielwasserspuren und alle
    Vorschaulinien je ein gemeinsames Band (`RibbonBatch`, Farbe je Vertex). Bänder
    überschreiben ihre Puffer, statt jedes Bild neue anzulegen. Das war ein Leck: Bei 16
    Torpedos entstanden 6900 GL-Puffer in 6 s, keiner wurde freigegeben. Gemessen bei
    40 Torpedos: CPU je Bild 6,5 ms → 2,0 ms, Draw Calls konstant rund 54. Die Spuren laufen
    jetzt zum Ende hin aus.
  - Partikel (Pulverdampf, Feuer, Gischt) sind auf dem Handy durch die Füllrate begrenzt, nicht
    durch die CPU. Eine Salve eines Schlachtschiffs legte Dutzende Rauchwolken von über 100 m
    übereinander. Aus der Nähe deckte jede den ganzen Bildschirm, und die Bildrate fiel für
    Sekunden auf ein Drittel. Jetzt:
    - Tote Teilchen werden gar nicht mehr gerastert. Vorher liefen sie mit Alpha 0 trotzdem
      durch den Fragment-Shader.
    - Ein Teilchen ist auf dem Bildschirm höchstens 80 % der Bildhöhe groß. Ab 36 % blendet es
      aus.
    - Das Wolkenrauschen hat nur noch eine Oktave.
    - Bei mehreren Türmen erzeugt jeder Turm weniger Dampf (Faktor 1,4/√Türme).
    Gemessen in einer festen Szene, 150 m vom Schlachtschiff, zwei Salven: vorher 14 → 4 fps,
    jetzt 14 → 9–15 fps. Aus normalem Abstand sieht der Dampf gleich aus.
  - Die Spiellogik braucht pro Bild 0,2–0,5 ms; Partie → Menü → Testfahrt hinterlässt keine
    Geometrien oder Objekte (kein Speicherleck).
- Kleine Handys im Querformat (Höhe ≤ 380 px, z. B. 740 × 360): kompaktere Bedienleisten. In der
  Feuerphase sitzt „Zug beenden ✓“ oben rechts, damit das Waffenpanel nie den FEUER-Knopf verdeckt.
- Treffertexte über den Schiffen überlappen sich nicht mehr. Jedes Bild wird geprüft: Stößt ein
  Text an einen älteren, rutscht er darüber (weich animiert). Ältere Texte behalten ihren Platz,
  die Liste wächst also nach oben. Gleichzeitig stehen höchstens 7 Texte, die ältesten blenden
  dann schneller aus.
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
  sofort, und der Ton wird angehalten.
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
6. ✅ Wetter, Wind, Sichtweite, Nebel des Krieges, Rauch
7. ✅ Flugzeugträger und Staffeln, Flak
8. ✅ Flottenbau, Menüs, Einstellungen, Anleitung, Ton, Zwischensequenz Rundenende, Video-Rückblick
