// Taifun-Anbindung: Termine, Abwesenheiten, Vertretungen, Kunden, Angebote.
//
// Grundsätze
// - Die Daten kommen ausschließlich über die Schnittstelle (n8n liest Taifun aus und schickt sie her).
//   Im Chat wird nichts davon verändert. Ausnahme: Angebotsanfragen, die als Auftrag an n8n/Taifun gehen.
// - Antworten auf diese Fragen werden NICHT von der KI formuliert, sondern direkt aus den Daten gebaut
//   (keine erfundenen Termine oder Namen möglich).
// - Rechte pro Mitarbeiter entscheiden, was er sehen darf (Monteur: eigene Termine; Büro: mehr).
// - Krankheit wird nie gespeichert oder angezeigt, nur „abwesend“.
import { db, protokolliere, transaktion } from './db.js';
import { normalisiere } from './suche.js';

// ---------------------------------------------------------------- Rechte
export const RECHTE = {
  abwesenheiten: 'Urlaub, Abwesenheiten und Büro-Besetzung sehen',
  termine_alle: 'Termine aller Mitarbeiter sehen (eigene sieht jeder)',
  kunden: 'Kundendaten sehen',
  angebote: 'Angebote sehen',
  angebote_betraege: 'Angebotsbeträge sehen',
  angebote_erstellen: 'Angebote anfordern (Auftrag an Taifun)',
};

export function rechteVon(nutzer) {
  if (!nutzer) return [];
  if (nutzer.rolle === 'admin') return Object.keys(RECHTE);
  return db.prepare('SELECT recht FROM mitarbeiter_rechte WHERE mitarbeiter_id = ?').all(nutzer.id).map((r) => r.recht);
}

export function setzeRechte(mitarbeiterId, rechte) {
  db.prepare('DELETE FROM mitarbeiter_rechte WHERE mitarbeiter_id = ?').run(mitarbeiterId);
  for (const r of rechte) if (RECHTE[r]) db.prepare('INSERT INTO mitarbeiter_rechte (mitarbeiter_id, recht) VALUES (?, ?)').run(mitarbeiterId, r);
}

