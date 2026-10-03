# Union monde des proxies publiés — M5-G1

3 octobre 2026. Le propriétaire opt-in construit un index GPU exhaustif du draw publié et calcule des composantes de segments dans l'union des ellipsoïdes `q ≤ 1`, avec les clips déclarés. Les validations logicielles, mires, simulations et croissance passent sur les versions finales ci-dessous. **Ce composant n'est pas encore un volume liquide global ni un consommateur optique du panache. À 12 000 particules et rayon visuel 32, aucune requête de la recette nominale n'est complète.**

Le [contrat gelé](contract.md), le [plan](implementation-ready.md), l'[addendum API](api-addendum.md), la [carte des consommateurs](consumer-map.md) et le [protocole](protocol.md) fixent l'autorité et les refus avant sorties. La [revue finale](final-review.md) précise ce que les preuves acquièrent. L'objectif d'amélioration passe en pause à la demande de l'utilisateur après l'enregistrement de ce checkpoint borné ; il n'est pas déclaré achevé. M1–M4, R30/R31 et leurs campagnes historiques ne sont pas rejoués.

## Changement produit

`src/inkGeometry3d.ts`, `src/inkGeometryGpu3d.ts` et `src/inkGeometryWgsl3d.ts` ajoutent le plan de ressources, le propriétaire et les noyaux partagés. `Render3D` expose un hook préparé avant uploads, exécuté après extraction des proxies dans le même encoder, puis notifié après la vraie soumission. Le chemin OFF ne crée aucune ressource ni passe G dans les cas observés. Les rendus historiques conservent leurs programmes.

L'index pleine CAP conserve les absences, les slots hors draw et le tail ; aucune liste de voisins tronquée ni copie hôte de frame ne remplace son census. Des boîtes outward issues du vrai produit f32 `G/sc` précèdent les racines encadrées, puis une fermeture transitive des composantes. Gaps/tangences/ordre indécidable et épuisements refusent explicitement ; aucun epsilon ne fusionne gratuitement les surfaces. Tous les résultats complets gardent `liquidStatus=unresolved` et `visibilityStatus=not-evaluated`.

La croissance prépare les groupes consommateurs avec les vrais buffers candidats, sous scopes de Sim3D. Une validation synchronique précède l'adoption, puis le commit installe les ressources préparées. Le cache proxy conserve sa garde d'invalidation asynchrone, corrigée après un ancien test discriminant devenu rouge. Aucune formule mécanique, population prescrite, durée de pas, h28 ou seuil de composition n'est modifié.

## Validations finales et attribution

Les rapports datés sont la sélection d'autorité. Les aliases `software-result.json` et `gpu-result-fixtures.json` conservent intentionnellement leur **premier succès historique**, sur des versions antérieures ; ils ne désignent pas le logiciel et shader finaux de ce checkpoint.

| Validation | Rapport sélectionné | Portly / code réel |
|---|---|---|
| Logiciel final | [rapport](software-result-1791028876634.json) : lint, typecheck, build et **1 228 tests /158 fichiers**, 319 sources/tests, 37 inputs exacts archivés | `tmp_7d4df095` /0 |
| Mires | [rapport](gpu-result-fixtures-2026-10-03T12-02-05-297Z-3688253f-e861-40cb-a064-54c54e3acf91.json) :25 scénarios indépendants +4 épuisements | `tmp_1c85774f` /0 |
| Simulations nominales | [rapport](gpu-result-nominal-2026-10-03T12-02-33-423Z-5f0d7093-e1fb-42b1-8a80-297df5e77f81.json) :600/12k × SSFR/hybride,16 observations claire/encre, ptR15/32 | `tmp_23ea7ac4` /0 |
| Croissance et tail | [rapport](gpu-result-growth-2026-10-03T12-07-16-190Z-c6bfc521-f79c-476a-a8a0-236c505bf72f.json) :12k→CAP36096, puis reset32770 et trois draws réels | `tmp_2b7a4e0a` /0 |
| Consolidation indépendante | [rejeu des paquets archivés](consolidation-result.json), sans GPU :98 paquets,993artefacts vérifiés,436bruts/271 466 592B,319sources/tests et37inputs gelés | `tmp_aa927810` /0 |

