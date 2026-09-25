# G19-1 — vérification navigateur, reprise du 25 septembre

**LIVRÉ dans le périmètre UI — dernier cas temporel validé par le sélecteur natif.** Build de départ : `main3d-C1cd-9ES.js`, empreinte SHA-256 `21be81ebf24988bad5413a8abfae04a8f24d0968c5aa3a016e84f71e35cd3875`. Origine dédiée `http://127.0.0.1:4296`. La première tentative et son blocage WebGPU sont conservés plus bas ; ils ne décrivent plus l'état actuel de Chrome.

Inventaire de qualification : copie → Annuler dans les trois modes ; Recentrer en 2D ; remplacement succès → succès et succès → erreur d'import ; changement de mode avec message présent ; commandes utilisables ensuite. Observer `sceneFileStatus`, `actionStatus`, `libraryStatus` avant et après expiration ; captures à 1280×720 et 390×844. Vérifier console et géométrie des surfaces concernées. Les parcours clavier/zoom étendus appartiennent à G19-2. Aucune qualification physique, performance ou lecteur d'écran réel n'est revendiquée.

Les fichiers locaux d'import invalides seront créés uniquement pour ce test. La bibliothèque sur cette origine est une bibliothèque de test ; les scènes personnelles ne sont pas utilisées.

## Reprise Chrome fonctionnelle

Après le signalement utilisateur, reprise avec `portly status`, preview `tmp_b7c14035`, sonde `tmp_5236aeb2`. La sonde passe dans Chrome : adaptateur Apple / Metal 3, device, soumission et lecture de la valeur 42 réussis ([JSON](gpu-probe-chrome.json)). La description précise du modèle GPU n'est pas fournie ; ce n'est pas une qualification matérielle. Le navigateur intégré n'a pas été retesté.

Les vraies commandes de l'app ont produit les relevés de [ui-chrome.json](ui-chrome.json), sans import direct de modules ni simulation des messages. La bibliothèque de test était vide au départ ; neuf copies/duplications de test sont présentes à la fin. La bibliothèque personnelle n'est pas utilisée.

| Cas | Bureau 1280 × 720 | Compact 390 × 844 |
| --- | --- | --- |
| 2D : ajouter une balle → copie → Annuler avant 4 s | Réussi | Réussi |
| Bassin 3D : modifier la densité → copie → Annuler avant 4 s | Réussi | Réussi |
| Eau + objets : modifier la densité → copie → Annuler avant 4 s | Réussi | Réussi |

Dans les six cas, le toast et le statut bibliothèque expirent, tandis que `Action annulée.` reste dans la région live. En 2D, copie → Recentrer conserve également `Vue recentrée.` après expiration. Renommer → Dupliquer : la deuxième confirmation survit à l'échéance de la première, puis expire à sa propre échéance.

L'import du [fichier invalide de test](invalid-scene.json) produit une erreur persistante, avec le même nombre d'objets avant/après. Les bascules de mode effacent les trois surfaces de message ; une confirmation encore active est également invalidée sur le build final, et Pause fonctionne dans le nouveau mode. Consoles Chrome sans erreur enregistrée : [avant correctif](console-chrome.json), [après](console-final.json).

**Historique du blocage, levé par la reprise native ci-dessous : succès → erreur d'import avant les 4 secondes.** Le sélecteur de fichiers automatisé a pris environ 27 s puis 127 s entre le succès et le retour d'import : le succès était déjà expiré. Ces essais prouvent la persistance de l'erreur, mais pas son remplacement d'une confirmation encore active. Ne pas clôturer ce cas avec les seules assertions unitaires. Les délais de l'app n'ont pas été augmentés. Le premier essai de menu compact a aussi ciblé un menu fermé ; il a été corrigé dans le parcours, sans patch produit.

## B25-5 — débordement horizontal de l'aide, corrigé

Sur petit écran avec inspecteur ouvert, la règle de bureau à deux sélecteurs d'identifiant primait sur celle du panneau compact. À 390 px, le HUD commençait à x=280 et finissait à x=550 ([mesure avant](hud-before.json)). La règle mobile reprend désormais le sélecteur de même priorité, plus tard dans la feuille CSS. Changement borné à une ligne d'`index.html`, aucun calcul physique modifié.

![Aide avant correction](captures/09-hud-before.png)

![Aide après correction à 390 pixels](captures/10-hud-fixed-390.png)

Après : x=8…278 à 390 px et x=8…208 à 320 px ; inspecteur fermé à 320 px : x=60…260. Le placement de bureau reste x=280…565. [Mesures après](hud-after.json). À 320 × 568, le grand panneau Objets peut toujours recouvrir verticalement le HUD ; le correctif ne qualifie que le débordement horizontal et la lisibilité à 390 px. Cette limite rejoint la revue G19-2 des petits écrans, toujours ouverte avec clavier/zoom 200 %.

Validation via `tmp_e49af60c` : lint, build, puis **892/892 tests, 124 fichiers**, exit 0. [Lint](lint.log), [build](build.log), [tests](tests.log). Les pages GPU ont été fermées avant cette validation CPU et rouvertes ensuite sur le nouveau build. Le parcours de messages antérieur au patch reste une preuve datée ; le build final a reçu le rejeu de géométrie et de bascule de mode.