// ---------------------------------------------------------------- Datum & Zeit (Ortszeit Köln)
const TZ = 'Europe/Berlin';
const fmtDatum = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtZeit = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const heute = () => fmtDatum.format(new Date());
export const jetzt = () => fmtZeit.format(new Date()).replace(' ', 'T');
export function plusTage(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const wochentagNr = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const TAGE_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const deDatum = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const uhr = (zeit) => (zeit ? `${Number(zeit.slice(11, 13))}:${zeit.slice(14, 16)} Uhr` : '');

function tagText(iso) {
  const h = heute();
  if (iso === h) return 'heute';
  if (iso === plusTage(h, 1)) return 'morgen';
  if (iso === plusTage(h, 2)) return `übermorgen (${TAGE_KURZ[wochentagNr(iso)]}, ${deDatum(iso)})`;
  return `${TAGE_KURZ[wochentagNr(iso)]}, ${deDatum(iso)}`;
}

/** Zeitangabe aus Taifun/n8n in Ortszeit "JJJJ-MM-TTTHH:MM" umwandeln. */
export function normZeit(wert) {
  const s = String(wert ?? '').trim();
  if (!s) return null;
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/.exec(s); // 19.12.2026 08:00
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${(m[4] || '00').padStart(2, '0')}:${m[5] || '00'}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00`;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return fmtZeit.format(d).replace(' ', 'T');
  }
  m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(s);
  return m ? `${m[1]}T${m[2]}:${m[3]}` : null;
}
const normDatum = (wert) => normZeit(wert)?.slice(0, 10) || null;

/** Datum/Zeitraum aus einer Frage: heute (Standard), morgen, Wochentag, „diese/nächste Woche“, 24.12. */
export function zeitraumAusFrage(frage) {
  const f = normalisiere(frage);
  const h = heute();
  if (/\bubermorgen\b/.test(f)) return { von: plusTage(h, 2), bis: plusTage(h, 2) };
  if (/\bmorgen\b/.test(f)) return { von: plusTage(h, 1), bis: plusTage(h, 1) };
  if (/nachste[nr]? woche/.test(f)) {
    const mo = plusTage(h, ((8 - wochentagNr(h)) % 7) || 7);
    return { von: mo, bis: plusTage(mo, 6), woche: true };
  }
  if (/(diese[nr]?|die) woche/.test(f)) return { von: h, bis: plusTage(h, (7 - wochentagNr(h)) % 7), woche: true };
  const tage = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${tage[i]}\\b`).test(f)) {
      const d = plusTage(h, (i - wochentagNr(h) + 7) % 7);
      return { von: d, bis: d };
    }
  }
  const m = /\b(\d{1,2})\.(\d{1,2})\.?(\d{4})?/.exec(frage);
  if (m) {
    const jahr = m[3] || h.slice(0, 4);
    const d = `${jahr}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return { von: d, bis: d };
  }
  return { von: h, bis: h, standard: true };
}

// ---------------------------------------------------------------- Abgleich (Schnittstelle)
function findeMitarbeiter(eintrag) {
  const nr = eintrag.personalnummer ?? eintrag.mitarbeiter_nr ?? eintrag.mitarbeiter;
  if (nr != null && String(nr).trim()) {
    const m = db.prepare('SELECT id FROM mitarbeiter WHERE extern_id = ?').get(String(nr).trim());
    if (m) return m.id;
    const name = normalisiere(nr);
    const alle = db.prepare(`SELECT id, vorname, nachname FROM mitarbeiter WHERE status = 'aktiv'`).all();
    const treffer = alle.find((x) => normalisiere(`${x.vorname} ${x.nachname}`) === name);
    if (treffer) return treffer.id;
  }
  if (eintrag.email) {
    const m = db.prepare('SELECT id FROM mitarbeiter WHERE lower(email) = lower(?)').get(String(eintrag.email));
    if (m) return m.id;
  }
  return null;
}
const mitarbeiterIdVon = (wert) => (wert == null || wert === '' ? null : findeMitarbeiter({ personalnummer: wert }));

function merkeAbgleich(typ, anzahl, quelle) {
  // Echte Daten ersetzen die Demo-Daten derselben Art
  if (quelle !== 'demo' && ['termine', 'abwesenheiten', 'kunden', 'angebote'].includes(typ)) db.prepare(`DELETE FROM ${typ} WHERE quelle = 'demo'`).run();
  db.prepare(`INSERT INTO abgleiche (typ, zeit, anzahl, quelle) VALUES (?, datetime('now'), ?, ?)
    ON CONFLICT(typ) DO UPDATE SET zeit = excluded.zeit, anzahl = excluded.anzahl, quelle = excluded.quelle`).run(typ, anzahl, quelle);
}

/** Grund einer Abwesenheit grob einordnen. Alles Unbekannte (auch Krankheit) wird zu „abwesend“. */
export function abwesenheitsArt(art) {
  const a = normalisiere(art);
  if (/urlaub|frei|gleitzeit|uberstunden/.test(a)) return 'urlaub';
  if (/schulung|seminar|fortbildung|lehrgang|berufsschule/.test(a)) return 'schulung';
  if (/home|mobil/.test(a)) return 'homeoffice';
  return 'abwesend';
}

/**
 * Termine übernehmen. Mit von/bis werden Termine aus Taifun in diesem Zeitraum, die nicht mehr geliefert werden, gelöscht.
 * Ein Termin kann mehrere Mitarbeiter haben (mitarbeiter: ["1001", "1002"]).
 */
export function gleicheTermineAb({ termine = [], von, bis, quelle = 'taifun' }) {
  const bericht = { gespeichert: 0, geloescht: 0, fehler: [] };
  const gesehen = new Set();
  transaktion(() => {
    termine.forEach((t, i) => {
      const beginn = normZeit(t.beginn ?? t.start ?? t.von);
      if (!beginn) { bericht.fehler.push(`Termin ${t.id ?? i + 1}: Beginn fehlt oder ist unlesbar`); return; }
      const personen = Array.isArray(t.mitarbeiter) ? t.mitarbeiter : [t.personalnummer ?? t.mitarbeiter ?? t.email];
      for (const p of personen) {
        const mid = typeof p === 'object' && p ? findeMitarbeiter(p) : mitarbeiterIdVon(p);
        if (!mid) { bericht.fehler.push(`Termin ${t.id ?? i + 1}: Mitarbeiter „${typeof p === 'object' ? JSON.stringify(p) : p}“ unbekannt`); continue; }
        const extern = `${quelle}:${t.id ?? `${beginn}-${i}`}#${mid}`;
        gesehen.add(extern);
        const ganztags = t.ganztags ? 1 : /^\d{4}-\d{2}-\d{2}$/.test(String(t.beginn ?? '')) ? 1 : 0;
        db.prepare(`INSERT INTO termine (extern_id, mitarbeiter_id, beginn, ende, ganztags, titel, kunde, adresse, ansprechpartner, telefon, auftrag, art, notiz, quelle)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(extern_id) DO UPDATE SET mitarbeiter_id=excluded.mitarbeiter_id, beginn=excluded.beginn, ende=excluded.ende, ganztags=excluded.ganztags,
            titel=excluded.titel, kunde=excluded.kunde, adresse=excluded.adresse, ansprechpartner=excluded.ansprechpartner, telefon=excluded.telefon,
            auftrag=excluded.auftrag, art=excluded.art, notiz=excluded.notiz, aktualisiert=datetime('now')`).run(
          extern, mid, beginn, normZeit(t.ende ?? t.bis), ganztags, String(t.titel ?? t.betreff ?? ''), String(t.kunde ?? ''), String(t.adresse ?? t.ort ?? ''),
          String(t.ansprechpartner ?? ''), String(t.telefon ?? ''), String(t.auftrag ?? t.auftragsnummer ?? ''), String(t.art ?? ''), String(t.notiz ?? t.bemerkung ?? '').slice(0, 1000), quelle);
        bericht.gespeichert++;
      }
    });
    const vonD = normDatum(von);
    const bisD = normDatum(bis);
    if (vonD && bisD) {
      const alt = db.prepare(`SELECT id, extern_id FROM termine WHERE quelle = ? AND substr(beginn, 1, 10) BETWEEN ? AND ?`).all(quelle, vonD, bisD);
      for (const a of alt) if (!gesehen.has(a.extern_id)) { db.prepare('DELETE FROM termine WHERE id = ?').run(a.id); bericht.geloescht++; }
    }
  });
  merkeAbgleich('termine', bericht.gespeichert, quelle);
  return bericht;
}

export function gleicheAbwesenheitenAb({ abwesenheiten = [], vollstaendig = false, quelle = 'taifun' }) {
  const bericht = { gespeichert: 0, geloescht: 0, fehler: [] };
  const gesehen = new Set();
  transaktion(() => {
    abwesenheiten.forEach((a, i) => {
      const mid = findeMitarbeiter(a);
      const von = normDatum(a.von ?? a.beginn);
      const bis = normDatum(a.bis ?? a.ende ?? a.von);
      if (!mid || !von || !bis) { bericht.fehler.push(`Abwesenheit ${a.id ?? i + 1}: Mitarbeiter oder Datum fehlt`); return; }
      const extern = `${quelle}:${a.id ?? `${mid}-${von}`}`;
      gesehen.add(extern);
      db.prepare(`INSERT INTO abwesenheiten (extern_id, mitarbeiter_id, von, bis, art, vertretung_id, quelle) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(extern_id) DO UPDATE SET mitarbeiter_id=excluded.mitarbeiter_id, von=excluded.von, bis=excluded.bis, art=excluded.art,
          vertretung_id=excluded.vertretung_id, aktualisiert=datetime('now')`).run(
        extern, mid, von, bis, abwesenheitsArt(a.art ?? a.grund), mitarbeiterIdVon(a.vertretung ?? a.vertretung_personalnummer), quelle);
      bericht.gespeichert++;
    });
    if (vollstaendig) {
      for (const a of db.prepare('SELECT id, extern_id FROM abwesenheiten WHERE quelle = ?').all(quelle)) {
        if (!gesehen.has(a.extern_id)) { db.prepare('DELETE FROM abwesenheiten WHERE id = ?').run(a.id); bericht.geloescht++; }
      }
    }
  });
  merkeAbgleich('abwesenheiten', bericht.gespeichert, quelle);
  return bericht;
}

