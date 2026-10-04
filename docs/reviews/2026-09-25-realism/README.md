# Preuves — bilan réalisme du 25 septembre 2026

Rapport produit, défauts et plan : [BILAN-2026-09-25-REALISME.md](../../archive/BILAN-2026-09-25-REALISME.md). Demande : se rapprocher de la vidéo aquarium, notamment verre, lumières, caustiques, assets et flottabilité. Revue actuelle ; les anciens rapports ne sont pas réutilisés comme preuves du nouveau bundle.

## Identité et portée

- HEAD : `256f7d3d66def8a3ba4f4b89e7b0597da0d95c98`, workspace largement modifié avant l’audit : [état initial](git-status-before.txt). HEAD seul ne représente pas le code testé.
- [Empreintes source/assets/build](snapshot-sha256.txt), [empreinte de la vidéo](reference/video-sha256.txt). Aucun code applicatif modifié pendant l’audit.
- Vidéo locale fournie : `/Users/legoussejerome/Downloads/ssstwitter.com_1790325926834.mp4` ; durée 72,3074479 s. Extraction locale AVFoundation, 20 images, proportion conservée. Les [temps réels](reference/frames.json) peuvent différer des temps demandés. [Planche d’inspection](reference/contact.png).
- App : production Vite, `http://127.0.0.1:4295/?mode=3d`, navigateur intégré Codex, capture 1393×1238 ; 6 000 particules affichées. Ce relevé n’identifie pas l’adaptateur GPU et n’est pas une qualification matérielle.
- Preset initial affiché Fluidité, puis Détail ; adaptation automatique désactivée, cadence cible 30 images/s. Valeurs observées dans les [réglages hybrides](settings-hybrid.txt). La simulation a été mise en pause pour les comparaisons 01/02 et 05/06.
- Scène inspectée interactivement, sans seed ni checkpoint complet de l’état d’eau. Ces images attestent les symptômes observés ; elles ne constituent pas encore un oracle déterministe. Le prochain correctif doit commencer par une reproduction minimale contrôlée.

## Parcours et captures acceptées

Chaque fichier a été sauvegardé et inspecté ; les captures montrent le produit courant, sans retouche. Les captures de référence sont extraites de la vidéo, pas générées.

| Étape | Capture | État / observation utile |
| --- | --- | --- |
| 1 | ![01 — Midi, Fluidité](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/01-bassin-midi.png) | Hybride, pause ; cadre avec escaliers, bande claire sur le pourtour d’eau |
| 1 | ![02 — Midi, Détail](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/02-bassin-detail.png) | Même vue en pause ; cadre amélioré, bande toujours visible |
| 2 | ![03 — Nuit, avant ajout de lampes](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/03-nuit-sans-lampe.png) | Détail, hybride ; bande cyan toujours dominante |
| 2 | ![04 — Inspecteur lampe Point](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/04-lampes-inspecteur.png) | Lampe 2, intensité 1,15, hauteur 138, couleur chaude ; scène éclairée en pause |
| 2 | ![05 — Spot, nuit, hybride](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/05-spot-nuit.png) | Lampe 2 passée Spot, hauteur 360, intensité 2,5, cône 32°, direction 233° ; autres lampes conservées. Ce n’est pas une scène avec une seule lampe isolée |
| 3 | ![06 — Spot, nuit, SSFR](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/06-ssfr-spot-nuit.png) | Changement de renderer en pause, caméra conservée ; bord déchiqueté et lacunes |
| 3 | ![07 — Splash, Midi, SSFR](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/07-splash-ssfr.png) | Simulation reprise puis Splash ; réponse visible. Pas une mesure temporelle de flottabilité |
| 4 | ![08 — Inspecteur du canard](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/08-flottaison-inspecteur.png) | Pause après agitation ; densité 0,34 et ligne d’eau 55 %. Ne pas comparer ces valeurs comme deux fractions de volume |
| 5 | ![09 — Immersion](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/09-immersion.png) | Entrée diagnostic `?mode=3d&renderer=hybrid&cameraangle=underwater`, puis nage ; vue occultée par le canard. Comparaison optique limitée |
| 5 | ![10 — Nage, vue de surface](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/10-vue-nage-surface.png) | Canard et contact eau/objet plus lisibles, pause. Ne démontre pas à elle seule un équilibre physique |

L’ajout des lampes n’a pas été capturé comme une séquence unitaire complète. Aucun bug de duplication n’est retenu. Le contraste des caustiques du spot est observé dans cette composition, sans prétendre avoir optimisé son orientation ni couvert tous ses réglages.

## Vérifications exécutées

| Vérification | Résultat / preuve |
| --- | --- |
| ESLint | Réussi, [lint.log](lint.log) |
| TypeScript + Vite | Réussis, [build.log](build.log) |
| Vitest, séquentiel | **124 fichiers, 892 tests réussis**, [tests.log](tests.log) ; `--maxWorkers=1`, configuration sans parallélisme de fichiers |
| Extraction + validations CPU via Portly | `tmp_3d160d15`, `portly wait` sortie **0**, environ 43 s ; durée de travail, pas benchmark |
| Preview production via Portly | `tmp_18a39cfc` ; commande `npm run preview -- --host 127.0.0.1 --port 4295 --strictPort` ; inspection après la fin de la suite CPU |
| Arrêt du preview | `portly stop tmp_18a39cfc`, puis `portly wait` : **143, SIGTERM volontaire** après le parcours ; pas un crash applicatif. Onglet temporaire fermé |
| Console navigateur | [Premier relevé](browser-console.json), [dernier relevé](browser-console-final.json) : aucune entrée error/warn renvoyée ; pas une surveillance exhaustive de toutes les erreurs possibles |
| Préflight contexte du skill | `tmp_b7bd107a`, sortie 0 ; aucun contexte produit sauvegardé trouvé |
| Liens et identité des artefacts | `tmp_eb254268`, sortie 0 ; 300 fichiers empreintés, 72 liens locaux valides, `git diff --check` réussi ; [résultat](document-verification.json) |

L’audit s’est appuyé sur Product Design Audit pour le parcours visuel et Portly pour l’exécution locale. Aucune conformité accessibilité, mesure p95, campagne solver/matériel, ni acceptation utilisateur n’est revendiquée. Une seule session d’inspection WebGPU a été ouverte par cet audit. Aucun autre projet n’a été arrêté.
