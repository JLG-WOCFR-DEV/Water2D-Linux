# R0b — qualification locale du bundle, 5 septembre 2026

**Résultat : R0b clos sur GTX 1070 / NVIDIA Pascal, Chromium 151.0.7922.173,
pilote 580.178.04.** Build et lint verts ; 539 tests dans 68 fichiers.
Le prochain ticket est R13a dans la [roadmap active](../../docs/archive/ROADMAP-2026-10-03.md).

## Correction et preuve

À 1 280×720, la barre d’outils fixe recouvrait Pause. L’ancien smoke lançait
`element.click()` et passait malgré ce défaut. Le premier essai avec un clic
Playwright réel a échoué : [échec conservé](../grok-r0b-2026-09-05-production-001/navigation-REPORT.json).

Les outils et la lumière appartiennent maintenant à la barre supérieure en
flex ; les panneaux utilisent sa hauteur mesurée existante. Le test utilise
des clics réels pour Pause et pour la sélection. Aucun changement des équations,
des matériaux, des presets ou du défaut de renderer dans ce ticket.

Le runner refuse les états non prêts, sans frame, avec erreur GPU/simulation/
renderer, les coordonnées non finies, les imports de développement et les
ressources non reçues correctement. Six tests couvrent ces faux succès. Chaque
scène possède un contexte navigateur vierge et vérifie le renderer actif.

| Contrôle final | Preuve |
| --- | --- |
| PBF SSFR, heightfield, hybride ; solides SSFR | [Rapport navigation](navigation-REPORT.json) : quatre scènes, aucune erreur |
| Sélection balle, canard, robinet, tête du canard orienté à 45° | 16 clics, valeur de l’inspecteur vérifiée après chaque changement |
| Orbite/nage, 20× F, WASD, recentrage | Pose conservée aux bascules, déplacement effectif |
| Caméra et sélection pendant Pause | Temps physique inchangé, frames caméra encore produites |
| Barre 2D et 3D : 1 280×720, 960×720, 640×360, 360×800 | [Rapport de mise en page](layout-REPORT.json) : huit cas, tous les boutons visibles accessibles ; Pause/reprise cliquées |
| Source, assets et fichiers effectivement servis | [Manifeste SHA-256](manifest.json), ressources de chaque scène comparées au contenu de `dist/` |
| Contrôles logiciels | [Tests](tests.log), [lint](lint.log), [build](build.log) |

Les captures de sélection ont été inspectées pour les quatre scènes, ainsi que
les vues étroites 3D 360×800 et 2D 640×360. Le canard de la fixture finale est
placé sous le rebord pour que son corps et sa tête soient visibles. Son état
après quelques frames, sa pose et les coordonnées de clic sont archivés dans
le rapport ; ce protocole teste le picking, pas une trajectoire déterministe.

Le run provisoire 002 avait encore une fixture partiellement occultée et
appelait « flex-ssfr » une route sans renderer explicite, donc hybride par
défaut. **Seul ce dossier 003 est la preuve finale** : SSFR est explicitement
demandé pour les solides et comparé au contrôle du moteur actif.

## Reproduire depuis la racine du dépôt

```sh
npm test
npm run lint
npm run build
npm run preview -- --host 127.0.0.1 --port 4200 --strictPort
```

Puis, dans un autre terminal, séquentiellement :

```sh
npm run bench:production-smoke -- http://127.0.0.1:4200 /usr/bin/chromium /tmp/water-r0b/navigation
node benchmarks/grok-r0b-2026-09-05-production-003/check-layout.mjs http://127.0.0.1:4200
```

Le second script réécrit ses captures et son rapport dans ce dossier.
Le navigateur est visible avec WebGPU matériel, sans `?force` ni mode CPU.
Le picking utilise 4 000 particules, preset moyen, vue extérieure, 1 280×720,
DPR 1. Les objets sont créés via le handle diagnostic existant ; les clics
passent par le canvas et l’inspecteur publics, sans import `/src` ni appel
direct de la fonction de picking.

## Limites et reprise

Cette preuve ne qualifie pas l’occlusion du picking, la qualité eau/contact,
la flottabilité, les performances, les autres GPU ou le stress long. Le smoke
2D complémentaire vérifie la barre et Pause ; les échecs d’assets, la readiness
2D approfondie, le second démarrage et les transitions restent dans R13a.
Les FPS visibles pendant les captures ne constituent pas un benchmark.

État : HEAD `f576c0f` et workspace non commité, incluant les assets/modules
préexistants non suivis. Le manifeste identifie les fichiers ; aucun commit
ou déploiement effectué. Modèle recommandé pour ce ticket : Terra/medium.
Exécution dans la session courante, sans sous-agent ; modèle effectif et coût
par ticket non instrumentés, aucune économie chiffrée revendiquée.
