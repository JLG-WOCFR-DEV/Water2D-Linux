# R31-b — vérification CPU indépendante

Codex, 1er octobre 2026. Ce document suit les validations du nouveau consommateur expérimental ; il ne remplace pas les preuves R31-a ni une exécution GPU des trajets.

## Premier passage rouge

Job Portly `tmp_e312a664`, code **1** : `npx vitest run tests/opticalWorldTransport.test.ts --maxWorkers=1`. **14/15 cas passent**. Le test d'entrée invalide échoue : `resolveWorldOpticalInterface` accepte une direction nulle et renvoie des valeurs indéfinies au lieu de refuser. L'assertion de refus est conservée pour la correction.

Les attentes numériques sont des oracles analytiques séparés : loi des sinus par `asin`, décalage/longueur d'une lame plane, Fresnel non polarisé exprimé par sommes/différences d'angles, produit des facteurs d'IOR et exponentielle de Beer. Elles ne recopient pas l'expression vectorielle de Snell ni la formule indice/cosinus du helper testé. Elles vérifient les lois locales ; elles ne prouvent pas encore la continuation GPU ni le chemin orchestré.

## Ciblé vert après correction

Job Portly `tmp_4bec0ed7`, code **0** : **21/21 cas passent**. Quinze cas couvrent les lois optiques et les entrées invalides. Six isolent l'orchestration avec un propriétaire de géométrie simulé : distance du rayon, receveur juste après cette borne, refus avant query, copie des paramètres, limite entière des événements et refus de publication après destruction/chevauchement. Le mock n'est pas une preuve d'intersection ou de continuation réelle.

Le passage intermédiaire `tmp_7a3e8075`, code 1, avait 20/21 cas verts ; son unique échec venait du montage du contre-exemple d'arrondi : `10−5e−7` s'arrondit vers le bas en f32, pas vers 10. La fixture utilise maintenant `10−3e−7`, qui s'arrondit effectivement vers 10, avec la même assertion forte `pathLimit` et radiance absente. Aucun seuil numérique ni oracle d'optique n'a été relâché.

La validation finale doit encore distinguer lint/build/suite complète, traces GPU et oracles de chemin, et comparaison native SSFR/hybride. Les seuils numériques du contrat restent inchangés.

## Préparation du harnais

Job `tmp_c6e6bab8`, code **2** : la commande de formatage des nouveaux fichiers trouve une accolade manquante dans `browser-probe.mjs`. Les étapes suivantes de typecheck/lint/tests n'ont **pas été exécutées**. Aucun GPU n'est lancé sur ce harnais rouge. La syntaxe, l'oracle de reprise et la couverture du segment terminal sont corrigés avant la prochaine exécution.

## Checkpoint logiciel global du 2 octobre

Portly `tmp_65256718`, code **0** : `npm run lint && npm run build && npm test -- --maxWorkers=1`. **983 tests dans 137 fichiers passent**, dont 25 cas ciblés du nouveau transport. Les ajouts comprennent le refus d'un opaque au-delà de la borne exacte, la couverture du segment terminal quand f32 arrondit vers le bas, la normalisation des directions et les préconditions de grille CPU/GPU. Ce checkpoint ne contient aucune exécution GPU R31-b ; il permet le commit/push préparatoire demandé avant sa campagne.
