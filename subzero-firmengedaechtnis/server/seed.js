// Erstbefüllung beim allerersten Start (leere Datenbank).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, DATA_DIR, UPLOAD_DIR, ROOT, transaktion } from './db.js';
import { hashePasswort, zufallsPasswort } from './auth.js';
import { importiereNotiz, textAusDatei } from './importer.js';
import { indexiereAlles } from './suche.js';

const SEED = path.join(ROOT, 'seed');
const json = (datei) => JSON.parse(fs.readFileSync(path.join(SEED, datei), 'utf8'));

export async function erstbefuellungNoetig() {
  return db.prepare('SELECT COUNT(*) AS n FROM bereiche').get().n === 0;
}

export async function erstbefuellung() {
  const demo = process.env.DEMO_MODUS !== '0';
  const adminPasswort = process.env.ADMIN_PASSWORT || zufallsPasswort();
  const demoPasswort = 'demo2026';

  transaktion(() => {
    for (const b of json('bereiche.json')) {
      db.prepare('INSERT INTO bereiche (schluessel, name, beschreibung) VALUES (?, ?, ?)').run(b.schluessel, b.name, b.beschreibung);
    }
    for (const m of json('mitarbeiter.json')) {
      db.prepare(`INSERT INTO mitarbeiter (vorname, nachname, position, abteilung, telefon, email, geprueft, quelle)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(m.vorname, m.nachname, m.position, m.abteilung, m.telefon, m.email, m.geprueft, m.quelle);
    }
    // Geschäftsführung = Administrator
    db.prepare(`UPDATE mitarbeiter SET login='bilal.omairat', rolle='admin', zugang_aktiv=1, passwort_hash=?, passwort_aendern=?,
      zustaendigkeiten='Geschäftsführung, Freigaben, Personal'
      WHERE vorname='Bilal' AND nachname='Omairat'`).run(hashePasswort(adminPasswort), process.env.ADMIN_PASSWORT ? 0 : 1);

    if (demo) {
      const zugang = (vorname, nachname, login, rolle, bereiche, rechte = ['abwesenheiten']) => {
        const m = db.prepare('SELECT id FROM mitarbeiter WHERE vorname = ? AND nachname = ?').get(vorname, nachname);
        if (!m) return;
        db.prepare(`UPDATE mitarbeiter SET login=?, rolle=?, zugang_aktiv=1, passwort_hash=? WHERE id=?`)
          .run(login, rolle, hashePasswort(demoPasswort), m.id);
        for (const b of bereiche) db.prepare('INSERT INTO mitarbeiter_bereiche (mitarbeiter_id, bereich) VALUES (?, ?)').run(m.id, b);
        for (const r of rechte) db.prepare('INSERT INTO mitarbeiter_rechte (mitarbeiter_id, recht) VALUES (?, ?)').run(m.id, r);
      };
      // Büro: sieht Termine aller, Kunden, Angebote und darf Angebote anfordern; Monteur: nur eigene Termine
      zugang('Muhammed', 'Erikli', 'muhammed.erikli', 'mitarbeiter', ['buero'], ['abwesenheiten', 'termine_alle', 'kunden', 'angebote', 'angebote_erstellen']);
      zugang('Björn', 'Oberzier', 'bjoern.oberzier', 'redakteur', ['projekt', 'technik'], ['abwesenheiten', 'termine_alle', 'kunden', 'angebote', 'angebote_betraege', 'angebote_erstellen']);
      zugang('Ensar', 'Karail', 'ensar.karail', 'mitarbeiter', ['technik'], ['abwesenheiten']);
    }

    const admin = db.prepare(`SELECT id FROM mitarbeiter WHERE login='bilal.omairat'`).get();
    // Wissensnotizen aus seed/wissen/<Ordner>/<Datei>.md
    const basis = path.join(SEED, 'wissen');
    for (const ordner of fs.readdirSync(basis)) {
      for (const datei of fs.readdirSync(path.join(basis, ordner)).filter((d) => d.endsWith('.md'))) {
        const md = fs.readFileSync(path.join(basis, ordner, datei), 'utf8');
        importiereNotiz({ dateiname: datei, ordner, md, darfFreigeben: true, nutzerId: admin.id });
      }
    }
    for (const f of json('fragen.json')) {
      db.prepare('INSERT INTO fragen (typ, frage, kontext, bereich) VALUES (?, ?, ?, ?)').run(f.typ, f.frage, f.kontext, f.bereich);
    }
  });

  // Beispiel-Dokumente aus seed/dokumente (freigegeben, Bereich allgemein)
  const dokOrdner = path.join(SEED, 'dokumente');
  if (fs.existsSync(dokOrdner)) {
    const admin = db.prepare(`SELECT id FROM mitarbeiter WHERE login='bilal.omairat'`).get();
    const meta = fs.existsSync(path.join(dokOrdner, 'dokumente.json')) ? JSON.parse(fs.readFileSync(path.join(dokOrdner, 'dokumente.json'), 'utf8')) : {};
    for (const datei of fs.readdirSync(dokOrdner).filter((d) => d !== 'dokumente.json')) {
      const speichername = crypto.randomUUID() + path.extname(datei);
      fs.copyFileSync(path.join(dokOrdner, datei), path.join(UPLOAD_DIR, speichername));
      const ziel = path.join(UPLOAD_DIR, speichername);
      const text = await textAusDatei(ziel, '', datei);
      const m = meta[datei] || {};
      db.prepare(`INSERT INTO dokumente (titel, beschreibung, kategorie, bereich, status, dateiname, speichername, mime, groesse, text, tags,
        hochgeladen_von, freigegeben_von, freigegeben_am) VALUES (?,?,?,?, 'freigegeben', ?,?,?,?,?,?,?,?, datetime('now'))`)
        .run(m.titel || datei, m.beschreibung || '', m.kategorie || 'Allgemein', m.bereich || 'allgemein', datei, speichername,
          m.mime || 'text/plain', fs.statSync(ziel).size, text, m.tags || '', admin.id, admin.id);
    }
  }

  indexiereAlles();

  const info = [
    'SUB ZERO Firmengedächtnis – Erstzugang',
    '======================================',
    `Administrator (Geschäftsführung): Login "bilal.omairat"  Passwort: ${adminPasswort}`,
    process.env.ADMIN_PASSWORT ? '' : 'Das Passwort muss bei der ersten Anmeldung geändert werden.',
    demo ? `Demo-Zugänge (Passwort "${demoPasswort}"): muhammed.erikli (Büro), bjoern.oberzier (Projektleitung/Redakteur), ensar.karail (Monteur)` : '',
    demo ? 'Für den echten Betrieb DEMO_MODUS=0 setzen und die Demo-Zugänge in der Verwaltung sperren.' : '',
    'Diese Datei nach dem Lesen löschen.',
  ].filter(Boolean).join('\n');
  fs.writeFileSync(path.join(DATA_DIR, 'ERSTZUGANG.txt'), info + '\n', { mode: 0o600 });
  console.log('\n' + info + '\n');
}
