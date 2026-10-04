# Water2D — passation à Grok

> **Passation historique, remplacée pour la reprise.** Lire [ROADMAP.md](ROADMAP-2026-10-03.md)
> et le [handoff du 12 septembre](HANDOFF-GROK-2026-09-12.md) pour le lot actuel,
> et [AI-WORKFLOW.md](../../AI-WORKFLOW.md). La [revue actuelle](CODE-REVIEW-2026-09-05.md)
> a vérifié HEAD `f576c0f` + workspace : 533 tests, lint et build verts après
> correction concurrente ; R0b reste ouvert pour le smoke GPU du bundle.
> Les statuts, HEAD et instructions ci-dessous décrivent un état antérieur.

État au 5 septembre 2026, **mis à jour après R0 + R1a**. Point d’entrée de
reprise, sans dépendre de l’historique de conversation.

## 1. À comprendre en une minute

- Cible : un atelier aquatique **plus beau, intéressant et fluide**, une eau
  convaincante de près, de loin, depuis l’extérieur et sous l’eau ; canards et
  balles creuses flottant de façon plausible, même à faible gravité non nulle.
- Garder 2D, 3D PBF et mode solides. Pas de Figma. Une refonte est autorisée
  si nécessaire, mais procéder par contrats et tranches vérifiables, pas par
  réécriture générale préalable.
- Stack : TypeScript, Vite, WebGPU/WGSL, Vitest, Playwright. PBF reste le socle.
  SSFR et heightfield existent déjà ; l’hybride doit être qualifié, pas présumé
  meilleur. Plus de particules ne signifie pas automatiquement meilleure eau.
- **R0–R2 clos. R3 oracle livré** : intervalles immergés AABB (dehors et
  dedans), radiance linéaire, branchés heightfield + SSFR. **Prochaine
  action : R4** (surface continue, frange). R3 ≠ nappe déjà belle.
- Lecture initiale : ce fichier. Lire ensuite les sections 4–8 de
  [l’audit](AUDIT-2026-09-05.md) pour un lot d’optique/physique. Les anciennes
  sections V/F de `ROADMAP.md`, `REVIEW.md` et `FUTURE.md` sont un historique,
  pas des priorités concurrentes. Ne pas charger tout cet historique par défaut.

## 2. État exact remis

Workspace : `/home/legoussejerome/dev/clones/Water2D`, branche `main`, HEAD
`37da970`. **Le commit ne représente pas l’app actuelle** : nombreux fichiers
modifiés et non suivis, dont des modules indispensables. Aucun commit de
passation, reset, nettoyage ou transfert distant n’a été effectué.

Si Grok travaille ici, conserver intégralement le workspace. S’il travaille
ailleurs, lui fournir une copie complète des sources, tests, scripts, lockfile,
configurations et documents, ainsi que les preuves pertinentes de `benchmarks/`.
Un clone du HEAD ou un simple `git diff` excluant les fichiers non suivis ne
suffit pas. Exclure les secrets et `node_modules/` ; refaire les dépendances
dans la copie. Ne rien publier ni pousser sans demande de l’utilisateur.

### Vérifications après R0 + R1a (5 septembre 2026)

| Contrôle | Résultat |
|---|---|
| `npm run typecheck` / `npm run lint` | Passent |
| `npm test` | **505/505 tests, 63 fichiers** (après R3) |
| `npm run build` | Passe (`dist/assets/main3d-BmPGDlNH.js`) |
| `git diff --check` | Passe |
| Smoke GPU `scripts/navigation-smoke.mjs` | **3/3 scènes** SSFR / heightfield / flex ; preuves dans `benchmarks/grok-r1-nav-001/` |
| Manifeste R0 | `benchmarks/grok-r0-2026-09-05/MANIFEST.md` |
| GPU déclaré | NVIDIA GeForce GTX 1070 ; Chromium `/usr/bin/chromium` ; preview dédié `:4188` (pas 4179) |

Les tests verts ne qualifient ni le réalisme de l’eau ni la stabilité
temporelle des shaders. Le passage sandboxé historique (7 échecs CLI) n’a
pas été reproduit avec sous-processus autorisés.

### Modifications R1a à conserver

