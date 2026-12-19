// Importe und Abgleiche:
//  - Text aus hochgeladenen Dateien lesen (PDF, Word, Text/Markdown, CSV)
//  - Obsidian-Notizen (Markdown mit Frontmatter) als Wissenseinträge übernehmen
//  - Mitarbeiterliste abgleichen (z. B. Export aus Taifun): neu / geändert / ausgeschieden
import fs from 'node:fs';
import path from 'node:path';
import { db, transaktion, protokolliere } from './db.js';
import { indexiereWissen, indexiereMitarbeiter } from './suche.js';

// ---------- Text aus Dateien ----------
export async function textAusDatei(dateipfad, mime, originalname) {
  const endung = path.extname(originalname || dateipfad).toLowerCase();
  try {
    if (mime === 'application/pdf' || endung === '.pdf') {
      const { extractText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(dateipfad)));
      const { text } = await extractText(pdf, { mergePages: true });
      return String(text || '').trim();
    }
    if (endung === '.docx') {
      const mammoth = (await import('mammoth')).default;
      const { value } = await mammoth.extractRawText({ path: dateipfad });
      return value.trim();
    }
    if (['.txt', '.md', '.csv', '.json', '.html', '.htm'].includes(endung) || String(mime).startsWith('text/')) {
      let t = fs.readFileSync(dateipfad, 'utf8');
      if (endung === '.html' || endung === '.htm') t = t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
      return t.trim();
    }
  } catch (e) {
    console.warn(`[Import] Text aus ${originalname} konnte nicht gelesen werden:`, e.message);
  }
  return ''; // Bilder, Excel usw.: nur über Titel/Beschreibung auffindbar
}

