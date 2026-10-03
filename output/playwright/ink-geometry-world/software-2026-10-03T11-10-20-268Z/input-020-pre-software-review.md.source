# G1 — revue statique avant logiciel

3 octobre 2026. Revue Astra en lecture seule des sources et des recettes ; ce fichier est la seule rédaction de la revue. **Avis statique favorable avant logiciel, borné aux versions ci-dessous. Aucun logiciel, shader ou scénario G1 n’a été exécuté par le reviewer.** Cet avis permet au parent de lancer les validations après gel commun ; il ne vaut aucun résultat de compilation ou d’exécution.

## Portée

Le nouveau propriétaire produit construit sur GPU un index exhaustif des descripteurs du draw effectivement publié et expose des requêtes monde sur leur union `q ≤ 1`, coupée par les plans déclarés. Il ne reconstruit pas le back MAX historique. Son autorité est le produit réel exact des paramètres `G/sc` f32 publiés, pas une surface raster déduite d’un point N1.

Un résultat complet concerne ce composant seulement. Le volume liquide global reste `unresolved`, la visibilité `not-evaluated`. Les caps raster `1 < q ≤ 1,08`, le bulk/HF, les opaques, les rôles de surface libre, la couverture de composition et les chemins O restent à raccorder. Ni un panache rendu, ni une correction des trois manques N1, ni une nouvelle valeur de h ne sont livrés par cette brique.

## Lecture du calcul et de l’index

La construction conserve les instances valides, les absences et le tail dans un census vérifié contre le paquet source. Elle ne prélève ni quota de voisins ni sous-ensemble hôte. Les feuilles suivent l’ordre des instances ; cet ordre ne promet aucune localité spatiale. Les parents sont réduits par niveaux GPU. Les boîtes utilisent un inverse encadré et une majoration par norme 1 ; un faux positif de boîte est permis, une exclusion non prouvée ne l’est pas.

Les requêtes traitent les axes parallèles sans remplacer une direction nulle par un epsilon. Le calcul des racines est recentré localement à partir du slab de la feuille. Les opérations encadrées élargissent les erreurs et les opérandes subnormaux avant amplification ; les endpoints/ranges subnormaux non gérés par les branches géométriques refusent explicitement. Les identités exactes de plans restent distinctes d’une fusion par proximité. Le plafond d’incertitude `max(10⁻³ u, 10⁻⁵ × longueur)` est celui fixé avant sorties ; il ne sert ni à combler un gap ni à classer une tangence. Ce choix est distinct de l’epsilon de visibilité.

Les parcours successifs ferment transitivement les composantes dont le recouvrement est prouvé. Un ordre de témoins indécidable peut conserver des bornes géométriques et déclarer une provenance ambiguë ; un gap/recouvrement indécidable refuse. Les budgets de visites, feuilles, composantes et raffinements produisent des sorties partielles non consommables. Le coût peut être élevé et non linéaire ; le BVH et le budget doublé ne constituent pas une qualification FPS.

Les limites du segment ne sont pas des plans de bac. Des masques de plans empêchent désormais de leur attribuer gratuitement le rôle `tank`. Le recouvrement ambigu d’une racine et d’un plan du même proxy refuse sauf égalité exacte. L’état intérieur final reste inconnu si l’enclosure touche la limite active sans preuve de côté. Ces refus sont conservateurs et devront figurer dans les résultats.

