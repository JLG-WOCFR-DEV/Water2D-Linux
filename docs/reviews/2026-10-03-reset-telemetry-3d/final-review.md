# RT3 — avis final borné

3 octobre 2026, Astra. Relecture du correctif et de ses tests, des résultats logiciels/GPU, des commandes UI exactes, de la consolidation et des deux captures locales. Aucun runtime ni replay lancé par le reviewer.

**Avis favorable à la clôture RT3 dans le périmètre du contrat.** Le vrai reset publie désormais une télémétrie cohérente avant tout nouveau pas ; un poll immédiat ne restaure plus l'ancien census et ne supprime plus les 32 naissances attendues. Les courses de lecture testées et la recette UI à pause sont favorables. Aucun bloqueur restant identifié dans ce lot borné.

## Preuves distinctes

| Niveau | Résultat et attribution |
| --- | --- |
| Logiciel | `tmp_6b6f6639`, code 0 : lint, typecheck, build et 1 198 tests / 155 fichiers. Les 19 nouveaux cas effectifs couvrent les trois frontières de seed, les diagnostics initiaux, l'adaptation et les corps/roches dirty. Les kernels ne sont pas simulés par ces tests hôte. |
| GPU API | `tmp_496e0fe6`, code 0 : quatre devices frais Apple Metal, PBF3D anisotropie, 600/12 000 × OFF/ON. Deux polls avant un seul pas ; censi 568/11 968 conservés, puis 32 naissances réelles. Maps poll OFF et snapshot ON réellement terminées puis retenues, aucune lecture produit tardive après invalidation. Zéro erreur page/GPU. |
| UI | Vraie application PBF/SSFR à pause, commandes CLI archivées pour le contrôle eau, le bouton reset et `__ink3D.advance(0)`. Census pleine CAP lu sous la gate réelle, snapshots ON, deux paires complémentaires de conservation des objets. Zéro erreur page/GPU observée. |
| Consolidation | `tmp_f13f4009`, code 0 : sources et artefacts recoupés, syntaxe des 11 MJS réussie. Aucun calcul numérique ou shader nouveau exécuté par cette consolidation. |

Les détails source et GPU restent dans [source-review.md](source-review.md) et [gpu-review.md](gpu-review.md). Le produit exécuté est `src/sim3d.ts` SHA256 `250513687e11ac0c24f4a95aca82adfe7b8d12c8ce1c50968aebe8688fb1df2c`. Les formules physiques, WGSL, dt, capacités et oracles numériques historiques n'ont pas été modifiés par RT3. Le contrôle rouge antérieur et les échecs logiciels discriminants restent conservés et attribués aux anciennes sources.

## UI : censi, temps et objets

Les six états originaux de `25-evidence.json` sont conservés séparément. Le premier remplissage numérique à 50 n'était pas encore validé : il conserve 100 % et 12 000 porteurs. La commande réelle Tab valide ensuite le contrôle ; les relevés suivants donnent N=aliveN=census=6 000. Les resets par bouton puis `advance(0)` ne font progresser ni les 6 152 ticks, ni le temps physique/guide `102.5333333333288`. ON, les snapshots de 6 000 porteurs passent de l'epoch 1 à 2, avec IDs uniques, c=0, Q=0 et temps matière nul.

Ces six relevés **n'ont pas acquis la conservation des objets** : `ui-record.mjs` lisait `document.bodies/rocks`, champs absents de l'API réelle. Il n'a pas été réécrit pour fabriquer cette preuve. Le nouveau relevé `ui-objects.mjs` sérialise immédiatement `document.objects`, `sim.bodies` et le tableau complet `sim.rocks`, évitant qu'une référence mutable ne réécrive l'état antérieur.

Les deux paires complémentaires sont non vides et strictement identiques avant/après le vrai bouton reset suivi d'`advance(0)` : 17 objets de document, un corps, 16 roches et leurs 96 valeurs stockées.

