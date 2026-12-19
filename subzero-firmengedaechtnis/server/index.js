// SUB ZERO Firmengedächtnis – Webserver
// Start: npm start  →  http://localhost:3000
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import JSZip from 'jszip';
import { db, UPLOAD_DIR, ROOT, protokolliere, transaktion } from './db.js';
import {
  sitzungLaden, nurAngemeldet, nurRolle, nurApiSchluessel, erstelleSitzung, beendeSitzung, pruefePasswort, hashePasswort,
  zufallsPasswort, darfSehen, bereicheVon, loginGesperrt, merkeFehlversuch, loescheFehlversuche,
} from './auth.js';
import { suche, indexiereWissen, indexiereDokument, indexiereMitarbeiter, normalisiere } from './suche.js';
import { beantworte, KI_INFO } from './ki.js';
import { textAusDatei, importiereNotiz, wissenAlsMarkdown, leseCsv, gleicheMitarbeiterAb } from './importer.js';
import { erstbefuellungNoetig, erstbefuellung } from './seed.js';
import { starteAutomatischeSicherung } from './sicherung.js';
import {
  RECHTE, rechteVon, setzeRechte, beantworteLive, angebotsanfrage, gleicheTermineAb, gleicheAbwesenheitenAb, gleicheKundenAb,
  gleicheAngeboteAb, setzeVertretungen, abgleichStatus, erzeugeDemoDaten, demoDatenAuffrischen,
} from './taifun.js';

if (await erstbefuellungNoetig()) await erstbefuellung();
demoDatenAuffrischen();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
  });
  next();
});
app.use(express.json({ limit: '5mb' }));
app.use(sitzungLaden);

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 50 * 1024 * 1024, files: 200 },
});
// multer liefert Dateinamen als latin1 – in UTF-8 umwandeln (Umlaute!)
const utf8Name = (n) => Buffer.from(n, 'latin1').toString('utf8');

const istRedaktion = (req) => ['admin', 'redakteur'].includes(req.nutzer?.rolle);
const istAdmin = (req) => req.nutzer?.rolle === 'admin';
const BITTE_ERGAENZEN = /\[BITTE ERG(Ä|AE)NZEN/i;

// ---------- Benachrichtigung der Geschäftsführung (optional über n8n) ----------
function benachrichtige(ereignis, daten) {
  const url = process.env.N8N_WEBHOOK_URL;
  if (!url) return;
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ereignis, zeit: new Date().toISOString(), app: process.env.APP_URL || '', ...daten }),
  }).catch((e) => console.warn('[Benachrichtigung] fehlgeschlagen:', e.message));
}

/** Legt eine offene Frage an oder zählt eine bereits offene, gleichlautende Frage hoch. */
function offeneFrage({ typ = 'frage', frage, kontext = '', bereich = 'allgemein', nutzerId }) {
  const norm = normalisiere(frage);
  const gleich = db.prepare(`SELECT id, frage FROM fragen WHERE status = 'offen' AND typ = ?`).all(typ)
    .find((f) => normalisiere(f.frage) === norm);
  if (gleich) {
    db.prepare('UPDATE fragen SET anzahl = anzahl + 1 WHERE id = ?').run(gleich.id);
    return gleich.id;
  }
  const id = Number(db.prepare('INSERT INTO fragen (typ, frage, kontext, bereich, gestellt_von) VALUES (?, ?, ?, ?, ?)')
    .run(typ, frage, kontext, bereich, nutzerId ?? null).lastInsertRowid);
  const n = db.prepare('SELECT vorname, nachname FROM mitarbeiter WHERE id = ?').get(nutzerId ?? -1);
  benachrichtige('neue_offene_frage', { id, typ, frage, kontext, von: n ? `${n.vorname} ${n.nachname}` : '' });
  return id;
}

