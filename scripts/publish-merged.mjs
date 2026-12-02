// Pubblica l'elenco delle schede UNITE (doppioni) in config/merged: lo leggono tutti i telefoni (app v1.1.7+) per nascondere
// le schede "perdenti" (quelle con merged_into), anche se incluse nell'app o già sincronizzate.
// Non tocca i negozi (updatedAt invariato): il server Natom Campagne non vede nessuna novità.
// Da rilanciare dopo ogni nuova unione di doppioni.
//   CRED_FILE=/percorso/credenziali node scripts/publish-merged.mjs            → PROVA: solo conteggi
//   CRED_FILE=/percorso/credenziali node scripts/publish-merged.mjs --write    → scrive config/merged (serve un account ADMIN)
// CRED_FILE: righe "email=..." e "password=..." (file locale, mai nel repository).
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, memoryLocalCache, doc, getDoc, setDoc, getDocsFromServer, collection, query, where, serverTimestamp } from 'firebase/firestore';

const WRITE = process.argv.includes('--write');
const CRED = process.env.CRED_FILE; if (!CRED) { console.log('Serve CRED_FILE'); process.exit(2); }
const cred = Object.fromEntries(fs.readFileSync(CRED, 'utf8').split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const cfg = JSON.parse(fs.readFileSync(new URL('../src/firebase-config.js', import.meta.url), 'utf8').match(/firebaseConfig = (\{[\s\S]*?\});/)[1]);
const app = initializeApp(cfg); const auth = getAuth(app);
const db = initializeFirestore(app, { localCache: memoryLocalCache(), experimentalForceLongPolling: true });
await signInWithEmailAndPassword(auth, cred.email, cred.password);
const me = await getDoc(doc(db, 'users', auth.currentUser.uid));
if (!(me.exists() && me.data().stato === 'approvato' && me.data().ruolo === 'admin')) { console.log('Serve un account ADMIN approvato. Nessuna modifica fatta.'); process.exit(2); }
const s = await getDocsFromServer(query(collection(db, 'shops'), where('merged_into', '>', '')));
const map = {}; for (const d of s.docs) map[d.id] = d.data().merged_into;
const ids = Object.keys(map).sort();
// sicurezza: il vincitore non deve a sua volta essere unito altrove
const chained = ids.filter(i => map[map[i]]);
console.log(`Schede unite: ${ids.length} · con vincitore a sua volta unito: ${chained.length} · già con updatedAt: ${s.docs.filter(d => d.data().updatedAt).length}`);
const old = await getDoc(doc(db, 'config', 'merged'));
console.log(old.exists() ? `config/merged esiste già (${(old.data().ids || []).length} id)` : 'config/merged non esiste ancora');
if (WRITE) { await setDoc(doc(db, 'config', 'merged'), { ids, map, n: ids.length, at: serverTimestamp() }); console.log(`Scritto config/merged: ${ids.length} id.`); }
else console.log('PROVA: nessuna scrittura.');
console.log(`Letture: ${s.size + 2} · scritture: ${WRITE ? 1 : 0}`);
process.exit(0);
