# R13a — package et cycle de vie, 5 septembre 2026

**M0 qualifié localement : neuf assets distribués, erreurs réessayables,
annulation et redémarrage vérifiés sur GTX 1070 / NVIDIA Pascal,
Chromium 151.0.7922.173, pilote 580.178.04.**

Le [package statique](water2d-dist.tar.gz) contient le même build que celui
testé, les assets, leur manifeste et les notices. Il peut être extrait puis
servi par HTTP, sans `node_modules`, serveur Vite de développement ou fichiers
Blender. Ses empreintes et le statut Git de chaque source figurent dans le
[manifeste de qualification](manifest.json).

## Changements

- `src/sceneAssets.json` fixe les chemins, tailles, SHA-256 et provenance de
  neuf fichiers. Le build refuse un fichier absent ou modifié et exclut les
  textures Marble Tiles inutilisées. Le navigateur vérifie les octets reçus
  avant décodage. Aucun nouvel asset ni changement des matériaux dans ce lot.
- Un asset manquant ou illisible est identifié dans l’interface, avec
  **Réessayer**. Le changement de mode annule le chargement. Un cache ne garde
  que les résultats CPU terminés ; une ancienne requête annulée ne peut pas
  écraser le résultat d’une nouvelle tentative.
- Les ressources arrivant après annulation sont détruites. Les échecs de
  création libèrent aussi les buffers/textures déjà alloués. Un candidat de
  renderer défaillant restaure le canvas et conserve le renderer actif.
- La readiness 2D/3D requiert une soumission GPU terminée et aucun défaut connu.
  Chaque renderer doit avoir produit sa propre image. Les diagnostics sont
  comptés, tandis qu’un calcul du solveur sans rendu ne compte pas comme image.

Les textures Tiles036 sont sous [CC0 selon ambientCG](https://docs.ambientcg.com/license/),
et Terrazzo Tiles sous [CC0 selon Poly Haven](https://polyhaven.com/license).
Les notices du package identifient ces sources et la licence MIT du projet
pour ses modèles originaux. Les métadonnées détaillées de téléchargement
restent dans `public/assets/pbr/*/SOURCE.json`.

## Validation

| Contrôle | Preuve |
| --- | --- |
| Suite complète : 553 tests dans 72 fichiers | [Tests finaux](tests-final.log), deux workers, seuils inchangés |
| TypeScript + build, lint | [Build](build.log), [lint](lint.log) |
| Douze scénarios de démarrage et de récupération | [Rapport final lifecycle](final/REPORT.json) |
| Quatre scènes et 16 sélections R0b sur ce build | [Rapport navigation](final/navigation-REPORT.json) |
| Archive, sources suivies/non suivies et fichiers servis | [Manifeste SHA-256](manifest.json) |

Les douze scénarios couvrent : démarrage 2D ; démarrage SSFR, transitions
heightfield/hybride/SSFR et modes solides/2D/3D ; modèle et texture absents ;
modèle et texture corrompus sous HTTP 200 ; annulation pendant GLB et PBR ;
échec de renderer suivi d’un retry ; annulation pendant retour du device,
compilation du solveur et changement de renderer. Les devices abandonnés
sont instrumentés dans le test et leur destruction est vérifiée. Les
transitions conservent le solveur, le buffer de particules et leur compte ;
la physique n’avance pas lors des transitions en pause.

Les captures du message d’erreur, du retry de renderer et du retour en 2D
après annulation ont été inspectées. Les HTTP 404 et annulations injectés sont
archivés comme événements attendus ; aucune erreur GPU ou page inattendue
n’est acceptée. Le réseau du parcours normal est comparé au contenu exact du
build ; aucun import `/src`, `/@vite` ou `/@id` n’est autorisé.

Un premier passage complet des tests a dépassé les 5 s du test de conservation
de masse pendant une exécution concurrente du build. La suite a été relancée
avec deux workers, sans toucher au test ni à son délai. Le premier runner
lifecycle attendait une queue GPU vide entre deux frames continues : le
nouveau renderer avait bien démarré, mais l’attente pouvait le manquer. Le
critère final attend une image terminée du renderer demandé. Ces essais sont
conservés dans `tests-first-attempt.log` et `attempt-001/` ; `final/` est la
preuve du dernier build.

## Reproduire

Depuis le workspace complet :

```sh
npm test -- --maxWorkers=2
npm run lint
npm run build
npm run preview -- --host 127.0.0.1 --port 4200 --strictPort
```

Dans un autre terminal, séquentiellement, avec un GPU WebGPU matériel :

```sh
npm run bench:production-lifecycle -- http://127.0.0.1:4200 /tmp/water-r13a/lifecycle
npm run bench:production-smoke -- http://127.0.0.1:4200 /usr/bin/chromium /tmp/water-r13a/navigation
```

Le protocole utilise 4 000 particules, preset moyen, 1 280×720 et DPR 1.
Un contexte navigateur neuf isole chaque scénario. Les captures et mesures
de chargement ne constituent pas un benchmark de FPS. Les caches CPU sont
réutilisés lors des transitions d’une page ; les caches du pilote ne sont
pas purgés entre scénarios.

## Mesures locales du dernier passage

`dist/` : **7,717,508 → 5,252,669 octets**, soit 2.46 Mo retirés.
Les neuf assets représentent 4 531 713 octets. Cette réduction de package ne
mesure pas un gain de FPS ni de téléchargement initial : les textures Marble
exclues n’étaient déjà pas demandées à l’exécution.

| Intervalle observé une fois | Durée |
| --- | ---: |
| Entrée du module 2D → première soumission GPU terminée | 0.77 s |
| Entrée du module 3D SSFR → première soumission GPU terminée | 1.95 s |
| Transition vers heightfield → image terminée | 0.66 s |
| Transition vers hybrid → image terminée | 0.53 s |
| Transition vers ssfr → image terminée | 0.51 s |
| Changement vers flex → trois images terminées | 0.92 s |
| Changement vers 2d → trois images terminées | 0.67 s |
| Changement vers 3d → trois images terminées | 0.85 s |

Les premières mesures commencent après l’import JavaScript du module ; elles
ne sont pas un temps complet depuis la navigation. Les transitions incluent
les échanges Playwright et les attentes de validation. Ces observations
servent de repère de chargement ; elles ne sont ni un A/B ni une garantie de
latence sur réseau réel. Aucun changement de cache GPU/BVH n’est qualifié
comme optimisation de performance ici.

## Limites et reprise

Le package local est autonome ; le workspace reste non commité, avec plusieurs
sources et assets non suivis préexistants. Aucun commit ou déploiement n’a été
effectué. Installation depuis un clone vierge, récupération après perte du
device, stress long et autres familles GPU restent en R13b. Les textures,
la surface, le contact et les performances restent à qualifier en R4–R8.

Prochain ticket : **R4a, contrat de contact et témoins adversariaux**.
Modèle recommandé : Sol/high pour le contrat, Terra/medium pour le runner.
R13a a été exécuté dans la session courante sans sous-agent ; le coût et le
modèle effectif par ticket n’ont pas été instrumentés.
