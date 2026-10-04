# Oracle APIC/FLIP 2D — contrat, état de l'art et qualification V16

## Statut

La V16 livre un **oracle CPU Float64 isolé** pour APIC, PIC et FLIP 2D, quatre
scènes déterministes et un gate navigateur reproductible. L'APIC est qualifié
comme oracle expérimental sur NVIDIA Pascal; PIC et FLIP restent des variantes
expérimentales. Aucun des trois n'est branché dans la boucle produit ni présenté
comme un remplaçant plus rapide du PBF WebGPU.

Décision de chaque matrice canonique du 1er septembre 2026 :
`keep-apic-oracle-and-pic-flip-experimental`. Les 24 portes passent dans le vrai
`/usr/bin/chromium` 151 visible sur GTX 1070, avec 3 runs et 30 fenêtres mesurées
par run pour chacun des trois transferts. Le dam-break V12, le repos V13, la
rotation V14 et l'impact V15 sont qualifiés sur toute la matrice. Un gate de
suite verrouille en plus les quatre contrats, 36 runs, 1 080 fenêtres candidates,
36 audits de transfert et 96/96 portes de matrice dans le même environnement.
La campagne continue V16 ajoute 12 trajectoires de 10 000 pas, 492 checkpoints
et 12 captures. Ses 16/16 portes passent; la décision est
`defer-webgpu-port-keep-apic-oracle`.

## État de l'art et référence Jean Timex

