# Assets Water2D

- `robinet/robinet_chrome.glb` : robinet chrome Blender, orienté vers l'intérieur et posé sur la margelle +Z. Le curseur X et le glisser le déplacent le long de cette paroi ; la profondeur libre est masquée en 3D.
- `bassin/bassin_frame.glb` : margelle céramique arrondie, joints silicone et cadre aluminium. La géométrie suit les dimensions du bassin ; les parois en verre restent rendues par les shaders optiques.
- `canard/canard_vinyle.glb` : canard Blender, corps fusionné, ailes, bec en deux parties, sourire, narines et yeux laqués. Le maillage visible, les reflets, la réfraction et la sélection partagent la même géométrie. Le proxy physique existant est conservé.

- `floating-bodies/beach-ball.glb` et `floating-bodies/surfboard.glb` contiennent leurs textures de couleur. Les deux modèles sont générés par `artifacts/scene-assets/create_floaters.py`.

Les GLB sont regroupés dans deux buffers GPU via des BVH indépendants. Aucun moteur 3D ni paquet runtime supplémentaire. Sources éditables : `artifacts/robinet/robinet_chrome.blend` et `artifacts/scene-assets/bassin_canard.blend`.

## Textures PBR

| Usage | Source | Licence |
| --- | --- | --- |
| Fond céramique blanc | [ambientCG Tiles 036](https://ambientcg.com/view?id=Tiles036) | [CC0](https://docs.ambientcg.com/license/) |
| Sol extérieur terrazzo | [Poly Haven Terrazzo Tiles](https://polyhaven.com/a/terrazzo_tiles) | [CC0](https://polyhaven.com/license) |
| Alternative conservée, non chargée | [Poly Haven Marble Tiles](https://polyhaven.com/a/marble_tiles) | CC0 |

Les cartes 1K sont servies localement, sans requête vers ces fournisseurs pendant l'exécution. Chaque dossier contient `SOURCE.json` avec provenance, URL de téléchargement et empreinte SHA-256. La couleur est décodée de sRGB vers linéaire ; la rugosité et les normales restent des données linéaires. Les mipmaps sont calculés en linéaire et les normales sont renormalisées. AO/rugosité sont regroupées dans les canaux alpha pour réduire les textures GPU. Le déplacement géométrique n'est pas utilisé.

SSFR et hybride affichent les deux sols. Heightfield utilise le même fond PBR et le terrazzo dans la transmission du studio par les parois. Les billboards restent une vue diagnostique des particules.

## Package de production

`src/sceneAssets.json` fixe les onze fichiers nécessaires, leurs tailles,
SHA-256 et licences. `npm run build` vérifie ces empreintes et distribue
uniquement cette liste, `assets/manifest.json`, `ASSET-NOTICES.md` et la licence
MIT du projet. Les sources `.blend` et l’alternative `marble_tiles` restent
locales. Après une modification volontaire d’un asset, revalider sa géométrie
et sa provenance, puis actualiser sa taille et son SHA-256 dans le catalogue.

Le navigateur vérifie aussi les octets reçus avant décodage. Un échec identifie
l’asset et propose **Réessayer**. Changer de mode annule le chargement et libère
le device abandonné ; seules les données CPU entièrement chargées sont mises
en cache. L’état GPU devient prêt après la première soumission terminée.

Commandes sur le bundle (GPU matériel, Chromium visible) :

```sh
npm run build
npm run preview -- --host 127.0.0.1 --port 4200 --strictPort
# Dans un autre terminal, séquentiellement :
npm run bench:production-smoke -- http://127.0.0.1:4200 /usr/bin/chromium /tmp/water-production/navigation
npm run bench:production-lifecycle -- http://127.0.0.1:4200 /tmp/water-production/lifecycle
```

Le second parcours couvre 2D/3D/solides, les transitions de renderer, HTTP 404,
fichier corrompu, annulation pendant init, retry et second démarrage. Voir les
[preuves R13a](../../benchmarks/grok-r13a-2026-09-05/README.md).

## Reproduction et validation

Avec Blender ouvert et le MCP officiel actif sur `127.0.0.1:9876` :

```sh
~/.local/share/blender-mcp-official/venv/bin/python scripts/blender-mcp-exec.py artifacts/scene-assets/create_assets.py
```

Le script crée une scène dédiée et restaure la scène active de l'utilisateur. Il exporte uniquement la nouvelle scène et conserve les fichiers source séparément.

```sh
npm run build
npx vitest run tests/sceneAssets3d.test.ts tests/glbMesh.test.ts tests/bodySdf.test.ts tests/duckProxy3d.test.ts tests/tileTex.test.ts tests/fluidRenderer3d.test.ts tests/wgslAudit.test.ts tests/wgsl3dSplit.test.ts tests/envUniform3d.test.ts tests/render3d.test.ts tests/waterMedium3d.test.ts tests/wgsl.test.ts
node scripts/scene-assets-smoke.mjs http://127.0.0.1:4196 benchmarks/scene-assets
node scripts/tap-asset-smoke.mjs http://127.0.0.1:4196 benchmarks/scene-assets-interactions
```

Les scripts navigateur nécessitent un serveur Vite de développement et un GPU WebGPU matériel. Ils produisent des captures et un rapport JSON ; ils ne forcent pas un adaptateur logiciel.
