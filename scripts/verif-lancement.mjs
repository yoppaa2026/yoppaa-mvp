// Banc de L'OFFRE DE LANCEMENT et du BALISAGE de la page d'accueil.
//
// Ce qui peut se casser ici ne se voit ni au lint, ni au build, ni à l'écran :
//
//   ⚠️ LE TEXTE PROMET UNE DURÉE, ET STRIPE EN PRÉLÈVE UNE AUTRE.
//
// La page d'accueil, le formulaire d'inscription, les conditions générales et
// l'appel à Stripe sont quatre fichiers séparés. Rien, mécaniquement, ne les
// oblige à dire la même chose. Le jour où ils divergent, personne ne s'en
// aperçoit : le commerçant lit « offert jusqu'au 8 janvier », l'écran est
// parfait, et la facture tombe le 20 novembre. On ne le découvre qu'au premier
// prélèvement, c'est-à-dire trop tard, et pour TOUT LE MONDE EN MÊME TEMPS
// puisque toutes les premières factures tombent le même jour.
//
// Le banc tient donc quatre promesses :
//   1. la règle est EXÉCUTÉE sur les cas du tableau validé par Alex, et sur
//      ses bords, là où les erreurs d'un jour se cachent ;
//   2. ce que Stripe recevra est calculé par LA MÊME fonction que le texte ;
//   3. aucune date ni durée n'est écrite en dur dans les pages, et les CGU
//      disent la convention de décompte, parce que c'est du contractuel ;
//   4. le balisage Google est un JSON valide, et ses prix sont ceux des
//      cartes affichées, pas des nombres recopiés.

import { readFileSync, existsSync } from 'node:fs'
import {
  finEssai, joursOfferts, joursOffertsAuLancement, joursAvance, estRegimeLancement, phraseEssai,
  libelleLancement, libelleFinEssaiLancement, libelleDernierJourGratuit,
  progressionVersLancement, accrocheEssai, degustationEnCours, finDegustation,
  LAUNCH_DATE_ISO, FIN_ESSAI_LANCEMENT_ISO, ESSAI_JOURS_MINIMUM,
  ESSAI_JOURS_CGU_OCTOBRE, BASCULE_CGU_30_JOURS_ISO, FIN_INSCRIPTIONS_LANCEMENT_ISO,
} from '../lib/lancement.js'
import { calculerTrialEnd, trialEndCommercant, trialEndPassageVendre, isTrialDiffereActif, getStripeTaxRateId } from '../lib/stripe-billing.js'
import { sansProse } from './lire-code.mjs'
import { jsonLdLanding, jsonLdLandingString, echapperJsonLd, SITE_URL } from '../lib/seo-landing.js'
import { getPrixPlan, prixTTC, TVA_ABONNEMENT_POURCENT } from '../lib/plans.js'
import { NOM_OFFRE, phraseRegle } from '../lib/offre.js'
import robots from '../app/robots.js'
import { FACEBOOK_URL, INSTAGRAM_URL, RESEAUX_URLS } from '../lib/reseaux.js'
import { LIBELLE_COMMERCANT, LIBELLE_HABITANT } from '../lib/libelles-audience.js'

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8')

let ok = 0, ko = 0
const echecs = []
const verifier = (nom, cond, detail = '') => {
  if (cond) { ok++; return }
  ko++; echecs.push(`${nom}${detail ? ` → ${detail}` : ''}`)
}

// Retire les commentaires d'un source avant de chercher dedans.
// ⚠️ Trois gardes sont déjà nées MUETTES dans ce projet parce qu'elles
// trouvaient leur mot-clé dans MON PROPRE COMMENTAIRE, qui expliquait
// justement la règle. On teste ce que le lecteur voit, jamais ce que
// l'auteur a écrit pour lui-même.
function sansCommentaires(src) {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '')   // blocs JSX {/* … */}
    .replace(/\/\*[\s\S]*?\*\//g, '')             // blocs /* … */
    .split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n')
}

// ═══ 1. LA RÈGLE, EXÉCUTÉE ═══════════════════════════════════════════════
// ⚠️ REPOINTÉE LE 17/12 (brief v4 d'Alex, et son tableau du même jour) :
//   • gratuit jusqu'au 28 février (facture le 1er mars 0 h) pour tout inscrit
//     jusqu'au 31 janvier, quelle que soit la formule ;
//   • ensuite, 30 jours d'essai de Vendre comptés depuis la VALIDATION ;
//   • 🔴 et jamais moins que les 100 jours des CGU d'octobre pour un compte
//     créé sous elles (les 30 jours n'arrivent qu'avec les CGU de janvier).
// Les anciennes attentes (9 janvier, 100 jours pile) ont été RETIRÉES avec la
// règle qu'elles tenaient ; celles qui portent une règle encore vraie
// (dernier jour offert, jamais de total, jamais raccourcir) sont gardées.
{
  const jour = (iso) => new Date(iso)
  const belge = (d) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d)

  verifier('le plancher de l’essai de Vendre est de 30 jours (Alex, 17/12)',
    ESSAI_JOURS_MINIMUM === 30, `${ESSAI_JOURS_MINIMUM}`)
  verifier('les 100 jours des CGU d’octobre restent dus (CGU 2026-10-14)',
    ESSAI_JOURS_CGU_OCTOBRE === 100, `${ESSAI_JOURS_CGU_OCTOBRE}`)
  verifier('🔴 les 30 jours ne jouent qu’avec les nouvelles CGU : la bascule n’est pas posée',
    BASCULE_CGU_30_JOURS_ISO === null, String(BASCULE_CGU_30_JOURS_ISO))
  verifier('la première facture de lancement tombe le 1er mars 2027 0 h',
    FIN_ESSAI_LANCEMENT_ISO === '2027-03-01T00:00:00+01:00', FIN_ESSAI_LANCEMENT_ISO)
  verifier('le régime de lancement couvre les inscrits jusqu’au 31 janvier inclus',
    FIN_INSCRIPTIONS_LANCEMENT_ISO === '2027-02-01T00:00:00+01:00', FIN_INSCRIPTIONS_LANCEMENT_ISO)

  // Le tableau de `lib/lancement.js`, sous les CGU d'octobre (aujourd'hui).
  const TABLE = [
    { nom: 'inscrit en août 2026',  le: '2026-08-20T10:00:00+02:00', fin: '2027-03-01', lancement: true },
    { nom: 'inscrit le 1er nov.',   le: '2026-11-01T14:00:00+01:00', fin: '2027-03-01', lancement: true },
    { nom: 'inscrit le 21 nov.',    le: '2026-11-21T10:00:00+01:00', fin: '2027-03-01', lancement: true },
    { nom: 'inscrit le 10 déc.',    le: '2026-12-10T10:00:00+01:00', fin: '2027-03-20', lancement: true },
    { nom: 'inscrit le 20 janv.',   le: '2027-01-20T10:00:00+01:00', fin: '2027-04-30', lancement: true },
    { nom: 'inscrit le 10 févr.',   le: '2027-02-10T10:00:00+01:00', fin: '2027-05-21', lancement: false },
  ]
  for (const cas of TABLE) {
    const d = jour(cas.le)
    verifier(`fin d'essai, ${cas.nom}`, belge(finEssai(d)) === cas.fin, `rendu ${belge(finEssai(d))}, attendu ${cas.fin}`)
    verifier(`régime de lancement, ${cas.nom}`, estRegimeLancement(d) === cas.lancement)
    verifier(`🔴 jamais moins de 100 jours sous les CGU d'octobre, ${cas.nom}`, joursOfferts(d) >= 100, `${joursOfferts(d)} jours`)
  }

  // Les NOUVELLES CGU, exécutées en simulant leur date (15 janvier) : c'est le
  // seul moyen d'éprouver les 30 jours avant qu'ils jouent pour de vrai.
  const B = '2027-01-15T00:00:00+01:00'
  const NOUVELLES = [
    { nom: 'inscrit le 20 janv., validé le 25',      le: '2027-01-20T10:00:00+01:00', valide: '2027-01-25T10:00:00+01:00', fin: '2027-03-01' },
    { nom: 'inscrit le 31 janv. au soir, validé le 2 févr.', le: '2027-01-31T23:00:00+01:00', valide: '2027-02-02T10:00:00+01:00', fin: '2027-03-04' },
    { nom: 'inscrit le 10 févr., validé le 12',      le: '2027-02-10T10:00:00+01:00', valide: '2027-02-12T10:00:00+01:00', fin: '2027-03-14' },
    { nom: 'inscrit le 10 déc. (avant les nouvelles CGU)', le: '2026-12-10T10:00:00+01:00', valide: '2026-12-12T10:00:00+01:00', fin: '2027-03-20' },
  ]
  for (const cas of NOUVELLES) {
    const fin = belge(finEssai(jour(cas.le), { depart: jour(cas.valide), basculeCgu: B }))
    verifier(`nouvelles CGU, ${cas.nom}`, fin === cas.fin, `rendu ${fin}, attendu ${cas.fin}`)
  }
  {
    // Une validation lente ne mange pas l'essai (question 8).
    const inscrit = jour('2027-02-10T10:00:00+01:00')
    const valide = jour('2027-03-20T10:00:00+01:00')
    const fin = finEssai(inscrit, { depart: valide, basculeCgu: B })
    verifier('🔴 les 30 jours comptent depuis la validation, pas depuis l’inscription',
      Math.round((fin - valide) / 86400000) === 30, belge(fin))
  }

  // ⚠️ LES BORDS. Personne n'a moins de 30 jours depuis sa validation.
  for (const iso of ['2027-02-01T00:00:00+01:00', '2027-06-01T09:00:00+02:00', '2030-06-01T09:00:00+02:00']) {
    const d = jour(iso)
    verifier(`plancher de ${ESSAI_JOURS_MINIMUM} jours tenu (${iso.slice(0, 10)})`,
      finEssai(d, { depart: d, basculeCgu: B }) - d >= ESSAI_JOURS_MINIMUM * 86400000)
  }
  verifier('régime de lancement : le 31 janvier à 23 h 59 en est',
    estRegimeLancement(jour('2027-01-31T23:59:00+01:00')) === true)
  verifier('régime de lancement : le 1er février à 0 h n’en est plus',
    estRegimeLancement(jour('2027-02-01T00:00:00+01:00')) === false)

  // La dégustation (essayer Vendre depuis une autre formule).
  verifier('dégustation : un inscrit de novembre essaie jusqu’au 28 février au soir',
    degustationEnCours('2026-11-01T14:00:00+01:00', '2027-02-28T22:00:00+01:00') === true)
  verifier('dégustation : et plus le 1er mars',
    degustationEnCours('2026-11-01T14:00:00+01:00', '2027-03-01T00:30:00+01:00') === false)
  verifier('🔴 dégustation : un inscrit de décembre garde ses 100 jours (CGU d’octobre)',
    belge(finDegustation('2026-12-10T10:00:00+01:00')) === '2027-03-20')
  verifier('dégustation, nouvelles CGU : un inscrit de janvier essaie jusqu’au 28 février',
    belge(finDegustation('2027-01-20T10:00:00+01:00', { basculeCgu: B })) === '2027-03-01')
  verifier('dégustation, nouvelles CGU : fermée pour un inscrit de février',
    finDegustation('2027-02-10T10:00:00+01:00', { basculeCgu: B }) === null)

  verifier("une date invalide ne fabrique pas un « NaN jours »",
    Number.isFinite(joursOfferts(new Date('pas une date'))))
  verifier("et rend une date de fin exploitable",
    !Number.isNaN(finEssai(new Date('pas une date')).getTime()))

  // Les libellés, RENDUS et relus.
  verifier("le libellé de lancement dit « 14 octobre 2026 »",
    libelleLancement({ avecAnnee: true }) === '14 octobre 2026', libelleLancement({ avecAnnee: true }))
  verifier('le libellé de facturation (technique, jamais affiché) dit « 1er mars 2027 »',
    libelleFinEssaiLancement() === '1er mars 2027', libelleFinEssaiLancement())
  verifier('le dernier jour gratuit est la veille de la facture : le 28 février',
    libelleDernierJourGratuit() === '28 février 2027', libelleDernierJourGratuit())
  verifier('les deux libellés ne se confondent pas',
    libelleDernierJourGratuit() !== libelleFinEssaiLancement(),
    'écrire « offert jusqu\'au 1er mars » serait faux d\'une journée')
  verifier('la phrase de vente dit la date, jamais un total de jours',
    phraseEssai(jour('2026-12-17T10:00:00+01:00')) === "un essai offert jusqu'au 28 février 2027",
    phraseEssai(jour('2026-12-17T10:00:00+01:00')))
  verifier("et à partir du 1er février elle dit l'essai de 30 jours",
    phraseEssai(jour('2027-02-02T10:00:00+01:00')) === "30 jours d'essai gratuit",
    phraseEssai(jour('2027-02-02T10:00:00+01:00')))
  verifier('l’accroche dit « gratuit jusqu’au 28 février » pendant le régime',
    accrocheEssai(jour('2026-12-17T10:00:00+01:00')) === "gratuit jusqu'au 28 février",
    accrocheEssai(jour('2026-12-17T10:00:00+01:00')))
  verifier('puis « 30 jours offerts » dès le 1er février, toute seule',
    accrocheEssai(jour('2027-02-01T10:00:00+01:00')) === '30 jours offerts',
    accrocheEssai(jour('2027-02-01T10:00:00+01:00')))
  verifier("l'ouverture publique est bien au 14 octobre 2026",
    LAUNCH_DATE_ISO.startsWith('2026-10-14'), LAUNCH_DATE_ISO)
  verifier("l'avance est nulle une fois l'ouverture passée",
    joursAvance(jour('2026-11-01T14:00:00+01:00')) === 0)
  verifier("l'avance ne compte pas les jours d'une date invalide",
    joursAvance(new Date('pas une date')) === 0)
}

