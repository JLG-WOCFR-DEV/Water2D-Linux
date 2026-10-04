# Water2D — passation H1 à Grok

**Historique H1.** La prochaine passation utilise [HANDOFF-GROK-2026-09-12.md](HANDOFF-GROK-2026-09-12.md), avec son propre checkpoint. Ne pas appliquer le patch H1 à l’état courant.

**H1 autorisé pour G0–G6 par l’utilisateur le 8 septembre 2026.** La qualification de performance isolée est explicitement reportée : plusieurs applications tournent simultanément sur le Mac. Les durées observées restent archivées ; elles ne permettent pas de conclure sur le budget propre de l’app et ne bloquent plus cette passation UI. Aucun objectif numérique n’est déclaré atteint par cette décision.

C0 est livré, C1 est contractualisé, la grille géométrique C2 passe 72/72 images dans son périmètre. C3 sépare rendu/physique, expose les mesures et conserve les préférences demandées. Les derniers essais BVH et régulation pilotée par le p95 ont été retirés pour remettre le candidat déjà vérifié fonctionnellement. L’ancien `GROK-HANDOFF.md` reste historique.

## Référence à utiliser

```text
Dossier : /Volumes/Dev/Code/Water2D-Linux
Base Git : 244a5aa933420d02eefd81c445d649b9439fd1a3
État : checkout main + modifications locales documentées ; aucun nouveau commit
Patch : docs/reviews/2026-09-08-c3/checkpoint.patch.gz
Hashes, build et vérification du patch : docs/reviews/2026-09-08-c3/handoff-manifest.json
Bundle applicatif de référence : main3d-CHRzRRSd.js
Lot autorisé : G0 → G1 → G2 → G3 → G4 → G5 → G6
Premier ticket : G0
Modèle : grok-4.6
Effort G0–G4 : medium
Effort G5/G6 : high
Retour après G6 : Codex, tâche de pilotage Water2D
```

Dans ce même dossier, les modifications sont déjà présentes : **ne pas réappliquer le patch**. Sur un autre checkout de la base exacte, décompresser le patch puis appliquer avec `git apply`. Le patch contient le code, les tests, configurations, plans et contrats ; les preuves `docs/reviews` et le bundle sont des artefacts joints séparés. Leur liste et leurs SHA-256 sont dans le manifeste. Ne pas utiliser le seul HEAD en ignorant le patch local.

Le bundle de référence est celui du smoke C3 réussi. La reconstruction finale vérifie les empreintes de ses quatre JS. Le shader de contact est épinglé au même SHA-256 que la preuve C2 ; les expérimentations ultérieures ne font pas partie de la passation.

## Lire dans cet ordre

1. `AGENTS.md`, puis sections 1–3 et tickets G0–G6 de `PLAN-CODEX-GROK-2026-09-08.md`.
2. `docs/contracts/ui-settings-v1.md` et `docs/contracts/ui-controls-v1.md` : parcours, domaines de réglages, contrôles conservés et labels.
3. `docs/contracts/quality-c3-v1.md` : presets visuels, URL/préférences, qualité demandée/effective, unités des métriques.
4. `docs/reviews/2026-09-08-c3/README.md`, le manifeste et les captures du smoke. Les preuves C0/C2 sont dans leurs dossiers voisins.
5. `BILAN-2026-09-08.md` et les captures « avant » de `docs/reviews/2026-09-08-bilan/`.

## Frontières de modification

Grok possède la présentation : `index.html`, styles, `src/panel.ts`, composants de barre, menus, inspecteur, aide, erreurs et responsive, dans les limites de chaque ticket. G0 doit notamment préserver le bouton RàZ dans `renderer3d_summary`, donner des noms accessibles aux contrôles et retirer les traces de développement de l’interface ordinaire.

Dans `main.ts`, `main3d.ts`, `boot.ts` et `persist.ts`, seules les parties de branchement UI explicitement décrites par les contrats sont ouvertes. Conserver les IDs ou fournir leur migration dans les smokes. Lire `window.__quality()` pour présenter la qualité effective ; ne pas lire/modifier des champs privés du renderer. Le sélecteur visuel utilise `visualQuality.ts`, tandis que l’URL historique `preset` garde sa sémantique d’expérience. Un reset graphique ne réinitialise pas la simulation.

