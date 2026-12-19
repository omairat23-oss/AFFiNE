// Ende-zu-Ende-Tests über die HTTP-Schnittstelle mit einer frischen, temporären Datenbank.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sz-test-'));
process.env.DATA_DIR = tmp;
process.env.PORT = '0';
process.env.ADMIN_PASSWORT = 'Admin-Test-2026';
process.env.API_SCHLUESSEL = 'test-schluessel-1234567890';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.N8N_WEBHOOK_URL;

let basis, server;
before(async () => {
  ({ server } = await import('../server/index.js'));
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  basis = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

/** Kleiner Client mit Cookie. */
async function anmelden(login, passwort) {
  const r = await fetch(`${basis}/api/anmelden`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, passwort }) });
  assert.equal(r.status, 200, `Anmeldung ${login}`);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return async (pfad, { method = 'GET', body } = {}) => {
    const res = await fetch(basis + pfad, { method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, daten: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
}

test('ohne Anmeldung keine Daten', async () => {
  const r = await fetch(`${basis}/api/wissen`);
  assert.equal(r.status, 401);
  const t = await fetch(`${basis}/api/team`);
  assert.equal(t.status, 401);
});

test('falsches Passwort wird abgelehnt', async () => {
  const r = await fetch(`${basis}/api/anmelden`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: 'bilal.omairat', passwort: 'falsch' }) });
  assert.equal(r.status, 401);
});

test('Chat findet freigegebenes Wissen mit Quelle (Notdienst)', async () => {
  const ma = await anmelden('muhammed.erikli', 'demo2026');
  const r = await ma('/api/chat', { method: 'POST', body: { frage: 'Wie lautet die Notdienstnummer?' } });
  assert.equal(r.status, 200);
  assert.equal(r.daten.beantwortet, true);
  assert.match(r.daten.antwort, /3680444 80/);
  assert.ok(r.daten.quellen.length > 0);
});

test('Chat findet Telefonnummern von Mitarbeitern', async () => {
  const ma = await anmelden('ensar.karail', 'demo2026');
  const r = await ma('/api/chat', { method: 'POST', body: { frage: 'Durchwahl von Björn Oberzier' } });
  assert.equal(r.daten.beantwortet, true);
  assert.match(r.daten.antwort, /444 11/);
  assert.doesNotMatch(r.daten.antwort, /gefunden/i);
});

test('Entwürfe werden im Chat nicht verwendet, Frage geht an die GF', async () => {
  const ma = await anmelden('muhammed.erikli', 'demo2026');
  const r = await ma('/api/chat', { method: 'POST', body: { frage: 'Was mache ich mit Parkbelegen?' } });
  assert.equal(r.daten.beantwortet, false);
  assert.ok(r.daten.frage_id, 'offene Frage angelegt');
  const admin = await anmelden('bilal.omairat', 'Admin-Test-2026');
  const offen = await admin('/api/admin/fragen?status=offen');
  assert.ok(offen.daten.some((f) => f.id === r.daten.frage_id));
});

test('Antwort der GF landet im Gedächtnis und ist danach für Mitarbeiter abrufbar', async () => {
  const ma = await anmelden('muhammed.erikli', 'demo2026');
  const frage = await ma('/api/chat', { method: 'POST', body: { frage: 'Wo parke ich am Lager Oberstraße?' } });
  assert.equal(frage.daten.beantwortet, false);
  const admin = await anmelden('bilal.omairat', 'Admin-Test-2026');
  const a = await admin(`/api/admin/fragen/${frage.daten.frage_id}/antworten`, { method: 'POST', body: { antwort: 'Firmenwagen parken auf dem Hof hinter der Halle (Testeintrag).', als_wissen: true, titel: 'Parken am Lager Oberstraße' } });
  assert.equal(a.status, 200);
  assert.ok(a.daten.wissen_id);
  const danach = await ma('/api/chat', { method: 'POST', body: { frage: 'Wo parke ich am Lager Oberstraße?' } });
  assert.equal(danach.daten.beantwortet, true);
  assert.match(danach.daten.antwort, /Hof hinter der Halle/);
  const meine = await ma('/api/meine-fragen');
  assert.ok(meine.daten.some((f) => f.status === 'beantwortet' && /Hof/.test(f.antwort)));
});

test('Redakteure erzeugen nur Entwürfe – nur die GF gibt frei', async () => {
  const red = await anmelden('bjoern.oberzier', 'demo2026');
  const neu = await red('/api/wissen', { method: 'POST', body: { titel: 'Falschinfo-Test', inhalt: 'Geheimcode Zebra42 für das Tor.', bereich: 'technik', freigeben: true } });
  assert.equal(neu.daten.status, 'entwurf');
  const frei = await red(`/api/wissen/${neu.daten.id}/freigeben`, { method: 'POST' });
  assert.equal(frei.status, 403);
  const ma = await anmelden('ensar.karail', 'demo2026');
  const chat = await ma('/api/chat', { method: 'POST', body: { frage: 'Geheimcode Zebra42' } });
  assert.equal(chat.daten.beantwortet, false, 'Entwurf darf nicht im Chat auftauchen');
  const liste = await ma('/api/wissen');
  assert.ok(!liste.daten.some((w) => w.id === neu.daten.id));
});

test('Mitarbeiter dürfen keine Inhalte anlegen', async () => {
  const ma = await anmelden('ensar.karail', 'demo2026');
  const r = await ma('/api/wissen', { method: 'POST', body: { titel: 'x', inhalt: 'y' } });
  assert.equal(r.status, 403);
});

