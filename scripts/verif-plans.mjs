// Vérifie que TOUTE clé passée à canDo() existe vraiment dans la matrice des
// formules, et que la matrice est cohérente d'un palier à l'autre.
//
// POURQUOI CE FICHIER. `canDo(plan, 'feature')` renvoie `false` quand la clé
// n'existe pas, exactement comme quand la formule ne l'ouvre pas. Une faute de
// frappe ne casse donc RIEN de visible : elle ferme silencieusement une
// fonctionnalité, ou en ouvre une par un chemin détourné. On a déjà été mordus
// par `canDo(plan, 'prix')` au lieu de `prix_affiches`, qui affichait à tort
// une bannière « demande les prix » chez des commerçants qui les affichent.
//
// Aucun test unitaire classique n'attrape ça : il faut confronter le CODE à la
// matrice. C'est ce que fait ce fichier, en lisant les sources.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'
import {
  PLAN_FEATURES, canDo, canDoAvecCategorie, resolvePlan, getPillsStatut,
  planEffectif, peut, statutFonction, planPourGarder, essaiProposable,
  FONCTION_INCLUSE, FONCTION_ESSAI_POSSIBLE, FONCTION_EN_ESSAI, FONCTION_FERMEE,
  formuleDOrigine, peutRevenirASaFormule,
  OFFRE_UNIQUE, planEnEssai, planIa,
} from '../lib/plans.js'
import { dernierJourAvant, dernierJourGratuit } from '../lib/lancement.js'
import { PALIER_OFFRE_UNIQUE } from '../lib/offre.js'

const racine = process.cwd()
const DOSSIERS = ['app', 'lib']

function fichiersJs(dossier, acc = []) {
  for (const entree of readdirSync(dossier)) {
    if (entree === 'node_modules' || entree === '.next') continue
    const chemin = join(dossier, entree)
    if (statSync(chemin).isDirectory()) fichiersJs(chemin, acc)
    // plans.js est le site de DÉFINITION : ses propres appels à canDo portent
    // une variable, pas une clé, et n'ont rien à vérifier.
    else if (extname(chemin) === '.js' && !chemin.endsWith('plans.js')) acc.push(chemin)
  }
  return acc
}

// Découpe les arguments d'un appel en respectant les parenthèses et les
// chaînes : une découpe naïve sur la virgule casserait sur canDo(f(a,b), 'x').
function argumentsDe(source, debut) {
  let profondeur = 0, courant = '', args = [], guillemet = null
  for (let i = debut; i < source.length; i++) {
    const c = source[i]
    if (guillemet) {
      courant += c
      if (c === guillemet && source[i - 1] !== '\\') guillemet = null
      continue
    }
    if (c === '"' || c === "'" || c === '`') { guillemet = c; courant += c; continue }
    if (c === '(' || c === '[' || c === '{') profondeur++
    if (c === ')' && profondeur === 0) { args.push(courant.trim()); return args }
    if (c === ')' || c === ']' || c === '}') profondeur--
    if (c === ',' && profondeur === 0) { args.push(courant.trim()); courant = ''; continue }
    courant += c
  }
  return args
}

// ⚠️ LE SCANNER LISAIT LES COMMENTAIRES, DANS LES DEUX SENS.
// Trouvé le 26/08 : un commentaire qui CITE un appel fautif en exemple, pour
// mettre en garde contre lui, était compté comme un vrai appel et faisait
// rougir le banc. C'était le symptôme visible. L'invisible est bien pire : un
// `canDo(plan, 'commande')` MIS EN COMMENTAIRE comptait comme un usage réel,
// donc une clé pouvait passer pour utilisée alors que plus rien ne l'appelait.
// C'est la famille des tests faussement verts, dans sa forme « le commentaire
// valide la garde ».
//
// ⚠️ LES LIGNES SONT VIDÉES, JAMAIS RETIRÉES : ce scanner rend des numéros de
// ligne, et les décaler rendrait chacun de ses messages faux.
function sansCommentaires(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (bloc) => '\n'.repeat((bloc.match(/\n/g) || []).length))
    .split('\n').map(l => (/^\s*\/\//.test(l) ? '' : l)).join('\n')
}

const clesTrouvees = new Map()   // cle -> [fichier:ligne]
const clesDynamiques = []

for (const dossier of DOSSIERS) {
  for (const fichier of fichiersJs(join(racine, dossier))) {
    const source = sansCommentaires(readFileSync(fichier, 'utf8'))
    const regex = /\bcanDo(?:AvecCategorie)?\s*\(/g
    let m
    while ((m = regex.exec(source)) !== null) {
      // On ignore la DÉFINITION de la fonction elle-même.
      const avant = source.slice(Math.max(0, m.index - 20), m.index)
      if (/function\s+$/.test(avant) || /export function\s+$/.test(avant)) continue
      const args = argumentsDe(source, m.index + m[0].length)
      const second = args[1]
      if (!second) continue
      const ligne = source.slice(0, m.index).split('\n').length
      const ref = `${fichier.replace(racine + '\\', '').replace(racine + '/', '')}:${ligne}`
      const litteral = /^'([^']+)'$|^"([^"]+)"$/.exec(second)
      if (litteral) {
        const cle = litteral[1] || litteral[2]
        if (!clesTrouvees.has(cle)) clesTrouvees.set(cle, [])
        clesTrouvees.get(cle).push(ref)
      } else {
        clesDynamiques.push(`${ref} → ${second}`)
      }
    }
  }
}

