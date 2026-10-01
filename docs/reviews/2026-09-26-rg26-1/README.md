# RG26-1a — premiers contrôles de reconstruction

Demande utilisateur : prendre le socle difficile et déléguer le reste à Grok. **Trois réglages intégrés**, bornés et raccordés au GPU : rayon relatif de lissage de profondeur, plafond de rayon en pixels internes et nombre de paires de lissage de l’épaisseur. [Contrat](../../contracts/reconstruction-rg26-1a.md).

## Répartition réelle

- Codex : contrat, uniformes WGSL, orchestration des passes, conservation au changement de renderer, reset graphique et validation.
- Grok : fragment HTML, bindings, protocole UI et quatre tickets suivants, à partir du seul [prompt de contrat neuf](grok-prompt.txt). Aucun fichier du dépôt joint. [Réponse relue](grok-response.json), [métadonnées](grok-metadata.json).
- Relecture : aides sorties des labels pour une structure HTML valide ; formule et détails H/V remplacés par des textes utilisateur ; formatters adaptés au code existant. L’aide des champs numériques reprend maintenant celle du curseur en plus de leur propre erreur.

Grok : `tmp_b6749e33`, exit 0, session `01a0db26-74fe-77d3-a17c-35c837206ffe`, `grok-4.7-build`, un tour. Aucun événement d’appel d’outil dans le flux. Les outils restent annoncés malgré `--tools ""` ; règle deny globale utilisée, sans revendication d’isolation OS. Le connecteur Playwright localhost:8932 ne répond toujours pas ; Grok n’a exécuté aucun test navigateur. Les pensées brutes et métadonnées opaques du flux ne sont pas archivées ici.

## Validation logicielle

Portly `tmp_3724671f`, **exit 0** : lint, build TypeScript/Vite, **896 tests / 125 fichiers**. Quatre tests ajoutés : défauts et non-finis, bornage du travail GPU, écriture des directions de profondeur sans changement du noyau d’épaisseur/curvature, aller-retour SSFR → billboards → hybride. Le journal local est `validation.log` (ignoré par la règle globale des logs).

## Vérification navigateur

Aperçu du bundle via Portly `tmp_db6a86b1`, origine de test `http://127.0.0.1:4297/?mode=3d`, navigateur intégré Codex. Aucun changement de bibliothèque personnelle. Un seul onglet local Water2D de test ; la référence de l’utilisateur n’a pas été modifiée.

| Parcours | Résultat observé |
| --- | --- |
| Démarrage hybride, ouverture Laboratoire / Rendu 3D | Rendu actif, 6 000 particules affichées ; valeurs 1 / 16 / 1 |
| Pause, Home sur les deux rayons, End sur épaisseur | 0,5 / 2 / 3 ; eau reste en pause à t=9,57 s ; image du bassin visible |
| Hybride → billboards → SSFR | Contrôles masqués en billboards, valeurs 0,5 / 2 / 3 conservées au retour ; temps en pause inchangé |
| Recharge, puis lecture après chargement terminé | 0,5 / 2 / 3 restaurés ; une lecture immédiate pendant le chargement montrait les valeurs HTML, ce n’était pas le résultat restauré |
| Réinitialiser Rendu 3D | 1 / 16 / 1 rétablis |
| Home sur épaisseur puis recharge après enregistrement | 0 conservé, contrôle et champ numérique cohérents |
| 320×568, Tab et flèche gauche | Pas 0,05 observé (1 → 0,95), focus visible et défilement interne ; aucune largeur de page excédant le viewport |
| Description du champ numérique d’épaisseur | `h_thicknessBlur h_reconstructionSave o_thicknessBlur-num-err` |
| Console warn/error | Aucune entrée relevée après les changements puis après recharge |

Captures affichées et inspectées dans la conversation : bassin en pause et panneau au bureau, puis aides/focus/défilement à 320 px. Elles ne sont pas archivées comme fichiers image dans ce dossier. Le viewport a été restauré, l’onglet local fermé. Aperçu arrêté volontairement : stop puis wait, exit 143 SIGTERM ; aucun autre projet arrêté.

## Limites et prochain travail

Ce lot livre les commandes et leur premier socle GPU, **pas une amélioration visuelle certifiée de tous les cas**. B25-2/B25-3 restent ouverts. Pas d’A/B image chiffré, de campagne physique, de p95, de certification multi-GPU, de test lecteur d’écran réel, de test mobile tactile ou de parité complète des modes. Le protocole compact ne remplace pas toute la matrice G19.

Le filtre d’épaisseur reste celui du champ additif de secours ; les nappes/gouttes doivent faire l’objet du prochain A/B avant nouvelle formule. Reste de RG26-1 : étirement selon vitesse, support de densité, filtrage plus avancé et qualification des raccords. Les tickets Grok suivants sont préparés, pas exécutés : dictionnaire, matériau, écume/bulles, buse. Pas de commit/push ni déploiement dans cette passe.

SHA-256 du build : `79004970941de3c92c7bd6bba5f6d1b8ad6d663b0fb91b5c72c32c45eb2bf3a8` (`dist/index.html`).
