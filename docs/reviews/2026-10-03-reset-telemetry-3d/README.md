# RT3 — reset 3D et publication des statistiques

3 octobre 2026. Base immuable `15c6317af476d93ead3e8fd2dbb0411f6d75d3e5`. Correctif produit livré, validation logicielle, GPU Apple Metal et parcours application acquis dans les périmètres décrits ci-dessous. La [revue finale](final-review.md) rassemble leurs limites.

Le [contrôle réel antérieur](../2026-10-03-ink-appearance-3d/proxy-boundaries-reset-birth-control.json), `tmp_1005d07b`, montrait le défaut : reset12 000→11 968, nouveau poll→N12 000 malgré11 968 vivants, puis aucune naissance. Sans ce poll pré-pas,32 naissances réussissaient. RT3 répare cette publication dans le produit ; le nouvel essai garde explicitement le poll avant émission.

## Correctif et limites

Le [contrat](contract.md), le [plan](implementation-ready.md) et la [revue source Astra](source-review.md) cadrent trois publications de seed : spawn, canonical après overrides et corps d'impact, traction après lattice final. Stats0/5=census, autres mots et colonnes nuls ; diagnostics et sélection hôte initialisés. Les corps/roches dirty sont protégés avant copie et avant livraison. Des polls sans échantillon de densité n'adaptent plus les itérations.

Le produit modifié est uniquement `src/sim3d.ts`, SHA `250513687e11ac0c24f4a95aca82adfe7b8d12c8ce1c50968aebe8688fb1df2c`. Deux scratches hôte dédiés totalisent1 088B ; aucun buffer/texture/pipeline GPU, dispatch au seed, formule physique, shader, dt ou capacité n'est ajouté ou modifié. L'UI et ses callers existants restent inchangés.

RT3 porte sur la publication après seed/reset et les lectures retardées déclarées. Il ne qualifie pas tous les changements concurrents d'objets, solveurs ou renderers. M5 reste ouvert : manque de support h28, provenance native, unionG, Beer/radiométrieO et apparence volumique. Les anciennes preuves M4/M5/R30/R31 gardent leurs SHA historiques.

## Validation logicielle acquise

| Preuve | Résultat | Portly / code |
| --- | --- | --- |
| [Baseline](baseline.json) |312 sources/tests du Git de base, identiques au manifeste acquis | `tmp_37c12c2a` /0 |
| [Rouge avant code](red-tests.json), [sources du rouge](red-software-result.json) |35 ciblés,19 verts/16 rouges ; reset OFF/ON8 au lieu6, admission0 au lieu2 | `tmp_84db9801` /1 attendu |
| [Logiciel corrigé](green-software-result.json), [suite](green-tests.json) | Lint/typecheck/build et1 198 tests /155 fichiers ;312 SHA avant/après identiques | `tmp_6b6f6639` /0 |
| [Syntaxe des nouveaux harnais](harness-check-result.json) |8 MJS, sources/tests logiciels préservés | `tmp_ad81a61c` /0 |

Les19 nouveaux cas effectifs utilisent les vraies méthodes Sim3D sur une queue/buffers simulés. Les trois wrappers, compteurs/colonnes/WW/sélection,41 polls, domaines dirty/propre, anciennes maps et admission sont couverts. Les kernels compute ne sont pas exécutés par ces doubles ; les naissances réelles sont acquises séparément ci-dessous. Les assertions antérieures restent intactes ; la fixture pause ajoute deux buffers requis par l'API.

Deux refus d'inventaire ont précédé tout test : `tmp_f778b6e3` ciblait à tort `.DS_Store`, puis `tmp_6102c18f` une archive source `.history-1`. Les deux scripts sont conservés dans `software-check.mjs.history-1` et `.history-2` ; la correction aligne les extensions sur le manifeste existant. Aucun attendu ni tolérance n'a été modifié.

## GPU Apple Metal acquis

Le [rapport GPU](gpu-result.json), `tmp_496e0fe6`, code0, qualifie quatre devices frais PBF3D avec anisotropie,600/12 000×matière OFF/ON, CAP12 000. Apple Metal (`apple/metal-3`), Chromium153.0.8010.12 ; zéro erreur GPU/page. Trois pas établissent les anciens censi, puis reset568/11 968, **deux polls avant le pas**, et32 naissances réelles en un pas1/120 au taux3 840. ON,32 IDs nouveaux portent c=1, anciens c=0, epoch conservé pendant l'émission et Q=32. OFF, le delta alive exhaustif vaut32.

