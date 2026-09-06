# Robinet ARC — asset WebGPU

Modèle original créé pour Water2D dans Blender 5.2, puis export allégé via le
MCP officiel de Blender Lab. Source modifiable :
`artifacts/robinet/robinet_chrome.blend`.

- `robinet_chrome.glb` : 449 228 octets, 18 654 triangles, 16 pièces, 6 matériaux.
- Décimation de 0,28 sur les pièces denses ; grille fine interne omise à cette échelle.
- GLB 2, coordonnées en mètres, Y vertical, matériaux PBR opaques sans textures.
- Aucun téléchargement externe et aucune dépendance JavaScript runtime ajoutée.

`src/glbMesh.ts` lit les attributs, indices et transformations des nœuds, puis
construit une hiérarchie de volumes englobants. `src/tapAsset3d.ts` partage le
maillage entre le picking CPU et les rayons GPU des rendus SSFR, hybride et
heightfield. Le mode billboards conserve sa fonction de visualisation des particules.

`tapPlacement3d.ts` pose le pied sur la margelle +Z et oriente le bec vers
l'intérieur. `Sim3D.holeCenter3()` et `emitCenter3()` suivent cette fixation :
le robinet coulisse sur X, sans profondeur libre ni flottement au-dessus du bac. Un clic
dans l'espace vide du bec ne sélectionne pas le robinet. Le modèle reste
visible lorsque le débit est fermé. Les détails du robinet sont visuels ;
ils n'ajoutent pas de collisions de plomberie au solveur.

Validation : `npx vitest run tests/glbMesh.test.ts` ;
`node scripts/tap-asset-smoke.mjs http://127.0.0.1:4196 benchmarks/tap-asset-final`.
