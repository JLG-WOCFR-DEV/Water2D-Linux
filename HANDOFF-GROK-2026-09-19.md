# Remise Grok — 19 septembre 2026

**G19-1 et G19-2 livrés UI le 25 septembre ; B25-4 intégré et validé. Ne pas rejouer ces lots.** Ce document remplace l’ordre du handoff du 18 septembre, dont les contrats restent applicables. Lire [AGENTS](AGENTS.md), le [bilan courant](BILAN-2026-09-19.md) et la [roadmap](ROADMAP.md). Préserver le workspace modifié/non suivi : il contient les lots livrés qui ne sont pas dans HEAD seul.

## Point de départ

- Correction C19-0 dans `src/actionStatus.ts`, `tests/actionStatus.test.ts` et le contrat `docs/contracts/action-status-a17-1b-v1.md`.
- Confirmation visible : expiration 4 s même après annonce live ; nouvelle annonce live préservée ; erreur visible non reclassée en succès.
- CPU courant : **885/885**, lint/build OK, job `tmp_22a0127b`. [Preuves et empreintes](docs/reviews/2026-09-19-bilan/README.md).
- A17-1 à A17-3, extractions A17-9, Snell et capture précoce sont acquis dans leurs périmètres. Ne pas rejouer leur implémentation.

## G19-1 — Preuve navigateur du correctif des messages

Servir `dist` via un preview temporaire Portly sur un port libre. CPU terminé avant GPU. Utiliser une origine/contexte de test isolé pour ne pas modifier la bibliothèque réelle de l’utilisateur.

1. En 2D, ajouter un objet pour rendre Annuler utilisable, puis enregistrer une copie. Avant les 4 s, activer Annuler ; vérifier que le toast et le statut bibliothèque expirent, mais que la région `#actionStatus` conserve l’annonce d’annulation. Recentrer est un second déclencheur disponible en 2D.
2. Refaire copie → Annuler en Bassin 3D et Eau + objets, avec une édition préalable annulable. Piloter les vraies commandes ; pas d’import de `src/actionStatus` depuis le navigateur pour simuler la preuve.
3. Remplacer un succès par un autre, puis par une erreur d’import contrôlée sur un fichier de test invalide : aucune ancienne échéance ne doit effacer le nouvel état. Ne pas saturer ou supprimer la bibliothèque personnelle.
4. Bascule de mode avec un message présent : ancien toast, région live et statut bibliothèque invalidés. Les contrôles du nouveau mode doivent rester utilisables.
5. Examiner à 1280×720 et 390×844. Photographier le résultat utile après expiration et enregistrer la chronologie DOM, le build, le navigateur, l’adaptateur réellement identifié et les erreurs console. Ce n’est ni un test de lecteur d’écran réel ni une qualification matérielle.

**Sortie** : `docs/reviews/2026-09-19-g19-1/README.md`, `ui.json`, captures inspectées et empreintes du bundle. Corriger uniquement un écart UI reproduit ; si tout passe, clôturer sans patch supplémentaire. Le timeout du test n’est pas le délai produit : ne pas augmenter `ACTION_SUCCESS_MS` ni les seuils pour faciliter le parcours.

## G19-2 — Parcours UI ciblé et petits correctifs

**Clôture du 25 septembre :** [G19-1](docs/reviews/2026-09-19-g19-1/README.md) passe par le sélecteur natif avant 4 s ; [G19-2](docs/reviews/2026-09-19-g19-2/README.md) couvre les parcours clavier/compact/zoom des trois modes. B25-6 et B25-4 corrigés. [Remise Grok reçue et intégration](docs/reviews/2026-09-25-grok-ui-batch/README.md). Les protocoles ci-dessous sont conservés comme contrats historiques, pas comme nouvelle liste de travaux.

