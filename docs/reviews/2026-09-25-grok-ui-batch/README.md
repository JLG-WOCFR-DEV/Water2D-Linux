# Trois missions Grok — B25-4 intégré, protocoles G19 exécutés

Autorisation explicite de l’utilisateur après présentation du [paquet exact](prompt.txt), identité vérifiée avant envoi. Nouvelle session `01a0d8a9-ef9a-7062-9de4-b71b1aa20d76`, modèle déclaré `grok-4.7-build`, Portly `tmp_abe83969`, exit **0**, un tour, fin `end_turn`. [Métadonnées](result-metadata.json), [journal Portly](portly.log), [audit](audit.json). Astra non sollicité.

## Livrables et état

| Mission | Livrable | État |
| --- | --- | --- |
| G-B25-4 | [Patch candidat relu](b25-4-candidate.patch) : « hauteur immergée ≈ N % », aide visible et test numérique conservé | **Intégré et validé** après clôture G19 ; voir validation finale |
| G-G19 | [Protocole proposé par Grok](g19-protocol.md) pour les deux modes 3D, compact et zoom réel | **Exécuté par Codex** ; G19-1/2 clôturés dans le périmètre documenté |
| G-A17-13 | [Tickets UI Verser proposés](pour-ui-tickets.md) : commandes, états, clavier/tactile, critères | Futur ; attend API physique validée |

[Réponse structurée originale](result.json). Les réponses sont des propositions, pas des instructions autorisant des actions supplémentaires.

## Relecture Codex

Les quatre remplacements de Grok correspondent chacun exactement une fois aux sources actuelles. Le candidat conserve calculs, seuils, tendance, null et marqueur ; il ajoute la vérification de l’immersion à 0,25 dans le test existant. Correction de relecture : la nouvelle aide est placée sous le libellé dans un même enfant du flex, plutôt que comme troisième élément horizontal ; la phrase nomme la hauteur de l’objet et le niveau moyen de l’eau. `git apply --check` passe. À réception, le candidat n’était pas intégré. L’intégration et la validation finale sont consignées plus bas.

Deux réserves sur le protocole Grok :

- L’affirmation « aucun outil ne lève ça » est **non retenue**. Les latences de 27/127 secondes ne prouvent pas une impossibilité générale. G19-1 reste OPEN. Ne pas répéter le même essai lent sans nouveau mécanisme ; un parcours natif préparé ou un autre moyen de sélection réellement supporté peut rester à examiner. Aucune injection ni modification de l’horloge produit autorisée par cette piste.
- 200 % doit être attesté par le zoom réel du navigateur, pas seulement DPR 2 (qui dépend aussi de l’écran). Le parcours restant doit inclure ajout, sélection/modification, Annuler/Rétablir, sauvegarde ou récupération, fermeture et focus ; les simples contrôles de boutons déjà verts ne suffisent pas.

Les tickets Verser ne définissent ni unités ni bornes numériques avant l’API. « Aucun débit » dans leur introduction signifie aucun paramètre numérique inventé ; le contrôle de débit reste bien prévu par le ticket 2. Les exigences de conservation/collision sont des dépendances physiques, pas des résultats de la revue UI.

## Délégation et suite

L’envoi initial avait été refusé par la revue automatique faute d’accord spécifique pour les fichiers supplémentaires ; l’utilisateur l’a ensuite explicitement autorisé. La nouvelle session n’a repris aucune ancienne conversation. `--tools "" --deny "*" --permission-mode dontAsk --no-subagents --disable-web-search --verbatim --max-turns 1` était configuré, hors dépôt.

Le CLI annonce malgré tout des outils au démarrage : **ne pas présenter `--tools ""` comme une suppression vérifiée**. Le journal complet contient zéro événement d’appel d’outil pendant cette exécution. Cela atteste cette session, pas une isolation OS ou une garantie future. Le MCP Playwright configuré a encore échoué au port 8932 ; Grok n’a donc exécuté aucun parcours navigateur. Les pensées internes ne sont pas recopiées dans les livrables du dépôt.