L'article [Affine Particle-In-Cell](https://dl.acm.org/doi/10.1145/2766996)
(Jiang et al., SIGGRAPH 2015) part du compromis classique : PIC filtre bien les
hautes fréquences mais dissipe, FLIP conserve mieux le mouvement mais peut
accumuler du bruit. APIC transporte en plus une matrice de vitesse affine locale
par particule. Ses transferts particules ↔ grille préservent les champs affines
et, sous les hypothèses du schéma, la quantité de mouvement linéaire et le
moment angulaire. C'est le contrat testé ici; le document auteur est également
[disponible en PDF](https://www.andyselle.com/papers/24/apic.pdf).

La référence open source est verrouillée au commit
[`jeantimex/fluid@9daf3ae`](https://github.com/jeantimex/fluid/tree/9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f),
notamment son
[`FlipFluid.ts`](https://github.com/jeantimex/fluid/blob/9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f/src/flip/2d/apic/fluid/FlipFluid.ts).
Jean Timex fournit une implémentation interactive Float32 complète : grille MAC,
splat affine P→G, projection de pression, reconstruction affine G→P, séparation
des particules et compensation de dérive. Sa démo utilise par défaut 60
itérations de pression, 3 itérations de séparation et une sur-relaxation de 1,7.
Le commit audité n'expose toutefois ni runner APIC homologué, ni invariant de
moment angulaire automatisé, ni distribution de 30 fenêtres.

| Point | Jean Timex APIC 2D | Oracle Water2D V16 | PBF Water2D produit |
| --- | --- | --- | --- |
| Représentation | Particules Float32 + grille MAC | Particules Float64 + grille MAC | Particules Float32, contraintes de densité PBF |
| Transfert | APIC P→G/G→P | APIC, PIC ou FLIP; quatre matrices de scène qualifiées | Sans grille de vitesse MAC |
| Pression | Projection itérative, 60 par défaut | Projection itérative, 60 dans V16 | 3 corrections PBF/Jacobi |
| Séparation | 3 itérations par défaut | 2 dans V16 après A/B local | Répulsion par contrainte de densité |
| Preuve publiée | Démo et checklist manuelle | Audits + 4 matrices 3×30 + 12 long-runs 10 k + captures | Long-runs, profil GPU et protocole croisé |
| Statut | Démo interactive | Oracle de recherche isolé | Chemin produit WebGPU |

Cette comparaison valide la structure de l'oracle; elle ne transforme pas Jean,
APIC et PBF en solveurs de coût équivalent. Aucun ratio de vitesse, débit ou
« qualité globale » n'est calculé entre eux.

## Contrat numérique

L'oracle est implémenté dans `src/apicFlip2d.ts`; son adaptateur à la scène
commune se trouve dans `src/apicBenchmark2d.ts`.

À chaque pas :

1. Euler semi-implicite applique gravité et amortissement, puis avance les
   particules.
2. Une séparation lagrangienne sur hash spatial résout les recouvrements.
3. Le transfert P→G dépose masse et vitesse sur les faces décalées `u` et `v`.
   En APIC, la vitesse locale vaut `vₚ + Cₚ(xᵢ − xₚ)`.
4. Les cellules fluide/air/solide et la densité de cellule sont reconstruites.
5. Deux couches de faces invalides sont extrapolées; les parois imposent la
   vitesse normale nulle.
6. Une projection de pression SOR réduit la divergence, avec compensation de
   dérive optionnelle.
7. Les faces sont ré-extrapolées et les vitesses retournent aux particules :
   interpolation PIC, incrément FLIP mélangé, ou vitesse + matrice affine APIC.

Le bac est fermé sur les côtés et au fond mais ouvert en haut. Une particule qui
dépasse le domaine auxiliaire de la grille continue en vol libre; elle n'est pas
rabattue sur une paroi numérique invisible. Elle reste comptée dans la masse et
dans `escapedOpenTop`, mais ne participe plus aux transferts tant qu'elle est
hors grille.

La scène canonique reprend exactement le dam-break homologué V3 : 2 860
particules, grille initiale 65×44, `dt=1/120`, gravité 12, rayon de noyau et
domaine communs, 60 pas de chauffe et 240 pas mesurés. Chaque fenêtre repart du
même état; deux fenêtres complètes sont écartées avant les 30 mesures d'un run.

La V15 couvre quatre états de même population : bac au repos, bloc en rotation
rigide (`ω=0,08`, sans gravité) et impact d'un slug vertical dans un bassin. Les
quatre générateurs sont déterministes et testés pour la finitude, le domaine,
le compte et leur signature cinématique. Les previews APIC réels donnent zéro
sortie côté/fond et zéro éjection au repos, en rotation et à l'impact. Les quatre
scènes sont désormais qualifiées 3×30 multi-mode.

Paramètres APIC qualifiés :

| Paramètre | Valeur |
| --- | ---: |
| Transfert | APIC |
| Pression | 60 itérations, SOR 1,7 |
| Séparation | 2 itérations |
| Compensation de dérive | 0 |
| Amortissement | 1 |
| Pas | 1/120 s |

## Portes V15–V16

Le gate exige notamment :

- `/usr/bin/chromium` visible, adaptateur matériel identifié et même contexte
  navigateur pour le PBF et l'oracle;
- clone Jean propre et commit enregistré;
- 3 runs × 30 fenêtres pour les deux variantes, état initial identique à
  `1e-5`, aucune valeur non finie, masse exacte et aucune sortie latérale/basse;
- audit P→G→P→G sur une grille affine intérieure commune : moment linéaire
  relatif ≤ `1e-8` pour les trois modes; APIC conserve moment angulaire et
  énergie à `1e-8`; PIC accepte au plus 1 % d'erreur angulaire et 2 % de perte
  d'énergie; FLIP hybride, 0,5 % et 1 %;
- pour les matrices courtes, divergence APIC moyenne ≤ `0,02`, maximum ≤ `0,1`,
  vitesse ≤ `50` et moins de 20 % de particules au-dessus de l'ouverture;
- erreur de densité absolue p95 de chaque transfert ≤ 50 % au total, 45 % au
  cœur et 45 % à la surface, avec au moins une particule de cœur;
- aucune traversée latérale/basse et dépassement brut de paroi ≤ 0,25 espacement;
- CV du temps solveur ≤ 5 %, captures non uniformes et ratios inter-solveurs
  forcés à `null`.
- pour V16, 10 000 pas strictement croissants par profil, ratio d'énergie
  mécanique maximal ≤ `1,05`, divergence moyenne/maximale ≤ `0,02/0,12`,
  vorticité moyenne/maximale ≤ `10/50`, énergie de bruit FLIP ≤ `1` et bruit
  APIC/PIC ≤ `1e-12`; rotation longue fermée, autres budgets d'ouverture
  inchangés.

## Résultats canoniques V12 — GTX 1070 / Chromium 151

Rapport :
`benchmarks/gtx1070-chromium151-apic-pic-flip-matrix-v12-2026-09-01.json` (archive locale absente : `../../benchmarks/gtx1070-chromium151-apic-pic-flip-matrix-v12-2026-09-01.json`).

| Mesure absolue, 90 fenêtres par mode | APIC | PIC | FLIP hybride 95 % |
| --- | ---: | ---: | ---: |
| Temps de 240 pas, p50 | 2 900,550 ms | 2 930,650 ms | 3 038,550 ms |
| Temps de 240 pas, p95 | 2 925,770 ms | 2 981,805 ms | 3 071,850 ms |
| CV timing | 0,621 % | 0,883 % | 0,904 % |
| Erreur densité cœur, p95 | 11,862 % | 13,112 % | 19,993 % |
| Erreur densité surface, p95 | 37,153 % | 22,465 % | 34,306 % |
| Éjections par l'ouverture | 114 | 0 | 86 |
| Vitesse maximale | 13,304 | 3,304 | 9,766 |
| Divergence moyenne / maximale | 0,003423 / 0,024960 | 0,006412 / 0,039815 | 0,003783 / 0,025617 |
| Sorties côté/fond / dépassement brut | 0 / 0 | 0 / 0 | 0 / 0 |

Ces temps restent des valeurs absolues d'oracle CPU Float64. Le PBF WebGPU de
chaque rapport sert de témoin d'état et de rendu; aucun ratio de vitesse, débit
ou qualité PBF↔grille n'est calculé. La V12 a également révélé puis corrigé une
rare traversée Float32 des parois PBF : `kFinalize` impose désormais en dernier
recours les côtés et le fond, tout en conservant le haut ouvert.

L'audit de transfert, identique sur les trois runs de chaque mode, donne :

| Mode | Quantité de mouvement linéaire | Moment angulaire | Dérive d'énergie |
| --- | ---: | ---: | ---: |
| APIC | `1,8669e-13` | `0` | `0` |
| PIC | `2,3122e-12` | `1,7355e-3` | `−3,4030e-3` |
| FLIP 95 % | `9,0065e-12` | `8,6774e-5` | `−1,7105e-4` |

La signature correspond au compromis de l'état de l'art et à la structure Jean
Timex : PIC dissipe le plus, FLIP hybride garde davantage de mouvement, APIC
préserve exactement le champ affine de l'audit. Les captures montrent les trois
régimes, sans constituer une preuve de supériorité globale d'un solveur.

## Résultats canoniques V13 — repos

Rapport :
`benchmarks/gtx1070-chromium151-apic-pic-flip-rest-matrix-v13-2026-09-01.json` (archive locale absente : `../../benchmarks/gtx1070-chromium151-apic-pic-flip-rest-matrix-v13-2026-09-01.json`).

Le contrat de repos exige zéro éjection pour le PBF et les trois candidats. Les
9/9 runs, 270/270 fenêtres candidates et 24/24 portes passent dans Chromium 151
visible sur GTX 1070.

| Mesure absolue, 90 fenêtres par mode | APIC | PIC | FLIP hybride 95 % |
| --- | ---: | ---: | ---: |
| Temps de 240 pas, p50 | 2 754,900 ms | 2 799,500 ms | 2 912,000 ms |
| Temps de 240 pas, p95 | 2 787,595 ms | 2 930,090 ms | 2 982,565 ms |
| CV timing | 0,543 % | 1,769 % | 1,409 % |
| Erreur densité cœur, p95 | 4,117 % | 3,416 % | 4,034 % |
| Erreur densité surface, p95 | 22,750 % | 23,109 % | 22,977 % |
| Vitesse maximale | 0,295 | 0,177 | 0,636 |
| Divergence moyenne / maximale | 0,005332 / 0,037327 | 0,005329 / 0,037340 | 0,005320 / 0,037257 |
| Éjections / sorties / dépassement brut | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

PIC amortit le plus le mouvement résiduel; FLIP en conserve davantage. Les
audits de transfert restent identiques à V12 parce qu'ils utilisent le même
lattice affine intérieur indépendant de la scène. Le gate V13 remplace le
verrou dam-break codé en dur par un contrat signé pour chacune des quatre scènes.

Un arrêt intermittent de Chromium observé pendant la campagne PIC n'a produit
ni coredump, ni OOM, ni reset GPU. Le runner publie désormais navigation, crash,
fermeture et déconnexion, retente le run logique entier et relance Chromium si le
processus est mort, en revérifiant version et adaptateur. La campagne canonique
retenue termine toutefois ses trois runs à la première tentative, sans événement
de cycle de vie.

## Résultats canoniques V14 — rotation

Rapport :
`benchmarks/gtx1070-chromium151-apic-pic-flip-rotation-matrix-v14-2026-09-01.json` (archive locale absente : `../../benchmarks/gtx1070-chromium151-apic-pic-flip-rotation-matrix-v14-2026-09-01.json`).

Le bloc 65×44 démarre en rotation rigide à `ω=0,08` sans gravité. Le contrat
exige zéro éjection pour le PBF et les trois candidats. Les 9/9 runs, 270/270
fenêtres candidates et 24/24 portes passent dans Chromium 151 visible sur GTX
1070; chaque campagne utilise un seul lancement navigateur et aucune reprise.

| Mesure absolue, 90 fenêtres par mode | APIC | PIC | FLIP hybride 95 % |
| --- | ---: | ---: | ---: |
| Temps de 240 pas, p50 | 2 759,550 ms | 2 742,100 ms | 2 896,900 ms |
| Temps de 240 pas, p95 | 2 776,610 ms | 2 804,020 ms | 2 931,120 ms |
| CV timing | 0,391 % | 1,163 % | 0,541 % |
| Erreur densité cœur, p95 | 1,435 % | 0,608 % | 1,477 % |
| Erreur densité surface, p95 | 24,053 % | 23,172 % | 24,405 % |
| Vitesse maximale | 0,557 | 0,272 | 0,547 |
| Divergence moyenne / maximale | 0,000003 / 0,000007 | 0,000001 / 0,000003 | 0,000003 / 0,000008 |
| Éjections / sorties / dépassement brut | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

PIC amortit environ deux fois plus la vitesse finale qu'APIC et FLIP. Les
captures montrent le même bloc cohérent, mais une orientation moins avancée en
PIC. Cette signature renforce la comparaison structurelle avec Jean Timex et le
compromis PIC/FLIP décrit par Jiang, sans créer de ratio runtime inter-projets.

## Résultats canoniques V15 — impact et suite quatre scènes

Rapports :
`benchmarks/gtx1070-chromium151-apic-pic-flip-impact-matrix-v15-2026-09-01.json` (archive locale absente : `../../benchmarks/gtx1070-chromium151-apic-pic-flip-impact-matrix-v15-2026-09-01.json`)
et
`benchmarks/gtx1070-chromium151-apic-pic-flip-four-scene-suite-v15-2026-09-01.json` (archive locale absente : `../../benchmarks/gtx1070-chromium151-apic-pic-flip-four-scene-suite-v15-2026-09-01.json`).

Le slug vertical percute le bassin sous gravité; le contrat ouvert tolère au
plus 2 % d'éjections. Les 9/9 runs, 270/270 fenêtres candidates et 24/24 portes
passent dans Chromium 151 visible sur GTX 1070, au premier essai et sans
événement navigateur. Les trois transferts et leurs témoins PBF mesurent zéro
éjection, zéro sortie côté/fond et zéro dépassement brut.

| Mesure absolue, 90 fenêtres par mode | APIC | PIC | FLIP hybride 95 % |
| --- | ---: | ---: | ---: |
| Temps de 240 pas, p50 | 2 872,500 ms | 2 881,800 ms | 3 004,650 ms |
| Temps de 240 pas, p95 | 2 907,370 ms | 2 904,855 ms | 3 030,730 ms |
| CV timing | 0,629 % | 0,666 % | 0,668 % |
| Erreur densité cœur, p95 | 16,694 % | 18,585 % | 16,928 % |
| Erreur densité surface, p95 | 31,162 % | 23,136 % | 28,777 % |
| Vitesse maximale | 10,005 | 2,372 | 8,802 |
| Divergence moyenne / maximale | 0,006498 / 0,046642 | 0,006164 / 0,041940 | 0,006814 / 0,045695 |
| Éjections / sorties / dépassement brut | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

Les captures finales rendent visible la dissipation PIC : le bassin est bien
plus calme qu'en APIC et FLIP, qui conservent une vague centrale. La suite V15
agrège repos, dam-break, rotation et impact : 4 matrices, 3 modes par scène,
36 runs candidats, au moins 1 080 fenêtres candidates, 36 audits de transfert
et 96/96 portes de matrice. Ses 9 propres portes vérifient aussi l'environnement
Chromium matériel commun, le commit Jean propre, les contrats de scène, la
couverture des métriques absolues et l'absence de ratios artificiels. Verdict :
`keep-apic-oracle-and-pic-flip-experimental-across-four-scenes`.

## Résultats canoniques V16 — 120 000 pas continus

Rapport :
`benchmarks/gtx1070-chromium151-apic-pic-flip-longrun-v16-2026-09-01.json` (archive locale absente : `../../benchmarks/gtx1070-chromium151-apic-pic-flip-longrun-v16-2026-09-01.json`).

Chaque couple scène/transfert part une seule fois de son état déterministe et
avance 10 000 pas sans réinitialisation, avec un checkpoint tous les 250 pas.
Les 12 profils totalisent 120 000 pas, 492 états et 12 captures dans le vrai
Chromium 151 visible sur GTX 1070. Tous terminent au premier essai, sans
événement navigateur, valeur non finie, perte de masse, sortie côté/fond ni
dépassement brut.

| Maximum sur les quatre scènes, sauf mention | APIC | PIC | FLIP hybride 95 % |
| --- | ---: | ---: | ---: |
| Ratio maximal d'énergie mécanique / initiale | 0,984911 | 0,905962 | 0,947219 |
| Énergie finale rotation / initiale | 0,209873 | 0,000009 | 0,013904 |
| Divergence maximale | 0,066649 | 0,052907 | 0,076495 |
| Vorticité de grille maximale | 43,314 | 3,160 | 22,709 |
| Bruit cinétique maximal hors champ PIC lissé | 0 | 0 | 0,333604 |
| Vitesse maximale | 16,447 | 4,028 | 12,346 |
| Éjections maximales à l'ouverture | 105 | 0 | 88 |

Le résidu de bruit compare la vitesse particulaire au champ de grille PIC
lissé du même pas. Il est nul par construction après G→P en APIC/PIC et mesure
la composante conservée propre à FLIP; son maximum de 33,36 % apparaît au repos,
sans injection d'énergie ni divergence associée. Les scènes ouvertes respectent
zéro éjection au repos, 105/2 860 au dam-break et 9/2 860 à l'impact, sous leurs
budgets de 0/20/2 %.

La rotation courte ouverte devient géométriquement impropre à 10 000 pas : le
rectangle a une demi-diagonale supérieure au dégagement vertical et, sans
gravité, les particules sorties ne reviennent pas. V16 versionne donc uniquement
pour ce long-run le contrat `rigid-rotation-closed-top-v2`; les matrices courtes
et la comparaison Jean restent dans le bac ouvert original. Les captures finales
montrent alors la cavité centrifuge APIC/FLIP et le bloc PIC presque figé. Ce
contraste, ajouté au coût séquentiel CPU, conduit à différer le portage WebGPU :
l'oracle est stable et utile comme référence, mais aucun avantage produit n'est
démontré.

## Reproduction

Le clone Jean doit être présent et propre dans `/tmp/jeantimex-fluid` ou fourni
avec `--jean-root`.

```bash
npm run bench:apic -- \
  --scene dam-break --transfer apic \
  --runs 3 --attempts-per-run 2 --solver-windows 30 --settling-windows 2 \
  --output benchmarks/apic.json --screenshots benchmarks/apic \
  --jean-root /tmp/jeantimex-fluid \
  --chromium /usr/bin/chromium --headed

# Rejouer la commande avec --transfer pic puis --transfer flip, puis agréger :
npm run bench:apic-matrix -- \
  benchmarks/apic.json benchmarks/pic.json benchmarks/flip.json \
  benchmarks/apic-pic-flip-matrix.json

# Après création des quatre matrices de scène :
npm run bench:apic-suite -- \
  benchmarks/rest-matrix.json benchmarks/dam-break-matrix.json \
  benchmarks/rotation-matrix.json benchmarks/impact-matrix.json \
  benchmarks/apic-pic-flip-four-scene-suite.json

# Trajectoires continues, rapport sauvegardé après chaque profil :
npm run bench:apic-longrun -- \
  --steps 10000 --checkpoint-stride 250 --resume \
  --jean-root /tmp/jeantimex-fluid \
  --chromium /usr/bin/chromium --headed
```

Le code 0 du runner individuel signifie que les portes APIC strictes passent.
PIC et FLIP sortent volontairement avec un code non nul et une recommandation
expérimentale; c'est le runner de matrice qui applique leurs budgets propres.
`--scene rest|rotation|impact` sélectionne les autres scènes.

## Limites et suite

- Dam-break, repos, rotation et impact possèdent chacun une matrice
  APIC/PIC/FLIP 3×30 complète; le gate global et les 12 long-runs qualifient les
  quatre scènes. La rotation longue emploie explicitement un plafond fermé.
- Le calcul est séquentiel, CPU et Float64. Son temps mesure un oracle de
  référence, pas un candidat WebGPU optimisé.
- La structure de Jean est auditée au commit verrouillé, mais sa démo APIC n'est
  pas encore pilotée sur l'état V16; aucun chiffre runtime Jean APIC n'est donc
  publié.
- La séparation particulaire et la projection sont proches du modèle de Jean,
  pas bit-à-bit identiques. Les paramètres communs ne rendent pas les équations
  PBF et APIC interchangeables.

La décision Terra V16 est de **différer le portage WebGPU** et de conserver
l'oracle Float64 comme référence différentielle. Une réouverture exige désormais
un besoin produit mesuré et un candidat GPU passant les mêmes 120 000 pas,
l'audit affine et les quatre matrices courtes sur plusieurs familles de GPU.
