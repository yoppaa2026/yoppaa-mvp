// ═══════════════════════════════════════════════════════════════════════════
// lib/stripe-billing.js
//
// Helpers Stripe Billing pour les 4 paliers Yoppaa :
//   - exister     (gratuit, pas de Stripe)
//   - communiquer (19,90€/mois, Stripe Subscription)
//   - vendre      (39 € HTVA/mois depuis le 17/12, Stripe Subscription)
//   - public      (gratuit à vie, pas de Stripe)
//
// Modes Test/Live :
//   La clé STRIPE_SECRET_KEY commence par 'sk_test_' → mode Test → utilise STRIPE_PRICE_*_TEST
//   Sinon → mode Live → utilise STRIPE_PRICE_*_LIVE
//
// Pattern utilisé : helpers lazy-init côté server-side uniquement. À ne JAMAIS
// importer côté client (besoin de la STRIPE_SECRET_KEY).
// ═══════════════════════════════════════════════════════════════════════════

import { requireStripe } from './stripe'
// ⚠️ UNE SEULE FAÇON DE DIRE « C'EST LA MÊME ADRESSE », partagée avec l'écran
// qui change l'email. Deux comparaisons écrites séparément finissent toujours
// par diverger sur la casse ou les espaces, et ici la divergence voudrait dire
// « on pousse chez Stripe alors que rien n'a changé », ou l'inverse.
import { memeEmail } from './messages-auth'

// ─── L'OFFRE DE LANCEMENT (decision Alex du 20/08/2026) ──────────────────────
// La regle vit dans lib/lancement.js, et NULLE PART AILLEURS :
//
//     L'essai se termine au plus tard entre le 8 janvier 2027 et 30 jours
//     apres l'inscription.
//
// Ce fichier ne fait que la traduire en timestamp Stripe. Le texte affiche au
// commercant et l'argent preleve descendent ainsi de la MEME fonction : ils ne
// peuvent pas diverger.
//
// ⚠️ Remplace l'ancienne regle du retroplanning (trial differe au 01/09) : plus
// de « LAUNCH_DATE + 30j », plus de compteur par commercant.
import { finEssai, finDegustation, estRegimeLancement, ESSAI_JOURS_MINIMUM } from './lancement'
import { modePlateforme, MODE_TEST } from './stripe-mode'

// Retourne le timestamp Unix Stripe (secondes) auquel le trial doit se TERMINER.
// `trialDays` est le PLANCHER, pas la duree : c'est le minimum garanti a qui
// s'inscrit trop tard pour profiter de la gratuite de lancement.
//
// Returns: timestamp Unix en secondes (Stripe).
export function calculerTrialEnd(trialDays = ESSAI_JOURS_MINIMUM, inscriptionLe = new Date()) {
  return Math.floor(finEssai(inscriptionLe, { joursMinimum: trialDays }).getTime() / 1000)
}

// 🔴 LA FIN D'ESSAI D'UN COMMERÇANT, COMPTÉE DEPUIS SON INSCRIPTION (14/10).
//
// Les deux voies de création comptaient depuis MAINTENANT (le jour de la
// validation, ou celui du passage à une formule payante) avec « 30 » écrit en
// dur chez leurs appelants. Tant que la constante du 8 janvier l'emportait,
// personne ne pouvait le voir. Mais les CGU disent « après la création du
// compte », le tableau de bord et la dégustation comptent depuis `created_at`,
// et le jour où le plancher est passé à 100 jours, Stripe aurait facturé à une
// autre date que celle affichée au commerçant.
//
// Rend null quand l'essai est déjà fini (ou finit avant `margeMs`) : un
// commerçant qui passe en Vendre six mois après son inscription n'a plus
// d'essai, il paie. Checkout refuse un `trial_end` à moins de 48 heures.
//
// ⚠️ SANS DATE D'INSCRIPTION, ON REFUSE, ON N'INVENTE PAS. Une date absente
// vient presque toujours d'une colonne oubliée dans un `select` : compter
// depuis aujourd'hui offrirait des jours que la dégustation ne donne pas.
//
// ✅ 17/12 (brief v4, question 8) : l'essai de Vendre CHOISI À L'INSCRIPTION
// compte ses 30 jours depuis la VALIDATION du dossier, c'est-à-dire depuis
// `maintenant` quand cette fonction est appelée par la validation KYB (qui
// crée l'abonnement). Une validation lente ne mange plus l'essai. Le régime de
// lancement (1er mars) et les 100 jours des CGU d'octobre restent des
// planchers : `finEssai` prend le plus tard.
export function trialEndCommercant(commercant, { maintenant = new Date(), margeMs = 0 } = {}) {
  const inscription = commercant?.created_at ? new Date(commercant.created_at) : null
  if (!inscription || Number.isNaN(inscription.getTime())) {
    throw new Error('Date d’inscription du commerçant absente : fin d’essai incalculable')
  }
  const fin = finEssai(inscription, { depart: maintenant })
  if (fin.getTime() - new Date(maintenant).getTime() <= margeMs) return null
  return Math.floor(fin.getTime() / 1000)
}

