'use strict';

/* =========================================================
   Mes tâches — app de tâches perso / pro / organisation
   Données stockées sur l'appareil (localStorage).
   ========================================================= */

const CLE = 'priorites.v1';

const URG = {
  1: { nom: 'Critique', court: 'Critique', c: '#ff5c6c', emoji: '🔴' },
  2: { nom: 'Urgent', court: 'Urgent', c: '#ff9f43', emoji: '🟠' },
  3: { nom: 'Normal', court: 'Normal', c: '#5b9dff', emoji: '🔵' },
  4: { nom: "Quand j'ai le temps", court: 'Quand\nj\'ai le temps', c: '#8b8aa3', emoji: '⚪' },
};

const CATS_DEFAUT = [
  { id: 'perso', nom: 'Perso', emoji: '🏠', c: '#f472b6' },
  { id: 'pro', nom: 'Pro', emoji: '💼', c: '#60a5fa' },
  { id: 'orga', nom: 'Organisation', emoji: '🗂️', c: '#34d399' },
  { id: 'appr', nom: 'Apprentissage', emoji: '📚', c: '#a78bfa' },
  { id: 'sport', nom: 'Sport', emoji: '🏋️', c: '#22d3ee' },
  { id: 'biz', nom: 'Idée de business', emoji: '💡', c: '#fbbf24' },
  { id: 'ecole', nom: 'École / Cours', emoji: '🎓', c: '#fb923c' },
];
const PALETTE = ['#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#a78bfa', '#f87171', '#22d3ee', '#fb923c'];

const REPET = {
  '': 'Jamais',
  'day': 'Chaque jour',
  'weekday': 'Du lundi au vendredi',
  'week': 'Chaque semaine',
  '2week': 'Toutes les 2 semaines',
  'month': 'Chaque mois',
  'year': 'Chaque année',
};

/* ---------- Données ---------- */

// À chaque mise à jour publiée : changer VERSION et NOUVEAUTES. Une petite phrase s'affiche une fois dans l'app.
const VERSION = '2026-12-09.4';
const DATE_VERSION = '9 déc.';
const NOUVEAUTES = "Sauvegarde automatique : tes tâches sont sauvegardées chiffrées à chaque modification. Note bien ton code de récupération (carte en haut de cet écran).";

const premiereOuverture = !localStorage.getItem(CLE);
let etat = charger();
if (premiereOuverture) { etat.reglages.versionVue = VERSION; sauver(); }

/* ---------- Créneaux automatiques ---------- */
// Une tâche avec une date mais sans heure reçoit un créneau dans la journée, pour que
// plusieurs tâches du même jour ne sonnent pas toutes en même temps. Les plus urgentes
// prennent les premiers créneaux. Le créneau est mémorisé (t.auto) pour ne pas bouger.
const CRENEAUX = ['09:00', '11:00', '14:00', '17:00', '19:00', '10:00', '12:00', '15:00', '16:00', '18:00', '20:00'];
const enMin = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const fmtHeure = hm => { const [h, m] = hm.split(':').map(Number); return m ? `${h}h${pad(m)}` : `${h}h`; };
const deMin = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;

function creneauLibre(due, urg, exclureId) {
  const pris = new Set(etat.taches
    .filter(t => !t.done && t.due === due && t.id !== exclureId)
    .map(t => t.time || t.auto).filter(Boolean));
  let choix = CRENEAUX;
  const now = new Date();
  if (due === versTexte(now)) {
    const limite = now.getHours() * 60 + now.getMinutes() + 15;
    choix = CRENEAUX.filter(h => enMin(h) >= limite).sort();
    if (!choix.length) {
      // Plus de créneau aujourd'hui : on prend les prochains quarts d'heure libres
      let n = Math.ceil(limite / 15) * 15;
      while (n < 1410 && pris.has(deMin(n))) n += 15;
      return deMin(Math.min(1410, n));
    }
  }
  return choix.find(h => !pris.has(h)) || choix[(pris.size) % choix.length];
}

// Refait le calendrier de toutes les tâches à date sans heure. Renvoie le nombre de tâches déplacées.
function reetaler() {
  const concernees = etat.taches.filter(t => !t.done && t.due && !t.time && t.urg <= 3);
  const avant = new Map(concernees.map(t => [t.id, t.auto || '']));
  concernees.forEach(t => { t.auto = ''; });
  assurerCreneaux();
  let deplacees = 0;
  for (const t of concernees) {
    if (t.auto !== avant.get(t.id)) {
      deplacees++;
      if (t.sonne !== 'vu') t.sonne = null;   // l'alarme pourra sonner au nouvel horaire
    }
  }
  return deplacees;
}

// Donne un créneau à toutes les tâches qui en ont besoin. Renvoie true si quelque chose a changé.
function assurerCreneaux() {
  const besoin = etat.taches
    .filter(t => !t.done && t.due && !t.time && t.urg <= 3 && !t.auto)
    .sort((a, b) => a.urg - b.urg || a.cree - b.cree);
  for (const t of besoin) t.auto = creneauLibre(t.due, t.urg, t.id);
  return besoin.length > 0;
}
const majAAfficher = () => etat.reglages.versionVue !== VERSION;
let vue = 'today';
let filtreCat = 'all';
let brouillon = null;      // tâche en cours d'édition
let annulerPile = null;    // pour « Annuler »

function charger() {
  try {
    const s = JSON.parse(localStorage.getItem(CLE));
    if (s && Array.isArray(s.taches)) {
      s.cats = s.cats && s.cats.length ? s.cats : CATS_DEFAUT.map(c => ({ ...c }));
      s.reglages = Object.assign({ prenom: '', badge: false, son: false }, s.reglages);
      // Choix de Gabriel : alerte visuelle uniquement, sans son (une seule fois pour les anciennes données)
      // Catégorie « Apprentissage » ajoutée une seule fois (si tu la supprimes, elle ne revient pas)
      if (!s.reglages.catApprV1) {
        if (!s.cats.some(c => c.id === 'appr')) s.cats.push({ id: 'appr', nom: 'Apprentissage', emoji: '📚', c: '#a78bfa' });
        s.reglages.catApprV1 = true;
      }
      // Catégorie « Sport » : même principe, ajoutée une seule fois
      if (!s.reglages.catSportV1) {
        if (!s.cats.some(c => c.id === 'sport')) s.cats.push({ id: 'sport', nom: 'Sport', emoji: '🏋️', c: '#22d3ee' });
        s.reglages.catSportV1 = true;
      }
      // Catégorie « Idée de business » : même principe, ajoutée une seule fois
      if (!s.reglages.catBizV1) {
        if (!s.cats.some(c => c.id === 'biz')) s.cats.push({ id: 'biz', nom: 'Idée de business', emoji: '💡', c: '#fbbf24' });
        s.reglages.catBizV1 = true;
      }
      // Catégorie « École / Cours » : même principe, ajoutée une seule fois
      if (!s.reglages.catEcoleV1) {
        if (!s.cats.some(c => c.id === 'ecole')) s.cats.push({ id: 'ecole', nom: 'École / Cours', emoji: '🎓', c: '#fb923c' });
        s.reglages.catEcoleV1 = true;
      }
      if (!s.reglages.sansSonV1) { s.reglages.son = false; s.reglages.sansSonV1 = true; }
      return s;
    }
  } catch (e) { /* données illisibles : on repart à zéro */ }
  return { v: 1, taches: [], cats: CATS_DEFAUT.map(c => ({ ...c })), reglages: { prenom: '', badge: false, son: false, sansSonV1: true, catApprV1: true, catSportV1: true, catBizV1: true, catEcoleV1: true } };
}