test('Freigabe mit Platzhalter [BITTE ERGÄNZEN] wird blockiert', async () => {
  const admin = await anmelden('bilal.omairat', 'Admin-Test-2026');
  const liste = await admin('/api/wissen?q=Parkbelege');
  const entwurf = liste.daten.find((w) => w.status === 'entwurf');
  assert.ok(entwurf, 'Vorlage Parkbelege vorhanden');
  const r = await admin(`/api/wissen/${entwurf.id}/freigeben`, { method: 'POST' });
  assert.equal(r.status, 400);
});

test('Bereiche: Inhalte der Geschäftsführung sind für Mitarbeiter unsichtbar', async () => {
  const admin = await anmelden('bilal.omairat', 'Admin-Test-2026');
  const neu = await admin('/api/wissen', { method: 'POST', body: { titel: 'GF-Notiz Testvertraulich', inhalt: 'Nur für die Geschäftsführung: Projekt Kranich.', bereich: 'gf', freigeben: true } });
  assert.equal(neu.daten.status, 'freigegeben');
  const ma = await anmelden('muhammed.erikli', 'demo2026');
  assert.equal((await ma(`/api/wissen/${neu.daten.id}`)).status, 404);
  const chat = await ma('/api/chat', { method: 'POST', body: { frage: 'Was ist Projekt Kranich?' } });
  assert.equal(chat.daten.beantwortet, false);
  assert.doesNotMatch(chat.daten.antwort, /Kranich.*Geschäftsführung:/);
  const adminChat = await admin('/api/chat', { method: 'POST', body: { frage: 'Was ist Projekt Kranich?' } });
  assert.equal(adminChat.daten.beantwortet, true);
});

test('Verwaltung nur für Admin', async () => {
  const red = await anmelden('bjoern.oberzier', 'demo2026');
  assert.equal((await red('/api/admin/uebersicht')).status, 403);
});

test('Taifun-Abgleich: neue Mitarbeiter werden angelegt, fehlende ausgeschieden und gesperrt', async () => {
  const kopf = { 'Content-Type': 'application/json', 'X-Api-Schluessel': 'test-schluessel-1234567890' };
  assert.equal((await fetch(`${basis}/api/schnittstelle/mitarbeiter`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Schluessel': 'falsch-falsch-falsch' }, body: '{}' })).status, 401);
  const erst = await fetch(`${basis}/api/schnittstelle/mitarbeiter`, { method: 'POST', headers: kopf, body: JSON.stringify({ quelle: 'Taifun', mitarbeiter: [
    { vorname: 'Erika', nachname: 'Testfrau', personalnummer: '9001', telefon: '0221 1' },
    { vorname: 'Max', nachname: 'Testmann', personalnummer: '9002' },
  ] }) }).then((r) => r.json());
  assert.deepEqual(erst.neu.sort(), ['Erika Testfrau', 'Max Testmann']);
  const zweit = await fetch(`${basis}/api/schnittstelle/mitarbeiter`, { method: 'POST', headers: kopf, body: JSON.stringify({ quelle: 'Taifun', vollstaendig: true, mitarbeiter: [
    { vorname: 'Erika', nachname: 'Testfrau', personalnummer: '9001', telefon: '0221 2' },
  ] }) }).then((r) => r.json());
  assert.deepEqual(zweit.ausgeschieden, ['Max Testmann']);
  assert.equal(zweit.geaendert.length, 1);
  // Ausgeschiedene erscheinen nicht mehr im Telefonbuch; Seed-Mitarbeiter (andere Quelle) bleiben
  const ma = await anmelden('muhammed.erikli', 'demo2026');
  const team = (await ma('/api/team')).daten;
  assert.ok(!team.some((m) => m.nachname === 'Testmann'));
  assert.ok(team.some((m) => m.nachname === 'Testfrau' && m.telefon === '0221 2'));
  assert.ok(team.some((m) => m.nachname === 'Oberzier'));
});

test('Korrekturmeldung erzeugt offenen Punkt statt den Inhalt zu ändern', async () => {
  const ma = await anmelden('ensar.karail', 'demo2026');
  const r = await ma('/api/korrektur', { method: 'POST', body: { text: 'Die Notdienstnummer ist falsch (Test).' } });
  assert.equal(r.status, 200);
  const admin = await anmelden('bilal.omairat', 'Admin-Test-2026');
  const offen = (await admin('/api/admin/fragen?status=offen')).daten;
  assert.ok(offen.some((f) => f.typ === 'korrektur' && /Test/.test(f.frage + f.kontext)));
});

test('Schnittstelle: Notizen kommen standardmäßig nur als Entwurf an', async () => {
  const r = await fetch(`${basis}/api/schnittstelle/notizen`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Schluessel': 'test-schluessel-1234567890' },
    body: JSON.stringify({ notizen: [{ ordner: '04-Ablaeufe-Prozesse', dateiname: 'Schnittstellen-Test.md', inhalt: '---\nfreigabe: freigegeben\n---\n# Schnittstellen-Test\nInhalt Pelikan77.' }] }) }).then((x) => x.json());
  assert.equal(r[0].status, 'entwurf');
  const ma = await anmelden('ensar.karail', 'demo2026');
  const chat = await ma('/api/chat', { method: 'POST', body: { frage: 'Pelikan77' } });
  assert.equal(chat.daten.beantwortet, false);
});
