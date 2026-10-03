# G1 — majorant d’incertitude et rapports immuables

3 octobre 2026. Revue Astra des fichiers et rapports sauvegardés, sans runtime. Les preuves et avis antérieurs restent gelés.

## Attribution des résultats

Les fixtures produit non instrumentées `tmp_6143b74f` terminent code 0 : 29 cas synthétiques, 232 bruts, 182 métadonnées, deux programmes WGSL, zéro erreur GPU/page, sources et inputs inchangés. Le rapport immuable porte le runTag `2026-10-03T11-53-38-837Z-9f5dfdf0-9970-4b5e-9815-ab517bd86661` et sélectionne `software-result-1791028383505.json`. Cette acquisition reste attribuée au shader source `58e523a4422676399e20a2e8693e3299f1074bab9ce1ee6b60b3e07a9374fc5f`. Elle ne qualifie ni le nominal complet ni une version ultérieure du shader.

Le nominal `tmp_d330878f` reste rouge, runTag `2026-10-03T11-54-10-551Z-3d503d4a-787e-4fdc-a0d5-05fd67e8fcdc`. Le rapport conserve zéro erreur GPU/page et les empreintes inchangées. Dans `g1-ssfr-600-r32-clear-nominal-comparison-before-assert.json`, le build est conforme ; l’unique écart du comparateur est `boundary uncertainty reported`, query 8. Ses endpoints sont exactement [0,0] et [1,1], le majorant cumulé publié vaut 0, et la longueur publiée [97,20291900634766 ; 97,20323944091797] englobe la référence. Les autres contrôles de cette comparaison ne signalent aucun écart. Les sorties partielles précédentes ne ferment pas la recette nominale.

Il s’agit d’un désaccord de convention de majoration : zéro borne bien la somme mathématique des deux largeurs exactement nulles, mais le comparateur gelé effectue deux arrondis outward f64 `up`, produisant une borne strictement positive. Ce rouge n’établit pas un déplacement géométrique ou une longueur sous-estimée. L’oracle et ses assertions restent conservés.

## Correctif produit

Le diff entre l’archive `software-2026-10-03T11-52-24-778Z/src-inkGeometryWgsl3d.ts.source` et la nouvelle source est limité à une ligne : la borne supérieure du cumul d’incertitude est désormais passée à `igUp` avant publication dans le curseur. SHA nouveau : `5bc692c5a713349db21480255c98950813f6fc31dfa60a8530c229f7d02c93cd`.

Le helper existant applique son élargissement outward : une borne normale positive gagne huit ULP ; zéro ou une valeur subnormale est majoré par `IG_MIN_NORMAL`, 1,1754943508222875e−38. Ce plancher normal existe déjà dans l’arithmétique du module et évite une majoration positive perdue par FTZ. Les accumulations suivantes repartent de la borne ainsi élargie. Le chemin vide, qui ne publie aucune composante, conserve son cumul nul.

Aucun endpoint, rôle, composante, longueur, critère d’ordre, seuil de racine, budget, allocation ou formule physique n’est changé. Cet élargissement porte exclusivement sur le majorant rapporté ; il ne sert pas à fusionner les gaps ni à accepter un intervalle auparavant refusé. L’oracle indépendant demeure au SHA `29d67061c892d8299165f58b1e8e9bf02ce054ebe32eab04ed837f5c099d8d37`.

## Sélection des preuves de la nouvelle version

Les deux deltas parent ont été relus aux SHA suivants :

| Fichier | SHA-256 |
|---|---|
| `gpu.mjs` | `9b7d2149c7a5e35f3d774ed0b978cfdd31da8dccd956adac36771ce27166c012` |
| `consolidate.mjs` | `f387f787f96da10f771f9a0f1dfc6e714a54063c24cc92cf766c6b8a59979a9d` |

Chaque tentative GPU inscrit et imprime `immutableReport`, écrit son rapport daté en `wx`, puis conserve le premier alias vert sur `EEXIST`. La consolidation accepte un basename distinct et strictement borné pour chaque scope fixtures/nominal/growth. Elle vérifie le scope, le succès, le même rapport logiciel sélectionné et les empreintes complètes sources/inputs. Les trois rapports choisis sont eux-mêmes enregistrés avec taille et SHA parmi les artefacts contrôlés. L’ancien vert fixtures ne peut donc pas être réattribué silencieusement au nouveau shader ; un mélange de versions est refusé.

**Avis statique favorable à la validation logicielle, puis à la régression des 29 fixtures de la nouvelle version avant la reprise du nominal.** Les résultats antérieurs restent historiques ; aucune réussite n’est encore attribuée au correctif. Les 40 mires CPU acquises ne sont réutilisables qu’avec leurs gardes d’identité existantes. Aucun replay R30/N1 ou autre lot acquis n’est requis par cet avis.

Document **GEL** sur ces trois SHA. G global, visibilité, bulk/HF, composition complète, optique, image, panache et performance restent ouverts. Aucun ancien document, oracle, harnais ou fichier produit n’a été modifié par le reviewer.
