# M4 — revue finale Astra

3 octobre 2026. **Avis favorable dans le périmètre M4 : attributs d’encre passive, D=0, dans le vrai Sim3D PBF avec anisotropie.** La revue source et les preuves composées ci-dessous ne laissent pas de blocage identifié dans ce périmètre. Elles satisfont le [contrat amendé](../../contracts/passive-ink-m4-2026-10-03.md). Aucun runtime n’a été lancé par le reviewer ; lecture des sources, rapports sauvegardés et captures locales seulement.

## Preuves et provenance

Les campagnes ont des empreintes distinctes. L’avis accepte leur composition explicite, sans attribuer les longues exécutions aux derniers SHA hôtes.

| Preuve | Résultat retenu et limite |
| --- | --- |
| Oracle indépendant, `tmp_fbad48d7` | 12 mires, code 0. L’import seul antérieur ne compte pas comme exécution. |
| Logiciel final, `tmp_c211e25f` | Lint/build, 1 130 tests / 152 fichiers, code 0. Copie exacte de 564 fichiers, `tmp_5ee4f63b`, code 0 ; périmètre incluant les exécutables documentaires. |
| Population 600, `tmp_83edae4d` | Sous-résultat 600 vrais sous-pas acquis sous **l’ancien kernel** ; job global rouge ensuite sur la création d’un autre device. Rapport historique conservé, pas requalifié en job vert. |
| Correction des bornes, `tmp_1358c0ae` et `tmp_5283c910` | OFF pleine CAP : trois graines vertes. Trois opérateurs : 96 exécutions, 48 variantes corrigées bit exactes et rouge ancien pour chaque noyau. Complément 600 porteurs / 20 pas avec ordre observé rejoué ; aucune nouvelle preuve de 600 pas sous le kernel corrigé. |
| Population 12 000, `tmp_a6884b1f` | [600 vrais sous-pas acquis](nominal12000-acquired.json) sous le kernel corrigé et les anciens hôtes : 72 frontières brutes, 11 924 vivants finaux, Q=1 004,2615270242095 ; résidu ledger 3,7632882595e−5 accepté par le **seuil relatif** contractuel. Quatre gates supplémentaires acquis. Échec global ultérieur sur l’alias candidat VCC conservé. |
| Croissance et journal, `tmp_40a2189d` | [Trois gates acquis](growth-journal-acquired.json), 44 frontières brutes : trois pas à 12k avant croissance, CAP 36 096 et trois pas après, regrid, reset distinct 32 768 puis vraie naissance 32 769 et deux pas, six refus transactionnels, journal 1 024/1 025. Échec global ultérieur sur la priorité du diagnostic conservé. |
| Provenance hôte, `tmp_d7d47f92` | [Reconstruction exacte](diagnostic-source-provenance.json) des deux écarts produit depuis le sous-résultat 12k : aliases VCC et priorité du fault de l’époque courante. Les 146 autres fichiers produit de cet ensemble de 148 restent identiques. Aucun transport WGSL modifié par ces deux corrections. |
| Complément final, `tmp_a6cbde57` | [Rapport final](gpu-result.json), code 0 : deux vrais pas sains, quatre fautes délibérées discriminées, lecture réelle rejetée puis retry et lifecycle ; 22 frontières brutes, sources inchangées, zéro erreur GPU/page. |
| Application, `tmp_4183af01` | [Deux cas complets](app-result.json), 600 et 12 000 porteurs initiaux, code 0 : 21 PNG, sources inchangées et zéro erreur GPU/page. |

Kernel corrigé : `e5391ec31cbc593f471aa41c9c9bbf496a018b1badb5b011c47c258a3554bb6e`. Le kernel historique `eb10809065ca523ca8ef67618db4e90cf4ab28c60cf56fe311b04ed4660e2843` reste celui de la première campagne à 600. Les hashes hôtes complets et les reconstructions sont dans les rapports de provenance, pas remplacés par un hash unique de « tout M4 ».

## Conclusions source et numériques

Le gather matière précède réellement `gridReorderB`, puis la compaction suit les destinations du scan réel avant leur écrasement. Les preuves croisent la permutation brute avec l’identité physique indépendante PV/vitesse ; des IDs et concentrations déplacés ensemble ne suffisent donc pas à rendre le test vert. Les scans simple et hiérarchique sont exercés par des populations réelles de part et d’autre de 32 768. La réduction du journal couvre notamment le bloc 512, au-delà de l’ancienne limite de 256 blocs.