// =====================================================================
// Anmeldung
// =====================================================================
app.post('/api/anmelden', (req, res) => {
  const login = String(req.body?.login || '').trim().toLowerCase();
  const passwort = String(req.body?.passwort || '');
  if (loginGesperrt(login)) return res.status(429).json({ fehler: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.' });
  const m = db.prepare(`SELECT * FROM mitarbeiter WHERE lower(login) = ? AND zugang_aktiv = 1 AND status = 'aktiv'`).get(login);
  if (!m || !pruefePasswort(passwort, m.passwort_hash)) {
    merkeFehlversuch(login);
    return res.status(401).json({ fehler: 'Login oder Passwort falsch.' });
  }
  loescheFehlversuche(login);
  erstelleSitzung(res, m.id);
  protokolliere(m.id, 'anmeldung');
  res.json({ ok: true });
});

app.post('/api/abmelden', (req, res) => {
  beendeSitzung(req, res);
  res.json({ ok: true });
});

app.get('/api/ich', (req, res) => {
  if (!req.nutzer) return res.json({ angemeldet: false });
  const n = req.nutzer;
  const offen = istAdmin(req) ? db.prepare(`SELECT COUNT(*) AS n FROM fragen WHERE status = 'offen'`).get().n : 0;
  const entwuerfe = istAdmin(req)
    ? db.prepare(`SELECT (SELECT COUNT(*) FROM wissen WHERE status='entwurf') + (SELECT COUNT(*) FROM dokumente WHERE status='entwurf') AS n`).get().n
    : 0;
  const neueAntworten = db.prepare(`SELECT COUNT(*) AS n FROM fragen WHERE gestellt_von = ? AND status = 'beantwortet' AND beantwortet_am > datetime('now', '-7 days')`).get(n.id).n;
  res.json({
    angemeldet: true,
    id: n.id, name: `${n.vorname} ${n.nachname}`, vorname: n.vorname, rolle: n.rolle,
    passwort_aendern: Boolean(n.passwort_aendern),
    bereiche: db.prepare(`SELECT * FROM bereiche WHERE schluessel IN (${req.bereiche.map(() => '?').join(',')})`).all(...req.bereiche),
    rechte: rechteVon(n), ki: KI_INFO(), offene_punkte: offen, entwuerfe, neue_antworten: neueAntworten,
  });
});

app.post('/api/passwort', nurAngemeldet, (req, res) => {
  const { alt, neu } = req.body || {};
  if (!pruefePasswort(alt, req.nutzer.passwort_hash)) return res.status(400).json({ fehler: 'Das bisherige Passwort stimmt nicht.' });
  if (String(neu || '').length < 8) return res.status(400).json({ fehler: 'Das neue Passwort muss mindestens 8 Zeichen haben.' });
  db.prepare('UPDATE mitarbeiter SET passwort_hash = ?, passwort_aendern = 0 WHERE id = ?').run(hashePasswort(neu), req.nutzer.id);
  protokolliere(req.nutzer.id, 'passwort_geaendert');
  res.json({ ok: true });
});

// =====================================================================
// Chat
// =====================================================================
function quelleFuerAnzeige(t, nr) {
  const auszug = t.text.length > 300 ? t.text.slice(0, 300).replace(/\s+\S*$/, '') + ' …' : t.text;
  const q = { nr, typ: t.quelle_typ, id: t.quelle_id, titel: t.titel, auszug };
  if (t.quelle_typ === 'dokument') {
    const d = db.prepare('SELECT dateiname FROM dokumente WHERE id = ?').get(t.quelle_id);
    q.dateiname = d?.dateiname;
  }
  return q;
}

app.post('/api/chat', nurAngemeldet, async (req, res) => {
  const frage = String(req.body?.frage || '').trim().slice(0, 2000);
  if (!frage) return res.status(400).json({ fehler: 'Bitte eine Frage eingeben.' });

  // Live-Fragen (Termine, Urlaub, Büro, Vertretung, Angebote, Kunden) direkt aus den Taifun-Daten beantworten
  const live = beantworteLive(frage, req.nutzer);
  if (live) {
    const liveId = Number(db.prepare(`INSERT INTO chat_verlauf (mitarbeiter_id, frage, antwort, quellen, beantwortet, modus) VALUES (?,?,?,'[]',1,'taifun')`)
      .run(req.nutzer.id, frage, live.text).lastInsertRowid);
    if (live.angebotsanfrage) benachrichtige('angebotsanfrage', { anfrage: angebotsanfrage(live.angebotsanfrage) });
    return res.json({ id: liveId, antwort: live.text, beantwortet: true, quellen: [], modus: 'taifun', hinweis: null });
  }

  // Kurzer Verlauf (letzte 30 Minuten) für Rückfragen wie „und seine Handynummer?“
  const verlauf = db.prepare(`SELECT frage, antwort FROM chat_verlauf WHERE mitarbeiter_id = ? AND erstellt > datetime('now', '-30 minutes')
    ORDER BY id DESC LIMIT 3`).all(req.nutzer.id).reverse();
  let treffer = suche(frage, { bereiche: req.bereiche, limit: 8 });
  if (verlauf.length && treffer.length < 3) {
    // Rückfrage ohne eigene Stichworte: mit der vorigen Frage zusammen suchen
    const zusatz = suche(`${verlauf.at(-1).frage} ${frage}`, { bereiche: req.bereiche, limit: 6 });
    const schon = new Set(treffer.map((t) => t.rowid));
    treffer = [...treffer, ...zusatz.filter((t) => !schon.has(t.rowid))].slice(0, 8);
  }

  const ergebnis = await beantworte(frage, treffer, verlauf, req.nutzer.vorname);
  const quellen = ergebnis.quellen.map((nr) => quelleFuerAnzeige(treffer[nr - 1], nr));

  let frageId = null;
  if (!ergebnis.beantwortet) {
    frageId = offeneFrage({ frage, nutzerId: req.nutzer.id, kontext: treffer.length ? `Gefundene, aber unpassende Quellen: ${treffer.slice(0, 3).map((t) => t.titel).join('; ')}` : '' });
  }
  if (ergebnis.widerspruch) {
    offeneFrage({ typ: 'widerspruch', frage: `Widerspruch entdeckt bei: ${frage}`, kontext: ergebnis.widerspruch_text, nutzerId: req.nutzer.id });
  }
  const chatId = Number(db.prepare(`INSERT INTO chat_verlauf (mitarbeiter_id, frage, antwort, quellen, beantwortet, modus, frage_id) VALUES (?,?,?,?,?,?,?)`)
    .run(req.nutzer.id, frage, ergebnis.antwort, JSON.stringify(quellen.map((q) => ({ typ: q.typ, id: q.id, titel: q.titel }))),
      ergebnis.beantwortet ? 1 : 0, ergebnis.modus, frageId).lastInsertRowid);

  res.json({ id: chatId, antwort: ergebnis.antwort, beantwortet: ergebnis.beantwortet, quellen, frage_id: frageId, modus: ergebnis.modus, hinweis: ergebnis.hinweis || null });
});

app.post('/api/chat/:id/bewertung', nurAngemeldet, (req, res) => {
  const wert = Number(req.body?.wert) > 0 ? 1 : -1;
  db.prepare('UPDATE chat_verlauf SET bewertung = ? WHERE id = ? AND mitarbeiter_id = ?').run(wert, req.params.id, req.nutzer.id);
  res.json({ ok: true });
});

/** „Antwort hilft nicht“ → Frage an die Geschäftsführung weiterleiten. */
app.post('/api/chat/:id/weiterleiten', nurAngemeldet, (req, res) => {
  const c = db.prepare('SELECT * FROM chat_verlauf WHERE id = ? AND mitarbeiter_id = ?').get(req.params.id, req.nutzer.id);
  if (!c) return res.status(404).json({ fehler: 'Nicht gefunden.' });
  const id = offeneFrage({ frage: c.frage, kontext: `Antwort des Chatbots half nicht weiter. ${req.body?.notiz || ''}\n\nBisherige Antwort:\n${c.antwort}`, nutzerId: req.nutzer.id });
  db.prepare('UPDATE chat_verlauf SET frage_id = ?, bewertung = -1 WHERE id = ?').run(id, c.id);
  res.json({ ok: true, frage_id: id });
});

/** Fehler melden: landet als Korrekturhinweis bei der GF – ändert NIE direkt das Wissen. */
app.post('/api/korrektur', nurAngemeldet, (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ fehler: 'Bitte kurz beschreiben, was nicht stimmt.' });
  let kontext = '';
  let wissenId = null;
  if (req.body?.chat_id) {
    const c = db.prepare('SELECT * FROM chat_verlauf WHERE id = ? AND mitarbeiter_id = ?').get(req.body.chat_id, req.nutzer.id);
    if (c) kontext = `Frage: ${c.frage}\n\nAntwort des Chatbots:\n${c.antwort}\n\nQuellen: ${JSON.parse(c.quellen).map((q) => q.titel).join('; ')}`;
  }
  if (req.body?.wissen_id) {
    const w = db.prepare('SELECT id, titel, bereich, status FROM wissen WHERE id = ?').get(req.body.wissen_id);
    if (w && darfSehen(req, w.bereich, w.status)) { wissenId = w.id; kontext += `\nBetroffener Eintrag: ${w.titel}`; }
  }
  const id = offeneFrage({ typ: 'korrektur', frage: text, kontext, nutzerId: req.nutzer.id });
  if (wissenId) db.prepare('UPDATE fragen SET wissen_id = ? WHERE id = ?').run(wissenId, id);
  res.json({ ok: true, id });
});

app.get('/api/meine-angebotsanfragen', nurAngemeldet, (req, res) => {
  res.json(db.prepare(`SELECT a.id, a.kunde_text, a.beschreibung, a.status, a.taifun_nummer, a.rueckmeldung, a.erstellt, a.aktualisiert
    FROM angebotsanfragen a WHERE a.erstellt_von = ? ORDER BY a.id DESC LIMIT 50`).all(req.nutzer.id));
});

app.get('/api/meine-fragen', nurAngemeldet, (req, res) => {
  res.json(db.prepare(`SELECT id, typ, frage, status, antwort, wissen_id, erstellt, beantwortet_am FROM fragen
    WHERE gestellt_von = ? ORDER BY id DESC LIMIT 100`).all(req.nutzer.id));
});

