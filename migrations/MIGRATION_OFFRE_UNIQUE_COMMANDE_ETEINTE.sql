-- ═══════════════════════════════════════════════════════════════════════════
-- OFFRE UNIQUE YOPPAA PRO, ÉTAPE 1 : RIEN NE S'ALLUME SANS LE COMMERÇANT (17/12)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ✅ Alex, 17/12 : « tout le monde reçoit tout ». Le code de l'étape 1 donne
-- le palier le plus haut à tous (`planEffectif`, lib/plans.js).
--
-- 🔴 CE QUE ÇA ALLUMERAIT TOUT SEUL : la commande en ligne. Son interrupteur
-- est OPT-OUT (`commande_actif boolean NOT NULL DEFAULT true`, lu par
-- `commandeAllumee` : `!== false`). Un commerçant Exister ou Communiquer qui
-- a des articles avec un prix verrait « Commander » apparaître sur sa fiche,
-- sans l'avoir demandé ni configuré.
-- Les autres modules (rendez-vous, tables, livraison, fidélité, bons cadeaux)
-- sont OPT-IN (`=== true`) : ils restent éteints sans geste du commerçant.
--
-- CE QUE FAIT CETTE MIGRATION : elle éteint la commande en ligne chez ceux qui
-- n'avaient PAS le droit de vendre ce soir (formule Exister ou Communiquer,
-- sans essai de Vendre en cours). Pour eux, rien ne change à l'écran du client.
-- Ils l'allument eux-mêmes depuis leur tableau de bord quand ils sont prêts.
-- Ceux qui avaient déjà la commande (Vendre, essai de Vendre, démos) : rien.
--
-- ⚠️ À PASSER AVANT LE CODE, TEST PUIS PROD. Une seule transaction.
-- ⚠️ La liste des commerces touchés est gardée dans une table de sauvegarde :
-- le retour arrière (ROLLBACK_OFFRE_UNIQUE_COMMANDE_ETEINTE.sql) la relit.
-- Aucune donnée personnelle : des identifiants et un booléen.

BEGIN;

CREATE TABLE IF NOT EXISTS sauvegarde_offre_unique_commande (
  commercant_id uuid PRIMARY KEY REFERENCES commercants(id) ON DELETE CASCADE,
  commande_actif_avant boolean NOT NULL,
  eteinte_le timestamptz NOT NULL DEFAULT now()
);

-- Table technique : personne ne la lit depuis l'app.
ALTER TABLE sauvegarde_offre_unique_commande ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sauvegarde_offre_unique_commande FROM anon, authenticated;
GRANT ALL ON sauvegarde_offre_unique_commande TO service_role;

-- Ceux qui n'avaient pas la commande ce soir : pas Vendre (ni l'ancien `full`),
-- et pas d'essai de Vendre. La dégustation court encore pour tous les inscrits
-- (régime de lancement), donc `essai_plan = 'vendre'` suffit à dire « l'a ».
INSERT INTO sauvegarde_offre_unique_commande (commercant_id, commande_actif_avant)
SELECT id, commande_actif
FROM commercants
WHERE coalesce(plan, 'exister') NOT IN ('vendre', 'full')
  AND coalesce(essai_plan, '') <> 'vendre'
  AND commande_actif = true
ON CONFLICT (commercant_id) DO NOTHING;

UPDATE commercants c
SET commande_actif = false
FROM sauvegarde_offre_unique_commande s
WHERE s.commercant_id = c.id
  AND c.commande_actif = true;

COMMIT;

-- ─── CONTRÔLE (une ligne par contrôle : valeur ET attendu) ──────────────────
SELECT 'commerces sauvegardés (éteints)' AS controle,
       (SELECT count(*) FROM sauvegarde_offre_unique_commande)::text AS valeur,
       'le nombre de commerces Exister et Communiquer sans essai de Vendre (≥ 0)' AS attendu
UNION ALL
SELECT 'dont commande encore allumée',
       (SELECT count(*) FROM commercants c JOIN sauvegarde_offre_unique_commande s ON s.commercant_id = c.id
         WHERE c.commande_actif)::text,
       '0'
UNION ALL
SELECT 'non-Vendre sans essai, commande allumée',
       (SELECT count(*) FROM commercants
         WHERE coalesce(plan, 'exister') NOT IN ('vendre', 'full')
           AND coalesce(essai_plan, '') <> 'vendre' AND commande_actif)::text,
       '0'
UNION ALL
SELECT 'Vendre ou essai de Vendre touchés',
       (SELECT count(*) FROM commercants c JOIN sauvegarde_offre_unique_commande s ON s.commercant_id = c.id
         WHERE coalesce(c.plan, '') IN ('vendre', 'full') OR c.essai_plan = 'vendre')::text,
       '0'
UNION ALL
SELECT 'table de sauvegarde fermée au navigateur',
       (has_table_privilege('authenticated', 'sauvegarde_offre_unique_commande', 'SELECT')
        OR has_table_privilege('anon', 'sauvegarde_offre_unique_commande', 'SELECT'))::text,
       'false';
