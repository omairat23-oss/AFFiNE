# Taifun-Anbindung

Das Firmengedächtnis ist für Taifun fertig vorbereitet. Es fehlt nur das Stück, das die Daten **aus Taifun
herausholt** und an das Gedächtnis schickt. Dafür ist n8n vorgesehen (oder ein kleines Skript des Taifun-Systembetreuers).

```
Taifun ──(Web-API / Datenbank / Export)──▶ n8n ──(HTTPS + Schlüssel)──▶ Firmengedächtnis
                                           ▲                               │
                                           └──── Angebotsanfragen ◀────────┘
```

## Was Mitarbeiter damit fragen können

| Frage (Beispiele) | Datenquelle | Wer darf |
|---|---|---|
| „Wann ist mein nächster Termin?“, „Wo muss ich morgen hin?“, „Welche Termine habe ich diese Woche?“ | Termine | jeder, nur eigene |
| „Welche Termine hat Ensar morgen?“ | Termine | Recht *Termine aller Mitarbeiter* |
| „Wer hat heute Urlaub?“, „Wer hat nächste Woche Urlaub?“, „Ist Björn heute da?“ | Abwesenheiten | Recht *Urlaub/Abwesenheiten* |
| „Wer ist heute im Büro?“ | Abwesenheiten + Abteilung | Recht *Urlaub/Abwesenheiten* |
| „Wer vertritt Melanie Schwarz?“ | Abwesenheit (Vertretung) oder dauerhafte Vertretung | jeder |
| „Gibt es ein Angebot für die Bäckerei X?“, „Angebot AN-2026-118?“ | Angebote | Recht *Angebote* (Beträge nur mit Recht *Angebotsbeträge*) |
| „Telefonnummer vom Kunden X“, „Adresse Kunde X“ | Kunden | Recht *Kundendaten* |
| „Erstelle ein Angebot für Firma X über …“ | legt eine **Angebotsanfrage** an → n8n → Taifun | Recht *Angebote anfordern* |

Rechte vergibt die GF unter *Verwaltung → Mitarbeiter & Zugänge*, mit Vorlagen „Monteur“ und „Büro“.

Diese Antworten baut das System **direkt aus den Daten**, nicht mit der KI. Termine oder Namen können also
nicht erfunden werden. Unter jeder Antwort steht, von wann die Daten sind („Stand Taifun: …“).

**Datenschutz:** Krankheit wird nie gespeichert. Jede Abwesenheit, die nicht Urlaub, Schulung oder Homeoffice ist,
wird nur als „abwesend“ geführt und so angezeigt.

## Schnittstelle

Alle Aufrufe: `POST https://<adresse>/api/schnittstelle/<pfad>` mit den Headern
`Content-Type: application/json` und `X-Api-Schluessel: <API_SCHLUESSEL aus .env>`.
Mitarbeiter werden über die **Personalnummer** (`personalnummer`) zugeordnet, ersatzweise über „Vorname Nachname“ oder die E-Mail.
Zeiten als `2026-12-21T08:00`, `2026-12-21 08:00`, ISO mit Zeitzone oder `21.12.2026 08:00`.
Jeder Aufruf antwortet mit einem Bericht (`gespeichert`, `geloescht`, `fehler`).

### 1. Mitarbeiter (täglich), `/api/schnittstelle/mitarbeiter`
```json
{ "quelle": "Taifun", "vollstaendig": true, "mitarbeiter": [
  { "personalnummer": "1001", "vorname": "Ensar", "nachname": "Karail", "position": "Monteur", "abteilung": "Technik",
    "telefon": "02203 368 0 444 20", "mobil": "0170 …", "email": "…@subzero-kaelte.de", "vertretung": "1002" } ] }
```
`vollstaendig: true` heißt: Wer fehlt, gilt als ausgeschieden (Zugang gesperrt). `vertretung` = Personalnummer der dauerhaften Vertretung.

