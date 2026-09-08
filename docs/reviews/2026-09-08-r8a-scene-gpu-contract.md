# R8a — contrat v1, atlas GPU de scène partagé

Critères écrits avant modification, 8 septembre 2026.

Un seul trajet : **les buffers GPU du robinet, du cadre et des PBR**.
Les ambiances, le son, le défaut visuel des dalles, le canard au
démarrage et R7b restent hors contrat.

## Défaut

`TapAsset3D.create` alloue BVH et textures PBR pour **chaque** renderer.
Un switch SSFR → heightfield recharge les mêmes neuf assets GPU. Les
caches CPU existent déjà ; le GPU est recopié. C6 après R13a.

## Ressource

Une `SceneAsset3D` par `GPUDevice`. `acquire` incrémente ; `release`
détruit seulement à zéro. Le renderer sortant ne libère pas l’atlas tant
que le candidat du même device le tient. Billboard n’acquiert pas :
quitter vers billboard peut tout libérer.

| Cas | `create` GPU |
| --- | ---: |
| Premier renderer SSFR/hybride/heightfield | 1 |
| Switch SSFR → heightfield (même device) | 0 de plus |
| Dernier release | buffers détruits |
| Device distinct | atlas distinct |

Le nom `TapAsset3D` disparaît : c’est une ressource de scène, pas du
seul robinet.

## Preuve

Oracle CPU du compteur `create` / refs. Switch GPU = diagnostic, pas
une campagne R7b.
