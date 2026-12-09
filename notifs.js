'use strict';

/* =========================================================
   Notifications push : les rappels arrivent sur l'iPhone même quand l'app est fermée.
   L'app envoie à un petit serveur gratuit la liste de ses prochaines alertes ;
   à l'heure dite, le serveur envoie la notification (Web Push).
   ========================================================= */

const PUSH_URL = 'https://mes-taches-push.gabriel-taches.workers.dev';   // serveur de notifications (Cloudflare)
const PUSH_CLE_PUBLIQUE = 'BNq935o6Bu6NW-M0QbE8nHrxUCwbHagHCMcuUCrH68tt983_q24uaktGFQE8cy3KljK4fgsPTl2BIYOddLOG0tI';
const CLE_JETON = 'mes-taches.push-jeton';
const HORIZON_JOURS = 45;

const pushPossible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Jeton secret propre à cet appareil (il prouve au serveur que c'est bien toi). Reste sur l'appareil.
function jetonPush() {
  let j = localStorage.getItem(CLE_JETON);
  if (!j) {
    j = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(CLE_JETON, j);
  }
  return j;
}

const b64versOctets = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

function dureeTexte(min) {
  if (min >= 60 && min % 60 === 0) return `${min / 60} h`;
  if (min > 60) return `${Math.floor(min / 60)} h ${min % 60}`;
  return `${min} min`;
}

/* ---------- Liste des alertes à envoyer au serveur ---------- */

function calculerAlertes() {
  const maintenant = Date.now();
  const limiteJour = ajJours(auj(), HORIZON_JOURS);
  const prefixe = { 1: '🚨 CRITIQUE · ', 2: '🔥 URGENT · ', 3: '🔵 ', 4: '' };
  const alertes = [];

  for (const t of etat.taches) {
    if (t.done || !t.due) continue;
    // Dates concernées : la prochaine, et pour une répétition toutes celles jusqu'à l'horizon (ou la date limite)
    const dates = [];
    let j = t.due;
    const fin = t.fin && t.fin < limiteJour ? t.fin : limiteJour;
    for (let i = 0; j && j <= fin && i < 60; i++) {
      dates.push(j);
      j = t.rec ? pasRec(t.rec, j) : null;
    }
    const heure = t.time || t.auto || '';
    const minutes = heure ? enMin(heure) : 0;
    const tt = { ...t, time: heure };
    for (const jour of dates) {
      if (t.sonne === 'vu' && jour === t.due) continue;   // « J'ai vu » : plus de relance pour cette fois
      const [a, m, d] = jour.split('-').map(Number);
      const evenement = new Date(a, m - 1, d, 0, 0).getTime() + minutes * 60000;
      for (const decal of alertesCascade(tt, minutes)) {
        const quand = evenement + decal * 60000;
        if (quand < maintenant - 60000) continue;
        const dQuand = new Date(quand);
        if (!heure && dQuand.getHours() < 7) continue;   // pas de réveil en pleine nuit pour une tâche sans heure
        let corps;
        if (heure) {
          const ecartMin = Math.round((evenement - quand) / 60000);
          if (ecartMin >= 720) corps = `${libelleDate({ due: jour }).txt} à ${fmtHeure(heure)}`;
          else if (ecartMin > 0) corps = `Dans ${dureeTexte(ecartMin)} · ${fmtHeure(heure)}`;
          else if (ecartMin === 0) corps = `C'est l'heure ! · ${fmtHeure(heure)}`;
          else corps = `En retard de ${dureeTexte(-ecartMin)}`;
        } else {
          corps = jour === versTexte(dQuand) ? "À faire aujourd'hui" : 'À faire demain';
        }
        alertes.push({ at: quand, t: (prefixe[t.urg] ?? '') + t.title, b: corps, k: `${t.id}-${quand}` });
      }
    }
  }
  return alertes.sort((x, y) => x.at - y.at).slice(0, 600);
}

/* ---------- Abonnement et synchronisation ---------- */

async function abonnementPush(creer) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && creer) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64versOctets(PUSH_CLE_PUBLIQUE) });
  }
  return sub;
}

