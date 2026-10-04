# C19-0 — bilan rapide, messages et remise Grok

19 septembre 2026. Voir [bilan](../../archive/BILAN-2026-09-19.md), [roadmap](../../archive/ROADMAP-2026-10-03.md) et [handoff](../../archive/HANDOFF-GROK-2026-09-19.md).

## Preuves

- [État Git avant cette passe](git-status-before.txt), [HEAD](head.txt), [empreintes des sources de la passe](source-sha256.txt), [empreintes du build](build-sha256.txt). Le workspace contient de nombreuses modifications préexistantes ; HEAD seul n’est pas le build testé.
- [Reproduction rouge](action-status-red.log), `tmp_9b54a94d`, sortie 1 : deux nouveaux tests échouent, sept passent. Succès bloqué après annonce live ; nature d’erreur écrasée.
- [Journal complet](validation-full.log) et [verdict Portly](validation.log), `tmp_22a0127b`, sortie 0 : ciblé **11/11**, lint, TypeScript/build, suite **885/885** dans 123 fichiers. Aucun seuil numérique, délai produit ou timeout d’assertion augmenté.

Cause : l’annonce live annulait le minuteur visible et reclassait le statut. Correction : révision visible distincte, annonce live sans modification du type visible ; le timer préserve une annonce plus récente. Le test de callback obsolète invoque désormais vraiment le callback annulé. Contrat UI précisé, backend inchangé.

Le bilan et les liens de reprise ont été actualisés ; les exemples directs de démarrage du README sont remplacés par Portly. Aucun nouveau serveur ni campagne GPU lancé dans cette passe.

| Implémentation | Tests logiciels | Navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| C19-0 livré | 885/885, lint/build OK | OPEN → G19-1 | Non exécutée | Non exécutée |

Grok n’a pas été lancé par un outil : remise écrite et prompt prêts. Les modèles directement pilotables dans cette session n’incluent pas Grok. Aucune publication réalisée.
