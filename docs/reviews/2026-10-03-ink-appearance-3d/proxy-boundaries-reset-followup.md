# M5-P — séquence reset/télémétrie/émission

3 octobre 2026 — revue Astra en lecture seule des sources, du contrôle matériel sauvegardé et du diff de harnais. Aucun runtime lancé par le reviewer. Les contrats, oracles, anciennes sources et anciens avis restent inchangés.

**Avis favorable pour reprendre uniquement le scope émission avec la séquence corrigée.** Ce document ne préjuge pas du résultat de cette reprise ni de l'acquisition des catégories frontières.

## Rouge et contrôle conservés

La première émission, Portly `tmp_5a2e4327`, échoue sur l'exigence de32 naissances au premier cas12 000. Les deux sessions600 précédentes terminent, mais leurs qualifications utiles restent fausses. Aucun relâchement de cette exigence n'est proposé.

Le contrôle réel `tmp_1005d07b`, code0 communiqué par le parent, est enregistré dans [proxy-boundaries-reset-birth-control.json](proxy-boundaries-reset-birth-control.json). Deux devices Apple Metal distincts, huit bruts, zéro erreur GPU/page et sources suivies inchangées :

| Séquence après reset | N hôte avant pas | Census vivant snapshot | Naissances observées | Census après pas |
| --- | ---: | ---: | ---: | ---: |
| Poll avant pas | 12 000 | 11 968 | 0 | 11 968 |
| Snapshot sans poll avant pas | 11 968 | 11 968 | 32 nouveaux IDs | 12 000 |

Les deux resets publient initialement N=aliveN=11 968 et acc=0. Le contrôle avec poll reproduit le défaut attendu ; son `acquisitionOk=false` n'est pas transformé en succès d'émission. Le second obtient réellement les IDs12 001 à12 032. Le SHA du script de contrôle déclaré dans le rapport est `b1dc657610976851d7d571775316c510ea653a4c7b2382493cfd3cef2a68c546` ; ce contrôle qualifie seulement l'ordre des appels, pas le champ, les fragments ou le rendu.

## Cause et correctif borné

Dans `Sim3D`, `spawnUnreserved` écrit les positions et alive, puis fixe N/aliveN et incrémente la génération. Il ne remet pas `statsBuf` au census du reset. Un `_poll` lancé ensuite prend la nouvelle génération et peut donc publier l'ancien `statsBuf[0]` comme N/aliveN. À pleine CAP12 000, l'émission suivante voit une capacité disponible nulle. Les protections contre un poll commencé avant reset ne couvrent pas ce nouvel appel après reset.

Le diff relu ne change que le manifeste de séquence et l'appel situé immédiatement après `resetPassiveInkWater` : ce `syncTelemetry` est retiré, les valeurs `resetHost` sont archivées, puis la garde exige **N===aliveN===snapshot.liveCount===count−32 et acc===0** avant l'activation du robinet. Le snapshot exhaustif demeure obligatoire. Le poll après le véritable pas d'émission et ceux des checkpoints12/24 restent présents. Aucun pas compensatoire, écriture de N/alive/IDs, correction de population, délai ou tolérance n'est ajouté.

Le module historique est conservé dans `browser-proxy-boundaries.mjs.history-1`, SHA `7d095c565dbb998570ac6ea16d6464c86cb33fab887efbc884bd00f51f1d1dbb`, archivage parent `tmp_ebc37b0c`. Le module corrigé et GEL porte le SHA `95c4de60cfd465204a158b61698efb18e6b33bcff4adb5b5d759f99043c0d72d`. Les formules, shaders, oracles et sources produit restent identiques. Cette correction de recette ne qualifie pas le comportement général reset→poll de l'API produit.

## Composition et suite

Les40 mires CPU (`tmp_917f4005`) et la base (`tmp_9f6db158`) conservent leurs inputs historiques ; ce diff limité à l'émission ne justifie pas leur replay ou leur réattribution au nouveau SHA. La base a douze sessions exécutées, six observations admissibles et six poses non admissibles :48 points et371 nœuds comparés, un manque h28 confirmé au point F diagnostique, aucun numérateur A coloré comparé. La campagne frontières complète, le support natif et l'apparence restent non acquis.

Après contrôle logiciel ciblé du nouveau harnais par le parent, la reprise autorisée garde les quatre sessions émission600/12 000×SSFR/hybride, les trois checkpoints fixes, les mêmes admissions et minima. Son rapport devra conserver le rouge initial et distinguer exécution, naissances, fragments utiles et comparaisons des huit coins. Aucun changement de h28, nouvel oracle ou nouvel attendu ne découle de ce contrôle.

Avis documentaire GEL après rédaction ; résultat de la reprise encore attendu.
