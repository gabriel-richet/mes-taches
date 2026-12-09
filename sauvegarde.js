'use strict';

/* =========================================================
   Sauvegarde automatique, chiffrée.
   À chaque modification, les tâches sont chiffrées sur l'appareil avec un code de récupération
   puis envoyées au serveur. Le serveur ne voit que du texte illisible ; seul le code permet
   de retrouver les tâches (par exemple après une réinstallation de l'app).
   ========================================================= */

const ALPHABET_CODE = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';   // sans 0/O/1/I/L pour éviter les confusions
const LONGUEUR_CODE = 20;

const normaliserCode = s => Array.from(String(s).toUpperCase()).filter(c => ALPHABET_CODE.includes(c)).join('');
const formaterCode = c => c.match(/.{1,4}/g).join('-');

function nouveauCode() {
  let code = '';
  while (code.length < LONGUEUR_CODE) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < 240 && code.length < LONGUEUR_CODE) code += ALPHABET_CODE[b % ALPHABET_CODE.length];   // 240 = 8 × 30 : pas de biais
    }
  }
  return code;
}

const versBase64 = octets => {
  let s = '';
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000));
  return btoa(s);
};
const deBase64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');

// L'identifiant envoyé au serveur est une empreinte du code : le code ne quitte jamais l'appareil
const identifiantSauvegarde = async code => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mes-taches-id:' + code)));

const clesCache = {};
async function cleSauvegarde(code) {
  if (clesCache[code]) return clesCache[code];
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  return (clesCache[code] = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('mes-taches-sauvegarde-v1'), iterations: 200000 },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
}

async function chiffrerSauvegarde(code, objet) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const clair = new TextEncoder().encode(JSON.stringify(objet));
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cleSauvegarde(code), clair));
  const tout = new Uint8Array(12 + chiffre.length);
  tout.set(iv); tout.set(chiffre, 12);
  return versBase64(tout);
}

async function dechiffrerSauvegarde(code, b64) {
  const tout = deBase64(b64);
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: tout.slice(0, 12) }, await cleSauvegarde(code), tout.slice(12));
  return JSON.parse(new TextDecoder().decode(clair));
}

async function appelSauvegarde(chemin, corps) {
  const body = JSON.stringify(corps);
  const r = await fetch(PUSH_URL + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < 60000 });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.erreur || `serveur ${r.status}`); e.statut = r.status; throw e; }
  return d;
}

/* ---------- Code de récupération ---------- */

// Le code est créé automatiquement au premier lancement. Il est stocké dans les réglages de l'app.
function assurerCodeSauvegarde() {
  if (!etat.reglages.codeSauv) {
    etat.reglages.codeSauv = formaterCode(nouveauCode());
    etat.reglages.codeNote = false;
    localStorage.setItem(CLE, JSON.stringify(etat));
    if (typeof rendre === 'function') rendre();   // affiche tout de suite la carte « note ton code »
  }
}

/* ---------- Envoi automatique ---------- */

let minuteurSauv = null;
let derniereEnvoyee = '';

function contenuSauvegarde() {
  return { v: 1, taches: etat.taches, cats: etat.cats, prenom: etat.reglages.prenom || '' };
}

// Envoie une sauvegarde si quelque chose a changé (attend un peu pour grouper les modifications)
function synchroSauvegarde(immediat) {
  if (typeof PUSH_URL === 'undefined' || !PUSH_URL || !crypto?.subtle || !etat.reglages.codeSauv) return Promise.resolve(false);
  clearTimeout(minuteurSauv);
  return new Promise(resolve => {
    minuteurSauv = setTimeout(async () => {
      try {
        const contenu = contenuSauvegarde();
        if (!contenu.taches.length && !etat.reglages.sauvMaj) return resolve(false);   // appli neuve et vide : rien à sauvegarder
        const empreinte = JSON.stringify(contenu);
        if (empreinte === derniereEnvoyee) return resolve(true);
        const code = normaliserCode(etat.reglages.codeSauv);
        const d = await appelSauvegarde('/sauvegarder', { id: await identifiantSauvegarde(code), blob: await chiffrerSauvegarde(code, { ...contenu, maj: Date.now() }) });
        derniereEnvoyee = empreinte;
        etat.reglages.sauvMaj = d.maj || Date.now();
        localStorage.setItem(CLE, JSON.stringify(etat));
        resolve(true);
      } catch (e) { resolve(false); }
    }, immediat ? 0 : 4000);
  });
}

async function sauvegarderMaintenant() {
  derniereEnvoyee = '';
  const ok = await synchroSauvegarde(true);
  toast(ok ? 'Sauvegarde envoyée ✓' : 'Sauvegarde impossible : vérifie ta connexion');
  rendre();
}

/* ---------- Restauration depuis le code ---------- */

async function restaurerDepuisCode(saisie) {
  const code = normaliserCode(saisie);
  if (code.length !== LONGUEUR_CODE) { toast('Le code doit avoir 20 caractères (ex. ABCD-EFGH-JKMN-PQRS-TVWX)'); return; }
  try {
    const d = await appelSauvegarde('/recuperer', { id: await identifiantSauvegarde(code) });
    const s = await dechiffrerSauvegarde(code, d.blob);
    if (!Array.isArray(s.taches)) throw new Error('format');
    if (etat.taches.length && !confirm(`Remplacer les ${etat.taches.length} tâches actuelles par la sauvegarde (${s.taches.length} tâches) ?`)) return;
    etat.taches = s.taches;
    if (Array.isArray(s.cats) && s.cats.length) etat.cats = s.cats;
    if (s.prenom) etat.reglages.prenom = s.prenom;
    etat.reglages.codeSauv = formaterCode(code);   // on garde le même code : la sauvegarde continue au même endroit
    etat.reglages.codeNote = true;
    etat.reglages.sauvMaj = d.maj;
    derniereEnvoyee = JSON.stringify(contenuSauvegarde());
    assurerCreneaux();
    sauver(); rendre();
    toast(`${s.taches.length} tâche${s.taches.length > 1 ? 's' : ''} restaurée${s.taches.length > 1 ? 's' : ''} ✓`);
  } catch (e) {
    toast(e.statut === 404 ? 'Aucune sauvegarde trouvée avec ce code' : e.name === 'OperationError' ? 'Code incorrect' : 'Restauration impossible : vérifie ta connexion');
  }
}

async function copierCode() {
  const code = etat.reglages.codeSauv;
  try { await navigator.clipboard.writeText(code); toast('Code copié : colle-le dans Notes'); }
  catch (e) { toast(`Ton code : ${code}`); }
}

function texteDerniereSauvegarde() {
  const m = etat.reglages.sauvMaj;
  if (!m) return 'Pas encore envoyée.';
  const d = new Date(m);
  return `Dernière sauvegarde : ${d.getDate()} ${MOIS[d.getMonth()]} à ${pad(d.getHours())}h${pad(d.getMinutes())}.`;
}

/* ---------- Démarrage ---------- */

assurerCodeSauvegarde();
setTimeout(() => synchroSauvegarde(), 2500);
window.addEventListener('online', () => synchroSauvegarde());
// Quand on quitte l'app, on envoie tout de suite ce qui n'est pas encore parti
document.addEventListener('visibilitychange', () => { if (document.hidden) synchroSauvegarde(true); });
