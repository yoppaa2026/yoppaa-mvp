// ─── ESSAI DE LA FACTURE MENSUELLE, EN MODE TEST SEULEMENT (17/12) ──────────
//
// ✅ BRIEF « Décision : l'offre unique Yoppaa Pro » (Alex, 17/12) : avant tout
// code, confirmer chez Stripe, AVEC UN VRAI CLIENT EN MODE TEST :
//   1. l'enregistrement d'un moyen de paiement sans rien payer (domiciliation
//      SEPA ou carte) ;
//   2. Bancontact transformé en domiciliation SEPA pour les mois suivants ;
//   3. une facture ponctuelle de 39 € HTVA + TVA 21 % = 47,19 €, prélevée sur
//      le moyen enregistré, ou payée par lien (page de facture Stripe) ;
//   4. l'idempotence : relancer la même facture du même mois ne crée RIEN.
//
// 🔴 CE QUE LA DOC STRIPE DIT DÉJÀ, ET QUE CET ESSAI VÉRIFIE :
// Checkout en mode « setup » (enregistrer sans payer) n'accepte PAS Bancontact.
// Il accepte la domiciliation SEPA (IBAN) et la carte. Bancontact ne devient une
// domiciliation SEPA qu'à l'occasion d'un VRAI paiement, avec
// `setup_future_usage: 'off_session'` (`--bancontact` ci-dessous).
//
// 🔴 MODE TEST SEULEMENT. Le script refuse de tourner avec une clé réelle.
// Aucune donnée personnelle : le client d'essai s'appelle « Essai facture
// mensuelle Yoppaa », avec une adresse en example.com. Aucune lecture de la base.
//
// UTILISATION (à lancer par Alex, jamais par l'assistant) :
//
//   npm run stripe:essai-facture -- --client
//        → crée le client d'essai et une page Stripe « enregistrer un moyen de
//          paiement » (IBAN ou carte). Affiche cus_… et l'adresse à ouvrir.
//          IBAN de test qui réussit : BE62510007547061 ; carte : 4242 4242 4242 4242.
//
//   npm run stripe:essai-facture -- --bancontact cus_xxx
//        → une page Stripe de paiement Bancontact de 47,19 €, qui ENREGISTRE
//          la domiciliation SEPA générée. Payer avec « Authorize » sur la page
//          de test de Bancontact.
//
//   npm run stripe:essai-facture -- --etat cus_xxx
//        → les moyens de paiement enregistrés et les factures du client.
//
//   npm run stripe:essai-facture -- --facture cus_xxx [--mois 2027-03]
//        → la facture « mois au-delà du seuil », prélevée sur le moyen enregistré.
//          À RELANCER une seconde fois : elle doit répondre « déjà émise ».
//
//   npm run stripe:essai-facture -- --facture cus_xxx --lien [--mois 2027-04]
//        → la même facture, SANS prélèvement : payable par lien sous 14 jours
//          (Bancontact, carte). Affiche l'adresse de la page de facture.

import { stripe } from '@/lib/stripe'
import { modePlateforme, MODE_TEST } from '@/lib/stripe-mode'
import { getStripeTaxRateId } from '@/lib/stripe-billing'

const MONTANT_HTVA_CENTIMES = 3900
const RETOUR = 'https://test.yoppaa.app/?essai_facture='

function arg(nom) {
  const i = process.argv.indexOf(nom)
  if (i < 0) return null
  const v = process.argv[i + 1]
  return v && !v.startsWith('--') ? v : true
}

function stop(message) {
  console.error(`\n⛔ ${message}\n`)
  process.exit(1)
}

if (!stripe) stop('Aucune clé Stripe dans .env.local.')
if (modePlateforme() !== MODE_TEST) stop('Clé réelle détectée : cet essai ne tourne QU\'EN MODE TEST.')

function client(valeur) {
  if (typeof valeur !== 'string' || !valeur.startsWith('cus_')) stop('Donne l\'identifiant du client d\'essai (cus_…), affiché par --client.')
  return valeur
}

function moisVise() {
  const m = arg('--mois')
  if (m === null) return '2027-03'
  if (typeof m !== 'string' || !/^\d{4}-\d{2}$/.test(m)) stop('--mois attend la forme 2027-03.')
  return m
}

async function creerClient() {
  const c = await stripe.customers.create({
    name: 'Essai facture mensuelle Yoppaa',
    email: 'essai-facture@example.com',
    preferred_locales: ['fr'],
    address: { line1: 'Rue de l\'Essai 1', postal_code: '5640', city: 'Mettet', country: 'BE' },
    metadata: { yoppaa_essai_facture: 'oui' },
  })
  const session = await stripe.checkout.sessions.create({
    mode: 'setup',
    customer: c.id,
    currency: 'eur',
    payment_method_types: ['sepa_debit', 'card'],
    success_url: `${RETOUR}enregistre`,
    cancel_url: `${RETOUR}abandon`,
    locale: 'fr',
  })
  console.log(`\nClient d'essai : ${c.id}`)
  console.log(`Ouvre cette page pour enregistrer une domiciliation (IBAN) ou une carte, sans rien payer :\n${session.url}\n`)
}