// ═══ 2. CE QUE STRIPE RECEVRA ════════════════════════════════════════════
// La seule chose qui compte vraiment : le texte et l'argent doivent descendre
// de LA MÊME fonction. Un `calculerTrialEnd` qui recalculerait de son côté est
// exactement le défaut que ce banc existe pour empêcher.
// ⚠️ REPOINTÉE LE 17/12 : la validation KYB compte depuis la VALIDATION
// (`trialEndCommercant`, départ = maintenant) ; le passage d'Exister à Vendre
// depuis le tableau de bord n'a d'essai que dans la dégustation
// (`trialEndPassageVendre`), et paie dès le premier mois ensuite.
{
  for (const [inscrit, valide] of [
    ['2026-08-20T10:00:00+02:00', '2026-12-18T10:00:00+01:00'],
    ['2026-11-01T14:00:00+01:00', '2026-12-18T10:00:00+01:00'],
    ['2026-12-10T10:00:00+01:00', '2026-12-12T10:00:00+01:00'],
    ['2027-02-10T10:00:00+01:00', '2027-06-01T10:00:00+02:00'],
  ]) {
    const attendu = Math.floor(finEssai(new Date(inscrit), { depart: new Date(valide) }).getTime() / 1000)
    const recu = trialEndCommercant({ created_at: inscrit }, { maintenant: new Date(valide) })
    verifier(`Stripe reçoit la fin d'essai de la règle (inscrit ${inscrit.slice(0, 10)}, validé ${valide.slice(0, 10)})`,
      recu === attendu, `Stripe ${recu}, règle ${attendu}`)
  }
  verifier('🔴 à la validation, la fin d’essai d’un inscrit de novembre est le 1er mars',
    trialEndCommercant({ created_at: '2026-11-01T14:00:00+01:00' }, { maintenant: new Date('2026-12-18T10:00:00+01:00') }) === 1803855600)
  {
    const inscrit = '2026-11-01T14:00:00+01:00'
    verifier('un passage à Vendre pendant la dégustation garde la fin du 1er mars',
      trialEndPassageVendre({ created_at: inscrit }, { maintenant: new Date('2027-01-10T09:00:00+01:00') }) === 1803855600)
    verifier('un passage à Vendre après la dégustation n’a plus de trial',
      trialEndPassageVendre({ created_at: inscrit }, { maintenant: new Date('2027-03-02T09:00:00+01:00') }) === null)
    verifier('à moins de 48 heures de la fin, Checkout ne reçoit pas de trial',
      trialEndPassageVendre({ created_at: inscrit }, { maintenant: new Date('2027-02-27T09:00:00+01:00'), margeMs: 48 * 3600 * 1000 }) === null)
    let refuse = false
    try { trialEndCommercant({ id: 'x' }) } catch { refuse = true }
    verifier('sans date d’inscription, la fin d’essai refuse au lieu d’inventer', refuse)
    let refusePassage = false
    try { trialEndPassageVendre({ id: 'x' }) } catch { refusePassage = true }
    verifier('et le passage à Vendre aussi', refusePassage)
  }
  for (const chemin of ['app/api/admin/kyb/valider/route.js', 'app/api/stripe/billing/checkout/route.js', 'lib/stripe-billing.js']) {
    const code = sansProse(lire(chemin).replace(/\r\n/g, '\n'))
    verifier(`${chemin} ne passe plus de durée d’essai écrite à la main`,
      !/trialDays\s*[:=]\s*\d/.test(code))
  }
  {
    const codeKyb = sansProse(lire('app/api/admin/kyb/valider/route.js').replace(/\r\n/g, '\n'))
    const select = codeKyb.match(/\.select\('([^']*stripe_subscription_id[^']*)'\)/)?.[1] || ''
    verifier('la validation du dossier lit la date d’inscription qu’elle envoie à Stripe',
      /\bcreated_at\b/.test(select), `select : ${select || 'introuvable'}`)
    const codeB = sansProse(lire('lib/stripe-billing.js').replace(/\r\n/g, '\n'))
    const iC = codeB.indexOf('export async function createCheckoutSession')
    const iK = codeB.indexOf('export async function creerSubscriptionAutomatique')
    verifier('la voie Checkout (passage à Vendre) ne donne que la dégustation',
      /trialEndPassageVendre\(commercant/.test(codeB.slice(iC, iK)) && !/trialEndCommercant\(/.test(codeB.slice(iC, iK)))
    verifier('la voie du KYB compte depuis la validation',
      /trialEndCommercant\(commercant/.test(codeB.slice(iK)))
  }

  // Un timestamp Stripe est en SECONDES.
  const t = calculerTrialEnd(30, new Date('2026-11-01T14:00:00+01:00'))
  verifier('le timestamp Stripe est en secondes, pas en millisecondes',
    t > 1_600_000_000 && t < 2_000_000_000, String(t))
  const aout = new Date('2026-08-20T10:00:00+02:00')
  verifier("pendant le lancement, le plancher ne déplace pas la fin d'essai",
    calculerTrialEnd(30, aout) === calculerTrialEnd(14, aout))
  const mars = new Date('2027-03-15T09:00:00+01:00')
  verifier('sous les CGU d’octobre, les 100 jours dominent un plancher plus court',
    calculerTrialEnd(30, mars) === calculerTrialEnd(14, mars))
  verifier('et un plancher plus long compte',
    calculerTrialEnd(200, mars) > calculerTrialEnd(30, mars))
  verifier('le régime de lancement est vu comme actif en août 2026',
    isTrialDiffereActif(aout) === true)
  verifier('et comme terminé en mars 2027',
    isTrialDiffereActif(mars) === false)

  // ✅ 17/12 : LES RAPPELS J-7 ET J-3, RENDUS ET RELUS. Ils annoncent le
  // montant TVA comprise (Stripe prélève 39 € + 21 %) et le DERNIER JOUR
  // OFFERT, jamais l'instant technique du 1er mars.
  {
    const { emailTrialJMinus7, emailTrialJMinus3 } = await import('../lib/billing-emails.js')
    const args = { nom: 'Banc', plan: 'vendre', tarif: getPrixPlan('vendre').mensuel, date_fin_essai: '2027-02-28T23:00:00.000Z' }
    for (const [nom, fn] of [['J-7', emailTrialJMinus7], ['J-3', emailTrialJMinus3]]) {
      const html = String(fn(args)).replace(/ | /g, ' ')
      verifier(`le rappel ${nom} annonce le montant TVA comprise`, /47,19 € TVA comprise/.test(html) && /39,00 € HTVA/.test(html))
      verifier(`le rappel ${nom} dit le dernier jour offert, le 28 février`, /28 février 2027/.test(html))
      verifier(`🔴 le rappel ${nom} n'écrit jamais la date technique du 1er mars`, !/1er mars|1 mars/.test(html))
    }
  }

  // Le script de report chez Stripe vise le même instant que la règle.
  const script = sansProse(lire('scripts/report-essai-28-fevrier.mjs').replace(/\r\n/g, '\n'))
  verifier('le script de report vise l’instant de `FIN_ESSAI_LANCEMENT_ISO` (1803855600)',
    Math.floor(new Date(FIN_ESSAI_LANCEMENT_ISO).getTime() / 1000) === 1803855600 && /CIBLE_ATTENDUE = 1803855600/.test(script))
  verifier('🔴 le script ne raccourcit jamais un essai (il ne repousse que les fins plus tôt)',
    /sub\.trial_end < CIBLE/.test(script))
  verifier('le script ne proratise rien', /proration_behavior: 'none'/.test(script))
  verifier('le script ne change le prix que de Vendre',
    /formule === 'vendre'/.test(script) && /3900/.test(script))
  verifier('le script simule par défaut et n’écrit qu’avec --ecrire',
    /process\.argv\.includes\('--ecrire'\)/.test(script) && /if \(!ECRIRE\)/.test(script))
}

// ═══ 2 bis. LA TVA DE L'ABONNEMENT ═══════════════════════════════════════
// 🔴 LE MÊME PIÈGE QUE LA DATE, PORTÉ SUR LE MONTANT. La page d'abonnement
// promettait « la TVA applicable sera ajoutée au moment du paiement » alors que
// NI `automatic_tax` NI `default_tax_rates` n'existaient dans tout le dépôt :
// Stripe prélevait le montant nu. Une facture sans TVA est réputée TVA
// comprise, donc il serait resté 16,45 € sur 19,90 €. Personne ne l'aurait vu
// avant la première déclaration trimestrielle, et pour tout le monde à la fois.
{
  const egal = (nom, obtenu, attendu) =>
    verifier(nom, obtenu === attendu, `« ${obtenu} » au lieu de « ${attendu} »`)

  // ── Le calcul, EXÉCUTÉ ──────────────────────────────────────────────────
  egal('19,90 € HTVA font 24,08 € TVA comprise', prixTTC(19.90), 24.08)
  egal('49,90 € HTVA font 60,38 € TVA comprise', prixTTC(49.90), 60.38)

  // ⚠️ LE FLOTTANT MENT : 19.9 × 121 vaut 2407.8999999999996 en JavaScript.
  // Sans arrondi au cent, l'écran afficherait 24,078999999999997 €.
  egal('l’arrondi tombe au cent, pas au millième', prixTTC(1.005), 1.22)

  // 🔴 LE PIÈGE DU ZÉRO, HUITIÈME FOIS. Exister est gratuit, et 0 € HTVA font
  // bien 0 € TTC : le refuser mettrait un trou à la place d'une gratuité.
  egal('zéro euro reste zéro euro', prixTTC(0), 0)

  // ⚠️ MAIS UNE ABSENCE N'EST PAS UN ZÉRO. `Number(null)` vaut 0 : rendre
  // « 0,00 € » pour un prix qu'on n'a pas afficherait « gratuit » sur un
  // forfait payant, et c'est exactement la capture qu'un commerçant garderait.
  egal('un prix absent ne vaut pas gratuit', prixTTC(null), null)
  egal('un prix indéfini non plus', prixTTC(undefined), null)
  egal('NaN non plus', prixTTC(NaN), null)
  // ⚠️ `Number.isFinite(Infinity)` vaut FAUX, et c'est ce qu'on veut ici.
  egal('l’infini n’est pas un prix', prixTTC(Infinity), null)
  egal('une chaîne n’est pas un nombre', prixTTC('19.90'), null)

  // 🔴 LA GARDE ANTI-DIVERGENCE : le montant affiché DESCEND du taux, il n'est
  // pas recopié à côté. Le jour où le taux belge bouge, cette ligne suit toute
  // seule ; un 24,08 écrit en dur quelque part, lui, ne suivrait pas.
  egal('le montant TTC descend du taux, il ne le double pas',
    prixTTC(100), 100 + TVA_ABONNEMENT_POURCENT)

  // Et ce qu'on taxe est bien le tarif réel du forfait, pas un nombre voisin.
  egal('le TTC de Communiquer part du tarif réel du forfait',
    prixTTC(getPrixPlan('communiquer').mensuel), 24.08)
  // ⚠️ REPOINTÉE LE 17/12 : Vendre passe à 39 € HTVA (brief v4), soit 47,19 €.
  egal('le TTC de Vendre aussi',
    prixTTC(getPrixPlan('vendre').mensuel), 47.19)
  egal('Exister reste gratuit, TVA comprise',
    prixTTC(getPrixPlan('exister').mensuel), 0)

  // ── Le TaxRate : le bon monde, ou rien ──────────────────────────────────
  const envAvant = {
    STRIPE_SECRET_KEY:       process.env.STRIPE_SECRET_KEY,
    STRIPE_TAX_RATE_BE_TEST: process.env.STRIPE_TAX_RATE_BE_TEST,
    STRIPE_TAX_RATE_BE_LIVE: process.env.STRIPE_TAX_RATE_BE_LIVE,
  }
  const poser = (valeurs) => {
    for (const [cle, val] of Object.entries(valeurs)) {
      if (val === undefined) delete process.env[cle]
      else process.env[cle] = val
    }
  }
  const leve = (fn) => { try { fn(); return false } catch { return true } }

  poser({
    STRIPE_SECRET_KEY: 'sk_test_de_banc',
    STRIPE_TAX_RATE_BE_TEST: 'txr_du_monde_de_test',
    STRIPE_TAX_RATE_BE_LIVE: 'txr_du_monde_reel',
  })
  egal('une clé de test prend le taux de test', getStripeTaxRateId(), 'txr_du_monde_de_test')

  poser({ STRIPE_SECRET_KEY: 'sk_live_de_banc' })
  egal('une clé réelle prend le taux réel', getStripeTaxRateId(), 'txr_du_monde_reel')

  // 🔴 CELUI-CI EST LE DÉFAUT QUI COÛTE. Quand le taux du monde courant manque,
  // il ne faut SURTOUT PAS retomber sur celui de l'autre monde, qui existe
  // pourtant juste à côté dans l'environnement : un TaxRate de test posé sur un
  // abonnement réel ne taxe rien, et Stripe l'accepte sans broncher.
  poser({ STRIPE_SECRET_KEY: 'sk_test_de_banc', STRIPE_TAX_RATE_BE_TEST: undefined })
  verifier('sans taux de test, on refuse au lieu de prendre celui de production',
    leve(() => getStripeTaxRateId()),
    'un taux a été rendu alors que STRIPE_TAX_RATE_BE_TEST manque')

  // ⚠️ PAS DE CLÉ, PAS DE VERDICT. `isStripeTestMode()` répond « live » sans
  // clé : s'appuyer sur lui aurait choisi le taux de production sur une
  // installation qui n'a pas de Stripe du tout. C'est la leçon du 17/09.
  poser({ STRIPE_SECRET_KEY: undefined })
  verifier('sans clé Stripe, aucun taux n’est choisi',
    leve(() => getStripeTaxRateId()),
    'un taux a été choisi alors que la clé est absente')

  poser(envAvant)

  // ── Les DEUX voies posent le taux ───────────────────────────────────────
  // ⚠️ ON COMPTE, ON NE CHERCHE PAS. Le mot apparaît aussi dans le commentaire
  // qui explique la règle et dans la citation de la doc Stripe : `sansProse`
  // les retire, et le compte exact attrape la voie qu'on aurait oubliée. Il y
  // en a deux, et c'est la seconde, celle du KYB, qui sert les cinq premiers
  // commerçants sans jamais passer par un formulaire Checkout.
  const codeBilling = sansProse(lire('lib/stripe-billing.js').replace(/\r\n/g, '\n'))
  const poses = (codeBilling.match(/default_tax_rates:/g) || []).length
  verifier('la TVA est posée deux fois, pas une de plus ni de moins', poses === 2,
    `${poses} appel(s) portent default_tax_rates, attendu 2 (Checkout et la voie KYB)`)

  // 🔴 ET ON VISE CHAQUE ENDROIT, parce que compter ne suffit pas : deux poses
  // dans la même voie feraient un compte juste et laisseraient l'autre nue.
  // C'est la règle du dépôt, et elle vaut ici plus qu'ailleurs, puisque la voie
  // oubliée serait justement celle qui ne passe par aucun formulaire.
  const iCheckout = codeBilling.indexOf('export async function createCheckoutSession')
  const iKyb = codeBilling.indexOf('export async function creerSubscriptionAutomatique')
  verifier('les deux voies de souscription sont bien là où on les cherche',
    iCheckout >= 0 && iKyb > iCheckout,
    'createCheckoutSession ou creerSubscriptionAutomatique a été renommée ou déplacée : les deux gardes suivantes ne mesurent plus rien')
  verifier('la voie Checkout pose la TVA',
    /default_tax_rates:/.test(codeBilling.slice(iCheckout, iKyb)),
    'un commerçant qui souscrit lui-même depuis son tableau de bord ne serait pas taxé')
  verifier('la voie du KYB pose la TVA',
    /default_tax_rates:/.test(codeBilling.slice(iKyb)),
    'les abonnements créés à la validation du dossier ne seraient pas taxés, et c’est la voie des cinq premiers commerçants')

  // ── LES AUTRES VENTES D'AVCOTECH, qui avaient le même trou ──────────────
  // 🔴 LES FRÈRES, TROUVÉS LE 20/09 PAR UN AUDIT DES VARIABLES. Trois modules
  // affirmaient noir sur blanc que « la TVA est portée par le Price Stripe ».
  // C'est faux : un Price ne porte aucune taxe tout seul, exactement comme
  // `tax_id_collection` n'en facturait pas. Les packs SMS et la boutique sont
  // vendus par Avcotech sur le compte PLATEFORME, à des prix HTVA, et personne
  // ne les taxait. Le commentaire faux est ce qui a fait passer le défaut
  // inaperçu : il donnait le sujet pour traité.
  for (const [quoi, chemin] of [
    ['les packs SMS', 'app/api/fidelite/sms-packs/checkout/route.js'],
    ['la boutique',   'app/api/accompagnement/checkout/route.js'],
  ]) {
    const codeRoute = sansProse(lire(chemin).replace(/\r\n/g, '\n'))
    verifier(`${quoi} : la TVA est posée sur la ligne de commande`,
      /tax_rates:\s*\[tvaBelge\]/.test(codeRoute),
      `${chemin} vend au prix nu : Avcotech devrait alors reverser 21/121 de sa propre recette`)

    // 🔴 ET ELLE EST RÉSOLUE AVANT L'ÉCRITURE EN BASE. Les deux routes prennent
    // déjà soin de résoudre leurs Price avant d'insérer, pour ne pas laisser de
    // commande fantôme quand une variable manque. Un taux résolu APRÈS l'insert
    // rouvrirait exactement ce trou : une ligne « paiement en attente » créée,
    // puis une exception, et un paiement qui n'arrive jamais.
    const iTaux = codeRoute.indexOf('getStripeTaxRateId()')
    const iInsert = codeRoute.indexOf('.insert(')
    verifier(`${quoi} : le taux est résolu avant toute écriture en base`,
      iTaux >= 0 && iInsert >= 0 && iTaux < iInsert,
      `${chemin} écrirait une commande en base avant de savoir s’il peut la taxer`)
  }

  // ── L'écran ne promet plus ce que Stripe ne fait pas ────────────────────
  // 🔴 CES TROIS GARDES LISENT LE CODE DÉPOUILLÉ, ET C'EST LE BANC QUI ME L'A
  // APPRIS : écrite sur le fichier brut, la première rougissait sur le
  // COMMENTAIRE qui raconte la phrase d'avant. Une garde qui cherche un mot le
  // trouve dans sa propre explication, et la prose n'est pas ce que le
  // commerçant lit. On vise ce qui s'affiche.
  // ✅ REPOINTÉE LE 17/12 (offre unique) : la page d'abonnement renvoie vers
  // « Mon compte », qui dit désormais l'offre et le montant d'un mois au-delà.
  const codeBord = sansProse(lire('app/dashboard/ConfigDashboard.js').replace(/\r\n/g, '\n'))
  const iMonCompte = codeBord.indexOf('function TabMonCompte(')
  const codePage = iMonCompte >= 0 ? codeBord.slice(iMonCompte, codeBord.indexOf('<BlocFacturation', iMonCompte)) : ''
  verifier('la page ne promet plus une TVA « selon votre pays »',
    !/selon votre pays/.test(codePage),
    'la phrase de Stripe Tax est revenue, alors que le taux appliqué est un taux belge fixe')
  verifier('la page affiche le montant réellement débité',
    /TVA comprise/.test(codePage),
    'le montant TTC a disparu : le commerçant ne voit plus ce qui sera prélevé')

  // 🔴 ET LE TAUX N'Y EST PAS ÉCRIT EN DUR, exactement comme les dates d'essai.
  // Un chiffre recopié dans une page finit toujours par contredire la facture.
  verifier('le montant TTC est calculé, pas un nombre recopié',
    /prixTTC\(PRIX_MOIS_AU_DELA_HTVA\)/.test(codePage) && !/\b21\s*%/.test(codePage) && !/47,19/.test(codePage),
    'le montant TTC doit descendre de prixTTC et de lib/offre.js')

  // ── AUCUNE CARTE DEMANDÉE, NULLE PART (décision d'Alex, 21/09) ──────────
  // 🔴 C'EST UNE GARDE CONTRE UNE ABSENCE, et c'est le pire genre de défaut.
  // Sans `payment_method_collection`, Stripe collecte la carte PAR DÉFAUT en
  // mode abonnement. Retirer cette ligne ne casse rien, ne lève rien, ne
  // s'aperçoit nulle part dans le code : le formulaire redemande simplement
  // une carte, et les commerçants recommencent à reculer devant Vendre.
  //
  // ⚠️ ET ON VISE LA TRANCHE CHECKOUT, PAS LE FICHIER. Posée dans la voie KYB,
  // qui n'affiche aucun formulaire, l'option ne voudrait rien dire et une garde
  // qui balaie tout le fichier la trouverait quand même. Une seule garde, à
  // l'endroit exact, plutôt que deux dont une se contente de la présence.
  verifier('le Checkout ne réclame pas de carte tant que l’essai couvre la période',
    /payment_method_collection:\s*'if_required'/.test(codeBilling.slice(iCheckout, iKyb)),
    'Stripe redemandera un moyen de paiement à la montée de forfait, alors que la même montée à l’inscription n’en demande aucun')

  // ⚠️ L'ADRESSE, ELLE, RESTE EXIGÉE. La décision retire la CARTE, elle ne
  // vide pas le formulaire : une facture belge doit porter l'adresse du client.
  verifier('l’adresse de facturation reste demandée',
    /billing_address_collection:\s*'required'/.test(codeBilling),
    'les factures partiraient sans l’adresse du client, que la loi belge exige')

  // ── L'ÉCRAN D'INSCRIPTION NE FABRIQUE PLUS LA PEUR ──────────────────────
  // 🔴 CONSTAT D'ALEX, 21/09 : ils veulent Vendre et choisissent Exister « de
  // peur que ça ne soit pas gratuit ». Seule la carte Exister portait « Aucune
  // information de paiement demandée » ; par contraste, les deux autres
  // avaient l'air d'en réclamer une. La note des forfaits payants doit dire
  // les DEUX choses : pas de carte, et ce qui arrive s'il ne continue pas.
  const codeSignup = sansProse(lire('app/signup/page.js').replace(/\r\n/g, '\n'))
  // ✅ REPOINTÉES LE 17/12 (offre unique). Les cartes de formule et leur « note
  // qui lève la peur » ont disparu avec les formules : il n'y a plus rien à
  // choisir par prudence. Ce qui reste à tenir, ce sont les mêmes faits, dits
  // sur la carte unique : aucune carte de paiement, la règle du seuil, la TVA
  // datée (sur la facture d'un mois au-delà, jamais « au moment du paiement »).
  verifier('l’inscription dit qu’aucune carte de paiement n’est demandée',
    /Sans carte de paiement/.test(codeSignup) && /Aucune information de paiement n&rsquo;est demandée/.test(codeSignup),
    'le commerçant doit lire, avant de s’inscrire, qu’on ne lui demandera rien')
  verifier('la règle du seuil est dite, lue dans lib/offre.js',
    (codeSignup.match(/phraseRegle\(\)/g) || []).length >= 2,
    'la carte et le récapitulatif doivent dire la même règle')

  // ⚠️ ET LA PHRASE SUR LA TVA NE BRANDIT PLUS UN PAIEMENT : elle le DATE, sur
  // la facture d'un mois au-delà. Même règle que pour le taux.
  verifier('la TVA est datée, pas brandie au moment de l’hésitation',
    !/au moment du paiement/.test(codeSignup) && /s’ajoute sur sa facture/.test(codeSignup),
    'la phrase annonce un paiement à l’instant précis où le commerçant se demande si ça va lui coûter quelque chose')
  verifier('le taux de l’inscription descend de lib/plans.js',
    /TVA_ABONNEMENT_POURCENT/.test(codeSignup) && !/\b21\s*%/.test(codeSignup),
    'un taux écrit en dur dans l’inscription finira par contredire la facture')

  // ── CE QUE LE CHOIX ENGAGE, DIT LÀ OÙ IL SE FAIT (21/09) ────────────────
  //
  // 🔴 ICONIC, boutique de vêtements, s'est inscrite en Alimentaire parce
  // qu'elle y a lu « commande » et « livraison ». L'encart de catégorie reste ;
  // celui de la formule est devenu celui de l'offre (17/12).
  const encarts = (codeSignup.match(/<EncartChoix /g) || []).length
  verifier('les DEUX encarts sont là : la catégorie et l’offre', encarts === 2,
    `${encarts} encart(s), attendu 2 : celui de la catégorie et celui de l’offre`)
  verifier('la carte de l’offre a remplacé celle des formules',
    /<Card titre="Ton activité">/.test(codeSignup) && /<Card titre=\{`Ton offre : \$\{NOM_OFFRE\}`\}>/.test(codeSignup)
    && !/Choisis ta formule/.test(codeSignup),
    'une carte de choix de formule est revenue')

  // 🔴 ON NE PROMET PAS CE QU'ON NE SAIT PAS FAIRE. La colonne `categorie`
  // n'est écrite NULLE PART dans le tableau de bord, seule l'équipe la corrige.
  const iCat = codeSignup.indexOf('Choisis d’après ce que tu vends')
  const iForm = codeSignup.indexOf('Tout est inclus, pour tous')
  verifier('les deux encarts sont là où on les cherche',
    iCat >= 0 && iForm > iCat,
    'un encart a été renommé ou déplacé : les gardes suivantes ne mesurent plus rien')
  const encartCat = codeSignup.slice(iCat, iForm)
  verifier('🔴 l’encart de catégorie dit qu’elle ne se change pas soi-même',
    /ne pourras pas la changer toi-même/.test(encartCat),
    'l’écran laisserait croire qu’une catégorie se corrige depuis le tableau de bord, ce qui est faux')
  verifier('⚠️ et il donne la sortie : par où passer en cas d’erreur',
    /hello@yoppaa\.app/.test(encartCat),
    'on annonce un choix définitif sans dire à qui s’adresser : c’est une impasse')

  // ⚠️ LA DATE NE S'ÉCRIT PAS À LA MAIN, MÊME DANS UN ENCART : le cadeau de
  // lancement vient de `phraseCadeau()` (lib/offre.js → lib/lancement.js).
  // La tranche se FERME sur l'encart, sinon elle lirait tout le fichier.
  const finEncart = codeSignup.indexOf('</EncartChoix>', iForm)
  verifier('l’encart de l’offre est bien refermé',
    finEncart > iForm,
    'la tranche de l’encart n’a pas de fin : la garde suivante lirait tout le fichier')
  const encartForm = codeSignup.slice(iForm, finEncart)
  verifier('🔴 le cadeau de l’encart descend de la règle',
    /phraseCadeau\(\)/.test(encartForm) && /phraseRegle\(\)/.test(encartForm) && !/28 février/.test(encartForm),
    'une date recopiée dans l’encart finira par contredire la facture')

  // 🔴 LES SOUS-TITRES DE CATÉGORIE NOMMENT UN MÉTIER, PLUS UNE CAPACITÉ.
  // « Commande à l'avance et livraison » décrivait ce qu'ICONIC cherchait à
  // faire, pas ce qu'elle vend. On compte les trois, parce qu'en corriger deux
  // laisserait justement la porte par laquelle elle est passée.
  const metiers = (codeSignup.match(/sous="Tu (vends|reçois)/g) || []).length
  verifier('les TROIS catégories se présentent par ce qu’on y vend', metiers === 3,
    `${metiers} sous-titre(s) sur 3 nomment un métier : les autres promettent encore une capacité`)
}

// ═══ 3. LES TEXTES : AUCUNE DATE ÉCRITE EN DUR ═══════════════════════════
// Une date recopiée à la main est une bombe à retardement : elle survit au
// changement de la constante et personne ne la retrouve.
{
  const cibles = [
    ['la landing dévoilée', 'app/components/LandingReveal.js'],
    ['la landing de teasing', 'app/components/LandingTeasing.js'],
    ["la page d'inscription", 'app/signup/page.js'],
    // ✅ 17/12 : l'onglet Abonnement n'affiche plus rien (redirection vers
    // « Mon compte ») : il n'a plus de texte à garder.
  ]
  for (const [nom, chemin] of cibles) {
    const visible = sansCommentaires(lire(chemin))
    verifier(`${nom} n'annonce plus le 1er septembre`,
      !/1er septembre|<sup>er<\/sup> septembre|>er<\/sup> septembre/.test(visible))
    verifier(`${nom} n'écrit plus « 30 jours » en dur`,
      !/30 jours|essai 30/.test(visible),
      'la durée doit venir de lib/lancement, sinon elle survivra au changement de règle')
  }

  // Et elles doivent bel et bien LIRE la source unique. Une page qui ne
  // contient plus la vieille date mais n'importe pas la nouvelle est une page
  // qui a simplement perdu l'information.
  for (const [nom, chemin] of cibles) {
    verifier(`${nom} lit lib/lancement`,
      /from '@\/lib\/lancement'/.test(lire(chemin)))
  }

  // ⚠️ REPOINTÉE LE 14/10 : la landing disait la DATE de fin de gratuité (le
  // 8 janvier), parce que c'était l'argument d'une offre de lancement. Les
  // 100 jours sont devenus permanents et comptés DÈS L'INSCRIPTION (Alex, au
  // tableau) : le 8 janvier est faux pour quiconque s'inscrit aujourd'hui.
  // L'argument est maintenant la DURÉE, et elle vient de la règle.
  const reveal = sansCommentaires(lire('app/components/LandingReveal.js'))
  // (L'espace peut être insécable, `&nbsp;`, pour que « 100 » ne reste pas
  // seul en fin de ligne.)
  // ✅ REPOINTÉE LE 17/12 (offre unique) : plus d'essai à durée. La landing dit
  // le SEUIL de l'offre, lu dans `lib/offre.js`, partout où elle le chiffre.
  const seuilsLanding = (reveal.match(/\{SEUIL_GRATUIT_MOIS\}/g) || []).length
  verifier('la landing annonce le seuil de l’offre, lu dans la règle',
    seuilsLanding >= 6 && !/\b60 commandes/.test(reveal), `${seuilsLanding} endroit(s)`)
  verifier('🔴 la landing n’écrit jamais « 100 jours » à la main',
    !/\b100 jours\b/.test(reveal))
  verifier('🔴 la landing ne promet plus une date de fin de gratuité',
    !/libelleDernierJourGratuit\(\)|libelleFinEssaiLancement\(\)|8 janvier|9 janvier/.test(reveal),
    'les 100 jours se comptent dès l’inscription : une date commune serait fausse')
  verifier('et elle dit que le cadeau de lancement est sans limite',
    /tout est offert, sans limite/.test(reveal))
  // La date d'ouverture ne s'écrit plus que dans les branches « datée » des
  // habitants (le message d'envoi, la barre de la commune).
  verifier("la landing ne dit la date d'ouverture que si elle est décidée",
    !/libelleLancement\(\)/.test(reveal) || /ouvertureDatee\(\)/.test(reveal))

  // L'inscription doit dire le NOMBRE de jours restants : c'est ce qui crée
  // l'urgence sans qu'on ait à l'expliquer.
  //
  // ⚠️ On COMPTE les endroits, on ne se contente pas de trouver le mot une
  // fois. Première version de cette garde : `/joursOfferts\(\)/.test(...)`.
  // Mesurée par mutation, elle était MUETTE — le compte retiré du bandeau
  // d'accueil la laissait verte, parce que le récapitulatif de la dernière
  // étape en gardait un. Trouver un mot ne prouve rien sur les FRÈRES.
  const signup = sansCommentaires(lire('app/signup/page.js'))
  // ⚠️ REPOINTÉE LE 17/12 : « jamais un total de jours offerts » (brief v4).
  // L'inscription dit la DATE, lue dans la règle, à ses cinq endroits
  // (bandeau, encart, récapitulatif deux fois, carte de formule) : on COMPTE.
  // ✅ REPOINTÉE LE 17/12 (offre unique) : le dernier jour offert se dit au
  // bandeau (date) et par `phraseCadeau()` (encart, récapitulatif) : on COMPTE.
  const datesSignup = (signup.split('libelleDernierJourGratuit(').length - 1) + (signup.match(/phraseCadeau\(\)/g) || []).length
  verifier("l'inscription annonce le dernier jour offert, lu dans la règle, partout",
    datesSignup >= 4 && !/joursOffertsAuLancement\(\)/.test(signup), `${datesSignup} endroit(s)`)
  verifier("🔴 l'inscription n'écrit jamais la date technique de facturation",
    !/libelleFinEssaiLancement\(/.test(signup))
  verifier("et ne chiffre pas non plus le total avec l'avance",
    !/joursOfferts\(\)/.test(signup),
    'un seul chiffre partout : 100')
  // ✅ 17/12 : le cadeau s'éteint seul le 1er mars, au bandeau (`avantDebutCompte`)
  // comme dans l'encart et le récapitulatif (`phraseCadeau` rend null).
  verifier("le bandeau de l'inscription bascule avec le début du compte",
    /avantDebutCompte\(\)/.test(signup) && !/estRegimeLancement\(\)/.test(signup),
    'le cadeau de lancement doit disparaître seul le 1er mars')
}

// ═══ 4. LES CGU, TEXTE CONTRACTUEL ═══════════════════════════════════════
// Elles ne décrivent pas une intention : elles doivent décrire ce que le code
// FAIT, avec sa convention de décompte, sinon un litige se tranche contre nous.
{
  const cgu = sansCommentaires(lire('app/legal/page.js'))
  // ⚠️ On COMPTE : les CGU énoncent la gratuité à deux endroits, la règle
  // générale et le cas de celui qui arrive après l'ouverture. N'en contrôler
  // qu'une laissait l'autre virer au 9 janvier sans que rien ne bouge.
  // Mesurée par mutation : MUETTE.
  // ⚠️ REPOINTÉE LE 14/10 : le 8 janvier ne concerne plus que les comptes
  // d'avant l'ouverture, et les CGU ne le nomment plus qu'à cet endroit. La
  // règle générale, elle, se dit en jours depuis la création du compte.
  const finsGratuites = (cgu.match(/8 janvier 2027 inclus/g) || []).length
  verifier('les CGU nomment le dernier jour gratuit des comptes d’avant l’ouverture',
    finsGratuites >= 1, `${finsGratuites} mention(s)`)
  verifier('les CGU comptent les cent jours depuis la création du compte',
    /cent \(100\) jours à compter de la création du compte/.test(cgu))
  verifier('les CGU disent qu’un passage tardif en formule payante est facturé tout de suite',
    /facturé dès la souscription/.test(cgu))
  verifier("les CGU ne présentent jamais le 9 janvier comme un jour gratuit",
    !/gratuité jusqu&rsquo;au 9 janvier|offert jusqu&rsquo;au 9 janvier/.test(cgu))
  verifier('les CGU nomment la date de la première facture',
    /9 janvier 2027/.test(cgu))
  verifier('les CGU annoncent les cent jours',
    /cent \(100\) jours/.test(cgu))
  verifier("les CGU disent ce que touche celui qui arrive avant l'ouverture",
    /ainsi que des journées séparant sa création/.test(cgu),
    "sans ça, « 100 jours » et « 142 jours » se contredisent noir sur blanc")
  verifier('les CGU énoncent la règle des deux dates',
    /plus tardive/.test(cgu))
  // ⚠️ REPOINTÉE LE 14/10 : le plancher est de cent jours, et le trente ne
  // doit plus apparaître comme durée d'essai.
  verifier('les CGU nomment le plancher de cent jours',
    /cent \(100\) jours après la création du compte/.test(cgu))
  verifier('les CGU ne promettent plus un plancher de trente jours',
    !/trente \(30\) jours après la création/.test(cgu))
  verifier('les CGU disent la convention de décompte',
    /veille de la date de fin/.test(cgu),
    'sans elle, 68 ou 69 jours est indécidable et le contrat est muet')
  verifier('les CGU donnent un exemple chiffré vérifiable',
    /100 journées gratuites et reçoit sa première facture le 9 février 2027/.test(cgu))
  verifier("les CGU ne promettent plus un essai qui démarre au 1er septembre",
    !/1er septembre 2026/.test(cgu))
  verifier("les CGU disent qu'aucune carte n'est exigée",
    /Aucun moyen de paiement n&rsquo;est exigé|sans carte de paiement/.test(cgu))

  // ⚠️ Le chiffre du contrat doit être CELUI DU CODE. C'est la garde qui
  // rattrape une règle changée sans que l'exemple des CGU suive.
  // ⚠️ REPOINTÉE LE 17/12 : le report au 28 février DONNE PLUS que l'exemple
  // des CGU d'octobre (120 journées au lieu de 100 pour un inscrit du
  // 1er novembre). Le contrat est un MINIMUM : le code doit rendre au moins ce
  // qu'il promet, jamais moins. L'exemple sera réécrit avec les CGU de janvier.
  const exemple = joursOfferts(new Date('2026-11-01T12:00:00+01:00'))
  verifier("🔴 le code rend au moins les journées de l'exemple des CGU",
    /100 journées/.test(cgu) && exemple >= 100,
    `le code rend ${exemple} journées pour une inscription au 1er novembre`)
  verifier("et le plancher du contrat est celui du code",
    ESSAI_JOURS_CGU_OCTOBRE === 100 && /cent \(100\) jours à compter de la création du compte/.test(cgu))
}

// ═══ 5. LE BALISAGE GOOGLE ═══════════════════════════════════════════════
// On l'EXÉCUTE et on lit ce qui en sort. Un balisage se casse en silence :
// il n'a aucun rendu visible, et une virgule de trop suffit à ce que Google
// jette le bloc entier sans rien dire.
{
  const graphe = jsonLdLanding(new Date('2026-08-20T10:00:00+02:00'))
  verifier('le balisage déclare son contexte schema.org',
    graphe['@context'] === 'https://schema.org')
  verifier('le balisage est un graphe, pas une entité isolée',
    Array.isArray(graphe['@graph']) && graphe['@graph'].length >= 4)

  const parType = Object.fromEntries(graphe['@graph'].map(n => [n['@type'], n]))
  for (const t of ['Organization', 'WebSite', 'MobileApplication', 'Service']) {
    verifier(`le balisage décrit ${t}`, !!parType[t])
  }

  // L'éditeur : ce sont ces valeurs que Google recoupera avec /legal.
  verifier("l'éditeur porte le numéro de TVA",
    parType.Organization?.vatID === 'BE0731.637.148')
  verifier("l'éditeur porte l'adresse du siège",
    parType.Organization?.address?.postalCode === '5640')
  verifier("l'éditeur nomme la société qui édite",
    parType.Organization?.legalName === 'Avcotech SRL')

  // ⚠️ Le balisage doit dire la MÊME chose que la page. « commune par commune »
  // y avait survécu alors que la landing ne le disait plus : trouvé en relisant
  // la page SERVIE, pas la source. Google lit ce texte, les gens aussi.
  const textesBalisage = JSON.stringify(graphe)
  verifier("le balisage ne parle plus d'ouverture commune par commune",
    !/commune par commune/.test(textesBalisage))
  verifier('le balisage dit que la Wallonie est couverte',
    /en Wallonie/.test(textesBalisage))

  // ⚠️ LE POINT QUI COMPTE : les prix balisés doivent être ceux des cartes
  // affichées. Un prix recopié dérive au premier changement de tarif, et
  // Google se met alors à annoncer un tarif que la page ne pratique plus.
  // ✅ REPOINTÉ LE 17/12 (offre unique) : UNE offre balisée, Yoppaa Pro, à 0 €.
  // Le prix du mois au-delà est conditionnel : il vit dans la description,
  // jamais dans un `priceSpecification` mensuel qui ferait lire un abonnement.
  const offres = parType.Service?.hasOfferCatalog?.itemListElement || []
  verifier('une seule offre est balisée', offres.length === 1, `${offres.length} trouvée(s)`)
  const pro = offres[0]
  verifier('elle porte le nom de l’offre', pro?.name === NOM_OFFRE, pro?.name)
  verifier('son prix balisé est 0 €, en euros, hors TVA',
    pro?.price === '0.00' && pro?.priceCurrency === 'EUR' && pro?.valueAddedTaxIncluded === false)
  verifier('elle ne déclare aucun abonnement mensuel',
    pro?.priceSpecification === undefined && pro?.priceValidUntil === undefined)
  verifier('sa description dit la règle, lue dans lib/offre.js',
    pro?.description?.includes(phraseRegle()), pro?.description)

  // Le cadeau de lancement : dit avant le 1er mars, et lui seul se périme.
  const avant = jsonLdLanding(new Date('2027-01-15T10:00:00+01:00'))
  const offreAvant = avant['@graph'].find(n => n['@type'] === 'Service').hasOfferCatalog.itemListElement[0]
  verifier('avant le 1er mars, le balisage annonce le cadeau de lancement',
    offreAvant.description.includes(`${libelleDernierJourGratuit()}, tout est offert`), offreAvant.description)
  const plusTard = jsonLdLanding(new Date('2027-06-01T10:00:00+02:00'))
  const offreTard = plusTard['@graph'].find(n => n['@type'] === 'Service').hasOfferCatalog.itemListElement[0]
  verifier("passé le 28 février, le balisage ne promet plus le cadeau",
    !/tout est offert/.test(offreTard.description) && offreTard.description.includes(phraseRegle()))

  // La sérialisation. Deux façons de tout casser d'un coup.
  const texte = jsonLdLandingString(new Date('2026-08-20T10:00:00+02:00'))
  let relu = null
  try { relu = JSON.parse(texte.replace(/\\u003c/g, '<')) } catch { relu = null }
  verifier('le balisage sérialisé est un JSON valide', relu !== null)

  // ⚠️ L'échappement, éprouvé sur une charge qui contient VRAIMENT une balise.
  // Le vérifier sur le graphe réel ne prouverait rien : il n'y a aucun « < »
  // dedans, donc la garde serait verte même sans échappement du tout.
  const piege = echapperJsonLd({ texte: '</script><img src=x onerror=alert(1)>' })
  verifier("l'échappement neutralise un « < » capable de fermer le script",
    !piege.includes('<') && piege.includes('\\u003c'),
    'sans lui, un texte contenant une balise injecterait du HTML dans la page')
  verifier("et le JSON reste relisible une fois déséchappé",
    JSON.parse(piege.replace(/\\u003c/g, '<')).texte.startsWith('</script>'))
  verifier("la sortie réelle passe par le même échappement",
    texte === echapperJsonLd(graphe))

  // Et il doit être POSÉ sur la page. Un balisage parfait dans un fichier que
  // personne n'importe ne référence rien du tout : c'est exactement la forme
  // du défaut de l'onboarding, vivant et jamais affiché.
  const home = lire('app/page.tsx')
  verifier('la page d\'accueil pose le balisage',
    /application\/ld\+json/.test(home) && /jsonLdLandingString/.test(home))
  verifier("la page d'accueil autorise Google à l'indexer",
    /index: true/.test(home),
    'le site entier est en noindex tant que le catalogue contient des commerces de test')
  verifier("la page d'accueil déclare son adresse canonique",
    /canonical: 'https:\/\/www\.yoppaa\.app'/.test(home))
  verifier('le balisage vise bien le domaine www',
    SITE_URL === 'https://www.yoppaa.app')

  // ⚠️ LE MAILLON INVISIBLE. Tant que le catalogue contient des commerces de
  // test, le site entier est fermé aux robots. La landing est ouverte par
  // EXCEPTION dans robots.txt. Si cette exception saute, le balisage reste
  // parfait, la page reste belle, et Google n'a plus le droit de la lire :
  // rien, absolument rien à l'écran ne le dira.
  const regles = robots().rules
  const permis = [].concat(regles.allow || [])
  verifier("le robots.txt laisse Googlebot lire l'accueil",
    permis.includes('/$') || regles.allow === '/',
    'sans cette exception, le balisage ne sera jamais lu')
  verifier('le robots.txt laisse lire les pages légales',
    permis.includes('/legal') || regles.allow === '/')
  verifier('le robots.txt laisse télécharger le sitemap',
    permis.includes('/sitemap.xml') || regles.allow === '/',
    'un sitemap interdit remonte en « Impossible de récupérer » dans la Search Console')
  verifier("le robots.txt laisse lire le logo cité par le balisage",
    permis.includes('/og-share.png') || regles.allow === '/',
    "l'image d'une Organization non téléchargeable est ignorée par Google")
  verifier('le robots.txt annonce le sitemap',
    robots().sitemap === `${SITE_URL}/sitemap.xml`)
}

// ═══ 6. CE QUE LA LANDING PROMET, ET À QUI ═══════════════════════════════
// Trois demandes d'Alex du 20/08, et chacune corrige un contresens réel.
{
  const brut = lire('app/components/LandingReveal.js')
  const reveal = sansCommentaires(brut)

  // ⚠️ On DÉCOUPE le hero avant d'y chercher quoi que ce soit.
  // Première version : la garde « l'offre apparaît dès le hero » cherchait la
  // phrase dans TOUT le fichier. Mesurée par mutation, elle était MUETTE : la
  // même phrase existe dans l'appel final, tout en bas de page, et suffisait à
  // la satisfaire. Chercher au bon endroit, pas seulement chercher.
  // Le découpage se fait sur le SOURCE BRUT : les repères de section sont des
  // commentaires JSX, que `sansCommentaires` efface.
  // ⚠️ REPOINTÉE LE 14/10 : les repères de la landing v2.
  const hero = sansCommentaires(
    brut.slice(brut.indexOf('1. HAUT DE PAGE'), brut.indexOf('2. LA BANDE QUI PIQUE')))
  verifier('le repère du hero est bien trouvé dans le source',
    hero.length > 500 && hero.length < 6000, `${hero.length} caractères découpés`)

  // a) Le hero parle aux COMMERÇANTS. Les habitants arrivent par leur
  //    commerçant : c'est lui qu'il faut accrocher en trois secondes.
  // ⚠️ REPOINTÉE LE 14/10 sur le titre validé par Alex au tableau : « les
  //    autres prennent des commandes », Yoppaa amène des clients.
  // ⚠️ REPOINTÉE LE 14/10 (après-midi) : Alex, « ou tes rendez-vous ? ». Le
  //    mot suit le métier qui défile (commandes, rendez-vous, réservations),
  //    et le PREMIER, celui que Google lit au rendu serveur, est « commandes ».
  // ✅ REPOINTÉE LE 18/12 (Alex) : le titre nomme TOUT ce qui est inclus
  //    (« il y a commandes, fidélité, rdvs, résa de table, livraison »), et
  //    ne promet plus de clients (« légèrement discutable pour l'instant »).
  verifier('le titre du hero s\'adresse au commerçant et nomme tout ce qui est inclus',
    /<h1 className="lp-h1">Commandes, <span className="lp-h1-mot">rendez-vous<\/span>, réservations de table, livraison, fidélité&nbsp;: <span className="lp-h1-inclus">tout est inclus\.<\/span><\/h1>/.test(hero),
    'il disait « Ton quartier dans ta poche », donc il parlait à l\'habitant')
  verifier('🔴 la page ne promet plus d’amener des clients ni ne pique les autres',
    !/amène des clients|les fait entrer|se paient comme un associé|Personne ne te le reloue|bosser pour quelqu|On a rayé|pas leurs poches|se servir sur leur dos|Nouvelle cliente/.test(reveal))
  // ✅ 18/12 soir (Alex : « des phrases pas très claires pour qui ne connaît
  // pas le concept ») : un seul mot pour le mois sans activité, « creux », et
  // les nombres en chiffres.
  verifier('un mois sans activité se dit « creux », partout, et 600 s’écrit en chiffres',
    !/mois (plus )?calmes?\b|six cents/.test(reveal))
  verifier('🔴 et le kit papier non plus (il reprenait le titre de la landing)',
    !/amène des clients|se paient comme un associé|qu’on t’offre/.test(sansCommentaires(lire('app/brand-kit/commercant/page.js'))))
  verifier('le métier défile toujours au-dessus du titre',
    /METIERS\[iMetier\]\.metier/.test(hero)
      && [...reveal.matchAll(/\{ metier: '([^']+)' \}/g)].length >= 6)
  // ⚠️ CETTE GARDE COMPARAIT DEUX `allerAuForm`, et le bouton du commerçant a
  // cessé d'en être un le 26/08 : il mène désormais au signup. On compare donc
  // le PREMIER lien d'inscription au bouton habitant, ce qui est la même
  // intention (le commerçant d'abord) sans figer la mécanique du bouton.
  verifier('le premier bouton du hero est celui du commerçant',
    reveal.indexOf('href="/signup"') < reveal.indexOf("allerAuForm('yopper')"),
    'le bouton Yopper passait devant')

  // b) ⚠️ REPOINTÉE LE 14/10. Ces gardes tenaient le discours de l'offre de
  //    LANCEMENT : « lancement officiel le … », « le temps d'ici là sert à te
  //    préparer », « tu ouvres avec tout en place ». Avec 100 jours comptés
  //    dès l'inscription, ce discours est devenu faux : il n'y a plus d'avance
  //    à raconter, et attendre ne fait plus rien gagner. Ce qui reste vrai, et
  //    qu'on garde : la page n'invite JAMAIS à attendre.
  verifier("la page n'invite plus à attendre l'ouverture",
    !/Rendez-vous le \{libelleLancement\(\)\}\./.test(reveal.replace(/setStatut\(\{ envoi: 'ok'[^\n]*/g, ''))
    && !/N&rsquo;attends pas|Lancement officiel le/.test(reveal),
    '« Rendez-vous le 1er octobre » disait le contraire de tout le reste')

  // c) L'offre est VISIBLE, et DÈS LE HAUT DE PAGE : le bouton principal la
  //    porte. ⚠️ REPOINTÉE LE 14/10 : `EncartOffreLancement` est parti, l'offre
  //    a sa section (le grand « 100 » qui monte) et son nombre vient de la règle.
  // ⚠️ REPOINTÉES LE 17/12 : le bouton dit l'offre DU MOMENT (`TexteEssai` :
  // « gratuit jusqu'au 28 février » pendant le régime, « 30 jours » après), et
  // le compteur monte vers le JOUR du dernier jour offert, puis vers 30.
  const texteEssai = reveal.slice(reveal.indexOf('function TexteEssai('), reveal.indexOf('function CompteurJours('))
  // ✅ REPOINTÉES LE 17/12 (offre unique) : le bouton dit le cadeau tant qu'il
  // court (`avantDebutCompte`), puis « c'est gratuit » ; le compteur monte vers
  // le jour du dernier jour offert, puis vers le seuil.
  verifier("le bouton du hero porte l'offre, lue dans la règle",
    /<TexteEssai\/>/.test(hero)
      && /avantDebutCompte\(\)/.test(texteEssai)
      && /libelleDernierJourGratuit\(/.test(texteEssai)
      && /c&rsquo;est gratuit/.test(texteEssai))
  verifier("le hero dit l'offre chiffrée, lue dans lib/offre.js",
    /\{SEUIL_GRATUIT_MOIS\} commandes,\s+rendez-vous ou\s+réservations par mois/.test(hero) && /\{prixAuDela\(\)\}/.test(hero)
      && /Tu ne paies que quand ça marche\./.test(hero) && /Un mois creux ne te coûte rien/.test(hero))
  verifier("l'offre a sa section, et son compteur est MONTÉ",
    /function CompteurJours\(/.test(reveal) && /<CompteurJours cible=\{avantDebutCompte\(\)/.test(reveal),
    'un composant jamais monté est du code mort qui a l\'air vivant')
  // ⚠️ AU REPOS, LE COMPTEUR AFFICHE LE NOMBRE : il part de la cible, et ne
  // descend à zéro que pour monter sous les yeux de qui le regarde.
  verifier('au repos, le compteur affiche cent, jamais zéro',
    /const \[valeur, setValeur\] = useState\(cible\)/.test(reveal))
  verifier("le hero ne chiffre PAS le total avec l'avance",
    !/\{joursOfferts\(\)\}/.test(hero),
    'un seul chiffre sur la page : 100')

  // ⚠️ LE POINT MÉDIAN SÉPARE DES ÉLÉMENTS, IL NE COORDONNE PAS UNE PHRASE.
  // Alex l'a vu sur une capture du hero : « quel que soit le forfait · et tout
  // le temps d'ici là est en bonus ». Une virgule ouvrait la phrase, un point
  // médian la refermait. Les deux autres endroits qui portent déjà cette
  // promesse (« La totale » et le signup) écrivaient la virgule : c'est le
  // hero qui divergeait.
  // La garde porte sur la RÈGLE et pas sur cette phrase-là, sinon elle ne
  // dirait rien du prochain texte écrit dans le même réflexe.
  for (const chemin of ['app/components/LandingReveal.js', 'app/signup/page.js']) {
    verifier(`${chemin} ne fait jamais coordonner le point médian`,
      !/ · (et|mais|donc|car|ou) /.test(sansCommentaires(lire(chemin))),
      'un point médian sépare, une virgule coordonne')
  }

  // ⚠️ AUCUN SECOND NOMBRE, NULLE PART.
  // J'avais retiré le total (142) mais laissé « + 42 jours d'avance » dans la
  // pastille du hero : c'était toujours un second chiffre, et Alex l'a vu à
  // l'écran avant moi. La garde couvre donc les DEUX formes d'affichage, la
  // JSX `{…}` et l'interpolation `${…}` d'un gabarit.
  for (const [quoi, motif] of [
    ['le total', /\{joursOfferts\(\)\}|\$\{joursOfferts\(\)\}/],
    ["l'avance", /\{joursAvance\(\)\}|\$\{joursAvance\(\)\}|\{avance\}|\$\{avance\}/],
  ]) {
    verifier(`${quoi} n'est affiché nulle part sur la landing`,
      !motif.test(reveal),
      'un seul chiffre sur la page, et c\'est 100')
  }
  // ⚠️ REPOINTÉE LE 14/10 : il n'y a plus d'avance à dire (100 jours dès
  // l'inscription). La garde interdit maintenant d'en parler encore.
  verifier("et l'avance n'est plus racontée, puisqu'elle n'existe plus",
    !/le temps d’ici là|le temps d&rsquo;ici là/.test(reveal))

  // 🔴 RIEN NE S'OUVRE AVANT LE LANCEMENT, ET AUCUNE PAGE NE DOIT LE PROMETTRE.
  // Jusqu'au 13/09 la landing annonçait « tes premiers clients commandent avant
  // tout le monde » et présentait l'attente comme un bonus de jours offerts qui
  // « fond un peu chaque jour ». L'application et les commerces ne s'allument
  // qu'au lancement : ce commerçant attendait des clients qui ne pouvaient pas
  // venir, et il l'aurait constaté seul, en septembre, sans que rien ne rougisse
  // de notre côté.
  //
  // ⚠️ LA GARDE VISE LA PROMESSE, PAS LA PHRASE. Un texte réécrit dans le même
  // réflexe repasserait sous une garde qui ne chercherait que l'ancienne
  // tournure : c'est le vocabulaire du « temps offert avant l'heure » qui est
  // interdit, sur les deux pages qui le portaient.
  // ⚠️ QUATRE FICHIERS, PAS DEUX. La landing et le signup portaient la promesse
  // en toutes lettres, mais l'email de bienvenue et le kit papier la disaient
  // autrement : « ce sont tes clients à toi qui arrivent en premier », « tu
  // ouvres avec une clientèle déjà prête ». Corriger les pages en laissant les
  // emails aurait déplacé le défaut là où personne ne relit jamais.
  for (const chemin of [
    'app/components/LandingReveal.js',
    'app/signup/page.js',
    'lib/resend.js',
    'app/kit/[slug]/KitClient.js',
  ]) {
    const src = sansCommentaires(lire(chemin))
    for (const [quoi, motif] of [
      ['des commandes avant l’ouverture', /clients commandent avant/],
      ['l’attente comme un bonus', /est en bonus/],
      ['une avance qui « fond »', /fond un peu chaque jour/],
      ['des clients avant l’ouverture', /clients à toi qui arrivent/],
      // 🔴 PAS DE MOTIF SUR « CLIENTÈLE DÉJÀ PRÊTE », ET CE N'EST PAS UN OUBLI.
      // Il a été essayé, il a rougi, et il avait TORT : le kit et son email
      // disent « LE 1er OCTOBRE, tu ouvres avec une clientèle déjà prête », ce
      // qui place le résultat AU lancement et pas avant. C'est même le but du
      // kit papier : faire parler du commerce au comptoir pendant l'attente.
      // Ce qui est interdit, c'est de promettre du TRAFIC AVANT l'ouverture,
      // pas d'employer le mot clientèle. Une garde qui vise un mot au lieu
      // d'une promesse fait supprimer des phrases justes, et j'en avais déjà
      // retiré une du kit avant qu'elle ne me le dise.
    ]) {
      verifier(`${chemin} ne promet plus ${quoi}`, !motif.test(src))
    }
  }

  // ⚠️ ET LA NUANCE EXACTE EST GARDÉE, PAS SEULEMENT L'INTERDIT. Une page qui
  // ne dit plus rien du tout aurait passé les gardes ci-dessus en perdant un
  // argument vrai : la fiche part bien en ligne dès sa validation. Ce qui est
  // faux, c'est d'en conclure qu'il y aura du trafic. Les deux moitiés de la
  // phrase se tiennent, et se gardent ensemble.
  //
  // 🔴 28/09 : LA PREMIÈRE MOITIÉ A CHANGÉ DE VÉRITÉ, PAS DE GARDE. Décision
  // d'Alex : valider ouvre l'espace, et la fiche part en ligne quand elle est
  // COMPLÈTE (lib/fiche-complete.js). La garde vise donc la phrase nouvelle,
  // et l'ancienne devient interdite : elle promettrait une mise en ligne que
  // la validation ne fait plus.
  verifier('la landing garde la mise en ligne dès que la fiche est complète',
    /part en ligne dès qu&rsquo;elle est complète/.test(reveal))
  verifier('la landing ne promet plus la mise en ligne dès la validation',
    !/part en ligne dès (sa|la) validation/.test(reveal))
  // ⚠️ REPOINTÉE LE 14/10 : « le public, lui, arrive le … » racontait
  // l'attente d'une offre de lancement. La page dit maintenant que la commune
  // est ouverte et que la page part quand elle est complète : la garde tient
  // la moitié qui reste vraie, et interdit toute date de public inventée.
  verifier('et ne promet aucune date d’arrivée du public sans date décidée',
    !/Le public, lui, arrive/.test(reveal) || /ouvertureDatee\(\)/.test(reveal))

  // ⚠️ LES DEUX PUBLICS, NOMMÉS D'UNE SEULE FAÇON.
  // La même personne était appelée « Devenir Yopper », « Je suis habitant » et
  // « Je suis curieux » sur la même page : trois occasions de se demander si
  // on est au bon endroit. Les libellés vivent maintenant dans un seul fichier.
  for (const [nom, chemin] of [
    ['la landing dévoilée', 'app/components/LandingReveal.js'],
    ['la landing de teasing', 'app/components/LandingTeasing.js'],
  ]) {
    const src = lire(chemin)
    verifier(`${nom} lit les libellés de public`,
      /from '@\/lib\/libelles-audience'/.test(src))
    const visible = sansCommentaires(src)
    verifier(`${nom} n'écrit plus « Je suis curieux »`,
      !/Je suis curieux/.test(visible))
    verifier(`${nom} n'écrit plus les libellés en dur`,
      !/'Je suis commerçant'|>Je suis habitant</.test(visible))
  }
  verifier("le libellé commerçant énonce le métier sans article",
    LIBELLE_COMMERCANT === 'Je suis commerçant', LIBELLE_COMMERCANT)
  verifier("le libellé habitant explique le mot Yopper",
    /futur Yopper/.test(LIBELLE_HABITANT), LIBELLE_HABITANT)

  // Le drapeau belge est collé au mot suivant s'il n'a pas de marge à droite.
  // ⚠️ Corrigé DANS le composant, donc partout où il est utilisé, plutôt qu'à
  // l'endroit signalé par la capture. Voir feedback_appliquer_partout.
  for (const chemin of ['app/components/LandingReveal.js', 'app/components/LandingTeasing.js']) {
    verifier(`le drapeau belge respire des deux côtés (${chemin.split('/').pop()})`,
      /margin: '0 5px 0 4px', borderRadius: 2/.test(lire(chemin)),
      'sans marge à droite, il se colle au mot suivant')
  }
  // ⚠️ On découpe LE BLOC avant d'y chercher, exactement comme pour le hero.
  // Sans ce découpage, la garde trouvait `joursOffertsAuLancement()` ailleurs
  // dans le fichier et restait verte alors que l'addition avait disparu du
  // bloc. Mesurée par mutation : MUETTE.
  // ⚠️ REPOINTÉE LE 14/10 : le bloc de l'offre est la section 7 de la v2.
  // ⚠️ REPOINTÉE LE 17/12 : la section 7 s'appelle « L'OFFRE : YOPPAA PRO ».
  const encart = sansCommentaires(brut.slice(brut.indexOf('7. L\'OFFRE : YOPPAA PRO'),
    brut.indexOf('8. CE QUE ÇA T\'ENGAGE')))
  verifier("le bloc de l'offre est bien découpé", encart.length > 800 && encart.length < 12000, `${encart.length} caractères`)
  // ⚠️ REPOINTÉE LE 17/12 : le grand chiffre est le jour du dernier jour
  // offert pendant le régime, puis les 30 jours ; les deux lus dans la règle.
  verifier("le bloc pose le chiffre de l'offre, lu dans la règle",
    /<CompteurJours cible=\{avantDebutCompte\(\)[\s\S]*?libelleDernierJourGratuit\([\s\S]*?SEUIL_GRATUIT_MOIS\}\/>/.test(encart))

  // ⚠️ UN SEUL CHIFFRE SUR TOUTE LA PAGE (décision Alex, 20/08) :
  // « je ne veux pas qu'on annonce un chiffre en plus des 100 jours, tu es là
  //   plus tôt, génial et c'est bonus ».
  // Un second nombre oblige à poser une addition, et une offre qu'il faut
  // expliquer se fait relire de travers. L'avance se dit en toutes lettres.
  //
  // ⚠️ Cette garde INTERDIT ce que la version précédente EXIGEAIT. C'est
  // volontaire : elle empêche le total chiffré de revenir par mégarde.
  verifier("le bloc ne chiffre PAS le total avec l'avance",
    !/joursOfferts\(\)/.test(encart),
    'le bonus se raconte, il ne se compte pas')
  // ⚠️ REPOINTÉE LE 14/10 : plus de « temps d'ici l'ouverture » (voir plus
  // haut). Ce que le bloc doit dire maintenant, c'est la RÈGLE nouvelle : pour
  // tout le monde, dès l'inscription, sans carte.
  // ⚠️ REPOINTÉE LE 17/12 : pendant le régime, tout est offert dès
  // l'inscription, quelle que soit la formule ; ensuite, 30 jours sur Vendre
  // dès la validation du dossier.
  // ✅ REPOINTÉES LE 17/12 (offre unique) : le bloc dit le cadeau (sans limite
  // jusqu'au 28 février), puis la règle qui dure (le seuil, le prix au-delà).
  verifier("le bloc dit le cadeau, puis la règle qui dure",
    /Jusque-là, tout est offert, sans limite\./.test(encart)
      && /commandes, rendez-vous ou réservations par mois, gratuits\./.test(encart)
      && /\{prixAuDela\(\)\} pour le mois/.test(encart))
  verifier("et qu'aucune carte n'est demandée",
    /Sans carte de paiement/i.test(encart))
  // ✅ ALEX, 14/10 : « abonnement » fait penser à engagement. Le bloc dit
  // qu'on part quand on veut et que la page RESTE, ce que le webhook fait
  // (`customer.subscription.deleted` → Exister).
  // ✅ 17/12 : il n'y a même plus d'abonnement ; rien n'enferme, et la page reste.
  verifier("le bloc dit qu'on part sans préavis et que la page reste",
    /rien ne t&rsquo;enferme/.test(encart) && /pas de préavis/.test(encart) && /ta page reste en ligne/.test(encart))
  verifier('et signe « Yopper un jour, Yopper toujours »',
    /Yopper un jour, Yopper toujours\./.test(encart))
  {
    const webhook = sansCommentaires(lire('app/api/stripe/billing/webhook/route.js'))
    verifier('🔴 la promesse « ta page reste » est tenue par le code : une résiliation repasse en Exister',
      /case 'customer\.subscription\.deleted'/.test(webhook)
      && /async function handleSubscriptionDeleted[\s\S]{0,1500}updates\.plan = 'exister'/.test(webhook))
  }

  // La comparaison, EXÉCUTÉE. C'est elle qui porte l'urgence.
  // ⚠️ À UN INSTANT FIXE AVANT L'OUVERTURE, JAMAIS À L'HORLOGE. Lue « aujourd'hui »,
  // elle a rougi le 01/10 au matin : l'ancienne date d'ouverture était arrivée,
  // et les deux nombres sont devenus égaux sans que la règle ait changé. C'est
  // le piège de la date en dur dans un banc, une troisième fois
  // (reference_banc_date_en_dur).
  const auLancement = joursOffertsAuLancement()
  const avantOuverture = new Date('2026-08-20T10:00:00+02:00')
  verifier("attendre le lancement coûte vraiment des jours",
    auLancement < joursOfferts(avantOuverture), `${joursOfferts(avantOuverture)} le 20/08 contre ${auLancement} au lancement`)
  verifier('et même en attendant, le plancher reste tenu',
    auLancement >= ESSAI_JOURS_MINIMUM, `${auLancement} jours`)

  // c bis) ⚠️ LA WALLONIE EST OUVERTE (décision Alex du 20/08).
  // Il n'y a plus de seuil de déblocage ni d'activation commune par commune.
  // L'ancien discours demandait au commerçant d'attendre ses voisins pour
  // exister : devenu faux, et décourageant pour rien.
  verifier("la landing n'annonce plus d'ouverture commune par commune",
    !/commune par commune/.test(reveal))
  verifier('la landing ne parle plus de seuil à atteindre',
    !/seuil_preinscrits|pour activer <strong>/.test(reveal))
  verifier("la landing n'affiche plus de jauge de déblocage",
    !/const barre = \(pct\)/.test(reveal),
    'une barre de progression fait croire à une attente qui n\'existe plus')
  verifier('la landing ne fait plus dépendre la préinscription d\'une activation',
    !/fait avancer ta commune|commune s&rsquo;active|vers son activation/.test(reveal))
  verifier('la landing dit que toute la Wallonie est ouverte',
    /Toute la Wallonie/.test(reveal))

  // ⚠️ PLUS AUCUN COMPTE AFFICHÉ. De petits nombres racontent un démarrage, pas
  // un mouvement, et découragent celui qu'ils devraient entraîner.
  verifier("la landing n'affiche plus le nombre de commerçants",
    !/\{com\}<\/strong> commerce|nb_commercants \|\| 0/.test(reveal))
  verifier("la landing n'affiche plus le nombre de curieux",
    !/\{hab\}<\/strong> habitant|nb_yoppers \|\| 0/.test(reveal))

  // Mais le bloc ne reste pas vide : la barre montre le chemin vers
  // l'ouverture. Elle avance seule et se vérifie sur un calendrier.
  verifier('la landing montre la progression vers l\'ouverture',
    /progressionVersLancement\(\)/.test(reveal))
  verifier('et annonce le nombre de jours restants',
    /joursAvantLancement\(\)/.test(reveal) && /J-\{restant\}/.test(reveal))

  // La progression, EXÉCUTÉE : c'est une mesure, pas une décoration.
  const pDebut = progressionVersLancement(new Date('2026-08-01T10:00:00+02:00'))
  const pMilieu = progressionVersLancement(new Date('2026-09-01T12:00:00+02:00'))
  const pVeille = progressionVersLancement(new Date('2026-09-30T12:00:00+02:00'))
  const pApres = progressionVersLancement(new Date('2026-11-01T12:00:00+01:00'))
  verifier('la barre part de zéro le jour de l\'annonce', pDebut === 0, `${pDebut}%`)
  verifier('elle avance vraiment entre l\'annonce et l\'ouverture',
    pDebut < pMilieu && pMilieu < pVeille, `${pDebut} puis ${pMilieu} puis ${pVeille}`)
  verifier('elle est pleine une fois l\'ouverture passée', pApres === 100, `${pApres}%`)
  verifier('elle ne dépasse jamais cent', pApres <= 100 && pVeille <= 100)
  verifier('elle avance assez pour se voir bouger d\'un jour à l\'autre',
    pVeille - pMilieu >= 30, `${pVeille - pMilieu} points sur le dernier mois`)
  // ⚠️ REPOINTÉE LE 17/12 : « seuil » désigne désormais celui de l'offre ;
  // l'ancien seuil de déblocage se dit « nombre de commerces à atteindre ».
  verifier('et le dit sans ambiguïté sur ce qui a disparu',
    /pas de nombre de commerces à atteindre/.test(reveal))

  // c ter) LA FENÊTRE « TRIBU » (demandée par Alex le 20/08).
  // Elle répond aux trois objections d'un commerçant qui hésite. Écrite mais
  // jamais montée, elle serait exactement le défaut de l'onboarding : du code
  // vivant que personne ne voit.
  // ⚠️ REPOINTÉE LE 14/10 : la fenêtre « tribu » est PARTIE avec la landing v2
  // (Alex : « trop lourde »). Ses trois réponses vivent maintenant dans la
  // page elle-même : « Ce que ça t'engage : rien », la page qui reste quand on
  // part, Exister gratuit à vie. Ce qu'on garde de ses gardes, c'est ce qui
  // vaut pour toute la page : aucun flou (gel du défilement iPhone), aucune
  // hauteur en `vh`, et aucun pavé qui surgit par-dessus le texte.
  verifier("la page ne fait plus surgir de fenêtre par-dessus le texte",
    !/function FenetreTribu|<FenetreTribu[\s/>]/.test(reveal))
  verifier("ses réponses vivent dans la page : rien n'engage",
    /À quoi ça t&rsquo;engage&nbsp;\?/.test(reveal) && /Tu pars quand tu veux, sans préavis\./.test(reveal))
  // ✅ REPOINTÉE LE 17/12 : plus de formule Exister ; la réponse à « et si je
  // veux juste rester visible » est la page qui reste, gratuitement, à vie.
  verifier("et la page reste en ligne gratuitement, dit en toutes lettres",
    /ta page reste en ligne\. Gratuitement\. À vie\./.test(reveal),
    "c'est la réponse à « et si je veux juste rester visible »")
  verifier("la page n'utilise aucun flou, qui gèle le défilement iPhone",
    !/blur\(/.test(reveal))
  verifier("la page ne mesure rien en vh",
    !/[^d]vh\b/.test(reveal))

  // d) Les réseaux sociaux, une seule source pour trois surfaces.
  verifier("l'adresse Facebook est celle de la page Yoppaa",
    FACEBOOK_URL === 'https://www.facebook.com/yoppaaapp/', FACEBOOK_URL)
  // ⚠️ CETTE GARDE EXIGEAIT `FACEBOOK_URL` DANS LA PAGE, donc la seule forme
  // qui existait le jour où elle a été écrite. Le 26/08, le hero est passé à
  // la liste complète pour afficher Instagram : la constante a disparu du
  // fichier et la garde a refusé une amélioration juste. Verrouillage de forme,
  // le quatrième de la journée.
  //
  // Ce qu'il faut protéger n'est pas le nom d'une constante : c'est que la
  // landing affiche TOUS les réseaux de la liste, et qu'elle les affiche DEUX
  // fois — dans le hero, où Alex recrute, et dans le pied de page.
  const blocsReseaux = reveal.split('RESEAUX.map').length - 1
  verifier('la landing affiche les réseaux dans le hero ET dans le pied',
    blocsReseaux >= 2, `${blocsReseaux} bloc(s)`)
  // ⚠️ INSTAGRAM AUSSI, depuis le 26/08. Le compte s'écrit `yoppaa.app`, avec
  // un point : un profil recopié de travers pointe dans le vide, et Google
  // range alors l'entreprise et le compte comme deux entités étrangères.
  verifier("l'adresse Instagram est celle du compte Yoppaa",
    INSTAGRAM_URL === 'https://www.instagram.com/yoppaa.app/', INSTAGRAM_URL)
  verifier('les deux réseaux sont publiés ensemble',
    RESEAUX_URLS.includes(FACEBOOK_URL) && RESEAUX_URLS.includes(INSTAGRAM_URL),
    RESEAUX_URLS.join(' | '))
  verifier("le balisage relie Instagram à l'entreprise aussi",
    (jsonLdLanding()['@graph'].find(n => n['@type'] === 'Organization').sameAs || []).includes(INSTAGRAM_URL))
  verifier("le balisage relie la page Facebook à l'entreprise",
    (jsonLdLanding()['@graph'].find(n => n['@type'] === 'Organization').sameAs || []).includes(FACEBOOK_URL),
    'sans `sameAs`, Google voit deux entités qui ne se connaissent pas')
  verifier("aucune adresse de réseau n'est recopiée dans la landing",
    !/facebook\.com/.test(reveal),
    'elle doit venir de lib/reseaux, sinon une des copies pointera un jour dans le vide')
}

// ═══════════════════════════════════════════════════════════════════════════
// 🔴 LE COMMERÇANT DOIT POUVOIR S'INSCRIRE DEPUIS LA LANDING (26/08)
// ═══════════════════════════════════════════════════════════════════════════
//
// Toute la page lui parle : mockups de son tableau de bord, formules, réponse
// à ses trois objections. Puis il arrivait en bas et le SEUL geste disponible
// était de laisser son email dans une liste d'attente destinée aux habitants.
// Aucun lien vers /signup n'existait nulle part. Ce n'étaient pas les
// publications d'Alex qui manquaient de force : elles menaient à un cul-de-sac.
{
  const reveal = readFileSync('app/components/LandingReveal.js', 'utf8')

  // ⚠️ DEUX BOUTONS, PAS UN. Celui de la section des formules attrape le
  // commerçant au moment où il vient de lire les prix, c'est-à-dire au moment
  // où il décide. Compter les occurrences, sinon retirer l'un des deux
  // laisserait la garde verte sur l'autre : cinq fois aujourd'hui.
  // ⚠️ TROIS, PAS DEUX. Le bouton d'en-tête, celui de la section des formules,
  // et celui du bloc final. Le premier FAISAIT DÉFILER vers le formulaire des
  // habitants : le commerçant le plus décidé, celui qui clique dès l'arrivée,
  // était le plus mal servi. Trouvé par une mutation du banc, pas à la
  // relecture.
  const liens = reveal.split('href="/signup"').length - 1
  verifier('les trois boutons commerçant mènent au signup',
    liens >= 3, `${liens} lien(s) trouvé(s)`)
  verifier("et aucun ne fait plus défiler le commerçant vers le formulaire",
    !/allerAuForm\('commercant'\)/.test(reveal))
  verifier('et le bouton dit le geste, pas la destination',
    /J&rsquo;inscris mon commerce/.test(reveal))

  // ⚠️ LE COMPTE DE JOURS N'EST JAMAIS ÉCRIT EN DUR. « 100 » est calculé depuis
  // les deux dates : tapé à la main, il deviendrait un mensonge daté.
  //
  // ⚠️ ET L'AVANCE SE DIT EN MOTS, JAMAIS EN CHIFFRE. Décision d'Alex du
  // 20/08, déjà gardée plus haut : un second nombre sur la page, même exact,
  // « peut être interprété comme mensonger ». J'ai enfreint cette règle en
  // écrivant le bloc ci-dessous, et c'est cette garde-là qui m'a arrêté.
  //
  // ⚠️ GARDE RETIRÉE, PAS RAFISTOLÉE. J'avais écrit ici une vérification qui
  // découpait « les 140 caractères après la phrase » pour y chercher un
  // chiffre : c'est exactement LA FENÊTRE DE N CARACTÈRES QUI LIT CHEZ LE
  // VOISIN, piège déjà consigné le 15/08. Elle a rougi dès qu'un second bloc a
  // porté la même phrase, sans qu'aucune règle ne soit enfreinte.
  //
  // Et elle était redondante : la garde du 20/08, quelques lignes plus haut,
  // interdit DÉJÀ `{joursAvance()}` partout dans la landing, ce qui est la
  // vraie règle d'Alex (un seul chiffre sur la page). Deux gardes pour une
  // règle, dont une fragile, c'est une de trop.
  // ⚠️ REPOINTÉE LE 14/10 : la phrase n'est plus « {joursOffertsAuLancement()}
  // jours offerts à partir du {libelleLancement()} » mais la durée de l'essai,
  // lue dans `ESSAI_JOURS_MINIMUM`, qui pilote aussi la facture.
  // ⚠️ REPOINTÉE LE 17/12 : la page dit tantôt la DATE (régime de lancement),
  // tantôt la DURÉE (après le 31 janvier) ; les deux restent calculées, et
  // aucune n'est écrite en dur dans le texte.
  // ⚠️ REPOINTÉE LE 17/12 (offre unique) : la page dit la DATE du cadeau et le
  // SEUIL de l'offre ; les deux restent calculés, jamais écrits en dur.
  const blocsSeuil = reveal.split('{SEUIL_GRATUIT_MOIS}').length - 1
  const blocsDate = reveal.split('libelleDernierJourGratuit(').length - 1
  const texteVisible = sansCommentaires(reveal)
  verifier('le seuil et la date de l’offre restent calculés partout où ils sont dits',
    blocsSeuil >= 6 && blocsDate >= 4 && !/28 février|\b60 commandes|39\s*€|30 jours offerts/.test(texteVisible),
    `${blocsSeuil} seuil(s), ${blocsDate} date(s)`)

  // ⚠️ UN SEUL GESTE PAR PUBLIC (Alex, 26/08 : « le commerçant ne sait pas où
  // il doit s'inscrire »). Le formulaire de préinscription proposait EN PLUS
  // « Je suis commerçant » : le commerçant y laissait son email et repartait
  // sans compte, en croyant s'être inscrit. Deux chemins pour le même
  // visiteur, dont un qui ne mène nulle part.
  verifier('le formulaire ne redemande plus qui tu es',
    !/type_utilisateur: opt\.val/.test(reveal),
    'le sélecteur habitant/commerçant ouvrait un second chemin au commerçant')
  verifier('et il ne réclame plus le nom d\'un commerce',
    !/required=\{form\.type_utilisateur === 'commercant'\}/.test(reveal))
  // ⚠️ ET AUCUN APPELANT NE PEUT LE REMETTRE DANS CET ÉTAT : sans champ pour
  // le nom du commerce, un formulaire en mode « commercant » serait invalide
  // sans que rien ne le dise.
  verifier('aucun lien ne peut basculer le formulaire en mode commerçant',
    /if \(typeUtilisateur === 'yopper'\)/.test(reveal))
  // Les deux publics sont ANNONCÉS, chacun au-dessus de son geste.
  verifier('chaque public est nommé au-dessus de son propre geste',
    /\{LIBELLE_COMMERCANT\}/.test(reveal) && /\{LIBELLE_HABITANT\}/.test(reveal))

  // L'adresse courte des publications Facebook et Instagram.
  const pro = readFileSync('app/pro/page.tsx', 'utf8')
  verifier('/pro existe et mène à l\'inscription', /redirect\('\/signup\?via=pro'\)/.test(pro))
  // ⚠️ UN `href` EST UNE CHAÎNE, RIEN NE LE VOIT. La cible doit exister sur le
  // disque, sinon le lien le plus visible de la page mène à un 404.
  verifier('et la page d\'inscription existe vraiment',
    existsSync('app/signup/page.js') || existsSync('app/signup/page.tsx'))
}

// ═══ L'ANCRE DU PAPIER LAISSÉ EN BOUTIQUE (29/08) ════════════════════════
//
// ⚠️ UN QR IMPRIMÉ NE SE CORRIGE PLUS. Le QR de l'A4 commerçant vise
// `/?via=kit#commercants`. Le jour où quelqu'un renomme ou retire cet `id`,
// rien ne casse, rien ne rougit, aucune page n'est en erreur : les exemplaires
// déjà distribués ouvrent simplement la landing en haut, côté Yopper, et le
// commerçant referme avant d'avoir trouvé ce qui le concerne.
//
// C'est le défaut le plus silencieux qu'on puisse produire, parce que le
// support est en papier et qu'on ne le rappelle pas.
{
  const brut = lire('app/components/LandingReveal.js')
  verifier('la section commerçant porte son ancre pour le QR imprimé',
    /<section id="commercants"/.test(brut),
    'l\'ancre #commercants a disparu : les A4 déjà distribués tombent en haut de page')
  // ⚠️ ET ELLE RESTE LA SECTION COMMERÇANT : une ancre juste, posée au mauvais
  // endroit, est aussi fausse qu'une ancre absente.
  const apres = brut.slice(brut.indexOf('<section id="commercants"'))
  verifier('et elle est bien posée sur le bloc « Pour les commerçants »',
    /Pour les commerçants/.test(apres.slice(0, 900)),
    'l\'ancre existe mais ne coiffe plus la section commerçant')
}

// ═══ LE RÈGLEMENT DU CONCOURS ════════════════════════════════════════════
//
// 🔴 C'EST UN DOCUMENT CONTRACTUEL. Il fait foi face aux participants, et
// l'article 13 interdit d'en retirer quoi que ce soit après le début. Ses
// dates et ses montants se cassent donc en silence : rien, dans le produit, ne
// dépend d'eux, et aucun écran ne rougit si une date se contredit.
//
// ⚠️ CE QUI A ÉTÉ PAYÉ LE 24/09 : l'annexe listait sept commerces de
// démonstration relevés le 15/09. En neuf jours, ils avaient TOUS été
// renommés. La liste aurait été publiée fausse, et le règlement interdit de la
// compléter après le début. Une liste de noms vaut à une date ; une définition
// vaut toujours.
{
  const reg = sansCommentaires(lire('app/concours/page.js'))

  // Les trois dates vivent dans un seul objet : on vérifie qu'elles y sont
  // encore, et qu'elles disent la même chose que ce qu'Alex a décidé.
  verifier('le règlement ouvre au 24 septembre 2026 à 20 h',
    /debut: 'jeudi 24 septembre 2026 à 20 h'/.test(reg))
  verifier('les participations se ferment le 31 octobre',
    /finParticipations: 'samedi 31 octobre 2026 à 23 h 59'/.test(reg))
  verifier('et le constat tombe le 7 novembre',
    /constat: 'samedi 7 novembre 2026 à 23 h 59'/.test(reg))
  // 🔴 LES SEPT JOURS D'ÉCART SONT UNE DÉCISION D'ALEX (15/09) : sans eux,
  // celui qui commente le dernier soir compte les fiches et connaît presque la
  // réponse. C'est la règle, pas la date, qu'on mesure ici.
  {
    const lire1 = (cle) => (reg.match(new RegExp(`${cle}: '[^']*?(\\d{1,2}) (\\w+) 2026`)) || []).slice(1)
    const MOIS = { janvier: 0, février: 1, mars: 2, avril: 3, mai: 4, juin: 5, juillet: 6, août: 7, septembre: 8, octobre: 9, novembre: 10, décembre: 11 }
    const jour = (cle) => { const [j, m] = lire1(cle); return (j && m in MOIS) ? new Date(2026, MOIS[m], Number(j)) : null }
    const fin = jour('finParticipations'), cons = jour('constat'), deb = jour('debut')
    const ecart = (fin && cons) ? Math.round((cons - fin) / 86400000) : null
    verifier('sept jours séparent la dernière participation du constat', ecart === 7,
      `écart lu : ${ecart} jour(s)`)
    verifier('et le concours ouvre avant de se fermer', deb && fin && deb < fin)
  }

  // 🔴 L'ANNEXE NE LISTE PLUS DE NOMS. Une liste de commerces se périme en
  // quelques jours, et publiée fausse elle ne peut plus être corrigée.
  verifier('l’annexe ne publie plus de liste de commerces',
    !/COMMERCES_DEMONSTRATION/.test(reg),
    'une liste de noms vaut à une date, et celle du 15/09 était déjà fausse le 24')
  verifier('elle définit ce qu’est une fiche de démonstration',
    /créée par l'organisateur, et non par un commerçant/.test(reg))
  // ⚠️ LA PROTECTION DU PARTICIPANT : l'exclusion vaut que les fiches soient
  // encore en ligne ou non, puisque la revue d'un store peut retarder leur
  // retrait.
  verifier('et l’exclusion vaut même si les fiches sont encore publiées',
    /qu'elles soient encore publiées ou non au moment du constat/.test(reg))
  // 🔴 AUCUNE DATE DE RETRAIT PROMISE : le règlement s'y engageait au 1er
  // octobre, alors que la décision du 23/09 est de ne pas y toucher pendant
  // une revue. Un contrat ne promet pas une date qu'on ne maîtrise pas.
  verifier('le règlement ne promet plus de retirer les fiches à une date',
    !/retirées de l'application au plus tard/.test(reg))

  // Les paliers, et le plafond qui doit rester cohérent avec eux.
  verifier('les seuils de commerces sont 50, 75 et 100',
    /à partir de 50 commerces/.test(reg) && /à partir de 75 commerces/.test(reg) && /à partir de 100 commerces/.test(reg))
  verifier('et les montants n’ont pas bougé',
    /un bon de cent euros/.test(reg) && /un bon de deux cents euros/.test(reg) && /un bon de trois cents euros/.test(reg))
  // 🔴 4 bons de 50 € (grille abonnés) + 300 € (palier haut) = 500 €, soit
  // exactement le plafond annoncé. Monter un montant sans monter le plafond
  // ferait promettre plus que ce qu'on s'autorise à donner.
  verifier('le plafond annoncé couvre encore le cumul maximal des deux grilles',
    /ne peut en aucun cas excéder cinq cents euros/.test(reg)
      && /4 bons de cinquante euros/.test(reg))
}

// ═══ L'OUVERTURE À CONFIRMER (Alex, 30/09 au soir) ═══════════════════════════
//
// « Aucun commerçant n'est online » : la date du 1er octobre aurait basculé
// toute seule le discours (landing, kit, affichette, emails) le 01/10 à 10 h.
// L'ouverture se fera à la main. Ces gardes EXÉCUTENT les phrases et les
// emails, puis visent les écrans : aucune date, aucun compte à rebours tant
// que le drapeau est levé.
{
  const L = await import('../lib/lancement.js')
  // ⚠️ REPOINTÉES LE 14/10 : Alex a basculé l'ouverture (« tout ce soir »,
  // apps publiées). La date est décidée, au 14 octobre ; la forme sans date
  // reste vérifiée avec `datee: false`, pour le jour où on en aurait besoin.
  verifier('🔴 l’ouverture est DÉCIDÉE (Alex, 14/10)', L.OUVERTURE_A_CONFIRMER === false && L.ouvertureDatee() === true)
  verifier('🔴 sans date décidée, on resterait AVANT l’ouverture, même en 2027',
    L.avantLancement(new Date('2027-03-01T12:00:00Z'), { datee: false }) === true)
  verifier('avec une date décidée, la date reprend la main',
    L.avantLancement(new Date('2026-10-14T12:00:00Z'), { datee: true }) === false
      && L.avantLancement(new Date('2026-10-13T12:00:00Z'), { datee: true }) === true)
  verifier('🔴 et à la mise en ligne, on est APRÈS l’ouverture (aucun texte d’avant ne survit)',
    L.avantLancement(new Date('2026-10-15T08:00:00+02:00')) === false && L.avantLancement() === false)
  const paires = [
    ['quandOuverture', 'le 14 octobre', 'très bientôt'],
    ['depuisLOuverture', 'à partir du 14 octobre', 'dès l’ouverture'],
    ['desLOuverture', 'dès le 14 octobre', 'dès l’ouverture'],
    ['jusquALOuverture', 'jusqu’au 14 octobre', 'jusqu’à l’ouverture'],
    ['aLOuverture', 'le 14 octobre', 'à l’ouverture'],
    ['lOuverture', 'le 14 octobre', 'l’ouverture'],
    ['leJourJ', 'le 14 octobre', 'le jour de l’ouverture'],
  ]
  for (const [f, datee, sansDate] of paires) {
    verifier(`${f} : datée « ${datee} », sinon « ${sansDate} »`,
      L[f]({ datee: true }) === datee && L[f]({ datee: false }) === sansDate && L[f]() === datee,
      `${L[f]({ datee: true })} / ${L[f]({ datee: false })} / ${L[f]()}`)
  }
  verifier('la date d’avec l’année, quand elle est décidée', L.quandOuverture({ avecAnnee: true, datee: true }) === 'le 14 octobre 2026')
  verifier('une capitale en début de phrase', L.majuscule('le jour de l’ouverture') === 'Le jour de l’ouverture' && L.majuscule('') === '')

  // Les emails, RENDUS : aucune date d'ouverture n'y survit.
  const R = await import('../lib/resend.js')
  const validation = R.emailValidationCommercant({ nom: 'Test', slug: 'test', avant_lancement: true })
  // ⚠️ RÉORIENTÉE LE 13/10 : l'email de publication parle au présent (Alex,
  // tableau) ; il ne promet aucune date ET ne parle plus d'ouverture du tout.
  verifier('🔴 l’email de publication ne promet aucune date, ni ouverture à venir',
    !/1er octobre/.test(validation) && !/l’ouverture|très bientôt/.test(validation))
  const kit = R.emailKitBienvenue({ nom_commercant: 'Test', slug: 'test', avant_lancement: true })
  // ⚠️ REPOINTÉES LE 14/10 (ouverture basculée). Le kit d'AVANT n'est plus
  // envoyé (`avant_lancement` vaut `avantLancement()`, faux désormais) : on
  // vérifie celui d'APRÈS, qui ne doit promettre aucune ouverture à venir.
  verifier('🔴 l’appelant du kit lit la règle d’ouverture',
    /avant_lancement: avantLancement\(\)/.test(lire('app/api/kit/envoyer/route.js')))
  const kitApres = R.emailKitBienvenue({ nom_commercant: 'Test', slug: 'test', avant_lancement: false })
  verifier('🔴 l’email du kit d’après ne promet aucune ouverture à venir',
    !/1er octobre|très bientôt|l’ouverture|préinscription/i.test(kitApres) && /ta page est en ligne/.test(kitApres))
  void kit
  const RL = await import('../lib/resend-landing.js')
  // 🔴 Le merci de préinscription, APRÈS : il disait « l'app ouvre … : tu
  // recevras un email ce jour-là », une promesse déjà dépassée pour qui
  // s'inscrit après l'ouverture.
  for (const type of ['commercant', 'yopper']) {
    const merci = RL.emailMerciPreinscription({ mode_landing: 'reveal', type_utilisateur: type })
    verifier(`🔴 le merci de préinscription (${type}) dit que c’est OUVERT`,
      /Yoppaa est ouvert/.test(merci) && !/très bientôt|ce jour-là|L'app ouvre|rapproche la tienne de son ouverture/.test(merci),
      type)
  }
  verifier('🔴 le merci commerçant mène à l’inscription', /www\.yoppaa\.app\/signup/.test(RL.emailMerciPreinscription({ mode_landing: 'reveal', type_utilisateur: 'commercant' })))
  verifier('🔴 le merci habitant mène à l’app', /www\.yoppaa\.app\/commander/.test(RL.emailMerciPreinscription({ mode_landing: 'reveal', type_utilisateur: 'yopper' })))
  // La date est décidée : le balisage Google la publie, et c'est la bonne.
  verifier('🔴 le balisage Google publie la VRAIE date d’ouverture',
    jsonLdLandingString().includes('"datePublished":"2026-10-14"'))
  // La description Google de la landing : plus de « Lancement le … ».
  const pageAccueil = sansProse(lire('app/page.tsx'))
  verifier('🔴 la description Google ne dit plus « Lancement » une fois ouvert',
    /avantLancement\(\)\s*\?\s*`Lancement \$\{quandOuverture/.test(pageAccueil)
      && (pageAccueil.match(/\$\{finDescription\(\)\}/g) || []).length === 2
      && !/Lancement \$\{quandOuverture\(\{ avecAnnee: true \}\)\}\.`,\n/.test(pageAccueil))
  // Le formulaire des habitants : plus de « Me prévenir du lancement ».
  const rvForm = sansProse(lire('app/components/LandingReveal.js'))
  verifier('🔴 le formulaire des habitants ne promet plus « le lancement » une fois ouvert',
    /avantLancement\(\) \? 'Me prévenir du lancement' : 'Me prévenir'/.test(rvForm)
      && /On te prévient dès que tes commerçants arrivent sur Yoppaa/.test(rvForm)
      && /être prévenu de l&rsquo;arrivée de mes commerçants/.test(rvForm))

  // Les écrans : chaque date a sa branche « à confirmer ».
  const rv = sansProse(lire('app/components/LandingReveal.js'))
  // ⚠️ REPOINTÉE LE 14/10 : la landing v2 n'a plus de compte à rebours ni de
  // ligne « Lancement officiel » (aucune date d'offre, 100 jours dès
  // l'inscription). La garde se durcit au lieu de disparaître : plus AUCUN
  // compte à rebours, daté ou non.
  verifier('🔴 pas de compte à rebours sur la landing', !/CompteurLancement|calculerTemps/.test(rv))
  verifier('🔴 ni de barre « J-N »', /const barreLancement = restant > 0 && ouvertureDatee\(\) \? \(/.test(rv))
  verifier('et aucune ligne « Lancement officiel » sans date décidée', !/Lancement officiel/.test(rv))
  verifier('le merci du formulaire ne donne pas rendez-vous à une date', /'Bien reçu 🟣 On te prévient dès l’ouverture\. À très vite !'/.test(lire('app/components/LandingReveal.js')))
  const nbDates = (rv.match(/\{libelleLancement\(\)\}|\$\{libelleLancement\(\)\}/g) || []).length
  const nbBranches = (rv.match(/ouvertureDatee\(\)/g) || []).length
  verifier('🔴 chaque date de la landing a sa branche « à confirmer »', nbBranches >= nbDates, `${nbDates} dates, ${nbBranches} branches`)
  // ⚠️ REPOINTÉE LE 14/10 : les deux descriptions passent par
  // `finDescription()`, qui ne dit « Lancement … » qu'avant l'ouverture.
  verifier('🔴 les DEUX meta descriptions ne donnent aucune date brute',
    (lire('app/page.tsx').match(/\$\{finDescription\(\)\}/g) || []).length === 2
      && (lire('app/page.tsx').match(/Lancement \$\{quandOuverture\(\{ avecAnnee: true \}\)\}\./g) || []).length === 1
      && !/libelleLancement|1er octobre/.test(sansProse(lire('app/page.tsx'))))
  for (const [nom, f] of [['l’affichette', 'app/affichette/[slug]/page.js'], ['l’inscription', 'app/signup/page.js'], ['le kit', 'app/kit/[slug]/KitClient.js'], ['le brand-kit', 'app/brand-kit/commercant/page.js'], ['les emails', 'lib/resend.js'], ['l’email de merci', 'lib/resend-landing.js']]) {
    verifier(`🔴 ${nom} ne lit plus la date brute`, !/libelleLancement\(/.test(sansProse(lire(f))))
  }
}

// ═══ ✅ « TA COMMUNE DÉMARRE » (Alex, 15/10, le jour où les apps sortent) ═════
//
// Sans aucun commerce publié autour, le Yopper lisait « Aucun résultat ·
// Essaie une autre catégorie ou recherche » : il croyait avoir mal cherché.
{
  const accueil = sansProse(lire('app/commander/page.js'))
  verifier('🔴 une liste vide SANS filtre dit que la commune démarre',
    /\) : commercants\.length === 0 \? \([\s\S]{0,2500}Ta commune démarre/.test(accueil))
  verifier('🔴 et propose de suggérer un commerce (onglet Tribu)',
    /Ta commune démarre[\s\S]{0,900}<button onClick=\{\(\) => setOnglet\('tribu'\)\}[\s\S]{0,400}Suggérer un commerce/.test(accueil))
  verifier('⚠️ un filtre qui ne trouve rien garde « Aucun résultat »',
    /\) : commercantsFiltres\.length === 0 \? \([\s\S]{0,700}Aucun résultat/.test(accueil))
  verifier('⚠️ et le chargement passe avant (pas de « Ta commune démarre » pendant qu’on charge)',
    accueil.indexOf('commercesEnChargement && commercants.length === 0 ?') > -1
      && accueil.indexOf('commercesEnChargement && commercants.length === 0 ?') < accueil.indexOf('Ta commune démarre'))
}

console.log(`\n${ok} vérifications passées, ${ko} en échec.`)
if (ko > 0) {
  console.log('\nÉCHECS :')
  echecs.forEach(e => console.log('  ✕ ' + e))
  process.exit(1)
}
console.log('Offre de lancement et balisage verts.')
