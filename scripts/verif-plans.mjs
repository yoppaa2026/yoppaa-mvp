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
} from '../lib/plans.js'
import { dernierJourAvant, dernierJourGratuit } from '../lib/lancement.js'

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
// LA DÉGUSTATION — TOUT LE MONDE A TOUT JUSQU'AU 9 JANVIER
// ═══════════════════════════════════════════════════════════════════════════
// ⚠️ CES VÉRIFICATIONS EXÉCUTENT LES FONCTIONS, elles ne cherchent aucun mot.
// Et elles se placent des deux côtés du 9 janvier : le code qui s'allumera ce
// matin-là est aujourd'hui invisible en production, il ne se relit pas, il se
// fait tourner.
{
  // ⚠️ REPOINTÉE LE 17/12 : la dégustation court jusqu'au 28 février (brief
  // v4), « après » passe du 1er février au 2 mars.
  const PENDANT = new Date('2026-11-15T10:00:00Z')   // dégustation en cours
  const APRES   = new Date('2027-03-02T10:00:00Z')   // dégustation terminée
  const INSCRIT = '2026-08-20T09:00:00Z'

  const boulanger = { plan: 'exister', categorie: 'alimentaire', created_at: INSCRIT }
  const salon     = { plan: 'exister', categorie: 'vitrine',     created_at: INSCRIT }
  const payant    = { plan: 'vendre',  categorie: 'alimentaire', created_at: INSCRIT }
  // Le même boulanger, qui a DEMANDÉ à essayer Vendre.
  const essayeur  = { ...boulanger, essai_plan: 'vendre' }

  // ⚠️ LE CŒUR DE LA CORRECTION D'ALEX : L'ESSAI NE S'IMPOSE PAS.
  // Celui qui a choisi Exister a les fonctions d'Exister, point. Lui ouvrir
  // d'office le Click & Collect, ce serait lui répondre qu'il s'est trompé.
  verifier('un Exister qui n\'a rien demandé garde EXACTEMENT Exister',
    planEffectif(boulanger, PENDANT) === 'exister'
    && peut(boulanger, 'commande', PENDANT) === false
    && peut(boulanger, 'deals', PENDANT) === false)
  verifier('mais l\'essai lui est proposable',
    essaiProposable(boulanger, PENDANT) === true
    && statutFonction(boulanger, 'commande', PENDANT) === FONCTION_ESSAI_POSSIBLE)

  verifier('dès qu\'il demande l\'essai, il a le forfait en vigueur',
    planEffectif(essayeur, PENDANT) === 'vendre'
    && peut(essayeur, 'commande', PENDANT) === true)
  verifier('et l\'écran doit le dire : la fonction est EN ESSAI, pas incluse',
    statutFonction(essayeur, 'commande', PENDANT) === FONCTION_EN_ESSAI)
  verifier('après le 28 février, l\'essai ne donne plus rien',
    planEffectif(essayeur, APRES) === 'exister'
    && peut(essayeur, 'commande', APRES) === false
    && statutFonction(essayeur, 'commande', APRES) === FONCTION_FERMEE)
  verifier('et on ne propose plus un essai qui n\'est plus possible',
    essaiProposable(boulanger, APRES) === false
    && statutFonction(boulanger, 'commande', APRES) === FONCTION_FERMEE)

  // ⚠️ UN ESSAI NE RÉTROGRADE JAMAIS PERSONNE.
  const vendreQuiEssaieMoins = { ...payant, essai_plan: 'communiquer' }
  verifier('un essai plus bas que le forfait payé ne retire rien',
    planEffectif(vendreQuiEssaieMoins, PENDANT) === 'vendre'
    && peut(vendreQuiEssaieMoins, 'commande', PENDANT) === true)
  verifier('et on ne propose pas d\'essai à qui a déjà tout',
    essaiProposable(payant, PENDANT) === false)
  verifier('un essai_plan inconnu ne débloque rien',
    planEffectif({ ...boulanger, essai_plan: 'premium_illimite' }, PENDANT) === 'exister')

  // ⚠️ LA CATÉGORIE TRANCHE AVANT LE FORFAIT. Un boulanger n'aura jamais de
  // prise de rendez-vous, même en payant Vendre : lui montrer cette fonction,
  // fût-elle grisée, serait lui promettre ce qui n'arrivera pas.
  verifier('même en essayant Vendre, un boulanger n\'a pas le RDV',
    peut({ ...essayeur }, 'rdv', PENDANT) === false)
  verifier('et cette fonction est SANS OBJET pour lui, jamais fermée ni à l\'essai',
    statutFonction(boulanger, 'rdv', PENDANT) === null
    && statutFonction(essayeur, 'rdv', PENDANT) === null
    && statutFonction(boulanger, 'rdv', APRES) === null)
  verifier('alors qu\'un salon se la voit proposer, puis fermer',
    statutFonction(salon, 'rdv', PENDANT) === FONCTION_ESSAI_POSSIBLE
    && statutFonction(salon, 'rdv', APRES) === FONCTION_FERMEE)

  verifier('ce qui est compris dans le forfait payé reste « inclus »',
    statutFonction(payant, 'commande', PENDANT) === FONCTION_INCLUSE
    && statutFonction(payant, 'commande', APRES) === FONCTION_INCLUSE)
  verifier('ce qu\'Exister a déjà n\'est jamais annoncé comme un essai',
    statutFonction(boulanger, 'vitrine', PENDANT) === FONCTION_INCLUSE
    && statutFonction(essayeur, 'vitrine', PENDANT) === FONCTION_INCLUSE)

  // Le forfait à prendre pour GARDER, celui qu'annonce la modale.
  verifier('pour garder la commande, il faut Vendre',
    planPourGarder(boulanger, 'commande', PENDANT) === 'vendre'
    && planPourGarder(essayeur, 'commande', PENDANT) === 'vendre')
  verifier('pour garder les deals, Communiquer suffit',
    planPourGarder(boulanger, 'deals', PENDANT) === 'communiquer')
  verifier('et on ne propose aucun forfait pour ce qui est déjà inclus',
    planPourGarder(payant, 'commande', PENDANT) === null)
  verifier('ni pour ce qui est sans objet dans le métier',
    planPourGarder(boulanger, 'rdv', PENDANT) === null)

  // ⚠️ ABSENCE DE DATE D'INSCRIPTION = PAS DE DÉGUSTATION.
  // C'est la colonne oubliée dans un `select`, le défaut le plus fréquent du
  // projet. Des deux erreurs possibles on garde celle qui se voit.
  const sansDate = { plan: 'exister', categorie: 'alimentaire', essai_plan: 'vendre' }
  verifier('sans date d\'inscription, l\'essai ne s\'ouvre pas',
    planEffectif(sansDate, PENDANT) === 'exister'
    && essaiProposable(sansDate, PENDANT) === false)
  verifier('une date d\'inscription illisible non plus',
    planEffectif({ ...sansDate, created_at: 'pas une date' }, PENDANT) === 'exister')
  verifier('et un commerçant absent ne débloque rien',
    planEffectif(null, PENDANT) === 'exister' && peut(null, 'commande', PENDANT) === false)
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
  verifier('elle annonce le retrait en magasin et l\'expédition',
    /retrait en magasin ou expédition/i.test(signup))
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
// CE QU'ON VEND DOIT ÊTRE CE QUE LE CODE DONNE (22/09)
// ═══════════════════════════════════════════════════════════════════════════
//
// 🔴 QUATRE LISTES DÉCRIVENT LES MÊMES FORFAITS, ET ELLES DIVERGEAIENT. Alex a
// trouvé le premier fil : « la fidélité comptoir n'est pas affichée dans
// Communiquer alors qu'elle en fait partie ». Un audit des trois sources a
// montré que le défaut était plus large.
//
// ⚠️ CE BANC NE COMPARE PAS LES ÉCRANS ENTRE EUX, il les compare À LA MATRICE.
// La landing s'est révélée fausse sur deux points et le signup sur un autre :
// aucun écran ne peut servir de référence à un autre.
{
  const lireSrc = (c) => readFileSync(new URL(`../${c}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  // ⚠️ LE CODE DÉPOUILLÉ, SANS QUOI CES GARDES SE LISENT ELLES-MÊMES : les
  // commentaires que je viens d'écrire contiennent tous les mots cherchés.
  const nu = (src) => src.split('\n').map(l => l.replace(/(^|\s)\/\/.*/, '$1')).join('\n')
  const ecrans = {
    'app/signup/page.js': nu(lireSrc('app/signup/page.js')),
    'app/dashboard/abonnement/page.js': nu(lireSrc('app/dashboard/abonnement/page.js')),
  }

  // 🔴 LA FIDÉLITÉ AU COMPTOIR EST ACQUISE DÈS COMMUNIQUER (lib/plans.js:179),
  // et la taire coûtait 30 € par mois au commerçant qui ne voulait que ça.
  for (const [chemin, src] of Object.entries(ecrans)) {
    verifier(`${chemin} : la carte au comptoir est annoncée dès Communiquer`,
      /fidélité au comptoir/i.test(src),
      'un commerçant qui ne veut qu’une carte de fidélité croira devoir payer Vendre')
    // ⚠️ ET CE QUE VENDRE AJOUTE EST DIT, sinon la ligne de Communiquer vide
    // Vendre de son argument au lieu de corriger le mensonge.
    verifier(`${chemin} : ce que Vendre ajoute à la fidélité est dit`,
      /crédite toute seule/i.test(src),
      '`fidelite_auto` est la vraie différence entre les deux forfaits, et elle n’est écrite nulle part')
  }

  // 🔴 LE GLOSSAIRE DU SIGNUP EST SUR LA MÊME PAGE QUE LES CARTES. Son badge
  // disait « Inclus avec Vendre » à dix centimètres d'une carte qui dit
  // l'inverse. On vise l'entrée, pas le fichier.
  {
    const src = ecrans['app/signup/page.js']
    const i = src.indexOf("titre: 'Carte de fidélité'")
    verifier('l’entrée « Carte de fidélité » du glossaire est là où on la cherche', i >= 0,
      'l’entrée a été renommée : la garde suivante ne mesure plus rien')
    const entree = src.slice(i, i + 900)
    verifier('le glossaire badge la fidélité sur Communiquer, pas sur Vendre',
      /plan: 'communiquer'/.test(entree),
      'la même page affiche « Inclus avec Vendre » sous une carte qui annonce la fidélité en Communiquer')
  }

  // 🔴 LE GOOD MORNING EN EXISTER EST PLAFONNÉ À UNE ACTU PAR SEMAINE
  // (ConfigDashboard.js:2989, décision d'Alex du 01/07 contre la
  // cannibalisation). Le signup annonçait « chaque jour ».
  verifier('le gratuit n’annonce plus une place quotidienne dans le Good Morning',
    !/chaque jour dans Good Morning/i.test(ecrans['app/signup/page.js']),
    'le plafond d’une actu par semaine en Exister est contredit par la carte')

  // 🔴 ET LE GLOSSAIRE DE LA MÊME PAGE LE DISAIT ENCORE (22/09). La carte avait
  // été corrigée, l'entrée « Actu » du glossaire non : « Exister : 1 actu
  // basique par jour », à quelques centimètres de la carte qui dit « par
  // semaine ». La garde du dessus ne l'attrapait pas parce qu'elle cherchait
  // une formulation, pas la règle. On vise donc la promesse elle-même.
  verifier('et le glossaire de la même page non plus',
    !/Exister ?: ?\d+ actu[^.]*par jour/i.test(ecrans['app/signup/page.js']),
    'le glossaire promet une actu quotidienne que le code refuse dès la deuxième de la semaine')

  // ⚠️ ET ON NE VEND AUCUNE CLÉ MORTE. Ces quatre-là valent `true` dans la
  // matrice et ne sont lues par AUCUNE ligne de code : les écrire dans une
  // liste de forfait, c'est promettre du vide. Décision d'Alex du 22/09 : on
  // les tait, sans toucher à `lib/plans.js`.
  //
  // 🔴 ET LA GARDE VISE LES LISTES, PAS LE FICHIER, parce que sa première
  // version rougissait sur le GLOSSAIRE du signup, qui annonce la newsletter
  // « En construction, pas encore disponible ». C'est précisément le bon
  // comportement : dire qu'une fonction arrive n'est pas la vendre. Une garde
  // qui interdit un mot partout punit l'honnêteté en même temps que le
  // mensonge.
  const MORTES = [
    ['newsletter ciblée', /newsletter cibl/i],
    ['segmentation des favoris', /segmentation/i],
    ['IA bridée', /IA bridée/i],
    ['IA avancée', /IA avancée/i],
  ]
  // Les listes de fonctions, et rien d'autre : `PLAN_CONFIG` côté inscription,
  // les tableaux `features={[...]}` côté tableau de bord.
  const listes = []
  {
    const src = ecrans['app/signup/page.js']
    const i = src.indexOf('const PLAN_CONFIG = {')
    const f = src.indexOf('const cfg = PLAN_CONFIG[plan]', i)
    verifier('les listes de forfaits du signup sont là où on les cherche',
      i >= 0 && f > i, 'PLAN_CONFIG a été renommé : les gardes de clés mortes ne mesurent plus rien')
    if (i >= 0 && f > i) listes.push(['app/signup/page.js', src.slice(i, f)])
  }
  {
    const src = ecrans['app/dashboard/abonnement/page.js']
    const blocs = src.match(/features=\{\[[\s\S]*?\]\}/g) || []
    // 🔴 TROIS, DEPUIS QUE LA GRATUITE EST REVENUE (22/09). Alex : « la formule
    // exister est absente des formules ». La page n'en montrait que deux,
    // toutes les deux payantes, quand le signup en montre trois.
    verifier('les listes de forfaits du tableau de bord sont là où on les cherche',
      blocs.length >= 3, `${blocs.length} liste(s) trouvée(s), au moins 3 attendues`)
    blocs.forEach((b, n) => listes.push([`app/dashboard/abonnement/page.js (liste ${n + 1})`, b]))
  }
  for (const [ou, bloc] of listes) {
    for (const [quoi, motif] of MORTES) {
      verifier(`${ou} ne vend pas « ${quoi} », que rien n’implémente`,
        !motif.test(bloc),
        'cette clé vaut true dans la matrice et n’est lue par aucune ligne de code')
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 🔴 LES DEUX ÉCRANS DISENT LA MÊME CHOSE DE LA FORMULE GRATUITE (22/09)
  // ═══════════════════════════════════════════════════════════════════════════
  //
  // C'est la leçon des quatre listes divergentes : ce n'est pas la première
  // rédaction qui ment, c'est la SECONDE, écrite ailleurs, corrigée seule. Le
  // signup a vu sa liste Exister corrigée le 22/09 (« une actu par semaine »,
  // pas « chaque jour ») ; la carte du tableau de bord naît le même jour de la
  // même matrice. La garde les attache l'une à l'autre : le jour où l'une
  // bouge, l'autre doit bouger, sinon un commerçant lit deux promesses selon
  // qu'il s'inscrit ou qu'il est déjà là.
  //
  // ⚠️ ELLE COMPARE LES PHRASES, PAS LEUR NOMBRE. Deux listes de cinq lignes
  // peuvent se contredire ligne à ligne.
  {
    const phrases = (bloc) => (bloc.match(/'[^']{20,}'/g) || []).map(s => s.slice(1, -1)).sort()

    // ⚠️ ON PART DE `features:`, PAS DE `exister: {`. La tranche large
    // ramassait le `tagline`, que la carte du tableau de bord n'affiche pas :
    // la garde rougissait sur une accroche, pas sur une promesse. Comparer
    // deux choses, c'est d'abord découper la même.
    const sig = ecrans['app/signup/page.js']
    const iSig = sig.indexOf('features: [', sig.indexOf('exister: {'))
    const finSig = sig.indexOf(']', iSig)
    verifier('la liste Exister du signup est là où on la cherche',
      iSig >= 0 && finSig > iSig,
      'PLAN_CONFIG.exister a changé de forme : la comparaison ne mesure plus rien')

    const abo = ecrans['app/dashboard/abonnement/page.js']
    const iAbo = abo.indexOf('title="Exister"')
    const finAbo = abo.indexOf(']}', iAbo)
    verifier('la carte Exister du tableau de bord est là où on la cherche',
      iAbo >= 0 && finAbo > iAbo,
      'la carte a changé de forme : la comparaison ne mesure plus rien')

    if (iSig >= 0 && iAbo >= 0) {
      const a = phrases(sig.slice(iSig, finSig))
      const b = phrases(abo.slice(iAbo, finAbo))
      const manquantes = a.filter(p => !b.includes(p))
      const enTrop = b.filter(p => !a.includes(p))
      verifier('les deux écrans promettent exactement la même formule Exister',
        manquantes.length === 0 && enTrop.length === 0,
        `signup seul : ${manquantes.length} · tableau de bord seul : ${enTrop.length} · ${[...manquantes, ...enTrop][0] || ''}`)
    }
  }
}

// ─── REVENIR À SA FORMULE PENDANT L'ESSAI (Alex, 17/10) ────────────────────
// « Celui-ci est venu en Communiquer, il a essayé Vendre, mais il veut rester
// en Communiquer, il ne sait pas. »
{
  const AUJ = new Date('2026-10-17T12:00:00Z')
  // Inscrit en septembre : sa période finit avec celle du lancement, le
  // 9 janvier à minuit (après le 30/09, les 100 jours la dépassent).
  const iconic = { plan: 'communiquer', essai_plan: 'vendre', created_at: '2026-09-20T10:00:00Z' }
  verifier('en essai de Vendre, il peut revenir', peutRevenirASaFormule(iconic, AUJ))
  verifier('vers SA formule, Communiquer', formuleDOrigine(iconic) === 'communiquer')
  verifier('un Exister revient à Exister', formuleDOrigine({ plan: 'exister', essai_plan: 'vendre' }) === 'exister')
  verifier('sans formule lisible, Exister', formuleDOrigine({}) === 'exister' && formuleDOrigine(null) === 'exister')
  // Revenir = écrire `essai_plan` à null : son forfait effectif redevient le sien.
  const revenu = { ...iconic, essai_plan: null }
  verifier('une fois revenu, le forfait en vigueur est le sien', planEffectif(revenu, AUJ) === 'communiquer')
  verifier('il n\'a plus rien à quitter', !peutRevenirASaFormule(revenu, AUJ))
  // ⚠️ ET CE N'EST PAS DÉFINITIF : l'essai lui reste proposé.
  verifier('et l\'essai lui est de nouveau proposé', essaiProposable(revenu, AUJ))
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
  verifier('une seule pastille « Essai en cours », pour les deux essais',
    (bord.match(/>Essai en cours</g) || []).length === 1
    && /\(enEssai \|\| degustation\) && <span[^>]*>Essai en cours</.test(bord))
  verifier('« dégustation » n\'est plus un mot du commerçant', !/>Ta dégustation/.test(bord))
  verifier('la ligne Stripe dit le dernier jour offert, pas l\'instant de facture',
    /const finEssai = dateLongue\(dernierJourAvant\(commercant\?\.subscription_trial_end\)\)/.test(bord))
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
  verifier('les deux portes mènent à la même action',
    /<BandeauEssai [^>]*onRevenir=\{revenirASaFormule\}/.test(bord)
    && /<TabMonCompte [^>]*onRevenir=\{revenirASaFormule\}/.test(bord))
  const abo = sans(readFileSync('app/dashboard/abonnement/page.js', 'utf8'))
  verifier('la page d\'abonnement dit aussi le dernier jour offert',
    /libelleFinEssaiReelle\(dernierJourAvant\(commercant\.subscription_trial_end\)\)\}<\/strong> inclus/.test(abo))
}

if (clesDynamiques.length > 0) {
  console.log(`\n⚠️  ${clesDynamiques.length} appel(s) à clé calculée, non vérifiables ici :`)
  clesDynamiques.forEach(d => console.log('     ' + d))
}

console.log(ko === 0 ? '\nMatrice des formules cohérente.' : `\n${ko} problème(s).`)
if (ko > 0) process.exit(1)
