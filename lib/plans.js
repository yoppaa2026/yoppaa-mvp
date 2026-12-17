// Plans YOPPAA — source unique de vérité
// Toute logique conditionnelle "ce plan peut-il X ?" passe par canDo(plan, feature).
// Pour les features catégorie-spécifiques (commande, livraison, rdv, multi_praticiens,
// reservation_table), utiliser canDoAvecCategorie(plan, feature, categorie).
//
// ═══════════════════════════════════════════════════════════════════════════════
// REFACTOR 2026-06-16 : passage 3 plans (on/full/public) → 3 paliers
//   Exister (gratuit) · Communiquer (19,90€) · Vendre (49,90€)
// Framework interne : « Exister / Communiquer / Vendre »
// Source : brief refonte 3 paliers du 15/06/2026, validations Q1-Q3 du 15/06 PM.
//
// MAPPING MIGRATION DB :
//   on   → exister     (présence + GMY uniquement)
//   full → vendre      (tout, dont transactionnel)
//   nouveau palier intermédiaire : communiquer (push ciblés, pas de transactionnel)
//
// COMPAT TEMPORAIRE : aliases legacy on/full acceptés pendant la transition.
// Les helpers (canDo, canDoAvecCategorie...) résolvent automatiquement les anciennes
// valeurs vers les nouvelles. À retirer une fois la migration DB validée (LEGACY_PLAN_ALIASES).
// ═══════════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════════
// PLAN PUBLIC — SUPPRIMÉ (décision Alex, 09/08/2026)
// ═══════════════════════════════════════════════════════════════════════════
// Le plan Public (services et administrations : commune, CPAS, police, écoles)
// avait d'abord été neutralisé par un drapeau, en juin, pour recentrer le
// périmètre sur le commerce. Il est désormais RETIRÉ : le drapeau, la matrice
// de droits, l'onglet « Officiel », les fiches, le signalement citoyen et les
// actualités officielles du Good Morning.
//
// Ce que ça change concrètement : Yoppaa ne parle plus qu'aux commerces. Un
// drapeau qui dort finit par mentir, comme celui qui laissait passer les actus
// officielles dans le Good Morning alors que le module était censé être éteint.
//
// ⚠️ Les DONNÉES restent en base (tables services_publics et signalements
// citoyens). Rien n'est effacé, ce sont deux décisions différentes.

import { degustationEnCours } from './lancement'
import { libelleBon } from './bons-cadeaux'
import { PALIER_OFFRE_UNIQUE } from './offre'

// ═══════════════════════════════════════════════════════════════════════════
// ✅ L'OFFRE UNIQUE YOPPAA PRO (Alex, 17/12) : TOUT LE MONDE REÇOIT TOUT
// ═══════════════════════════════════════════════════════════════════════════
// Plus de formules, plus d'essai, plus de dégustation (lib/offre.js). Ce
// fichier garde sa matrice jusqu'au nettoyage (étape 10 du plan), mais une
// seule chose en sort désormais : `planEffectif` rend le palier le plus haut
// pour tous, et seule la CATÉGORIE retire encore une fonction.
//
// ⚠️ `plan` ET `essai_plan` RESTENT EN BASE, IGNORÉS. Revenir en arrière, c'est
// revenir sur ce commit : aucune donnée n'a bougé.
// 🔴 CE QUE CE BASCULEMENT ALLUME : la commande en ligne, opt-out
// (`commande_actif !== false`), s'afficherait chez un commerçant qui n'avait
// pas le droit de vendre et a des articles avec un prix. La migration
// `MIGRATION_OFFRE_UNIQUE_COMMANDE_ETEINTE.sql` l'éteint chez eux AVANT ce
// code : rien ne change pour leurs clients tant qu'ils ne l'allument pas.
// Les autres modules (rendez-vous, tables, livraison, fidélité, bons) sont
// opt-in (`=== true`) : ils restent éteints sans geste du commerçant.
export const OFFRE_UNIQUE = true

export const PLANS = ['exister', 'communiquer', 'vendre']

// Aliases pour compat pendant la transition (LEGACY).
// canDo('on', X) → canDo('exister', X). À retirer post-migration.
const LEGACY_PLAN_ALIASES = {
  on:   'exister',
  full: 'vendre',
}

export function resolvePlan(plan) {
  if (!plan) return null
  return LEGACY_PLAN_ALIASES[plan] || plan
}

// ─── Matrice complète des features par plan ────────────────────────────────
//
// EXISTER (gratuit) :
//   • Présence + référencement + favoris + signaux + stats brutes
//   • Apparition GMY (Good Morning Yoppers)
//   • PEUT partager 1 actu via GMY (flag actu_gmy)
//   • PAS de page actus dédiée, PAS de deals, PAS de push ciblé, PAS de transactionnel
//
// COMMUNIQUER (19,90€) :
//   • Tout Exister
//   • Actus illimitées (page fiche + push ciblés favoris)
//   • Deals + mise en avant Bonnes affaires
//   • Newsletter / segmentation favoris
//   • Stats détaillées (engagement)
//   • IA bridée (reformulation, suggestions)
//   • Fidélité COMPTOIR (pointage GSM, décision Alex 31/07 : tueur Fidely-Box)
//   • PAS de transactionnel (le crédit fidélité AUTO reste Vendre)
//
// VENDRE (49,90€) :
//   • Tout Communiquer
//   • Transactionnel : commande C&C / RDV / réservation table / réservation produit
//   • Paiement en ligne (Stripe Connect)
//   • Fidélité configurable
//   • IA avancée (rédaction, segmentation, benchmarking)
//   • Export comptable