async function appelServeur(chemin, corps) {
  const r = await fetch(PUSH_URL + chemin, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: jetonPush(), ...corps }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erreur || `serveur ${r.status}`);
  return d;
}

let minuteurPush = null;
let synchroEnCours = null;

// Envoie la liste des alertes à venir (attend un peu pour grouper les modifications)
function synchroPush(immediat) {
  if (!PUSH_URL || !etat.reglages.push || !pushPossible()) return Promise.resolve(false);
  clearTimeout(minuteurPush);
  return new Promise(resolve => {
    minuteurPush = setTimeout(async () => {
      try {
        if (Notification.permission !== 'granted') throw new Error('permission');
        const sub = await abonnementPush(true);
        const d = await appelServeur('/sync', { sub: sub.toJSON(), alertes: calculerAlertes() });
        etat.reglages.pushSync = Date.now();
        localStorage.setItem(CLE, JSON.stringify(etat));
        resolve(d.ok);
      } catch (e) { resolve(false); }
    }, immediat ? 0 : 1500);
  });
}

async function basculerPush(coche, el) {
  if (!coche) {
    etat.reglages.push = false; sauver();
    try { (await abonnementPush(false))?.unsubscribe(); await appelServeur('/desabonner', {}); } catch (e) { /* pas grave */ }
    toast('Notifications désactivées');
    rendre();
    return;
  }
  try {
    if (!PUSH_URL) throw new Error('Serveur pas encore en ligne');
    if (!pushPossible()) throw new Error("Installe d'abord l'app sur l'écran d'accueil");
    const p = await Notification.requestPermission();
    if (p !== 'granted') throw new Error("Autorisation refusée : réactive-la dans Réglages de l'iPhone → Notifications → Mes tâches");
    await abonnementPush(true);
    etat.reglages.push = true; sauver();
    const ok = await synchroPush(true);
    if (!ok) throw new Error('Impossible de joindre le serveur (connexion ?)');
    await appelServeur('/test', {});
    toast('Notifications activées : un test arrive');
  } catch (e) {
    etat.reglages.push = false; sauver();
    if (el) el.checked = false;
    toast(e.message || 'Activation impossible');
  }
  rendre();
}

async function testerPush() {
  try {
    if (!(await synchroPush(true))) throw new Error('Serveur injoignable');
    await appelServeur('/test', {});
    toast('Notification envoyée : elle arrive dans quelques secondes');
  } catch (e) { toast(e.message || 'Échec du test'); }
}

// Texte d'état pour l'écran Réglages
function etatPush() {
  const r = etat.reglages;
  if (!PUSH_URL) return { dispo: false, texte: 'Bientôt disponible : le serveur de notifications se met en place.' };
  if (!pushPossible()) return { dispo: false, texte: "Disponible une fois l'app installée sur l'écran d'accueil (Partager → Sur l'écran d'accueil), puis ouverte depuis son icône." };
  if (Notification.permission === 'denied') return { dispo: true, texte: "Refusées par l'iPhone : va dans Réglages → Notifications → Mes tâches pour les autoriser." };
  if (r.push && r.pushSync) {
    const d = new Date(r.pushSync);
    return { dispo: true, texte: `Actives. Dernière mise à jour des rappels : ${d.getDate()} ${MOIS[d.getMonth()]} à ${pad(d.getHours())}h${pad(d.getMinutes())}.` };
  }
  return { dispo: true, texte: '' };
}

/* ---------- Démarrage ---------- */

// Remet les alertes à jour au lancement, au retour sur l'app et quand la connexion revient
setTimeout(() => synchroPush(), 1200);
document.addEventListener('visibilitychange', () => { if (!document.hidden) synchroPush(); });
window.addEventListener('online', () => synchroPush());