// =====================================================================
// Wissen
// =====================================================================
function sichtbarFilter(req, tabelle = '') {
  const p = tabelle ? `${tabelle}.` : '';
  const bereiche = req.bereiche.map(() => '?').join(',');
  const status = istRedaktion(req) ? `${p}status IN ('freigegeben','entwurf')` : `${p}status = 'freigegeben'`;
  return { sql: `${p}bereich IN (${bereiche}) AND ${status}`, werte: req.bereiche };
}

app.get('/api/wissen', nurAngemeldet, (req, res) => {
  const f = sichtbarFilter(req);
  let sql = `SELECT id, titel, kategorie, bereich, status, tags, aktualisiert, substr(inhalt, 1, 220) AS vorschau FROM wissen WHERE ${f.sql}`;
  const werte = [...f.werte];
  if (req.query.kategorie) { sql += ' AND kategorie = ?'; werte.push(req.query.kategorie); }
  let liste = db.prepare(sql + ' ORDER BY kategorie, titel').all(...werte);
  if (req.query.q) {
    const ids = new Set(suche(req.query.q, { bereiche: req.bereiche, nurFreigegeben: !istRedaktion(req), limit: 50, typen: ['wissen'] }).map((t) => t.quelle_id));
    const q = normalisiere(req.query.q);
    liste = liste.filter((w) => ids.has(w.id) || normalisiere(w.titel).includes(q));
  }
  res.json(liste);
});

app.get('/api/wissen/:id', nurAngemeldet, (req, res) => {
  const w = db.prepare(`SELECT w.*, f.vorname || ' ' || f.nachname AS freigegeben_von_name FROM wissen w
    LEFT JOIN mitarbeiter f ON f.id = w.freigegeben_von WHERE w.id = ?`).get(req.params.id);
  if (!w || !darfSehen(req, w.bereich, w.status) || w.status === 'archiviert' && !istAdmin(req)) return res.status(404).json({ fehler: 'Nicht gefunden oder keine Berechtigung.' });
  res.json(w);
});