Sur le même bundle, vérifier Ajouter → sélectionner/modifier → Annuler/Rétablir → Bibliothèque → retrouver, au clavier (Tab/Entrée/Espace/Échap), puis à 320×568, 390×844 et zoom navigateur 200 %. Vérifier focus visible, focus après fermeture, absence de contrôle masqué encore focalisé, exclusivité des feuilles et cohérence des messages. Conserver zoom volontaire, pad nage/inspecteur et les acquis de la remise précédente.

Consigner chaque résultat, y compris s’il n’y a aucun défaut. **Un défaut = une reproduction minimale, un patch borné, un test de comportement approprié et un rejeu du cas.** Réutiliser les preuves existantes plutôt que rebâtir tous les runners. Pas de refonte, nouveau framework, changement de presets ou déplacement gratuit des diagnostics. Après deux essais sans nouvelle preuve, consigner le blocage et transmettre à Astra/Sol ; ne pas empiler des délais ou des hooks globaux.

**Sortie** : dossier `docs/reviews/2026-09-19-g19-2/`, défauts/priorités, corrigés ou OPEN, preuves. Si aucun défaut confirmé, terminer le lot. Ne pas inventer de travail pour attendre A17-5.

## Réservé à Astra/Sol

| Lot | Frontière réservée | Ce que Grok peut préparer |
| --- | --- | --- |
| AS19-1 | Readback, abandon retardé, verrou GPU, destruction/device loss, transaction et format de bibliothèque | Reproduction UI, chronologie, erreur exacte ; exécuter un harness après validation de son contrat |
| AS19-2 | Traction PBF 2/3/4, stabilité numérique, contacts, seuils et campagnes de performance | Captures comparables et dossier des symptômes ; aucune retouche solveur |
| AS19-3 / A17-11a-b | Domaine incliné, générateur de vagues, conservation, déferlement et prototype Shore break | Lire le dossier de référence, relever les observations ; ne pas implémenter une physique supposée |
| G19-3 / A17-11c | UI Shore break après API physique validée | **Attendre le contrat et le prototype acceptés** avant contrôles/preset/capture |

A17-5 attend des personnes, A17-10 ses résultats. P95 isolés reportés, 12/12 et autres familles GPU ouverts. Aucun compte rendu d’agent ne remplace une session humaine.

## Validation et livraison

`portly status` en premier ; réutiliser seulement un serveur Water2D sain. Toute commande bornée via `portly temp 'COMMANDE' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m`, puis `portly wait ID_REEL`. Ne jamais stopper un autre projet. Une campagne GPU à la fois ; fermer les pages GPU avant de relancer le CPU.

Pendant un correctif : tests ciblés. Une fois stable : lint, build, suite séquentielle `npm test -- --maxWorkers=1`, puis parcours navigateur du nouveau bundle. Documentation seule : liens et diff. Garder les erreurs utiles et les échecs initiaux dans le rapport. Distinguer implémentation / logiciel / navigateur / matériel / humain.

Pas de commit/push/déploiement, Actions, p95, nouveau solveur par défaut, FFT océan, Hillaire, DOF ou replay dans cette remise. Pas de sous-agent nécessaire. Finir avec résultat, preuves, limites et prochain lot autorisé, puis mettre à jour la ligne G19 correspondante dans la roadmap.

## Reprise actuelle

Lire les preuves de clôture ci-dessus et la roadmap avant de choisir un nouveau lot. G19-1/2, B25-4 et B25-6 sont livrés dans leur périmètre ; aucun rejeu automatique. Les tickets UI Verser préparés par Grok attendent une API physique validée, comme G19-3 attend AS19-3. Les lots AQ25 de rendu/physique restent sous leurs contrats. Préserver tous changements locaux. Utiliser Portly ; CPU et GPU séquentiels. Pas de p95 isolé, Actions, commit/push ou publication. Pas de nouvelle transmission de fichiers privés à Grok au-delà du paquet explicitement autorisé sans autorisation correspondante. Astra seulement en dernier recours selon la préférence utilisateur.
