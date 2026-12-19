// Automatische Datensicherung: einmal täglich eine Kopie der Datenbank nach data/sicherungen/.
// Hochgeladene Dokumente liegen als Dateien in data/dokumente/ und werden mit dem ganzen data-Ordner gesichert.
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA_DIR } from './db.js';

const ORDNER = path.join(DATA_DIR, 'sicherungen');
const BEHALTEN = Number(process.env.SICHERUNGEN_BEHALTEN || 14);

export function sichereDatenbank() {
  fs.mkdirSync(ORDNER, { recursive: true });
  const datei = path.join(ORDNER, `gedaechtnis-${new Date().toISOString().slice(0, 10)}.db`);
  if (fs.existsSync(datei)) return datei; // heute schon gesichert
  db.prepare('VACUUM INTO ?').run(datei);
  const alte = fs.readdirSync(ORDNER).filter((f) => /^gedaechtnis-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(BEHALTEN);
  for (const f of alte) fs.rmSync(path.join(ORDNER, f), { force: true });
  return datei;
}

export function starteAutomatischeSicherung() {
  if (process.env.SICHERUNG === '0') return;
  const lauf = () => { try { sichereDatenbank(); } catch (e) { console.error('[Sicherung] fehlgeschlagen:', e.message); } };
  setTimeout(lauf, 60_000).unref();
  setInterval(lauf, 6 * 60 * 60 * 1000).unref(); // alle 6 Stunden prüfen, höchstens eine Sicherung pro Tag
}
