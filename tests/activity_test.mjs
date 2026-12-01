// Pagina "Attività" (solo admin), emulatore, dati finti: 2 venditori modificano, l'admin vede in tempo reale
import puppeteer from 'puppeteer-core';
import XLSX from 'xlsx';
const URL = 'http://localhost:5000/', PJ = 'demo-natom';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const log = (...a) => console.log('•', ...a);
await fetch(`http://localhost:8080/emulator/v1/projects/${PJ}/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`http://localhost:9099/emulator/v1/projects/${PJ}/accounts`, { method: 'DELETE' });
const names = ['Gioielleria Aurora', 'Oreficeria Bellini', 'Compro Oro Centrale', 'Gioielli Dora', 'Laboratorio Orafo Esposito', 'Gioielleria Fiore', 'Preziosi Galli', 'Oro & Argento Ferri', 'Gioielleria Luna', 'Orologeria Marini'];
const cities = [['Torino', 'TO', 'Piemonte'], ['Cuneo', 'CN', 'Piemonte'], ['Savona', 'SV', 'Liguria'], ['Genova', 'GE', 'Liguria'], ['Asti', 'AT', 'Piemonte']];
const rows = names.map((n, i) => ({ ragione_sociale: n, categoria: 'gioielleria', citta: cities[i % 5][0], provincia: cities[i % 5][1], regione: cities[i % 5][2], indirizzo: 'Via Roma ' + (i + 1) }));
const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'N'); const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
async function newPage(w = 400, h = 850, dsf = 1) { const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: w, height: h, deviceScaleFactor: dsf }); p.on('dialog', d => d.accept()); await p.goto(URL, { waitUntil: 'networkidle2' }); return p; }
const waitText = (p, t, timeout = 60000) => p.waitForFunction(t => document.body.innerText.toLowerCase().includes(t.toLowerCase()), { timeout, polling: 50 }, t);
const has = (p, t) => p.evaluate(t => document.querySelector('#actList')?.innerText.includes(t), t);
async function fill(p, d) { for (const [k, v] of Object.entries(d)) { await p.$eval(`[name=${k}]`, el => (el.value = '')); await p.type(`[name=${k}]`, v); } }
async function clickText(p, t) { await p.evaluate(t => [...document.querySelectorAll('button')].find(b => b.innerText.includes(t)).click(), t); }
const fail = m => { console.error('FAIL:', m); process.exitCode = 1; };
// admin
const A = await newPage(430, 932, 3); A.on('console', m => { if (/attivita/.test(m.text())) console.log('  [console]', m.text()); }); await waitText(A, 'Accedi'); await clickText(A, 'Crea un nuovo account'); await waitText(A, 'Richiedi l');
await fill(A, { nome: 'Nadav', telefono: '1', email: 'nadavabramovraffael@gmail.com', password: 'emu-only-test' }); await clickText(A, 'Registrati'); await waitText(A, 'Ho verificato');
let link; for (let i = 0; i < 40 && !link; i++) { const o = await (await fetch(`http://localhost:9099/emulator/v1/projects/${PJ}/oobCodes`)).json(); link = (o.oobCodes || []).find(c => c.requestType === 'VERIFY_EMAIL')?.oobLink; if (!link) await sleep(300); }
await fetch(link); await clickText(A, 'Ho verificato'); await waitText(A, 'Database non ancora caricato');
await A.evaluate(async b => { const bin = Uint8Array.from(atob(b), c => c.charCodeAt(0)); await window.__natom.importExcel(bin.buffer, 'x.xlsx'); }, b64); await waitText(A, 'negozi trovati');
// registro attività nel database acceso (come farà l'admin dopo aver pubblicato le regole)
await fetch(`http://localhost:8080/v1/projects/${PJ}/databases/(default)/documents/config/features?updateMask.fieldPaths=activity`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields: { activity: { booleanValue: true } } }) });
// venditori
async function rep(nome, email) { const p = await newPage(); await waitText(p, 'Accedi'); await clickText(p, 'Crea un nuovo account'); await waitText(p, 'Richiedi l');
  await fill(p, { nome, telefono: '+39 333 0000000', email, password: 'venditore1' }); await clickText(p, 'Registrati'); await waitText(p, 'in attesa'); return p; }