// ✅ 17/12 (brief v4) : PASSER D'EXISTER À VENDRE PLUS TARD, c'est payer dès
// le premier mois. Sauf pour un compte du régime de lancement (gratuit jusqu'au
// 28 février, quelle que soit sa formule) ou encore couvert par les 100 jours
// des CGU d'octobre : son essai court jusqu'à la fin de SA dégustation, jamais
// au-delà. Rend null quand il n'a pas (ou plus) d'essai.
export function trialEndPassageVendre(commercant, { maintenant = new Date(), margeMs = 0 } = {}) {
  const inscription = commercant?.created_at ? new Date(commercant.created_at) : null
  if (!inscription || Number.isNaN(inscription.getTime())) {
    throw new Error('Date d’inscription du commerçant absente : fin d’essai incalculable')
  }
  const fin = finDegustation(inscription)
  if (!fin) return null
  if (fin.getTime() - new Date(maintenant).getTime() <= margeMs) return null
  return Math.floor(fin.getTime() / 1000)
}

// Checkout exige un `trial_end` à plus de 48 heures.
const MARGE_TRIAL_CHECKOUT_MS = 48 * 60 * 60 * 1000

// Retourne true si le commercant beneficie encore du regime de lancement,
// c'est-a-dire s'il touche PLUS que l'essai normal. Utile pour afficher des
// messages contextuels cote dashboard.
export function isTrialDiffereActif(inscriptionLe = new Date()) {
  return estRegimeLancement(inscriptionLe)
}

// Détecte le mode (Test/Live) depuis la clé Stripe.
//
// 🔴 SANS CLÉ, CETTE FONCTION RÉPOND « LIVE ». C'est une absence d'information
// déguisée en verdict, et `verif:mode-stripe` la nomme depuis le 17/09. Elle
// survit pour le webhook, qui s'en sert à choisir l'ORDRE d'essai de ses deux
// secrets : là, se tromper ne coûte rien puisqu'il essaie l'autre ensuite.
// ⚠️ TOUT CE QUI CHOISIT UN OBJET STRIPE PASSE PAR `suffixeMonde()`, jamais par
// elle : s'y tromper de monde choisirait un tarif de production.
export function isStripeTestMode() {
  const key = process.env.STRIPE_SECRET_KEY || ''
  return key.startsWith('sk_test_')
}

// Le suffixe des variables d'environnement qui nomment un objet Stripe (un
// Price, un TaxRate) : `TEST` ou `LIVE`, selon le monde de la clé.
//
// ⚠️ PAS DE CLÉ, PAS DE VERDICT. `modePlateforme()` rend `null` au lieu de
// deviner, et on lève plutôt que de choisir. Mieux vaut refuser une
// souscription que d'en encaisser une sur les objets du mauvais monde.
function suffixeMonde() {
  const mode = modePlateforme()
  if (!mode) {
    throw new Error('Configuration Stripe incomplète : STRIPE_SECRET_KEY manquante ou non reconnue')
  }
  return mode === MODE_TEST ? 'TEST' : 'LIVE'
}

// Retourne le price_id Stripe pour un plan donné, en sélectionnant
// automatiquement la version Test ou Live selon la clé.
// Throw si la variable d'env correspondante manque (config incomplète).
export function getStripePriceId(plan) {
  const suffix = suffixeMonde()
  const map = {
    communiquer: `STRIPE_PRICE_COMMUNIQUER_${suffix}`,
    vendre:      `STRIPE_PRICE_VENDRE_${suffix}`,
  }
  const envKey = map[plan]
  if (!envKey) return null  // exister et public n'ont pas de price (gratuits)
  const priceId = process.env[envKey]
  if (!priceId) {
    throw new Error(`Configuration Stripe incomplète : variable d'environnement ${envKey} manquante`)
  }
  return priceId
}

