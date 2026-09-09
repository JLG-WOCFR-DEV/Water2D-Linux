# C0 — référence locale acceptée, 8 septembre 2026

Base `244a5aa933420d02eefd81c445d649b9439fd1a3`, patch de travail décrit par `manifest.json`. macOS arm64, Chromium 151.0.7922.34 headed, WebGPU Apple / metal-3, production Vite à 1280×720. Cette qualification ne couvre pas d'autres GPU. Les campagnes GPU ont été exécutées en série via Portly.

## Résultats

| Vérification | Résultat | Preuve |
| --- | --- | --- |
| Suite Node 26.5.1 | 637/637, 81 fichiers, concurrence maximale 2 | `tests-bounded.txt` |
| Suite finale Node 22.23.2 | 637/637, 81 fichiers | `tests-node22-final.txt` |
| TypeScript, build et lint | verts, bundle final `main-uv2cF1m9.js` / `main3d-4faBiNzK.js` | manifeste et log Portly `tmp_31030598` |
| Démarrage 2D avant/après | échec device après compilation bloquée → image achevée à 1117,6 ms, 4000 particules | `boot-2d-before.json`, `boot-2d-after.json`, PNG |
| Cycle de vie | 14/14, dont pertes device 2D et 3D suivies d'une vraie recréation | `lifecycle-REPORT.json` |
| Navigation | PBF SSFR/heightfield/hybride + solides SSFR, 16 clics réels réussis | `navigation-fixed-REPORT.json`, PNG |
| Équivalence ombre du bassin 2D | 123 480 segments/configurations GPU, zéro divergence, tangences et ouvertures incluses | `tank-equivalence.json` |
| Équivalence oracle de contact | 10 fixtures, toutes les propriétés et tous les échantillons strictement identiques | `oracle-equivalence.json` |

## Correctifs et portée

- Raycast GLB : calcul scalaire sans allocations par triangle, prédicat et ordre conservés ; test analytique oblique ajouté et passé avant optimisation.
- Rasterisation de contact : rejet par bornes conservatrices. Hashs du masque et du témoin inchangés. L'oracle indépendant conserve son prédicat rayon/triangle et emploie ses propres bornes en double précision.
- Tests : maximum 2 workers, aucune hausse des timeouts, aucune assertion supprimée. Les temps CPU avant/après sont des diagnostics sous charge variable, pas une comparaison de processeurs Node 22/26.
- Shader 2D : un seul site d'appel de l'intersection segment/paroi dans une boucle de 3 ou 4 boîtes, mêmes géométries et prédicats. La réduction autonome a localisé le blocage de compilation backend sur le pipeline de shading ; les autres simplifications d'éclairage sont restées des prototypes et ne sont pas intégrées.
- Renderer 2D : compilation asynchrone réellement attendue, pipeline nommé dans les erreurs.
- Boot : une panne GPU en fonctionnement mène à l'état d'erreur et Réessayer, même en pause ; callbacks périmés ignorés via génération/AbortSignal. Les anciens devices sont détruits.
- Smoke navigation : fixture corrigée pour remplacer le canard d'accueil par les deux objets contrôlés via `removeBody`. L'échec préalable « scène non vide » est conservé ; les assertions de picking n'ont pas changé.

## Reproduction

Tous les jobs passent par Portly. Depuis ce dépôt : `npm test -- --run`, `npm run build`, `npm run lint`. Pour Node 22, préfixer le PATH du job avec `/Users/legoussejerome/.nvm/versions/node/v22.23.2/bin`.

Le preview est un job Portly `npm run preview -- --host 127.0.0.1 --port 5194 --strictPort`. Lifecycle : `node scripts/production-lifecycle-smoke.mjs http://127.0.0.1:5194 <sortie> <chromium>`. Navigation : `node scripts/navigation-smoke.mjs http://127.0.0.1:5194 <chromium> <préfixe-sortie> --production`. Le chemin Chromium exact figure dans les rapports.

Les diagnostics complets et réductions négatives restent dans l'archive locale ignorée `benchmarks/2026-09-08-c0` (21 Mo). Les preuves retenues ici sont suivables dans Git. Le manifeste couvre les sources et le dist de C0 ; un changement ultérieur nécessite une nouvelle référence pour H1.

C0 est clos dans cet environnement. C1–C3 restent nécessaires avant H1 ; ceci n'est pas une autorisation de handoff.
