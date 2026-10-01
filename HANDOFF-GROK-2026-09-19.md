# Remise Grok — 19 septembre 2026

**Reprise du 29 septembre :** utiliser le [plan Grok G29](PLAN-GROK-2026-09-29.md) et le [bilan actualisé](BILAN-2026-09-29.md). Ils tiennent compte d’AQ25-7d ; les « dernières missions » et nombres de tests ci-dessous sont datés. Les contrats historiques restent applicables. Aucun lancement Grok effectué pour préparer ce nouveau plan.

## Ordre actuel — décision du 27 septembre

**AQ27-G5 intégré le 28 septembre, documentaire seulement.** [Réponse et historique Ghostty](docs/reviews/2026-09-27-grok-g5/README.md), [bilan consolidé](BILAN-2026-09-27.md). Quatre remplacements de statut ; aucun moteur ni UI. Le lot 1 reste partiel. Ne pas relancer cette mission. Le lanceur Ghostty du 27 septembre n’a pas été envoyé (accès refusé).

**Dernières missions Grok : AQ27-G3/G4 livrées.** [Preuves, réponses et relecture](docs/reviews/2026-09-27-grok-quality-ui/README.md). Statut qualité sur `resizeError`, aide statique accessible, cas de vérification ; Sol a intégré, Codex a exécuté lint/build, 924 tests et QA nominale 2D/3D/clavier/320 px. Aucun job actif ; ne pas rejouer ces missions. Les états d’erreur sont couverts logiciellement, aucune preuve d’OOM matériel. Suite moteur toujours Astra/Sol avant prochaine API UI.

**Astra ouvre les difficultés, Sol implémente, Grok prend le facile.** Ce paragraphe et la section « Ordre actif IA / effort » de [ROADMAP](ROADMAP.md) remplacent les anciennes priorités de cette remise, notamment « Astra seulement en dernier recours ». Raisonnement Astra élevé/très élevé, Sol élevé, Grok faible/moyen. Complexité S/M/L/XL définie dans la roadmap ; chaque XL commence par un prototype borné.

Ordre des moteurs : **socle GPU/budgets → surface/optique → caustiques → flottaison/assets → aquarium → écume/jets/physique avancée → volume/panaches → Shore break → extensions**. Grok peut intervenir après chaque API validée, sans attendre la fin de tous les moteurs. Les sous-agents Astra/Sol sont explicitement autorisés par l’utilisateur pour cette exécution.

Chaque paquet Grok doit donner : objectif unique, fichiers autorisés, API réellement disponible, unités/bornes/défauts, états d’erreur, reset/persistance et critères de réussite. Missions possibles : qualité demandée/effective, aides/labels/accessibilité/compact, catalogue/presets sur valeurs validées, protocole clavier/import-export/reset et captures fixes. Pas de modifications de noyau GPU, bilan des forces, allocation, readback ou stockage ; Sol les garde et relit les résultats avant intégration.

Réutiliser les trois `*-reviewed.md` de `docs/reviews/2026-09-26-grok-chain/`. Ne pas refaire RG26-0a/1a. Ne pas déclarer une QA navigateur sur une simple proposition Grok. Transmission par contrat neuf borné comme les lots précédents ; aucun envoi supplémentaire de fichiers privés. Une mission terminée produit réponse, relecture, preuve et statut ; ne pas laisser de chaîne autonome active.

Les sections suivantes conservent l’historique et les contrats déjà livrés ; leur ordre de travail est remplacé par celui-ci. Aucune demande de déploiement. Tous changements locaux et tests numériques existants sont préservés.

**Dernier sous-lot exécuté : AQ25-7c.** [Preuves et limites](docs/reviews/2026-09-27-aq25-7c/README.md), [contrat](docs/contracts/render-allocation-aq25-7c.md). Astra contrat/revue, Sol transactions de resize/budgets, Grok AQ27-G2 message et protocole [relus](docs/reviews/2026-09-27-aq25-7c/grok-reviewed.md). Session Grok terminée, pas de nouvelle préparation à rejouer. Lint/build et 921 tests, QA nominale exécutée par Codex. Le diagnostic qualité ajoute `resizeError?: string | null` ; `pending` couvre l’attente GPU. L’avertissement est déjà intégré. Pas d’UI de VRAM libre ni de budget global à inventer : 384/768 Mio bornent seulement les cibles redimensionnables. [AQ25-7d](docs/contracts/render-allocation-aq25-7d.md) réalisé par Grok : `setHeadless`, textures fixes, buffers propres, refus du pic de cibles, pipelines sous scopes, swapchains 2D et 3D sous scopes sans taille comptée, puis buffers initiaux de Sim3D et croissance de capacité sous scopes, hors plafond 384/768. La grille `regrid` reste synchrone. Le pilote reste hors mesure. Prochains contrôles Grok d’interface seulement après une API utile validée.