export const PLAN_FEATURES = {
  exister: {
    // Visibilité & présence
    vitrine:              true,
    prix_affiches:        true,
    photos:               true,
    galerie_illimitee:    true,
    horaires_detail:      true,
    description:          true,

    // Référencement & diffusion
    apparition_commander: true,
    seo_google:           true,
    sitemap:              true,
    schema_org:           true,
    recherche_categorie:  true,

    // Engagement client
    favoris:              true,
    signaux_yoppers:      true,   // visibilité des signaux reçus

    // Statistiques brutes (compteurs)
    stats_vues:           true,
    stats_favoris:        true,
    stats_signaux:        true,
    stats_historique:     true,

    // Communication minimale
    morning:              true,   // apparition GMY quotidien
    actu_gmy:             true,   // peut publier 1 actu visible dans le GMY

    // ❌ Réservé Communiquer / Vendre
    actus_illimitees:        false,  // pas de page actus dédiée + plusieurs actus simultanées
    deals:                   false,
    bonnes_affaires:         false,
    push_cibles_favoris:     false,
    newsletter_ciblee:       false,
    segmentation_favoris:    false,
    stats_detaillees:        false,
    ia_bridee:               false,
    morning_prioritaire:     false,

    // ❌ Réservé Vendre
    commande:                false,
    livraison:               false,
    rdv:                     false,
    multi_praticiens:        false,
    reservation_table:       false,   // réservation table restaurant
    paiement_ligne:          false,
    paiement_cash:           false,
    fidelite:                false,
    anti_gaspi:              false,
    fidelite_auto:           false,
    equipe:                  false,   // l'équipe (personnel, livreurs) : Vendre
    // Déclarée explicitement : une clé ABSENTE vaut false comme une clé fermée,
    // mais personne ne l'a décidé. Le banc scripts/verif-plans.mjs refuse
    // désormais toute clé qui manquerait à un palier.
    bons_cadeaux:            false,
    ia_avancee:              false,
    export_comptable:        false,
    hardware:                false,

  },

  communiquer: {
    // Tout Exister
    vitrine:              true,
    prix_affiches:        true,
    photos:               true,
    galerie_illimitee:    true,
    horaires_detail:      true,
    description:          true,
    apparition_commander: true,
    seo_google:           true,
    sitemap:              true,
    schema_org:           true,
    recherche_categorie:  true,
    favoris:              true,
    signaux_yoppers:      true,
    stats_vues:           true,
    stats_favoris:        true,
    stats_signaux:        true,
    stats_historique:     true,
    morning:              true,
    actu_gmy:             true,

    // ✅ Ajouts Communiquer
    actus_illimitees:        true,
    deals:                   true,
    bonnes_affaires:         true,    // mise en avant deal "bonne affaire"
    push_cibles_favoris:     true,    // push illimités aux Yoppers ayant favorisé
    newsletter_ciblee:       true,
    segmentation_favoris:    true,
    stats_detaillees:        true,    // engagement, ouvertures push, etc.
    ia_bridee:               true,    // reformulation, suggestions idées
    morning_prioritaire:     true,    // priorisation dans GMY

    // ✅ Fidélité COMPTOIR (pointage GSM au dashboard, cartes, SMS) — le crédit
    // AUTOMATIQUE sur transactions (fidelite_auto) reste réservé à Vendre
    fidelite:                true,
    anti_gaspi:              false,

    // ❌ Réservé Vendre (pas de transactionnel)
    commande:                false,
    livraison:               false,
    rdv:                     false,
    multi_praticiens:        false,
    reservation_table:       false,
    paiement_ligne:          false,
    paiement_cash:           false,
    fidelite_auto:           false,
    equipe:                  false,
    bons_cadeaux:            false,
    ia_avancee:              false,
    export_comptable:        false,
    hardware:                false,

  },

  vendre: {
    // Tout Communiquer
    vitrine:              true,
    prix_affiches:        true,
    photos:               true,
    galerie_illimitee:    true,
    horaires_detail:      true,
    description:          true,
    apparition_commander: true,
    seo_google:           true,
    sitemap:              true,
    schema_org:           true,
    recherche_categorie:  true,
    favoris:              true,
    signaux_yoppers:      true,
    stats_vues:           true,
    stats_favoris:        true,
    stats_signaux:        true,
    stats_historique:     true,
    morning:              true,
    actu_gmy:             true,
    actus_illimitees:     true,
    deals:                true,
    bonnes_affaires:      true,
    push_cibles_favoris:  true,
    newsletter_ciblee:    true,
    segmentation_favoris: true,
    stats_detaillees:     true,
    ia_bridee:            true,
    morning_prioritaire:  true,

    // ✅ Ajouts Vendre (transactionnel + paiement + fidélité + IA avancée)
    commande:                true,    // catégorie alimentaire (gating via canDoAvecCategorie)
    livraison:               true,    // catégorie alimentaire
    rdv:                     true,    // catégorie vitrine
    multi_praticiens:        true,    // catégorie vitrine
    reservation_table:       true,    // catégorie alimentaire (restaurant)
    paiement_ligne:          true,
    paiement_cash:           true,
    fidelite:                true,
    anti_gaspi:              true,     // « Avant la fermeture » : voir lib/anti-gaspi.js
    fidelite_auto:           true,    // crédit auto sur transactions + récompense auto checkout
    bons_cadeaux:            true,    // bons cadeaux digitaux (toggle par commerçant, 3 segments)
    ia_avancee:              true,    // rédaction, segmentation, benchmarking
    export_comptable:        true,
    hardware:                true,    // kit pro optionnel
    // L'équipe (29/09, Alex : « le transactionnel est uniquement dans Vendre,
    // donc VENDRE ») : le personnel sur l'agenda et les commandes, les
    // livreurs sur leur tournée. Règles : lib/equipe.js.
    equipe:                  true,

  },
}

