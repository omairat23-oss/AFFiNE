# SUB ZERO Firmengedächtnis

Internes Nachschlagewerk mit Chatbot für die SUB ZERO Kälte Klima GmbH.
Mitarbeiter stellen Fragen („Was mache ich mit Parkbelegen?“, „Durchwahl von Björn Oberzier?“, „Wer ist für Mahnungen zuständig?“),
der Chatbot antwortet **nur aus freigegebenen Inhalten** und nennt immer seine Quellen. Weiß er etwas nicht, geht die Frage
automatisch an die Geschäftsführung. Deren Antwort wird mit einem Klick Teil des Gedächtnisses.

Läuft als Webseite (Demo), ist auf dem Handy als App installierbar („Zum Startbildschirm hinzufügen“) und kann später zu einer
eigenen App ausgebaut werden. Die Schnittstelle (`/api/...`) bleibt dabei dieselbe.

---

**Wichtige Dateien:** [STATUS.md](STATUS.md) (was fertig ist, was noch gebraucht wird) · [INBETRIEBNAHME.md](INBETRIEBNAHME.md)
(Checkliste für den echten Betrieb) · [TAIFUN.md](TAIFUN.md) (Termine, Urlaub, Vertretungen, Kunden, Angebote aus Taifun).

**Schnell ausprobieren unter Windows:** Node.js 22 installieren, Ordner entpacken, `Start-Firmengedaechtnis.bat` doppelklicken.

## 1. Starten

