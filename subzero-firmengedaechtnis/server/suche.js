// Suche im Firmengedächtnis.
// Wissenseinträge, Dokumente und das Telefonbuch werden in Textstücke zerlegt und in einem
// SQLite-Volltextindex (FTS5) gespeichert. Die Suche berücksichtigt:
//  - deutsche Wortendungen (Parkbelege / Parkbelegen / Parkbeleg),
//  - Umlaute (ä = a = ae),
//  - Synonyme aus seed/synonyme.json (z. B. Krankheitsschein = Krankmeldung = AU),
//  - die Freigaben des fragenden Mitarbeiters (Bereiche) und den Freigabestatus.
import fs from 'node:fs';
import path from 'node:path';
import { db, ROOT } from './db.js';

const SYNONYM_DATEI = path.join(ROOT, 'seed/synonyme.json');
let synonymGruppen = [];
export function ladeSynonyme() {
  try {
    const roh = JSON.parse(fs.readFileSync(SYNONYM_DATEI, 'utf8'));
    synonymGruppen = roh.gruppen.map((g) => g.map(normalisiere).filter(Boolean));
  } catch {
    synonymGruppen = [];
  }
}
ladeSynonyme();

const STOPPWOERTER = new Set(
  `ich du er sie es wir ihr mich mir dich dir uns euch sich mein meine meinen meinem meiner dein deine unser unsere unseren unserem unserer euer
  der die das den dem des ein eine einen einem einer eines kein keine keinen und oder aber doch noch schon auch nur
  ist sind war waren bin bist seid sein wird werden wurde wurden hat habe hast haben hatte hatten kann kannst koennen konnen muss muessen mussen
  soll sollen sollte darf duerfen durfen will wollen moechte mochte mochten gibt geben gib bitte mal denn dann wenn wann wie was wer wem wen wo
  woher wohin warum weshalb wieso welche welcher welches welchen welchem mit von vom zu zum zur fuer fur bei beim aus auf an am im in ins ueber uber
  unter nach vor seit bis um ohne gegen durch zwischen so sehr man mache machen macht tun tue finde finden findet suche suchen such raus heraus
  hier dort da dazu davon damit etwas alles jemand jeder jede jedes nicht nichts gerne gern hallo hi danke frage fragen sagen sag weiss weisst
  wissen brauche brauchen benoetige benotige zeig zeige zeigen gib nenn nenne nennen einmal bitte infos info information informationen
  lautet lauten heisst heissen steht stehen gilt gelten ganz genau eigentlich gerade immer wieder kurz schnell unsere unser verbauen verbaut nutzen benutzen arbeiten
  schicke schicken schickt sende senden sendet schreibe schreiben bekomme bekommen kriege kriegen erreiche erreichen hin her`
    .split(/\s+/)
);
// Stoppwörter genauso normalisieren wie die Fragen ("verbauen" -> "verbaun").
const STOPP = new Set();


