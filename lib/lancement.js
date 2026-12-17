// lib/lancement.js
//
// LA source unique de l'offre de lancement. Deux dates, et rien d'autre :
//
//   1) LAUNCH_DATE  = 1er octobre 2026, l'ouverture publique de l'app.
//      Elle ne pilote QUE du discours (kit commerçant, emails de bienvenue,
//      compteur de la landing) : avant, on recrute des préinscrits ; après, on
//      envoie commander.
//
//   2) FIN_ESSAI_LANCEMENT = 1er mars 2027 0 h (dernier jour offert : le
//      28 février), la fin de la gratuité de lancement. Elle pilote la
//      FACTURATION. (C'était le 9 janvier jusqu'au 17/12.)
//
// ✅ LA RÈGLE DU 17/12 (brief v4 d'Alex, et son tableau du même jour) :
//
//   • GRATUIT JUSQU'AU 28 FÉVRIER 2027 INCLUS pour tout inscrit jusqu'au
//     31 janvier 2027, quelle que soit la formule choisie (la dégustation de
//     Vendre reste ouverte aux Exister de ce régime). Première facture le
//     1er mars 0 h, une date TECHNIQUE qui ne s'écrit nulle part.
//   • À PARTIR DU 1er FÉVRIER : 30 jours d'essai de Vendre, seulement pour qui
//     choisit Vendre à l'inscription, comptés depuis la VALIDATION de son
//     dossier (une validation lente ne mange pas l'essai). Un Exister qui monte
//     plus tard paie dès le premier mois.
//   • 🔴 ON NE RACCOURCIT JAMAIS UN ESSAI PROMIS. Les CGU du 14/10 promettent
//     « cent jours à compter de la création du compte, quelle que soit la
//     formule ». Tant qu'elles sont en vigueur (`BASCULE_CGU_30_JOURS_ISO` à
//     null), chaque compte garde AU MOINS ses 100 jours : un inscrit du
//     10 décembre reste gratuit jusqu'au 19 mars, pas jusqu'au 28 février.
//     Alex, 17/12 : les 30 jours ne s'appliquent qu'avec les CGU de janvier.
//
// Autrement dit : toujours une CONSTANTE et des PLANCHERS, la fin d'essai est
// le plus tard d'entre eux. Surtout pas un compteur par commerçant.
//
// | Inscription  | Validation | Fin d'essai (CGU d'octobre) | Avec les CGU de janvier |
// |--------------|------------|-----------------------------|-------------------------|
// | 1er nov 2026 |            | 1er mars 2027               | 1er mars 2027 (acquis)  |
// | 10 déc 2026  |            | 20 mars 2027 (100 jours)    | 20 mars 2027 (acquis)   |
// | 20 jan 2027  | 25 jan     | 30 avril 2027 (100 jours)   | 1er mars 2027           |
// | 10 fév 2027  | 12 fév     | 21 mai 2027 (100 jours)     | 14 mars 2027 (30 jours) |
//
// Fichier PUR (aucune dépendance serveur) : importable côté client comme côté
// API. `lib/stripe-billing.js` en dérive le `trial_end` envoyé à Stripe, pour
// que le texte affiché et l'argent prélevé ne puissent pas diverger.

import { jourBruxelles } from './timezone'
import { getRevealDateISO } from './landing-mode'

// ✅ L'OUVERTURE PUBLIQUE : le 14/10/2026 (Alex, ce soir-là : « tout ce
// soir », les apps sont publiées sur les stores et les premiers commerces
// encodés dans la nuit). Une date DÉJÀ PASSÉE au moment du déploiement : tous
// les textes sont « après l'ouverture » dès la mise en ligne, sans attendre
// minuit. `NEXT_PUBLIC_LAUNCH_DATE` n'existe pas dans Vercel (vérifié par Alex
// le 14/10) : c'est cette valeur-ci qui fait foi.
export const LAUNCH_DATE_ISO = process.env.NEXT_PUBLIC_LAUNCH_DATE
  || '2026-10-14T00:00:00+02:00'