// ─── LA TVA BELGE SUR L'ABONNEMENT (décision d'Alex du 20/09) ───────────────
// 🔴 `tax_id_collection` NE FACTURE AUCUNE TVA. Il ne fait que NOTER le numéro
// du client sur la facture, et il était seul : Stripe prélevait le montant nu,
// alors que la page d'abonnement promettait noir sur blanc que « la TVA
// applicable sera ajoutée au moment du paiement ». Une promesse écrite que rien
// n'honorait, et 17,4 % de la recette d'abonnement perdus.
//
// C'est `default_tax_rates` qui la calcule. La doc Stripe le dit dans les mêmes
// termes pour les deux voies, Checkout et `subscriptions.create` : « Invoices
// created will have their default_tax_rates populated from the subscription. »
// Le taux se pose donc UNE fois, à la souscription, et les renouvellements en
// héritent tout seuls.
//
// ⚠️ UN TAXRATE EST UN OBJET STRIPE, avec son monde comme un Price : celui de
// test ne vaut rien en production. Son identifiant se lit dans l'environnement,
// exactement comme les Price, et on lève s'il manque. Encaisser un abonnement
// sans TVA coûte plus cher que de refuser une souscription.
//
// ⚠️ LE TAUX LUI-MÊME N'EST PAS ICI, il vit dans l'objet Stripe, et
// `TVA_ABONNEMENT_POURCENT` (lib/plans.js) n'en est que le miroir affiché.
// `npm run controle:tva`, lancé par Alex, confronte les deux.
export function getStripeTaxRateId() {
  const envKey = `STRIPE_TAX_RATE_BE_${suffixeMonde()}`
  const taxRateId = process.env[envKey]
  if (!taxRateId) {
    throw new Error(`Configuration Stripe incomplète : variable d'environnement ${envKey} manquante`)
  }
  return taxRateId
}

// ─── Packs SMS de fidélité (B.6 étape 6) ────────────────────────────────────
// Achat ponctuel, sur le compte PLATEFORME (c'est Yoppaa qui revend les SMS au
// commerçant, contrairement aux commandes qui vont en Direct Charge chez lui).
// Les montants vivent dans lib/packs-sms.js (fichier pur, partagé avec le
// dashboard) ; ici on ne résout que le Price Stripe correspondant.
export function getStripePriceIdSmsPack(pack) {
  const suffix = suffixeMonde()
  const envKey = `STRIPE_PRICE_SMS${pack}_${suffix}`
  const priceId = process.env[envKey]
  if (!priceId) {
    throw new Error(`Configuration Stripe incomplète : variable d'environnement ${envKey} manquante`)
  }
  return priceId
}

// ─── Boutique Yoppaa : accompagnement sur place et matériel ─────────────────
// Même logique que les packs SMS : c'est Yoppaa qui vend, donc compte
// PLATEFORME. Le suffixe vient de lib/produits-boutique.js (SUCCESS_PACK,
// KIT_PRO, KIT_LIGHT, ROULEAU).
//
// 🔴 CE COMMENTAIRE AFFIRMAIT QUE LA TVA ÉTAIT « portée par le Price Stripe ».
// C'était faux, et c'est ce qui a fait passer le défaut inaperçu des deux côtés
// (corrigé le 20/09). La TVA se pose en `tax_rates` sur la ligne de commande,
// dans la route de Checkout, jamais par le Price seul.
export function getStripePriceIdProduitBoutique(envKeySuffix) {
  const suffix = suffixeMonde()
  const envKey = `STRIPE_PRICE_${envKeySuffix}_${suffix}`
  const priceId = process.env[envKey]
  if (!priceId) {
    throw new Error(`Configuration Stripe incomplète : variable d'environnement ${envKey} manquante`)
  }
  return priceId
}