Codex garde `sim*`, shaders/WGSL, renderers, contact/optique, horloges et gestes physiques, lifetimes/synchronisation GPU, `autoQuality3d.ts`, `frameMetrics.ts`, valeurs de `visualQuality.ts`, oracles et seuils numériques. Grok signale un besoin de modification de ces contrats et poursuit seulement les travaux UI indépendants. Aucun refactoring transversal du gros `main3d.ts` dans ce lot.

## Vérification et environnement

- Node 22.23.2 ; Chromium Playwright 151.0.7922.34 headed ; Apple M4 / metal-3, 24 Gio ; macOS 26.6.2 (25G83).
- Référence de capture : 1280×720, DPR 1, PBF 6000, seed `0x20260904`. Les autres populations et GPU restent hors de cette qualification.
- 644 tests réussis et lint propre sur le candidat fonctionnel ; résultats exacts et vérification finale dans le manifeste. Les timeouts d’essais concurrents/expérimentaux sont conservés séparément, sans augmentation des délais.
- Smoke C3 : 20 transitions par mode, état physique inchangé en pause, allocations logiques revenues au niveau initial, restauration auto, préférences URL et transitions caméra/resize/renderer.
- Contact C2 : 24 cas / 72 images, seuils 95 % rappel et précision à 1,5 pixel natif. Limites de l’oracle et ancien score de connexité conservés.
- **Performance : non concluante pour une décision de budget isolé, différée par décision utilisateur.** Grok ne lance pas de campagne longue pour tenter de lever ce point et ne modifie ni qualité ni physique pour « faire passer » un chiffre.

Tous les serveurs, builds et tests passent par Portly. Commencer par `/Applications/Portly.app/Contents/Resources/portly-cli status`. Le preview de cette session utilise `http://127.0.0.1:5194` avec une durée de vie limitée ; vérifier son état avant réutilisation. S’il a expiré, démarrer un nouveau preview temporaire via Portly dans le dossier du projet. Ne pas toucher aux autres projets ni exécuter simultanément tests CPU et campagnes GPU de ce travail.

Node local : `/Users/legoussejerome/.nvm/versions/node/v22.23.2/bin/node`.
Chromium local : `/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`.

## Prompt à transmettre à Grok

```text
Reprends Water2D dans /Volumes/Dev/Code/Water2D-Linux.
La passation H1 pour G0–G6 est autorisée. Lis
HANDOFF-GROK-2026-09-08.md, son manifeste, les contrats UI/qualité et G0
avant de modifier le code. Les modifications locales font partie de la
référence : ne les écrase pas et ne réapplique pas le patch sur ce dossier.

Utilise grok-4.6, effort medium pour G0–G4 puis high pour G5/G6, si ces
réglages existent dans ton outil. Consigne les réglages réellement utilisés.

Commence par G0, puis réalise G1–G6 dans l’ordre du plan du 8 septembre.
Un seul ticket applicatif actif. Conserve scène dominante, hiérarchie
Jouer/Composer/Laboratoire et contrats de réglages. Les IDs actuels servent
aux smokes. Fournis des captures et vérifie le parcours effectivement touché.

Le diagnostic de performance est différé à la demande de l’utilisateur,
car le Mac exécute plusieurs applications. Ne cherche pas à corriger le
solveur, les shaders ou les seuils pour obtenir 30/60 fps pendant ce lot.
Codex garde les sujets GPU, physique, optique, horloges et oracles.
Ne change pas la population ou le temps simulé via un réglage graphique.

Utilise Portly pour serveurs, builds et tests. Préserve les autres projets.
Ne supprime aucun test, ne relève aucun délai ou seuil pour masquer un échec.
Valide le comportement modifié, puis les vérifications nécessaires ;
consigne séparément code livré, tests, exécution GPU et acceptation visuelle.

Après chaque ticket : résultat, fichiers, vérifications réelles, captures,
limites et prochain ticket. Après deux essais sans nouvelle preuve,
renvoie le point bloqué à Codex avec reproducteur et diff.
Arrête après G6 et remets le lot à Codex pour revue et C4–C7.
Ne commence pas G7–G15 avant le second signal H2.
Aucun commit, push, merge ou déploiement n’est requis par cette passation.
```

Après G6, Codex reprend les interactions/horloge 2D, la flottabilité, le format de scène et le picking (C4–C7), avec `gpt-6-astra` effort `high`, `xhigh` pour les parties numériques difficiles. H2 autorisera ensuite le second lot Grok ; X1–X3 restent facultatifs et réservés à Codex.
