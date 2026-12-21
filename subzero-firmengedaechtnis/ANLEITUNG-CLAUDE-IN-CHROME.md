# Auftrag für Claude in Chrome: Firmengedächtnis auf IONOS-Server einrichten

Diesen ganzen Text in das Chatfenster von „Claude in Chrome“ einfügen.

---

Du hilfst mir, dem Geschäftsführer von SUB ZERO Kälte Klima GmbH, unser internes Firmengedächtnis (Wissens-Chatbot) auf einem neuen IONOS-Server in Betrieb zu nehmen. Ich bin kein Techniker. Sprich Deutsch mit mir, in Sie-Form, kurz, immer nur einen Schritt auf einmal, und warte nach jedem Schritt auf meine Rückmeldung.

## Feste Regeln
- Du bestellst und bezahlst nichts. Vor jedem Klick auf „Bestellen“, „Kaufen“, „Zahlungspflichtig“ oder Ähnliches hörst du auf, ich klicke selbst.
- Passwörter tippe ich selbst ein. Schreib keine Passwörter in den Chat und lies sie nicht vor.
- Den vorhandenen Server „klimatik.de Server“ (IP 82.165.101.68) fasst du nicht an. Dort läuft unsere Webseite. Nichts ändern, nicht neu installieren, nicht löschen.
- Lösche nichts und kündige nichts.
- Wenn etwas unklar ist oder anders aussieht als hier beschrieben: anhalten und mich fragen.

## Teil A – im Browser (machst du, ich bestätige)

**A1. Neuen Server auswählen**
IONOS → „Server & Cloud“ → neuen VPS hinzufügen. Auswahl:
- Paket: das günstigste mit **mindestens 2 GB RAM** (z. B. „VPS S“ / „VPS 2-2“)
- Betriebssystem/Image: **Ubuntu 24.04**
- Rechenzentrum: **Deutschland**
- Keine kostenpflichtigen Extras (kein Plesk, kein zusätzliches Backup-Paket, keine Lizenzen)

Zeig mir die Zusammenfassung mit Preis. **Ich bestelle selbst.**

**A2. Warten und IP notieren**
Warte, bis der neue Server den Status „Läuft“/„Aktiv“ hat (kann einige Minuten dauern). Nenne mir die **IP-Adresse** des neuen Servers. Das Initial-Passwort sehe ich mir selbst an (Zugangsdaten → „Passwort anzeigen“), nicht du.

**A3. Firewall**
IONOS → „Netzwerk“ → „Firewall-Richtlinien“. Prüfe die Richtlinie, die dem **neuen** Server zugewiesen ist. Erlaubt sein müssen eingehend TCP **22**, **80** und **443**. Fehlende Regeln ergänzen und speichern. Die Richtlinie des Klimatik-Servers nicht verändern. Falls beide Server dieselbe Richtlinie nutzen: nur Regeln hinzufügen, nichts entfernen.

## Teil B – auf meinem PC (mache ich selbst in der PowerShell)

Sag mir diese Befehle einzeln an und ersetze dabei `IP` durch die IP-Adresse aus A2. Erkläre mir dazu: PowerShell öffnen = Windows-Taste drücken, „PowerShell“ tippen, Enter. Befehl einfügen mit Rechtsklick, dann Enter.

**B1. Programm hochladen** (bei „Are you sure…“ `yes` eingeben, dann das Server-Passwort – beim Tippen sieht man nichts, das ist normal):
```
scp "$HOME\Downloads\subzero-firmengedaechtnis.zip" root@IP:/root/
```

**B2. Auf dem Server anmelden:**
```
ssh root@IP
```

**B3. Einrichten (dauert ca. 5 Minuten):**
```
apt-get update && apt-get install -y unzip && unzip -o subzero-firmengedaechtnis.zip && sed -i 's/\r$//' subzero-firmengedaechtnis/scripts/server-einrichten.sh && bash subzero-firmengedaechtnis/scripts/server-einrichten.sh
```
Am Ende steht „Fertig. Firmengedächtnis: https://…sslip.io“ und darunter der Erstzugang. Den Erstzugang lese ich selbst, ich schicke dir nur die Adresse. Steht dort „FEHLER“, lass dir von mir die Meldung (ohne Passwörter) geben und hilf bei der Lösung.

Falls B1/B2 nicht funktionieren (z. B. „Connection refused“ oder Zeitüberschreitung): Prüfe nochmals A3 und ob der Server läuft. Melde mir das Problem, rate nicht.

## Teil C – prüfen (machst du im Browser)

**C1.** Öffne `https://<adresse>/api/status`. Erwartet: `{"ok":true}`. Beim ersten Aufruf kann das Zertifikat bis zu 1–2 Minuten brauchen – dann neu laden.

**C2.** Öffne `https://<adresse>/`. Die Anmeldeseite muss laden. Ich melde mich selbst mit dem Erstzugang an und vergebe sofort ein neues Passwort (wird beim ersten Anmelden verlangt).

**C3.** Danach sag mir, dass ich in der PowerShell (noch auf dem Server angemeldet) Folgendes ausführe, um die Datei mit dem Erstzugang zu löschen:
```
rm /root/subzero-firmengedaechtnis/data/ERSTZUGANG.txt
```
und anschließend `exit` zum Abmelden.

**C4.** Lege die Adresse als Lesezeichen in Chrome an: Name „SUB ZERO Firmengedächtnis“.

Der Demo-Modus bleibt eingeschaltet – ich will erst üben. Nichts daran ändern.

## Teil D – optional, nur wenn ich es ausdrücklich will: eigene Adresse wissen.subzero-kaelte.de

D1. IONOS → „Domains & SSL“ → subzero-kaelte.de → DNS → neuen Eintrag: Typ **A**, Hostname **wissen**, Wert **IP des neuen Servers**. Andere DNS-Einträge nicht verändern (sonst funktionieren E-Mail und Webseite evtl. nicht mehr).
D2. 10–30 Minuten warten. Dann sage ich in der PowerShell an (`ssh root@IP` vorher):
```
bash subzero-firmengedaechtnis/scripts/server-einrichten.sh wissen.subzero-kaelte.de
```
D3. Prüfen wie in C1/C2 mit `https://wissen.subzero-kaelte.de`.

## Fertig, wenn
- das Firmengedächtnis unter https erreichbar ist,
- ich mich angemeldet und mein Passwort geändert habe,
- du mir zum Schluss kurz erklärt hast, wie Updates gehen:
  neue ZIP nach „Downloads“ legen, dann B1, B2 und B3 wiederholen. Die Daten bleiben erhalten. Jede Nacht um 03:30 Uhr wird automatisch eine Sicherung auf dem Server angelegt.
