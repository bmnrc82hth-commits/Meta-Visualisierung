# MTF Übersicht-Server (Test auf dem Laptop)

Zeigt alle Hallen auf **einer** Seite. Der Server meldet sich selbst bei den C.M.I. an –
im Browser muss sich niemand anmelden.

## Einmalig einrichten
1. **Node.js** installieren (LTS-Version von nodejs.org).
2. In diesem Ordner `config.beispiel.json` kopieren und die Kopie `config.json` nennen
   (macht `start.bat` beim ersten Start automatisch).
3. In `config.json` bei jeder Halle `benutzer` und `passwort` des C.M.I. eintragen.

## Starten
- Windows: Doppelklick auf `start.bat`. Der Browser öffnet `http://localhost:8080`.
- Fenster offen lassen, solange die Übersicht benutzt wird. Schließen = Server aus.

Einzelne Hallen sind auch direkt erreichbar: `http://localhost:8081` (Meta Art 1) bis `http://localhost:8085` (Meta Wagenwerk).

## Falls trotzdem „Bitte loggen Sie sich zuerst ein“ erscheint
Dann nutzt der C.M.I. keine einfache Benutzer/Passwort-Abfrage, sondern eine Anmeldeseite.
Einmal pro Halle `http://localhost:8081` … `8085` öffnen und dort anmelden. Der Server merkt
sich die Anmeldung (Datei `anmeldungen.json`) – danach braucht es niemand mehr.

## Sicherheit
- Standardmäßig nur auf **diesem** Laptop erreichbar (`"nurDieserRechner": true`).
  Wer die Übersicht öffnen kann, kann Werte ändern.
- `config.json` und `anmeldungen.json` enthalten Zugangsdaten: nicht weitergeben,
  nicht hochladen (sind in `.gitignore` ausgeschlossen).

## Anmeldung über das TA-Webportal (automatisch)

Beim Start meldet sich der Server selbst im TA-Webportal an (Adresse `portal` in config.json,
Benutzer/Passwort von den Hallen) und öffnet danach jede Halle einmal. Im Fenster steht dazu:

    [Anmeldung] Formular POST ...  Felder: ...      (nur Feldnamen, nie das Passwort)
    [Anmeldung] Antwort 200 ... -> angemeldet
    [Anmeldung] Meta Hall: 200 ...

Läuft eine Sitzung ab (401), meldet er sich automatisch neu an. Alle 4 Minuten wird die Sitzung wachgehalten.
Falls die automatische Anmeldung nicht klappt: oben in der Übersicht „Anmelden (Webportal)“ klicken,
dort anmelden und jede Halle einmal öffnen – der Server übernimmt dann diese Anmeldung.
