// Datenbank-Schicht: eine einzige SQLite-Datei (data/gedaechtnis.db).
// Bewusst ohne externen Datenbankserver, damit die Demo überall läuft.
// Für den späteren Ausbau kann diese Datei durch PostgreSQL o. Ä. ersetzt werden,
// die übrigen Module sprechen nur über die hier exportierten Funktionen mit der DB.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Projektordner (unabhängig davon, aus welchem Verzeichnis gestartet wird). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'dokumente');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'gedaechtnis.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS bereiche (
  schluessel   TEXT PRIMARY KEY,          -- z. B. allgemein, buero, technik
  name         TEXT NOT NULL,
  beschreibung TEXT DEFAULT ''
);

-- Mitarbeiter = Telefonbuch UND (optional) Zugang zum Chatbot.
CREATE TABLE IF NOT EXISTS mitarbeiter (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  vorname       TEXT NOT NULL,
  nachname      TEXT NOT NULL,
  position      TEXT DEFAULT '',
  abteilung     TEXT DEFAULT '',          -- Büro, Technik, Projektleitung, Geschäftsführung …
  zustaendigkeiten TEXT DEFAULT '',       -- Freitext: "Rechnungen, Mahnwesen, Kunde XY"
  telefon       TEXT DEFAULT '',          -- dienstliche Durchwahl
  mobil         TEXT DEFAULT '',          -- dienstliches Handy
  email         TEXT DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'aktiv',   -- aktiv | ausgeschieden
  geprueft      INTEGER NOT NULL DEFAULT 0,      -- 1 = Daten von der GF bestätigt
  quelle        TEXT DEFAULT '',          -- Webseite, Taifun, manuell …
  extern_id     TEXT UNIQUE,              -- z. B. Personalnummer aus Taifun
  -- Zugang
  login         TEXT UNIQUE,
  passwort_hash TEXT,
  rolle         TEXT NOT NULL DEFAULT 'mitarbeiter', -- admin | redakteur | mitarbeiter
  zugang_aktiv  INTEGER NOT NULL DEFAULT 0,
  passwort_aendern INTEGER NOT NULL DEFAULT 0,
  erstellt      TEXT NOT NULL DEFAULT (datetime('now')),
  aktualisiert  TEXT NOT NULL DEFAULT (datetime('now')),
  ausgeschieden_am TEXT
);

-- Welche Bereiche darf ein Mitarbeiter abfragen? ("Freigaben")
CREATE TABLE IF NOT EXISTS mitarbeiter_bereiche (
  mitarbeiter_id INTEGER NOT NULL REFERENCES mitarbeiter(id) ON DELETE CASCADE,
  bereich        TEXT NOT NULL REFERENCES bereiche(schluessel) ON DELETE CASCADE,
  PRIMARY KEY (mitarbeiter_id, bereich)
);

CREATE TABLE IF NOT EXISTS sitzungen (
  token          TEXT PRIMARY KEY,
  mitarbeiter_id INTEGER NOT NULL REFERENCES mitarbeiter(id) ON DELETE CASCADE,
  erstellt       TEXT NOT NULL DEFAULT (datetime('now')),
  gueltig_bis    TEXT NOT NULL
);

-- Wissenseinträge = geprüfte Antworten / Abläufe / Regeln (entspricht einer Obsidian-Notiz).
CREATE TABLE IF NOT EXISTS wissen (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  titel          TEXT NOT NULL,
  inhalt         TEXT NOT NULL,           -- Markdown
  kategorie      TEXT NOT NULL DEFAULT 'Allgemein',
  bereich        TEXT NOT NULL DEFAULT 'allgemein' REFERENCES bereiche(schluessel),
  status         TEXT NOT NULL DEFAULT 'entwurf', -- entwurf | freigegeben | archiviert
  tags           TEXT DEFAULT '',
  quelle         TEXT DEFAULT '',
  verantwortlich TEXT DEFAULT '',
  pruefen_bis    TEXT,                    -- Wiedervorlage: wann soll der Eintrag erneut geprüft werden?
  version        INTEGER NOT NULL DEFAULT 1,
  erstellt_von   INTEGER REFERENCES mitarbeiter(id),
  freigegeben_von INTEGER REFERENCES mitarbeiter(id),
  freigegeben_am TEXT,
  erstellt       TEXT NOT NULL DEFAULT (datetime('now')),
  aktualisiert   TEXT NOT NULL DEFAULT (datetime('now')),
  datei_schluessel TEXT UNIQUE            -- Herkunft bei Obsidian-Import (Ordner/Dateiname)
);

