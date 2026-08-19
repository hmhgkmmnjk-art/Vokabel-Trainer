# 🇭🇷 Kroatisch Vokabeltrainer

Eine kleine Web-App (PWA) zum Lernen kroatischer Vokabeln – abgefragt wird in
**beide Richtungen** (Deutsch → Kroatisch und Kroatisch → Deutsch). Du kannst
deine eigenen Vokabeln aus einer **Excel- oder CSV-Datei** importieren.

Die App läuft komplett im Browser, funktioniert **offline** und lässt sich auf
iPhone/iPad wie eine echte App zum Home-Bildschirm hinzufügen. Es werden keine
Daten an einen Server gesendet – alles bleibt lokal auf deinem Gerät.

---

## 📲 Auf iPhone / iPad installieren

1. Die App muss einmal online liegen. Am einfachsten über **GitHub Pages**:
   - Auf GitHub: **Settings → Pages**
   - Unter *Build and deployment* → *Source*: **Deploy from a branch**
   - Branch: `main` (oder den Branch, auf dem diese Dateien liegen), Ordner: `/ (root)`
   - Speichern. Nach ein paar Minuten bekommst du eine Adresse wie
     `https://<dein-name>.github.io/vokabel-trainer/`
2. Diese Adresse auf dem iPhone/iPad in **Safari** öffnen.
3. Auf das **Teilen-Symbol** tippen (Quadrat mit Pfeil nach oben).
4. **„Zum Home-Bildschirm"** wählen.
5. Fertig – die App liegt jetzt als Icon auf dem Home-Bildschirm und startet im
   Vollbild, auch ohne Internet.

> Tipp: Zum kurzen Ausprobieren am Computer reicht es, `index.html` über einen
> lokalen Webserver zu öffnen (siehe unten).

---

## 📥 Vokabeln importieren

Im Reiter **Import** hast du mehrere Möglichkeiten:

### Aus Excel oder CSV
Lege eine Datei mit **drei Spalten** an:

| Deutsch | Kroatisch | Kategorie (optional) |
|---------|-----------|----------------------|
| das Haus | kuća | Wohnen |
| der Hund | pas | Tiere |
| danke | hvala | Höflichkeit |

- Eine **Kopfzeile** (wie oben) wird automatisch erkannt und übersprungen.
- Die Datei per Drag & Drop ablegen oder auswählen → du siehst eine Vorschau →
  **Importieren**.
- „Ergänzen" fügt zu den vorhandenen hinzu (Duplikate werden übersprungen),
  „Alles ersetzen" leert vorher die Liste.

Über **„Excel-Vorlage laden"** bekommst du eine fertige Beispiel-Datei zum
Ausfüllen. Die Datei [`beispiel-vokabeln.csv`](beispiel-vokabeln.csv) im Repo
zeigt das Format ebenfalls.

### Aus Text einfügen
Einfach eine Vokabel pro Zeile, getrennt durch **Semikolon, Komma oder Tab**:

```
das Haus; kuća; Wohnen
der Hund; pas; Tiere
```

### Direkt in der App
Im Reiter **Vokabeln** über **„+ Neu"** einzelne Vokabeln eintippen und bearbeiten.

---

## 🎯 Abfragen

Im Reiter **Lernen** wählst du:

- **Richtung:** Gemischt · DE → HR · HR → DE
- **Modus:**
  - **Eintippen** – du tippst die Übersetzung, die App prüft automatisch
    (Groß/Klein, Artikel und fehlende Sonderzeichen werden großzügig behandelt;
    mehrere richtige Lösungen mit `/` trennen, z. B. `kuća / dom`).
  - **Aufdecken** – du überlegst, deckst die Lösung auf und bewertest selbst.
  - **Gemischt** – wechselt zufällig zwischen beidem.
- **Kategorie:** nur eine bestimmte Kategorie üben.
- **Karteikasten:** schwierige und neue Vokabeln werden häufiger abgefragt
  (Leitner-System mit 5 Stufen). Richtig beantwortete Vokabeln steigen eine
  Stufe auf, falsche fallen zurück auf Stufe 1.
- **Nur falsche wiederholen:** Mit dem Häkchen *„Nur zuletzt falsch beantwortete
  Vokabeln üben"* wird gezielt geübt, was zuletzt nicht saß. Zusätzlich gibt es
  nach jedem Durchgang einen Button **„Falsche wiederholen"**, der direkt die
  gerade verpassten Vokabeln erneut abfragt.

Für die kroatischen Sonderzeichen **č ć ž š đ** gibt es beim Eintippen
Schnell-Tasten unter dem Eingabefeld.

Im Reiter **Statistik** siehst du deinen Fortschritt und kannst ihn bei Bedarf
zurücksetzen.

---

## 💾 Daten sichern

Deine Vokabeln liegen im Browser-Speicher des Geräts. Über
**Import → Export** kannst du sie jederzeit als **CSV** oder **Excel** sichern
und auf einem anderen Gerät wieder importieren.

---

## 🛠 Lokal ausprobieren (optional)

Ein Service Worker braucht `http(s)://` (nicht `file://`). Am einfachsten:

```bash
# im Projektordner
python3 -m http.server 8000
# dann im Browser: http://localhost:8000
```

---

## 📁 Aufbau

```
index.html                 Oberfläche
css/style.css              Design (hell/dunkel automatisch)
js/app.js                  gesamte Logik (Abfrage, Import, Statistik)
vendor/xlsx.full.min.js    SheetJS – liest/schreibt Excel-Dateien
manifest.webmanifest       PWA-Manifest (App-Name, Icons)
sw.js                      Service Worker (Offline)
icons/                     App-Icons
beispiel-vokabeln.csv      Beispiel-Import-Datei
```

Kein Build, kein Framework – reines HTML/CSS/JavaScript.
