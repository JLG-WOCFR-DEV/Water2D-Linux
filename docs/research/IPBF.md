# IPBF 3D expérimental

Water2D possède deux solveurs de densité 3D distincts : le PBF historique reste
le défaut, tandis que `?mode=3d&ipbf` active l'Implicit Position-Based Fluids
(IPBF) de Diaz et al. avec son amortissement artificiel. Le CLI reproductible
utilise `--ipbf`; `--ipbf-no-damping` ne sert qu'au diagnostic.

Source primaire : [Diaz et al., *Implicit Position-Based Fluids*, SIGGRAPH Asia
2025](https://graphics.cs.utah.edu/research/projects/ipbf/ipbf.pdf),
[DOI 10.1145/3757377.3764005](https://doi.org/10.1145/3757377.3764005).

## Contrat numérique

Pour chaque particule `i`, une itération minimise l'énergie locale de toutes les
contraintes de densité que son déplacement influence :

```text
C_j(x)   = max(rho_j / rho0 - 1, 0)
Psi_i(x) = 1/2 sum_{j in P_i} C_j(x)^2
H_i dx_i = -grad(Psi_i)
x_i      = x_i + 1/2 dx_i
```

Le gradient et la Hessienne proviennent du même noyau poly6 que la densité. Pour
`W(d)=K(h²-|d|²)³`, Water2D évalue analytiquement :

```text
grad(W) = -6 K (h²-|d|²)² d
Hess(W) = 24 K (h²-|d|²) d dᵀ - 6 K (h²-|d|²)² I
```

Chaque terme exact de Hessienne est `g gᵀ + C Hess(C)`. Comme dans la section
3.5 de l'article, le second terme potentiellement indéfini devient une diagonale
positive dont chaque coefficient est la norme de la colonne correspondante.
Une régularisation `1e-6 I` protège l'inversion symétrique 3×3. Les trois passes
GPU sont séparées du PBF : `ipbfConstraint`, `ipbfNewton`, `ipbfApply`.

Le solveur principal utilise la compliance `alpha=0`, choix retenu dans la
majorité des résultats de l'article. À la dernière itération, une seconde
solution plus souple (`alpha*=1/1000`) est calculée depuis le même état. Les
équations 16–18 comparent son énergie cinétique à la solution raide et retirent
uniquement l'excès; `beta=60` comme dans l'article. La prédiction inertielle
initialise toujours les positions avant le solveur.

## Validation GTX 1070 / Chromium 151

Les mesures viennent d'une vraie fenêtre `/usr/bin/chromium --headed`, à 6 000
particules, `dt=1/120`, trois itérations et 10 000 pas par scène. Le PBF et l'IPBF
utilisent le même domaine, le même noyau, la même cible `rhoScale=1` et le même
budget d'itérations.

| Scène | PBF cœur p95 | IPBF cœur p95 | Baisse | Runtime PBF → IPBF |
| --- | ---: | ---: | ---: | ---: |
| Repos | 22,018 % | 6,106 % | 72,27 % | 9,756 → 9,878 s |
| Dam-break | 22,281 % | 2,695 % | 87,91 % | 9,703 → 9,898 s |
| Rotation | 22,073 % | 5,891 % | 73,31 % | 9,728 → 9,848 s |
| Impact | 22,004 % | 6,095 % | 72,30 % | 9,782 → 10,044 s |

Les 4/4 scènes conservent exactement 6 000 particules et 24 576 000 unités de
volume, sans valeur non finie ni sortie du domaine. Sur les 40 000 pas, la baisse
moyenne pondérée de l'erreur intérieure p95 est de 76,48 % et le runtime cumulé
passe de 38,970 à 39,668 s (+1,79 %).

Le résidu signé intérieur final passe d'environ +22 % en PBF à −1,6…−1,8 %.
L'énergie finale vaut 1,7–4,6 % du pic selon la scène; la scène au repos passe le
nouveau seuil de 10 %. Sans damping, elle garde plus de 10 % et le benchmark
échoue explicitement au lieu de déclarer seulement « valeurs finies ».

Rapports :

- `benchmarks/gtx1070-chromium151-gpu-longrun-pbf-ab-v1-2026-09-01.json` — PBF jumeau.
- `benchmarks/gtx1070-chromium151-gpu-longrun-ipbf-final-v2-2026-09-01.json` — IPBF amorti retenu.
- `benchmarks/gtx1070-chromium151-gpu-longrun-ipbf-v1-2026-09-01.json` — V1 non amortie, conservée comme diagnostic rejeté.
- `benchmarks/gtx1070-chromium151-gpu-longrun-ipbf-interior-damped-v3-2026-09-01.json` — contrainte signée dans le cœur, option de recherche.
- `benchmarks/gtx1070-chromium151-ipbf-impact-preview-2026-09-01.{json,png}` — contrôle visuel.

## Traction V10 : variante cœur signé rejetée

L'article précise que la densité décroît naturellement vers zéro à la surface
libre et que la contrainte est clampée à zéro pour éviter l'agrégation causée
par une pression négative; ce clamp est utilisé dans tous ses tests. La V10
éprouve donc explicitement l'écart `?ipbfinterior`, sans modifier le défaut.

Le scénario isole un cube libre de 16³ = 4 096 particules, étiré de 20 % en X,
avec espacement au repos 16, `dt=1/120`, 240 pas, trois itérations et gravité,
vorticité, cohésion et vitesse initiale nulles. Toute réaction vient ainsi du
solveur de densité. Soixante-neuf checkpoints mesurent déformation, réaction
spécifique, énergie, vitesse, densité intérieure et distribution des plus
proches voisins. Les trois variantes sont rejouées trois fois dans le même
`/usr/bin/chromium` 151 visible sur GTX 1070.

| Variante, 3 runs | Valides | Déformation finale p50 | Énergie cinétique pic / particule | Agrégation sévère p95 | Plus proche voisin min | Vitesse max p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| PBF témoin | 3/3 | 18,515 % | 3 048,906 | 39,063 % | 5,451 | 237,353 |
| IPBF clampé | 3/3 | 20,000 % | 0 | 0 % | 16,000 | 0 |
| IPBF cœur signé | 1/3 | 29,189 % | 12 384,274 | 49,722 % | 1,358 | 1 993,832 |

Le cœur signé réduit bien l'erreur de densité finale de 82,93 % face au témoin
clampé, mais ce gain est physiquement inutilisable : deux runs sortent du
domaine, l'énergie atteint 4,06× le PBF, la vitesse 8,40×, 75,7 % des particules
ont un voisin à moins de 0,8 espacement et le p05 des distances tombe à
1,36–1,75. La vitesse maximale (CV 50,05 %) et ce p05 (CV 10,44 %) ne sont pas
répétables à 5 %. Le gate V10 recommande donc `keep-density-clamp`; le défaut
IPBF reste conforme au clamp de l'article et `?ipbfinterior` demeure un cas de
recherche explicitement rejeté.

Rapports :

- `benchmarks/gtx1070-chromium151-traction-pbf-v10-2026-09-01.json`.
- `benchmarks/gtx1070-chromium151-traction-ipbf-clamped-v10-2026-09-01.json`.
- `benchmarks/gtx1070-chromium151-traction-ipbf-interior-v10-2026-09-01.json`.
- `benchmarks/gtx1070-chromium151-ipbf-traction-ab-v10-2026-09-01.json` — décision et seuils.

## Écarts assumés et suite

- Le mode est 3D et opt-in; l'interface produit reste PBF par défaut.
- `?ipbfnodamping` permet l'A/B non amorti, mais échoue au critère de repos.
- `?ipbfinterior` conserve la contrainte signée pour les particules ayant au
  moins 18 voisins. Elle atteint −84,87 % d'erreur sur les quatre long-runs,
  mais la traction V10 la rejette pour instabilité, agrégation et sorties du
  domaine; elle n'est pas candidate au défaut.
- Une correction est bornée à 0,45 espacement, car Water2D ne reconstruit pas le
  voisinage entre deux itérations du même pas.
- La suite doit qualifier AMD/Intel/Apple et mesurer plusieurs nombres
  d'itérations. Le cœur signé ne sera reconsidéré qu'avec un traitement de
  traction différent passant intégralement le gate V10.
- Au commit Jean Timex audité `9daf3ae`, `jeantimex/fluid` couvre SPH explicite,
  PIC/FLIP et APIC, mais pas ce Newton local IPBF. Une comparaison de vitesse
  reste invalide tant que les deux dépôts n'exécutent pas le même solveur et la
  même scène. Le protocole V3 aligne maintenant Chromium, Pascal, viewport,
  2 860 particules, état initial, unités, bac, `dt` et noyau de densité en 2D.
  Il publie les temps solveur hors rendu et les erreurs cœur/surface, mais garde
  `speedRatio:null` et `throughputRatio:null` : les équations PBF/SPH et leurs
  budgets restent différents. La V4 ajoute 30 fenêtres établies et les
  timestamps par passe des deux côtés : CV 4,09 % Water2D et 1,87 % Jean, donc
  le seuil de 5 % est atteint sans fabriquer de ratio global. La V6 exploite ce
  profil uniquement côté Water2D : 27→21 passes et −14,45 % sur le p50 solveur,
  avec une parité d'un pas dans la non-répétabilité Float32 legacy. Cela ne
  transforme toujours pas le débit PBF en comparaison de vitesse avec le SPH.
  La V7 verrouille ensuite le PBF à 3/2 itérations : deux gagne 15,77 % p95 mur,
  mais dégrade de 38,69/8,61 points la densité cœur/surface et reste rejeté. Le
  défaut PBF comme les comparaisons IPBF conservent donc trois itérations fixes.
  Son SPH 2D utilise une pression EOS signée
  `(density-targetDensity)*pressureMultiplier`, complétée d'une near-pressure
  positive; ses voies APIC/FLIP corrigent la surcompression et projettent un
  champ de pression à surface libre. Ce sont des modèles utiles à auditer, mais
  aucun ne fournit au commit étudié un benchmark de traction homologue à la V10.
