## Development servers

- Always use Portly (`portly ...`) to start, stop, restart, inspect, or keep local development servers running.
- Start with `portly status`. Reuse a healthy managed server. Never stop another project's process.
- For builds, tests, code generation, previews, demos, and other bounded work, use `portly temp '<command>' --path <folder> --timeout 30m`, then `portly wait <job-id>` to obtain the real exit status.
- Never launch persistent development servers directly, in the background, or through another supervisor.

## Current execution

- **Publication du 29 décembre, au soir** — [Water APIC 3D](https://claude.ai/artifact/MbwiNnzyJWQfYBciQturLo),
  version `1798574759-bbb1`, révision `3c231fd5`. Les 47 expériences ont été ouvertes et rechargées avant publication
  sur la GTX 1070 (`artifact-check --parallel 3`, moins de dix minutes) ; empreintes des fichiers en ligne vérifiées ensuite. La page
  d'accueil est un document HTML complet (`scripts/artifact/landing.html`). Avant de remplacer une page en ligne, le serveur
  demande de la relire (`read_file`).
  Treize minutes plus tard, version `1798575559-fc2a`, révision `b9918e2f` : les gouttes sur les vitres en plus, mêmes contrôles.
  Puis version `1798583034-6805`, révision `10e3a8a6` : ambiances, soleil sur la table, écume qui se rassemble, mêmes contrôles.
  Puis version `1798583608-483a`, révision `422935d8` : ralenti fluide, grosses bulles au repos, repères de temps écartés, mêmes contrôles.
  Puis version `1798591663-bd5d`, révision `ea0cedf6` : première visite deux à trois fois plus rapide, images plus courtes, mêmes contrôles.
  Puis version `1798593047-5195`, révision `d5ee0175` : « Le siphon », 48 expériences, mêmes contrôles.
  Puis version `1798611451-edd7`, révision `c605e5fe` : écume laissée sur le sable et la roche, voile d'eau sur les vitres, mêmes contrôles.
  Puis version `1798613256-6e10`, révision `ca7b921e` : « Le canal d'essai », 49 expériences, mêmes contrôles.
  Puis version `1798615229-3287`, révision `ebd9f837` : plage au bout du canal, écume de « L'île », mêmes contrôles.
  Puis version `1798637583-7439`, révision `374f8bb2` : bulles irisées seulement dans le bain moussant, rondes sur la roche raide, mêmes contrôles.
  Puis version `1798639777-076f`, révision `d84141c1` : plus de fausses ombres sur ce qui touche une vitre (`cut`, `pressed` : toujours sec) ;
  l'accueil n'a plus qu'un bouton, « Atelier libre » (demande de l'utilisateur), mêmes contrôles.
  Puis version `1798667027-09b3`, révision `0fdd74ef` : le rendu garde ce qui ne change pas, vues du solveur et mesures, mêmes contrôles.
  Puis version `1798670985-7ebb`, révision `ba94f8e1` : calcul de l'eau plus rapide parmi les obstacles, mêmes contrôles.
  Puis version `1798675327-7799`, révision `fadcde50` : lumière sur le sable, la roche et les boîtes ; « bois-pierre » et « lacher-balle »
  avaient dépassé 30 s au rechargement, machine chargée, puis ont passé trois fois sur trois ; reste des contrôles inchangé.
  Puis version `1798706988-3f55`, révision `fbab26a5` : réfraction, grosses bulles dans la mousse, bulles sous l'eau, mêmes contrôles. **Sans le
  laser** (`feat/laser-r3v`), déjà fusionné sur la branche commune : son accord visuel reste à donner avant la prochaine publication.
  Puis version `1798712449-e3e7` : « Le verre d'eau », 50 expériences, mêmes contrôles. Construite sur `fbab26a5` avec le verre seul (`4b8ee7b7`,
  vignette de `ae6ed342`), sans le laser.
  Puis version `1798720230-d127`, révision `33388733` (branche commune) : **laser vert** (`feat/laser-r3v`, accepté par l'utilisateur) et eau
  de « La crique », 50 expériences, mêmes contrôles ; laser allumé par son bouton dans le paquet (7,8 s au premier allumage, GTX 1070).
  Puis version `1798723064-035d`, révision `a2022717` : glaçons sans clignotement, laser préparé à l'ouverture du menu, mêmes contrôles.
- **Glaçons et premier laser** (31 décembre, [journal](docs/refonte-2026-10/journal/glacons-2026-12.md)), branche
  `fix/glacons-ile-laser`, accepté, fusionné, en ligne : un objet transparent relit le milieu où sort son rayon (`wetBeside`, `throughBody`) et reflète l'eau, pas
  la pièce, quand il est dessous (`mirror`). Le laser se prépare à l'ouverture du menu Lumière (`prepareLaser`). « L'île » n'a pas le
  défaut de « La crique ». Contrôle `scripts/clear-body-check.mjs`.
- **L'eau contre la roche** (31 décembre, [journal](docs/refonte-2026-10/journal/roches-2026-12.md)), branche `fix/fentes-roches`, accepté, fusionné, en
  ligne : une maille presque pleine de roche se lisait comme de l'air et vidait un creux de « La crique » ; elle suit sa voisine la
  plus ouverte (`underRock`, `HAS_ROCK`, `apic3d.wgsl`). Scènes sans roche inchangées au bit près. Contrôle `scripts/rock-gaps-check.mjs`.
- **Le verre d'eau** (31 décembre, [journal](docs/refonte-2026-10/journal/verre-eau-2026-12.md)), branche `feat/verre-eau`, accepté, fusionné, en ligne :
  50ᵉ expérience (`verre-eau`, `content/scenes/glassScene.ts`), un verre à pied épais rempli au robinet, ouvert à ×0,25 (`OPENING_RATES`).
  `world.footMetres` (pied, tracé en vrais rayons : `thickFoot`, `06-shading.wgsl`) ; `world.pouredLitres` : une cuve ronde n'accepte un
  robinet qu'avec sa mesure, qui règle maille et réserve. Bulles vues à travers la paroi ronde (`imageThroughWall`, toutes les cuves
  rondes). Un filet mince se lit « peu dense » jusque dans l'eau : `bubbleWater`, `entersPool` (`08-splashes.wgsl`). Contrôle
  `scripts/glass-check.mjs`.