// Fin de la gratuité de lancement, exprimée comme l'INSTANT DE FACTURATION :
// le 1er mars 2027 à 0 h (Bruxelles). Le dernier jour offert, le seul qu'un
// commerçant lit, est le 28 février (`libelleDernierJourGratuit`).
//
// ✅ 17/12 (brief v4 d'Alex) : du 9 janvier au 1er mars, « présentée comme un
// cadeau, jamais comme un retard de l'app ».
// 🔴 LA VARIABLE D'ENVIRONNEMENT PRIME SUR CETTE VALEUR. Si
// `NEXT_PUBLIC_FIN_ESSAI_LANCEMENT` existe dans Vercel avec l'ancienne date,
// tout le code continue de dire le 8 janvier : elle doit être retirée (ou
// passée à la même valeur) en même temps que ce déploiement.
export const FIN_ESSAI_LANCEMENT_ISO = process.env.NEXT_PUBLIC_FIN_ESSAI_LANCEMENT
  || '2027-03-01T00:00:00+01:00'

// La fin du RÉGIME DE LANCEMENT, côté inscription : un compte créé AVANT cet
// instant (donc jusqu'au 31 janvier inclus) est gratuit jusqu'au 28 février,
// quelle que soit sa formule. Après, seul Vendre choisi à l'inscription a un
// essai, de `ESSAI_JOURS_MINIMUM` jours.
export const FIN_INSCRIPTIONS_LANCEMENT_ISO = '2027-02-01T00:00:00+01:00'

// L'essai de Vendre, à partir du 1er février : 30 jours, comptés depuis la
// VALIDATION du dossier (décision d'Alex, 17/12, question 8).
export const ESSAI_JOURS_MINIMUM = 30

// ─── LES 100 JOURS DES CGU DU 14/10, QUI RESTENT DUS ────────────────────────
//
// 🔴 Les CGU en vigueur (`CGU_COMMERCANT_VERSION` 2026-10-14) promettent
// « cent (100) jours à compter de la création du compte, quelle que soit la
// formule choisie ». Un compte créé sous ces CGU garde ce plancher : le
// supprimer raccourcirait un essai promis par contrat (un inscrit du
// 10 décembre perdrait trois semaines).
//
// ✅ ALEX, 17/12, au tableau : les 30 jours s'appliquent avec la NOUVELLE
// version des CGU, envoyée avec l'annonce en janvier. Ce jour-là, et pas
// avant, poser ici l'instant de la nouvelle version : les comptes créés à
// partir de cet instant n'ont plus le plancher des 100 jours. Tant que la
// valeur est null, TOUS les comptes le gardent.
export const ESSAI_JOURS_CGU_OCTOBRE = 100
export const BASCULE_CGU_30_JOURS_ISO = null

const JOUR_MS = 24 * 60 * 60 * 1000

// Le plancher des 100 jours d'un compte, ou null s'il a été créé sous les
// nouvelles CGU.
// ⚠️ `bascule` se passe en paramètre pour que le banc EXÉCUTE aussi la règle
// des 30 jours, qui ne joue en vrai qu'après la nouvelle version des CGU.
function plancherCguOctobre(inscription, bascule = BASCULE_CGU_30_JOURS_ISO) {
  const t = inscription.getTime()
  if (bascule && t >= new Date(bascule).getTime()) return null
  return t + ESSAI_JOURS_CGU_OCTOBRE * JOUR_MS
}

