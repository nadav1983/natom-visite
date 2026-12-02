// Importazione UNA TANTUM del registro attività (activity/) dallo storico esistente dei negozi.
// Solo voci di OPERATORI reali: escluse quelle del server Natom Campagne (uid natom-campagne-server / nome "SYNC …").
// Stesso id della voce di storico → si può rilanciare senza creare doppioni.
//
// Uso (dalla cartella del progetto, sul computer di lavoro):
//   CRED_FILE=/percorso/credenziali node scripts/backfill-activity.mjs            → PROVA (dry-run): solo conteggi, non scrive niente
//   CRED_FILE=/percorso/credenziali node scripts/backfill-activity.mjs --write    → scrive (serve un account ADMIN) e accende config/features.activity
// CRED_FILE: righe "email=..." e "password=..." (file locale, mai nel repository). Nessun dato dei negozi viene salvato su disco.
// Ordine giusto: 1) pubblicare le regole con activity/  2) aggiornare le app (v9 / web)  3) lanciare questo script con --write.
// L'interruttore si accende PRIMA di leggere lo storico: le app nuove scrivono subito le loro voci, e lo storico letto
// dopo copre anche i salvataggi fatti nel frattempo dalle app vecchie (stesso id = nessun doppione).
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, memoryLocalCache, doc, getDoc, setDoc, getDocsFromServer, collection, query, where, writeBatch, Timestamp, serverTimestamp } from 'firebase/firestore';

const WRITE = process.argv.includes('--write');
const CRED = process.env.CRED_FILE; if (!CRED) { console.log('Serve CRED_FILE'); process.exit(2); }
const cred = Object.fromEntries(fs.readFileSync(CRED, 'utf8').split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const cfg = JSON.parse(fs.readFileSync(new URL('../src/firebase-config.js', import.meta.url), 'utf8').match(/firebaseConfig = (\{[\s\S]*?\});/)[1]);
const app = initializeApp(cfg); const auth = getAuth(app);
const db = initializeFirestore(app, { localCache: memoryLocalCache(), experimentalForceLongPolling: true });
await signInWithEmailAndPassword(auth, cred.email, cred.password);
let reads = 0; const cnt = s => { reads += Math.max(1, s.size ?? 1); return s; };
const me = await getDoc(doc(db, 'users', auth.currentUser.uid)); reads++;
const isAdmin = me.exists() && me.data().stato === 'approvato' && me.data().ruolo === 'admin';
if (WRITE && !isAdmin) { console.log('Per scrivere serve un account ADMIN approvato. Nessuna modifica fatta.'); process.exit(2); }
const isMergeEntry = x => !!x.unione || !!x.unita_in || !!x.copiato_da || Object.keys(x.modifiche || {}).some(k => k === 'Unione schede' || k === 'Unita nella scheda');
const isSys = x => x.uid === 'natom-campagne-server' || /^SYNC\b/i.test(String(x.nome || ''));

if (WRITE) { await setDoc(doc(db, 'config', 'features'), { activity: true, activityOnAt: serverTimestamp() }, { merge: true }); console.log('config/features.activity = true'); }

// 1) negozi toccati dall'app (hanno updatedAt): solo questi possono avere storico
const shops = cnt(await getDocsFromServer(query(collection(db, 'shops'), where('updatedAt', '>', Timestamp.fromMillis(0)))));
// 2) storico di ognuno
const ids = shops.docs.map(d => d.id), info = new Map(shops.docs.map(d => [d.id, d.data()]));
const entries = []; let sysN = 0, i = 0;
await Promise.all(Array.from({ length: 12 }, async () => { while (i < ids.length) { const id = ids[i++];
  const s = cnt(await getDocsFromServer(collection(db, 'shops', id, 'history')));
  for (const h of s.docs) { const x = h.data(); if (isSys(x)) { sysN++; continue; }
    if (isMergeEntry(x)) continue; // unione doppioni (voce di servizio o copia di storico di un'altra scheda): non è attività di un operatore
    const r = info.get(id);
    entries.push({ id: h.id, data: { shopId: id, ragione_sociale: r.ragione_sociale ?? null, citta: r.citta ?? null, provincia: r.provincia ?? null,
      uid: x.uid || '', nome: x.nome || '', at: x.at || Timestamp.fromMillis(0), nuovo: !!x.nuovo, modifiche: x.modifiche || {} } }); } } }));
// 3) voci già presenti in activity/ (se leggibili)
let existing = new Set(), canReadAct = true;
try { const a = cnt(await getDocsFromServer(collection(db, 'activity'))); existing = new Set(a.docs.map(d => d.id)); } catch (e) { canReadAct = false; }
const todo = entries.filter(e => !existing.has(e.id));
const by = {}; for (const e of entries) { const k = e.data.nome || e.data.uid; by[k] = by[k] || { voci: 0, negozi: new Set() }; by[k].voci++; by[k].negozi.add(e.data.shopId); }
console.log(`Negozi letti: ${ids.length} · voci operatori: ${entries.length} · voci Natom Campagne escluse: ${sysN}`);
for (const [k, v] of Object.entries(by).sort((a, b) => b[1].voci - a[1].voci)) console.log(`  ${k}: ${v.voci} voci su ${v.negozi.size} negozi`);
console.log(canReadAct ? `Già presenti in activity/: ${existing.size} · da scrivere: ${todo.length}` : `activity/ non leggibile con questo account (regole non pubblicate o non admin): da scrivere fino a ${todo.length}`);
if (WRITE) {
  for (let k = 0; k < todo.length; k += 400) { const b = writeBatch(db); for (const e of todo.slice(k, k + 400)) b.set(doc(db, 'activity', e.id), e.data); await b.commit(); }
  await setDoc(doc(db, 'config', 'features'), { rev: serverTimestamp() }, { merge: true }); // le app rileggono il registro da zero
  console.log(`Scritte ${todo.length} voci in activity/.`);
} else console.log('PROVA: nessuna scrittura.');
console.log(`Letture usate: ${reads} · scritture: ${WRITE ? todo.length + 2 : 0}`);
process.exit(0);