| Fichiers | État réel / limite |
|---|---|
| `src/navigation3d.ts` | **Branché** à `main3d.ts` : `setCameraMode3D`, `recenterCamera3D`, `SwimMotion3D`, `moveCameraInTank3D`. Pas de collision flotteurs/rochers. |
| `src/cameraInput3d.ts`, `tests/cameraInput3d.test.ts` | Capture pointeur, blur ≠ reset Espace, frames caméra en pause, bornes de vue. |
| `src/main3d.ts` | Plus de `enterFly` / `exitFly` / `FLY_SPEED`. F hors champs de saisie, même si un bouton est focalisé. Caméra sale rendue avec `frameOnce(..., false)` pendant la pause. |
| `src/persist.ts` | Bornes alignées sur `FLY_BOUNDS` / dist 36–5000 ; anciennes sauvegardes relues. |
| `index.html`, `src/panel.ts` | Meta viewport, Orbite/Nager/Recentrer, pad tactile 48 px, label panneau stable, outils décalés sous 720 px. |
| `scripts/navigation-smoke.mjs` | `npm run bench:navigation` |
| `src/panel.ts`, `index.html`, `src/main.ts`, `src/main3d.ts` | R2 : Simple/Expert persisté, playbar Pause/Eau, inspecteur idle, `--chrome-h` pour petit écran / zoom 200 %. |
| `src/waterMedium3d.ts`, `tests/waterMedium3d.test.ts` | R3 : IOR 1,33, AABB d’eau, longueur de trajet, radiance linéaire, WGSL partagé. |

Le reste des modifications du workspace vient des travaux antérieurs. Ne pas
en attribuer la totalité à cette tranche et ne pas les annuler.

### Preuves disponibles et ce qu’elles ne prouvent pas

- `benchmarks/product-audit-2026-09-05/` : six JPEG acceptés, défauts UI/eau.
  `02-options-3d.jpg` est une capture tronquée exclue ; utiliser
  `02-options-full.jpg`. Vues étroites ≠ téléphone physique.
- `benchmarks/water-realism-audit-2026-09-05-reflection-verified/` : 8/8
  captures/états runtime valides avant la dernière extraction caméra ; pas
  une certification esthétique et pas la qualification du code actuel.
- `benchmarks/water-realism-audit-2026-09-04-contact-verified-matrix/` :
  **55/1536 images hors seuil**, sur cinq séquences canard. Dette encore
  ouverte ; les captures ultérieures ne l’effacent pas.
- `benchmarks/water-realism-audit-2026-09-05-plane-oracle-first/` : premier
  cas de l’oracle indépendant plan/SDF. `scripts/waterContactOracle.mjs` et
  le hook `__renderPlaneContactAudit` restent un prototype. Contrat actuel :
  heightfield aplati, flotteur unique, caméra émergée, visibilité explicite,
  couverture ≥95 % à 1,5 pixel natif. Manquent notamment les faux positifs,
  la qualification temporelle et une référence pour la surface SSFR agitée.

## 3. Roadmap exécutable, tous domaines

Les charges reprennent l’audit : jours-ingénieur concentrés, vérification
comprise, **pas durée d’exécution ni budget de tokens garanti**. Total indicatif
33–63 j-i hors IA intégrée, attente matériel et grosse production d’assets ;
réestimer après le prototype optique et dédupliquer les travaux transverses.
Niveaux E/M/H définis en section 6, indépendamment des noms de modèles.