function sauver() {
  localStorage.setItem(CLE, JSON.stringify(etat));
  majBadge();
  if (typeof synchroPush === 'function') synchroPush();   // met à jour les notifications push (notifs.js)
  if (typeof synchroSauvegarde === 'function') synchroSauvegarde();   // sauvegarde chiffrée automatique (sauvegarde.js)
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const cat = id => etat.cats.find(c => c.id === id) || etat.cats[0] || CATS_DEFAUT[0];
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

/* ---------- Dates (format AAAA-MM-JJ, heure locale) ---------- */

const pad = n => String(n).padStart(2, '0');
const versTexte = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const versDate = s => { const [a, m, j] = s.split('-').map(Number); return new Date(a, m - 1, j); };
const auj = () => versTexte(new Date());
const ajJours = (s, n) => { const d = versDate(s); d.setDate(d.getDate() + n); return versTexte(d); };
const ecart = (a, b) => Math.round((versDate(a) - versDate(b)) / 864e5);
function ajMois(s, n) {
  const d = versDate(s); const jour = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  const fin = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(jour, fin));
  return versTexte(d);
}

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

function libelleDate(t) {
  if (!t.due) return null;
  const n = ecart(t.due, auj());
  let txt, cls = '';
  if (n < -1) { txt = `En retard · ${-n} j`; cls = 'retard'; }
  else if (n === -1) { txt = 'Hier'; cls = 'retard'; }
  else if (n === 0) { txt = "Aujourd'hui"; cls = 'jour'; }
  else if (n === 1) txt = 'Demain';
  else if (n < 7) txt = JOURS[versDate(t.due).getDay()].replace(/^./, c => c.toUpperCase());
  else { const d = versDate(t.due); txt = `${d.getDate()} ${MOIS[d.getMonth()]}`; }
  if (t.time) txt += ` · ${t.time.replace(':', 'h')}`;
  else if (t.auto && t.urg <= 3 && !t.done) txt += ` · vers ${fmtHeure(t.auto)}`;
  return { txt, cls };
}

function libelleLimite(s) {
  const d = versDate(s);
  return `${d.getDate()} ${MOIS[d.getMonth()]}`;
}

function libelleDebut(s) {
  const n = ecart(s, auj());
  if (n === 1) return 'demain';
  if (n < 7) return JOURS[versDate(s).getDay()];
  const d = versDate(s);
  return `le ${d.getDate()} ${MOIS[d.getMonth()]}`;
}

function pasRec(rec, s) {
  switch (rec) {
    case 'day': return ajJours(s, 1);
    case 'weekday': { let x = ajJours(s, 1); while ([0, 6].includes(versDate(x).getDay())) x = ajJours(x, 1); return x; }
    case 'week': return ajJours(s, 7);
    case '2week': return ajJours(s, 14);
    case 'month': return ajMois(s, 1);
    case 'year': return ajMois(s, 12);
    default: return null;
  }
}

function prochaineDate(t) {
  let x = pasRec(t.rec, t.due || auj());
  while (x && x <= auj()) x = pasRec(t.rec, x);
  // Série avec date limite : plus de rappel après la date limite
  if (x && t.fin && x > t.fin) return null;
  return x;
}

// Série = une répétition qui commence à une date de début et s'arrête à la date limite.
// Pour une série, t.due est la date du prochain rappel, t.start le début et t.fin la date limite.
const estSerie = t => !!(t.rec && t.start);
const limiteDe = t => (t.fin !== undefined ? t.fin : t.due) || null;

// Premier rappel d'une série à partir d'aujourd'hui (ou le début s'il est dans le futur)
function premierRappel(start, rec, limite) {
  let x = start;
  while (x && x < auj()) x = pasRec(rec, x);
  if (!x || (limite && x > limite)) return limite || start;
  return x;
}

/* ---------- Tri ---------- */

function trier(a, b) {
  if (a.urg !== b.urg) return a.urg - b.urg;
  if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
  if (a.due && !b.due) return -1;
  if (!a.due && b.due) return 1;
  if ((a.time || '') !== (b.time || '')) return (a.time || '99') < (b.time || '99') ? -1 : 1;
  return a.cree - b.cree;
}
const enCours = () => etat.taches.filter(t => !t.done);
const enRetard = () => enCours().filter(t => t.due && t.due < auj());
const pourAuj = () => enCours().filter(t => t.due === auj());

/* ---------- Rendu des tâches ---------- */

const SVG_COCHE = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_REPET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 014-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 01-4 4H4"/></svg>';
const SVG_LISTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/></svg>';
const SVG_NOTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 4h14v16H5zM9 9h6M9 13h6M9 17h3"/></svg>';

