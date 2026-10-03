# Revue Astra du socle source et champ M5

3 octobre 2026. Revue statique, base M4 `4a0beb182b86448f203e3f37dde43f171a73e36c`. Aucun runtime, test, build ou GPU exécuté par le reviewer. Cet avis concerne la préparation logicielle A et la reconstruction nodale ; il ne qualifie ni la géométrie G complète ni l’optique O ni un panache produit. Le [contrat](../../contracts/ink-appearance-m5-2026-10-03.md) et le [plan](implementation-ready.md) gardent leurs critères de sortie.

## Périmètre et constats relus

Lecture de `inkAppearance3d.ts`, `inkRenderSource3d.ts`, `inkField3d.ts`, `inkFieldGpu3d.ts` et des ajouts dans `Sim3D`/`PassiveInkGpu3D`. Le renderer ne compose encore aucune absorption M5. Le champ lit PV, alive et matière sur CAP entière ; son index est privé et les parcours se terminent au sentinel, sans sélection écran ni plafond de voisins physique. Son census confronte la source à l’état M4 et propage ses flags au lieu de convertir une source défectueuse en eau claire.

L’identité distingue session, propriétaire, epoch, matière soumise, physique, géométrie et producteur. L’identité d’image ajoute caméra, options, dimensions, renderer, visuels et guide heightfield publié hors Sim. Le garde d’image reste pending au submit ; la validation et la livraison exigent le token et l’identité exacts. Les dénominateurs incluent les chemins échoués ; les compteurs impossibles, notamment plus de pixels concernés que l’image, sont refusés. Le profil optique pur refuse les options incompatibles sans les modifier ; l’arrêt de l’émetteur whitewater ne remplace pas son census exhaustif à identité exacte.

Le plan A compte texture AB, têtes/liens, solides, préfixe et diagnostic, uniforme aligné et staging diagnostic : `8V+4H+4CAP+32Ns+320+alignUp(128,alignment)`. Il maintient les plafonds M4 de 8/16 Mio et communs de 32/64 Mio. Les stages de lecture AB sont des ressources supplémentaires, avec pitch 256. Proxies, couleur, statuts pixel et capture produit n’appartiennent pas encore à ce plan. L’acceptation du plan n’est pas une preuve OOM matériel.

## Corrections déjà relues

- L’emprunt synchrone M4 possède maintenant une garde de réentrance avant les mutations Sim/M4. Un contrôle stale après la callback seule aurait été trop tardif.
- La disponibilité des proxies suit la publication réelle même avant activation matière. Un reset suivi de `syncSceneForRender`, qui ne recalcule pas smooth/aniso, ne certifie plus des centres anciens comme courants. Le champ canonique peut être préparé pendant que ces proxies restent indisponibles.
- Le domaine est aligné au pas 8 et inclut la vraie sortie du robinet. Les coordonnées admises sont bornées pour conserver ce pas en f32. Les solides sont canonisés en f32 ; AABB effondrée et rayon sous-normal sont refusés.
- Les images aux compteurs supérieurs au nombre de pixels sont refusées au lieu de qualifier une couverture impossible.

## Réserves corrigées et relues avant validation

Les cinq réserves initiales ont reçu les corrections suivantes, relues sans exécution :

1. `fieldReading` réserve toute la lecture AB, y compris scopes et map après le diagnostic. Le stage est exposé dans `simultaneousBytes`, avec contrôle avant création et après scopes. La callback `withField` refuse les encodes/lectures réentrants avant effets ; l’identité privée est gelée et copiée à l’exposition.
2. La somme nodale utilise une réduction pairwise en 17 bins `vec2f`, soit 136 B privés par invocation, sans nouveau buffer GPU résident. Cela évite la chaîne de CAP additions de la version naïve ; la conformité numérique dense reste à mesurer par oracle indépendant.
3. L’index refuse toute source dont `position±28` sort du domaine. Les flags persistants distinguent support hors domaine, source invalide, identité M4, index et census. Une passe finale puis le lecteur vérifient le nombre de nœuds reconstruits.
4. Les prédicats utilisent epsilonWorld 1e−4 et les endpoints f32 canoniquement ordonnés. Leur certification arithmétique n’est pas prétendue : avec un solide, le résultat reste **partial**, `visibilityCertified=false`. Cette limite est explicite dans la lecture des diagnostics et du champ.
5. Le propriétaire écoute `device.lost`, ferme ses ressources et invalide les lectures retenues même si le gate isolé reste ouvert. Le diagnostic utilise le latch persistant, pas seulement le dernier payload ; un zéro ultérieur ne rend ni l’encode ni une lecture AB valides après faute.

