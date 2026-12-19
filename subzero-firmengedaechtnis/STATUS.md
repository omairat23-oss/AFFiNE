# Stand und offene Punkte

Stand: 19.12.2026. Diese Datei hält fest, was fertig ist, was noch gebraucht wird und von wem.

## ✅ Fertig und getestet

**Gedächtnis**
- Chat beantwortet Fragen direkt wie ein Kollege, nur aus freigegebenem Wissen, mit Quelle als „Mehr dazu“.
- Unbekannte Fragen gehen an die GF. Antwort mit Haken „ins Gedächtnis übernehmen“, danach weiß es der Chat für alle.
- Wissen (Abläufe, Regeln), Dokumente (Upload/Download, PDF/Word durchsuchbar), Telefonbuch, „Meine Fragen“.
- Schutz vor Fehlinformation: nur die GF gibt frei, Redakteure reichen nur Entwürfe ein, Versionen, Sperre für `[BITTE ERGÄNZEN]`,
  Fehlermeldungen ändern nichts direkt.
- Bereiche (Allgemein, Büro, Technik, Projekte, Geschäftsführung): Jeder sieht nur, was ihm freigegeben ist, auch im Chat.
- Import: Obsidian-Ordner, Mitarbeiterliste (CSV, Vorlage zum Herunterladen). Export als ZIP.
- **28 Startfragen** stehen unter *Verwaltung → Offene Punkte*. Einfach der Reihe nach beantworten, dann füllt sich das Gedächtnis.

**Taifun (Gedächtnis-Seite komplett fertig, siehe TAIFUN.md)**
- Chat versteht und beantwortet: nächster/heutige/morgige Termine, Termine diese/nächste Woche, Termine von Kollegen
  (nur mit Recht), wer hat heute/nächste Woche Urlaub, wer ist heute im Büro, wer vertritt wen, Angebote zu einem Kunden,
  Kundenkontaktdaten, und „Erstelle ein Angebot für …“ (legt eine Angebotsanfrage an).
- Rechte pro Mitarbeiter mit Vorlagen „Monteur“ (nur eigene Termine + Abwesenheiten) und „Büro“ (Termine aller, Kunden, Angebote, Anfragen).
- Krankheit wird nie gespeichert oder gezeigt, nur „abwesend“.
- Schnittstellen für Mitarbeiter, Termine, Abwesenheiten, Kunden, Angebote und Angebotsanfragen (inkl. Rückmeldung).
- Demo-Daten zum Üben (erfundene Kunden, Termine, Urlaube, Angebote, rund um das aktuelle Datum, erneuern sich selbst).
  Echte Daten ersetzen sie automatisch.

**Betrieb**
- Demo auf dem eigenen PC: `Start-Firmengedaechtnis.bat` (Windows, Node.js nötig) oder `npm start`.
- Server: `docker compose up -d` mit automatischem HTTPS. Umzug = Ordner `data/` mitnehmen, fertig.
- Tägliche automatische Datensicherung, Login-Sperre, sichere Passwörter, automatische Tests (`npm test`).

## 🟡 Was ich von Ihnen brauche (Bilal)

| # | Was | Wofür | Wie |
|---|---|---|---|
| 1 | Die 28 Startfragen beantworten | Gedächtnis füllen | in der App: *Verwaltung → Offene Punkte* |
| 2 | 6 Vorlagen ausfüllen (Parkbelege, Krankmeldung, Urlaub, Datenblätter, Hersteller-Ansprechpartner, Zuständigkeiten Büro) | Abläufe | *Verwaltung → Freigaben*, oder mir die Infos im Chat schicken |
| 3 | Zwei Widersprüche entscheiden: Notdienstnummer (…444 80 oder …444 8), Einzugsgebiet | richtige Antworten | *Offene Punkte* |
| 4 | Telefonbuch prüfen: wer ist ausgeschieden, Durchwahlen, Diensthandys, Zuständigkeiten, Vertretungen | Telefon-/Zuständigkeitsfragen | *Mitarbeiter & Zugänge*, oder CSV aus Taifun |
| 5 | Unterlagen: Obsidian-Vault (Ordner als ZIP), Drive-Dokumente (Datenblätter, Formulare, Preislisten nur falls intern gewollt) | Wissen und Dokumente | in der App hochladen, oder mir im Chat schicken: ich sortiere sie ein |
| 6 | Kontakt zum Taifun-Systembetreuer bzw. die Antwort: Welche Schnittstelle hat eure Taifun-Version? (Web-API, Datenbank, Export) | Taifun-Anbindung | Frage aus TAIFUN.md weitergeben |
| 7 | Taifun-Zugangsdaten **direkt in n8n** als Credential anlegen lassen (nicht per Chat/E-Mail) | Taifun-Anbindung | Systembetreuer |
| 8 | Server bzw. Hosting entscheiden (eigener PC zum Üben, später Cloud-Server ca. 5 €/Monat) und Domain `wissen.subzero-kaelte.de` | Betrieb | siehe INBETRIEBNAHME.md |
| 9 | Optional: Claude-API-Schlüssel | freier formulierte Antworten | in `.env` eintragen |

## 🔜 Was ich danach fertig mache

- Sobald klar ist, wie Taifun erreichbar ist (Punkt 6/7): die n8n-Workflows bauen, die Mitarbeiter, Termine, Abwesenheiten,
  Kunden und Angebote regelmäßig schicken, und den Workflow, der Angebotsanfragen als Entwurf in Taifun anlegt.
- Ihre Antworten und Unterlagen (Punkte 1–5) ins Gedächtnis einarbeiten. Was Sie mir im Chat schicken, lege ich als Einträge an.
- Weitere Startfragen nachlegen, sobald die ersten beantwortet sind (anhand der Fragen, die Mitarbeiter wirklich stellen:
  *Verwaltung → Chat-Verlauf*).

## ⛔ Was ich von hier aus nicht kann

- **Taifun direkt lesen oder beschreiben:** Es gibt (noch) keinen Zugang, weder in n8n noch in dieser Umgebung.
- **Obsidian-Vault und Google Drive lesen:** Die n8n-Workflows liefern die Inhalte nur geschwärzt, einen Drive-Zugang gibt es hier nicht.
  Lösung: Sie laden die Dateien hoch oder schicken sie mir.
- **E-Mails auswerten:** kein Zugang.
- **Die Seite für Sie ins Internet stellen:** Das braucht einen Server bzw. ein Hosting-Konto, das Sie anlegen (INBETRIEBNAHME.md).
- **Inhalte erfinden:** Preise, Fristen, Ansprechpartner und interne Regeln trage ich nur ein, wenn sie aus Ihren Unterlagen
  oder Antworten stammen.