/** Dauerhafte Vertretungen aus der Mitarbeiterliste ({personalnummer, vertretung}). */
export function setzeVertretungen(liste = []) {
  let n = 0;
  for (const p of liste) {
    if (p.vertretung === undefined && p.vertretung_personalnummer === undefined) continue;
    const mid = findeMitarbeiter(p);
    if (!mid) continue;
    db.prepare('UPDATE mitarbeiter SET vertretung_id = ? WHERE id = ?').run(mitarbeiterIdVon(p.vertretung ?? p.vertretung_personalnummer), mid);
    n++;
  }
  return n;
}

export function gleicheKundenAb({ kunden = [], quelle = 'taifun' }) {
  const bericht = { gespeichert: 0, fehler: [] };
  transaktion(() => {
    kunden.forEach((k, i) => {
      if (!k.name) { bericht.fehler.push(`Kunde ${k.kundennummer ?? k.id ?? i + 1}: Name fehlt`); return; }
      db.prepare(`INSERT INTO kunden (extern_id, name, strasse, plz, ort, telefon, email, ansprechpartner, notiz, quelle) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(extern_id) DO UPDATE SET name=excluded.name, strasse=excluded.strasse, plz=excluded.plz, ort=excluded.ort, telefon=excluded.telefon,
          email=excluded.email, ansprechpartner=excluded.ansprechpartner, notiz=excluded.notiz, aktualisiert=datetime('now')`).run(
        `${quelle}:${k.kundennummer ?? k.id ?? k.name}`, String(k.name), String(k.strasse ?? ''), String(k.plz ?? ''), String(k.ort ?? ''),
        String(k.telefon ?? ''), String(k.email ?? ''), String(k.ansprechpartner ?? ''), String(k.notiz ?? '').slice(0, 1000), quelle);
      bericht.gespeichert++;
    });
  });
  merkeAbgleich('kunden', bericht.gespeichert, quelle);
  return bericht;
}

export function gleicheAngeboteAb({ angebote = [], quelle = 'taifun' }) {
  const bericht = { gespeichert: 0, fehler: [] };
  transaktion(() => {
    angebote.forEach((a, i) => {
      const nummer = String(a.nummer ?? a.belegnummer ?? a.id ?? '');
      if (!nummer) { bericht.fehler.push(`Angebot ${i + 1}: Nummer fehlt`); return; }
      const kunde = a.kundennummer ? db.prepare('SELECT id, name FROM kunden WHERE extern_id = ?').get(`${quelle}:${a.kundennummer}`) : null;
      const betrag = a.betrag_netto ?? a.netto ?? null;
      db.prepare(`INSERT INTO angebote (extern_id, nummer, kunde_id, kunde_name, titel, datum, betrag_netto, status, bearbeiter, quelle) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(extern_id) DO UPDATE SET nummer=excluded.nummer, kunde_id=excluded.kunde_id, kunde_name=excluded.kunde_name, titel=excluded.titel,
          datum=excluded.datum, betrag_netto=excluded.betrag_netto, status=excluded.status, bearbeiter=excluded.bearbeiter, aktualisiert=datetime('now')`).run(
        `${quelle}:${nummer}`, nummer, kunde?.id ?? null, String(a.kunde ?? kunde?.name ?? ''), String(a.titel ?? a.betreff ?? ''), normDatum(a.datum) ?? '',
        betrag == null || betrag === '' ? null : Number(String(betrag).replace(/\./g, '').replace(',', '.')), String(a.status ?? ''), String(a.bearbeiter ?? ''), quelle);
      bericht.gespeichert++;
    });
  });
  merkeAbgleich('angebote', bericht.gespeichert, quelle);
  return bericht;
}

export function abgleichStatus() {
  const zaehle = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
  return {
    abgleiche: db.prepare('SELECT * FROM abgleiche ORDER BY typ').all(),
    anzahl: { termine: zaehle('termine'), abwesenheiten: zaehle('abwesenheiten'), kunden: zaehle('kunden'), angebote: zaehle('angebote') },
    demo: db.prepare(`SELECT COUNT(*) n FROM termine WHERE quelle = 'demo'`).get().n > 0,
  };
}

// ---------------------------------------------------------------- Angebotsanfragen
export function legeAngebotsanfrageAn({ nutzerId, beschreibung, kundeId = null, kundeText = '' }) {
  const id = Number(db.prepare('INSERT INTO angebotsanfragen (kunde_id, kunde_text, beschreibung, erstellt_von) VALUES (?, ?, ?, ?)')
    .run(kundeId, kundeText, beschreibung, nutzerId).lastInsertRowid);
  protokolliere(nutzerId, 'angebotsanfrage', { id });
  return id;
}

export function angebotsanfrage(id) {
  return db.prepare(`SELECT a.*, k.name AS kunde_name, k.extern_id AS kunde_extern, m.vorname || ' ' || m.nachname AS von, m.email AS von_email
    FROM angebotsanfragen a LEFT JOIN kunden k ON k.id = a.kunde_id LEFT JOIN mitarbeiter m ON m.id = a.erstellt_von WHERE a.id = ?`).get(id);
}

// ---------------------------------------------------------------- Verstehen der Frage
const STATUS_TEXT = { urlaub: 'im Urlaub', abwesend: 'nicht da', schulung: 'auf Schulung', homeoffice: 'im Homeoffice' };
const nameVon = (m) => `${m.vorname} ${m.nachname}`;

