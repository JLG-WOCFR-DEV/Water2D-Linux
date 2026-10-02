# M3 — diffusion conservative de l'encre passive 2D

2 octobre 2026. Le transport M1 et l'absorption M2 sont prolongés par une diffusion facultative dans les vrais Sim CPU/GPU. Le coefficient D est publié séparément de la concentration ; IDs, quantité, époque et positions sont conservés lors de sa configuration. D=0 n'alloue aucune ressource de diffusion. Le [contrat](../../contracts/ink-diffusion-m3-2026-10-02.md) fixe les unités, l'ordre injection/diffusion/mécanique, les tolérances et les refus.

**M3 livré dans le périmètre expérimental 2D déclaré**, après logiciel, campagnes numériques et recette applicative. Le matériau reste un colorant dilué passif : il n'agit pas sur la densité ou la viscosité. Les mélanges 3D, l'huile et le sang de propriétés différentes restent des étapes futures. Activation par API de développement ; aucune nouvelle interface permanente de mélange.

## Preuves acquises

| Vérification séquentielle Portly | Résultat |
| --- | --- |
| `tmp_17559ae6` | Premier logiciel rouge : lint/build passent, 1 094/1 095 tests. Le contrôle supplémentaire de capture empruntait aussi la matière D=0 historique ; garde limitée aux configurations M3, assertion historique conservée. [Rapport rouge](software-tests-red-1.json). |
| `tmp_48c40a75` | Première validation verte : lint/build et **1 095 tests / 147 fichiers**, code 0. [Tests avant correctif app](software-tests-before-appfix.json). |
| `tmp_7a68db90` | Première copie identique sur **419 fichiers**, puis **44 cas d'oracle indépendant** et cinq attaques discriminantes, code 0. [Copie avant correctif app](software-copy-before-appfix.json), [oracle](software-result.json). |
| `tmp_b91a1c1c` | **40 cas CPU** puis vrais Sim à 3 200/12 000 initiaux, **600 pas chacun**, code 0. [Résultat](cpu-result.json). |
| `tmp_d873ec03` | Apple Metal : **27 cas GPU**, dont trois fautes terminales, puis vrais Sim à 3 200/12 000 initiaux, **600 pas chacun**, code 0. Zéro erreur GPU/page inattendue ; empreintes inchangées. [Résultat](gpu-result.json). |
| `tmp_25b1a831` | Complément Apple Metal : **sept contrôles**, dont Kréel=Kcap=64, obstacle GPU contre copie hôte périmée, fautes dans le vrai SimGPU et perte du device après map terminé ; code 0. [Résultat](gpu-followup-result.json). Le premier rouge `tmp_04bf3bf4` provenait du nom réservé WGSL `target` dans le lecteur auxiliaire ; seule cette variable du harnais a été renommée. |
| `tmp_d9a15e13` | Après correctif de télémétrie de l'API : lint/build et **1 095 tests / 147 fichiers**, code 0. [Tests finaux](software-tests.json), [logs](software-tests.log). L'appel direct du script non exécutable `tmp_55b12a6d` a quitté 126 avant toute validation ; relance explicite par zsh. |
| `tmp_c8eef4f5` | Copie finale identique sur **419 fichiers**, code 0. [Preuve](software-copy-proof.json). |
| `tmp_5160f805` | Application : **4/4 CPU/GPU × 3 200/12 000**, 100 sous-pas contrôlés par cas en plus de l'animation, brassage et émissions ; **107 PNG**, sources figées, zéro erreur GPU/page, code 0. [Résultat](app-result.json). |
| `tmp_e5f64999` | **23 PNG probants** copiés sans transformation, empreintes des 107 images et provenance numérique/app vérifiées, code 0. [Manifeste](captures-manifest.json), [comparaison des sources](campaign-source-proof.json). |

Les campagnes numériques suivent des émissions claires puis colorées et les suppressions réelles de porteurs. La mire de suppression déplace uniquement 32 porteurs physiques hors domaine aux pas 1/301 ; elle ne prouve pas le drainage naturel par une ouverture. Le bilan indépendant de matière emportée mesure la concentration après diffusion. La population initiale 3 200 monte à 4 336 avec le robinet ; 12 000 reste bornée par la capacité réelle.

L'écart maximal normalisé au bilan indépendant est **4,133e-8 CPU / 1,806e-8 GPU**, sous la tolérance 1e-5. La concentration canonique reste dans [0,1], sans clamp. Sur graphes figés, erreur maximale contre oracle **6,541e-7 CPU / 1,377e-6 GPU**, parité CPU/GPU **1,379e-6** sous 2e-5. Le moment radial nominal S11/h26 vérifie 4Dt à **1,496e-8 / 3,029e-8** relatifs, sous 1 %. Le second profil S5,5/h13 est une mire indépendante uniquement ; aucune convergence du produit vers un champ continu n'est revendiquée.

Les fautes injectées de voisinage tronqué à 40/64, moyenne par ligne, écriture en place et omission de solide sont détectées par l'oracle. Les GPU fautés par source NaN, majorant nul ou cycle de liste ne publient pas de concentration candidate dans le canonique et gardent leur diagnostic terminal. Les lectures M1 réellement mappées puis invalidées par reset/destruction rejettent l'ancien succès.

