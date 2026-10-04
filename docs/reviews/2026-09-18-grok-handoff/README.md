# Remise documentaire à Grok — 18 septembre 2026

Livrable principal : [handoff détaillé](../../archive/HANDOFF-GROK-2026-09-18.md). Ordre produit : [roadmap](../../archive/ROADMAP-2026-10-03.md). État observé : [bilan du 17 septembre](../../archive/BILAN-2026-09-17.md).

## Contenu

- Sous-lots UI ordonnés, premier travail A17-1a.
- Diagnostic de la densité 0,34/0,35, distinction masse de référence/densité effective et risque de modification par le champ Taille.
- Contrat de cycle de vie des messages, révisions de minuteurs et transitions de mode.
- Point d’attention sur le remplacement du texte par le helper d’icônes.
- Stratégie de cadrage distinguant vue générale, caméra volontaire et nage ; séparation taille CSS/résolution GPU.
- Chronologie des promesses abandonnées, niveaux de preuve UI/GPU et frontières backend protégées.
- Matrices de validation, consignes Portly, limites des qualifications, prompt de reprise.

La roadmap et AGENTS.md pointent vers cette remise. Les anciennes modifications locales sont conservées. Aucun code applicatif n’a été modifié, aucune tâche externe n’a été créée et aucun message n’a été envoyé à Grok.

## Traçabilité

[manifest.json](manifest.json) identifie HEAD, les documents de remise et **249 fichiers applicatifs, de configuration et de tests**. Ces 249 empreintes correspondent au manifeste du bilan du 17 septembre. AGENTS.md est maintenant classé dans les documents de remise, car seul son aiguillage a changé. [git-status.txt](git-status.txt) conserve l’état Git à la préparation de la remise.

Ce manifeste détecte les écarts ; **ce n’est pas une archive portable ni un commit**. Grok doit reprendre ce workspace avec les fichiers non suivis nécessaires. Sur une autre machine, une copie complète et vérifiée serait nécessaire ; un checkout du seul HEAD omettrait des corrections locales.

La baseline logicielle demeure celle du 17 septembre : lint/build et 835/835 tests, [journal](../2026-09-17-bilan/validation-portly.log). Aucun test CPU ou GPU n’a été relancé pour cette modification documentaire. Références locales, noms de fonctions et diff ont été vérifiés pendant la remise.

## Contrôle avant le premier patch

Lire l’état Git actuel et comparer les SHA-256 aux clés `application_files` du manifeste. Une divergence n’autorise ni reset ni écrasement : identifier le changement et déterminer s’il touche le sous-lot. Si le workspace a évolué, établir une nouvelle baseline proportionnée au diff avant de réutiliser une ancienne preuve.

La création d’un job Portly n’est jamais son résultat. Pour toute nouvelle validation, attendre `portly wait` et enregistrer le vrai code de sortie. Les limites p95, autres GPU et test humain du bilan restent ouvertes.