CREATE TABLE IF NOT EXISTS wissen_versionen (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  wissen_id  INTEGER NOT NULL REFERENCES wissen(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  titel      TEXT, inhalt TEXT, status TEXT, bereich TEXT,
  geaendert_von INTEGER REFERENCES mitarbeiter(id),
  geaendert_am  TEXT NOT NULL DEFAULT (datetime('now')),
  notiz      TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS dokumente (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  titel         TEXT NOT NULL,
  beschreibung  TEXT DEFAULT '',
  kategorie     TEXT NOT NULL DEFAULT 'Allgemein',   -- Datenblatt, Formular, Vorlage …
  bereich       TEXT NOT NULL DEFAULT 'allgemein' REFERENCES bereiche(schluessel),
  status        TEXT NOT NULL DEFAULT 'entwurf',
  dateiname     TEXT NOT NULL,            -- Originalname
  speichername  TEXT NOT NULL,            -- Name auf der Platte
  mime          TEXT DEFAULT 'application/octet-stream',
  groesse       INTEGER DEFAULT 0,
  text          TEXT DEFAULT '',          -- extrahierter Text für die Suche
  tags          TEXT DEFAULT '',
  hochgeladen_von INTEGER REFERENCES mitarbeiter(id),
  freigegeben_von INTEGER REFERENCES mitarbeiter(id),
  freigegeben_am TEXT,
  erstellt      TEXT NOT NULL DEFAULT (datetime('now')),
  aktualisiert  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Offene Punkte: unbeantwortete Fragen, Korrekturhinweise, Widersprüche, Hinweise aus Synchronisierungen.
CREATE TABLE IF NOT EXISTS fragen (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  typ           TEXT NOT NULL DEFAULT 'frage',   -- frage | korrektur | widerspruch | hinweis
  frage         TEXT NOT NULL,
  kontext       TEXT DEFAULT '',          -- z. B. die falsche Antwort oder betroffener Eintrag
  bereich       TEXT DEFAULT 'allgemein',
  status        TEXT NOT NULL DEFAULT 'offen',   -- offen | beantwortet | erledigt | verworfen
  antwort       TEXT DEFAULT '',
  gestellt_von  INTEGER REFERENCES mitarbeiter(id),
  beantwortet_von INTEGER REFERENCES mitarbeiter(id),
  wissen_id     INTEGER REFERENCES wissen(id) ON DELETE SET NULL,
  anzahl        INTEGER NOT NULL DEFAULT 1,      -- wie oft wurde (ungefähr) dasselbe gefragt
  erstellt      TEXT NOT NULL DEFAULT (datetime('now')),
  beantwortet_am TEXT
);

CREATE TABLE IF NOT EXISTS chat_verlauf (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  mitarbeiter_id INTEGER REFERENCES mitarbeiter(id) ON DELETE SET NULL,
  frage         TEXT NOT NULL,
  antwort       TEXT NOT NULL,
  quellen       TEXT DEFAULT '[]',        -- JSON
  beantwortet   INTEGER NOT NULL DEFAULT 1,
  modus         TEXT DEFAULT 'ki',        -- ki | suche
  bewertung     INTEGER,                  -- 1 = hilfreich, -1 = nicht hilfreich
  frage_id      INTEGER REFERENCES fragen(id) ON DELETE SET NULL,
  erstellt      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS protokoll (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  mitarbeiter_id INTEGER,
  aktion        TEXT NOT NULL,
  details       TEXT DEFAULT '',
  zeit          TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Suchindex: Textstücke aus Wissen, Dokumenten und Telefonbuch.
CREATE VIRTUAL TABLE IF NOT EXISTS suchindex USING fts5(
  titel, text, quelle_typ UNINDEXED, quelle_id UNINDEXED, bereich UNINDEXED, status UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
`);

// ---------------------------------------------------------------------------
// Taifun-Daten (werden von n8n über /api/schnittstelle/* geliefert, nie im Chat verändert)
// ---------------------------------------------------------------------------
db.exec(`
CREATE TABLE IF NOT EXISTS termine (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  extern_id     TEXT UNIQUE,              -- Termin-ID aus Taifun (bei mehreren Monteuren: ID#Personalnummer)
  mitarbeiter_id INTEGER REFERENCES mitarbeiter(id) ON DELETE CASCADE,
  beginn        TEXT NOT NULL,            -- Ortszeit Köln, "JJJJ-MM-TTTHH:MM"
  ende          TEXT,
  ganztags      INTEGER NOT NULL DEFAULT 0,
  titel         TEXT DEFAULT '',
  kunde         TEXT DEFAULT '',
  adresse       TEXT DEFAULT '',
  ansprechpartner TEXT DEFAULT '',
  telefon       TEXT DEFAULT '',
  auftrag       TEXT DEFAULT '',          -- Auftrags-/Belegnummer
  art           TEXT DEFAULT '',          -- Wartung, Montage, Störung, Besichtigung …
  notiz         TEXT DEFAULT '',
  quelle        TEXT NOT NULL DEFAULT 'taifun',
  aktualisiert  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS termine_zeit ON termine (beginn);

-- Abwesenheiten: Grund wird bewusst nur grob gespeichert (urlaub | abwesend | schulung | homeoffice).
-- Krankheit wird NIE als solche gespeichert oder angezeigt, sondern nur als "abwesend".
CREATE TABLE IF NOT EXISTS abwesenheiten (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  extern_id     TEXT UNIQUE,
  mitarbeiter_id INTEGER NOT NULL REFERENCES mitarbeiter(id) ON DELETE CASCADE,
  von           TEXT NOT NULL,            -- JJJJ-MM-TT
  bis           TEXT NOT NULL,
  art           TEXT NOT NULL DEFAULT 'abwesend',
  vertretung_id INTEGER REFERENCES mitarbeiter(id) ON DELETE SET NULL,
  quelle        TEXT NOT NULL DEFAULT 'taifun',
  aktualisiert  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kunden (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  extern_id     TEXT UNIQUE,              -- Kundennummer aus Taifun
  name          TEXT NOT NULL,
  strasse       TEXT DEFAULT '', plz TEXT DEFAULT '', ort TEXT DEFAULT '',
  telefon       TEXT DEFAULT '', email TEXT DEFAULT '', ansprechpartner TEXT DEFAULT '',
  notiz         TEXT DEFAULT '',
  quelle        TEXT NOT NULL DEFAULT 'taifun',
  aktualisiert  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS angebote (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  extern_id     TEXT UNIQUE,
  nummer        TEXT DEFAULT '',
  kunde_id      INTEGER REFERENCES kunden(id) ON DELETE SET NULL,
  kunde_name    TEXT DEFAULT '',
  titel         TEXT DEFAULT '',
  datum         TEXT DEFAULT '',
  betrag_netto  REAL,
  status        TEXT DEFAULT '',          -- offen, angenommen, abgelehnt …
  bearbeiter    TEXT DEFAULT '',
  quelle        TEXT NOT NULL DEFAULT 'taifun',
  aktualisiert  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- "Erstelle mir ein Angebot für …" – wird an n8n/Taifun übergeben, Rückmeldung kommt über die Schnittstelle.
CREATE TABLE IF NOT EXISTS angebotsanfragen (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kunde_id      INTEGER REFERENCES kunden(id) ON DELETE SET NULL,
  kunde_text    TEXT DEFAULT '',
  beschreibung  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'neu',  -- neu | in_arbeit | erstellt | abgelehnt
  erstellt_von  INTEGER REFERENCES mitarbeiter(id) ON DELETE SET NULL,
  taifun_nummer TEXT DEFAULT '',
  rueckmeldung  TEXT DEFAULT '',
  erstellt      TEXT NOT NULL DEFAULT (datetime('now')),
  aktualisiert  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Rechte für Taifun-Daten (zusätzlich zu den Bereichen): termine_alle, abwesenheiten, kunden, angebote …
CREATE TABLE IF NOT EXISTS mitarbeiter_rechte (
  mitarbeiter_id INTEGER NOT NULL REFERENCES mitarbeiter(id) ON DELETE CASCADE,
  recht          TEXT NOT NULL,
  PRIMARY KEY (mitarbeiter_id, recht)
);

CREATE TABLE IF NOT EXISTS abgleiche (
  typ    TEXT PRIMARY KEY,                -- mitarbeiter, termine, abwesenheiten, kunden, angebote
  zeit   TEXT NOT NULL,
  anzahl INTEGER NOT NULL DEFAULT 0,
  quelle TEXT DEFAULT ''
);
`);
// Spalten, die nach der ersten Version dazugekommen sind (bestehende Datenbanken ergänzen)
const spalten = db.prepare('PRAGMA table_info(mitarbeiter)').all().map((s) => s.name);
if (!spalten.includes('vertretung_id')) db.exec('ALTER TABLE mitarbeiter ADD COLUMN vertretung_id INTEGER REFERENCES mitarbeiter(id) ON DELETE SET NULL');

export function protokolliere(mitarbeiterId, aktion, details = '') {
  db.prepare('INSERT INTO protokoll (mitarbeiter_id, aktion, details) VALUES (?, ?, ?)')
    .run(mitarbeiterId ?? null, aktion, typeof details === 'string' ? details : JSON.stringify(details));
}

/** Führt fn in einer Transaktion aus. */
export function transaktion(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
