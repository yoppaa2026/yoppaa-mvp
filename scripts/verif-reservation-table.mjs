// Banc de la RÉSERVATION DE TABLE : deux métiers, un seul moteur.
//
// 🔴 CE QUE CE BANC PROTÈGE. `reservation_table` dormait dans `lib/plans.js`
// depuis longtemps, déclarée dans VENDRE et dans `FEATURES_ALIMENTAIRE_ONLY`,
// et lue NULLE PART. Un drapeau écrit, jamais branché. Le risque, en le
// branchant, n'est pas le restaurant : c'est le salon de coiffure qui
// fonctionne aujourd'hui et qui ne doit pas bouger d'un pouce.
//
// ⚠️ D'où la moitié des vérifications ci-dessous : elles disent ce qui ne
// change PAS.

import { readFileSync, existsSync, statSync } from 'node:fs'
import { sansProse } from './lire-code.mjs'
import {
  fonctionReservation, peutReserver, reservationActive,
  motsReservation, motReservation, ficheDuCommerce, pageReservation,
} from '../lib/reservation-metier.js'
import { getPillsStatut, peut } from '../lib/plans.js'
import { couvertsDe, occupationDe, bornesCouverts, couvertsValides, COLONNES_COUVERTS } from '../lib/cours-collectifs.js'

// ⚠️ UN SELECT SE RÉSOUT AVANT D'ÊTRE MESURÉ, exactement comme le ferait un
// lecteur humain. La garde résolvait déjà la constante nommée ; depuis le
// 16/09 elle doit résoudre aussi l'interpolation `${COLONNES_COUVERTS}`, par
// laquelle la règle des couverts DÉCLARE elle-même les colonnes qu'elle lit.
// Sans ça la garde lirait un nom de variable et se croirait satisfaite, ou
// rougirait sur du code parfaitement correct. On précise la garde, on ne rogne
// jamais son périmètre.
const resoudreSelect = (s) => String(s || '').replace('${COLONNES_COUVERTS}', COLONNES_COUVERTS)
import {
  conflitReservation, genererSlots, finApresMinuit, franchitMinuit,
  creneauHorsOuverture, ajusterPlagePourJour,
} from '../lib/rdv-slots.js'
// ⚠️ DEPUIS `lib/ouverture.js`, PAS DEPUIS LE COMPOSANT : la règle a déménagé
// le 09/09 précisément pour être exécutable ici. Node ne sait pas lire un
// fichier qui contient du JSX, et c'est ainsi qu'elle n'a jamais été mesurée.
import { calculerStatutOuverture, limiteRetraitCeJour } from '../lib/ouverture.js'
// ⚠️ ET DEPUIS LE MODULE BAS pour la règle de minuit : `rdv-slots` la republie,
// mais c'est `deplacement-rdv` qui l'écrit, et c'est là qu'il faut la mesurer.
import { plagesOuverture } from '../lib/deplacement-rdv.js'
// ⚠️ UN JOUR TOUJOURS FUTUR pour chaque appel du moteur de créneaux (15/09 au
// soir) : ce banc a rougi à 19 h sur le 15/09 écrit en dur.
import { jourFutur } from './jour-futur.mjs'

let ok = 0, ko = 0
const echecs = []
const verifier = (nom, cond, detail = '') => {
  if (cond) { ok++; return }
  ko++; echecs.push(`${nom}${detail ? ` → ${detail}` : ''}`)
}
const egal = (nom, a, b) => verifier(nom, JSON.stringify(a) === JSON.stringify(b), `obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)}`)

const RESTO   = { slug: 'chez-test', categorie: 'alimentaire', plan: 'vendre', rdv_actif: true }
const SNACK   = { slug: 'snack',     categorie: 'alimentaire', plan: 'communiquer', rdv_actif: true }
const SALON   = { slug: 'salon',     categorie: 'vitrine',     plan: 'vendre', rdv_actif: true }
const BOUTIQUE = { slug: 'boutique', categorie: 'detail',      plan: 'vendre', rdv_actif: true }

// ═══════════════════════════════════════════════════════════════════════════
// LA FONCTION QUI PORTE LA RÉSERVATION SUIT LE MÉTIER
// ═══════════════════════════════════════════════════════════════════════════
egal('un restaurant réserve des TABLES', fonctionReservation(RESTO), 'reservation_table')
egal('un salon prend des RENDEZ-VOUS', fonctionReservation(SALON), 'rdv')
// ⚠️ Sans catégorie, on est alimentaire : c'est le défaut de `isAlimentaire`,
// et le contraire ferait basculer tout un parc non renseigné sur `rdv`, une
// fonction qui lui serait refusée juste après.
egal('sans catégorie, c’est alimentaire', fonctionReservation({}), 'reservation_table')

// ═══════════════════════════════════════════════════════════════════════════
// LE DROIT : LA MATRICE, PAS UNE RÈGLE RECOPIÉE
// ═══════════════════════════════════════════════════════════════════════════
verifier('🔴 un restaurant en Vendre PEUT réserver ses tables', peutReserver(RESTO))
verifier('🔴 et la matrice le dit aussi directement', peut(RESTO, 'reservation_table'))
// ✅ REPOINTÉE LE 17/12 (offre unique) : l'ancien forfait ne décide plus rien.
verifier('un ancien Communiquer alimentaire le peut aussi', peutReserver(SNACK))
verifier('un salon en Vendre le peut toujours', peutReserver(SALON))
// ⚠️ LE DÉTAIL N'A NI L'UN NI L'AUTRE, et c'est voulu : la réservation de
// produit n'existe pas, et on ne promet pas ce qui n'existe pas.
verifier('🔴 une boutique de détail ne réserve rien', !peutReserver(BOUTIQUE))

// ═══════════════════════════════════════════════════════════════════════════
// L'INTERRUPTEUR : LES DEUX CONDITIONS, TOUJOURS
// ═══════════════════════════════════════════════════════════════════════════
verifier('un restaurant qui a allumé réserve', reservationActive(RESTO))
// 🔴 LE DROIT SANS L'INTERRUPTEUR afficherait une réservation chez quelqu'un
// qui n'a jamais ouvert une seule plage.
verifier('🔴 le droit sans l’interrupteur ne suffit pas',
  !reservationActive({ ...RESTO, rdv_actif: false }))
// 🔴 L'INTERRUPTEUR SANS LE DROIT laisserait la réservation allumée après un
// changement de forfait, et le client réserverait dans le vide.
// ✅ REPOINTÉE LE 17/12 (offre unique) : le droit est à tous, l'interrupteur
// décide seul, quel que soit l'ancien forfait.
verifier('🔴 l’interrupteur décide seul, quel que soit l’ancien forfait',
  reservationActive({ ...RESTO, plan: 'communiquer' }) && !reservationActive({ ...RESTO, plan: 'communiquer', rdv_actif: false }))
verifier('ni chez un détail qui aurait le drapeau', !reservationActive(BOUTIQUE))

// ═══════════════════════════════════════════════════════════════════════════
// LES MOTS DU MÉTIER
// ═══════════════════════════════════════════════════════════════════════════
egal('un restaurant réserve une table', motReservation(RESTO, 'action'), 'Réserver une table')
egal('un salon prend rendez-vous', motReservation(SALON, 'action'), 'Prendre rendez-vous')
egal('et l’onglet suit', motReservation(RESTO, 'onglet'), 'Réservations')
egal('l’onglet du salon ne bouge pas', motReservation(SALON, 'onglet'), 'Rendez-vous')
// ⚠️ Une clé inconnue rend une chaîne vide, jamais `undefined` : un
// `undefined` s'affiche tel quel dans du JSX et se voit à l'écran.
egal('une clé inconnue ne s’affiche pas', motReservation(RESTO, 'nexistepas'), '')
verifier('les deux jeux de mots ont les mêmes clés',
  JSON.stringify(Object.keys(motsReservation(RESTO)).sort())
  === JSON.stringify(Object.keys(motsReservation(SALON)).sort()))

// ═══════════════════════════════════════════════════════════════════════════
// 🔴 UN RESTAURANT N'A PAS DEUX FICHES, IL EN A UNE
// ═══════════════════════════════════════════════════════════════════════════
egal('la fiche d’un restaurant reste celle des commandes',
  ficheDuCommerce(RESTO), '/commander/chez-test')
egal('celle d’un salon reste son agenda',
  ficheDuCommerce(SALON), '/commander/rdv/salon')
egal('celle d’une boutique est sa boutique',
  ficheDuCommerce(BOUTIQUE), '/commander/boutique')
egal('la réservation d’un restaurant s’atteint quand même',
  pageReservation(RESTO), '/commander/rdv/chez-test')

// ═══════════════════════════════════════════════════════════════════════════
// LES PASTILLES : LA TABLE S'AJOUTE, ELLE NE REMPLACE PAS
// ═══════════════════════════════════════════════════════════════════════════
{
  const cles = (c, opts = {}) => getPillsStatut(c, opts).map(p => p.key)
  const duResto = cles({ ...RESTO, fidelite_actif: false, bons_cadeaux_actif: false })
  verifier('🔴 un restaurant garde sa carte à emporter', duResto.includes('commande'))
  verifier('🔴 et gagne la réservation de table', duResto.includes('table'))
  // ⚠️ CE QUI NE CHANGE PAS : un alimentaire sans le drapeau n'a pas la
  // pastille, et un salon n'a jamais celle de la table.
  verifier('un restaurant qui n’a pas allumé ne l’affiche pas',
    !cles({ ...RESTO, rdv_actif: false }).includes('table'))
  verifier('un ancien Communiquer qui a allumé l’affiche aussi (offre unique)',
    cles(SNACK).includes('table'))
  verifier('🔴 et un salon n’a jamais la pastille « table »',
    !cles({ ...SALON, fidelite_actif: false }).includes('table'))
}

