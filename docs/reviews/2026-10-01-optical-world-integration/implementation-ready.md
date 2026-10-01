# R31-b — état prêt à première campagne GPU

Implémentation isolée et harnais préparés. **Aucune campagne GPU R31-b exécutée à cet état**, aucune image native ou preuve matérielle R31-b produite. L'autorisation de coordination GPU reste au root. Aucun renderer produit importé/modifié, aucune page utilisateur rechargée.

- `src/opticalWorldTransport.ts` : owner privé immuable via factories snapshot/field, Snell + Schlick/renforcement critique compatibles avec helpers produits, référence Fresnel exacte, composant transmis radiance η², TIR suivie, Beer par segment réellement parcouru, opaque au premier événement/départ solide. Bornes 8 événements, 32 queries, 4 essais. Reprise bilatérale unique avec caps strictes et certificat tube nodal multi-affine ; refus explicites, aucune epsilon globale.
- `browser-probe.mjs` : vrais Render3D SSFR/hybride, dix poses ×192² par chemin, HF reset API/estimateWaterLevel3 sans fit. Snapshot PBF343/cavité316/deux amas54 directement issus du JSON R31-a avec hash source validé avant allocation ; translation synthétique [0,128,0] commune. Packet render.w clamped selon vrai kRenderPack, alive compactés, ptR15 et wallAdhesion diagnostic0 consignés.
- `oracle.mjs` : lame plane analytique et TIR, transport CPU indépendant via traceCpu/Cardano R31-a et Snell loi des angles sur une copie des vrais nœuds GPU. Source unique isolée avec vraie dérivée scalaire et budget f64 ; oracle limité aux dix rayons bien séparés, pas solveur universel.
- Parité GPU extraite du vrai shade3Program pour IOR1.33/1.333/4/3 ; aucun changement des constantes produits. IOR4/3 et sigma WATER_ABSORPTION dans le harnais. Conversion Beer native .18 et modèle additif déclarés distincts du trajet monde.
- Garde avant allocation à64Mio de bytes GPU demandés simultanés, textures/mips/layers et readbacks inclus ; dispositifs natifs/monde/transport strictement séquentiels et détruits. Cap R31-a16/32Mio conservé. Pipelines/swapchain/overhead non quantifiés ; aucune borne mémoire globale matérielle revendiquée.

CPU sous Portly : `tmp_c6e6bab8` code2 (prettier : accolade manquante mjs, réparée ; aucun typecheck/lint/test exécuté). `tmp_9be8a438`, `tmp_186e8186`, `tmp_ffd28565` code0 : typecheck, lint et25tests ciblés root. Dernier job correspond au transport final et aux mires critique/opaque ; le device mjs utilise ensuite gpuDeviceDescriptor(adapter) existant au lieu du device défaut8, descriptor enregistré. Aucune constante globale modifiée. Tous jobs terminés.

Revue Astra pré-GPU favorable dans `astra-review.md`. R31-a TS/WGSL/sonde/oracle hashes intégralement préservés. Sources candidates :

| Source | SHA256 |
|---|---|
| Transport TS | `73ce5bb09b4de8c7627740f92c2ef7df07f8a5fca1f29417caa10ea4fc6b8d3f` |
| Harnais navigateur | `1b83a8b808ca0336b3c00c061e5b261c28394007f14de497703b63d42719e9f9` |
| Oracle B2 | `b91a5b6a9a99ba9f133e22c358c658847deabe2e6f3a96673ae4ce6517405a7b` |
| Lanceur | `e2f9315cca8e046e2810f33e673379979785e89035d9050e730d0b3e9d4c3803` |

Prochain travail après feu vert root : Portly temp `node docs/reviews/2026-10-01-optical-world-integration/probe.mjs`, puis wait réel. Figer toutes sources src + harnais/oracle/contrats durant le job ; avant/après hashes rejettent une mutation. Le lanceur conserve les rapports rouges/verts précédents et leurs images avant chaque nouvelle sortie. Examiner résultats et images, corriger les défauts sans relâcher oracles, puis revue Astra/root et CPU final global. Pas de p95, population complète, intégration live/default, binnings, commit/push/deploy.