// ---------- Obsidian / Markdown ----------
/** Liest YAML-Frontmatter (einfache Schlüssel: Wert und [liste]). */
export function leseFrontmatter(md) {
  const treffer = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(md);
  if (!treffer) return { meta: {}, inhalt: md.trim() };
  const meta = {};
  for (const zeile of treffer[1].split(/\r?\n/)) {
    const m = /^([A-Za-zÄÖÜäöüß_-]+):\s*(.*)$/.exec(zeile);
    if (!m) continue;
    let wert = m[2].trim();
    if (wert.startsWith('[') && wert.endsWith(']')) wert = wert.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    else wert = wert.replace(/^["']|["']$/g, '');
    meta[m[1].toLowerCase()] = wert;
  }
  return { meta, inhalt: md.slice(treffer[0].length).trim() };
}

const ORDNER_KATEGORIE = {
  '00-steuerung': 'Steuerung',
  '01-unternehmen': 'Unternehmen',
  '02-kunden': 'Kunden',
  '03-auftraege-projekte': 'Aufträge & Projekte',
  '04-ablaeufe-prozesse': 'Abläufe & Prozesse',
  '05-wissen': 'Fachwissen',
  '06-protokolle': 'Protokolle',
  '07-ki-systeme': 'KI-Systeme',
};
// Standard-Bereich je Obsidian-Ordner (kann im Frontmatter mit "bereich:" überschrieben werden).
const ORDNER_BEREICH = {
  '00-steuerung': 'gf', '02-kunden': 'buero', '03-auftraege-projekte': 'projekt',
  '06-protokolle': 'gf', '07-ki-systeme': 'gf',
};

/**
 * Übernimmt eine Markdown-Notiz.
 * Sicherheitsregel: "freigegeben" wird nur übernommen, wenn der Importeur Admin ist
 * (oder die Schnittstelle mit API-Schlüssel genutzt wird). Sonst wird alles Entwurf.
 */
export function importiereNotiz({ dateiname, ordner = '', md, darfFreigeben, nutzerId }) {
  const { meta, inhalt } = leseFrontmatter(md);
  const ordnerKlein = String(ordner || meta.ordner || '').toLowerCase();
  const titel = (meta.titel || meta.title || dateiname.replace(/\.md$/i, '')).trim();
  const ersteUeberschrift = /^#\s+(.+)$/m.exec(inhalt);
  const status = meta.freigabe === 'freigegeben' && darfFreigeben ? 'freigegeben' : 'entwurf';
  const bereiche = db.prepare('SELECT schluessel FROM bereiche').all().map((b) => b.schluessel);
  let bereich = meta.bereich || ORDNER_BEREICH[ordnerKlein] || 'allgemein';
  if (!bereiche.includes(bereich)) bereich = 'allgemein';
  const schluessel = `${ordnerKlein || 'import'}/${dateiname}`;
  const tags = Array.isArray(meta.tags) ? meta.tags.join(', ') : meta.tags || '';
  const vorhanden = db.prepare('SELECT * FROM wissen WHERE datei_schluessel = ?').get(schluessel);

  const werte = {
    titel: ersteUeberschrift && !meta.titel ? ersteUeberschrift[1].trim() : titel,
    inhalt,
    kategorie: meta.kategorie || ORDNER_KATEGORIE[ordnerKlein] || 'Allgemein',
    bereich, status, tags,
    quelle: meta.quelle || `Import ${schluessel}`,
    verantwortlich: meta.verantwortlich || '',
  };
  let id;
  if (vorhanden) {
    if (vorhanden.inhalt === werte.inhalt && vorhanden.titel === werte.titel && vorhanden.status === werte.status) return { id: vorhanden.id, aktion: 'unveraendert' };
    db.prepare(`INSERT INTO wissen_versionen (wissen_id, version, titel, inhalt, status, bereich, geaendert_von, notiz)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'vor Import')`).run(vorhanden.id, vorhanden.version, vorhanden.titel, vorhanden.inhalt, vorhanden.status, vorhanden.bereich, nutzerId ?? null);
    db.prepare(`UPDATE wissen SET titel=?, inhalt=?, kategorie=?, bereich=?, status=?, tags=?, quelle=?, verantwortlich=?,
      version = version + 1, aktualisiert = datetime('now'),
      freigegeben_von = CASE WHEN ? = 'freigegeben' THEN ? ELSE NULL END,
      freigegeben_am = CASE WHEN ? = 'freigegeben' THEN datetime('now') ELSE NULL END
      WHERE id = ?`).run(werte.titel, werte.inhalt, werte.kategorie, werte.bereich, werte.status, werte.tags, werte.quelle, werte.verantwortlich,
      werte.status, nutzerId ?? null, werte.status, vorhanden.id);
    id = vorhanden.id;
  } else {
    id = Number(db.prepare(`INSERT INTO wissen (titel, inhalt, kategorie, bereich, status, tags, quelle, verantwortlich, erstellt_von, datei_schluessel,
      freigegeben_von, freigegeben_am) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      werte.titel, werte.inhalt, werte.kategorie, werte.bereich, werte.status, werte.tags, werte.quelle, werte.verantwortlich,
      nutzerId ?? null, schluessel, werte.status === 'freigegeben' ? nutzerId ?? null : null, werte.status === 'freigegeben' ? new Date().toISOString() : null
    ).lastInsertRowid);
  }
  indexiereWissen(id);
  return { id, aktion: vorhanden ? 'aktualisiert' : 'neu', status };
}

/** Wissenseintrag als Obsidian-kompatibles Markdown (für Download/Export). */
export function wissenAlsMarkdown(w) {
  const datum = (s) => String(s || '').slice(0, 10);
  return `---
titel: "${w.titel.replace(/"/g, "'")}"
erstellt: ${datum(w.erstellt)}
aktualisiert: ${datum(w.aktualisiert)}
quelle: ${w.quelle || ''}
verantwortlich: ${w.verantwortlich || ''}
freigabe: ${w.status}
bereich: ${w.bereich}
kategorie: ${w.kategorie}
tags: [${w.tags || ''}]
version: ${w.version}
---

# ${w.titel}

${w.inhalt}
`;
}

// ---------- Mitarbeiter-Abgleich ----------
const FELDER = ['vorname', 'nachname', 'position', 'abteilung', 'zustaendigkeiten', 'telefon', 'mobil', 'email'];

/** CSV mit Kopfzeile (Trennzeichen ; oder ,) in Objekte umwandeln. */
export function leseCsv(text) {
  const zeilen = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((z) => z.trim());
  if (!zeilen.length) return [];
  const trenner = (zeilen[0].match(/;/g) || []).length >= (zeilen[0].match(/,/g) || []).length ? ';' : ',';
  const teile = (z) => {
    const out = []; let akt = ''; let inQ = false;
    for (const c of z) {
      if (c === '"') inQ = !inQ;
      else if (c === trenner && !inQ) { out.push(akt); akt = ''; }
      else akt += c;
    }
    out.push(akt);
    return out.map((s) => s.trim());
  };
  const kopf = teile(zeilen[0]).map((k) => k.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/[^a-z_]/g, ''));
  const alias = { personalnummer: 'extern_id', persnr: 'extern_id', id: 'extern_id', durchwahl: 'telefon', handy: 'mobil', mail: 'email', funktion: 'position', zustaendigkeit: 'zustaendigkeiten' };
  return zeilen.slice(1).map((z) => {
    const werte = teile(z);
    const o = {};
    kopf.forEach((k, i) => { o[alias[k] || k] = werte[i] ?? ''; });
    return o;
  });
}

/**
 * Gleicht eine vollständige Mitarbeiterliste ab (Taifun, CSV, n8n).
 * - Neue Personen werden angelegt (ohne Zugang; den vergibt die GF).
 * - Geänderte Angaben werden aktualisiert.
 * - Wer in der Liste fehlt und aus derselben Quelle stammt, wird mit vollstaendig=true als "ausgeschieden"
 *   markiert: Zugang gesperrt, aus Telefonbuch und Antworten entfernt (Datensatz bleibt zur Nachvollziehbarkeit).
 * Jede Änderung erzeugt einen Hinweis für die Geschäftsführung.
 */
export function gleicheMitarbeiterAb(liste, { quelle = 'Import', vollstaendig = false, nutzerId = null } = {}) {
  const bericht = { neu: [], geaendert: [], ausgeschieden: [], unveraendert: 0, fehler: [] };
  transaktion(() => {
    const gesehen = new Set();
    for (const roh of liste) {
      const p = Object.fromEntries(FELDER.map((f) => [f, String(roh[f] ?? '').trim()]));
      p.extern_id = String(roh.extern_id ?? roh.personalnummer ?? '').trim() || null;
      if (!p.vorname || !p.nachname) { bericht.fehler.push(`Zeile ohne Vor-/Nachname übersprungen: ${JSON.stringify(roh).slice(0, 80)}`); continue; }
      let m = p.extern_id && db.prepare('SELECT * FROM mitarbeiter WHERE extern_id = ?').get(p.extern_id);
      if (!m) m = db.prepare('SELECT * FROM mitarbeiter WHERE lower(vorname) = lower(?) AND lower(nachname) = lower(?)').get(p.vorname, p.nachname);
      const name = `${p.vorname} ${p.nachname}`;
      if (!m) {
        const r = db.prepare(`INSERT INTO mitarbeiter (vorname, nachname, position, abteilung, zustaendigkeiten, telefon, mobil, email, extern_id, quelle, geprueft)
          VALUES (?,?,?,?,?,?,?,?,?,?,0)`).run(p.vorname, p.nachname, p.position, p.abteilung, p.zustaendigkeiten, p.telefon, p.mobil, p.email, p.extern_id, quelle);
        gesehen.add(Number(r.lastInsertRowid));
        indexiereMitarbeiter(Number(r.lastInsertRowid));
        bericht.neu.push(name);
        continue;
      }
      gesehen.add(m.id);
      const aenderungen = FELDER.filter((f) => p[f] && p[f] !== (m[f] || ''));
      const reaktiviert = m.status !== 'aktiv';
      if (!aenderungen.length && !reaktiviert && (m.extern_id || !p.extern_id)) { bericht.unveraendert++; continue; }
      for (const f of aenderungen) db.prepare(`UPDATE mitarbeiter SET ${f} = ? WHERE id = ?`).run(p[f], m.id);
      db.prepare(`UPDATE mitarbeiter SET status='aktiv', ausgeschieden_am=NULL, aktualisiert=datetime('now'),
        extern_id = COALESCE(extern_id, ?) WHERE id = ?`).run(p.extern_id, m.id);
      indexiereMitarbeiter(m.id);
      bericht.geaendert.push(`${name}${reaktiviert ? ' (wieder aktiv)' : ''}: ${aenderungen.join(', ') || 'Personalnummer'}`);
    }
    if (vollstaendig) {
      const kandidaten = db.prepare(`SELECT * FROM mitarbeiter WHERE status = 'aktiv' AND quelle = ? AND rolle != 'admin'`).all(quelle);
      for (const m of kandidaten) {
        if (gesehen.has(m.id)) continue;
        db.prepare(`UPDATE mitarbeiter SET status='ausgeschieden', zugang_aktiv=0, ausgeschieden_am=datetime('now'), aktualisiert=datetime('now') WHERE id = ?`).run(m.id);
        db.prepare('DELETE FROM sitzungen WHERE mitarbeiter_id = ?').run(m.id);
        indexiereMitarbeiter(m.id);
        bericht.ausgeschieden.push(`${m.vorname} ${m.nachname}`);
      }
    }
    if (bericht.neu.length || bericht.geaendert.length || bericht.ausgeschieden.length) {
      const text = [
        bericht.neu.length && `Neu: ${bericht.neu.join(', ')} – bitte Zugang und Freigaben vergeben.`,
        bericht.geaendert.length && `Geändert: ${bericht.geaendert.join('; ')}`,
        bericht.ausgeschieden.length && `Ausgeschieden (Zugang gesperrt): ${bericht.ausgeschieden.join(', ')}`,
      ].filter(Boolean).join('\n');
      db.prepare(`INSERT INTO fragen (typ, frage, kontext, bereich) VALUES ('hinweis', ?, ?, 'gf')`)
        .run(`Mitarbeiter-Abgleich (${quelle}): ${bericht.neu.length} neu, ${bericht.geaendert.length} geändert, ${bericht.ausgeschieden.length} ausgeschieden`, text);
    }
  });
  protokolliere(nutzerId, 'mitarbeiter_abgleich', { quelle, neu: bericht.neu.length, geaendert: bericht.geaendert.length, ausgeschieden: bericht.ausgeschieden.length });
  return bericht;
}