/** Kleinbuchstaben, Umlaute vereinheitlichen, Satzzeichen weg. */
export function normalisiere(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
    .replace(/[^a-z0-9@.+\s-]/g, ' ')
    .replace(/[.\-+@]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sehr einfacher deutscher Wortstamm: häufige Endungen abschneiden. */
export function stamm(wort) {
  let w = wort;
  if (w.length <= 4) return w;
  for (const endung of ['ungen', 'heiten', 'keiten', 'innen', 'ern', 'en', 'er', 'es', 'em', 'e', 'n', 's']) {
    if (w.endsWith(endung) && w.length - endung.length >= 4) {
      w = w.slice(0, -endung.length);
      break;
    }
  }
  return w;
}

function woerter(text) {
  if (!STOPP.size) for (const w of STOPPWOERTER) STOPP.add(normalisiere(w));
  return normalisiere(text).split(' ').filter((w) => w.length >= 2 && !STOPP.has(w));
}

/** Kurze Begriffe (z. B. "au") exakt suchen, längere als Wortanfang. */
const fts = (t) => (t.length >= 4 ? `${t}*` : t);
export const passtWort = (term, wort) => (term.length >= 4 ? wort.startsWith(term) : wort === term);

/** Passt ein Wortstamm aus der Frage zu einem Synonym-Eintrag? Kurze Einträge (z. B. "au") nur exakt. */
function passtZuSynonym(s, eintrag) {
  if (eintrag.includes(' ')) return false; // Mehrwort-Einträge lösen keine Erweiterung aus
  const g = stamm(eintrag);
  if (g.length < 4 || s.length < 4) return s === g || s === eintrag;
  return s.startsWith(g) || g.startsWith(s);
}

/** Baut aus einer Frage eine FTS5-Abfrage (ODER-verknüpfte Präfixsuchen). */
export function baueAbfrage(frage) {
  const begriffe = new Set();
  for (const w of woerter(frage)) {
    const s = stamm(w);
    if (s.length >= 2) begriffe.add(s);
    // Synonyme: passt ein Wort zu einer Gruppe, alle Begriffe der Gruppe mitsuchen.
    for (const gruppe of synonymGruppen) {
      if (gruppe.some((g) => passtZuSynonym(s, g))) {
        for (const g of gruppe) if (!g.includes(' ')) begriffe.add(stamm(g));
      }
    }
    // Lange zusammengesetzte Wörter: zusätzlich den Wortanfang suchen ("Krankheitsscheine" -> "krankh").
    if (w.length >= 11) begriffe.add(w.slice(0, 6));
  }
  const liste = [...begriffe].filter((b) => /^[a-z0-9]+$/.test(b)).slice(0, 40);
  return liste.length ? liste.map(fts).join(' OR ') : null;
}

/** Kernbegriffe einer Frage, je mit den Suchbegriffen (Stamm + Synonyme). */
export function kernbegriffe(frage) {
  return [...new Set(woerter(frage).map(stamm).filter((s) => s.length >= 2))].map((s) => {
    const terme = new Set([s]);
    for (const gruppe of synonymGruppen) {
      if (gruppe.some((g) => passtZuSynonym(s, g))) for (const g of gruppe) if (!g.includes(' ')) terme.add(stamm(g));
    }
    return [...terme].filter((t) => /^[a-z0-9]+$/.test(t));
  });
}

/**
 * Wie gut deckt ein Treffer die Frage ab? (0..1)
 * Seltene Begriffe zählen mehr als häufige ("Datenblatt" mehr als "Klimaanlage").
 * Wird im Suchmodus genutzt, damit keine Zufallstreffer als Antwort erscheinen.
 */
export function relevanz(frage, treffer) {
  const begriffe = kernbegriffe(frage);
  if (!begriffe.length) return treffer.map((t) => ({ ...t, abdeckung: 0 }));
  const gesamt = db.prepare('SELECT COUNT(*) AS n FROM suchindex').get().n || 1;
  const gewichte = begriffe.map((terme) => {
    let df = 0;
    try { df = db.prepare('SELECT COUNT(*) AS n FROM suchindex WHERE suchindex MATCH ?').get(terme.map(fts).join(' OR ')).n; } catch { /* leer */ }
    // Begriffe, die nirgends im Gedächtnis vorkommen (Füllwörter, Tippfehler), zählen nicht.
    return df === 0 ? 0 : Math.log(1 + gesamt / (1 + df));
  });
  const summe = gewichte.reduce((a, b) => a + b, 0);
  if (!summe) return treffer.map((t) => ({ ...t, abdeckung: 0 }));
  return treffer.map((t) => {
    const w = new Set(normalisiere(`${t.titel} ${t.text}`).split(' '));
    const wl = [...w];
    let abgedeckt = 0;
    begriffe.forEach((terme, i) => {
      if (terme.some((term) => wl.some((x) => passtWort(term, x)))) abgedeckt += gewichte[i];
    });
    return { ...t, abdeckung: abgedeckt / summe };
  });
}

/** Zerlegt Markdown/Text in Stücke von ca. 1200 Zeichen, bevorzugt an Überschriften/Absätzen. */
export function zerlege(text, max = 1200) {
  const absaetze = String(text || '').split(/\n(?=#{1,4} )|\n\s*\n/);
  const stuecke = [];
  let aktuell = '';
  for (const a of absaetze) {
    const teil = a.trim();
    if (!teil) continue;
    if ((aktuell + '\n\n' + teil).length > max && aktuell) {
      stuecke.push(aktuell);
      aktuell = '';
    }
    if (teil.length > max) {
      for (let i = 0; i < teil.length; i += max) stuecke.push(teil.slice(i, i + max));
    } else {
      aktuell = aktuell ? aktuell + '\n\n' + teil : teil;
    }
  }
  if (aktuell) stuecke.push(aktuell);
  return stuecke.length ? stuecke : [''];
}

const einfuegen = () =>
  db.prepare('INSERT INTO suchindex (titel, text, quelle_typ, quelle_id, bereich, status) VALUES (?, ?, ?, ?, ?, ?)');

function entferne(typ, id) {
  db.prepare('DELETE FROM suchindex WHERE quelle_typ = ? AND quelle_id = ?').run(typ, String(id));
}

// Im Index steht ein normalisierter Suchtext; Titel und Originaltext stehen in eigenen Tabellen.
// Damit die Treffer lesbar bleiben, speichern wir den Originaltext des Stücks in einer Hilfstabelle.
db.exec(`CREATE TABLE IF NOT EXISTS suchstuecke (
  rowid INTEGER PRIMARY KEY, titel TEXT, text TEXT
)`);

function speichereStuecke(typ, id, titel, stuecke, bereich, status, zusatz = '') {
  entferne(typ, id);
  db.prepare(`DELETE FROM suchstuecke WHERE rowid NOT IN (SELECT rowid FROM suchindex)`).run();
  const ins = einfuegen();
  const insText = db.prepare('INSERT INTO suchstuecke (rowid, titel, text) VALUES (?, ?, ?)');
  for (const s of stuecke) {
    const suchtext = normalisiere(`${titel} ${titel} ${zusatz} ${s}`);
    const r = ins.run(normalisiere(titel), suchtext, typ, String(id), bereich, status);
    insText.run(r.lastInsertRowid, titel, s);
  }
}

export function indexiereWissen(id) {
  const w = db.prepare('SELECT * FROM wissen WHERE id = ?').get(id);
  if (!w || w.status === 'archiviert') return entferne('wissen', id);
  speichereStuecke('wissen', id, w.titel, zerlege(w.inhalt), w.bereich, w.status, `${w.kategorie} ${w.tags}`);
}

export function indexiereDokument(id) {
  const d = db.prepare('SELECT * FROM dokumente WHERE id = ?').get(id);
  if (!d || d.status === 'archiviert') return entferne('dokument', id);
  const kopf = `Dokument: ${d.titel}\nDatei: ${d.dateiname}\nKategorie: ${d.kategorie}\n${d.beschreibung || ''}`;
  const stuecke = zerlege(d.text || '').map((s, i) => (i === 0 ? `${kopf}\n\n${s}` : s));
  speichereStuecke('dokument', id, d.titel, stuecke, d.bereich, d.status, `${d.kategorie} ${d.tags} ${d.dateiname}`);
}

export function mitarbeiterText(m) {
  const zeilen = [
    `${m.vorname} ${m.nachname}`,
    m.position && `Position: ${m.position}`,
    m.abteilung && `Abteilung: ${m.abteilung}`,
    m.zustaendigkeiten && `Zuständig für: ${m.zustaendigkeiten}`,
    m.telefon ? `Telefon (Durchwahl): ${m.telefon}` : 'Telefon: keine persönliche Durchwahl hinterlegt – über die Zentrale 02203 3680444',
    m.mobil && `Diensthandy: ${m.mobil}`,
    m.email && `E-Mail: ${m.email}`,
    !m.geprueft && 'Hinweis: Diese Angaben stammen aus einem Import und sind noch nicht von der Geschäftsführung bestätigt.',
  ].filter(Boolean);
  return zeilen.join('\n');
}

export function indexiereMitarbeiter(id) {
  const m = db.prepare('SELECT * FROM mitarbeiter WHERE id = ?').get(id);
  if (!m || m.status !== 'aktiv') return entferne('mitarbeiter', id);
  speichereStuecke(
    'mitarbeiter', id, `Mitarbeiter: ${m.vorname} ${m.nachname}`, [mitarbeiterText(m)],
    'allgemein', 'freigegeben', 'mitarbeiter kollege kollegin team telefon nummer rufnummer durchwahl kontakt zustandig ansprechpartner'
  );
}

export function indexiereAlles() {
  db.exec('DELETE FROM suchindex; DELETE FROM suchstuecke;');
  for (const { id } of db.prepare('SELECT id FROM wissen').all()) indexiereWissen(id);
  for (const { id } of db.prepare('SELECT id FROM dokumente').all()) indexiereDokument(id);
  for (const { id } of db.prepare('SELECT id FROM mitarbeiter').all()) indexiereMitarbeiter(id);
}

/**
 * Sucht passende Textstücke.
 * @param {string} frage
 * @param {{bereiche: string[], nurFreigegeben?: boolean, limit?: number, typen?: string[]}} opt
 */
export function suche(frage, { bereiche, nurFreigegeben = true, limit = 8, typen } = {}) {
  const abfrage = baueAbfrage(frage);
  if (!abfrage || !bereiche?.length) return [];
  const platzhalter = bereiche.map(() => '?').join(',');
  const statusFilter = nurFreigegeben ? `AND s.status = 'freigegeben'` : `AND s.status IN ('freigegeben','entwurf')`;
  const typFilter = typen?.length ? `AND s.quelle_typ IN (${typen.map(() => '?').join(',')})` : '';
  let zeilen;
  try {
    zeilen = db.prepare(`
      SELECT s.rowid, s.quelle_typ, s.quelle_id, s.bereich, s.status, t.titel, t.text, bm25(suchindex, 0, 1) AS rang
      FROM suchindex s JOIN suchstuecke t ON t.rowid = s.rowid
      WHERE suchindex MATCH ? AND s.bereich IN (${platzhalter}) ${statusFilter} ${typFilter}
      ORDER BY rang LIMIT ?`).all(abfrage, ...bereiche, ...(typen || []), limit * 3);
  } catch {
    return [];
  }
  // Höchstens 2 Stücke pro Quelle, damit unterschiedliche Quellen zu Wort kommen.
  const proQuelle = new Map();
  const ergebnis = [];
  for (const z of zeilen) {
    const k = `${z.quelle_typ}:${z.quelle_id}`;
    const n = proQuelle.get(k) || 0;
    if (n >= 2) continue;
    proQuelle.set(k, n + 1);
    ergebnis.push({ ...z, quelle_id: Number(z.quelle_id) });
    if (ergebnis.length >= limit) break;
  }
  return ergebnis;
}