L’exception physique est bornée aux trois gardes `compactB`, `compactVelB`, `renderPack`. Le rouge OFF démontre que le défaut existait sans matière ; les preuves ancien/corrigé et OFF corrigé ferment cette exception dans les cas exécutés. Aucun changement de formule, voisinage, population, pas de temps ou tolérance n’est utilisé pour verdir. Le comportement exact de robustesse des écritures hors borne Metal n’est pas déduit du seul silence des scopes.

Le journal est consommé exactement une fois ; son drainage préserve une injection encore en attente. La croissance copie la pleine ancienne capacité, conserve Q/IDs/PV/vitesse/époque et publie les groupes candidats avec la capacité. Les six refus conservent la source et empêchent le commit, y compris après les copies candidates. Les deux corrections hôtes finales sont justifiées par leurs rouges et leurs compléments ciblés ; elles n’exigent pas de réattribuer ou rejouer les longues preuves acquises.

Les quatre variantes fautées ne constituent pas quatre détecteurs automatiques de faute GPU. Gather omis et troncature 32k déclenchent le latch terminal, vérifié dès le premier appel, avec révision exécutée conservée et reset vers une nouvelle époque. Gather après B et journal réduit aux anciens blocs sont rendus rouges par les **oracles indépendants** ; leur erreur sémantique n’est pas présentée comme détectée par la seule certification de bijection.

## Propriété, mémoire et application

Les réservations explicites communes sérialisent frame, snapshot, reset, croissance, regrid et capture. Les lectures retenues après un vrai map ne peuvent livrer un ancien succès après reset, abort, destruction ou fermeture. Le cas device loss est une destruction explicite vérifiée, pas une panne matérielle spontanée. Le rejet logiciel après map réel est également étiqueté séparément.

Le résident matière mesuré vaut **668 352 B à CAP 12 000**, **1 927 360 B à CAP 36 096**. Les snapshots maximaux correspondants valent 608 832 et 1 765 440 B ; le pic ancien+candidat de la croissance vaut **2 595 712 B**. Ces montants sont compatibles avec 8/16 Mio. Buffers physiques, renderer et copies hôtes restent comptés séparément : ceci n’est pas un plafond global de toute l’application ni une preuve d’OOM matériel à 100k.

La recette application conserve les assertions PV/vitesse/c/temps autour de l’injection en pause, de la croissance et du changement de renderer par le vrai sélecteur UI. À 12k, la capture 3000×1700 est refusée avant allocation ou submission de staging : zéro allocation, zéro submission observées. Un snapshot réellement mappé puis retenu trois frames est refusé après reset ; le snapshot neuf est d’époque 2, Q=0. Pendant une croissance candidate réellement retenue après scope, la dernière demande UI 1 000 remplace celle de 40 000 : résultat CAP 40 192, 1 000 vivants, Q=0, nouvelle époque et file libérée. Le passage 3D→2D ferme l’ancien handle ; le retour 3D démarre matière désactivée.

Les premières recettes rouges liées au contrôle `health` avant dessin et à l’observation d’un compteur de frame après capture native sont conservées. Le parcours final utilise le sélecteur réel et vérifie ready/hybrid/file libre ; aucune correction produit n’a été cachée dans cette reprise.

Deux captures 12k ont été inspectées : [croissance en pause](images/pbf-12000-growth-paused-water.png) et [hybride dans l’UI](images/pbf-12000-hybrid-ui.png), copiées sans transformation depuis les fichiers natifs inventoriés dans [final-evidence.json](final-evidence.json). Elles montrent le rendu d’eau existant, sans coloration d’encre M5. Cette lecture confirme la présence du résultat rendu, pas la précision de ses interfaces ou de sa radiométrie. Les images OFF/ON ont des octets différents ; aucune neutralité pixel n’est revendiquée. La neutralité mécanique retenue reste celle des comparaisons contrôlées avec ordre rejoué.

## Limites de l’avis

Qualification Apple/Metal dans les profils exécutés : PBF3D avec anisotropie, D=0, attributs passifs, injections/émission/retrait contrôlé, tris, compactions, croissance, snapshots et journal. Activation par API de développement ; aucun nouveau produit visuel d’encre 3D. Les essais de changement de renderer qualifient l’intégration et les owners, pas une matrice générale de qualité SSFR/hybride.

Restent hors de cet avis : M5, diffusion 3D, mélange multiphase, huile/sang actifs, Flex/IPBF/DFSPH, trajectoires libres bit exactes, drainage naturel, population 100k exécutée, autres GPU, perte matérielle spontanée, FPS/p95 et OOM matériel. Les seuils, anciennes preuves et rapports rouges sont conservés. Aucun de ces sujets n’est fermé par M4.
