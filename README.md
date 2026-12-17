# Meta-Visualisierung
Visualisierung und Regelungssimulation für Heizungssysteme („Meta Visualisierung“) – C.M.I.-Webseiten (Technische Alternative) im MTF-Design.

## Hallen
| Halle | Wärmepumpen | Vorschau | Download |
|---|---|---|---|
| Meta Art 1 | 2 | ![Meta Art 1](hallen/meta-art-1/vorschau.png) | `MTF_Meta_Art_1_CMI.zip` |
| Meta Art 2 | 2 | ![Meta Art 2](hallen/meta-art-2/vorschau.png) | `MTF_Meta_Art_2_CMI.zip` |
| Meta Hall | 3 | ![Meta Hall](hallen/meta-hall/vorschau.png) | `MTF_Meta_Hall_CMI.zip` |
| Meta Cube | 3 | ![Meta Cube](hallen/meta-cube/vorschau.png) | `MTF_Meta_Cube_CMI.zip` |
| Meta Wagenwerk | 2 | ![Meta Wagenwerk](hallen/meta-wagenwerk/vorschau.png) | `MTF_Meta_Wagenwerk_CMI.zip` |

**Schnellstart:** Die ZIP-Datei der Halle herunterladen, entpacken und die vier Dateien (`1.html`, `1.cgi`, `1.png`, `config.tas`) auf dem C.M.I. dieser Halle an derselben Stelle wie die alten ersetzen. Danach die Seite mit Strg+F5 neu laden.

## Ordner
| Ordner | Inhalt |
|---|---|
| `hallen/<halle>/` | Dateien für das C.M.I. der Halle, `vorschau.png`, `beispielwerte.json` (nur für die Vorschau) |
| `hallen/<halle>/original/` | Ursprüngliche Dateien der Halle (zum Vergleich / Zurücksetzen) |
| `tools/` | Hintergrund-Vorlage, MTF-Logo, Render-Skript |
| `docs/` | Bilder für diese Beschreibung |

## Funktion
Alle Werte (`c o c …`-Zeilen), die einstellbaren Felder (`class="changex2"` + `adresse`) und `config.tas` sind gegenüber den Originaldateien unverändert.
Die einstellbaren Felder haben einen farbigen Rahmen und ein ✎-Symbol – ein Klick öffnet wie bisher die Eingabe.

### Sommer / Winter
Der Eingangsparameter wird als Betriebsart angezeigt: **EIN → ❄ Winter** (blauer Rahmen), **AUS → ☀ Sommer** (gelber Rahmen).
Das erledigt ein kleines Skript in `1.html` (Abschnitt `MTF-BETRIEBSART`); es ändert nur die Anzeige, nicht den Wert im Regler.
Welches Feld umgewandelt wird, steht oben im Skript (`MTF_SW_ID`).

![Sommer/Winter](docs/sommer_winter.png)

### Saison: nur Heizen oder nur Kühlen
Je nach Betriebsart blendet das Skript eine Karte aus: **Winter → nur „Heizen EIN“**, **Sommer → nur „Kühlen EIN“**.
Die verbleibende Karte rückt nach oben und wird größer. Die ausgeblendeten Werte gelten im Regler weiter, sie sind nur nicht sichtbar.
Läuft das Skript nicht (keine Versionskennung unten rechts), bleiben beide Karten sichtbar.

![Winter / Sommer](docs/saison.png)

### Störung (alle Hallen)
**EIN** wird rot, **AUS** grün markiert (`MTF_ALARM_ID`). In der Meta Hall gibt es eine Störungsanzeige je Wärmepumpe (`MTF_ALARM_ID` als Liste). In der Meta Hall liefern die Störungen Zahlen: 1 wird als **EIN** (rot), 0 als **AUS** (grün) angezeigt – nur die Anzeige, der Wert im Regler bleibt unverändert (Skript v9).

### Versionskennung
Unten rechts steht klein z. B. „MTF v8“. Die Kennung erscheint nur, wenn das Skript auf dem C.M.I. läuft – praktisch zur Fehlersuche.

## Neue Halle hinzufügen
1. Ordner `hallen/<name>/` anlegen, Originaldateien nach `hallen/<name>/original/` kopieren.
2. `1.html` und `1.cgi` einer Halle mit gleich vielen Wärmepumpen als Vorlage nehmen und die `c o c`-Zeilen, `adresse`-Werte und `config.tas` aus dem Original übernehmen.
3. `node tools/render.js` ausführen – erzeugt `1.png`, `vorschau.png` und die ZIP-Datei.

## MTF-Logo tauschen
Das Logo liegt in `tools/mtf_logo.png`. Datei ersetzen und `node tools/render.js` ausführen – Hintergründe, Vorschauen und ZIP-Dateien aller Hallen werden neu erzeugt.

## Beschriftungen ändern
Die Beschriftungen stehen als Text in `hallen/<halle>/1.cgi` (z. B. `Wärmepumpe 1`, `Vorlauftemperatur`) und können direkt angepasst werden.

## Übersicht aller Hallen auf einer Seite
`uebersicht/MTF_Uebersicht.html` zeigt die C.M.I.-Seiten aller Hallen als Kacheln nebeneinander (je ein eingebetteter Rahmen). Werte lassen sich direkt in der Kachel anklicken und ändern, „Groß“ öffnet eine Halle in voller Größe. Die Adressen der C.M.I. stehen oben im Skript (`HALLEN`). Die Datei wird einfach im Browser geöffnet, sie kommt nicht auf den C.M.I.

![Übersicht](docs/uebersicht.png)

## Eingabefenster „Wert ändern“ (ab Skript v10)
Das Eingabefenster des C.M.I. erscheint im MTF-Design. Auswahlwerte (z. B. EIN/AUS) kommen als eigenes Dropdown, beim Feld Sommer/Winter beschriftet mit „Winter“/„Sommer“. Gesendet wird unverändert der Originalwert des C.M.I.; nur die Anzeige ist angepasst.

![Eingabefenster](docs/dialog.png)

## Übersicht ohne Anmeldung (Testbetrieb, Ordner `server/`)
Kleiner Node.js-Server für den Laptop: meldet sich stellvertretend bei allen C.M.I. an und liefert die Übersicht unter `http://localhost:8080`. Anleitung: [server/LIESMICH.md](server/LIESMICH.md).
