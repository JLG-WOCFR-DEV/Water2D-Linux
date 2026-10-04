# Water2D — handoff de finition UX à Grok

**Prêt pour remise. Premier ticket : G16.** Préparé à la demande de Jérôme le 12 septembre 2026. Codex a codé et validé les préalables complexes D1/D2 avant ce handoff. Le présent fichier ne lance pas un agent Grok et ne déclare ni la refonte UI ni G15/C8 terminés.

## Référence exacte

```text
Dossier : /Volumes/Dev/Code/Water2D-Linux
Base Git : cabb1ad6a078c2e20a0c44ad0506b7e6ce1977c4
État remis : HEAD + modifications locales + nouveaux fichiers du checkpoint
Manifeste : docs/reviews/2026-09-12-handoff/checkpoint-manifest.json
Patch suivi : docs/reviews/2026-09-12-handoff/checkpoint.patch.gz
Nouveaux fichiers et preuves : docs/reviews/2026-09-12-handoff/checkpoint-new-files.tar.gz
Bundle de référence : docs/reviews/2026-09-12-handoff/checkpoint-dist.tar.gz
Vérification : node docs/reviews/2026-09-12-handoff/verify-checkpoint.mjs
Premier ticket : G16
Séquence : G16 → G17 → G18 → G19 → G20 → G21 → G15 → retour Codex C8
```

**Dans le dossier actuel, tout est déjà appliqué : ne pas réappliquer le patch.** Le manifeste contient les empreintes des fichiers attendus et celles des archives. Les modifications préexistantes de roadmap, AGENTS, qualification G14 et le bilan/dépendances font partie de la référence ; les préserver. Ne pas démarrer du seul HEAD.

Sur un autre checkout de la base exacte : vérifier les empreintes des trois archives depuis le manifeste, décompresser/appliquer le patch suivi avec `git apply`, puis extraire les nouveaux fichiers à la racine du projet et le bundle à la racine (`dist/`). Copier également le manifeste et les trois archives dans `docs/reviews/2026-09-12-handoff/`, puis exécuter le vérificateur via Portly. Les archives ont été reconstruites sur la base Git puis comparées fichier par fichier ; le résultat est enregistré dans le manifeste. Les logs ne sont pas suivis par Git, mais ceux de cette préparation sont inclus dans l’archive de preuves.

## Lire seulement ce qui sert au lot

1. `AGENTS.md`, puis `PLAN-CODEX-GROK-2026-09-12.md` et le ticket actif.
2. `docs/contracts/library-capture-2026-09-12.md` : contrat backend déjà implémenté, erreurs et limites.
3. `docs/contracts/ui-settings-v1.md`, `ui-controls-v1.md` et `scene-c6-v1.md` pour les contrôles conservés et la sémantique de scène.
4. `docs/reviews/2026-09-12-handoff/README.md`, manifeste et captures ; puis les F1–F9 de `BILAN-2026-09-12.md` et la comparaison concurrentielle liée.

Les anciens plans et handoffs restent historiques. Ne pas reprendre G0 ou rejouer H1/H2. G15 garde son numéro et arrive après les corrections UX pour vérifier l’état final.

## Déjà codé par Codex

- **D0 — dépendances :** versions et lockfile du bilan inclus. Node 22.23.2 ; Vite 8 / Vitest 5 / TypeScript 6 / ESLint 10 / Playwright 1.63. TypeScript reste 6.0 pour compatibilité des peers.
- **D1 — F3 :** bibliothèque à écriture unique, migration v1→v2 à la mutation réussie, conservation après refus, message lorsque le stockage est indisponible, refus de restauration en conflit. Les erreurs sont branchées dans `sceneLibraryBar.ts`.
- **D2 — F8 :** buffer de capture détruit sur tous les chemins couverts ; copie CPU détachée avant libération. Le readback est protégé par tests de panne et capture matérielle.

Preuves : **779/779 tests, 106 fichiers, suite sérielle ; lint et build réussis.** Chromium 153 / adaptateur `apple`, `metal-3` : trois modes démarrés et mis en pause ; sauvegarde avec miniature, quota injecté sur renommage/suppression sans altération, rétablissement, refus d’accès au stockage expliqué, conservation au rechargement, vraie sortie PNG 1280×720. Détails et limites dans le README de validation.

Les timeouts du bilan antérieur sont conservés comme résultats historiques. Ce passage CPU est vert, sans changement de seuils ; il n’efface pas les cas GPU rouges historiques G14. Le warning Vite concernant un futur `configLoader: native` et l’import JSON de `vite.config.ts` est documenté pour G15 ; aucun avertissement n’est masqué par variable d’environnement.

## Frontières

Grok peut modifier `index.html`, les styles, la présentation de `panel.ts`, `sceneLibraryBar.ts`, menus, inspecteur, aide, accueil, messages et tests UI. Dans `main.ts`, `main3d.ts` et `boot.ts`, seuls les branchements UI/clavier nécessaires au ticket sont ouverts. Préserver les IDs, ou migrer tous leurs consommateurs avec preuve.

