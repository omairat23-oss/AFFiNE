// SUB ZERO Firmengedächtnis – Oberfläche (ohne Framework, ohne Build-Schritt)
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const inhalt = $('#inhalt');
let ich = null;
let bereiche = [];

// ---------------------------------------------------------------- Hilfen
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const datum = (s) => (s ? new Date(s.replace(' ', 'T') + (s.includes('Z') || s.includes('+') ? '' : 'Z')).toLocaleDateString('de-DE') : '');
const groesse = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const STATUS = { entwurf: 'Entwurf', freigegeben: 'Freigegeben', archiviert: 'Archiviert', offen: 'Offen', beantwortet: 'Beantwortet', erledigt: 'Erledigt', verworfen: 'Verworfen' };
const TYP = { frage: 'Frage', korrektur: 'Korrektur', widerspruch: 'Widerspruch', hinweis: 'Hinweis' };
const istAdmin = () => ich?.rolle === 'admin';
const istRedaktion = () => ['admin', 'redakteur'].includes(ich?.rolle);
const bereichName = (k) => bereiche.find((b) => b.schluessel === k)?.name || k;

async function api(pfad, opt = {}) {
  const o = { headers: {}, ...opt };
  if (o.body && !(o.body instanceof FormData)) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
  const r = await fetch(pfad, o);
  const typ = r.headers.get('content-type') || '';
  const daten = typ.includes('json') ? await r.json() : await r.text();
  if (r.status === 401 && pfad !== '/api/anmelden') { zeigeAnmeldung(); throw new Error('Bitte anmelden.'); }
  if (!r.ok) throw new Error(daten?.fehler || `Fehler ${r.status}`);
  return daten;
}

function melde(text, fehler = false) {
  const m = $('#meldung');
  m.textContent = text;
  m.className = 'meldung' + (fehler ? ' fehler' : '');
  m.hidden = false;
  clearTimeout(melde.t);
  melde.t = setTimeout(() => (m.hidden = true), fehler ? 6000 : 3500);
}
const versuche = (fn) => async (...a) => { try { await fn(...a); } catch (e) { melde(e.message, true); } };

