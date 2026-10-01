# RG26-1a — Contrat de reconstruction indépendant

26 septembre 2026. Implémenté dans cette passe ; voir les [preuves et limites](../reviews/2026-09-26-rg26-1/README.md). Sous-lot de RG26-1, pas clôture de la parité Simone ni de B25-2/B25-3.

| Propriété du renderer | Contrôle | Domaine / défaut | Effet |
| --- | --- | --- | --- |
| `depthRadiusScale` | `o_depthRadiusScale` | 0,5–1, pas UI 0,05 ; défaut 1 | Multiplie le rayon projeté du filtre narrow-range avant ses bornes |
| `depthMaxRadiusPx` | `o_depthMaxRadiusPx` | 2–16 pixels du champ interne, pas UI 1 ; défaut 16 | Plafond du support spatial de profondeur ; pas un seuil de profondeur monde |
| `thicknessBlurIterations` | `o_thicknessBlur` | entier 0–3 ; défaut 1 | Nombre de paires H/V du filtre d’épaisseur additive ; 0 supprime ces passes |

Les valeurs absentes ou non finies reprennent les défauts ; les valeurs finies sont bornées, le nombre de paires tronqué. Contrat partagé dans `src/reconstruction3d.ts`. Les réglages ne changent ni le solveur, ni la population, ni les collisions, ni le temps simulé.

Le filtre profondeur utilise `clamp(focal * max(ptR, 1) / max(depth, 1) * scale, 2, maxRadius)`. Les mots 6 et 7 de l’uniforme `Dir` de 32 octets, auparavant padding, portent échelle et plafond. Les mots 0–5, les directions, le seuil narrow-range et le pas gaussien historique restent identiques. Le curvature flow ne lit pas ces nouveaux mots. Les valeurs par défaut reproduisent la formule précédente.

Chaque paire d’épaisseur fait `fieldThick → B → fieldThick`. Le filtre profondeur réutilise ensuite B en écrivant son résultat final dans A. Aucun nouveau buffer/texture, aucune paire qui finirait dans B au rendu final normal. Le compteur diagnostic `maxPass` suit le nombre de passes effectivement demandé ; sa valeur absolue n’est pas un identifiant stable entre réglages différents. L’épaisseur avant/arrière continue de dominer les volumes continus : l’effet du filtre additif peut y être discret.

Le snapshot du renderer normalise et transfère ces trois propriétés, y compris au travers d’un backend qui ne les applique pas (billboards/heightfield), puis à son retour. UI uniquement en SSFR/hybride, dans Laboratoire. Réinitialisation du groupe Rendu 3D et réinitialisation graphique globale incluent les nouveaux IDs.

La persistance locale existante conserve les champs par mode avec son délai de 250 ms ; aucune modification du schéma de scène. Recharger immédiatement avant l’écriture peut conserver la valeur précédemment enregistrée : ce comportement existant n’est pas traité ici. Les scènes exportées ne contiennent pas ces paramètres. L’aide l’annonce ; ne pas promettre une bibliothèque de presets de rendu avant RG26-8.

## Suite réservée et délégation

Grok peut modifier les libellés, aides et présentation sur cette API, sans modifier bornes, défauts, packing, nombre de passes ou stockage. Sol/Codex garde les noyaux GPU et les campagnes. Le rayon est volontairement limité à la plage historique maximale ; étendre le support, l’étirement selon vitesse ou les filtres d’épaisseur exige un nouveau contrat et une comparaison visuelle à état égal.

RG26-0 (dictionnaire complet), RG26-2 (matériau), RG26-3 (écume/bulles) et RG26-4 (buse) restent les missions UI suivantes ; leur préparation a été répartie dans le livrable Grok, leur implémentation dépend des API correspondantes. Aucune file d’exécution autonome de ces lots n’est active.