async function pageBancontact(cus) {
  const tva = await stripe.taxRates.retrieve(getStripeTaxRateId())
  const ttc = Math.round(MONTANT_HTVA_CENTIMES * (1 + tva.percentage / 100))
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer: cus,
    payment_method_types: ['bancontact'],
    line_items: [{
      quantity: 1,
      price_data: { currency: 'eur', unit_amount: ttc, product_data: { name: 'Essai : Yoppaa Pro, mois au-delà du seuil (TVA comprise)' } },
    }],
    payment_intent_data: { setup_future_usage: 'off_session' },
    success_url: `${RETOUR}bancontact-ok`,
    cancel_url: `${RETOUR}abandon`,
    locale: 'fr',
  })
  console.log(`\nPaiement Bancontact de ${(ttc / 100).toFixed(2).replace('.', ',')} € qui enregistre la domiciliation SEPA :\n${session.url}`)
  console.log('Ensuite : --etat ' + cus + ' doit montrer un moyen « sepa_debit ».\n')
}

async function etat(cus) {
  const pms = await stripe.paymentMethods.list({ customer: cus, limit: 20 })
  const c = await stripe.customers.retrieve(cus)
  const parDefaut = c.invoice_settings?.default_payment_method || '(aucun)'
  console.log(`\nMoyens enregistrés pour ${cus} (par défaut : ${parDefaut}) :`)
  if (!pms.data.length) console.log('  aucun')
  for (const pm of pms.data) {
    const detail = pm.type === 'card' ? `${pm.card.brand} …${pm.card.last4}`
      : pm.type === 'sepa_debit' ? `IBAN …${pm.sepa_debit.last4}${pm.sepa_debit.generated_from?.charge ? ' (généré par Bancontact)' : ''}`
      : pm.type
    console.log(`  ${pm.id}  ${pm.type}  ${detail}`)
  }
  const factures = await stripe.invoices.list({ customer: cus, limit: 20 })
  console.log('\nFactures :')
  if (!factures.data.length) console.log('  aucune')
  for (const f of factures.data) {
    console.log(`  ${f.id}  ${f.metadata?.yoppaa_mois || '?'}  ${(f.total / 100).toFixed(2)} €  ${f.status}  ${f.collection_method}`)
  }
  console.log('')
}

// L'idempotence, en deux verrous comme dans le vrai passage mensuel :
//   1. on CHERCHE d'abord une facture de ce client pour ce mois (métadonnée) ;
//   2. la création porte une clé d'idempotence, qui protège d'un double envoi
//      dans les 24 heures (un passage relancé après une panne réseau).
// ⚠️ Dans le vrai passage, le premier verrou sera la ligne UNIQUE
// (commerce, mois) en base, pas la recherche Stripe (indexée avec retard).
async function facture(cus, mois, parLien) {
  const cle = `essai-${cus}-${mois}`
  const deja = await stripe.invoices.list({ customer: cus, limit: 100 })
  const existante = deja.data.find((f) => f.metadata?.yoppaa_cle === cle && f.status !== 'void')
  if (existante) {
    console.log(`\n✅ IDEMPOTENT : la facture de ${mois} existe déjà (${existante.id}, ${existante.status}). Rien n'a été créé.\n`)
    return
  }
  let moyen = null
  if (!parLien) {
    const c = await stripe.customers.retrieve(cus)
    moyen = c.invoice_settings?.default_payment_method || null
    if (!moyen) {
      const pms = await stripe.paymentMethods.list({ customer: cus, limit: 20 })
      const pm = pms.data.find((p) => p.type === 'sepa_debit') || pms.data.find((p) => p.type === 'card')
      moyen = pm?.id || null
    }
    if (!moyen) stop('Aucun moyen de paiement enregistré : passe d\'abord par --client ou --bancontact, ou ajoute --lien.')
  }
  const metadata = { yoppaa_cle: cle, yoppaa_mois: mois, yoppaa_transactions: '61', yoppaa_seuil: '60' }
  const f = await stripe.invoices.create({
    customer: cus,
    currency: 'eur',
    description: `Yoppaa Pro, ${mois} : 61 commandes, rendez-vous ou réservations (seuil gratuit : 60).`,
    default_tax_rates: [getStripeTaxRateId()],
    pending_invoice_items_behavior: 'exclude',
    auto_advance: true,
    metadata,
    ...(parLien
      ? { collection_method: 'send_invoice', days_until_due: 14 }
      : { collection_method: 'charge_automatically', default_payment_method: moyen }),
  }, { idempotencyKey: `${cle}-facture` })
  await stripe.invoiceItems.create({
    customer: cus,
    invoice: f.id,
    amount: MONTANT_HTVA_CENTIMES,
    currency: 'eur',
    description: `Yoppaa Pro, mois au-delà du seuil (${mois})`,
  }, { idempotencyKey: `${cle}-ligne` })
  const finale = await stripe.invoices.finalizeInvoice(f.id)
  console.log(`\nFacture ${finale.id} : total ${(finale.total / 100).toFixed(2)} € (attendu 47,19), statut ${finale.status}`)
  if (parLien) {
    console.log(`Page de paiement (Bancontact, carte) :\n${finale.hosted_invoice_url}\n`)
    return
  }
  try {
    const payee = await stripe.invoices.pay(finale.id)
    console.log(`Prélèvement demandé : statut ${payee.status} (une domiciliation reste « open » quelques minutes en test, puis « paid »).\n`)
  } catch (e) {
    console.log(`Prélèvement refusé : ${e.code || e.type} ${e.message}\n`)
  }
}

const cliClient = arg('--client')
const cliBancontact = arg('--bancontact')
const cliEtat = arg('--etat')
const cliFacture = arg('--facture')

if (cliClient) await creerClient()
else if (cliBancontact) await pageBancontact(client(cliBancontact))
else if (cliEtat) await etat(client(cliEtat))
else if (cliFacture) await facture(client(cliFacture), moisVise(), arg('--lien') === true)
else stop('Choisis une étape : --client, --bancontact cus_…, --etat cus_…, --facture cus_… [--lien] [--mois 2027-03].')