**Sous-lots exécutés : AQ25-7a puis AQ25-7b.** [7a](docs/reviews/2026-09-27-aq25-7a/README.md) : Astra diagnostic/revue, Sol moteur et tests, Grok protocole QA relu ; lint/build, 902 tests et parcours nominal capture/resize/reprise. [7b](docs/reviews/2026-09-27-aq25-7b/README.md) : réservation GPU commune, fermeture terminale et publication protégée ; lint/build, **912 tests**, parcours nominal capture/bascule/resize/changement de mode par Codex. Le protocole Grok est réutilisé ; Grok n’a pas exécuté le navigateur. Suite alors réservée à Astra/Sol : transactions d’allocation et budgets mémoire, livrées ensuite par AQ25-7c pour les cibles redimensionnables ; qualification matérielle retardée/device loss toujours ouverte. Aucun job actif, ne pas relancer la préparation AQ27-G1. Consigne historique des bilans 7a/7b. Le statut resizeError et les missions AQ27-G3/G4 sont intégrés ; aucun job Grok actif pour ces lots. Suite réelle du lot 1, côté Astra/Sol : allocations fixes/hors écran, buffers physiques, pic entre renderers. Aucun nouveau moteur optique ou physique livré.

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

**Complément du 26 septembre :** A17-13 couvre maintenant toutes les options de la référence Simone. [Inventaire et lots RG26](docs/references/2026-09-25-simone-water/options-2026-09-26.md). Prochaine mission préparatoire Grok possible : RG26-0, dictionnaire et spécification UI des réglages déjà disponibles, sans modifier moteur, stockage ou valeurs par défaut. RG26-1 à RG26-8 suivent les dépendances de la roadmap ; aucun nouveau curseur branché sur une approximation non validée. Le présent ajout ne constitue pas un envoi de nouveaux fichiers à Grok.

**RG26-1a ensuite intégré :** Grok a reçu le seul contrat neuf de trois contrôles et livré HTML/bindings/protocole/tickets ; Codex a réalisé et validé le moteur. [Résultat, session et validation](docs/reviews/2026-09-26-rg26-1/README.md), [contrat stable](docs/contracts/reconstruction-rg26-1a.md). Ne pas refaire ces trois contrôles. La suite UI RG26-0/2/3/4 attend les contrats indiqués ; les tickets reçus ne prouvent pas leur exécution. Le socle de reconstruction restant et B25-2/B25-3 restent à Codex.

**Série suivante de quatre missions exécutée :** [RG26-0a et spécifications RG26-2/3/4](docs/reviews/2026-09-26-grok-chain/README.md). Dictionnaire partiel intégré dans l’app après relecture et QA ; matériau/écume-bulles/buse documentés seulement. Utiliser les fichiers `*-reviewed.md`, qui corrigent les erreurs des réponses JSON. Ne pas refaire la préparation ; prochaine étape utile : contrats moteurs manquants, puis UI Grok. Aucune mission encore active.

Lire les preuves de clôture ci-dessus et la roadmap avant de choisir un nouveau lot. G19-1/2, B25-4 et B25-6 sont livrés dans leur périmètre ; aucun rejeu automatique. Les tickets UI Verser préparés par Grok attendent une API physique validée, comme G19-3 attend AS19-3. Les lots AQ25 de rendu/physique restent sous leurs contrats. Préserver tous changements locaux. Utiliser Portly ; CPU et GPU séquentiels. Pas de p95 isolé, Actions, commit/push ou publication dans cette remise. Pas de nouvelle transmission de fichiers privés à Grok au-delà du paquet explicitement autorisé sans autorisation correspondante. Appliquer la répartition du 27 septembre : Astra ouvre les contrats difficiles, Sol réalise, Grok prend les missions faciles.
