# RF-20/23 — contrôle du volume MPM au voisinage du rebord

12 octobre 2026. Cet essai répond au [défaut de volume transitoire](rf23-volume-transient-audit-2026-10-12.md)
du candidat MPM 3D. Il compare d'abord, dans l'[oracle f64](../../../scripts/rf23-volume-cause-oracle.ts),
les mêmes particules et la même gravité avec et sans parois du bac, à
`K=0` et `K=10 kPa`. Chaque cas vise 400 pas fixes de `0,0015 s`
(`0,6 s`), sans plateau extérieur. `K=0` est une ablation diagnostique,
pas un liquide candidat.

| Oracle f64, volume `ΣV₀J / ΣV₀` | Libre, `K=0` | Libre, `K=10 kPa` | Bac, `K=0` | Bac, `K=10 kPa` |
| --- | ---: | ---: | ---: | ---: |
| Une particule, pas 400 | 1,000000 | 1,000000 | 0,735552 | 1,006248 |
| Huit particules, pas 400 | 1,000000 | 1,000000 | refus `J<0,2` au pas 395 | 0,925999 |

La réaction **nodale horizontale** commence au pas 1 dans les cas avec
bac ; une réaction verticale apparaît au pas 365 pour huit particules.
Aucun contact de centre de particule n'est compté avant le pas 400.
Masse inchangée, résidu maximal du bilan d'impulsion `6,87×10⁻¹⁶ kg·m/s`,
déterminant de la déformation égal à `J` dans les huit cas jusqu'à leur
dernier pas accepté. Oracle Portly `tmp_e9003956`, code 0 ; brut local ignoré
`output/rf23-volume-cause-oracle.json`. Les cas libres gardent leur volume
à l'arrondi f64 alors que l'ajout des plans du bac introduit la déformation.
La loi de pression en compense une partie, mais ne suffit pas pour huit
particules. Ce résultat ne sépare pas encore projection des nœuds, transfert
APIC et changement de canal bac/extérieur.

Le [contrôle Metal](../../../scripts/rf23-exterior-box-gpu.mjs) utilise le
même pilote GPU, la même loi `K=10 kPa`, les mêmes huit particules initiales
et exactement 400 sous-pas admis (`0,596284820 s`). Sa seule variation de
scène place le bac dans `x,z∈[0,5,0,9]` : le nuage reste à `x≥1,42 m`,
hors de portée de cette paroi. Le plateau extérieur demeure en place mais
le nuage reste à `y≥0,864 m` sur les **400 sous-pas**, loin de son sommet à
`0,45 m` ; zéro contact particulaire et zéro impulsion verticale dans le
bilan intégral du contrôle.

| Metal Apple M4, huit particules | Bac original | Bac éloigné |
| --- | ---: | ---: |
| `ΣV₀J / ΣV₀`, pas 400 | 0,914573 | 0,999961 |
| Volume courant (m³), pas 400 | 0,000468261 | 0,000511980 |
| Temps simulé (s) | 0,596284820 | 0,596284820 |
| Masse du monde finale du contrôle (kg) | — | 0,512000024 |

Contrôle Metal final `tmp_f1e09b1d`, code 0 ; témoin original final
`tmp_9af022bd`, code 0, résultat `.result` bit-identique à la capture
antérieure `output/rf31-iso-trace-8.json`. Une particule avec bac éloigné
(`tmp_465c25ff`) donne `1,000166` au pas 400. Zéro erreur GPU/page/scope.
Bruts locaux ignorés : `output/rf23-volume-detached-{8,1}.json` et
`output/rf23-volume-control-baseline-8.json`.

**Conclusion bornée :** la dérive de 8,54 % avant le plateau est reproduite
par la présence de la frontière du bac dans ce trajet, et disparaît presque
quand cette frontière est éloignée. Cela désigne le traitement conjoint
frontière/transfert/pression comme cible du prochain prototype ; ce n'est
ni une preuve que la pression seule est fautive, ni une validation du modèle
après impact. Le contrôle éloigné part hors du bac et ne remplace donc pas
le scénario de débordement.

**Suite RF-23 :** construire un prototype 3D borné où la contrainte de
divergence et la réaction de paroi utilisent la même frontière et le même
champ de masse, avec un transfert explicite entre canaux à la traversée du
rebord. Préfixer tolérances de volume, quantité de mouvement avec impulsion
de paroi, énergie et `J` sur (1) trajet libre, (2) traversée du rebord,
(3) impact du plateau ; comparer f64/Metal, résolution et coût avant toute
intégration backend. RF-20/23/31 et G-SOLVER/G-RENDER restent ouverts.
L0 final `tmp_5e6fa565`, code 0 : lint/typage/build, 1 735 tests/228 fichiers,
paramètres exacts, 2 677 liens sans nouveau cassé, diff propre et roadmap
à 120 lignes.
