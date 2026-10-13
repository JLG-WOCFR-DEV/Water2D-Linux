# RF-23/RF-31 — bilan matériel sur une grille bornée (12 octobre 2026)

## Question et prototype

Le champ extérieur RF-31 accumule `V₀J` avec un noyau cubique radial, normalisé par son intégrale **continue**. Peut-on en déduire un bilan discret dans le bac, hors du bac et hors du monde pour préparer l'occupation RF-23 et une surface partageant cet état ? Le module CPU `src/next/mpm/materialVolumeGrid3d.ts` dépose les mêmes particules sur une grille finie (≤64³ cellules, ≤256 particules, ≤4 millions de paires). Il conserve une version brute échantillonnée de la formule GPU et une seconde version renormalisée par particule sur le réseau complet, y compris les points hors monde. `V₀J`, masse, volume de cellule, fractions de bac et dépassement de capacité restent distincts ; aucun volume n'est écrêté.

## Résultat reproductible

- À `h=r=0,1 m`, une particule entièrement dans le monde porte `0,008 m³` et `8 kg`. Le dépôt conservatif retrouve ces totaux au centre d'une cellule comme à son sommet. L'échantillonnage brut du noyau GPU donne respectivement `315/(64π)≈1,56668` et `315/(512π)≈0,195835` fois `V₀J` : utiliser directement son intégrale comme volume discret serait faux à cette résolution. Il s'agit d'une référence CPU f64 de la formule du shader, **pas d'une lecture GPU**.
- Un centre traversant le rebord de `y=1,5 m` répartit continûment les `0,008 m³` ; à hauteur égale au rebord, `0,004 m³` sont dans le bac et `0,004 m³` au-dessus. Tests distincts pour sol, côté, bord du monde, masse et sur-remplissage des voxels.
- La revue Astra a trouvé quatre défauts de la première version : assimilation du dépôt renormalisé au champ GPU, coordonnées absolues non résolubles, dérivés non finis et volume sous-débordé alors que la masse était déposée. Le prototype refuse ces états, expose les deux champs, vérifie les fractions et le bilan, et ne stocke plus les millions d'échantillons intermédiaires.
- La relecture statique finale n'a relevé aucun blocage connu dans cette version ; elle ne vaut ni essai GPU ni qualification physique.

## Validation

Sept tests ciblés couvrent phases du noyau, masse/volume, rebord, sol, côtés, sortie du monde, voxels sur-remplis, coordonnées et valeurs sous-résolues, ainsi que le budget de quatre millions de paires : `tmp_a4cd9208`, code 0 (Vitest, typecheck, lint). L0 `tmp_4673a9cd`, code 0 : 1 842 tests/246 fichiers, lint, typage, build, paramètres exacts, 2 806 liens contrôlés sans nouvelle rupture, `git diff --check` et roadmap de 120 lignes. Aucune campagne GPU n'a été lancée pour ce prototype CPU.

## Limites et suite

Le fractionnement du bac suppose le dépôt uniformément réparti dans chaque voxel ; le noyau traverse une paroi et la catégorie « hors bac » n'atteste donc pas d'une fuite physique. Le masque retourné signale seulement le **support du noyau**, pas l'occupation liquide ni le masque de pression. Le dépôt conserve `ΣV₀J` tel qu'il est fourni ; il ne corrige ni la dérive de `J`, ni le désaccord d'amplitude avec le shader, ni la dynamique des particules. Prochaines preuves : dépôt de volume compatible avec le champ GPU, occupation eau/air advectée, frontière et réactions sur la même topologie, surface/pression partagées, bilan multipas et comparaison Metal. RF-23, RF-31, G-SOLVER et G0 restent ouverts.

**Suite du même jour :** la [normalisation discrète Metal](rf31-discrete-volume-gpu-2026-10-12.md) a corrigé le désaccord d'amplitude du champ GPU candidat sur cinq cas ; les limites de paroi, occupation et surface ci-dessus restent ouvertes.
