# R7a — horloge physique commune

**Clos localement le 6 septembre 2026.** HEAD `f576c0f` + workspace non
commité, changements antérieurs conservés. Bundle `main3d-Dspu7dKL.js` ;
Chromium 151.0.7922.173, NVIDIA GTX 1070 / Pascal, 1 280×720, DPR 1.
[Manifeste source/build/preuves](manifest.json), [archive statique](production.tgz),
[contrat](../../docs/reviews/2026-09-06-clock-contract.md),
[revue distincte](contract-review.md).

## Résultat

PBF et guide avancent par ticks communs de 1/60 s. Quatre ticks au plus
composent un lot ; le surplus mural est publié, les fractions conservées.
Pause/masquage excluent le temps inactif. La caméra continue à fonctionner
en pause. Le guide subdivise selon CFL sans raccourcir le pas demandé.
La télémétrie est attendue tous les quatre ticks, indépendamment des images.
Le changement de renderer et la croissance de capacité attendent le lot.

Les répétitions ont aussi révélé une variabilité des trajectoires causée
par l’ordre des indices après scatter atomique. Un heapsort par cellule
stabilise les sommes de voisins, sans buffer supplémentaire ni changement
de leur ensemble. Son coût reste à profiler en R7b.

| Preuve | Résultat |
| --- | --- |
| [Tests](tests.log), [lint](lint.log), [build](build-sorted.log) | **578 tests / 73 fichiers**, tout passe |
| [Trajectoires](qualified/REPORT.json), [synthèse](clock-summary.json) | **12 séquences** de 10 s, trois scènes × 60 Hz répété / 30 / 15 ; 90 checkpoints comparés |
| Centre fluide/corps, énergie moyenne, nappe | Écarts **nuls aux checkpoints observés** entre cadences et répétitions ; seuils conservés |
| Temps, état | PBF/guide alignés, 10 s intégrées à 1e-6 s près ; aucun NaN, perte de compte ou sortie du domaine |
| Guide 1/60 contre 1/120 | Mode et impact : RMS maximale **0,000674**, seuil ≥0,05 ; énergie des checkpoints ≤0,945 de l’énergie initiale |
| Kernel de tri livré | Quatre fixtures GPU passent : vide/singleton/doublons, 1 025 indices, cellules aléatoires, 193 cellules pour trois indices avec dispatch sur deux axes |
| [Interactions](interaction-qualified/REPORT.json) | Cinq cas : pause/caméra, reprise, visibilité contrôlée, frame de 1 s, GPU ralenti ; au plus huit sous-pas PBF = quatre ticks par image |
| [Cycle de vie](lifecycle/REPORT.json) | **12 scénarios** R13a : démarrage 2D, modes/renderers, erreurs, retry, annulations |
| [Navigation](navigation-qualified-REPORT.json) | **Quatre scènes / 16 sélections**, pause/caméra, SSFR/heightfield/hybride et solides |

Les campagnes GPU ont été exécutées séquentiellement sur le même bundle.
La comparaison de cadence utilise des timestamps contrôlés et attend la
queue : elle ne mesure pas le débit réel d’affichage. Les 4 000 particules
sont stabilisées pendant 181 ticks avant t0 ; impact du guide ou lâcher du
canard à t0. Les positions/velocités complètes et tous les texels du guide
sont vérifiés pour les valeurs finies ; la trajectoire de nappe utilise
32×32 sondes. L’énergie et le centre du fluide portent sur toutes les particules.

## Essais conservés et limites

| Essai | Conclusion |
| --- | --- |
| [attempt-001](attempt-001/REPORT.json) | Le mode cosinus était incompatible avec les bords fixés à zéro : fixture remplacée par sinus, seuils inchangés. Une perte de device reste inexpliquée. |
| [attempt-002](attempt-002/REPORT.json) | Le transitoire immédiatement après spawn dépassait les tolérances entre répétitions ; la fixture v1.1 définit les 181 ticks de stabilisation. |
| [pre-sort](pre-sort/REPORT.json) | L’horloge seule passe repos/impact mais échoue sur le canard, même à 60 Hz répété ; à 15 Hz le centre dépasse aussi légèrement 3 unités. |
| [duck-substeps4](duck-substeps4/REPORT.json) | Quatre sous-pas ne corrigent pas le défaut ; le réglage par défaut à deux sous-pas est conservé. |
| [duck-stable-grid](duck-stable-grid/REPORT.json) | Tri diagnostic isolé avant chaque lecture des cellules : écarts nuls entre deux runs 60 Hz. Justifie le tri de production, ensuite validé sans cette injection. |
| [interaction-001](interaction-001/REPORT.json), [interaction-002](interaction-002/REPORT.json) | Ni activation d’onglet ni gel CDP ne produisent ici la notification native de visibilité. Le test final injecte un signal contrôlé et le test CPU couvre l’absence de callbacks. |
| [navigation initiale](navigation-REPORT.json) | Trois scènes terminées avant fermeture inattendue du navigateur ; la seconde campagne passe les quatre scènes, application inchangée. |

Le [contrat initial](clock-contract-v1.md) et tous les rapports rouges sont
conservés. Aucune tolérance n’a été élargie pour le tri ou les trajectoires.
Le transitoire initial, la notification native de masquage, le stress long,
la récupération du device et les autres matériels restent hors qualification.
La scène canard démontre la reproductibilité du couplage ; sa justesse
quantitative relève de R6b. Le contact/rendu reste R4b, les gestes R6a,
les profils et l’auto-qualité R7b. La capture inspectée du canard conserve
les défauts visuels connus ; elle ne constitue pas une acceptation esthétique.

## Reproduire

Depuis la racine, avec un preview du build sur le port 4200 :

```sh
npm test -- --maxWorkers=2
npm run lint
npm run build
npm run preview -- --host 127.0.0.1 --port 4200 --strictPort
```

Exécuter les commandes GPU suivantes l’une après l’autre, avec de nouveaux
chemins de sortie pour préserver ces preuves :

```sh
npm run bench:clock -- http://127.0.0.1:4200 /tmp/water-clock
node scripts/clock-interaction-smoke.mjs http://127.0.0.1:4200 /tmp/water-clock-interaction
npm run bench:production-lifecycle -- http://127.0.0.1:4200 /tmp/water-clock-lifecycle
npm run bench:production-smoke -- http://127.0.0.1:4200 /usr/bin/chromium /tmp/water-clock-navigation
```

Sol/high conseillé pour le contrat, le diagnostic numérique et la revue ;
Terra/medium pour l’intégration et les runners. Travail effectué dans la
session courante, sans sous-agent ni bascule de modèle. Tokens/coût non
instrumentés. La politique IA recommande désormais de vérifier la répétabilité
de la référence avant d’élargir une matrice A/B. Prochain ticket : **R6a**.
