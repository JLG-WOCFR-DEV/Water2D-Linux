# RF-23/31 — champ volumique du candidat MPM dans la même soumission

12 octobre 2026. Le [champ GPU borné](../../../src/next/mpm/exteriorVolumeField3d.ts)
lit directement le buffer candidat du [pas MPM extérieur](../../../src/next/mpm/exteriorPublication3d.ts).
La passe de champ et la copie de sa texture `r32float` sont encodées après le
pas physique et avant son ticket, dans **le même encodeur WebGPU**. La
référence par particule est le volume courant `V₀×J` présent dans les 36
f32 du solveur. Le noyau radial `(1−r²/h²)³` est normalisé par son intégrale
3D `64πh³/315` ; son intégrale continue vaut donc la somme des volumes
courants avant troncature. La texture porte une densité volumique sans
dimension, pas une distance signée ni une surface déjà choisie.

Le prototype admet au plus 256 particules, des dimensions de 2 à 64 par
axe, quatre millions de couples voxel–particule, un budget logique déclaré
et les limites du device avant allocation. Il copie la grille admise avant
la compilation asynchrone. [Deux tests](../../../tests/nextExteriorVolumeField3d.test.ts)
vérifient l'intégrale du noyau et les refus de taille, budget et valeurs f32
non représentables ; prévol `tmp_31152637`, code 0.

Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) échantillonne
`64³` voxels de `0,035 m` avec un support de `0,12 m` après le trajet
bac → rebord → plateau. Après la fence, il compare le champ au candidat
publié et à l'ancien buffer, puis intègre la texture. Les deux essais
finaux sont verts, sans erreur GPU/page ; en retirant seulement la nouvelle
clé `sharedVolume`, leurs résultats physiques complets restent identiques
aux témoins précédents.

| Metal Apple M4 | Huit particules | Une particule |
| --- | ---: | ---: |
| Job Portly | `tmp_659986f6` | `tmp_f4150d85` |
| Somme `V₀J` (m³) | 0,000495687411 | 0,000166751202 |
| Intégrale de la texture (m³) | 0,000495684607 | 0,000166745459 |
| Erreur relative d'intégration | 0,000566 % | 0,003444 % |
| Erreur max aux échantillons CPU | 7,17×10⁻⁸ | 6,94×10⁻⁸ |
| Écart max avec l'ancienne source | 0,008248 | 0,009089 |

Les bruts ignorés sont `output/rf23-rf31-shared-volume-final-{8,1}.json`.
Cette intégrale qualifie le **champ de densité** dans un volume qui contient
le support des particules testées ; elle ne prouve pas que l'isosurface
reconstruite conserve ce volume. La méthode reste `O(voxels×particules)` et
sans mesure de coût GPU exclusif, continuité temporelle, interface de
contact, gouttes, maillage, domaine dynamique ou lease de texture. Le champ
est encore un prototype RF-31, pas `SurfaceField` ni G-RENDER ; RF-23/31,
G-SOLVER et G0 restent ouverts.
L0 `tmp_07940962`, code 0 : lint/typage/build, 1 735 tests/228 fichiers,
paramètres exacts, 2 665 liens sans nouveau cassé, diff propre et roadmap
à 120 lignes.

**Suite du 12 octobre :** le [champ à normalisation discrète](rf31-discrete-volume-gpu-2026-10-12.md) remplace la formule de ce premier prototype ; ses mesures et bornes sont les références actuelles pour le volume déposé.
