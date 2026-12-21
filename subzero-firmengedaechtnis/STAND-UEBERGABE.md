# Stand Firmengedächtnis – 21.12.2026, abends (hier morgen weitermachen)

Beim Weitermachen zuerst diese Datei lesen. Deutsch, Sie-Form, kurz, immer nur ein Schritt.

## ACHTUNG: Repository ist ÖFFENTLICH
Keine IPs, Mitarbeiterdaten, Interview-Inhalte oder Passwörter hier ablegen. Demo-Passwörter stehen öffentlich in README/seed.js
→ Demo-Zugänge auf dem Server sperren oder Repository auf privat stellen (Entscheidung Bilal).
Interview-Ergebnisse liegen nur lokal (Ordner `privat/`, per .gitignore ausgeschlossen) und gehen direkt auf den Server.

## Was läuft
- Server: IONOS VPS „My VPS“, Ubuntu 24.04 (IP und Adresse: siehe IONOS bzw. Lesezeichen – bewusst nicht hier, Repository ist öffentlich)
- Firmengedächtnis läuft unter HTTPS, Anmeldung `bilal.omairat` mit eigenem Passwort
- Demo-Modus AN (Demo-Zugänge aktiv → Adresse noch nicht weitergeben)
- Firewall IONOS: TCP 22/80/443 offen. Tägliche Sicherung 03:30 auf dem Server + IONOS Backup (Acronis)
- Klimatik-Server (anderer IONOS-Vertrag) NIE anfassen

## Was heute schiefging (offen)
1. **KI-Update nicht eingespielt.** Auf dem Server liegt nur die alte ZIP (145.422 Byte) ohne `scripts/ki-schluessel.sh`.
   Die KI-ZIP (Haiku 5.5, Internet-Recherche, Kostengrenze 5 €/Mitarbeiter) wurde in einem früheren Chat gebaut,
   liegt aber NICHT im Repository und auf dem TSplus-Desktop nicht in „Downloads“.
   → Morgen: KI-ZIP im alten Chat neu herunterladen, dort auf Branch `claude/pensive-knuth-ufhsdx` pushen lassen
   – oder hier neu bauen. Ziel laut Bilal: erst Inhalte sammeln, dann alles als eine Einheit hochladen.
2. **KI-Schlüssel war auf einem Screenshot sichtbar.** Bilal hat „gelöscht“ gemeldet.
   → Morgen kurz bestätigen lassen: alter Schlüssel in console.anthropic.com gesperrt, neuer erstellt (nirgends eingefügt),
   Screenshot gelöscht, auf dem Server `history -c && rm -f ~/.bash_history` ausgeführt.
3. Hinweis für später: Schlüssel-Skript erst starten, auf die Abfrage warten, dann einfügen
   (nicht an den Befehl anhängen).

## Plan für morgen (in dieser Reihenfolge)
1. Punkte 1 und 2 oben abschließen (KI-Update + Schlüssel).
2. **Taifun-Schnittstelle** prüfen: Welche Taifun-Version/Module, gibt es eine API oder Export (CSV/ODBC),
   Anbindung über n8n an `/api/schnittstelle/*` (Header `X-Api-Schluessel`, Wert in `.env` auf dem Server).
   Siehe `TAIFUN.md`.
3. **Interview** zum Befüllen (Bilal will per Sprache/Telefon, nicht viel lesen): Skill „firmengedaechtnis-interview“.
   Themen: wer arbeitet im Büro / draußen, wer ist wofür zuständig, Durchwahlen/Diensthandys,
   häufige Fragen und Antworten, Abläufe. Ergebnisse als Entwürfe, später gesammelt in die ZIP.
4. Danach alles zusammen als eine ZIP hochladen (scp → ssh → server-einrichten.sh → ki-schluessel.sh).

## Weitere offene Punkte (aus der Übergabe)
- Passwort der Backup-Konsole ändern; Screenshots mit Passwörtern löschen
- Vorlagen mit [BITTE ERGÄNZEN] ausfüllen; Notdienstnummer und Einzugsgebiet klären
- Vor echtem Start: Demo-Einträge entfernen, `DEMO_MODUS=0`, Demo-Zugänge sperren
- Optional: Adresse wissen.subzero-kaelte.de (DNS A-Eintrag `wissen` → Server-IP)

## Neuer Wunsch (21.12.2026): Sicherheits-Aufbau mit getrennten Rollen + „CFO“
Bilals Idee: mehrere KIs mit getrennten Rechten, damit niemand unnötig an Daten kommt.
Vorgeschlagene Umsetzung (noch nicht gebaut, erst nach dem KI-Update):
1. **Frage-KI (Empfang):** spricht mit den Mitarbeitern. Hat KEINEN Zugriff auf die Datenbank, nur auf die Antwort,
   die sie vom Lese-Dienst bekommt.
2. **Lese-Dienst (Archiv):** liest die Datenbank, nur lesend. Prüft per festem Programmcode (nicht per KI),
   welche Bereiche der fragende Mitarbeiter sehen darf, und gibt nur passende, freigegebene Textstellen heraus.
   Rechteprüfung bewusst als Code, weil eine KI sich durch geschickte Fragen überreden lassen kann.
3. **Schreiben nur über Freigabe:** Neues Wissen (Recherche, Interview, Taifun) entsteht nur als Entwurf;
   übernommen wird es erst nach Freigabe durch einen Menschen in der Verwaltung.
4. **CFO-KI (Kostenwächter):** Kostenbremse fest im Code (5 €/Mitarbeiter/Monat, Gesamtlimit in Anthropic-Konsole);
   dazu ein wöchentlicher/monatlicher Bericht: Kosten, Anteil Antworten aus dem Archiv vs. neue Recherchen,
   die häufigsten recherchierten Fragen als Vorschlag „freigeben → künftig kostenlos“.
   Ziel: Recherche-Anteil sinkt über die Jahre gegen null.
Voraussetzung: KI-Update-Code muss erst im Repository liegen (siehe oben, Punkt 1).
