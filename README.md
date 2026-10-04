# Water2D

Reprise du développement : [roadmap active](docs/archive/ROADMAP-2026-10-03.md),
[audit et corrections eau du 30 septembre](docs/reviews/2026-09-30-water-audit/README.md),
[état de l'art](docs/reviews/2026-09-30-water-audit/etat-art.md) et [remise Grok du 30 septembre](docs/archive/PLAN-GROK-2026-09-30.md).
Le [bilan du 29 septembre](docs/archive/BILAN-2026-09-29.md) et son [plan Grok](docs/archive/PLAN-GROK-2026-09-29.md) conservent leur valeur datée.
Le [complément 3D et ses 27 chantiers](docs/reviews/2026-09-30-water-audit/RECONSTRUIRE-3D.md) précise les choix de reconstruction et les sources fiables pour la transition air/eau, le verre et l'écume.
Le [prototype de géométrie monde R31-a](docs/reviews/2026-10-01-optical-world-geometry/README.md), validé le 1er octobre, fournit un champ particulaire, des milieux et plusieurs intervalles liquides dans un harnais isolé. Son intégration dans le renderer aquarium reste ouverte ; les preuves GPU et limites sont distinctes du rendu produit.
Le [checkpoint R31-b du 2 octobre](docs/reviews/2026-10-01-optical-world-integration/README.md) prépare la comparaison native SSFR/hybride et un consommateur cohérent des trajets réfractés. Lint/build et 983 tests passent ; sa première campagne GPU reste à exécuter après le commit/push demandé.
L’ordre IA / effort du 27 septembre dans la roadmap prévaut sur les préférences
historiques de [AI-WORKFLOW](AI-WORKFLOW.md). La [remise précédente](docs/archive/HANDOFF-GROK-2026-09-19.md) conserve les contrats et preuves datés.
Les qualifications matérielles décrites plus bas sont historiques et restent
rattachées à leurs builds ; elles ne qualifient pas automatiquement le workspace actuel.
Finition UX du 12 septembre : [G16–G21](docs/reviews/2026-09-12-g21/README.md), [G15](docs/reviews/2026-09-12-g15/README.md), [décision C8](docs/reviews/2026-09-12-c8/README.md). Périmètre local Apple / Chromium 153. La qualification de performance isolée est reportée.

## Snapshot local du 18 septembre 2026

Notice de **preuve locale**, pas une publication. HEAD `256f7d3d66def8a3ba4f4b89e7b0597da0d95c98` **plus** les fichiers du workspace ([A17-6](docs/reviews/2026-09-18-a17-6/README.md)). Un clone du seul HEAD omet ces correctifs. GitHub Actions restent éteintes.

| Sujet | Cette preuve |
| --- | --- |
| Support | Apple / metal-3, Chromium 153 headed, 1280×720 |
| GTX 1070, Pascal, p95 isolé | Campagnes **historiques** plus bas ; elles ne qualifient pas ce snapshot |
| Bibliothèque | 12 scènes, 1 800 000 octets UTF-8, `localStorage` d’origine, pas de cloud. L’eau n’est pas conservée. |
| Node | 22.13+ / 24 / ≥26 ; cette preuve : **v26.5.1** |

```bash
portly status
portly temp 'npm ci && npm run lint && npm run build && npm test -- --maxWorkers=1' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
# Puis portly wait IDENTIFIANT_RETOURNE pour obtenir le vrai verdict.
portly temp 'npm run preview -- --host 127.0.0.1 --port 4190 --strictPort' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
```

Ne pas lancer le preview à la main ni dans un autre superviseur. `npm run dev` n’est pas la preuve de production : servir `dist`.

Simulation de fluide temps réel dans le navigateur, **2D et 3D**, calculée et rendue intégralement en **WebGPU** — zéro dépendance runtime. Trois modes comparables :

- **2D** — PBF (Macklin & Müller 2013). Bac, robinet, trou, rochers dynamiques (Coulomb), corps flottants avec **shape-matching 8 pts** (polar atan2), rendu stylisé (sprites anisotropes, caustiques, GI, bloom ACES). Parité CPU/GPU.
- **Oracle APIC/PIC/FLIP 2D expérimental** — solveur CPU Float64 isolé sur
  grille MAC, qualifié par benchmark mais non branché dans l'interface produit.
  Les matrices V12–V15 dam-break, repos, rotation et impact passent chacune
  24/24 gates; la suite quatre scènes passe 96/96. V16 ajoute 12 trajectoires
  continues de 10 000 pas et passe 16/16 gates. APIC conserve exactement le
  champ affine; PIC et FLIP restent expérimentaux et le portage WebGPU est différé. Voir
  [`APIC.md`](docs/research/APIC.md).
- **3D PBF** — le même solveur en volume. Bac 440×300×440, orbite ou vol, SSFR (ellipsoïdes Yu & Turk → NR → curvature flow → Fresnel / Beer / Snell), rochers dynamiques. 6 000 particules par défaut.
- **3D IPBF expérimental** — `?mode=3d&ipbf` remplace les multiplicateurs PBF par le Newton local énergie/Hessienne clampé de Diaz et al.; le PBF reste le défaut. Le cœur signé est rejeté par le gate de traction V10.
- **3D PBF + solides** — même fluide PBF, contacts Coulomb + **shape-matching** (12 particules / corps, polar Jacobi, Macklin 2014). Mesh posé par le polar **3×3** (quat), sprites du cluster, rigidité réglable, rochers dynamiques. La route historique reste `?mode=flex` pour compatibilité ; ce n'est pas encore un solveur Flex unifié.

Au démarrage, un menu choisit le mode **avant** de charger shaders et GPU. La barre du haut **2D / PBF / Solides** bascule sans recharger la page (device détruit, canvas remplacé). `?mode=2d` · `?mode=3d` (alias PBF) · `?mode=pbf` · `?mode=flex` · `?selftest` sautent le menu.

## Démarrage

```bash
portly status
# Réutiliser Water2D/dev si sain ; sinon démarrer uniquement ce serveur :
portly start Water2D/dev
# Installation / validation / preview : jobs temporaires du bloc ci-dessus.
```

| Commande | Rôle |
|---|---|
| `npm run dev` | serveur de développement Vite |
| `npm run build` | vérification TS + build production dans `dist/` |
| `npm run preview` | sert le build |
| `npm test` | tests Vitest (invariants physiques CPU + garde-fous WGSL) |
| `npm run bench:apic -- --chromium /usr/bin/chromium --headed` | gate APIC/PBF 3×30 dans Chromium réel |
| `npm run bench:apic-matrix -- APIC.json PIC.json FLIP.json MATRIX.json` | gate multi-transfert par scène |
| `npm run bench:apic-suite -- REST.json DAM.json ROTATION.json IMPACT.json SUITE.json` | gate APIC/PIC/FLIP global sur quatre scènes |
| `npm run bench:apic-longrun -- --chromium /usr/bin/chromium --headed` | gate continu 4 scènes × 3 transferts × 10 000 pas |
| `npm run bench:gpu-stress -- --chromium /usr/bin/chromium --headed` | stress produit 3D continu de 20 minutes sur un même `GPUDevice` |
| `npm run bench:gpu-compat -- --chromium /usr/bin/chromium --headed --stress STRESS.json --solver-iterations SOLVER.json` | fiche locale Luna/Sol et matrice NVIDIA/AMD/Intel/Apple |
| `npm run bench:presets -- --chromium /usr/bin/chromium --headed --output PRESETS.json` | smoke des quatre presets dans les trois modes produit |
| `npm run bench:production-smoke -- http://127.0.0.1:4200 /usr/bin/chromium /tmp/water-production/navigation` | navigation et sélection réelles sur quatre scènes du bundle ; rapports, captures et SHA-256 |
| `npm run bench:production-lifecycle -- http://127.0.0.1:4200 /tmp/water-production/lifecycle` | démarrage, transitions, erreurs d’assets et annulation ; 12 scénarios |
| `npm run bench:contact-oracle -- /tmp/water-contact-controls` | dix références CPU et 50 masques adversariaux ; PNG, overlays et rapport |
| `npm run bench:stir -- http://127.0.0.1:4200 /tmp/water-stir` | même geste 3D à 30/60/120 événements/s après self-test ; impulsion ±2 %, compte et NaN |
| `npm run bench:interaction -- http://127.0.0.1:8000 /usr/bin/chromium` | clic droit 3D réel + captures comparatives de surface 2D |
| `npm run bench:gpu-pack -- --family nvidia --chromium /usr/bin/chromium --jean-root /tmp/jeantimex-fluid --output-dir qualification/nvidia` | campagne physique V24 portable et manifeste 12/12 |
| `npm run bench:heightfield-gate -- --input REPORT.json --capture CAPTURE.png --visual VISUAL.json` | gate Luna V21 : 256², vagues/objet, visuel 2×3, Chromium matériel et p95 combiné ≤4 ms |
| `npm run bench:solver-iterations -- --help` | gate Sol 2/3/4 : densité, 4×10 k, traction, 100 k et contrôle Jean Timex |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript strict |
| `npm run format` | formatage Prettier |

Les commandes npm du tableau sont à exécuter dans `portly temp 'COMMANDE' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m`, puis `portly wait IDENTIFIANT_RETOURNE`. Pour ce smoke, terminer le job build avant de démarrer un preview temporaire Portly sur un port libre ; adapter l’URL du smoke à ce port. Ne pas lancer de serveur directement.
Il vérifie le moteur actif, les erreurs GPU/page et les ressources de production.
[Preuve locale R0b](benchmarks/grok-r0b-2026-09-05-production-003/README.md) :
quatre scènes et 16 sélections sur NVIDIA Pascal ; la qualité de l’eau et les
performances restent à qualifier selon la roadmap.

Le build contient les neuf assets référencés dans `src/sceneAssets.json`,
leur manifeste et les notices. Une empreinte incorrecte fait échouer le build
ou le chargement ; le bouton **Réessayer** relance une scène après erreur.
Le [rapport R13a](benchmarks/grok-r13a-2026-09-05/README.md) fournit le package
statique vérifié et les limites de la qualification locale.
Le [rapport R4a](benchmarks/grok-r4a-2026-09-06/README.md) qualifie l’oracle
de contact du GLB ; les deux diagnostics GPU restent hors de son contrat de précision.

Prérequis de développement : Node 22.13+ (branche 22), 24.x ou ≥26, conformément à `package.json`. Un navigateur WebGPU est requis (Chrome/Edge 113+, Safari 26+). Un adaptateur logiciel ou non identifié est bloqué avant la création du device (sécurité machine), sauf dérogation explicite `?force`. `?cpu` remplace seulement le solveur 2D ; le rendu reste WebGPU.

Garde-fous GPU : une seule frame peut être en vol, les redimensionnements attendent la fin de la queue, les cibles de rendu 2D sont limitées à 3 mégapixels (deux champs rgba16float ; repli auto si `out-of-memory`), le 3D à 8 mégapixels. Les champs profondeur/épaisseur SSFR passent à demi-résolution au-delà de 500 kpx, le shade final restant en pleine résolution. Le LOD SSFR ne réduit jamais la simulation : au-delà de 32 k particules il rend un billboard sur deux, puis un sur quatre au-delà de 80 k, avec rayon plafonné à +15 % et épaisseur compensée en volume. La grille 2D reste bornée à 16 383 cellules ; le scan hiérarchique 3D monte jusqu'à 1 048 576 cellules, sous réserve des limites de l'adaptateur. Une session 3D normale alloue 12 000 slots (6 000 particules par défaut) ; `?pcount=N` dimensionne au démarrage, tandis que le curseur peut agrandir la capacité à chaud jusqu'à 100 000. La transition attend la queue, copie `pv`/`vel`/`alive`, rebâtit les bind groups et ne détruit l'ancien jeu qu'après la copie. Le mode logiciel explicitement forcé reste limité à 800. Les compteurs u32 (N, taille de grille) sont plafonnés à l'écriture — un packing f32 mal lu ne peut plus lancer des milliards d'itérations. Toute perte du device met automatiquement la simulation en pause.

## Compatibilité GPU V23

### Audit du rendu de l'eau et du contact des flotteurs

Après `npm run build`, `npm run bench:water-realism -- --preview` capture les
deux moteurs en vues proche, lointaine, extérieure et immergée. Pour vérifier
les ruptures fugitives de la ligne d'eau :

```sh
npm run bench:water-realism -- --preview --waterline-matrix --sequence-frames 64 --companion-views --profile --output-dir benchmarks/water-contact-audit
```

La matrice mesure 24 cas (canard/balle, deux moteurs, trois angles, repos/mouvement)
et 64 images natives par cas. Les seuils de couverture projetée et de composante
connexe restent à 95 % **sur chaque image**, pas seulement en moyenne. Les vues
complémentaires montrent le rendu final et, en SSFR, les profondeurs et l'origine
du contact (rouge = objet, vert = eau), au début et au premier échec temporel.
`progress.json` conserve l'avancement ; seul `report.json` termine la campagne.
Le profil mesure les passes GPU du self-test initial, pas le temps des captures
PNG ni une performance interactive. Ces seuils ne mesurent pas à eux seuls le
photoréalisme, le contour occulté ou la qualité sous-marine.

Le diagnostic **reflets de scène** (`--ssfr-view ssr`) montre maintenant les
flotteurs orientés dans les deux moteurs, avec la même géométrie visible et le
même albédo local que l'objet direct. Le nom d'URL historique `ssr` est conservé,
mais ces intersections sont analytiques/SDF, pas un raymarch de l'image écran.
Le robinet est inclus uniquement dans la voie SSFR. Exemple de contrôle :

```sh
npm run bench:water-realism -- --preview --angle close --objects duck --ssfr-view ssr --companion-views --output-dir benchmarks/water-reflection-audit
```

Sous l'eau, le heightfield applique aussi l'extinction aux objets directs et
au trajet objet/fond → surface du reflet, avant le trajet surface → caméra et
le tonemapping. Le guide de niveau local reste une approximation : ce n'est
pas encore un transport volumique complet sur une surface agitée.

### Qualification matérielle

La qualification n'est plus une mention libre. Chaque famille doit passer douze
portes sur le même profil matériel : sonde produit dans un Chromium réel visible,
cohérence des environnements, self-tests 2D/3D, les quatre presets dans chacun
des trois modes produit, régression visuelle SSFR,
100 000 particules sous 20 ms p95, quatre long-runs PBF de 10 000 pas et scène
`stress-3d-pbf` continue pendant 20 minutes, puis matrice Sol 2/3/4 avec contrôle
Jean Timex, le switch SSFR→billboards sans reset, sa régression visuelle 4×3 et
le gate heightfield 256² à p95 combiné ≤4 ms. Le runner conserve la même page et
le même `GPUDevice`, relève la santé chaque minute et refuse page masquée, pause,
stagnation, erreur runtime ou perte de device.

La GTX 1070 Pascal passe les 12/12 portes dans `/usr/bin/chromium` 151 headed. Le
stress 12 000 particules dure 1 200 117,978 ms, produit 47 509 frames à
39,587 FPS moyens et 21 checkpoints, sans perte de device ni erreur. La matrice
globale reste volontairement non qualifiée : NVIDIA vaut `qualified`; AMD,
Intel et Apple valent `unavailable`, jamais `failed` faute de machine. Les
fiches produites sur d'autres postes peuvent être fusionnées avec `--record`;
une fiche récente remplace toujours l'ancienne afin qu'un résultat vert ne
masque pas une régression. Une fiche V17, V19, V20 ou V21 sans preuve presets est
rétrogradée en `partial`; si quatre familles qualifiées recommandent des budgets Sol différents,
la décision globale reste rouge.

V23 sécurise la fusion des fiches produites sur plusieurs machines. Chaque
record importé est requalifié depuis l'état de ses douze portes; son champ
`status` n'est plus considéré comme une preuve. La famille déclarée doit aussi
correspondre aux adaptateurs de la fiche, de la sonde, du gate matériel et aux
environnements agrégés. Une fiche NVIDIA simplement réétiquetée AMD devient
donc `failed`. La fusion hors ligne `--no-probe --record ...` n'ajoute plus de
pseudo-fiche locale vide susceptible d'écraser le record importé.

Le smoke presets V22 a aussi servi de test produit, pas seulement de contrôle
documentaire. Il a révélé puis fait corriger deux courses de redimensionnement :
une cible offscreen 2D pouvait être recréée après la dernière frame et produire
une capture noire; en 3D, la cible SSFR redimensionnée perdait l'usage
`TEXTURE_BINDING` requis par le bloom. Les douze runs finaux sont verts. Les
populations 3D valent exactement 3 000/6 000/7 000/8 000; en 2D, les valeurs
1 200/3 200/6 000/7 000 sont des plafonds et le bac du viewport qualifié borne
les trois derniers presets à 2 291 particules.

Le pack `bench:gpu-pack` V24 produit la fiche d'une machine de bout en bout en 29
étapes : self-tests, smoke des 12 combinaisons de presets, doubles calibrations/vérifications SSFR et billboards,
switch renderer, benchmark plus calibration/vérification 2×3 et gate heightfield, cinq preuves pour
chacun des budgets 2/3/4, matrice Sol, stress continu et sonde finale. Il refuse
un stress inférieur à 20 minutes, un navigateur non exécutable, l'absence de
session graphique sous Linux, ainsi qu'un clone Jean modifié ou différent du
commit homologué `9daf3ae2`. Chaque étape est journalisée dans
`qualification-manifest.json`; seul un record local `qualified` avec exactement
douze portes vertes donne un code zéro.

Le workflow manuel `.github/workflows/gpu-qualification.yml` exécute les 29 étapes de ce pack sur
un runner `self-hosted` portant le label choisi. Le runner doit exposer le GPU
physique dans une session graphique active et fournir le chemin absolu de son
Chrome/Chromium système. Rapports, PNG et manifeste sont téléversés même après
un échec, puis les fiches obtenues se fusionnent avec `bench:gpu-compat --record`.
V24 transmet famille et chemins via l'environnement Node plutôt que par
interpolation dans le shell du runner; les chemins Windows/macOS avec espaces
restent donc des arguments uniques. Le timeout workflow passe à 180 minutes pour
laisser la même campagne complète aux GPU intégrés plus lents.

Au commit Jean Timex audité `9daf3ae`, le dépôt fournit des démos et des variantes
WebGPU — dont un scan subgroup sensible aux largeurs NVIDIA/AMD — mais aucun
harnais Playwright, aucune matrice constructeur et aucun stress de device de
20 minutes. V23 compare donc la maturité de qualification, pas la vitesse ni la
qualité physique de solveurs différents.

## Budget solveur Sol V18

Le produit reste à **trois itérations fixes**. La matrice V18 agrège quinze
rapports issus du même `/usr/bin/chromium` 151 visible sur GTX 1070 : comparatif
homologué Jean Timex, quatre scènes de 10 000 pas, traction PBF et contrôle IPBF
clampé, puis trois runs à 100 000 particules pour chacun des budgets 2/3/4.

Deux itérations gagnent 15,77 % sur le p95 solveur et atteignent 17,8 ms p95 à
100 k, mais dégradent la densité de +38,69 points au cœur, +8,61 en surface et
+8,71 à +8,85 sur les long-runs. Quatre itérations améliorent ces métriques de
4,03 à 10,50 points pour un surcoût solveur de 20,38 %, mais montent à 22,2 ms
p95 à 100 k et produisent en traction une vitesse p95 8,82× celle du défaut,
avec 18,81 % de CV. Le témoin Jean reste stable à 0,82 %. La décision automatisée
est donc `keep-fixed-3`; `?iterations=4` demeure une voie de diagnostic Sol.

## Rendu 3D modulaire Luna V20/V21

Le mode 3D propose désormais **SSFR** (défaut produit), **Billboards
(particules)** et **Heightfield 256² (eau calme)** derrière un même contrat de rendu. Le sélecteur « Renderer » peut
basculer à chaud : la caméra et les réglages sont transférés, les buffers GPU sont
rebranchés, mais `Sim3D` n'est ni recréé ni remis à zéro. Le self-test dédié prouve
la continuité de l'instance, du buffer de positions et des 6 000 particules; sur
GTX 1070, la passe directe vaut 0,177 ms p50 et 0,200 ms p95.

V21 ajoute un état d'onde GPU persistant indépendant du renderer : équation
d'onde amortie, impulsions du pointeur et des corps PBF, maillage procédural,
réflexion du ciel, réfraction/absorption du fond et caustiques issues de la
courbure. Dans `/usr/bin/chromium` 151 headed sur GTX 1070, le gate mesure
0,012 ms p95 pour la propagation et 0,076 ms pour le rendu, soit 0,0885 ms
combiné contre un budget de 4 ms; il atteste aussi deux impacts d'objet et une
régression visuelle de 2 scènes × 3 calibrations puis 2 × 3 vérifications
(12/12 captures). Cette voie représente l'eau calme : SSFR reste la reconstruction des
jets, éclaboussures et volumes de particules. Le scénario de transition
SSFR → heightfield conserve le même `Sim3D`, le même buffer de positions et
6 000/6 000 particules.

Par rapport au registre de quatre adaptateurs de Jean Timex, Water2D couvre
maintenant trois reconstructions. Au commit Jean audité chaque
adaptateur possède son propre solveur et le switch vers Particles appelle
`reset()`; V20 sépare strictement simulation et rendu. Une baseline billboards
sur repos, impact, couplage et snapshot 100 k passe 12/12 calibrations puis 12/12
vérifications dans le vrai Chromium 151 visible sur Pascal. Le renderer
billboards reste une vue particulaire de diagnostic : SSFR conserve les objets,
le whitewater et la reconstruction de surface complète. Les dépôts séparés
`jeantimex/webgpu-water` et `jeantimex/threejs-water` motivent le heightfield,
mais ne font pas partie du commit `fluid` homologué : aucune comparaison de
vitesse inter-projets n'est fabriquée.

## Contrôles

| Action | Effet |
|---|---|
| Flèche (barre gauche) | sélectionner un objet • liste **Objets** + inspecteur |
| Glisser | agiter l'eau (2D et 3D 💧) |
| Clic droit (3D) | orbiter la caméra |
| Espace+glisser / H | déplacer la vue (main, comme Photoshop) |
| Barre 2D / PBF / Solides | changer de mode sans recharger (2 / 3 / 4) |
| ← → | décaler la vue |
| Molette | zoom (2D) / distance caméra (3D) ; en vol : avancer / reculer |
| F (3D) | voler dans le bac (WASD/ZQSD, Q/E haut-bas) / revenir en orbite |
| O / C | mode rochers / tout effacer |
| L (2D) | placer une lumière (point ou spot) ; « Seule source » éteint le reste |
| D / B | canard / balle |
| Clic objet | gizmo + inspecteur + liseré • Suppr / Delete : retirer |
| P (3D) | verser (maintenir le clic) |
| Espace | réinitialiser l'eau |
| V (3D) | ouvrir/fermer le sol (vidange) |

Le panneau « Options graphiques » regroupe qualité, physique, rendu eau, vues debug. En 2D : **Surface continue (anti-boules)** relâche le filtre bilatéral et augmente légèrement le recouvrement des splats; le lissage dispose de 0 à 6 passes (presets 2/4/5/6). Le bouton peut être désactivé pour retrouver la reconstruction particulaire historique. Dans « Lumière », le soleil direct et le ciel sont indépendants : **Lumière du ciel / GI** règle l'énergie ambiante, **Ambiance nuit ↔ jour** change le gradient du ciel et **Température ciel** permet une dominante froide ou chaude. Le ciel alimente les rebonds GI, le fond, la diffusion et les réflexions; le rocker reste l'interrupteur maître. Les vues particules, vitesse, pression λ, vorticité et voisins restent disponibles ; zoom/pan de la vue est persisté ; rigidité du cluster 8 pts et sprites. En 3D : le clic droit orbite indépendamment de l’outil actif; **Adhérence aux parois** attire uniquement la reconstruction SSFR vers les quatre murs et le fond, sans modifier la physique. Le sélecteur SSFR/billboards/heightfield change de renderer sans reset; le heightfield reçoit les glissés du mode interaction et les impacts de corps; chaque terme SSFR (profondeur, épaisseur, normales, Fresnel, Beer, spec, réfraction, absorption, écume) garde son curseur de poids ; orbite/vol persistés par mode. Persisté en `localStorage` par mode. En PBF + solides : rigidité du cluster, sprites des 12 points, graviers avec les rochers.

## Flags URL

Sim : `?mode=2d` · `?mode=3d` / `?mode=pbf` · `?mode=flex` · `?preset=low|med|high|ultra` · `?renderer=ssfr|hybrid|billboard|heightfield` (alias Jean `particles` accepté; `waves` alias heightfield; `compose` alias hybrid) · `?rendererswitch=ssfr|hybrid|billboard|heightfield` (self-test de continuité) · `?heightfieldimpact` (deux impulsions déterministes) · `?ipbf` (3D expérimental, amorti et clampé par défaut) · `?ipbfnodamping` (A/B rejeté au repos) · `?ipbfinterior` (recherche cœur signé, rejetée par la traction V10) · `?cpu` · `?force` · `?pcount=N` · `?resize=N` (qualification du resize à chaud) · `?fps=N` · `?fast` · `?novort` · `?nocoh` · `?vort=X` · `?rhoscale=0.5..2` (A/B densité 3D) · `?iterations=1|2|3|4` (budget PBF fixe de diagnostic) · `?adaptiveiters` (adaptation expérimentale, désactivée par défaut après le rejet V7 de deux itérations) · `?pingpongjacobi` (supprime les trois `deltaApply`, expérimental après rejet V8) · `?legacyjacobiapply` (repli explicite) · `?subgroups` (scan expérimental si supporté) · `?ssfrfull` (A/B debug pleine résolution) · `?renderstride=1|2|4|8` (force le LOD uniforme A/B; sans override, LOD GPU surface/parois/intérieur au-delà de 32 k). En 2D, `pcount` et le preset fixent une cible maximale, bornée par le nombre de particules qui tient géométriquement dans le bac; en 3D la population demandée est exacte. Le produit conserve trois itérations et les trois `deltaApply`; quatre est réservé au protocole Sol. Au-delà de 80 k, XSPH/cohésion restent actifs mais le confinement de vorticité additionnel est coupé pour tenir le budget 100 k.
Scène : `?duck` · `?ball` · `?tap` · `?drain` (sol ouvert au démarrage) · `?rock` · `?zoom=Z&zx=X&zy=Y`
Auto-test : `?selftest=N` (+ `?splash`, `?stage=K` pour borner les passes, `?scopes` pour les readbacks, `?noshade`, `?visible` pour une capture déterministe du canvas, `?gputraction` pour les 240 pas de traction isolée), `?prof` (latences p50/p95/max + heap), `?bisect` (3D : isole la passe fautive). Résultat JSON exposé sur `window.__result` / `window.__done`.

## Benchmarks reproductibles

`npm run bench` lance Vite et Chromium, injecte une graine déterministe puis agrège trois runs par scène. Le rapport JSON contient p50/p95 des frames et du temps total, état physique initial/final, dérives et erreurs. Les scènes presets conservent aussi l'identifiant, les valeurs des contrôles et les réglages effectivement appliqués. Quand l'adaptateur expose `timestamp-query`, il ajoute automatiquement les p50/p95 de chaque passe compute ; sinon les timings de frame CPU restent disponibles. Les logs d'avancement vont sur stderr afin que stdout reste un JSON exploitable.

```bash
npm run bench -- --list
npm run bench -- --scene rest-2d-cpu --runs 5 --output bench.json
npm run bench -- --scene all --runs 30 --output bench-gpu.json
npm run bench -- --scene rest-2d-cpu --runs 30 --warmup 20 --output bench-warm.json
npm run bench -- --chromium /usr/bin/chromium --headed --scene rest-3d-pbf
npm run bench -- --chromium /usr/bin/chromium --headed --scene scan-80k-3d-pbf --subgroups
npm run bench -- --chromium /usr/bin/chromium --headed --scene resize-12k-to-100k-3d-pbf
npm run bench -- --chromium /usr/bin/chromium --headed --scene gpu-longrun-impact-3d-pbf --warmup 0 --runs 1
npm run bench -- --chromium /usr/bin/chromium --headed --scene gpu-longrun-impact-3d-pbf --iterations 2 --warmup 0 --runs 1
npm run bench -- --chromium /usr/bin/chromium --headed --scene gpu-longrun-impact-3d-pbf --jacobi-ping-pong --warmup 0 --runs 1
npm run bench -- --chromium /usr/bin/chromium --headed --scene gpu-longrun-impact-3d-pbf --ipbf --warmup 0 --runs 1
npm run bench -- --chromium /usr/bin/chromium --headed --scene gpu-traction-3d-pbf --ipbf-interior --warmup 0 --runs 3 --output traction-interior.json
npm run bench -- --chromium /usr/bin/chromium --headed --scene gpu-longrun-rest-3d-pbf --rho-scale 1.24 --warmup 0 --runs 1
npm run bench -- --chromium /usr/bin/chromium --headed --scene scale-100k-3d-pbf --runs 1 --render-stride 1 --screenshot ref.png
npm run bench:cross -- --jean-root /tmp/jeantimex-fluid --chromium /usr/bin/chromium --headed
npm run bench:cross -- --jean-root /tmp/jeantimex-fluid --physics-readback --chromium /usr/bin/chromium --headed
npm run bench:cross -- --jean-root /tmp/jeantimex-fluid --homologated --chromium /usr/bin/chromium --headed
npm run bench:cross -- --jean-root /tmp/jeantimex-fluid --homologated --solver-windows 30 --chromium /usr/bin/chromium --headed
npm run bench:cross -- --homologated --water-iterations 2 --settling-windows 2 --solver-windows 30 --chromium /usr/bin/chromium --headed
npm run bench:cross -- --homologated --settling-windows 2 --solver-windows 30 --water-legacy-passes --headed
npm run bench:cross -- --homologated --water-pass-parity --settling-windows 0 --solver-windows 1 --headed
npm run bench:cross -- --homologated --water-jacobi-parity --settling-windows 2 --solver-windows 30 --headed
npm run bench:apic -- --runs 3 --solver-windows 30 --settling-windows 2 --jean-root /tmp/jeantimex-fluid --chromium /usr/bin/chromium --headed
npm run bench:apic -- --scene rotation --transfer apic --runs 1 --solver-windows 1 --settling-windows 0 --chromium /usr/bin/chromium --headed
npm run bench:apic-matrix -- apic.json pic.json flip.json matrix.json
npm run bench:apic-suite -- rest.json dam.json rotation.json impact.json suite.json
npm run bench:apic-longrun -- --steps 10000 --checkpoint-stride 250 --resume --chromium /usr/bin/chromium --headed
npm run bench:summary -- bench-gpu.json bench-summary.json 5
npm run bench:iterations -- cross-3.json cross-2.json longrun-3.json longrun-2.json iteration-ab.json
npm run bench:solver-iterations -- --help
npm run bench:gpu-pack -- --family nvidia --chromium /usr/bin/chromium --jean-root /tmp/jeantimex-fluid --output-dir qualification/nvidia
npm run bench:jacobi -- cross-legacy.json cross-pingpong.json longrun-legacy.json longrun-pingpong.json jacobi-ab.json
npm run bench:traction -- traction-pbf.json traction-clamped.json traction-interior.json traction-ab.json
npm run bench:visual -- --update-baseline --runs 3 --baseline-dir benchmarks/visual-baselines/local-ssfr-v1 --chromium /usr/bin/chromium --headed
npm run bench:visual -- --runs 3 --baseline-dir benchmarks/visual-baselines/local-ssfr-v1 --artifacts-dir benchmarks/visual-runs/local-verify --chromium /usr/bin/chromium --headed
npm run bench:visual -- --realism-audit --update-baseline --runs 3 --chromium /usr/bin/chromium --headed
npm run bench:visual -- --realism-audit --runs 3 --chromium /usr/bin/chromium --headed
npm run bench:visual -- --renderer billboard --runs 3 --baseline-dir benchmarks/visual-baselines/gtx1070-chromium151-billboard-v1 --chromium /usr/bin/chromium --headed
npm run bench -- --scene renderer-switch-3d-pbf --runs 1 --chromium /usr/bin/chromium --headed
npm run bench -- --scene heightfield-calm-3d-pbf --runs 1 --warmup 60 --chromium /usr/bin/chromium --headed --screenshot benchmarks/heightfield-calm-v21.png --output benchmarks/heightfield-v21.json
npm run bench:visual -- --renderer heightfield --runs 3 --baseline-dir benchmarks/visual-baselines/gtx1070-chromium151-heightfield-v1 --chromium /usr/bin/chromium --headed --output benchmarks/heightfield-visual-v21.json
npm run bench:heightfield-gate -- --input benchmarks/heightfield-v21.json --capture benchmarks/heightfield-calm-v21.png --visual benchmarks/heightfield-visual-v21.json
npm run bench:physics -- --steps 10000 --particles 384 --output physics.json
```

Le CLI privilégie un Chromium système détecté dans `/usr/bin`, avec repli sur le binaire fourni par Playwright. `--chromium` impose un exécutable précis et `--headed` utilise une fenêtre réelle. `--subgroups` demande explicitement la feature et active le scan expérimental; le portable reste le défaut, car l'A/B Pascal accélère les kernels sans gain 100 k significatif. `--render-stride 1|2|4|8` force une variante LOD uniforme; sans override, la 3D au-delà de 32 k conserve la surface libre, échantillonne la peau de paroi et pondère l'intérieur via une liste d'indices GPU. Les rapports publient aussi `rendererKind`, `rendererTransition`, `heightfield`, `vorticityPassActive`, `subgroupScanActive`, `capacityTransition` et `aliveCompaction`. `--screenshot` capture le canvas de l'unique run sans les overlays. `--software` force SwiftShader et ajoute explicitement `?force`; un timeout ou un résultat `ok:false` fait échouer la commande. Sans ce drapeau, un adaptateur logiciel reste bloqué par les garde-fous du produit. Le manifeste versionné couvre repos/impact en 2D CPU et GPU, PBF 3D, les switchs SSFR→billboards et SSFR→heightfield, les scènes heightfield eau/objet et optique, PBF + clusters 3D, les profils `scan-80k-3d-pbf`, `scale-100k-3d-pbf`, `compact-100k-3d-pbf` et `resize-12k-to-100k-3d-pbf`, hors jeu par défaut pour les charges de qualification.
`npm run bench:cross` démarre en parallèle Water2D et un clone local de
`jeantimex/fluid`, puis mesure les deux dans un unique contexte Chromium système.
Le contrat aligne 1280×720@1, Pascal et 2 860 particules réelles, vérifie canvas,
erreurs et perte de device, et conserve des captures par run. Il publie les
cadences de présentation côte à côte mais force `speedRatio:null` : la démo Jean
est un SPH explicite et Water2D un PBF, donc ces intervalles vsync ne sont pas des
temps solveur comparables. Le clone Jean doit avoir ses dépendances installées;
le runner ne modifie pas ses sources.
`--physics-readback` ajoute une instrumentation éphémère aux réponses Vite Jean :
l'instance est exposée dans la page et le buffer de positions reçoit `COPY_SRC`.
Le runner lit alors positions, vitesses et densités après la chauffe et après la
fenêtre mesurée, sans écrire dans le clone. Il vérifie finitude, domaine et compte,
mais conserve aussi `physicsRatio:null` tant que scène, unités et noyaux diffèrent.
`--homologated` implique ce readback et injecte le même dam-break Float32 dans
les deux applications. Le contrat fixe 2 860 particules, le bac ouvert, la
gravité, `h`, `dt=1/120`, 60 pas physiques de chauffe et 240 pas mesurés. Un
amorçage GPU est réinitialisé avant la scène. Le temps solveur exclut le rendu;
les densités finales sont recalculées avec le même noyau spikyPow2, séparément
au cœur et à la surface. Les débits particule-pas restent publiés côte à côte
avec un ratio nul : un pas PBF/Jacobi et un pas SPH explicite n'ont pas le même
contenu algorithmique.
`--solver-windows N` (1 à 30) répète, sur le même device, la réinitialisation,
les 60 pas de chauffe et les 240 pas mesurés. Le rapport sépare le premier
amorçage de la distribution établie, calcule son CV et échantillonne par
`timestamp-query` le dernier pas de chaque fenêtre. Water2D et Jean publient
ainsi p50/p95 par passe; si la feature manque, le temps mur reste disponible.
Le profilage ne timestamp pas les 239 autres pas et ne comprend jamais le rendu.
`--settling-windows N` écarte par défaut deux fenêtres complètes avant cette
distribution. `--water-legacy-passes` rétablit le graphe compute 2D historique
pour l'A/B; `--water-pass-parity` compare legacy/optimisé après un pas issu du
même buffer initial et fait échouer le contrat hors enveloppe Float32 mesurée.
`--water-iterations 1|2|3|4` verrouille le budget PBF; l'état est relu après
chaque fenêtre, hors chronométrage, pour publier 30 mesures de densité
cœur/surface. `bench:iterations` applique les gates V7 (gain p95 ≥10 %, densité
≤ baseline +2 points et 4×10 k conservatif) et retourne volontairement un code
non nul quand le candidat doit être rejeté.
`bench:solver-iterations` étend la décision à 2/3/4 avec cinq preuves par budget :
comparatif croisé, quatre long-runs, traction PBF, témoin clampé et 100 k. Le
rapport refuse tout mélange d'environnements et conserve Jean Timex comme
contrôle de charge; le rejet d'un candidat est une décision valide, pas une
erreur de mesure.
`--water-legacy-jacobi` sélectionne la baseline à trois `deltaApply`; sans lui,
le runner homologué active le ping-pong V8. `--water-jacobi-parity` compare les
deux graphes depuis le même état. `bench:jacobi` applique les gates V8 : trois
corrections fixes, 21→18 passes, gain p95 ≥8 %, densités à ±2 points et quatre
long-runs de 10 000 pas. Sur Pascal, seul le gain échoue (1,60 %); le code non
nul et la recommandation `keep-legacy-delta-apply` sont donc intentionnels.
`bench:traction` confronte trois rapports de la scène isolée 16³ : PBF, IPBF
clampé et `--ipbf-interior`. Il exige trois courbes de 240 pas dans un vrai
`/usr/bin/chromium` visible, puis borne conservation, répétabilité, déformation,
énergie, vitesse et agrégation. Sur Pascal, le cœur signé sort du domaine sur
2/3 runs et le gate retourne volontairement un code non nul avec
`keep-density-clamp`.
`npm run bench:apic` charge l'oracle Float64 et le PBF WebGPU dans le même
contexte Chromium. `--scene rest|dam-break|rotation|impact` sélectionne un état
déterministe de 2 860 particules et `--transfer apic|pic|flip` le transfert. Le
dam-break canonique mesure 3 runs × 30 fenêtres indépendantes. Le gate couvre
identité initiale, masse, domaine, dépassement brut des parois, divergence,
densité cœur/surface, répétabilité, captures et audit du transfert sélectionné.
La qualification exige `/usr/bin/chromium --headed` et un adaptateur matériel
identifié. `bench:apic-matrix` applique ensuite des seuils propres à APIC, PIC et
FLIP et une enveloppe d'éjection propre à la scène. `--attempts-per-run 2`
rejoue entièrement un run interrompu, publie les événements Playwright et
relance Chromium si nécessaire après vérification du même GPU. Tous les ratios
PBF↔grille restent `null`. `bench:apic-suite` exige ensuite les quatre contrats,
le même Chromium matériel, le même commit Jean propre, 36 audits et toutes les
portes de matrices vertes. Voir [`APIC.md`](docs/research/APIC.md) et les preuves dans
`benchmarks/README.md` (archive locale absente : `benchmarks/README.md`).
`npm run bench:apic-longrun` ne répète pas des fenêtres : chaque profil avance
une trajectoire continue de 10 000 pas, avec checkpoints d'énergie mécanique,
divergence, vorticité et bruit FLIP. Le rapport est réécrit après chaque profil
et `--resume` conserve les profils déjà valides. La rotation longue utilise un
plafond fermé explicite, car le rectangle de la scène courte dépasse
géométriquement l'ouverture lorsqu'il accomplit une rotation complète.
`npm run bench:visual` pilote lui aussi un Chromium système, fenêtré par défaut.
`--update-baseline` exige au moins trois captures par scène et versionne leur
médoïde, son hash, la répétabilité et l'enveloppe runtime. Sans ce drapeau, le
runner produit de nouvelles captures et compare RMSE, erreur absolue, pixels
modifiés, SSIM et histogrammes sur repos, impact, PBF + solides et 100 k. Il
échoue aussi si le compte, les trois itérations legacy ou le LOD attendu changent.
`--realism-audit` active le protocole V25 : cinq scènes SSFR × angles frontal et
oblique, 64 frames synchronisées, huit prélèvements temporels de quatre masques,
onze vues de diagnostic et mesures de nappe de paroi, écume surexposée,
chevauchement eau/opaque, pinholes et variation temporelle p95. Les valeurs brutes
sont conservées; les ratios rares utilisent des planchers de répétabilité
versionnés afin qu'un écart de quelques pixels ne produise pas un faux CV rouge.
Le mode `--headless` existe pour le diagnostic mais n'est pas une preuve
canonique; une baseline matérielle doit rester propre à une famille GPU et un
major Chromium. Les références Pascal V9 et leurs rapports sont décrits dans
`benchmarks/README.md` (archive locale absente : `benchmarks/README.md`).
Le CLI applique par défaut 120 frames de chauffe non mesurées avant l'état
physique initial; `--warmup N` permet de choisir de 0 à 300. En mode CPU, le
rapport sépare aussi `cpuSolveTiming` du temps de frame afin de distinguer le
solveur des pauses de l'ordonnanceur navigateur.
`npm run bench:physics` exécute hors rendu les quatre scènes canoniques CPU
repos, dam-break, rotation et impact. Il échoue sur NaN, perte en domaine fermé
ou dérive de volume supérieure à 1 %, et publie la densité relative p50/p95.
Les scènes `gpu-longrun-{rest,dam-break,rotation,impact}-3d-pbf` appliquent le
même contrat à 6 000 particules pendant 10 000 pas dans WebGPU : positions,
vitesses, corps, domaine, mouvement effectivement observé et densité
post-projection totale/intérieure/signée. `--rho-scale 0.5..2` sert uniquement
aux A/B de calibration; le défaut reste 1, car 1,24 n'améliore pas les quatre
scènes d'au moins 20 % et coûte 6,97 % de runtime sur la GTX 1070. `--ipbf`
active la voie implicite 3D amortie : sur ces quatre scènes, elle réduit l'erreur
intérieure p95 de 72,27–87,91 % pour +1,79 % de runtime cumulé. Voir
[`IPBF.md`](docs/research/IPBF.md) pour le contrat, les limites et les preuves.

## Architecture

```
src/
├─ boot.ts                 menu 2D/3D (aucun shader, aucun GPU)
├─ main.ts / main3d.ts     bootstraps 2D/3D, UI, boucle à pas fixe, harnais self-test
├─ sim.ts                  solveur PBF de référence (CPU JS)
├─ simGpu.ts / wgslComp.ts orchestration + kernels compute 2D
├─ sim3d.ts / wgsl3d.ts    idem 3D + shaders SSFR (passes nommées)
├─ jacobiMomentum.ts       accélération heavy-ball historique du PBF
├─ ipbf.ts                 oracle CPU énergie/Hessienne du vrai IPBF 3D
├─ apicFlip2d.ts           oracle CPU Float64 APIC/PIC/FLIP sur grille MAC
├─ apicBenchmark2d.ts      adaptateur à la scène 2D homologuée
├─ ssfr.ts                 contrat 3D : vues debug, poids par terme, packing uniforme
├─ renderer.ts / render3d.ts  graphes de rendu 2D / 3D
├─ persist.ts              sauvegarde des réglages
└─ ibl.ts                  latlong procédural (spéculaire + irradiance)
```

**Solveurs (PBF, Macklin & Müller 2013; IPBF, Diaz et al. 2025)** : le défaut PBF calcule les multiplicateurs λ avec poly6/spiky et `s_corr`, puis applique un Jacobi accéléré par momentum heavy-ball borné. Cette accélération n'est plus appelée IPBF. La voie 3D opt-in IPBF minimise directement `1/2 Σ max(ρ/ρ₀−1,0)²` par Newton local : gradient et Hessienne exacts du poly6, approximation diagonale positive du terme indéfini, inversion symétrique 3×3 et relaxation Jacobi 1/2. À la dernière itération, une solution souple `alpha*=1/1000` pilote l'amortissement énergétique des équations 16–18; l'absence de damping est rejetée par le test de repos. Puis XSPH, confinement de vorticité et cohésion d'Akinci restent communs. Voisinage par counting sort atomique sur grille régulière (scan préfixe mono-workgroup en 2D, hiérarchique multi-workgroup en 3D, scatter atomique; variante subgroup 3D opt-in). En 3D, la grille est construite sur les positions prédites puis `pv`, `vel`, `qq`, `qv` et `alive` sont physiquement regroupés par cellule avant les passes de voisinage; `sidx` devient alors identitaire. Corps flottants : accumulation atomique bornée (virgule fixe 1/256, ≤2048 contributeurs) puis intégration — entièrement parallèle. Émission/compaction sans trous via scan hiérarchique des vivants au-delà de 32 768, avec repli monogroupe, puis insertion hashée au robinet.

**APIC/PIC/FLIP 2D (Jiang et al. 2015)** : l'oracle de recherche transporte une
matrice affine 2×2 par particule, dépose les vitesses sur une grille MAC,
projette la pression puis reconstruit les vitesses particulaires. V12 qualifie
le dam-break, V13 le repos, V14 la rotation et V15 l'impact en APIC/PIC/FLIP
3×30; le gate global couvre 36 runs et 1 080 fenêtres candidates. V16 ajoute
120 000 pas continus et tranche `defer-webgpu-port-keep-apic-oracle`. Cette voie
CPU Float64 reste donc séparée de `Sim`/`SimGPU`.

**Rendu** : 2D = screen-space fluids (sprites additifs anisotropes → champ rgba16float → blur bilatéral → bloom quart de résolution → shade procédural). 3D = contrat modulaire avec SSFR, billboards directs et heightfield 256². SSFR suit billboards ellipsoïdes Yu & Turk + `frag_depth` → profondeur brute → épaisseur additive (corde) → gaussienne d'épaisseur → filtre narrow-range Truong & Yuksel i3D 2018 → curvature flow van der Laan 2009 → upsample bilatéral des champs demi-résolution → normales depuis le depth → shade à termes nommés : Fresnel Schlick, Beer-Lambert, speculaire, réfraction IOR, absorption, écume de silhouette, fenêtre de Snell sous l'eau. Le heightfield propage une équation d'onde amortie sur GPU et produit réflexion, réfraction/absorption et caustiques depuis gradient/courbure. Chaque terme SSFR a un poids et une vue debug. Les compteurs actifs de corps, rochers, lampes et points solides bornent les boucles du shader, indépendamment de la capacité préallouée des buffers. Whitewater Ihmsen/Akinci (2012) : jusqu'à 4000 particules secondaires spray / foam / bulles, profondeur logicielle contre le champ SSFR (y compris en demi-résolution). Presets 3D : Moyenne 6 000, Haute 7 000, Ultra 8 000 (2 sous-pas, CF 3–4, 100 % / netteté haute). Repli auto si FPS bas (résolution, puis CF, puis lissage).

## Limites connues

- WebGPU requis (pas de repli WebGL).
- Grille 2D plafonnée à 16 383 cellules ; grille 3D hiérarchique plafonnée à 1 048 576 cellules ou à une limite plus basse imposée par l'adaptateur.
- Adaptateurs non identifiés/logiciels traités comme non fiables (protection machine).

## Rendu 3D et environnement

L’ordre actif et les critères sont dans [`ROADMAP.md`](docs/archive/ROADMAP-2026-10-03.md).
La [revue du workspace](docs/archive/CODE-REVIEW-2026-09-05.md) constate des défauts de
contact et d’horloge. Dernière vérification : 533 tests, lint et build verts,
après correction concurrente du typage. Aucune nouvelle qualification GPU.

Les références et décisions antérieures restent consultables à la demande :
[`ROADMAP-HISTORY.md`](docs/archive/ROADMAP-HISTORY.md) (lots V/F),
[`VISUAL.md`](docs/archive/VISUAL.md) (audit visuel), [`FUTURE.md`](docs/archive/FUTURE.md) (pistes),
[`REVIEW.md`](docs/archive/REVIEW.md) et [`AUDIT-2026-09-05.md`](docs/archive/AUDIT-2026-09-05.md)
(audits datés), [`GROK-HANDOFF.md`](docs/archive/GROK-HANDOFF.md) (ancienne passation).

## Limites du solveur (honnêteté)

- L'IPBF est encore expérimental, 3D et opt-in : solveur principal à `alpha=0`, pas borné à 0,45 espacement et voisinage reconstruit seulement au pas suivant. Le damping est actif par défaut; il laisse un biais intérieur signé final de −1,6 à −1,8 % sur la GTX 1070. La variante cœur signé centre mieux la densité sur les long-runs, mais la traction V10 révèle agrégation, injection d'énergie et sorties du domaine; elle est rejetée.
- L'APIC/PIC/FLIP 2D est un oracle CPU hors produit. Les quatre scènes sont
  qualifiées 3×30 sur Pascal, agrégées par un gate 96/96 et prolongées par
  12×10 000 pas continus. La décision V16 diffère le portage WebGPU : PIC dissipe
  presque toute la rotation et FLIP conserve jusqu'à 33,36 % d'énergie de bruit
  hors champ lissé. Son temps ne doit pas être comparé par ratio au PBF WebGPU.
- PBF + solides 3D : 12 particules de shape-matching par corps, mesh CSG posé par polar 3×3 et squash visuel depuis le RMS du cluster. Ce n'est pas un solveur Flex unifié ni un objet 100 % particulaire. En 2D : contacts Coulomb unifiés + shape-matching 8 pts (polar atan2, rigidité, sprites) ; mesh CSG posé par `ang` et squash par covariance du cluster. Whitewater cluster = vitesse + **strain** `|p − R q|` (pas un jacobien de déformation complet). Caustiques d'objets (disque + anneaux du cluster, pas une photon map) ; godrays 2D à 5 échantillons (corps+rochers) ; godrays de lampes 3D (2 lampes × 5 samples, `diskShadow`) ; ombres de lampes 3D (corps + 8 rochers), pas une shadow map. Ménisque 2D = bande de distance aux parois, pas une physique capillaire.
- Rochers 3D : sphères dynamiques en PBF et PBF + solides (poussée de l'eau, Coulomb, collisions). Pas un granulaire Macklin (pas de tas de grains).
- Bloom 3D : passe quart de résolution (extract + flou + additif) en plus du glow ACES local.
- IBL : latlong procédural 128×64 + irradiance 32×16 (rebake soleil), **pas** un .hdr studio.

## Crédits

- Macklin & Müller, *Position Based Fluids*, ACM TOG 2013 ; *Unified Particles* 2014
- Diaz, Hsu, Montalvo-Ruiz, Giles, Yuksel, *Implicit Position-Based Fluids*, SIGGRAPH Asia 2025 (voie 3D énergie/Hessienne opt-in)
- Jiang et al., *The Affine Particle-In-Cell Method*, ACM TOG / SIGGRAPH 2015
- Van der Laan et al., *Screen Space Fluid Rendering*, GDC 2010
- Akinci et al. 2012 (cohésion/bordes) · Fedkiw (confinement de vorticité) · XSPH (Monaghan)
- Inspirations open source : [jeantimex/fluid](https://github.com/jeantimex/fluid), [matsuoka-601/WebGPU-Ocean & Splash](https://github.com/matsuoka-601/webgpu-ocean), [dli/fluid](https://github.com/dli/fluid), [SebLague/Fluid-Sim](https://github.com/SebLague/Fluid-Sim)

## Licence

[MIT](./LICENSE)