Codex conserve : `sceneLibrary.ts`, `frameCapture.ts`, schémas et migrations, `sim*`, shaders/WGSL, renderers, optique/contact, ressources et synchronisation GPU, horloges, gestes physiques, `autoQuality3d.ts`, `frameMetrics.ts`, valeurs de `visualQuality.ts`, oracles et seuils. Ne pas réécrire le stockage pour ajouter une sauvegarde implicite. Ne pas augmenter un délai de test, diminuer une assertion ou changer une population pour obtenir du vert.

La performance isolée est déjà reportée par décision utilisateur ; aucune nouvelle approbation n’est nécessaire pour poursuivre les lots UI indépendants. Ne pas lancer de campagne longue sous charge dans l’espoir de lever ce point.

## Exécution et validation

Commencer par `portly status`. Réutiliser seulement un serveur Water2D sain ; le preview de préparation a été arrêté. Node local : `/Users/legoussejerome/.nvm/versions/node/v22.23.2/bin/node`. Un autre hôte peut utiliser une installation équivalente conforme aux `engines`.

Toutes les commandes ci-dessous doivent être enveloppées par `portly temp '<commande>' --path <projet> --timeout 30m`, puis `portly wait <id>` pour le vrai code de sortie. Adapter PATH vers Node 22.23.2 sur ce Mac. Ne pas utiliser `--minWorkers`, supprimé dans Vitest 5.

```sh
node docs/reviews/2026-09-12-handoff/verify-checkpoint.mjs
npm run lint
npm run build
npx vitest run --maxWorkers=1
```

Après ces commandes CPU seulement, lancer un preview Portly puis le smoke concerné. Le smoke de référence ci-dessous suppose le preview sur 4186 ; passer une autre URL en argument s’il change. Il écrit dans son dossier de preuve : **pour une nouvelle campagne, copier le runner et changer sa sortie vers le dossier du ticket**, afin de préserver les preuves de remise.

```sh
node docs/reviews/2026-09-12-handoff/browser-smoke.mjs http://127.0.0.1:4186
```

Le vérificateur sert avant les modifications : après G16, ses différences sont attendues et doivent être remplacées par le manifeste du nouveau ticket. Ne jamais restaurer les anciens fichiers pour rendre une vérification d’empreinte verte.

## Prompt à transmettre

```text
Reprends Water2D dans /Volumes/Dev/Code/Water2D-Linux.
Lis HANDOFF-GROK-2026-09-12.md, son manifeste et
PLAN-CODEX-GROK-2026-09-12.md. Le workspace complet fait partie de la
référence : ne pars pas du seul HEAD et ne réapplique pas le patch ici.

Les préalables Codex D0–D2 sont codés et validés : dépendances, transaction
de bibliothèque et durée de vie du buffer de capture. Consomme leurs API.
Leur contrat est dans docs/contracts/library-capture-2026-09-12.md.

Commence par G16, puis exécute G17, G18, G19, G20, G21 et enfin G15.
Un seul ticket actif. Utilise Impeccable pour le lot concerné, avec priorité
à une UX/UI de qualité : scène dominante, gestes faciles, hiérarchie
claire, états fiables, clavier complet. Conserve les assets et les tokens.

G16 : responsive et HUD dégagé.
G17 : dialogues, focus et portée des raccourcis.
G18 : nombres normalisés et description accessible du canvas.
G19 : bibliothèque sans ambiguïté, compte global et captures bien nommées.
G20 : accueil avec aperçu réel et choix hiérarchisés.
G21 : preuves du parcours sur le même état source/build.
G15 : installation vierge du checkpoint final, workflows et documentation.

Sélectionne le modèle Grok disponible dans ton outil et consigne-le ; le
plan historique recommande grok-4.6. Effort medium sauf G17 high et
exécution G21 low, si ces réglages sont exposés.

Ne modifie ni physique, shaders, rendu, synchronisation GPU, transaction
de stockage, oracles ou seuils. Ne touche à main*.ts/boot.ts que pour les
branchements UI explicitement nécessaires. N’ajoute ni framework UI,
nouveau solveur, police distante, autosave, cloud ou effets décoratifs.

La qualification de performance isolée est reportée à la demande de
l’utilisateur. Elle ne bloque pas ce lot UI. Ne tente pas de la remplacer
par des timings sous charge ni par une baisse de qualité ou de population.

Utilise Portly pour serveurs, builds, tests et scripts bornés. Commence par
portly status. CPU et GPU séquentiels, une campagne GPU à la fois, aucun
arrêt d’un autre projet. Garde tous les tests, assertions et délais.

Après chaque ticket, livre résultat observable, diff, vérifications,
captures, limites et prochain ticket. Après deux essais sans progrès,
retourne le point complexe à Codex avec reproducteur et hypothèses ;
poursuis seulement les travaux indépendants. Les échecs restent visibles.

À la fin, remets les preuves à Codex pour C8. Ne déclare pas une acceptation
numérique ou multi-GPU à partir du smoke UI. Aucun commit, push, merge,
déploiement ou envoi externe n’est requis par cette passation.
```