La lecture du code ne remplace pas la compilation ni la comparaison matérielle des enclosures. Les règles d’opérateurs et d’arithmétique applicables restent celles de la [spécification WGSL publiée](https://www.w3.org/TR/WGSL/#floating-point-accuracy), notamment pour les arrondis, fusions et subnormaux ; aucune portabilité à un autre GPU n’est déduite ici.

## Propriétaire, publication et mémoire

Le chemin OFF ne crée aucun propriétaire G. Les ressources du propriétaire opt-in et ses groupes propres sont préparés sous scopes avant la frame. Le hook de preflight est appelé avant les uploads du renderer, puis la copie du vrai paquet et le build/query sont encodés après l’extraction, dans le même encoder et sous la même lease. Le shade et les anciens producteurs ne sont pas remplacés.

L’[addendum d’API](api-addendum.md) distingue les révisions exécutées du build et des queries. Les mots 14/15 du header query portent la révision et l’ID du batch. Une réservation d’encoder interdit d’écraser les uniformes/entrées d’un travail encore non soumis ; la notification de soumission vient après la vraie `queue.submit`. Les tokens exécutés restent vérifiés, indépendamment de cette notification hôte. Une invalidation n’ouvre pas une réutilisation des buffers d’un encoder abandonné mais encore soumissible.

Les lectures réservent les stages avant les copies/maps et revalident lease, source, paquet, propriétaire et révisions avant `getMappedRange`. Fermeture, abort et invalidation n’autorisent pas de succès tardif ; les ressources mappées sont retenues jusqu’au nettoyage. Les fautes structurelles lues dans les queries sont latched après contrôle de leurs identités. Les simples refus numériques/budget ne deviennent pas des fautes terminales. Le shader de requête partagé doit toujours transmettre son statut au futur consommateur, sans prétendre qu’un lecteur readonly latche à lui seul une faute GPU globale.

Le ledger comprend le paquet `320 + 80 CAP + 32(2L−1)`, le contrôle aligné, la DI, les entrées/sorties queries et leurs stages. M4, proxy original, autres propriétaires, candidats et retraités restent additionnés aux plafonds communs 32/64 Mio, avec 8/16 Mio M4 conservés. Les buffers source du harnais sont également comptés ; les copies hôte et ressources ordinaires du renderer sont attribuées séparément. Ce sont des octets logiques déclarés, pas une mesure d’OOM matériel ou de mémoire privée du compilateur.

## Croissance commune

Le candidat proxy reçoit le vrai buffer d’état M4 candidat, ainsi que les buffers physiques/anisotropie/index candidats. Il prépare ses groupes synchroniquement à l’intérieur des scopes de `Sim3D.growCapacity`, sans fabriquer une publication future de source. Le candidat G ne dépend que de ses ressources propres pour préparer ses groupes.

La validation du commit consommateur précède l’adoption matière/physique. Signal, gate, fermeture, propriétaire matière, epoch et CAP sont revérifiés après ce callback externe et avant adoption. La publication commune ne contient ensuite ni allocation ni attente : groupes et propriétaires sont installés, puis la première frame acquiert la véritable identité post-croissance. Un rejet conserve l’ancien ensemble et détruit les candidats. Détruire/recréer après adoption ne satisferait pas cette exigence. Le zéro allocation du commit est une propriété du chemin source relu ; il ne vaut pas encore mesure matérielle.

## Oracle et recettes à exécuter par root

L’oracle indépendant énumère tous les descripteurs et travaille avec des rationnels exacts des paramètres f32, des racines isolées et un sweep d’événements. Son rejet préliminaire par boîte est calculé indépendamment, avec bornes outward et slabs rationnels ; aucun BVH produit n’est lu pour choisir les candidats. Le modèle mathématique accepte les subnormaux et l’ancien flag d’inverse lorsqu’il peut résoudre la géométrie, même si le GPU refuse numériquement. Il vérifie les enclosures, composantes, gaps, longueurs, rôles, identités et compteurs ; un refus ne remplit pas les minima utiles.

Les 40 mires pures et les 25 fixtures sont déclarées avant exécution. Quatre sondes supplémentaires d’épuisement abaissent séparément un seul quota : nœuds, feuilles, raffinements et composantes. Le pack refuse les quotas non entiers, nuls ou supérieurs au plan avant toute écriture ; les defaults, shaders, octets et critères de précision ne changent pas. Ces sorties doivent être explicitement non consommables, avec le motif prédéclaré ; elles n’acquièrent aucune enclosure partielle.

Les descripteurs synthétiques sont explicitement séparés des vraies simulations, notamment les flags de sélection du tail et le stride. Les sessions nominales gardent 600/12 000 vivants dans les deux renderers, les requêtes décidées avant sorties, les observations claire/injectée et les budgets nominal/doublé séparés. Au moins une requête complète non vide par couple est exigée ; les autres refus restent dans leurs dénominateurs. La croissance réelle vers 36 096 et le tail au-delà de 32k forment un scope distinct.

Les lanceurs exigent les comptes attendus et le logiciel acquis avant GPU, archivent les inputs/programmes/bruts avant assertions et comparent leurs hashes avant/après. Les lectures brutes du paquet et des sources ont leurs propres guards avant accès mappé. Les nettoyages ne sont pas conditionnés au succès de l’archivage. Les scopes `fixtures`, `nominal` et `growth` n’exécutent aucune ancienne recette.

## Avis avant logiciel et versions relues

Les points trouvés pendant cette revue ont été transmis aux auteurs avant toute exécution : binding uniforme superflu du reduce, affectation WGSL à un `let`, clip supérieur pris comme valeur exacte depuis une borne, erreurs FTZ amplifiées, classifications intérieur/rôles, census, identité des batches, encoders croisés, ordre validation/adoption de croissance, guards des maps du harnais, destruction d’un stage candidat et cohérence des fixtures de sélection.

Les quinze tests G nouveaux ont été lus : plans/plafonds, candidat refusé et nettoyage, groupes préparés avant paquet, encoders croisés/non soumis, ancien batch, réentrée/thenable, map retenue devenue stale, fermeture par perte de device simulée, faute durable, stage admis avant copie DI, quota hors profil avant écriture et staging des groupes de capacité. Les trois tests Sim supplémentaires vérifient le refus après copies candidates, le rejet d’un validate thenable et la fermeture du gate pendant validate : ancien CAP/buffer conservés, commit non appelé. Ils utilisent un device mock ; le compute, les enclosures et le raster n’y sont pas évalués. Leurs assertions sont préparées, pas acquises avant le job parent.

| Source ou test | SHA-256 relu |
|---|---|
| `src/inkGeometry3d.ts` | `4becd8057f36578b53228bdcfefc7489e44ba0ecc80953335bbb274a13b53b2d` |
| `src/inkGeometryGpu3d.ts` | `283fb02fa24ac15dd15f3d4ce97a04aa6629aa1ed7b2545665c8059e1f9e01e3` |
| `src/inkGeometryWgsl3d.ts` | `d089de47689b17642cbb5064fde07d391895f94d92cf4f5c9dede1d027a53f1a` |
| `src/inkProxyGpu3d.ts` | `16701f3a51943282f661417d1fc3f8351329fbaa3232a7768ccb427aa0dab9c1` |
| `src/inkProxyProducer3d.ts` | `c9cc821d98fd71165aa75e05f0dea892abd0921621b2cc9314d731881d3f971d` |
| `src/render3d.ts` | `3ed345466b269a216870e5ae8d7237a8884f102f3eccd174bfea3cc84a6ba0f0` |
| `src/sim3d.ts` | `99e88473ebf3cd38b7d723e448eb3c024e1e7280d154664b59c226fd4d6d8362` |
| `tests/inkGeometry3d.test.ts` | `0b58c2f65443ffbc8381d982560507d79162c75d3681e5399a23e53827f23921` |
| `tests/sim3dGeometryCapacityCommit.test.ts` | `72d7118ec8e9360bfc23bae764d4076fc91fd4451ebdba67f29846bbdca1a5c4` |

Oracle indépendant relu : `29d67061c892d8299165f58b1e8e9bf02ce054ebe32eab04ed837f5c099d8d37`, runner CPU `b00fc15fed909065d51379a0c11884785368508417b37dae2f456363a33c9d9a`. Recettes relues : world `3e2c69a22bc9975cf4d21a9d7e3a4c6724ab5abbe959338ca918075d99ebd5b9`, fixtures `ce0d1e616a67381cdedd3fbcaa4d30dcada6f933f97957ad133722ff29afe7b2`, growth `a91284f65ad3603629ff663baec48aa71fb5cea0dce7e2d01f540d5b04b1d468`. L’inventaire parent avant/après et ses archives exactes compléteront cette attribution pour tous les inputs.

Aucun bloqueur concret restant identifié dans cette lecture. Le compilateur et les recettes nouvelles peuvent encore révéler un défaut : conserver alors leur source et leur rapport rouges avant correction. L’avis favorable est subordonné à la compilation, aux assertions logicielles et aux comparaisons matérielles, dont les minima nominaux utiles ne doivent pas être relâchés.

La validation matérielle, les minima réellement atteints, les catégories acquises et la cleanup instrumentée restent à recevoir. La recette matérielle présente ne qualifie pas des maps G retenues ou une perte de device : ces seams sont logiciels ici. Les preuves M4/M5 antérieures conservent leurs SHA historiques. Ce document est gelé pour les prochaines validations parent ; aucun panache, G global, O, image native ou gain de performance n’est acquis par cet avis.
