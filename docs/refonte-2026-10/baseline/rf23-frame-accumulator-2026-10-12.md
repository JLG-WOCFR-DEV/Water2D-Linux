# RF-23 — accumulateur de frame pour le pilote MPM extérieur

12 octobre 2026. [`advanceExteriorMpm3dFrame`](../../../src/next/mpm/frame3d.ts)
déplace hors du harnais l'accumulation de temps de la scène v4 avec plateau
extérieur. Son état porte les particules acceptées, la dette en secondes SI,
le temps physique terminé et le tick. Chaque sous-pas est admis sur l'état
courant par le [pilote MPM 3D](../../../src/next/mpm/time3d.ts), avec un
plafond numérique indépendant des FPS. Le budget de sous-pas par frame borne
le travail ; le temps restant est toujours rendu comme dette.

Un callback GPU reçoit le tick global pour choisir le buffer source. Après
chaque candidat accepté, l'accumulateur retourne le pas, l'état avant/après
et sa durée ; un refus conserve les étapes déjà acceptées et la totalité du
temps non exécuté. Les entrées de temps et le dépassement du compteur sont
refusés avant le callback. Ce module ne possède pas les buffers GPU et ne
publie pas encore de `ParticleViews` du contrat backend v2.

Quatre tests ciblés couvrent dette au plafond, reprise sur la frame suivante,
refus après deux pas acceptés, parité 60/120 Hz et entrée invalide sans appel
GPU. Ciblé `tmp_3ee56651` puis `tmp_c6d9f1d7`, codes 0 : 18 tests sur les
modules voisins et typage.

Le [harnais Metal RF-23](../../../scripts/rf23-exterior-box-gpu.mjs) appelle
désormais ce module pour sa comparaison de cadence après le trajet. Huit
particules : 53 sous-pas, `0,098759668646 s` simulées et `0,001240331354 s`
restituées à 60 comme à 120 Hz. Le résultat complet de `tmp_d1d06c28`
est identique à celui du harnais précédent avant extraction
(`tmp_284dd491`), sans erreur GPU/page. Le scénario une particule passe
également (`tmp_08b45a5d`).
L0 `tmp_28e08dcc`, code 0 : lint/typage/build, 1 721 tests/223 fichiers,
paramètres exacts, 2 632 liens sans nouveau cassé, diff propre et roadmap
à 120 lignes.

Ce pilote garde une lecture CPU entre sous-pas, un plateau fixe et au plus
24 pas par frame dans ce cas. Il ne prouve ni coût produit, ni stabilité
longue, ni gestion des fautes et leases en vol. Intégrer ensuite le stockage
GPU, la publication transactionnelle, les snapshots et l'horloge du
`SimBackendV2` ; RF-23/G-SOLVER restent ouverts.
