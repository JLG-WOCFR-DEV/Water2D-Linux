# Critique du code et de la roadmap — 5 septembre 2026

**Verdict : conserver le moteur, corriger les contrats de validation et de temps avant d’ajouter des effets.** Le projet possède de vrais acquis techniques, mais ses preuves et sa planification ne suivent plus toutes les évolutions du workspace. Les 533 tests verts coexistent avec un oracle qui accepte un masque entièrement blanc. Le build, initialement cassé, a été corrigé en parallèle de cette revue et sa réussite a été revérifiée.

La [roadmap active](ROADMAP-2026-10-03.md) traduit ces constats en tickets. La [politique IA](../../AI-WORKFLOW.md) définit modèle, effort et règles d’escalade. Cette revue modifie la documentation ; les corrections applicatives ci-dessous restent à réaliser.

## Périmètre et vérifications

Revue ciblée de TypeScript/WGSL, chargement GLB/PBR, boucle 3D, contact, persistance, tests et CI sur **HEAD `f576c0f` + modifications locales**, y compris sources et assets non suivis. Aucun commit, reset ou changement des sources applicatives effectué par cette revue. Des modifications concurrentes ont été observées, dont la correction C1 ; une seconde passe tests/build/lint a donc été exécutée à 19:02, heure de Paris. Pas de nouvel audit visuel ni de benchmark GPU. Les captures historiques ne qualifient pas ce workspace.

| Vérification exécutée | Résultat et preuve |
| --- | --- |
| `npm test` | **533/533**, 67 fichiers, environ 20 s à la seconde passe — [log final](../reviews/2026-09-05/tests-final.txt) |
| `npm run lint` | Vert, confirmé après changements concurrents — [log final](../reviews/2026-09-05/lint-final.txt) |
| `npm run build` | Initialement [TS2345](../reviews/2026-09-05/build.txt), puis **vert**, bundle `main3d-C7Gj8LnJ.js` — [log final](../reviews/2026-09-05/build-final.txt) |
| Sondes CPU adversariales | Masque blanc accepté ; géométrie GLB différente de la référence SDF — [résultats](../reviews/2026-09-05/probes.json) |
| Provenance | [État de lecture initial](../reviews/2026-09-05/manifest.json) et [état de la vérification finale](../reviews/2026-09-05/manifest-final.json), avec HEAD et SHA-256 ; workspace évolutif, pas une release |

Reproduction des sondes : `node docs/reviews/2026-09-05/reproduce.mjs` depuis la racine. Ce script documente les défauts ; son code de sortie zéro signifie qu’il a exécuté les mesures, pas que le produit est validé.

## Constats, du plus bloquant au plus structurant

### C1 — P1 corrigé en parallèle : la sélection du canard bloquait le build