/** Erwähnte Mitarbeiter in einer Frage (voller Name, Nachname oder eindeutiger Vorname). */
export function erwaehnteMitarbeiter(frage) {
  const woerter = new Set(normalisiere(frage).split(' '));
  const f = ` ${normalisiere(frage)} `;
  const alle = db.prepare(`SELECT * FROM mitarbeiter WHERE status = 'aktiv'`).all();
  const voll = alle.filter((m) => f.includes(` ${normalisiere(nameVon(m))} `));
  if (voll.length) return voll;
  const nach = alle.filter((m) => normalisiere(m.nachname).length >= 4 && woerter.has(normalisiere(m.nachname)));
  if (nach.length) return nach;
  const vor = alle.filter((m) => normalisiere(m.vorname).length >= 3 && woerter.has(normalisiere(m.vorname)));
  const proName = new Map();
  for (const m of vor) proName.set(normalisiere(m.vorname), [...(proName.get(normalisiere(m.vorname)) || []), m]);
  return [...proName.values()].filter((l) => l.length === 1).flat(); // nur eindeutige Vornamen
}

const KUNDEN_FUELL = new Set(['gmbh', 'co', 'kg', 'ag', 'ug', 'ohg', 'gbr', 'mbh', 'und', 'der', 'die', 'das', 'demo', 'kunde', 'firma', 'herr', 'frau', 'dr', 'e', 'v']);
export function erwaehnterKunde(frage) {
  const woerter = new Set(normalisiere(frage).split(' '));
  let bester = null;
  for (const k of db.prepare('SELECT * FROM kunden').all()) {
    const teile = normalisiere(k.name).split(' ').filter((t) => t.length >= 3 && !KUNDEN_FUELL.has(t));
    const treffer = teile.filter((t) => woerter.has(t)).length;
    if (treffer && (!bester || treffer > bester.treffer)) bester = { kunde: k, treffer };
  }
  return bester?.kunde || null;
}

/** Welche Art von Live-Frage ist das? null = normale Wissensfrage. */
export function erkenneAbsicht(frage) {
  const f = ` ${normalisiere(frage)} `;
  const wissensfrage = /\b(wie|was mache|was muss ich|beantrag|antrag|einreich|vereinbar|absag|verschieb|regel|darf ich|wie viele|wieviele)\b/.test(f);
  if (/angebot/.test(f) && /\b(erstell|anleg|schreib|mach|vorbereit|fertig mach|brauch)/.test(f) && !/\bwie\b/.test(f)) return 'angebot_erstellen';
  if (/angebot/.test(f) && !wissensfrage) return 'angebot';
  if (/vertret|vertritt/.test(f) && !/\bwie\b/.test(f)) return 'vertretung';
  if (/(urlaub|abwesend|nicht da|krank|frei hat|fehlt)/.test(f) && /\b(wer|ist|hat|sind|haben)\b/.test(f) && !wissensfrage) return 'abwesenheit';
  if (/(im buro|buro besetzt|im haus|anwesend|heute da|morgen da|\bda\b|wer ist da|wer ist heute)/.test(f) && !wissensfrage) {
    // „Ist Björn heute da?“ fragt nach einer Person, „Wer ist heute im Büro?“ nach der Besetzung
    if (!/\bwer\b/.test(f) && erwaehnteMitarbeiter(frage).length) return 'abwesenheit';
    if (/(im buro|buro besetzt|im haus|anwesend|heute da|wer ist da|wer ist heute)/.test(f)) return 'buero';
  }
  if (/(termin|einsatz|einsatze|baustelle|wo muss ich|wohin muss ich|was steht an|was habe ich|tour)/.test(f) && !wissensfrage) return 'termin';
  if (/\b(kunde|kunden|kontakt|adresse|telefon|nummer|ansprechpartner|anschrift)\b/.test(f) && erwaehnterKunde(frage)) return 'kunde';
  return null;
}

// ---------------------------------------------------------------- Antworten
function standHinweis(typ) {
  const a = db.prepare('SELECT zeit, quelle FROM abgleiche WHERE typ = ?').get(typ);
  if (!a) return '';
  if (a.quelle === 'demo') return '\n\n(Demo-Daten zum Ausprobieren)';
  const z = fmtZeit.format(new Date(`${a.zeit.replace(' ', 'T')}Z`));
  return `\n\n(Stand Taifun: ${deDatum(z.slice(0, 10))} ${z.slice(11, 16)} Uhr)`;
}
const nichtAngebunden = (was) => `${was} sind noch nicht mit Taifun verbunden. Sobald die Anbindung steht, kann ich das beantworten – bis dahin bitte im Büro nachfragen.`;
const keinRecht = 'Dafür haben Sie keine Freigabe. Bitte wenden Sie sich ans Büro.';
const mapsLink = (adresse) => (adresse ? ` – [Route](https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(adresse)})` : '');

function terminZeile(t, mitDatum, mitName) {
  const bisZeit = t.ende && t.ende.slice(0, 10) === t.beginn.slice(0, 10) ? uhr(t.ende) : '';
  const zeit = t.ganztags ? 'ganztägig' : bisZeit ? `${uhr(t.beginn).replace(' Uhr', '')}–${bisZeit}` : uhr(t.beginn);
  const wann = mitDatum ? `${tagText(t.beginn.slice(0, 10))}, ${zeit}` : zeit;
  const was = [t.art && t.titel && !normalisiere(t.titel).includes(normalisiere(t.art)) ? `${t.art}: ${t.titel}` : t.titel || t.art || 'Termin',
    t.kunde && `bei ${t.kunde}`].filter(Boolean).join(' ');
  const extra = [t.adresse, t.auftrag && `Auftrag ${t.auftrag}`, t.ansprechpartner && `Ansprechpartner: ${t.ansprechpartner}${t.telefon ? `, ${t.telefon}` : ''}`].filter(Boolean).join(' · ');
  return `- **${wann}**${mitName ? ` – ${mitName}` : ''}: ${was}${extra ? ` (${extra})` : ''}${mapsLink(t.adresse)}${t.notiz ? `\n  Hinweis: ${t.notiz}` : ''}`;
}