app.get('/api/wissen/:id/markdown', nurAngemeldet, (req, res) => {
  const w = db.prepare('SELECT * FROM wissen WHERE id = ?').get(req.params.id);
  if (!w || !darfSehen(req, w.bereich, w.status)) return res.status(404).json({ fehler: 'Nicht gefunden.' });
  const name = `${w.titel.replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.md`;
  res.set('Content-Type', 'text/markdown; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(wissenAlsMarkdown(w));
});

app.get('/api/wissen/:id/versionen', nurRolle('admin', 'redakteur'), (req, res) => {
  res.json(db.prepare(`SELECT v.*, m.vorname || ' ' || m.nachname AS von FROM wissen_versionen v LEFT JOIN mitarbeiter m ON m.id = v.geaendert_von
    WHERE wissen_id = ? ORDER BY version DESC`).all(req.params.id));
});

function pruefeBereich(req, bereich) {
  return db.prepare('SELECT 1 FROM bereiche WHERE schluessel = ?').get(bereich) && (istAdmin(req) || req.bereiche.includes(bereich));
}

/** Neuer Eintrag: Redakteure erzeugen immer Entwürfe, nur die GF kann direkt freigeben. */
app.post('/api/wissen', nurRolle('admin', 'redakteur'), (req, res) => {
  const b = req.body || {};
  if (!b.titel?.trim() || !b.inhalt?.trim()) return res.status(400).json({ fehler: 'Titel und Inhalt sind Pflicht.' });
  const bereich = b.bereich || 'allgemein';
  if (!pruefeBereich(req, bereich)) return res.status(400).json({ fehler: 'Unbekannter oder nicht erlaubter Bereich.' });
  let status = istAdmin(req) && b.freigeben ? 'freigegeben' : 'entwurf';
  if (status === 'freigegeben' && BITTE_ERGAENZEN.test(b.inhalt)) status = 'entwurf';
  const id = Number(db.prepare(`INSERT INTO wissen (titel, inhalt, kategorie, bereich, status, tags, quelle, verantwortlich, pruefen_bis, erstellt_von,
    freigegeben_von, freigegeben_am) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    b.titel.trim(), b.inhalt.trim(), b.kategorie || 'Allgemein', bereich, status, b.tags || '', b.quelle || `Eingetragen von ${req.nutzer.vorname} ${req.nutzer.nachname}`,
    b.verantwortlich || `${req.nutzer.vorname} ${req.nutzer.nachname}`, b.pruefen_bis || null, req.nutzer.id,
    status === 'freigegeben' ? req.nutzer.id : null, status === 'freigegeben' ? new Date().toISOString() : null).lastInsertRowid);
  indexiereWissen(id);
  protokolliere(req.nutzer.id, 'wissen_angelegt', { id, status });
  if (status === 'entwurf' && !istAdmin(req)) benachrichtige('neuer_entwurf', { id, titel: b.titel, von: `${req.nutzer.vorname} ${req.nutzer.nachname}` });
  res.json({ id, status });
});

app.put('/api/wissen/:id', nurRolle('admin', 'redakteur'), (req, res) => {
  const w = db.prepare('SELECT * FROM wissen WHERE id = ?').get(req.params.id);
  if (!w || !darfSehen(req, w.bereich, w.status)) return res.status(404).json({ fehler: 'Nicht gefunden.' });
  const b = req.body || {};
  const bereich = b.bereich || w.bereich;
  if (!pruefeBereich(req, bereich)) return res.status(400).json({ fehler: 'Unbekannter oder nicht erlaubter Bereich.' });
  const neu = { titel: b.titel ?? w.titel, inhalt: b.inhalt ?? w.inhalt, kategorie: b.kategorie ?? w.kategorie, tags: b.tags ?? w.tags, quelle: b.quelle ?? w.quelle,
    verantwortlich: b.verantwortlich ?? w.verantwortlich, pruefen_bis: b.pruefen_bis ?? w.pruefen_bis };
  // Jede Änderung durch Redakteure macht den Eintrag wieder zum Entwurf → GF muss erneut freigeben.
  let status = istAdmin(req) ? (b.freigeben ? 'freigegeben' : b.freigeben === false ? 'entwurf' : w.status) : 'entwurf';
  if (status === 'freigegeben' && BITTE_ERGAENZEN.test(neu.inhalt)) {
    return res.status(400).json({ fehler: 'Der Eintrag enthält noch Platzhalter „[BITTE ERGÄNZEN]“. Bitte zuerst ausfüllen oder entfernen.' });
  }
  transaktion(() => {
    db.prepare(`INSERT INTO wissen_versionen (wissen_id, version, titel, inhalt, status, bereich, geaendert_von, notiz) VALUES (?,?,?,?,?,?,?,?)`)
      .run(w.id, w.version, w.titel, w.inhalt, w.status, w.bereich, req.nutzer.id, String(b.notiz || ''));
    db.prepare(`UPDATE wissen SET titel=?, inhalt=?, kategorie=?, bereich=?, tags=?, quelle=?, verantwortlich=?, pruefen_bis=?, status=?, version=version+1,
      aktualisiert=datetime('now'),
      freigegeben_von = CASE WHEN ? = 'freigegeben' THEN COALESCE(CASE WHEN status='freigegeben' THEN freigegeben_von END, ?) ELSE NULL END,
      freigegeben_am = CASE WHEN ? = 'freigegeben' THEN COALESCE(CASE WHEN status='freigegeben' THEN freigegeben_am END, datetime('now')) ELSE NULL END
      WHERE id = ?`).run(neu.titel, neu.inhalt, neu.kategorie, bereich, neu.tags, neu.quelle, neu.verantwortlich, neu.pruefen_bis, status,
      status, req.nutzer.id, status, w.id);
  });
  indexiereWissen(w.id);
  protokolliere(req.nutzer.id, 'wissen_geaendert', { id: w.id, status });
  res.json({ ok: true, status });
});

app.post('/api/wissen/:id/freigeben', nurRolle('admin'), (req, res) => {
  const w = db.prepare('SELECT * FROM wissen WHERE id = ?').get(req.params.id);
  if (!w) return res.status(404).json({ fehler: 'Nicht gefunden.' });
  if (BITTE_ERGAENZEN.test(w.inhalt)) return res.status(400).json({ fehler: 'Der Eintrag enthält noch Platzhalter „[BITTE ERGÄNZEN]“. Bitte zuerst bearbeiten.' });
  db.prepare(`UPDATE wissen SET status='freigegeben', freigegeben_von=?, freigegeben_am=datetime('now'), aktualisiert=datetime('now') WHERE id=?`).run(req.nutzer.id, w.id);
  indexiereWissen(w.id);
  protokolliere(req.nutzer.id, 'wissen_freigegeben', { id: w.id });
  res.json({ ok: true });
});

app.post('/api/wissen/:id/archivieren', nurRolle('admin'), (req, res) => {
  db.prepare(`UPDATE wissen SET status='archiviert', aktualisiert=datetime('now') WHERE id=?`).run(req.params.id);
  indexiereWissen(Number(req.params.id));
  protokolliere(req.nutzer.id, 'wissen_archiviert', { id: req.params.id });
  res.json({ ok: true });
});

// =====================================================================
// Dokumente
// =====================================================================
app.get('/api/dokumente', nurAngemeldet, (req, res) => {
  const f = sichtbarFilter(req);
  let liste = db.prepare(`SELECT id, titel, beschreibung, kategorie, bereich, status, dateiname, mime, groesse, tags, aktualisiert,
    length(text) > 0 AS durchsuchbar FROM dokumente WHERE ${f.sql} ORDER BY kategorie, titel`).all(...f.werte);
  if (req.query.kategorie) liste = liste.filter((d) => d.kategorie === req.query.kategorie);
  if (req.query.q) {
    const ids = new Set(suche(req.query.q, { bereiche: req.bereiche, nurFreigegeben: !istRedaktion(req), limit: 50, typen: ['dokument'] }).map((t) => t.quelle_id));
    const q = normalisiere(req.query.q);
    liste = liste.filter((d) => ids.has(d.id) || normalisiere(`${d.titel} ${d.dateiname} ${d.tags}`).includes(q));
  }
  res.json(liste);
});

app.get('/api/dokumente/:id/download', nurAngemeldet, (req, res) => {
  const d = db.prepare('SELECT * FROM dokumente WHERE id = ?').get(req.params.id);
  if (!d || !darfSehen(req, d.bereich, d.status)) return res.status(404).json({ fehler: 'Nicht gefunden oder keine Berechtigung.' });
  const datei = path.join(UPLOAD_DIR, path.basename(d.speichername));
  if (!fs.existsSync(datei)) return res.status(404).json({ fehler: 'Datei fehlt auf dem Server.' });
  protokolliere(req.nutzer.id, 'dokument_download', { id: d.id });
  const inline = req.query.ansehen === '1' && /^(application\/pdf|image\/|text\/plain)/.test(d.mime);
  res.set('Content-Type', d.mime || 'application/octet-stream');
  res.set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(d.dateiname)}`);
  res.sendFile(datei);
});

app.post('/api/dokumente', nurRolle('admin', 'redakteur'), upload.array('dateien', 50), async (req, res) => {
  const b = req.body || {};
  const bereich = b.bereich || 'allgemein';
  if (!req.files?.length) return res.status(400).json({ fehler: 'Bitte mindestens eine Datei auswählen.' });
  if (!pruefeBereich(req, bereich)) {
    for (const f of req.files) fs.rmSync(f.path, { force: true });
    return res.status(400).json({ fehler: 'Unbekannter oder nicht erlaubter Bereich.' });
  }
  const status = istAdmin(req) && b.freigeben === '1' ? 'freigegeben' : 'entwurf';
  const ergebnis = [];
  for (const f of req.files) {
    const name = utf8Name(f.originalname);
    const text = await textAusDatei(f.path, f.mimetype, name);
    const titel = req.files.length === 1 && b.titel ? b.titel : name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    const id = Number(db.prepare(`INSERT INTO dokumente (titel, beschreibung, kategorie, bereich, status, dateiname, speichername, mime, groesse, text, tags,
      hochgeladen_von, freigegeben_von, freigegeben_am) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      titel, b.beschreibung || '', b.kategorie || 'Allgemein', bereich, status, name, path.basename(f.path), f.mimetype, f.size, text, b.tags || '',
      req.nutzer.id, status === 'freigegeben' ? req.nutzer.id : null, status === 'freigegeben' ? new Date().toISOString() : null).lastInsertRowid);
    indexiereDokument(id);
    ergebnis.push({ id, titel, status, durchsuchbar: text.length > 0 });
  }
  protokolliere(req.nutzer.id, 'dokumente_hochgeladen', { anzahl: ergebnis.length, status });
  if (status === 'entwurf' && !istAdmin(req)) benachrichtige('neue_dokumente', { anzahl: ergebnis.length, von: `${req.nutzer.vorname} ${req.nutzer.nachname}` });
  res.json(ergebnis);
});

app.put('/api/dokumente/:id', nurRolle('admin'), (req, res) => {
  const d = db.prepare('SELECT * FROM dokumente WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ fehler: 'Nicht gefunden.' });
  const b = req.body || {};
  if (b.bereich && !pruefeBereich(req, b.bereich)) return res.status(400).json({ fehler: 'Unbekannter Bereich.' });
  db.prepare(`UPDATE dokumente SET titel=?, beschreibung=?, kategorie=?, bereich=?, tags=?, aktualisiert=datetime('now') WHERE id=?`)
    .run(b.titel ?? d.titel, b.beschreibung ?? d.beschreibung, b.kategorie ?? d.kategorie, b.bereich ?? d.bereich, b.tags ?? d.tags, d.id);
  indexiereDokument(d.id);
  res.json({ ok: true });
});

for (const [aktion, status] of [['freigeben', 'freigegeben'], ['archivieren', 'archiviert']]) {
  app.post(`/api/dokumente/:id/${aktion}`, nurRolle('admin'), (req, res) => {
    db.prepare(`UPDATE dokumente SET status=?, freigegeben_von=CASE WHEN ?='freigegeben' THEN ? ELSE freigegeben_von END,
      freigegeben_am=CASE WHEN ?='freigegeben' THEN datetime('now') ELSE freigegeben_am END, aktualisiert=datetime('now') WHERE id=?`)
      .run(status, status, req.nutzer.id, status, req.params.id);
    indexiereDokument(Number(req.params.id));
    protokolliere(req.nutzer.id, `dokument_${aktion}`, { id: req.params.id });
    res.json({ ok: true });
  });
}

// =====================================================================
// Telefonbuch
// =====================================================================
app.get('/api/team', nurAngemeldet, (req, res) => {
  const liste = db.prepare(`SELECT id, vorname, nachname, position, abteilung, zustaendigkeiten, telefon, mobil, email, geprueft
    FROM mitarbeiter WHERE status = 'aktiv' ORDER BY
    CASE abteilung WHEN 'Geschäftsführung' THEN 0 WHEN 'Büro' THEN 1 WHEN 'Projektleitung' THEN 2 ELSE 3 END, nachname, vorname`).all();
  const q = normalisiere(req.query.q || '');
  res.json(q ? liste.filter((m) => normalisiere(Object.values(m).join(' ')).includes(q)) : liste);
});

// =====================================================================
// Verwaltung (nur Geschäftsführung)
// =====================================================================
const admin = express.Router();
admin.use(nurRolle('admin'));

admin.get('/uebersicht', (_req, res) => {
  const z = (sql) => db.prepare(sql).get().n;
  res.json({
    offene_fragen: z(`SELECT COUNT(*) n FROM fragen WHERE status='offen'`),
    entwuerfe: z(`SELECT (SELECT COUNT(*) FROM wissen WHERE status='entwurf') + (SELECT COUNT(*) FROM dokumente WHERE status='entwurf') n`),
    wissen: z(`SELECT COUNT(*) n FROM wissen WHERE status='freigegeben'`),
    dokumente: z(`SELECT COUNT(*) n FROM dokumente WHERE status='freigegeben'`),
    mitarbeiter: z(`SELECT COUNT(*) n FROM mitarbeiter WHERE status='aktiv'`),
    ungeprueft: z(`SELECT COUNT(*) n FROM mitarbeiter WHERE status='aktiv' AND geprueft=0`),
    zugaenge: z(`SELECT COUNT(*) n FROM mitarbeiter WHERE status='aktiv' AND zugang_aktiv=1`),
    fragen_7_tage: z(`SELECT COUNT(*) n FROM chat_verlauf WHERE erstellt > datetime('now','-7 days')`),
    beantwortet_7_tage: z(`SELECT COUNT(*) n FROM chat_verlauf WHERE erstellt > datetime('now','-7 days') AND beantwortet=1`),
    hilfreich: z(`SELECT COUNT(*) n FROM chat_verlauf WHERE bewertung = 1`),
    nicht_hilfreich: z(`SELECT COUNT(*) n FROM chat_verlauf WHERE bewertung = -1`),
    wiedervorlage: db.prepare(`SELECT id, titel, pruefen_bis FROM wissen WHERE status='freigegeben' AND pruefen_bis IS NOT NULL AND pruefen_bis <= date('now','+14 days') ORDER BY pruefen_bis`).all(),
    ki: KI_INFO(),
  });
});

admin.get('/fragen', (req, res) => {
  const status = req.query.status || 'offen';
  res.json(db.prepare(`SELECT f.*, m.vorname || ' ' || m.nachname AS von FROM fragen f LEFT JOIN mitarbeiter m ON m.id = f.gestellt_von
    WHERE f.status = ? ORDER BY CASE f.typ WHEN 'widerspruch' THEN 0 WHEN 'korrektur' THEN 1 WHEN 'frage' THEN 2 ELSE 3 END, f.anzahl DESC, f.id DESC LIMIT 300`).all(status));
});

/** Frage beantworten – optional sofort als freigegebenes Wissen speichern („ins Gedächtnis übernehmen“). */
admin.post('/fragen/:id/antworten', (req, res) => {
  const f = db.prepare('SELECT * FROM fragen WHERE id = ?').get(req.params.id);
  if (!f) return res.status(404).json({ fehler: 'Nicht gefunden.' });
  const b = req.body || {};
  const antwort = String(b.antwort || '').trim();
  if (!antwort) return res.status(400).json({ fehler: 'Bitte eine Antwort eingeben.' });
  let wissenId = f.wissen_id;
  transaktion(() => {
    if (b.als_wissen) {
      const bereich = b.bereich || f.bereich || 'allgemein';
      if (!pruefeBereich(req, bereich)) throw Object.assign(new Error('Unbekannter Bereich.'), { status: 400 });
      if (b.wissen_id) {
        // Antwort an bestehenden Eintrag anhängen
        const w = db.prepare('SELECT * FROM wissen WHERE id = ?').get(b.wissen_id);
        if (!w) throw Object.assign(new Error('Eintrag nicht gefunden.'), { status: 400 });
        db.prepare(`INSERT INTO wissen_versionen (wissen_id, version, titel, inhalt, status, bereich, geaendert_von, notiz) VALUES (?,?,?,?,?,?,?,?)`)
          .run(w.id, w.version, w.titel, w.inhalt, w.status, w.bereich, req.nutzer.id, `Ergänzt aus offener Frage #${f.id}`);
        db.prepare(`UPDATE wissen SET inhalt = inhalt || ?, version = version + 1, aktualisiert = datetime('now') WHERE id = ?`)
          .run(`\n\n## ${b.titel || f.frage}\n${antwort}`, w.id);
        wissenId = w.id;
      } else {
        wissenId = Number(db.prepare(`INSERT INTO wissen (titel, inhalt, kategorie, bereich, status, tags, quelle, verantwortlich, erstellt_von, freigegeben_von, freigegeben_am)
          VALUES (?,?,?,?, 'freigegeben', ?, ?, ?, ?, ?, datetime('now'))`).run(
          b.titel || f.frage, antwort, b.kategorie || 'Fragen & Antworten', bereich, b.tags || '',
          `Antwort der Geschäftsführung auf Frage #${f.id}`, `${req.nutzer.vorname} ${req.nutzer.nachname}`, req.nutzer.id, req.nutzer.id).lastInsertRowid);
      }
    }
    db.prepare(`UPDATE fragen SET status = 'beantwortet', antwort = ?, beantwortet_von = ?, beantwortet_am = datetime('now'), wissen_id = ? WHERE id = ?`)
      .run(antwort, req.nutzer.id, wissenId ?? null, f.id);
  });
  if (wissenId) indexiereWissen(wissenId);
  protokolliere(req.nutzer.id, 'frage_beantwortet', { id: f.id, wissen_id: wissenId });
  res.json({ ok: true, wissen_id: wissenId });
});

admin.post('/fragen/:id/status', (req, res) => {
  const status = ['offen', 'erledigt', 'verworfen'].includes(req.body?.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ fehler: 'Ungültiger Status.' });
  db.prepare(`UPDATE fragen SET status = ?, antwort = COALESCE(NULLIF(?, ''), antwort) WHERE id = ?`).run(status, String(req.body?.notiz || ''), req.params.id);
  res.json({ ok: true });
});

