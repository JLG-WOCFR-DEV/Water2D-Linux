# RF-23/31 — canaux GPU de particules à slots fixes

13 octobre 2026. Le [pilote MPM extérieur](../../../src/next/mpm/exteriorGpuPilot3d.ts)
réserve désormais 32 octets supplémentaires par porteur dans son budget résident.
L'[adaptateur de vues](../../../src/next/mpm/exteriorParticleViews3d.ts) expose, sous
les leases de la [publication](../../../src/next/mpm/exteriorPublication3d.ts), les
canaux `ParticleViews` dans l'ordre exact du checkpoint v2 : position, vitesse,
masse, volume de repos, `J`, matrices affine et déformation, vivant, ID,
matériau, concentration de colorant et couleur linéaire. Les données physiques
restent dans le paquet MPM intercalé de 144 octets/slot ; le tampon distinct de
32 octets/slot contient les métadonnées. Aucun aller-retour CPU ne crée la vue
candidate. Une lease source bloque le pas suivant ; une lease candidate bloque
la soumission et devient périmée après libération ou soumission.

Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) lit réellement le
tampon de métadonnées à 1 et 8 porteurs, avec IDs, matériau, colorant non nul
et couleur. `tmp_87ca631f` et `tmp_b23a8d22`, codes 0 : zéro erreur GPU/page,
525 et 510 pas acceptés sur le trajet rebord → extérieur → plateau. La
comparaison `tmp_ef40e03d`, code 0, constate des objets `result` strictement
identiques aux deux témoins de la lease physique précédente. Le ciblé
`tmp_f59eaa53`, code 0, couvre typage, lint et 10 tests/2 fichiers.
L0 `tmp_05c537ed`, code 0 : lint, typage, 1 980 tests/264 fichiers,
build et 2 947 liens contrôlés sans nouveau cassé.

Les métadonnées sont initialisées une fois pour ce **pilote fixe**. La
concentration et la couleur ne sont pas encore advectées ni modifiées par les
commandes d'encre ; le buffer n'est pas une phase huile. Les émetteurs, la
croissance, `SurfaceField`, les corps, le backend v2 complet et les campagnes
multi-GPU restent ouverts. Ce résultat ne clôt ni RF-23/26/31 ni G-SOLVER ou
G-RENDER.
