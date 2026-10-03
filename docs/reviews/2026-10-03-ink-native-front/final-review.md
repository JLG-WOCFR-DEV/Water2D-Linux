# N1 — revue finale bornée du 3 octobre 2026

**Avis favorable dans le périmètre `native-observed-front-point-v1` : acquisition de points frontaux du nouveau producteur natif, neutralité observée et audit ponctuel de leur support. La composition `composition-h28-v1` est explicitement incomplète aux trois points de clip owner1 détaillés ci-dessous. M5-G, M5-O et le panache intérieur rendu restent ouverts.**

Revue en lecture seule des sources et des preuves sauvegardées ; aucune exécution logicielle, GPU, navigateur ou nouvelle simulation par le reviewer. Références : [contrat de support](../2026-10-03-ink-appearance-3d/proxy-support-next-contract.md), [avis prélogiciel](pre-software-review.md), [rapport logiciel](software-result.json), [rapport GPU](gpu-result.json), [consolidation](evidence.json) et [lecteur de consolidation](consolidate.mjs).

## Attribution des validations

Le premier logiciel, `tmp_780385e1`, a échoué au typecheck TS2322 après les 40 références pures et le lint verts. Le renderer exact est conservé dans `render3d-before-typefix.ts.history-1`. La correction ajoute une garde hôte sur `bgSph` avant les uploads et utilise cette référence capturée dans `nativeTargets`. Elle ne modifie aucune formule WGSL, assertion ou tolérance.

Le job suivant `tmp_0710eedd`, code 0, valide lint, typecheck, build, **40 références pures et 1 210 tests / 156 fichiers**. La campagne `tmp_f9001aaf`, code 0, porte sur quatre devices frais Apple Metal 3, Chromium 153.0.8010.12 : populations réelles 600 et 12 000, SSFR et hybride, `ptR=15/32`, eau claire puis injection. La capacité source est 12 000 dans les quatre cas. Aucune erreur page ou GPU n'est rapportée.

La consolidation `tmp_d7de4c72`, code 0, rapproche les **314 sources/tests**, les entrées figées et 253 archives : 128 bruts / 165 493 504 octets, 100 métadonnées, six sources WGSL compilées et 19 entrées exactes. Son lecteur vérifie tailles et SHA, compare les buffers sauvegardés et agrège les résultats ; ses assertions de totaux constatés ne constituent pas de nouveaux critères numériques. Des mots des tags et références brutes des trois manques ont également été lus directement lors de cette revue.

Attribution produit : owner `ec546ab6c349d7299eb3857d4786294cb0b4c722089a55d40d266cc5b0876a6c`, renderer corrigé `ec5ca0a8261c3c2f85d22ca74efd225c1ec28c13cf29dbb4169022db3ab63769`. Le nouveau producteur compilé est `2b84fe564e506109af53ec1305b3df62cc89e92870ff3fba6f6edcb2defbbaca`. Le champ reste au WGSL acquis `bd614d19b961d802e1701f0eb51e1d5350209196c912007ccdd30bdf04c5aac1`. Les anciennes preuves F/R/back conservent leurs propres sources et attributions.

## Résultat effectivement acquis

La publication observée appartient au nouveau pipeline frontal, soumis dans la vraie frame, avec son MRT entier, les attachements et le test de profondeur frontal. Le tag contient le point local `hit` f32 et les identifiants d'instance/slot. Les contrôles indépendants du descripteur, de la source vivante et de l'identité de publication restent nécessaires : le diagnostic natif seul ne certifie pas cette provenance.

| Cas | Observations | Points qualifiés | Nœuds comparés, agrégés | Numérateurs A positifs | Manques, occurrences |
|---|---:|---:|---:|---:|---:|
| SSFR 600 | 4 | 20 | 160 | 3 | 0 |
| Hybride 600 | 4 | 24 | 192 | 2 | 0 |
| SSFR 12 000 | 4 | 32 | 256 | 0 | 2 |
| Hybride 12 000 | 4 | 32 | 256 | 0 | 4 |

Les 16 observations sont utiles dans les minima déclarés : 108 points qualifiés et 108 comparaisons complètes, avec huit nœuds issus de la même identité de champ/source par point. Les **864 nœuds sont un total entre observations**, pas un ensemble globalement unique. L'oracle utilise toute la population vivante de la capacité canonique. L'erreur nodale maximale est `1,348750818808142e−7` et l'erreur maximale de concentration `3,214266519613318e−8`, sous les tolérances conservées.

Les cinq comparaisons avec A positif concernent uniquement 600 particules. À 12 000, l'injection donne bien Q > 0 dans les copies matière exhaustives, mais A reste nul aux points natifs sélectionnés. Cette campagne ne qualifie donc pas un numérateur coloré natif à 12 000, encore moins un panache visible.