function htmlTache(t, opts = {}) {
  const u = URG[t.urg] || URG[3];
  const c = cat(t.cat);
  const d = libelleDate(t);
  const nbSous = t.subs?.length || 0;
  const faitSous = t.subs?.filter(s => s.done).length || 0;
  return `
  <div class="tache ${t.done ? 'fait' : ''}" data-id="${t.id}" style="--u:${u.c}">
    <button class="coche ${t.done ? 'on' : ''}" data-action="cocher" aria-label="${t.done ? 'Remettre à faire' : 'Terminer'}">${SVG_COCHE}</button>
    <div class="corps" data-action="ouvrir">
      <div class="titre">${esc(t.title)}</div>
      <div class="meta">
        ${opts.sansCat ? '' : `<span class="pill" style="--c:${c.c}">${esc(c.emoji)} ${esc(c.nom)}</span>`}
        ${t.start && !estSerie(t) && t.start > auj() && !t.done ? `<span>Début ${libelleDebut(t.start)}</span>` : ''}
        ${d && !t.done ? `<span class="echeance ${d.cls}">${d.txt}</span>` : ''}
        ${estSerie(t) && t.fin && !t.done ? `<span>jusqu'au ${libelleLimite(t.fin)}</span>` : ''}
        ${t.done && t.doneAt ? `<span>Fait ${libelleFait(t.doneAt)}</span>` : ''}
        ${t.rec ? `<span class="mini" title="${REPET[t.rec]}">${SVG_REPET}</span>` : ''}
        ${nbSous ? `<span class="mini">${SVG_LISTE}${faitSous}/${nbSous}</span>` : ''}
        ${t.note ? `<span class="mini">${SVG_NOTE}</span>` : ''}
        ${nbSous && !t.done ? `<span class="barre-sous"><i style="width:${Math.round(faitSous / nbSous * 100)}%"></i></span>` : ''}
      </div>
    </div>
  </div>`;
}

function libelleFait(ts) {
  const s = versTexte(new Date(ts));
  const n = ecart(auj(), s);
  if (n === 0) return "aujourd'hui";
  if (n === 1) return 'hier';
  const d = new Date(ts);
  return `le ${d.getDate()} ${MOIS[d.getMonth()]}`;
}

function section(titre, taches, couleur, opts) {
  if (!taches.length) return '';
  return `
  <div class="section">
    <div class="section-titre" style="--c:${couleur || 'var(--texte-3)'}"><span class="pastille"></span>${titre}<span class="nb">${taches.length}</span></div>
    <div class="liste">${taches.map(t => htmlTache(t, opts)).join('')}</div>
  </div>`;
}

/* ---------- Vues ---------- */

function salutation() {
  const h = new Date().getHours();
  const p = etat.reglages.prenom ? ` ${esc(etat.reglages.prenom)}` : '';
  if (h < 5) return `Bonne nuit${p}`;
  if (h < 12) return `Bonjour${p}`;
  if (h < 18) return `Bon après-midi${p}`;
  return `Bonsoir${p}`;
}

function vueAujourdhui() {
  const a = auj();
  const now = new Date();
  const retard = enRetard().sort(trier);
  const jour = pourAuj().sort(trier);
  const sansDate = enCours().filter(t => !t.due && t.urg <= 2).sort(trier);
  const demain = enCours().filter(t => t.due === ajJours(a, 1)).sort(trier);
  const semaine = enCours().filter(t => t.due && t.due > ajJours(a, 1) && t.due <= ajJours(a, 7)).sort(trier);
  const critiques = enCours().filter(t => t.urg === 1).length;
  const tranquilles = enCours().filter(t => !t.due && t.urg === 4).sort((x, y) => x.cree - y.cree);
  const jourN = Math.floor(versDate(a).getTime() / 864e5);
  const moment = tranquilles.length > 3
    ? [0, 1, 2].map(i => tranquilles[(jourN * 3 + i) % tranquilles.length])
    : tranquilles;

  const rien = !retard.length && !jour.length && !sansDate.length && !demain.length && !semaine.length;

  return `
  ${etat.reglages.codeSauv && !etat.reglages.codeNote ? `<div class="maj" style="flex-direction:column;align-items:stretch">
    <span>🔐 <b>Sauvegarde automatique activée.</b> Note ce code (dans Notes, ou en capture d'écran) : sans lui, tes tâches sont perdues si tu supprimes l'app.</span>
    <div class="code-sauv">${esc(etat.reglages.codeSauv)}</div>
    <div class="deux"><button class="bouton" data-action="copier-code">Copier le code</button><button class="bouton principal" data-action="code-note">C'est noté</button></div>
  </div>` : ''}
  ${majAAfficher() ? `<div class="maj"><span>✨ <b>Mise à jour faite.</b> ${NOUVEAUTES}</span><button data-action="maj-ok" aria-label="Fermer">✕</button></div>` : ''}
  <header class="entete">
    <div class="sur-titre">${JOURS[now.getDay()]} ${now.getDate()} ${MOIS[now.getMonth()].replace('.', '')}</div>
    <h1>${salutation()}</h1>
  </header>
  <div class="stats">
    <div class="stat" style="--c:#ff5c6c"><b>${retard.length}</b><span>En retard</span></div>
    <div class="stat" style="--c:#fbbf24"><b>${jour.length}</b><span>Aujourd'hui</span></div>
    <div class="stat" style="--c:#a78bfa"><b>${critiques}</b><span>Critiques</span></div>
  </div>
  ${rien ? `<div class="vide"><div class="emoji">✨</div><b>Rien d'urgent à l'horizon</b>Ajoute une tâche avec le bouton +${etat.taches.length ? '' : `<br><button class="bouton" data-action="vers-restauration" style="margin-top:12px">↩︎ J'ai déjà utilisé l'app : restaurer ma sauvegarde</button>`}</div>` : ''}
  ${section('En retard', retard, '#ff5c6c')}
  ${section("Aujourd'hui", jour, '#fbbf24')}
  ${section('Urgent, sans date', sansDate, '#ff9f43')}
  ${section('Demain', demain, '#60a5fa')}
  ${section('Cette semaine', semaine, '#a78bfa')}
  ${moment.length ? `<div class="section"><div class="section-titre" style="--c:#34d399"><span class="pastille"></span>Quand tu as un moment 🌱<span class="nb">${tranquilles.length}</span></div><div class="liste">${moment.map(t => htmlTache(t)).join('')}</div>${tranquilles.length > moment.length ? `<p class="aide" style="margin-left:4px">Sans pression : 3 idées qui changent chaque jour. Le reste est dans l'onglet Tâches.</p>` : ''}</div>` : ''}`;
}

function vueToutes() {
  const toutes = enCours();
  const liste = filtreCat === 'all' ? toutes : toutes.filter(t => t.cat === filtreCat);
  const puces = [`<button class="puce ${filtreCat === 'all' ? 'actif' : ''}" data-action="filtre" data-cat="all">Tout <span class="nb">${toutes.length}</span></button>`]
    .concat(etat.cats.map(c => {
      const n = toutes.filter(t => t.cat === c.id).length;
      return `<button class="puce ${filtreCat === c.id ? 'actif' : ''}" style="--c:${c.c}" data-action="filtre" data-cat="${c.id}">${esc(c.emoji)} ${esc(c.nom)} <span class="nb">${n}</span></button>`;
    })).join('');

  const parUrg = [1, 2, 3, 4].map(n => section(URG[n].nom, liste.filter(t => t.urg === n).sort(trier), URG[n].c, { sansCat: filtreCat !== 'all' })).join('');

  return `
  <header class="entete"><div class="sur-titre">Par urgence</div><h1>Tâches</h1></header>
  <div class="puces">${puces}</div>
  ${liste.length ? parUrg : `<div class="vide"><div class="emoji">🌿</div><b>Aucune tâche ici</b>Appuie sur + pour en ajouter une</div>`}`;
}

function vueFait() {
  const faites = etat.taches.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  return `
  <header class="entete">
    <div class="ligne-titre">
      <div><div class="sur-titre">Historique</div><h1>Fait</h1></div>
      ${faites.length ? '<button class="lien" data-action="vider">Effacer</button>' : ''}
    </div>
  </header>
  ${faites.length
    ? `<div class="section"><div class="section-titre" style="--c:var(--vert)"><span class="pastille"></span>${faites.length} terminée${faites.length > 1 ? 's' : ''}</div><div class="liste">${faites.slice(0, 200).map(t => htmlTache(t)).join('')}</div></div>`
    : `<div class="vide"><div class="emoji">🏁</div><b>Rien de terminé pour l'instant</b>Coche une tâche pour la voir ici</div>`}`;
}

function vueReglages() {
  const r = etat.reglages;
  const badgeDispo = 'setAppBadge' in navigator;
  return `
  <header class="entete"><div class="sur-titre">Personnalisation</div><h1>Réglages</h1></header>

  <div class="carte-reglage">
    <h3>Ton prénom</h3>
    <p>Pour l'accueil de l'écran Aujourd'hui.</p>
    <input class="entree" data-reglage="prenom" value="${esc(r.prenom)}" placeholder="Prénom" autocomplete="given-name">
  </div>

  <div class="carte-reglage">
    <h3>Catégories</h3>
    <p>Renomme, change l'emoji ou la couleur, ou ajoute-en.</p>
    ${etat.cats.map(c => `
      <div class="cat-ligne" data-cat="${c.id}">
        <input class="entree emoji-in" data-champ-cat="emoji" value="${esc(c.emoji)}" maxlength="4">
        <input class="entree nom-in" data-champ-cat="nom" value="${esc(c.nom)}">
        ${etat.cats.length > 1 ? `<button class="lien" data-action="suppr-cat" aria-label="Supprimer">✕</button>` : ''}
      </div>
      <div class="couleurs" data-cat="${c.id}">
        ${PALETTE.map(p => `<button style="--c:${p}" class="${p === c.c ? 'actif' : ''}" data-action="couleur-cat" data-couleur="${p}" aria-label="Couleur"></button>`).join('')}
      </div>`).join('')}
    <button class="bouton" data-action="ajout-cat" style="margin-top:8px">＋ Nouvelle catégorie</button>
  </div>

  <div class="carte-reglage">
    <div class="interrupteur">
      <div><h3>Pastille sur l'icône</h3><p style="margin:0">Le nombre de tâches en retard ou du jour s'affiche sur l'icône de l'app.</p></div>
      <input type="checkbox" data-action="badge" ${r.badge ? 'checked' : ''} ${badgeDispo ? '' : 'disabled'}>
    </div>
    ${badgeDispo ? '' : `<p class="aide">Disponible une fois l'app installée sur l'écran d'accueil de l'iPhone.</p>`}
  </div>

  <div class="carte-reglage">
    <div class="interrupteur">
      <div><h3>Son de l'alarme 🔊</h3><p style="margin:0">Quand une tâche arrive à l'heure et que l'app est ouverte : écran d'alerte bien visible. Active le son seulement si tu le souhaites.</p></div>
      <input type="checkbox" data-action="son" ${r.son ? 'checked' : ''}>
    </div>
    <button class="bouton" data-action="tester-alarme" style="margin-top:12px">▶︎ Tester l'alarme</button>
  </div>

  <div class="carte-reglage">
    <div class="interrupteur">
      <div><h3>Notifications, même app fermée 🔔</h3><p style="margin:0">Tes rappels arrivent sur l'iPhone à l'heure, sans ouvrir l'app et sans rien ajouter au Calendrier.</p></div>
      <input type="checkbox" data-action="push" ${r.push ? 'checked' : ''} ${etatPush().dispo ? '' : 'disabled'}>
    </div>
    ${etatPush().texte ? `<p class="aide">${etatPush().texte}</p>` : ''}
    ${r.push ? '<button class="bouton" data-action="tester-push" style="margin-top:8px">🔔 Envoyer une notification de test</button>' : ''}
  </div>

  <div class="carte-reglage">
    <h3>Rappels dans le Calendrier 📅</h3>
    <p>Autre solution, qui marche même sans connexion : dans une tâche avec une date, « Ajouter un rappel au Calendrier ». Plus c'est urgent, plus l'iPhone relance :</p>
    <ul class="etapes">
      <li>🔴 <b>Critique</b> : la veille au soir, 1 h avant, 15 min avant, à l'heure, puis 15 min après</li>
      <li>🟠 <b>Urgent</b> : 1 h avant, à l'heure, puis 15 min après</li>
      <li>🔵 <b>Normal</b> : une alerte</li>
    </ul>
    <p style="margin-top:10px">Une tâche avec une date mais sans heure reçoit un créneau automatique (9h, 11h, 14h, 17h…), pour que tes tâches du même jour ne sonnent pas toutes en même temps.</p>
    <button class="bouton" data-action="reetaler">↻ Réétaler mes tâches sans heure</button>
    <p class="aide">Refait la répartition des horaires de toutes tes tâches à date sans heure précise.</p>
  </div>

  <div class="carte-reglage">
    <h3>Pour ne JAMAIS rater une alerte</h3>
    <p>À régler une seule fois sur l'iPhone :</p>
    <ol class="etapes">
      <li><b>Réglages → Notifications → Calendrier</b> : mets le style des bannières sur <b>« Persistant »</b> (l'alerte reste affichée tant que tu ne la touches pas) et <b>désactive « Sons »</b> pour des alertes 100 % visuelles.</li>
      <li>Dans le même écran, active <b>« Notifications urgentes »</b> pour qu'elles passent même en mode Concentration.</li>
      <li>Si tu utilises un mode Concentration, ajoute <b>Calendrier</b> aux apps autorisées.</li>
    </ol>
  </div>

  <div class="carte-reglage">
    <h3>Sauvegarde automatique 🔐</h3>
    <p>À chaque modification, tes tâches sont sauvegardées <b>chiffrées</b> : le serveur ne peut pas les lire, seul ton code les ouvre. Si tu supprimes l'app, tu les retrouves avec ce code.</p>
    <div class="code-sauv">${esc(r.codeSauv || '…')}</div>
    <div class="deux">
      <button class="bouton" data-action="copier-code">Copier le code</button>
      <button class="bouton" data-action="sauvegarder-maintenant">Sauvegarder maintenant</button>
    </div>
    <p class="aide">${texteDerniereSauvegarde()}${r.codeNote ? '' : ' <b>Pense à noter ton code.</b>'}</p>
    <details style="margin-top:8px">
      <summary class="aide" style="cursor:pointer">Restaurer depuis un code</summary>
      <input class="entree" id="zone-code" placeholder="ABCD-EFGH-JKMN-PQRS-TVWX" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" style="margin-top:8px">
      <button class="bouton" data-action="restaurer-code" style="margin-top:8px">↩︎ Retrouver mes tâches</button>
    </details>
  </div>

  <div class="carte-reglage">
    <h3>Sauvegarde manuelle</h3>
    <p><b>⚠️ Si tu supprimes l'app de l'écran d'accueil, toutes les données de l'app sont effacées.</b> Garde aussi un export de temps en temps.</p>
    <div class="deux">
      <button class="bouton" data-action="exporter">⬇︎ Exporter</button>
      <button class="bouton" data-action="importer">⬆︎ Importer</button>
    </div>
    <input type="file" id="fichier-import" accept="application/json,.json" hidden>
    <details style="margin-top:12px">
      <summary class="aide" style="cursor:pointer">Restaurer depuis un texte collé</summary>
      <textarea class="entree" id="zone-restaure" rows="4" placeholder="Colle ici le texte de la sauvegarde…" style="margin-top:8px"></textarea>
      <button class="bouton" data-action="restaurer-texte" style="margin-top:8px">↩︎ Ajouter ces tâches</button>
      <p class="aide">Ajoute les tâches du texte collé, sans toucher à celles qui sont déjà là.</p>
    </details>
  </div>

  <div class="carte-reglage">
    <h3>Installer sur l'iPhone</h3>
    <ol class="etapes">
      <li>Ouvre ce lien dans <b>Safari</b>.</li>
      <li>Appuie sur le bouton <b>Partager</b> (carré avec une flèche).</li>
      <li>Choisis <b>« Sur l'écran d'accueil »</b>, puis <b>Ajouter</b>.</li>
    </ol>
  </div>

  <p class="aide" style="text-align:center">Mes tâches · version du ${DATE_VERSION} · ${etat.taches.length} tâche${etat.taches.length > 1 ? 's' : ''} enregistrée${etat.taches.length > 1 ? 's' : ''}</p>`;
}

function rendre() {
  const el = document.getElementById('vue');
  el.innerHTML = { today: vueAujourdhui, all: vueToutes, done: vueFait, settings: vueReglages }[vue]();
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('actif', b.dataset.vue === vue));
  document.body.classList.toggle('sans-fab', vue === 'settings' || vue === 'done');
}