Empreintes du correctif validé :

```text
a3bf1ef39ae4e5435c8b1c67c8033246f9a1207da32ad5a90eeec58f81503755  index.html
cbdb2db7bcb7289ab4e7ef581b90ccbe2ff945961f43a04896cded17edcb96b6  dist/index.html
```

Les onglets créés pour cette reprise sont fermés et le viewport réinitialisé. G19-1 reste partiel pour le seul cas temporel ci-dessus ; G19-2 et B25-4 restent à faire. Aucun commit, push, déploiement ou arrêt d'autre projet.

## Historique — première passe dans le navigateur intégré

Le démarrage 2D reste sur le message de chargement. Un passage en Bassin 3D a permis de voir la scène déclarée avec un objet et de la mettre en pause. Les changements suivants 2D → 3D ont ensuite abouti à une interruption de l'affichage. Une page neuve ouverte directement avec `?mode=3d` reproduit le problème ; le diagnostic DOM contient `R3D_OK`, puis `BOOT_REJECT: GPU timeout`. Le serveur répond HTTP 200 pour le bundle ; la console capturée ne fournit pas d'erreur supplémentaire. [Relevés DOM](ui.json), [console](console.json).

![Interruption GPU sur une page 3D neuve](captures/02-gpu-timeout.png)

Le test des messages de copie/Annuler n'a donc pas été atteint. Ni le succès de G19-1, ni G19-2, ni B25-4 ne sont revendiqués. Aucune nouvelle copie ou import n'a été réalisé. La fermeture de la page retire la simulation de cette campagne.

## Isolation hors Water2D

Trois pistes ont été considérées : file GPU du navigateur bloquée, charge d'autres applications, défaut propre au démarrage Water2D. La sonde [gpu-probe.html](gpu-probe.html), servie seule sur le port 4297 après fermeture de la simulation, teste un device sans options particulières, puis une écriture/copie/lecture de quatre octets. Aucun shader ou solveur Water2D n'y est utilisé.

Résultat du 25 septembre à 09:47:51 UTC : adaptateur identifié `vendor: apple`, `architecture: metal-3`, description et device non renseignés. **`requestDevice()` ne répond pas dans les dix secondes** ; la sonde échoue au stade `device`, avant les opérations de file et de lecture. [Résultat JSON](gpu-probe-result.json). La durée est un diagnostic de cette sonde, pas un nouveau seuil de l'app.

![Timeout de création du device hors de l'app](captures/03-probe-device-timeout.png)

Ce résultat établit que le blocage survient aussi sans Water2D. Il ne distingue pas un problème de navigateur, de pilote ou de ressources partagées, et ne prouve pas l'absence de défaut applicatif. Aucun arrêt d'autre projet, changement de seuil, forçage de GPU logiciel ni nouveau défaut physique n'est proposé sur cette seule observation.

Pour rejouer : servir ce dossier avec `portly temp 'python3 -m http.server 4297 --bind 127.0.0.1' --path /Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-19-g19-1 --timeout 30m`, ouvrir `/gpu-probe.html`, puis cliquer « Tester la file GPU ». Reprendre le parcours G19 uniquement après réussite de cette sonde dans un navigateur fonctionnel. Un redémarrage de l'environnement navigateur est une piste de récupération, pas une correction validée ; Codex et les autres projets n'ont pas été redémarrés automatiquement.

Les onglets Water2D et la sonde intégrée ont été fermés, la taille de viewport restaurée et les previews `tmp_008c9bfd` / `tmp_e613e240` arrêtés volontairement (SIGTERM, exit 143). Une comparaison Chrome a ensuite été tentée avec la même sonde, via le preview `tmp_2d9503d3` : l'ouverture automatisée a dépassé son délai sans produire d'onglet identifié sur l'URL de la sonde. **Aucun résultat WebGPU Chrome n'est disponible**. Ce dernier preview a également été arrêté volontairement. Aucun onglet utilisateur n'a été fermé. Le diagnostic ne constitue pas une qualification matérielle ou de performance.

## Clôture du cas temporel — sélecteur natif Chrome

Reprise via Portly `tmp_f172e412`, même origine de test et bundle `main-D4EySIGF.js`. Le sélecteur macOS a été préparé sur le JSON invalide du dossier ; aucun outil d’injection ni délai produit modifié. Un premier essai de sélection par clic sur le texte n’activait pas Ouvrir ; cet essai n’est pas compté comme réussi. Le chemin natif Cmd+Maj+G → chemin exact → Retour → Ouvrir a ensuite fonctionné.

Le vrai bouton Renommer publie « Scène renommée. », puis le vrai import publie « Fichier de scène incomplet. La scène actuelle n’a pas changé. » en **2 457 ms** après le début du relevé de succès. L’appel comprenant préparation du renommage et import a duré environ 2,6 s, inférieur aux 4 s. L’erreur reste identique sur toast, live et bibliothèque **16 865 ms** après le relevé initial ; les deux objets restent présents. [Chronologie native](import-before-expiry-native.json), [capture inspectée](captures/13-native-import-error.png).

Le cas restant est donc validé. Cela clôt G19-1 dans le périmètre UI documenté, sans qualification matérielle, physique ou lecteur d’écran réel. Les anciens échecs de latence sont conservés comme historique, pas comme portes encore ouvertes.