function antwortTermine(frage, nutzer, rechte) {
  if (!db.prepare('SELECT 1 FROM termine LIMIT 1').get() && !db.prepare(`SELECT 1 FROM abgleiche WHERE typ='termine'`).get()) return nichtAngebunden('Termine');
  const personen = erwaehnteMitarbeiter(frage).filter((m) => m.id !== nutzer.id);
  const fragtEigene = !personen.length || /\b(mein|meine|meinen|ich|mir|mich)\b/.test(normalisiere(frage));
  const ziel = fragtEigene ? db.prepare('SELECT * FROM mitarbeiter WHERE id = ?').get(nutzer.id) : personen[0];
  if (!fragtEigene && !rechte.includes('termine_alle')) return `Termine von Kollegen kann ich Ihnen leider nicht zeigen – Sie sehen nur Ihre eigenen. ${keinRecht}`;
  const z = zeitraumAusFrage(frage);
  const wer = fragtEigene ? 'Sie' : nameVon(ziel);
  const naechster = /\bnachste[nrs]?\b/.test(normalisiere(frage)) && z.standard;
  let liste;
  if (naechster) {
    liste = db.prepare(`SELECT * FROM termine WHERE mitarbeiter_id = ? AND (beginn >= ? OR (ende IS NOT NULL AND ende >= ?)) ORDER BY beginn LIMIT 1`).all(ziel.id, jetzt(), jetzt());
    if (!liste.length) return `${fragtEigene ? 'Sie haben' : `${wer} hat`} aktuell keine anstehenden Termine in Taifun.${standHinweis('termine')}`;
    const t = liste[0];
    return `${fragtEigene ? 'Ihr' : `Der nächste Termin von ${wer} ist`}${fragtEigene ? ' nächster Termin ist' : ''} ${tagText(t.beginn.slice(0, 10))}:\n${terminZeile(t, false)}${standHinweis('termine')}`;
  }
  liste = db.prepare(`SELECT * FROM termine WHERE mitarbeiter_id = ? AND substr(beginn, 1, 10) BETWEEN ? AND ? ORDER BY beginn`).all(ziel.id, z.von, z.bis);
  const wannText = z.woche ? (z.von === heute() ? 'diese Woche' : 'nächste Woche') : tagText(z.von);
  if (!liste.length) return `${fragtEigene ? 'Sie haben' : `${wer} hat`} ${wannText} keine Termine in Taifun.${standHinweis('termine')}`;
  const kopf = `${fragtEigene ? 'Sie haben' : `${wer} hat`} ${wannText} ${liste.length === 1 ? 'einen Termin' : `${liste.length} Termine`}:`;
  return `${kopf}\n${liste.map((t) => terminZeile(t, Boolean(z.woche))).join('\n')}${standHinweis('termine')}`;
}

function abwesendeAm(tag) {
  return db.prepare(`SELECT a.*, m.vorname, m.nachname, v.vorname AS v_vorname, v.nachname AS v_nachname
    FROM abwesenheiten a JOIN mitarbeiter m ON m.id = a.mitarbeiter_id LEFT JOIN mitarbeiter v ON v.id = a.vertretung_id
    WHERE ? BETWEEN a.von AND a.bis AND m.status = 'aktiv' ORDER BY m.nachname`).all(tag);
}

function antwortAbwesenheit(frage, rechte) {
  if (!rechte.includes('abwesenheiten')) return keinRecht;
  if (!db.prepare(`SELECT 1 FROM abgleiche WHERE typ='abwesenheiten'`).get()) return nichtAngebunden('Urlaub und Abwesenheiten');
  const z = zeitraumAusFrage(frage);
  const tag = z.von;
  const person = erwaehnteMitarbeiter(frage)[0];
  const liste = abwesendeAm(tag);
  const bisText = (a) => (a.bis !== tag ? ` bis ${tagText(a.bis) === 'morgen' ? 'morgen' : deDatum(a.bis)}` : '');
  const vertretungText = (a) => (a.v_vorname ? `, Vertretung: ${a.v_vorname} ${a.v_nachname}` : '');
  if (person) {
    const a = liste.find((x) => x.mitarbeiter_id === person.id);
    if (!a) return `${nameVon(person)} ist ${tagText(tag)} laut Plan da.${standHinweis('abwesenheiten')}`;
    return `${nameVon(person)} ist ${tagText(tag)} ${STATUS_TEXT[a.art]}${bisText(a)}${vertretungText(a)}.${standHinweis('abwesenheiten')}`;
  }
  if (z.woche) {
    const woche = db.prepare(`SELECT a.*, m.vorname, m.nachname, v.vorname AS v_vorname, v.nachname AS v_nachname
      FROM abwesenheiten a JOIN mitarbeiter m ON m.id = a.mitarbeiter_id LEFT JOIN mitarbeiter v ON v.id = a.vertretung_id
      WHERE a.von <= ? AND a.bis >= ? AND m.status = 'aktiv' ORDER BY a.von, m.nachname`).all(z.bis, z.von);
    const wann = z.von === heute() ? 'Diese Woche' : 'Nächste Woche';
    if (!woche.length) return `${wann} ist laut Plan niemand im Urlaub oder abwesend.${standHinweis('abwesenheiten')}`;
    return `${wann} nicht im Haus:\n${woche.map((a) => `- ${a.vorname} ${a.nachname}: ${STATUS_TEXT[a.art]} ${a.von === a.bis ? `am ${deDatum(a.von)}` : `${deDatum(a.von)}–${deDatum(a.bis)}`}${vertretungText(a)}`).join('\n')}${standHinweis('abwesenheiten')}`;
  }
  const nurUrlaub = /urlaub/.test(normalisiere(frage));
  const urlaub = liste.filter((a) => a.art === 'urlaub');
  const andere = liste.filter((a) => a.art !== 'urlaub');
  if (!liste.length) return `${tagText(tag)[0].toUpperCase() + tagText(tag).slice(1)} ist laut Plan niemand im Urlaub oder abwesend.${standHinweis('abwesenheiten')}`;
  const teile = [];
  if (urlaub.length) teile.push(`Im Urlaub: ${urlaub.map((a) => `${a.vorname} ${a.nachname}${bisText(a)}${vertretungText(a)}`).join('; ')}.`);
  else if (nurUrlaub) teile.push(`${tagText(tag)[0].toUpperCase() + tagText(tag).slice(1)} ist niemand im Urlaub.`);
  if (andere.length) teile.push(`Außerdem nicht im Haus: ${andere.map((a) => `${a.vorname} ${a.nachname} (${STATUS_TEXT[a.art]}${bisText(a)})`).join(', ')}.`);
  return `${teile.join(' ')}${standHinweis('abwesenheiten')}`;
}