Les tests source ajoutés examinent notamment le domaine du vrai robinet, la représentabilité f32, les budgets combinés, le lease étranger, le borrow sans flush et sans dépendance au N hôte, les mutations réentrantes, les proxies anciens après sync, les octets alloués, les lectures concurrentes, le latch et une map retenue à la perte de device. Leurs fixtures simulent les métadonnées et n’exécutent aucun noyau ; leurs résultats logiciels sont reliés ci-dessous.

## Provenance et résultats logiciels acquis

Complément après gel et exécutions du root : l’[oracle CPU indépendant](cpu-result.json) est vert sur 16/16 cas, job `tmp_43629ac4`, code 0, inputs inchangés. Ses attendus analytiques Beer et proxies déclarés ne sont ni un opérateur optique produit exécuté ni un audit de vrais proxies affichés.

Lint, build et 1 154 tests dans 154 fichiers sont verts sous `tmp_f211f7c2`, code 0 ; voir [log des tests](software-tests.log), [rapport](software-tests.json) et [preuve de copie](software-copy-proof.json). Le manifeste porte 1 306 fichiers, dont 310 sources/tests. Il conserve les sept fichiers protégés et les programmes WGSL M4 à l’identique. Les 24 nouveaux tests sont logiciels, dont 16 tests du core champ ; aucune exécution de son WGSL n’est déduite de leur succès.

La relecture de provenance retrouve les SHA du manifeste pour `sim3d.ts` (`d437a873…`), `fluidMaterialGpu3d.ts` (`a7a9e630…`), `inkAppearance3d.ts` (`b34256a2…`), `inkField3d.ts` (`035170b4…`), `inkFieldGpu3d.ts` (`fc42caf0…`), `inkRenderSource3d.ts` (`49e658fc…`) et l’extraction préparatoire `inkProxyProducer3d.ts` (`b7ba726e…`). Cette dernière ne crée ni descripteurs GPU ni index ni union optique.

Le premier build TypeScript avait refusé l’accès à `this.ink?.renderBorrowed` après un retour qui avait déjà réduit `this.ink` à absent ; [rouge conservé](software-build.log.history-1), `tmp_3eb2eb55`, code 2. Dans `src/sim3d.ts:380`, la garde `materialActivating || this.ink?.renderBorrowed` précède maintenant le retour sur un owner existant, ligne 381. C’est cohérent avec l’intention de refuser un appel réentrant avant son résultat ou ses effets, sans toucher à un noyau physique. La garde d’admission/publication root conserve les refus sans mutation d’options, les compteurs d’image bornés, l’identité guide et le latch terminal.

`invalidateSource()` a également été relu dans le core figé : l’invalidation synchrone change sa génération et retire l’identité, sans détruire un stage en vol ; une livraison retenue ne devient pas actuelle après un reset. Le caller produit devra la relier aux transactions effectives avant leur attente. Il n’existe pas encore d’intégration M5 au rendu qui prouverait ce raccord.

## Frontière de cet avis

Les premières preuves logicielles ci-dessus sont acquises ; les preuves matérielles restent à fournir par les jobs séquentiels du root sur sources figées. Elles devront couvrir source finale et tail après croissance, forte densité, obstacles et frontières, erreurs persistantes, réentrance, allocations/stages, maps retenues et teardown. Les fixtures peuvent examiner ce core sans prétendre que ses proxies, intervalles ou radiométrie sont prêts. Le [préflight géométrie](geometry-preflight.md) inventorie les conditions de la suite G/O sans modifier le contrat.

Les futures bornes Beer restent hors de cette revue : WGSL permet réassociation et fusion et admet FTZ ; les helpers devront utiliser des barrières bit à bit pour leurs élargissements et l’oracle couvrir les résultats admissibles, pas uniquement une suite de `Math.fround`. Le certificat constant du §6a doit produire `[B0,B0]` pour huit coins identiques et masque complet, donc respecter le seuil inclusif sans fausse indécision. Aucune de ces exigences n’est prouvée par la seule reconstruction AB.

Avis favorable au socle logiciel A/champ dans les sources reliées à la validation ci-dessus, et à la préparation de sa première sonde GPU limitée au champ. Aucun blocage source identifié dans ce périmètre après les corrections. Aucune acceptation GPU, géométrie G complète, image, panache, performance, autre device ou extension de physique.
