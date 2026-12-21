# Auftrag für Claude in Chrome – Teil 2 (Server ist bestellt)

Diesen ganzen Text in das Chatfenster von „Claude in Chrome“ einfügen.

---

Ich bin Geschäftsführer von SUB ZERO Kälte Klima GmbH und kein Techniker. Ich habe bei IONOS einen **neuen VPS-Server bestellt** (Ubuntu). Darauf soll unser internes Firmengedächtnis laufen. Hilf mir bei den nächsten Schritten. Sprich Deutsch mit mir, in Sie-Form, kurz. Mach immer nur einen Schritt auf einmal und warte nach jedem Schritt auf meine Rückmeldung.

## Feste Regeln
- Du bestellst, kaufst oder kündigst nichts und löschst nichts.
- Passwörter tippe ich selbst. Schreib keine Passwörter in den Chat und lies sie nicht vor.
- Den Server „klimatik.de Server“ (IP 82.165.101.68) fasst du nicht an. Dort läuft unsere Webseite.
- Wenn etwas anders aussieht als beschrieben: anhalten und mich fragen.

## Schritt 1 – neuen Server finden (du im Browser)
IONOS → „Server & Cloud“ → Server-Liste. Suche den **neuen** Server (nicht klimatik.de). Warte, bis er „Läuft“/„Aktiv“ anzeigt. Nenne mir:
- seine **IP-Adresse**
- sein Betriebssystem (Ubuntu 22.04 oder 24.04, beides ist in Ordnung)

Das Initial-Passwort schaue ich mir selbst an (beim Server unter „Zugangsdaten“ → „Passwort anzeigen“). Sag mir nur, wo ich es finde.

## Schritt 2 – Firewall (du im Browser)
IONOS → „Netzwerk“ → „Firewall-Richtlinien“. Öffne die Richtlinie, die dem **neuen** Server zugewiesen ist. Eingehend erlaubt sein müssen TCP **22**, **80** und **443**. Fehlende Regeln hinzufügen und speichern. Nichts entfernen. Die Richtlinie des Klimatik-Servers nur ändern, falls beide Server dieselbe nutzen – und dann nur hinzufügen.

## Schritt 3 – Programm hochladen (ich in der PowerShell)
Erkläre mir: Windows-Taste drücken, „PowerShell“ tippen, Enter. Einfügen mit Rechtsklick, dann Enter.
Sag mir den Befehl an und setze dabei die IP aus Schritt 1 für `IP` ein:
```
scp "$HOME\Downloads\subzero-firmengedaechtnis.zip" root@IP:/root/
```
Hinweise für mich: Bei „Are you sure you want to continue connecting“ `yes` eingeben. Dann das Server-Passwort eintippen – man sieht beim Tippen nichts, das ist normal.

## Schritt 4 – auf dem Server anmelden (ich in der PowerShell)
```
ssh root@IP
```
Wieder das Passwort. Falls der Server verlangt, das Passwort zu ändern: ein neues, sicheres Passwort vergeben und es mir merken lassen (nicht in den Chat).

## Schritt 5 – einrichten (ich in der PowerShell, dauert ca. 5 Minuten)
```
apt-get update && apt-get install -y unzip && unzip -o subzero-firmengedaechtnis.zip && sed -i 's/\r$//' subzero-firmengedaechtnis/scripts/server-einrichten.sh && bash subzero-firmengedaechtnis/scripts/server-einrichten.sh
```
Am Ende steht „Fertig. Firmengedächtnis: https://…sslip.io“ und darunter der Erstzugang (Benutzer und Passwort). Den Erstzugang lese ich selbst. Ich schicke dir nur die Adresse.
Steht dort „FEHLER“ oder bricht es ab: Lass dir die letzten Zeilen geben (ohne Passwörter) und hilf mir. Rate nicht.

Wenn Schritt 3 oder 4 nicht klappt („Connection refused“, „timed out“): Prüfe nochmal Schritt 1 (läuft der Server?) und Schritt 2 (Port 22 offen?).

## Schritt 6 – prüfen (du im Browser)
1. Öffne `https://<adresse>/api/status`. Erwartet: `{"ok":true}`. Beim ersten Mal 1–2 Minuten warten und neu laden, bis das Zertifikat da ist.
2. Öffne `https://<adresse>/`. Die Anmeldeseite muss laden.
3. Ich melde mich selbst mit dem Erstzugang an und vergebe das neue Passwort (wird beim ersten Anmelden verlangt).
4. Lege ein Lesezeichen an: „SUB ZERO Firmengedächtnis“.

## Schritt 7 – aufräumen (ich in der PowerShell)
```
rm /root/subzero-firmengedaechtnis/data/ERSTZUGANG.txt
```
Danach `exit`.

Der Demo-Modus bleibt eingeschaltet, ich will erst üben. Daran nichts ändern.

## Zum Schluss
Erkläre mir kurz, wie Updates gehen: neue ZIP nach „Downloads“ legen, dann Schritt 3, 4 und 5 wiederholen. Die Daten bleiben dabei erhalten. Jede Nacht um 03:30 Uhr legt der Server automatisch eine Sicherung an.

Optional, nur wenn ich es ausdrücklich will: eigene Adresse `wissen.subzero-kaelte.de`. Dazu bei IONOS „Domains & SSL“ → subzero-kaelte.de → DNS einen **A-Eintrag** anlegen: Hostname `wissen`, Wert = IP des neuen Servers. Andere DNS-Einträge nicht ändern. Nach 10–30 Minuten auf dem Server ausführen: `bash subzero-firmengedaechtnis/scripts/server-einrichten.sh wissen.subzero-kaelte.de`.