export const PLAN_LABEL = {
  exister:     'Exister',
  communiquer: 'Communiquer',
  vendre:      'Vendre',
}

// ─── Tarifs ─────────────────────────────────────────────────────────────────
// Prix PARAMÉTRABLES via env vars (jamais hardcodés).
// Fallback aux valeurs du brief 15/06 si env vars non définies.
//
// Pour modifier : aller dans Vercel → Settings → Environment Variables
//   NEXT_PUBLIC_TARIF_COMMUNIQUER=19.90
//   NEXT_PUBLIC_TARIF_VENDRE=49.90
// Puis redeploy. La modification prend effet en ~30 secondes.

const TARIF_DEFAUT_COMMUNIQUER = 19.90
// ✅ 17/12 (brief v4 et tableau d'Alex) : Vendre passe de 49,90 à 39 € HTVA,
// partout dès l'étape 0. Le prix Stripe correspondant est celui de
// STRIPE_PRICE_VENDRE_* ; `npm run stripe:report-28-fevrier` refuse de
// tourner si ce Price ne vaut pas 39 € par mois.
// 🔴 `NEXT_PUBLIC_TARIF_VENDRE`, si elle existe dans Vercel, prime sur cette
// valeur côté serveur : à retirer ou à passer à 39.
const TARIF_DEFAUT_VENDRE      = 39

function lireTarif(envKey, fallback) {
  const raw = process.env[envKey]
  if (!raw) return fallback
  const parsed = parseFloat(raw)
  if (Number.isFinite(parsed) && parsed > 0) return parsed
  return fallback
}

export function getPrixPlan(plan) {
  const resolved = resolvePlan(plan)
  if (resolved === 'exister') {
    return {
      mensuel: 0,
      label_mensuel: 'Gratuit à vie',
    }
  }
  if (resolved === 'communiquer') {
    const tarif = lireTarif('NEXT_PUBLIC_TARIF_COMMUNIQUER', TARIF_DEFAUT_COMMUNIQUER)
    return {
      mensuel: tarif,
      label_mensuel: `${tarif.toFixed(2).replace('.', ',')}€/mois sans engagement`,
    }
  }
  if (resolved === 'vendre') {
    const tarif = lireTarif('NEXT_PUBLIC_TARIF_VENDRE', TARIF_DEFAUT_VENDRE)
    // Un prix rond s'écrit « 39€ », pas « 39,00€ » (17/12).
    const affiche = Number.isInteger(tarif) ? String(tarif) : tarif.toFixed(2).replace('.', ',')
    return {
      mensuel: tarif,
      label_mensuel: `${affiche}€/mois sans engagement`,
    }
  }
  return null
}

// ─── LA TVA SUR L'ABONNEMENT (décision d'Alex du 20/09) ─────────────────────
// 🔴 LES TARIFS CI-DESSUS SONT HTVA, ET C'EST ÉCRIT PARTOUT : sur la landing,
// sur la page d'abonnement, dans les emails de relance. Ce qui manquait, c'est
// que PERSONNE NE LES AJOUTAIT. Stripe prélevait le montant nu ; une facture
// sans TVA est réputée TVA comprise, et Avcotech en devait alors 21/121. Il
// serait resté 16,45 € sur 19,90 €, soit 17,4 % de la recette d'abonnement.
//
// ⚠️ LE TAUX EST ÉCRIT ICI ET APPLIQUÉ CHEZ STRIPE, et ces deux-là peuvent
// diverger sans que rien ne le montre. C'est exactement le piège de la date
// d'essai, où le texte promettait une durée que Stripe ne prélevait pas. La
// parade est la même : tout montant affiché descend de cette constante, l'objet
// TaxRate de Stripe doit porter le même chiffre, et `npm run controle:tva` va
// le lire chez Stripe pour le confronter à celle-ci.
//
// ⚠️ 21 % EST LE TAUX BELGE STANDARD, et il n'a rien à voir avec le taux que le
// commerçant applique à SES produits (`lib/tva-aide.js`, dont les valeurs vivent
// en base parce que la matière est mouvante). Ici, c'est Avcotech qui vend un
// logiciel à un commerçant belge, pas le commerçant qui vend un pain.
export const TVA_ABONNEMENT_POURCENT = 21

// Le prix TVA comprise d'un montant HTVA, arrondi au cent.
//
// ⚠️ UNE ABSENCE N'EST PAS UN ZÉRO, et c'est le piège du zéro pour la huitième
// fois. `Number(null)` vaut 0 : rendre « 0,00 € » pour un prix qu'on n'a pas
// afficherait « gratuit » sur un forfait payant. `Number.isFinite` sépare les
// deux, parce qu'il refuse `null`, `undefined`, `NaN` et `Infinity`, mais qu'il
// accepte le vrai 0 d'Exister.
export function prixTTC(htva) {
  if (!Number.isFinite(htva)) return null
  return Math.round(htva * (100 + TVA_ABONNEMENT_POURCENT)) / 100
}

// ─── IA texte (Ch3bis) ───────────────────────────────────────────────────────
// Générateur de textes marchand (posts réseaux, accroches deals/actus). TEXTE
// UNIQUEMENT (jamais d'image). Bridage par palier = modèle + quota mensuel :
//   • exister     : Haiku, 1/mois   (dégustation, levier d'upgrade)
//   • communiquer : Haiku, 60/mois (relevé 40 → 60 le 23/07, ajout assist articles)
//   • vendre      : Sonnet, 200/mois
// Coût pire cas (quota plein) : ~0,004 € / ~0,15 € / ~3,3 € par marchand/mois.
export const IA_CONFIG = {
  exister:     { actif: true,  modele: 'haiku',  quota_mois: 1 },
  communiquer: { actif: true,  modele: 'haiku',  quota_mois: 60 },
  vendre:      { actif: true,  modele: 'sonnet', quota_mois: 200 },
}