const BUERO_ABTEILUNGEN = ['geschaftsfuhrung', 'buro', 'projektleitung', 'verwaltung'];
function antwortBuero(frage, rechte) {
  if (!rechte.includes('abwesenheiten')) return keinRecht;
  if (!db.prepare(`SELECT 1 FROM abgleiche WHERE typ='abwesenheiten'`).get()) return nichtAngebunden('Anwesenheiten');
  const tag = zeitraumAusFrage(frage).von;
  const abwesend = new Map(abwesendeAm(tag).map((a) => [a.mitarbeiter_id, a]));
  const buero = db.prepare(`SELECT * FROM mitarbeiter WHERE status = 'aktiv' ORDER BY nachname`).all()
    .filter((m) => BUERO_ABTEILUNGEN.includes(normalisiere(m.abteilung)));
  const da = buero.filter((m) => !abwesend.has(m.id) || abwesend.get(m.id).art === 'homeoffice');
  const weg = buero.filter((m) => abwesend.has(m.id) && abwesend.get(m.id).art !== 'homeoffice');
  const wann = tagText(tag);
  if ([0, 6].includes(wochentagNr(tag))) return `${wann[0].toUpperCase() + wann.slice(1)} ist ${TAGE[wochentagNr(tag)]} – das Büro ist laut Plan nicht besetzt. Telefonisch ist die Zentrale Mo–Fr von 8 bis 16 Uhr erreichbar.`;
  let text = da.length
    ? `${wann[0].toUpperCase() + wann.slice(1)} laut Plan im Büro: ${da.map((m) => `${nameVon(m)}${abwesend.get(m.id)?.art === 'homeoffice' ? ' (Homeoffice)' : ''}`).join(', ')}.`
    : `${wann[0].toUpperCase() + wann.slice(1)} ist laut Plan niemand aus dem Büro da.`;
  if (weg.length) text += ` Nicht da: ${weg.map((m) => `${nameVon(m)} (${STATUS_TEXT[abwesend.get(m.id).art]})`).join(', ')}.`;
  return text + standHinweis('abwesenheiten');
}

function antwortVertretung(frage, rechte) {
  const person = erwaehnteMitarbeiter(frage)[0];
  if (!person) return 'Von wem möchten Sie die Vertretung wissen? Bitte mit Namen fragen, z. B. „Wer vertritt Muhammed Erikli?“';
  const kontakt = (m) => `${nameVon(m)}${m.telefon ? ` (${m.telefon})` : ''}`;
  const a = rechte.includes('abwesenheiten') ? abwesendeAm(heute()).find((x) => x.mitarbeiter_id === person.id) : null;
  if (a?.vertretung_id) {
    const v = db.prepare('SELECT * FROM mitarbeiter WHERE id = ?').get(a.vertretung_id);
    return `${nameVon(person)} ist ${STATUS_TEXT[a.art]}${a.bis !== heute() ? ` bis ${deDatum(a.bis)}` : ''} und wird von ${kontakt(v)} vertreten.${standHinweis('abwesenheiten')}`;
  }
  if (person.vertretung_id) {
    const v = db.prepare(`SELECT * FROM mitarbeiter WHERE id = ? AND status = 'aktiv'`).get(person.vertretung_id);
    const vWeg = v && rechte.includes('abwesenheiten') ? abwesendeAm(heute()).find((x) => x.mitarbeiter_id === v.id) : null;
    if (v) return `Die Vertretung von ${nameVon(person)} ist ${kontakt(v)}.${a ? ` ${person.vorname} ist heute ${STATUS_TEXT[a.art]}.` : ''}${vWeg ? ` Achtung: ${v.vorname} ist selbst gerade ${STATUS_TEXT[vWeg.art]}${vWeg.bis !== heute() ? ` bis ${deDatum(vWeg.bis)}` : ''} – bitte im Büro nachfragen.` : ''}`;
  }
  return null; // nichts hinterlegt → normale Suche / Weiterleitung an die GF
}

function antwortAngebot(frage, rechte) {
  if (!rechte.includes('angebote')) return keinRecht;
  if (!db.prepare(`SELECT 1 FROM abgleiche WHERE typ='angebote'`).get()) return nichtAngebunden('Angebote');
  const nummer = /\b([A-Z]{0,3}[- ]?\d{2,4}[-/]\d{2,6})\b/i.exec(frage)?.[1];
  const kunde = erwaehnterKunde(frage);
  let liste = [];
  if (nummer) liste = db.prepare('SELECT * FROM angebote WHERE nummer LIKE ? ORDER BY datum DESC LIMIT 5').all(`%${nummer.replace(/\s/g, '')}%`);
  if (!liste.length && kunde) liste = db.prepare('SELECT * FROM angebote WHERE kunde_id = ? OR kunde_name = ? ORDER BY datum DESC LIMIT 5').all(kunde.id, kunde.name);
  if (!kunde && !nummer) return 'Für welchen Kunden? Ich habe in der Frage keinen bekannten Kunden gefunden – bitte den Firmennamen oder die Angebotsnummer nennen.';
  if (!liste.length) return `Für ${kunde ? kunde.name : `Nr. ${nummer}`} habe ich kein Angebot in Taifun gefunden.${standHinweis('angebote')}`;
  const betrag = (a) => (rechte.includes('angebote_betraege') && a.betrag_netto != null ? `, ${a.betrag_netto.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })} netto` : '');
  const zeile = (a) => `- **${a.nummer}**${a.datum ? ` vom ${deDatum(a.datum)}${a.datum.slice(0, 4)}` : ''}: ${a.titel || 'Angebot'}${a.status ? ` – ${a.status}` : ''}${betrag(a)}${a.bearbeiter ? ` (Bearbeiter: ${a.bearbeiter})` : ''}`;
  const name = kunde?.name || liste[0].kunde_name;
  return `${liste.length === 1 ? `Für ${name} gibt es ein Angebot` : `Für ${name} gibt es ${liste.length} Angebote`}:\n${liste.map(zeile).join('\n')}${standHinweis('angebote')}`;
}

