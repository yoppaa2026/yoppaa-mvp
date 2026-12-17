// ─── L'OFFRE UNIQUE, YOPPAA PRO (décision d'Alex, 17/12) ────────────────────
//
// ✅ BRIEF « Décision : l'offre unique Yoppaa Pro » (17/12) : une seule offre,
// tout inclus pour tous. Plus de formules, plus d'essai, plus de dégustation.
//   • ce qui compte : TOUT, les prises venues de l'app ET celles encodées par
//     le commerçant (commandes, rendez-vous, réservations, achats d'abonnement
//     ou de carte de séances), au mois de la PRISE ;
//   • gratuit jusqu'à SEUIL_GRATUIT_MOIS par mois ;
//   • au-delà, PRIX_MOIS_AU_DELA_HTVA pour CE mois-là, rien les mois calmes ;
//   • jusqu'au 28 février, tout est offert SANS LIMITE : le compte commence le
//     1er mars (`DEBUT_COMPTE_ISO`), la première facture possible arrive début
//     avril. Si le compteur n'est pas prêt, on décale d'un mois, on ne ferme rien.
//
// 🔴 CE FICHIER EST LA SEULE SOURCE DU SEUIL, DU PRIX ET DE LA DATE. Un texte
// qui écrit « 60 » ou « 39 € » en dur ment le jour où l'un des deux bouge :
// les bancs (`verif:offre`) cherchent ces nombres écrits à la main.
//
// ⚠️ LE PAIEMENT EN LIGNE EST INCLUS, et ce n'est pas « gratuit » tout court :
// seuls les frais de paiement de Stripe s'appliquent, payés par le commerçant
// (Alex, 17/12). `calculApplicationFee` reste à 0.

import { FIN_ESSAI_LANCEMENT_ISO, libelleDernierJourGratuit } from './lancement'

export const NOM_OFFRE = 'Yoppaa Pro'

// « Deux par jour » (Alex, 17/12). Provisoire dans le brief v4, retenu le 17/12.
export const SEUIL_GRATUIT_MOIS = 60

// HTVA. La TVA belge (21 %) s'ajoute sur la facture : `prixTTC` (lib/plans.js).
export const PRIX_MOIS_AU_DELA_HTVA = 39

// Le premier instant compté : le 1er mars 2027 à 0 h (Bruxelles), le même
// instant que la fin de la gratuité de lancement. Le dernier jour offert sans
// limite, le seul qu'on écrit, est la veille (`libelleDernierJourGratuit`).
export const DEBUT_COMPTE_ISO = FIN_ESSAI_LANCEMENT_ISO

// Le palier de la matrice que TOUT le monde reçoit. La matrice des formules
// (`PLAN_FEATURES`) reste en place jusqu'au nettoyage : son palier le plus
// haut est, à fonction près, « tout inclus ». Seule la CATÉGORIE retire encore
// une fonction (un boulanger n'a pas de prise de rendez-vous).
export const PALIER_OFFRE_UNIQUE = 'vendre'

// Avant le 1er mars : tout est offert, sans limite, et rien n'est compté.
export function avantDebutCompte(maintenant = new Date()) {
  return maintenant.getTime() < new Date(DEBUT_COMPTE_ISO).getTime()
}

// « 39 € » : un prix rond s'écrit sans décimales (17/12).
export function prixAuDela({ suffixe = ' HTVA' } = {}) {
  const p = PRIX_MOIS_AU_DELA_HTVA
  const texte = Number.isInteger(p) ? String(p) : p.toFixed(2).replace('.', ',')
  return `${texte} €${suffixe}`
}

// La règle, en une phrase. Reprise des posts du 21/12 :
// « Gratuit jusqu'à 60 commandes, rendez-vous ou réservations par mois, deux
// par jour. Au-delà, 39 € HTVA pour le mois. Rien les mois plus calmes. »
export function phraseRegle() {
  return `Gratuit jusqu’à ${SEUIL_GRATUIT_MOIS} commandes, rendez-vous ou réservations par mois, deux par jour. Au-delà, ${prixAuDela()} pour le mois. Rien les mois plus calmes.`
}

// Le cadeau de lancement, tant qu'il court. Rend null après le 28 février.
export function phraseCadeau(maintenant = new Date(), { avecAnnee = false } = {}) {
  if (!avantDebutCompte(maintenant)) return null
  return `Jusqu’au ${libelleDernierJourGratuit({ avecAnnee })}, tout est offert, sans limite.`
}

// Ce qui compte, dit simplement (email d'annonce corrigé par Alex, 17/12).
export const PHRASE_CE_QUI_COMPTE = 'Le compte inclut tout : les clients venus de l’app et ce que tu encodes toi-même.'

// Le modèle économique. « forfait fixe » ne convient plus : ce n'en est plus un.
export const PHRASE_COMMISSION = 'Yoppaa ne prend aucune commission sur tes ventes. En ligne, seuls les frais de paiement (Bancontact, carte) s’appliquent.'

// Ce qui est inclus, dans l'ordre des posts du 21/12.
export const INCLUS = [
  'ta page',
  'ta carte de fidélité',
  'tes commandes, rendez-vous et réservations',
  'le paiement en ligne',
  'la livraison',
  'les bons cadeaux',
]