// ─── IA de la FICHE (présentation + infos pratiques) ────────────────────────
//
// Quota SÉPARÉ de celui du générateur de posts, et c'est voulu : ces deux
// textes se rédigent une fois puis se retouchent, ils ne se produisent pas en
// série. Les mélanger ferait qu'un commerçant qui soigne sa fiche n'aurait plus
// de quoi publier ses actus.
//
// ⚠️ ARBITRAGE D'ALEX, 26/08 : « 3 par mois pour EXISTER, les autres ont un
// forfait plus élevé ». Exister n'a qu'une génération de posts par mois : la
// fiche est justement ce qu'on veut lui voir soigner, c'est ce qui décide un
// habitant à pousser sa porte.
//
// ⚠️ PAR MOIS ET NON À VIE. Le plafond était de 3 À VIE, pensé pour la seule
// inscription. Une fiche vit : nouvelle saison, nouveau service, changement de
// ton. Avec un plafond à vie, le bouton du tableau de bord serait déjà mort
// le jour où le commerçant en aurait besoin, ce qui est pire que pas de bouton.
//
// Chaque demande rend TROIS propositions, et chaque champ a son propre compteur.
export const IA_FICHE_CONFIG = {
  exister:     { quota_mois: 3 },
  communiquer: { quota_mois: 15 },
  vendre:      { quota_mois: 40 },
}

// LE MENU LU PAR L'IA (13/10, décision d'Alex : toutes les formules, avec un
// quota). Une lecture = jusqu'à 4 pages. C'est un outil d'onboarding : on lit
// son menu une ou deux fois, puis on le tient à jour à la main.
export const IA_MENU_CONFIG = {
  exister:     { quota_mois: 3 },
  communiquer: { quota_mois: 5 },
  vendre:      { quota_mois: 10 },
}

export function getIaMenuConfig(plan) {
  const resolved = resolvePlan(plan)
  return IA_MENU_CONFIG[resolved] || IA_MENU_CONFIG.exister
}

export function getIaFicheConfig(plan) {
  const resolved = resolvePlan(plan)
  return IA_FICHE_CONFIG[resolved] || IA_FICHE_CONFIG.exister
}

// Identifiants modèles Anthropic (source unique). Surchargeables par env pour ne
// jamais recoder si Anthropic sort un nouveau modèle (ex. IA_MODELE_SONNET=claude-sonnet-6).
// Défauts au 18/07/2026 : Haiku 4.5 (1$/5$) et Sonnet 5 (3$/15$, intro 2$/10$ jusqu'au 31/08).
export const IA_MODELES = {
  haiku:  process.env.IA_MODELE_HAIKU  || 'claude-haiku-4-5-20251001',
  sonnet: process.env.IA_MODELE_SONNET || 'claude-sonnet-5',
}

// Config IA du palier (résout les alias legacy on/full). Défaut prudent = exister.
export function getIaConfig(plan) {
  const resolved = resolvePlan(plan)
  return IA_CONFIG[resolved] || IA_CONFIG.exister
}

// ─── Helpers ────────────────────────────────────────────────────────────────

// Indique si un plan permet une feature donnée.
// Résout automatiquement les aliases legacy (on/full).
export function canDo(plan, feature) {
  const resolved = resolvePlan(plan)
  if (!resolved) return false
  return PLAN_FEATURES[resolved]?.[feature] === true
}

// Gating complet : plan + catégorie. Empêche par exemple canDo('vendre', 'rdv')
// de retourner true pour une boulangerie alimentaire.
// 🔴 `anti_gaspi` EST ALIMENTAIRE, ET CE N'EST PAS QU'UNE QUESTION DE SENS.
//
// Un vêtement ne périme pas, une tarte si : c'est la raison évidente, et c'est
// déjà pourquoi le signal « invendus » n'est proposé qu'aux alimentaires.
//
// ⚠️ MAIS LA VRAIE RAISON EST TECHNIQUE. L'offre de fin de journée plafonne sa
// quantité par COMPTAGE : quantité de l'offre moins ce qui a été vendu dessus.
// Ça ne vaut que là où rien n'est décrémenté, c'est-à-dire l'alimentaire et les
// services. En boutique de détail, `article_variantes.stock` est décrémenté EN
// DUR avant le paiement : les deux mécanismes se superposeraient et compteraient
// la même vente DEUX FOIS.
const FEATURES_ALIMENTAIRE_ONLY = ['commande', 'livraison', 'reservation_table', 'anti_gaspi']
const FEATURES_VITRINE_ONLY     = ['rdv', 'multi_praticiens']
// ⚠️ VIDE, ET C'EST VOULU. `reservation_produit` vivait ici et n'était consultée
// par AUCUNE ligne du code applicatif : la « réservation d'article » n'a jamais
// existé, elle était seulement vendue sur la page d'inscription. Décision Alex du
// 10/08 : la réservation, c'est pour les tables de restaurant. Le détail vend en
// ligne, avec retrait au magasin ou expédition, et rien d'autre à réserver.
// La liste reste en place : le jour où une capacité ne vaudra que pour le
// détail, elle a sa place toute prête.
const FEATURES_DETAIL_ONLY      = []

export function canDoAvecCategorie(plan, feature, categorie) {
  if (!canDo(plan, feature)) return false
  if (FEATURES_ALIMENTAIRE_ONLY.includes(feature) && categorie !== 'alimentaire') return false
  if (FEATURES_VITRINE_ONLY.includes(feature)     && categorie !== 'vitrine')     return false
  if (FEATURES_DETAIL_ONLY.includes(feature)      && categorie !== 'detail')      return false
  return true
}