- **Réfraction et reflets** (31 décembre, [journal](docs/refonte-2026-10/journal/refraction-2026-12.md)), branche
  `feat/refraction-reflets`, accepté, fusionné, en ligne : lot 6 de l'audit, dessin seul. Ce qui se dessine par-dessus l'image et se trouve dans l'eau
  se place par `imageOf`, se cache par `imageShown` (`08-splashes.wgsl`) ; la profondeur opaque notée avec l'eau suit le rayon courbé
  (`bentOpaque`). Contrôle `scripts/refraction-check.mjs`.
- **Bulles sous l'eau** (31 décembre, [journal](docs/refonte-2026-10/journal/bulles-verre-2026-12.md)), branche `feat/bulles-fines`,
  réunit aussi `feat/refraction-reflets` et `feat/ecume-nids`, accepté, fusionné, en ligne : l'air entre où un jet rencontre une eau plus lente et profonde (`plungeInto`), une bulle ne
  finit qu'à la surface, les fines se voient une par une. Dessin seul. Contrôle `scripts/bubble-fate-check.mjs`.
- **Grosses bulles au cœur de la mousse** (31 décembre, [journal](docs/refonte-2026-10/journal/bulles-nichees-2026-12.md)), branche
  `feat/ecume-nids`, accepté, fusionné, en ligne : le rayon d'une bulle dépend de la mousse la plus mince à 12 mm autour de son centre (`foamNest`,
  `09-foam.wgsl`) ; idée de jeantimex/foam, aucun code repris. Dessin seul, durées de l'écume inchangées.
- **Lumière sur le sable, la roche et les boîtes** (31 décembre, [journal](docs/refonte-2026-10/journal/lumiere-solides-2026-12.md)),
  branche `feat/lumiere-matieres`, accepté, fusionné, en ligne : lot 5 de l'audit, dessin seul. Un solide fixe s'éclaire par `solidLight`, jamais par
  `diffuseLight` fois `causticTint` ; `causticRGB(p)` prend le vrai point, hauteur comprise. Sable par `shadeSand` (film brillant après la
  vague, aucun sous l'eau). Contrôle `scripts/solid-light-check.mjs`.
- **Scènes à obstacles plus rapides** (30 décembre, [journal](docs/refonte-2026-10/journal/scenes-obstacles-2026-12.md)), branche
  `perf/scenes-obstacles`, fusionné, en ligne : lot 4 de l'audit. Le calcul de l'eau prend 7 à 15 % de moins parmi les boîtes fixes et la roche, au bit
  près (GTX 1070). `phiImages(p)` avant toute boucle qui appelle `phiTermsMirrored` ; le multigrille se lance par blocs de
  4 × 4 × 4 (`blocks`, `oneColour`, `ApicSim3d.ts`). Après tout changement du solveur : `compare-builds.mjs --mode solver`
  dit si l'état reste le même.
- **Le rendu garde ce qui ne change pas** (30 décembre, [journal](docs/refonte-2026-10/journal/rendu-reutilise-2026-12.md)), branche
  `perf/rendu-reutilise`, fusionné, en ligne : lots 1 à 3 de l'audit. Une vue de texture se prend par `viewOf`, un groupe par `bindGroups.get`
  (`render/core/reuse.ts`), jamais pour la texture du canevas. En pause, `redrawPaused()` quand seule la vue change, sinon
  `invalidatePausedFrame()` ; `sameWater` décide si l'eau est refaite. Sans antialiasing, l'image est à 100 %. Vues du solveur en coupe (touches 6 à 9,
  `pressureExport.wgsl`), mesures du mode expert (`ui/EngineMeasures.ts`), compte de l'eau particule par particule
  (`apic/waterCount.wgsl`). Contrôles `scripts/render-reuse-check.mjs`, `scripts/engineer-views-check.mjs`. Sur la
  GTX 1070 : 11 à 22 % de moins par image en pause quand la vue tourne, rien de net quand l'eau bouge (le temps est dans le solveur).
- **Plage du canal et écume de L'île** (30 décembre), branche `feat/canal-plage-ile`, fusionné, en ligne : le canal d'essai finit sur
  une pente qui éteint la vague (`FLUME_SLOPE`, second bloc de la roche ; `returnSeconds` ralentit le retour du batteur ;
  [journal](docs/refonte-2026-10/journal/canal-essai-2026-12.md)) ; « L'île » garde l'écume et l'humidité sur le dessus de ses blocs
  (`renderer.tops`, `updateLaidTop` ; [journal](docs/refonte-2026-10/journal/sable-vitres-2026-12.md)). Contrôles `flume-check`, `laid-foam-check`.
- **M4 et Safari** : une tâche programmée de T3 Code sur le Mac mini essaie chaque nuit à 3 h 30 et ne mesure que si le Mac est libre ;
  rapport dans `output/m4/` du dossier du projet sur le Mac. À couper une fois `DONE.md` écrit.
- **Le canal d'essai** (lot 8, 30 décembre, [journal](docs/refonte-2026-10/journal/canal-essai-2026-12.md)), branche `feat/canal-essai`,
  fusionné, en ligne : 49ᵉ expérience (`canal-essai`, `content/scenes/flumeScene.ts`), une vague du batteur contre un barreau couché. `rock.painted` (barreau
  orange, `const PAINTED`), `rock.gauge` (poussée de l'eau lue par `apic/RockPush.ts`, affichée par `ui/PushGauge.ts`, n'agit sur rien).
  Course du batteur jusqu'à 30 cm, 1,6 m/s au plus ; `holdSeconds` le ramène seul ; une ouverture peut être un coup de batteur,
  dont le solveur prépare les programmes d'avance (`strokeSoon`). Rien n'est
  dessiné derrière la plaque (`wet`). Contrôle `scripts/flume-check.mjs`.
- **Écume laissée et voile d'eau** (30 décembre, [journal](docs/refonte-2026-10/journal/sable-vitres-2026-12.md)), branche
  `feat/sable-vitres`, fusionné, en ligne : l'écume reste sur le sable et la roche après la vague (`20-laid-foam.wgsl`, à la fin de
  `wetMap`), l'eau laisse un film qui descend sur la vitre avant de se rompre en gouttes (`18-glass-drops.wgsl`, case à moins de −2).
  Dessin seul. Contrôle `scripts/laid-foam-check.mjs`.