admin.get('/freigaben', (_req, res) => {
  res.json({
    wissen: db.prepare(`SELECT w.id, w.titel, w.kategorie, w.bereich, w.aktualisiert, w.inhalt, m.vorname || ' ' || m.nachname AS von
      FROM wissen w LEFT JOIN mitarbeiter m ON m.id = w.erstellt_von WHERE w.status = 'entwurf' ORDER BY w.aktualisiert DESC`).all()
      .map((w) => ({ ...w, platzhalter: BITTE_ERGAENZEN.test(w.inhalt), inhalt: undefined })),
    dokumente: db.prepare(`SELECT d.id, d.titel, d.dateiname, d.kategorie, d.bereich, d.erstellt, m.vorname || ' ' || m.nachname AS von
      FROM dokumente d LEFT JOIN mitarbeiter m ON m.id = d.hochgeladen_von WHERE d.status = 'entwurf' ORDER BY d.erstellt DESC`).all(),
  });
});

admin.get('/bereiche', (_req, res) => res.json(db.prepare('SELECT * FROM bereiche').all()));
admin.post('/bereiche', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const schluessel = normalisiere(req.body?.schluessel || name).replace(/\s+/g, '-').slice(0, 30);
  if (!name || !schluessel) return res.status(400).json({ fehler: 'Name fehlt.' });
  db.prepare('INSERT OR IGNORE INTO bereiche (schluessel, name, beschreibung) VALUES (?, ?, ?)').run(schluessel, name, req.body?.beschreibung || '');
  res.json({ ok: true, schluessel });
});