// ─── L'OUVERTURE À CONFIRMER (Alex, 30/09 au soir) ──────────────────────────
//
// 🔴 « AUCUN COMMERÇANT N'EST ONLINE » : la date du 1er octobre aurait basculé
// TOUTE SEULE, le 01/10 à 10 h, tout le discours (landing, kit, affichette,
// emails) de « préinscris-toi » à « c'est ouvert, commande ». L'ouverture suit
// désormais les stores, et elle se fera À LA MAIN.
//
// Tant que ce drapeau est vrai :
//   • on est AVANT l'ouverture, quelle que soit l'heure (`avantLancement`) ;
//   • aucune date ni compte à rebours ne s'affiche : « très bientôt »,
//     « dès l'ouverture » (les fonctions de phrase plus bas) ;
//   • « 100 jours offerts » reste la promesse, comptée DÈS L'OUVERTURE.
//
// ✅ LE JOUR J : passer ce drapeau à `false` et poser la date d'ouverture
// (LAUNCH_DATE_ISO).
// ⚠️ PLUS BESOIN DE DÉCALER LA FIN D'ESSAI (14/10) : depuis les 100 jours
// permanents, `finEssai` rend l'inscription plus 100 jours, ou le plancher du
// 9 janvier s'il est plus tard. Exécuté avec une ouverture au 16/10 : l'essai
// de PERSONNE ne bouge, et `joursOffertsAuLancement()` rend toujours 100.
// 🔴 MAIS CE N'EST PAS UN SEUL GESTE (mesuré le 14/10 en basculant pour de
// vrai : 19 gardes rouges). Plusieurs phrases n'existent qu'en version « avant
// l'ouverture » et deviennent FAUSSES une fois la date passée : la description
// Google de la landing (« Lancement le … »), l'email de préinscription
// (« l'app ouvre le … : tu recevras un email ce jour-là »), le merci du
// formulaire (« Rendez-vous le … »), l'encart de l'inscription (« et le temps
// d'ici là pour tout préparer »). La bascule demande d'abord leur version
// « après l'ouverture ».
// ✅ BASCULÉ LE 14/10 AU SOIR (Alex, au tableau : « tout ce soir »), avec ces
// versions « après l'ouverture » écrites dans le même commit.
export const OUVERTURE_A_CONFIRMER = false

// La date d'ouverture est-elle décidée ? (l'inverse, nommé pour les écrans)
export function ouvertureDatee() {
  return !OUVERTURE_A_CONFIRMER
}

// true tant que l'app n'est pas ouverte au public (phase de recrutement).
// ⚠️ `datee` : les bancs vérifient les deux régimes sans toucher au drapeau.
export function avantLancement(now = new Date(), { datee = ouvertureDatee() } = {}) {
  if (!datee) return true
  return now.getTime() < new Date(LAUNCH_DATE_ISO).getTime()
}

// Le compte relève-t-il du régime de lancement (créé jusqu'au 31 janvier
// inclus) ? Sans argument : un compte créé MAINTENANT, ce que les pages
// publiques ont besoin de savoir pour choisir leur phrase.
export function estRegimeLancement(inscriptionLe = new Date()) {
  const depart = new Date(inscriptionLe)
  if (Number.isNaN(depart.getTime())) return false
  return depart.getTime() < new Date(FIN_INSCRIPTIONS_LANCEMENT_ISO).getTime()
}

// LA règle de l'ESSAI DE VENDRE. Rend la Date à laquelle il se termine, donc
// celle où la première facture est émise : le plus tard de
//   • la fin du régime de lancement (1er mars 0 h), pour un compte du régime ;
//   • le plancher des CGU d'octobre (création + 100 jours), s'il s'applique ;
//   • `depart` + 30 jours, `depart` étant la VALIDATION du dossier (c'est elle
//     qui crée l'abonnement) ; sans validation connue, l'inscription.
export function finEssai(inscriptionLe = new Date(), { depart, joursMinimum = ESSAI_JOURS_MINIMUM, basculeCgu = BASCULE_CGU_30_JOURS_ISO } = {}) {
  const inscription = new Date(inscriptionLe)
  if (Number.isNaN(inscription.getTime())) return new Date(FIN_ESSAI_LANCEMENT_ISO)
  const debut = depart ? new Date(depart) : inscription
  const base = Number.isNaN(debut.getTime()) ? inscription : debut
  const candidats = [base.getTime() + joursMinimum * JOUR_MS]
  const plancherCgu = plancherCguOctobre(inscription, basculeCgu)
  if (plancherCgu !== null) candidats.push(plancherCgu)
  if (estRegimeLancement(inscription)) candidats.push(new Date(FIN_ESSAI_LANCEMENT_ISO).getTime())
  return new Date(Math.max(...candidats))
}