### 2. Termine (z. B. stündlich, Zeitraum heute bis +14 Tage), `/api/schnittstelle/termine`
```json
{ "von": "2026-12-21", "bis": "2027-01-04", "termine": [
  { "id": "T-55812", "mitarbeiter": ["1001", "1007"], "beginn": "2026-12-21T08:00", "ende": "2026-12-21T10:00",
    "titel": "Wartung Split-Klimaanlagen", "art": "Wartung", "kunde": "Muster GmbH", "adresse": "Musterweg 1, 51149 Köln",
    "ansprechpartner": "Frau Muster", "telefon": "0221 …", "auftrag": "AU-2026-0815", "notiz": "Schlüssel beim Hausmeister" } ] }
```
Mit `von`/`bis` werden Termine in diesem Zeitraum, die Taifun nicht mehr liefert (verschoben/gelöscht), entfernt.
`mitarbeiter` darf auch eine einzelne `personalnummer` sein. Ganztägig: `"ganztags": true`.

### 3. Urlaub & Abwesenheiten (täglich), `/api/schnittstelle/abwesenheiten`
```json
{ "vollstaendig": true, "abwesenheiten": [
  { "id": "U-301", "personalnummer": "1004", "von": "2026-12-22", "bis": "2027-01-02", "art": "Urlaub", "vertretung": "1002" } ] }
```
`art` wird grob eingeordnet: Urlaub/Gleitzeit → *Urlaub*, Schulung/Seminar/Berufsschule → *Schulung*, Homeoffice → *Homeoffice*, alles andere → *abwesend*.

### 4. Kunden (täglich), `/api/schnittstelle/kunden`
```json
{ "kunden": [ { "kundennummer": "10045", "name": "Muster GmbH", "strasse": "Musterweg 1", "plz": "51149", "ort": "Köln",
  "telefon": "0221 …", "email": "info@…", "ansprechpartner": "Frau Muster", "notiz": "Wartungsvertrag" } ] }
```

### 5. Angebote (täglich, z. B. letzte 12 Monate), `/api/schnittstelle/angebote`
```json
{ "angebote": [ { "nummer": "AN-2026-118", "kundennummer": "10045", "titel": "Klimatisierung Büro 2. OG",
  "datum": "2026-11-28", "betrag_netto": 6890.00, "status": "offen", "bearbeiter": "Björn Oberzier" } ] }
```

### 6. Angebotsanfragen abholen und zurückmelden
- `GET /api/schnittstelle/angebotsanfragen?status=neu` liefert die neuen Anfragen aus dem Chat (Text, Kunde inkl. Kundennummer, Mitarbeiter).
- Zusätzlich meldet das System jede neue Anfrage sofort an `N8N_WEBHOOK_URL` (`ereignis: "angebotsanfrage"`).
- Rückmeldung: `POST /api/schnittstelle/angebotsanfragen/<id>` mit
  `{ "status": "in_arbeit" | "erstellt" | "abgelehnt", "taifun_nummer": "AN-2026-131", "rueckmeldung": "Entwurf liegt in Taifun, bitte prüfen" }`.
  Der Mitarbeiter sieht das unter „Meine Fragen“.

**Empfehlung:** Angebote aus dem Chat in Taifun zunächst nur als **Entwurf** anlegen lassen und von einem Menschen prüfen,
bevor sie an den Kunden gehen (Preise und Mengen aus einem Chatsatz sind nie sicher genug für den automatischen Versand).

## Was für die Anbindung geklärt werden muss

1. **Welche Schnittstelle bietet eure Taifun-Version?** (Taifun Web-API/REST, direkter Datenbankzugriff, regelmäßiger Export)
   Das weiß euer Taifun-Systembetreuer bzw. der Taifun-Support. Gefragt sind Lesezugriff auf Mitarbeiter, Termine/Plantafel,
   Urlaub/Abwesenheiten, Kunden, Angebote, und Schreibzugriff zum Anlegen von Angebotsentwürfen.
2. **Zugangsdaten für n8n**, direkt in n8n als Credential hinterlegt (nicht per E-Mail oder Chat weitergeben).
3. Ob die **Personalnummern** in Taifun gepflegt sind. Darüber werden Termine den Mitarbeitern zugeordnet.
4. Ob Taifun eine **Vertretung** pro Mitarbeiter bzw. pro Urlaub kennt. Sonst pflegt die GF die Vertretung im Gedächtnis.

Ohne Taifun-Anbindung laufen im Demo-Modus erfundene Beispieldaten (rund um das aktuelle Datum), damit alles ausprobiert werden kann.
Sobald echte Daten kommen, werden die Demo-Daten nicht mehr aufgefrischt. Mit *Verwaltung → Taifun* sieht man jederzeit,
wann zuletzt Daten kamen.