| Paire complémentaire | Matière | Epoch | Ticks invariants | Temps physique/guide invariant |
| --- | --- | --- | ---: | ---: |
| `27-on-objects-before` → `31-on-objects-after` | ON | 2 → 3 | 6 152 | 102.5333333333288 |
| `39-off-objects-before` → `43-off-objects-after` | OFF, page fraîche | 0 → 0 | 9 280 | 154.6666666666819 |

Les commandes `29` et `41` sont de vrais clicks du bouton « Réinitialiser l'eau » ; `30` et `42` renvoient `frames:0`. N/aliveN restent 6 000 dans ces paires. Le census GPU supplémentaire `43b`, conservé dans `44-off-final-evidence`, confirme 6 000 en OFF sans owner matière. Les gardes dirty de ces paires sont propres avant/après : cette recette confirme la conservation dans la scène UI observée ; la discrimination dirty avant/pendant map demeure celle des tests logiciels.

Le timeout `34-off-ready` est conservé : la nouvelle page était encore en lecture active, et l'attente exigeait une queue vide. La commande suivante clique réellement Pause ; aucune durée limite n'a été augmentée. Les deux pages ont des histoires physiques différentes ; ni leurs temps absolus, ni les positions de leurs objets, ni leurs images ne sont comparés entre sessions.

## Limites de mesure et provenance

Après reset, la santé UI est `ready=true`, à pause et sans queue en cours ; **`renderProducerCurrent=false`** reste explicitement enregistré. Ce signal ne devient pas une preuve de disponibilité des dérivés M5. Les captures `on-reset-paused.png` et `off-reset-paused.png`, consultées, montrent l'eau réinitialisée à pause et servent seulement d'illustration. Elles ne qualifient ni apparence d'encre, ni parité visuelle, ni qualité du panache.

Le booléen UI `privateStageDestroyed` décrit le chemin `finally` du lecteur, sans instrumentation indépendante de destruction. La preuve de cleanup instrumentée appartient au harnais GPU : tous ses buffers sont détruits/unmapped, les réservations privées reviennent à zéro, et les pics suivis des nouveaux stages restent sous 1 Mio. Ne pas fusionner ces deux niveaux de preuve.

Le [rapport final](final-evidence.json), SHA256 `1bea53b845208a9b469e9f0f5d4cb8d4221a45c41ddb31b630e8a6f8b1fab2a3`, lie les 312 sources/tests exacts au logiciel et au GPU, 16 inputs GPU archivés, 150 artefacts GPU et 61 artefacts UI. Le reviewer a vérifié les hashes des **228 références** (ces ensembles et le JSON UI consolidé), ainsi que les 312 fichiers produit/tests courants, sans divergence. Les artefacts GPU comprennent 41 bruts totalisant 13 852 544 B, 58 métadonnées et 51 archives WGSL.

Le [JSON UI consolidé](final-evidence-ui.json), SHA256 `a47ecfb3c3141cbb34c08c17cbe1109c3b12281408f3710874418c044e590872`, conserve les observations originales et les paires complémentaires distinctes. Le lecteur de consolidation a d'abord refusé les commandes 17/23 parce qu'il cherchait `frames` au mauvais niveau. `consolidation-refusal.json` et `consolidate-evidence.mjs.history-1` préservent ce rouge. Le diff corrige la lecture vers `result.frames` et ajoute les contrôles santé/horloge de cette enveloppe ; l'attendu zéro frame, les observations et les sources produit sont inchangés.

La commande `46-close`, code 0, confirme la fermeture du navigateur isolé `water2d-rt3`. Le parent conserve le serveur Portly :4186 ; aucune action serveur n'a été entreprise par le reviewer.

## Clôture

RT3 peut être clos pour la publication après seed/reset, les diagnostics initiaux, les sous-domaines dirty testés et les courses exactes documentées. Les recettes UI passent sur PBF/SSFR et la campagne API sur Apple Metal ; ce n'est pas une matrice de solveurs/renderers/GPU. Aucun gain FPS, p95, OOM, diffusion 3D, support h28 étendu, G/O, rendu M5 ou replay des lots précédents n'est acquis. **Document GEL après rédaction.**