L'[oracle pur](geometry-cpu-result.json) **40/40**, acquis sous `tmp_cd6b8bfc`, est réutilisé avec les SHA du runner, du plan et de l'oracle vérifiés à l'identique. Il énumère pleine CAP sans BVH produit, travaille sur les paramètres f32 exacts et isole ses racines indépendamment. Les attendus et tolérances historiques restent inchangés. Le nouveau logiciel ajoute quinze tests G et trois tests de validation du commit de capacité ; leurs devices mock ne constituent pas une preuve de lifecycle matériel G.

Les trois scopes finaux utilisent Chromium153, Apple Metal et10 storage demandés, devices frais. Zéro erreur GPU/page, sources et inputs inchangés avant/après chaque job ; programmes réellement soumis archivés. Le double budget possède ses buffers et sorties propres, comparés à la même référence et directement au nominal. Il ne représente pas un échantillon géométrique indépendant.

## Résultats utiles et refus

| Couple nominal | Complètes | Non vides utiles | Requêtes déclarées |
|---|---:|---:|---:|
| SSFR600 |60|44|80|
| Hybride600 |60|44|72|
| SSFR12000 |8|8|88|
| Hybride12000 |22|22|88|
| Total, budget nominal |150|118|328|

Les 328 incluent les duplications clair/encre sur une géométrie identique :164 segments géométriques avant duplication. **178 refus** restent visibles,166 `roots` et12 `ordering`, aucun refus de budget ou `unsupported` dans cette nominale. Le minimum prédéclaré d'au moins un segment complet non vide par couple est atteint. Le budget doublé conserve les mêmes statuts/comptes et les enclosures communes ; il n'améliore pas l'admission.

**À 12k/ptR32 :0/88 complètes**, deux renderers et clair/encre inclus. Toute l'utilité12k de cette recette provient de ptR15 :SSFR4/22 et hybride11/22 par état. Les résultats ne qualifient ni tous les rayons, ni la catégorie guide4, absente des endpoints nominaux complets, ni un rendu volumique.

Les enclosures complètes contiennent leurs références ; intérieur initial/final connu sur les150 complètes. Largeur réelle d'endpoint maximale0,0026656153 unité monde, borne header maximale0,0040388238 ; incertitude totale de frontière maximale0,0031166277. Les pi sentinel sont des provenances ambiguës explicitement étiquetées. Travail maximal par query :24 805 nœuds,3 553 tests de feuilles,11 sweeps,70 488 évaluations de raffinement ; ces compteurs ne sont pas des temps ni une qualification FPS.

Mires :31 queries nominales dans29 scénarios,20 complètes dont17 utiles,9 unresolved et2 unsupported. Les16 cas-clés utiles requis sont présents. Rayon de lèvre exact22 refuse `lip`, tangence/near refuse `roots`, gap positif/contact symbolique refuse `ordering`, matrices singulière/subnormale refuse `matrix`. Les quotas nœuds/feuilles/composantes refusent `budget`, le quota de racines refuse `roots`. Le tail32769 synthétique de ces mires est distinct de la croissance réelle.

## Neutralité et croissance réelle

Huit paires claire/injectée conservent bit exact PV/alive/parts/G/index/wave/draw, IDs, descripteurs, clips, nœuds G et déclarations. L'injection réelle fait passer Q de0 à une valeur positive sans pas mécanique entre ces états. **Les vitesses ne sont pas archivées ; aucune neutralité d'image finale native G n'a été exécutée.** Les preuves natives N1 restent historiques et ne sont pas réattribuées à G1.

La demande36000 adopte réellement **CAP36096**, conserve12 000 vivants, époque et préfixes PV/alive/material/parts/G/index bit exacts. Q=0 reste0 : cette croissance part d'eau claire, pas d'une masse pigmentée. L'ancien paquet/read est refusé stale pendant que les anciens propriétaires existent encore ; le premier preflight post-adoption n'utilise pas de reprepare masquant le commit.

Un reset distinct installe32770 vivants, puis trois pas réels et trois draws :surface indirecte kind2/stride8/count20356, normal kind1/stride1/count32770, direct kind0/stride4/count8193. Le slot32769 est validement présent dans le draw normal et le full index131071 nœuds. **Aucun endpoint complet n'a pi32769** : présence/census/index ne deviennent pas un endpoint tail certifié.

Queries tail utiles au budget nominal :sélection10/22, normal5/22, stride4 8/22 ;23/66,43 refus. Avec les observations avant/après adoption :37/106 utiles,69 refus (68roots/1ordering). Le double conserve les mêmes statuts et enclosures. Le zéro allocation du commit est relu statiquement, sans compteur instrumenté dédié.