Les comparaisons intégrales du canal frontal totalisent **4 915 200 pixels et zéro mot différent**. Les huit paires finales d'eau claire sont également bit exactes, zéro octet différent. Cette neutralité vaut pour les états observés. Elle ne transforme pas les points du nouveau pipeline en gagnants identifiés de l'ancien pipeline, ne reconstruit aucun rayon natif et ne démontre aucune continuité du point préfiltre jusqu'au consommateur optique final. La neutralité d'une future absorption avec sigma nul reste à vérifier lors de son implémentation.

Pour les huit paires claire/injectée, PV, alive, positions lissées, G, index, guide wave et commandes draw archivés sont bit exacts ; les IDs vivants sont stables. **Les vitesses ne sont pas archivées** : aucune invariance de tout l'état mécanique n'est déduite de cette comparaison. Les 320 octets Sph/ENV/R sont les copies hôte des uploads f32 réels, et non un readback des uniforms GPU.

## Manques confirmés et décision de composition

Trois points distincts apparaissent chacun en eau claire et après injection, soit six occurrences. Tous sont à `ptR=32`, population 12 000 et **owner1**, le code de clip bac/solide du producteur. Le seuil conservé est `f32(1e−4) = 0,00009999999747378752`.

| Cas / requête | Pixel | Instance = slot | B reconstruit depuis les texels GPU | B mathématique, borne supérieure |
|---|---|---:|---:|---:|
| SSFR / 3 | 380, 192 | 11 407 | 0 | 0 |
| Hybride / 5 | 428, 159 | 9 847 | 7,726739235823204e−5 | 7,726720697440625e−5 |
| Hybride / 7 | 269, 151 | 11 402 | 1,2447696830891842e−5 | 1,244767942244782e−5 |

Les coordonnées f32 exactes, bits, huit coins, identités, fichiers bruts et SHA sont dans `evidence.json`, sections `missing` et `distinctMissing`. Dans chaque cas, le support mathématique borné et la reconstruction exacte du champ stocké sont strictement sous le seuil. Il s'agit bien de points émis par le nouveau gagnant frontal observé, distincts de l'ancien témoin Fback SSFR 12 000 / requête 5. Ce dernier reste historique et n'est pas clos par N1.

**Décision au titre du §7 du contrat : conserver `composition-h28-v1` avec son incomplétude explicite à ces points natifs de clip owner1 ; conserver `Bgeom-v1`, h28 et son seuil géométrique 0,5 inchangés.** Aucun nouveau H, changement de normaliseur, élargissement opportuniste, valeur c du propriétaire ou baisse de seuil n'est autorisé par cette preuve.

Le rôle optique de ces clips reste à déterminer : owner1 ne prouve ni une surface libre, ni l'appartenance à un segment liquide du futur consommateur, ni la visibilité des opaques de la scène. L'audit utilise le modèle déclaré `solids=[]`. Le constat impose de résoudre la couverture de composition avant de la prétendre complète ; il ne suffit pas à prouver que l'augmentation de h est la seule solution, ou qu'elle est nécessaire sur tous les chemins.

Une éventuelle `composition-v2` devra être contractualisée séparément : règle de support et normaliseur dérivés de la géométrie exhaustive fullCAP et des bornes d'options des vrais proxies, indépendants de c, de la caméra et des valeurs B mesurées ; financement explicite de l'index/champ et de leurs transitions ; conservation des preuves h28 ; tests de c constant, c=0, sigma=0, visibilité des solides, convergence et refus. Aucun choix chiffré de noyau de remplacement n'est arrêté ici.

## Mémoire, fermeture et limites restantes

Les compteurs consolidés, incluant les copies source et le stage de capture finale, atteignent **20 394 852 octets résidents** et **27 490 292 octets simultanés** dans le périmètre M4+M5 compté. Ils respectent 32/64 Mio. Les valeurs prises à l'entrée des observations, avant certaines copies, ne représentent pas ces pics. Le ledger ne mesure pas la mémoire totale du renderer, du pilote ou des copies hôte ; `depth24plus` y garde son coût logique déclaré.

Le device courant fournit huit attachements et 32 octets par échantillon ; N1 en requiert deux et 24 octets, sans nouvelle limite demandée pour N1. Chaque cas rapporte la destruction effective de 147 buffers privés et 16 textures privées, y compris les ressources de l'oracle proxy, et des réservations finales nulles. Ce nettoyage matériel normal est acquis. Les tests d'ownership logiciels ne deviennent pas une campagne matérielle N1 de maps retenues, perte de device ou invalidation tardive.

Restent ouverts : les ensembles possibles du back MAX, les rayons et segments, les rôles opaque/interface des clips, la couverture native exhaustive et ses dénominateurs, les catégories proches encore non acquises, la visibilité monde complète, M5-G/O, l'apparence d'encre et son acceptation dans l'application. Aucun gain FPS, p95, OOM matériel, autre famille GPU ou croissance de capacité n'est qualifié. La cible demeure un panache volumique intérieur réellement lié à la concentration exhaustive ; N1 constitue une étape de provenance et de diagnostic vers cette cible.

**GEL de cet avis après notification au parent.** Aucun autre fichier source, test, contrat, oracle ou preuve figée n'a été modifié par cette revue.