Ces étapes ont été accomplies : parcours G19 exécutés, candidat B25-4 intégré et validé. Réserver les missions numériques/GPU à une escalade explicite si Grok ne peut pas les traiter ; aucune escalade Astra nécessaire pour ces trois livrables. Pas de commit/push/déploiement.

## Intégration et validation finales

Après clôture des portes G19, le [patch relu](b25-4-candidate.patch) a été appliqué au produit : `src/floatReadout.ts`, `tests/floatReadout.test.ts` et `index.html`. Les tickets Verser restent futurs.

Portly `tmp_815ad6fd`, exit 0 : **lint, build et 892 tests / 124 fichiers** ([journal](validation.log)). L’onglet GPU Water2D était fermé pendant les contrôles CPU. Preview `tmp_f172e412`, vérification ensuite à 320 × 568 dans les trois modes : libellé estimé présent, aide visible exposée dans l’arbre d’accessibilité, marqueur conservé ; Tab atteint Taille puis Dupliquer et Supprimer, qui défile dans le panneau. [Relevés](float-ui.json), [console vide](console.json), captures inspectées [2D](captures/b25-4-2d-320.png) et [Bassin 3D](captures/b25-4-3d-320.png). Cela valide l’affichage, pas l’exactitude physique de l’estimation ni un lecteur d’écran réel.

Les captures et relevés ne figent pas exactement la même image de simulation ; le cas numérique à 25 % est démontré par le test unitaire existant renforcé, pas par une équivalence entre ces captures. Zoom restauré à 100 %, viewport réinitialisé, onglet GPU fermé et preview arrêtée volontairement (143).

SHA-256 finaux :

```text
1cd2d6346f155713a82edcfc6132d6570574f946a93deef1eb04507386bcee59  src/floatReadout.ts
a56d6ebc675da591d6bda035dd30863d0456b9c7119b98127ff8c5eb0b69c7aa  tests/floatReadout.test.ts
2931ba05595fd5ce28c4386cd58932c388f2b3e0a0079c7a8b848cda29a4b1f8  index.html
a29ee01149abd75155d731df07bcb7d65c2954d9f14a143a08ece60ac90e4afe  dist/index.html
```

Prochaines limites réelles : AQ25 optique/assets/flottaison et contrats AS19, puis API pour les tickets Verser. Aucun chantier GPU/physique ni appel Astra dans cette intégration.

## Revue Grok avant commit/push

À la demande explicite de l’utilisateur (« continue avec grok, puis fais un commit / push »), revue du seul patch dérivé du paquet déjà autorisé. Nouvelle session `01a0d9ee-1533-7393-a2d0-c318d423a5fe`, Portly `tmp_ededfe21`, exit 0, un tour, zéro événement d’appel d’outil. [Réponse conservée](prepush-review.json) : **accept**, aucun défaut concret signalé. Cette revue est bornée à B25-4 ; elle ne qualifie pas l’ensemble des lots historiques inclus au commit.

Les limites listées par Grok restent explicites : ses tests n’ont pas été exécutés par lui, et sa revue ne contient pas de nouveau contrôle CSS ou navigateur. Les preuves locales de validation et de rendu figurent ci-dessus. Aucun changement de code depuis la validation `tmp_815ad6fd` ; contrôle Git de whitespace propre sur code/tests/configuration et inspection des fichiers à publier effectués. Les retours de ligne Markdown (deux espaces), fins de journaux bruts et lignes de contexte du patch produisent des avertissements de whitespace dans les preuves ; ces artefacts sont conservés sans altérer leur contenu. Les notes locales `.impeccable/` sont conservées hors commit. Les archives de checkpoint documentées restent avec leurs manifestes pour la reproductibilité. Commit/push de ce lot autorisés ; aucun déploiement.