let ko = 0
const cheminsMatrice = Object.keys(PLAN_FEATURES)
const toutesLesCles = new Set(cheminsMatrice.flatMap(p => Object.keys(PLAN_FEATURES[p])))

console.log(`${clesTrouvees.size} clés distinctes utilisées dans le code, ${toutesLesCles.size} déclarées dans la matrice.\n`)

// ─── 1. Toute clé utilisée doit exister ───────────────────────────────────
for (const [cle, refs] of [...clesTrouvees].sort()) {
  if (!toutesLesCles.has(cle)) {
    ko++
    console.log(`  ✕ clé INCONNUE « ${cle} » → ${refs.join(', ')}`)
  }
}

// ─── 2. Toute clé doit être déclarée dans TOUS les paliers ────────────────
// Une clé absente d'un palier y vaut `undefined`, donc false : la formule
// ferme la fonctionnalité sans que personne ne l'ait décidé.
for (const cle of toutesLesCles) {
  const manquants = cheminsMatrice.filter(p => !(cle in PLAN_FEATURES[p]))
  if (manquants.length > 0) {
    ko++
    console.log(`  ✕ « ${cle} » n'est pas déclarée dans : ${manquants.join(', ')}`)
  }
}

// ─── 3. Cohérence des paliers : Vendre ⊇ Communiquer ⊇ Exister ────────────
// Un palier supérieur ne doit jamais RETIRER ce qu'un palier inférieur ouvre.
const ORDRE = ['exister', 'communiquer', 'vendre']
for (let i = 1; i < ORDRE.length; i++) {
  const bas = PLAN_FEATURES[ORDRE[i - 1]], haut = PLAN_FEATURES[ORDRE[i]]
  if (!bas || !haut) continue
  for (const cle of Object.keys(bas)) {
    if (bas[cle] === true && haut[cle] !== true) {
      ko++
      console.log(`  ✕ régression de palier : « ${cle} » est ouverte en ${ORDRE[i - 1]} mais fermée en ${ORDRE[i]}`)
    }
  }
}

// ─── 4. Garde-fous de comportement ────────────────────────────────────────
function verifier(nom, condition) {
  if (condition) return
  ko++
  console.log(`  ✕ ${nom}`)
}
verifier('une clé inexistante renvoie false', canDo('vendre', 'cette_cle_nexiste_pas') === false)
verifier('un plan inconnu renvoie false', canDo('plan_bidon', 'commande') === false)
verifier('un plan null renvoie false', canDo(null, 'commande') === false)
verifier('les alias legacy sont résolus', resolvePlan('full') != null && resolvePlan('on') != null)
verifier('la commande reste alimentaire', canDoAvecCategorie('vendre', 'commande', 'vitrine') === false)
verifier('le RDV reste vitrine', canDoAvecCategorie('vendre', 'rdv', 'alimentaire') === false)
verifier('le RDV passe chez une vitrine', canDoAvecCategorie('vendre', 'rdv', 'vitrine') === true)