/* ---------- Actions sur les tâches ---------- */

function cocher(id, el) {
  const t = etat.taches.find(x => x.id === id);
  if (!t) return;
  annulerPile = JSON.stringify(etat.taches);

  if (t.done) {
    t.done = false; t.doneAt = null;
    sauver(); rendre();
    toast('Remise à faire');
    return;
  }

  vibrer();
  const appliquer = () => {
    t.done = true; t.doneAt = Date.now();
    let msg = 'Tâche terminée';
    if (t.rec) {
      const suivante = prochaineDate(t);
      if (suivante) {
        etat.taches.push({
          ...t, id: uid(), done: false, doneAt: null, cree: Date.now(), due: suivante, sonne: null, auto: '',
          subs: (t.subs || []).map(s => ({ ...s, id: uid(), done: false })),
        });
        msg = `Terminée · prochaine : ${libelleDate({ due: suivante }).txt.toLowerCase()}`;
      } else if (t.fin) msg = 'Terminée · c\'était le dernier rappel';
    }
    assurerCreneaux();
    sauver(); rendre();
    toast(msg, true);
  };
  if (el) { el.classList.add('fini-anim'); setTimeout(appliquer, 320); } else appliquer();
}

function annuler() {
  if (!annulerPile) return;
  etat.taches = JSON.parse(annulerPile);
  annulerPile = null;
  sauver(); rendre();
  cacherToast();
}

/* ---------- Éditeur (feuille du bas) ---------- */

function nouvelleTache() {
  return {
    id: null, title: '', cat: filtreCat !== 'all' && vue === 'all' ? filtreCat : etat.cats[0].id,
    urg: 3, start: null, due: vue === 'today' ? auj() : null, time: '', rec: '', subs: [], note: '', alarme: 'm0',
  };
}

function ouvrir(id) {
  const t = id ? etat.taches.find(x => x.id === id) : null;
  brouillon = t ? JSON.parse(JSON.stringify(t)) : nouvelleTache();
  brouillon.subs = brouillon.subs || [];
  // Dans l'éditeur, « Date limite » = la fin de la série (pour une série), sinon la date de la tâche
  if (t) { brouillon.due = limiteDe(t); delete brouillon.fin; }
  rendreFeuille();
  document.getElementById('fond-feuille').classList.add('ouvert');
  document.getElementById('feuille').classList.add('ouvert');
  if (!t) setTimeout(() => document.getElementById('champ-titre')?.focus(), 330);
}

function fermer() {
  document.activeElement?.blur();
  document.getElementById('fond-feuille').classList.remove('ouvert');
  document.getElementById('feuille').classList.remove('ouvert');
  brouillon = null;
}