export function getPlanLabel(plan) {
  const resolved = resolvePlan(plan)
  return PLAN_LABEL[resolved] || PLAN_LABEL.exister
}

// ─── LE FORFAIT EN VIGUEUR, ET LES TROIS ÉTATS D'UNE FONCTION ───────────────
//
// ⚠️ DÉCISION D'ALEX, 25/08. Deux décisions, en fait, et la seconde est celle
// qu'on oublierait :
//
//   1. « Il faut que le commerçant SACHE ce qu'il a, et que ces fonctions
//      dépendent de Vendre. S'il choisit un autre forfait plus tard, il
//      perdra certaines fonctionnalités. »
//   2. ⚠️ ET SURTOUT, LA CORRECTION QUI A TOUT REDESSINÉ : « un commerçant
//      qui choisit Exister doit avoir les fonctions EXISTER, et un message
//      qui dit qu'il peut tout tester grâce à la période d'essai jusqu'au
//      9/01. Sinon on ne respecte pas le choix du commerçant et il se sent
//      pressé par Yoppaa. On lui dit et il choisit s'il veut plus ou pas. »
//
// L'essai est donc PROPOSÉ, jamais imposé. Ouvrir d'office le Click & Collect
// à quelqu'un qui a choisi la vitrine gratuite, c'est lui répondre qu'il s'est
// trompé. Il l'allume lui-même, ou pas.
//
// Et il doit savoir ce qu'il tient : sans ça, il construit son Click & Collect
// pendant cent jours en croyant que c'est compris, et découvre le 9 janvier
// qu'il ne l'a jamais payé. Une fonction a donc QUATRE états.
//
// ⚠️ `null` n'est pas un cinquième état, c'est l'ABSENCE de sujet : une
// boulangerie n'aura jamais de prise de rendez-vous, même en Vendre. Afficher
// cette fonction grisée à un boulanger lui promettrait quelque chose qui
// n'arrivera pas, quel que soit son chèque. La catégorie tranche AVANT le
// forfait.

export const FONCTION_INCLUSE        = 'incluse'         // comprise dans son forfait
export const FONCTION_ESSAI_POSSIBLE = 'essai_possible'  // testable jusqu'au 8 janvier, pas activée
export const FONCTION_EN_ESSAI       = 'en_essai'        // il l'a activée pour l'essai
export const FONCTION_FERMEE         = 'fermee'          // hors forfait, période d'essai passée

// Rang d'un forfait dans l'échelle. Sert à ne jamais RÉTROGRADER quelqu'un par
// un essai : un commerçant en Vendre qui aurait un `essai_plan` à Communiquer
// garde Vendre.
function rangPlan(plan) {
  const i = PLANS.indexOf(resolvePlan(plan))
  return i < 0 ? -1 : i
}

// Le forfait que le commerçant a demandé à ESSAYER, s'il l'a demandé et si la
// période court encore. Rend null le reste du temps.
export function planEnEssai(commercant, maintenant = new Date()) {
  // Offre unique : il n'y a plus rien à essayer, tout est inclus.
  if (OFFRE_UNIQUE) return null
  const essai = resolvePlan(commercant?.essai_plan)
  if (!essai || !PLANS.includes(essai)) return null
  if (!degustationEnCours(commercant?.created_at, maintenant)) return null
  const choisi = resolvePlan(commercant?.plan) || 'exister'
  return rangPlan(essai) > rangPlan(choisi) ? essai : null
}

// L'essai est-il encore proposable à ce commerçant ? (période ouverte, et il
// n'a pas déjà tout.)
export function essaiProposable(commercant, maintenant = new Date()) {
  if (OFFRE_UNIQUE) return false
  if (!degustationEnCours(commercant?.created_at, maintenant)) return false
  const choisi = resolvePlan(commercant?.plan) || 'exister'
  return rangPlan(choisi) < PLANS.length - 1
}

// ─── REVENIR À SA FORMULE PENDANT L'ESSAI (Alex, 17/10) ─────────────────────
//
// ✅ « Il faut aussi que le commerçant puisse retourner vers sa formule
// d'origine. Celui-ci est venu en Communiquer, il a essayé Vendre, mais il
// veut rester en Communiquer, il ne sait pas. » L'essai se démarrait en un
// geste et ne s'arrêtait qu'avec le calendrier : celui qui hésite restait
// avec des fonctions dont il ne veut pas, et la peur de les voir facturer.
//
// ⚠️ ON N'ÉCRIT QUE `essai_plan`. Le forfait choisi (`plan`) ne bouge pas :
// c'est celui qu'il a demandé à l'inscription, et c'est lui que Stripe
// facture. Revenir, c'est seulement cesser d'essayer.
// ⚠️ ET CE N'EST PAS DÉFINITIF : tant que la période court, `essaiProposable`
// lui repropose l'essai. Il hésite, il a le droit d'hésiter dans les deux sens.
export function formuleDOrigine(commercant) {
  return resolvePlan(commercant?.plan) || 'exister'
}

export function peutRevenirASaFormule(commercant, maintenant = new Date()) {
  return planEnEssai(commercant, maintenant) !== null
}