admin.get('/mitarbeiter', (_req, res) => {
  const liste = db.prepare(`SELECT id, vorname, nachname, position, abteilung, zustaendigkeiten, telefon, mobil, email, status, geprueft, quelle, extern_id,
    login, rolle, zugang_aktiv, ausgeschieden_am, vertretung_id FROM mitarbeiter ORDER BY status, nachname, vorname`).all();
  const bereiche = db.prepare('SELECT * FROM mitarbeiter_bereiche').all();
  const rechte = db.prepare('SELECT * FROM mitarbeiter_rechte').all();
  res.json(liste.map((m) => ({ ...m, bereiche: bereiche.filter((b) => b.mitarbeiter_id === m.id).map((b) => b.bereich),
    rechte: rechte.filter((r) => r.mitarbeiter_id === m.id).map((r) => r.recht) })));
});

const MA_FELDER = ['vorname', 'nachname', 'position', 'abteilung', 'zustaendigkeiten', 'telefon', 'mobil', 'email', 'extern_id'];
function speichereMitarbeiter(req, id) {
  const b = req.body || {};
  const m = id ? db.prepare('SELECT * FROM mitarbeiter WHERE id = ?').get(id) : null;
  if (id && !m) throw Object.assign(new Error('Nicht gefunden.'), { status: 404 });
  if (!id && (!b.vorname?.trim() || !b.nachname?.trim())) throw Object.assign(new Error('Vor- und Nachname sind Pflicht.'), { status: 400 });
  if (m && m.id === req.nutzer.id && (b.rolle && b.rolle !== 'admin' || b.zugang_aktiv === false || b.status === 'ausgeschieden')) {
    throw Object.assign(new Error('Sie können sich nicht selbst die Admin-Rechte oder den Zugang entziehen.'), { status: 400 });
  }
  let neuesPasswort = null;
  transaktion(() => {
    if (!id) {
      id = Number(db.prepare(`INSERT INTO mitarbeiter (vorname, nachname, quelle, geprueft) VALUES (?, ?, 'manuell', 1)`).run(b.vorname.trim(), b.nachname.trim()).lastInsertRowid);
    }
    for (const f of MA_FELDER) if (b[f] !== undefined) db.prepare(`UPDATE mitarbeiter SET ${f} = ? WHERE id = ?`).run(f === 'extern_id' && !b[f] ? null : String(b[f]).trim(), id);
    if (b.rolle && ['admin', 'redakteur', 'mitarbeiter'].includes(b.rolle)) db.prepare('UPDATE mitarbeiter SET rolle = ? WHERE id = ?').run(b.rolle, id);
    if (b.geprueft !== undefined) db.prepare('UPDATE mitarbeiter SET geprueft = ? WHERE id = ?').run(b.geprueft ? 1 : 0, id);
    if (b.status === 'ausgeschieden') {
      db.prepare(`UPDATE mitarbeiter SET status='ausgeschieden', zugang_aktiv=0, ausgeschieden_am=datetime('now') WHERE id = ?`).run(id);
      db.prepare('DELETE FROM sitzungen WHERE mitarbeiter_id = ?').run(id);
    } else if (b.status === 'aktiv') {
      db.prepare(`UPDATE mitarbeiter SET status='aktiv', ausgeschieden_am=NULL WHERE id = ?`).run(id);
    }
    if (b.login !== undefined) {
      const login = String(b.login || '').trim().toLowerCase() || null;
      const belegt = login && db.prepare('SELECT id FROM mitarbeiter WHERE lower(login) = ? AND id != ?').get(login, id);
      if (belegt) throw Object.assign(new Error('Dieser Login ist schon vergeben.'), { status: 400 });
      db.prepare('UPDATE mitarbeiter SET login = ? WHERE id = ?').run(login, id);
    }
    if (b.zugang_aktiv !== undefined) {
      const aktuell = db.prepare('SELECT login, passwort_hash FROM mitarbeiter WHERE id = ?').get(id);
      if (b.zugang_aktiv && !aktuell.login) throw Object.assign(new Error('Für einen Zugang wird ein Login benötigt.'), { status: 400 });
      db.prepare('UPDATE mitarbeiter SET zugang_aktiv = ? WHERE id = ?').run(b.zugang_aktiv ? 1 : 0, id);
      if (!b.zugang_aktiv) db.prepare('DELETE FROM sitzungen WHERE mitarbeiter_id = ?').run(id);
      if (b.zugang_aktiv && !aktuell.passwort_hash) {
        neuesPasswort = zufallsPasswort();
        db.prepare('UPDATE mitarbeiter SET passwort_hash = ?, passwort_aendern = 1 WHERE id = ?').run(hashePasswort(neuesPasswort), id);
      }
    }
    if (Array.isArray(b.rechte)) setzeRechte(id, b.rechte);
    if (b.vertretung_id !== undefined) {
      const v = b.vertretung_id ? Number(b.vertretung_id) : null;
      if (v === id) throw Object.assign(new Error('Niemand kann sich selbst vertreten.'), { status: 400 });
      db.prepare('UPDATE mitarbeiter SET vertretung_id = ? WHERE id = ?').run(v, id);
    }
    if (Array.isArray(b.bereiche)) {
      db.prepare('DELETE FROM mitarbeiter_bereiche WHERE mitarbeiter_id = ?').run(id);
      for (const bereich of b.bereiche) {
        if (db.prepare('SELECT 1 FROM bereiche WHERE schluessel = ?').get(bereich)) {
          db.prepare('INSERT INTO mitarbeiter_bereiche (mitarbeiter_id, bereich) VALUES (?, ?)').run(id, bereich);
        }
      }
    }
    db.prepare(`UPDATE mitarbeiter SET aktualisiert = datetime('now') WHERE id = ?`).run(id);
  });
  indexiereMitarbeiter(id);
  protokolliere(req.nutzer.id, m ? 'mitarbeiter_geaendert' : 'mitarbeiter_angelegt', { id });
  return { id, neues_passwort: neuesPasswort };
}