- **Le siphon** (lot 6, 30 décembre, [journal](docs/refonte-2026-10/journal/siphon-2026-12.md)), branche `feat/siphon`, fusionné, en ligne :
  48ᵉ expérience (`siphon`, `content/scenes/siphonScene.ts`), un siphon qui s'amorce, vide la cuve et se rompt tout seul (27 s). `world.sealedAir`
  (`apic/SealedAir.ts`) : l'air que le ciel n'atteint pas garde son volume, sous un toit seulement ; les autres scènes ne l'emploient
  pas. La vitesse de cet air entre dans le retour arrière. Contrôle `scripts/siphon-check.mjs`.
- **Première visite et cadence** (30 décembre, [journal](docs/refonte-2026-10/journal/ouverture-froide-2026-12.md)), branche
  `perf/ouverture-froide`, fusionné, en ligne : l'image finale se compile pour ce que la scène emploie (`render/core/finalPicture.ts`, constantes
  `USES_…` ; prévision `liquid/openingPicture.ts`), le reste derrière les premières images. Première visite 23–25 s → 7–15 s ;
  images 17 % plus courtes en médiane. Tout nouvel élément de l'image finale entre sous un usage (`USES`, `uses()`, `openingUses`).
  Contrôles `scripts/opening-check.mjs`, `scripts/final-picture-check.mjs` ; comparaison de deux paquets `scripts/compare-builds.mjs`
  (sans `--warm`, cache du pilote coupé = vraie première visite).
- **Ambiances et soleil sur la table** (lot 5, 29 décembre, [journal](docs/refonte-2026-10/journal/ambiances-2026-12.md)), branche
  `feat/ambiances`, fusionné, accepté et en ligne le 29 décembre : menu Lumière, une ambiance règle soleil, pièce,
  pluie et sons ensemble (`ui/atmosphere.ts`, `ui/roomSound.ts`, synthèse seule). Ombre et caustiques du bac sur la table par 124 000 rayons
  (`19-table-light.wgsl`), dans un coin de la carte des caustiques du fond (`F.sunMap` : toute lecture de `causticMap` reste dans
  sa part). Contrôles `scripts/atmosphere-check.mjs`, `scripts/room-sound-check.mjs`.
- **Coût du dessin** (lot 4, 29 décembre, [journal](docs/refonte-2026-10/journal/dessin-2026-12.md)), branche `perf/dessin`,
  fusionné, en ligne : 4 à 10 % de moins sur l'image finale par l'ombre du bac (`boxPlaneOcclusion`), aucune part ne domine, piste fermée.
  Banc `scripts/composite-parts.mjs` (coût de chaque part, avant et après sur la même eau, à 0,1 ms près).
- **Gouttes sur les vitres** (29 décembre, [journal](docs/refonte-2026-10/journal/gouttes-vitres-2026-12.md)), branche
  `feat/gouttes-vitres`, fusionné, en ligne : les perles laissées par l'eau se rassemblent, coulent et la rejoignent
  (`18-glass-drops.wgsl`, `aimDrops` puis `gatherDrops`, dans le tampon `wetMap`). Dessin seul : le solveur n'a jamais perdu cette eau.
  Contrôle `scripts/glass-drops-check.mjs`.