// Nombre de JOURNÉES gratuites, en jours civils belges : de la journée de
// l'inscription à la veille de la fin d'essai, incluses.
//
// ⚠️ Compté en jours civils de Bruxelles, jamais en millisecondes divisées :
// un changement d'heure entre octobre et janvier rendrait 68,04 jours et un
// arrondi de travers. Voir reference_jour_civil_fuseau.
export function joursOfferts(inscriptionLe = new Date(), joursMinimum = ESSAI_JOURS_MINIMUM) {
  const depart = new Date(inscriptionLe)
  if (Number.isNaN(depart.getTime())) return joursMinimum
  const jourDebut = jourBruxelles(depart)
  const jourFin = jourBruxelles(finEssai(depart, { joursMinimum }))
  if (!jourDebut || !jourFin) return joursMinimum
  const ms = Date.parse(`${jourFin}T12:00:00Z`) - Date.parse(`${jourDebut}T12:00:00Z`)
  return Math.max(joursMinimum, Math.round(ms / (24 * 60 * 60 * 1000)))
}

// ⚠️ 17/12 : PLUS AFFICHÉ NULLE PART. Le brief v4 interdit d'écrire un total
// de jours offerts (« la seule date qu'un commerçant lit est le 28 février ») :
// les pages disent « gratuit jusqu'au 28 février » (`accrocheEssai`). Gardé
// pour le banc, qui vérifie que les deux dates restent cohérentes.
export function joursOffertsAuLancement() {
  return joursOfferts(new Date(LAUNCH_DATE_ISO))
}

// Les jours d'AVANCE : ceux qui séparent aujourd'hui de l'ouverture publique.
//
// ⚠️ C'est la moitié du message qui manquait, et son absence rendait l'offre
// suspecte. Dire « 142 jours » quand la promesse publique est « 100 jours »
// ressemble à une exagération. Dire « 100 jours garantis à partir du
// 1er octobre, PLUS tes 42 jours d'avance » est la même chose, en vrai, et
// vérifiable par n'importe qui sur un calendrier.
//
// Rend 0 une fois l'ouverture passée : il n'y a plus d'avance à prendre.
export function joursAvance(maintenant = new Date()) {
  const depart = new Date(maintenant)
  if (Number.isNaN(depart.getTime())) return 0
  const lancement = new Date(LAUNCH_DATE_ISO)
  if (depart.getTime() >= lancement.getTime()) return 0
  const jourDebut = jourBruxelles(depart)
  const jourLancement = jourBruxelles(lancement)
  if (!jourDebut || !jourLancement) return 0
  const ms = Date.parse(`${jourLancement}T12:00:00Z`) - Date.parse(`${jourDebut}T12:00:00Z`)
  return Math.max(0, Math.round(ms / (24 * 60 * 60 * 1000)))
}

// Le chemin parcouru entre l'annonce publique et l'ouverture, en pourcentage.
//
// ⚠️ POURQUOI CET INDICATEUR ET PAS UN AUTRE (décision Alex, 20/08).
// La landing affichait des COMPTES : « 3 commerçants, 11 curieux ». Des petits
// nombres découragent au lieu d'entraîner, et ils exposent une réalité de
// démarrage que personne n'a envie de lire.
//
// Il fallait donc quelque chose qui AVANCE, sans mentir. Un pourcentage de
// « préparation » inventé aurait été un mensonge déguisé en jauge. Le temps
// qui sépare l'annonce de l'ouverture, lui, est une quantité RÉELLE, publique,
// et vérifiable par n'importe qui sur un calendrier : elle progresse chaque
// jour toute seule, et elle dit exactement ce qu'elle mesure.
//
// Rend 0 avant l'annonce, 100 une fois l'ouverture passée.
export function progressionVersLancement(maintenant = new Date()) {
  const debut = new Date(getRevealDateISO()).getTime()
  const fin = new Date(LAUNCH_DATE_ISO).getTime()
  const t = new Date(maintenant).getTime()
  if (!Number.isFinite(debut) || !Number.isFinite(fin) || !Number.isFinite(t)) return 0
  if (fin <= debut) return 100
  const pct = ((t - debut) / (fin - debut)) * 100
  return Math.max(0, Math.min(100, Math.round(pct)))
}