## Recette applicative et correctif

Les quatre parcours vérifient D=0↔20 sans altérer les porteurs, une image M2 effective à la bonne révision pendant l'animation, 100 sous-pas, brassage par pointeur, diffusion avec apparence désactivée, pause, zoom, DPR2 et resize physique. Après suppression de 32 porteurs, deux naissances réelles portent c=0 puis c=1. À 12 000 sur GPU, les checkpoints finaux lisent **hostN=liveCount=11 968**, puis 11 970 après deux naissances ; seconde phase 11 938→11 940. Le harnais observe ces compteurs sans forcer un poll ni écrire N.

La première recette complète à CAP a révélé que l'API `advance` omettait la télémétrie M1 après rendu : hostN restait 12 000, le robinet n'émettait rien et son accumulateur atteignait 2. L'appel existant `pollFrameTelemetry` est maintenant placé après `renderCurrent`, comme dans `frameOnce`. Avec D>0, le diagnostic prend ensuite le même lock et attend la mise à jour avant livraison. Aucun nouveau readback M3 par sous-pas. Cette garantie ne s'étend pas par ce mécanisme à l'API `advance` D=0.

Les 147 fichiers produit des campagnes numériques sont comparés à ceux de l'application finale : **seul `src/main.ts` diffère**, par cet appel de télémétrie. Opérateurs, propriétaires matière, Sim et noyaux physiques sont identiques. Les SHA historiques restent ceux de leur campagne ; aucun ancien résultat n'est présenté comme une nouvelle exécution du code applicatif final.

Le cas GPU 3 200 vérifie aussi configuration et resize attendus sous vrai map de capture retenu, annulation sur reset et passage réel 2D→3D→2D, ancienne capture rejetée et device détruit une fois. Le candidat M3 près de 16 Mio est refusé avant allocation. Le pic de capture avec M2 courant et retraité réellement vivant atteint **45 382 808 B** : refus avant allocation, copie ou map du staging PNG. Les writes de rendu précédant le préflight PNG restent séparément observés. Ce sont des refus logiciels, pas des OOM matériels.

Les captures HUD de budget/reset sont des états UI transitoires, encore en diagnostic et « Encre en préparation ». Elles servent à situer la recette ; la preuve de refus est le résultat API instrumenté, pas un message final visuellement qualifié.

Six rouges applicatifs sont conservés : [observateur RAF](app-result-history-1.json), [prédicat Promise](app-result-history-2.json), [frame de brassage concurrente](app-result-history-3.json), [égalité stricte du resize](app-result-history-4.json), [rendu du robinet concurrent](app-result-history-5.json), puis [télémétrie manquante à CAP](app-result-history-6.json). Les cinq premiers ont corrigé le harnais, le dernier l'API produit. Délais, concentrations attendues et tolérances numériques sont conservés.

## Lecture des images

Les [captures sélectionnées](captures-manifest.json) montrent un motif local de concentration conservé dans le liquide et les nouveaux porteurs colorés du robinet. Les vues natives au repos et après brassage restent lisibles ; **l'extinction est discrète**, et la mousse peut dominer les vues denses en mouvement. Elles ne démontrent pas un panache fortement contrasté ni une amélioration esthétique générale. Le flou d'une capture ne sert pas de preuve de diffusion : l'oracle, la variance et le moment radial portent cette preuve.

| Cas GPU 12 000 | Image native | Concentration |
| --- | --- | --- |
| Repos | [PNG](captures/gpu-12000-rest-native.png) | [PNG](captures/gpu-12000-rest-concentration.png) |
| Après 100 sous-pas | [PNG](captures/gpu-12000-after100-native.png) | [PNG](captures/gpu-12000-after100-concentration.png) |
| Émission colorée | [PNG](captures/gpu-12000-emitter-colored-native.png) | [PNG](captures/gpu-12000-emitter-colored-concentration.png) |

## Intégration et limites

Le graphe privé complet utilise h26, un hash indépendant du voisinage PBF et un test opaque réciproque de segment. Les sous-cycles sont limités par une admission calculée à CAP réelle avant les effets de batch ; un refus conserve commandes, temps et contrôleurs. Le rendu M2 est encodé avant le polling M1 pour permettre une image colorée pendant l'animation. Une validation M3 n'ajoute pas un readback obligatoire à chaque frame.

À CAP12k, le module GPU M3 réserve **326 000 octets**, M1+M3 **946 288 octets** ; la réservation commune compte M2 courant/retiré, candidat, snapshot et capture dans 16 Mio résident / 32 Mio de pic. Les tableaux CPU sont comptés séparément. Ce sont des plafonds logiciels et des comptes de ressources, aucune preuve OOM matérielle.

La [revue finale Astra](final-review.md) distingue les preuves logiciel, Apple Metal et captures, après l'[avis source préparatoire](astra-review.md). Les sources physiques, constantes PBF, population, timestep et solveur ne sont pas remplacés. Le refus matériel d'une frame UI multi-ticks avec tous les contrôleurs simultanément en attente n'est pas qualifié exhaustivement : préflight source/tests et refus API dt100 sont documentés séparément. Corps déformables, temporalité générale, autres GPU et performances p95 restent ouverts. Aucun gain de FPS n'est déduit des tests ou des images.