| Lot / état | Résultat attendu et sortie vérifiable | Dépendance | Effort IA / charge |
|---|---|---|---|
| **R0 — clos** | Base verte, build rejoué ; contrat/limites d’oracle documentés ; manifeste `benchmarks/grok-r0-2026-09-05/`. Oracle contact toujours R3/R4. | — | fait |
| **R1 — R1a livré** | Orbite/Nager/Recentrer branchés ; pas de téléportation F/boutons ; inertie ; parois du bac ; gestes annulables ; clavier/pad ; caméra en pause. 20× F et smoke GPU 3 scènes. **Pas** de collision flotteurs/rochers. | R0 | fait ; collisions objets hors contrat |
| **R2 — livré** | Simple par défaut (sous-pas, curvature, sliders SSFR masqués) ; Pause et Réinit. eau dans la barre ; Espace ne reset plus ; inspecteur replié à vide ; panneau borné au viewport ; chrome 360 px et 640×360 sans chevauchement. | R0/R1 | fait |
| **R3 — oracle livré** | `immersedPathLength3D` : chord à travers les parois, nappe plane ; Beer linéaire avant tonemapping. Heightfield et SSFR partagent le WGSL. Surface agitée / frange / Snell complet : R4/R5. | R0 | fait (nappe plane) |
| **R4 — à faire** | Surface principale continue, sans grosses billes/frange blanche/trous ; silhouette et petites gouttes crédibles ; stabilité temporelle. Comparer SSFR et hybride sur états comparables. | R3 | H puis M / 3–6 j |
| **R5 — à faire** | Immersion continue : ligne d’eau, Snell, réflexion interne totale, absorption par distance, fond/parois/objets, caustiques. Aucun brouillard appliqué hors du volume d’eau. | R1/R3, qualifier avec R4 | H / 3–6 j |
| **R6 — à faire** | Densités et échelle compréhensibles, immersion locale, redressement/traînée, échanges eau/objet ; gravité faible/nominale, dense qui coule, convergence 30/60 Hz. Gestes indépendants de la fréquence d’événements. | R0, contrat surface R3 | H puis M / 3–5 j |
| **R7 — à faire** | Budget de frame p95/p99, profils 30/60 FPS, régulation avec hystérésis, mémoire et passes inutiles ; physique distincte de l’affichage. Trois runs de 60 s après chauffe sur GPU déclaré. | R0, rejouer après R4/R5 | M/H / 3–6 j |
| **R8 — à faire** | Une scène de référence belle par défaut : décor, matériaux à l’échelle, lumière, ombres et flotteurs cohérents ; ensuite deux ambiances et son discret désactivable. Avant/après mêmes cadrages. | R2/R3, finition R4 | M/H / 3–6 j |
| **R9 — à faire** | Trois expériences courtes : flottabilité, barrage/écoulement, vagues ; libre exploration, résultat lisible et relance immédiate. Parcours utilisateur, pas seulement écrans ajoutés. | R2/R6 | M, E pour contenu / 3–5 j |
| **R10 — à faire** | Undo/redo, duplication, bibliothèque, import/export versionné, capture ; replay borné dans un second sous-lot. Annulation et migration testées. | R2/R12 | M/H / 3–6 j |
| **R11 — à faire** | 2D : eau/éclairage, visuels moins répétitifs, deux scènes propres à la 2D, interactions communes ; ne pas copier une interface 3D à l’identique. | R2, conventions R6 | M / 2–4 j |
| **R12 — amorcé** | Extraire caméra/inputs, état, bindings et diagnostics à mesure des besoins ; schéma et migrations. Pas de réécriture des solveurs. | R0, réparti R1/R3/R10 | M/H / 2–4 j |
| **R13 — continu** | Installation vierge, CI, GPU/navigateurs/appareils, reprise après erreur, licences, régressions visuelles/perf. Rapporter explicitement les plateformes non testées. | Chaque lot, clôture globale | M/H / 2–4 j + matériel |
| **A1 — option à confirmer** | Assistant d’expériences dans l’app : propositions structurées, prévisualisation/annulation, bornes et sécurité serveur. Aucun LLM par frame, aucune clé côté client. | R10/R12 + choix utilisateur | H puis M / 4–8 j hors total |

Ordre : **R0 → R1/R2 → R3 → R4/R5**, avec R6/R7 sur les mêmes scènes ;
définir tôt la scène R8, la finir après les corrections optiques. Puis R9,
R10/R11. R12/R13 accompagnent chaque tranche. Ne pas lancer tous les lots
simultanément. Pas d’agents supplémentaires sans demande explicite.

Les modules LLM ne sont pas présents dans les sources applicatives examinées.
« IA meilleure » n’autorise pas à inventer une fonctionnalité existante ni à
introduire un service payant : A1 reste à confirmer. L’auto-qualité graphique
doit rester déterministe et ne consommer aucun token.

## 4. Ticket R0 → R1a — **exécuté le 5 septembre 2026**

Les sous-tickets R0b, R1a, R2 et l’oracle R3 sont faits. **Suite : R4**
(surface continue). L’oracle R3 est une nappe plane, pas une SSFR agitée.

### Contrat d’origine (conservé)

**Objectif observable :** depuis la vue extérieure, choisir Nager sans changer
de point de vue, traverser la ligne d’eau par le dessus du bassin, revenir en
Orbite sans saut et retrouver un cadrage complet avec Recentrer.

Lecture ciblée : `src/camera3d.ts`, `src/navigation3d.ts`, leurs tests ; chercher
dans `src/main3d.ts` les symboles `enterFly`, `exitFly`, `flyKeys`, `toolHud`,
`frameOnce`, `__gpuHealth`. Puis `clampView3` dans `src/persist.ts`, les contrôles
dans `index.html`/`src/panel.ts` et leurs tests. Numéros de ligne susceptibles
de bouger : utiliser les symboles.

