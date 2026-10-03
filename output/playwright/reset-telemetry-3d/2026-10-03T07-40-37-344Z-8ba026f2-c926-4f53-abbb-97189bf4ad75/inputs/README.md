# RT3 — reset 3D et publication des statistiques

3 octobre 2026. Base immuable `15c6317af476d93ead3e8fd2dbb0411f6d75d3e5`. Correctif produit préparé et validation logicielle favorable ; les preuves GPU et application restent attendues à ce point du dossier.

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

Les19 nouveaux cas effectifs utilisent les vraies méthodes Sim3D sur une queue/buffers simulés. Les trois wrappers, compteurs/colonnes/WW/sélection,41 polls, domaines dirty/propre, anciennes maps et admission sont couverts. Les kernels compute ne sont pas exécutés par ces doubles ; les naissances réelles restent à acquérir séparément. Les assertions antérieures restent intactes ; la fixture pause ajoute deux buffers requis par l'API.

Deux refus d'inventaire ont précédé tout test : `tmp_f778b6e3` ciblait à tort `.DS_Store`, puis `tmp_6102c18f` une archive source `.history-1`. Les deux scripts sont conservés dans `software-check.mjs.history-1` et `.history-2` ; la correction aligne les extensions sur le manifeste existant. Aucun attendu ni tolérance n'a été modifié.

## Prochaines preuves bornées

Le nouveau harnais isolé prépare quatre devices frais, PBF3D anisotropie,600/12 000×matière OFF/ON, CAP12 000. Trois pas établissent les statistiques anciennes, puis reset568/11 968, deux polls sans pas et32 naissances en un pas1/120. Les copies pleine CAP vérifieront les octets physiques avant/après poll. Deux maps réellement terminées puis retenues couvriront le poll OFF et le snapshot ON pendant reset.

La recette application utilisera le vrai réglage eau50% puis le vrai bouton reset à pause, OFF/ON, et `advance(0)` pour le poll sans avance physique. Censi GPU, temps/ticks, corps/roches et état rendu seront contrôlés. Ces preuves restent en préparation ; aucun succès matériel ou UI n'est anticipé.

Tous les jobs sont séquentiels sous Portly ; serveur `Water2D/dev` :4186 réutilisé, autres projets et critique locale préservés. Pas de campagne FPS/p95, OOM, autre GPU, diffusion3D, huile/sang actifs ou déploiement.
