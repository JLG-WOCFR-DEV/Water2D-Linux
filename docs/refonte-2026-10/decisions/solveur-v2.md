# Décision V2-04 — cœur du solveur liquide

14 octobre 2026 · Claude · Apple M4 / Metal, Chrome (Playwright), dépôt `refonte/v2`.
Banc : [`liquid/spike/`](../../../src/next/liquid/spike/), page [`dev/mpmSpike.html`](../../../src/next/dev/mpmSpike.html),
lanceur `scripts/liquid-spike.mjs` (sous verrou GPU). Bruts dans `output/spike-*.json` (non suivis).

## Décision

**Le backend produit (V2-10) sera un APIC sur grille décalée (MAC) avec projection de pression
incompressible et surface libre en « ghost fluid »**, et non un MPM explicite ni un PB-MPM.
C'est toujours une méthode hybride particules/grille. Elle garde le transport APIC, le couplage
des corps par la grille et l'extension aux matériaux, mais tient l'incompressibilité par une
résolution de pression plutôt que par une raideur.

## Ce qui a été comparé

Même harnais 3D pour les trois candidats : mêmes scènes SI, même grille cell-centrée, mêmes
atomiques entières en virgule fixe, aucune optimisation par tuiles. Le tuilage en mémoire
partagée d'EA profiterait à chacun d'eux.

| Candidat | Principe | Pas de temps |
| --- | --- | --- |
| **MLS** | MLS-MPM explicite, liquide faiblement compressible (Tait γ = 7), c = 10 ou 20 m/s | CFL acoustique : 17 à 67 sous-pas par 1/120 s |
| **PB** | PB-MPM (Lewin 2024) porté en 3D d'après le code 2D d'EA (BSD-3), contrainte de volume liquide | 2 ou 4 sous-pas × 5 à 10 itérations |
| **AP** | APIC + MAC + projection de pression (Gauss-Seidel rouge-noir SOR ω = 1,6, 40 balayages, démarrage à chaud) + ghost fluid sur distance aux particules | 2 sous-pas (CFL de vitesse) |

Scènes : bac 0,4 × 0,3 × 0,1 m ; repos (10 cm d'eau), ballottement (mode 1, amplitude 1 cm),
rupture de barrage (colonne 0,1 × 0,2 m). Références : période linéaire ω² = g k tanh(k h) ;
front de Martin & Moyce 1952 (table secondaire, à recouper). 8 particules par cellule.

## Résultats à environ 64 k particules (dx ≈ 6 à 8 mm)

| Candidat | Coût / pas 1/120 s | Repos : vitesse p99 | Repos : dérive après tassement | Tassement initial | Ballottement : erreur de période | Amplitude 2e moitié / 1re | Rupture : écart max (T ≤ 2,5) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| MLS c = 10 | 52,6 ms | 34 cm/s | 1,3 % (10 s) | −4,4 % | 6,4 % | 0,77 | 7,7 % |
| MLS c = 20 | 102 ms | 23 cm/s | 1,8 % (10 s) | −3,1 % | 2,0 % | 0,90 | 6,9 % |
| PB 2 × 5 (réglages EA) | 7,3 ms | 4,7 cm/s | 2,6 % (10 s) | −21 % | 13 % | 0,51 | 17 % |
| PB 4 × 5, volume grille | 13,6 ms | 2,3 cm/s | 0,76 % (60 s) | −12 % | 11 % | 0,35 | 8,1 % |
| PB 2 × 8, relax. 3, volume grille | 12,5 ms | 5,3 cm/s | 0,6 % (10 s) | −13 % | 12 % | 0,33 | 8,4 % |
| **AP 2 × 40, ghost fluid** | **4,1 ms** | **1,1 mm/s à 10 s ; < 1 mm/s à 60 s** | **0,61 % (60 s)** | −8,5 % | 12 % | 0,53 | 11 % |

À 16 k particules (dx ≈ 10 à 12 mm), les coûts sont de 9,3 ms (MLS c = 10), 1,6 ms (PB 2 × 5) et
1,5 ms (AP). Aucune erreur GPU ni position non finie dans les campagnes retenues ; la variable interne J diverge dans les gerbes de la variante PB à sur-relaxation 3, sans effet sur les positions.

## Pourquoi

1. **MLS explicite : trop cher et bruité.** La vitesse du son impose 34 à 67 sous-pas à 64 k ;
   il faudrait un gain de 6 à 12× pour tenir le temps réel. Au repos, l'eau s'agite à 20–35 cm/s,
   ce qui donnerait visuellement une eau qui « bout ». Ses ondes sont en revanche les meilleures
   (peu amorties).
2. **PB-MPM : perte de volume structurelle en 3D profond.** La compression d'équilibre croît
   avec g·dt²·profondeur/dx et les itérations locales propagent mal la pression hydrostatique
   sur une quinzaine de cellules : 12 à 23 % de hauteur perdue. Ni la reprise de volume par la
   grille, ni plus d'itérations, ni plus de sous-pas ne passent sous 10 %. Une sur-relaxation
   de 5 diverge. Le dépôt d'EA est en 2D avec des colonnes peu profondes : ce cas n'y apparaît pas.
3. **AP : le meilleur socle.** C'est le plus rapide (2× PB, 13 à 25× MLS), l'eau est vraiment
   immobile au repos et la dérive sur 60 s tient le critère du plan (≤ 1 %). La pression est
   résolue sur la grille, peu coûteuse, et non sur les particules.

## Ce qui reste à faire (V2-10 et V2-11), avec des techniques connues

| Écart d'AP | Piste |
| --- | --- |
| Tassement initial de 8,5 % (une cellule) | Correction de volume à partir d'une densité lissée sur la grille (type Kugelstadt et al.), symétrique ; ma correction par comptage de particules fait **gonfler** l'eau et doit être abandonnée |
| Ballottement amorti, période à +12 % pour une amplitude d'une cellule | Mélange FLIP/APIC (0,95–0,99) pour réduire la dissipation, ghost fluid d'ordre supérieur, test à amplitude ≥ 2 cellules |
| Front de rupture à 11 % | Mêmes leviers ; vérifier le frottement aux parois et le ghost fluid du sol |
| Coût de P2G (81 points × 2 atomiques par particule) | Tri par cellule et tuiles en mémoire partagée (idée d'EA), compteur de cellule fusionné |

## Conséquences pour le plan

- **V2-10/V2-11** : réalisation d'AP sous `SimBackendV2`, en partant de ce banc.
- **V2-12 (corps)** : couplage par vitesses imposées sur les faces solides (projection variationnelle
  ou faces coupées) ; la flottaison reste émergente par la pression.
- **V2-30 à V2-34 (matières)** : plus simples sur une grille MAC que prévu en MPM. La tension de
  surface devient un saut de pression dans le ghost fluid (courbure de φ). L'huile et l'eau
  passent par une projection à densité variable. La viscosité devient un solveur implicite sur
  les faces.
- **V2-43** : sable, matériaux élastoplastiques et liquides non newtoniens demanderont un terme de
  contrainte MPM ajouté à APIC. C'est possible, mais il faudra le prototyper : risque noté.

## Limites de cette décision

Un seul GPU (Apple M4). Coûts mesurés à l'horloge murale par lots, sans requêtes d'horodatage.
Scènes courtes, sauf le repos de 60 s. Les références de rupture de barrage viennent d'une table
secondaire. Implémentations de recherche non optimisées : les rapports de coût, et non les valeurs
absolues, fondent la décision. Aucune qualification produit.
