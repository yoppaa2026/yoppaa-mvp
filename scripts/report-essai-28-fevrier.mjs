// ─── REPORTER LES FINS D'ESSAI AU 1er MARS, PASSER VENDRE À 39 € (17/12) ────
//
// ✅ BRIEF v4 D'ALEX, ÉTAPE 0 : « pour chaque abonnement Vendre en essai : fin
// d'essai au 1er mars 0 h, prix à 39 € HTVA, `proration_behavior: 'none'` ».
// Les deux abonnements Communiquer : SEULEMENT la fin d'essai, prix inchangé
// (leur passage en Exister se fait à l'étape 1, après l'email d'annonce).
//
// 🔴 POURQUOI AVANT LE 31/12 À 10 H. Le rappel « J-7 » (`cron/billing-relances`)
// part dès qu'il reste 6 à 8 jours entiers : pour une fin d'essai au 9 janvier
// 0 h, dès le 31/12 à 10 h. Il annoncerait 49,90 € et le 9 janvier.
//
// 🔴 ON NE RACCOURCIT JAMAIS UN ESSAI. La nouvelle fin d'essai est la PLUS
// TARDIVE de l'actuelle et du 1er mars. Un compte créé après le 21 novembre a
// ses 100 jours des CGU d'octobre au-delà du 1er mars : il les garde (même
// règle que `finEssai`, lib/lancement.js).
//
// ⚠️ AUCUNE PRORATISATION, AUCUNE FACTURE. Pendant un essai, changer de prix
// et de fin d'essai n'émet rien ; `proration_behavior: 'none'` le garantit.
// Le webhook de facturation (`customer.subscription.updated`) remet ensuite le
// miroir de la base à jour (`subscription_trial_end`) : les rappels J-7 et J-3
// se recalent tout seuls sur le 1er mars.
//
// ⚠️ LE NOUVEAU PRIX EST CELUI DE STRIPE_PRICE_VENDRE_<MONDE>. Avant de lancer :
// créer chez Stripe le Price « Vendre 39 € HTVA par mois » (récurrent mensuel,
// EUR, 3 900 centimes), et mettre son identifiant dans `.env.local` ET dans
// Vercel. Le script REFUSE d'écrire si ce Price ne vaut pas 39 € par mois.
//
// ⚠️ AUCUNE DONNÉE PERSONNELLE. Le script ne lit QUE Stripe, jamais la base ;
// un commerce est désigné par les 6 premiers caractères de son identifiant
// (`C-xxxxxx`, comme les lectures SQL anonymisées). La clé secrète n'est jamais
// affichée, seulement son monde (test ou réel).
//
// UTILISATION (à lancer par Alex, jamais par l'assistant) :
//
//   npm run stripe:report-28-fevrier            → SIMULATION : dit ce qu'il
//                                                  ferait, n'écrit rien
//   npm run stripe:report-28-fevrier -- --ecrire → l'exécution réelle
//   … -- --fin-essai-seulement [--ecrire]        → seulement les fins d'essai,
//                                                  aucun prix touché
//
// Les deux mondes : il agit sur celui de la clé de `.env.local`. Pour l'autre,
// poser la clé DEVANT la commande (comme `controle:prices`), sans toucher au
// fichier : `STRIPE_SECRET_KEY=sk_live_xxx npm run stripe:report-28-fevrier`.
// ⚠️ Et alors STRIPE_PRICE_VENDRE_LIVE doit être posée de la même façon si
// `.env.local` ne la contient pas.
//
// ⚠️ RELANÇABLE : un abonnement déjà au bon prix et à la bonne date est
// signalé « rien à faire » et sauté.

import { stripe } from '@/lib/stripe'
import { modePlateforme, MODE_LIVE } from '@/lib/stripe-mode'
import { getStripePriceId } from '@/lib/stripe-billing'
import { FIN_ESSAI_LANCEMENT_ISO } from '@/lib/lancement'