function rendreFeuille() {
  const b = brouillon;
  const existe = !!b.id;
  const serie = estSerie(b);
  const aDate = !!(b.due || serie);
  const optionsAlarme = b.time
    ? [['m0', "À l'heure"], ['m10', '10 min avant'], ['m30', '30 min avant'], ['m60', '1 h avant'], ['j9', 'Le jour même à 9h'], ['v20', 'La veille à 20h']]
    : [['j9', 'Le jour même à 9h'], ['v20', 'La veille à 20h']];
  if (!optionsAlarme.some(o => o[0] === b.alarme)) b.alarme = optionsAlarme[0][0];

  document.getElementById('feuille').innerHTML = `
    <div class="poignee"></div>
    <div class="feuille-haut">
      <button class="lien" data-action="fermer">Annuler</button>
      <h2>${existe ? 'Modifier' : 'Nouvelle tâche'}</h2>
      <button class="lien fort" data-action="enregistrer">OK</button>
    </div>

    <textarea id="champ-titre" class="champ-titre" rows="1" placeholder="Que dois-tu faire ?" enterkeyhint="done">${esc(b.title)}</textarea>

    <div class="bloc">
      <span class="etiquette">Urgence</span>
      <div class="choix urgences">
        ${[1, 2, 3, 4].map(n => `<button data-action="urg" data-v="${n}" class="${b.urg === n ? 'actif' : ''}" style="--c:${URG[n].c}"><span class="rond"></span>${URG[n].court.replace('\n', '<br>')}</button>`).join('')}
      </div>
    </div>

    <div class="bloc">
      <span class="etiquette">Catégorie</span>
      <div class="choix">
        ${etat.cats.map(c => `<button data-action="cat" data-v="${c.id}" class="${b.cat === c.id ? 'actif' : ''}" style="--c:${c.c}">${esc(c.emoji)} ${esc(c.nom)}</button>`).join('')}
      </div>
    </div>

    <div class="bloc">
      <span class="etiquette">Début <small style="text-transform:none;letter-spacing:0;opacity:.7">(facultatif · quand les rappels commencent)</small></span>
      <div class="ligne-champs">
        <input type="date" class="entree" id="champ-debut" value="${b.start || ''}">
        ${b.start ? '<button class="bouton" data-action="debut-aucun" style="max-width:130px">Sans début</button>' : ''}
      </div>
      ${serie ? `<p class="aide">🔁 Rappels « ${REPET[b.rec].toLowerCase()} » à partir du ${libelleLimite(b.start)}${b.due ? `, jusqu'au ${libelleLimite(b.due)} (date limite)` : ', sans fin (ajoute une date limite pour les arrêter)'}.</p>`
        : b.start ? '<p class="aide">Choisis une répétition (en dessous) pour que les rappels se répètent à partir du début jusqu\'à la date limite.</p>' : ''}
    </div>

    <div class="bloc">
      <span class="etiquette">Date limite <small style="text-transform:none;letter-spacing:0;opacity:.7">(${serie ? 'les rappels s\'arrêtent ce jour-là' : 'quand ça doit être terminé'})</small></span>
      <div class="ligne-champs">
        <input type="date" class="entree" id="champ-date" value="${b.due || ''}">
        <input type="time" class="entree" id="champ-heure" value="${b.time || ''}" style="max-width:130px" ${aDate ? '' : 'disabled'}>
      </div>
      <div class="raccourcis">
        <button data-action="date-rapide" data-v="0">Aujourd'hui</button>
        <button data-action="date-rapide" data-v="1">Demain</button>
        <button data-action="date-rapide" data-v="we">Ce week-end</button>
        <button data-action="date-rapide" data-v="lun">Lundi prochain</button>
        ${b.due ? '<button data-action="date-rapide" data-v="aucune">Sans date</button>' : ''}
      </div>
      ${indiceCreneau(b)}
    </div>

    <div class="bloc">
      <span class="etiquette">Répétition</span>
      <select class="entree" id="champ-repet">
        ${Object.entries(REPET).map(([k, v]) => `<option value="${k}" ${b.rec === k ? 'selected' : ''}>${v}</option>`).join('')}
      </select>
    </div>

    <div class="bloc">
      <span class="etiquette">Sous-tâches</span>
      <div class="sous-liste">
        ${b.subs.map(s => `
          <div class="sous ${s.done ? 'fait' : ''}" data-sous="${s.id}">
            <button class="coche ${s.done ? 'on' : ''}" data-action="sous-cocher">${SVG_COCHE}</button>
            <input value="${esc(s.t)}" data-champ-sous>
            <button class="suppr" data-action="sous-suppr" aria-label="Supprimer">×</button>
          </div>`).join('')}
        <div class="sous">
          <span class="coche" style="--u:var(--texte-3);border-style:dashed"></span>
          <input id="nouvelle-sous" placeholder="Ajouter une étape…" enterkeyhint="enter">
        </div>
      </div>
    </div>

    <div class="bloc">
      <span class="etiquette">Note</span>
      <textarea class="entree" id="champ-note" placeholder="Détails, liens, idées…">${esc(b.note)}</textarea>
    </div>

    <div class="bloc">
      <span class="etiquette">Rappel iPhone 🔔</span>
      <div class="ligne-champs">
        <select class="entree" id="champ-alarme" ${aDate ? '' : 'disabled'}>
          ${optionsAlarme.map(([k, v]) => `<option value="${k}" ${b.alarme === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
      <button class="bouton" data-action="calendrier" style="margin-top:8px" ${aDate ? '' : 'disabled'}>📅 Ajouter un rappel au Calendrier</button>
      <p class="aide">${aDate ?"Ouvre le Calendrier de l'iPhone avec l'alerte déjà réglée : touche « Ajouter »." : 'Choisis une date pour pouvoir créer un rappel.'}</p>
    </div>

    <button class="bouton principal" data-action="enregistrer">${existe ? 'Enregistrer' : 'Ajouter la tâche'}</button>
    ${existe ? '<button class="bouton danger" data-action="supprimer">Supprimer la tâche</button>' : ''}
  `;
  ajusterTitre();
}

function indiceCreneau(b) {
  if (!b.due || b.time || b.urg > 3 || estSerie(b)) return '';
  const orig = b.id && etat.taches.find(x => x.id === b.id);
  const hm = orig && orig.due === b.due && orig.auto ? orig.auto : creneauLibre(b.due, b.urg, b.id);
  return `<p class="aide">Sans heure choisie : l'app te rappellera vers <b>${fmtHeure(hm)}</b> (étalé dans la journée).</p>`;
}

function ajusterTitre() {
  const ta = document.getElementById('champ-titre');
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}

// Recopie les champs texte dans le brouillon avant un nouveau rendu
function lireChamps() {
  if (!brouillon) return;
  const v = id => document.getElementById(id)?.value;
  brouillon.title = (v('champ-titre') ?? brouillon.title);
  brouillon.note = v('champ-note') ?? brouillon.note;
  brouillon.rec = v('champ-repet') ?? brouillon.rec;
  brouillon.alarme = v('champ-alarme') ?? brouillon.alarme;
  document.querySelectorAll('[data-sous]').forEach(el => {
    const s = brouillon.subs.find(x => x.id === el.dataset.sous);
    if (s) s.t = el.querySelector('input').value;
  });
  const nv = v('nouvelle-sous');
  if (nv && nv.trim()) { brouillon.subs.push({ id: uid(), t: nv.trim(), done: false }); }
}

function enregistrer() {
  lireChamps();
  const b = brouillon;
  b.title = b.title.trim();
  if (!b.title) { document.getElementById('champ-titre').focus(); toast('Donne un titre à la tâche'); return; }
  b.subs = b.subs.filter(s => s.t.trim());
  if (b.start && b.due && b.start > b.due) { toast('Le début doit être avant la date limite'); return; }
  if (!b.start) b.start = null;
  const ancienne = b.id ? etat.taches.find(x => x.id === b.id) : null;
  if (estSerie(b)) {
    // Série : due = prochain rappel, fin = date limite. On garde le prochain rappel si rien n'a changé.
    const limite = b.due || null;
    const inchangee = ancienne && estSerie(ancienne) && ancienne.start === b.start && ancienne.rec === b.rec && (limiteDe(ancienne) || null) === limite;
    b.due = inchangee ? ancienne.due : premierRappel(b.start, b.rec, limite);
    b.fin = limite;
  } else b.fin = undefined;
  if (!b.due) b.time = '';
  if (!b.due || b.time) b.auto = '';
  let tache;
  if (b.id) {
    const i = etat.taches.findIndex(x => x.id === b.id);
    // Nouvelle date ou heure : l'alarme pourra sonner à nouveau
    if (ancienne.due !== b.due || (ancienne.time || '') !== (b.time || '')) b.sonne = null;
    if (ancienne.due !== b.due || (ancienne.urg > 3) !== (b.urg > 3)) b.auto = '';
    else if (!b.time && ancienne.auto) b.auto = ancienne.auto;
    tache = etat.taches[i] = { ...ancienne, ...b };
  } else {
    tache = { ...b, id: uid(), done: false, doneAt: null, cree: Date.now(), sonne: null };
    etat.taches.push(tache);
  }
  assurerCreneaux();
  sauver(); fermer(); rendre();
  // Tâche importante avec une date : on propose tout de suite le rappel iPhone
  if (tache.due && tache.urg <= 2) {
    toast(b.id ? 'Tâche modifiée' : 'Tâche ajoutée', { label: '🔔 Rappel iPhone', fn: () => ouvrirIcs(tache) });
  } else {
    toast(b.id ? 'Tâche modifiée' : 'Tâche ajoutée');
  }
}

function dateRapide(v) {
  const a = auj();
  const jour = versDate(a).getDay();
  if (v === 'aucune') { brouillon.due = null; if (!estSerie(brouillon)) brouillon.time = ''; }
  else if (v === 'we') brouillon.due = jour === 6 || jour === 0 ? a : ajJours(a, 6 - jour);
  else if (v === 'lun') brouillon.due = ajJours(a, ((8 - jour) % 7) || 7);
  else brouillon.due = ajJours(a, Number(v));
}

/* ---------- Rappel Calendrier (.ics) ---------- */

function creerIcs(t) {
  // Sans heure, on utilise le créneau automatique (tâches urgentes et normales seulement)
  t = { ...t, time: t.time || (t.urg <= 3 ? (t.auto || creneauLibre(estSerie(t) ? t.start : t.due, t.urg, t.id)) : '') };
  const echap = s => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const plier = l => { const cp = Array.from(l); const out = []; for (let i = 0; i < cp.length; i += 40) out.push((i ? ' ' : '') + cp.slice(i, i + 40).join('')); return out.join('\r\n'); };
  // Série : le Calendrier commence au début et répète jusqu'à la date limite
  const serie = estSerie(t);
  const jour = serie ? t.start : t.due;
  const limite = serie ? limiteDe(t) : null;
  const d = jour.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const c = cat(t.cat);
  const lignes = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MesTaches//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${t.id || uid()}@mes-taches`, `DTSTAMP:${stamp}`];
  let minutes = 0;
  if (t.time) {
    const [h, m] = t.time.split(':').map(Number);
    minutes = h * 60 + m;
    lignes.push(`DTSTART:${d}T${pad(h)}${pad(m)}00`, 'DURATION:PT30M');
  } else {
    lignes.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${ajJours(jour, 1).replace(/-/g, '')}`);
  }
  const prefixe = { 1: '🚨 CRITIQUE · ', 2: '🔥 URGENT · ', 3: '🔵 ', 4: '' }[t.urg] ?? '';
  lignes.push(`SUMMARY:${echap(prefixe + t.title)}`);
  const desc = [`${c.emoji} ${c.nom} · ${URG[t.urg].nom}`];
  if (t.subs?.length) desc.push(t.subs.map(s => `${s.done ? '☑' : '☐'} ${s.t}`).join('\n'));
  if (t.note) desc.push(t.note);
  lignes.push(`DESCRIPTION:${echap(desc.join('\n\n'))}`);
  const rr = { day: 'FREQ=DAILY', weekday: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', week: 'FREQ=WEEKLY', '2week': 'FREQ=WEEKLY;INTERVAL=2', month: 'FREQ=MONTHLY', year: 'FREQ=YEARLY' }[t.rec];
  if (rr) {
    const jusqua = limite ? `;UNTIL=${limite.replace(/-/g, '')}${t.time ? 'T235959' : ''}` : '';
    lignes.push(`RRULE:${rr}${jusqua}`);
  }
  // Alertes en cascade : plus c'est urgent, plus l'iPhone insiste
  for (const decal of alertesCascade(t, minutes)) {
    const declencheur = decal < 0 ? `-PT${-decal}M` : `PT${decal}M`;
    lignes.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${echap(prefixe + t.title)}`, `TRIGGER:${declencheur}`, 'END:VALARM');
  }
  lignes.push('END:VEVENT', 'END:VCALENDAR');
  return lignes.map(plier).join('\r\n') + '\r\n';
}