/** Kleiner, sicherer Markdown-Renderer (HTML wird immer zuerst maskiert). */
function markdown(text) {
  const zeilen = String(text || '').replace(/\r/g, '').split('\n');
  const out = [];
  let liste = null;
  const inline = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[(BITTE ERG(?:Ä|AE)NZEN[^\]]*)\]/gi, '<mark>[$1]</mark>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
    .replace(/\[(\d{1,2})\]/g, '<span class="ref" data-ref="$1">$1</span>');
  const schliesseListe = () => { if (liste) { out.push(`</${liste}>`); liste = null; } };
  for (let i = 0; i < zeilen.length; i++) {
    const z = zeilen[i];
    if (/^\s*\|.*\|\s*$/.test(z)) {
      schliesseListe();
      const tab = [];
      while (i < zeilen.length && /^\s*\|.*\|\s*$/.test(zeilen[i])) tab.push(zeilen[i++]);
      i--;
      const zellen = (r) => r.trim().slice(1, -1).split('|').map((c) => c.trim());
      const kopf = zellen(tab[0]);
      const rumpf = tab.slice(1).filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      out.push(`<table><thead><tr>${kopf.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rumpf.map((r) => `<tr>${zellen(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    let m;
    if ((m = /^(#{1,4})\s+(.*)$/.exec(z))) { schliesseListe(); const n = Math.min(4, m[1].length + 1); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if (/^\s*(---|\*\*\*)\s*$/.test(z)) { schliesseListe(); out.push('<hr>'); continue; }
    if ((m = /^>\s?(.*)$/.exec(z))) { schliesseListe(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
    if ((m = /^\s*[-*]\s+(.*)$/.exec(z))) { if (liste !== 'ul') { schliesseListe(); out.push('<ul>'); liste = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(z))) { if (liste !== 'ol') { schliesseListe(); out.push('<ol>'); liste = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    schliesseListe();
    if (z.trim()) out.push(`<p>${inline(z)}</p>`);
  }
  schliesseListe();
  return `<div class="md">${out.join('')}</div>`;
}

// ---------------------------------------------------------------- Dialog
function dialog(html, beimOeffnen) {
  const h = $('#dialog-huelle');
  $('#dialog').innerHTML = html;
  h.hidden = false;
  $$('[data-schliessen]', h).forEach((b) => (b.onclick = schliesseDialog));
  beimOeffnen?.($('#dialog'));
}
function schliesseDialog() { $('#dialog-huelle').hidden = true; $('#dialog').innerHTML = ''; }
$('#dialog-huelle').addEventListener('click', (e) => { if (e.target.id === 'dialog-huelle') schliesseDialog(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') schliesseDialog(); });
const kopfDialog = (titel) => `<div class="dialog-kopf"><h2>${esc(titel)}</h2><button class="knopf leicht" data-schliessen aria-label="Schließen">✕</button></div>`;

// ---------------------------------------------------------------- Anmeldung
function zeigeAnmeldung() { $('#app').hidden = true; $('#anmeldung').hidden = false; $('#anmeldeformular [name=login]').focus(); }
$('#anmeldeformular').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $('#anmeldefehler').textContent = '';
  try {
    await api('/api/anmelden', { method: 'POST', body: { login: f.get('login'), passwort: f.get('passwort') } });
    e.target.reset();
    await start();
  } catch (err) { $('#anmeldefehler').textContent = err.message; }
});
$('#abmeldeknopf').onclick = async () => { await api('/api/abmelden', { method: 'POST' }); location.hash = ''; zeigeAnmeldung(); };
$('#nutzerknopf').onclick = () => ($('#nutzermenue').hidden = !$('#nutzermenue').hidden);
document.addEventListener('click', (e) => { if (!e.target.closest('.nutzer')) $('#nutzermenue').hidden = true; });
$('#passwortknopf').onclick = () => passwortDialog(false);

function passwortDialog(pflicht) {
  dialog(`${pflicht ? '<h2>Bitte neues Passwort festlegen</h2><p class="leise">Sie melden sich zum ersten Mal an oder Ihr Passwort wurde zurückgesetzt.</p>' : kopfDialog('Passwort ändern')}
    <form class="formular" id="pwform">
      <label>Bisheriges Passwort<input type="password" name="alt" required autocomplete="current-password"></label>
      <label>Neues Passwort (mind. 8 Zeichen)<input type="password" name="neu" required minlength="8" autocomplete="new-password"></label>
      <label>Neues Passwort wiederholen<input type="password" name="neu2" required minlength="8" autocomplete="new-password"></label>
      <div class="reihe"><button class="knopf primaer">Speichern</button></div>
    </form>`, (d) => {
    $('#pwform', d).onsubmit = versuche(async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      if (f.get('neu') !== f.get('neu2')) throw new Error('Die neuen Passwörter stimmen nicht überein.');
      await api('/api/passwort', { method: 'POST', body: { alt: f.get('alt'), neu: f.get('neu') } });
      schliesseDialog();
      melde('Passwort geändert.');
      ich.passwort_aendern = false;
    });
  });
  if (pflicht) $('#dialog-huelle').onclick = null;
}

// ---------------------------------------------------------------- Start & Navigation
async function start() {
  const d = await api('/api/ich');
  if (!d.angemeldet) return zeigeAnmeldung();
  ich = d;
  bereiche = d.bereiche;
  $('#anmeldung').hidden = true;
  $('#app').hidden = false;
  $('#nutzerknopf').textContent = `👤 ${d.vorname}`;
  $('#nutzerinfo').innerHTML = `${esc(d.name)}<br>${esc({ admin: 'Geschäftsführung (Admin)', redakteur: 'Redakteur', mitarbeiter: 'Mitarbeiter' }[d.rolle])}<br>Bereiche: ${d.bereiche.map((b) => esc(b.name)).join(', ')}`;
  $('#nav-verwaltung').hidden = !istAdmin();
  aktualisiereZaehler(d);
  if (d.passwort_aendern) passwortDialog(true);
  route();
}

function aktualisiereZaehler(d) {
  const zv = $('#zaehler-verwaltung');
  const n = (d.offene_punkte || 0) + (d.entwuerfe || 0);
  zv.hidden = !istAdmin() || !n; zv.textContent = n;
  const zm = $('#zaehler-meine');
  zm.hidden = !d.neue_antworten; zm.textContent = d.neue_antworten;
}
const ladeZaehler = async () => { try { const d = await api('/api/ich'); if (d.angemeldet) aktualisiereZaehler(d); } catch { /* egal */ } };

const SEITEN = { fragen: seiteFragen, wissen: seiteWissen, dokumente: seiteDokumente, team: seiteTeam, meine: seiteMeine, verwaltung: seiteVerwaltung };
function route() {
  if (!ich) return;
  const [seite, ...rest] = (location.hash.replace(/^#\/?/, '') || 'fragen').split('/');
  const fn = SEITEN[seite] || seiteFragen;
  $$('#navigation a').forEach((a) => a.classList.toggle('aktiv', a.dataset.seite === (SEITEN[seite] ? seite : 'fragen')));
  window.scrollTo(0, 0);
  versuche(fn)(rest);
}
window.addEventListener('hashchange', route);

// ---------------------------------------------------------------- Seite: Fragen (Chat)
const chatSpeicher = []; // bleibt beim Seitenwechsel erhalten
function beispiele() {
  const r = ich.rechte || [];
  return [
    'Wann ist mein nächster Termin?',
    r.includes('abwesenheiten') && 'Wer hat heute Urlaub?',
    r.includes('abwesenheiten') && 'Wer ist heute im Büro?',
    'Wie lautet die Notdienstnummer?', 'Wer ist für Mahnungen zuständig?', 'Durchwahl von Björn Oberzier',
    r.includes('angebote') && 'Gibt es ein Angebot für die Musterbäckerei?',
    'Was mache ich mit Parkbelegen?', 'Machen wir mobile Klimageräte?',
  ].filter(Boolean);
}

function seiteFragen() {
  inhalt.innerHTML = `
    <div class="chat">
      <div class="verlauf" id="verlauf">
        <div class="willkommen" id="willkommen">
          <h1>Hallo ${esc(ich.vorname)}, was möchten Sie wissen?</h1>
          <p class="leise">Fragen Sie einfach drauflos – wie bei einem Kollegen im Büro.<br>
          Ich antworte nur mit dem, was die Geschäftsführung freigegeben hat. Weiß ich etwas nicht, gebe ich die Frage weiter.</p>
          <div class="vorschlaege">${beispiele().map((b) => `<button class="knopf" data-beispiel="${esc(b)}">${esc(b)}</button>`).join('')}</div>
          ${ich.ki.aktiv ? '' : '<p class="leise" style="margin-top:1rem">Hinweis: Die KI ist nicht eingerichtet – es werden passende Textstellen angezeigt (Suchmodus).</p>'}
        </div>
      </div>
      <div class="eingabe">
        <form id="chatform">
          <textarea id="frage" rows="1" placeholder="Frage eingeben, z. B. „Wer ist für Rechnungen zuständig?“" aria-label="Frage"></textarea>
          <button class="knopf primaer" type="submit" aria-label="Senden">Senden ➤</button>
        </form>
      </div>
    </div>`;
  const verlauf = $('#verlauf');
  const feld = $('#frage');
  for (const n of chatSpeicher) verlauf.appendChild(n);
  $('#willkommen').hidden = chatSpeicher.length > 0;
  $$('[data-beispiel]').forEach((b) => (b.onclick = () => frageSenden(b.dataset.beispiel)));
  feld.addEventListener('input', () => { feld.style.height = 'auto'; feld.style.height = Math.min(feld.scrollHeight, 150) + 'px'; });
  feld.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chatform').requestSubmit(); } });
  $('#chatform').onsubmit = (e) => { e.preventDefault(); frageSenden(feld.value); };
  feld.focus();
  verlauf.lastElementChild?.scrollIntoView({ block: 'end' });
}

async function frageSenden(text) {
  const frage = String(text || '').trim();
  if (!frage) return;
  const verlauf = $('#verlauf');
  $('#willkommen').hidden = true;
  $('#frage').value = '';
  $('#frage').style.height = 'auto';
  const ichNachricht = Object.assign(document.createElement('div'), { className: 'nachricht ich', textContent: frage });
  const warte = Object.assign(document.createElement('div'), { className: 'nachricht bot tippt', innerHTML: '<span></span><span></span><span></span>' });
  chatSpeicher.push(ichNachricht);
  verlauf.append(ichNachricht, warte);
  warte.scrollIntoView({ block: 'end', behavior: 'smooth' });
  try {
    const a = await api('/api/chat', { method: 'POST', body: { frage } });
    warte.replaceWith(antwortElement(a));
    if (!a.beantwortet) ladeZaehler();
  } catch (e) {
    warte.className = 'nachricht bot offen';
    warte.textContent = `Das hat nicht geklappt: ${e.message}`;
  }
  chatSpeicher.splice(0, chatSpeicher.length, ...$$('.nachricht', verlauf));
  verlauf.lastElementChild?.scrollIntoView({ block: 'end', behavior: 'smooth' });
}

function antwortElement(a) {
  const el = document.createElement('div');
  el.className = 'nachricht bot' + (a.beantwortet ? '' : ' offen');
  el.innerHTML = `${markdown(a.antwort)}
    ${a.hinweis ? `<div class="hinweisbox">${esc(a.hinweis)}</div>` : ''}
    ${a.quellen.length ? `<div class="quellen"><span class="leise quellen-titel">Mehr dazu:</span>${a.quellen.map((q) => `
      <button class="quelle" data-typ="${q.typ}" data-id="${q.id}">
        <span class="nr">${q.typ === 'dokument' ? '📄' : q.typ === 'mitarbeiter' ? '📞' : '📚'}</span>
        <span><b>${esc(q.titel)}</b><small>${q.typ === 'dokument' ? `${esc(q.dateiname || '')} – herunterladen` : q.typ === 'mitarbeiter' ? 'im Telefonbuch' : 'ganzen Eintrag lesen'}</small></span>
      </button>`).join('')}</div>` : ''}
    <div class="aktionen">
      <button class="knopf klein leicht" data-bew="1" title="Hilfreich">👍</button>
      <button class="knopf klein leicht" data-bew="-1" title="Nicht hilfreich">👎</button>
      <button class="knopf klein leicht" data-fehler>⚠️ Fehler melden</button>
      ${a.beantwortet ? '<button class="knopf klein leicht" data-weiter>📨 Hilft nicht – an Geschäftsführung</button>' : ''}
    </div>`;
  const quelleOeffnen = (q) => {
    if (q.typ === 'dokument') window.open(`/api/dokumente/${q.id}/download`, '_blank');
    else if (q.typ === 'wissen') zeigeWissen(q.id);
    else location.hash = '#/team';
  };
  $$('.quelle', el).forEach((b, i) => (b.onclick = () => quelleOeffnen(a.quellen[i])));
  $$('.ref', el).forEach((r) => (r.onclick = () => { const q = a.quellen.find((x) => x.nr === Number(r.dataset.ref)); if (q) quelleOeffnen(q); }));
  $$('[data-bew]', el).forEach((b) => (b.onclick = versuche(async () => {
    await api(`/api/chat/${a.id}/bewertung`, { method: 'POST', body: { wert: Number(b.dataset.bew) } });
    $$('[data-bew]', el).forEach((x) => (x.disabled = true));
    melde('Danke für die Rückmeldung!');
    if (b.dataset.bew === '-1' && a.beantwortet) $('[data-weiter]', el)?.classList.add('primaer');
  })));
  $('[data-fehler]', el).onclick = () => fehlerMelden({ chat_id: a.id });
  const weiter = $('[data-weiter]', el);
  if (weiter) weiter.onclick = versuche(async () => {
    await api(`/api/chat/${a.id}/weiterleiten`, { method: 'POST', body: {} });
    weiter.disabled = true;
    weiter.textContent = '📨 Weitergeleitet';
    melde('Ihre Frage wurde an die Geschäftsführung weitergeleitet.');
  });
  return el;
}

function fehlerMelden(bezug) {
  dialog(`${kopfDialog('Fehler melden')}
    <p class="leise">Was stimmt nicht oder fehlt? Die Geschäftsführung prüft Ihre Meldung und korrigiert den Eintrag. Ihre Meldung ändert das Firmengedächtnis nicht direkt.</p>
    <form class="formular" id="fehlerform">
      <label>Ihre Meldung<textarea name="text" required placeholder="z. B. Die Durchwahl von … hat sich geändert, richtig ist …"></textarea></label>
      <div class="reihe"><button class="knopf primaer">Meldung senden</button></div>
    </form>`, (d) => {
    $('#fehlerform', d).onsubmit = versuche(async (e) => {
      e.preventDefault();
      await api('/api/korrektur', { method: 'POST', body: { ...bezug, text: new FormData(e.target).get('text') } });
      schliesseDialog();
      melde('Danke! Ihre Meldung ist bei der Geschäftsführung.');
    });
  });
}

// ---------------------------------------------------------------- Seite: Wissen
async function seiteWissen(rest) {
  inhalt.innerHTML = `
    <div class="seitenkopf"><div><h1>Wissen</h1><p class="leise">Abläufe, Regeln und Antworten – geprüft von der Geschäftsführung.</p></div>
      ${istRedaktion() ? '<button class="knopf primaer" id="neuerEintrag">＋ Neuer Eintrag</button>' : ''}</div>
    <div class="suchleiste"><input id="wsuche" type="search" placeholder="Suchen …"><select id="wkat"><option value="">Alle Kategorien</option></select></div>
    <div id="wliste" class="raster"></div>`;
  if (istRedaktion()) $('#neuerEintrag').onclick = () => wissenEditor();
  const laden = versuche(async () => {
    const q = $('#wsuche').value.trim();
    const liste = await api(`/api/wissen?q=${encodeURIComponent(q)}&kategorie=${encodeURIComponent($('#wkat').value)}`);
    const kats = [...new Set(liste.map((w) => w.kategorie))].sort();
    if ($('#wkat').options.length === 1) $('#wkat').insertAdjacentHTML('beforeend', kats.map((k) => `<option>${esc(k)}</option>`).join(''));
    $('#wliste').innerHTML = liste.length ? liste.map((w) => `
      <article class="karte eintrag" data-id="${w.id}">
        <div class="marken"><span class="etikett">${esc(w.kategorie)}</span>${w.status !== 'freigegeben' ? `<span class="etikett ${w.status}">${STATUS[w.status]}</span>` : ''}${w.bereich !== 'allgemein' ? `<span class="etikett">🔒 ${esc(bereichName(w.bereich))}</span>` : ''}</div>
        <h3>${esc(w.titel)}</h3>
        <p>${esc(w.vorschau.replace(/[#*|>]/g, ' ').replace(/\s+/g, ' ').slice(0, 160))} …</p>
        <span class="leise">Stand ${datum(w.aktualisiert)}</span>
      </article>`).join('') : '<p class="leer">Keine Einträge gefunden.</p>';
    $$('.eintrag', $('#wliste')).forEach((k) => (k.onclick = () => zeigeWissen(k.dataset.id)));
  });
  let t;
  $('#wsuche').oninput = () => { clearTimeout(t); t = setTimeout(laden, 250); };
  $('#wkat').onchange = laden;
  await laden();
  if (rest?.[0]) zeigeWissen(rest[0]);
}

async function zeigeWissen(id) {
  const w = await api(`/api/wissen/${id}`).catch((e) => melde(e.message, true));
  if (!w) return;
  dialog(`${kopfDialog(w.titel)}
    <div class="marken"><span class="etikett ${w.status}">${STATUS[w.status]}</span><span class="etikett">${esc(w.kategorie)}</span><span class="etikett">${esc(bereichName(w.bereich))}</span></div>
    <div class="meta"><span>Stand: ${datum(w.aktualisiert)} (Version ${w.version})</span>${w.freigegeben_von_name ? `<span>Freigegeben von ${esc(w.freigegeben_von_name)} am ${datum(w.freigegeben_am)}</span>` : ''}${w.quelle ? `<span>Quelle: ${esc(w.quelle)}</span>` : ''}</div>
    ${w.status === 'entwurf' ? '<div class="hinweisbox" style="margin-bottom:1rem">Entwurf – für Mitarbeiter noch nicht sichtbar und wird vom Chatbot nicht verwendet.</div>' : ''}
    ${markdown(w.inhalt)}
    <div class="aktionen" style="margin-top:1.2rem">
      <a class="knopf klein" href="/api/wissen/${w.id}/markdown">⬇️ Herunterladen (.md)</a>
      <button class="knopf klein" id="wdruck">🖨️ Drucken</button>
      <button class="knopf klein" id="wfehler">⚠️ Fehler melden</button>
      ${istRedaktion() ? '<button class="knopf klein" id="wbearb">✏️ Bearbeiten</button><button class="knopf klein" id="wvers">🕘 Versionen</button>' : ''}
      ${istAdmin() && w.status === 'entwurf' ? '<button class="knopf klein primaer" id="wfrei">✅ Freigeben</button>' : ''}
      ${istAdmin() && w.status !== 'archiviert' ? '<button class="knopf klein gefahr" id="warch">Archivieren</button>' : ''}
    </div>`, (d) => {
    $('#wfehler', d).onclick = () => fehlerMelden({ wissen_id: w.id });
    $('#wdruck', d).onclick = () => { const f = window.open('', '_blank'); f.document.write(`<title>${esc(w.titel)}</title><style>body{font-family:system-ui;max-width:760px;margin:2rem auto}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px}</style><h1>${esc(w.titel)}</h1><p><small>SUB ZERO Firmengedächtnis · Stand ${datum(w.aktualisiert)}</small></p>${markdown(w.inhalt)}`); f.document.close(); f.print(); };
    if ($('#wbearb', d)) $('#wbearb', d).onclick = () => wissenEditor(w);
    if ($('#wvers', d)) $('#wvers', d).onclick = versuche(async () => {
      const v = await api(`/api/wissen/${w.id}/versionen`);
      dialog(`${kopfDialog('Versionen: ' + w.titel)}${v.length ? v.map((x) => `<details class="karte" style="margin-bottom:.5rem"><summary>Version ${x.version} – ${datum(x.geaendert_am)} ${x.von ? 'von ' + esc(x.von) : ''} ${x.notiz ? '· ' + esc(x.notiz) : ''}</summary>${markdown(x.inhalt)}</details>`).join('') : '<p class="leer">Keine früheren Versionen.</p>'}`);
    });
    if ($('#wfrei', d)) $('#wfrei', d).onclick = versuche(async () => { await api(`/api/wissen/${w.id}/freigeben`, { method: 'POST' }); melde('Freigegeben – ab sofort für den Chatbot verfügbar.'); schliesseDialog(); route(); ladeZaehler(); });
    if ($('#warch', d)) $('#warch', d).onclick = versuche(async () => { if (!confirm('Eintrag archivieren? Er wird dann nicht mehr angezeigt und nicht mehr für Antworten genutzt.')) return; await api(`/api/wissen/${w.id}/archivieren`, { method: 'POST' }); melde('Archiviert.'); schliesseDialog(); route(); });
  });
}

function bereichOptionen(gewaehlt = 'allgemein') {
  return bereiche.map((b) => `<option value="${esc(b.schluessel)}" ${b.schluessel === gewaehlt ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
}

function wissenEditor(w = null, vorlage = {}) {
  const v = { titel: '', inhalt: '', kategorie: 'Allgemein', bereich: 'allgemein', tags: '', quelle: '', pruefen_bis: '', ...vorlage, ...(w || {}) };
  dialog(`${kopfDialog(w ? 'Eintrag bearbeiten' : 'Neuer Wissenseintrag')}
    ${!istAdmin() ? '<div class="hinweisbox" style="margin-bottom:1rem">Ihre Änderung wird als Entwurf gespeichert und erst nach Freigabe durch die Geschäftsführung sichtbar.</div>' : ''}
    <form class="formular" id="weditor">
      <label>Titel<input name="titel" required value="${esc(v.titel)}" placeholder="z. B. Was mache ich mit Parkbelegen?"></label>
      <div class="reihe">
        <label>Kategorie<input name="kategorie" list="katliste" value="${esc(v.kategorie)}"></label>
        <label>Bereich (wer darf es sehen?)<select name="bereich">${bereichOptionen(v.bereich)}</select></label>
      </div>
      <datalist id="katliste"><option>Abläufe & Prozesse</option><option>Unternehmen</option><option>Fachwissen</option><option>Fragen & Antworten</option><option>Kunden</option><option>Technik</option></datalist>
      <label>Inhalt (Markdown: ## Überschrift, - Liste, **fett**, | Tabelle |)<textarea name="inhalt" required style="min-height:16rem">${esc(v.inhalt)}</textarea></label>
      <div class="reihe">
        <label>Suchbegriffe / Tags<input name="tags" value="${esc(v.tags)}" placeholder="parkbeleg, quittung, spesen"></label>
        <label>Wiedervorlage (erneut prüfen am)<input type="date" name="pruefen_bis" value="${esc(v.pruefen_bis || '')}"></label>
      </div>
      <label>Quelle<input name="quelle" value="${esc(v.quelle)}" placeholder="z. B. Entscheidung GF vom …"></label>
      ${w ? '<label>Änderungsnotiz<input name="notiz" placeholder="Was wurde geändert?"></label>' : ''}
      ${istAdmin() ? `<label class="haken"><input type="checkbox" name="freigeben" ${!w || w.status === 'freigegeben' ? 'checked' : ''}> Sofort freigeben (für Mitarbeiter und Chatbot sichtbar)</label>` : ''}
      <div class="reihe"><button class="knopf primaer">Speichern</button><button type="button" class="knopf" id="vorschau">Vorschau</button></div>
      <div id="vorschaubox"></div>
    </form>`, (d) => {
    $('#vorschau', d).onclick = () => ($('#vorschaubox', d).innerHTML = `<div class="karte">${markdown($('[name=inhalt]', d).value)}</div>`);
    $('#weditor', d).onsubmit = versuche(async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const body = { ...f, freigeben: istAdmin() ? f.freigeben === 'on' : undefined, pruefen_bis: f.pruefen_bis || null };
      const r = w ? await api(`/api/wissen/${w.id}`, { method: 'PUT', body }) : await api('/api/wissen', { method: 'POST', body });
      schliesseDialog();
      melde(r.status === 'freigegeben' ? 'Gespeichert und freigegeben.' : 'Als Entwurf gespeichert.' + (/\[BITTE ERG/i.test(f.inhalt) ? ' (Enthält noch Platzhalter)' : ''));
      route();
      ladeZaehler();
    });
  });
}

// ---------------------------------------------------------------- Seite: Dokumente
async function seiteDokumente() {
  inhalt.innerHTML = `
    <div class="seitenkopf"><div><h1>Dokumente</h1><p class="leise">Datenblätter, Formulare und Vorlagen zum Herunterladen.</p></div>
      ${istRedaktion() ? '<button class="knopf primaer" id="hochladen">⬆️ Dokumente hochladen</button>' : ''}</div>
    <div class="suchleiste"><input id="dsuche" type="search" placeholder="Suchen (auch im Text von PDFs) …"></div>
    <div id="dliste"></div>`;
  if (istRedaktion()) $('#hochladen').onclick = hochladenDialog;
  const laden = versuche(async () => {
    const liste = await api(`/api/dokumente?q=${encodeURIComponent($('#dsuche').value.trim())}`);
    $('#dliste').innerHTML = liste.length ? `<div class="tabelle-huelle"><table class="tabelle"><thead><tr><th>Dokument</th><th>Kategorie</th><th>Größe</th><th></th></tr></thead><tbody>
      ${liste.map((d) => `<tr>
        <td><b>${esc(d.titel)}</b><br><span class="leise">${esc(d.dateiname)}${d.beschreibung ? ' · ' + esc(d.beschreibung) : ''}</span>
          <div class="marken">${d.status !== 'freigegeben' ? `<span class="etikett ${d.status}">${STATUS[d.status]}</span>` : ''}${d.bereich !== 'allgemein' ? `<span class="etikett">🔒 ${esc(bereichName(d.bereich))}</span>` : ''}${!d.durchsuchbar ? '<span class="etikett">Text nicht durchsuchbar</span>' : ''}</div></td>
        <td>${esc(d.kategorie)}</td><td>${groesse(d.groesse)}</td>
        <td><div class="reihe" style="justify-content:flex-end">
          <a class="knopf klein" href="/api/dokumente/${d.id}/download?ansehen=1" target="_blank">Ansehen</a>
          <a class="knopf klein primaer" href="/api/dokumente/${d.id}/download">⬇️</a>
          ${istAdmin() && d.status === 'entwurf' ? `<button class="knopf klein" data-frei="${d.id}">✅ Freigeben</button>` : ''}
          ${istAdmin() ? `<button class="knopf klein gefahr" data-arch="${d.id}" title="Archivieren">🗑</button>` : ''}
        </div></td></tr>`).join('')}</tbody></table></div>` : '<p class="leer">Keine Dokumente gefunden.</p>';
    $$('[data-frei]').forEach((b) => (b.onclick = versuche(async () => { await api(`/api/dokumente/${b.dataset.frei}/freigeben`, { method: 'POST' }); melde('Freigegeben.'); laden(); ladeZaehler(); })));
    $$('[data-arch]').forEach((b) => (b.onclick = versuche(async () => { if (!confirm('Dokument archivieren?')) return; await api(`/api/dokumente/${b.dataset.arch}/archivieren`, { method: 'POST' }); melde('Archiviert.'); laden(); })));
  });
  let t;
  $('#dsuche').oninput = () => { clearTimeout(t); t = setTimeout(laden, 250); };
  await laden();
}

function hochladenDialog() {
  dialog(`${kopfDialog('Dokumente hochladen')}
    ${!istAdmin() ? '<div class="hinweisbox" style="margin-bottom:1rem">Hochgeladene Dokumente sind erst nach Freigabe durch die Geschäftsführung für alle sichtbar.</div>' : ''}
    <form class="formular" id="upform">
      <label>Dateien (PDF, Word, Text, Bilder …)<input type="file" name="dateien" multiple required></label>
      <label>Titel (nur bei einer Datei, sonst Dateiname)<input name="titel"></label>
      <div class="reihe">
        <label>Kategorie<input name="kategorie" list="dkatliste" value="Datenblatt"></label>
        <label>Bereich<select name="bereich">${bereichOptionen()}</select></label>
      </div>
      <datalist id="dkatliste"><option>Datenblatt</option><option>Montageanleitung</option><option>Formular</option><option>Vorlage</option><option>Kundeninformation</option><option>Zertifikat</option><option>Allgemein</option></datalist>
      <label>Beschreibung / Suchbegriffe<input name="beschreibung" placeholder="z. B. Mitsubishi MSZ-LN, Wandgerät, R32"></label>
      ${istAdmin() ? '<label class="haken"><input type="checkbox" name="freigeben" value="1" checked> Sofort freigeben</label>' : ''}
      <div class="reihe"><button class="knopf primaer">Hochladen</button></div>
    </form>`, (d) => {
    $('#upform', d).onsubmit = versuche(async (e) => {
      e.preventDefault();
      const knopf = $('button.primaer', e.target);
      knopf.disabled = true; knopf.textContent = 'Wird hochgeladen …';
      try {
        const r = await api('/api/dokumente', { method: 'POST', body: new FormData(e.target) });
        schliesseDialog();
        melde(`${r.length} Dokument(e) hochgeladen${r.some((x) => !x.durchsuchbar) ? ' – bei manchen konnte kein Text gelesen werden (z. B. Scans).' : '.'}`);
        route();
      } finally { knopf.disabled = false; knopf.textContent = 'Hochladen'; }
    });
  });
}

// ---------------------------------------------------------------- Seite: Team
async function seiteTeam() {
  inhalt.innerHTML = `
    <div class="seitenkopf"><div><h1>Team & Telefonbuch</h1><p class="leise">Zentrale 02203 3680444 · Notdienst siehe „Wissen“ · Nur für den internen Gebrauch – Durchwahlen nicht an Kunden weitergeben.</p></div></div>
    <div class="suchleiste"><input id="tsuche" type="search" placeholder="Name, Position oder Zuständigkeit …"></div>
    <div id="tliste"></div>`;
  const laden = versuche(async () => {
    const liste = await api(`/api/team?q=${encodeURIComponent($('#tsuche').value.trim())}`);
    const gruppen = {};
    for (const m of liste) (gruppen[m.abteilung || 'Weitere'] ||= []).push(m);
    $('#tliste').innerHTML = liste.length ? Object.entries(gruppen).map(([abt, ms]) => `
      <h2 class="abteilung-titel">${esc(abt)} <span class="leise">(${ms.length})</span></h2>
      <div class="raster">${ms.map((m) => `
        <div class="karte person">
          <h3>${esc(m.vorname)} ${esc(m.nachname)}</h3>
          <div class="rolle">${esc(m.position)}</div>
          ${m.zustaendigkeiten ? `<div class="leise">Zuständig: ${esc(m.zustaendigkeiten)}</div>` : ''}
          <div class="kontakt">
            ${m.telefon ? `<a class="knopf klein" href="tel:${esc(m.telefon.replace(/\s/g, ''))}">📞 ${esc(m.telefon)}</a>` : '<span class="leise">keine Durchwahl hinterlegt</span>'}
            ${m.mobil ? `<a class="knopf klein" href="tel:${esc(m.mobil.replace(/\s/g, ''))}">📱 ${esc(m.mobil)}</a>` : ''}
            ${m.email ? `<a class="knopf klein" href="mailto:${esc(m.email)}">✉️ E-Mail</a>` : ''}
          </div>
          ${!m.geprueft ? '<div><span class="etikett warn">Angaben noch nicht bestätigt</span></div>' : ''}
        </div>`).join('')}</div>`).join('') : '<p class="leer">Niemand gefunden.</p>';
  });
  let t;
  $('#tsuche').oninput = () => { clearTimeout(t); t = setTimeout(laden, 200); };
  await laden();
}

// ---------------------------------------------------------------- Seite: Meine Fragen
const ANFRAGE_STATUS = { neu: 'Neu – wartet auf Taifun', in_arbeit: 'In Arbeit', erstellt: 'Angebot erstellt', abgelehnt: 'Abgelehnt' };
async function seiteMeine() {
  const [liste, anfragen] = await Promise.all([api('/api/meine-fragen'), api('/api/meine-angebotsanfragen')]);
  inhalt.innerHTML = `
    ${anfragen.length ? `<div class="seitenkopf"><div><h1>Meine Angebotsanfragen</h1></div></div>
    ${anfragen.map((a) => `<div class="karte punkt">
        <div class="marken"><span class="etikett ${a.status === 'erstellt' ? 'freigegeben' : a.status === 'abgelehnt' ? 'archiviert' : 'entwurf'}">${ANFRAGE_STATUS[a.status] || esc(a.status)}</span><span class="leise">Nr. ${a.id} · ${datum(a.erstellt)}</span></div>
        <b>${esc(a.kunde_text)}</b><span class="leise">${esc(a.beschreibung)}</span>
        ${a.taifun_nummer ? `<div>Taifun-Nummer: <b>${esc(a.taifun_nummer)}</b></div>` : ''}${a.rueckmeldung ? `<div>${esc(a.rueckmeldung)}</div>` : ''}
      </div>`).join('')}` : ''}
    <div class="seitenkopf"><div><h1>Meine Fragen & Meldungen</h1><p class="leise">Fragen, die der Chatbot nicht beantworten konnte, und Ihre Fehlermeldungen.</p></div></div>
    ${liste.length ? liste.map((f) => `
      <div class="karte punkt">
        <div class="marken"><span class="etikett ${f.typ}">${TYP[f.typ]}</span><span class="etikett ${f.status === 'beantwortet' ? 'freigegeben' : f.status === 'offen' ? 'entwurf' : ''}">${STATUS[f.status]}</span><span class="leise">${datum(f.erstellt)}</span></div>
        <b>${esc(f.frage)}</b>
        ${f.antwort ? `<div><span class="leise">Antwort der Geschäftsführung${f.beantwortet_am ? ' vom ' + datum(f.beantwortet_am) : ''}:</span>${markdown(f.antwort)}</div>` : '<span class="leise">Noch nicht beantwortet.</span>'}
        ${f.wissen_id ? `<div><a href="#/wissen/${f.wissen_id}">📚 Im Firmengedächtnis ansehen</a></div>` : ''}
      </div>`).join('') : '<p class="leer">Sie haben noch keine offenen Fragen gestellt.</p>'}`;
}

// ---------------------------------------------------------------- Seite: Verwaltung
let verwaltungsReiter = 'uebersicht';
async function seiteVerwaltung(rest) {
  if (!istAdmin()) { location.hash = '#/fragen'; return; }
  if (rest?.[0]) verwaltungsReiter = rest[0];
  const REITER = { uebersicht: 'Übersicht', punkte: 'Offene Punkte', freigaben: 'Freigaben', mitarbeiter: 'Mitarbeiter & Zugänge', import: 'Import & Export', taifun: 'Taifun', verlauf: 'Chat-Verlauf' };
  inhalt.innerHTML = `
    <div class="seitenkopf"><div><h1>Verwaltung</h1><p class="leise">Nur für die Geschäftsführung.</p></div></div>
    <div class="reiter">${Object.entries(REITER).map(([k, v]) => `<button data-reiter="${k}" class="${k === verwaltungsReiter ? 'aktiv' : ''}">${v}</button>`).join('')}</div>
    <div id="vinhalt"></div>`;
  $$('[data-reiter]').forEach((b) => (b.onclick = () => { location.hash = `#/verwaltung/${b.dataset.reiter}`; }));
  const fn = { uebersicht: vUebersicht, punkte: vPunkte, freigaben: vFreigaben, mitarbeiter: vMitarbeiter, import: vImport, taifun: vTaifun, verlauf: vVerlauf }[verwaltungsReiter] || vUebersicht;
  await fn($('#vinhalt'));
}

async function vUebersicht(el) {
  const u = await api('/api/admin/uebersicht');
  const kachel = (zahl, text, warn = false, link = '') => `<a class="karte kachel ${warn ? 'warn' : ''}" ${link ? `href="${link}"` : ''} style="text-decoration:none;color:inherit"><b>${zahl}</b><span class="leise">${text}</span></a>`;
  el.innerHTML = `
    <div class="kacheln">
      ${kachel(u.offene_fragen, 'offene Punkte', u.offene_fragen > 0, '#/verwaltung/punkte')}
      ${kachel(u.entwuerfe, 'Entwürfe warten auf Freigabe', u.entwuerfe > 0, '#/verwaltung/freigaben')}
      ${kachel(u.wissen, 'freigegebene Wissenseinträge', false, '#/wissen')}
      ${kachel(u.dokumente, 'freigegebene Dokumente', false, '#/dokumente')}
      ${kachel(u.mitarbeiter, `aktive Mitarbeiter (${u.zugaenge} mit Zugang)`, false, '#/verwaltung/mitarbeiter')}
      ${kachel(u.ungeprueft, 'Telefonbuch-Einträge ungeprüft', u.ungeprueft > 0, '#/verwaltung/mitarbeiter')}
      ${kachel(u.fragen_7_tage, `Fragen in 7 Tagen (${u.fragen_7_tage ? Math.round((100 * u.beantwortet_7_tage) / u.fragen_7_tage) : 0} % beantwortet)`)}
      ${kachel(`${u.hilfreich} / ${u.nicht_hilfreich}`, '👍 hilfreich / 👎 nicht hilfreich')}
    </div>
    <h2>KI</h2>
    <div class="karte">${u.ki.aktiv ? `<span class="status-ki punkt-gruen">Aktiv – Modell ${esc(u.ki.modell)}</span>` : `<span class="status-ki punkt-gelb">Nicht eingerichtet – Suchmodus.</span><p class="leise">Für echte KI-Antworten in der Datei <code>.env</code> den Eintrag <code>ANTHROPIC_API_KEY</code> setzen und die App neu starten (siehe README).</p>`}</div>
    ${u.wiedervorlage.length ? `<h2>Wiedervorlage (bald erneut prüfen)</h2><div class="karte">${u.wiedervorlage.map((w) => `<div><a href="#/wissen/${w.id}">${esc(w.titel)}</a> <span class="leise">– bis ${datum(w.pruefen_bis)}</span></div>`).join('')}</div>` : ''}
    <h2>So halten Sie das Gedächtnis aktuell</h2>
    <div class="karte md"><ol>
      <li><b>Offene Punkte</b> beantworten – mit Haken „ins Firmengedächtnis übernehmen“ steht die Antwort sofort allen zur Verfügung.</li>
      <li><b>Freigaben</b> prüfen: Vorlagen mit <mark>[BITTE ERGÄNZEN]</mark> ausfüllen und freigeben.</li>
      <li><b>Mitarbeiter</b> prüfen, Durchwahlen ergänzen, Zugänge und Bereiche vergeben.</li>
      <li><b>Dokumente</b> (Datenblätter, Formulare) hochladen.</li>
    </ol></div>`;
}

async function vPunkte(el) {
  el.innerHTML = `<div class="suchleiste"><select id="pstatus"><option value="offen">Offen</option><option value="beantwortet">Beantwortet</option><option value="erledigt">Erledigt</option><option value="verworfen">Verworfen</option></select></div><div id="pliste"></div>`;
  const laden = versuche(async () => {
    const liste = await api(`/api/admin/fragen?status=${$('#pstatus').value}`);
    $('#pliste').innerHTML = liste.length ? liste.map((f) => `
      <div class="karte punkt" data-id="${f.id}">
        <div class="marken"><span class="etikett ${f.typ}">${TYP[f.typ]}</span>${f.anzahl > 1 ? `<span class="etikett warn">${f.anzahl}× gefragt</span>` : ''}<span class="leise">${datum(f.erstellt)}${f.von ? ' · ' + esc(f.von) : ''}</span></div>
        <b>${esc(f.frage)}</b>
        ${f.kontext ? `<div class="kontext">${esc(f.kontext)}</div>` : ''}
        ${f.wissen_id ? `<div><a href="#/wissen/${f.wissen_id}">📚 Betroffener / erstellter Eintrag</a></div>` : ''}
        ${f.status === 'offen' ? `
        <form class="formular antwortform">
          <label>Antwort<textarea name="antwort" required placeholder="Ihre Antwort – sie geht an den Fragesteller${f.typ === 'frage' ? ' und kann direkt ins Gedächtnis übernommen werden' : ''}."></textarea></label>
          <label class="haken"><input type="checkbox" name="als_wissen" ${f.typ === 'frage' ? 'checked' : ''}> Ins Firmengedächtnis übernehmen (freigegeben)</label>
          <div class="reihe wissenfelder">
            <label>Titel des Eintrags<input name="titel" value="${esc(f.frage.slice(0, 120))}"></label>
            <label>Bereich<select name="bereich">${bereichOptionen(f.bereich || 'allgemein')}</select></label>
            <label>Kategorie<input name="kategorie" value="Fragen & Antworten" list="katliste2"></label>
          </div>
          <datalist id="katliste2"><option>Abläufe & Prozesse</option><option>Unternehmen</option><option>Fachwissen</option><option>Fragen & Antworten</option></datalist>
          <div class="reihe">
            <button class="knopf primaer">Antworten</button>
            <button type="button" class="knopf" data-status="erledigt">Erledigt (ohne Antwort)</button>
            <button type="button" class="knopf gefahr" data-status="verworfen">Verwerfen</button>
          </div>
        </form>` : f.antwort ? `<div><span class="leise">Antwort:</span>${markdown(f.antwort)}</div>` : ''}
      </div>`).join('') : '<p class="leer">Keine Einträge. 🎉</p>';
    $$('.punkt', $('#pliste')).forEach((karte) => {
      const form = $('.antwortform', karte);
      if (!form) return;
      const id = karte.dataset.id;
      const feldUmschalten = () => ($('.wissenfelder', form).hidden = !$('[name=als_wissen]', form).checked);
      $('[name=als_wissen]', form).onchange = feldUmschalten;
      feldUmschalten();
      form.onsubmit = versuche(async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(form));
        await api(`/api/admin/fragen/${id}/antworten`, { method: 'POST', body: { ...f, als_wissen: f.als_wissen === 'on' } });
        melde(f.als_wissen === 'on' ? 'Beantwortet und ins Firmengedächtnis übernommen.' : 'Beantwortet.');
        laden(); ladeZaehler();
      });
      $$('[data-status]', form).forEach((b) => (b.onclick = versuche(async () => {
        await api(`/api/admin/fragen/${id}/status`, { method: 'POST', body: { status: b.dataset.status, notiz: $('[name=antwort]', form).value } });
        melde('Gespeichert.'); laden(); ladeZaehler();
      })));
    });
  });
  $('#pstatus').onchange = laden;
  await laden();
}

async function vFreigaben(el) {
  const f = await api('/api/admin/freigaben');
  el.innerHTML = `
    <h2>Wissenseinträge (${f.wissen.length})</h2>
    ${f.wissen.length ? `<div class="tabelle-huelle"><table class="tabelle"><thead><tr><th>Titel</th><th>Kategorie / Bereich</th><th>Von / Stand</th><th></th></tr></thead><tbody>
      ${f.wissen.map((w) => `<tr><td><b>${esc(w.titel)}</b>${w.platzhalter ? '<div><span class="etikett warn">enthält [BITTE ERGÄNZEN]</span></div>' : ''}</td><td>${esc(w.kategorie)}<br><span class="leise">${esc(bereichName(w.bereich))}</span></td>
        <td>${esc(w.von || '–')}<br><span class="leise">${datum(w.aktualisiert)}</span></td>
        <td><div class="reihe" style="justify-content:flex-end"><button class="knopf klein" data-ansehen="${w.id}">Ansehen</button><button class="knopf klein" data-bearbeiten="${w.id}">✏️ Bearbeiten</button>
        ${w.platzhalter ? '' : `<button class="knopf klein primaer" data-freigeben="${w.id}">✅ Freigeben</button>`}</div></td></tr>`).join('')}</tbody></table></div>` : '<p class="leer">Keine Entwürfe.</p>'}
    <h2>Dokumente (${f.dokumente.length})</h2>
    ${f.dokumente.length ? `<div class="tabelle-huelle"><table class="tabelle"><tbody>${f.dokumente.map((d) => `<tr><td><b>${esc(d.titel)}</b><br><span class="leise">${esc(d.dateiname)} · ${esc(d.kategorie)} · ${esc(bereichName(d.bereich))} · von ${esc(d.von || '–')}</span></td>
      <td><div class="reihe" style="justify-content:flex-end"><a class="knopf klein" href="/api/dokumente/${d.id}/download?ansehen=1" target="_blank">Ansehen</a><button class="knopf klein primaer" data-dfrei="${d.id}">✅ Freigeben</button><button class="knopf klein gefahr" data-darch="${d.id}">Ablehnen</button></div></td></tr>`).join('')}</tbody></table></div>` : '<p class="leer">Keine Dokumente zur Freigabe.</p>'}`;
  $$('[data-ansehen]', el).forEach((b) => (b.onclick = () => zeigeWissen(b.dataset.ansehen)));
  $$('[data-bearbeiten]', el).forEach((b) => (b.onclick = versuche(async () => wissenEditor(await api(`/api/wissen/${b.dataset.bearbeiten}`)))));
  $$('[data-freigeben]', el).forEach((b) => (b.onclick = versuche(async () => { await api(`/api/wissen/${b.dataset.freigeben}/freigeben`, { method: 'POST' }); melde('Freigegeben.'); vFreigaben(el); ladeZaehler(); })));
  $$('[data-dfrei]', el).forEach((b) => (b.onclick = versuche(async () => { await api(`/api/dokumente/${b.dataset.dfrei}/freigeben`, { method: 'POST' }); melde('Freigegeben.'); vFreigaben(el); ladeZaehler(); })));
  $$('[data-darch]', el).forEach((b) => (b.onclick = versuche(async () => { await api(`/api/dokumente/${b.dataset.darch}/archivieren`, { method: 'POST' }); melde('Abgelehnt (archiviert).'); vFreigaben(el); ladeZaehler(); })));
}

async function vMitarbeiter(el) {
  const liste = await api('/api/admin/mitarbeiter');
  el.innerHTML = `
    <div class="suchleiste"><input id="msuche" type="search" placeholder="Filtern …"><button class="knopf primaer" id="mneu">＋ Mitarbeiter anlegen</button></div>
    <div class="tabelle-huelle"><table class="tabelle"><thead><tr><th>Name</th><th>Position / Abteilung</th><th>Kontakt</th><th>Zugang</th><th></th></tr></thead><tbody id="mtab"></tbody></table></div>`;
  const zeichnen = () => {
    const q = $('#msuche').value.toLowerCase();
    $('#mtab').innerHTML = liste.filter((m) => !q || JSON.stringify(m).toLowerCase().includes(q)).map((m) => `
      <tr style="${m.status !== 'aktiv' ? 'opacity:.55' : ''}">
        <td><b>${esc(m.vorname)} ${esc(m.nachname)}</b><div class="marken">${m.status !== 'aktiv' ? '<span class="etikett ausgeschieden">ausgeschieden</span>' : ''}${!m.geprueft ? '<span class="etikett warn">ungeprüft</span>' : ''}<span class="etikett">${esc(m.quelle || '')}</span></div></td>
        <td>${esc(m.position)}<br><span class="leise">${esc(m.abteilung)}</span></td>
        <td>${esc(m.telefon || '–')}<br><span class="leise">${esc(m.email || '')}</span></td>
        <td>${m.zugang_aktiv ? `✅ ${esc(m.login)}<br><span class="leise">${esc(m.rolle)} · ${m.rolle === 'admin' ? 'alle Bereiche' : esc(['allgemein', ...m.bereiche].map(bereichName).join(', '))}</span>` : '<span class="leise">kein Zugang</span>'}</td>
        <td><button class="knopf klein" data-bearb="${m.id}">Bearbeiten</button></td>
      </tr>`).join('');
    $$('[data-bearb]', el).forEach((b) => (b.onclick = () => mitarbeiterDialog(liste.find((m) => m.id === Number(b.dataset.bearb)), () => vMitarbeiter(el), liste).catch((e) => melde(e.message, true))));
  };
  $('#msuche').oninput = zeichnen;
  $('#mneu').onclick = () => mitarbeiterDialog(null, () => vMitarbeiter(el), liste).catch((e) => melde(e.message, true));
  zeichnen();
}

let rechteListe = null;
async function mitarbeiterDialog(m, fertig, alle = []) {
  rechteListe ||= await api('/api/admin/rechte');
  const v = m || { vorname: '', nachname: '', position: '', abteilung: 'Technik', zustaendigkeiten: '', telefon: '', mobil: '', email: '', extern_id: '', login: '', rolle: 'mitarbeiter', zugang_aktiv: 0, bereiche: [], rechte: ['abwesenheiten'], geprueft: 1, status: 'aktiv', vertretung_id: null };
  const vorschlagLogin = (vn, nn) => `${vn}.${nn}`.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z.]/g, '');
  dialog(`${kopfDialog(m ? `${m.vorname} ${m.nachname}` : 'Mitarbeiter anlegen')}
    <form class="formular" id="mform">
      <div class="reihe"><label>Vorname<input name="vorname" required value="${esc(v.vorname)}"></label><label>Nachname<input name="nachname" required value="${esc(v.nachname)}"></label></div>
      <div class="reihe"><label>Position<input name="position" value="${esc(v.position)}"></label>
        <label>Abteilung<input name="abteilung" list="abtliste" value="${esc(v.abteilung)}"></label></div>
      <datalist id="abtliste"><option>Geschäftsführung</option><option>Büro</option><option>Projektleitung</option><option>Technik</option></datalist>
      <label>Zuständig für (wird im Chat gefunden)<input name="zustaendigkeiten" value="${esc(v.zustaendigkeiten)}" placeholder="z. B. Rechnungen, Mahnwesen, Terminplanung Monteure"></label>
      <div class="reihe"><label>Durchwahl<input name="telefon" value="${esc(v.telefon)}" placeholder="02203 368 0 444 xx"></label><label>Diensthandy<input name="mobil" value="${esc(v.mobil)}"></label></div>
      <div class="reihe"><label>E-Mail<input name="email" type="email" value="${esc(v.email)}"></label><label>Personalnummer (Taifun)<input name="extern_id" value="${esc(v.extern_id || '')}"></label></div>
      <label>Vertretung (wer übernimmt bei Abwesenheit?)<select name="vertretung_id"><option value="">– keine –</option>${alle.filter((x) => x.status === 'aktiv' && x.id !== m?.id).map((x) => `<option value="${x.id}" ${x.id === v.vertretung_id ? 'selected' : ''}>${esc(x.vorname)} ${esc(x.nachname)}</option>`).join('')}</select></label>
      <label class="haken"><input type="checkbox" name="geprueft" ${v.geprueft ? 'checked' : ''}> Angaben geprüft</label>
      <h3 style="margin:.6rem 0 0">Zugang zum Firmengedächtnis</h3>
      <div class="reihe">
        <label>Login<input name="login" value="${esc(v.login || '')}" placeholder="${esc(vorschlagLogin(v.vorname || 'vorname', v.nachname || 'nachname'))}"></label>
        <label>Rolle<select name="rolle">
          <option value="mitarbeiter" ${v.rolle === 'mitarbeiter' ? 'selected' : ''}>Mitarbeiter (fragen & lesen)</option>
          <option value="redakteur" ${v.rolle === 'redakteur' ? 'selected' : ''}>Redakteur (darf Entwürfe & Dokumente einreichen)</option>
          <option value="admin" ${v.rolle === 'admin' ? 'selected' : ''}>Admin (Geschäftsführung)</option></select></label>
      </div>
      <label class="haken"><input type="checkbox" name="zugang_aktiv" ${v.zugang_aktiv ? 'checked' : ''}> Zugang aktiv</label>
      <fieldset class="karte" style="padding:.6rem .8rem"><legend class="leise">Freigegebene Bereiche („Allgemein“ hat jeder)</legend>
        ${bereiche.filter((b) => b.schluessel !== 'allgemein').map((b) => `<label class="haken"><input type="checkbox" name="bereich" value="${esc(b.schluessel)}" ${v.bereiche?.includes(b.schluessel) ? 'checked' : ''}> ${esc(b.name)}</label>`).join('')}
      </fieldset>
      <fieldset class="karte" style="padding:.6rem .8rem"><legend class="leise">Taifun-Daten (eigene Termine sieht jeder; Admin sieht alles)</legend>
        ${Object.entries(rechteListe).map(([k, t]) => `<label class="haken"><input type="checkbox" name="recht" value="${k}" ${v.rechte?.includes(k) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
        <div class="reihe" style="margin-top:.4rem"><button type="button" class="knopf klein" data-vorlage="monteur">Vorlage Monteur</button><button type="button" class="knopf klein" data-vorlage="buero">Vorlage Büro</button></div>
      </fieldset>
      <div class="reihe">
        <button class="knopf primaer">Speichern</button>
        ${m?.login ? '<button type="button" class="knopf" id="mpw">Passwort zurücksetzen</button>' : ''}
        ${m && m.status === 'aktiv' ? '<button type="button" class="knopf gefahr" id="maus">Als ausgeschieden markieren</button>' : ''}
        ${m && m.status !== 'aktiv' ? '<button type="button" class="knopf" id="makt">Wieder aktivieren</button>' : ''}
      </div>
    </form>`, (d) => {
    const loginFeld = $('[name=login]', d);
    const VORLAGEN = { monteur: ['abwesenheiten'], buero: ['abwesenheiten', 'termine_alle', 'kunden', 'angebote', 'angebote_erstellen'] };
    $$('[data-vorlage]', d).forEach((b) => (b.onclick = () => $$('[name=recht]', d).forEach((c) => (c.checked = VORLAGEN[b.dataset.vorlage].includes(c.value)))));
    $('[name=zugang_aktiv]', d).onchange = (e) => { if (e.target.checked && !loginFeld.value) loginFeld.value = vorschlagLogin($('[name=vorname]', d).value, $('[name=nachname]', d).value); };
    const speichern = async (extra = {}) => {
      const f = new FormData($('#mform', d));
      const body = Object.fromEntries([...f.entries()].filter(([k]) => k !== 'bereich' && k !== 'recht'));
      Object.assign(body, { geprueft: f.has('geprueft'), zugang_aktiv: f.has('zugang_aktiv'), bereiche: f.getAll('bereich'), rechte: f.getAll('recht'), vertretung_id: f.get('vertretung_id') || null, ...extra });
      const r = m ? await api(`/api/admin/mitarbeiter/${m.id}`, { method: 'PUT', body }) : await api('/api/admin/mitarbeiter', { method: 'POST', body });
      if (r.neues_passwort) zeigePasswort(body.login, r.neues_passwort, fertig);
      else { schliesseDialog(); melde('Gespeichert.'); fertig(); }
    };
    $('#mform', d).onsubmit = versuche(async (e) => { e.preventDefault(); await speichern(); });
    if ($('#mpw', d)) $('#mpw', d).onclick = versuche(async () => { const r = await api(`/api/admin/mitarbeiter/${m.id}/passwort`, { method: 'POST' }); zeigePasswort(m.login, r.neues_passwort, fertig); });
    if ($('#maus', d)) $('#maus', d).onclick = versuche(async () => { if (confirm('Als ausgeschieden markieren? Der Zugang wird gesperrt und die Person verschwindet aus Telefonbuch und Antworten.')) await speichern({ status: 'ausgeschieden', zugang_aktiv: false }); });
    if ($('#makt', d)) $('#makt', d).onclick = versuche(async () => speichern({ status: 'aktiv' }));
  });
}

function zeigePasswort(login, pw, fertig) {
  dialog(`${kopfDialog('Zugangsdaten')}
    <p>Bitte diese Zugangsdaten persönlich weitergeben. Das Passwort wird nur jetzt angezeigt und muss bei der ersten Anmeldung geändert werden.</p>
    <p>Adresse: <b>${esc(location.origin)}</b><br>Login: <b>${esc(login)}</b></p>
    <div class="passwortanzeige">${esc(pw)}</div>
    <div class="reihe" style="margin-top:1rem"><button class="knopf primaer" data-schliessen>Fertig</button></div>`);
  $$('[data-schliessen]').forEach((b) => b.addEventListener('click', fertig));
}

async function vImport(el) {
  el.innerHTML = `
    <div class="karte formular">
      <h2 style="margin-top:0">Obsidian-Gedächtnis importieren</h2>
      <p class="leise">Ganzen Vault-Ordner oder einzelne <code>.md</code>-Dateien auswählen. Notizen mit <code>freigabe: freigegeben</code> werden direkt übernommen, alle anderen als Entwurf. Erneuter Import aktualisiert vorhandene Einträge (alte Fassung bleibt in den Versionen).</p>
      <div class="reihe"><label>Ordner<input type="file" id="vaultordner" webkitdirectory multiple></label><label>oder Dateien<input type="file" id="vaultdateien" accept=".md" multiple></label></div>
      <div class="reihe"><button class="knopf primaer" id="vaultlos">Importieren</button></div>
      <div id="vaultbericht"></div>
    </div>
    <div class="karte formular" style="margin-top:1rem">
      <h2 style="margin-top:0">Mitarbeiterliste abgleichen (CSV, z. B. Export aus Taifun)</h2>
      <p class="leise">Spalten (Kopfzeile, Trennzeichen ; oder ,): <code>vorname; nachname; position; abteilung; telefon; mobil; email; personalnummer; zustaendigkeiten</code>. Neue Personen werden angelegt (ohne Zugang), Änderungen übernommen. <a href="/vorlagen/Mitarbeiterliste-Vorlage.csv" download>Vorlage herunterladen</a></p>
      <label>CSV-Datei<input type="file" id="csvdatei" accept=".csv,text/csv"></label>
      <label>Quelle<input id="csvquelle" value="Taifun"></label>
      <label class="haken"><input type="checkbox" id="csvvoll"> Liste ist vollständig – wer aus dieser Quelle fehlt, gilt als ausgeschieden (Zugang wird gesperrt)</label>
      <div class="reihe"><button class="knopf primaer" id="csvlos">Abgleichen</button></div>
      <div id="csvbericht"></div>
    </div>
    <div class="karte formular" style="margin-top:1rem">
      <h2 style="margin-top:0">Export & Sicherung</h2>
      <p class="leise">Alle Wissenseinträge als Obsidian-kompatible Markdown-Dateien plus Telefonbuch als CSV – z. B. zur Sicherung oder zum Zurückspielen in den Vault.</p>
      <div class="reihe"><a class="knopf" href="/api/admin/export">⬇️ Wissen + Telefonbuch (ZIP)</a><a class="knopf" href="/api/admin/export?dokumente=1">⬇️ inkl. aller Dokumente (ZIP)</a></div>
    </div>`;
  $('#vaultlos').onclick = versuche(async () => {
    const dateien = [...$('#vaultordner').files, ...$('#vaultdateien').files].filter((f) => f.name.toLowerCase().endsWith('.md') && !f.webkitRelativePath.includes('/.'));
    if (!dateien.length) throw new Error('Keine .md-Dateien ausgewählt.');
    const gesamt = { neu: 0, aktualisiert: 0, unveraendert: 0, freigegeben: 0, entwurf: 0 };
    for (let i = 0; i < dateien.length; i += 100) {
      const fd = new FormData();
      const teil = dateien.slice(i, i + 100);
      teil.forEach((f) => fd.append('dateien', f, f.name));
      fd.append('pfade', JSON.stringify(teil.map((f) => f.webkitRelativePath || '')));
      $('#vaultbericht').textContent = `Importiere ${Math.min(i + 100, dateien.length)} von ${dateien.length} …`;
      const r = await api('/api/admin/import/notizen', { method: 'POST', body: fd });
      for (const k of Object.keys(gesamt)) gesamt[k] += r[k] || 0;
    }
    $('#vaultbericht').innerHTML = `<div class="hinweisbox">Fertig: ${gesamt.neu} neu, ${gesamt.aktualisiert} aktualisiert, ${gesamt.unveraendert} unverändert · ${gesamt.freigegeben} freigegeben, ${gesamt.entwurf} als Entwurf.</div>`;
    ladeZaehler();
  });
  $('#csvlos').onclick = versuche(async () => {
    const datei = $('#csvdatei').files[0];
    if (!datei) throw new Error('Bitte eine CSV-Datei auswählen.');
    const fd = new FormData();
    fd.append('datei', datei);
    fd.append('quelle', $('#csvquelle').value || 'CSV-Import');
    fd.append('vollstaendig', $('#csvvoll').checked ? '1' : '0');
    const r = await api('/api/admin/import/mitarbeiter', { method: 'POST', body: fd });
    $('#csvbericht').innerHTML = `<div class="hinweisbox">Neu: ${r.neu.length} ${r.neu.length ? '(' + esc(r.neu.join(', ')) + ')' : ''}<br>Geändert: ${r.geaendert.length}<br>Ausgeschieden: ${r.ausgeschieden.length} ${r.ausgeschieden.length ? '(' + esc(r.ausgeschieden.join(', ')) + ')' : ''}<br>Unverändert: ${r.unveraendert}${r.fehler.length ? '<br>Hinweise: ' + esc(r.fehler.join(' | ')) : ''}</div>`;
    ladeZaehler();
  });
}

async function vTaifun(el) {
  const t = await api('/api/admin/taifun');
  const NAMEN = { mitarbeiter: 'Mitarbeiter', termine: 'Termine', abwesenheiten: 'Urlaub & Abwesenheiten', kunden: 'Kunden', angebote: 'Angebote' };
  const zeit = (z) => (z ? new Date(z.replace(' ', 'T') + 'Z').toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–');
  el.innerHTML = `
    <div class="karte">
      <h2 style="margin-top:0">Verbindung</h2>
      ${t.demo ? '<div class="hinweisbox">Es laufen <b>Demo-Daten</b> (erfundene Termine, Kunden, Angebote zum Üben). Sobald n8n echte Daten aus Taifun schickt, werden sie hier ersetzt.</div>' : ''}
      <p>Schnittstelle: ${t.schnittstelle_aktiv ? '<span class="status-ki punkt-gruen">eingerichtet</span>' : '<span class="status-ki punkt-gelb">noch kein API_SCHLUESSEL gesetzt</span> – siehe TAIFUN.md'}</p>
      <div class="tabelle-huelle"><table class="tabelle"><thead><tr><th>Daten</th><th>Letzter Abgleich</th><th>Quelle</th><th>Datensätze</th></tr></thead><tbody>
        ${Object.keys(NAMEN).map((k) => { const a = t.abgleiche.find((x) => x.typ === k); return `<tr><td>${NAMEN[k]}</td><td>${zeit(a?.zeit)}</td><td>${esc(a?.quelle || '–')}</td><td>${t.anzahl[k] ?? a?.anzahl ?? '–'}</td></tr>`; }).join('')}
      </tbody></table></div>
      ${t.demo_modus ? '<div class="reihe" style="margin-top:.8rem"><button class="knopf" id="demoneu">Demo-Daten neu erzeugen (rund um heute)</button></div>' : ''}
    </div>
    <h2>Angebotsanfragen aus dem Chat</h2>
    ${t.anfragen.length ? t.anfragen.map((a) => `
      <div class="karte punkt" data-id="${a.id}">
        <div class="marken"><span class="etikett ${a.status === 'erstellt' ? 'freigegeben' : a.status === 'abgelehnt' ? 'archiviert' : 'entwurf'}">${ANFRAGE_STATUS[a.status] || esc(a.status)}</span><span class="leise">Nr. ${a.id} · ${datum(a.erstellt)} · ${esc(a.von || '')}</span></div>
        <b>${esc(a.kunde_text)}</b><div class="kontext">${esc(a.beschreibung)}</div>
        <form class="formular reihe anfrageform">
          <label>Status<select name="status">${Object.entries(ANFRAGE_STATUS).map(([k, v]) => `<option value="${k}" ${k === a.status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label>Taifun-Nummer<input name="taifun_nummer" value="${esc(a.taifun_nummer || '')}"></label>
          <label>Rückmeldung an ${esc(a.von || 'Mitarbeiter')}<input name="rueckmeldung" value="${esc(a.rueckmeldung || '')}"></label>
          <button class="knopf klein primaer">Speichern</button>
        </form>
      </div>`).join('') : '<p class="leer">Noch keine Angebotsanfragen. Mitarbeiter mit Freigabe können im Chat schreiben: „Erstelle ein Angebot für Firma X über …“</p>'}`;
  if ($('#demoneu', el)) $('#demoneu', el).onclick = versuche(async () => { await api('/api/admin/taifun/demo', { method: 'POST' }); melde('Demo-Daten neu erzeugt.'); vTaifun(el); });
  $$('.anfrageform', el).forEach((f) => (f.onsubmit = versuche(async (e) => {
    e.preventDefault();
    await api(`/api/admin/angebotsanfragen/${f.closest('[data-id]').dataset.id}`, { method: 'POST', body: Object.fromEntries(new FormData(f)) });
    melde('Gespeichert.');
  })));
}

async function vVerlauf(el) {
  const liste = await api('/api/admin/chats');
  el.innerHTML = liste.length ? `<p class="leise">Die letzten 200 Fragen. Nicht beantwortete Fragen zeigen, welches Wissen noch fehlt.</p><div class="tabelle-huelle"><table class="tabelle"><thead><tr><th>Wann</th><th>Wer</th><th>Frage</th><th>Ergebnis</th></tr></thead><tbody>
    ${liste.map((c) => `<tr><td>${datum(c.erstellt)}</td><td>${esc(c.von || '–')}</td><td>${esc(c.frage)}</td><td>${c.beantwortet ? '✅' : '📨 weitergeleitet'} ${c.bewertung === 1 ? '👍' : c.bewertung === -1 ? '👎' : ''} <span class="leise">${c.modus === 'suche' ? 'Suche' : 'KI'}</span></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="leer">Noch keine Fragen gestellt.</p>';
}

// ---------------------------------------------------------------- los
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
start().catch(() => zeigeAnmeldung());