// Jours restants avant l'ouverture publique, pour le « J-42 » qui accompagne
// la barre. C'est `joursAvance` vu depuis aujourd'hui, nommé pour ce qu'il dit.
export function joursAvantLancement(maintenant = new Date()) {
  return joursAvance(maintenant)
}

// ─── Libellés français, dérivés des dates ────────────────────────────────────
// Aucune date n'est écrite en dur dans un texte : le jour où une constante
// bouge, les phrases suivent.

// Exportée (17/12) pour les écrans qui affichent la date PROPRE à un compte
// (`dernierJourGratuit`), qui peut être plus tardive que le 28 février.
export function libelleDate(d, { avecAnnee = false } = {}) {
  const opts = { timeZone: 'Europe/Brussels' }
  const jour = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', ...opts }).format(d)
  const mois = new Intl.DateTimeFormat('fr-FR', { month: 'long', ...opts }).format(d)
  const annee = new Intl.DateTimeFormat('fr-FR', { year: 'numeric', ...opts }).format(d)
  return `${jour === '1' ? '1er' : jour} ${mois}${avecAnnee ? ` ${annee}` : ''}`
}

// Ex. « 1er octobre » / « 1er octobre 2026 ».
export function libelleLancement({ avecAnnee = false } = {}) {
  return libelleDate(new Date(LAUNCH_DATE_ISO), { avecAnnee })
}

// ⚠️ DEUX DATES VOISINES, ET IL NE FAUT JAMAIS LES CONFONDRE :
//
//   • `libelleFinEssaiLancement()`  → le 9 janvier 2027, jour de la PREMIÈRE
//     FACTURE. C'est la date technique, celle envoyée à Stripe.
//   • `libelleDernierJourGratuit()` → le 8 janvier 2027, DERNIER JOUR OFFERT.
//     C'est la seule des deux qu'un commerçant doit lire.
//
// Écrire « offert jusqu'au 9 janvier » serait faux d'une journée, et une
// journée fausse sur une promesse de gratuité, c'est une réclamation.
export function libelleFinEssaiLancement({ avecAnnee = true } = {}) {
  return libelleDate(new Date(FIN_ESSAI_LANCEMENT_ISO), { avecAnnee })
}

export function libelleDernierJourGratuit({ avecAnnee = true } = {}) {
  const veille = new Date(new Date(FIN_ESSAI_LANCEMENT_ISO).getTime() - 24 * 60 * 60 * 1000)
  return libelleDate(veille, { avecAnnee })
}

// ✅ L'ACCROCHE DE L'OFFRE, POUR QUI S'INSCRIT MAINTENANT (17/12, tableau
// d'Alex) : « gratuit jusqu'au 28 février » jusqu'au 31 janvier, alignée sur
// les publications Facebook, puis « 30 jours offerts » dès le 1er février,
// toute seule. Jamais un total de jours pendant le régime de lancement.
// ⚠️ Un inscrit de décembre a en réalité ses 100 jours (CGU d'octobre) : la
// phrase dit le MINIMUM, jamais plus que ce qui est dû.
export function accrocheEssai(maintenant = new Date(), { avecAnnee = false } = {}) {
  return estRegimeLancement(maintenant)
    ? `gratuit jusqu'au ${libelleDernierJourGratuit({ avecAnnee })}`
    : `${ESSAI_JOURS_MINIMUM} jours offerts`
}