- **Défauts trouvés avec les vues** (29 décembre, [journal](docs/refonte-2026-10/journal/defauts-46-2026-12.md)), branche
  `fix/defauts-46`, fusionné, en ligne : l'eau ne s'entasse plus contre les boîtes fixes (`onUprightFace`,
  `fixedObstacles.wgsl` ; `seatedOnGrid`, qui avance une face jusqu'au plan de la grille, vitre avant et crans de vanne compris).
  Balayage des 46 scènes `scripts/views-sweep.mjs` (`--tier=high` après tout changement du solveur). Un chargement muet 30 s le dit
  (`STALL_SECONDS`, `ui/Loading.ts`) ; contrôle `scripts/startup-fault-check.mjs`.
- **La crique et les vues de débogage** (27 décembre, [journal](docs/refonte-2026-10/journal/crique-vues-2026-12.md),
  [ordre des travaux](ROADMAP.md#point-du-27-décembre-2026--ordre-des-travaux)) : fusionné sur
  `modernisation/2026-12`, en ligne. 46ᵉ expérience, `world.rock` (`liquid/rock.ts`, `apic/rockField.ts`, un seul champ de distance pour l'eau et
  l'image). Vues Argile, Particules, Maillage, Mouillage et barre de comparaison (`17-inspect.wgsl`, `ui/ViewDivider.ts`,
  `ViewSpec.split`). Pipelines en `layout: 'auto'` : une liaison atteinte même par du code mort doit être dans le groupe de chaque passe,
  sinon la scène reste sur « chargement » sans erreur. Contrôle `scripts/cove-check.mjs`.
- **Ouverture et vagues de la crique** (29 décembre, [journal](docs/refonte-2026-10/journal/ouverture-crique-2026-12.md)), branche
  `feat/crique-suite`, fusionné, en ligne : tous les programmes du GPU sont demandés avant d'en attendre un
  (`compileTogether.ts`) ; pas de tableau créé par valeur ou par maille dans ce qui tourne à l'ouverture. Batteur à poussée brève
  (`WaveMakerSpec.pushSeconds`), menu Forces de la crique. Contrôle `scripts/cove-check.mjs`.
  Suite (branche `feat/ouverture-variantes`) : seuls les programmes du solveur que la scène emploie sont prêts à l'ouverture, les autres
  suivent derrière les premières images. Tout nouveau programme ou variante entre dans `apic/pipelineVariants.ts` ; contrôle
  `scripts/opening-check.mjs`.
- **Le souffleur** (29 décembre, [journal](docs/refonte-2026-10/journal/souffleur-2026-12.md)), branche `feat/seconde-roche`, fusionné, en
  ligne : 47ᵉ expérience (`souffleur`, `content/scenes/blowholeScene.ts`), seconde roche `world.rock`. Le jet tient au rythme du bac
  (0,88 Hz). Dans une roche, une fente plus fine qu'une maille reste vide et reflète la fenêtre : arrondir. Contrôle
  `scripts/blowhole-check.mjs`.
- **Écume en radeau de bulles** (29 décembre, [journal](docs/refonte-2026-10/journal/ecume-bulles-2026-12.md)), fusionné sur
  `modernisation/2026-12`, en ligne : champ d'épaisseur porté par l'eau (`foamFieldStep`, `09-foam.wgsl`,
  motifs de `foamBake.wgsl`), par défaut ; `?foam=classic` pour l'ancienne. Œil dans le bac : profondeur de l'eau écrite en
  négatif, toute nouvelle lecture de `sceneDepth` passe par `waterMet`. Contrôle `scripts/foam-compare-check.mjs`.
  Calée sur des photos : bande contre la vitre (`foamAtGlass`), cuve ronde comprise ; coupée dans le bocal et sur l'eau qui luit
  (`foamless`, `runtime.ts`).
- **Écume qui se rassemble** (29 décembre, [journal](docs/refonte-2026-10/journal/ecume-derive-2026-12.md)), branche `feat/ecume-derive`,
  fusionné, en ligne : en mer, l'écume laissée par la vague se déchire en îlots et en filets (`foamGather`, `LOOSE_LIFE`,
  `RAFT_LIFE`, `09-foam.wgsl`). Tout changement garde la durée mesurée : `foam-kinds-check`, puis `cove-check --only=gather`.
- **Ralenti fluide** (29 décembre, [journal](docs/refonte-2026-10/journal/ralenti-2026-12.md)), branche `feat/ralenti-fluide`,
  fusionné, en ligne : entre deux pas du solveur, l'image montre un instant intermédiaire (`liquid/shownTime.ts`,
  `shownState.wgsl`). Le dessin lit une particule par `particleAt`, jamais par `particles[…]` ; `stepSeconds` pour l'écume et les embruns,
  `elapsedSeconds` pour le temps de l'image. Grosses bulles seulement dans l'eau calmée (`DOME_REST`). Contrôle
  `scripts/slow-motion-check.mjs`.
- **Trois mousses** (29 décembre, [journal](docs/refonte-2026-10/journal/mousses-2026-12.md)), fusionné, en ligne : robinet, mer, bain
  moussant (`foamKind`, `liquid/waterStyle.ts` ; menu Aspect), durées mesurées en laboratoire. Un flocon apporte l'écume, le champ
  seul s'efface ; toute perte lente dans un demi-flottant passe par `halfRound`. Contrôle `scripts/foam-kinds-check.mjs`.
  L'œil dans l'eau voit la mousse par-dessous (`fromBelow`, `foamShadeFs`).
- **Aspect de l'eau** (29 décembre, [journal](docs/refonte-2026-10/journal/aspect-2026-12.md)), fusionné, en ligne : menu « Aspect »
  (`liquid/waterStyle.ts`, `ui/AspectMenu.ts` ; `F.styleWater`, `F.styleFoam`, `F.styleDrops`, 1 = l'eau de l'expérience, dessin seul), « Course du soleil »
  (`ui/dayCycle.ts`), touches 1 à 9 pour les vues. Contrôle `scripts/aspect-check.mjs`.
- **Point du 25 décembre** — [ordre des travaux, lots 1 à 7](ROADMAP.md#point-du-25-décembre-2026--ordre-des-travaux),
  [journal](docs/refonte-2026-10/journal/roadmap-2026-12-25.md). Lot 1 en ligne :
  plaque du batteur, flaques rondes (`spill/spread.ts` et `spillSpread.wgsl` vont ensemble, contrôle
  `scripts/spill-spread-check.mjs`), qualité gardée pour la visite. Pas de lancement indirect dans une boucle de calcul.
  Lot 2 en ligne : « Recommencer » et un changement de qualité reposent objets,
  lumière et forces (`ui/composition.ts`) ; tout nouvel état réglé à la main doit y entrer. Rien n'est gardé entre deux
  visites (décision de l'utilisateur).
  Lot 3 : recherche dans le tiroir (`play/search.ts`), interface masquée par H ou le menu Vue (`ui/BareView.ts` ; un nouveau
  panneau posé hors de `.liquid-workshop` doit s'y cacher aussi), panneau de performance comme seul réglage de qualité, en
  ligne, comme la suite : clavier (`ui/keyboardView.ts` ; + et − restent au temps), vue en
  portrait (`fovFor`, `portraitViewFor`), contraste des vitres : `scripts/contrast-check.mjs` doit rester à zéro.
  Lot 6 en ligne : arrêter la pression plus tôt ne rapporterait que 2 à 3 % (`apicCheck`
  `scenario=pressure-cost`), abandonné ; amas de la fontaine à vasques corrigé (`awayFromCorner`, `scenario=pack-series` ;
  juger l'aquarium sur plusieurs départs, `seeds=1,2,3`).
  Objets arrêtés par les vitres, tenus ou non, canard un peu souple (`squash` dans la pose) : `scripts/contact-check.mjs`.
  Flaque : la vague ne passe jamais 0,8 case par pas (`wave`, `spill/spread.ts`), sinon damier en Haute et Ultra.
  Robinets : un robinet dessiné sur chaque filet qui tombe droit, sa bouche où l'eau naît (`liquid/taps.ts`) ; tout nouveau
  versement vertical en reçoit un sans rien déclarer. Contrôle `scripts/tap-check.mjs`.
  Lot 7, première partie, en ligne : repères de la barre de temps (`liquid/moments.ts`, écartés d'après la largeur réelle de la barre, `markRoom`), geste répété
  (`apic/gestureLoop.ts`, journalisé), essai précédent rejoué dans un coin (`ui/TryCompare.ts`). Contrôle
  `scripts/tries-check.mjs`. K8, « La vanne » (43ᵉ, roue à aubes en place, en ligne) : une boîte fixe qui coulisse de cran en cran sur les plans
  de la grille (`world.valves`, deux au plus, `apic/valve.ts`, journalisées) ; une fente d'une seule maille ne coule pas. Contrôle
  `scripts/circuit-check.mjs`.
  Objets et décor (en ligne) : glaçon, bille et prisme de verre, bouée, roue à aubes sur axe fixe (`isPinnedWheel`,
  `apic3d.wgsl`), matières des murs (menu Vue ; code dans `F.obstacles[3i].w`, −1 pour la vanne).
- **Moteur** (25 décembre, [mesures](docs/refonte-2026-10/journal/moteur-mesures-2026-12.md)) : pyramide min/max et tuiles du
  multigrille écartées. Parmi les boîtes fixes, un vrai tassement garde la correction entière même avec un objet (`packedGain`).
  [Bacs simples](docs/refonte-2026-10/journal/standard-60-2026-12.md), acceptés et en ligne le 26 décembre :
  pas de 1/60 s en Légère et Standard pour les bacs simples seulement (`apic/openStep.ts` ; ne jamais supposer 120 quanta
  par seconde, lire `sim.quantumSeconds`), et un objet posé porte sur plusieurs points, au fond, sur un
  autre ou sur une marche (`nextPastWall`, `solvePairRest`, `nextInFixed` ; contrôle `scripts/rest-check.mjs`).
- **Le moulin à eau** (26 décembre, [journal](docs/refonte-2026-10/journal/moulin-2026-12.md)) : 44ᵉ expérience (`moulin`,
  `content/scenes/millScene.ts`), deux roues sur axe fixe en cascade sous une vanne, pompe à 0,5 L/s. Vanne fermée, le bief
  passe par-dessus la crête et la roue haute tourne à l'envers. 30 i/s sur la GTX 1070, non mesuré sur le M4. Contrôle
  `scripts/mill-check.mjs`. Fusionné et en ligne.
- **L'écluse** (26 décembre, [journal](docs/refonte-2026-10/journal/ecluse-2026-12.md)) : 45ᵉ expérience (`ecluse`,
  `content/scenes/lockScene.ts`), deux portes (`world.valves`, `setValve(cran, porte)` ; leurs zones ne doivent pas se
  toucher, `regionsMeet`), un sas, le canard pour bateau, pompe à 0,08 L/s. Contrôle `scripts/lock-check.mjs`. En ligne.
- **Vue qui tourne plus nette** (26 décembre, [journal](docs/refonte-2026-10/journal/gelatin-2026-12.md)) : l'anticrénelage relit
  l'image précédente en cubique (`pastAt`, `render/core/taa.wgsl`), +0,004 ms ; idée prise à Gelatin. En ligne.
- **Mode contemplatif** (26 décembre, [journal](docs/refonte-2026-10/journal/contemplatif-2026-12.md)) : bouton « Mode
  contemplatif » dans le menu Vue (`ui/ViewMenu.ts`) : masque l'interface (`ui/BareView.ts`) et lance une dérive
  panoramique lente (`liquid/contemplative.ts`, ±19,5° / 48 s, ±3,2° / 31 s, réancrée sans à-coup si l'utilisateur tourne
  la vue, active même en pause, zéro effet sur le solveur ; sortie par Échap / H / clic). Contrôle
  `scripts/contemplative-check.mjs` + `contrast-check` (0 sous 4,5). Fusionné sur `modernisation/2026-12` (en ligne, non mesuré sur M4 / Safari).
- **Pluie sur l'eau** (26 décembre, [journal](docs/refonte-2026-10/journal/pluie-2026-12.md)) : pluie déterministe en temps
  simulée (`Aucune / Bruine / Averse / Orage`, `liquid/rain.ts`, menu Vue, conservée dans `ui/composition.ts`), injectée
  dans les rides R1 (`addRippleDrops`, anneaux concentriques + caustiques circulaires, 0 texture/tampon en plus) et reliée
  au son en direct (`bubble` + `pour`). Contrôle `scripts/rain-check.mjs` + `contrast-check` (0 sous 4,5). Fusionné sur
  `modernisation/2026-12` (en ligne, non mesuré sur M4 / Safari).
- **Son lié à la simulation** (26 décembre, [journal](docs/refonte-2026-10/journal/son-simulation-2026-12.md)) : synthèse Web Audio
  pure pilotée par les événements existants (`bubble` Minnaert stéréo, `impact` cavité + éclaboussure + gouttelettes via
  `ImpactWatch.seeStrikes`, `pour` lit continu double bande pour robinets/buses/pompes/débordements, coupé sur pause ;
  `ui/bubbleSound.ts`), interrupteur « Son de l'eau » dans le menu Vue (`ui/ViewMenu.ts`) pour toutes les expériences.
  Contrôle `scripts/sound-check.mjs` + `workshop-ui-check --only=sound` + `contrast-check` (0 sous 4,5). Fusionné sur
  `modernisation/2026-12` (en ligne, non écouté sur M4 / Safari).
- **La mémoire de l'eau** (lot 5, 26 décembre) : A3b ([journal](docs/refonte-2026-10/journal/trace-humide-2026-12.md)) — le bord
  mince d'une flaque se retire (`recede`, `spill/spread.ts` et `spillSpread.wgsl` ensemble) et le bois qu'elle quitte sèche en
  25 s (`rememberTable`, `spillGlow.wgsl`). A5 ([journal](docs/refonte-2026-10/journal/vitre-gouttes-2026-12.md)) — l'eau qui
  touche ou frôle les quatre faces verticales extérieures du verre glisse sous la gravité tangentielle (`spill/glass.ts`,
  `apic/spillGlass.wgsl`, `apic/spillGlass.ts`), rejoint la flaque au pied de la vitre (`footToDesk`, débit vitre = crédit table,
  résidu 0, retour arrière bit à bit) et est dessinée sur la face extérieure seulement (`14-desk-water.wgsl`, `04-bodies.wgsl`,
  0 texture de plus, 0,131 ms/image sur GTX 1070 ; contrôle `scripts/glass-water-check.mjs`). Fusionné sur `modernisation/2026-12`,
  paquet `output/artifact/` reconstruit (en ligne, non mesuré sur M4).
- **Point du 22 décembre** — [bilan](docs/refonte-2026-10/journal/bilan-2026-12-22.md), [ordre des
  travaux](docs/refonte-2026-10/roadmap-atelier-2026-12.md) (§0) : étaler puis dessiner l'eau débordée (A3a, G1a), le bord
  qui suinte (S1), revue de l'utilisateur, M4. Contrôles à garder verts : `scripts/time-travel-check.mjs`,
  `workshop-ui-check.mjs`, `spill-flight-check.mjs`, `spill-transfer-check.mjs`. Tout état qui agit sur l'eau passe par le
  journal du retour arrière, parois de la boîte réglable comprises. Ne pas modifier une source servie pendant un banc.
- **Prochain cycle proposé pour Claude et Neon (12 décembre)** — [roadmap et ordre des livraisons](ROADMAP.md), [plan détaillé et critères par chantier](docs/refonte-2026-10/plan-amelioration-2026-12.md). Le premier lot moteur concerne le débit des pompes, le premier lot produit va de l’accueil au premier geste. Lot 1 de
  Claude fait ([journal](docs/refonte-2026-10/journal/cycle-2026-12-claude-1.md)) : les scènes à plusieurs liquides
  s'arrêtaient à la première image depuis le 10 décembre (liaison 57 passée au rendu huile), corrigé ; avant toute
  publication, `node scripts/artifact-check.mjs` ouvre les 40 expériences du paquet ; `scripts/first-minute-check.mjs`
  déroule la première minute. Plus de bouton Partager ni de bibliothèque : on ne retrouve pas sa composition.

- **Éclaboussures** (24 décembre, [journal](docs/refonte-2026-10/journal/eclaboussures-2026-12.md)) : au-dessus du bord d'un
  bac fermé une goutte suit la seule pesanteur puis retombe (`freeFlight`) ; tout passage qui lit la grille à la position
  d'une particule doit accepter une particule hors de la grille. Couronne de gouttes et bulles de cavité (`emitCrown`,
  `emitCavity`) sont dessinées seulement. En ligne.

- **Cuve lumineuse** ([fiches K0 à K8](docs/refonte-2026-10/roadmap-cuve-lumineuse-2026-12.md)) : K0 à K2 faits, et un champ
  de lumière dans l'eau (24 décembre, [étude](docs/refonte-2026-10/journal/lumiere-eau-2026-12.md)), branche
  `feat/lumiere-eau`. Lampe et lait au menu Lumière, en ligne ; la lueur, acceptée, reste derrière `?glow=1`. Le champ ne
  s'allume qu'avec une lampe, des LED ou néons, du lait ou la lueur ; `scripts/light-check.mjs` le mesure. L'image finale est à 16 textures, la limite par défaut.
  Pinceau (K3, [journal](docs/refonte-2026-10/journal/pinceau-2026-12.md)) : menu Geste, trois forces tenues
  (`apic/brush.ts`), contrôle `scripts/brush-check.mjs` ; accepté, en ligne.
  Cuve ronde (K4, [journal](docs/refonte-2026-10/journal/cuve-ronde-2026-12.md)) : `world.tankShape: 'cylinder'`, pilote de
  développement `#/play/cuve-ronde`, banc `apicCheck` `scenario=vessel` ; hors paquet jusqu'à K7.
  Débordement (K5, [journal](docs/refonte-2026-10/journal/cuve-debordement-2026-12.md)) : l'eau passe le bord, s'étale sur toute la
  table, luit puis s'éteint ; résidu 0, retour arrière exact ; accepté.
  Cadence (K6, [journal](docs/refonte-2026-10/journal/cuve-cadence-2026-12.md)) : image avec lueur −37 % ; sur la GTX 1070 la
  qualité basse tient le temps réel, pas Standard ; M4 à mesurer.
  Expérience (K7, [journal](docs/refonte-2026-10/journal/cuve-experience-2026-12.md)) : « La mer qui s'allume »,
  `mer-lumineuse`, 42ᵉ du catalogue ; s'ouvre en Légère si la carte ne tient pas Standard (`EASED_EXPERIENCES`) ; contrôle
  `scripts/glowing-sea-check.mjs`. En ligne le 25 décembre.

- **État actuel** : [bilan du 31 octobre 2026](docs/refonte-2026-10/bilan-2026-10-31.md) — 33 expériences jouables (35 depuis la fontaine et le bocal), 23
  défis, moteur APIC complet ; l'image (R1–R5, M1–M5) attend le verdict de l'utilisateur ; ni mise en ligne, ni Safari,
  ni téléphone réel. Historique des phases : [feuille de route](ROADMAP.md).
- **En cours : O3** ([journal](docs/refonte-2026-10/journal/O3.md), 10 décembre). En ligne = l'artefact claude.ai
  « Water APIC 3D » (décision de l'utilisateur), construit par `node scripts/build-artifact.mjs` et publié par l'outil
  Artifact. L'eau laissée seule se calme (`apic/calm.ts` : 12 s sans action, puis FLIP effacé et vitesses amorties en
  8 s ; déterministe au retour arrière ; produit seulement, `?calm=0` le coupe, les bancs `apicCheck` le laissent
  coupé). Graduations sur les vitres (`world.levelMarks`, menu Vue). Mode expert (pastille FPS → Simulation,
  `?expert=1`) : tous les réglages du solveur, à chaud et journalisés pour le retour arrière (`apic/tuning.ts`), ou au
  rechargement ; ils valent pour l'onglet. Eau calmée dessinée plate (médiane des hauteurs du solveur) ; écume à la durée
  mesurée, 2,5 s en eau douce, 3,9 s en mer (avant 10 à 21 s). Moteur chargé à part (`liquid/loadRuntime.ts`, paquet
  `runtime`), parties rares à la demande : l'atelier paraît avant l'arrivée du moteur. Cloison des vases sans traînée ni
  contour noir (un solide contre la vitre est mouillé d'après l'eau à côté ; densité tassée contre un obstacle ramenée au
  repos sous la surface). Eau moins épaisse : qualité Ultra (524 k, 36 i/s sur grand-splash, GTX 1070) et option
  « Surface fine » (deux voxels de densité par maille ; vides entre particules comblés sous la surface), flou de densité
  séparable. Gros rocher (menu Ajouter, 2,1 L, affiché « Gros rocher » dans le panneau) : l'eau monte de son volume,
  correction de densité comparée à la partie des noyaux hors de l'objet (Haute 8,3 mm pour 8,9 ; en Standard, les ~16 mm
  après − avant mêlent ~8 mm de volume réel et ~8 mm de reprise du tassement initial contre les parois). Eurêka passe sur
  la GTX 1070 (+7,3 % à 10 s, +7,7 % à 7 s, +5,9 % à 13 s ; +22,9 % avant) après exclusion des objets dans `levelSet`/
  `redistance`, `applyShift` après `g2p` avec contact et garde-fou de tranche solide, et sous-relaxation S4 en présence
  d'objets ; reste à qualifier sur le M4. Dans une eau jamais remuée (« Le bac au repos ») le rocher ne la montait que de
  +5,7 mm (Standard) et +2,5 à 3 mm (Haute) : l'eau calmée lit désormais sa densité au nombre de particules par maille
  et corrige la dérive moyenne de son cœur ; elle est dessinée au niveau de son volume (particules par colonne, moyenne
  du bassin, calcul d'affichage seul) : +9,6 à 9,8 mm en Standard et Haute, +8,9 en Ultra, 8,9 attendus, sans saut quand
  le calme s'installe (eau vivante identique au bit près). Section
  « Gros rocher » dans la revue O1 ; plus de bulle claire sous un objet posé au fond (11 décembre). [Étude de
  convergence](docs/refonte-2026-10/journal/convergence-2026-12.md) (12 décembre) : en Haute et Ultra, l'eau
  s'entassait contre les boîtes fixes (vases : 46 mm d'eau sur 108) ; une scène à boîtes fixes y prend désormais
  7 et 8 sous-pas (`fixedBoxSubsteps`, aussi courts en mailles qu'en Standard), coût ×1,4 à ×3 ; la pompe, plafonnée
  en particules à cette date, l'est en litres par seconde depuis (`251bdd4c`). Reste : appareils
  réels, README.
- **O1** ([journal](docs/refonte-2026-10/journal/O1.md)) : l'utilisateur est passé à O3 ; verdict attendu sur la
  [revue du 10 décembre](docs/refonte-2026-10/revue/2026-12-10.html), une page qui remplace celles du 1er et du
  10 novembre : l'image, HydroFX, les expériences et couches arrivées depuis le 11 novembre, l'interface ; captures à
  instant simulé fixe et clips (`scripts/review-bench.mjs`). Ensuite : retirer, retoucher, refaire les vignettes.
  [Plan du 10 novembre](docs/refonte-2026-10/plan-2026-11-10.md) : A1 à A6 et B7 faits et fusionnés le 10 novembre.
- **Fontaine à vasques** (11 novembre, [journal](docs/refonte-2026-10/journal/fontaine.md)) : 34ᵉ expérience ; une scène
  avec bonde (`drains`) recircule son eau par une pompe déterministe, en APIC pur ; huit boîtes fixes au plus. Fontaine
  de Colladon et Fontaines croisées y sont passées (B6, même journal). Une boîte fixe doit tomber sur les plans de la
  grille : une maille coupée presque pleine piège les particules. Il en va de même du bac d'une scène à bonde côté
  maximum (taille = mailles − 0,02) ; une bonde se tient à l'écart des parois, une buse à plus d'une maille de la sienne.
- **Bocal rond** (18 novembre, [journal](docs/refonte-2026-10/journal/bocal.md)) : 35ᵉ expérience, une boule de verre à
  moitié pleine qu'on penche en la tirant. `world.tankShape: 'sphere'` : paroi sphérique dans le solveur (obstacle fixe
  de plus) et coque de verre au rendu, accordée par l'utilisateur malgré la règle d'O1. Embruns, mousse, rides et
  caustiques sont coupés dans le bocal ; qualifié à 65 k seulement. Depuis le 18 novembre au soir l'eau ne s'entasse
  plus contre le verre (correction de densité jusqu'à la paroi) : 59,9 i/s au repos, 46,1 penché. Elle se balance
  longtemps après un geste (glissement libre), à juger par l'utilisateur.
- **HydroFX, lots 1 à 3** (8 décembre, [journal](docs/refonte-2026-10/journal/hydrofx-lots-1-3.md)) : confinement de
  vorticité dans le solveur (coupé dans les bacs tournants et l'eau salée), whitewater compacté en deux listes à tirage
  indirect (anneau de 131 k), brume et bulles de tourbillon, cartes de mouillage par objet. 23 défis sur 23 à trois
  étoiles ; lots 4 et 5 non commencés. Le rendu reste à juger par l'utilisateur.
- **Optimisations vulkan-fluid-sim** (8 décembre, [journal](docs/refonte-2026-10/journal/perf-vulkan-fluid-sim.md)) :
  banc de débit sans profilage avec empreinte d'état (`apicCheck` `scenario=throughput`) ; contacts des objets sur
  64 voies et queue du multigrille en mémoire de groupe, 1 à 11 % de moins par quantum sur la GTX 1070, identiques au
  bit près sous Vulkan. Sur le M4 : −2 à −3,5 % sur les scènes où un objet repose, rien ailleurs ; les contacts y
  changent les bits de trois scènes à objets, dont les défis restent qualifiés sur le M4 (8 décembre). Le profil par lancement surestime les
  petits noyaux : juger au banc, GPU strictement au repos.
- **Le canard sous le jet** (8 décembre, [journal](docs/refonte-2026-10/journal/canard-jet.md)) : 38ᵉ expérience, le
  canard dans un petit bac (maille 8,2 mm) avec la buse orientable du menu Forces et une bonde qui recycle l'eau. Une
  scène à jet doit nommer son eau `eau` (identifiant APIC) et garder une maille fine : à 1,7 cm le jet n'est qu'un
  pointillé. Défi « Le canard dans le coin » (objet dans une zone, tout ou rien ; sans l'outil saisir), qualifié sur le
  M4 ; 37 puis 31 i/s sur le M4, exception décidée (O2, 9 décembre). Menu Vue :
  « Traverser les vitres (no clip) », le zoom avance à travers le verre jusque dans l'eau. À juger par l'utilisateur.
- **Qualité haute à 1/60 s et boîte réglable** (10 décembre) : `TIERS.high` avance d'un quantum de 1/60 s (deux
  sous-pas de 1/120 s) ; robinets, batteur, rotation et retour arrière gardent le même temps physique. 54 i/s sur
  grand-splash à 264 k sur la GTX 1070 (32 avant), non mesuré sur le M4. Menu Vue, « Boîte réglable » : largeur (paroi
  droite en piston, 0,85 m/s au plus) et profondeur de 42 à 100 %, sur les bacs rectangulaires sans bocal, obstacle fixe
  ni bonde, façon fluid-simulation-tsl. Couche accordée par l'utilisateur malgré la règle d'O1. À juger par l'utilisateur.
  Depuis le 10 décembre au soir l'eau ne se tasse plus contre une paroi déplacée (elle s'entassait dans la maille
  restée pleine) et une boîte fermée s'arrête où son eau la remplit à 90 % ([journal d'O1](docs/refonte-2026-10/journal/O1.md)).
- **Stabilité Haute, pression, sonde, aquarium ouvert** (10 décembre) : à 262 k, FLIP 0,7/0,5 ne se calmait jamais
  (cycle entretenu par la correction de densité, vorticité hors de cause) ; Haute passe à FLIP 0,2/0,15, revenu au
  repos en une minute, niveau tenu (`apicCheck?scenario=decay`, GTX 1070). Vue → Pression lit la pression du solveur
  (Pa, texture exportée seulement quand on la regarde ; violet = succion). Vue → « Sonde de pression » : poignée à
  glisser, pression interpolée à côté de ρgh (834 contre 835 Pa à 8,5 cm dans le bac au repos). Vue → « Aquarium
  ouvert » : l'eau qui passe le bord sort du bac et est comptée. Non mesuré sur le M4. À juger par l'utilisateur.
- **Vases communicants, Jets de Torricelli** (10 décembre) : 39ᵉ et 40ᵉ expériences (T6, 65 k). Deux branches reliées
  par un trou de 3,2 × 1,6 cm se mettent de niveau en une dizaine de secondes (1,6 cm carré : une minute, O3) ;
  un réservoir percé de trois trous de 2,4 × 3,6 cm, recyclé par une bonde et trois becs. Les jets sortent à 0,88, 0,67
  et 0,40 m/s, environ 55 % de √(2gh) dans le bon ordre, le jet du milieu porte le plus loin. Un instantané de
  particules (`sim.snapshot()`) est dépaqueté à 20 flottants par particule, pas 16. Non mesuré sur le M4, cadence non
  passée au tableau d'O2. À juger par l'utilisateur. Un versement à moins de 10° de la verticale (robinet, becs) n'est
  pas un jet éclairé : éclairés, les becs faisaient une tache blanche (10 décembre au soir).
- **Banc Lobovský** (10 décembre, [journal](docs/refonte-2026-10/journal/lobovsky.md)) : rupture de barrage contre un
  mur, pression aux capteurs de Lobovský et al. 2014 (`apicCheck?scenario=lobovsky`), banc seulement ; solveur
  inchangé. Front et palier justes ; pics d'impact à 45–78 % des médianes : les parois freinent l'eau (no-slip sur une
  maille dans `g2p`). Le free-slip met les pics dans la bande à 1/480 s mais casse Martin & Moyce, les feuilles de thé
  et le retour au repos (la correction de densité par déplacement pompe de l'énergie) : piste close, interrupteurs
  retirés, gardés au tag `lobovsky-experiments`. Un bac brassé est chaotique : juger `decay` sur plusieurs brassages
  (`stirSeed=0…3`) ; le produit actuel reste à 0,059 J après 40 s sur un brassage sur quatre. Sonde de pression lissée
  à l'affichage. Sujet séparé pour après O1 : correction de densité portée par la pression (−20 % par quantum, bac
  plus calme, ~4,5 % de tassement sous fortes poussées).
- **Interface** (11 novembre, [journal](docs/refonte-2026-10/journal/interface-2026-11-11.md)) : plus rien ne déborde ni
  ne se recouvre de 360 à 1280 px ; porter un objet n'ouvre plus ses réglages (un clic les ouvre) ; les messages partent
  seuls. **Plus de mode Défi** (16 décembre, décision de l'utilisateur) : onglets, carte, catalogue `challenges.json`,
  contrôle `challengeCheck` et scripts `challenge-*` retirés ; la mesure d'objectifs du moteur (`subscribeObjective`)
  reste pour les bancs. Les défis cités plus haut sont de l'histoire.
- **File de travail** : [roadmap O1–O6](docs/refonte-2026-10/bilan-2026-10-31.md#7-roadmap-proposée). O1 (faire juger et
  ranger) attend le verdict de l'utilisateur sur la [revue du 10 décembre](docs/refonte-2026-10/revue/2026-12-10.html) ; [O2](docs/refonte-2026-10/journal/O2.md) (budget de cadence) clos le
  10 novembre, onze scènes lentes en exceptions décidées (Colladon à la place de Faraday le 11 novembre, Fontaine à vasques le
  12, geste de
  mesure dans le bac), garde `node scripts/pace-table.mjs --compare` ; depuis la pompe (12 novembre) Colladon est à
  51,7 i/s et Fontaines croisées à 46,2, Fontaine à vasques à 31,2 depuis le 18 novembre (exception décidée) ; Le canard sous le jet en exception décidée (9 décembre) ;
  L'aquarium qui déborde en exception décidée (13,8 i/s sur le M4, 45 % du temps réel ;
  g2p trié aussi avec une réserve, −18 % sur la GTX 1070, 9 décembre) ; Piscine LED de nuit : 54,8 (9 décembre). O3 à O6
  attendent sa validation. Aucune nouvelle couche visuelle avant le verdict d'O1.
- **Règles** : [cadre des agents v4](docs/refonte-2026-10/agents/CADRE.md), une page. Aucun déploiement sans changement
  explicite de consigne (O3 le demandera). Une session qui écrit du code travaille dans son propre worktree : deux
  sessions dans le même dossier ont déjà mélangé un commit. Les mesures de cadence ne valent que GPU libre
  (`liquid-pace --gpu-idle`) : le verrou GPU ne couvre pas les autres projets de la machine.
- Apple M4/Metal seul GPU qualifié. Le moteur historique est au tag `legacy-final` ; l'encre 3D reste gelée au tag
  `ink-3d-freeze`. Décisions et état du 17 octobre : [bilan du 17 octobre](docs/refonte-2026-10/bilan-2026-10-17.md),
  [état archivé](docs/archive/agents-current-execution-2026-10-17.md).