function ajouterCalendrier() {
  lireChamps();
  const t = brouillon;
  if (!t.due && !estSerie(t)) return;
  if (!t.title.trim()) { toast("Donne d'abord un titre"); return; }
  ouvrirIcs(t);
}

// Décalages (en minutes par rapport au début) des alertes du Calendrier.
// Le choix fait dans la tâche + des relances automatiques selon l'urgence.
function alertesCascade(t, minutes) {
  const choix = { m0: 0, m10: -10, m30: -30, m60: -60, j9: 540 - minutes, v20: -(minutes + 240) }[t.alarme] ?? 0;
  let relances;
  if (t.time) {
    relances = { 1: [-(minutes + 240), -60, -15, 0, 15], 2: [-60, 0, 15], 3: [0], 4: [] }[t.urg] || [];
  } else {
    // journée entière : 9h, 13h, 18h le jour J (+ la veille au soir si critique)
    relances = { 1: [-240, 540, 780, 1080], 2: [540, 1080], 3: [540], 4: [] }[t.urg] || [];
  }
  return [...new Set([choix, ...relances])].sort((a, b) => a - b);
}

function ouvrirIcs(t) {
  const fichier = new File([creerIcs(t)], 'rappel.ics', { type: 'text/calendar' });
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    // Sur iPhone, ouvrir le fichier .ics affiche la fiche « Ajouter au calendrier ».
    // window.open d'abord : dans l'app installée, ça ouvre une fenêtre par-dessus sans quitter l'app.
    const url = URL.createObjectURL(fichier);
    if (!window.open(url, '_blank')) window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(fichier);
    a.download = 'rappel.ics';
    document.body.appendChild(a); a.click(); a.remove();
  }
}

/* ---------- Réglages ---------- */

function exporter() {
  const json = JSON.stringify(etat, null, 2);
  const nom = `mes-taches-sauvegarde-${auj()}.json`;
  const fichier = new File([json], nom, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
    navigator.share({ files: [fichier], title: 'Sauvegarde Mes tâches' }).catch(() => {});
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(fichier); a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
  }
}

function importer(fichier) {
  const lecteur = new FileReader();
  lecteur.onload = () => {
    try {
      const s = JSON.parse(lecteur.result);
      if (!Array.isArray(s.taches)) throw new Error();
      if (!confirm(`Remplacer tes tâches actuelles par cette sauvegarde (${s.taches.length} tâches) ?`)) return;
      localStorage.setItem(CLE, JSON.stringify(s));
      etat = charger(); sauver(); rendre();
      toast('Sauvegarde restaurée');
    } catch (e) { toast('Fichier de sauvegarde invalide'); }
  };
  lecteur.readAsText(fichier);
}

// Ajoute les tâches d'un texte collé (sauvegarde JSON ou liste de tâches) sans toucher à celles déjà présentes
function restaurerTexte(texte) {
  try {
    const s = JSON.parse(String(texte).trim());
    const liste = Array.isArray(s) ? s : s.taches;
    if (!Array.isArray(liste) || !liste.length) throw new Error();
    const connues = new Set(etat.taches.map(t => t.id));
    let n = 0;
    for (const t of liste) {
      if (!t || typeof t.title !== 'string' || !t.id || connues.has(t.id)) continue;
      etat.taches.push({ subs: [], note: '', rec: '', time: '', alarme: 'm0', urg: 3, done: false, doneAt: null, sonne: null, auto: '', cree: Date.now(), ...t });
      n++;
    }
    assurerCreneaux();
    sauver(); rendre();
    toast(n ? `${n} tâche${n > 1 ? 's' : ''} restaurée${n > 1 ? 's' : ''}` : 'Rien de nouveau : ces tâches sont déjà là');
  } catch (e) { toast('Texte non reconnu : colle la sauvegarde en entier'); }
}