// ═══════════════════════════════════════════════════════════════════════════
// LE CÂBLAGE : CE QUI EST BRANCHÉ, ET OÙ
// ═══════════════════════════════════════════════════════════════════════════
//
// ⚠️ CES GARDES DISENT QUE LA RÈGLE EST APPELÉE, pas qu'elle est juste : ce
// sont les blocs du dessus qui l'exécutent. Les deux ensemble, jamais l'une
// sans l'autre.
{
  const lire = (f) => sansProse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'))
  const FICHE_RDV = lire('app/commander/rdv/[slug]/page.js')
  const FICHE     = lire('app/commander/[slug]/page.js')
  const BORD      = lire('app/dashboard/page.js')
  const CONFIG    = lire('app/dashboard/ConfigDashboard.js')

  // ── LA GRANULARITÉ N'EST PAS UNE AFFAIRE DE SERVICE (18/09) ─────────────
  //
  // 🔴 CE QU'ALEX A VU chez Studio Amandine : « Granularité réservation » dans
  // la configuration d'un institut. Le mot ne lui dit rien, le réglage non
  // plus : un service s'enchaîne sur sa propre durée. Chez un restaurateur au
  // contraire, c'est lui qui décide que les gens arrivent à et demie, et la
  // durée du couvert n'y change rien. L'écran ne le propose donc plus qu'à qui
  // sert des tables.
  //
  // ⚠️ `par_couverts` EST LE DISCRIMINANT, pas la catégorie du commerce : le
  // mode est porté par la PRESTATION, et un restaurant peut très bien vendre
  // aussi un atelier cuisine.
  verifier('🔴 la granularité ne s’affiche que là où on sert des tables',
    /prestationsRdv\.some\(p => p\.par_couverts === true\) && \(/.test(CONFIG))
  // ⚠️ ET LE SELECT QUI ALIMENTE CE TEST DOIT RAMENER LA COLONNE. Sans elle,
  // `par_couverts` vaut `undefined` partout, la condition est toujours fausse,
  // et le réglage disparaît AUSSI chez les restaurateurs — sans une erreur.
  // C'est le défaut le plus fréquent du dépôt : une colonne absente du select.
  verifier('🔴 et la colonne qui en décide est bien demandée',
    /rdv_prestations'\)[\s\S]{0,120}par_couverts/.test(CONFIG))

  // 🔴 LE MOTEUR, LUI, NE BOUGE PAS, ET C'EST UNE DÉCISION MESURÉE. Le pas a
  // bien failli suivre la DURÉE de la prestation. Sur les vrais commerces,
  // c'était une perte : Salon Nathalie règle 30 minutes pour des prestations
  // de 30 à 90, et y aurait laissé LES DEUX TIERS de ses départs sur les
  // longues, plus son premier créneau d'après la pause. Cette garde empêche
  // de refaire le chemin sans remesurer.
  verifier('🔴 le pas des créneaux reste celui de la plage, jamais la durée',
    /const pas\s+= cr\.pas_minutes \|\| 15/.test(lire('lib/rdv-slots.js')))

  verifier('🔴 la page de réservation accepte un restaurant',
    /if \(!isVitrine\(c\) && !reservationActive\(c\)\) \{/.test(FICHE_RDV))
  verifier('⚠️ et renvoie les autres vers leur fiche, pas vers une erreur',
    /router\.replace\(`\/commander\/\$\{slug\}`\)/.test(FICHE_RDV))

  // ── EMPORTER OU S'ASSEOIR : DEUX PARCOURS, PAS UN MÉLANGE (09/09) ───────
  //
  // 🔴 Chez un restaurant qui fait les deux, le client venu réserver une table
  // arrivait sur une carte couverte de boutons « ajouter » : il croyait devoir
  // composer son repas pour obtenir une table.
  // ⚠️ REPOINTÉES LE 15/10 : le choix et le panier passent par
  // `emporterPossible` (forfait + interrupteur + commande RÉALISABLE).
  verifier('🔴 un restaurant qui fait les deux demande ce qu’on vient faire',
    /const choisitSonParcours = emporterPossible && peutPrendreRdv && isAlimentaire\(commercant\)/.test(FICHE)
    && /Que veux-tu faire/.test(FICHE))
  // 🔴 ET LA CARTE NE SE REMPLIT PAS TANT QU'IL N'A PAS DIT. C'est le cœur de
  // la correction : sans ça, le choix ne serait qu'un bandeau de plus.
  verifier('🔴 et la carte se lit sans se remplir avant le choix',
    /const peutCommander = emporterPossible && \(!choisitSonParcours \|\| intentionResto === 'emporter'\)/.test(FICHE))

  // ── 🔴 « COMMANDER À EMPORTER » SANS RIEN À COMMANDER (Alex, 15/10) ──────
  //
  // Le Bistrologue : aucun créneau de retrait, des articles en vitrine, et
  // pourtant le bouton s'affichait. On EXÉCUTE la règle.
  const { commandeRealisable } = await import('../lib/plans.js')
  const art = (x = {}) => ({ actif: true, est_vitrine: false, prix: 12, ...x })
  egal('un restaurant avec un article en ligne et un créneau peut faire emporter',
    commandeRealisable({ alimentaire: true, articles: [art()], creneaux: [{ id: 1 }] }), true)
  egal('🔴 sans créneau de retrait ni livraison, NON (le Bistrologue)',
    commandeRealisable({ alimentaire: true, articles: [art()], creneaux: [] }), false)
  egal('la livraison seule suffit', commandeRealisable({ alimentaire: true, articles: [art()], creneaux: [], livraisonDispo: true }), true)
  egal('🔴 tout en vitrine, NON', commandeRealisable({ alimentaire: true, articles: [art({ est_vitrine: true })], creneaux: [{ id: 1 }] }), false)
  egal('tout masqué, NON', commandeRealisable({ alimentaire: true, articles: [art({ actif: false })], creneaux: [{ id: 1 }] }), false)
  egal('un article sans prix ne compte pas', commandeRealisable({ alimentaire: true, articles: [art({ prix: 0 })], creneaux: [{ id: 1 }] }), false)
  egal('⚠️ hors alimentaire, la boutique n’a pas besoin de créneaux',
    commandeRealisable({ alimentaire: false, articles: [art()], creneaux: [] }), true)
  egal('une carte vide, NON', commandeRealisable({ alimentaire: true, articles: [], creneaux: [{ id: 1 }] }), false)
  verifier('🔴 la fiche lit la règle, avec ses articles, ses créneaux et sa livraison',
    /const emporterPossible = commerceAccepteCommandes && commandeRealisable\(\{\s*alimentaire: isAlimentaire\(commercant\), articles, creneaux, livraisonDispo,\s*\}\)/.test(FICHE))
  // 🔴 « Pas de croix pour sortir » : le Retour ramène au CHOIX d'abord.
  verifier('🔴 en mode « à emporter », Retour ramène au choix au lieu de quitter la fiche',
    /else if \(etape === 2 && choisitSonParcours && intentionResto === 'emporter'\) \{\s*setIntentionResto\(null\)/.test(FICHE))
  verifier('🔴 après le choix, la ligne « Je préfère réserver une table » revient à l’écran',
    /<button onClick=\{choisirEmporter\}/.test(FICHE) && /<div ref=\{bandeauEmporterRef\}/.test(FICHE)
      && /function choisirEmporter\(\) \{\s*setIntentionResto\('emporter'\)\s*requestAnimationFrame/.test(FICHE))
  // ⚠️ CE QUI DÉCRIT LE COMMERCE NE DOIT PAS SUIVRE L'INTENTION DU CLIENT :
  // réclamer l'activation de la commande à qui vient de l'activer ferait douter
  // de tout le reste de l'écran.
  // ⚠️ REPOINTÉE LE 15/10 : le bandeau « demandez-lui d'activer » est RETIRÉ
  // (Alex, au tableau : « ne plus jamais l'afficher »). On garde qu'il ne
  // revient pas, sous aucune condition.
  verifier('🔴 le bandeau « Demandez à X d’activer Yoppaa Click & Collect » ne revient pas',
    !/d&rsquo;activer Yoppaa Click|d’activer Yoppaa Click|Envie de commander à l&rsquo;avance/.test(FICHE))
  // 🔴 15/10 (Alex, le Bistrologue) : SUR UNE CARTE À LIRE, RIEN NE S'AJOUTE.
  // « Compose +2 » ouvrait le choix des options avec « Ajouter à ma commande ».
  verifier('🔴 le sélecteur d’achat des options ne s’ouvre que là où l’on commande',
    /\{showOptions && hasOptions && !article\.est_vitrine && !modeVitrine && \(\s*<OptionsSelector/.test(FICHE))
  verifier('🔴 ailleurs, les options se LISENT (taille, sauces, prix), sans bouton',
    /\{showOptions && hasOptions && \(article\.est_vitrine \|\| modeVitrine\) && \(\s*<OptionsVitrine groupes=\{groupes\}\/>/.test(FICHE)
      && /function OptionsVitrine\(\{ groupes \}\)/.test(FICHE)
      && !/function OptionsVitrine[\s\S]{0,1500}Ajouter à ma commande[\s\S]{0,200}function VariantesVitrine/.test(FICHE))
  // ⚠️ REPOINTÉE LE 22/10 : sur une carte à lire, la version ET ses options
  // se lisent (sans « Ajouter »).
  verifier('🔴 même chose pour les versions d’un article',
    /\{showOptions && hasVariantes && !article\.est_vitrine && !modeVitrine && \(\s*<VariantesSelector/.test(FICHE)
      && /\{showOptions && hasVariantes && \(article\.est_vitrine \|\| modeVitrine\) && \(\s*<>\s*<VariantesVitrine/.test(FICHE))
  // ⚠️ REPOINTÉE LE 16/10 soir : « Tes coups de cœur » est une troisième liste
  // de cartes. CHAQUE liste, comptée contre le nombre de listes.
  verifier('et la fiche dit à chaque carte quand on ne peut pas commander',
    (FICHE.match(/modeVitrine=\{!peutCommander\}/g) || []).length === 3
      && (FICHE.match(/<ArticleRow /g) || []).length === 3)
  verifier('⚠️ et le signal Yopper aussi',
    /peutCommander: commerceAccepteCommandes,/.test(FICHE))
  // ⚠️ CHEZ UN SALON, RIEN NE CHANGE : le panier voyage avec le client vers son
  // rendez-vous, et c'est le geste le plus naturel qui soit.
  verifier('⚠️ le bouton qui transporte le panier reste, hors restaurant',
    /\{peutPrendreRdv && !choisitSonParcours && \(\(\) => \{/.test(FICHE)
    && /deposerPanierPourRdv\(commercant\.slug, panier\)/.test(FICHE))
  // 🔴 ET LE CHOIX DISPARAIT DES QU'IL EST FAIT : une question déjà répondue
  // qui reste affichée donne l'impression de n'avoir pas été entendue.
  verifier('🔴 le choix s’efface une fois posé',
    /\{choisitSonParcours && intentionResto === null && \(/.test(FICHE)
    && /Je préfère réserver une table/.test(FICHE))

  verifier('🔴 la fiche du restaurant mène à sa réservation',
    /const peutPrendreRdv = reservationActive\(commercant\)/.test(FICHE))
  verifier('et le bouton porte le mot du métier',
    /motReservation\(commercant, 'action'\)/.test(FICHE))

  verifier('🔴 l’onglet du tableau de bord s’ouvre au restaurant',
    (BORD.match(/visible: !!commercant\?\.rdv_actif \|\| peutReserver\(commercant\)/g) || []).length === 2)
  verifier('et il porte le mot du métier',
    /label: motReservation\(commercant, 'onglet'\)/.test(BORD))
  verifier('🔴 la vitrine en dur a bien disparu des deux onglets',
    !/categorie === 'vitrine' && canDo\(planEffectif\(commercant\), 'rdv'\)/.test(BORD))

  // ⚠️ ON VISE LA DÉFINITION, PAS LA CONDITION D'AFFICHAGE (09/09). Les
  // interrupteurs ont été regroupés dans un bloc unique et la condition a migré
  // dans une variable : une garde qui décrit la forme d'hier interdit celle de
  // demain, et rougit sur un code juste.
  // 🔴 ET L'ONGLET OÙ IL DÉCLARE SES TABLES (09/09). Son `feature` valait
  // `rdv`, que la matrice réserve à la vitrine : un restaurant pouvait allumer
  // sa réservation dans le Profil et n'avait ensuite AUCUN écran pour déclarer
  // ses services. Le réglage existait, la porte était fermée.
  verifier('🔴 l’onglet de réglage s’ouvre au restaurant',
    /\{ id: 'rdv', label: motReservation\(commercant, 'onglet'\), icon: 'calendar', feature: fonctionReservation\(commercant\) \}/.test(CONFIG))
  verifier('⚠️ et le libellé « Prise de RDV » en dur a disparu',
    !/label: 'Prise de RDV'/.test(CONFIG))
  // 🔴 ET SON CONTENU AUSSI. Deux gardes pour une seule porte, et elles
  // disaient le contraire : la barre s'ouvrait, l'écran restait blanc. Le
  // restaurateur cliquait sur « Réservations » et ne trouvait rien, sans un mot
  // pour dire pourquoi.
  verifier('🔴 le CONTENU de l’onglet s’ouvre au restaurant',
    /const peutRdv\s+= peutReserver\(commercant\)/.test(CONFIG))
  // ⚠️ CE QUI RESTE FERMÉ, ET C'EST VOULU : remiser une « table » dans les
  // deals ou vendre un carnet de tables n'a aucun sens. Ces deux contrôles-là
  // gardent `rdv`, et les toucher aurait été « corriger » ce qui marche.
  verifier('⚠️ les deals ne proposent pas de remiser une table',
    /if \(!peut\(commercant, 'rdv'\)\) \{ setPrestations\(\[\]\); return \}/.test(CONFIG))
  verifier('⚠️ et on ne vend pas de carnet de tables',
    /const peutAbonnements = peut\(commercant, 'rdv'\)/.test(CONFIG))

  verifier('🔴 l’interrupteur s’ouvre au restaurant',
    /const aResa\s+= peutReserver\(form\)/.test(CONFIG)
    && /\{aResa && \(/.test(CONFIG))

  // ── LE COMMERÇANT DÉCLARE SA SALLE ──────────────────────────────────────
  //
  // Sans cet écran, `par_couverts` n'était réglable qu'en SQL : la colonne
  // existait, le client pouvait choisir ses couverts, et personne ne pouvait
  // dire à Yoppaa que la prestation était une table.
  verifier('la case « c’est une table » existe',
    /C&rsquo;est une table, pas une place/.test(CONFIG))
  // ⚠️ SEULEMENT CHEZ UN ALIMENTAIRE QUI Y A DROIT : ailleurs, elle n'aurait
  // aucun sens et ferait douter le commerçant de ce qu'il lit.
  verifier('⚠️ et seulement chez un alimentaire qui y a droit',
    /const estTable = isAlimentaire\(commercant\) && peutReserver\(commercant\)/.test(CONFIG)
    && /\{estTable && \(/.test(CONFIG))
  // 🔴 LE SERVEUR DE CET ÉCRAN, C'EST LA SAUVEGARDE : décocher la catégorie ne
  // doit pas laisser une prestation en mode table dans un salon de coiffure.
  verifier('🔴 le drapeau ne se pose jamais hors de l’alimentaire',
    /par_couverts: estTable \? !!form\.par_couverts : false,/.test(CONFIG))
  // ⚠️ VIDE VAUT NULL, PAS ZÉRO. Une borne à zéro passe la contrainte de base
  // et proposerait « 0 personne » au client.
  verifier('⚠️ une borne vide vaut null, jamais zéro',
    /couverts_min: estTable && form\.par_couverts && form\.couverts_min !== '' \? Number\(form\.couverts_min\) : null,/.test(CONFIG)
    && /couverts_max: estTable && form\.par_couverts && form\.couverts_max !== '' \? Number\(form\.couverts_max\) : null,/.test(CONFIG))
  // ⚠️ CETTE GARDE SURVEILLAIT UN LIBELLÉ QUI N'EXISTE PLUS (09/09). Le champ
  // disait « Couverts en salle sur un service » pour une table ; il ne s'affiche
  // plus du tout, puisque la capacité se déduit de l'inventaire. L'intention
  // n'a pas changé — le commerçant ne doit pas se voir poser une question qui
  // ne le concerne pas — mais la façon de la tenir, si.
  verifier('la capacité de salle ne se demande plus sur une table',
    !/'Couverts en salle sur un service'/.test(CONFIG)
    && /\{!form\.par_couverts && \(/.test(CONFIG))
  // ⚠️ SANS L'APOSTROPHE : le texte est passé en propriété JavaScript depuis le
  // regroupement des interrupteurs, donc il porte une vraie apostrophe et non
  // l'entité `&rsquo;` du JSX. Viser la phrase, pas son encodage.
  verifier('et il rassure sur la carte à emporter',
    /ajoute à ta fiche, elle ne la remplace pas/.test(CONFIG))
}

// ═══════════════════════════════════════════════════════════════════════════
// 🔴 COMPTER DES COUVERTS, PAS DES LIGNES
// ═══════════════════════════════════════════════════════════════════════════
//
// Une table, c'est UNE réservation pour QUATRE personnes. Le moteur comptait
// des lignes : une salle de vingt couverts aurait accepté vingt tables.
//
// ⚠️ ET LA MOITIÉ DE CE BLOC DIT CE QUI NE CHANGE PAS. `couverts` vaut 1 par
// défaut et `par_couverts` vaut faux partout : pour un cours, la somme des
// couverts EST le compte des lignes.
{
  const TABLE = { id: 'p-table', capacite: 20, par_couverts: true, couverts_min: 1, couverts_max: 8, duree_minutes: 120 }
  const COURS = { id: 'p-yoga', capacite: 12, duree_minutes: 60 }

  egal('une réservation sans couverts en vaut un', couvertsDe({}), 1)
  egal('une valeur absurde en vaut un aussi', couvertsDe({ couverts: -3 }), 1)
  egal('quatre couverts en valent quatre', couvertsDe({ couverts: 4 }), 4)

  // 🔴 LE CŒUR : deux modes de comptage sur le même moteur.
  const trois = [{ couverts: 4 }, { couverts: 2 }, { couverts: 6 }]
  egal('🔴 une salle compte ses COUVERTS', occupationDe(TABLE, trois), 12)
  egal('🔴 un cours compte ses LIGNES', occupationDe(COURS, trois), 3)
  // ⚠️ LA GARANTIE DE NON-RÉGRESSION, dite en une ligne : sans le drapeau, un
  // enregistrement portant des couverts compte quand même pour un.
  egal('⚠️ sans le drapeau, rien ne change', occupationDe({ capacite: 12 }, trois), 3)

  // Les bornes du « pour combien de personnes ? »
  egal('les bornes déclarées sont respectées', bornesCouverts(TABLE), { min: 1, max: 8 })
  // 🔴 JAMAIS AU-DELÀ DE LA CAPACITÉ : proposer des tables de douze dans une
  // salle de huit, c'est laisser le client aller au bout pour lire « complet ».
  egal('🔴 le maximum ne dépasse jamais la salle',
    bornesCouverts({ capacite: 6, par_couverts: true, couverts_max: 12 }), { min: 1, max: 6 })
  egal('sans maximum déclaré, c’est la salle', bornesCouverts({ capacite: 30, par_couverts: true }), { min: 1, max: 30 })
  egal('un minimum de deux est tenu',
    bornesCouverts({ capacite: 20, par_couverts: true, couverts_min: 2, couverts_max: 8 }), { min: 2, max: 8 })

  egal('un nombre dans les bornes passe', couvertsValides(TABLE, 4), 4)
  egal('🔴 au-delà du maximum, refusé', couvertsValides(TABLE, 9), null)
  egal('🔴 en dessous du minimum, refusé',
    couvertsValides({ ...TABLE, couverts_min: 2 }, 1), null)
  egal('une saisie qui n’est pas un nombre est refusée', couvertsValides(TABLE, 'quatre'), null)
  // ⚠️ Un cours ne demande jamais de couverts : il en vaut toujours un.
  egal('⚠️ un cours vaut toujours un', couvertsValides(COURS, 8), 1)

  // ── LE COMPTAGE DANS LE MOTEUR ─────────────────────────────────────────
  const conflit = (opts) => conflitReservation({
    debut: 1200, fin: 1320, prestationId: 'p-table', capacite: 20, parCouverts: true, ...opts,
  })

  // 🔴 DEUX TABLES NE SONT PAS DEUX SÉANCES. Une à 20h00, une à 20h30 : elles
  // coexistent. Avec l'égalité stricte des bornes, la seconde était refusée
  // pour « occupation » et un restaurant n'aurait pris qu'une table par heure.
  const chevauche = conflit({
    couvertsDemandes: 4,
    reservations: [{ start: 1230, end: 1350, prestation_id: 'p-table', couverts: 4, place_no: 1 }],
  })
  verifier('🔴 une table qui chevauche une autre n’est PAS un conflit', !chevauche.conflit)
  egal('et la salle compte bien quatre couverts pris', chevauche.inscrits, 4)

  // La jauge, en couverts.
  const presque = [
    { start: 1200, end: 1320, prestation_id: 'p-table', couverts: 8, place_no: 1 },
    { start: 1230, end: 1350, prestation_id: 'p-table', couverts: 10, place_no: 1 },
  ]
  verifier('une table de deux entre dans les deux qui restent',
    !conflit({ couvertsDemandes: 2, reservations: presque }).conflit)
  // 🔴 CE QU'ON DEMANDE COMPTE AUSSI : une salle où il reste deux couverts
  // n'est pas « libre », elle l'est pour deux personnes.
  verifier('🔴 une table de six ne rentre pas dans deux places',
    conflit({ couvertsDemandes: 6, reservations: presque }).conflit)
  egal('et le refus dit « complet »',
    conflit({ couvertsDemandes: 6, reservations: presque }).raison, 'complet')

  // ⚠️ ET LE COURS NE BOUGE PAS D'UN POUCE.
  const seance = (n) => Array.from({ length: n }, (_, i) => ({
    start: 600, end: 660, prestation_id: 'p-yoga', couverts: 1, place_no: i + 1,
  }))
  const coursConflit = (opts) => conflitReservation({
    debut: 600, fin: 660, prestationId: 'p-yoga', capacite: 12, ...opts,
  })
  verifier('⚠️ un cours à onze inscrits accepte la douzième',
    !coursConflit({ reservations: seance(11) }).conflit)
  verifier('⚠️ et refuse la treizième', coursConflit({ reservations: seance(12) }).conflit)
  egal('⚠️ et il compte toujours ses inscrits',
    coursConflit({ reservations: seance(5) }).inscrits, 5)
  // 🔴 UN COURS DÉCALÉ RESTE BLOQUANT : c'est la règle d'origine, et elle ne
  // doit surtout pas hériter de la tolérance des tables.
  verifier('🔴 un cours qui chevauche sans coïncider bloque toujours',
    coursConflit({ reservations: [{ start: 630, end: 690, prestation_id: 'p-yoga', place_no: 1 }] }).conflit)
}

// ═══════════════════════════════════════════════════════════════════════════
// LE SERVEUR COMPTE LA SALLE, L'ÉCRAN NE FAIT QUE PROPOSER
// ═══════════════════════════════════════════════════════════════════════════
{
  const SRV = sansProse(readFileSync(new URL('../lib/rdv-creation-server.js', import.meta.url), 'utf8'))
  verifier('🔴 le serveur valide le nombre de couverts',
    /couvertsRetenus = couvertsValides\(prestation, champs\?\.couverts\)/.test(SRV)
    && /if \(couvertsRetenus === null\) return \{ ok: false, code: 'couverts_invalides' \}/.test(SRV))
  verifier('🔴 et il compte la salle lui-même',
    /if \(occupes \+ couvertsRetenus > capacite\)/.test(SRV))
  // ⚠️ LES CHEVAUCHEMENTS, PAS L'ÉGALITÉ D'HEURE : sinon un service entier
  // décalé d'une demi-heure passe à travers.
  verifier('🔴 en comptant les chevauchements, pas les heures identiques',
    /debutMin < timeToMinutes\(r\.heure_fin\) && finMin > timeToMinutes\(r\.heure_debut\)/.test(SRV))
  // 🔴 APRÈS `champs`, sinon un appelant impose son propre nombre et contourne
  // toute la validation qu'on vient de faire.
  verifier('🔴 le module impose sa valeur, l’appelant ne l’écrase pas',
    /place_no: placeNo,\s*couverts: couvertsRetenus,/.test(SRV))

  const ROUTE = sansProse(readFileSync(new URL('../app/api/rdv/reserver/route.js', import.meta.url), 'utf8'))
  verifier('la route lit le nombre de personnes', /couverts = 1,/.test(ROUTE))
  verifier('🔴 et une salle pleine dit COMBIEN il reste',
    /Il ne reste que \$\{res\.restants\}/.test(ROUTE))

  // ── LE TUNNEL ──────────────────────────────────────────────────────────
  const TUNNEL = sansProse(readFileSync(new URL('../app/commander/rdv/[slug]/page.js', import.meta.url), 'utf8'))
  // ⚠️ LA QUESTION EST TOUJOURS POSÉE, À DEUX ENDROITS SELON LE MODE (2b). Avec
  // un inventaire complet, elle ouvre le tunnel et désigne la table ; sans lui,
  // elle reste à l'étape du jour, après le choix du format. Ce qui ne doit
  // jamais arriver, c'est qu'elle disparaisse.
  verifier('le tunnel demande pour combien de personnes',
    /\{estParCouverts\(prestationChoisie\) && !salleParInventaire && \(\(\) => \{/.test(TUNNEL)
    && /etape === 1 && salleParInventaire && \(/.test(TUNNEL)
    && /Nous serons/.test(TUNNEL))
  // 🔴 AVANT LE CHOIX DU JOUR, et ce n'est pas cosmétique : la taille de la
  // table décide de ce qui reste ouvert. Demander l'heure d'abord ferait
  // proposer 20h à une table de six dans une salle où il reste deux couverts.
  verifier('🔴 et il le demande AVANT le choix du jour',
    TUNNEL.indexOf('Nous serons') < TUNNEL.indexOf('Je viens le'))
  // ⚠️ ON DIT QUOI FAIRE, pas seulement la borne.
  verifier('⚠️ au-delà du maximum, on donne une sortie',
    /les grandes tablées se réservent de vive voix/.test(TUNNEL))
  // 🔴 LES TROIS QUESTIONS, PAS DEUX (10/09). Cette garde comptait deux grilles ;
  // le contrôle d'avant envoi posait la même question sans les couverts, et
  // refusait à l'envoi ce que la grille venait de proposer. Elle compte
  // désormais les trois, et la règle unique qu'elles partagent.
  const defRegle = (TUNNEL.match(/const regleOccupation = \(reservationsDuJour\) => \(\{[\s\S]*?\}\)/) || [''])[0]
  verifier('🔴 la règle d’occupation porte les couverts ET la salle',
    /parCouverts: estParCouverts\(prestationChoisie\)/.test(defRegle)
    && /couvertsDemandes: couverts/.test(defRegle)
    && /salle: salleParInventaire \? \{ formats: prestations, reservations: reservationsDuJour \|\| \[\] \} : null/.test(defRegle),
    defRegle.slice(0, 200))
  verifier('🔴 et les trois questions la lisent : la grille, le calendrier, le contrôle d’avant envoi',
    (TUNNEL.match(/\.\.\.regleOccupation\(/g) || []).length === 3)
  // ⚠️ AVEC LES RÉSERVATIONS BRUTES. Le filtre de praticien sert un salon ; il
  // masquerait ici les tables d'une autre salle, et la grille verrait une
  // salle plus vide que celle que le serveur compte.
  verifier('⚠️ et la salle reçoit les réservations brutes, jamais celles filtrées par praticien',
    /\.\.\.regleOccupation\(reservations\)/.test(TUNNEL)
    && /\.\.\.regleOccupation\(resaDuJour\)/.test(TUNNEL)
    && /\.\.\.regleOccupation\(busy\)/.test(TUNNEL))
  verifier('⚠️ et plus aucune question ne recopie ses arguments à la main',
    (TUNNEL.match(/parCouverts: estParCouverts\(prestationChoisie\)/g) || []).length === 1
    && (TUNNEL.match(/couvertsDemandes: couverts/g) || []).length === 1)
  // 🔴 LES TROIS ENVOIS, pas deux : le paiement d'acompte, le bon cadeau et la
  // réservation directe passent par des chemins différents, et un seul oublié
  // écrirait une table d'une personne pour un groupe de six.
  //
  // ⚠️ `[^\n]*` ET NON `\s*` : `sansProse` ne retire QUE les commentaires en
  // début de ligne, jamais ceux de fin, parce qu'une URL porte deux barres
  // obliques et qu'un dépouilleur trop zélé mangerait le code. Un de ces trois
  // envois traîne un « // null = Sans préférence » qui a fait rougir cette
  // garde alors que le code était juste.
  // 🔴 QUATRE DEPUIS LE 14/09 : l'empreinte bancaire est un quatrième chemin de
  // départ, et c'est celui où le nombre de personnes décide du MONTANT
  // GARANTI. L'oublier là ne ferait pas seulement une table d'une personne :
  // il demanderait au client une garantie calculée sur un seul couvert.
  verifier('🔴 les quatre envois portent le nombre de personnes',
    (TUNNEL.match(/praticien_id: praticienChoisi\?\.id \|\| null,[^\n]*\s*couverts,/g) || []).length === 4)
}

// ═══════════════════════════════════════════════════════════════════════════
// 🔴 UNE JOURNÉE QUI FINIT APRÈS MINUIT (09/09)
// ═══════════════════════════════════════════════════════════════════════════
//
// Trouvé sur les VRAIES heures du restaurant qu'Alex démarche : une brasserie
// ouverte de 09:00 à 00:00, et jusqu'à 02:00 le vendredi et le samedi.
//
// 🔴 EN MINUTES, LA FERMETURE TOMBAIT AVANT L'OUVERTURE. `02:00` vaut 120,
// `14:00` en vaut 840 : le clip ramenait la fin de journée à deux heures du
// matin, et la boucle des créneaux ne tournait pas une fois. SIX JOURS SUR SEPT
// étaient muets, sans une seule erreur pour le dire. Et `00:00` est le pire des
// cas parce que c'est le plus fréquent : il vaut ZÉRO.
{
  egal('une journée ordinaire ne bouge pas', finApresMinuit(540, 1080), 1080)
  egal('🔴 une fermeture à 02:00 se compte après l’ouverture', finApresMinuit(840, 120), 1560)
  egal('🔴 et « minuit » aussi, qui vaut zéro', finApresMinuit(540, 0), 1440)
  // ⚠️ ÉGALITÉ COMPRISE : 09:00-09:00 veut dire vingt-quatre heures, pas zéro.
  egal('⚠️ une fermeture à l’heure d’ouverture fait le tour', finApresMinuit(540, 540), 1980)
  verifier('franchitMinuit ne juge pas ce qu’il ne sait pas',
    !franchitMinuit(null, 120) && !franchitMinuit(540, null))

  // Les VRAIES heures du Bistrologue, et ses deux services de cuisine.
  const BAR = {
    mardi:    { ouvert: true, debut: '09:00', fin: '00:00' },
    vendredi: { ouvert: true, debut: '09:00', fin: '02:00' },
    samedi:   { ouvert: true, debut: '14:00', fin: '02:00' },
    dimanche: { ouvert: true, debut: '10:00', fin: '23:00' },
    lundi:    { ouvert: false },
  }
  const TABLE_SOIR = { id: 'p-soir', capacite: 40, par_couverts: true, duree_minutes: 120 }
  const PLAGE_SOIR = [{ id: 'k-soir', jour_semaine: 'mardi', date_specifique: null, heure_debut: '18:00', heure_fin: '23:00', actif: true, pas_minutes: 30 }]

  const slotsMardi = genererSlots({
    dateChoisie: jourFutur('mardi'),
    dureeMinutes: 120, creneaux: PLAGE_SOIR, reservations: [],
    horairesDetail: BAR, capacite: 40, prestationId: 'p-soir',
    parCouverts: true, couvertsDemandes: 2,
  })
  verifier('🔴 un bar qui ferme à minuit propose enfin ses créneaux', slotsMardi.length > 0)
  // ⚠️ REPOINTÉE LE 15/10 (Alex : le service est la FENÊTRE D'ARRIVÉE d'une
  // table, voir `finAContenir`). Le service 18:00-23:00 dit « dernière arrivée
  // 23:00 » ; la table de deux heures reste jusqu'à 01:00, avant la fermeture.
  egal('et la dernière arrivée tombe à 23:00, l’heure de fin du service',
    slotsMardi.filter(s => !s.pris).map(s => s.heure).pop(), '23:00')

  const PLAGE_SAM = [{ ...PLAGE_SOIR[0], id: 'k-sam', jour_semaine: 'samedi', heure_fin: '23:30' }]
  const slotsSamedi = genererSlots({
    dateChoisie: jourFutur('samedi'),
    dureeMinutes: 120, creneaux: PLAGE_SAM, reservations: [],
    horairesDetail: BAR, capacite: 40, prestationId: 'p-soir',
    parCouverts: true, couvertsDemandes: 2,
  })
  verifier('🔴 un bar qui ferme à 02:00 aussi', slotsSamedi.length > 0)

  // ⚠️ ET LE JOUR FERMÉ RESTE FERMÉ : la correction ne doit pas ouvrir ce qui
  // était clos.
  const PLAGE_LUN = [{ ...PLAGE_SOIR[0], id: 'k-lun', jour_semaine: 'lundi' }]
  egal('⚠️ le lundi fermé n’a toujours aucun créneau',
    genererSlots({
      dateChoisie: jourFutur('lundi'),
      dureeMinutes: 120, creneaux: PLAGE_LUN, reservations: [],
      horairesDetail: BAR, capacite: 40, prestationId: 'p-soir',
    }).length, 0)

  // L'alerte du tableau de bord, et la copie de plages : mêmes horaires, même
  // piège. Une alerte qui se déclenche sur TOUT ne protège plus rien.
  verifier('🔴 une plage du soir n’est plus « hors horaires » chez un bar de nuit',
    creneauHorsOuverture({ jour: 'samedi', heureDebut: '18:00', heureFin: '23:30', horairesDetail: BAR }) === null)
  egal('🔴 et la copie vers ce jour-là ne la rabote plus',
    ajusterPlagePourJour({ heure_debut: '18:00', heure_fin: '23:30' }, BAR.samedi).statut, 'inchangee')
  // ⚠️ CE QUI RESTE REFUSÉ : un créneau vraiment hors des heures.
  verifier('⚠️ un créneau du matin reste refusé un samedi qui ouvre à 14:00',
    creneauHorsOuverture({ jour: 'samedi', heureDebut: '09:00', heureFin: '10:00', horairesDetail: BAR })?.raison === 'hors_ouverture')

  // 🔴 « OUVERT OU FERMÉ » SE CALCULAIT ENCORE À TROIS AUTRES ENDROITS.
  //
  // Alex, capture à l'appui : « Fermé · ouvre demain à 09:00 » à 11h20, sur un
  // commerce ouvert de 09:00 à 00:00. J'avais corrigé CINQ endroits le matin
  // même, tous dans le moteur de rendez-vous et ses écrans, et j'ai cherché les
  // frères là où je venais de travailler. Ceux-ci vivent dans le statut de la
  // liste, la pastille de la fiche et la limite de commande du jour : trois
  // modules que la réservation ne touche jamais.
  //
  // ⚠️ CHERCHER LES FRÈRES, C'EST BALAYER LE DÉPÔT, PAS LE DOSSIER OÙ L'ON EST.
  {
    const BRASSERIE = {
      mercredi: { ouvert: true, debut: '09:00', fin: '00:00' },
      vendredi: { ouvert: true, debut: '09:00', fin: '02:00' },
      samedi:   { ouvert: true, debut: '14:00', fin: '02:00' },
    }
    // 🔴 LE FUSEAU EST ÉCRIT, ET C'EST OBLIGATOIRE. Une date sans décalage vaut
    // l'heure LOCALE de la machine : sur mon poste elle disait 01:00 belge, sur
    // l'intégration continue elle disait 01:00 UTC, c'est-à-dire 03:00 à
    // Bruxelles, après la fermeture. La garde passait ici et rougissait
    // là-bas, sur un code identique. En septembre la Belgique est à UTC+2.
    const belge = (iso) => new Date(`${iso}+02:00`)

    // Mercredi 11h20, exactement la capture d'Alex.
    egal('🔴 à 11h20, une brasserie ouverte jusqu’à minuit est OUVERTE',
      calculerStatutOuverture(BRASSERIE, belge('2026-09-16T11:20:00'))?.etat, 'ouvert')
    // ⚠️ ET LA NUIT D'AVANT COMPTE : samedi 01h00, c'est le vendredi qui court.
    egal('🔴 à une heure du matin, c’est la veille qui est encore ouverte',
      calculerStatutOuverture(BRASSERIE, belge('2026-09-19T01:00:00'))?.etat, 'ouvert')
    // ⚠️ CE QUI RESTE FERMÉ : mercredi 03h00, la nuit de mardi n'existe pas.
    verifier('⚠️ à trois heures du matin un mercredi, c’est bien fermé',
      calculerStatutOuverture(BRASSERIE, belge('2026-09-16T03:00:00'))?.etat !== 'ouvert')

    // La limite de commande du jour : elle triait des CHAÎNES.
    egal('🔴 la limite de commande ne retombe plus à zéro à minuit',
      limiteRetraitCeJour(BRASSERIE, 'mercredi', 0), 1440)
    egal('🔴 ni avant l’ouverture chez un bar de nuit',
      limiteRetraitCeJour(BRASSERIE, 'vendredi', 0), 1560)
    // 🔴 ET AVEC DEUX SERVICES, C'EST LA FIN LA PLUS TARDIVE. Sans ce cas, une
    // garde ne distingue pas « la plus grande » de « la plus petite » : ma
    // première version avait trois commerces à une seule plage, et la mutation
    // qui remplaçait le maximum par le minimum passait sans être vue.
    const DEUX_SERVICES = {
      jeudi: { ouvert: true, debut: '12:00', fin: '14:30', debut2: '18:00', fin2: '00:00' },
    }
    egal('🔴 avec deux services, la limite est celle du SOIR',
      limiteRetraitCeJour(DEUX_SERVICES, 'jeudi', 0), 1440)
    egal('⚠️ et sans minuit, elle reste la fin du second service',
      limiteRetraitCeJour({ jeudi: { ouvert: true, debut: '12:00', fin: '14:30', debut2: '18:00', fin2: '22:00' } }, 'jeudi', 0), 1320)

    // ⚠️ UNE JOURNÉE ORDINAIRE NE BOUGE PAS, et c'est la moitié qui compte.
    egal('⚠️ une boulangerie 07:00-18:00 garde sa limite',
      limiteRetraitCeJour({ lundi: { ouvert: true, debut: '07:00', fin: '18:00' } }, 'lundi', 0), 1080)
    egal('⚠️ et la marge de préparation se retranche toujours',
      limiteRetraitCeJour({ lundi: { ouvert: true, debut: '07:00', fin: '18:00' } }, 'lundi', 2), 960)

    const LISTE = sansProse(readFileSync(new URL('../app/commander/page.js', import.meta.url), 'utf8'))
    verifier('🔴 le statut de la liste connaît minuit',
      /const finMin = \(d, f\) => finApresMinuit\(heureEnMinutes\(d\), heureEnMinutes\(f\)\)/.test(LISTE)
      && /nowMin >= heureEnMinutes\(d\) && nowMin < finMin\(d, f\)/.test(LISTE))
  }

  // Les trois écrans qui refaisaient ce calcul à la main.
  const TUNNEL2 = sansProse(readFileSync(new URL('../app/commander/rdv/[slug]/page.js', import.meta.url), 'utf8'))
  const AGENDA = sansProse(readFileSync(new URL('../app/dashboard/AgendaRdv.js', import.meta.url), 'utf8'))
  verifier('🔴 le contrôle final du tunnel connaît minuit',
    /plagesShop\.push\(\[a1, finApresMinuit\(a1, timeToMinutes\(horaireJour\.fin\)\)\]\)/.test(TUNNEL2))
  verifier('🔴 et la grille de l’agenda aussi',
    (AGENDA.match(/finApresMinuit\(/g) || []).length >= 3)

  // 🔴 LE DERNIER MAILLON, ET LE SEUL QUI BLOQUAIT VRAIMENT (Alex, 09/09,
  // en production, une heure avant sa démonstration : « Bug, impossible de
  // finaliser une résa »).
  //
  // La grille proposait 19:30, le client le choisissait, remplissait tout le
  // formulaire, et LE SERVEUR le refusait. Cinq écrans savaient lire une
  // fermeture à minuit ; la route qui décide, non. Le message ne portait même
  // pas les mêmes mots que celui de l'écran, et c'est ce qui l'a trahi.
  //
  // ⚠️ ON EXÉCUTE, on ne cherche pas le nom de la fonction : c'est le
  // RÉSULTAT qui compte, et une garde qui lirait `finApresMinuit` dans le
  // fichier resterait verte devant un `>` inversé.
  const ROUTE = sansProse(readFileSync(new URL('../app/api/rdv/reserver/route.js', import.meta.url), 'utf8'))
  verifier('🔴 le serveur qui pose le rendez-vous connaît minuit lui aussi',
    /finMin <= finApresMinuit\(ouvre, timeToMinutes\(f\)\)/.test(ROUTE))

  // Et la règle elle-même, exécutée sur le cas d'Alex : Le Bistrologue ouvre
  // à 09:00 et ferme à 00:00 ; une table à 19:30 pour 90 minutes finit à 21:00.
  const soir = plagesOuverture({ debut: '09:00', fin: '00:00' })
  verifier('🔴 une brasserie 09:00-00:00 rend UNE plage, pas zéro',
    soir.length === 1 && soir[0][0] === 540 && soir[0][1] === 1440)
  verifier('🔴 et une table à 19:30 pour 90 min y tient',
    soir.some(([a, b]) => 1170 >= a && 1260 <= b))
  // ⚠️ CE QUI DOIT ENCORE ÊTRE REFUSÉ : la garde ne sert à rien si elle accepte
  // tout. Une table à 08:00 tombe avant l'ouverture.
  verifier('⚠️ mais une table à 08:00 reste refusée',
    !soir.some(([a, b]) => 480 >= a && 570 <= b))
  // ⚠️ ET LA GARDE ÉTAIT MUETTE, pas seulement fausse : `b > a` JETAIT la plage,
  // la liste rendue était vide, et l'appelant qui teste `length > 0` ne
  // vérifiait plus rien du tout chez toute brasserie.
  verifier('🔴 une fermeture à 02:00 ne vide pas la liste non plus',
    plagesOuverture({ debut: '18:00', fin: '02:00' }).length === 1)
  verifier('⚠️ et un jour fermé rend toujours zéro plage',
    plagesOuverture({ ouvert: false, debut: '09:00', fin: '00:00' }).length === 0)
}

// ═══════════════════════════════════════════════════════════════════════════
// LE VOCABULAIRE DES EMAILS ET DES NOTIFICATIONS (09/09, le soir)
// ═══════════════════════════════════════════════════════════════════════════
//
// 🔴 UN ÉCRAN SE REFERME, UN EMAIL RESTE. L'après-midi avait corrigé l'écran de
// confirmation ; le client d'un restaurant recevait toujours « Ton RDV est
// confirmé » dans sa boîte, et le relisait la veille du repas.
//
// ⚠️ ON EXÉCUTE LES GABARITS, on ne cherche pas un mot dans le fichier. Un
// gabarit qui compose son HTML par concaténation peut porter le bon libellé
// dans une branche jamais atteinte : seule la sortie fait foi.
{
  const {
    emailRdvConfirme, emailRdvAnnule, emailRdvNoShow, emailRdvReminder,
    emailNouveauRdvCommercant, emailRecapRdvJour,
  } = await import('../lib/resend.js')
  const { texteAlerteRdv } = await import('../lib/alerte-rdv.js')
  const { libelleRetrait } = await import('../lib/libelle-retrait.js')
  const { libelleAutresRecompenses } = await import('../lib/fidelite-recompense.js')

  const { motsReservation } = await import('../lib/reservation-metier.js')
  const MOTS_TABLE_TEST = motsReservation({ categorie: 'alimentaire' })
  const MOTS_SALON_TEST = motsReservation({ categorie: 'vitrine' })

  const socle = {
    yopper_prenom: 'Camille', commercant_nom: 'Le Bistrologue', commercant_slug: 'bistrologue',
    nom_commercant: 'Le Bistrologue',
    prestation_nom: 'Table de 4', date_rdv: '2026-09-12', heure_debut: '19:30:00',
    heure_fin: '21:30:00', duree_minutes: 120, numero_rdv: 'RV42',
    date_jour: '2026-09-12', rdvs: [],
  }
  const GABARITS = [
    ['confirmation', emailRdvConfirme],
    ['annulation', emailRdvAnnule],
    ['non honoré', emailRdvNoShow],
    ['rappel de la veille', emailRdvReminder],
    ['alerte au commerçant', emailNouveauRdvCommercant],
    ['récapitulatif du matin', emailRecapRdvJour],
  ]

  // ⚠️ « rendez-vous » ET « RDV » : le second est celui qu'on oublie, parce
  // qu'il ne ressemble pas au premier.
  //
  // 🔴 ET ON NE LIT QUE LE TEXTE, JAMAIS LE BALISAGE. Ma première version a
  // rougi sur `href="/commander/rdv/bistrologue"` : une URL technique, que
  // personne ne lit, et que personne ne doit renommer. Une garde qui mesure la
  // FORME du fichier au lieu du texte VU accuse du code juste, et on finit par
  // l'éteindre. On retire donc les balises avant de chercher.
  const texteVu = (html) => String(html || '').replace(/<[^>]*>/g, ' ')
  const parleRdv = (html) => /rendez-vous|\bRDV\b/i.test(texteVu(html))

  for (const [nom, gabarit] of GABARITS) {
    const chezResto = gabarit({ ...socle, commercant_categorie: 'alimentaire' })
    verifier(`🔴 l’email « ${nom} » ne parle plus de rendez-vous à un restaurant`,
      !parleRdv(chezResto),
      (texteVu(chezResto).match(/.{0,45}(rendez-vous|\bRDV\b).{0,45}/i) || [''])[0].replace(/\s+/g, ' ').trim())

    // ⚠️ ET LE SALON NE BOUGE PAS D'UN MOT. C'est la moitié qui compte : le parc
    // existant reçoit ces emails tous les jours.
    const chezSalon = gabarit({ ...socle, commercant_categorie: 'vitrine' })
    verifier(`⚠️ et « ${nom} » dit toujours rendez-vous à un salon`, parleRdv(chezSalon))

    // 🔴 SANS CATÉGORIE, RIEN NE CHANGE. Un email qui part avant que la colonne
    // soit jointe doit rendre EXACTEMENT ce qu'il rendait avant.
    verifier(`🔴 « ${nom} » sans catégorie reste identique au salon`,
      String(gabarit({ ...socle })) === String(chezSalon))
  }

  // 🔴 ET LE CÂBLAGE, PAS SEULEMENT LES GABARITS. Mesuré par mutation : couper
  // `commercant_categorie` dans la route du rappel laissait TOUT vert, parce
  // que les gardes du dessus appellent les gabarits directement. Un gabarit
  // juste qu'aucune route n'alimente rend exactement le texte d'avant, en
  // silence — c'est le défaut du 09/09 en plus petit.
  //
  // ⚠️ LES DEUX BOUTS : la colonne doit être CHARGÉE (sinon elle vaut
  // `undefined`) et PASSÉE (sinon le gabarit ne la voit pas). En manquer un
  // suffit à rendre l'autre inutile.
  for (const [chemin, quoi] of [
    ['app/api/emails/rdv-confirme/route.js', 'la confirmation'],
    ['app/api/emails/rdv-annule/route.js', 'l’annulation'],
    ['app/api/emails/rdv-no-show/route.js', 'le non-honoré'],
    ['app/api/cron/rdv-reminder-9h/route.js', 'le rappel de la veille'],
    ['app/api/cron/recap-jour-8h/route.js', 'le récapitulatif du matin'],
  ]) {
    const src = sansProse(readFileSync(new URL('../' + chemin, import.meta.url), 'utf8'))
    verifier(`🔴 ${quoi} CHARGE la catégorie du commerçant`,
      /commercants\([^)]*\bcategorie\b[^)]*\)/.test(src) || /select\([^)]*\bcategorie\b/.test(src), chemin)
    // ⚠️ ON CAPTURE LA VALEUR, ON NE LA NIE PAS. Ma première écriture disait
    // `commercant_categorie\s*:\s*(?!null\b)` et se faisait CONTOURNER PAR LE
    // RETOUR ARRIÈRE : devant `commercant_categorie:    null`, le moteur cède
    // un espace au `\s*`, l'anticipation négative tombe alors sur une espace au
    // lieu de « null », et la garde verdissait sur exactement ce qu'elle
    // interdisait. Mesuré par mutation, pas deviné.
    const valeurs = [...src.matchAll(/commercant_categorie\s*:\s*([^,\n]+)/g)].map(m => m[1].trim())
    verifier(`🔴 et ${quoi} la PASSE au gabarit`,
      valeurs.length > 0 && valeurs.some(v => v !== 'null' && v !== 'undefined'),
      `${chemin} → ${valeurs.join(' | ') || 'aucune'}`)
  }

  // ═══════════════════════════════════════════════════════════════════════
  // LA JAUGE DE LA SALLE : DES COUVERTS, PAS DES LIGNES
  // ═══════════════════════════════════════════════════════════════════════
  //
  // 🔴 L'AGENDA COMPTAIT LES RÉSERVATIONS ET LES COMPARAIT À UNE CAPACITÉ EN
  // COUVERTS. Une table de quatre pesait UN dans une salle de quarante :
  // l'agenda affichait « 1/40 » avec quatre personnes assises, et le
  // restaurateur aurait accepté dix fois trop de monde. Trouvé en relisant les
  // captures d'Alex, pas par un banc.
  //
  // ⚠️ ET LES ANNULÉS COMPTAIENT COMME OCCUPANTS. Une place annulée restait
  // bloquée jusqu'à la fin des temps.
  const { resumeSeance, texteResumeSeance } = await import('../lib/rdv-statut.js')
  const table4 = [{ id: 'a', statut: 'confirme', couverts: 4 }]
  const table4et2 = [...table4, { id: 'b', statut: 'confirme', couverts: 2 }]
  verifier('🔴 une table de quatre pèse quatre, pas une',
    resumeSeance(table4).couverts === 4 && resumeSeance(table4).presents === 1)
  verifier('🔴 deux tables font six couverts',
    resumeSeance(table4et2).couverts === 6)
  verifier('⚠️ une réservation annulée ne pèse plus rien',
    resumeSeance([...table4, { id: 'c', statut: 'annule_client', couverts: 8 }]).couverts === 4)

  // 🔴 LA MOITIÉ QUI COMPTE AUTANT : LE PARC EXISTANT NE BOUGE PAS.
  // Sans `couverts`, chaque ligne vaut un, exactement comme avant.
  const coursDouze = Array.from({ length: 3 }, (_, i) => ({ id: `x${i}`, statut: 'confirme' }))
  verifier('⚠️ un cours sans couverts compte ligne pour ligne, comme avant',
    resumeSeance(coursDouze).couverts === 3 && resumeSeance(coursDouze).presents === 3)
  verifier('⚠️ et le texte du salon est identique au mot près',
    texteResumeSeance(coursDouze, 12) === '3 inscrits sur 12')
  verifier('🔴 tandis que la salle parle en couverts',
    texteResumeSeance(table4et2, 40, { mots: MOTS_TABLE_TEST, parCouverts: true }) === '6 couverts sur 40')
  verifier('⚠️ et « complet » se déclenche sur les COUVERTS',
    /complet/.test(texteResumeSeance(table4et2, 6, { mots: MOTS_TABLE_TEST, parCouverts: true }))
    && !/complet/.test(texteResumeSeance(table4et2, 6)))

  // ═══════════════════════════════════════════════════════════════════════
  // LOT 2a : COMPTER LA SALLE EN TABLES, PAS EN COUVERTS
  // ═══════════════════════════════════════════════════════════════════════
  //
  // La salle du Bistrologue, telle qu'il la décrit : six tables de quatre, deux
  // de deux, deux de six. Quarante couverts, dix tables.
  const {
    enModeInventaire, formatsSansQuantite, formatsPourGroupe, occupationParFormat,
    formatLibrePour, couvertsTotaux, tablesTotales, quantiteDe,
  } = await import('../lib/inventaire-salle.js')
  const { timeToMinutes } = await import('../lib/rdv-slots.js')

  const T2 = { id: 't2', nom: 'Table de 2', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 2, quantite: 2 }
  const T4 = { id: 't4', nom: 'Table de 4', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 4, quantite: 6 }
  const T6 = { id: 't6', nom: 'Table de 6', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 6, quantite: 2 }
  const SALLE = [T4, T2, T6]   // ⚠️ volontairement dans le désordre

  verifier('🔴 la salle du Bistrologue fait 40 couverts sur 10 tables',
    couvertsTotaux(SALLE) === 40 && tablesTotales(SALLE) === 10,
    `${couvertsTotaux(SALLE)} couverts / ${tablesTotales(SALLE)} tables`)

  // 🔴 LA PLUS PETITE TABLE QUI CONVIENT, la règle qui garde les grandes tables
  // pour les grands groupes. Sans elle, un couple prend la table de six à 19h et
  // le groupe de six s'entend dire non à 20h.
  verifier('🔴 un couple prend la table de deux, pas celle de six',
    formatsPourGroupe(SALLE, 2)[0].id === 't2')
  verifier('🔴 trois personnes prennent la table de quatre',
    formatsPourGroupe(SALLE, 3)[0].id === 't4')
  verifier('🔴 six personnes prennent la table de six',
    formatsPourGroupe(SALLE, 6)[0].id === 't6')
  verifier('⚠️ et l’ordre ne dépend pas de celui de la base',
    JSON.stringify(formatsPourGroupe(SALLE, 2).map(f => f.id))
    === JSON.stringify(formatsPourGroupe([T6, T4, T2], 2).map(f => f.id)),
    formatsPourGroupe(SALLE, 2).map(f => f.id).join(','))
  verifier('⚠️ une table trop petite n’est jamais proposée',
    formatsPourGroupe(SALLE, 5).every(f => f.couverts_max >= 5))
  verifier('🔴 un groupe de dix ne trouve aucune table seule',
    formatsPourGroupe(SALLE, 10).length === 0)

  // L'occupation compte des TABLES : six personnes sur une table de six, c'est
  // UN exemplaire immobilisé, pas six.
  const resas = [
    { prestation_id: 't6', heure_debut: '19:30', heure_fin: '22:00', couverts: 6 },
    { prestation_id: 't4', heure_debut: '20:00', heure_fin: '22:00', couverts: 4 },
  ]
  const pris = occupationParFormat(resas, timeToMinutes('20:30'), timeToMinutes('22:30'))
  verifier('🔴 une réservation prend UNE table, quel que soit le nombre de convives',
    pris.get('t6') === 1 && pris.get('t4') === 1)
  verifier('⚠️ on compte les chevauchements, pas les heures égales',
    occupationParFormat(resas, timeToMinutes('22:00'), timeToMinutes('23:30')).size === 0)

  // Le choix complet, sur une salle qui se remplit.
  const deuxSix = [
    { prestation_id: 't6', heure_debut: '19:30', heure_fin: '22:00' },
    { prestation_id: 't6', heure_debut: '19:45', heure_fin: '22:15' },
  ]
  const choix = formatLibrePour({ formats: SALLE, couverts: 5, reservations: deuxSix, debutMin: timeToMinutes('20:00'), finMin: timeToMinutes('22:30') })
  verifier('🔴 les deux tables de six prises, un groupe de cinq n’a plus rien',
    choix.format === null && choix.raison === 'complet', JSON.stringify(choix.raison))
  const choix4 = formatLibrePour({ formats: SALLE, couverts: 4, reservations: deuxSix, debutMin: timeToMinutes('20:00'), finMin: timeToMinutes('22:30') })
  verifier('⚠️ mais un groupe de quatre a toujours ses six tables de quatre',
    choix4.format?.id === 't4')

  // 🔴 « AUCUNE TABLE À CETTE TAILLE » N'EST PAS « COMPLET », et l'écran doit
  // pouvoir le dire autrement : c'est le lot 3 qui répondra par le couplage.
  const dix = formatLibrePour({ formats: SALLE, couverts: 10, reservations: [], debutMin: 0, finMin: 90 })
  verifier('🔴 un groupe de dix n’est pas « complet », il est trop grand',
    dix.format === null && dix.raison === 'aucune_table_a_cette_taille', dix.raison)

  // ─── LE MODE, ET IL SE DIT ───────────────────────────────────────────────
  //
  // ⚠️ TOUS LES FORMATS, PAS AU MOINS UN. Un inventaire à moitié rempli
  // compterait les uns en tables et les autres en couverts, dans la même salle
  // et pour le même service.
  verifier('🔴 le mode inventaire demande TOUS les formats renseignés',
    enModeInventaire(SALLE) === true
    && enModeInventaire([T4, { ...T2, quantite: null }]) === false)
  verifier('⚠️ et il nomme ce qui manque au commerçant',
    JSON.stringify(formatsSansQuantite([T4, { ...T2, quantite: null }])) === JSON.stringify(['Table de 2']))
  verifier('⚠️ un format désactivé ne bloque pas la bascule',
    enModeInventaire([T4, { ...T2, quantite: null, actif: false }]) === true)
  verifier('⚠️ un commerce sans aucune table n’est pas « en inventaire »',
    enModeInventaire([]) === false && enModeInventaire([{ par_couverts: false, actif: true }]) === false)
  verifier('⚠️ zéro exemplaire ne compte pas comme une quantité',
    quantiteDe({ quantite: 0 }) === null && quantiteDe({ quantite: 3 }) === 3)

  // ═══════════════════════════════════════════════════════════════════════
  // 🔴 UNE TABLE N'EST PAS UN COURS (Alex, 10/09 : « c'est un peu confus »)
  // ═══════════════════════════════════════════════════════════════════════
  //
  // `capacite > 1` confondait deux notions : plusieurs places par créneau (vrai
  // pour un cours ET une table) et cours à heure fixe (vrai pour le yoga, faux
  // pour une table). Depuis que la capacité d'une table vaut son inventaire, six
  // tables de quatre étaient « un cours de vingt-quatre », et le moteur ne leur
  // offrait AUCUN horaire hors des plages qui les nomment.
  const { estCoursCollectif } = await import('../lib/cours-collectifs.js')
  const { coursSansHoraire, genererSlots } = await import('../lib/rdv-slots.js')
  const TABLE24 = { id: 't4', par_couverts: true, capacite: 24, couverts_max: 4, quantite: 6 }
  const YOGA12 = { id: 'y', par_couverts: false, capacite: 12 }
  verifier('🔴 une table de six exemplaires n’est pas un cours',
    estCoursCollectif(TABLE24) === false)
  verifier('🔴 mais le yoga de douze places reste un cours, lui',
    estCoursCollectif(YOGA12) === true)
  verifier('⚠️ et un rendez-vous individuel n’en est pas un non plus',
    estCoursCollectif({ par_couverts: false, capacite: 1 }) === false)
  // Une plage « toutes mes prestations » : aucune liaison ne nomme la table.
  verifier('🔴 une table sans plage dédiée n’est jamais « dates à venir »',
    coursSansHoraire(TABLE24, []) === false)
  verifier('⚠️ tandis que le yoga sans plage dédiée l’est toujours',
    coursSansHoraire(YOGA12, []) === true)

  // 🔴 LE COMPORTEMENT, PAS SEULEMENT LA FONCTION : le moteur de créneaux doit
  // offrir des horaires à une table sur une plage qui ne la nomme pas.
  const mardi = jourFutur('mardi')
  const plageToutes = [{ id: 'c1', jour_semaine: 'mardi', heure_debut: '18:00', heure_fin: '23:00', pas_minutes: 30, actif: true }]
  const horairesOuverts = { mardi: { ouvert: true, debut: '09:00', fin: '00:00' } }
  const slotsTable = genererSlots({
    dateChoisie: mardi, dureeMinutes: 120, creneaux: plageToutes, reservations: [],
    horairesDetail: horairesOuverts, capacite: 24, prestationId: 't4',
    liaisonsCreneaux: [], parCouverts: true, couvertsDemandes: 4,
  })
  verifier('🔴 un groupe de quatre trouve des horaires sur un service ouvert à toutes les tables',
    slotsTable.some(s => !s.pris), `${slotsTable.filter(s => !s.pris).length} horaires libres`)
  const slotsYoga = genererSlots({
    dateChoisie: mardi, dureeMinutes: 60, creneaux: plageToutes, reservations: [],
    horairesDetail: horairesOuverts, capacite: 12, prestationId: 'y',
    liaisonsCreneaux: [], parCouverts: false,
  })
  verifier('⚠️ et le yoga, lui, reste sans horaire sur une plage qui ne le nomme pas',
    !slotsYoga.some(s => !s.pris), `${slotsYoga.filter(s => !s.pris).length} horaires libres`)

  // 🔴 ET LA RÈGLE ÉTAIT JUSTE, MAIS INOPÉRANTE (Alex, 10/09 : « encore un truc
  // qui bug quand je coche toutes les prestations »).
  //
  // `estCoursCollectif` lit `par_couverts` pour savoir qu'une table n'est pas un
  // cours. L'onglet Services chargeait ses prestations avec
  // `select('id, nom, capacite, duree_minutes')` : sans `par_couverts`. La
  // colonne valait `undefined`, `!== true` était vrai, et chaque table redevenait
  // un cours — les deux bandeaux revenaient, identiques, après le correctif.
  //
  // ⚠️ MON BANC NE POUVAIT PAS LE VOIR : il testait la règle sur un objet que je
  // construisais à la main, qui portait la colonne. Il vérifiait la FONCTION,
  // jamais ce que l'ÉCRAN lui donne. La colonne absente d'un select, neuvième
  // fois — le lendemain du jour où je l'avais notée comme LA leçon.
  //
  // 🔴 LA RÈGLE STRUCTURELLE : `capacite` ET `par_couverts` VOYAGENT ENSEMBLE.
  // Une capacité lue sans son drapeau est exactement l'ambiguïté qui fait passer
  // une table pour un cours. On balaie TOUT le dépôt, pas le fichier touché :
  // chercher les frères, c'est balayer le dépôt.
  {
    const { readdirSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const racine = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
    const fichiers = []
    const parcourir = (d) => {
      for (const e of readdirSync(d)) {
        if (e === 'node_modules' || e === '.next' || e.startsWith('.')) continue
        const p = join(d, e)
        if (statSync(p).isDirectory()) parcourir(p)
        else if (/\.jsx?$/.test(e)) fichiers.push(p)
      }
    }
    parcourir(join(racine, 'app'))
    parcourir(join(racine, 'lib'))
    const fautifs = []
    const vus = []
    for (const f of fichiers) {
      // 🔴 SANS SA PROSE (10/09). Cette garde lisait le fichier brut, et le
      // select du tableau de bord se tenait à dix-sept lignes de commentaire de
      // son `from` : hors de la fenêtre de 160 caractères, donc jamais vu. Il
      // chargeait `capacite` sans `par_couverts`, et la garde restait verte —
      // la saisie au téléphone ne savait pas qu'une table en était une. Une
      // garde peut être verte et complice ; celle-ci l'était par sa fenêtre.
      const src = sansProse(readFileSync(f, 'utf8'))
      for (const m of src.matchAll(/from\(\s*['"]rdv_prestations['"]\s*\)[\s\S]{0,160}?\.select\(\s*(['"`])([^'"`]*)\1/g)) {
        const cols = m[2]
        const nom = f.split(/[\\/]/).slice(-2).join('/')
        vus.push(`${nom} → ${cols}`)
        if (/\bcapacite\b/.test(cols) && !/\bpar_couverts\b/.test(cols)) {
          fautifs.push(`${nom} → ${cols}`)
        }
      }
    }
    verifier('🔴 aucun select ne charge « capacite » sans « par_couverts », dans tout le dépôt',
      fautifs.length === 0, fautifs.join(' | '))
    verifier('⚠️ et la garde a bien parcouru le dépôt',
      fichiers.length > 100, `${fichiers.length} fichiers`)
    // ⚠️ ET ELLE VOIT CELUI QUI LUI AVAIT ÉCHAPPÉ. Compter les fichiers ne prouve
    // pas qu'elle lit les selects : un témoin nommé, si.
    verifier('⚠️ et elle voit le select du tableau de bord, celui qui lui échappait',
      vus.some(v => /^dashboard\/page\.js → .*\bcapacite\b/.test(v)), `${vus.length} selects vus`)
  }

  // ═══════════════════════════════════════════════════════════════════════
  // LOT 2b : LE CLIENT DIT COMBIEN ILS SONT, LE SERVEUR TROUVE LA TABLE
  // ═══════════════════════════════════════════════════════════════════════
  //
  // 🔴 PERSONNE NE RÉSERVE « UNE TABLE DE QUATRE ». On réserve pour quatre, et
  // c'est au restaurant de savoir quelle table sortir. Demander le format au
  // client, c'est lui demander de connaître un inventaire qu'il n'a jamais vu.
  const { formatPourAffichage, plusGrandeTable } = await import('../lib/inventaire-salle.js')
  verifier('🔴 le format montré est le plus petit qui convient',
    formatPourAffichage(SALLE, 2)?.id === 't2' && formatPourAffichage(SALLE, 5)?.id === 't6')
  verifier('⚠️ et rien n’est montré au-delà de la plus grande table',
    formatPourAffichage(SALLE, 12) === null && plusGrandeTable(SALLE) === 6)

  const FICHE2B = sansProse(readFileSync(new URL('../app/commander/rdv/[slug]/page.js', import.meta.url), 'utf8'))
  verifier('🔴 le tunnel demande le nombre de personnes AVANT tout',
    /etape === 1 && salleParInventaire && \(/.test(FICHE2B)
    && /Nous serons/.test(FICHE2B))
  verifier('🔴 et le choix du nombre désigne la table tout seul',
    /setCouverts\(n\); const f = formatPourAffichage\(prestations, n\); if \(f\) choisirPrestation\(f\)/.test(FICHE2B))
  // ⚠️ PRÉCISÉE LE 11/09 (lot 3) : la borne est désormais le plus grand GROUPE,
  // jointures comprises, et une taille qu'aucune table n'accueille se dit
  // aussi. La garde exige les deux phrases et la borne qui les nourrit ; le
  // calcul est EXÉCUTÉ dans `verif-tables-jointes.mjs`.
  verifier('⚠️ au-delà du plus grand groupe, on invite à téléphoner',
    /const max = plusGrandGroupe\(prestations\)/.test(FICHE2B)
    && /`Plus de \$\{max\} personnes \? Appelle`/.test(FICHE2B)
    && /`Pour \$\{listeTrous\} \$\{mot\}, ou plus de \$\{max\}, appelle`/.test(FICHE2B))
  verifier('⚠️ et la question n’est plus reposée à l’étape suivante',
    /estParCouverts\(prestationChoisie\) && !salleParInventaire && \(\(\) => \{/.test(FICHE2B))

  // 🔴 LA MOITIÉ QUI COMPTE : LE PARCOURS D'UNE VITRINE NE BOUGE PAS D'UN ÉCRAN.
  // Un salon vend des prestations distinctes — une coupe n'est pas un balayage —
  // et c'est bien au client de choisir. La bascule tient à l'inventaire de
  // salle, que seul un restaurant remplit, et la liste doit rester la voie par
  // défaut de tout le parc.
  verifier('🔴 la liste des prestations reste le parcours par défaut',
    /etape === 1 && !salleParInventaire && \(/.test(FICHE2B))
  verifier('🔴 et un salon n’est JAMAIS en mode inventaire',
    enModeInventaire([{ par_couverts: false, actif: true, quantite: 4 }]) === false)
  verifier('🔴 ni un restaurant dont l’inventaire est incomplet',
    enModeInventaire([T4, { ...T2, quantite: null }]) === false)

  // Le serveur applique enfin la règle, et distingue les deux refus.
  const SRV = sansProse(readFileSync(new URL('../lib/rdv-creation-server.js', import.meta.url), 'utf8'))
  verifier('🔴 le serveur choisit la table, il ne se contente plus de vérifier',
    /const choix = formatLibrePour\(\{/.test(SRV) && /prestationRetenue = choix\.format/.test(SRV))
  // ⚠️ LA DISTINCTION DOIT ÊTRE FAITE SUR LA RAISON, pas seulement écrite
  // quelque part. Mesuré par mutation : chercher les deux codes dans le fichier
  // laissait passer un ternaire qui rendait toujours le même, l'autre branche
  // restant morte. On vise le test qui choisit.
  verifier('🔴 « trop grand » et « complet » sont deux refus distincts',
    /choix\.raison === 'aucune_table_a_cette_taille'\s*\n?\s*\? \{ ok: false, code: 'groupe_trop_grand'/.test(SRV)
    && /: \{ ok: false, code: 'salle_complete', restants: 0 \}/.test(SRV))
  // ⚠️ LA DURÉE, ELLE, EST CELLE DU GROUPE DEPUIS LE 10/09 (`dureeRetenue`) :
  // la garde qui exigeait celle de la table retenue figeait un défaut, un
  // couple enregistré sur cent vingt minutes après un contrôle sur quatre-vingt-
  // dix. La valeur est désormais mesurée en exécutant le module, plus bas.
  verifier('🔴 et c’est la table RETENUE qui s’écrit, pas celle qu’on a reçue',
    /prestation_id: prestationRetenue\.id,/.test(SRV)
    && /duree_minutes: dureeRetenue,/.test(SRV)
    && /capacite_creneau: capacitePrestation\(prestationRetenue\),/.test(SRV))
  // 🔴 LE RANG D'UNE TABLE N'A PAS DE SENS À L'INTÉRIEUR D'UN FORMAT (10/09).
  // Cette garde exigeait l'inverse, et c'était le défaut qu'Alex a touché :
  // l'index `rdv_no_double_book` ne connaît pas la prestation, et un rang
  // cherché dans le seul format retenu redonnait le 1 de la table voisine. Le
  // rang se cherche parmi TOUTES les réservations de l'heure ; la mesure qui
  // compte est exécutée plus bas, sur une fausse base qui reproduit l'index.
  verifier('🔴 le rang d’une table se cherche parmi toutes les réservations de l’heure',
    /const \{ data: memeHeure \} = await db\s*\.from\('rdv_reservations'\)\s*\.select\('place_no'\)\s*\.eq\('commercant_id', commercantId\)\s*\.eq\('date_rdv', dateRdv\)\s*\.eq\('heure_debut', heure\)\s*\.in\('statut', STATUTS_OCCUPENT\)/.test(SRV)
    && /placeNo = rangLibre\(\(memeHeure \|\| \[\]\)\.map\(r => r\.place_no\)\)/.test(SRV))
  verifier('⚠️ et plus aucun rang ne se cherche dans le seul format retenu',
    !/premierePlaceLibre\(prestationRetenue,/.test(SRV))

  // 🔴 LA CAPACITÉ DE SALLE NE SE DEMANDE PLUS DEUX FOIS (Alex, 09/09 : « à quoi
  // sert ce champ ? »). Elle était la jauge de l'ancien modèle ; elle se déduit
  // désormais de l'inventaire. La laisser à l'écran, c'est poser deux fois la
  // même question et obtenir deux réponses : Alex y a mis sa quantité, et la
  // carte annonçait « Table de 4 · jusqu'à 6 couverts ».
  const CFG = sansProse(readFileSync(new URL('../app/dashboard/ConfigDashboard.js', import.meta.url), 'utf8'))
  verifier('🔴 le champ « personnes par créneau » disparaît sur une table',
    /\{!form\.par_couverts && \([\s\S]{0,200}?Personnes par créneau/.test(CFG))
  verifier('🔴 et la capacité d’une table se DÉDUIT de son inventaire',
    /return Number\.isFinite\(q\) && q >= 1 && Number\.isFinite\(t\) && t >= 1\s*\n?\s*\? q \* t/.test(CFG))
  verifier('⚠️ le cours garde sa question à lui',
    /Cours collectif : \$\{capacitePrestation/.test(CFG))
  // ⚠️ DEPUIS LE 10/09, « jusqu'à » ou « de 3 à » selon le minimum : on exige
  // toujours que le nombre affiché soit la TAILLE de la table, `couverts_max`.
  verifier('🔴 la carte annonce la taille de la table, pas la jauge de salle',
    /<>jusqu&rsquo;à <\/>\}\s*<strong style=\{\{ color: T\.ink \}\}>\{p\.couverts_max \|\| '\?'\}<\/strong> personne/.test(CFG))
  verifier('⚠️ et elle dit combien il y en a',
    /<strong style=\{\{ color: T\.ink \}\}>\{p\.quantite\}<\/strong> table/.test(CFG))
  verifier('⚠️ l’exemple de description parle du métier du commerce',
    MOTS_TABLE_TEST.descriptionExemple === 'Près de la fenêtre, banquette confortable'
    && MOTS_SALON_TEST.descriptionExemple === 'Shampoing, coupe, brushing')

  // Le branchement serveur : le mode se décide sur la SALLE, et le calcul en
  // couverts reste intact tant que l'inventaire n'est pas complet.
  const CREA = sansProse(readFileSync(new URL('../lib/rdv-creation-server.js', import.meta.url), 'utf8'))
  verifier('🔴 le serveur bascule en tables quand l’inventaire est complet',
    /if \(enModeInventaire\(formatsTable\)\) \{/.test(CREA))
  // ⚠️ CES DEUX GARDES VISAIENT LE COMPTAGE DE 2a, où le serveur se contentait
  // de vérifier le format reçu. Depuis 2b il CHOISIT la table, et c'est
  // `formatLibrePour` qui compte les exemplaires : le refus est tenu par les
  // gardes du lot 2b, plus haut. Compter ne suffit pas, il faut refuser — la
  // leçon reste, l'endroit où elle s'applique a bougé.
  verifier('🔴 et le comptage des exemplaires vit dans le module, pas ici',
    /formatLibrePour\(\{/.test(CREA) && !/occupationParFormat\(/.test(CREA))

  // 🔴 LA TABLE RETENUE PORTE TOUT CE QU'ELLE DÉCIDE. C'est le défaut du 09/09
  // au soir : le select des formats ne rapportait ni la durée, ni la TVA, ni la
  // capacité, et le serveur écrivait une réservation de soixante minutes sur une
  // table réglée à quatre-vingt-dix.
  verifier('🔴 les deux requêtes de prestation lisent la MÊME liste de colonnes',
    (CREA.match(/\.select\(COLONNES_PRESTATION_DECIDE\)/g) || []).length === 2
    && !/\.select\('id, nom, actif, par_couverts/.test(CREA))
  // ⚠️ ON LIT LA LISTE RÉSOLUE, pas une fenêtre de 300 caractères après son nom :
  // depuis le 16/09 elle compose sa fin avec `${COLONNES_COUVERTS}`, et
  // `capacite` n'y figure plus en toutes lettres. Résoudre d'abord, mesurer
  // ensuite, comme le ferait un lecteur.
  const listeCrea = resoudreSelect((CREA.match(/COLONNES_PRESTATION_DECIDE\s*=\s*\n?\s*[`']([^`']+)[`']/) || [])[1] || '')
  for (const colonne of ['duree_minutes', 'duree_paliers', 'tva_taux', 'capacite', 'par_couverts', 'quantite']) {
    verifier(`⚠️ la liste porte « ${colonne} », dont dépend la table retenue`,
      new RegExp(`\\b${colonne}\\b`).test(listeCrea), `liste de ${listeCrea.length} caractères`)
  }
  verifier('⚠️ le calcul en couverts survit dans la branche « sinon »',
    /\} else \{[\s\S]{0,400}?occupes \+ couvertsRetenus > capacite/.test(CREA))
  // ⚠️ CETTE GARDE FIGEAIT LE SELECT MINIMAL QUI A CAUSÉ LE DÉFAUT : elle
  // vérifiait qu'il portait bien les colonnes du MODE, sans voir qu'il lui
  // manquait celles de la DÉCISION. Une garde peut être verte et complice.
  verifier('⚠️ et il charge la liste complète, pas un extrait',
    /\.select\(COLONNES_PRESTATION_DECIDE\)[\s\S]{0,200}?\.eq\('par_couverts', true\)/.test(CREA))
  verifier('⚠️ la liste des réservations porte son format, sinon on ne peut rien compter',
    /\.select\('prestation_id, heure_debut, heure_fin, couverts'\)/.test(CREA))

  // ═══════════════════════════════════════════════════════════════════════
  // LOT 1 : LA DURÉE SUIT LA TAILLE DU GROUPE
  // ═══════════════════════════════════════════════════════════════════════
  const { dureeSelonCouverts, palierNettoyes } = await import('../lib/cours-collectifs.js')
  const TABLE = {
    par_couverts: true, duree_minutes: 90, capacite: 40, couverts_min: 1, couverts_max: 8,
    duree_paliers: [{ des: 3, minutes: 120 }, { des: 5, minutes: 150 }],
  }
  verifier('🔴 deux personnes prennent la durée de base', dureeSelonCouverts(TABLE, 2) === 90)
  verifier('🔴 quatre personnes passent au palier de 120', dureeSelonCouverts(TABLE, 4) === 120)
  verifier('🔴 six personnes passent au palier de 150', dureeSelonCouverts(TABLE, 6) === 150)
  verifier('⚠️ le palier s’applique DÈS son seuil, pas après',
    dureeSelonCouverts(TABLE, 3) === 120 && dureeSelonCouverts(TABLE, 5) === 150)
  verifier('⚠️ au-delà du dernier palier, on garde le dernier',
    dureeSelonCouverts(TABLE, 20) === 150)

  // 🔴 LA MOITIÉ QUI COMPTE : LE PARC EXISTANT NE BOUGE PAS. La colonne est
  // nulle sur les neuf prestations en base, donc chaque agenda calcule
  // aujourd'hui exactement ce qu'il calculait hier.
  const SANS = { par_couverts: true, duree_minutes: 90, duree_paliers: null }
  const COURS = { par_couverts: false, duree_minutes: 60, duree_paliers: [{ des: 2, minutes: 999 }] }
  verifier('🔴 sans palier, la durée de base pour tout le monde',
    dureeSelonCouverts(SANS, 1) === 90 && dureeSelonCouverts(SANS, 8) === 90)
  verifier('🔴 un cours ignore les paliers, même s’il en porte',
    dureeSelonCouverts(COURS, 12) === 60)
  verifier('⚠️ une prestation sans durée retombe sur soixante minutes',
    dureeSelonCouverts({ par_couverts: true }, 4) === 60)

  // ⚠️ UN PALIER ILLISIBLE EST IGNORÉ, JAMAIS INTERPRÉTÉ : mieux vaut la durée
  // de base qu'une table bloquée trois heures par un `NaN`.
  verifier('⚠️ un palier abîmé ne bloque pas la table',
    dureeSelonCouverts({ ...TABLE, duree_paliers: [{ des: 'x', minutes: 150 }, { des: 3, minutes: null }] }, 6) === 90)
  // 🔴 LE CAS QUE SEULE `Number.isFinite` ATTRAPE, et que mon premier banc
  // ratait : une DURÉE illisible sur un seuil valable. `Number('bientôt')` vaut
  // NaN, `NaN <= 0` est faux, donc le contrôle des bornes le laisse passer et la
  // durée retenue devient NaN. Une table dont la fin ne se calcule plus n'est
  // pas une table longue, c'est une table qui disparaît de l'agenda.
  // Mesuré par mutation : sans cette ligne, la mutation passait inaperçue.
  verifier('🔴 une durée illisible ne devient jamais la durée retenue',
    dureeSelonCouverts({ ...TABLE, duree_paliers: [{ des: 1, minutes: 'bientôt' }] }, 6) === 90)
  verifier('⚠️ et le nettoyage à l’écriture la refuse aussi',
    palierNettoyes([{ des: 1, minutes: 'bientôt' }]).length === 0)
  verifier('⚠️ un jsonb qui n’est pas un tableau ne fait pas tomber l’écran',
    dureeSelonCouverts({ ...TABLE, duree_paliers: { des: 3, minutes: 120 } }, 6) === 90)

  // La normalisation à l'écriture : trié, dédoublonné, nettoyé.
  const propres = palierNettoyes([{ des: '5', minutes: '150' }, { des: 3, minutes: 120 }, { des: 3, minutes: 130 }, { des: 0, minutes: 90 }, { des: 4, minutes: -1 }])
  verifier('⚠️ les paliers sont triés et dédoublonnés à l’écriture',
    JSON.stringify(propres) === JSON.stringify([{ des: 3, minutes: 130 }, { des: 5, minutes: 150 }]),
    JSON.stringify(propres))

  // 🔴 ET LE SERVEUR RECALCULE, il ne reçoit pas. Une table de huit contrôlée
  // sur 150 minutes puis ENREGISTRÉE sur 90 libérerait une table encore occupée.
  const CREATION = sansProse(readFileSync(new URL('../lib/rdv-creation-server.js', import.meta.url), 'utf8'))
  verifier('🔴 le module écrit LUI-MÊME la durée et la fin',
    // 🔴 `dureeRetenue` DEPUIS LE 10/09, ET PLUS LA TABLE RETENUE. Cette garde
    // exigeait la durée de la table donnée ; or le contrôle de la salle, lui,
    // lisait celle de la table demandée. Dès que le serveur montait d'un
    // format, il écrivait une durée que personne n'avait contrôlée : la garde
    // gravait l'écart qu'elle prétendait interdire.
    /duree_minutes: dureeRetenue,/.test(CREATION)
    && /heure_fin: minutesToTime\(timeToMinutes\(heure\) \+ dureeRetenue\)/.test(CREATION))
  // 🔴 ET SES GARDES MESURENT LA MÊME DURÉE : le créneau, la salle en tables, la
  // salle en couverts. Les trois lisent la variable qui s'écrit.
  verifier('🔴 et ses trois contrôles mesurent la MÊME durée, celle qui s’écrit',
    /finMin: timeToMinutes\(heure\) \+ dureeRetenue,/.test(CREATION)
    && /finMin: debutMin \+ dureeRetenue,/.test(CREATION)
    && /const finMin = debutMin \+ dureeRetenue/.test(CREATION))
  verifier('⚠️ et aucune autre durée ne se calcule après la décision',
    !/dureeSelonCouverts\(prestationRetenue/.test(CREATION)
    && !/dureeSelonCouverts\(prestation, champs/.test(CREATION))

  // 🔴 LE DÉFAUT QUI RENDAIT TOUT LE MODULE MUET (09/09 au soir).
  //
  // Le bloc entier des couverts est gardé par `estParCouverts(prestation)`, et
  // `par_couverts` ne figurait pas dans le select : la garde rendait faux, la
  // jauge de salle ne tournait JAMAIS, et chaque table s'écrivait à un couvert.
  // Une liste de colonnes désarmait une garde de sécurité, sans une erreur.
  for (const [chemin, nom] of [
    ['lib/rdv-creation-server.js', 'le module de création'],
    ['app/api/rdv/reserver/route.js', 'la route de réservation'],
  ]) {
    const src = sansProse(readFileSync(new URL('../' + chemin, import.meta.url), 'utf8'))
    // 🔴 J'AI DÉSARMÉ CETTE GARDE, ET LE DÉFAUT EST PASSÉ PAR LÀ (Alex, 09/09 :
    // « 60 min alors que la table est sur 90 »).
    //
    // Elle exigeait ces colonnes de TOUS les selects de prestations. Un select
    // d'inventaire l'a fait rougir, et plutôt que de compléter le select, j'ai
    // ajouté un filtre pour l'exempter : « il ne sert qu'à compter ». Il servait
    // à DÉCIDER — c'est lui qui alimente la table retenue — et sans
    // `duree_minutes`, la durée retombait sur son défaut de soixante minutes.
    //
    // ⚠️ ON NE DÉSARME PAS UNE GARDE POUR FAIRE PASSER DU CODE. Si elle rougit
    // sur quelque chose de légitime, c'est la garde qu'on précise, jamais son
    // périmètre qu'on rogne — sinon on retire exactement le filet qui tenait.
    // Les deux selects lisent désormais la MÊME constante, et c'est ce que la
    // garde vérifie : une liste, un seul endroit où elle est écrite.
    // ⚠️ ET LA GARDE SUIT LA CONSTANTE, sinon elle ne lit plus qu'un nom de
    // variable et se croit satisfaite. Un select nommé se résout avant d'être
    // mesuré : c'est ce que fait un lecteur humain, la garde doit faire pareil.
    const constante = (src.match(/COLONNES_PRESTATION_DECIDE\s*=\s*\n?\s*[`']([^`']+)[`']/) || [])[1] || ''
    const selects = [
      ...[...src.matchAll(/from\(\s*['"]rdv_prestations['"]\s*\)[\s\S]{0,200}?\.select\(\s*(['"`])([\s\S]*?)\1/g)].map(m => m[2]),
      ...[...src.matchAll(/from\(\s*['"]rdv_prestations['"]\s*\)[\s\S]{0,300}?\.select\(COLONNES_PRESTATION_DECIDE\)/g)].map(() => constante),
    ].map(resoudreSelect)
    verifier(`🔴 ${nom} charge « par_couverts »`,
      selects.length > 0 && selects.every(s => /\bpar_couverts\b/.test(s)), selects.join(' | '))
    verifier(`🔴 et ${nom} charge « duree_paliers »`,
      selects.length > 0 && selects.every(s => /\bduree_paliers\b/.test(s)), selects.join(' | '))
    verifier(`⚠️ et ${nom} charge les bornes de couverts`,
      selects.length > 0 && selects.every(s => /\bcouverts_min\b/.test(s) && /\bcouverts_max\b/.test(s)), selects.join(' | '))
  }

  // 🔴 UNE SALLE EST UNE SALLE, PAS UNE PAR FORMAT DE TABLE. La jauge filtrait
  // sur `prestation_id` : juste pour un cours, faux pour une salle. Deux formats
  // de table se voyaient accorder QUARANTE couverts CHACUN, et la grille du
  // client, elle, comptait déjà toute la salle. L'écran refusait, le serveur
  // acceptait : c'est le sens inverse du défaut habituel, et le pire des deux.
  verifier('🔴 la jauge de salle compte TOUS les formats de table',
    /\.eq\('par_couverts', true\)/.test(CREATION)
    && /\.in\('prestation_id', idsSalle\.length > 0 \? idsSalle : \[prestation\.id\]\)/.test(CREATION))
  verifier('⚠️ et un `in\\(\\)` vide ne vide pas la jauge',
    /idsSalle\.length > 0 \? idsSalle : \[prestation\.id\]/.test(CREATION))
  verifier('⚠️ le cours garde sa capacité à lui : la requête vit sous « estParCouverts »',
    /if \(estParCouverts\(prestation\)\) \{[\s\S]*?from\('rdv_reservations'\)/.test(CREATION))

  // L'écran, lui, lit la durée UNE fois et jamais la colonne en direct.
  const TUNNEL = sansProse(readFileSync(new URL('../app/commander/rdv/[slug]/page.js', import.meta.url), 'utf8'))
  verifier('🔴 le tunnel dérive la durée du nombre de personnes',
    /const dureeRetenue = dureeSelonCouverts\(prestationChoisie, couverts\)/.test(TUNNEL))
  verifier('⚠️ et plus aucun endroit ne lit la durée brute de la prestation choisie',
    !/prestationChoisie\.duree_minutes/.test(TUNNEL),
    (TUNNEL.match(/.{0,40}prestationChoisie\.duree_minutes.{0,20}/) || [''])[0])

  // ⚠️ ET LE COMPTEUR DU BLOC, celui qu'on lit d'un coup d'œil sur la grille
  // sans rien ouvrir : « 1/2 » sur une table de deux personnes déjà pleine.
  // C'est le chiffre le plus regardé de l'agenda, et il n'était gardé par rien.
  const AGENDA = sansProse(readFileSync(new URL('../app/dashboard/AgendaRdv.js', import.meta.url), 'utf8'))
  verifier('🔴 le compteur du bloc compte des couverts',
    /const occupationBloc = resumeSeance\(seance\.inscrits\)\.couverts/.test(AGENDA)
    && /\{occupationBloc\}\/\{seance\.capacite\}/.test(AGENDA))
  verifier('⚠️ et « complet » sur le bloc suit la même occupation',
    /const complet = occupationBloc >= seance\.capacite/.test(AGENDA))
  verifier('⚠️ plus aucun compteur ne lit « inscrits.length » face à une capacité',
    !/inscrits\.length >= seance\w*\.capacite/.test(AGENDA),
    (AGENDA.match(/.{0,50}inscrits\.length >= .{0,30}/) || [''])[0])

  // La réservation prise au téléphone doit demander le nombre de personnes.
  const MODALE = sansProse(readFileSync(new URL('../app/dashboard/ModalNouveauRdv.js', import.meta.url), 'utf8'))
  verifier('🔴 la réservation manuelle demande combien de personnes',
    /Combien de personnes \?/.test(MODALE))
  verifier('🔴 et elle ÉCRIT le nombre en base',
    /couverts: couvertsRetenus,/.test(MODALE))
  verifier('🔴 le nombre est validé avant d’être écrit',
    /couvertsValides\(presta,/.test(MODALE) && /couvertsRetenus === null/.test(MODALE))
  verifier('⚠️ et le champ ne s’affiche que sur une table',
    /presta && estParCouverts\(presta\) && \(/.test(MODALE))

  // ═══════════════════════════════════════════════════════════════════════
  // 🔴 LE PARC EXISTANT NE BOUGE PAS D'UN MOT (demande d'Alex, 09/09)
  // ═══════════════════════════════════════════════════════════════════════
  //
  // « Attention de ne rien casser côté VITRINE ou ailleurs s'il y a des liens. »
  //
  // Trente-deux libellés passent désormais par le module du métier. Chacun a un
  // jumeau côté vitrine, et c'est ce jumeau qui doit rester LETTRE POUR LETTRE
  // ce qu'il était : Centre Respire et Ciseaux et Soins lisent ces phrases tous
  // les jours. Un dictionnaire est exactement le genre d'endroit où une
  // reformulation « au passage » se glisse sans que personne la voie.
  //
  // ⚠️ ON FIGE LES CHAÎNES, PAS LEUR PRÉSENCE. Vérifier qu'une clé existe
  // laisserait passer un texte réécrit.
  const HISTORIQUE_VITRINE = {
    prestations: 'Prestations', praticiens: 'Praticiens', creneaux: 'Créneaux',
    choisir: 'Choisis ta prestation', ajouter: 'Ajouter une prestation',
    prestationAucune: 'Aucune prestation', prestationNouvelle: 'Nouvelle prestation',
    prestationModifier: 'Modifier la prestation', prestationActive: 'Prestation active (visible côté client)',
    praticienAucun: 'Aucun praticien', praticienNouveau: 'Nouveau praticien',
    praticienModifier: 'Modifier le praticien', praticienCreer: 'Créer le praticien',
    praticienActifLabel: 'Praticien actif (visible côté client)',
    praticiensAutorises: 'Praticiens autorisés',
    tousPraticiens: 'Tous les praticiens', creneauCommun: 'Tous les praticiens (créneau commun)',
    creneauxTitre: 'Créneaux RDV', creneauAucun: 'Aucun créneau ce jour',
    creneauNouveau: 'Nouveau créneau', creneauModifier: 'Modifier le créneau',
    reglages: 'Comment régler ta prise de rendez-vous',
    confirmer: 'Confirmer mon RDV', traitement: 'Traitement de mon RDV', avant: 'avant le RDV',
    yoppe: 'Ton RDV est Yoppé ! 🟣',
    emailConfirme: 'Ton RDV est confirmé', emailAnnule: 'Ton RDV a été annulé',
    emailDeplace: 'Ton RDV a été déplacé', emailLieuChange: 'Ton RDV change d’endroit',
    emailNoShow: 'Ton RDV a été marqué non honoré', emailRappelDemain: 'Rappel — RDV demain',
    ctaVoir: 'Voir mon RDV', ctaVoirTout: 'Voir mes RDV', ctaReprendre: 'Reprendre un RDV',
    numeroLabel: 'Rendez-vous', prestationLigne: 'Prestation',
    manuelTitre: 'Nouveau RDV manuel', manuelConfirmer: 'Confirmer le RDV',
    agendaLegende: 'Chaque couleur, une praticienne',
    agendaAjouter: 'Tap sur une case blanche pour ajouter un RDV',
    agendaOccupe: 'inscrit', agendaOccupes: 'inscrits',
    agendaTousLa: 'Tout le monde était là', agendaInscrire: 'Inscrire quelqu’un',
    blocSansNom: 'Cours',
    recapLesTiennes: 'tes RDV', sujetRecapAucun: 'Aucun RDV',
    alerteNouvelle: 'Nouveau rendez-vous 🟣', alerteNouvelleTitre: 'Nouveau RDV reçu',
    avecLaSienne: 'avec ton rendez-vous', prochaineFois: 'ton prochain rendez-vous',
    laSienne: 'ton rendez-vous', laMienne: 'mon rendez-vous', uneSienne: 'un rendez-vous',
    participeConfirme: 'confirmé', participeAnnule: 'annulé', participeHonore: 'honoré',
    descriptionExemple: 'Shampoing, coupe, brushing',
    // L'écran d'annulation et l'espace du client (11/09) : les phrases d'avant,
    // lettre pour lettre, telles que la route et la carte les écrivaient en dur.
    ecranAnnule: 'Ton RDV est annulé.', ecranDejaAnnule: 'Ce RDV est déjà annulé.', ecranAvant: 'avant ton RDV',
    annulerLien: 'Annuler ce RDV', annulerTitre: 'Annuler ce RDV ?', annulerBouton: 'Annuler le RDV',
  }
  let derives = 0
  for (const [cle, attendu] of Object.entries(HISTORIQUE_VITRINE)) {
    if (MOTS_SALON_TEST[cle] !== attendu) {
      derives++
      verifier(`🔴 le salon a DÉRIVÉ sur « ${cle} »`, false,
        `attendu ${JSON.stringify(attendu)}, obtenu ${JSON.stringify(MOTS_SALON_TEST[cle])}`)
    }
  }
  verifier(`🔴 les ${Object.keys(HISTORIQUE_VITRINE).length} libellés de la vitrine sont intacts`, derives === 0)

  // ⚠️ ET AUCUNE CLÉ DE LA TABLE NE DOIT ÊTRE ÉGALE À CELLE DU SALON sur ce qui
  // fait la différence : une clé oubliée dans MOTS_TABLE hériterait en silence
  // du vocabulaire du rendez-vous, et le restaurateur lirait « RDV » sans que
  // rien ne rougisse.
  const DOIVENT_DIFFERER = ['prestations', 'praticiens', 'creneaux', 'choisir', 'yoppe',
    'emailConfirme', 'ctaVoir', 'manuelTitre', 'agendaOccupe', 'agendaLegende', 'blocSansNom',
    'ecranAnnule', 'ecranDejaAnnule', 'ecranAvant', 'ecranDejaEuLieu', 'ecranNonHonore',
    'annulerLien', 'annulerTitre', 'annulerBouton']
  const identiques = DOIVENT_DIFFERER.filter(c => MOTS_TABLE_TEST[c] === MOTS_SALON_TEST[c])
  verifier('🔴 chaque mot du restaurant diffère vraiment de celui du salon',
    identiques.length === 0, identiques.join(', '))

  // ⚠️ ET AUCUN MOT DE LA TABLE NE PARLE DE RENDEZ-VOUS. Une clé recopiée du
  // salon par distraction se lirait ici.
  const fuites = Object.entries(MOTS_TABLE_TEST)
    .filter(([, v]) => typeof v === 'string' && /rendez-vous|\bRDV\b/i.test(v))
  verifier('🔴 aucun libellé du restaurant ne dit « rendez-vous »',
    fuites.length === 0, fuites.map(([k, v]) => `${k}: ${v}`).join(' | '))

  // ─── LE RÉCAPITULATIF DU MATIN, COMBINÉ (arbitrage d'Alex, 09/09) ────────
  //
  // 🔴 UN RESTAURANT A UNE SALLE ET UN COMPTOIR, et le cron n'en voyait qu'un :
  // il aiguillait sur la seule CATÉGORIE. Le Bistrologue aurait lu « Aucune
  // commande aujourd'hui » un matin où trente couverts l'attendaient le soir.
  const { emailRecapCommandesJour } = await import('../lib/resend.js')
  const journee = {
    nom_commercant: 'Le Bistrologue', date_jour: '2026-09-12',
    commandes: [], bons_vendus: [], commercant_categorie: 'alimentaire',
  }
  const tablesDuSoir = [
    { heure_debut: '19:30:00', couverts: 4, yopper_prenom: 'Camille', prestation_nom: 'Table de 4' },
    { heure_debut: '20:00:00', couverts: 2, yopper_prenom: 'Sacha', prestation_nom: 'Table de 2' },
  ]

  // ⚠️ ON COMPTE LES COUVERTS, PAS LES LIGNES. « 2 réservations » ne dit rien à
  // un restaurateur ; « 6 couverts » lui dit s'il sort quelqu'un en cuisine.
  const avecSalle = emailRecapCommandesJour({ ...journee, rdvs: tablesDuSoir })
  verifier('🔴 le récapitulatif du matin annonce les COUVERTS, pas les lignes',
    /6 couverts/.test(texteVu(avecSalle)), (texteVu(avecSalle).match(/.{0,30}couvert.{0,30}/) || [''])[0])
  verifier('⚠️ et il nomme les deux tables du soir',
    /19:30/.test(avecSalle) && /20:00/.test(avecSalle) && /Camille/.test(avecSalle))

  // 🔴 `null` ET `[]` NE DISENT PAS LA MÊME CHOSE. Une boulangerie qui n'a
  // jamais eu de salle ne doit pas lire « Aucune table réservée » : la section
  // n'existe pas chez elle. Un restaurant sans réservation du jour, si.
  const sansSalle = emailRecapCommandesJour({ ...journee, rdvs: null })
  verifier('🔴 une boulangerie ne voit AUCUNE section « tables »',
    !/couvert|table réservée/i.test(texteVu(sansSalle)))
  const salleVide = emailRecapCommandesJour({ ...journee, rdvs: [] })
  verifier('⚠️ mais un restaurant sans réservation le lit noir sur blanc',
    /Aucune table réservée/i.test(texteVu(salleVide)))

  // ⚠️ ET LA JOURNÉE SANS COMMANDE N'EST PLUS UNE JOURNÉE VIDE. C'est le cas du
  // Bistrologue : il ne fait presque que des tables.
  verifier('🔴 zéro commande mais six couverts ne se dit pas « journée vide »',
    /6 couverts/.test(texteVu(avecSalle)) && !/Bonne journée/.test(texteVu(avecSalle)))

  // Le cron doit vraiment charger la salle, et `couverts` avec.
  const CRON = sansProse(readFileSync(new URL('../app/api/cron/recap-jour-8h/route.js', import.meta.url), 'utf8'))
  verifier('🔴 le cron ouvre la salle aux commerces qui en ont une',
    /const aUneSalle = !estVitrine && reservationActive\(c\)/.test(CRON))
  verifier('🔴 et il lit la colonne « couverts »', /numero_prefixe, couverts,/.test(CRON))
  // REPOINTÉE LE 23/10 (C5) : la seconde lecture est celle des ANNULATIONS de
  // la veille (vitrine), pas des tables ; elle est nommée et décomptée.
  verifier('⚠️ une seule lecture des tables, partagée par les deux emails',
    (CRON.match(/from\('rdv_reservations'\)/g) || []).length
      - (CRON.match(/from\('rdv_reservations'\)\s*\.select\('date_rdv, heure_debut, client_prenom, client_nom, abonnement_id, prestation:rdv_prestations\(nom\)'\)\s*\.eq\('commercant_id', c\.id\)\s*\.eq\('statut', 'annule_client'\)/g) || []).length === 1)
  // REPOINTÉE LE 17/10 : `let`, parce que les tables DÉJÀ PRISES chez qui a
  // perdu la formule s'y ajoutent (audit « honorer ») ; et là aussi, `null`
  // quand il n'y en a aucune (`verif:honorer` garde cette seconde moitié).
  verifier('⚠️ et `null` quand il n’y a pas de salle, jamais un tableau vide',
    /let tablesFlat = aUneSalle \? await lireTablesDuJour\(\) : null/.test(CRON))

  // La notification du tableau de bord, celle que le restaurateur entend.
  verifier('🔴 l’alerte du tableau de bord suit le métier',
    texteAlerteRdv({ client_prenom: 'Camille', date_rdv: '2026-09-12', heure_debut: '19:30' },
      { commercant: { categorie: 'alimentaire' } }).titre === 'Nouvelle réservation 🟣')
  verifier('⚠️ et reste « Nouveau rendez-vous » ailleurs',
    texteAlerteRdv({ client_prenom: 'Camille' }, { commercant: { categorie: 'vitrine' } }).titre === 'Nouveau rendez-vous 🟣'
    && texteAlerteRdv({ client_prenom: 'Camille' }).titre === 'Nouveau rendez-vous 🟣')

  // Les produits emportés avec la table, dans le fil du Yopper.
  const cmdResto = { rdv_reservation_id: 'r1', date_commande: '2026-09-12', mode_retrait: 'retrait', commercant: { categorie: 'alimentaire' } }
  verifier('🔴 les produits s’emportent « avec ta réservation »',
    /avec ta réservation/.test(libelleRetrait(cmdResto)))
  verifier('⚠️ et « avec ton rendez-vous » chez une vitrine',
    /avec ton rendez-vous/.test(libelleRetrait({ ...cmdResto, commercant: { categorie: 'vitrine' } })))

  // La fidélité, qui promet la fois d'après.
  verifier('🔴 la récompense suivante se promet pour une réservation',
    /ta prochaine réservation/.test(libelleAutresRecompenses(2, 'rdv', { categorie: 'alimentaire' })))
  verifier('⚠️ et pour un rendez-vous ailleurs',
    /ton prochain rendez-vous/.test(libelleAutresRecompenses(2, 'rdv', { categorie: 'vitrine' }))
    && /ton prochain rendez-vous/.test(libelleAutresRecompenses(2, 'rdv')))
}

// ═══════════════════════════════════════════════════════════════════════════
// 🔴 « POURQUOI ÇA BLOQUE APRÈS DEUX RÉSAS ? » (Alex, 10/09)
// ═══════════════════════════════════════════════════════════════════════════
//
// Deux tables de deux à 19h, une troisième demande pour deux : le serveur
// trouvait bien la table de quatre, et la base refusait l'écriture. L'index
// `rdv_no_double_book` porte sur (commerce, praticien, date, heure, place) —
// sans la prestation — et le rang était cherché dans le seul format retenu.
//
// En cherchant les frères, trois autres portes : la grille de la fiche tenait
// une table d'un autre format pour un conflit, le contrôle d'avant envoi
// oubliait les couverts, et le tableau de bord refusait au téléphone deux
// tables qui se chevauchent. Tout est EXÉCUTÉ ici, sur la salle du test d'Alex.
{
  const { rangLibre } = await import('../lib/cours-collectifs.js')
  const { conflitReservation, genererSlots } = await import('../lib/rdv-slots.js')
  const { conflitSalle, occupationParFormat } = await import('../lib/inventaire-salle.js')
  const { creneauAcceptable } = await import('../lib/deplacement-rdv.js')
  const { creerReservationRdv } = await import('../lib/rdv-creation-server.js')

  // ─── Le rang ─────────────────────────────────────────────────────────────
  egal('🔴 le rang d’une table prend le premier libre parmi TOUS', rangLibre([1, 2]), 3)
  egal('⚠️ et comble le trou laissé par une annulation', rangLibre([1, 3]), 2)
  egal('⚠️ une heure vide commence au rang 1', rangLibre([]), 1)
  // 🔴 SANS PLAFOND : pour une table, ce n'est pas le rang qui dit « complet ».
  egal('🔴 et il n’a pas de plafond', rangLibre(Array.from({ length: 30 }, (_, i) => i + 1)), 31)

  // ─── La salle du test d'Alex, avec ses durées ─────────────────────────────
  const A2 = { id: 'a2', nom: 'Table pour 2 personnes', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 2, quantite: 2, capacite: 4, duree_minutes: 90, tva_taux: 12, commercant_id: 'c1' }
  const A4 = { id: 'a4', nom: 'Table de 4 personnes', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 4, quantite: 6, capacite: 24, duree_minutes: 120, tva_taux: 12, commercant_id: 'c1' }
  const A6 = { id: 'a6', nom: 'Table de 6 personnes', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 6, quantite: 2, capacite: 12, duree_minutes: 150, tva_taux: 12, commercant_id: 'c1' }
  const SALLE_ALEX = [A4, A2, A6]
  const deuxCouples = [
    { id: 'r1', prestation_id: 'a2', heure_debut: '19:00:00', heure_fin: '20:30:00', place_no: 1, praticien_id: null, statut: 'confirme', date_rdv: '2026-09-15' },
    { id: 'r2', prestation_id: 'a2', heure_debut: '19:00:00', heure_fin: '20:30:00', place_no: 2, praticien_id: null, statut: 'confirme', date_rdv: '2026-09-15' },
  ]
  const H19 = 19 * 60

  // ─── La question de la grille, posée comme le serveur ─────────────────────
  const troisieme = conflitSalle({ formats: SALLE_ALEX, couverts: 2, reservations: deuxCouples, debut: H19, fin: H19 + 90 })
  verifier('🔴 la troisième demande pour deux trouve la table de quatre',
    troisieme.conflit === false && troisieme.format?.id === 'a4', JSON.stringify(troisieme))
  const salleAlex = { formats: SALLE_ALEX, reservations: deuxCouples }
  verifier('🔴 et `conflitReservation` rend la même réponse dès qu’on lui donne la salle',
    conflitReservation({ debut: H19, fin: H19 + 90, prestationId: 'a2', capacite: 4, reservations: deuxCouples,
      parCouverts: true, couvertsDemandes: 2, salle: salleAlex }).conflit === false)
  const pourQuatre = conflitReservation({ debut: H19, fin: H19 + 120, prestationId: 'a4', capacite: 24,
    reservations: deuxCouples, parCouverts: true, couvertsDemandes: 4, salle: salleAlex })
  verifier('🔴 deux tables de deux à 19h ne ferment pas 19h au groupe de quatre',
    pourQuatre.conflit === false, JSON.stringify(pourQuatre))
  // ⚠️ LE TÉMOIN DU DÉFAUT : sans la salle, l'ancien calcul tourne toujours, et
  // tient la table voisine pour un rendez-vous qui occupe la maison.
  const sansSalle = conflitReservation({ debut: H19, fin: H19 + 120, prestationId: 'a4', capacite: 24,
    reservations: deuxCouples, parCouverts: true, couvertsDemandes: 4 })
  verifier('⚠️ témoin : sans la salle, la table voisine était un conflit',
    sansSalle.conflit === true && sansSalle.raison === 'occupe', JSON.stringify(sansSalle))

  // ⚠️ LA SALLE PLEINE RESTE PLEINE : la correction n'ouvre rien de plus.
  const petite = [{ ...A2 }, { ...A4, quantite: 1 }]
  const pleine = [...deuxCouples, { prestation_id: 'a4', heure_debut: '19:00:00', heure_fin: '21:00:00' }]
  const refus = conflitSalle({ formats: petite, couverts: 2, reservations: pleine, debut: H19, fin: H19 + 90 })
  verifier('🔴 quand toutes les tables sont prises, c’est complet',
    refus.conflit === true && refus.raison === 'complet', JSON.stringify(refus))
  const huit = conflitSalle({ formats: SALLE_ALEX, couverts: 8, reservations: [], debut: H19, fin: H19 + 150 })
  verifier('⚠️ et un groupe de huit est « trop grand », pas « complet »',
    huit.conflit === true && huit.raison === 'trop_grand', JSON.stringify(huit))

  // 🔴 LE PIÈGE DU ZÉRO : le moteur manipule des minutes, la base rend des
  // heures. Une lecture qui n'attend que des heures voyait la salle VIDE.
  const enMinutes = deuxCouples.map(r => ({ prestation_id: r.prestation_id, start: H19, end: H19 + 90 }))
  verifier('🔴 une réservation en minutes compte autant qu’une réservation en heures',
    occupationParFormat(enMinutes, H19, H19 + 60).get('a2') === 2,
    JSON.stringify([...occupationParFormat(enMinutes, H19, H19 + 60)]))
  // ⚠️ ET ELLE NE DÉBORDE PAS AVANT SON HEURE. Mesuré par mutation : un début
  // lu comme une heure absente vaut 0, et une réservation « de minuit à 20h30 »
  // chevauche encore 19h — le test ci-dessus restait vert. Seule une fenêtre
  // AVANT la réservation voit la différence.
  verifier('⚠️ et une table de 19h n’occupe pas 17h',
    occupationParFormat(enMinutes, 17 * 60, 18 * 60).size === 0,
    JSON.stringify([...occupationParFormat(enMinutes, 17 * 60, 18 * 60)]))

  // ─── La grille elle-même, un mardi soir ───────────────────────────────────
  const mardiSoir = jourFutur('mardi')
  const service = [{ id: 's1', jour_semaine: 'mardi', heure_debut: '18:00', heure_fin: '23:00', pas_minutes: 30, actif: true }]
  const ouvert = { mardi: { ouvert: true, debut: '09:00', fin: '00:00' } }
  const grille = (couverts, format, avecSalle) => genererSlots({
    dateChoisie: mardiSoir, dureeMinutes: format.duree_minutes, creneaux: service,
    reservations: deuxCouples, horairesDetail: ouvert, capacite: format.capacite, prestationId: format.id,
    liaisonsCreneaux: [], parCouverts: true, couvertsDemandes: couverts,
    salle: avecSalle ? salleAlex : null,
  })
  const a19 = (slots) => slots.find(s => s.heure === '19:00')
  verifier('🔴 la grille propose 19:00 à un troisième couple', a19(grille(2, A2, true))?.pris === false,
    JSON.stringify(a19(grille(2, A2, true))))
  verifier('🔴 et au groupe de quatre', a19(grille(4, A4, true))?.pris === false,
    JSON.stringify(a19(grille(4, A4, true))))
  verifier('⚠️ témoin : sans la salle, la grille fermait 19:00 au groupe de quatre',
    a19(grille(4, A4, false))?.pris === true)

  // 🔴 ET LA GRILLE EN COUVERTS REÇOIT LES COUVERTS. Une salle sans inventaire
  // se compte encore en couverts ; la copie des réservations dans le moteur
  // perdait leur nombre, et une table de quatre y pesait UN couvert.
  const tableDeQuatre = [{ prestation_id: 's6', heure_debut: '19:00:00', heure_fin: '21:00:00', couverts: 4 }]
  const enCouverts = (couverts) => genererSlots({
    dateChoisie: mardiSoir, dureeMinutes: 120, creneaux: service, reservations: tableDeQuatre,
    horairesDetail: ouvert, capacite: 6, prestationId: 's6', liaisonsCreneaux: [],
    parCouverts: true, couvertsDemandes: couverts,
  })
  verifier('🔴 dans une salle de six où quatre sont assis, un autre groupe de quatre ne passe pas',
    a19(enCouverts(4))?.pris === true && a19(enCouverts(4))?.motif === 'complet', JSON.stringify(a19(enCouverts(4))))
  verifier('⚠️ mais un couple, si', a19(enCouverts(2))?.pris === false, JSON.stringify(a19(enCouverts(2))))

  // ─── Le serveur, sur une fausse base qui REPRODUIT L'INDEX ────────────────
  //
  // ⚠️ SANS L'INDEX, CE TEST NE PROUVERAIT RIEN : une base qui accepte tout
  // aurait laissé passer le rang 1 comme avant. Elle refuse ici exactement ce
  // que refuse `rdv_no_double_book`, et un témoin le vérifie.
  function salleSimulee({ demandee, formats, existantes }) {
    const vu = { payload: null, lecturesRang: [] }
    const table = (nom) => {
      const filtres = {}
      let colonnes = ''
      const chaine = {
        select: (c) => { colonnes = String(c || ''); return chaine },
        eq: (col, val) => { filtres[col] = val; return chaine },
        in: (col, val) => { filtres[col] = val; return chaine },
        is: () => chaine,
        neq: () => chaine,
        order: () => chaine,
        maybeSingle: async () => ({
          data: nom === 'rdv_prestations' ? demandee
            : nom === 'commercants' ? { id: 'c1', nom: 'La Table d’Essai', adresse: 'Rue du Test 1' }
            : null,
        }),
        insert: (p) => { vu.payload = p; return chaine },
        single: async () => {
          const p = vu.payload
          const doublon = existantes.some(r =>
            String(r.praticien_id ?? '') === String(p?.praticien_id ?? '')
            && r.date_rdv === p?.date_rdv
            && String(r.heure_debut).slice(0, 5) === String(p?.heure_debut).slice(0, 5)
            && Number(r.place_no) === Number(p?.place_no))
          return doublon
            ? { data: null, error: { code: '23505' } }
            : { data: { id: 'rdv-3', numero_rdv: 3, numero_prefixe: 'RE', place_no: p?.place_no }, error: null }
        },
        then: (resoudre) => {
          if (nom === 'rdv_prestations') return resoudre({ data: formats })
          if (nom !== 'rdv_reservations') return resoudre({ data: [] })
          let lignes = existantes.filter(r => !filtres.date_rdv || r.date_rdv === filtres.date_rdv)
          if (filtres.prestation_id !== undefined) {
            const ids = [].concat(filtres.prestation_id).map(String)
            lignes = lignes.filter(r => ids.includes(String(r.prestation_id)))
          }
          if (filtres.heure_debut !== undefined) {
            lignes = lignes.filter(r => String(r.heure_debut).slice(0, 5) === String(filtres.heure_debut).slice(0, 5))
          }
          if (colonnes.trim() === 'place_no') vu.lecturesRang.push({ ...filtres })
          return resoudre({ data: lignes })
        },
      }
      return chaine
    }
    return { from: table, _vu: vu }
  }

  {
    const db = salleSimulee({ demandee: A2, formats: SALLE_ALEX, existantes: deuxCouples })
    const r = await db.from('rdv_reservations').insert({ praticien_id: null, date_rdv: '2026-09-15', heure_debut: '19:00', place_no: 1 }).select('id').single()
    verifier('⚠️ témoin : la fausse base refuse bien le rang 1 déjà pris à 19h', r.error?.code === '23505')
  }
  {
    const db = salleSimulee({ demandee: A2, formats: SALLE_ALEX, existantes: deuxCouples })
    const res = await creerReservationRdv(db, {
      commercantId: 'c1', prestationId: 'a2', dateRdv: '2026-09-15', heureDebut: '19:00',
      champs: { couverts: 2, client_email: 'essai@yoppaa.app' },
    })
    verifier('🔴 la troisième réservation pour deux passe enfin', res.ok === true, JSON.stringify({ ok: res.ok, code: res.code }))
    egal('🔴 sur une table de quatre', db._vu.payload?.prestation_id, 'a4')
    egal('🔴 au premier rang libre de l’HEURE, pas du format', db._vu.payload?.place_no, 3)
    egal('🔴 pour la durée du couple, pas celle d’une tablée de quatre', db._vu.payload?.duree_minutes, 90)
    egal('⚠️ et l’heure de fin le répète', db._vu.payload?.heure_fin, '20:30')
    egal('⚠️ la TVA et la capacité suivent la table retenue', [db._vu.payload?.tva_taux, db._vu.payload?.capacite_creneau], [12, 24])
    const lecture = db._vu.lecturesRang.at(-1) || {}
    verifier('🔴 le rang se lit sur toute l’heure, sans filtre de format',
      lecture.heure_debut === '19:00' && lecture.date_rdv === '2026-09-15' && lecture.prestation_id === undefined,
      JSON.stringify(lecture))
  }
  {
    // ⚠️ UNE REQUÊTE QUI DÉSIGNE LA TABLE DE QUATRE POUR DEUX ne décide pas de
    // la durée : le serveur prend sa référence dans la salle.
    const db = salleSimulee({ demandee: A4, formats: SALLE_ALEX, existantes: [] })
    const res = await creerReservationRdv(db, {
      commercantId: 'c1', prestationId: 'a4', dateRdv: '2026-09-15', heureDebut: '19:00', champs: { couverts: 2 },
    })
    verifier('⚠️ une requête qui désigne une grande table pour deux passe', res.ok === true)
    egal('⚠️ sur la table de deux, la plus petite qui convient', db._vu.payload?.prestation_id, 'a2')
    egal('🔴 et pour la durée du groupe, pas celle de la table désignée', db._vu.payload?.duree_minutes, 90)
  }
  {
    const db = salleSimulee({ demandee: A4, formats: SALLE_ALEX, existantes: deuxCouples })
    const res = await creerReservationRdv(db, {
      commercantId: 'c1', prestationId: 'a4', dateRdv: '2026-09-15', heureDebut: '19:00', champs: { couverts: 4 },
    })
    verifier('🔴 un groupe de quatre à 19h passe à côté des deux couples', res.ok === true, JSON.stringify({ code: res.code }))
    egal('⚠️ sur une table de quatre, au rang 3, pour deux heures',
      [db._vu.payload?.prestation_id, db._vu.payload?.place_no, db._vu.payload?.duree_minutes], ['a4', 3, 120])
  }
  {
    const pleineEnBase = [...deuxCouples, { id: 'r3', prestation_id: 'a4', heure_debut: '19:00:00', heure_fin: '21:00:00', place_no: 3, praticien_id: null, statut: 'confirme', date_rdv: '2026-09-15' }]
    const db = salleSimulee({ demandee: A2, formats: [A2, { ...A4, quantite: 1 }], existantes: pleineEnBase })
    const res = await creerReservationRdv(db, {
      commercantId: 'c1', prestationId: 'a2', dateRdv: '2026-09-15', heureDebut: '19:00', champs: { couverts: 2 },
    })
    verifier('🔴 et une salle vraiment pleine reste refusée, sans rien écrire',
      res.ok === false && res.code === 'salle_complete' && db._vu.payload === null, JSON.stringify({ code: res.code }))
  }

  // ─── Le tableau de bord : la saisie au téléphone et le déplacement ────────
  const soir = { ouvert: true, debut: '09:00', fin: '00:00' }
  const assis = [{ id: 'x1', prestation_id: 'a2', date_rdv: '2026-09-15', heure_debut: '19:00:00', heure_fin: '20:30:00', statut: 'confirme' }]
  const appel = { dateStr: '2026-09-15', heureDebut: '19:30', dureeMinutes: 120, horaireJour: soir,
    creneauxJour: service, rdvsExistants: assis, capacite: 24, prestationId: 'a4' }
  const verdictAppel = creneauAcceptable({ ...appel, prestations: SALLE_ALEX })
  verifier('🔴 au téléphone, une table de quatre à 19h30 passe à côté d’un couple assis à 19h',
    verdictAppel.ok === true, JSON.stringify(verdictAppel))
  verifier('⚠️ témoin : sans le catalogue, c’était « ce créneau chevauche un RDV »',
    creneauAcceptable(appel).raison === 'conflit')
  const COUPE = { id: 'coupe', par_couverts: false, capacite: 1 }
  verifier('⚠️ un rendez-vous qui n’est pas une table reste un conflit',
    creneauAcceptable({ ...appel, prestationId: 'coupe', capacite: 1, dureeMinutes: 45,
      prestations: [...SALLE_ALEX, COUPE] }).raison === 'conflit')
  verifier('⚠️ et une table ne passe pas sur ce qui n’en est pas une',
    creneauAcceptable({ ...appel, rdvsExistants: [{ ...assis[0], prestation_id: 'coupe' }],
      prestations: [...SALLE_ALEX, COUPE] }).raison === 'conflit')

  // Les deux modales : elles ne s'exécutent pas hors navigateur, on vérifie
  // qu'elles donnent à la règle ce dont elle a besoin, et le rang de l'heure.
  const MODALE_N = sansProse(readFileSync(new URL('../app/dashboard/ModalNouveauRdv.js', import.meta.url), 'utf8'))
  const MODALE_D = sansProse(readFileSync(new URL('../app/dashboard/ModalDeplacerRdv.js', import.meta.url), 'utf8'))
  // ⚠️ RÉORIENTÉE LE 04/10 (D1) : suivent la praticienne et ses absences.
  verifier('🔴 la saisie au téléphone donne le catalogue à la règle',
    /const verdict = creneauAcceptable\(\{[\s\S]{0,600}?prestationId: presta\.id,\s*prestations,\s*\.\.\.chezLaPersonne,\s*\}\)/.test(MODALE_N))
  // ⚠️ PRÉCISÉE LE 10/09 TARD : le contexte du déplacement porte aussi l'heure
  // qu'il est, pour refuser le passé. Le catalogue doit toujours y être.
  // ⚠️ RÉORIENTÉE LE 04/10 (Annul-I6) : suivent la praticienne et les fermetures.
  verifier('🔴 et le déplacement aussi',
    /exclureId: rdv\?\.id \?\? null,\s*prestations,\s*maintenant,\s*praticienId: rdv\?\.praticien_id \?\? null,\s*fermetures,\s*\}/.test(MODALE_D))
  // ⚠️ PRÉCISÉE LE 10/09 TARD : l'heure se choisit dans la fenêtre (`heure`) ;
  // la case de départ (`heureInit`) ne doit plus décider du rang.
  verifier('🔴 la saisie cherche le rang d’une table sur toute l’heure',
    /if \(estParCouverts\(presta\)\) \{[\s\S]{0,300}?\.from\('rdv_reservations'\)\s*\.select\('date_rdv, place_no'\)\s*\.eq\('commercant_id', commercant\.id\)\s*\.in\('date_rdv', toutesLesDates\)\s*\.eq\('heure_debut', heure\)[\s\S]{0,700}?rangLibre\(/.test(MODALE_N))
  verifier('🔴 et le déplacement aussi, en s’excluant lui-même',
    /if \(estTable\) \{[\s\S]{0,300}?\.from\('rdv_reservations'\)\s*\.select\('id, place_no'\)\s*\.eq\('commercant_id', commercant\.id\)\s*\.eq\('date_rdv', date\)\s*\.eq\('heure_debut', heure\)[\s\S]{0,500}?rangLibre\(\(memeHeure \|\| \[\]\)\.filter\(r => String\(r\.id\) !== String\(rdv\.id\)\)/.test(MODALE_D))
  verifier('🔴 et une table déplacée n’est plus un « cours de 24 places »',
    /const estTable = presta \? estParCouverts\(presta\) : false/.test(MODALE_D)
    && /const estCours = !estTable && capacite > 1/.test(MODALE_D))

  // 🔴 ET LES COLONNES QUE CES RÈGLES LISENT ARRIVENT JUSQU'AUX MODALES. La
  // dixième colonne absente d'un select était celle-ci.
  const BORD = sansProse(readFileSync(new URL('../app/dashboard/page.js', import.meta.url), 'utf8'))
  const selBord = (BORD.match(/from\('rdv_prestations'\)[\s\S]{0,160}?\.select\('([^']*)'\)/) || [])[1] || ''
  // ⚠️ `quantite` DEPUIS LE 10/09 AU SOIR : sans elle, `enModeInventaire` rend
  // faux, et la saisie au téléphone ne compte jamais la salle, sans un mot.
  const manquantes = ['capacite', 'par_couverts', 'couverts_min', 'couverts_max', 'duree_minutes', 'duree_paliers', 'quantite']
    .filter(c => !new RegExp(`\\b${c}\\b`).test(selBord))
  verifier('🔴 le tableau de bord charge tout ce que lisent les modales d’une table',
    selBord !== '' && manquantes.length === 0, `manque : ${manquantes.join(', ')} · select : ${selBord}`)

  // ⚠️ LES MOTS DU REFUS. Depuis que le rang d'une table se cherche sur toute
  // l'heure, « place prise » ne veut plus dire « complet » mais « une autre
  // réservation est arrivée à la même seconde ». « La dernière place vient
  // d'être prise » serait faux devant une salle qui a encore dix tables.
  const FICHE_T = sansProse(readFileSync(new URL('../app/commander/rdv/[slug]/page.js', import.meta.url), 'utf8'))
  verifier('⚠️ une table « prise » le dit juste, sur les trois chemins d’envoi',
    (FICHE_T.match(/setSubmitError\(estParCouverts\(prestationChoisie\) \? phraseTablePrise : j\.collectif/g) || []).length === 3)
  verifier('⚠️ et le contrôle d’avant envoi parle de table, pas de cours',
    /conflit\.raison === 'complet' \|\| conflit\.raison === 'trop_grand'\s*\?\s*\(estParCouverts\(prestationChoisie\)\s*\?\s*'La dernière table libre/.test(FICHE_T))

  // ─── LE MINIMUM D'UNE TABLE EST UNE RÈGLE (décision d'Alex, 10/09) ────────
  //
  // Son test : table de 4 réglée « à partir de 3 », deux tables de 2 prises à
  // 18h, le troisième couple refusé. Ce n'était pas le moteur : c'était son
  // réglage. Décision : le minimum RESTE STRICT — c'est le levier du
  // restaurateur pour garder ses grandes tables aux groupes — mais l'écran le
  // dit. Ce test fige la décision : quiconque « corrigerait » le moteur en
  // ignorant le minimum le verra rougir.
  const A4min3 = { ...A4, couverts_min: 3 }
  const A6min5 = { ...A6, couverts_min: 5 }
  const strict = conflitSalle({ formats: [A2, A4min3, A6min5], couverts: 2, reservations: deuxCouples, debut: H19, fin: H19 + 90 })
  verifier('🔴 une table de 4 « à partir de 3 » ne se donne jamais à un couple, même salle pleine',
    strict.conflit === true && strict.raison === 'complet', JSON.stringify(strict))
  const souple = conflitSalle({ formats: [A2, { ...A4, couverts_min: 1 }, A6min5], couverts: 2, reservations: deuxCouples, debut: H19, fin: H19 + 90 })
  verifier('⚠️ et « à partir de 1 » la lui ouvre quand les tables de 2 sont prises',
    souple.conflit === false && souple.format?.id === 'a4', JSON.stringify(souple))
  verifier('⚠️ un groupe de 3 reste le bienvenu à cette table de 4',
    conflitSalle({ formats: [A2, A4min3, A6min5], couverts: 3, reservations: deuxCouples, debut: H19, fin: H19 + 120 }).format?.id === 'a4')

  // Et l'écran le dit, à deux endroits : là où on le règle, et sur la carte.
  const CFG_MIN = sansProse(readFileSync(new URL('../app/dashboard/ConfigDashboard.js', import.meta.url), 'utf8'))
  // ⚠️ PRÉCISÉE LE 11/09 (lot 3) : la phrase vaut pour une TABLE SEULE. Une
  // jointure a la sienne (« deux tables jointes ne font pas toujours la
  // somme »), et le conseil « mets 1 » n'y aurait aucun sens. La garde exige
  // toujours la phrase de la table, mot pour mot, sous la condition qui la
  // réserve aux tables seules.
  verifier('🔴 le formulaire dit ce que fait « À partir de », selon la valeur saisie',
    /\{form\.par_couverts && !formEstJointure && \(\s*<p[^>]*>\s*Yoppaa installe toujours un groupe à la plus petite table libre qui lui convient\.\{' '\}\s*\{Number\(form\.couverts_min\) > 1\s*\?\s*`Réglée à partir de \$\{Number\(form\.couverts_min\)\}, cette table ne sera jamais donnée à moins de/.test(CFG_MIN))
  verifier('⚠️ et sans minimum, il dit qu’un couple peut y être installé',
    /: 'Quand les plus petites sont prises, elle peut accueillir un groupe plus petit, un couple par exemple\./.test(CFG_MIN))
  // ═══ L'AGENDA D'UNE SALLE (Alex, 10/09) ═══════════════════════════════════
  //
  // « L'agenda n'est pas correct / complet, et quand je clique il ne me donne
  // pas le résumé complet. » Un bloc par FORMAT et par heure de départ, comme
  // un cours : les blocs de 18h00 et de 18h30 se recouvraient, chacun n'ouvrait
  // que son format. Et un rendez-vous à 18h15 ne se dessinait nulle part.
  const { servicesDeSalle, estReservationDeTable, caseDeDepart } = await import('../lib/cours-collectifs.js')
  const jointT2 = { nom: 'Table pour 2 personnes', par_couverts: true }
  const jointT4 = { nom: 'Table de 4 personnes', par_couverts: true }
  const jointT6 = { nom: 'Table de 6 personnes', par_couverts: true }
  const soiree = [
    { id: 'a', date_rdv: '2026-09-10', heure_debut: '18:00:00', heure_fin: '19:30:00', couverts: 2, place_no: 1, statut: 'confirme', prestation: jointT2 },
    { id: 'b', date_rdv: '2026-09-10', heure_debut: '18:00:00', heure_fin: '19:30:00', couverts: 2, place_no: 2, statut: 'confirme', prestation: jointT2 },
    { id: 'c', date_rdv: '2026-09-10', heure_debut: '18:00:00', heure_fin: '19:30:00', couverts: 2, place_no: 3, statut: 'confirme', prestation: jointT4 },
    { id: 'd', date_rdv: '2026-09-10', heure_debut: '18:30:00', heure_fin: '21:00:00', couverts: 6, place_no: 1, statut: 'confirme', prestation: jointT6 },
    { id: 'e', date_rdv: '2026-09-10', heure_debut: '21:00:00', heure_fin: '22:30:00', couverts: 2, place_no: 1, statut: 'confirme', prestation: jointT2 },
    { id: 'coupe', date_rdv: '2026-09-10', heure_debut: '18:00:00', heure_fin: '18:45:00', statut: 'confirme', prestation: { nom: 'Coupe', par_couverts: false } },
  ]
  const services = servicesDeSalle(soiree)
  verifier('🔴 les tables qui se chevauchent forment UN service, tous formats confondus',
    services.length === 2 && services[0].tables.map(t => t.id).join(',') === 'a,b,c,d',
    JSON.stringify(services.map(s => s.tables.map(t => t.id))))
  egal('⚠️ de la première arrivée au dernier départ', [services[0].heure_debut, services[0].heure_fin], ['18:00', '21:00'])
  egal('🔴 et le bloc dit qui arrive à quelle heure',
    services[0].arrivees, [{ heure: '18:00', tables: 3, couverts: 6 }, { heure: '18:30', tables: 1, couverts: 6 }])
  verifier('⚠️ une table qui arrive quand la dernière part ouvre un autre service',
    services[1].tables.map(t => t.id).join(',') === 'e' && services[1].heure_debut === '21:00')
  verifier('⚠️ ce qui n’est pas une table reste hors des services', !services.some(s => s.tables.some(t => t.id === 'coupe')))
  // 🔴 LE TÉMOIN DE LA JOINTURE : sans `par_couverts` dans la prestation jointe,
  // aucune réservation n'est une table, et l'agenda retombe sur celui d'un cours.
  verifier('🔴 sans `par_couverts` dans la jointure, une table n’est pas reconnue',
    !estReservationDeTable({ prestation: { nom: 'Table de 4 personnes' } }) && estReservationDeTable({ prestation: jointT4 }))
  const minuit = servicesDeSalle([{ id: 'n', date_rdv: '2026-09-12', heure_debut: '23:00', heure_fin: '00:30', couverts: 4, prestation: jointT4 }])
  egal('⚠️ une table qui finit après minuit dure une heure et demie', minuit[0].finMin - minuit[0].debutMin, 90)

  // 🔴 LE RENDEZ-VOUS DE 18h15 SE DESSINE ENFIN, dans la case de 18h00.
  egal('🔴 un rendez-vous à 18h15 se pose dans la case de 18h00, décalé de 15 minutes',
    caseDeDepart(18 * 60 + 15, 12 * 60, 30), { caseMin: 18 * 60, decalage: 15 })
  egal('⚠️ et un rendez-vous pile à 18h00, sans décalage', caseDeDepart(18 * 60, 12 * 60, 30), { caseMin: 18 * 60, decalage: 0 })
  egal('⚠️ 18h45 tombe dans la case de 18h30', caseDeDepart(18 * 60 + 45, 12 * 60, 30).caseMin, 18 * 60 + 30)

  // L'agenda lui-même : il ne s'exécute pas hors navigateur, on vérifie qu'il
  // pose les blocs par la règle et qu'il range les tables dans leur service.
  const AGENDA_S = sansProse(readFileSync(new URL('../app/dashboard/AgendaRdv.js', import.meta.url), 'utf8'))
  verifier('🔴 l’agenda pose chaque bloc dans la case qui CONTIENT son heure',
    /const commenceIci = \(debutMin\) => caseDeDepart\(debutMin, heureMin, PAS_MINUTES\)\.caseMin === slotMin/.test(AGENDA_S)
    && !/timeToMinutes\(r\.heure_debut\) === slotMin/.test(AGENDA_S))
  verifier('🔴 les tables sortent des blocs de cours et entrent dans leur service',
    /const rdvsCommencantIci = debutsIci\.filter\(r => !estReservationDeTable\(r\)\)/.test(AGENDA_S)
    // ⚠️ RÉORIENTÉE LE 04/10 (Audit 1 I7) : l'appel reçoit le catalogue.
    && /const blocsIci = \[\.\.\.servicesIci, \.\.\.blocsAgenda\(rdvsCommencantIci, \{ prestations \}\)\]/.test(AGENDA_S))
  verifier('🔴 le service s’ouvre sur la liste de TOUTES ses tables',
    /setServiceOuvert\(\{ \.\.\.service, jourDate: j\.date \}\)/.test(AGENDA_S)
    && /const tables = serviceOuvert\.tables \|\| \[\]/.test(AGENDA_S) && /\{tables\.map\(i => \{/.test(AGENDA_S))
  // 🔴 CETTE GARDE A FIGÉ UN ÉCRAN BLANC (Alex, 10/09 : « écran blanc quand je
  // clique sur le détail des résas »). Elle exigeait `tables.filter(estAClore)`
  // au caractère près : le tableau passait son INDEX comme « maintenant »,
  // `0.getTime()` levait, et la page tombait. Elle était verte et complice.
  // Elle exige maintenant l'appel fléché, et le banc EXÉCUTE l'appel par `filter`.
  verifier('⚠️ et seules les tables déjà parties se clôturent d’un geste',
    /const aClore = tables\.filter\(r => estAClore\(r\)\)/.test(AGENDA_S) && /onHonorerSeance\(aClore\)/.test(AGENDA_S))
  const { estAClore: estACloreT } = await import('../lib/rdv-statut.js')
  const tablePassee = { statut: 'confirme', date_rdv: '2020-01-01', heure_fin: '19:30' }
  let parFilter = null
  try { parFilter = [tablePassee, { ...tablePassee, statut: 'honore' }].filter(estACloreT).length } catch { parFilter = 'LÈVE' }
  verifier('🔴 `estAClore` appelée par `filter` ne lève plus, et trie juste',
    parFilter === 1, `obtenu ${parFilter}`)
  // 🔴 ET LE PIÈGE EST FERMÉ PARTOUT : aucune fonction de statut à second
  // paramètre ne se passe par référence à une méthode de tableau, dans tout le
  // dépôt. Le durcissement couvre `estAClore` ; cette garde couvre la suivante.
  {
    const { readdirSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const racine = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
    const pieges = []
    const parcourir = (d) => {
      for (const e of readdirSync(d)) {
        if (e === 'node_modules' || e === '.next' || e.startsWith('.')) continue
        const p = join(d, e)
        if (statSync(p).isDirectory()) parcourir(p)
        else if (/\.jsx?$/.test(e)) {
          const src = sansProse(readFileSync(p, 'utf8'))
          for (const m of src.matchAll(/\.(filter|map|some|every|find|findIndex|forEach)\((estAClore|compterAClore|texteResumeSeance|premierePlaceLibre|dureeSelonCouverts|couvertsValides|placesRestantes|estComplet)\)/g)) {
            pieges.push(`${p.split(/[\\/]/).slice(-2).join('/')} → ${m[0]}`)
          }
        }
      }
    }
    parcourir(join(racine, 'app'))
    parcourir(join(racine, 'lib'))
    verifier('🔴 aucune fonction à second paramètre n’est passée par référence à un tableau',
      pieges.length === 0, pieges.join(' | '))
  }
  verifier('⚠️ une table s’ajoute depuis le service, avec l’heure d’arrivée au choix',
    /onNouveauRdv\(jour, h\)/.test(AGENDA_S))

  // Et le tableau de bord donne à l'agenda ce qu'il lui faut.
  const BORD_S = sansProse(readFileSync(new URL('../app/dashboard/page.js', import.meta.url), 'utf8'))
  verifier('🔴 la prestation jointe aux réservations porte `par_couverts`',
    /const SELECT_RDVS = `\*, prestation:rdv_prestations\(nom, duree_minutes, prix, par_couverts\)/.test(BORD_S))
  verifier('🔴 la clôture d’un service parle en tables',
    (BORD_S.match(/table: seanceAHonorer\.length > 0 && seanceAHonorer\.every\(r => estReservationDeTable\(r\)\)/g) || []).length === 2)
  const { questionSeanceHonoree: qCloture } = await import('../lib/confirmation-rdv.js')
  verifier('🔴 et la question dit « ces 4 tables », pas « ces 4 personnes »',
    qCloture(4, { table: true }).titre === 'Marquer ces 4 tables comme venues ?')
  // ⚠️ SUR LES DEUX PHRASES, TABLE ET COURS (10/09 au soir). Depuis qu'une table
  // a sa propre phrase, sans montant, cette garde ne lisait plus que la sienne :
  // la promesse d'email pouvait revenir dans celle des cours sans rien rougir.
  verifier('🔴 sans promettre un email qui ne part plus',
    [qCloture(1, { table: true }), qCloture(4, { table: true }), qCloture(1), qCloture(4)]
      .every(q => q && !/email/i.test(q.message)))

  verifier('🔴 la carte de la table montre le minimum : « de 3 à 4 personnes »',
    /\{Number\(p\.couverts_min\) > 1\s*\?\s*<>de <strong[^>]*>\{p\.couverts_min\}<\/strong> à <\/>\s*:\s*<>jusqu&rsquo;à <\/>\}/.test(CFG_MIN))
}

// ═══════════════════════════════════════════════════════════════════════════
// 🔴 « QUAND ON AJOUTE UNE RÉSA MANUELLEMENT, IL TIENT COMPTE DES DISPOS ? »
//    (Alex, 10/09 au soir)
// ═══════════════════════════════════════════════════════════════════════════
//
// Non : la saisie au téléphone vérifiait les horaires, jamais la salle. Le
// restaurateur choisissait un format à l'aveugle, pouvait poser une troisième
// table de deux là où il n'en a que deux, et la durée était celle de la table,
// pas du groupe. Le déplacement avait le même trou.
//
// ✅ DÉCISION D'ALEX : « prévenir, puis laisser poser ». Tout est EXÉCUTÉ ici
// sur la salle de sa capture du jeudi 10 : deux couples à 18:00, un couple sur
// une table de 4 à 18:15, une table de 6 à 18:30, Valentin à 19:00.
{
  const {
    dureeDuGroupe, etatSalle, tableAPoser, phraseSalle, lireSalleDuJour, STATUTS_QUI_OCCUPENT,
  } = await import('../lib/inventaire-salle.js')
  const { champsDuDeplacement } = await import('../lib/deplacement-rdv.js')

  const T2 = { id: 'a2', nom: 'Table pour 2 personnes', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 2, quantite: 2, capacite: 4, duree_minutes: 90, tva_taux: 12 }
  const T4 = { id: 'a4', nom: 'Table de 4 personnes', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 4, quantite: 6, capacite: 24, duree_minutes: 120, tva_taux: 12 }
  const T6 = { id: 'a6', nom: 'Table de 6 personnes', par_couverts: true, actif: true, couverts_min: 1, couverts_max: 6, quantite: 2, capacite: 12, duree_minutes: 150, tva_taux: 12 }
  const SALLE = [T4, T2, T6]
  const jeudi = [
    { id: 'r1', prestation_id: 'a2', heure_debut: '18:00:00', heure_fin: '19:30:00', statut: 'confirme' },
    { id: 'r2', prestation_id: 'a2', heure_debut: '18:00:00', heure_fin: '19:30:00', statut: 'confirme' },
    { id: 'r3', prestation_id: 'a4', heure_debut: '18:15:00', heure_fin: '19:45:00', statut: 'confirme' },
    { id: 'r4', prestation_id: 'a6', heure_debut: '18:30:00', heure_fin: '21:00:00', statut: 'confirme' },
    { id: 'r5', prestation_id: 'a4', heure_debut: '19:00:00', heure_fin: '21:00:00', statut: 'confirme' },
  ]
  const H19 = 19 * 60
  const choixDe = (c) => [c?.format?.id ?? null, c?.forcer, c?.raison]

  // ─── La durée : celle du groupe, écrite une seule fois ───────────────────
  egal('🔴 au téléphone, un couple sur une table de 4 dure 90 minutes, comme en ligne',
    dureeDuGroupe({ prestation: T4, formats: SALLE, couverts: 2 }), 90)
  egal('⚠️ et un groupe de quatre sur la même table, 120', dureeDuGroupe({ prestation: T4, formats: SALLE, couverts: 4 }), 120)
  egal('⚠️ sans inventaire, la durée reste celle de la table désignée',
    dureeDuGroupe({ prestation: T4, formats: [T4, { ...T2, quantite: null }], couverts: 2 }), 120)
  egal('⚠️ et un rendez-vous qui n’est pas une table garde la sienne',
    dureeDuGroupe({ prestation: { id: 'coupe', duree_minutes: 45 }, formats: SALLE, couverts: 2 }), 45)
  const CREA = sansProse(readFileSync(new URL('../lib/rdv-creation-server.js', import.meta.url), 'utf8'))
  verifier('🔴 le serveur prend sa durée à la même fonction que la saisie',
    /dureeRetenue = dureeDuGroupe\(\{ prestation, formats: formatsTable, couverts: couvertsRetenus \}\)/.test(CREA)
    && !/formatPourAffichage\(formatsTable/.test(CREA))

  // ─── La salle à 19:00, pour un couple ────────────────────────────────────
  const etat = etatSalle({ formats: SALLE, couverts: 2, reservations: jeudi, debutMin: H19, finMin: H19 + 90 })
  egal('🔴 à 19:00, un couple reçoit une table de 4 : les tables de 2 sont prises', etat.proposition?.id, 'a4')
  egal('🔴 et la salle se lit comme sur la capture : 0 sur 2, 4 sur 6, 1 sur 2',
    etat.parFormat.map(l => `${l.format.id}:${l.libres}/${l.total}`), ['a2:0/2', 'a4:4/6', 'a6:1/2'])
  egal('⚠️ la référence reste la table de 2, celle qui donne la durée', etat.reference?.id, 'a2')
  const sansR1 = etatSalle({ formats: SALLE, couverts: 2, reservations: jeudi, debutMin: 18 * 60, finMin: 18 * 60 + 90, exclureId: 'r1' })
  egal('🔴 une réservation qu’on déplace ne se gêne pas elle-même',
    sansR1.parFormat.find(l => l.format.id === 'a2')?.libres, 1)
  const min3 = etatSalle({ formats: [T2, { ...T4, couverts_min: 3 }, T6], couverts: 2, reservations: jeudi, debutMin: H19, finMin: H19 + 90 })
  verifier('⚠️ une table « à partir de 3 » ne convient pas à un couple, au téléphone non plus',
    min3.parFormat.find(l => l.format.id === 'a4')?.convient === false && min3.proposition?.id === 'a6',
    JSON.stringify(min3.parFormat.map(l => [l.format.id, l.convient])))

  // ─── La table à poser, et quand demander son accord ──────────────────────
  egal('🔴 sans choix, la table proposée, sans rien forcer', choixDe(tableAPoser(etat)), ['a4', false, 'ok'])
  egal('⚠️ une table désignée et libre est gardée', choixDe(tableAPoser(etat, { prefere: 'a6' })), ['a6', false, 'ok'])
  egal('🔴 une table désignée mais prise demande son accord, sans le corriger dans son dos',
    choixDe(tableAPoser(etat, { prefere: 'a2' })), ['a2', true, 'complet'])
  egal('🔴 au déplacement, une table prise passe sur la libre',
    choixDe(tableAPoser(etat, { prefere: 'a2', basculer: true })), ['a4', false, 'ok'])
  const pleine = etatSalle({ formats: [T2, { ...T4, quantite: 2 }, { ...T6, quantite: 1 }], couverts: 2, reservations: jeudi, debutMin: H19, finMin: H19 + 90 })
  egal('🔴 salle pleine : la plus petite table, et son accord est demandé (prévenir, puis laisser poser)',
    choixDe(tableAPoser(pleine)), ['a2', true, 'complet'])
  egal('⚠️ un groupe plus grand que toute table ne se force pas',
    choixDe(tableAPoser(etatSalle({ formats: SALLE, couverts: 8, reservations: [], debutMin: H19, finMin: H19 + 150 }))), [null, false, 'trop_grand'])
  egal('⚠️ tant que la salle n’est pas lue, rien n’est décidé', choixDe(tableAPoser(null)), [null, false, 'inconnu'])

  // ─── Ce que l'écran en dit ───────────────────────────────────────────────
  const dit = (choix, e, extra = {}) => phraseSalle({ formats: SALLE, etat: e, choix, couverts: 2, debut: '19:00', fin: '20:30', ...extra })
  const m1 = dit(tableAPoser(etat), etat)
  egal('🔴 l’écran dit la table et le repas', m1?.titre, 'Table de 4 personnes · 19:00 → 20:30')
  egal('🔴 et pourquoi pas la plus petite', m1?.detail, '« Table pour 2 personnes » : aucune n’est libre de 19:00 à 20:30.')
  const m2 = dit(tableAPoser(pleine), pleine)
  verifier('🔴 salle pleine : l’écran prévient et propose de poser quand même',
    m2?.ton === 'alerte' && m2.titre === 'Plus aucune table pour 2 personnes n’est libre de 19:00 à 20:30.'
    && /poser quand même/.test(m2.detail), JSON.stringify(m2))
  const m3 = dit(tableAPoser(etat, { prefere: 'a2' }), etat, { manuel: true })
  verifier('⚠️ une table désignée et prise : il le dit, et nomme celle qui est libre',
    m3?.ton === 'alerte' && /^« Table pour 2 personnes » : aucune n’est libre/.test(m3.titre)
    && /« Table de 4 personnes » l’est\./.test(m3.detail), JSON.stringify(m3))
  const m4 = phraseSalle({ formats: SALLE, etat: null, choix: { format: null, forcer: false, raison: 'trop_grand' }, couverts: 8, debut: '19:00', fin: null })
  verifier('⚠️ un groupe de huit : aucune table, et la plus grande est nommée',
    m4?.ton === 'refus' && m4.titre === 'Aucune de tes tables n’accueille 8 personnes.' && m4.detail === 'La plus grande en accueille 6.',
    JSON.stringify(m4))
  const md = dit(tableAPoser(etat, { prefere: 'a2', basculer: true }), etat, { deplacement: true, actuel: T2 })
  verifier('🔴 au déplacement, la table qui change se dit',
    md?.titre === 'Elle passe sur « Table de 4 personnes ».' && md.detail === 'Aucune « Table pour 2 personnes » n’est libre de 19:00 à 20:30.',
    JSON.stringify(md))
  verifier('⚠️ et une table qui ne change pas n’ajoute rien à « Libre »',
    dit(tableAPoser(etat, { prefere: 'a4', basculer: true }), etat, { deplacement: true, actuel: T4 }) === null)
  const mdTrop = phraseSalle({ formats: SALLE, etat: null, choix: { format: null, forcer: false, raison: 'trop_grand' }, couverts: 8, debut: '19:00', fin: '21:30', deplacement: true, actuel: T6 })
  verifier('⚠️ une réservation devenue trop grande pour les tables se déplace quand même, prévenu',
    mdTrop?.ton === 'alerte' && /déplacer quand même/.test(mdTrop.detail), JSON.stringify(mdTrop))
  verifier('⚠️ aucun tiret cadratin dans ce que dit la salle',
    [m1, m2, m3, m4, md, mdTrop].every(m => !/—/.test(`${m?.titre} ${m?.detail}`)))

  // ─── La lecture de la salle, une seule pour les deux fenêtres ────────────
  // ⚠️ PRÉCISÉE LE 12/09 (lot 5) : la lecture rend aussi la cadence de la
  // cuisine, lue sur la fiche du commerce. La fausse base note donc chaque
  // table à part ; ce qui est vérifié ici des réservations n'a pas bougé.
  {
    const vu = {}
    const faux = {
      from: (t) => {
        const v = vu[t] = { select: null, eq: {}, in: {}, is: {} }
        const c = {
          select: (s) => { v.select = s; return c },
          eq: (k, val) => { v.eq[k] = val; return c },
          in: (k, val) => { v.in[k] = val; return c },
          is: (k, val) => { v.is[k] = val; return c },
          maybeSingle: async () => ({ data: null, error: null }),
          then: (r) => r({ data: [{ id: 'x' }], error: null }),
        }
        return c
      },
    }
    const lu = await lireSalleDuJour(faux, { commercantId: 'c1', dateStr: '2026-09-10' })
    const lr = vu.rdv_reservations || { eq: {}, in: {}, is: {} }
    verifier('🔴 la salle se lit sur les réservations du commerce, ce jour-là',
      !!vu.rdv_reservations && lr.eq.commercant_id === 'c1' && lr.eq.date_rdv === '2026-09-10', JSON.stringify(vu))
    egal('🔴 seulement ce qui occupe une table', lr.in.statut, ['confirme', 'honore'])
    verifier('🔴 et jamais ce qui est supprimé', 'deleted_at' in lr.is && lr.is.deleted_at === null)
    verifier('⚠️ avec les colonnes que compte la salle',
      ['id', 'prestation_id', 'heure_debut', 'heure_fin'].every(c => new RegExp(`\\b${c}\\b`).test(lr.select || '')), lr.select)
    egal('⚠️ et elle rend ce qu’elle a lu', lu.reservations.map(r => r.id), ['x'])
    const enPanne = { from: () => { const c = { select: () => c, eq: () => c, in: () => c, is: () => c, maybeSingle: async () => ({ data: null, error: null }), then: (r) => r({ data: null, error: { message: 'réseau' } }) }; return c } }
    const ko2 = await lireSalleDuJour(enPanne, { commercantId: 'c1', dateStr: '2026-09-10' })
    verifier('⚠️ une lecture en échec le dit, elle ne rend pas une salle vide sans un mot',
      ko2.error?.message === 'réseau' && ko2.reservations.length === 0)
  }
  const statutsServeur = (CREA.match(/const STATUTS_OCCUPENT = (\[[^\]]*\])/) || [])[1]
  egal('🔴 l’écran compte les mêmes statuts que le serveur',
    statutsServeur ? JSON.parse(statutsServeur.replace(/'/g, '"')) : null, STATUTS_QUI_OCCUPENT)

  // ─── Le déplacement écrit la nouvelle table ──────────────────────────────
  egal('🔴 un déplacement qui change de table écrit la nouvelle',
    champsDuDeplacement({ date: '2026-09-10', heure: '20:00', dureeMinutes: 90, placeNo: 2, capacite: 24, prestationId: 'a4' }).prestation_id, 'a4')
  verifier('⚠️ et sans table nouvelle, la prestation n’est pas touchée',
    !('prestation_id' in champsDuDeplacement({ date: '2026-09-10', heure: '20:00', dureeMinutes: 90, placeNo: 2, capacite: 24 })))

  // ─── Les deux fenêtres : elles ne s'exécutent pas hors navigateur ────────
  // On vérifie qu'elles demandent tout à la règle, et qu'elles relisent la
  // salle au moment d'écrire.
  const SAISIE = sansProse(readFileSync(new URL('../app/dashboard/ModalNouveauRdv.js', import.meta.url), 'utf8'))
  verifier('🔴 la saisie compte la salle en tables dès que l’inventaire est là',
    /const salleEnTables = enModeInventaire\(prestations\)/.test(SAISIE))
  verifier('🔴 elle demande la table à la règle, pas au menu',
    /tableAPoser\(etat, \{ prefere: formatManuelId \}\)/.test(SAISIE))
  verifier('🔴 la durée du repas est celle du groupe, par la fonction du serveur',
    /const dureeMin = enTable\s*\?\s*\(dureeGroupe \|\| undefined\)/.test(SAISIE)
    && /dureeDuGroupe\(\{ prestation: presta, formats: prestations,/.test(SAISIE)
    && !/dureeSelonCouverts\(/.test(SAISIE))
  // ⚠️ PRÉCISÉE LE 12/09 (lot 5) : la relecture vaut désormais pour toute table
  // (`lectureSalle` contient `enTable`), et un changement de la cuisine arrête
  // l'écriture comme un changement de table.
  verifier('🔴 elle relit la salle en base au moment d’écrire, et n’écrit rien si la réponse a changé',
    /const lectureSalle = enTable \|\| tableHorsInventaire/.test(SAISIE)
    // ⚠️ 29/09 (Poste équipe) : la relecture passe par `lireLaSalle`.
    && /if \(lectureSalle\) \{\s*const frais = await lireLaSalle\(dateStr\)[\s\S]{0,1400}?choixFrais\.forcer !== choixTable\.forcer\)[\s\S]{0,600}?if \(tableChangee \|\| cadenceChangee\) \{\s*setSalle\(/.test(SAISIE))
  // ⚠️ 29/09 : `lireLaSalle` prend la base du patron, ou le serveur quand la
  // fenêtre est ouverte par l'équipe. Rien d'autre.
  verifier('🔴 la relecture choisit la base du patron ou le serveur de l’équipe',
    /const lireLaSalle = \(d\) => \(serveur \? serveur\.lireSalle\(d\) : lireSalle\(commercant\.id, d\)\)/.test(SAISIE))
  verifier('🔴 sa lecture de la salle est celle du module, pas une copie',
    /const lireSalle = \(commercantId, dateStr\) => lireSalleDuJour\(supabase, \{ commercantId, dateStr \}\)/.test(SAISIE))
  verifier('🔴 le bouton dit « Poser quand même » quand aucune table n’est libre',
    /\(choixTable\?\.forcer \|\| cadenceDepassee\) \? 'Poser quand même ✓'/.test(SAISIE))
  verifier('⚠️ « une table » ne part pas chercher des abonnés en base',
    // ⚠️ 29/09 : la condition commence par « serveur » (le Poste n'a pas d'abonnements).
    /if \(serveur \|\| !prestationId \|\| prestationId === UNE_TABLE\)/.test(SAISIE))
  verifier('⚠️ elle montre ce qui reste libre sur tout le repas',
    /Libres de \{heure\} à \{heureFin\}/.test(SAISIE) && /\{l\.libres\} sur \{l\.total\}/.test(SAISIE))
  // 🔴 LES HEURES LIBRES DE LA SAISIE (Alex, 10/09 tard : « il ne doit pas
  // sortir de la modale pour voir les dispos à un autre créneau »). « Libre »
  // doit être vrai : pour chaque heure, la salle relue en base donne une
  // table à CE groupe sur tout le repas, sans avoir à la forcer.
  verifier('🔴 une heure ne s’y propose que si une table est libre pour ce groupe, sans forcer',
    /if \(!nombreSaisi \|\| !referenceGroupe \|\| !dureeGroupe \|\| !salleConnue\) return \[\]/.test(SAISIE)
    && /const t = tableAPoser\(etatSalle\(\{ formats: prestations, couverts: nCouverts, reservations: salle\.reservations, debutMin: m, finMin: m \+ dureeGroupe \}\)\)\s*return !!t\.format && !t\.forcer/.test(SAISIE))
  verifier('🔴 et sans inventaire, si la salle a encore ces couverts, comptés comme le serveur',
    /const occupes = occupationDe\(presta, \(rdvsExistants \|\| \[\]\)\.filter\(r => r\s*&& idsSalle\.includes\(String\(r\.prestation_id\)\) && r\.date_rdv === date && OCCUPENT\.includes\(r\.statut\)\s*&& m < timeToMinutes\(r\.heure_fin\) && m \+ dureeMin > timeToMinutes\(r\.heure_debut\)\)\)\s*return occupes \+ groupe <= capacitePrestation\(presta\)/.test(SAISIE))
  verifier('⚠️ « aucune heure libre » ne se dit qu’après avoir regardé',
    /const aRegarde = enTable \? \(nombreSaisi && !!referenceGroupe && salleConnue\) : !!\(presta && dureeMin\)/.test(SAISIE)
    && /if \(!aRegarde\) return null/.test(SAISIE))

  const DEPLACE = sansProse(readFileSync(new URL('../app/dashboard/ModalDeplacerRdv.js', import.meta.url), 'utf8'))
  verifier('🔴 le déplacement compte la salle en tables',
    /const salleEnTables = estTable && enModeInventaire\(prestations\)/.test(DEPLACE))
  verifier('🔴 la table suit l’heure : prise, elle passe sur la libre, sans se gêner elle-même',
    /exclureId: rdv\?\.id,\s*\}\)\s*return \{ \.\.\.tableAPoser\(etat, \{ prefere: rdv\?\.prestation_id, basculer: true \}\), etat \}/.test(DEPLACE))
  verifier('🔴 et la nouvelle table s’écrit, avec sa capacité',
    /prestationId: tableChange \? tableFinale\.id : null,/.test(DEPLACE)
    && /capacite: tableChange \? capacitePrestation\(tableFinale\) : capacite,/.test(DEPLACE))
  // ⚠️ PRÉCISÉE LE 12/09 (lot 5) : relue pour toute table, la cuisine en dépend ;
  // la table, elle, ne se redemande qu'en inventaire.
  verifier('🔴 la salle se relit au moment d’écrire',
    /if \(estTable\) \{\s*const frais = await lireSalleDuJour\(supabase, \{ commercantId: commercant\.id, dateStr: date \}\)[\s\S]{0,1400}?const choixFrais = salleEnTables \? tablePour\(heure, frais\.reservations\) : null[\s\S]{0,1200}?if \(!pareil\) \{\s*setSalle\(/.test(DEPLACE))
  // ⚠️ PRÉCISÉE LE 10/09 TARD : la boucle a déménagé dans le module
  // (`heuresLibresDuJour`), partagée avec la saisie ; la question de la salle
  // est devenue un refus de l'`accepte` au lieu d'un `continue`.
  // ⚠️ PRÉCISÉE LE 12/09 (lot 5) : rien ne se propose avant que la salle soit
  // lue, pour toute table ; `salleLue` est la lecture, `salleConnue` sa part en
  // inventaire.
  verifier('🔴 « Créneaux libres » ne propose plus une heure sans table',
    /if \(estTable && !salleLue\) return \[\]/.test(DEPLACE)
    && /const salleLue = estTable && salle\.etat === 'ok' && salle\.date === date/.test(DEPLACE)
    && /return heuresLibresDuJour\(\{[\s\S]{0,700}?if \(salleEnTables\) \{\s*const t = tablePour\(h, salle\.reservations\)\s*if \(!t\?\.format \|\| t\.forcer\) return false/.test(DEPLACE))
  verifier('🔴 le bouton dit « Déplacer quand même » quand la salle n’a plus rien',
    /salleAlerte \? 'Déplacer quand même ✓'/.test(DEPLACE))
  verifier('⚠️ tant que la salle n’est pas lue, ni « Libre » ni bouton',
    /!salleAttend && !salleAlerte && \(/.test(DEPLACE) && /&& !submitting && !salleAttend\)/.test(DEPLACE))
}

// ═══════════════════════════════════════════════════════════════════════════
// ✅ UNE TABLE N'A PAS DE PRIX (décision d'Alex, 10/09 au soir)
// ═══════════════════════════════════════════════════════════════════════════
//
// « Il n'y a pas de prix pour les articles dans les résas de table. La seule
// qu'on va faire payer (acompte ou empreinte), c'est un montant forfaitaire par
// personne à partir d'un certain nombre de personnes. »
//
// Tout est EXÉCUTÉ sur une table qui garde un prix et un acompte d'avant la
// décision : c'est le cas réel de La Table d'Essai, et c'est celui qui piège.
{
  const { sansPrixSiTable } = await import('../lib/cours-collectifs.js')
  const { prixEffectifPrestation, remiseSurPrestation, montantsPrestation } = await import('../lib/deals.js')
  const { prixPrestationServeur } = await import('../lib/prix-prestation-server.js')
  const { ventilerTunnelRdv } = await import('../lib/tunnel-rdv-montants.js')
  const { etatPaiementRdv, resteAEncaisser } = await import('../lib/rdv-paiement.js')
  const { questionSeanceHonoree, confirmationSeanceHonoree } = await import('../lib/confirmation-rdv.js')

  const TABLE_AVEC_PRIX = { id: 't4', commercant_id: 'c1', nom: 'Table de 4 personnes', par_couverts: true, prix: 25, acompte_pourcent: 30, duree_minutes: 120 }
  const SOIN = { id: 's1', commercant_id: 'c1', nom: 'Soin visage', par_couverts: false, prix: 50, acompte_pourcent: 30, duree_minutes: 60 }
  // ⚠️ AVEC SA DATE : une remise sans date n'est active aucun jour, et le témoin
  // du soin remisé ne mesurerait alors rien.
  const TOUT = { id: 'd1', deal_type: 'remise_pct', remise_pct: 20, cible_tout: 'prestations', actif: true, date_deal: '2026-09-15' }

  // ─── La règle, à l'arrivée des données ───────────────────────────────────
  const nettoyee = sansPrixSiTable(TABLE_AVEC_PRIX)
  egal('🔴 une table arrive sans prix ni acompte', [nettoyee.prix, nettoyee.acompte_pourcent], [null, 0])
  egal('⚠️ et garde tout le reste', [nettoyee.nom, nettoyee.duree_minutes, nettoyee.par_couverts], ['Table de 4 personnes', 120, true])
  verifier('⚠️ ce qui n’est pas une table ne bouge pas d’un octet', sansPrixSiTable(SOIN) === SOIN)
  verifier('⚠️ et la table d’origine n’est pas modifiée en place', TABLE_AVEC_PRIX.prix === 25)

  // ─── Le calcul du prix, écran et serveur ─────────────────────────────────
  egal('🔴 le prix effectif d’une table est nul, même avec 25 € en base', prixEffectifPrestation(TABLE_AVEC_PRIX, []), null)
  egal('🔴 et aucune remise ne lui fabrique un tarif barré', remiseSurPrestation(TABLE_AVEC_PRIX, [TOUT], '2026-09-15'), null)
  egal('⚠️ donc ni prix ni acompte au calcul complet', montantsPrestation(TABLE_AVEC_PRIX, [TOUT], '2026-09-15'), { prix: 0, acompte: 0, solde: 0 })
  egal('⚠️ témoin : le soin garde son prix', prixEffectifPrestation(SOIN, []), 50)
  const vent = ventilerTunnelRdv({ prixPrestation: prixEffectifPrestation(TABLE_AVEC_PRIX, []), acomptePourcent: 30, acompteEnLigne: true, remiseRecompense: 10, soldeBon: 50 })
  egal('🔴 ni acompte, ni bon, ni récompense sur une table', [vent.acompte, vent.bonTotal, vent.remiseRecompense, vent.aPayerMaintenant], [0, 0, 0, 0])
  {
    const lectures = []
    const faux = { from: (t) => { lectures.push(t); const c = { select: () => c, or: () => c, eq: () => c, then: (r) => r({ data: [TOUT], error: null }) }; return c } }
    const serveur = await prixPrestationServeur(faux, TABLE_AVEC_PRIX, '2026-09-15')
    egal('🔴 le serveur ne débite rien sur une table', serveur.prix, null)
    egal('⚠️ et ne va même pas lire les remises', lectures, [])
    const temoin = await prixPrestationServeur(faux, SOIN, '2026-09-15')
    egal('⚠️ témoin : le soin, lui, est remisé par le serveur', temoin.prix, 40)
  }

  // 🔴 LA RÈGLE DU SERVEUR NE VOIT UNE TABLE QUE SI LA COLONNE ARRIVE. Deux des
  // trois routes chargeaient la prestation sans `par_couverts` : la règle se
  // serait tue, et le prix resté en base serait parti sur Stripe.
  {
    const { readdirSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const racine = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
    const sansColonne = []
    let routes = 0
    const parcourir = (d) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e)
        if (statSync(p).isDirectory()) { parcourir(p); continue }
        if (!/\.js$/.test(e)) continue
        const src = sansProse(readFileSync(p, 'utf8'))
        if (!/prixPrestationServeur\(/.test(src)) continue
        routes++
        const selects = [...src.matchAll(/from\(\s*['"]rdv_prestations['"]\s*\)[\s\S]{0,300}?\.select\(\s*(['"`])([\s\S]*?)\1/g)].map(m => resoudreSelect(m[2]))
        if (selects.length === 0 || !selects.every(s => /\bpar_couverts\b/.test(s))) {
          sansColonne.push(`${p.split(/[\\/]/).slice(-3).join('/')} → ${selects.join(' | ') || 'aucun select'}`)
        }
      }
    }
    parcourir(join(racine, 'app', 'api'))
    verifier('🔴 toute route qui calcule un prix de prestation charge `par_couverts`',
      routes >= 3 && sansColonne.length === 0, `routes : ${routes} · ${sansColonne.join(' · ')}`)
  }

  // ─── L'agenda et la clôture ──────────────────────────────────────────────
  const demain = new Date(Date.now() + 86400000)
  const jourDemain = `${demain.getFullYear()}-${String(demain.getMonth() + 1).padStart(2, '0')}-${String(demain.getDate()).padStart(2, '0')}`
  const resaTable = { statut: 'confirme', date_rdv: jourDemain, heure_debut: '19:00', heure_fin: '21:00', prix_estime: null, prestation: { nom: 'Table de 4 personnes', par_couverts: true } }
  egal('🔴 une table ne réclame plus « À payer » dans l’agenda', etatPaiementRdv(resaTable), null)
  egal('🔴 même avec un prix resté d’avant la décision', etatPaiementRdv({ ...resaTable, prix_estime: 25 }), null)
  verifier('⚠️ mais un acompte, lui, se suivra (le forfait du lot 4)',
    etatPaiementRdv({ ...resaTable, acompte_montant: 30, acompte_paye: true }) !== null)
  verifier('⚠️ témoin : un rendez-vous sans prix qui n’est pas une table dit toujours « À payer »',
    etatPaiementRdv({ ...resaTable, prestation: { nom: 'Coupe', par_couverts: false } })?.libelle === 'À payer')
  egal('🔴 rien à encaisser sur une table, même avec un vieux prix', resteAEncaisser({ ...resaTable, prix_estime: 25 }), 0)
  egal('⚠️ témoin : le soin, lui, a 50 € à encaisser', resteAEncaisser({ ...resaTable, prix_estime: 50, prestation: { par_couverts: false } }), 50)

  const q1 = questionSeanceHonoree(1, { table: true })
  const q4 = questionSeanceHonoree(4, { table: true })
  verifier('🔴 clore une table ne parle ni de montant ni de chiffre d’affaires',
    [q1, q4].every(q => q && !/montant|chiffre d’affaires/i.test(q.message)), `${q1?.message} | ${q4?.message}`)
  verifier('⚠️ elle parle du passage sur la carte de fidélité', /carte de fidélité/.test(q1?.message || '') && /carte de fidélité/.test(q4?.message || ''))
  verifier('⚠️ témoin : un cours parle toujours de son chiffre d’affaires', /chiffre d’affaires/.test(questionSeanceHonoree(4)?.message || ''))
  egal('🔴 et la confirmation ne promet aucun montant', confirmationSeanceHonoree({ faits: 2, table: true }), '2 tables sont marquées comme venues.')
  verifier('⚠️ témoin : celle d’un cours, si',
    /chiffre d’affaires/.test(confirmationSeanceHonoree({ faits: 2 })))

  // ─── Les écrans, qui ne s'exécutent pas hors navigateur ──────────────────
  const FICHE_P = sansProse(readFileSync(new URL('../app/commander/rdv/[slug]/page.js', import.meta.url), 'utf8'))
  verifier('🔴 la fiche du client reçoit ses tables sans prix, dès le chargement',
    /setPrestations\(\(prest \|\| \[\]\)\.map\(sansPrixSiTable\)\)/.test(FICHE_P))
  const corpsPrix = (() => { const i = FICHE_P.indexOf('function formatPrix('); return i === -1 ? '' : FICHE_P.slice(i, FICHE_P.indexOf('\n}', i)) })()
  verifier('🔴 elle n’affiche ni prix ni « Sur demande » pour une table',
    /if \(estParCouverts\(prestation\)\) return null/.test(corpsPrix))
  // ⚠️ REPOINTÉES LE 28/10 : le prix se juge au jour du rendez-vous
  // (`dealsActifs, jourPrix`), la règle d'affichage ne change pas.
  verifier('⚠️ ni un point de séparation seul après la durée',
    /\{formatPrix\(prestationChoisie, dealsActifs, jourPrix\) && \(/.test(FICHE_P)
    && /\{\(seanceSurAbo \|\| formatPrix\(prestationChoisie, dealsActifs, jourPrix\)\) && \(/.test(FICHE_P))
  verifier('⚠️ ni une ligne « Prix » vide après la réservation',
    /\{\(libellePrixSeance\(rdvCree\) \|\| formatPrix\(prestationChoisie, dealsActifs, jourPrix\)\) && \(/.test(FICHE_P))

  const BORD_P = sansProse(readFileSync(new URL('../app/dashboard/page.js', import.meta.url), 'utf8'))
  verifier('🔴 le tableau de bord reçoit ses tables sans prix (saisie et déplacement)',
    /setPrestationsRdv\(\(pData \|\| \[\]\)\.map\(sansPrixSiTable\)\)/.test(BORD_P))

  const CFG_P = sansProse(readFileSync(new URL('../app/dashboard/ConfigDashboard.js', import.meta.url), 'utf8'))
  verifier('🔴 une table s’enregistre sans prix, sans acompte, sans TVA',
    /prix: formEstTable \? null : form\.prix \? Number\(form\.prix\) : null,/.test(CFG_P)
    && /acompte_pourcent: formEstTable \? 0 :/.test(CFG_P)
    && /tva_taux: formEstTable \|\| form\.tva_taux === ''/.test(CFG_P))
  verifier('🔴 son formulaire n’affiche plus ces trois champs',
    /\{!formEstTable && \(\s*<div>\s*<label[^>]*>Acompte \(%\)<\/label>/.test(CFG_P)
    && /\{formEstTable \? \(\s*<p[^>]*>\s*Une table n&rsquo;a pas de prix/.test(CFG_P))
  verifier('⚠️ et sa carte ne montre ni prix ni acompte',
    /\{p\.par_couverts !== true && <span><strong style=\{\{ color: T\.main \}\}>\{prixLabel\}<\/strong><\/span>\}/.test(CFG_P)
    && /\{p\.par_couverts !== true && p\.acompte_pourcent > 0 &&/.test(CFG_P))
  verifier('⚠️ la règle vaut pour une table, pas pour tout le restaurant',
    /const formEstTable = estTable && form\.par_couverts === true/.test(CFG_P))

  // ─── ✅ PAS DE PRODUITS SUR UNE RÉSERVATION DE TABLE (Alex, 10/09 au soir) ─
  //
  // « Pas de produit affiché pour la résa de table, il les voit quand il est
  // sur la fiche du commerçant ; ils restent si à emporter, ils partent si résa
  // table. »
  verifier('🔴 la page de réservation sait qu’elle réserve une table, une fois le commerce connu',
    /const resaDeTable = !!commercant && fonctionReservation\(commercant\) === 'reservation_table'/.test(FICHE_P))
  verifier('🔴 rien ne s’y achète : ni ajout, ni panier repris, ni paiement groupé',
    /const produitsAchetables = canDo\(planEffectif\(commercant\), 'commande'\)[\s\S]{0,200}?&& !resaDeTable/.test(FICHE_P))
  verifier('🔴 et le bloc des produits ne s’affiche ni au choix ni au récapitulatif',
    /\{etape === 1 && produits\.length > 0 && !resaDeTable && renderProduits\(\)\}/.test(FICHE_P)
    && /\{produits\.length > 0 && !resaDeTable && renderProduits\(\)\}/.test(FICHE_P)
    && (FICHE_P.match(/renderProduits\(\)\}/g) || []).length === 2)
  // ⚠️ LE SERVEUR LE REFUSE AUSSI : un écran ne décide de rien, et cette route
  // encaisse. Le refus vient AVANT la commande, le stock et Stripe.
  const GROUPE = sansProse(readFileSync(new URL('../app/api/stripe/checkout/create-rdv-commande/route.js', import.meta.url), 'utf8'))
  const iRefus = GROUPE.indexOf('if (estParCouverts(prestation)) {')
  const iAvant = [GROUPE.indexOf("from('commandes')"), GROUPE.indexOf('construireLignesCommande('), GROUPE.indexOf('stripe.')]
    .filter(i => i !== -1)
  verifier('🔴 la route du paiement groupé refuse un achat avec une table, avant tout le reste',
    iRefus !== -1 && iAvant.length === 3 && iAvant.every(i => iRefus < i)
    && /if \(estParCouverts\(prestation\)\) \{\s*return NextResponse\.json\(\{ ok: false,[^}]*\}, \{ status: 400 \}\)/.test(GROUPE),
    `refus à ${iRefus}, suivants à ${iAvant.join(', ')}`)
  // 🔴 LE NOMBRE DE PERSONNES DOIT SURVIVRE AU DÉTOUR PAR STRIPE (14/09).
  //
  // Trois maillons, et il en manquait DEUX. L'écran envoyait `couverts` depuis
  // le premier jour ; la route d'acompte ne le lisait pas, il n'entrait donc
  // pas dans les métadonnées, et le webhook n'avait rien à transmettre. Sur une
  // prestation à couverts, `couvertsValides` rend NULL quand la valeur manque :
  // le module refusait la création APRÈS le paiement. Le client payait son
  // acompte, la table n'était jamais réservée, et le `throw` du webhook faisait
  // rejouer Stripe sur un échec qui ne pouvait pas se résoudre.
  //
  // ⚠️ LA CHAÎNE ENTIÈRE EST GARDÉE, PAS UN SEUL MAILLON : un banc qui ne
  // vérifie que la route resterait vert le jour où le webhook oublie de relire
  // la métadonnée, et c'est exactement la forme qu'avait le défaut.
  {
    const ACOMPTE = sansProse(readFileSync(new URL('../app/api/stripe/checkout/create-rdv-acompte/route.js', import.meta.url), 'utf8'))
    const WEBHOOK = sansProse(readFileSync(new URL('../app/api/stripe/webhook/route.js', import.meta.url), 'utf8'))
    const ECRAN = sansProse(readFileSync(new URL('../app/commander/rdv/[slug]/page.js', import.meta.url), 'utf8'))

    verifier('🔴 l’écran envoie le nombre de personnes à la route d’acompte',
      /create-rdv-acompte[\s\S]{0,900}?\n\s*couverts,/.test(ECRAN))
    verifier('🔴 la route d’acompte le LIT',
      /\n\s*couverts,\n/.test(ACOMPTE))
    verifier('🔴 et le met dans les métadonnées Stripe',
      /couverts: String\(/.test(ACOMPTE))
    // ⚠️ DANS LE BLOC `champs`, pas n'importe où : le webhook nomme `couverts`
    // à plusieurs endroits pour ses emails, et c'est la CRÉATION qui en a
    // besoin.
    const iChamps = WEBHOOK.indexOf('const champs = {')
    const iFin = WEBHOOK.indexOf('creerReservationRdv(supabase, {', iChamps)
    const zoneChamps = iChamps === -1 || iFin === -1 ? '' : WEBHOOK.slice(iChamps, iFin)
    verifier('🔴 et le webhook le repasse au module, dans le bloc des champs',
      /couverts: Number\(meta\.couverts\)/.test(zoneChamps),
      `zone de ${zoneChamps.length} caractères`)
    // ⚠️ ET IL RESTE REVÉRIFIÉ : ce qui arrive d'un écran, puis d'une
    // métadonnée, n'autorise rien. Le module borne contre la prestation.
    const MODULE = sansProse(readFileSync(new URL('../lib/rdv-creation-server.js', import.meta.url), 'utf8'))
    verifier('le module revérifie ce nombre plutôt que de le croire',
      /couvertsValides\(prestation, champs\?\.couverts\)/.test(MODULE))
    // 🔴 ET LE MAILLON DU MILIEU, TROUVÉ PAR MUTATION LE 14/09. Remplacer ce
    // `couvertsRetenus` par un 1 ne faisait rougir AUCUN banc : `formatLibrePour`
    // est éprouvé en isolation, mais rien ne vérifiait le nombre qu'on lui
    // PASSE. Un groupe de six se serait vu attribuer une table de deux, et la
    // salle aurait dit oui. C'est exactement la forme du défaut du jour : les
    // deux bouts gardés, le milieu libre.
    // ⏳ Une garde de COMPORTEMENT vaudrait mieux, et elle demande une fausse
    // base qui rende un inventaire de formats. Inscrit au todo, pas oublié.
    verifier('🔴 la table attribuée est choisie sur le nombre RETENU, jamais sur un nombre en dur',
      /formatLibrePour\(\{\s*formats: formatsTable,\s*couverts: couvertsRetenus,/.test(MODULE))
    verifier('et la cadence de la cuisine compte le même nombre',
      /etatCadence\(\{ plafond, couverts: couvertsRetenus,/.test(MODULE))
    verifier('et c’est lui qui est GRAVÉ sur la réservation',
      /^\s{4}couverts: couvertsRetenus,$/m.test(MODULE))
  }

  // ⚠️ LA FICHE DU RESTAURANT NE CHANGE PAS : sa carte reste à emporter, et son
  // lien « Réserver une table » n'emporte pas le panier.
  const FICHE_R = sansProse(readFileSync(new URL('../app/commander/[slug]/page.js', import.meta.url), 'utf8'))
  // ⚠️ ON COMPTE LES DÉPÔTS, ON NE MESURE PAS UNE DISTANCE : un seul endroit
  // dépose le panier pour la réservation, et il vit sous `!choisitSonParcours`,
  // c'est-à-dire jamais chez un restaurant qui fait les deux.
  verifier('⚠️ témoin : chez un restaurant, « Réserver une table » n’emporte pas le panier',
    (FICHE_R.match(/deposerPanierPourRdv\(/g) || []).length === 1
    && /\{peutPrendreRdv && !choisitSonParcours && \(\(\) => \{[\s\S]{0,2000}?deposerPanierPourRdv\(commercant\.slug, panier\)/.test(FICHE_R)
    // ⚠️ REPOINTÉE LE 15/10 : `emporterPossible`. Un restaurant qui ne peut pas
    // faire emporter n'a aucun panier : le lien seul y dépose un panier vide.
    && /const choisitSonParcours = emporterPossible && peutPrendreRdv && isAlimentaire\(commercant\)/.test(FICHE_R),
    `${(FICHE_R.match(/deposerPanierPourRdv\(/g) || []).length} dépôt(s)`)
}

// ═══════════════════════════════════════════════════════════════════════════
// ✅ « LA CARTE » OU « PRODUITS » (décision d'Alex, 10/09 au soir)
// ═══════════════════════════════════════════════════════════════════════════
//
// L'étape de commande s'appelait « Menu » chez tout alimentaire. En Belgique,
// le menu, c'est la formule du jour ; un restaurant a une carte, un boulanger a
// des produits. Exécuté sur des métiers de la liste ET tapés à la main.
{
  const { sertAManger, nomDeLaCarte, TYPES_QUI_SERVENT_A_MANGER, TYPES_ALIMENTAIRE } = await import('../lib/types-commerce.js')
  const horsListe = TYPES_QUI_SERVENT_A_MANGER.filter(t => !TYPES_ALIMENTAIRE.includes(t))
  verifier('🔴 chaque métier qui sert à manger existe tel quel dans la liste des alimentaires',
    horsListe.length === 0, `hors liste : ${horsListe.join(', ')}`)
  const cas = [
    ['Restaurant', true], ['Restaurant & Bar - café', true], ['Snack & Food truck', true],
    ['Boulangerie & Sandwicherie', true], ['Pizzeria', true], ['Traiteur', true], ['Coffee shop', true],
    ['Boulangerie', false], ['Boulangerie & Pâtisserie', false], ['Boucherie', false], ['Fromagerie', false],
    // Tapés à la main, dans « Autre… »
    ['Brasserie', true], ['Taverne', true], ['Foodtruck', true], ['Cafe', true], ['Friture', true],
    // Les pièges
    ['Brasserie artisanale', false], ['Barbier', false], ['Torréfacteur', false], ['', false], [null, false],
  ]
  const faux = cas.filter(([t, attendu]) => sertAManger(t) !== attendu)
  verifier('🔴 un métier qui sert à manger a une carte, les autres ont des produits',
    faux.length === 0, faux.map(([t, a]) => `${t} → ${!a}`).join(' · '))
  egal('🔴 le restaurant lit « La carte »', nomDeLaCarte({ categorie: 'alimentaire', type: 'Restaurant & Bar - café' }), 'La carte')
  egal('🔴 le boulanger lit « Produits »', nomDeLaCarte({ categorie: 'alimentaire', type: 'Boulangerie' }), 'Produits')
  egal('⚠️ et sans type, « Produits », jamais « Menu »', nomDeLaCarte(null), 'Produits')

  const FICHE_C = sansProse(readFileSync(new URL('../app/commander/[slug]/page.js', import.meta.url), 'utf8'))
  const CFG_C = sansProse(readFileSync(new URL('../app/dashboard/ConfigDashboard.js', import.meta.url), 'utf8'))
  verifier('🔴 l’étape de commande de la fiche porte le nom du métier',
    /\{ n: 1, label: estDetail \? 'Catalogue' : nomDeLaCarte\(commercant\) \}/.test(FICHE_C))
  verifier('🔴 l’onglet et l’en-tête des réglages aussi, le même mot',
    (CFG_C.match(/estVitrine \? 'Catalogue' : nomDeLaCarte\(commercant\)/g) || []).length === 2)
  // ⚠️ ET PLUS AUCUN « MENU » POUR DÉSIGNER LA LISTE DES PRODUITS, dans tout
  // `app/` : ni libellé, ni phrase. Un frère oublié dirait « menu » à côté de
  // « la carte » sur le même écran.
  {
    const { readdirSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const racine = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
    const restes = []
    const parcourir = (d) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e)
        if (statSync(p).isDirectory()) { parcourir(p); continue }
        if (!/\.jsx?$/.test(e)) continue
        const src = sansProse(readFileSync(p, 'utf8'))
        for (const m of src.matchAll(/: 'Menu'|'Menu' :|(dans|sur) le menu\b|Aucun article dans le menu/g)) {
          restes.push(`${p.split(/[\\/]/).slice(-2).join('/')} → ${m[0]}`)
        }
      }
    }
    parcourir(join(racine, 'app'))
    verifier('⚠️ plus aucun « Menu » ne désigne la liste des produits', restes.length === 0, restes.join(' | '))
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 🔴 CE QUE L'EMAIL DE DÉPLACEMENT DISAIT D'UNE TABLE (Alex, 10/09 tard)
// ═══════════════════════════════════════════════════════════════════════════
//
// Sa capture : « Table : Table de 6 personnes », « Avec : Salle principale »,
// « même table, même prix », et « Rappel automatique 24h avant » sur une table
// déplacée au jour même. Tout est EXÉCUTÉ sur les gabarits.
{
  const { emailRdvConfirme, emailNouveauRdvCommercant } = await import('../lib/resend.js')
  const { generateRdvIcs } = await import('../lib/ical.js')
  const { objetReservation } = await import('../lib/reservation-metier.js')

  egal('🔴 une table se dit en personnes', objetReservation({ prestation_nom: 'Table de 6 personnes', table: true, couverts: 4 }), '4 personnes')
  egal('⚠️ au singulier pour une seule', objetReservation({ prestation_nom: 'Table de 2', table: true, couverts: 1 }), '1 personne')
  egal('⚠️ sans nombre lisible, elle garde son nom : on n’invente pas', objetReservation({ prestation_nom: 'Table de 6 personnes', table: true, couverts: null }), 'Table de 6 personnes')
  egal('⚠️ une prestation garde le sien', objetReservation({ prestation_nom: 'Coupe femme', table: false, couverts: 4 }), 'Coupe femme')

  const DEPLACE_TABLE = {
    yopper_prenom: 'Alexandre', commercant_nom: 'La Table d’Essai', commercant_adresse: 'Place Joseph Meunier 18, 5640 Mettet',
    commercant_categorie: 'alimentaire',
    prestation_nom: 'Table de 6 personnes', date_rdv: '2026-09-10', heure_debut: '19:30:00', heure_fin: '22:00:00', duree_minutes: 150,
    prix_estime: null, acompte_paye: false, acompte_montant: null,
    numero_rdv: 'RV8', praticien_prenom: 'Salle principale',
    deplace: true, ancienne_date: '2026-09-10', ancienne_heure: '18:30:00',
    table: true, couverts: 6, rappel_24h: false,
  }
  const html = emailRdvConfirme(DEPLACE_TABLE)
  verifier('🔴 la table déplacée dit combien ils sont', />6 personnes</.test(html))
  verifier('🔴 et plus le nom du format', !/Table de 6 personnes/.test(html))
  verifier('🔴 une salle n’est pas quelqu’un « avec » qui l’on vient', />Salle</.test(html) && !/>Avec</.test(html))
  verifier('🔴 ni « même table », ni « même prix » : le nombre de personnes et la référence',
    /Rien d'autre ne change : même nombre de personnes, même référence/.test(html) && !/même prix/.test(html) && !/même table/.test(html))
  verifier('🔴 pas d’alarme promise à moins de 24 heures', !/Rappel automatique 24h avant/.test(html))
  verifier('⚠️ le titre parle de réservation', /Ta réservation a été déplacée/.test(html))

  // Les témoins : un salon ne perd rien de ce qu'il avait.
  const SALON = { ...DEPLACE_TABLE, commercant_categorie: 'vitrine', prestation_nom: 'Coupe femme', praticien_prenom: 'Sophie', prix_estime: 35, table: false, couverts: null, rappel_24h: true }
  const htmlSalon = emailRdvConfirme(SALON)
  verifier('⚠️ témoin : un salon garde sa prestation, « Avec » et son prix',
    />Coupe femme</.test(htmlSalon) && />Avec</.test(htmlSalon) && /même prestation, même prix, même référence/.test(htmlSalon))
  verifier('⚠️ témoin : sans prix, pas de « même prix » non plus',
    /même prestation, même référence/.test(emailRdvConfirme({ ...SALON, prix_estime: null })))
  verifier('⚠️ témoin : l’alarme reste promise quand elle sonnera', /Rappel automatique 24h avant/.test(htmlSalon))
  verifier('⚠️ et sans rien savoir, la phrase d’avant reste', /Rappel automatique 24h avant/.test(emailRdvConfirme({ ...SALON, rappel_24h: undefined })))

  const htmlPro = emailNouveauRdvCommercant({
    nom_commercant: 'La Table d’Essai', commercant_categorie: 'alimentaire',
    yopper_prenom: 'Alexandre', yopper_nom: 'V', yopper_email: 'client@exemple.be', yopper_telephone: '0470 00 00 00',
    prestation_nom: 'Table de 6 personnes', date_rdv: '2026-09-12', heure_debut: '19:30:00', heure_fin: '22:00:00', duree_minutes: 150,
    prix_estime: null, table: true, couverts: 4,
  })
  verifier('🔴 le restaurateur lit le groupe, puis la table où il l’assied', /4 personnes · Table de 6 personnes/.test(htmlPro))
  verifier('⚠️ témoin : un salon lit sa prestation seule',
    />Coupe femme</.test(emailNouveauRdvCommercant({ nom_commercant: 'Ciseaux', prestation_nom: 'Coupe femme', date_rdv: '2026-09-12', heure_debut: '10:00', heure_fin: '10:30', duree_minutes: 30 })))

  // Le fichier calendrier, déplié : une ligne longue y est pliée à 75 octets.
  const ICS_TABLE = { id: 'r1', date_rdv: '2026-09-12', heure_debut: '19:30', heure_fin: '22:00', prestation_nom: 'Table de 6 personnes', praticien_nom: 'Salle principale', commercant_nom: 'La Table d’Essai', commercant_adresse: 'Mettet', table: true, couverts: 4, rappel_24h: true }
  const deplie = (s) => s.replace(/\r\n /g, '')
  const ics = deplie(generateRdvIcs(ICS_TABLE))
  verifier('🔴 le calendrier du client dit « Table pour 4 personnes »', /SUMMARY:Table pour 4 personnes chez La Table d’Essai/.test(ics))
  verifier('🔴 ni « RDV », ni le format', !/SUMMARY:RDV/.test(ics) && !/Table de 6 personnes/.test(ics))
  verifier('🔴 « Salle : », pas « Avec : »', /Salle : Salle principale/.test(ics) && !/Avec :/.test(ics))
  verifier('⚠️ et son alarme parle de la table', /Rappel — ta table demain chez/.test(ics))
  verifier('🔴 sans alarme quand elle ne sonnerait plus', !/BEGIN:VALARM/.test(generateRdvIcs({ ...ICS_TABLE, rappel_24h: false })))
  verifier('⚠️ témoin : un rendez-vous garde son titre et son « Avec »',
    /SUMMARY:RDV Coupe femme chez Ciseaux/.test(deplie(generateRdvIcs({ id: 'r2', date_rdv: '2026-09-12', heure_debut: '10:00', heure_fin: '10:30', prestation_nom: 'Coupe femme', praticien_nom: 'Sophie', commercant_nom: 'Ciseaux', commercant_adresse: 'Mettet' })))
    && /Avec : Sophie/.test(deplie(generateRdvIcs({ id: 'r2', date_rdv: '2026-09-12', heure_debut: '10:00', heure_fin: '10:30', prestation_nom: 'Coupe femme', praticien_nom: 'Sophie', commercant_nom: 'Ciseaux', commercant_adresse: 'Mettet' }))))

  // ─── LES DEUX EXPÉDITEURS DE CET EMAIL LE REMPLISSENT PAREIL ─────────────
  //
  // 🔴 ILS AVAIENT DIVERGÉ DEUX FOIS : le webhook ne chargeait pas la
  // catégorie (emails en « RDV » et « bon cadeau » chez un restaurant), la
  // route ne passait pas les produits au commerçant. Même email, deux
  // contenus selon qu'il y avait un paiement ou non.
  const ROUTE = sansProse(readFileSync(new URL('../app/api/emails/rdv-confirme/route.js', import.meta.url), 'utf8'))
  const WH_TOUT = sansProse(readFileSync(new URL('../app/api/stripe/webhook/route.js', import.meta.url), 'utf8'))
  const iWh = WH_TOUT.indexOf('async function envoyerEmailsRdvConfirme(')
  const WH = iWh === -1 ? '' : WH_TOUT.slice(iWh, WH_TOUT.indexOf('\n}\n', iWh))
  const argument = (src, nom) => {
    const i = src.indexOf(`${nom}({`)
    if (i === -1) return ''
    let p = 0
    for (let j = i + nom.length; j < src.length; j++) {
      if (src[j] === '(') p++
      else if (src[j] === ')') { p--; if (p === 0) return src.slice(i, j) }
    }
    return ''
  }
  const cles = (src, nom) => [...argument(src, nom).matchAll(/^\s*([a-z_0-9]+)\s*[:,]/gim)].map(m => m[1]).sort()
  const PROPRES_AU_DEPLACEMENT = ['deplace', 'ancienne_date', 'ancienne_heure']
  const clientRoute = cles(ROUTE, 'emailRdvConfirme').filter(k => !PROPRES_AU_DEPLACEMENT.includes(k))
  const clientWh = cles(WH, 'emailRdvConfirme')
  verifier('le webhook se découpe', WH.length > 1000 && clientWh.length > 15, String(WH.length))
  egal('🔴 les deux chemins passent les mêmes champs à l’email du client', clientWh, clientRoute)
  egal('🔴 et à l’email du commerçant', cles(WH, 'emailNouveauRdvCommercant'), cles(ROUTE, 'emailNouveauRdvCommercant'))
  for (const [nom, src] of [['la route de confirmation', ROUTE], ['le webhook Stripe', WH]]) {
    verifier(`🔴 ${nom} charge le nombre de personnes et sait ce qu’est une table`,
      /^\s*couverts,\s*$/m.test(src) && /prestation:rdv_prestations\([^)]*\bpar_couverts\b[^)]*\)/.test(src))
    verifier(`🔴 ${nom} charge la catégorie du commerce`, /commercant:commercants\([^)]*\bcategorie\b[^)]*\)/.test(src))
    verifier(`🔴 ${nom} ne promet l’alarme que si elle sonnera`,
      /rappel_24h: (rappel24h|rappelVeillePossible\(rdv\.date_rdv, rdv\.heure_debut\)),/.test(src) && !/rappel_24h: true/.test(src))
    verifier(`⚠️ ${nom} parle la langue du métier dans l’objet`, /\$\{mots\.sujetChez\}/.test(src) && !/Ton RDV chez/.test(src))
    verifier(`⚠️ ${nom} met le groupe dans l’objet du restaurateur`, /subject: `\$\{mots\.sujetNouveau\} — /.test(src))
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 🔴 L'ANNULATION, L'ABSENCE ET LE RAPPEL D'UNE TABLE DISENT LE GROUPE (11/09)
// ═══════════════════════════════════════════════════════════════════════════
//
// La confirmation disait « 4 personnes » depuis le 10/09. L'annulation de la
// même table redisait « Table de 6 personnes », comme le non-honoré, le rappel
// de la veille, le rappel push d'une heure avant et le fichier calendrier
// d'annulation : même client, même table, deux vérités selon le message.
// Et deux objets disaient encore « Ton RDV » à un restaurant.
//
// ⚠️ LES GABARITS ET LE RAPPEL PUSH SONT EXÉCUTÉS. Le rappel l'est sur une base
// qui ne rend QUE les colonnes demandées, comme PostgREST : un select auquel
// manque `couverts` ou `par_couverts` y rougit, là où un objet fait main
// aurait tout fourni. Les routes, qu'aucun banc n'exécute, se lisent ensuite.
{
  const { emailRdvAnnule, emailRdvNoShow, emailRdvReminder } = await import('../lib/resend.js')
  const { generateRdvIcs } = await import('../lib/ical.js')
  const { groupeReservation, intituleReservation, objetReservation } = await import('../lib/reservation-metier.js')
  const texte = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')

  // ─── La règle, lue à un seul endroit ─────────────────────────────────────
  egal('⚠️ le groupe se dit en personnes', groupeReservation({ table: true, couverts: 4 }), '4 personnes')
  egal('⚠️ au singulier pour une seule', groupeReservation({ table: true, couverts: 1 }), '1 personne')
  egal('🔴 rien quand ce n’est pas une table', groupeReservation({ table: false, couverts: 4 }), null)
  egal('🔴 rien quand le nombre ne se lit pas : on n’invente pas « 1 personne »',
    [null, undefined, '', 0, 'abc', -2].map(c => groupeReservation({ table: true, couverts: c })),
    [null, null, null, null, null, null])
  egal('⚠️ l’objet reste celui de la veille', objetReservation({ prestation_nom: 'Table de 6 personnes', table: true, couverts: 4 }), '4 personnes')
  egal('⚠️ l’intitulé d’une table, quand rien ne l’annonce', intituleReservation({ prestation_nom: 'Table de 6 personnes', table: true, couverts: 4 }), 'Table pour 4 personnes')
  egal('⚠️ sans nombre, la table garde son nom', intituleReservation({ prestation_nom: 'Table de 6 personnes', table: true, couverts: null }), 'Table de 6 personnes')
  egal('⚠️ une prestation garde le sien', intituleReservation({ prestation_nom: 'Coupe femme', table: false, couverts: 4 }), 'Coupe femme')
  // 🔴 LE CALENDRIER N'A PLUS SA COPIE : deux copies d'une règle finissent par
  // dire deux choses. On le mesure sur la sortie ET sur le fichier.
  const ICAL = sansProse(readFileSync(new URL('../lib/ical.js', import.meta.url), 'utf8'))
  verifier('🔴 le calendrier lit la règle des emails, sans copie à lui',
    /groupeReservation\(\{[^}]*\}\)/.test(ICAL) && !/personne\$\{/.test(ICAL))

  // ─── Les trois gabarits, exécutés ────────────────────────────────────────
  const TABLE_4 = {
    yopper_prenom: 'Camille', commercant_nom: 'Le Bistrologue', commercant_slug: 'bistrologue',
    commercant_adresse: 'Place Joseph Meunier 18, 5640 Mettet', commercant_categorie: 'alimentaire',
    prestation_nom: 'Table de 6 personnes', date_rdv: '2026-09-12', heure_debut: '19:30:00',
    heure_fin: '21:30:00', duree_minutes: 120, raison_annulation: 'commercant',
    table: true, couverts: 4,
  }
  const annul = texte(emailRdvAnnule(TABLE_4))
  verifier('🔴 l’annulation d’une table dit combien ils étaient', /Table : 4 personnes/.test(annul), annul.slice(0, 240))
  verifier('🔴 et plus le format où la salle les avait assis', !/Table de 6 personnes/.test(annul))
  const absent = texte(emailRdvNoShow(TABLE_4))
  verifier('🔴 le non-honoré d’une table dit combien ils étaient', /Table 4 personnes/.test(absent), absent.slice(0, 240))
  verifier('🔴 et plus le format', !/Table de 6 personnes/.test(absent))
  const veille = texte(emailRdvReminder(TABLE_4))
  verifier('🔴 le rappel de la veille dit « Table pour 4 personnes »', /Table pour 4 personnes/.test(veille), veille.slice(0, 240))
  verifier('🔴 et plus le format', !/Table de 6 personnes/.test(veille))

  // Les témoins : un salon ne bouge pas d'un caractère, et une table dont le
  // nombre ne se lit pas garde son nom plutôt que d'en inventer un.
  const SALON_R = { ...TABLE_4, commercant_nom: 'Ciseaux et Soins', commercant_categorie: 'vitrine', prestation_nom: 'Coupe femme', table: false, couverts: null }
  for (const [nom, gabarit] of [['l’annulation', emailRdvAnnule], ['le non-honoré', emailRdvNoShow], ['le rappel de la veille', emailRdvReminder]]) {
    const avant = String(gabarit({ ...SALON_R, table: undefined, couverts: undefined }))
    verifier(`⚠️ témoin : ${nom} d’un salon garde sa prestation`, /Coupe femme/.test(texte(avant)))
    verifier(`🔴 ${nom} d’un salon ne bouge pas d’un caractère, même si on lui passe un nombre`,
      String(gabarit({ ...SALON_R, couverts: 3 })) === avant)
    verifier(`⚠️ ${nom} d’une table sans nombre lisible garde son nom`,
      /Table de 6 personnes/.test(texte(gabarit({ ...TABLE_4, couverts: null }))))
  }

  // Le fichier calendrier de l'annulation : le même titre qu'à la création.
  const deplie = (s) => s.replace(/\r\n /g, '')
  const icsAnnul = deplie(generateRdvIcs({
    id: 'r9', date_rdv: '2026-09-12', heure_debut: '19:30', heure_fin: '21:30',
    prestation_nom: 'Table de 6 personnes', commercant_nom: 'Le Bistrologue', commercant_adresse: 'Mettet',
    table: true, couverts: 4, rappel_24h: false, status: 'CANCELLED', method: 'CANCEL', sequence: 1,
  }))
  verifier('🔴 le calendrier retire « Table pour 4 personnes », le titre de la création',
    /SUMMARY:\[ANNULÉ\] Table pour 4 personnes chez Le Bistrologue/.test(icsAnnul))

  // ─── Le rappel push d'une heure avant, EXÉCUTÉ ───────────────────────────
  // Une base qui ne rend que ce qu'on lui demande, champ par champ, jointures
  // comprises : c'est elle qui fait la preuve que le select est complet.
  const projeter = (ligne, select) => {
    const parties = []
    let prof = 0, cour = ''
    for (const ch of String(select)) {
      if (ch === '(') prof++
      if (ch === ')') prof--
      if (ch === ',' && prof === 0) { parties.push(cour); cour = ''; continue }
      cour += ch
    }
    parties.push(cour)
    const sortie = {}
    for (const brut of parties) {
      const p = brut.trim()
      if (!p) continue
      const j = /^([a-z_0-9]+)\s*:\s*[a-z_0-9]+\s*\(([\s\S]*)\)$/i.exec(p)
      if (j) { sortie[j[1]] = ligne[j[1]] == null ? null : projeter(ligne[j[1]], j[2]); continue }
      if (Object.prototype.hasOwnProperty.call(ligne, p)) sortie[p] = ligne[p]
    }
    return sortie
  }
  egal('⚠️ la base simulée ne rend que les colonnes demandées',
    projeter({ a: 1, b: 2, p: { nom: 'x', par_couverts: true } }, 'a, p:rdv_prestations(nom)'), { a: 1, p: { nom: 'x' } })
  const baseDuRappel = (ligne) => ({
    from(table) {
      let colonnes = ''
      const chaine = {
        select(c) { colonnes = c; return chaine },
        eq() { return chaine },
        single: async () => table === 'rdv_reservations'
          ? { data: projeter(ligne, colonnes), error: null }
          : table === 'clients' ? { data: { id: 'client-1' }, error: null } : { data: null, error: { message: table } },
        update() { return { eq: async () => ({ error: null }) } },
      }
      return chaine
    },
  })
  const dansTroisJours = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  const RESA_PUSH = {
    id: 'r-push', statut: 'confirme', date_rdv: dansTroisJours, heure_debut: '19:30:00',
    client_email: 'camille@exemple.be', rappel_push_id: null, couverts: 4,
    commercant: { nom: 'Le Bistrologue', slug: 'bistrologue', categorie: 'alimentaire' },
    prestation: { nom: 'Table de 6 personnes', par_couverts: true },
  }
  const envAvant = { app: process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID, cle: process.env.ONESIGNAL_REST_API_KEY }
  const fetchAvant = globalThis.fetch
  const pushs = []
  process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID = 'app-du-banc'
  process.env.ONESIGNAL_REST_API_KEY = 'cle-du-banc'
  globalThis.fetch = async (_url, init) => {
    pushs.push(JSON.parse(init?.body || '{}'))
    return new Response(JSON.stringify({ id: 'push-1', recipients: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const { programmerRappelRdv } = await import('../lib/rappels.js')
    await programmerRappelRdv('r-push', baseDuRappel(RESA_PUSH))
    await programmerRappelRdv('r-salon', baseDuRappel({ ...RESA_PUSH, id: 'r-salon', couverts: null,
      commercant: { nom: 'Ciseaux et Soins', slug: 'ciseaux', categorie: 'vitrine' },
      prestation: { nom: 'Coupe femme', par_couverts: false } }))
  } finally {
    globalThis.fetch = fetchAvant
    if (envAvant.app === undefined) delete process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID; else process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID = envAvant.app
    if (envAvant.cle === undefined) delete process.env.ONESIGNAL_REST_API_KEY; else process.env.ONESIGNAL_REST_API_KEY = envAvant.cle
  }
  const pushTable = pushs[0]?.contents?.fr || ''
  const pushSalon = pushs[1]?.contents?.fr || ''
  verifier('le rappel push est parti deux fois (banc)', pushs.length === 2, String(pushs.length))
  verifier('🔴 le rappel push d’une table dit « (4 personnes) »', /\(4 personnes\)/.test(pushTable), pushTable)
  verifier('🔴 et plus le format', !/Table de 6 personnes/.test(pushTable), pushTable)
  verifier('⚠️ témoin : le rappel d’un salon garde sa prestation', /\(Coupe femme\)/.test(pushSalon), pushSalon)

  // ─── Les routes : charger ET passer, les deux bouts ──────────────────────
  const lire = (chemin) => sansProse(readFileSync(new URL('../' + chemin, import.meta.url), 'utf8'))
  // La liste de colonnes de LA lecture de la réservation, et elle seule : un
  // `couverts` ailleurs dans le fichier rendrait la garde verte par un jumeau.
  const colonnesRdv = (src) => {
    const directe = /\.from\('rdv_reservations'\)\s*\.select\(`([\s\S]*?)`/.exec(src)
    if (directe) return directe[1]
    const nommee = /\.from\('rdv_reservations'\)\s*\.select\(([A-Za-z_]+)\)/.exec(src)
    return nommee ? (new RegExp(`const ${nommee[1]} = \`([\\s\\S]*?)\``).exec(src)?.[1] || '') : ''
  }
  const argumentDe = (src, nom) => {
    const i = src.indexOf(`${nom}({`)
    if (i === -1) return ''
    let p = 0
    for (let k = i + nom.length; k < src.length; k++) {
      if (src[k] === '(') p++
      else if (src[k] === ')') { p--; if (p === 0) return src.slice(i, k) }
    }
    return ''
  }
  const EXPEDITEURS = [
    ['app/api/emails/rdv-annule/route.js', ['emailRdvAnnule', 'generateRdvIcs'], 'l’annulation par le commerçant'],
    ['app/api/rdv/cancel/route.js', ['emailRdvAnnule', 'generateRdvIcs'], 'l’annulation par le client'],
    ['app/api/emails/rdv-no-show/route.js', ['emailRdvNoShow'], 'le non-honoré'],
    ['app/api/cron/rdv-reminder-9h/route.js', ['emailRdvReminder'], 'le rappel de la veille'],
  ]
  for (const [chemin, appels, quoi] of EXPEDITEURS) {
    const src = lire(chemin)
    const cols = colonnesRdv(src)
    verifier(`${quoi} : la lecture de la réservation a été trouvée`, cols.length > 40, chemin)
    verifier(`🔴 ${quoi} CHARGE le nombre de personnes`, /(^|,)\s*couverts\s*(,|$)/m.test(cols), chemin)
    verifier(`🔴 ${quoi} sait ce qu’est une table`, /prestation:rdv_prestations\([^)]*\bpar_couverts\b[^)]*\)/.test(cols), chemin)
    for (const appel of appels) {
      const lignes = argumentDe(src, appel).split('\n')
      const ligneTable = lignes.find(l => /^\s*table\s*[:,]/.test(l)) || ''
      const ligneCouverts = lignes.find(l => /^\s*couverts\s*:/.test(l)) || ''
      // ⚠️ LA VALEUR, PAS LA CLÉ : `table: false` ou `couverts: null` porteraient
      // la clé et rendraient exactement le texte d'avant.
      const tableLue = /^\s*table\s*,\s*$/.test(ligneTable)
        ? /const table = [^\n]*\.par_couverts === true/.test(src)
        : /\.par_couverts === true/.test(ligneTable)
      verifier(`🔴 ${quoi} dit à ${appel} si c’est une table`, tableLue, `${chemin} → ${ligneTable.trim() || 'absent'}`)
      verifier(`🔴 ${quoi} passe à ${appel} le nombre de personnes`,
        /:\s*[a-z]+\??\.couverts\s*,?\s*$/.test(ligneCouverts), `${chemin} → ${ligneCouverts.trim() || 'absent'}`)
    }
  }

  // ─── Les deux expéditeurs de l'annulation remplissent l'email pareil ─────
  const ANNULE = lire('app/api/emails/rdv-annule/route.js')
  const CANCEL = lire('app/api/rdv/cancel/route.js')
  const NOSHOW = lire('app/api/emails/rdv-no-show/route.js')
  const clesDe = (src, nom) => [...argumentDe(src, nom).matchAll(/^\s*([a-z_0-9]+)\s*[:,]/gim)].map(m => m[1]).sort()
  // ⚠️ SEUL LE CLIENT PEUT GARDER SES PRODUITS : c'est lui qui choisit, à
  // l'écran d'annulation. Tout le reste doit être passé des deux côtés.
  const PROPRES_AU_CLIENT = ['produits_gardes']
  verifier('les deux annulations se découpent', clesDe(ANNULE, 'emailRdvAnnule').length > 15, String(clesDe(ANNULE, 'emailRdvAnnule').length))
  egal('🔴 les deux annulations passent les mêmes champs à l’email',
    clesDe(CANCEL, 'emailRdvAnnule').filter(k => !PROPRES_AU_CLIENT.includes(k)), clesDe(ANNULE, 'emailRdvAnnule'))

  // ─── L'objet de l'email, dans les mots du métier ─────────────────────────
  const objetsDe = (src) => [...src.matchAll(/subject:[^\n]*/g)].map(m => m[0])
  verifier('🔴 l’annulation par le client ne dit plus « Ton RDV » dans son objet',
    /subject: `\$\{mots\.sujetAnnule\} [^`]*a été \$\{mots\.participeAnnule\}`/.test(CANCEL)
    && objetsDe(CANCEL).length > 0 && objetsDe(CANCEL).every(s => !/RDV/.test(s)), objetsDe(CANCEL).join(' | '))
  verifier('🔴 le non-honoré non plus',
    /subject: `\$\{mots\.sujetChez\} [^`]*a été \$\{mots\.participeMarque\} non \$\{mots\.participeHonore\}`/.test(NOSHOW)
    && objetsDe(NOSHOW).length > 0 && objetsDe(NOSHOW).every(s => !/RDV/.test(s)), objetsDe(NOSHOW).join(' | '))
  // ⚠️ ET LES MOTS RENDENT, POUR UN SALON, EXACTEMENT L'OBJET D'AVANT.
  const MS = motsReservation({ categorie: 'vitrine' })
  const MT = motsReservation({ categorie: 'alimentaire' })
  egal('⚠️ témoin : un salon garde son objet d’annulation',
    `${MS.sujetAnnule} Ciseaux a été ${MS.participeAnnule}`, 'Ton RDV chez Ciseaux a été annulé')
  egal('🔴 un restaurant lit « Ta réservation … a été annulée »',
    `${MT.sujetAnnule} Le Bistrologue a été ${MT.participeAnnule}`, 'Ta réservation chez Le Bistrologue a été annulée')
  egal('⚠️ témoin : un salon garde son objet de non-honoré',
    `${MS.sujetChez} Ciseaux a été ${MS.participeMarque} non ${MS.participeHonore}`, 'Ton RDV chez Ciseaux a été marqué non honoré')
  egal('🔴 un restaurant lit « Ta réservation … a été marquée non honorée »',
    `${MT.sujetChez} Le Bistrologue a été ${MT.participeMarque} non ${MT.participeHonore}`, 'Ta réservation chez Le Bistrologue a été marquée non honorée')

  // 🔴 ET PLUS AUCUN OBJET N'ÉCRIT « RDV » EN DUR, dans tout le dépôt : le
  // prochain expéditeur qui recopierait l'ancienne ligne serait vu ici.
  {
    const { readdirSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const racine = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
    const enDur = []
    const parcourir = (d) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e)
        if (statSync(p).isDirectory()) { parcourir(p); continue }
        if (!/\.jsx?$/.test(e)) continue
        const src = sansProse(readFileSync(p, 'utf8'))
        for (const m of src.matchAll(/subject:[^\n]*(\bRDV\b|rendez-vous)[^\n]*/g)) enDur.push(`${p.split(/[\\/]/).slice(-3).join('/')} → ${m[0].trim().slice(0, 90)}`)
      }
    }
    parcourir(join(racine, 'app'))
    parcourir(join(racine, 'lib'))
    verifier('🔴 aucun objet d’email n’écrit « RDV » en dur', enDur.length === 0, enDur.join(' | '))
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 🔴 LE FICHIER D'ANNULATION RETIRE VRAIMENT L'ÉVÉNEMENT (11/09)
  // ═════════════════════════════════════════════════════════════════════════
  //
  // Trouvé en vérifiant l'annulation d'une table. Les deux annulations
  // partaient en SEQUENCE:1, alors qu'un déplacement numérote avec les minutes
  // écoulées depuis 1970 (trente millions) : sur un rendez-vous déplacé puis
  // annulé, le calendrier tenait l'annulation pour PÉRIMÉE et gardait
  // l'événement. Et l'annulation par le client partait sans l'adresse du
  // commerce : son ORGANIZER n'était plus celui de la création.
  const { sequenceIcs, sequenceAnnulation } = await import('../lib/ical.js')
  const T0 = Date.UTC(2026, 8, 12, 17, 0, 30)
  egal('⚠️ un déplacement numérote avec les minutes depuis 1970', sequenceIcs(T0), Math.floor(T0 / 60000))
  verifier('🔴 une annulation passe après un déplacement envoyé la même minute',
    sequenceAnnulation(T0 + 20000) > sequenceIcs(T0))
  verifier('🔴 et après un déplacement de la veille', sequenceAnnulation(T0) > sequenceIcs(T0 - 86400000))
  verifier('⚠️ un instant illisible vaut maintenant, jamais NaN',
    [undefined, null, 'abc', NaN].every(x => Number.isFinite(sequenceIcs(x)) && sequenceIcs(x) >= sequenceIcs(Date.UTC(2026, 0, 1))))
  verifier('⚠️ loin sous le plafond de la norme, même en l’an 3000', sequenceAnnulation(Date.UTC(3000, 0, 1)) < 2147483647)
  const icsCancel = generateRdvIcs({
    id: 'r10', date_rdv: '2026-09-12', heure_debut: '19:30', heure_fin: '21:30',
    prestation_nom: 'Table de 4', commercant_nom: 'Le Bistrologue', commercant_adresse: 'Mettet',
    commercant_email: 'resto@exemple.be', client_email: 'camille@exemple.be',
    rappel_24h: false, status: 'CANCELLED', method: 'CANCEL', sequence: sequenceAnnulation(T0),
  })
  verifier('🔴 le fichier d’annulation porte la séquence d’après', icsCancel.includes(`SEQUENCE:${Math.floor(T0 / 60000) + 1}`))
  verifier('⚠️ et l’organisateur de la création', /ORGANIZER;CN=Le Bistrologue:mailto:resto@exemple\.be/.test(icsCancel))

  const CONFIRME = lire('app/api/emails/rdv-confirme/route.js')
  verifier('🔴 le déplacement numérote avec la même horloge que l’annulation',
    /sequence: deplace \? sequenceIcs\(\) : 0,/.test(CONFIRME))
  for (const [src, quoi] of [[ANNULE, 'l’annulation par le commerçant'], [CANCEL, 'l’annulation par le client']]) {
    const arg = argumentDe(src, 'generateRdvIcs')
    verifier(`🔴 ${quoi} numérote son fichier après le dernier déplacement`,
      /\n\s*sequence: sequenceAnnulation\(\),/.test(arg) && !/sequence:\s*\d/.test(arg), (arg.match(/sequence:[^\n]*/) || ['absent'])[0])
  }
  egal('🔴 les deux annulations remplissent le fichier calendrier pareil',
    clesDe(CANCEL, 'generateRdvIcs'), clesDe(ANNULE, 'generateRdvIcs'))
  verifier('🔴 l’annulation par le client charge l’adresse du commerce, son ORGANIZER',
    /commercant:commercants\([^)]*\bemail\b[^)]*\)/.test(colonnesRdv(CANCEL)))
  // ⚠️ ET PERSONNE NE RECALCULE L'HORLOGE À LA MAIN : une seconde formule
  // finirait par ne plus compter comme la première.
  {
    const { readdirSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const racine = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
    const aLaMain = []
    const parcourir = (d) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e)
        if (statSync(p).isDirectory()) { parcourir(p); continue }
        if (!/\.jsx?$/.test(e) || /[\\/]lib[\\/]ical\.js$/.test(p)) continue
        const src = sansProse(readFileSync(p, 'utf8'))
        if (/sequence:[^\n]*Date\.now\(\)/.test(src)) aLaMain.push(p.split(/[\\/]/).slice(-3).join('/'))
      }
    }
    parcourir(join(racine, 'app'))
    parcourir(join(racine, 'lib'))
    verifier('⚠️ aucune séquence de calendrier calculée à la main hors de lib/ical.js', aLaMain.length === 0, aLaMain.join(' | '))
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 🔴 LE RAPPEL PUSH SUIT LE RENDEZ-VOUS QU'ON DÉPLACE (11/09)
  // ═════════════════════════════════════════════════════════════════════════
  //
  // Programmé à la réservation avec l'heure dans son texte, le rappel d'une
  // heure avant ne bougeait pas avec le rendez-vous : « dans 1h, à 19:00 » à
  // 18:00, pour une table passée à 20:30. EXÉCUTÉ sur une base à ÉTAT (une
  // écriture filtrée ne s'applique que si ses filtres correspondent, comme en
  // base) et un OneSignal simulé qui note chaque appel.
  const baseAEtat = (ligne) => {
    const etat = { ligne: { ...ligne } }
    return {
      etat,
      from(table) {
        let colonnes = ''
        const chaine = {
          select(c) { colonnes = c; return chaine },
          eq() { return chaine },
          single: async () => table === 'rdv_reservations'
            ? { data: projeter(etat.ligne, colonnes), error: null }
            : table === 'clients' ? { data: { id: 'client-1' }, error: null } : { data: null, error: { message: table } },
          update(valeurs) {
            const filtres = []
            const suite = {
              eq(col, val) { filtres.push([col, val]); return suite },
              then(ok, ko) {
                if (filtres.every(([c, x]) => etat.ligne[c] === x)) Object.assign(etat.ligne, valeurs)
                return Promise.resolve({ error: null }).then(ok, ko)
              },
            }
            return suite
          },
        }
        return chaine
      },
    }
  }
  const appelsOneSignal = []
  const envAvantR = { app: process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID, cle: process.env.ONESIGNAL_REST_API_KEY }
  const fetchAvantR = globalThis.fetch
  let dejaParti = false
  let remplacePendant = null
  process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID = 'app-du-banc'
  process.env.ONESIGNAL_REST_API_KEY = 'cle-du-banc'
  globalThis.fetch = async (url, init) => {
    const methode = init?.method || 'GET'
    appelsOneSignal.push({ methode, url: String(url), corps: init?.body ? JSON.parse(init.body) : null })
    // Un autre geste pose son propre rappel pendant qu'on annule l'ancien.
    if (methode === 'DELETE' && remplacePendant) remplacePendant.etat.ligne.rappel_push_id = 'rappel-d-un-autre-geste'
    if (methode === 'DELETE' && dejaParti) return new Response(JSON.stringify({ errors: ['Notification has already been sent'] }), { status: 400 })
    return new Response(JSON.stringify(methode === 'DELETE' ? { success: true } : { id: `push-${appelsOneSignal.length}`, recipients: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  const resultats = {}
  const DEPLACEE = { ...RESA_PUSH, heure_debut: '20:30:00', rappel_push_id: 'ancien-rappel' }
  try {
    const { replanifierRappelRdv } = await import('../lib/rappels.js')
    // 1) Déplacée à 20:30, avec son rappel d'origine.
    let base = baseAEtat(DEPLACEE)
    resultats.deplacee = { res: await replanifierRappelRdv('r-push', base), appels: appelsOneSignal.splice(0), ligne: base.etat.ligne }
    // 2) Posée au téléphone : jamais eu de rappel.
    base = baseAEtat({ ...DEPLACEE, rappel_push_id: null })
    resultats.sansRappel = { res: await replanifierRappelRdv('r-push', base), appels: appelsOneSignal.splice(0), ligne: base.etat.ligne }
    // 3) L'ancien rappel est déjà parti : OneSignal refuse de l'annuler.
    dejaParti = true
    base = baseAEtat(DEPLACEE)
    resultats.dejaParti = { res: await replanifierRappelRdv('r-push', base), appels: appelsOneSignal.splice(0), ligne: base.etat.ligne }
    dejaParti = false
    // 4) Déplacée à moins d'une heure : plus rien à programmer.
    const maintenant = new Date(Date.now() + 20 * 60000)
    const bxl = new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(maintenant)
    const p = Object.fromEntries(bxl.map(x => [x.type, x.value]))
    base = baseAEtat({ ...DEPLACEE, date_rdv: `${p.year}-${p.month}-${p.day}`, heure_debut: `${p.hour}:${p.minute}:00` })
    resultats.tropTard = { res: await replanifierRappelRdv('r-push', base), appels: appelsOneSignal.splice(0), ligne: base.etat.ligne }
    // 5) Un autre geste a remplacé le rappel entre la lecture et l'effacement.
    base = baseAEtat(DEPLACEE)
    remplacePendant = base
    resultats.remplace = { res: await replanifierRappelRdv('r-push', base), appels: appelsOneSignal.splice(0), ligne: base.etat.ligne }
    remplacePendant = null
  } finally {
    globalThis.fetch = fetchAvantR
    if (envAvantR.app === undefined) delete process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID; else process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID = envAvantR.app
    if (envAvantR.cle === undefined) delete process.env.ONESIGNAL_REST_API_KEY; else process.env.ONESIGNAL_REST_API_KEY = envAvantR.cle
  }
  const annule = (r) => r.appels.some(a => a.methode === 'DELETE' && /\/notifications\/ancien-rappel\?/.test(a.url))
  const programme = (r) => r.appels.filter(a => a.methode === 'POST')
  const d = resultats.deplacee
  verifier('🔴 le rappel d’origine est annulé chez OneSignal', annule(d), JSON.stringify(d.appels.map(a => a.methode)))
  verifier('🔴 et un nouveau est programmé, avec la nouvelle heure dans son texte',
    programme(d).length === 1 && /à 20:30/.test(programme(d)[0]?.corps?.contents?.fr || ''), programme(d)[0]?.corps?.contents?.fr || 'aucun')
  const { brusselsInstant } = await import('../lib/timezone.js')
  egal('🔴 à la nouvelle heure moins une heure, à l’heure de Bruxelles',
    programme(d)[0]?.corps?.send_after || null,
    new Date(brusselsInstant(DEPLACEE.date_rdv, '20:30:00').getTime() - 3600000).toISOString())
  verifier('⚠️ et le rendez-vous retient le nouveau rappel', d.res?.ok === true && d.ligne.rappel_push_id && d.ligne.rappel_push_id !== 'ancien-rappel', String(d.ligne.rappel_push_id))
  const s = resultats.sansRappel
  verifier('⚠️ une réservation qui n’avait pas de rappel n’en reçoit pas', s.res?.skipped === 'aucun_rappel' && s.appels.length === 0, JSON.stringify(s.res))
  const dp = resultats.dejaParti
  verifier('⚠️ un ancien rappel déjà parti n’empêche pas le nouveau', programme(dp).length === 1 && dp.res?.ok === true, JSON.stringify(dp.res))
  const tt = resultats.tropTard
  verifier('⚠️ à moins d’une heure, l’ancien est annulé et rien n’est reprogrammé',
    annule(tt) && programme(tt).length === 0 && tt.ligne.rappel_push_id === null, JSON.stringify(tt.res))
  const rp = resultats.remplace
  verifier('⚠️ le rappel qu’un autre geste vient de poser n’est pas effacé',
    rp.ligne.rappel_push_id === 'rappel-d-un-autre-geste' && programme(rp).length === 0, `${rp.ligne.rappel_push_id} · ${JSON.stringify(rp.res)}`)

  // Le câblage : la route garde, le tableau de bord appelle APRÈS le
  // déplacement et HORS du bloc « prévenir par email ».
  const ROUTE_RAPPEL = lire('app/api/rdv/replanifier-rappel/route.js')
  // ⚠️ RÉORIENTÉE LE 30/09 : la garde est `gardeLigneEquipe` (le patron et
  // l'admin comme avant, un membre avec la case AGENDA, qui déplace depuis le
  // Poste équipe). La case est lue : une autre case ne déplace rien.
  const iGarde = ROUTE_RAPPEL.indexOf("gardeLigneEquipe(request, supabase, 'rdv_reservations', rdv_id, 'agenda')")
  const iAppel = ROUTE_RAPPEL.indexOf('replanifierRappelRdv(rdv_id')
  verifier('🔴 la route vérifie que c’est le commerçant du rendez-vous (ou son équipe, case agenda), AVANT de toucher au rappel',
    /from '@\/lib\/equipe-server'/.test(ROUTE_RAPPEL) && iGarde !== -1 && iAppel > iGarde && /if \(nonAutorise\) return nonAutorise/.test(ROUTE_RAPPEL))
  const MODALE_DEPLACER = lire('app/dashboard/ModalDeplacerRdv.js')
  const iMaj = MODALE_DEPLACER.indexOf('.update(maj)')
  const iReplanif = MODALE_DEPLACER.indexOf("prevenirClient('/api/rdv/replanifier-rappel'")
  const iPrevenir = MODALE_DEPLACER.indexOf('if (prevenir && rdv.client_email)')
  verifier('🔴 le déplacement replanifie le rappel, que le client soit prévenu par email ou non',
    iMaj !== -1 && iReplanif > iMaj && iPrevenir !== -1 && iReplanif < iPrevenir, `maj ${iMaj}, rappel ${iReplanif}, prévenir ${iPrevenir}`)

  // ═════════════════════════════════════════════════════════════════════════
  // 🔴 L'ÉCRAN D'ANNULATION ET L'ESPACE DU CLIENT, DANS LES MOTS DU MÉTIER (11/09)
  // ═════════════════════════════════════════════════════════════════════════
  //
  // L'email d'annulation disait « Ta réservation a été annulée » ; l'écran qui
  // venait de l'annuler répondait « Ton RDV est annulé. », et l'espace du
  // client proposait « Annuler ce RDV » sur une carte « Table de 6 personnes »
  // pour un groupe de quatre. Et un statut de base de données (« au statut
  // "no_show" ») s'affichait tel quel, chez tout le monde.
  //
  // ⚠️ LES MOTS SONT EXÉCUTÉS, LES FICHIERS LUS : la route et la page ne
  // s'exécutent pas hors du serveur. Le salon est figé plus haut, dans
  // HISTORIQUE_VITRINE ; le restaurant l'est ici.
  egal('🔴 le restaurant lit ses phrases d’annulation',
    ['ecranAnnule', 'ecranDejaAnnule', 'ecranAvant', 'ecranDejaEuLieu', 'ecranNonHonore', 'annulerLien', 'annulerTitre', 'annulerBouton'].map(k => MT[k]),
    ['Ta réservation est annulée.', 'Ta réservation est déjà annulée.', 'avant ta réservation',
      'Ta réservation a déjà eu lieu : il n’y a plus rien à annuler.',
      'Ta réservation a été marquée non honorée : elle ne peut plus être annulée.',
      'Annuler cette réservation', 'Annuler cette réservation ?', 'Annuler la réservation'])
  egal('⚠️ le salon lit une phrase, plus un statut de base',
    [MS.ecranDejaEuLieu, MS.ecranNonHonore],
    ['Ce RDV a déjà eu lieu : il n’y a plus rien à annuler.', 'Ce RDV a été marqué non honoré : il ne peut plus être annulé.'])

  // La route : les mots sont lus AVANT la première réponse, et plus aucune
  // phrase d'écran n'est écrite en dur.
  const iMots = CANCEL.indexOf('const mots = motsReservation(rdv.commercant)')
  verifier('🔴 la route lit les mots du métier avant sa première réponse au client',
    iMots !== -1 && iMots < CANCEL.indexOf('already_canceled: true') && (CANCEL.match(/const mots = /g) || []).length === 1,
    `mots ${iMots}, idempotence ${CANCEL.indexOf('already_canceled: true')}`)
  verifier('🔴 « déjà annulée » dans les mots du métier', /message: mots\.ecranDejaAnnule,/.test(CANCEL))
  verifier('🔴 un rendez-vous passé ou non honoré se dit en phrase, plus en statut',
    /\? mots\.ecranDejaEuLieu\s*:\s*`\$\{mots\.ecranNonHonore\} /.test(CANCEL) && !/\$\{rdv\.statut\}/.test(CANCEL))
  // ⚠️ REPOINTÉE LE 03/10 (Annul-I5) : la phrase dit maintenant le jour et le
  // numéro du commerce ; « avant ta réservation » vient toujours des mots du métier.
  verifier('🔴 le délai dépassé dit « avant ta réservation »', /\$\{delaiH\} h \$\{mots\.ecranAvant\}\$\{quand/.test(CANCEL))
  const enDurCancel = ['Ton RDV est annulé', 'Ce RDV est déjà annulé', 'avant ton RDV', 'au statut'].filter(s => CANCEL.includes(s))
  verifier('🔴 plus aucune phrase d’écran en dur dans la route', enDurCancel.length === 0, enDurCancel.join(' | '))
  const blocMessage = CANCEL.slice(CANCEL.indexOf('let message'), CANCEL.indexOf('return NextResponse.json({', CANCEL.indexOf('let message')))
  const phrasesFinales = [...blocMessage.matchAll(/`([^`]*)`/g)].map(m => m[1])
  verifier('🔴 les cinq phrases de fin commencent par « Ta réservation est annulée. » chez un restaurant',
    phrasesFinales.length === 5 && phrasesFinales.every(p => p.startsWith('${mots.ecranAnnule}')), phrasesFinales.map(p => p.slice(0, 24)).join(' | '))
  // Le bon au pluriel, compté une fois pour l'email ET pour l'écran.
  verifier('🔴 l’écran dit « tes bons » quand plusieurs ont payé, comme l’email',
    /const plusieursBons = nbBonsRendus > 1/.test(CANCEL)
    && /\$\{plusieursBons \? 'tes' : 'ton'\} \$\{libelleBon\(commercant\?\.categorie, \{ pluriel: plusieursBons \}\)\}/.test(CANCEL)
    && /\n\s*nb_bons:\s*nbBonsRendus,/.test(argumentDe(CANCEL, 'emailRdvAnnule')))
  const { libelleBon } = await import('../lib/bons-cadeaux.js')
  egal('⚠️ et le mot du pluriel existe', [libelleBon('vitrine', { pluriel: true }), libelleBon('alimentaire', { pluriel: true })], ['bons cadeaux', 'bons gourmands'])

  // L'espace du client : la carte dit le groupe, comme l'email et le calendrier.
  const MES = lire('app/api/rdv/mes-rdvs/route.js')
  const colsMes = colonnesRdv(MES)
  verifier('🔴 l’espace du client charge le nombre de personnes et sait ce qu’est une table',
    /(^|,)\s*couverts\s*(,|$)/m.test(colsMes) && /prestation:rdv_prestations\([^)]*\bpar_couverts\b[^)]*\)/.test(colsMes), colsMes.slice(0, 120))
  verifier('🔴 et sa carte dit « Table pour 4 personnes »',
    /prestation_nom: intituleReservation\(\{[^}]*table: r\.prestation\?\.par_couverts === true,[^}]*couverts: r\.couverts,[^}]*\}\)/.test(MES)
    && /import \{ intituleReservation \} from '@\/lib\/reservation-metier'/.test(MES))
  // ⚠️ ET TOUT CE QUE LA FENÊTRE D'ANNULATION LIT : une colonne absente ne lève
  // rien, elle rend la phrase muette.
  const manquantes = ['acompte_paye_en_ligne', 'acompte_montant', 'bon_cadeau_montant', 'fidelite_remise', 'abonnement_id']
    .filter(c => !new RegExp(`(^|[,\\s])${c}\\s*(,|$)`, 'm').test(colsMes))
  verifier('🔴 l’espace du client charge ce que la fenêtre d’annulation annonce', manquantes.length === 0, manquantes.join(', '))

  // La fenêtre d'annulation de l'espace du client : ce qui revient VRAIMENT.
  const { annonceRetoursClient } = await import('../lib/rdv-paiement.js')
  egal('🔴 une table réservée sans rien payer ne lit rien sur un acompte qu’elle n’a pas',
    annonceRetoursClient({ acompte_montant: null, bon_cadeau_montant: 0, fidelite_remise: 0 }, { categorie: 'alimentaire' }), '')
  egal('⚠️ les trois retours, quand les trois existent',
    annonceRetoursClient({ acompte_montant: 15, acompte_paye_en_ligne: true, bon_cadeau_montant: 20, fidelite_remise: 5 }, { categorie: 'vitrine' }),
    'Ton acompte, ton bon cadeau et ta récompense fidélité te reviennent automatiquement.')
  egal('⚠️ l’acompte seul, au singulier',
    annonceRetoursClient({ acompte_montant: 15, acompte_paye_en_ligne: true }, { categorie: 'vitrine' }), 'Ton acompte te revient automatiquement.')
  egal('🔴 un acompte à payer sur place n’est pas annoncé comme rendu',
    annonceRetoursClient({ acompte_montant: 15, acompte_paye_en_ligne: false }, { categorie: 'vitrine' }), '')
  egal('⚠️ le bon d’un restaurant est un bon gourmand',
    annonceRetoursClient({ bon_cadeau_montant: 30 }, { categorie: 'alimentaire' }), 'Ton bon gourmand te revient automatiquement.')
  egal('⚠️ une séance d’abonnement revient au solde',
    annonceRetoursClient({ abonnement_id: 'abo-1', acompte_montant: 0 }, { categorie: 'vitrine' }), 'Ta séance revient sur ton abonnement.')

  const PAGE = lire('app/commander/page.js')
  const iAnnuler = PAGE.indexOf('async function annulerRdv(rdv)')
  const ANNULER_RDV = PAGE.slice(iAnnuler, PAGE.indexOf('\n  }\n', PAGE.indexOf("onConfirm: () => executer(),", iAnnuler)))
  verifier('la fonction d’annulation de l’espace du client se découpe', iAnnuler !== -1 && ANNULER_RDV.length > 1500, String(ANNULER_RDV.length))
  verifier('🔴 la fenêtre d’annulation parle le métier de la réservation',
    /const mots = motsReservation\(rdv\.commercant\)/.test(ANNULER_RDV)
    && /title: mots\.annulerTitre,/.test(ANNULER_RDV) && /confirmLabel: mots\.annulerBouton,/.test(ANNULER_RDV)
    && /\$\{data\.message \|\| mots\.ecranAnnule\}/.test(ANNULER_RDV))
  verifier('🔴 elle n’annonce que ce que la réservation porte',
    /message: annonceRetoursClient\(rdv, \{ categorie: rdv\.commercant\?\.categorie \}\),/.test(ANNULER_RDV))
  verifier('⚠️ et le bouton qui renonce ne s’appelle plus « Annuler »', /cancelLabel: 'Garder ma place',/.test(ANNULER_RDV))
  verifier('🔴 le montant promis sur les produits est celui que la carte peut rendre',
    /euros\(p\.rembourse != null \? Number\(p\.rembourse\)/.test(ANNULER_RDV))
  verifier('🔴 la carte du client propose « Annuler cette réservation » chez un restaurant',
    /\{motsReservation\(r\.commercant\)\.annulerLien\}/.test(PAGE) && !/Annuler ce RDV/.test(PAGE))
}

// ═══════════════════════════════════════════════════════════════════════════
// LE TUNNEL NE DIT PLUS « RDV » À QUELQU'UN QUI RÉSERVE UNE TABLE (13/09)
// ═══════════════════════════════════════════════════════════════════════════
//
// 🔴 CE QU'ALEX A VU SUR SA CAPTURE DE L'ÉTAPE 3 : « TON RDV » écrit au-dessus
// de « Table de 4 personnes ». Personne ne dit qu'il a rendez-vous au
// restaurant. C'est le troisième endroit du même défaut, après l'email du 10/09
// et le suivi du Yopper corrigé la veille.
//
// ⚠️ ET L'ACCORD SUIT LE MOT. « Ta réservation est confirmée » chez un
// restaurant, « Ton RDV est confirmé » chez un coiffeur : c'est pour ça que le
// module porte `emailConfirme` en entier plutôt qu'un nom à recoller à la main.
{
  const TUNNEL = sansProse(readFileSync(new URL('../app/commander/rdv/[slug]/page.js', import.meta.url), 'utf8'))

  verifier('🔴 le récapitulatif de l’étape 3 prend le mot du métier',
    /\{mots\.laSienne\}/.test(TUNNEL))
  verifier('et la confirmation de paiement aussi, accord compris',
    /\{mots\.emailConfirme\}/.test(TUNNEL))
  verifier('plus aucun « Ton RDV » en dur dans le tunnel',
    !/Ton RDV/.test(TUNNEL))

  // ⚠️ LES DEUX MESSAGES DU RETOUR STRIPE N'ONT PAS LE DROIT AU VOCABULAIRE.
  // Ils partent pendant que la fiche se charge encore : `motsReservation` n'a
  // pas la catégorie et retomberait sur « RDV », y compris chez un restaurant.
  // Une tournure sans genre ni métier est juste dans les deux cas, et c'est
  // exactement le genre de faux-vert qu'un banc doit figer.
  // (Les apostrophes sont échappées dans le source : on vise le texte entre.)
  // ⚠️ REPOINTÉE LE 03/10 : « C'est bien confirmé » promettait sans savoir (la
  // place peut avoir disparu pendant le paiement, et le webhook rembourse
  // alors). La phrase dit désormais les deux issues possibles, toujours sans
  // vocabulaire de métier.
  verifier('le retour de Stripe reste neutre, faute de connaître le métier',
    /Tu recevras un email qui confirme ta place, ou ton remboursement intégral/.test(TUNNEL)
    && /Rien n.{0,2}a été réservé, tu peux réessayer/.test(TUNNEL)
    && !/session expirée\)\.[^']{0,160}\b(RDV|rendez-vous|table)\b/.test(TUNNEL))
}

// ═══════════════════════════════════════════════════════════════════════════
// LA LANDING MONTRE LE RESTAURANT (13/09)
// ═══════════════════════════════════════════════════════════════════════════
//
// Six maquettes et aucun restaurant : le module le plus récent était le seul
// qu'un visiteur ne voyait jamais. Elles sont deux, et elles ne disent pas la
// même chose — l'une la double nature de la fiche, l'autre le parcours.
{
  const LANDING = readFileSync(new URL('../app/components/LandingReveal.js', import.meta.url), 'utf8')

  // ⚠️ REPOINTÉE LE 14/10 : les deux maquettes de table (`MockTableChoix`,
  // `MockTableCreneaux`) sont parties avec la landing v2, qui ne dessine plus
  // aucun écran. Le défaut que cette section empêche reste entier : le
  // restaurant ne doit pas redevenir le seul métier qu'un visiteur ne voit
  // jamais. Il est montré à TROIS endroits, et la garde les exige tous : une
  // bulle du haut de page, la pique de son secteur, et sa ligne dans Vendre.
  verifier('le haut de page montre une table réservée',
    /titre: 'Table réservée ce soir'/.test(LANDING))
  // ✅ REPOINTÉE LE 18/12 : la bande ne pique plus (Alex, « moins rentre
  // dedans ») ; elle dit ce qui est inclus, et la table en fait partie.
  // ✅ 18/12 soir : « réservations de table » en toutes lettres, « tables »
  // seul ne disait rien à qui ne connaît pas Yoppaa.
  verifier('la bande des engagements nomme les réservations de table',
    /\{ secteur: 'Tout inclus', t: '[^']*réservations de table[^']*' \}/.test(LANDING))
  verifier('Vendre nomme la réservation de table et ce que fait la salle',
    /'Réservation de table : le client indique le nombre de personnes, ta salle lui attribue une table'/.test(LANDING))
  verifier('et aucune maquette de table n’est redessinée à côté',
    !/function MockTable(Choix|Creneaux)\(/.test(LANDING))

  // ⚠️ ET ELLES RESTENT LÉGÈRES. Les deux originales pesaient 976 Ko et 1638 Ko
  // pour s'afficher sur CINQUANTE-QUATRE PIXELS de haut. La landing est la
  // première impression de Yoppaa, souvent sur la 4G d'un village : une photo
  // d'un mégaoctet y coûte plus cher que tout ce qu'elle raconte. Le plafond
  // n'est pas une coquetterie, c'est ce qui empêche de redéposer un JPG brut
  // le jour où on changera de restaurant de démo.
  const PLAFOND_KO = 40
  for (const f of ['resto-facade.webp', 'resto-salle.webp']) {
    const chemin = new URL(`../public/captures/${f}`, import.meta.url)
    const existe = existsSync(chemin)
    verifier(`la photo ${f} est bien là`, existe)
    if (existe) {
      const ko = Math.round(statSync(chemin).size / 1024)
      verifier(`et elle reste sous ${PLAFOND_KO} Ko (${ko} Ko)`, ko <= PLAFOND_KO)
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ✅ « TABLE POUR 2 DÈS 19:00 » SUR LA CARTE DE LA LISTE (Alex, 15/10)
//
// Le calcul de la fiche de réservation, et lui seul. On l'EXÉCUTE : salle
// libre, salle pleine, jour fermé, pas de table, horaires d'ouverture.
// ═══════════════════════════════════════════════════════════════════════════
{
  const { tableLibreDuJour, libelleTableLibre, tableDeReference, COUVERTS_BADGE } = await import('../lib/tables-du-jour.js')
  const { isoDate } = await import('../lib/rdv-slots.js')
  const mardi = jourFutur('mardi')
  const dateStr = isoDate(mardi)
  const TABLE = { id: 't', par_couverts: true, capacite: 24, couverts_min: 1, couverts_max: 8, duree_minutes: 90, actif: true }
  const SOIR = [{ id: 'soir', jour_semaine: 'mardi', date_specifique: null, heure_debut: '18:30', heure_fin: '20:45', pas_minutes: 15, actif: true }]
  const RESTO = { horaires_detail: { mardi: { ouvert: true, debut: '18:00', fin: '23:00' } } }
  const base = { jour: mardi, dateStr, commercant: RESTO, prestations: [TABLE], creneaux: SOIR, liaisons: [], fermetures: [], reservations: [] }

  egal('le badge regarde une table pour 2', COUVERTS_BADGE, 2)
  egal('🔴 salle libre : la première arrivée du service', tableLibreDuJour(base), { heure: '18:30', couverts: 2 })
  egal('le badge le dit en clair', libelleTableLibre({ heure: '18:30', couverts: 2 }), 'Table pour 2 dès 18:30')
  // 🔴 Salle pleine de 18:30 à 20:00 (24 couverts) : la première heure LIBRE
  // est celle où une table de 90 min tient sans chevaucher (20:00).
  const pleine = [{ heure_debut: '18:30:00', heure_fin: '20:00:00', prestation_id: 't', couverts: 24, place_no: 1 }]
  egal('🔴 salle pleine au début du service : l’heure qui se libère, pas 18:30',
    tableLibreDuJour({ ...base, reservations: pleine })?.heure, '20:00')
  const toutPlein = [{ heure_debut: '18:00:00', heure_fin: '23:00:00', prestation_id: 't', couverts: 24, place_no: 1 }]
  egal('🔴 plus rien de libre : PAS de badge (jamais « complet »)', tableLibreDuJour({ ...base, reservations: toutPlein }), null)
  // ⚠️ REPOINTÉE LE 16/10 : la fermeture de la maison vit dans la liste unique
  // « Fermetures et horaires exceptionnels » (`exceptions`). L'ancienne
  // fermeture « tout le commerce » de l'agenda est IGNORÉE : la migration du
  // 16/10 l'a recopiée, et la relire empêcherait de la rouvrir.
  egal('🔴 fermeture de la maison ce jour-là : pas de badge',
    tableLibreDuJour({ ...base, exceptions: [{ date_debut: dateStr, date_fin: dateStr }] }), null)
  egal('l’ancienne fermeture « tout le commerce » de l’agenda ne compte plus',
    tableLibreDuJour({ ...base, fermetures: [{ date_debut: dateStr, date_fin: dateStr, praticien_id: null, prestation_id: null, heure_debut: null }] })?.heure, '18:30')
  egal('🔴 horaires adaptés ce jour-là : la première arrivée suit l’horaire',
    tableLibreDuJour({ ...base, exceptions: [{ date_debut: dateStr, date_fin: dateStr, plage1_debut: '20:00', plage1_fin: '23:00' }] })?.heure, '20:00')
  egal('pas de prestation de table : pas de badge', tableLibreDuJour({ ...base, prestations: [{ id: 'x', par_couverts: false, actif: true }] }), null)
  egal('table éteinte : pas de badge', tableDeReference([{ ...TABLE, actif: false }]), null)
  egal('une table qui n’accepte pas 2 personnes ne sert pas de référence', tableDeReference([{ ...TABLE, couverts_min: 4 }]), null)
  egal('l’arrivée reste dans les horaires (ouverture à 19:00)',
    tableLibreDuJour({ ...base, commercant: { horaires_detail: { mardi: { ouvert: true, debut: '19:00', fin: '23:00' } } } })?.heure, '19:00')
  egal('sans date, rien', tableLibreDuJour({ ...base, jour: null }), null)
  egal('rien à écrire sans table', libelleTableLibre(null), null)

  const ACC = sansProse(readFileSync(new URL('../app/commander/page.js', import.meta.url), 'utf8'))
  verifier('🔴 la liste ne charge que les restaurants qui prennent des réservations',
    /const restos = commercantsData\.filter\(c => isAlimentaire\(c\) && reservationActive\(c\)\)/.test(ACC))
  verifier('🔴 elle lit les tables prises par la même fonction que la fiche (rdv_slots_busy)',
    /supabase\.rpc\('rdv_slots_busy', \{ p_commercant_id: c\.id, p_date: dateStr \}\)/.test(ACC))
  verifier('🔴 une lecture en échec rend « pas de badge », jamais un badge sur des données partielles',
    /if \(e1 \|\| e2 \|\| e3\) \{ setTablesDuJour\(\{\}\); return \}/.test(ACC) && /if \(error\) return \[c\.id, null\]/.test(ACC))
  verifier('🔴 la carte affiche la table libre AVANT la pastille de retrait',
    /const tableLibre = libelleTableLibre\(tablesDuJour\?\.\[c\.id\]\)\s*const resa = tableLibre\s*\?/.test(ACC))
  verifier('les deux listes de cartes reçoivent les tables du jour', (ACC.match(/tablesDuJour=\{tablesDuJour\}/g) || []).length === 2)
}

// ═══════════════════════════════════════════════════════════════════════════
console.log(`\n${ok} vérifications passées, ${ko} en échec.`)
if (ko > 0) {
  console.log('\nÉCHECS :')
  echecs.forEach(e => console.log('  ✕ ' + e))
  process.exit(1)
}
console.log('Réservation de table verte.')
