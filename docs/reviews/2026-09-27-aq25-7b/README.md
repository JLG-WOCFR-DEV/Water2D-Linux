# AQ25-7b — Synchronisation de la session GPU 3D

27 septembre 2026. Suite du premier chantier de la roadmap IA/effort. [Contrat Astra](../../contracts/gpu-session-aq25-7b.md). Les résultats de validation sont consignés ci-dessous ; ce lot ne constitue pas une qualification matérielle ni la fin de tous les budgets AQ25-7.

## Répartition et correctif

Astra, effort élevé, a établi le contrat et effectué la revue statique. Sol, effort élevé, a implémenté le contrôleur et l’intégration ; le parent assure relecture, validation Portly et navigateur. Le protocole nominal Grok [déjà relu pour 7a](../2026-09-27-aq25-7a/grok-qa-reviewed.md) est réutilisé et complété par les bascules de renderer ; pas de nouvelle mission UI redondante.

Le nouveau `GpuExclusive3D` réserve synchroniquement un propriétaire, ordonne les attentes et lie chaque libération à son token. Capture/readback, frame, remplacement, resize et croissance/rebind partagent ce contrôleur. La capture conserve un délai d’acquisition de quatre secondes : expirer n’interrompt pas le propriétaire actif et ne permet pas une exécution tardive.

Le host ferme définitivement la session sur abort, démontage, device loss ou timeout GPU. Les opérations actives recontrôlent leur validité après les attentes avant rendu/publication. Le candidat heightfield abandonné est détruit ; le remplacement vérifie le signal après l’attente de queue ; `Sim3D.growCapacity` accepte un signal optionnel et protège allocation/publication avec nettoyage du candidat.

La réinitialisation explicite après croissance reste sous propriété jusqu’au rebind et à la mutation finale. Les callbacks UI et erreurs de capture d’une ancienne session sont ignorés. Les réglages d’auto-qualité, physique et format de scène restent inchangés ; acquis 7a et RG26-1a préservés.

## Validation

- Première passe `tmp_667c2c71` : lint réussi ; build en échec TS2345 dans le nouveau test de remplacement, promesse `void` incompatible avec la signature WebGPU `Promise<undefined>`. Aucune suite exécutée après cet échec. Le double est corrigé sans changement d’assertion ni timeout.
- Deuxième passe `tmp_3d27ca21` : lint en échec `prefer-const` dans le nouveau test de resize, corrigé.
- Troisième passe `tmp_837690cb` : lint/build réussis, 911 tests réussis sur 912. L’ancienne vérification textuelle de `sceneLibrary.test.ts` attendait encore `withGpuFrameLock` en 3D ; elle référence maintenant la réservation de capture. L’ordre réel readback/bascule est vérifié par les nouveaux tests comportementaux, sans assouplissement des assertions numériques.

Cas logiciels ajoutés : FIFO et double capture au même microtour, expiration sans démarrage tardif, fermeture terminale et ancien propriétaire, waiter annulé, readback réel différé jusqu’à destruction du buffer, renderer différé publié avant capture en attente, rejet de readback suivi du dernier resize, abort pendant attente de queue et pendant copie de croissance.

**Passe finale `tmp_4f1da9af`, exit 0 : lint, build et 912 tests / 128 fichiers.** [Journal Portly](validation.log). Aucun timeout relevé pour rendre les tests passants. `git diff --check` propre.

## Parcours navigateur nominal

Après le CPU, preview Portly `tmp_c5f0b997` sur `http://127.0.0.1:4303/?mode=3d&preset=low`, navigateur intégré Codex. Origine de test avec bibliothèque initialement vide. Ce parcours utilise les commandes réelles, sans injection ni délai GPU artificiel.

1. Hybride, un canard, 3000 particules au HUD. Pause à `t=3.55s`. Ajout « AQ27b — capture avant bascule » : confirmation et miniature visible du bassin.
2. Laboratoire → Renderer → SSFR : valeur sélectionnée et URL `renderer=ssfr`, toujours 3000 particules et pause à `3.55s`.
3. Image du bassin : message **« Image PNG enregistrée. 1280×720. »**. L’attente automatisée de l’événement download a expiré ; un clic direct a ensuite produit le message de succès. Le fichier téléchargé n’a pas été ouvert ni archivé : preuve de réussite du chemin applicatif, pas de vérification indépendante du fichier.
4. Retour Hybride : sélection et URL `renderer=hybrid`, compte et temps inchangés. Capturer : même message de succès PNG.
5. Reprise, puis resize à 980×660 et pause : temps `19.28s`, résolution interne **784×528**, 3000 particules. Capture d’écran inspectée : bassin, eau et canard présents. Les captures d’écran ont été inspectées dans l’outil, non archivées comme fichiers.
6. Viewport restauré, mode 2D puis retour Bassin 3D : chargements terminés, nouvelle session utilisable, pause à `7.38s`, résolution **1024×576**, 3000 particules. Console warn/error vide après le parcours.

Onglet temporaire fermé et preview arrêté volontairement après QA. Ce parcours ne mesure pas les performances et n’identifie pas une nouvelle famille GPU ; les autres projets restent actifs. La croissance et l’abandon retardé sont couverts par doubles logiciels, pas exercés sur matériel dans ce parcours.

## Empreintes SHA-256

| Fichier | Empreinte |
| --- | --- |
| `dist/index.html` | `8205a11cbb925fc71bede22ec1d1f87e6ab6bfee9b959363d24ebee60c2e9645` |
| `src/main3d.ts` | `6f18b00a40b2b851d815d2ae705ecf0ca669e201b348dde965132bf66a583a5c` |
| `src/gpuExclusive3d.ts` | `b281ef7118e211ae94e1d59029c3eb6554821caed4d1cc51d4d75bdc7042f439` |
| `src/fluidRenderer3d.ts` | `3902996b22bb636af648743a4617e0b19b83286a0a86157d59d288c1cdf7de53` |
| `src/sim3d.ts` | `570bdcf2275f2f981d956c33fb8660e0c0216790afd82972e2a42b4be855532d` |

## Limites conservées

Les tests utilisent le vrai contrôleur et les fonctions de remplacement/croissance/readback avec des doubles GPU. Ils ne prouvent pas une perte physique de device, les comportements de tous les pilotes ou une course retardée imposée dans le navigateur. Les transactions d’allocation générales, le pic mémoire de transition et les budgets futurs photons/volume restent la prochaine partie du lot 1. Les p95 isolés demeurent reportés. Aucun déploiement, changement de solveur, de population automatique ou de timeout pour compenser une charge concurrente.
