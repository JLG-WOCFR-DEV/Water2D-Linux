# RF-23/31 — lease du paquet physique GPU

13 octobre 2026. Le [propriétaire MPM](../../../src/next/mpm/exteriorPublication3d.ts)
expose une lease du candidat encodé et une de la source publiée. Chaque vue
porte révision, capacité et disposition f32 de 144 octets/particule. Un ticket
est refusé tant que la lease candidate est détenue ; annulation, soumission
et destruction invalident sa lecture. Une lease publiée bloque le sous-pas
suivant. La transaction ne livre plus de buffer candidat brut.

Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) encode le champ
volumique depuis cette lease, vérifie le refus de soumission pendant l'emprunt
et la lecture de la source publiée après fence. Un et huit porteurs : Portly
`tmp_7534fb57` et `tmp_0d7307a1`, codes 0, zéro erreur GPU/page ; 525 et
510 sous-pas acceptés dans les trajets rebord → plateau. L'erreur relative
du champ candidat face à `ΣV₀J` vaut `1,08×10⁻⁷` et `4,11×10⁻⁸` ; cela ne
qualifie pas l'incompressibilité. Les clés `result` des campagnes avant et
après les assertions finales sont identiques (`tmp_f2b5c76f`, code 0).
Une comparaison JSON avec les anciens runs du 12 octobre diffère sur
`sharedVolume` et `volumeTrace` : aucune parité historique plus large n'est
revendiquée.

Bruts locaux ignorés :
[un porteur](../../../output/refonte-w1/rf23-exterior-gpu-lease-final-1.json),
SHA-256 `bae7c4e54ded9e815783d8f6f3730f0aebfad4049c6e44f11488414e60655c70` ;
[huit porteurs](../../../output/refonte-w1/rf23-exterior-gpu-lease-final-8.json),
SHA-256 `98eb8de4a750d9c6be8ec51d71ee2d62ca751471212219a7e5d86026ae8c5f8d`.
Les sept [tests ciblés](../../../tests/nextExteriorPublication3d.test.ts)
couvrent aussi longueur invalide avant soumission, révision épuisée,
révocation à l'annulation et à l'abort, fence et statut GPU
(`tmp_17d3848b`, code 0).
L0 final `tmp_e67b0c25`, code 0 : lint, typage, 1 979 tests/264 fichiers,
build et 2 941 liens contrôlés sans nouveau cassé.

Cette lease couvre le paquet **physique** à capacité fixe. Identité,
matériau et colorant GPU, service `SurfaceField`, rendu produit, corps,
émetteurs, croissance et `SimBackendV2` restent ouverts. Le pilote est détenu
exclusivement par convention ; la rétention de ressources pendant les
commandes externes relève encore de RF-12. Aucun gain de performance,
G-SOLVER ou G-RENDER n'est déduit de cet essai.