async function basculerBadge(coche, el) {
  if (coche && 'Notification' in window && Notification.permission !== 'granted') {
    const p = await Notification.requestPermission().catch(() => 'denied');
    if (p !== 'granted') { el.checked = false; toast("Autorisation refusée par l'iPhone"); return; }
  }
  etat.reglages.badge = coche;
  sauver();
  if (!coche && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  toast(coche ? 'Pastille activée' : 'Pastille désactivée');
}

function majBadge() {
  if (!etat.reglages.badge || !navigator.setAppBadge) return;
  const n = enRetard().length + pourAuj().length;
  (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}

/* ---------- Petits outils ---------- */

let minuteurToast;
let actionToast = null;
// action : true = bouton « Annuler », ou { label, fn } pour un bouton personnalisé
function toast(msg, action) {
  const el = document.getElementById('toast');
  actionToast = action === true ? { label: 'Annuler', fn: annuler } : action || null;
  el.innerHTML = `<span>${esc(msg)}</span>${actionToast ? `<button data-action="toast">${esc(actionToast.label)}</button>` : ''}`;
  el.classList.add('ouvert');
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(cacherToast, actionToast ? 5000 : 2200);
}
function cacherToast() { document.getElementById('toast').classList.remove('ouvert'); }
function vibrer() { if (navigator.vibrate) navigator.vibrate(12); }

/* ---------- Alarme plein écran (« le Signal ») ---------- */
// Quand l'app est ouverte (ou qu'on y revient) et qu'une tâche arrive à échéance,
// un écran d'alerte prend tout l'écran avec du son jusqu'à ce qu'on réagisse.

let alarmeOuverte = null;
let audioCtx = null;
let boucleSon = null;

function debloquerSon() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
}
// iOS n'autorise le son qu'après un premier toucher : on le débloque au premier contact
document.addEventListener('pointerdown', debloquerSon, { capture: true });

function heureEcheance(t) {
  const d = versDate(t.due);
  if (t.time) { const [h, m] = t.time.split(':').map(Number); d.setHours(h, m, 0, 0); }
  else if (t.auto) { const [h, m] = t.auto.split(':').map(Number); d.setHours(h, m, 0, 0); }
  else d.setHours(9, 0, 0, 0);
  return d.getTime();
}

function aSonner() {
  const maintenant = Date.now();
  return enCours()
    .filter(t => t.due && t.urg <= 3 && heureEcheance(t) <= maintenant &&
      (t.sonne == null || (typeof t.sonne === 'number' && t.sonne <= maintenant)))
    .sort((a, b) => a.urg - b.urg || heureEcheance(a) - heureEcheance(b));
}

function verifierAlarmes() {
  if (alarmeOuverte || brouillon) return;
  const liste = aSonner();
  if (liste.length) afficherAlarme(liste[0], liste.length - 1);
}

function afficherAlarme(t, autres) {
  alarmeOuverte = t.id;
  const u = URG[t.urg];
  const c = cat(t.cat);
  const d = libelleDate(t);
  const el = document.getElementById('signal');
  el.style.setProperty('--u', u.c);
  el.dataset.niveau = t.urg;
  el.innerHTML = `
    <div class="signal-faisceau f1"></div><div class="signal-faisceau f2"></div>
    <div class="signal-contenu">
      <div class="signal-disque"><img src="icones/icone-192.png" alt=""></div>
      <div class="signal-niveau">${u.emoji} ${u.nom.toUpperCase()}</div>
      <h2 class="signal-titre">${esc(t.title)}</h2>
      <div class="signal-meta">${esc(c.emoji)} ${esc(c.nom)}${d ? ' · ' + d.txt : ''}</div>
      ${autres > 0 ? `<div class="signal-autres">+ ${autres} autre${autres > 1 ? 's' : ''} en attente</div>` : ''}
      <div class="signal-actions">
        <button class="bouton principal" data-alarme="fait">✓ C'est fait</button>
        <div class="deux">
          <button class="bouton" data-alarme="10">⏰ Dans 10 min</button>
          <button class="bouton" data-alarme="60">⏰ Dans 1 h</button>
        </div>
        <button class="lien" data-alarme="vu">J'ai vu, arrête l'alarme</button>
        ${autres > 0 ? '<button class="lien" data-alarme="tout-vu">Tout marquer comme vu</button>' : ''}
      </div>
      ${etat.reglages.son ? `<div class="signal-son">🔊 Touche l'écran si tu n'entends rien</div>` : ''}
    </div>`;
  el.classList.add('ouvert');
  document.body.classList.add('alarme-active');
  jouerSon(t.urg);
  if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 800]);
  notifierSysteme(t);
}

function fermerAlarme() {
  arreterSon();
  alarmeOuverte = null;
  document.getElementById('signal').classList.remove('ouvert');
  document.body.classList.remove('alarme-active');
}

function bip(freq, debut, duree, vol) {
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'square';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, debut);
  g.gain.exponentialRampToValueAtTime(vol, debut + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, debut + duree);
  o.connect(g).connect(audioCtx.destination);
  o.start(debut);
  o.stop(debut + duree + 0.05);
}

function motifSon(niveau) {
  if (!etat.reglages.son || !audioCtx || audioCtx.state !== 'running') return;
  const t0 = audioCtx.currentTime + 0.05;
  if (niveau === 1) {          // sirène
    for (let i = 0; i < 4; i++) { bip(988, t0 + i * 0.32, 0.14, 0.35); bip(740, t0 + i * 0.32 + 0.16, 0.14, 0.35); }
  } else if (niveau === 2) {   // trois bips
    [0, 0.22, 0.44].forEach(x => bip(880, t0 + x, 0.16, 0.3));
  } else {                     // carillon
    bip(660, t0, 0.2, 0.25); bip(990, t0 + 0.24, 0.3, 0.25);
  }
}

function jouerSon(niveau) {
  arreterSon();
  // Sur iPhone récent : le son passe même si le bouton silencieux est activé
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* pas grave */ }
  motifSon(niveau);
  let n = 0;
  boucleSon = setInterval(() => { if (++n > 20) return arreterSon(); motifSon(niveau); }, niveau === 1 ? 1700 : 2600);
}

function arreterSon() {
  clearInterval(boucleSon);
  boucleSon = null;
  try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch (e) { /* pas grave */ }
}

function notifierSysteme(t) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) return;
  navigator.serviceWorker.ready.then(reg => reg.showNotification(`${URG[t.urg].emoji} ${URG[t.urg].nom} · ${t.title}`, {
    body: libelleDate(t)?.txt || '', icon: 'icones/icone-192.png', badge: 'icones/icone-192.png', tag: t.id, renotify: true, requireInteraction: true,
  })).catch(() => {});
}

function testerAlarme() {
  debloquerSon();
  afficherAlarme({ id: 'test', title: 'Ceci est un test du signal', urg: 1, cat: etat.cats[0].id, due: auj(), time: '' }, 0);
}

document.getElementById('signal').addEventListener('click', e => {
  debloquerSon();
  const b = e.target.closest('[data-alarme]');
  if (!b) return;
  const a = b.dataset.alarme;
  const t = etat.taches.find(x => x.id === alarmeOuverte);
  const enAttente = aSonner();
  fermerAlarme();
  if (a === 'tout-vu') { enAttente.forEach(x => { x.sonne = 'vu'; }); sauver(); }
  else if (t) {
    if (a === 'fait') cocher(t.id, null);
    else if (a === 'vu') { t.sonne = 'vu'; sauver(); }
    else { t.sonne = Date.now() + Number(a) * 60000; sauver(); toast(`Je te relance dans ${a === '60' ? '1 heure' : '10 minutes'}`); }
  }
  setTimeout(verifierAlarmes, 800);
});