admin.post('/mitarbeiter', (req, res) => res.json(speichereMitarbeiter(req, null)));
admin.put('/mitarbeiter/:id', (req, res) => res.json(speichereMitarbeiter(req, Number(req.params.id))));
admin.post('/mitarbeiter/:id/passwort', (req, res) => {
  const m = db.prepare('SELECT id, login FROM mitarbeiter WHERE id = ?').get(req.params.id);
  if (!m?.login) return res.status(400).json({ fehler: 'Mitarbeiter hat noch keinen Login.' });
  const pw = zufallsPasswort();
  db.prepare('UPDATE mitarbeiter SET passwort_hash = ?, passwort_aendern = 1 WHERE id = ?').run(hashePasswort(pw), m.id);
  db.prepare('DELETE FROM sitzungen WHERE mitarbeiter_id = ?').run(m.id);
  protokolliere(req.nutzer.id, 'passwort_zurueckgesetzt', { id: m.id });
  res.json({ neues_passwort: pw });
});

// Obsidian-Notizen importieren (mehrere .md-Dateien, optional mit Ordnerpfaden)
admin.post('/import/notizen', upload.array('dateien', 200), (req, res) => {
  const pfade = (() => { try { return JSON.parse(req.body?.pfade || '[]'); } catch { return []; } })();
  const bericht = { neu: 0, aktualisiert: 0, unveraendert: 0, uebersprungen: [], freigegeben: 0, entwurf: 0 };
  (req.files || []).forEach((f, i) => {
    const name = utf8Name(f.originalname);
    try {
      if (!name.toLowerCase().endsWith('.md')) { bericht.uebersprungen.push(name); return; }
      const teile = String(pfade[i] || '').split('/').filter(Boolean);
      // Ordner = erster Ordner unterhalb des Vault-Hauptordners (z. B. "04-Ablaeufe-Prozesse")
      const ordner = teile.length >= 3 ? teile[1] : teile.length === 2 ? teile[0] : (req.body?.ordner || '');
      const r = importiereNotiz({ dateiname: name, ordner, md: fs.readFileSync(f.path, 'utf8'), darfFreigeben: true, nutzerId: req.nutzer.id });
      bericht[r.aktion === 'neu' ? 'neu' : r.aktion === 'aktualisiert' ? 'aktualisiert' : 'unveraendert']++;
      if (r.status) bericht[r.status === 'freigegeben' ? 'freigegeben' : 'entwurf']++;
    } finally {
      fs.rmSync(f.path, { force: true });
    }
  });
  protokolliere(req.nutzer.id, 'notizen_importiert', bericht);
  res.json(bericht);
});

// Mitarbeiterliste (CSV) abgleichen
admin.post('/import/mitarbeiter', upload.single('datei'), (req, res) => {
  if (!req.file) return res.status(400).json({ fehler: 'Bitte eine CSV-Datei auswählen.' });
  const liste = leseCsv(fs.readFileSync(req.file.path, 'utf8'));
  fs.rmSync(req.file.path, { force: true });
  const bericht = gleicheMitarbeiterAb(liste, { quelle: req.body?.quelle || 'CSV-Import', vollstaendig: req.body?.vollstaendig === '1', nutzerId: req.nutzer.id });
  res.json(bericht);
});

// Komplett-Export: alle Wissenseinträge als Obsidian-Markdown + Telefonbuch als CSV + Dokumente
admin.get('/export', async (req, res) => {
  const zip = new JSZip();
  for (const w of db.prepare(`SELECT * FROM wissen WHERE status != 'archiviert'`).all()) {
    const ordner = w.status === 'entwurf' ? `Entwuerfe/${w.kategorie}` : w.kategorie;
    zip.file(`Wissen/${ordner.replace(/[\\:*?"<>|]/g, '-')}/${w.titel.replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.md`, wissenAlsMarkdown(w));
  }
  const ma = db.prepare(`SELECT vorname, nachname, position, abteilung, zustaendigkeiten, telefon, mobil, email, status, extern_id FROM mitarbeiter ORDER BY nachname`).all();
  const csvZelle = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  zip.file('Telefonbuch.csv', '\uFEFF' + [Object.keys(ma[0] || { vorname: 1 }).join(';'), ...ma.map((m) => Object.values(m).map(csvZelle).join(';'))].join('\n'));
  if (req.query.dokumente === '1') {
    for (const d of db.prepare(`SELECT * FROM dokumente WHERE status != 'archiviert'`).all()) {
      const p = path.join(UPLOAD_DIR, path.basename(d.speichername));
      if (fs.existsSync(p)) zip.file(`Dokumente/${d.kategorie}/${d.id}-${d.dateiname}`, fs.readFileSync(p));
    }
  }
  const puffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  protokolliere(req.nutzer.id, 'export');
  res.set('Content-Type', 'application/zip');
  res.set('Content-Disposition', `attachment; filename="Firmengedaechtnis-Export-${new Date().toISOString().slice(0, 10)}.zip"`);
  res.send(puffer);
});

// Taifun: Stand der Abgleiche, Angebotsanfragen, Demo-Daten
admin.get('/rechte', (_req, res) => res.json(RECHTE));
admin.get('/taifun', (_req, res) => {
  res.json({
    ...abgleichStatus(),
    demo_modus: process.env.DEMO_MODUS !== '0',
    schnittstelle_aktiv: Boolean(process.env.API_SCHLUESSEL && process.env.API_SCHLUESSEL.length >= 16),
    anfragen: db.prepare(`SELECT a.*, m.vorname || ' ' || m.nachname AS von FROM angebotsanfragen a LEFT JOIN mitarbeiter m ON m.id = a.erstellt_von
      ORDER BY CASE a.status WHEN 'neu' THEN 0 WHEN 'in_arbeit' THEN 1 ELSE 2 END, a.id DESC LIMIT 100`).all(),
  });
});
admin.post('/taifun/demo', (req, res) => {
  if (process.env.DEMO_MODUS === '0') return res.status(400).json({ fehler: 'Im echten Betrieb (DEMO_MODUS=0) gibt es keine Demo-Daten.' });
  const status = erzeugeDemoDaten();
  protokolliere(req.nutzer.id, 'demo_daten_neu', {});
  res.json(status);
});
admin.post('/angebotsanfragen/:id', (req, res) => res.json(aktualisiereAnfrage(req.params.id, req.body || {})));