const ECRIRE = process.argv.includes('--ecrire')
// ✅ 17/12 (brief « offre unique ») : le report au 1er mars est indispensable
// dans TOUS les scénarios, le prix dépend de la décision d'Alex. Avec
// `--fin-essai-seulement`, le script ne touche qu'aux fins d'essai : aucun
// prix n'est changé, et le Price à 39 € n'a pas besoin d'exister.
const FIN_ESSAI_SEULEMENT = process.argv.includes('--fin-essai-seulement')
const PRIX_VENDRE_CENTIMES = 3900
const CIBLE = Math.floor(new Date(FIN_ESSAI_LANCEMENT_ISO).getTime() / 1000)
// Garde-fou : la cible DOIT être le 1er mars 2027 0 h Bruxelles. Si une variable
// d'environnement a gardé l'ancienne date, on s'arrête avant tout.
const CIBLE_ATTENDUE = 1803855600

const fmtDate = (unix) => unix
  ? new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      .format(new Date(unix * 1000))
  : '-'
const fmtPrix = (centimes) => Number.isFinite(centimes) ? `${(centimes / 100).toFixed(2).replace('.', ',')} €` : '?'
const anonyme = (sub) => {
  const id = sub.metadata?.yoppaa_commercant_id
  return id ? `C-${String(id).slice(0, 6)}` : `(sans commerce, ${sub.id.slice(0, 12)}…)`
}

if (!stripe) {
  console.error('🔴 Aucune clé Stripe (STRIPE_SECRET_KEY). Rien n\'a été fait.')
  process.exit(1)
}
if (CIBLE !== CIBLE_ATTENDUE) {
  console.error(`🔴 La fin d'essai cible n'est pas le 1er mars 2027 0 h : ${fmtDate(CIBLE)}.`)
  console.error('   NEXT_PUBLIC_FIN_ESSAI_LANCEMENT garde-t-elle l\'ancienne date ? Rien n\'a été fait.')
  process.exit(1)
}

const mode = modePlateforme()
console.log(`Monde Stripe : ${mode === MODE_LIVE ? 'RÉEL' : mode === 'test' ? 'TEST' : 'inconnu'} · ${ECRIRE ? 'EXÉCUTION RÉELLE' : 'SIMULATION (rien n\'est écrit)'}${FIN_ESSAI_SEULEMENT ? ' · FINS D\'ESSAI SEULEMENT (aucun prix changé)' : ''}`)
console.log(`Fin d'essai cible : ${fmtDate(CIBLE)} (dernier jour offert : le 28 février)`)

// 1) Le nouveau Price de Vendre, vérifié AVANT tout.
let prixVendre = null
let problemePrix = null
try {
  const id = getStripePriceId('vendre')
  const p = await stripe.prices.retrieve(id)
  if (!p.active) problemePrix = `le Price ${id} est archivé`
  else if (p.currency !== 'eur') problemePrix = `le Price ${id} n'est pas en euros (${p.currency})`
  else if (p.unit_amount !== PRIX_VENDRE_CENTIMES) problemePrix = `le Price ${id} vaut ${fmtPrix(p.unit_amount)}, pas 39,00 €`
  else if (p.recurring?.interval !== 'month' || p.recurring?.interval_count !== 1) problemePrix = `le Price ${id} n'est pas mensuel`
  else prixVendre = p
} catch (e) {
  problemePrix = `STRIPE_PRICE_VENDRE illisible (${e.message})`
}
console.log(prixVendre
  ? `Prix Vendre cible : ${prixVendre.id} · ${fmtPrix(prixVendre.unit_amount)} HTVA par mois ✓`
  : `⚠️ Prix Vendre cible NON PRÊT : ${problemePrix}`)

// 2) Le prix de Communiquer, pour reconnaître un abonnement sans métadonnée.
let prixCommuniquer = null
try { prixCommuniquer = getStripePriceId('communiquer') } catch { /* sans objet */ }

// 3) Tous les abonnements en essai.
const abonnements = []
for await (const sub of stripe.subscriptions.list({ status: 'trialing', limit: 100 })) abonnements.push(sub)
const autres = {}
for (const statut of ['active', 'past_due', 'incomplete', 'unpaid']) {
  let n = 0
  for await (const _ of stripe.subscriptions.list({ status: statut, limit: 100 })) n++
  if (n) autres[statut] = n
}

