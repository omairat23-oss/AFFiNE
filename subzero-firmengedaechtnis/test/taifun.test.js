// Tests für die Taifun-Funktionen: Live-Antworten, Rechte, Datenschutz, Schnittstellen, Angebotsanfragen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sz-taifun-'));
Object.assign(process.env, { DATA_DIR: tmp, PORT: '0', ADMIN_PASSWORT: 'Admin-Test-2026', API_SCHLUESSEL: 'test-schluessel-1234567890', DEMO_MODUS: '1', SICHERUNG: '0' });
delete process.env.ANTHROPIC_API_KEY;
delete process.env.N8N_WEBHOOK_URL;

let basis, server;
before(async () => {
  ({ server } = await import('../server/index.js'));
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  basis = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
const kopf = { 'Content-Type': 'application/json', 'X-Api-Schluessel': 'test-schluessel-1234567890' };
const schnittstelle = (pfad, body, method = 'POST') => fetch(`${basis}/api/schnittstelle/${pfad}`, { method, headers: kopf, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());

async function anmelden(login, passwort = 'demo2026') {
  const r = await fetch(`${basis}/api/anmelden`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, passwort }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const aufruf = async (pfad, { method = 'GET', body } = {}) => {
    const res = await fetch(basis + pfad, { method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, daten: await res.json() };
  };
  aufruf.frage = async (frage) => (await aufruf('/api/chat', { method: 'POST', body: { frage } })).daten;
  return aufruf;
}

test('Demo-Daten sind da und Monteur sieht seinen nächsten Termin', async () => {
  const monteur = await anmelden('ensar.karail');
  const a = await monteur.frage('Wann ist mein nächster Termin?');
  assert.equal(a.modus, 'taifun');
  assert.match(a.antwort, /nächster Termin/);
  assert.match(a.antwort, /Demo-Daten/);
});

test('Monteur sieht keine Termine von Kollegen und keine Angebote', async () => {
  const monteur = await anmelden('ensar.karail');
  assert.match((await monteur.frage('Welche Termine hat Björn Oberzier heute?')).antwort, /keine Freigabe|nur Ihre eigenen/);
  assert.match((await monteur.frage('Gibt es ein Angebot für die Musterbäckerei?')).antwort, /keine Freigabe/);
  assert.match((await monteur.frage('Telefonnummer vom Kunden Beispiel Logistik')).antwort, /keine Freigabe/);
});

test('Büro sieht Angebote, aber Beträge nur mit eigenem Recht', async () => {
  const buero = await anmelden('muhammed.erikli');
  const a = await buero.frage('Gibt es ein Angebot für die Musterbäckerei?');
  assert.match(a.antwort, /AN-DEMO-101/);
  assert.doesNotMatch(a.antwort, /€/);
  const pl = await anmelden('bjoern.oberzier');
  assert.match((await pl.frage('Gibt es ein Angebot für die Musterbäckerei?')).antwort, /€/);
});

test('Wissensfragen mit „Urlaub“ gehen weiter an das Wissen, nicht an Taifun', async () => {
  const monteur = await anmelden('ensar.karail');
  const a = await monteur.frage('Wie beantrage ich Urlaub?');
  assert.notEqual(a.modus, 'taifun');
});

test('Krankheit wird nie angezeigt, nur „nicht da“; echte Daten ersetzen Demo-Daten', async () => {
  const r = await schnittstelle('abwesenheiten', { vollstaendig: true, abwesenheiten: [
    { id: 'K1', personalnummer: 'Björn Oberzier', von: heute, bis: heute, art: 'Krankheit' },
    { id: 'U1', personalnummer: 'Muhammed Erikli', von: heute, bis: heute, art: 'Urlaub', vertretung: 'Bilal Omairat' },
  ] });
  assert.equal(r.gespeichert, 2);
  const monteur = await anmelden('ensar.karail');
  const a = await monteur.frage('Ist Björn Oberzier heute da?');
  assert.match(a.antwort, /nicht da/);
  assert.doesNotMatch(a.antwort, /krank/i);
  const liste = await monteur.frage('Wer hat heute Urlaub?');
  assert.match(liste.antwort, /Muhammed Erikli/);
  assert.doesNotMatch(liste.antwort, /Demo-Daten/, 'Demo-Abwesenheiten wurden durch echte ersetzt');
  assert.doesNotMatch(liste.antwort, /krank/i);
  const v = await monteur.frage('Wer vertritt Muhammed Erikli?');
  assert.match(v.antwort, /Bilal Omairat/);
});

test('Termin-Abgleich: neue Termine, Löschen nicht mehr gelieferter Termine im Zeitraum', async () => {
  const erst = await schnittstelle('termine', { von: heute, bis: heute, termine: [
    { id: 'T1', mitarbeiter: ['Ensar Karail'], beginn: `${heute}T23:30`, ende: `${heute}T23:50`, titel: 'Störung Kühlraum', kunde: 'Testkunde GmbH', adresse: 'Teststraße 1, 50667 Köln' },
    { id: 'T2', personalnummer: 'Ensar Karail', beginn: `${heute}T23:55`, titel: 'Zweiter Termin' },
  ] });
  assert.equal(erst.gespeichert, 2);
  const monteur = await anmelden('ensar.karail');
  let a = await monteur.frage('Welche Termine habe ich heute?');
  assert.match(a.antwort, /Störung Kühlraum/);
  assert.match(a.antwort, /Zweiter Termin/);
  assert.match(a.antwort, /Stand Taifun/);
  const zweit = await schnittstelle('termine', { von: heute, bis: heute, termine: [
    { id: 'T1', mitarbeiter: ['Ensar Karail'], beginn: `${heute}T23:30`, titel: 'Störung Kühlraum', kunde: 'Testkunde GmbH' },
  ] });
  assert.equal(zweit.geloescht, 1);
  a = await monteur.frage('Welche Termine habe ich heute?');
  assert.doesNotMatch(a.antwort, /Zweiter Termin/);
  const fehler = await schnittstelle('termine', { termine: [{ id: 'X', personalnummer: 'Gibt Es Nicht', beginn: `${heute}T10:00` }] });
  assert.equal(fehler.fehler.length, 1);
});

test('Angebotsanfrage: Chat → n8n abholen → Rückmeldung → Mitarbeiter sieht Stand', async () => {
  const buero = await anmelden('muhammed.erikli');
  const a = await buero.frage('Erstelle ein Angebot für Praxis Dr. Muster über Wartung von 2 Klimageräten');
  assert.match(a.antwort, /Angebotsanfrage/);
  const neu = await schnittstelle('angebotsanfragen?status=neu', null, 'GET');
  const anfrage = neu.find((x) => /Praxis Dr. Muster/.test(x.kunde_text));
  assert.ok(anfrage);
  assert.ok(anfrage.kunde_extern, 'Kundennummer wird mitgeliefert');
  await schnittstelle(`angebotsanfragen/${anfrage.id}`, { status: 'erstellt', taifun_nummer: 'AN-2026-999', rueckmeldung: 'Entwurf liegt in Taifun' });
  const meine = (await buero('/api/meine-angebotsanfragen')).daten;
  assert.ok(meine.some((x) => x.status === 'erstellt' && x.taifun_nummer === 'AN-2026-999'));
  const monteur = await anmelden('ensar.karail');
  assert.match((await monteur.frage('Erstelle ein Angebot für Hotel Rheinblick')).antwort, /nicht|keine Freigabe/);
});

test('GF kann Rechte vergeben: Monteur bekommt Angebote freigeschaltet', async () => {
  const admin = await anmelden('bilal.omairat', 'Admin-Test-2026');
  const liste = (await admin('/api/admin/mitarbeiter')).daten;
  const ensar = liste.find((m) => m.login === 'ensar.karail');
  assert.deepEqual(ensar.rechte, ['abwesenheiten']);
  const r = await admin(`/api/admin/mitarbeiter/${ensar.id}`, { method: 'PUT', body: { rechte: ['abwesenheiten', 'angebote'] } });
  assert.equal(r.status, 200);
  const monteur = await anmelden('ensar.karail');
  assert.match((await monteur.frage('Gibt es ein Angebot für die Musterbäckerei?')).antwort, /AN-DEMO-101/);
  const status = (await admin('/api/admin/taifun')).daten;
  assert.ok(status.abgleiche.some((x) => x.typ === 'termine'));
});