admin.get('/chats', (_req, res) => {
  res.json(db.prepare(`SELECT c.id, c.frage, c.beantwortet, c.bewertung, c.modus, c.erstellt, m.vorname || ' ' || m.nachname AS von
    FROM chat_verlauf c LEFT JOIN mitarbeiter m ON m.id = c.mitarbeiter_id ORDER BY c.id DESC LIMIT 200`).all());
});

app.use('/api/admin', admin);

// =====================================================================
// Schnittstelle für Automatisierungen (n8n, Taifun, Obsidian-Sync) – Header X-Api-Schluessel
// =====================================================================
function aktualisiereAnfrage(id, b) {
  const a = db.prepare('SELECT * FROM angebotsanfragen WHERE id = ?').get(id);
  if (!a) throw Object.assign(new Error('Anfrage nicht gefunden.'), { status: 404 });
  const status = ['neu', 'in_arbeit', 'erstellt', 'abgelehnt'].includes(b.status) ? b.status : a.status;
  db.prepare(`UPDATE angebotsanfragen SET status = ?, taifun_nummer = ?, rueckmeldung = ?, aktualisiert = datetime('now') WHERE id = ?`)
    .run(status, String(b.taifun_nummer ?? a.taifun_nummer ?? ''), String(b.rueckmeldung ?? a.rueckmeldung ?? ''), a.id);
  protokolliere(null, 'angebotsanfrage_aktualisiert', { id: a.id, status });
  return { ok: true, id: a.id, status };
}

const api = express.Router();
api.use(nurApiSchluessel);

/** Vollständige Mitarbeiterliste z. B. aus Taifun: legt neue an, aktualisiert, markiert Ausgeschiedene. */
api.post('/mitarbeiter', (req, res) => {
  const liste = req.body?.mitarbeiter;
  if (!Array.isArray(liste)) return res.status(400).json({ fehler: 'Feld "mitarbeiter" (Liste) fehlt.' });
  const bericht = gleicheMitarbeiterAb(liste, { quelle: req.body.quelle || 'Taifun', vollstaendig: Boolean(req.body.vollstaendig) });
  bericht.vertretungen = setzeVertretungen(liste);
  db.prepare(`INSERT INTO abgleiche (typ, zeit, anzahl, quelle) VALUES ('mitarbeiter', datetime('now'), ?, ?)
    ON CONFLICT(typ) DO UPDATE SET zeit = excluded.zeit, anzahl = excluded.anzahl, quelle = excluded.quelle`).run(liste.length, req.body.quelle || 'Taifun');
  res.json(bericht);
});

/** Obsidian-Notizen übernehmen: [{ordner, dateiname, inhalt}].
 *  Standard: alles kommt als Entwurf an (die GF gibt in der Oberfläche frei).
 *  Mit SCHNITTSTELLE_FREIGABE=1 wird „freigabe: freigegeben“ aus dem Frontmatter übernommen (nur wenn der Vault streng gepflegt ist). */
api.post('/notizen', (req, res) => {
  const notizen = req.body?.notizen;
  if (!Array.isArray(notizen)) return res.status(400).json({ fehler: 'Feld "notizen" (Liste) fehlt.' });
  const ergebnis = notizen.map((n) => {
    try {
      return { dateiname: n.dateiname, ...importiereNotiz({ dateiname: String(n.dateiname), ordner: n.ordner || '', md: String(n.inhalt || ''), darfFreigeben: process.env.SCHNITTSTELLE_FREIGABE === '1' }) };
    } catch (e) {
      return { dateiname: n.dateiname, fehler: e.message };
    }
  });
  protokolliere(null, 'schnittstelle_notizen', { anzahl: ergebnis.length });
  res.json(ergebnis);
});

/** Termine aus Taifun. Mit von/bis werden nicht mehr gelieferte Termine in diesem Zeitraum gelöscht. */
api.post('/termine', (req, res) => {
  if (!Array.isArray(req.body?.termine)) return res.status(400).json({ fehler: 'Feld "termine" (Liste) fehlt.' });
  res.json(gleicheTermineAb({ termine: req.body.termine, von: req.body.von, bis: req.body.bis }));
});
api.post('/abwesenheiten', (req, res) => {
  if (!Array.isArray(req.body?.abwesenheiten)) return res.status(400).json({ fehler: 'Feld "abwesenheiten" (Liste) fehlt.' });
  res.json(gleicheAbwesenheitenAb({ abwesenheiten: req.body.abwesenheiten, vollstaendig: Boolean(req.body.vollstaendig) }));
});
api.post('/kunden', (req, res) => {
  if (!Array.isArray(req.body?.kunden)) return res.status(400).json({ fehler: 'Feld "kunden" (Liste) fehlt.' });
  res.json(gleicheKundenAb({ kunden: req.body.kunden }));
});
api.post('/angebote', (req, res) => {
  if (!Array.isArray(req.body?.angebote)) return res.status(400).json({ fehler: 'Feld "angebote" (Liste) fehlt.' });
  res.json(gleicheAngeboteAb({ angebote: req.body.angebote }));
});
/** Angebotsanfragen abholen (n8n legt sie in Taifun an) und Rückmeldung geben. */
api.get('/angebotsanfragen', (req, res) => {
  const status = req.query.status || 'neu';
  res.json(db.prepare('SELECT id FROM angebotsanfragen WHERE status = ? ORDER BY id').all(status).map((a) => angebotsanfrage(a.id)));
});
api.post('/angebotsanfragen/:id', (req, res) => res.json(aktualisiereAnfrage(req.params.id, req.body || {})));

api.get('/offene-fragen', (_req, res) => {
  res.json(db.prepare(`SELECT id, typ, frage, kontext, anzahl, erstellt FROM fragen WHERE status = 'offen' ORDER BY id DESC`).all());
});

app.use('/api/schnittstelle', api);

// =====================================================================
// Oberfläche
// =====================================================================
// Lebenszeichen für Überwachung/Docker (ohne Daten)
app.get('/api/status', (_req, res) => res.json({ ok: true }));

app.use('/vorlagen', express.static(path.join(ROOT, 'seed/vorlagen')));
app.use(express.static(path.join(ROOT, 'public'), { index: 'index.html', maxAge: '1h' }));
app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(ROOT, 'public/index.html')));

app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ fehler: status >= 500 ? 'Interner Fehler. Bitte erneut versuchen.' : err.message });
});

const PORT = Number(process.env.PORT ?? 3000);
starteAutomatischeSicherung();
const server = app.listen(PORT, () => {
  const ki = KI_INFO();
  console.log(`SUB ZERO Firmengedächtnis läuft auf http://localhost:${server.address().port}  (KI: ${ki.aktiv ? ki.modell : 'aus – Suchmodus'})`);
  const port = server.address().port;
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => `http://${a.address}:${port}`);
  if (lan.length) console.log(`Auf dem Handy (gleiches WLAN) öffnen: ${lan.join('  oder  ')}`);
});

export { app, server, bereicheVon };