console.log(`\nAbonnements en essai : ${abonnements.length}${Object.keys(autres).length ? ` · hors essai (non touchés) : ${Object.entries(autres).map(([s, n]) => `${n} ${s}`).join(', ')}` : ''}\n`)

const plan = []
for (const sub of abonnements) {
  const items = sub.items?.data || []
  const ligne = { sub, qui: anonyme(sub), formule: '?', avant: null, apres: null, finAvant: sub.trial_end, finApres: sub.trial_end, action: [], refus: null }
  if (items.length !== 1) { ligne.refus = `${items.length} lignes de prix (attendu 1)`; plan.push(ligne); continue }
  const item = items[0]
  ligne.item = item
  ligne.avant = item.price?.unit_amount
  ligne.apres = ligne.avant
  const meta = sub.metadata?.yoppaa_target_plan
  ligne.formule = meta || (item.price?.id === prixCommuniquer ? 'communiquer' : '?')

  if (ligne.formule !== 'vendre' && ligne.formule !== 'communiquer') {
    ligne.refus = 'formule inconnue (ni métadonnée, ni prix reconnu)'
    plan.push(ligne); continue
  }
  // La fin d'essai : jamais plus tôt qu'aujourd'hui (on ne raccourcit pas).
  if (!sub.trial_end || sub.trial_end < CIBLE) { ligne.finApres = CIBLE; ligne.action.push('fin d\'essai') }
  // Le prix : Vendre seulement, et pas avec `--fin-essai-seulement`.
  if (ligne.formule === 'vendre' && !FIN_ESSAI_SEULEMENT) {
    if (!prixVendre) ligne.refus = 'prix 39 € non prêt'
    else if (item.price?.id !== prixVendre.id) { ligne.apres = prixVendre.unit_amount; ligne.action.push('prix') }
  }
  plan.push(ligne)
}

for (const l of plan) {
  const quoi = l.refus ? `🔴 REFUSÉ : ${l.refus}` : (l.action.length ? `→ ${l.action.join(' + ')}` : 'rien à faire')
  console.log(`${l.qui} · ${l.formule} · prix ${fmtPrix(l.avant)} → ${fmtPrix(l.apres)} · fin d'essai ${fmtDate(l.finAvant)} → ${fmtDate(l.finApres)} · ${quoi}`)
}

const aFaire = plan.filter(l => !l.refus && l.action.length)
const refuses = plan.filter(l => l.refus)
console.log(`\nÀ modifier : ${aFaire.length} · rien à faire : ${plan.length - aFaire.length - refuses.length} · refusés : ${refuses.length}`)

if (!ECRIRE) {
  console.log('\nSIMULATION : rien n\'a été écrit. Relancer avec `-- --ecrire` sur le feu vert d\'Alex.')
  process.exit(refuses.length ? 2 : 0)
}
if (refuses.length) {
  console.error('\n🔴 Au moins un abonnement est refusé : RIEN n\'est écrit tant qu\'il reste un refus.')
  process.exit(2)
}

// 4) L'exécution réelle, une ligne à la fois, en s'arrêtant à la première erreur.
let faits = 0
for (const l of aFaire) {
  const maj = { proration_behavior: 'none', metadata: { ...l.sub.metadata, yoppaa_report_28_fevrier: '2026-12' } }
  if (l.action.includes('fin d\'essai')) maj.trial_end = CIBLE
  if (l.action.includes('prix')) maj.items = [{ id: l.item.id, price: prixVendre.id }]
  try {
    await stripe.subscriptions.update(l.sub.id, maj)
    faits++
    console.log(`✓ ${l.qui} : ${l.action.join(' + ')}`)
  } catch (e) {
    console.error(`🔴 ${l.qui} : ${e.message}. Arrêt après ${faits} modification(s) ; relancer reprend où on s'est arrêté.`)
    process.exit(1)
  }
}
console.log(`\n✅ ${faits} abonnement(s) modifié(s). Vérifier en base (miroir du webhook) : SELECT subscription_trial_end, count(*) FROM commercants WHERE stripe_subscription_id IS NOT NULL GROUP BY 1;`)