## Mémoire et nettoyage

| Ledger commun M4+proxy+G et harnais | Résident maximum déclaré | Pic simultané déclaré |
|---|---:|---:|
| Nominal CAP12000 |10 858 736B|16 925 632B|
| Growth/tail CAP36096 |28 207 616B|48 436 704B|

Les samples H omettent le propriétaire proxy ; les chiffres ci-dessus **ajoutent960576B/2888256B**, puis confrontent les phases aux stages internes readQueries/DI. Les stages de phases distinctes ne sont pas sommés fictivement. Adoption ancien+candidat :17 649 856B conservateurs. Plafonds communs32/64Mio respectés ; plafonds M4 propres8/16Mio conservés. Ressources ordinaires Sim/renderer, mémoire pilote et copies hôte séparées : aucune borne mémoire totale de l'app ni OOM matériel n'en découle.

Les buffers privés G/harnais sont instrumentés détruits, stages libérés et réservations finales0/0. Les buffers historiques Sim sans destruction individuelle instrumentée restent attribués au device détruit. Cela ne qualifie pas des lectures G réellement retardées, une perte de device naturelle ou la reprise applicative du consommateur : ces seams G sont logiciels à ce checkpoint.

Archives finales :fixtures232bruts/17 888 384B +182métadonnées +2WGSL ; nominal160bruts/145 524 992B +160métadonnées +5WGSL ; croissance44bruts/108 053 216B +42métadonnées +5WGSL. Les `.u32` restent locaux ignorés ; manifests, inputs exacts, métadonnées et programmes sont versionnés. L'[intégrité finale](final-evidence.json) vérifie aussi les rouges, les succès antérieurs et le diagnostic distinct.

## Rouges conservés et réparations

Les rapports datés, inputs exacts et programmes antérieurs restent conservés. Chaque nouvelle version produit a son logiciel puis ses scopes propres ; aucun succès ancien n'est attribué au shader final.

| Rouge / contrôle | Réparation revue |
|---|---|
| `tmp_c207f53c` syntaxe fixture ; `tmp_cd6b8bfc` lint ; `tmp_05b78f82` ancien test cache stale | [syntaxe](software-syntax-followup-review.md), [lint/réutilisation CPU](software-lint-reuse-followup-review.md), [cache](software-stale-followup-review.md) ; assertions historiques conservées |
| `tmp_bd61350b` racines sans bracket valide | [bracket local](gpu-bracket-followup-review.md), archive avant correction |
| `tmp_483d8412` largeur de racine encore non résolue | [raffinement](gpu-root-refinement-followup-review.md) après diagnostic `tmp_045aae1d` ; quarter-probes à signes stricts, pas de tolérance élargie |
| `tmp_d330878f` incertitude header0 face à la convention outward de la référence | [arrondi supérieur ΔL](gpu-uncertainty-followup-review.md), intervalle entier mathématiquement exact ; aucune frontière déplacée |

Le diagnostic instrumenté observe une mire unique avec une chaîne distincte ; il peut changer la compilation et ne restitue pas les intermédiaires exacts du binaire original. Son programme n'est pas un succès G1. La relocation de sept copies de validations terminées libère3 292 773 013B sur le disque système, archives/modes/symlinks vérifiés et chemins historiques conservés ; aucune preuve ni processus d'un autre projet n'est supprimé.

## Suite après la pause demandée

Diagnostiquer les refus `roots`/`ordering` de12k/r32 avec entrées gelées et un nouveau scope borné, avant extension de G ou composition O. Raccorder ensuite caps raster, bulk/HF, opaques, visibilité et rôle de surface libre ; résoudre séparément la couverture composition-h28-v1 signalée par N1. Les budgets doublés, une couleur positive ou un repli eau ne valident pas ces étapes.

La radiométrie Beer, les chemins caméra/lumière et les images natives du panache restent à réaliser sous contrat distinct. Fluidité FPS/p95, autres GPU, diffusion3D et huile/sang aux propriétés mécaniques actives restent ouverts. Aucun nouveau relevé GitHub ni mélange multiphase livré n'est déduit de G1. À la reprise après interruption, l'entrée Portly :4186 est arrêtée et conservée ; aucun serveur n'est relancé pour cette consolidation CPU. Critique locale préservée ; pas de déploiement.