Six comparaisons physiques pleine CAP avant/après polls conservent exactement PV/vitesses/alive, avec zéro passe compute ajoutée. Une map OFF de2 368B et une map snapshot ON de576 064B sont réellement terminées puis retenues pendant reset : zéro accès produit tardif à leur plage, ancien snapshot stale, epoch4→5, puis lectures courantes cohérentes. Les six resets instrumentés ajoutent zéro buffer GPU. Stages transitoires suivis au plus576 096B sous1Mio ; tous les buffers instrumentés finissent détruits et unmapped, réservations privées à zéro. La [revue GPU](gpu-review.md) précise les ressources incluses et les limites.

## Application à pause acquise

Le [relevé intégral consolidé](final-evidence-ui.json) conserve les six observations initiales et deux paires complémentaires, avec les [commandes, snapshots et captures](../../../output/playwright/reset-telemetry-3d/ui/25-evidence.json). Le vrai champ « Niveau d'eau — valeur » passe à50 par saisie puis Tab, qui déclenche le commit ; la saisie non validée gardait100%/12 000 et reste documentée. Le vrai bouton « Réinitialiser l'eau » est actionné, puis la vraie API `__ink3D.advance(0)` effectue le poll sans pas.

OFF et ON conservent **N=aliveN=census GPU=6 000**, CAP12 000, état ready/paused, zéro erreur GPU/page. OFF reste sans owner matière. ON, les vrais snapshots de6 000 IDs positifs uniques restent c=0/Q=0/temps matière0, epoch1→2. Les ticks6 152 et temps physique/guide102,5333333333288s restent invariants sur les six observations.

Le premier lecteur UI utilisait `document.bodies/rocks`, absents de l'API réelle : ces six états ne qualifient pas les objets. Le complément `ui-objects.mjs` sérialise immédiatement le vrai `document.objects`, `sim.bodies` et toutes les roches. Deux nouvelles paires autour du vrai bouton et du poll0 confirment les **17 objets,1 corps et16 roches exactement identiques** : ON epoch2→3, mêmes ticks/temps ; OFF sur une page neuve, epoch0 et ticks9 280/temps154,6666666666819s invariants. Aucun rapprochement des deux trajectoires indépendantes n'est revendiqué.

`renderProducerCurrent=false` après reset reste observé : aucune disponibilité des dérivées M5 n'est qualifiée. Le rendu application reste prêt ; les deux PNG montrent l'eau froide immédiatement après seed à pause, sans acceptation visuelle M5. `privateStageDestroyed:true` décrit le `finally` du lecteur UI de48 000B, pas une instrumentation indépendante de destruction ; le cleanup GPU ci-dessus possède sa propre instrumentation.

## Provenance et clôture du checkpoint

La [consolidation finale](final-evidence.json), `tmp_f13f4009`, code0, vérifie312 sources/tests identiques aux succès logiciel/GPU,16 inputs GPU exacts archivés, **150 artefacts GPU :41 bruts/13 852 544B,58 métadonnées et51 chaînes WGSL observées**,61 artefacts UI et la syntaxe de11 MJS. Les bruts u32 restent locaux et ignorés par Git ; leurs tailles/SHA, métadonnées, sources WGSL et captures de cette recette sont versionnés. Le README préparatoire exact et l'ancien wrapper UI sont conservés dans les inputs GPU ; les mises à jour de statut ne leur sont pas réattribuées.

Les refus préparatoires restent visibles : wrapper non exécutable avant lancement (`tmp_9b77ce29`,126), point-virgule final de callback CLI (`tmp_58c795a1`,1, `ui-command.mjs.history-1`), attente de queue vide pendant playback OFF (`tmp_04412094`,1), puis première consolidation lisant frames au mauvais niveau (`tmp_5f6a0e5e`,1, [preuve](consolidation-refusal.json), script history1). Corrections mécaniques : lancement via bash, retrait du seul point-virgule terminal, vraie pause avant lecture, puis lecteur `result.frames` pour les deux enveloppes concernées. Aucun attendu, tolérance, produit, test ou rapport GPU n'a changé. Aucun timeout n'a été augmenté.

Le navigateur isolé `water2d-rt3` est fermé (`tmp_56214763`,0). Suite M5 : contractualiser le manque h28 et les catégories/provenances natives absentes avant unionG et BeerO ; l'apparence volumique reste ouverte.

Tous les jobs sont séquentiels sous Portly ; serveur `Water2D/dev` :4186 réutilisé, autres projets et critique locale préservés. Pas de campagne FPS/p95, OOM, autre GPU, diffusion3D, huile/sang actifs ou déploiement.