// 🔴 STRIPE GARDE SA PROPRE COPIE DE L'EMAIL, ET ELLE NE SUIT PAS TOUTE SEULE.
//
// Le Customer est créé une fois avec `commercant.email`, et plus rien ne
// remonte. `/api/dashboard/facturation` poussait déjà le nom, l'adresse et les
// métadonnées : l'email avait été oublié. Tant que personne ne pouvait changer
// son email, ça ne se voyait pas. Depuis le 23/09 il le peut, et sans cette
// fonction sa facture porterait l'ancienne adresse, pour toujours, exactement
// comme l'adresse postale avant le 22/09.
//
// 🔴 ELLE NE PEUT JAMAIS FAIRE ÉCHOUER CE QUI L'APPELLE. Elle est branchée sur
// le chemin d'un paiement : une exception ici casserait un encaissement pour
// une question d'adresse email. Elle capture tout, journalise, et rend un état.
//
// ⚠️ ELLE N'APPELLE STRIPE QUE SI C'EST NÉCESSAIRE : avec un customer déjà en
// main, elle compare sans un seul appel réseau, et ne pousse que si ça diffère.
//
// Rend : 'sans objet' | 'à jour' | 'poussé' | 'en retard'.
export async function synchroniserEmailCustomer(commercant, customerConnu = null) {
  // ⚠️ PAS DE CUSTOMER, PAS D'ERREUR. Un commerçant sans abonnement n'a rien
  // chez Stripe : son Customer naîtra plus tard avec la bonne adresse.
  if (!commercant?.stripe_customer_id || !commercant?.email) return 'sans objet'
  try {
    // 🔴 ON NE RÉCLAME STRIPE QU'AU MOMENT DE S'EN SERVIR. Première version :
    // `requireStripe()` en tête de fonction. Elle LÈVE quand la clé manque,
    // donc même le cas « rien à faire, l'email est déjà bon » partait dans le
    // gestionnaire d'erreur et rendait « en retard ». Deux gardes du banc ont
    // rougi là-dessus : un chemin qui n'a besoin de rien ne doit rien exiger.
    let customer = customerConnu
    if (!customer || customer.id !== commercant.stripe_customer_id) {
      customer = await requireStripe().customers.retrieve(commercant.stripe_customer_id)
    }
    if (!customer || customer.deleted) return 'sans objet'
    if (memeEmail(customer.email, commercant.email)) return 'à jour'
    await requireStripe().customers.update(commercant.stripe_customer_id, { email: commercant.email })
    return 'poussé'
  } catch (e) {
    // 🔴 ON LE DIT, ON NE LÈVE PAS. Un silence ici recréerait le défaut qu'on
    // vient de fermer : la base à jour, Stripe en retard, et personne au
    // courant jusqu'à la facture.
    console.error('[stripe-billing] email non poussé chez Stripe', {
      commercantId: commercant?.id,
      message: e?.message || String(e),
    })
    return 'en retard'
  }
}

// Crée ou récupère le Stripe Customer lié au commerçant.
// Met à jour commercants.stripe_customer_id en DB si nouveau customer créé.
export async function getOrCreateStripeCustomer(commercant, supabaseAdmin) {
  if (!commercant?.id) throw new Error('Commercant valide requis')
  if (!supabaseAdmin) throw new Error('Client Supabase admin requis')
  const stripe = requireStripe()

  // Customer déjà lié : on essaye de le récupérer
  if (commercant.stripe_customer_id) {
    try {
      const customer = await stripe.customers.retrieve(commercant.stripe_customer_id)
      if (customer && !customer.deleted) {
        // ⚠️ LE CUSTOMER EST DÉJÀ EN MAIN : la comparaison ne coûte aucun appel,
        // et on ne pousse que si l'email a bougé. C'est le passage obligé de
        // tous les chemins d'achat, donc le meilleur endroit pour rattraper un
        // changement d'email fait entre-temps.
        await synchroniserEmailCustomer(commercant, customer)
        return customer
      }
    } catch (e) {
      console.warn('[stripe-billing] Customer Stripe introuvable, on en crée un nouveau', {
        commercantId: commercant.id,
        oldCustomerId: commercant.stripe_customer_id,
      })
    }
  }

  // Création du Customer Stripe
  const customer = await stripe.customers.create({
    email: commercant.email || undefined,
    name: commercant.nom || undefined,
    phone: commercant.telephone || undefined,
    metadata: {
      yoppaa_commercant_id: commercant.id,
      ...(commercant.bce ? { yoppaa_bce: commercant.bce } : {}),
    },
    address: commercant.adresse ? {
      line1: commercant.adresse,
      country: 'BE',
    } : undefined,
    preferred_locales: ['fr'],
  })

  // Persiste l'id dans la DB
  const { error: errUpdate } = await supabaseAdmin
    .from('commercants')
    .update({ stripe_customer_id: customer.id })
    .eq('id', commercant.id)

  if (errUpdate) {
    console.error('[stripe-billing] échec persistance stripe_customer_id', { commercantId: commercant.id, errUpdate })
    // On laisse passer : on a quand même un customer Stripe utilisable
  }

  return customer
}

