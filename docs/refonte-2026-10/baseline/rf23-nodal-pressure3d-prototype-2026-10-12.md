# RF-20/23 — prototype f64 de projection nodale 3D au rebord

12 octobre 2026. La [comparaison de frontière](rf23-volume-boundary-control-2026-10-12.md)
localise une dérive de volume du MPM 3D au voisinage du bac. Le
[projecteur f64 borné](../../../tests/oracles/mpmNodalProjection3d.ts) reprend
le principe de l'opérateur 2D : divergence aux centres des cellules,
transposée sur les huit nœuds, correction pondérée par leur masse et CG
avec contrôle du vrai résidu. La même géométrie bloque les vitesses
normales et enregistre l'impulsion de paroi. L'[oracle MPM](../../../tests/oracles/mpmReference.ts)
l'appelle **après** la projection nodale des parois et **avant** G2P.
Les deux canaux bac/extérieur gardent leurs masses distinctes ; la
pression est résolue séparément dans chaque canal. Le passage d'une
particule d'un canal à l'autre reste celui de l'oracle existant : aucune
contrainte de flux ou de pression commune au rebord n'est encore résolue.

Le prototype accepte une grille d'au plus `33³` nœuds, 256 particules,
deux canaux et 4 096 itérations CG. Il refuse les dimensions, masses,
densités ou coefficients non valides, l'absence de cellule fluide, la
force de pression sur un nœud vide et les systèmes non convergents.
Masque exploratoire : masse CIC cellulaire ≥`1 %` de la masse de repos
d'une cellule ; `K=10 kPa`, `dx=0,1 m`, huit particules de
`0,064 kg`/`0,000064 m³`. Ce seuil n'est pas encore un choix RF-31.

L'[essai reproductible](../../../scripts/rf23-volume-cause-oracle.ts) suit
la même trajectoire de lancement vers le rebord pendant `0,6 s`, avec
400 pas de `1,5 ms` puis 800 pas de `0,75 ms`. Les rapports sont ceux du
volume matériel `ΣV₀J` au volume initial ; les extrema couvrent **tous**
les pas acceptés :

| Huit particules avec bac | Sans projection : min–max | Avec projection : min–max | Final sans / avec |
| --- | ---: | ---: | ---: |
| `dt=1,5 ms` | 0,898333–1,002450 | **0,999670–1,005350** | 0,925999 / 1,005350 |
| `dt=0,75 ms` | 0,898913–1,002352 | **0,997394–1,001736** | 0,924306 / 0,997394 |

Une particule avec bac finit à `1,000147`/`1,000214` avec projection aux
deux pas, contre `1,006248` au pas de 1,5 ms sans projection. Les cas
sans paroi restent à `1,000000` avec ou sans loi volumétrique. Sur les
cas projetés : masse conservée, résidu maximal de quantité de mouvement
`7,79×10⁻¹⁶ kg·m/s`, `J=det(F)`, aucune particule en contact direct,
aucun gain positif d'énergie cinétique **de la grille dû à la projection**.
Le plus grand écart de divergence cellulaire mesuré est
`1,13×10⁻⁷ s⁻¹`, huit itérations CG au plus. La différence des ratios
finaux entre les deux pas atteint `0,796 point` : convergence en temps
et résolution spatiale restent à établir.

Les cellules exclues du masque portent jusqu'à **14,7 %** de la masse
cellulaire du cas à huit particules ; la faible erreur de `ΣV₀J` ici ne
qualifie donc pas une surface continue, une projection exhaustive ni une
pression correcte au rebord. Le prototype ne contient pas le plateau,
les corps, les émetteurs, les vagues longues, ni le coût GPU. Il ne
remplace ni le backend v2 ni la comparaison MPM/PBF de G-SOLVER.

Oracle Portly `tmp_6828d39a` (`1,5 ms`) et `tmp_23bad2b0` (`0,75 ms`),
codes 0 ; bruts locaux ignorés
`output/rf23-volume-cause-projected-{1500us,750us}.json`.
[Tests ciblés](../../../tests/mpmNodalProjection3d.test.ts) `tmp_a30a8927`,
code 0 : suppression d'un mode divergent avec impulsion/énergie fermées,
réaction de paroi sur les mêmes nœuds et amélioration du volume sur
400 pas ; sept tests 2D précédents également verts.

**Revue avant portage GPU :** mesurer masque et convergence selon `dx`,
population et pas ; définir les seuils RF-20 avant qualification ; traiter
explicitement le flux au rebord entre canaux et la réaction du plateau ;
vérifier pression/volume/impulsion/énergie sur les états acceptés à chaque
sous-pas. Ce prototype conclut uniquement que la projection nodale 3D
réduit la dérive de volume dans le cas borné. RF-20/23/31, G-SOLVER,
G-RENDER et G0 restent ouverts.
L0 `tmp_e2dbd1d1`, code 0 : lint/typage/build, 1 738 tests/229 fichiers,
paramètres exacts, 2 685 liens sans nouveau cassé, diff propre et roadmap
à 120 lignes.