const B = await rep('Luca Rossi', 'luca@esempio.it'), Cc = await rep('Giulia Verdi', 'giulia@esempio.it');
await A.evaluate(() => (location.hash = '#/admin')); await waitText(A, 'Giulia Verdi');
for (let i = 0; i < 2; i++) { await clickText(A, 'Approva'); await sleep(800); }
await waitText(B, 'negozi trovati'); await waitText(Cc, 'negozi trovati');
const idOf = (p, n) => p.evaluate(n => [...window.__natom.S.rows.values()].find(r => r.ragione_sociale === n)._id, n);
async function edit(p, name, f) { const id = await idOf(p, name); await p.evaluate(id => (location.hash = '#/shop/' + encodeURIComponent(id)), id); await waitText(p, 'Salva'); await f(p); await p.click('#save'); await waitText(p, 'Salvato ✓'); await p.evaluate(() => (location.hash = '#/')); await sleep(200); }
await edit(B, 'Gioielleria Aurora', async p => { await p.click('.colcard [data-col="giallo"]'); await p.type('[data-c=note_visita]', 'Titolare interessato, ripassare giovedì'); });
await edit(B, 'Gioielleria Aurora', async p => { await p.click('.colcard [data-col="verde chiaro"]'); await p.select('[data-c=esito]', 'cliente'); });
await edit(B, 'Compro Oro Centrale', async p => { await p.select('[data-c=esito]', 'interessato'); await p.click('.colcard [data-col="azzurro"]'); });
await B.evaluate(() => (location.hash = '#/new')); await waitText(B, 'Nuovo negozio');
await B.type('[data-c=ragione_sociale]', 'Gioielleria Nuova Stella'); await B.type('[data-c=citta]', 'Alba'); await B.click('#save'); await waitText(B, 'Salvato ✓'); await B.evaluate(() => (location.hash = '#/'));
await edit(Cc, 'Preziosi Galli', async p => { await p.click('.colcard [data-col="rosso"]'); await p.select('[data-c=esito]', 'non interessato'); });
await edit(Cc, 'Gioielleria Luna', async p => { await p.click('.colcard [data-col="rosa"]'); await p.type('[data-c=referente]', 'Sig. Conti'); });
// admin apre Attività
await A.evaluate(() => (location.hash = '#/menu')); await waitText(A, 'Attività venditori'); await clickText(A, 'Attività venditori');
const t0 = Date.now(); await A.waitForFunction(() => /5\s*negozi/.test(document.querySelector('#actSum')?.innerText || ''), { timeout: 20000, polling: 50 }).catch(() => {});
const sum = await A.$eval('#actSum', e => e.innerText); log('apertura Attività (' + (Date.now() - t0) + ' ms):', sum.replace(/\n/g, ' | '));
if (!/^5 negozi · 1 nuovi · 4 modificati/.test(sum)) fail('riepilogo inatteso: ' + sum);
const txt = await A.$eval('#actList', e => e.innerText); log('lista:\n' + txt.split('\n').map(l => '   ' + l).join('\n'));
for (const t of ['LUCA ROSSI · 3', 'GIULIA VERDI · 2', 'NUOVO', 'note aggiunte', 'colore: — → verde chiaro', 'esito: — → cliente', '2 salvataggi', 'colore: — → rosso']) if (!txt.toUpperCase().includes(t.toUpperCase())) fail('manca: ' + t);
const chips = await A.$eval('#actWho', e => e.innerText.replace(/\n/g, ' / ')); log('chip:', chips);
// tempo reale: B modifica senza Salva → niente; poi Salva → appare
const idM = await idOf(B, 'Orologeria Marini'); await B.evaluate(id => (location.hash = '#/shop/' + encodeURIComponent(id)), idM); await waitText(B, 'Salva');
await B.click('.colcard [data-col="giallo"]'); await sleep(3000);
log('3 s dopo modifica SENZA Salva, Attività admin mostra Orologeria Marini:', await has(A, 'Orologeria Marini'));
if (await has(A, 'Orologeria Marini')) fail('visibile prima di Salva');
const t1 = Date.now(); await B.click('#save');
await A.waitForFunction(() => document.querySelector('#actList')?.innerText.includes('Orologeria Marini'), { timeout: 20000, polling: 50 });
log(`dopo Salva: compare in Attività dell'admin in ${Date.now() - t1} ms`);
log('riepilogo ora:', (await A.$eval('#actSum', e => e.innerText)).replace(/\n/g, ' | '));
// filtro venditore
await A.evaluate(() => [...document.querySelectorAll('#actWho .chip')].find(b => b.innerText.startsWith('Giulia')).click()); await sleep(200);
const g = await A.$eval('#actList', e => e.innerText); log('filtro Giulia: contiene Luca?', g.includes('LUCA') || g.includes('Luca Rossi'), '· contiene Preziosi Galli?', g.includes('Preziosi Galli'));
if (g.includes('Gioielleria Aurora')) fail('filtro non applicato');
// periodo Ieri
await A.evaluate(() => document.querySelector('#actPer [data-p=ieri]').click()); await waitText(A, 'Nessun negozio aggiunto o modificato ieri', 10000); log('Ieri: vuoto ✓');
await A.evaluate(() => document.querySelector('#actPer [data-p="7g"]').click()); await A.waitForFunction(() => /6\s*negozi/.test(document.querySelector('#actSum')?.innerText || ''), { timeout: 10000 }); log('7 giorni:', (await A.$eval('#actSum', e => e.innerText)).split('\n')[0]);
// "Da sempre": voce storica di 40 giorni fa (inserita direttamente nell'emulatore) → raggruppamento per giorno
{ const idA = await idOf(A, 'Gioielleria Aurora'); const old = new Date(Date.now() - 40 * 864e5);
  // voce vecchia importata dallo storico (come lo script di importazione): in activity/, poi config/features.rev cambia
  const r = await fetch(`http://localhost:8080/v1/projects/${PJ}/databases/(default)/documents/activity?documentId=bf-old-1`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' },
    body: JSON.stringify({ fields: { shopId: { stringValue: idA }, ragione_sociale: { stringValue: 'Gioielleria Aurora' }, nome: { stringValue: 'Luca Rossi' }, uid: { stringValue: 'x' }, at: { timestampValue: old.toISOString() }, nuovo: { booleanValue: false }, modifiche: { mapValue: { fields: { esito: { mapValue: { fields: { da: { nullValue: null }, a: { stringValue: 'richiamare' } } } } } } } } }) });
  if (!r.ok) fail('insert attività vecchia ' + r.status);
  await fetch(`http://localhost:8080/v1/projects/${PJ}/databases/(default)/documents/config/features?updateMask.fieldPaths=rev`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields: { rev: { timestampValue: new Date().toISOString() } } }) });
  await sleep(2500);
  await A.evaluate(() => document.querySelector('#actPer [data-p="30g"]').click()); await sleep(1500);
  if ((await A.$eval('#actList', e => e.innerText)).includes('richiamare')) fail('voce di 40 giorni fa visibile in 30 giorni');
  await A.evaluate(() => document.querySelector('#actPer [data-p=sempre]').click());
  await A.waitForFunction(() => /2 giorni/.test(document.querySelector('#actSum')?.innerText || ''), { timeout: 15000 }).catch(() => {});
  const sum = await A.$eval('#actSum', e => e.innerText); log('Da sempre:', sum.split('\n')[0]);
  const heads = await A.$$eval('#actList .sec', es => es.map(e => e.innerText)); log('intestazioni giorno:', heads.join(' | '));
  const label = old.toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  if (heads.length !== 2 || !heads[1].toLowerCase().includes(label.toLowerCase())) fail('gruppi per giorno inattesi (' + label + ')');
  await A.evaluate(() => [...document.querySelectorAll('#actWho .chip')].find(b => b.innerText.startsWith('Luca')).click()); await sleep(200);
  const l = await A.$eval('#actList', e => e.innerText); const chipsS = await A.$eval('#actWho', e => e.innerText.replace(/\n/g, ' / ')); log('chip Da sempre:', chipsS);
  if (!l.includes('richiamare') || l.includes('Preziosi Galli')) fail('filtro venditore in Da sempre');
  log('Da sempre + filtro Luca ✓'); await A.evaluate(() => [...document.querySelectorAll('#actWho .chip')][0].click()); }