// Crée une Stripe Checkout Session pour upgrader vers Communiquer ou Vendre.
// L'essai gratuit est celui du commerçant, compté depuis son inscription
// (`trialEndCommercant`), et aucun appelant ne choisit sa durée.
//
// Returns: la Checkout Session Stripe (utiliser .url pour redirect côté client).
export async function createCheckoutSession({
  commercant,
  targetPlan,
  returnUrl,
  cancelUrl,
  supabaseAdmin,
}) {
  if (!['communiquer', 'vendre'].includes(targetPlan)) {
    throw new Error(`targetPlan invalide : ${targetPlan} (attendu communiquer ou vendre)`)
  }
  const stripe = requireStripe()
  const priceId = getStripePriceId(targetPlan)
  const customer = await getOrCreateStripeCustomer(commercant, supabaseAdmin)

  // L'essai d'un passage à Vendre depuis le tableau de bord : seulement la fin
  // de SA dégustation (régime de lancement ou 100 jours des CGU d'octobre), et
  // rien après (17/12 : « un commerçant qui passe d'Exister à Vendre plus tard
  // paie dès le premier mois »). On envoie un trial_end (timestamp ABSOLU) et
  // non un trial_period_days, sinon Stripe recompterait a partir du paiement.
  const trialEnd = trialEndPassageVendre(commercant, { margeMs: MARGE_TRIAL_CHECKOUT_MS })
  const subData = {
    metadata: {
      yoppaa_commercant_id: commercant.id,
      yoppaa_target_plan: targetPlan,
    },
    // La TVA belge, posée sur l'abonnement lui-même : les factures de
    // renouvellement en héritent, sans que personne n'ait à y repenser.
    default_tax_rates: [getStripeTaxRateId()],
  }
  if (trialEnd) {
    subData.trial_end = trialEnd
  }
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customer.id,
    line_items: [{ price: priceId, quantity: 1 }],
    subscription_data: subData,
    success_url: `${returnUrl}?stripe_checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url:  `${cancelUrl}?stripe_checkout=canceled`,
    allow_promotion_codes: true,
    billing_address_collection: 'required',
    // 🔴 AUCUNE CARTE DEMANDEE, DECISION D'ALEX DU 21/09. En mode abonnement,
    // Stripe collecte un moyen de paiement PAR DEFAUT, essai ou pas : monter en
    // Vendre depuis le tableau de bord demandait donc une carte, alors que la
    // meme montee a l'inscription n'en demande aucune (`creerSubscriptionAuto-
    // matique` pose `payment_behavior: 'default_incomplete'`). Les commercants
    // choisissaient Exister « par prudence », et c'est justement a eux qu'on
    // reclamait ensuite une carte. `if_required` supprime l'etape tant que
    // l'essai couvre toute la periode.
    //
    // ⚠️ LE REVERS EST ASSUME, ET IL SE PAIE LE 9 JANVIER : presque personne
    // n'aura de moyen de paiement enregistre, le premier prelevement echouera
    // en masse, et `cron/billing-relances` basculera ces comptes en Exister
    // apres ses trois relances. On echange de la conversion en janvier contre
    // de l'usage maintenant. Ce n'est PAS un defaut a corriger discretement :
    // le rappel de carte dans « Mon compte » et les relances sont ce qui tient
    // cette decision debout.
    //
    // ⚠️ L'ADRESSE, ELLE, RESTE EXIGEE : une facture belge doit porter
    // l'adresse du client. Ce n'est pas une carte, ca n'engage a rien.
    payment_method_collection: 'if_required',
    tax_id_collection: { enabled: true }, // permet au commerçant B2B de saisir son n° TVA
    // Requis par Stripe quand on active tax_id_collection sur un Customer existant :
    // autorise Checkout à mettre à jour name + address sur le Customer en fonction
    // de ce que le commerçant saisit dans le formulaire.
    customer_update: { name: 'auto', address: 'auto' },
    locale: 'fr',
    metadata: {
      yoppaa_commercant_id: commercant.id,
      yoppaa_target_plan: targetPlan,
    },
  })

  return session
}

