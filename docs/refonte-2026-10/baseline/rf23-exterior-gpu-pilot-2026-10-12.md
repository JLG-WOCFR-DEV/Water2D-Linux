# RF-23 — pilote GPU borné du débordement extérieur

12 octobre 2026. Le [pilote `ExteriorGpuPilot3d`](../../../src/next/mpm/exteriorGpuPilot3d.ts)
possède maintenant les pipelines WebGPU, les buffers résidents, les bind groups,
la chaîne P2G → pression → champ radial → contact nodal → G2P → contact
particulaire, la soumission et les lectures de statut et d'impulsion. Il
prévalide la forme du paquet et le budget de buffers avant toute compilation
ou allocation. Le propriétaire fournit le `GPUDevice`, décide de la publication
du candidat et libère le pilote. Un candidat refusé laisse le buffer source
intact ; le pilote ne bascule jamais la source lui-même.

Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) conserve les
tests isolés de contact et appelle le pilote pour le trajet complet, le refus
après calcul et les cadences. Avec huit particules, 510 sous-pas couvrent
`0,7573685600655153 s` : masse monde `0,5120000243 kg`, dont
`0,3840000182 kg` hors bac ; aucun statut GPU non nul. Après le trajet,
60 et 120 Hz produisent chacun 53 pas sur `0,1 s`, dont
`0,0987596686463803 s` simulées et `0,0012403313536197 s` rendues en dette.
Le buffer source avant/après refus est identique. Metal `tmp_34fbe6f3`,
comparaison structurée complète avec le témoin
`output/rf23-exterior-frame-module-8.json` : `tmp_88dae133`, égalité exacte.

Le scénario à une particule parcourt 525 sous-pas, reste soutenu sur le
plateau `0,04148454894311726 s` et conserve `0,200000003 kg` dans le monde.
Metal `tmp_30303a25` ; comparaison complète avec le témoin
`output/rf23-exterior-frame-module-1.json` : `tmp_71c786f4`, égalité exacte.
Les deux campagnes rapportent zéro erreur GPU/page. Prévol budget et paquets
malformés : deux tests ciblés et typage `tmp_0de4b24f`, code 0. Les bruts
nouveaux sont `output/rf23-exterior-gpu-pilot-{8,1}.json` (ignorés localement).
L0 `tmp_f7a562ad`, code 0 : lint/typage/build, 1 723 tests/224 fichiers,
paramètres exacts, 2 636 liens contrôlés sans nouveau cassé, diff propre et
roadmap à 120 lignes.

Ce pilote reste un prototype à lecture CPU entre sous-pas, avec un plateau
statique et un budget fixé par l'appelant. Il n'implémente pas les leases,
snapshots, la publication du contrat `SimBackendV2`, la surface GPU ni les
corps couplés. Les coûts, longues scènes et autres GPU ne sont pas qualifiés ;
RF-23, G-SOLVER et G0 restent ouverts.

## Encodage externe préparatoire au backend v2

Le même pilote peut maintenant encoder un sous-pas dans le `GPUCommandEncoder`
du propriétaire. Il expose le buffer candidat pour les passes suivantes de
cette frame, sans le publier. Après la soumission réelle, un
`SubmissionTicket` de la bonne génération est consommé une seule fois ; la
lecture de statut attend sa fence. L'annulation avant soumission libère la
réservation et impose de jeter l'encodeur ; après soumission elle est refusée.
`dispose()` annule un candidat encore non soumis et diffère la destruction
pendant un travail soumis. Le petit `step()` interne utilise désormais ce
même chemin, afin de conserver une seule chaîne de passes.

Le harnais a vérifié sur Metal : source réservée pendant l'encodage, ticket
d'un autre device refusé, annulation unique sans mutation du buffer source,
annulation après soumission refusée et ticket non consommable deux fois.
Huit particules `tmp_54c745b1`, comparaison complète au témoin
`tmp_0a4a5877`, égalité exacte ; une particule `tmp_952e6725`, comparaison
complète `tmp_bd88359f`, égalité exacte. Ciblé `tmp_b110656f` : typage et
deux tests verts. Ces tickets restent créés par le harnais : leur provenance
réelle, les leases de buffer, les snapshots et la publication de révision
appartiennent toujours au backend v2/RF-12. Il n'y a pas encore de preuve
`SimBackendV2` ni de qualification G-SOLVER.
L0 après encodage externe `tmp_0d7d50ad`, code 0 : lint/typage/build,
1 723 tests/224 fichiers, paramètres exacts, 2 637 liens contrôlés sans
nouveau cassé, diff propre et roadmap à 120 lignes.