// ─── L'OUVERTURE DANS UNE PHRASE, DATÉE OU NON (30/09) ──────────────────────
// Chaque fonction rend le texte d'AVANT quand la date est décidée (« le 1er
// octobre »), et sa forme sans date tant qu'elle est à confirmer. Une phrase
// ne choisit donc jamais elle-même : elle demande ici.
const dateeOuDrapeau = (datee) => datee === undefined ? ouvertureDatee() : datee
/** « le 1er octobre » / « très bientôt » (« Lancement officiel … ») */
export function quandOuverture({ avecAnnee = false, datee } = {}) {
  return dateeOuDrapeau(datee) ? `le ${libelleLancement({ avecAnnee })}` : 'très bientôt'
}
/** « à partir du 1er octobre » / « dès l’ouverture » (« 100 jours offerts … ») */
export function depuisLOuverture({ datee } = {}) {
  return dateeOuDrapeau(datee) ? `à partir du ${libelleLancement()}` : 'dès l’ouverture'
}
/** « dès le 1er octobre » / « dès l’ouverture » */
export function desLOuverture({ datee } = {}) {
  return dateeOuDrapeau(datee) ? `dès le ${libelleLancement()}` : 'dès l’ouverture'
}
/** « jusqu’au 1er octobre » / « jusqu’à l’ouverture » */
export function jusquALOuverture({ datee } = {}) {
  return dateeOuDrapeau(datee) ? `jusqu’au ${libelleLancement()}` : 'jusqu’à l’ouverture'
}
/** « le 1er octobre » / « à l’ouverture » (« basculera vers ta page … ») */
export function aLOuverture({ datee } = {}) {
  return dateeOuDrapeau(datee) ? `le ${libelleLancement()}` : 'à l’ouverture'
}
/** « le 1er octobre » / « l’ouverture » (« N’attends pas … ») */
export function lOuverture({ datee } = {}) {
  return dateeOuDrapeau(datee) ? `le ${libelleLancement()}` : 'l’ouverture'
}
/** « le 1er octobre » / « le jour de l’ouverture » (« …, tu ouvres prêt ») */
export function leJourJ({ datee } = {}) {
  return dateeOuDrapeau(datee) ? `le ${libelleLancement()}` : 'le jour de l’ouverture'
}
/** La première lettre en capitale, pour un début de phrase. */
export function majuscule(texte) {
  const t = String(texte ?? '')
  return t ? t[0].toUpperCase() + t.slice(1) : t
}

// ─── LA DÉGUSTATION ─────────────────────────────────────────────────────────
//
// ⚠️ DÉCISION D'ALEX, 25/08 : « celui qui vient en Exister a accès à tout
// aussi, le but est qu'il y goûte... et qu'il y reste », jusqu'au 9 janvier.
//
// Pendant l'essai, le forfait CHOISI ne commande plus rien : tout le monde a
// tout. Ce que le commerçant paiera reste en base, ce dont il dispose s'en
// dérive.
//
// ✅ 17/12 (brief v4, §3.1 et question 9) : la dégustation reste ouverte à
// TOUS les inscrits du régime de lancement, jusqu'au 28 février, puisque les
// publications promettent « tout est offert jusqu'au 28 février, quelle que
// soit la formule ». Elle se FERME pour les inscrits à partir du 1er février :
// leur seul essai est celui de Vendre choisi à l'inscription.
// 🔴 Sauf pour un compte encore couvert par les CGU d'octobre (« cent jours,
// quelle que soit la formule ») : il garde ses 100 jours (`finDegustation`).
//
// ⚠️ ABSENCE DE DATE = PAS DE DÉGUSTATION, et c'est délibéré. Une date
// d'inscription manquante vient presque toujours d'une colonne oubliée dans un
// `select` — le défaut le plus fréquent du projet. Des deux erreurs possibles,
// on choisit celle qui SE VOIT : un commerçant privé de sa dégustation
// téléphone, un commerçant qui garde tout gratuitement après le 9 janvier ne
// dit rien à personne et ça se compte en euros.
export function degustationEnCours(inscriptionLe, maintenant = new Date()) {
  if (!inscriptionLe) return false
  const depart = new Date(inscriptionLe)
  if (Number.isNaN(depart.getTime())) return false
  const now = new Date(maintenant)
  if (Number.isNaN(now.getTime())) return false
  const fin = finDegustation(depart)
  return !!fin && now.getTime() < fin.getTime()
}