// Natom Campagne (server): scrive su un negozio già modificato da Luca + su 30 negozi mai toccati → mai visibile, Luca resta
{ const ids = [await idOf(A, 'Compro Oro Centrale'), ...[...(await A.evaluate(() => [...window.__natom.S.rows.keys()]))].slice(0, 6)];
  for (let k = 0; k < 30; k++) ids.push('campx' + k);
  const F = o => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? { stringValue: v } : v])) });
  for (const id of ids) {
    const h = await fetch(`http://localhost:8080/v1/projects/${PJ}/databases/(default)/documents/shops/${id}/history`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' },
      body: JSON.stringify(F({ nome: 'SYNC Campagne', uid: 'natom-campagne-server', at: { timestampValue: new Date().toISOString() }, nuovo: { booleanValue: false }, modifiche: { mapValue: { fields: { camp_facebook: { mapValue: { fields: { da: { nullValue: null }, a: { stringValue: 'fb' } } } } } } } })) });
    const m = id.startsWith('campx') ? '' : '?updateMask.fieldPaths=updatedAt&updateMask.fieldPaths=modificato_da&updateMask.fieldPaths=ultima_modifica&updateMask.fieldPaths=camp_facebook';
    const r = await fetch(`http://localhost:8080/v1/projects/${PJ}/databases/(default)/documents/shops/${id}${m}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' },
      body: JSON.stringify(F({ updatedAt: { timestampValue: new Date().toISOString() }, modificato_da: 'SYNC Campagne', ultima_modifica: new Date().toISOString().slice(0, 10) + ' 12:00', camp_facebook: 'fb', ...(id.startsWith('campx') ? { ragione_sociale: 'Camp ' + id } : {}) })) });
    if (!h.ok || !r.ok) fail('scrittura SYNC ' + h.status + ' ' + r.status); }
  await sleep(2500);
  await A.evaluate(() => document.querySelector('#actPer [data-p=sempre]').click());
  await A.waitForFunction(() => /negozi/.test(document.querySelector('#actSum')?.innerText || '') && !/Caricamento|Aggiornamento/.test(document.querySelector('#actSum')?.innerText || ''), { timeout: 20000 }).catch(() => {});
  await sleep(1500);
  const all = await A.evaluate(() => document.querySelector('#actWho').innerText + '\n' + document.querySelector('#actSum').innerText + '\n' + document.querySelector('#actList').innerText);
  log('dopo SYNC Campagne (Da sempre):', all.split('\n').slice(0, 6).join(' | '));
  if (/SYNC/i.test(all)) fail('voci SYNC Campagne visibili');
  if (!/Luca Rossi \(5\)/.test(all)) fail('Luca non ha più 5 voci');
  if (!all.includes('Compro Oro Centrale')) fail('Compro Oro Centrale (Luca) sparito dopo SYNC');
  log('SYNC Campagne nascosto, attività di Luca intatta ✓'); }
await A.evaluate(() => document.querySelector('#actPer [data-p=oggi]').click()); await A.waitForFunction(() => /6\s*negozi/.test(document.querySelector('#actSum')?.innerText || ''), { timeout: 10000 });
await A.evaluate(() => { const t = document.querySelector('#toast'); t && t.classList.add('hidden'); window.scrollTo(0, 0); }); await sleep(300);
await A.screenshot({ path: 'screenshots/attivita.png' }); log('screenshot salvato');
// tap apre la scheda
await A.evaluate(() => document.querySelector('#actList [data-id]').click()); await waitText(A, 'Storico modifiche'); log('tap → scheda negozio aperta:', await A.$eval('.dname', e => e.innerText));
// un venditore non vede la pagina
await B.evaluate(() => (location.hash = '#/attivita')); await waitText(B, 'Non hai il permesso'); log('venditore senza permesso su #/attivita → "Non hai il permesso" ✓');
// interruttore spento → nessun caricamento, solo messaggio
await fetch(`http://localhost:8080/v1/projects/${PJ}/databases/(default)/documents/config/features?updateMask.fieldPaths=activity`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields: { activity: { booleanValue: false } } }) });
await sleep(1500); await A.evaluate(() => (location.hash = '#/attivita')); await sleep(1500); await waitText(A, 'Attività in attivazione', 10000).then(() => log('interruttore spento → "Attività in attivazione", nessun caricamento ✓')).catch(() => fail('messaggio interruttore spento'));
await browser.close(); log(process.exitCode ? 'TEST FALLITO' : 'TEST OK');