Voraussetzung: [Node.js](https://nodejs.org) ab Version 22.13.

```bash
cd subzero-firmengedaechtnis
npm install
cp .env.example .env      # optional anpassen
npm start                 # → http://localhost:3000
```

Beim ersten Start wird die Datenbank angelegt und mit dem bisher gesammelten Firmenwissen befüllt.
Die Zugangsdaten stehen in **`data/ERSTZUGANG.txt`** (danach löschen):

| Login | Rolle | Passwort |
|---|---|---|
| `bilal.omairat` | Admin (Geschäftsführung) | aus `ADMIN_PASSWORT` oder zufällig, muss beim ersten Login geändert werden |
| `muhammed.erikli` | Mitarbeiter, Bereich Büro | `demo2026` (nur Demo) |
| `bjoern.oberzier` | Redakteur, Projekt + Technik | `demo2026` (nur Demo) |
| `ensar.karail` | Mitarbeiter, Technik | `demo2026` (nur Demo) |

Für den echten Betrieb `DEMO_MODUS=0` setzen (bzw. die Demo-Zugänge unter *Verwaltung → Mitarbeiter* sperren) und für jeden
Mitarbeiter einen eigenen Zugang anlegen. Das Startpasswort wird einmal angezeigt und muss beim ersten Login geändert werden.

### KI einschalten (optional)

Ohne KI läuft das Gedächtnis im **Suchmodus**: Es zeigt die passendste freigegebene Textstelle an. Das ist schon brauchbar.
Mit KI formuliert Claude eine kurze, direkte Antwort, aber ebenfalls nur aus den gefundenen freigegebenen Quellen.

1. In der [Claude Console](https://console.anthropic.com) einen API-Schlüssel erstellen.
2. In `.env` eintragen: `ANTHROPIC_API_KEY=...`
3. Neu starten. In *Verwaltung → Übersicht* steht dann „KI: Aktiv“.

Standard ist `claude-opus-5-5` mit geringem Denkaufwand (`KI_AUFWAND=low`). Das ist schnell und günstig für Nachschlage-Fragen.
Fällt die KI aus oder lehnt sie eine Anfrage ab, schaltet die App automatisch in den Suchmodus.

---

## 2. Wie Fehlinformationen verhindert werden

| Regel | Umsetzung |
|---|---|
| Nur geprüftes Wissen | Jeder Eintrag/jedes Dokument hat einen Status: **Entwurf → Freigegeben → Archiviert**. Der Chatbot nutzt ausschließlich *Freigegeben*. |
| Nur die GF gibt frei | Rolle **Admin** darf freigeben. **Redakteure** dürfen nur Entwürfe einreichen, und jede Änderung eines Redakteurs macht einen Eintrag wieder zum Entwurf. **Mitarbeiter** können nur fragen, lesen und Fehler melden. |
| Keine halbfertigen Vorlagen | Einträge mit `[BITTE ERGÄNZEN]` lassen sich nicht freigeben. |
| Chat lernt nicht von selbst | Nichts aus Chatnachrichten landet automatisch im Gedächtnis. „Fehler melden“ erzeugt nur einen offenen Punkt für die GF. |
| KI erfindet nichts | Die KI bekommt nur die gefundenen Quellen und muss mit [1], [2] … belegen. Steht es nicht drin, sagt sie das, und die Frage geht an die GF. Widersprüche zwischen Quellen werden gemeldet. |
| Nachvollziehbarkeit | Jede Änderung wird versioniert (alte Fassungen einsehbar), Freigaben mit Name und Datum, Protokoll aller Aktionen. |
| Wiedervorlage | Pro Eintrag ein „erneut prüfen am“-Datum. Fällige Einträge erscheinen in der Übersicht. |

## 3. Rollen und Bereiche (Freigaben)

Jeder Eintrag und jedes Dokument gehört zu einem **Bereich**. Mitarbeiter sehen (und der Chatbot beantwortet für sie) nur
**Allgemein** plus die Bereiche, die Sie ihnen freigeben:

| Bereich | Gedacht für |
|---|---|
| Allgemein | alle Mitarbeiter (Telefonbuch, Abläufe, Firmendaten) |
| Büro & Verwaltung | Rechnungen, Mahnwesen, Personal-Abläufe |
| Technik & Service | Datenblätter, Montage, Wartung |
| Projekte & Vertrieb | Projektleitung, Angebote |
| Geschäftsführung | nur Admin |

Weitere Bereiche lassen sich über die Schnittstelle `POST /api/admin/bereiche` ergänzen.
Das Telefonbuch (Name, Position, Durchwahl, dienstliche E-Mail, Zuständigkeiten) sehen alle angemeldeten Mitarbeiter.
**Gehälter, Krankmeldungen, Bewertungen, Bewerberdaten oder private Daten gehören nicht in das Gedächtnis.**

## 4. Tägliche Pflege (5 Minuten)

1. **Verwaltung → Offene Punkte**: unbeantwortete Fragen beantworten. Mit Haken „Ins Firmengedächtnis übernehmen“ steht die
   Antwort sofort allen Berechtigten zur Verfügung, und der Fragende sieht sie unter „Meine Fragen“.
2. **Verwaltung → Freigaben**: Entwürfe und hochgeladene Dokumente prüfen und freigeben.
3. Die Zahl am Menüpunkt *Verwaltung* zeigt, ob etwas wartet.

## 5. Inhalte ins Gedächtnis bringen

* **Einzelne Einträge**: *Wissen → Neuer Eintrag* (Markdown: `## Überschrift`, `- Liste`, `**fett**`, Tabellen).
* **Dokumente** (Datenblätter, Formulare, Vorlagen): *Dokumente → Hochladen*. Text aus PDF/Word/TXT wird automatisch
  durchsuchbar. Gescannte PDFs ohne Text bitte mit aussagekräftiger Beschreibung versehen.
* **Obsidian-Vault**: *Verwaltung → Import & Export* → den Ordner `Obsidian-Gedaechtnis` auswählen. Notizen mit
  `freigabe: freigegeben` im Frontmatter werden direkt übernommen, alle anderen als Entwurf. Erneuter Import aktualisiert die
  Einträge (alte Fassung bleibt als Version). Der Ordner `07-KI-Systeme` und Dateien in Punkt-Ordnern werden mit importiert,
  sollten aber ggf. vorher abgewählt werden.
* **Export**: Alle Einträge als Obsidian-kompatible `.md`-Dateien plus `Telefonbuch.csv` als ZIP, z. B. zur Sicherung oder
  um freigegebene Antworten in den Vault zurückzuspielen.

## 6. Schnittstellen für Taifun und n8n

Die vollständige Beschreibung (Termine, Abwesenheiten, Kunden, Angebote, Angebotsanfragen) steht in [TAIFUN.md](TAIFUN.md).
Hier das Wichtigste zum Mitarbeiterabgleich:

`API_SCHLUESSEL` (mind. 16 Zeichen) in `.env` setzen. Aufrufe brauchen den Header `X-Api-Schluessel`.

**Mitarbeiterabgleich**, z. B. nächtlich per n8n aus Taifun:

```bash
curl -X POST https://<adresse>/api/schnittstelle/mitarbeiter \
  -H "Content-Type: application/json" -H "X-Api-Schluessel: $API_SCHLUESSEL" \
  -d '{"quelle":"Taifun","vollstaendig":true,"mitarbeiter":[
        {"personalnummer":"1001","vorname":"Max","nachname":"Muster","position":"Monteur",
         "abteilung":"Technik","telefon":"02203 368 0 444 20","email":"m.muster@subzero-kaelte.de"}]}'
```

* Neue Personen werden angelegt (ohne Zugang). Die GF bekommt einen Hinweis „bitte Zugang und Bereiche vergeben“.
* Geänderte Daten werden übernommen.
* Mit `"vollstaendig": true` gelten Personen **dieser Quelle**, die in der Liste fehlen, als ausgeschieden: Zugang gesperrt,
  verschwinden aus Telefonbuch und Antworten. Ehemalige werden nie gelöscht, nur ausgeblendet.
* Dasselbe geht manuell per CSV unter *Verwaltung → Import & Export*.

**Notizen einspielen** (z. B. aus dem Obsidian-Vault per n8n): `POST /api/schnittstelle/notizen` mit
`{"notizen":[{"ordner":"04-Ablaeufe-Prozesse","dateiname":"Parkbelege.md","inhalt":"---\nfreigabe: entwurf\n---\n..."}]}`.
Über die Schnittstelle kommen Notizen standardmäßig nur als **Entwurf** an, freigeben kann dann ausschließlich die GF in der
Oberfläche. Wird der Vault streng nach seinen Regeln gepflegt (`freigabe: freigegeben` setzt nur die GF), kann mit
`SCHNITTSTELLE_FREIGABE=1` der Freigabestatus aus dem Frontmatter übernommen werden.

**Offene Fragen abholen** (z. B. für eine tägliche Zusammenfassung per Mail): `GET /api/schnittstelle/offene-fragen`.

**Benachrichtigung**: Ist `N8N_WEBHOOK_URL` gesetzt, meldet die App neue offene Fragen, Korrekturen und Entwürfe an diesen
n8n-Webhook (JSON mit `ereignis`, `zeit`, `app` = Adresse aus `APP_URL` und den Details).

## 7. Betrieb

* **Daten**: alles in `data/` (SQLite-Datenbank `gedaechtnis.db` + Ordner `dokumente/`). Die App legt täglich eine Kopie der
  Datenbank in `data/sicherungen/` ab (14 Tage, `npm run sicherung` für sofort). Den Ordner `data/` zusätzlich außer Haus sichern.
* **Docker**: `docker compose up -d` startet App + Caddy mit automatischem HTTPS (Domain in `.env` als `DOMAIN`).
* **Hosting**: Jeder kleine Server oder NAS mit Node.js reicht, z. B. ein VPS oder ein Rechner im Büro. Für den Zugriff von
  unterwegs hinter einen HTTPS-Proxy (Caddy, nginx) stellen und `COOKIE_SECURE=1` setzen. Nicht ohne HTTPS ins Internet stellen.
* **Sicherheit**: Passwörter verschlüsselt (scrypt), Sitzungs-Cookies httpOnly, Login-Sperre nach 10 Fehlversuchen,
  Sicherheits-Header, Rechteprüfung bei jedem Zugriff auf dem Server.
* **Tests**: `npm test` (prüft u. a. Rechte, Bereiche, Entwurf-Schutz, Platzhalter-Sperre, Taifun-Abgleich).

## 8. Aufbau (für die Weiterentwicklung)

```
server/
  index.js     Webserver und alle API-Routen
  db.js        Datenbank-Schema (SQLite, eingebaut in Node.js)
  auth.js      Anmeldung, Rollen, Bereiche
  suche.js     Volltextsuche (FTS5) mit deutscher Wortstamm- und Synonym-Erkennung
  ki.js        Antworten mit Claude (nur aus Quellen) + Suchmodus
  taifun.js    Taifun-Daten: Abgleich, Rechte, Live-Antworten (Termine, Urlaub, Angebote …), Demo-Daten
  sicherung.js tägliche Datensicherung
  importer.js  PDF/Word-Text, Obsidian-Notizen, Mitarbeiterabgleich
  seed.js      Erstbefüllung aus seed/
public/        Oberfläche (HTML/CSS/JS ohne Build-Schritt, PWA)
seed/          Startinhalte: wissen/<Ordner>/*.md, mitarbeiter.json, synonyme.json, fragen.json
test/          automatische Tests
```

Ausbauideen: eigene App (die API ist schon fertig), Anmeldung über Microsoft/Google-Konto, direkte Taifun-Anbindung per n8n,
automatische Synchronisation mit dem Obsidian-Vault, Suche in Bildern/Scans (OCR), Statistik „häufigste unbeantwortete Fragen“.

## 9. Startinhalte und offene Punkte

Die Erstbefüllung stammt aus der Firmen-Webseite, dem Firmen-Infoblatt und den E-Mail-Signaturen in n8n.
**Der Obsidian-Vault war beim Aufbau nicht lesbar** (n8n liefert die Inhalte nur geschwärzt), und Drive, E-Mails und Taifun
waren nicht angebunden. Deshalb:

* Vorlagen unter *Abläufe & Prozesse* (Parkbelege, Krankmeldung, Urlaub, Datenblätter, Ansprechpartner Hersteller,
  Zuständigkeiten im Büro) sind **Entwürfe mit `[BITTE ERGÄNZEN]`**. Bitte ausfüllen und freigeben.
* Telefonbuch: Die Namen stammen von der Webseite. Nur Bilal Omairat, Björn Oberzier und Muhammed Erikli haben bestätigte
  Durchwahlen. Bitte prüfen, ergänzen und ehemalige Mitarbeiter als ausgeschieden markieren.
* Offene Punkte sind schon angelegt, u. a. zwei **Widersprüche** (Notdienstnummer …444 80 vs. …444 8 in den Signaturen,
  Einzugsgebiet) und der Hinweis, den Obsidian-Vault zu importieren.

## Auf dem Handy nutzen

- **Zum Ausprobieren (Büro-WLAN):** Firmengedächtnis am PC starten. Im Startfenster steht „Auf dem Handy (gleiches WLAN) öffnen: http://192.168.…:3000“. Diese Adresse auf dem Handy im Browser eingeben. Fragt Windows nach der Firewall, „Private Netzwerke“ zulassen. Der PC muss dabei laufen.
- **Als App auf dem Startbildschirm, auch unterwegs:** geht erst mit dem Server und HTTPS (siehe INBETRIEBNAHME.md). Danach im Browser „Zum Startbildschirm hinzufügen“ (iPhone: Teilen-Symbol, Android: Menü ⋮).