// ⚠️ LE SCANNER LUI-MÊME, MIS À L'ÉPREUVE. Il vient d'être corrigé pour ne
// plus lire les commentaires ; un correctif de banc qui ne se vérifie pas ne
// vaut pas mieux que le défaut qu'il prétend fermer.
{
  const echantillon = [
    "// canDo(plan, 'cle_commentee')",
    "  /* canDo(plan, 'cle_en_bloc') */",
    "const vrai = canDo(plan, 'commande')",
    "const url = 'https://exemple.be/a//b'",
  ].join('\n')
  const nettoye = sansCommentaires(echantillon)
  verifier('un appel mis en commentaire ne compte pas comme un usage',
    !/cle_commentee/.test(nettoye) && !/cle_en_bloc/.test(nettoye))
  verifier('mais le vrai appel survit', /canDo\(plan, 'commande'\)/.test(nettoye))
  verifier('et une adresse web n\'est pas prise pour un commentaire',
    /exemple\.be/.test(nettoye))
  verifier('les numéros de ligne ne bougent pas',
    nettoye.split('\n').length === echantillon.split('\n').length)
}

// ═══════════════════════════════════════════════════════════════════════════
// L'INSCRIPTION DOIT POUVOIR SE TERMINER, ET SAVOIR QUAND ELLE ÉCHOUE
// ═══════════════════════════════════════════════════════════════════════════
// 🔴 LE VERROU POSÉ SUR `plan` LE 26/08 A CASSÉ LE SIGNUP LE MÊME JOUR.
// `mettreAJourPlan()` écrit la formule choisie à l'étape 1, et s'exécute pour
// tout commerçant DÉJÀ CONNECTÉ — donc pour tout le monde au retour de la
// confirmation d'email. Le verrou la refusait.
//
// ⚠️ ET PERSONNE NE L'AURAIT VU : l'appel n'a jamais lu son erreur. L'écran
// passait à l'étape suivante avec, en mémoire, une formule que la base n'avait
// pas enregistrée. Le commerçant terminait son inscription en croyant avoir
// pris Vendre et arrivait en Exister.
//
// ⚠️ Un `await` dont on ne lit pas l'erreur n'est pas une écriture, c'est un
// espoir. Cette garde cherche les écritures totalement aveugles sur la fiche,
// pas les demi-aveugles qui lisent `data` sans regarder `error` : c'est la
// classe exacte du défaut, et l'élargir la rendrait bavarde au point qu'on
// cesserait de la lire.
{
  const signup = readFileSync(join(racine, 'app', 'signup', 'page.js'), 'utf8')
  const ecritures = signup.split('\n')
    .map((l, i) => ({ n: i + 1, l }))
    .filter(({ l }) => /supabase\.from\('commercants'\)/.test(l))
  const aveugles = ecritures.filter(({ l }) => !/const \{|let \{/.test(l))
  verifier("chaque écriture du signup sur la fiche lit son résultat",
    aveugles.length === 0,
    aveugles.map(({ n }) => `ligne ${n}`).join(', '))
  verifier("et l'enregistrement de la formule dit au commerçant s'il a échoué",
    /errPlan\) return setError/.test(signup))
}

// ═══════════════════════════════════════════════════════════════════════════
// L'OFFRE UNIQUE : TOUT LE MONDE A TOUT, AVANT ET APRÈS LE 28 FÉVRIER (17/12)
// ═══════════════════════════════════════════════════════════════════════════
// ✅ Alex, 17/12 : « une seule offre, Yoppaa Pro. Tout est inclus pour tous.
// Plus de formules, plus d'essai, plus de dégustation. »
// ⚠️ CES VÉRIFICATIONS EXÉCUTENT LES FONCTIONS, des deux côtés du 28 février :
// c'est la date où l'ancien code fermait tout, et c'est là qu'un reste de
// dégustation se trahirait.
{
  const PENDANT = new Date('2026-11-15T10:00:00Z')
  const APRES   = new Date('2027-03-02T10:00:00Z')
  const INSCRIT = '2026-08-20T09:00:00Z'

  const boulanger = { plan: 'exister',     categorie: 'alimentaire', created_at: INSCRIT }
  const salon     = { plan: 'exister',     categorie: 'vitrine',     created_at: INSCRIT }
  const boutique  = { plan: 'communiquer', categorie: 'detail',      created_at: INSCRIT }
  const payant    = { plan: 'vendre',      categorie: 'alimentaire', created_at: INSCRIT }
  const essayeur  = { ...boulanger, essai_plan: 'vendre' }
  const sansDate  = { plan: 'exister', categorie: 'alimentaire' }
  const tous = { boulanger, salon, boutique, payant, essayeur, sansDate }

  verifier('l\'interrupteur de l\'offre unique est levé', OFFRE_UNIQUE === true)
  for (const [nom, c] of Object.entries(tous)) {
    verifier(`${nom} reçoit le palier de tous, avant ET après le 28 février`,
      planEffectif(c, PENDANT) === PALIER_OFFRE_UNIQUE && planEffectif(c, APRES) === PALIER_OFFRE_UNIQUE)
    verifier(`${nom} n'a plus d'essai, ni proposé ni en cours`,
      planEnEssai(c, PENDANT) === null && essaiProposable(c, PENDANT) === false
      && !peutRevenirASaFormule(c, PENDANT))
  }
  verifier('même un commerçant illisible reçoit le palier de tous',
    planEffectif(null, PENDANT) === PALIER_OFFRE_UNIQUE)

  // L'ancien code fermait la commande d'un Exister le 1er mars : plus jamais.
  verifier('un Exister qui n\'a rien demandé a la commande et les deals',
    peut(boulanger, 'commande', PENDANT) && peut(boulanger, 'deals', PENDANT)
    && peut(boulanger, 'commande', APRES) && peut(boulanger, 'deals', APRES))
  verifier('et l\'écran la dit INCLUSE, jamais « à l\'essai » ni « fermée »',
    statutFonction(boulanger, 'commande', PENDANT) === FONCTION_INCLUSE
    && statutFonction(boulanger, 'commande', APRES) === FONCTION_INCLUSE
    && statutFonction(essayeur, 'commande', PENDANT) === FONCTION_INCLUSE)
  verifier('aucune fonction n\'est plus jamais « fermée » ni « à essayer »',
    Object.values(tous).every(c => Object.keys(PLAN_FEATURES.vendre).every(f => {
      const s1 = statutFonction(c, f, PENDANT), s2 = statutFonction(c, f, APRES)
      return ![FONCTION_ESSAI_POSSIBLE, FONCTION_EN_ESSAI, FONCTION_FERMEE].includes(s1)
        && ![FONCTION_ESSAI_POSSIBLE, FONCTION_EN_ESSAI, FONCTION_FERMEE].includes(s2)
    })))
  verifier('aucune formule n\'est plus jamais proposée « pour garder »',
    Object.values(tous).every(c => ['commande', 'deals', 'rdv', 'fidelite', 'equipe'].every(f => planPourGarder(c, f, PENDANT) === null)))

  // ⚠️ LA CATÉGORIE TRANCHE TOUJOURS. Un boulanger n'aura jamais de prise de
  // rendez-vous : la lui montrer serait promettre ce qui n'arrivera pas.
  verifier('un boulanger n\'a toujours pas le RDV, et il est SANS OBJET pour lui',
    peut(boulanger, 'rdv', PENDANT) === false && statutFonction(boulanger, 'rdv', APRES) === null)
  verifier('un salon a le RDV, inclus, avant et après',
    statutFonction(salon, 'rdv', PENDANT) === FONCTION_INCLUSE && statutFonction(salon, 'rdv', APRES) === FONCTION_INCLUSE)
  verifier('sans catégorie, pas de commande (la catégorie, pas le forfait)',
    peut(null, 'commande', PENDANT) === false)

  // 🔴 L'IA NE SUIT PAS LE PALIER DE TOUS : Sonnet et 200 textes pour chacun
  // coûteraient ~3,30 € par commerçant et par mois (décision du 15/09, gardée
  // jusqu'aux quotas de l'étape 7 : Haiku 5.5, 30 par mois).
  verifier('l\'IA d\'un Exister monte au volume de Communiquer, pas de Vendre',
    planIa(boulanger, PENDANT) === 'communiquer' && planIa(essayeur, PENDANT) === 'communiquer'
    && planIa(sansDate, APRES) === 'communiquer')
  verifier('celui qui avait choisi Vendre garde son volume',
    planIa(payant, PENDANT) === 'vendre')
}

// ═══════════════════════════════════════════════════════════════════════════
// NE PAS VENDRE CE QUI N'EXISTE PAS
// ═══════════════════════════════════════════════════════════════════════════
// ⚠️ LA PAGE D'INSCRIPTION PROMETTAIT UNE FONCTIONNALITÉ QUI N'A JAMAIS ÉTÉ
// ÉCRITE. Le palier Vendre affichait à un commerce de détail « Réservation
// produit + retrait en magasin », avec une fiche détaillée : « le Yopper
// réserve un article, tu le mets de côté, tu reçois la notification, tu
// confirmes la disponibilité ». AUCUNE ligne de code ne consultait cette
// capacité. La fiche client, elle, était honnête et n'affichait rien : le
// commentaire de `lib/plans.js` disait même « ne rien promettre ».
//
// Un commerçant souscrivait donc au palier payant sur du vide, et attendait une
// notification qui n'arriverait jamais.
//
// Décision Alex du 10/08 : la réservation, c'est pour les TABLES de restaurant.
// Le détail vend en ligne, avec retrait au magasin ou expédition.
//
// Même esprit que le test de la page /legal : ce qui est ANNONCÉ doit
// correspondre à ce que le CODE fait.
{
  const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8')
  const sansCommentaires = (src) => src.split(/\r?\n/).map(l => l.replace(/(^|\s)\/\/.*/, '$1')).join('\n')

  for (const chemin of ['lib/plans.js', 'app/signup/page.js']) {
    verifier(`${chemin} ne parle plus de réservation d'article`,
      !/reservation_produit/.test(sansCommentaires(lire(chemin))), chemin)
  }
  const signup = lire('app/signup/page.js')
  verifier('la page d\'inscription ne promet plus de « Réservation produit »',
    !/Réservation produit/.test(signup))
  // Et elle décrit ce qui existe VRAIMENT pour le détail.
  // ⚠️ REPOINTÉE LE 17/12 : la phrase vivait dans la carte Vendre, disparue avec
  // les formules ; le glossaire dit la même chose.
  verifier('elle annonce le retrait en magasin et l\'expédition',
    /venir chercher au magasin, ou se faire envoyer le colis/i.test(signup))
}

// ═══════════════════════════════════════════════════════════════════════════
// LES PASTILLES DE CAPACITÉS — ce qu'un commerçant PAIE doit se voir
// ═══════════════════════════════════════════════════════════════════════════
//
// ⚠️ AUCUN BANC NE LES COUVRAIT, et elles se coupaient en silence depuis le
// 10/08 (Alex, 19/08). Sur la carte du listing, la rangée était en `nowrap`
// avec `overflow: hidden` : `Fidélité` et `Bons cadeaux`, empilées EN DERNIER
// par `getPillsStatut`, tombaient hors de la carte sans le moindre signe.
{
  const COMMERCE_COMPLET = {
    plan: 'vendre', categorie: 'alimentaire',
    fidelite_actif: true, bons_cadeaux_actif: true, livraison_actif: true,
  }
  const cles = getPillsStatut(COMMERCE_COMPLET, { dealActif: true, actuActive: true }).map(p => p.key)
  verifier('un commerce qui a tout activé annonce sa fidélité', cles.includes('fidelite'))
  verifier('et ses bons cadeaux', cles.includes('bons'))
  // ⚠️ ELLES SONT LES DERNIÈRES DE LA LISTE, et c'est ce qui les rendait
  // vulnérables. Si un jour l'ordre change, cette garde le dira.
  verifier('et ce sont bien les deux dernières, donc les plus exposées',
    cles.slice(-2).join(',') === 'fidelite,bons')
  // Une capacité éteinte ne s'annonce pas : une pastille barrée vaut moins
  // qu'une carte sobre (refonte du 03/08).
  const eteintes = getPillsStatut({ ...COMMERCE_COMPLET, fidelite_actif: false, bons_cadeaux_actif: false }).map(p => p.key)
  verifier('une fidélité coupée ne s’annonce pas', !eteintes.includes('fidelite'))
  verifier('des bons cadeaux coupés non plus', !eteintes.includes('bons'))

  // ⚠️ ON INTERDIT LE PIÈGE plutôt que d'exiger une écriture correcte
  // particulière : c'est la leçon des gardes qui verrouillaient le défaut.
  const srcPills = readFileSync(new URL('../app/commander/PillsStatut.js', import.meta.url), 'utf8')
  verifier('la rangée de pastilles ne coupe plus ce qui dépasse',
    !/overflow:\s*xs\s*\?\s*'hidden'/.test(srcPills) && !/flexWrap:\s*xs\s*\?\s*'nowrap'/.test(srcPills))
  // Le point qui pulse est posé en NÉGATIF hors de la pastille : un parent qui
  // masque le débordement l'ampute, et le signal « ça se passe maintenant »
  // est justement celui qu'on veut voir sur la carte.
  verifier('et le point qui pulse n’est plus rogné',
    /overflow:\s*'visible'/.test(srcPills))

  // ⚠️ DEPUIS LE 12/09 LA CARTE N'AFFICHE PLUS QUE DES ICÔNES. Une clé ajoutée
  // à `getPillsStatut` sans dessin dans `PillsStatut` donnerait un jeton VIDE :
  // une capacité payée, affichée, et illisible. C'est le défaut du 19/08 sous
  // une autre forme, alors on mesure la RÈGLE — toute clé produite a son
  // dessin — et pas la présence d'un mot dans le fichier.
  const bloc = srcPills.slice(srcPills.indexOf('const DESSINS'), srcPills.indexOf('CLES_AVEC_DESSIN'))
  const clesDessinees = [...bloc.matchAll(/^ {2}(\w+):/gm)].map(m => m[1])
  verifier('les dessins des capacités sont bien tous lus', clesDessinees.length >= 8)

  // Tous les profils qui existent, pour balayer toutes les clés possibles.
  const PROFILS = [
    { plan: 'vendre', categorie: 'alimentaire', fidelite_actif: true, bons_cadeaux_actif: true, livraison_actif: true, rdv_actif: true },
    { plan: 'vendre', categorie: 'vitrine', rdv_actif: true, fidelite_actif: true, bons_cadeaux_actif: true },
    { plan: 'vendre', categorie: 'detail', fidelite_actif: true, bons_cadeaux_actif: true },
  ]
  const clesProduites = new Set()
  for (const c of PROFILS) {
    for (const p of getPillsStatut(c, { dealActif: true, actuActive: true })) clesProduites.add(p.key)
  }
  const orphelines = [...clesProduites].filter(k => !clesDessinees.includes(k))
  verifier(
    `chaque capacité affichable a son dessin${orphelines.length ? ` (sans dessin : ${orphelines.join(', ')})` : ''}`,
    orphelines.length === 0)

  // Et l'inverse : un dessin sans clé est du code mort qui trompe le lecteur.
  const inutiles = clesDessinees.filter(k => !clesProduites.has(k))
  verifier(
    `aucun dessin ne traîne sans capacité${inutiles.length ? ` (orphelins : ${inutiles.join(', ')})` : ''}`,
    inutiles.length === 0)

  // ⚠️ LA FICHE GARDE SES MOTS. C'est elle qui apprend les icônes au client ;
  // si elle passait aux jetons elle aussi, plus personne ne saurait jamais ce
  // que veut dire la rosette.
  verifier('seule la carte du listing passe en icônes, jamais la fiche',
    /const xs = size === 'xs'/.test(srcPills) && /if \(xs\) \{/.test(srcPills))
}

// ═══════════════════════════════════════════════════════════════════════════
// CE QU'ON VEND DOIT ÊTRE CE QUE LE CODE DONNE : UNE SEULE OFFRE (17/12)
// ═══════════════════════════════════════════════════════════════════════════
//
// ✅ Offre unique (Alex, 17/12). Jusqu'au 17/12, ce banc confrontait les listes
// des trois formules (inscription, page d'abonnement) à la matrice. Ces
// listes ont disparu : il vérifie maintenant qu'AUCUN écran de l'inscription
// ou du compte ne vend plus une formule, et que le seuil et le prix ne sont
// jamais écrits à la main (ils descendent de `lib/offre.js`).
{
  const lireSrc = (c) => readFileSync(new URL(`../${c}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  // ⚠️ LE CODE DÉPOUILLÉ DE TOUS SES COMMENTAIRES (// et /* */), sans quoi ces
  // gardes se liraient elles-mêmes dans les commentaires qui racontent l'histoire.
  const nu = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n').map(l => l.replace(/(^|\s)\/\/.*/, '$1')).join('\n')
  const signup = nu(lireSrc('app/signup/page.js'))
  const bord = nu(lireSrc('app/dashboard/ConfigDashboard.js'))
  const i = bord.indexOf('function TabMonCompte(')
  const compte = i >= 0 ? bord.slice(i, bord.indexOf('<BlocFacturation', i)) : ''
  verifier('l’écran « Mon compte » est là où on le cherche', compte.length > 200)

  for (const [ou, src] of [['l’inscription', signup], ['Mon compte', compte]]) {
    verifier(`${ou} ne nomme plus aucune formule`,
      !/\b(Exister|Communiquer)\b/.test(src) && !/(en|avec|formule|plan) Vendre\b/.test(src),
      'un nom de formule survit dans un texte affiché')
    verifier(`${ou} n’écrit le seuil ni le prix à la main`,
      !/\b60 commandes/.test(src) && !/\b39\s*(€|&euro;|\\u00a0€)/.test(src),
      'le seuil et le prix descendent de lib/offre.js')
    verifier(`${ou} lit le seuil dans lib/offre.js`, /SEUIL_GRATUIT_MOIS|phraseRegle\(\)/.test(src))
  }
  verifier('l’inscription ne propose plus d’essai à démarrer', !/Démarrer mon essai/.test(signup))
  // ⚠️ La CRÉATION de la fiche écrit encore `plan: 'exister'` et sa date, et
  // c'est voulu (la colonne reste, ignorée). C'est la MISE À JOUR d'un inscrit
  // qui ne doit plus toucher au forfait.
  verifier('l’inscription ne met plus à jour le forfait, seulement la catégorie',
    /\.update\(\{ categorie \}\)/.test(signup) && !/\.update\(\{ categorie, plan/.test(signup))

  // 🔴 LE RAPPEL DE CARTE ANNONÇAIT UN PRÉLÈVEMENT DE VENDRE ET UN RETOUR EN
  // EXISTER, dès 30 jours avant la fin d'essai Stripe (le 30 janvier).
  verifier('Mon compte ne réclame plus de moyen de paiement',
    !/Pense à ton moyen de paiement/.test(compte) && !/Enregistrer ma carte/.test(compte))
  verifier('et dit à l’ancien abonné que son essai se clôture sans frais',
    /clôturé sans aucun frais/.test(compte))

  // Le glossaire dit les deux niveaux de la fidélité, désormais inclus pour tous.
  const iFid = signup.indexOf("titre: 'Carte de fidélité'")
  verifier('l’entrée « Carte de fidélité » du glossaire est là où on la cherche', iFid >= 0)
  const fid = signup.slice(iFid, iFid + 900)
  verifier('elle dit le comptoir ET le crédit automatique',
    /au comptoir/.test(fid) && /crédite sa carte tout seul/.test(fid))
  verifier('le glossaire ne badge plus que « En construction »',
    /f\.plan === 'bientot' && <BadgePlan/.test(signup))

  // La page d'abonnement ne vend plus rien : elle renvoie vers « Mon compte ».
  const abo = nu(lireSrc('app/dashboard/abonnement/page.js'))
  verifier('la page d’abonnement renvoie vers Mon compte',
    /redirect\('\/dashboard\?onglet=config&config=compte'\)/.test(abo) && !/handleUpgrade|billing\/checkout/.test(abo))
}


// ─── REVENIR À SA FORMULE PENDANT L'ESSAI (Alex, 17/10) ────────────────────
// « Celui-ci est venu en Communiquer, il a essayé Vendre, mais il veut rester
// en Communiquer, il ne sait pas. »
{
  const AUJ = new Date('2026-10-17T12:00:00Z')
  // Inscrit en septembre : sa période finit avec celle du lancement, le
  // 9 janvier à minuit (après le 30/09, les 100 jours la dépassent).
  const iconic = { plan: 'communiquer', essai_plan: 'vendre', created_at: '2026-09-20T10:00:00Z' }
  // ✅ Offre unique (17/12) : il n'y a plus d'essai, donc plus rien à quitter.
  verifier('même avec un ancien essai_plan, il n\'y a plus rien à quitter', !peutRevenirASaFormule(iconic, AUJ))
  verifier('vers SA formule, Communiquer', formuleDOrigine(iconic) === 'communiquer')
  verifier('un Exister revient à Exister', formuleDOrigine({ plan: 'exister', essai_plan: 'vendre' }) === 'exister')
  verifier('sans formule lisible, Exister', formuleDOrigine({}) === 'exister' && formuleDOrigine(null) === 'exister')
  // Revenir = écrire `essai_plan` à null : son forfait effectif redevient le sien.
  const revenu = { ...iconic, essai_plan: null }
  verifier('quel que soit son essai_plan, le palier est celui de tous', planEffectif(revenu, AUJ) === PALIER_OFFRE_UNIQUE)
  verifier('il n\'a plus rien à quitter', !peutRevenirASaFormule(revenu, AUJ))
  // ⚠️ ET CE N'EST PAS DÉFINITIF : l'essai lui reste proposé.
  verifier('et aucun essai ne lui est plus proposé', !essaiProposable(revenu, AUJ))
  verifier('rien à quitter sans essai en cours',
    !peutRevenirASaFormule({ plan: 'vendre', created_at: iconic.created_at }, AUJ)
    && !peutRevenirASaFormule(null, AUJ))
  // Un essai « vers le bas » n'est pas un essai (rangPlan) : rien à quitter.
  verifier('un Vendre avec un essai_plan inférieur n\'a rien à quitter',
    !peutRevenirASaFormule({ plan: 'vendre', essai_plan: 'communiquer', created_at: iconic.created_at }, AUJ))
  // Période passée : l'essai s'est éteint tout seul, plus de bouton.
  verifier('après la période, plus de bouton',
    !peutRevenirASaFormule(iconic, new Date('2027-03-01T12:00:00Z')))

  // LA DATE (Alex, 17/10 : « 8 janvier » et « 9 janvier inclus » sur le même écran).
  const fmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Brussels' })
  verifier('la facture du 9 janvier à minuit laisse le 8 comme dernier jour offert',
    fmt.format(dernierJourAvant('2027-01-08T23:00:00Z')) === '8 janvier')
  // ⚠️ REPOINTÉE LE 17/12 : la facture de lancement passe au 1er mars 0 h.
  verifier('et le même jour que la dégustation de ce commerçant',
    fmt.format(dernierJourAvant('2027-02-28T23:00:00Z')) === fmt.format(dernierJourGratuit(iconic.created_at))
      && fmt.format(dernierJourGratuit(iconic.created_at)) === '28 février')
  verifier('une date illisible ne s\'invente pas', dernierJourAvant('n importe quoi') === null && dernierJourAvant(null) === null)

  // L'ÉCRAN.
  const sans = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^[ \t]*\/\/.*$/gm, ' ')
  const bord = sans(readFileSync('app/dashboard/ConfigDashboard.js', 'utf8'))
  verifier('« Dégustation en cours » a disparu', !/Dégustation en cours/.test(bord))
  // ✅ REPOINTÉES LE 17/12 (offre unique) : plus aucune pastille d'essai, plus
  // de date d'essai Stripe sur l'écran, plus de porte « revenir » dans Mon
  // compte. La fonction de retour reste (code mort jusqu'au nettoyage), et
  // ses gardes avec : si quelqu'un la rebranchait, elle resterait sûre.
  verifier('plus aucune pastille « Essai en cours »', !/>Essai en cours</.test(bord))
  verifier('« dégustation » n\'est plus un mot du commerçant', !/>Ta dégustation/.test(bord))
  verifier('Mon compte n\'affiche plus de fin d\'essai Stripe',
    !/const finEssai = dateLongue\(dernierJourAvant\(commercant\?\.subscription_trial_end\)\)/.test(bord))
  // Le retour : confirmé, n'écrit QUE `essai_plan`, jamais `plan`.
  const i = bord.indexOf('async function revenirASaFormule()')
  const corps = i >= 0 ? bord.slice(i, bord.indexOf('async function enregistrerPuisContinuer', i)) : ''
  verifier('le retour existe', i >= 0)
  verifier('il demande confirmation avant d\'agir',
    corps.indexOf('await confirmer(') > 0 && corps.indexOf('await confirmer(') < corps.indexOf(".update({ essai_plan: null })")
    && /if \(choix !== 'revenir'\) return/.test(corps))
  verifier('il n\'écrit que essai_plan, jamais le forfait facturé',
    /\.update\(\{ essai_plan: null \}\)/.test(corps) && !/plan:/.test(corps.replace(/essai_plan:/g, '')))
  verifier('il lit sa garde dans le module', /if \(!peutRevenirASaFormule\(commercant\)\) return/.test(corps))
  verifier('il dit l\'échec au lieu de l\'avaler', /if \(error\) \{ showToast\(/.test(corps))
  verifier('Mon compte n\'ouvre plus de porte « revenir à sa formule »',
    !/<TabMonCompte [^>]*onRevenir=/.test(bord))
}

if (clesDynamiques.length > 0) {
  console.log(`\n⚠️  ${clesDynamiques.length} appel(s) à clé calculée, non vérifiables ici :`)
  clesDynamiques.forEach(d => console.log('     ' + d))
}

console.log(ko === 0 ? '\nMatrice des formules cohérente.' : `\n${ko} problème(s).`)
if (ko > 0) process.exit(1)
