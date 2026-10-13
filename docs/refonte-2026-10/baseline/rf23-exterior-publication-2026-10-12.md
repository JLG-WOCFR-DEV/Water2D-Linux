# RF-23 — publication transactionnelle du pilote extérieur

12 octobre 2026. Le [propriétaire de publication](../../../src/next/mpm/exteriorPublication3d.ts)
compose le [pilote GPU](../../../src/next/mpm/exteriorGpuPilot3d.ts),
l'[admission temporelle](../../../src/next/mpm/time3d.ts), le
[checkpoint v2](../../../src/next/mpm/exteriorSnapshot3d.ts) et la garde
`PublicationOwner`. Il prend un snapshot initial complet à capacité fixe,
réensemence le pilote, encode un seul sous-pas physique et attend le ticket
de soumission avant de publier la révision, le tick, le temps simulé et la
dette. Une lease de l'état publié bloque l'encodage ; sa lecture fournit une
copie des particules. Un candidat refusé ou annulé avant soumission ne
change pas l'état publié. Une faute après soumission rend le propriétaire
terminalement fautif et conserve la dernière révision acceptée.

Les [tests ciblés](../../../tests/nextExteriorPublication3d.test.ts)
exercent la lease, l'isolation des copies, l'annulation, le rejet d'une
génération de device étrangère, la fence non résolue, la publication après
fence, le snapshot avec dette et les deux fautes soumises. Le
[harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) reprend l'état
après le trajet rebord → plateau, bloque un pas avec une lease, annule un
encodage puis soumet un autre pas. Le candidat du propriétaire et le pas
direct depuis le même état sont f32 identiques ; la révision n'avance
qu'après la fence et le snapshot publié reprend le candidat exact. Les
résultats physiques complets des scénarios à une et huit particules sont
identiques aux témoins `output/rf23-exterior-frame-module-{1,8}.json` sur
la clé `result` ; les données matérielles de deux sessions Chrome diffèrent.
Les bruts `output/rf23-exterior-publication-{1,8}.json` sont ignorés
localement et rapportent zéro erreur GPU/page.
Metal huit particules `tmp_69d8a933` et une particule `tmp_0d20ebd7`, codes
0. L0 `tmp_d679bcaa`, code 0 : lint/typage/build, 1 728 tests/226 fichiers,
paramètres exacts, 2 649 liens sans nouveau cassé, diff propre et roadmap
à 120 lignes.

La capacité est volontairement égale au nombre de particules vivantes et
les corps/émetteurs actifs sont refusés. Le buffer candidat était exposé pour
les passes d'une même frame ; depuis le [complément du 13 octobre](rf23-rf31-gpu-particle-lease-2026-10-13.md),
la transaction ne l'expose qu'à travers une lease GPU bornée. Le ticket est issu de
la soumission réelle de l'encodeur par le runtime RF-12. Ce
propriétaire ne couvre pas encore la croissance de capacité, l'horloge de
frame complète, les commandes de scène, les corps couplés, les lectures
GPU sans copie CPU, la restauration après perte de device ou l'interface
`SimBackendV2` entière. RF-23, RF-12, G-SOLVER et G0 restent ouverts.

## Ticket lié à la soumission réelle

Le [propriétaire de soumission GPU](../../../src/next/runtime/GpuSubmissionOwner.ts)
appelle `queue.submit` pour l'encodeur exact, puis émet un ticket unique de
la génération de device. La transaction RF-23 marque d'abord son état
soumis, demande ce ticket et n'accepte ensuite que cet objet précis pour
sa propre soumission ; un objet copié ou le ticket d'un autre encodeur est
refusé. La fence rejetée ne donne pas de faux succès : le ticket reste en
attente jusqu'à une perte du device. Une erreur de `queue.submit` met le
propriétaire en faute sans avancer la révision. Cette règle est testée dans
[les tests du runtime](../../../tests/nextGpuSubmissionOwner.test.ts) et
[ceux du propriétaire](../../../tests/nextExteriorPublication3d.test.ts).

Le harnais Metal a remplacé son ticket fabriqué localement par cette
soumission. Huit particules `tmp_542511e9` et une particule `tmp_464bdc6d`,
codes 0, zéro erreur GPU/page ; la clé `result` des deux sorties est
identique aux précédents témoins de publication. Bruts ignorés :
`output/rf23-exterior-ticket-{8,1}.json`. Prévol typage et six tests ciblés
`tmp_3bd4fd20`, code 0. L'intégration au `GpuContext` et au frame graph,
les leases GPU et le backend v2 complet restent RF-12/RF-23 ouverts.
L0 `tmp_c5d06849`, code 0 : lint/typage/build, 1 732 tests/227 fichiers,
paramètres exacts, 2 654 liens sans nouveau cassé, diff propre et roadmap
à 120 lignes.
