# RF-30 — instantanés de particules pour le rendu

11 octobre 2026. Six états ont été lus dans les tampons GPU du PBF 3D
historique, encodés en binaire puis rechargés et dessinés par un harnais
WebGPU indépendant. [Exporteur](../../../scripts/rf30-snapshots.mjs),
[codec/loader](../../../src/next/dev/particleSnapshot.ts),
[validation du rendu](../../../scripts/rf30-snapshot-render-smoke.mjs) et
[trois tests de codec](../../../tests/nextParticleSnapshot.test.ts).
Le moteur, ses shaders et le contrat `SimBackend` v1 ne sont pas modifiés.

| Scène | Particules chargées | Pixels dessinés sur 256² |
| --- | ---: | ---: |
| Repos, palier 12 k | 12 000 | 6 660 |
| Versement, palier 12 k | 11 998 | 6 287 |
| Impact d'un corps, palier 12 k | 12 000 | 6 613 |
| Repos, palier 100 k | 100 000 | 23 631 |
| Versement, palier 100 k | 100 000 | 22 218 |
| Jet, palier 100 k | 100 000 | 25 132 |

Le cas « versement 12 k » atteint le plafond de 12 000 avant la lecture de
télémétrie ; celle-ci retire deux particules vivantes. Le fichier contient
les **11 998 particules réellement présentes**, sans remplissage artificiel.
Chaque enregistrement contient position xyz, rayon nominal de dessin et vitesse
xyz en `f32`. L'enveloppe versionnée décrit le nombre, l'espacement,
le temps simulé et les bornes du nuage, y compris les particules émises
au-dessus du bac. Les unités restent celles du moteur historique : aucune
conversion SI n'est présumée. Le rayon 15 est un paramètre SSFR, pas le volume
physique individuel.

[Manifeste local ignoré](../../../output/snapshots/rf30-2026-10-11-r2/manifest.json),
SHA-256 `eaa2b0c0830a18e43dd16ed3d55151c1f27fcbde2217b4871a9eada2c122b837` :
fichiers binaires et leurs SHA-256, graines, pas fixes 1/120 s, paramètres de
scène, état de diagnostic, empreintes du solveur/shader/exporteur/codec, carte
Apple Metal-3, Chrome et absence d'erreurs GPU/page/console/réseau.
[Validation locale corrigée](../../../output/snapshots/rf30-2026-10-11-r2/render-y-up/render-validation.json),
SHA-256 `1dbfa6343f839c329ea97fbc088722872a6c9359fd523613a6b8424fed5e1c63` :
six chargements vérifiés par empreinte, décodage, upload et rendu GPU non vide ;
aperçus PNG du même dossier. Portly `tmp_62a7bcbe` (capture) et
`tmp_11ae130d` (rendu), codes 0. L'inspection visuelle a corrigé un axe Y
inversé après un premier smoke mécanique vert ; ses aperçus initiaux restent
dans le dossier parent. Le premier export incomplet reste local, sans servir
de preuve finale.

Ces images représentent des points, **pas une surface d'eau reconstruite**.
RF-31 doit comparer les champs signés sur ces mêmes états et vérifier volume,
contacts et continuité ; RF-32 et G-RENDER gardent leurs propres preuves.
RF-30 ne mesure ni la performance, ni la reproductibilité du solveur, ni le
débordement. G0 et G-SOLVER demeurent ouverts.

Pour répéter la capture et le rendu dans de nouveaux dossiers après
`portly status`, en réutilisant le serveur Water2D sain sur 4186 :

```sh
portly temp 'node scripts/rf30-snapshots.mjs --base http://127.0.0.1:4186 --output-dir output/snapshots/rf30-next' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
portly temp 'node scripts/rf30-snapshot-render-smoke.mjs --base http://127.0.0.1:4186 --dir output/snapshots/rf30-next --output-dir output/snapshots/rf30-next/render' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```
