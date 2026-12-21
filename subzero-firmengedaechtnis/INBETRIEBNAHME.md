# Inbetriebnahme: Checkliste

Von der Demo zum echten Betrieb. Die Schritte 1–3 machen Sie bzw. Ihr IT-Dienstleister einmalig,
4–7 sind Inhalte, die nur die Geschäftsführung kennt.


## Schnellweg: IONOS-Server (VPS)

1. Bei IONOS einen **VPS mit Ubuntu 24.04** bestellen (kleinste Größe mit 2 GB RAM reicht). Root-Passwort und IP-Adresse stehen danach im IONOS-Kundenbereich unter „Server & Cloud“.
2. In IONOS unter „Netzwerk → Firewall-Richtlinien“ die Ports **80 und 443 (TCP)** freigeben (22 ist meist schon frei).
3. Am Windows-PC die Eingabeaufforderung öffnen (Windows-Taste, `cmd`) und die ZIP-Datei hochladen:
   `scp %USERPROFILE%\Downloads\subzero-firmengedaechtnis.zip root@SERVER-IP:/root/`
4. Auf den Server verbinden: `ssh root@SERVER-IP`, dann:
   `apt-get update && apt-get install -y unzip && unzip -o subzero-firmengedaechtnis.zip && sed -i 's/\r$//' subzero-firmengedaechtnis/scripts/server-einrichten.sh && bash subzero-firmengedaechtnis/scripts/server-einrichten.sh`
5. Am Ende stehen die Adresse (zunächst `https://<IP>.sslip.io`) und Ihr Erstzugang auf dem Bildschirm.

Eigene Adresse später: Beim Domain-Anbieter einen **A-Eintrag** `wissen` → Server-IP anlegen, dann auf dem Server
`bash subzero-firmengedaechtnis/scripts/server-einrichten.sh wissen.subzero-kaelte.de` ausführen.

Update: neue ZIP hochladen, Schritt 4 wiederholen. Daten und Einstellungen bleiben erhalten.

## 1. Server bereitstellen

Einer von beiden Wegen:

**A) Kleiner Cloud-Server (empfohlen, ca. 5 €/Monat, z. B. Hetzner, IONOS, Strato)**
1. Server mit Ubuntu anlegen und Docker installieren (`curl -fsSL https://get.docker.com | sh`).
2. DNS-Eintrag anlegen: `wissen.subzero-kaelte.de` → IP-Adresse des Servers (beim Domain-Anbieter, Typ „A“).
3. Projekt auf den Server holen (`git clone …`, Branch `claude/pensive-knuth-ufhsdx`, Ordner `subzero-firmengedaechtnis`).
4. `cp .env.example .env` und in `.env` eintragen:
   - `DOMAIN=wissen.subzero-kaelte.de`
   - `ADMIN_PASSWORT=` ein eigenes, starkes Passwort
   - `DEMO_MODUS=0`
   - optional `ANTHROPIC_API_KEY=` (für KI-Antworten)
5. `docker compose up -d`. Das HTTPS-Zertifikat wird automatisch eingerichtet.
6. https://wissen.subzero-kaelte.de öffnen und mit `bilal.omairat` anmelden.

**B) Rechner/NAS im Büro (nur im Firmennetz erreichbar)**
1. Node.js 22 installieren, Projekt kopieren.
2. `.env` wie oben (ohne `DOMAIN`), dann `npm install` und `npm start`.
3. Im Büro unter `http://<Rechnername>:3000` erreichbar. Für unterwegs braucht es VPN oder Weg A.

## 2. Sicherung prüfen

- Die App legt automatisch einmal am Tag eine Kopie der Datenbank in `data/sicherungen/` ab (14 Tage).
- Den ganzen Ordner `data/` zusätzlich regelmäßig außer Haus sichern (z. B. Server-Backup des Anbieters
  oder nächtliche Kopie auf das NAS). Dort liegen auch alle hochgeladenen Dokumente.
- Manuell sichern: `npm run sicherung` (bzw. `docker compose exec app npm run sicherung`).

## 3. Taifun anbinden (Mitarbeiter automatisch aktuell halten)

1. In `.env` einen `API_SCHLUESSEL` (mind. 16 zufällige Zeichen) setzen und neu starten.
2. In n8n einen Workflow anlegen: täglich → Mitarbeiterliste aus Taifun lesen → `POST https://wissen.subzero-kaelte.de/api/schnittstelle/mitarbeiter`
   mit Header `X-Api-Schluessel` und `{"quelle":"Taifun","vollstaendig":true,"mitarbeiter":[…]}` (Felder siehe README, Abschnitt 6).
3. Bis dahin: Mitarbeiterliste als CSV unter *Verwaltung → Import & Export* einspielen (Vorlage dort zum Herunterladen).
4. Optional `N8N_WEBHOOK_URL` setzen, damit Sie bei neuen offenen Fragen eine Nachricht bekommen.

## 4. Telefonbuch fertig machen

*Verwaltung → Mitarbeiter & Zugänge*:
- [ ] Ehemalige Mitarbeiter als „ausgeschieden“ markieren
- [ ] Durchwahlen, Diensthandys, E-Mails ergänzen und „Angaben geprüft“ anhaken
- [ ] Bei Büro-Mitarbeitern „Zuständig für“ ausfüllen (z. B. „Rechnungen, Mahnwesen“). Daraus beantwortet der Chat „Wer ist zuständig für …?“

## 5. Vorlagen ausfüllen und freigeben

*Verwaltung → Freigaben*, jeweils die Stellen mit `[BITTE ERGÄNZEN]` ersetzen und freigeben:
- [ ] Parkbelege und Auslagen
- [ ] Krankmeldung
- [ ] Urlaubsantrag
- [ ] Datenblätter und Herstellerunterlagen
- [ ] Ansprechpartner bei Herstellern und Lieferanten (z. B. Mitsubishi)
- [ ] Zuständigkeiten im Büro

## 6. Offene Punkte klären

*Verwaltung → Offene Punkte*:
- [ ] Notdienstnummer: …444 80 (Webseite) oder …444 8 (E-Mail-Signaturen)?
- [ ] Einzugsgebiet: verbindliche Formulierung festlegen
- [ ] Obsidian-Vault importieren (*Import & Export → Ordner auswählen*)

## 7. Mitarbeiter einladen

- [ ] Pro Mitarbeiter: Zugang aktivieren, Rolle (meist „Mitarbeiter“) und Bereiche wählen. Das Startpasswort wird angezeigt.
- [ ] Zugangsdaten persönlich übergeben (Adresse, Login, Startpasswort)
- [ ] Hinweis an alle: Auf dem Handy die Seite öffnen → „Zum Startbildschirm hinzufügen“, dann ist sie wie eine App nutzbar
- [ ] 1–2 Personen als „Redakteur“ einsetzen, die Entwürfe und Datenblätter einreichen dürfen