// 🔴 LE DERNIER JOUR OFFERT DE CE COMMERÇANT, ET C'EST UN AUTRE JOUR QUE LE
// PRÉCÉDENT (22/09). `finDegustation` rend l'INSTANT DE FACTURATION ;
// l'afficher suivi de « inclus » ajoute une journée à la promesse. Ce fichier
// le dit vingt lignes plus haut pour la constante du 8 janvier, et l'avoir
// quand même écrit pour la date PERSONNELLE montre qu'une règle expliquée dans
// un commentaire ne se transporte pas toute seule à la fonction d'à côté.
//
// ⚠️ ON RETIRE UN INSTANT, PAS UN JOUR, et la différence compte pour de vrai :
//   • inscrit en octobre  → facturation le 9 janvier à 00:00
//     → un instant avant, on est le 8 janvier : dernier jour offert, le 8.
//   • inscrit le 10 décembre à 9h → facturation le 9 janvier à 09:00
//     → un instant avant, on est encore le 9 au matin : dernier jour, le 9.
// Retirer 24 heures aurait volé cette matinée-là au second.
// Le dernier jour offert, lu sur l'INSTANT de la première facture (la fin
// d'essai que Stripe renvoie, `subscription_trial_end`).
// 🔴 ALEX, 17/10, sur le compte d'ICONIC : « Vendre, offert jusqu'au 8 janvier
// inclus » et, deux lignes plus bas, « Offert jusqu'au 9 janvier inclus ». La
// seconde affichait l'instant de facturation suivi de « inclus » : la même
// erreur d'une journée que celle corrigée le 22/09 pour la dégustation, restée
// sur la date venue de Stripe.
export function dernierJourAvant(instantFacture) {
  if (!instantFacture) return null
  const d = new Date(instantFacture)
  if (Number.isNaN(d.getTime())) return null
  return new Date(d.getTime() - 1)
}

export function dernierJourGratuit(inscriptionLe) {
  const fin = finDegustation(inscriptionLe)
  if (!fin) return null
  return new Date(fin.getTime() - 1)
}

// Le jour où la dégustation s'arrête, pour CE commerçant : le plus tard de
// la fin du régime de lancement (s'il en relève) et de ses 100 jours des CGU
// d'octobre (s'ils s'appliquent). Rend null quand il n'a pas de dégustation
// (inscrit à partir du 1er février sous les nouvelles CGU), ou quand la date
// d'inscription est inexploitable : l'appelant n'affiche pas une date
// inventée à quelqu'un qui compte dessus.
// ⚠️ PAS les 30 jours de `finEssai` : ceux-là sont l'essai de Vendre choisi à
// l'inscription, compté depuis la validation, et n'ouvrent aucune dégustation.
export function finDegustation(inscriptionLe, { basculeCgu = BASCULE_CGU_30_JOURS_ISO } = {}) {
  if (!inscriptionLe) return null
  const inscription = new Date(inscriptionLe)
  if (Number.isNaN(inscription.getTime())) return null
  const candidats = []
  const plancherCgu = plancherCguOctobre(inscription, basculeCgu)
  if (plancherCgu !== null) candidats.push(plancherCgu)
  if (estRegimeLancement(inscription)) candidats.push(new Date(FIN_ESSAI_LANCEMENT_ISO).getTime())
  return candidats.length ? new Date(Math.max(...candidats)) : null
}

// La phrase de l'offre, en une ligne, pour qui s'inscrit MAINTENANT.
// Ex. « un essai offert jusqu'au 28 février 2027 » ou, à partir du
// 1er février, « 30 jours d'essai gratuit ». Jamais un total de jours pendant
// le régime de lancement (17/12).
export function phraseEssai(inscriptionLe = new Date()) {
  if (!estRegimeLancement(inscriptionLe)) return `${ESSAI_JOURS_MINIMUM} jours d'essai gratuit`
  return `un essai offert jusqu'au ${libelleDernierJourGratuit()}`
}