// Le forfait RÉELLEMENT en vigueur. Le forfait choisi reste en base — c'est ce
// qui sera facturé — et ce dont le commerçant dispose s'en dérive.
//
// ⚠️ A BESOIN DE `created_at`. Toute requête qui lit `plan` pour décider d'un
// droit doit lire `created_at` avec, sans quoi la dégustation s'éteint en
// silence. C'est le défaut « colonne absente du select », déjà rencontré sept
// fois : le banc le vérifie route par route.
// ⚠️ L'HORLOGE SE PASSE EN ARGUMENT, ET CE N'EST PAS UN CONFORT DE BANC.
// `finEssai` ne peut jamais rendre une date antérieure au 9 janvier 2027 :
// sans horloge injectable, l'état « fermé » serait INTESTABLE aujourd'hui, et
// c'est justement le code qui va dormir quatre mois avant de s'allumer pour
// tout le monde le même matin. Le même argument sert à montrer à Alex son
// tableau de bord tel qu'il sera le 9 janvier, sans attendre janvier.
export function planEffectif(commercant, maintenant = new Date()) {
  // ✅ Offre unique (17/12) : le même palier pour tous, quel que soit `plan`.
  if (OFFRE_UNIQUE) return PALIER_OFFRE_UNIQUE
  return planEnEssai(commercant, maintenant) || resolvePlan(commercant?.plan) || 'exister'
}

// ─── LE VOLUME D'IA PENDANT L'ESSAI ─────────────────────────────────────────
//
// ⚠️ DÉCISION D'ALEX, 15/09 : « on garde le volume de Communiquer pour l'IA ».
// L'essai ouvre les FONCTIONS de Vendre, pas son modèle ni ses 200 textes par
// mois : Sonnet coûte ~3,30 € par commerçant au pire, Haiku ~0,15 €. Un
// commerçant en Exister qui a demandé l'essai monte donc au volume de
// Communiquer, et celui qui PAIE Vendre garde le sien.
//
// 🔴 ET SURTOUT PAS `planEffectif` ICI : il rendrait Vendre, donc Sonnet et
// 200 textes, à chaque commerçant en essai.
export const PLAN_IA_ESSAI_MAX = 'communiquer'

export function planIa(commercant, maintenant = new Date()) {
  const choisi = resolvePlan(commercant?.plan) || 'exister'
  // ✅ Offre unique (17/12) : l'IA est incluse pour tous. En attendant les
  // quotas décidés (Haiku 5.5, 30 rédactions et 3 lectures de carte par mois,
  // étape 7 du plan), chacun reçoit AU MOINS le volume de Communiquer (Haiku),
  // et ceux qui avaient choisi Vendre gardent le leur.
  // 🔴 TOUJOURS PAS `planEffectif` : il rendrait Sonnet et 200 textes à tous.
  if (OFFRE_UNIQUE) {
    return rangPlan(choisi) > rangPlan(PLAN_IA_ESSAI_MAX) ? choisi : PLAN_IA_ESSAI_MAX
  }
  const essai = planEnEssai(commercant, maintenant)
  if (!essai) return choisi
  const plafond = rangPlan(essai) > rangPlan(PLAN_IA_ESSAI_MAX) ? PLAN_IA_ESSAI_MAX : essai
  return rangPlan(plafond) > rangPlan(choisi) ? plafond : choisi
}

// Ce que le commerçant peut faire MAINTENANT. À préférer à canDo() partout où
// l'on tient un commerçant plutôt qu'une chaîne de caractères.
export function peut(commercant, feature, maintenant = new Date()) {
  return canDoAvecCategorie(planEffectif(commercant, maintenant), feature, commercant?.categorie)
}

// ─── LA COMMANDE EN LIGNE S'ÉTEINT (09/09) ──────────────────────────────────
//
// 🔴 ELLE NE S'ÉTEIGNAIT PAS, et c'était le seul module dans ce cas. La
// livraison, les rendez-vous, la fidélité et les bons cadeaux ont tous leur
// interrupteur ; la commande dépendait du seul forfait. Un restaurant qui ne
// fait pas de plats à emporter, un traiteur qui ne travaille que sur appel, une
// boucherie qui refuse le click and collect : tous se voyaient imposer un
// bouton « Commander » à expliquer à leurs clients.
//
// ⚠️ `!== false`, JAMAIS `=== true`. La colonne s'ajoute à la table AVANT
// d'exister dans la vue publique, et pendant ce temps-là elle vaut `undefined`
// chez chaque visiteur. Avec `=== true`, la commande en ligne disparaîtrait du
// parc entier le temps d'une migration, sans une seule erreur pour le dire.
// Une lecture manquante OUVRE, elle ne ferme pas.
export function commandeAllumee(commercant) {
  return commercant?.commande_actif !== false
}

// ─── UNE COMMANDE QUI PEUT ALLER JUSQU'AU BOUT (15/10) ──────────────────────
//
// 🔴 LE BISTROLOGUE (Alex, 15/10) : aucun créneau de retrait, des articles en
// vitrine, et pourtant « Commander à emporter » s'affichait. Le client
// remplissait un panier qui ne pouvait mener nulle part. Le forfait et
// l'interrupteur disent ce que le commerçant a le DROIT et l'ENVIE de faire ;
// cette règle dit si c'est POSSIBLE aujourd'hui.
//
// ⚠️ IL FAUT UN ARTICLE VENDU EN LIGNE (visible, pas en vitrine, avec un prix)
// et, en alimentaire, une façon de le recevoir : un créneau de retrait ou la
// livraison. Hors alimentaire, la boutique a son propre retrait (ou
// l'expédition) et ne dépend pas des créneaux : seul l'article compte.
// `alimentaire` : la réponse d'`isAlimentaire` (une catégorie absente compte
// comme alimentaire, comme partout ailleurs).
export function commandeRealisable({ alimentaire = true, articles = [], creneaux = [], livraisonDispo = false } = {}) {
  const enLigne = (Array.isArray(articles) ? articles : [])
    .some(a => a && a.actif !== false && a.est_vitrine !== true && Number(a.prix) > 0)
  if (!enLigne) return false
  if (!alimentaire) return true
  return (Array.isArray(creneaux) && creneaux.length > 0) || livraisonDispo === true
}

