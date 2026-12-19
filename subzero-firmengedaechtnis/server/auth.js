// Anmeldung, Sitzungen und Rechte.
// Rollen:
//   admin      – Geschäftsführung: alles sehen, freigeben, Mitarbeiter und Freigaben verwalten.
//   redakteur  – darf Wissen und Dokumente vorschlagen (landen als Entwurf), aber NICHT freigeben.
//   mitarbeiter– darf fragen, freigegebene Inhalte seiner Bereiche lesen und herunterladen, Korrekturen melden.
import crypto from 'node:crypto';
import { db } from './db.js';

const SITZUNG_TAGE = Number(process.env.SITZUNG_TAGE || 30);
const COOKIE = 'sz_sitzung';

export function hashePasswort(passwort) {
  const salz = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(passwort), salz, 64).toString('hex');
  return `scrypt$${salz}$${hash}`;
}

export function pruefePasswort(passwort, gespeichert) {
  if (!gespeichert) return false;
  const [, salz, hash] = gespeichert.split('$');
  const test = crypto.scryptSync(String(passwort), salz, 64);
  const soll = Buffer.from(hash, 'hex');
  return soll.length === test.length && crypto.timingSafeEqual(soll, test);
}

export function zufallsPasswort() {
  // gut lesbar, ohne verwechselbare Zeichen
  const zeichen = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(10), (b) => zeichen[b % zeichen.length]).join('');
}

export function bereicheVon(mitarbeiter) {
  if (mitarbeiter.rolle === 'admin') {
    return db.prepare('SELECT schluessel FROM bereiche').all().map((b) => b.schluessel);
  }
  const eigene = db.prepare('SELECT bereich FROM mitarbeiter_bereiche WHERE mitarbeiter_id = ?')
    .all(mitarbeiter.id).map((b) => b.bereich);
  // "allgemein" hat jeder Mitarbeiter mit Zugang.
  return [...new Set(['allgemein', ...eigene])];
}

export function erstelleSitzung(res, mitarbeiterId) {
  const token = crypto.randomBytes(32).toString('hex');
  const bis = new Date(Date.now() + SITZUNG_TAGE * 864e5).toISOString();
  db.prepare('INSERT INTO sitzungen (token, mitarbeiter_id, gueltig_bis) VALUES (?, ?, ?)').run(token, mitarbeiterId, bis);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === '1',
    maxAge: SITZUNG_TAGE * 864e5,
  });
}

export function beendeSitzung(req, res) {
  const token = leseCookie(req);
  if (token) db.prepare('DELETE FROM sitzungen WHERE token = ?').run(token);
  res.clearCookie(COOKIE);
}

function leseCookie(req) {
  const roh = req.headers.cookie || '';
  for (const teil of roh.split(';')) {
    const [k, ...v] = teil.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** Middleware: hängt req.nutzer an, wenn eine gültige Sitzung besteht. */
export function sitzungLaden(req, _res, next) {
  const token = leseCookie(req);
  if (token) {
    const m = db.prepare(`
      SELECT m.* FROM sitzungen s JOIN mitarbeiter m ON m.id = s.mitarbeiter_id
      WHERE s.token = ? AND s.gueltig_bis > ? AND m.zugang_aktiv = 1 AND m.status = 'aktiv'`)
      .get(token, new Date().toISOString());
    if (m) {
      req.nutzer = m;
      req.bereiche = bereicheVon(m);
    }
  }
  next();
}

export function nurAngemeldet(req, res, next) {
  if (!req.nutzer) return res.status(401).json({ fehler: 'Bitte anmelden.' });
  next();
}

export function nurRolle(...rollen) {
  return (req, res, next) => {
    if (!req.nutzer) return res.status(401).json({ fehler: 'Bitte anmelden.' });
    if (!rollen.includes(req.nutzer.rolle)) return res.status(403).json({ fehler: 'Dafür fehlt Ihnen die Berechtigung.' });
    next();
  };
}

/** Schnittstellen-Schlüssel für Automatisierungen (n8n, Taifun-Abgleich). */
export function nurApiSchluessel(req, res, next) {
  const soll = process.env.API_SCHLUESSEL;
  const ist = req.headers['x-api-schluessel'] || '';
  if (!soll || soll.length < 16) return res.status(503).json({ fehler: 'Schnittstelle nicht eingerichtet (API_SCHLUESSEL fehlt oder ist zu kurz).' });
  const a = Buffer.from(String(ist));
  const b = Buffer.from(soll);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ fehler: 'Ungültiger Schlüssel.' });
  next();
}

/** Darf der Nutzer einen Eintrag mit diesem Bereich/Status sehen? */
export function darfSehen(req, bereich, status) {
  if (!req.nutzer) return false;
  if (!req.bereiche.includes(bereich)) return false;
  if (status === 'freigegeben') return true;
  return req.nutzer.rolle === 'admin' || req.nutzer.rolle === 'redakteur';
}

/** Einfacher Schutz gegen Passwort-Ausprobieren: max. 10 Fehlversuche je 15 Minuten und Login. */
const fehlversuche = new Map();
export function loginGesperrt(login) {
  const e = fehlversuche.get(login);
  if (!e) return false;
  if (Date.now() - e.seit > 15 * 60e3) {
    fehlversuche.delete(login);
    return false;
  }
  return e.anzahl >= 10;
}
export function merkeFehlversuch(login) {
  const e = fehlversuche.get(login) || { anzahl: 0, seit: Date.now() };
  e.anzahl += 1;
  fehlversuche.set(login, e);
}
export function loescheFehlversuche(login) {
  fehlversuche.delete(login);
}
