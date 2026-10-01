# Série de quatre missions Grok — 26 septembre

À la demande « continue à envoyer à Grok, tu peux enchaîner plusieurs missions », quatre missions ont été exécutées successivement, récupérées via Portly et relues. **Une amélioration UI intégrée, trois spécifications futures préparées.** Aucun moteur supplémentaire ni API fictive branchée.

| Mission | Job / résultat | Livrable et statut |
| --- | --- | --- |
| RG26-0a — Dictionnaire des réglages existants | `tmp_8134c375`, exit 0, 43 s | [Réponse](01-response.json) ; 13 libellés clarifiés et 5 aides partagées intégrés dans `index.html`, après correction |
| RG26-2 — Matériau | `tmp_21e98baa`, exit 0, 103 s | [Réponse](02-response.json), [spécification corrigée](material-reviewed.md) ; préparation, APIs restantes requises |
| RG26-3 — Écume et bulles | `tmp_47124a5b`, exit 0, 60 s | [Réponse](03-response.json), [spécification corrigée](foam-reviewed.md) ; 13 options couvertes, préparation uniquement |
| RG26-4 — Buse | `tmp_11618315`, exit 0, 63 s | [Réponse](04-response.json), [spécification corrigée](pour-reviewed.md) ; pose XYZ, rotation XYZ, jet et états, préparation uniquement |

## Transmission et traçabilité

Chaque mission est partie d’un **contrat neuf rédigé pour la délégation**, sans fichier source du dépôt joint. Prompts exacts : [1](01-prompt.txt), [2](02-prompt.txt), [3](03-prompt.txt), [4](04-prompt.txt). Les IDs de contrôles et comportements nécessaires sont décrits dans ces briefs. Répertoire de travail distinct du dépôt, sessions neuves, aucun ancien contexte Grok repris.

Métadonnées : [1](01-metadata.json), [2](02-metadata.json), [3](03-metadata.json), [4](04-metadata.json). Chaque session utilise `grok-4.7-build`, un tour, et le flux ne contient aucun événement d’appel d’outil. `--tools "" --deny "*" --permission-mode dontAsk --no-subagents --disable-web-search --verbatim` configurés. Les outils restent annoncés au démarrage ; aucune isolation OS revendiquée. Le MCP Playwright au port 8932 ne répond toujours pas : **Grok n’a pas réalisé de QA navigateur**. Seuls ses textes de réponse et les métadonnées utiles sont archivés, pas les pensées ni les champs opaques du flux.

## Relecture et intégration du dictionnaire

Le premier livrable conservait trop de jargon dans les libellés. Adaptations relues : Narrow-range → Tolérance de profondeur ; sigma → Absorption par canal ; Beer-Lambert → Atténuation avec l’épaisseur ; Adhérence aux parois → Raccord eau/paroi. Les autres changements précisent reflets selon l’angle, couleur du volume, épaisseur optique, indice de réfraction et rayon visuel.

Les aides « 0 éteint tout » n’ont pas été reprises comme garanties universelles : certains trajets gardent leurs bornes propres. Les cinq aides intégrées expliquent angle/IOR, absorption RGB, rayon visuel, tolérance de profondeur et raccord eau/paroi. `aria-describedby` les relie aux curseurs et, grâce au mécanisme livré dans RG26-1a, aux champs numériques. Bornes, valeurs, IDs, calculs et persistance inchangés dans cette mission. Le texte général ne promet plus que chaque vue diagnostic isole exactement un curseur.

Les autres livrables ont exigé des corrections : disponibilité erronée d’un sélecteur de couleur, confusion réflexion/spéculaire, commandes inertes à ne pas afficher, populations whitewater à ne pas dupliquer, arrêt de buse à ne jamais supposer. Les trois documents relus prévalent sur les propositions JSON et ne définissent pas les contrats GPU.

## Vérification du changement produit

- `npm run build` via `tmp_6cadecef` : **exit 0** (TypeScript et Vite). Modification produit de cette passe limitée aux libellés/aides HTML ; la preuve de **896 tests** appartient au socle RG26-1a précédent, suite non rejouée inutilement ici.
- Aperçu `tmp_29670832`, origine isolée `http://127.0.0.1:4298/?mode=3d`, navigateur intégré Codex : panneau Laboratoire ouvert, rendu hybride actif puis pause. Nouveaux noms retrouvés dans l’arbre accessible.
- À **320×568**, Tab depuis le champ Tolérance atteint le rayon suivant, focus visible et défilement interne ; capture affichée et inspectée dans la conversation. Aucun débordement horizontal de page. Image non archivée comme fichier.
- Aides vérifiées sur quatre contrôles représentatifs : `o_ssfrF`, `o_ssfrSigR`, `o_ssfrRange`, `o_ssfrWall`. Les champs numériques portent l’ID d’aide **et** leur ID d’erreur. Console warn/error vide au relevé final.
- Viewport restauré, onglet de test fermé ; aperçu arrêté volontairement (stop puis wait, exit 143). Aucun autre projet arrêté. Aucun test humain, lecteur d’écran réel, qualification GPU étendue ou campagne physique déclaré.

SHA-256 : `72e4c414a4b3287e99bfccf640039b466a3f13f609257146c8106e9e120e2a4e` (`dist/index.html`), `27afda3a61abc6fd2a9021fdcaadc7fbe2236d2a3c862d0ceb819d7ff674c2db` (`index.html`).

## Prochaine reprise

Grok peut poursuivre les lots UI sur les API effectivement validées. Pour RG26-2/3/4, Codex doit maintenant fournir les contrats manquants listés dans les spécifications relues. RG26-0 est partiel : cette passe couvre 15 entrées optiques/reconstruction, pas tout le catalogue de la référence. RG26-1a reste acquis, B25-2/B25-3 et les autres chantiers moteur restent ouverts. Les quatre jobs sont terminés ; aucune mission ne tourne encore en arrière-plan. Aucun commit/push ni déploiement dans cette passe.
