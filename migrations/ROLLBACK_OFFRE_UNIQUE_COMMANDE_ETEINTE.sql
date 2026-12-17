-- ═══════════════════════════════════════════════════════════════════════════
-- RETOUR ARRIÈRE DE MIGRATION_OFFRE_UNIQUE_COMMANDE_ETEINTE.sql (17/12)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Rallume la commande en ligne chez les commerces que la migration avait
-- éteints, à la valeur qu'ils avaient avant, puis supprime la sauvegarde.
-- ⚠️ À PASSER APRÈS avoir retiré le code de l'étape 1 (revert du commit) :
-- avec ce code en place, la commande rallumée s'afficherait chez des
-- commerçants qui ne l'ont jamais configurée.
-- ⚠️ Un commerçant qui a, depuis, éteint ou rallumé sa commande lui-même
-- garde son choix : on ne touche que ceux encore éteints.

BEGIN;

UPDATE commercants c
SET commande_actif = s.commande_actif_avant
FROM sauvegarde_offre_unique_commande s
WHERE s.commercant_id = c.id
  AND c.commande_actif = false;

DROP TABLE sauvegarde_offre_unique_commande;

COMMIT;

SELECT 'sauvegarde supprimée' AS controle,
       (to_regclass('public.sauvegarde_offre_unique_commande') IS NULL)::text AS valeur,
       'true' AS attendu;