// L'état d'une fonction pour ce commerçant : incluse, prêtée, fermée — ou null
// quand elle est sans objet pour sa catégorie.
export function statutFonction(commercant, feature, maintenant = new Date()) {
  const categorie = commercant?.categorie
  // Même en payant le forfait le plus haut, cette fonction existe-t-elle pour
  // ce métier ? Sinon il n'y a rien à afficher, rien à vendre, rien à griser.
  if (!canDoAvecCategorie('vendre', feature, categorie)) return null

  // Offre unique : ce qu'il a en main, c'est le palier de tous.
  const choisi = OFFRE_UNIQUE ? planEffectif(commercant, maintenant) : (resolvePlan(commercant?.plan) || 'exister')
  if (canDoAvecCategorie(choisi, feature, categorie)) return FONCTION_INCLUSE

  // Il a demandé l'essai, et cette fonction en fait partie : il l'a en main,
  // et l'écran doit lui dire jusqu'à quand.
  const essai = planEnEssai(commercant, maintenant)
  if (essai && canDoAvecCategorie(essai, feature, categorie)) return FONCTION_EN_ESSAI

  // La période court encore : on la lui PROPOSE, sans rien allumer.
  if (degustationEnCours(commercant?.created_at, maintenant)) return FONCTION_ESSAI_POSSIBLE

  return FONCTION_FERMEE
}

// Le forfait à prendre pour GARDER cette fonction après la dégustation. Rend
// null si elle est déjà comprise, ou sans objet pour la catégorie.
// ⚠️ `planRequisPour` ignore la catégorie : on la repasse ici, sinon on
// proposerait Vendre à un boulanger pour une prise de rendez-vous.
export function planPourGarder(commercant, feature, maintenant = new Date()) {
  const etat = statutFonction(commercant, feature, maintenant)
  // Rien à proposer pour ce qui est déjà compris, ni pour ce qui est sans
  // objet dans le métier. Les trois autres états mènent tous au même endroit.
  if (etat === null || etat === FONCTION_INCLUSE) return null
  for (const plan of PLANS) {
    if (canDoAvecCategorie(plan, feature, commercant?.categorie)) return plan
  }
  return null
}

export function isService(commercant) {
  return commercant?.est_service === true
}

export function isVitrine(commercant) {
  return commercant?.categorie === 'vitrine'
}

export function isAlimentaire(commercant) {
  return !commercant?.categorie || commercant?.categorie === 'alimentaire'
}

export function isDetail(commercant) {
  return commercant?.categorie === 'detail'
}

// ─── Labels user-facing des catégories ──────────────────────────────────────
// Identifiants techniques DB : alimentaire / vitrine / detail / publique.
// Labels affichés côté UI (validé Alex 01/07/2026) :
//   • vitrine → « Service »  (l'identifiant DB reste 'vitrine' pour compat)
//   • detail  → « Détail »   (avec accent en UI, DB reste 'detail')
// Utiliser LABEL_CATEGORIE partout où on affiche la catégorie à un humain.
export const LABEL_CATEGORIE = {
  alimentaire: 'Alimentaire',
  vitrine:     'Service',
  detail:      'Détail',
  publique:    'Officiel',
}

export function labelCategorie(cat) {
  return LABEL_CATEGORIE[cat] || cat || '—'
}

// ─── Bandeau catégorie ──────────────────────────────────────────────────────
// Le dégradé qui coiffe une carte et une fiche. UN SEUL, le violet Yoppaa.
//
// 🔴 IL Y EN AVAIT TROIS JUSQU'AU 12/09 : violet pour l'alimentaire, VERT pour
// les services, ORANGE pour les boutiques. Deux problèmes, et Alex a tranché le
// second d'une phrase.
//
// Le premier était mesurable : le vert des services était `#10B981`, c'est-à-
// dire EXACTEMENT le vert qui dit « ouvert » sur la même carte, et l'orange des
// boutiques croisait celui d'une réservation urgente. Une couleur disait donc
// deux choses à trois centimètres d'intervalle.
//
// Le second était plus simple, et c'est lui qui a décidé : LE BANDEAU PORTE
// DÉJÀ LE MÉTIER EN CAPITALES. « BOULANGERIE », « COIFFURE · SOINS » se lisent
// sans effort. La couleur ne faisait que répéter le mot, en le payant d'une
// ambiguïté. En la retirant, le vert, l'ambre et l'orange ne disent plus qu'une
// chose : l'état du commerce.
//
// ⚠️ ET LE DÉGRADÉ S'ARRÊTE SUR LE MID, PAS SUR LE LIGHT. Les boutons de
// partage et de favori ont emménagé à DROITE du bandeau le même jour : sur
// l'ancien `#C4A0F4`, un dessin blanc ne valait que 2,2 pour 1 quand il en faut
// 3. Sur `#9660E0` il est à 4,2. La fin du dégradé n'est donc pas un choix
// esthétique, c'est ce qui rend les deux boutons visibles.
//
// La signature reste paramétrée par commerçant pour que les appelants n'aient
// pas à changer, et pour qu'un code couleur par famille reste possible un jour
// sans toucher à leurs appels.
export function bandeauCategorie(_commercant) {
  return 'linear-gradient(90deg, #1A0840 0%, #6B35C4 60%, #9660E0 100%)'
}

// Plans disponibles selon la catégorie au signup.
//   • alimentaire / vitrine / detail → ['exister', 'communiquer', 'vendre']
//   • publique → [] : la catégorie n'existe plus (09/08). Une fiche déjà créée
//     avec cette catégorie ne doit proposer AUCUN plan, pas retomber sur le
//     gratuit, sinon elle se remettrait à vivre par la bande.
export function plansDispoPourCategorie(categorie) {
  if (categorie === 'publique' || categorie === 'public') return []
  if (['alimentaire', 'vitrine', 'detail'].includes(categorie)) {
    return ['exister', 'communiquer', 'vendre']
  }
  return ['exister']
}