// Cree une Stripe Subscription en API (sans Checkout interactif) au moment
// ou Yoppaa VALIDE le KYB d'un commercant payant.
//
// Logique : le commercant ne peut pas payer tant qu'il n'a pas saisi de carte,
// donc on cree la Subscription avec collection_method='charge_automatically' et
// trial_end = finEssai() (offre de lancement). Stripe accepte des
// trials longs (plusieurs mois). Le commercant peut ajouter sa carte plus tard
// via le Customer Portal, ou ignorer : a la fin du trial, Stripe tente le
// paiement -> si echec, le cron billing-relances bascule sur Exister.
//
// Returns: { subscription, customer, deferred (bool) }
//
// Side-effects DB (noms de colonnes existants, cf. webhook stripe/billing) :
// - commercants.stripe_customer_id (via getOrCreateStripeCustomer)
// - commercants.stripe_subscription_id (mis a jour ici)
// - commercants.subscription_status (ici, miroir Stripe.status)
// - commercants.subscription_trial_end (ici, miroir Stripe.trial_end ISO)
export async function creerSubscriptionAutomatique({
  commercant,
  targetPlan,
  supabaseAdmin,
}) {
  if (!['communiquer', 'vendre'].includes(targetPlan)) {
    throw new Error(`targetPlan invalide : ${targetPlan} (attendu communiquer ou vendre)`)
  }
  // Calculée AVANT tout appel Stripe : sans date d'inscription, on refuse
  // sans avoir créé de client à moitié.
  const trialEndUnix = trialEndCommercant(commercant)
  const stripe = requireStripe()
  const priceId = getStripePriceId(targetPlan)
  const customer = await getOrCreateStripeCustomer(commercant, supabaseAdmin)

  const tvaBelge = getStripeTaxRateId()
  const deferred = isTrialDiffereActif(new Date(commercant.created_at))

  // Cree la Subscription. payment_behavior='default_incomplete' permet d'attendre
  // que le commercant ajoute sa carte sans bloquer la creation (le trial gere
  // l'absence de payment method pendant la periode d'essai).
  const subscription = await stripe.subscriptions.create({
    customer: customer.id,
    items: [{ price: priceId }],
    // Depuis le 17/12 l'essai compte depuis la validation : il ne peut plus
    // être fini ici. La garde reste pour un appel hors validation.
    ...(trialEndUnix ? { trial_end: trialEndUnix } : {}),
    // 🔴 CETTE VOIE-CI EST CELLE DES CINQ PREMIERS COMMERÇANTS. Elle ne passe
    // par aucun formulaire Checkout, donc rien n'y rattraperait une TVA
    // oubliée : c'est ici qu'elle manquait le plus.
    default_tax_rates: [tvaBelge],
    // Si pas de carte a la fin du trial -> Stripe tente paiement -> echec ->
    // webhook customer.subscription.updated avec status=past_due -> cron
    // billing-relances prend le relais (J+1, J+4, J+7 puis bascule Exister).
    payment_behavior: 'default_incomplete',
    payment_settings: {
      save_default_payment_method: 'on_subscription',
    },
    expand: ['latest_invoice.payment_intent'],
    metadata: {
      yoppaa_commercant_id: commercant.id,
      yoppaa_target_plan: targetPlan,
      yoppaa_trial_deferred: deferred ? 'true' : 'false',
    },
    collection_method: 'charge_automatically',
  })

  // Persiste les ids et le trial_end miroir en DB (evite des appels Stripe en
  // lecture, permet aux requetes SQL d'afficher la date directement). Noms de
  // colonnes alignes avec ceux du webhook stripe/billing existant.
  const updates = {
    stripe_customer_id: customer.id,
    stripe_subscription_id: subscription.id,
    subscription_status: subscription.status,
    subscription_trial_end: trialEndUnix ? new Date(trialEndUnix * 1000).toISOString() : null,
  }
  const { error: errUpdate } = await supabaseAdmin
    .from('commercants')
    .update(updates)
    .eq('id', commercant.id)

  if (errUpdate) {
    console.error('[stripe-billing] echec persistance subscription apres KYB valide', {
      commercantId: commercant.id,
      subscriptionId: subscription.id,
      errUpdate,
    })
  }

  return { subscription, customer, deferred }
}

// Crée une Stripe Customer Portal Session pour que le commerçant gère son
// abonnement (changer plan, mettre à jour CB, résilier).
export async function createCustomerPortalSession({ commercant, returnUrl }) {
  if (!commercant?.stripe_customer_id) {
    throw new Error('Le commerçant n\'a pas de Stripe Customer (aucun abonnement passé)')
  }
  const stripe = requireStripe()

  const session = await stripe.billingPortal.sessions.create({
    customer: commercant.stripe_customer_id,
    return_url: returnUrl,
    locale: 'fr',
  })

  return session
}