1. **R0b (M)** : rejouer le build ; établir un manifeste de qualification
   contenant état du workspace/build, URL, seed/état initial si disponible,
   résolution native/DPR, preset, renderer, caméra, navigateur/GPU et nombre
   de pas. Garder un dossier de preuves neuf. Les limites de l’oracle sont
   consignées ci-dessus ; sa qualification complète appartient à R3/R4.
2. **R1a.1 (M)** : relier `setCameraMode3D` et `recenterCamera3D` aux boutons
   Orbite/Nager/Recentrer et au raccourci F, protégé contre `repeat`.
   Toujours viser le renderer courant (`ren` peut être remplacé).
3. **R1a.2 (M/H)** : remplacer le déplacement par `SwimMotion3D`, appliquer
   `moveCameraInTank3D` au pan/zoom en nage. Distinguer borne mondiale et
   collision physique. Tester coins, entrée au-dessus du bord et grand dt.
   Arbitrer explicitement les collisions rochers/flotteurs : absentes du
   prototype, ne pas les annoncer couvertes.
4. **R1a.3 (M)** : adapter persistance caméra/cible/distance aux poses valides,
   en conservant garde-fous finis et compatibilité des anciennes sauvegardes.
   Pas de remise à zéro du stockage utilisateur. Tester aller-retour sauvegarde.
5. **R1a.4 (M)** : capture de pointeur systématique par geste, pointer id suivi,
   nettoyage idempotent sur `pointercancel`, `lostpointercapture`, blur et
   onglet masqué : clavier, inertie, objet saisi, versement/agitation. Le blur
   ne doit jamais déclencher le reset associé à un appui bref sur Espace.
6. **R1a.5 (M)** : dissocier caméra et pause physique. Rendre une caméra sale
   avec `frameOnce(..., advanceSimulation=false)` en respectant la queue GPU,
   sans avancer fluide/guide. Adapter HUD et diagnostic en lecture seule pour
   prouver déplacement caméra et temps physique inchangé.
7. **R1a.6 (M)** : commandes tactiles de déplacement + glisser pour regarder,
   cibles confortables, sans conflit multi-touch ni scroll involontaire.
   Meta viewport et labels stables ; ajustements R2 limités à ce parcours.
8. **R1a.7 (M/H)** : smoke navigateur dédié inspiré de
   `scripts/interaction-smoke.mjs`, tests unitaires, captures et courte séquence
   réellement inspectées. Inclure les deux renderers et le mode solides.

Critères de sortie : pose œil/regard inchangée sur 20 bascules, entrée/sortie
réelle sans traverser les vitres, mouvement arrêté après annulation, réglages
persistés sans saut, caméra utilisable en pause, aucun pas physique induit,
aucune erreur GPU, clavier et viewport étroit vérifiés. Le rendu sous-marin
reste imparfait jusqu’à R3/R5 : **navigation livrée ≠ immersion réaliste livrée**.

Exclusions de ce ticket : nouveaux shaders optiques, refonte du solveur,
nouveaux assets, assistant LLM, portage moteur, changement du preset canonique.
Ne pas retoucher l’eau pour camoufler un défaut de caméra.

## 5. Commandes et protocole de contrôle

Dans le workspace (dépendances déjà présentes ; ne pas réinstaller par réflexe) :

```bash
git status --short
npm run typecheck
npm run lint
npm test -- tests/navigation3d.test.ts tests/render3d.test.ts tests/heightfieldSurface3d.test.ts tests/persist.test.ts
npm test
npm run build
git diff --check
```

Après build, pour une nouvelle campagne canonique (choisir un dossier inédit) :

```bash
npm run bench:water-realism -- --help
npm run bench:water-realism -- --preview --headed --output-dir benchmarks/grok-r1-baseline-001
```

Le script peut lancer son serveur isolé ; inspecter sa sortie et fermer
uniquement les processus/onglets créés pour le test. Ne pas remplacer ni
redémarrer le serveur utilisateur `127.0.0.1:4179`, ni naviguer son onglet sans
accord. Les captures historiques ne sont pas des preuves du dernier build.
Pas de `--force` logiciel par défaut ni désactivation de garde-fou GPU.

Pour chaque tranche : même scène, preset et taille native avant/après ; noter
les divergences d’état physique. Conserver les échecs et les seuils gelés.
Vérifier aussi dehors, rasant, ligne d’eau, sous l’eau, repos et agitation.
Objectifs perf : p95 frame ≤16,7 ms en profil 60 FPS ou ≤33,3 ms en profil
30 FPS, trois mesures de 60 s après chauffe. **Objectifs, pas acquis.**
Ne pas additionner les p95 de passes pour prétendre mesurer le p95 de frame.