function antwortKunde(frage, rechte) {
  if (!rechte.includes('kunden')) return keinRecht;
  const k = erwaehnterKunde(frage);
  if (!k) return null;
  const adresse = [k.strasse, [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const teile = [`**${k.name}**`, adresse && `${adresse}${mapsLink(adresse)}`, k.ansprechpartner && `Ansprechpartner: ${k.ansprechpartner}`,
    k.telefon && `Telefon: ${k.telefon}`, k.email && `E-Mail: ${k.email}`, k.notiz && `Hinweis: ${k.notiz}`].filter(Boolean);
  return teile.join('\n') + standHinweis('kunden');
}

function antwortAngebotErstellen(frage, nutzer, rechte) {
  if (!rechte.includes('angebote_erstellen')) return { text: `Angebote anfordern dürfen Sie leider nicht. ${keinRecht}` };
  const kunde = erwaehnterKunde(frage);
  const kundeText = kunde ? kunde.name : (/\bfür\s+(?:den kunden\s+|die firma\s+|kunde\s+)?(.+?)(?:\s+(?:über|ueber|mit|zu|zur|zum|wegen)\s|[.?!]|$)/i.exec(frage)?.[1] || '').trim();
  if (!kundeText) return { text: 'Für welchen Kunden soll das Angebot sein? Bitte so formulieren: „Erstelle ein Angebot für Firma Muster über Wartung von 3 Split-Geräten.“' };
  const id = legeAngebotsanfrageAn({ nutzerId: nutzer.id, beschreibung: frage, kundeId: kunde?.id ?? null, kundeText });
  return {
    text: `Alles klar – die Angebotsanfrage für ${kundeText} ist angelegt (Anfrage Nr. ${id}) und geht jetzt an Taifun.${kunde ? '' : ' Der Kunde ist noch nicht in Taifun hinterlegt bzw. wurde nicht eindeutig erkannt – das Büro prüft das.'} Den Stand sehen Sie unter „Meine Fragen“.`,
    angebotsanfrage: id,
  };
}

/**
 * Beantwortet Live-Fragen (Termine, Urlaub, Büro, Vertretung, Angebote, Kunden).
 * Rückgabe null = keine Live-Frage (oder nichts hinterlegt) → normale Wissenssuche.
 */
export function beantworteLive(frage, nutzer) {
  const absicht = erkenneAbsicht(frage);
  if (!absicht) return null;
  const rechte = rechteVon(nutzer);
  let ergebnis;
  switch (absicht) {
    case 'termin': ergebnis = { text: antwortTermine(frage, nutzer, rechte) }; break;
    case 'abwesenheit': ergebnis = { text: antwortAbwesenheit(frage, rechte) }; break;
    case 'buero': ergebnis = { text: antwortBuero(frage, rechte) }; break;
    case 'vertretung': { const t = antwortVertretung(frage, rechte); ergebnis = t && { text: t }; break; }
    case 'angebot': ergebnis = { text: antwortAngebot(frage, rechte) }; break;
    case 'kunde': { const t = antwortKunde(frage, rechte); ergebnis = t && { text: t }; break; }
    case 'angebot_erstellen': ergebnis = antwortAngebotErstellen(frage, nutzer, rechte); break;
    default: ergebnis = null;
  }
  return ergebnis ? { ...ergebnis, absicht } : null;
}

// ---------------------------------------------------------------- Demo-Daten zum Üben
const DEMO_KUNDEN = [
  { kundennummer: 'D-10001', name: 'Musterbäckerei Sonnenschein GmbH', strasse: 'Musterweg 1', plz: '51149', ort: 'Köln', telefon: '0221 000 0001', ansprechpartner: 'Frau Beispiel' },
  { kundennummer: 'D-10002', name: 'Hotel Rheinblick Demo', strasse: 'Am Ufer 5', plz: '53111', ort: 'Bonn', telefon: '0228 000 0002', ansprechpartner: 'Herr Probe' },
  { kundennummer: 'D-10003', name: 'Beispiel Logistik GmbH', strasse: 'Lagerstraße 12', plz: '51373', ort: 'Leverkusen', telefon: '0214 000 0003', ansprechpartner: 'Frau Test' },
  { kundennummer: 'D-10004', name: 'Praxis Dr. Muster', strasse: 'Gesundweg 3', plz: '40213', ort: 'Düsseldorf', telefon: '0211 000 0004', ansprechpartner: 'Dr. Muster' },
  { kundennummer: 'D-10005', name: 'Frischmarkt Nord Demo', strasse: 'Marktplatz 7', plz: '50667', ort: 'Köln', telefon: '0221 000 0005', ansprechpartner: 'Herr Kühl', notiz: 'Kühlraum-Notdienstvertrag (Demo)' },
];

export function erzeugeDemoDaten() {
  const h = heute();
  const werktage = [];
  for (let i = 0; werktage.length < 10; i++) { const d = plusTage(h, i); if (![0, 6].includes(wochentagNr(d))) werktage.push(d); }
  const finde = (vn, nn) => db.prepare('SELECT * FROM mitarbeiter WHERE vorname = ? AND nachname = ?').get(vn, nn);
  const techniker = db.prepare(`SELECT * FROM mitarbeiter WHERE status = 'aktiv' AND abteilung = 'Technik' ORDER BY id LIMIT 5`).all();
  const ensar = finde('Ensar', 'Karail');
  if (ensar && !techniker.some((t) => t.id === ensar.id)) techniker.unshift(ensar);
  const bjoern = finde('Björn', 'Oberzier');
  const buero = db.prepare(`SELECT * FROM mitarbeiter WHERE status = 'aktiv' AND abteilung = 'Büro' ORDER BY id`).all();
  const nr = (m) => m.extern_id || `${m.vorname} ${m.nachname}`;

  transaktion(() => {
    for (const t of ['termine', 'abwesenheiten', 'angebote', 'kunden']) db.prepare(`DELETE FROM ${t} WHERE quelle = 'demo'`).run();
  });
  gleicheKundenAb({ kunden: DEMO_KUNDEN, quelle: 'demo' });
  const arten = [
    ['Wartung', 'Wartung Split-Klimaanlagen (3 Geräte)'], ['Störung', 'Kühlraum kühlt nicht richtig'], ['Montage', 'Montage Multisplit-Anlage'],
    ['Besichtigung', 'Aufmaß für neue Klimaanlage'], ['Wartung', 'Dichtheitsprüfung Kälteanlage'], ['Montage', 'Inbetriebnahme Wärmepumpe'],
  ];
  const termine = [];
  let n = 0;
  werktage.forEach((tag, ti) => {
    techniker.forEach((m, mi) => {
      for (const [stunde, dauer] of [[8, 2], [11, 3]].slice(0, (ti + mi) % 3 === 0 ? 1 : 2)) {
        const k = DEMO_KUNDEN[(ti + mi + stunde) % DEMO_KUNDEN.length];
        const [art, titel] = arten[(ti * 2 + mi + stunde) % arten.length];
        termine.push({ id: `demo-${++n}`, personalnummer: nr(m), beginn: `${tag}T${String(stunde).padStart(2, '0')}:00`, ende: `${tag}T${String(stunde + dauer).padStart(2, '0')}:00`,
          titel, art, kunde: k.name, adresse: `${k.strasse}, ${k.plz} ${k.ort}`, ansprechpartner: k.ansprechpartner, telefon: k.telefon, auftrag: `DEMO-${2600 + n}`,
          notiz: art === 'Störung' ? 'Kunde vorher anrufen, Zugang über Hintereingang.' : '' });
      }
    });
    if (bjoern && ti % 2 === 0) {
      const k = DEMO_KUNDEN[ti % DEMO_KUNDEN.length];
      termine.push({ id: `demo-${++n}`, personalnummer: nr(bjoern), beginn: `${tag}T10:00`, ende: `${tag}T11:30`, titel: 'Baustellenbesprechung', art: 'Besprechung',
        kunde: k.name, adresse: `${k.strasse}, ${k.plz} ${k.ort}` });
    }
  });
  gleicheTermineAb({ termine, quelle: 'demo' });

  const abw = [];
  const andereTechniker = techniker.filter((t) => t.id !== ensar?.id); // Demo-Monteur selbst bleibt verfügbar
  const urlauber = buero.find((m) => m.vorname !== 'Muhammed') || andereTechniker[1];
  const vertreter = buero.find((m) => m.vorname === 'Muhammed') || buero[0];
  if (urlauber) abw.push({ id: 'demo-a1', personalnummer: nr(urlauber), von: plusTage(h, -2), bis: werktage[4], art: 'Urlaub', vertretung: vertreter ? nr(vertreter) : undefined });
  if (andereTechniker[0]) abw.push({ id: 'demo-a2', personalnummer: nr(andereTechniker[0]), von: h, bis: werktage[0], art: 'abwesend' });
  if (andereTechniker[2]) abw.push({ id: 'demo-a3', personalnummer: nr(andereTechniker[2]), von: werktage[2], bis: werktage[3], art: 'Schulung' });
  gleicheAbwesenheitenAb({ abwesenheiten: abw, quelle: 'demo' });
  // Termine von Abwesenden an diesen Tagen entfernen (sonst widersprüchlich)
  for (const a of db.prepare(`SELECT * FROM abwesenheiten WHERE quelle = 'demo'`).all()) {
    db.prepare(`DELETE FROM termine WHERE quelle = 'demo' AND mitarbeiter_id = ? AND substr(beginn, 1, 10) BETWEEN ? AND ?`).run(a.mitarbeiter_id, a.von, a.bis);
  }
  // Dauerhafte Vertretungen (nur setzen, wo noch keine hinterlegt ist)
  if (vertreter && urlauber) {
    db.prepare('UPDATE mitarbeiter SET vertretung_id = ? WHERE id = ? AND vertretung_id IS NULL').run(vertreter.id, urlauber.id);
    db.prepare('UPDATE mitarbeiter SET vertretung_id = ? WHERE id = ? AND vertretung_id IS NULL').run(urlauber.id, vertreter.id);
  }

  gleicheAngeboteAb({ quelle: 'demo', angebote: [
    { nummer: 'AN-DEMO-101', kundennummer: 'D-10001', titel: 'Klimatisierung Verkaufsraum (2 Wandgeräte)', datum: plusTage(h, -20), betrag_netto: 6890, status: 'offen', bearbeiter: bjoern ? nameVon(bjoern) : '' },
    { nummer: 'AN-DEMO-102', kundennummer: 'D-10002', titel: 'Wartungsvertrag 12 Zimmergeräte', datum: plusTage(h, -9), betrag_netto: 2450, status: 'angenommen', bearbeiter: bjoern ? nameVon(bjoern) : '' },
    { nummer: 'AN-DEMO-103', kundennummer: 'D-10003', titel: 'Kühlzelle 3×4 m mit Verflüssigungssatz', datum: plusTage(h, -3), betrag_netto: 18400, status: 'offen' },
    { nummer: 'AN-DEMO-104', kundennummer: 'D-10005', titel: 'Austausch Verdampfer Kühlraum', datum: plusTage(h, -40), betrag_netto: 3120, status: 'abgelehnt' },
    { nummer: 'AN-DEMO-105', kundennummer: 'D-10001', titel: 'Wartung Bestandsanlage', datum: plusTage(h, -1), betrag_netto: 380, status: 'offen' },
  ] });
  protokolliere(null, 'demo_daten_erzeugt', { termine: termine.length });
  return abgleichStatus();
}

/** Im Demo-Modus: Demo-Termine aktuell halten (sonst liegen sie nach ein paar Tagen in der Vergangenheit). */
export function demoDatenAuffrischen() {
  if (process.env.DEMO_MODUS === '0') return;
  const echteDaten = db.prepare(`SELECT 1 FROM abgleiche WHERE quelle != 'demo' AND typ != 'mitarbeiter'`).get();
  if (echteDaten) return;
  const zukunft = db.prepare(`SELECT 1 FROM termine WHERE quelle = 'demo' AND beginn >= ?`).get(plusTage(heute(), 5));
  if (!zukunft) erzeugeDemoDaten();
}
