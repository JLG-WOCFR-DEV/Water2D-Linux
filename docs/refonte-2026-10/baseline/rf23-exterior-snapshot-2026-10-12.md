# RF-23 — checkpoint v2 du pilote MPM extérieur

12 octobre 2026. Le [pont de checkpoint](../../../src/next/mpm/exteriorSnapshot3d.ts)
convertit le buffer particulaire f32 du pilote RF-23 en un `SimSnapshotV2`
complet pour sa capacité fixe. Les canaux requis (position, vitesse, masque
vivant, ID, matériau, masse, volume de repos, colorant, couleur, affine et
déformation) occupent aussi les slots inactifs, remplis de zéro. Un canal
supplémentaire `j` conserve le rapport volumique du MPM ; ni cet état ni
l'identité/coloration ne sont reconstruits arbitrairement lors de la
restauration. Les IDs, matériaux et couleurs doivent être fournis par le
propriétaire de la scène. Le backendState conserve grille, limites SI, dette,
RNG et prochain ID ; temps, tick, scène v4 et états corps/émetteurs restent
dans l'enveloppe versionnée.

Le pont refuse capacité excessive, masque non conforme, IDs dupliqués,
matériaux hors scène, état f32 incomplet, `J` incompatible avec la
déformation, vitesse/gradient hors bornes et particule sans support sur la
grille. La scène doit encore résoudre le plateau extérieur pris en charge ;
un état qui commence dans ce solide est refusé. La sauvegarde possède ses buffers et clone les métadonnées avant
validation par `validateSnapshotV2`. Elle repasse aussi par l'admission du
packer MPM avec un pas sûr pour prouver qu'un seed GPU f32 identique peut
être reconstruit ; masse sous le seuil de quantification et limites hors f32
sont refusées. Deux tests ciblés couvrent l'aller-retour
exact des 36 f32 par particule avec slots inactifs, la dette/RNG/IDs et les
refus de données dégradées ; typage et tests finaux `tmp_e0b06087`, code 0.

Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) lit le buffer
source après le trajet bac → extérieur → plateau, crée un checkpoint, le
restaure et réencode le même paquet MPM. Une continuation GPU à `0,001 s`
depuis l'état accepté et une autre après réensemencement depuis le checkpoint
produisent le même candidat f32, la même réaction de paroi et les mêmes
contacts. Huit particules `tmp_e1ea39ac`, une particule `tmp_bfec1973`, codes
0 et zéro erreur GPU/page ; les résultats complets restent exactement égaux
aux témoins antérieurs (`tmp_2f122ec9`). Bruts ignorés localement :
`output/rf23-exterior-snapshot-replay-{8,1}.json`.
Après la garde du plateau, les deux scénarios Metal restent verts
(`tmp_ed249756`/`tmp_25b61a90`, zéro erreur GPU/page) et leur résultat
complet reste identique aux témoins (`tmp_603ec7a3`).

Cette preuve concerne une capacité fixe de 1 à 256 particules avec préfixe
vivant dense et métadonnées explicites. Elle n'établit pas la croissance,
les leases, la publication de révision, les émetteurs actifs, les états de
corps couplés, le coût des copies ni une restauration après perte de device.
Le codec ne constitue donc pas à lui seul un `SimBackendV2` ; RF-23, RF-12,
G-SOLVER et G0 restent ouverts.
L0 final `tmp_84a753d7`, code 0 : lint/typage/build, 1 725 tests/225
fichiers, paramètres exacts, 2 641 liens contrôlés sans nouveau cassé,
diff propre et roadmap à 120 lignes.
