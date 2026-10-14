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

**Correction du 14 octobre :** les premières campagnes semaient seulement des cellules entières ; il manquait environ
6 % des particules près des parois, ce qui gonflait le « tassement initial » de **tous** les candidats (−8,5 % annoncé
pour AP). Semis corrigé, comparaison refaite (`output/spike-final.json`) ; la densité intérieure (particules par cellule
loin des parois et de la surface, 8 au repos) départage désormais la vraie compression.

| Candidat | Coût / pas 1/120 s | Repos : vitesse p99 | Repos : tassement / dérive (10 s) | Densité intérieure au repos | Ballottement : erreur de période | Amplitude 2e moitié / 1re | Rupture : écart max (T ≤ 2,5) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| MLS c = 10 | 56,8 ms | 39 cm/s | +2,0 % / 1,2 % | 0,95 | 4,1 % | 0,74 | 7,7 % |
| PB 2 × 5 (réglages EA) | 6,9 ms | 4,7 cm/s | −16 % / 0,7 % | **1,17** (comprimé) | 9,5 % | 0,53 | 17 % |
| PB 4 × 5, volume grille | 14,4 ms | 2,3 cm/s | −7,7 % / 0,3 % | 1,03 (fond à 1,20) | 8,7 % | 0,36 | 8,2 % |
| **AP 2 × 40, ghost fluid** | **5,1 ms** | **≈ 0** | **−0,7 % / 0,34 %** | **0,95 ; profil 7,98 partout** | 12 % | 0,41 | 11 % |

Repos de 60 s (campagne antérieure, même conclusion) : AP dérive de 0,61 %, PB 4 × 5 de 0,76 % avec 2,3 cm/s
d'agitation. À 16 k particules, les coûts sont de 9,3 ms (MLS c = 10), 1,6 ms (PB 2 × 5) et 1,5 ms (AP). Aucune erreur
GPU ni position non finie ; la variable interne J diverge dans les gerbes de la variante PB à sur-relaxation 3, sans
effet sur les positions.

Essais d'AP écartés : correction de volume par comptage (fait gonfler l'eau), correction symétrique sur densité de
faces (inutile : la densité est déjà juste, elle comprime), mélange FLIP 0,9 (moins d'amortissement, 0,79, mais
particules tassées en surface et agitation au repos de 2 cm/s).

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
3. **AP : le meilleur socle.** C'est le plus rapide (1,4 à 3× PB, 11× MLS), l'eau est vraiment
   immobile au repos, son volume est exact (profil de densité uniforme) et la dérive sur 60 s tient le critère
   du plan (≤ 1 %). La pression est
   résolue sur la grille, peu coûteuse, et non sur les particules.

## Ce qui reste à faire (V2-10 et V2-11), avec des techniques connues

| Écart d'AP | Piste |
| --- | --- |
| Dérive de volume à long terme (0,3–0,6 %) | Surveiller en V2-11 ; une correction de densité ne s'impose pas à ce stade (artefact de semis corrigé) |
| Ballottement amorti, période à +12 % pour une amplitude d'une cellule | Priorité de V2-11 : FLIP modéré avec séparation des particules en surface, rayon du ghost fluid, test à amplitude ≥ 2 cellules |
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