// Plus petit plan qui débloque une feature (utile pour les CTA upgrade).
export function planRequisPour(feature) {
  for (const plan of PLANS) {
    if (PLAN_FEATURES[plan]?.[feature]) return plan
  }
  return null
}

// ─── Helper Pills statut ────────────────────────────────────────────────────
// UNE SEULE RÈGLE : les pastilles disent ce que le client PEUT FAIRE ici,
// jamais ce qui manque.
//
// Refonte du 03/08. L'ancienne version affichait cinq pastilles fixes dont les
// inactives en gris, avec pour intention assumée d'exercer une « pression
// sociale » sur le commerçant. Concrètement, elle exposait au public les
// fonctions qu'il ne payait pas : un habitant n'y lisait pas un abonnement,
// il y lisait que sa boulangerie valait moins que la voisine. C'est contraire
// au principe selon lequel personne n'est trop petit, et le levier commercial
// est désormais porté par le signal en bas de fiche et par le tableau de bord
// du commerçant, pas par sa vitrine.
//
// Conséquences : plus de pastille grise, plus de « EN LIGNE » toujours vraie,
// et un nombre variable de pastilles. Un commerce en formule Exister n'en a
// aucune, ce qui est honnête : sa fiche montre ses horaires, ses photos et son
// itinéraire, exactement ce qu'il a choisi.
//
// DEAL et ACTU dépendent de l'ÉTAT RÉEL, pas de la formule : annoncer un deal
// du jour alors qu'aucun n'est en cours serait mensonger.
export function getPillsStatut(commercant, { dealActif = false, actuActive = false, maintenant = new Date() } = {}) {
  // Le plan Public a été retiré de la V1 : aucune pastille à afficher.
  if (isService(commercant)) return []

  // 🔴 LE FORFAIT EFFECTIF, PAS LA COLONNE (15/09). Les pastilles lisaient
  // `commercant.plan` : un commerçant EN ESSAI de Vendre allumait ses bons
  // cadeaux, son tableau de bord les montrait, et sa fiche publique n'en disait
  // rien. Les deux listes qui appellent cette fonction chargent la vue entière,
  // `essai_plan` et `created_at` compris.
  // ⚠️ `planEffectif` NE PEUT QU'ÉLARGIR : sans ces deux colonnes, il retombe
  // sur le forfait choisi, exactement comme avant.
  const plan = planEffectif(commercant, maintenant)
  const categorie = commercant?.categorie || 'alimentaire'
  const pills = []

  // 1) Ce qui se passe maintenant, avec son point qui pulse.
  if (canDo(plan, 'deals') && dealActif) {
    pills.push({ key: 'deal', label: 'Deal du jour', live: true })
  }
  if (canDo(plan, 'actus_illimitees') && actuActive) {
    pills.push({ key: 'actu', label: 'Actu', live: true })
  }

  // 2) Ce que le client peut faire, selon la catégorie du commerce.
  if (isVitrine(commercant)) {
    if (canDoAvecCategorie(plan, 'rdv', categorie) && commercant?.rdv_actif === true) {
      pills.push({ key: 'rdv', label: 'Rendez-vous' })
    }
    // Une vitrine en formule Vendre peut aussi vendre ses produits au salon.
    if (canDo(plan, 'commande') && commandeAllumee(commercant)) pills.push({ key: 'commande', label: 'Commander' })
  } else if (isDetail(commercant)) {
    // La réservation de produit n'existe pas encore : ne rien promettre.
    if (canDo(plan, 'commande') && commandeAllumee(commercant)) pills.push({ key: 'commande', label: 'Commander' })
  } else {
    if (canDoAvecCategorie(plan, 'commande', categorie) && commandeAllumee(commercant)) {
      pills.push({ key: 'commande', label: 'Commander' })
    }
    if (canDoAvecCategorie(plan, 'livraison', categorie) && commercant?.livraison_actif === true) {
      pills.push({ key: 'livraison', label: 'Livraison' })
    }
    // 🔴 ET LA TABLE (09/09). `reservation_table` vivait dans cette matrice
    // sans que personne la lise. Un restaurant garde sa carte à emporter ET
    // réserve ses tables : ce sont deux pastilles, pas un choix.
    //
    // ⚠️ `rdv_actif` est l'interrupteur des deux métiers, volontairement.
    if (canDoAvecCategorie(plan, 'reservation_table', categorie) && commercant?.rdv_actif === true) {
      pills.push({ key: 'table', label: 'Réserver une table' })
    }
  }

  // 3) Ce qui fidélise, pour les trois segments et sur le MÊME réglage.
  // L'ancienne version lisait rdv_fidelite_actif en vitrine, une colonne
  // héritée de l'ancienne fidélité des rendez-vous : un salon qui activait sa
  // carte gardait une pastille éteinte. Le détail, lui, n'interrogeait aucun
  // réglage et s'allumait même fidélité coupée. Et l'alimentaire n'avait pas
  // de pastille du tout. Le seul réglage qui fait foi est fidelite_actif.
  if (canDo(plan, 'fidelite') && commercant?.fidelite_actif === true) {
    pills.push({ key: 'fidelite', label: 'Fidélité' })
  }
  if (canDo(plan, 'bons_cadeaux') && commercant?.bons_cadeaux_actif === true) {
    pills.push({ key: 'bons', label: libelleBon(commercant?.categorie, { pluriel: true, majuscule: true }) })
  }

  return pills
}