## 6. Découpage IA / économie de contexte pour Grok

Ne pas traduire mécaniquement les anciens noms Astra/Terra/Luna en noms de
modèles Grok. La disponibilité, les prix et les paramètres de raisonnement
devront être vérifiés dans l’environnement de Grok. Ici E/M/H désigne la
difficulté de travail, **pas un paramètre API garanti**.

| Niveau | À confier | Contexte d’entrée et limite |
|---|---|---|
| E — économique | Libellés, fixtures, branchements répétitifs sous contrat explicite | Ticket + 1–2 fichiers + exemple/test attendu. Aucune nouvelle décision physique. |
| M — standard | UI/navigation, persistance, instrumentation, passe déjà spécifiée | Ticket + interfaces + tests pertinents ; quelques fichiers, sans l’historique entier. |
| H — approfondi | Optique, forces/couples, synchronisation GPU, oracle ou bug multicausal | Reproducteur minimal, invariants, captures ciblées et hypothèses déjà éliminées. |

Un sous-ticket = un résultat observable, périmètre/exclusions, fichiers,
critères, commandes, preuves et reste à faire. Séparer diagnostic difficile
(H), intégration sous contrat (M) et tâches mécaniques (E). Après deux essais
bornés infructueux, rédiger le diagnostic et changer de stratégie/niveau plutôt
que répéter. Réserver la revue approfondie aux frontières à risque.

Compter si disponible tokens/coût, reprises et durée **par lot accepté**.
Réévaluer après 5–10 lots ; aucune économie chiffrée n’est promise. Garder les
logs volumineux dans les artifacts, transmettre leurs chemins et un résumé.
Ne jamais économiser en supprimant tests, preuves ou cas rouges.

## 7. Références à consulter à la demande

L’[audit, section 5](AUDIT-2026-09-05.md) contient l’état de l’art et la lecture
datée du code. Sources primaires utiles, non reconsultées pour cette passation :

- [Jean‑Timex WebGPU Water](https://github.com/jeantimex/webgpu-water) : cohérence
  nappe/immersion/caustiques ; heightfield, pas volume arbitraire.
- [Jean‑Timex Three.js Water](https://github.com/jeantimex/threejs-water) et
  [Fluid](https://github.com/jeantimex/fluid) : scène, interactions et solveurs.
  Ne pas reprendre l’approximation sphérique pour le reflet d’un canard.
- [Evan Wallace Water](https://github.com/evanw/webgl-water) : scène simple
  optiquement cohérente ; [SPlisHSPlasH](https://animation.rwth-aachen.de/software/splishsplash/)
  pour références numériques, pas dépendance navigateur prête à brancher.
- [Crest Underwater](https://docs.crest.waveharmonic.com/Manual/Basics/Underwater.html)
  et [Unreal Water](https://dev.epicgames.com/documentation/en-us/unreal-engine/water-system-in-unreal-engine) :
  inspiration produit/pipeline, pas code commercial à recopier.

Épingler les commits et vérifier licences/notices de chaque fichier et asset
avant réutilisation. Aucune source externe n’a été copiée par cette passation.
Les références n’ont pas toutes été exécutées localement : aucun classement
comparatif de FPS n’est établi.

## 8. Ancien message de lancement — remplacé par celui de ROADMAP.md

> Reprends Water2D depuis le workspace fourni. Lis d’abord GROK-HANDOFF.md,
> qui précise l’état réel, les travaux non intégrés et la roadmap. Préserve
> tous les changements suivis et non suivis. Clôture R0 puis exécute R1a,
> en réutilisant navigation3d.ts ; ne recommence pas l’audit général. Vérifie
> chaque tranche dans les tests et le navigateur, conserve les preuves et
> mets à jour l’état de passation. Ensuite suis R0–R13 : eau réaliste à toutes
> les distances, immersion, flottabilité, fluidité, belle scène par défaut
> et expériences intéressantes. Pas de Figma, pas de réécriture globale
> préalable, pas de seuils assouplis pour obtenir du vert. Ajuste le niveau
> de raisonnement à chaque sous-ticket pour limiter coût et contexte. Ne
> prétends pas qu’une fonctionnalité est livrée tant qu’elle n’est pas
> intégrée et vérifiée ; indique précisément ce qui reste ouvert.

Cette préparation n’a ni lancé Grok ni transféré le dépôt à un service tiers.