Au premier passage, dans [`src/main3d.ts:1203`](../../src/main3d.ts#L1203), `pick3D` recevait `rd: number[]`, puis le passait à `qRotate`, qui exige un tuple de trois nombres dans [`src/shapeMatch.ts:214`](../../src/shapeMatch.ts#L214). `tsc` refusait cette frontière. Vitest transpile les fichiers mais ne remplace pas le typecheck ; le vert des tests ne contredisait donc pas l’échec du build.

**État final :** la construction explicite `[rd[0], rd[1], rd[2]]` est apparue pendant la revue, sans modification de ma part. Build, tests et lint ont été rejoués avec succès. Reste à qualifier le picking dans le bundle sur GPU, pas à refaire ce correctif. **Ticket : R0b, partie logicielle vérifiée.**

### C2 — P1 : le gate de contact mesure le rappel, pas les faux positifs

[`comparePlaneContactOracle`](../../scripts/waterContactOracle.mjs#L125) cherche un pixel clair à proximité du contour attendu. Aucune pénalité ne sanctionne les pixels clairs hors du contour. Avec une scène canard 640×360 et une image uniformément blanche, la sonde retourne **`passed: true`, `visibleCoverage: 1`**. Un halo géant peut donc obtenir un meilleur score qu’un contour correct mais légèrement incomplet.

**Correction :** garder le rappel ≥95 % et la tolérance de 1,5 pixel natif, ajouter précision/faux positifs et largeur de bande, en définissant une région de mesure et la bande attendue. Le masque vide, tout blanc, décalé, artificiellement dilaté et le contour occulté doivent échouer. Ne pas élargir les tolérances pour absorber le changement de maillage. **Ticket : R4a.**

### C3 — P1 : objet visible, bande de contact et oracle décrivent deux géométries

[`bodySurfaceLocal`](../../src/shaders/3d/bodySdf.ts) intersecte maintenant `duckAssetSurface` (GLB/BVH). Mais `bodyVisualSdLocal` utilise encore `duckSdLocal` ; [`heightfieldBodyContact`](../../src/heightfieldRender3d.ts#L156) et [`bodyWaterContact`](../../src/shaders/3d/shade.ts#L653) calculent leur bande depuis ce SDF. L’oracle CPU appelle lui aussi l’ancien `duckSurfaceDistance` dans [`waterContactOracle.mjs:27`](../../scripts/waterContactOracle.mjs#L27).

La sonde confirme une différence : sur 543 triangles traversant le plan local y=0 du GLB de 22 556 triangles, le résidu absolu du SDF historique aux milieux des segments a une médiane de **0,015 rayon** et un maximum de **0,332 rayon**. Ce résidu n’est ni une distance géométrique exacte ni une erreur écran ; il suffit à invalider l’hypothèse « même surface ». Les segments internes/occultés ne sont pas filtrés dans cette sonde.

**Correction :** définir la surface visible comme contrat. Construire la référence CPU à partir de l’intersection triangles/plan et de sa visibilité, avec un algorithme distinct du masque GPU. Une géométrie de contact approchée reste possible si son erreur projetée est bornée. Conserver un proxy physique séparé est légitime ; prétendre que ce proxy est la surface visible ne l’est pas. **Tickets : R4a puis R4b.**

### C4 — P1 : le fluide et le guide de vagues perdent leur synchronisation sous 30 FPS

[`frameOnce`](../../src/main3d.ts#L1602) accepte jusqu’à 1/15 s, répartit tout ce temps entre les sous-pas PBF et appelle une fois `heightfield.step(safeFrameDt)`. [`HeightfieldSurface3D.step`](../../src/heightfieldSurface3d.ts#L236) rabat ce même intervalle à 1/30 s sans rattrapage.

Pour un appel à 1/15 s, le PBF avance donc de **66,67 ms**, le guide de **33,33 ms**. C’est une divergence du temps intégré démontrée par les branches du code, pas une mesure de FPS ni une preuve d’instabilité numérique. Le guide sert pourtant à la ligne d’eau, au couplage et à l’optique. Le pas PBF variable change aussi avec la cadence d’affichage.

**Correction :** une horloge physique commune, des sous-pas stables et un rattrapage borné explicite. Si du temps est abandonné, l’abandon doit être commun et mesuré. Tester les cadences 15/30/60 Hz, pause, onglet caché et reprise, puis mesurer les trajectoires. **Ticket : R7a, avant de qualifier R6 et R5.**

### C5 — P2 : agitation et régulation de qualité dépendent de mauvaises entrées

L’agitation dans [`main3d.ts:1392`](../../src/main3d.ts#L1392) utilise le déplacement du dernier événement ×8, sans durée ; le heightfield utilise `movementX/Y` après un filtrage à 28 ms. À geste identique, fréquence des événements et regroupement des événements peuvent changer la force consommée. Effet exact sur l’eau à mesurer.

L’auto-qualité dans [`main3d.ts:2515`](../../src/main3d.ts#L2515) dégrade la résolution sous 18 FPS, puis CF sous 14 et blur sous 12. La résolution peut remonter ; CF/blur ne sont pas restaurés automatiquement. Elle ne pilote donc pas réellement une cible 30/60 FPS. Les p95 affichés par `prof.dt` sont ceux des intervalles rAF, tandis que `tSim` mesure le CPU autour de `frameOnce`, rendu compris : ces libellés ne donnent pas un coût GPU du solveur.

**Correction :** vitesse/impulsion de geste accumulée et bornée, consommée au pas physique ; métriques de frames réellement soumises/achevées et GPU séparées ; hystérésis dans les deux sens, à partir d’une qualité demandée conservée. **Tickets : R6a et R7b.**

### C6 — P2 : la scène dépend désormais d’assets obligatoires avant la première image

[`TapAsset3D.create`](../../src/tapAsset3d.ts#L66) attend les trois GLB puis les textures PBR, même sans canard présent. Toute erreur HTTP/décodage se propage à l’initialisation SSFR/heightfield. Les caches CPU existent, mais les textures/buffers sont recréés pour chaque renderer ; leur coût au démarrage et au switch n’a pas été mesuré ici.

Ces nouveaux modules et `public/` sont **non suivis** dans l’état audité. Un futur changement intégrant les imports sans ces fichiers casserait la livraison ; cela ne signifie pas que HEAD est actuellement cassé de la même manière. Les scripts de smoke récents importent `/src/*.ts` dans le navigateur : ils ciblent Vite dev et ne constituent pas une preuve du bundle de production.

**Correction :** inventaire des dépendances/tailles/licences et test du package complet ; comportement d’erreur ou repli explicite ; readiness et annulation ; smoke sur `vite preview` sans import `/src`. Profiler chargement froid, création BVH, GPU et switch avant de pré-baker ou de partager davantage. Le nom `TapAsset3D` devrait devenir celui d’une ressource de scène lors de cette extraction. **Tickets : R13a et R8a.**

### C7 — P2 : persistance et points d’entrée limitent les prochaines fonctionnalités

[`SceneState`](../../src/persist.ts#L39) n’est pas versionné et les corps sauvegardés n’ont ni quaternion ni vitesse. [`captureScene`](../../src/main3d.ts#L2301) ne peut donc pas assurer un snapshot dynamique fidèle. Undo, export et replay doivent d’abord distinguer scène éditable, état dynamique et préférences.

`main3d.ts` compte **2 535 lignes**, `sim3d.ts` 1 933, `shade.ts` 1 831 et `render3d.ts` 1 488. Ce n’est pas un défaut en soi ; le coût vient des responsabilités couplées et du contexte nécessaire pour modifier un contrat. Les caméras déjà extraites montrent une voie utile. Plusieurs commentaires parlent encore du raymarch/SDF visible après passage au mesh.

**Correction :** extraire uniquement aux frontières touchées : scheduler R7a, gestes R6a, ressources R13a, schéma R10a. Les tests de fragments WGSL restent des garde-fous de câblage, complétés par des contre-exemples et exécutions GPU. **Tickets : R12 transversal et R10a.**

## Ce qu’il faut conserver

- `FluidRenderer3D` permet de changer de rendu sans réécrire la simulation.
- Les contrats CPU/WGSL, oracles numériques, diagnostics, self-tests et preuves historiques fournissent une base exploitable. Le problème est leur couverture et leur fraîcheur, pas leur existence.
- Le parseur GLB traite transformations hiérarchiques, winding miroir et normales ; le BVH sert au picking et au rendu. Les tests exercent aussi les vrais assets et des cas invalides.
- Caméra/input extraits, teardown, erreurs GPU, caches CPU et profils par passe existent déjà. Les réécrire intégralement coûterait plus qu’une consolidation ciblée.
- PBF, oracle APIC isolé et solides à clusters sont des voies explicites. Aucun besoin démontré de changer de solveur pour corriger les défauts ci-dessus.

## Critique de la roadmap précédente

1. **Plusieurs sources de vérité.** `ROADMAP.md` annonçait 482 tests et R1 non intégré ; la passation annonçait 505 tests et R0–R3 clos ; son message de lancement redemandait R0/R1. Le premier passage a trouvé 533 tests et un build rouge, corrigé depuis. Un agent pouvait refaire du travail clos ou démarrer R4 avec une base cassée.
2. **Historique et décision mélangés.** 1 076 lignes de versions V/F, matrices et anciens « prochains lots » masquaient l’action suivante. Les statuts « livré », « oracle livré » et « GPU validé » n’étaient pas toujours attachés au même build ou au même contrat.
3. **Ordre de dépendances incomplet.** R4 semblait débloqué par R3, mais le transport dans une AABB plane ne valide pas un contour de contact ; les horloges doivent aussi être cohérentes avant les preuves temporelles/physiques.
4. **Trop de périmètres dans un lot.** R8 associait scène, deux ambiances et son ; R10 associait undo, bibliothèque, import/export et replay. Leur coût et leur acceptation deviennent difficiles à isoler. Les sommes de jours-ingénieur masquaient recouvrements et inconnues.
5. **Modèles assignés comme métiers.** Luna portait des chantiers entiers de rendu/optique, Sol tout le calcul avancé. Le bon choix dépend de l’ambiguïté et du risque du sous-ticket. Une intégration spécifiée peut revenir à Terra après un diagnostic Sol/Astra.
6. **Critères parfois inexécutables.** « Belle scène », « pas de couture » ou « aucun brouillard hors eau » sont de bons objectifs, à compléter par scènes fixes, contre-exemples, région mesurée, séquences et décision de revue. Les seuils sans protocole gelé créent du faux progrès.

## Changements de plan retenus

`ROADMAP.md` devient l’unique plan actif. L’ancien texte est conservé dans `ROADMAP-HISTORY.md`, les audits/passations sont datés. R0b conserve seulement la qualification GPU après correction et vérification du build, R4 est divisé en preuve géométrique puis correction de surface, R7 en horloge puis régulation. Le premier incrément conserve les assets existants et livre une base cohérente ; les effets supplémentaires, nouvelles ambiances et solveurs attendent les preuves correspondantes.

La politique IA réduit le coût **par lot accepté**, avec contexte ciblé, un seul lot applicatif actif, escalade après deux tentatives sans nouvelle preuve et revue coûteuse réservée aux frontières numériques/GPU. Les charges sont des estimations de travail humain concentré, jamais des durées garanties d’agent.
