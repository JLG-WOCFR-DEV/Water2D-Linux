# RT3 — revue de la preuve GPU

3 octobre 2026, Astra. Relecture du [rapport GPU](gpu-result.json), des métadonnées, des bruts et de leur provenance. Aucun runtime ni replay exécuté par le reviewer. La recette UI reste distincte et n'est pas acceptée par cet avis.

**Avis matériel favorable dans le périmètre RT3 testé.** Le parent a obtenu `tmp_496e0fe6`, code 0, sur quatre devices frais Apple Metal (`vendor=apple`, `architecture=metal-3`). Les quatre cas PBF3D avec anisotropie sont verts, sans erreur page/GPU ; chaque device est détruit après son cas. Les champs matériel device/description vides ne permettent pas d'attribuer un modèle Apple plus précis.

## Publication et émission

| Cas | Census après reset et deux polls | Après un pas d'émission | Preuve matière |
| --- | ---: | ---: | --- |
| OFF 600 | 568 | 600 | Delta alive réel +32 |
| ON 600 | 568 | 600 | 32 IDs nouveaux, Q=32 |
| OFF 12 000 | 11 968 | 12 000 | Delta alive réel +32 |
| ON 12 000 | 11 968 | 12 000 | 32 IDs nouveaux, Q=32 |

Les anciens censi 600/12 000 et diagnostics non nuls proviennent de trois vrais pas initiaux. Le seed remet ensuite les mots stats0/5 au census réduit et les quatorze autres à zéro, avec colonnes de surface nulles. N/aliveN restent égaux au census exhaustif pleine CAP ; les erreurs de densité/streak sont nulles, le niveau mesuré inconnu et les comptes de sélection réinitialisés.

Les quatre paires ordinaires avant/après deux polls et les deux paires courantes après les courses retenues donnent des hashes physiques PV/vitesses/alive exactement égaux, sans passe compute additionnelle ni adaptation d'itérations. Les hashes des bruts complets correspondants sont également identiques. Il s'agit d'invariance pendant ces polls sur le même état, pas d'une parité entre trajectoires OFF et ON.

L'émission garde la séquence discriminante avec **poll avant pas**, accumulateur issu du reset nul, taux 3 840 et un seul pas dt=1/120. Aucun census n'est réparé par le harnais. ON, les snapshots avant/après gardent leur epoch respectif ; les IDs 12 001 à 12 032 sont nouveaux, leurs concentrations valent exactement 1 et les anciens porteurs restent à 0. Les deux bilans Q valent 32. OFF ne revendique pas d'IDs matière.

La lecture directe du brut ON12k confirme notamment stats0/5=11 968 et les autres mots nuls après les polls, alive final binaire de somme 12 000, puis 32 nouveaux IDs avec le mot f32 de concentration 1 et aucun mot de concentration inattendu dans le snapshot final. Cette vérification ponctuelle complète les assertions exhaustives du harnais relu ; elle ne remplace pas un nouvel oracle physique.

## Lectures retenues et libération

Le poll OFF12k retient une map native effectivement terminée de **2 368 B**, archivée alors que son état est `mapped`. Le reset change la génération, puis la libération laisse N/aliveN à 11 968. Le compteur d'accès produit à la plage après archivage/invalidation reste **0** ; le stage finit `unmapped` et la lecture courante suivante réussit.

Le snapshot ON12k retient une map complète de **576 064 B**, également archivée après résolution native. L'ancien snapshot rejette avec `MaterialError`, raison `stale`, sans nouvel accès produit à `getMappedRange`. L'epoch passe de **4 à 5**, le stage finit `unmapped`, puis snapshot et polls courants retrouvent le census 11 968. Ces résultats qualifient les courses précises provoquées par le harnais, sans prétendre couvrir toute fermeture ou mutation concurrente.

Les six appels de reset instrumentés créent **0 buffer GPU**. Les pics simultanés des nouveaux stages MAP_READ suivis valent 433 088 B en OFF et 576 096 B en ON, sous le plafond diagnostique de 1 Mio ; le staging produit préexistant du poll n'est pas réattribué à cette mesure. Les 1 088 B de scratch hôte restent séparés.

Les listes finales contiennent respectivement 54, 65, 64 et 77 buffers instrumentés, tous détruits et `unmapped`, avec réservations privées et octets de stages courants revenus à zéro. Cela prouve le cleanup observé de ce harnais et de ses ressources, sans qualification de mémoire pilote globale ou d'OOM.

## Provenance

Run immuable : `2026-10-03T07-40-37-344Z-8ba026f2-c926-4f53-abbb-97189bf4ad75` sous `output/playwright/reset-telemetry-3d/`.

Les **150 artefacts référencés** ont été relus par contrôle SHA256 sans divergence : 41 bruts (13 852 544 B), 58 métadonnées (125 455 B) et 51 archives WGSL observées. Les identités d'entrée/sortie du rapport sont égales ; les 312 sources/tests courants correspondent aussi au manifeste de ce run. Les trois SHA du harnais restent ceux de la [revue pré-GPU](pre-gpu-review.md).

Le produit exécuté est `src/sim3d.ts` SHA `250513687e11ac0c24f4a95aca82adfe7b8d12c8ce1c50968aebe8688fb1df2c`, lié au logiciel parent `tmp_6b6f6639` : lint/typecheck/build et 1 198 tests / 155 fichiers. Le manifeste logiciel référencé a pour SHA `160d34083759240e49f1e702f650700bb63420f2d77e9da27ffda932e1cf57e8`. Le contrôle rouge historique reset→poll et le rouge logiciel antérieur restent attribués à leurs sources anciennes ; aucun résultat M5 n'est rejoué ou réattribué.

## Portée restante

Cette preuve matérielle ferme les quatre séquences RT3 API et les deux courses retenues testées. Les wrappers canonical/traction, les sous-domaines corps/roches dirty et l'adaptation répétée restent couverts par leurs tests logiciels discriminants ; cette campagne ne les transforme pas en nouvelle matrice matérielle.

La clôture RT3 attend encore l'avis séparé sur la recette UI à pause. Aucun gain FPS, p95, OOM, autre GPU/solveur, rendu d'encre, support h28, G/O ou qualification générale M4/M5 n'est revendiqué. **Document GEL après rédaction.**