/* ---------- Événements ---------- */

document.getElementById('tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-vue]');
  if (!b) return;
  vue = b.dataset.vue;
  rendre();
  window.scrollTo({ top: 0 });
});

document.getElementById('fab').addEventListener('click', () => ouvrir(null));
document.getElementById('fond-feuille').addEventListener('click', fermer);
document.getElementById('toast').addEventListener('click', e => {
  if (!e.target.closest('[data-action="toast"]') || !actionToast) return;
  const fn = actionToast.fn;
  cacherToast();
  fn();
});

// Vue principale
document.getElementById('vue').addEventListener('click', e => {
  const a = e.target.closest('[data-action]');
  if (!a) return;
  const tache = a.closest('.tache');
  switch (a.dataset.action) {
    case 'cocher': cocher(tache.dataset.id, tache); break;
    case 'ouvrir': ouvrir(tache.dataset.id); break;
    case 'filtre': filtreCat = a.dataset.cat; rendre(); break;
    case 'maj-ok': etat.reglages.versionVue = VERSION; sauver(); rendre(); break;
    case 'vider':
      if (confirm('Effacer définitivement toutes les tâches terminées ?')) {
        etat.taches = etat.taches.filter(t => !t.done); sauver(); rendre(); toast('Historique effacé');
      }
      break;
    case 'ajout-cat': {
      const c = { id: uid(), nom: 'Nouvelle', emoji: '⭐', c: PALETTE[etat.cats.length % PALETTE.length] };
      etat.cats.push(c); sauver(); rendre();
      setTimeout(() => { const i = document.querySelector(`.cat-ligne[data-cat="${c.id}"] .nom-in`); i?.focus(); i?.select(); }, 50);
      break;
    }
    case 'suppr-cat': {
      const id = a.closest('[data-cat]').dataset.cat;
      const n = etat.taches.filter(t => t.cat === id).length;
      const autre = etat.cats.find(c => c.id !== id);
      if (!confirm(n ? `Supprimer cette catégorie ? Ses ${n} tâche(s) iront dans « ${autre.nom} ».` : 'Supprimer cette catégorie ?')) return;
      etat.taches.forEach(t => { if (t.cat === id) t.cat = autre.id; });
      etat.cats = etat.cats.filter(c => c.id !== id);
      if (filtreCat === id) filtreCat = 'all';
      sauver(); rendre();
      break;
    }
    case 'couleur-cat': {
      const c = etat.cats.find(x => x.id === a.closest('[data-cat]').dataset.cat);
      c.c = a.dataset.couleur; sauver(); rendre();
      break;
    }
    case 'tester-alarme': testerAlarme(); break;
    case 'tester-push': testerPush(); break;
    case 'reetaler': { const n = reetaler(); sauver(); rendre(); toast(n ? `${n} tâche${n > 1 ? 's' : ''} étalée${n > 1 ? 's' : ''} dans la journée` : 'Déjà bien étalées, rien à changer'); break; }
    case 'exporter': exporter(); break;
    case 'importer': document.getElementById('fichier-import').click(); break;
    case 'restaurer-texte': restaurerTexte(document.getElementById('zone-restaure').value); break;
    case 'copier-code': copierCode(); break;
    case 'code-note': etat.reglages.codeNote = true; sauver(); rendre(); toast('Parfait, garde-le précieusement'); break;
    case 'sauvegarder-maintenant': sauvegarderMaintenant(); break;
    case 'restaurer-code': restaurerDepuisCode(document.getElementById('zone-code').value); break;
    case 'vers-restauration':
      vue = 'settings'; rendre();
      document.querySelector('#vue details')?.setAttribute('open', '');
      document.getElementById('zone-code')?.scrollIntoView({ block: 'center' });
      break;
  }
});

document.getElementById('vue').addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'fichier-import' && t.files[0]) { importer(t.files[0]); t.value = ''; }
  if (t.dataset.action === 'badge') basculerBadge(t.checked, t);
  if (t.dataset.action === 'push') basculerPush(t.checked, t);
  if (t.dataset.action === 'son') { etat.reglages.son = t.checked; sauver(); toast(t.checked ? 'Son de l\'alarme activé' : 'Alarme silencieuse'); }
});

document.getElementById('vue').addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.reglage) { etat.reglages[t.dataset.reglage] = t.value.trim(); sauver(); }
  if (t.dataset.champCat) {
    const c = etat.cats.find(x => x.id === t.closest('[data-cat]').dataset.cat);
    c[t.dataset.champCat] = t.value.trim() || (t.dataset.champCat === 'emoji' ? '•' : 'Sans nom');
    sauver();
  }
});

// Feuille d'édition
const feuille = document.getElementById('feuille');
feuille.addEventListener('click', e => {
  const a = e.target.closest('[data-action]');
  if (!a || !brouillon) return;
  const act = a.dataset.action;
  if (act === 'fermer') return fermer();
  if (act === 'enregistrer') return enregistrer();
  if (act === 'calendrier') return ajouterCalendrier();
  if (act === 'supprimer') {
    if (!confirm('Supprimer cette tâche ?')) return;
    annulerPile = JSON.stringify(etat.taches);
    etat.taches = etat.taches.filter(t => t.id !== brouillon.id);
    sauver(); fermer(); rendre(); toast('Tâche supprimée', true);
    return;
  }
  lireChamps();
  const nv = document.getElementById('nouvelle-sous'); if (nv) nv.value = '';
  if (act === 'urg') brouillon.urg = Number(a.dataset.v);
  if (act === 'cat') brouillon.cat = a.dataset.v;
  if (act === 'date-rapide') dateRapide(a.dataset.v);
  if (act === 'debut-aucun') brouillon.start = null;
  if (act === 'sous-cocher') { const s = brouillon.subs.find(x => x.id === a.closest('[data-sous]').dataset.sous); s.done = !s.done; }
  if (act === 'sous-suppr') brouillon.subs = brouillon.subs.filter(x => x.id !== a.closest('[data-sous]').dataset.sous);
  const defil = feuille.scrollTop;
  rendreFeuille();
  feuille.scrollTop = defil;
});

feuille.addEventListener('input', e => { if (e.target.id === 'champ-titre') ajusterTitre(); });

feuille.addEventListener('change', e => {
  if (!brouillon) return;
  const t = e.target;
  if (['champ-date', 'champ-heure', 'champ-debut', 'champ-repet'].includes(t.id)) {
    lireChamps();
    const nv = document.getElementById('nouvelle-sous'); if (nv) nv.value = '';
    if (t.id === 'champ-date') brouillon.due = t.value || null;
    else if (t.id === 'champ-debut') brouillon.start = t.value || null;
    else if (t.id === 'champ-heure') brouillon.time = t.value;
    if (!brouillon.due && !estSerie(brouillon)) brouillon.time = '';
    const defil = feuille.scrollTop;
    rendreFeuille();
    feuille.scrollTop = defil;
  }
});

feuille.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'champ-titre') { e.preventDefault(); e.target.blur(); }
  if (e.target.id === 'nouvelle-sous') {
    e.preventDefault();
    lireChamps();
    const defil = feuille.scrollTop;
    rendreFeuille();
    feuille.scrollTop = defil;
    document.getElementById('nouvelle-sous')?.focus();
  }
});

/* ---------- Démarrage ---------- */

if (assurerCreneaux()) sauver();
if (!etat.reglages.etalerV1) { etat.reglages.etalerV1 = true; reetaler(); sauver(); }
rendre();
majBadge();

const nRetard = enRetard().length;
if (nRetard) setTimeout(() => toast(`⚠️ ${nRetard} tâche${nRetard > 1 ? 's' : ''} en retard`), 600);

// Alarmes : au lancement, toutes les 20 secondes, et quand on revient sur l'app
setTimeout(verifierAlarmes, 900);
setInterval(verifierAlarmes, 20000);

// Revenir sur l'app (le lendemain par ex.) remet les dates à jour
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!brouillon) { rendre(); majBadge(); }
  setTimeout(verifierAlarmes, 500);
});

if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
