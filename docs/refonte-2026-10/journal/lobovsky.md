# Rupture de barrage contre un mur : banc Lobovský (10 décembre 2026)

Demande de l'utilisateur, après une vidéo de FLIP en C++ (cybrdelic, une colonne qui s'effondre, frappe la paroi du fond,
y monte et retombe en rouleau) : mesurer ce que notre banc Martin & Moyce ne voit pas, le choc contre le mur, la montée et
la retombée. Banc seulement : aucune expérience, aucun changement du solveur ni de l'interface.

**État fusionné (10 décembre au soir, décision de l'utilisateur).** La piste du free-slip est close. Le tronc ne garde que
le banc (`scenario=lobovsky`, scène `lobovsky-300`, `bulkTStar`), le lissage d'affichage de la sonde de pression et
`decay&stirSeed=` (juger le retour au repos sur plusieurs brassages). Le solveur est inchangé : les interrupteurs décrits
plus bas (`slip`, `alignTank`, `wallDensity`, `shiftAfter`, `surfaceCut`, `gain`, `maxShift`, `surfaceTol`, `hysteresis`,
`surfaceRef`, `surfaceOffset`, `wallAware`, `pressureDensity`) et les diagnostics `profile=1` (profil et recensement du
volume) ne sont plus dans le code. Ils restent au tag `lobovsky-experiments` (d36b5205) pour qui voudrait rouvrir la
piste. À noter pour plus tard (après O1), sujet séparé : la correction de densité portée par la pression sur les parois
actuelles (−20 % par quantum, bac plus calme sur quatre brassages, mais ~4,5 % de tassement sous fortes poussées ; à
vérifier sur la flottaison et la sonde de pression).

## La référence

Lobovský, Botia-Vera, Castellana, Mas-Soler et Souto-Iglesias, *Experimental investigation of dynamic pressure loads
during dam break*, Journal of Fluids and Structures 48, 2014, pp. 407–434, [doi](https://doi.org/10.1016/j.jfluidstructs.2014.03.009),
préprint [arXiv:1308.0115](https://arxiv.org/abs/1308.0115) (lu le 10 décembre 2026). Cent essais par hauteur d'eau.
Valeurs relues sur le PDF :

- **Bac** (Fig. 3 p. 7) : 1610 × 600 × 150 mm ; réservoir B = 600 mm ; de la vanne au mur A = 1010 mm (vanne de 10 mm
  comprise) ; ici H = 300 mm.
- **Capteurs** sur le mur d'impact (Fig. 3, §2.5.2) : axe central à 3, 15, 30 et 80 mm du fond (1 à 4), 2L à 15 mm et
  37,5 mm hors de l'axe ; 4,2 mm de diamètre utile.
- **Pics de pression**, tableau 2 p. 23 (médiane, 2,5 % et 97,5 %, en mbar) : 91,44 [75,06 ; 130,98],
  57,49 [53,26 ; 63,31], 43,76 [39,79 ; 49,62], 30,15 [24,18 ; 36,32], 2L 56,3 [51,23 ; 63,00]. Soit, en P* = P/(ρgH) :
  3,11, 1,96, 1,49, 1,03 et 1,92.
- **Vitesse du front** sur le fond sec pour t* > 1, tableau 1 p. 18 : v/√(gH) = 1,56 (t* = t √(g/H)).
- **Début de l'impact** au capteur 1 : t* = 2,40 à 2,48 pour les cent essais, **lu sur la figure 20** p. 25 (pas de
  tableau). Leur horloge part quand la vanne commence à monter (retrait médian 0,069 s, soit 0,39 t*) ; la nôtre au lâcher
  instantané. Capteur 4 : début vers t* ≈ 2,8 (texte p. 31).
- **Retombée** : une hausse modérée de la pression vers t* ≈ 6, quand le rouleau retombe sur l'eau (texte p. 31,
  figure 17 p. 24 : palier vers 0,6–0,7 P*, saut vers 0,9).

## Le banc

`apicCheck?scenario=lobovsky&counts=…` (`src/next/dev/lobovskyCheck.ts`, scène `lobovskyScene()` dans
`content/scenes/flowScenes.ts`, hors de la liste des expériences). Couvercle fermé à 600 mm (l'expérience est ouverte).

- **Pression au mur** : export de la pression projetée (Pa, f16), colonne de mailles qui touche le mur, bilinéaire en y
  et z sur les seules mailles liquides, comme la sonde. Le budget de particules est ajusté pour que le mur tombe sur un
  plan de la grille (écart mesuré < 2·10⁻⁴ maille) : le centre de maille est alors à dx/2 du mur, où le gradient normal de
  pression s'annule (mur immobile), donc sans extrapolation.
- **Un échantillon par quantum** : le temps de montée du pic au capteur 1 est de 1,5 à 4,5 ms (§5.1.2), sous le quantum
  de 1/120 s ; `quantum=480` échantillonne toutes les 2,1 ms.
- `passed` ne vérifie que l'intégrité (particules conservées, valeurs finies, impact détecté, mur sur la grille). Les
  comparaisons sont rapportées, sans seuil d'acceptation : à fixer avec l'utilisateur.

## Mesuré (GTX 1070, Vulkan, sans fenêtre ; FLIP 0,7/0,5 sauf « Haute »)

Deux passages donnent des séries identiques (pressions et fronts de chaque échantillon). Pics d'impact pris avant t* = 4, pic 4 sur tout l'essai.

| Run | Particules | dx (mm) | Quantum (Hz) | Front v/√(gH) | x/H à t* = 2 | Début capteur 1 (t*) | Pic 1 | Pic 2 | Pic 3 | Pic 4 | Début 3 / 4 (t*) | Capteur 1 : palier → retombée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 131 k | 129 821 | 11,8 | 120 | 1,57 | 2,40 | 2,55 | 1,47 | 1,14 | 0,88 | 0,65 | 2,89 / 3,54 | 0,64 → 0,75 |
| 262 k | 260 506 | 9,4 | 120 | 1,58 | 2,42 | 2,56 | 1,44 | 1,32 | 1,00 | 0,70 | 2,79 / 3,41 | 0,63 → 0,84 |
| 262 k, Haute (FLIP 0,2/0,15) | 260 506 | 9,4 | 60 | 1,56 | 2,40 | 2,68 | 0,99 | 0,90 | 0,75 | 0,69 | 2,96 / 3,79 | 0,67 → 0,75 |
| 131 k | 129 821 | 11,8 | 480 | 1,69 | 2,54 | 2,31 | 1,69 | 1,39 | 1,12 | 0,97 | 2,87 / 3,64 | 0,63 → 0,70 |
| 262 k | 260 506 | 9,4 | 480 | 1,66 | 2,52 | 2,28 | 1,75 | 1,52 | 1,13 | 0,89 | 2,81 / 3,42 | 0,63 → 0,74 |
| **Lobovský** (médiane) | | | | 1,56 | | 2,40–2,48 (vanne comprise) | 3,11 | 1,96 | 1,49 | 1,03 | ≈ 2,5 (fig. 17) / ≈ 2,8 | ≈ 0,6–0,7 → ≈ 0,9 |

« Palier → retombée » : moyenne de P* entre t* = 3,5 et 5,5, puis entre 5,8 et 6,6.

## Ce que ça dit

1. **Le front et le palier sont justes.** Vitesse du front de 1,56 à 1,69 √(gH) pour 1,56 mesuré ; après l'impact,
   le palier de pression au pied du mur (0,63 P*) et la hausse quand le rouleau retombe (moyenne de 0,70 à 0,84 entre
   t* = 5,8 et 6,6) ressemblent à la figure 17.
2. **Le pas de temps freine le front.** À 1/120 s et 1/60 s, le front arrive au mur à t* = 2,55–2,68, plus tard que
   l'expérience alors que notre lâcher est instantané. À 1/480 s, il arrive à 2,28–2,31, avant l'expérience, ce qui
   est attendu sans vanne ni frottement. Au front, l'eau va à environ 2,7 m/s : à 9,4 mm de maille et deux sous-pas
   par quantum de 1/120 s, elle parcourt 1,2 maille par sous-pas. La maille change peu le résultat (131 k contre 262 k) ;
   le pas de temps, beaucoup.
3. **Les pics d'impact sont trop faibles**, sous la bande à 2,5 % des cent essais pour les capteurs 1 à 3 : 45 à 56 %
   de la médiane au capteur 1, 67 à 78 % au 2, 59 à 76 % au 3. Le capteur 4 (80 mm, pression de la montée et non du choc)
   entre dans la bande à 1/480 s (0,89 et 0,97 pour 1,03). Une partie de l'écart vient de la mesure : capteur de 4,2 mm
   contre une maille de 9 à 12 mm, et montée de 1,5 à 4,5 ms contre un échantillon toutes les 2,1 à 16,7 ms. La qualité
   Haute (1/60 s) voit le moins bien le choc (0,99 au capteur 1).
4. **La montée sur le mur est en retard** : la pression arrive à 30 mm vers t* = 2,8–3,0 (≈ 2,5 dans la figure 17) et à
   80 mm vers 3,4–3,8 (≈ 2,8 dans le texte), même à pas fin. L'eau s'empile contre le mur moins vite que dans
   l'expérience. Cause non cherchée.
5. **La pression est bruitée pendant la retombée** : entre t* = 5,5 et 7, P* au pied du mur saute d'un échantillon à
   l'autre d'environ ±0,5 à 1/120 s et ±0,2 à 1/480 s ; la figure 17 montre une courbe presque lisse. Cela compte pour la sonde de
   pression : sa lecture dans le bac agité peut sauter d'autant.

## Pistes (non commencées)

- Le retard du front à 1/120 s touche toutes les scènes rapides : fixer un nombre de sous-pas selon la vitesse maximale
  (CFL) plutôt que deux sous-pas fixes, puis remesurer ici et sur Martin & Moyce.
- Comprendre le retard de la montée sur le mur (point 4) avant de toucher au solveur.
- Les hauteurs d'eau H1 à H4 (fig. 16) ne sont que des courbes : à numériser si l'on veut juger la vague de retour.

## Suite : c'est le sous-pas qui compte (même soir)

Même banc à 262 k, `substeps=` imposé :

| Quantum, sous-pas | Durée du sous-pas | x/H à t* = 2 | Début capteur 1 (t*) | Pic 1 | Pic 4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1/60 s × 2 (Haute) | 8,3 ms | 2,40 | 2,68 | 0,99 | 0,69 |
| 1/60 s × 4 (Haute) | 4,2 ms | 2,38 | 2,53 | 1,10 | 0,69 |
| 1/120 s × 2 (défaut) | 4,2 ms | 2,42 | 2,56 | 1,44 | 0,70 |
| 1/120 s × 4 | 2,1 ms | 2,44 | 2,49 | 1,60 | 0,74 |
| 1/120 s × 8 | 1,0 ms | 2,52 | 2,26 | 1,61 | 0,86 |
| 1/480 s × 2 | 1,0 ms | 2,52 | 2,28 | 1,75 | 0,89 |
| 1/120 s × 16 | 0,5 ms | 2,56 | 2,25 | 1,85 | 0,95 |

- 1/120 s × 8 et 1/480 s × 2 donnent le même front : c'est la durée du sous-pas qui compte, pas le quantum (la
  correction de densité, une fois par quantum, n'y est pour rien).
- Le front converge vers 1 ms (8 et 16 sous-pas : début à 2,26 et 2,25). Au front, l'eau va à environ 3 m/s : il faut
  environ 0,35 maille par sous-pas, loin des « plusieurs mailles » qu'admet en général FLIP. L'advection est un pas
  d'Euler explicite (`x += v dt`), sans plafond de déplacement.
- Martin & Moyce (`scenario=rupture-barrage`, 65 k, dx 7,1 mm, colonne de 24 cm) bouge à peine : écart maximal 12,7 %,
  12,3 % et 11,7 % à 2, 4 et 8 sous-pas. L'eau y est plus lente et notre front y est déjà en avance sur la référence.
- Les pics d'impact restent sous la bande des cent essais même à 0,5 ms (1,85 au capteur 1 pour 2,56 à 4,46) : là, c'est
  la maille et la taille du capteur.

Coût : le solveur coûte à peu près proportionnellement au nombre de sous-pas. Un sous-pas de 1 ms partout ferait quatre
fois le travail du réglage par défaut (240 sous-pas par seconde) et huit fois celui de Haute (120). Un nombre fixé à la
création, comme pour la tension superficielle (`capillarySubsteps`), devrait couvrir les gestes de l'utilisateur et
paierait ce prix même dans un bac au repos. Un nombre qui suit la vitesse de l'eau demande que le GPU décide lui-même
du nombre de sous-pas de chaque quantum (lecture différée et déterministe de la vitesse maximale) : le pas de temps est
aujourd'hui figé à la création dans les paramètres et dans plusieurs passes (vorticité, tension superficielle,
transport). Rien de cela n'est commencé : décision de l'utilisateur.

## Relecture et free-slip aux parois (même soir)

Une relecture des séries brutes (autre agent, à la demande de l'utilisateur) a corrigé la lecture précédente :

- **Le retard « du front » à 4,2 ms tient surtout à une langue précurseur.** Le gros de la vague (capteur 2 à P* = 1)
  frappe le mur à t* = 2,76 avec 2, 4 et 8 sous-pas ; seule une langue mince sur le fond (moins de 0,1 % des
  particules) touche le capteur 1 plus tôt quand le sous-pas raccourcit. Payer 4 à 8 fois le solveur pour ce chiffre
  serait une mauvaise affaire. Le banc rapporte désormais aussi `impact.bulkTStar` (capteur 2 à P* = 1).
- **Les parois freinent l'eau comme si elles collaient (no-slip).** Dans `g2p`, les valeurs fantômes free-slip
  (vitesse tangentielle recopiée derrière la paroi) ne servent qu'aux scènes à batteur (`USE_WAVE_MAKER`). Partout
  ailleurs, le noyau quadratique (1,5 maille de portée) lit des vitesses nulles derrière les parois, à chaque sous-pas :
  une couche limite d'une à deux mailles, bien plus épaisse que la vraie (quelques millimètres à ces Reynolds).
- **Biais du banc** : la pression n'est exportée qu'une fois par quantum. À 1/120 s × 8, sept sous-pas sur huit ne sont
  jamais lus ; comparer les pics à durée de sous-pas égale demande d'échantillonner chaque sous-pas (1/480 s × 2).

Essai : interrupteur `freeSlipWalls` du palier (constante `FREE_SLIP_WALLS` de `apic3d.wgsl`, `?slip=1` dans
`apicCheck`), qui active ces valeurs fantômes à toutes les parois sans batteur. **Désactivé par défaut** ; désactivé, les
séries sont identiques au bit près à celles d'avant (262 k à 1/120 s et Haute).

| Run (262 k, dx 9,4 mm) | x/H à t* = 2 | Début capteur 1 / vague (t*) | Pic 1 | Pic 2 | Pic 3 | Pic 4 | Début 3 / 4 (t*) | Capteur 1 : palier |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1/120 s × 2, no-slip (actuel) | 2,42 | 2,56 / 2,75 | 1,44 | 1,32 | 1,00 | 0,70 | 2,79 / 3,41 | 0,63 |
| 1/120 s × 2, **free-slip** | 2,55 | 2,43 / 2,52 | 1,99 | 1,73 | 1,23 | 0,77 | 2,55 / 3,63 | 0,93 |
| 1/480 s × 2, no-slip | 2,52 | 2,28 / — | 1,75 | 1,52 | 1,13 | 0,89 | 2,81 / 3,42 | 0,63 |
| 1/480 s × 2, **free-slip** | 2,54 | 2,37 / 2,44 | **2,57** | **1,95** | **1,38** | **1,01** | 2,48 / 3,38 | 0,92 |
| Haute (1/60 s, FLIP 0,2/0,15), no-slip | 2,40 | 2,68 / — | 0,99 | 0,90 | 0,75 | 0,69 | 2,96 / 3,79 | 0,67 |
| Haute, **free-slip** | 2,56 | 2,48 / 2,61 | 1,58 | 1,36 | 0,97 | 0,70 | 2,64 / 3,96 | 0,93 |
| **Lobovský** (médiane [2,5 % ; 97,5 %]) | | 2,40–2,48, vanne comprise | 3,11 [2,56 ; 4,46] | 1,96 [1,81 ; 2,16] | 1,49 [1,35 ; 1,69] | 1,03 [0,82 ; 1,24] | ≈ 2,5 / ≈ 2,8 | ≈ 0,6–0,7 |

Ce que le free-slip change :

- **Mieux** : à 1/480 s, les quatre pics de l'axe central tombent pour la première fois dans la bande des cent essais.
  Au réglage par défaut, les pics montent de 46 à 64 % de la médiane au capteur 1, de 67 à 88 % au capteur 2. Le gros
  de la vague arrive à t* = 2,52 au lieu de 2,75, la pression à 30 mm à 2,55 (≈ 2,5 dans la figure 17). Le front ne
  dépend presque plus du sous-pas (x/H = 2,55 et 2,54 à t* = 2).
- **Moins bien** :
  - Martin & Moyce (`scenario=rupture-barrage`, 65 k) passe de 12,7 % à **18,0 %** d'écart maximal, au-delà de la
    tolérance de 15 % du banc. Le front, déjà en avance sur la référence, avance encore : le fond de leur canal freinait
    l'eau, le nôtre ne la freine plus du tout.
  - Le palier au pied du mur monte à 0,92–0,93 P* (≈ 0,6–0,7 dans la figure 17).
  - La retombée du rouleau arrive plus tard, vers t* ≈ 6,3–6,9, et plus forte (P* jusqu'à 1,3).
  - La montée à 80 mm reste en retard (t* = 3,4–4,0 contre ≈ 2,8) : cette hypothèse de la relecture n'est pas
    confirmée.
- **Suite de référence** (`liquid:suite`, 65 k, GTX 1070), sans puis avec free-slip : déterministe dans les deux cas ;
  dérive au repos 0,009 % → 0,011 % ; erreurs de flottaison 3,2 / 1,1 / 3,2 % → 0,6 / 1,9 / 1,2 % (densités 300, 600
  et 900 kg/m³).

Rien n'est activé dans le produit. L'activer partout changerait toutes les scènes, qui sont qualifiées sur le M4 ; une
paroi du monde réel n'est ni parfaitement glissante ni collante sur une maille entière, et une loi de paroi partielle
(fraction de la vitesse tangentielle recopiée) serait l'étape suivante si l'utilisateur veut aller plus loin.

Sonde de pression (Vue → « Sonde de pression ») : la valeur affichée est désormais une moyenne glissante des lectures
successives (un tiers de chaque nouvelle lecture, environ un quart de seconde), remise à zéro quand on déplace la sonde.
Affichage seulement ; le solveur n'est pas touché. Non vérifié dans le navigateur.

## Campagne free-slip sur les autres bancs (même soir) : instable, non activé

Accord de l'utilisateur pour tester le free-slip partout avant de décider. Seize bancs à 65 k, GTX 1070, `slip=0`
contre `slip=1` (`output/lobovsky/v4-*.json`).

- **Inchangés** (même résultat, ou déjà en free-slip par leur piston) : courant de densité, marées, plage, bocal, pompe,
  fontaine, chute (`drop`), Faraday (banc).
- **Déjà en échec sans free-slip sur cette machine** : seau de Newton (`bucket`), obstacles fixes, Eurêka. Non examinés
  ici ; les défis correspondants gardent leurs trois étoiles.
- **Cassés par le free-slip** :
  - Défis : 21 sur 24 à trois étoiles. Feuilles de thé tombe à 0,23 L (0,40 avant, seuil 0,35) : le bac tournant
    entraîne et freine l'eau par ses parois, comme le fond dans l'expérience d'Einstein, et le banc `feuilles-the` échoue
    aussi. Planète d'eau (13,4 L, seuil 14) et Faraday (0,059 L, seuil 0,06) ratent de peu.
  - Martin & Moyce : 18,0 % (tolérance 15 %). La pente dZ/dT sur T = 1,28 à 2,56 reste juste (1,248 contre 1,245 ; 1,240
    sans free-slip) ; l'écart est un décalage d'origine en temps, de 0,15 à 0,20 en T sans free-slip et de 0,20 à 0,27
    avec. L'article recale lui-même son temps à Z = 1,44.
  - **Retour au repos du bac produit (`decay`) : instable.** Après un brassage, l'énergie cinétique devrait retomber.
    Sans free-slip, elle passe de 1,4·10⁻³ J (6 s) à 1,4·10⁻⁴ J (30 s), niveau 17,4 cm. Avec free-slip, elle monte à
    0,18 J et le niveau à 21,7 cm à FLIP 0,7/0,5 ; même chose à FLIP 0,2/0,15 (0,24 J, 23,7 cm) et en Haute à 262 k
    (1,4 J, 24,3 cm). Ballottement (`slosh`) : période meilleure (1,2 % d'erreur contre 2,6 %), mais la deuxième
    amplitude dépasse la première (rapport 1,09 et 1,07, contre 0,86 et 0,69 sans free-slip) : de l'énergie est créée.

Hypothèse non vérifiée : les parois du bac produit coupent les mailles (à 65 k, `hi` = 37,47 ; 25,98 ; 25,98 en
mailles), alors que le pinçage free-slip de `g2p` (`slipHi = floor(hi − 0,5)`) suppose une paroi sur un plan de la
grille, comme celle du piston ou du banc Lobovský (alignée exprès). Il faudrait refaire `decay` dans un bac aligné sur la
grille pour trancher, puis, si c'est bien la cause, traiter les parois coupées.

**Décision de cette session : le free-slip reste désactivé.** L'interrupteur reste disponible pour les bancs.

## Bac aligné sur la grille : l'hypothèse des parois coupées est fausse (même soir)

`apicCheck?scenario=decay&alignTank=1` retouche le bac produit (quelques millimètres, hauteur d'eau inchangée) pour que
ses six parois tombent sur des plans de la grille ; le banc rend maintenant `wallsInCells` (37, 26, 26 à 65 k). Énergie
cinétique et niveau à t = 6 / 18 / 30 s, 65 k, FLIP 0,7/0,5, GTX 1070 (`output/lobovsky/v5-*.json`) :

| Bac | Free-slip | Correction de densité | Énergie (J) | Niveau (cm) |
| --- | --- | --- | --- | --- |
| produit | non | oui | 1,4·10⁻³ / 2,1·10⁻⁴ / 1,4·10⁻⁴ | 17,2 / 17,3 / 17,4 |
| aligné | non | oui | 1,9·10⁻³ / 2,4·10⁻² / 2,1·10⁻³ | 17,0 / 18,7 / 18,0 |
| produit | oui | oui | 0,056 / 0,20 / 0,18 | 19,1 / 19,3 / 21,7 |
| aligné | oui | oui | 0,034 / 0,025 / 0,083 | 17,6 / 18,8 / 18,3 |
| aligné | oui | oui, sans vorticité | 0,040 / 0,027 / 0,12 | 17,6 / 19,1 / 19,1 |
| aligné | oui | non | 8,8·10⁻³ / 8,7·10⁻⁴ / 8,9·10⁻⁴ | 16,6 / 16,5 / 16,4 |
| produit | oui | non | 8,6·10⁻³ / 8,5·10⁻⁴ / 6,8·10⁻⁴ | 16,8 / 16,6 / 16,6 |
| produit | non | non | 1,6·10⁻³ / 1,1·10⁻⁴ / 9,8·10⁻⁶ | 16,8 / 16,7 / 16,6 |

- Aligner les parois ne guérit pas le free-slip : l'énergie reste 200 à 600 fois au-dessus du bac sans free-slip. Le bac
  aligné sans free-slip a même une bouffée à 18 s (2,4·10⁻² J, niveau 18,7 cm), absente du bac produit.
- **La source d'énergie est la correction de densité.** Sans elle, le free-slip retombe au repos, aligné ou non (mêmes
  valeurs à 20 % près), et le niveau ne monte plus. Le confinement de vorticité n'y est pour rien.
- Le free-slip sans correction de densité reste plus agité que les parois freinantes : 7·10⁻⁴ J contre 1·10⁻⁵ J à 30 s,
  mais en baisse. Sans correction de densité, l'eau perd 1,2 cm de niveau (tassement), ce qui l'exclut du produit.

Lecture : la correction de densité ne touche que les positions (`apic3d.wgsl`, S4), donc l'énergie entre par le niveau
(de 0,5 à 4 cm de plus), en énergie potentielle rendue ensuite en mouvement. Le même ressort entretient déjà le cycle vu
en Haute à FLIP 0,7/0,5 (note du 10 décembre). Le frein numérique des parois sans glissement dissipait cette énergie, et
le free-slip enlève ce frein. Une première idée accusait le fait qu'à moins de deux mailles d'une paroi, la correction
ne retire qu'un excès ; la section suivante la réfute.

## Correction bilatérale jusqu'aux parois : estimation juste, bac plus agité (même soir)

Près d'une paroi, la somme des poids d'une maille pleine est connue d'avance : chaque face reçoit la part de la B-spline
quadratique qui tombe du côté de l'eau, produit sur les trois axes de `splineMass(hi − x) − splineMass(lo − x)` (forme
fermée, juste aussi pour une paroi coupée par la grille). L'interrupteur `wallDensityReference` (`?wallDensity=1`,
désactivé par défaut) divise la somme par cette référence et rend la correction bilatérale jusqu'aux parois (la surface
libre reste à excès seul). `decay&profile=1` reconstruit les sommes sur le CPU à partir des particules et les range par
distance à la paroi ou au fond (mailles à plus de trois mailles sous la surface, 65 k, après 10 ou 30 s) :

| Distance à la paroi (mailles) | 0,25 | 0,5 | 0,75 | 1,25 | 1,5 | ≥ 2,25 |
| --- | --- | --- | --- | --- | --- | --- |
| Rapport à 6 × 8, sans brassage | 0,78 | 0,80 | 0,96 | 1,00 | 1,00 | 1,00 |
| Rapport à la référence, sans brassage | 1,02 | 1,01 | 1,01 | 1,00 | 1,00 | 1,00 |
| Rapport à la référence, brassé, correction actuelle | 0,98 | 0,99 | 0,95 | 0,96 | 0,98 | 0,99 |
| Rapport à la référence, brassé, `wallDensity=1` | 0,95 | 0,98 | 0,95 | 1,00 | 1,00 | 1,00 |

La référence est juste, à 2 % près au repos, et la correction bilatérale comble bien le léger creux près des parois.
Pourtant `decay` empire (`output/lobovsky/v6-*.json`) :

| Parois | Référence aux parois | Énergie à 6 / 18 / 30 s (J) | Niveau à 30 s (cm) |
| --- | --- | --- | --- |
| freinantes | non | 1,4·10⁻³ / 2,1·10⁻⁴ / 1,4·10⁻⁴ | 17,4 |
| freinantes | oui | 1,7·10⁻³ / 4,5·10⁻² / 5,7·10⁻² | 18,4 |
| free-slip | non | 0,056 / 0,20 / 0,18 | 21,7 |
| free-slip | oui | 0,063 / 0,29 / 0,34 | 27,4 |

Le classement est monotone : plus la correction agit, plus elle injecte d'énergie (coupée : calme ; actuelle : agitée en
free-slip ; étendue aux parois : agitée même avec des parois freinantes). Ce n'est pas le côté unilatéral près des
parois, c'est le déplacement de positions lui-même, qui n'est pas neutre en énergie quand l'eau bouge. Le free-slip ne
peut donc venir qu'avec une correction de densité qui ne crée pas d'énergie, par exemple portée par la projection de
pression (un terme de densité dans le second membre, qui passe alors par le champ de vitesse et ses pertes) plutôt
qu'en déplacement de particules ; rien ne garantit qu'elle soit neutre, il faudrait la mesurer sur `decay`. C'est un
changement de solveur, à décider ; non commencé.

L'interrupteur reste désactivé et disponible pour les bancs. Par défaut, `npm run liquid:suite` (65 k) rend les mêmes
313 valeurs qu'avant le changement, chronométrage mis à part (`output/lobovsky/suite-v6.json` contre `suite-off.json`).

## Où pompe la correction : la couche de surface (même soir)

Une relecture (autre agent) proposait trois corrections de S4 : appliquer le déplacement après `g2p` (il passe avant,
`ApicSim3d.ts`, donc `g2p` lit la grille à la position déplacée), ne plus corriger à moins de deux mailles de la surface
libre (correction à sens unique, qui ne fait que pousser vers le haut), et sous-relaxer (gain 0,25, au plus 0,08 maille).
Toutes sont des réglages de banc, inactifs par défaut : `shiftAfter=1`, `surfaceCut=1`, `gain=`, `maxShift=`,
`surfaceTol=` (zone morte dans la couche de surface, 5 % par défaut), `hysteresis=1` (déclenchée au-delà de cette zone,
la correction descend jusqu'à 5 %). 65 k, GTX 1070, `output/lobovsky/v7-*.json`. `compaction` est le banc de S4 :
perte de hauteur après 20 s de poussées (0,9 m/s ; 0,4 m/s) puis 6 s de repos.

| Réglage | `decay` free-slip, énergie à 6 / 18 / 30 s (J) | Tassement 0,9 / 0,4 m/s |
| --- | --- | --- |
| produit, parois freinantes | 1,4·10⁻³ / 2,1·10⁻⁴ / 1,4·10⁻⁴ | 0,42 % / 0,02 % |
| produit, free-slip | 0,056 / 0,20 / 0,18 | |
| déplacement après `g2p` | 0,071 / 0,15 / 0,21 | |
| gain 0,25, 0,08 maille | 0,028 / 0,097 / 0,10 | |
| surface non corrigée | 7,9·10⁻³ / 6,7·10⁻⁴ / 1,0·10⁻⁴ | **25,3 %** / 7,5 % |
| les trois | 7,9·10⁻³ / 6,5·10⁻⁴ / 9,9·10⁻⁵ | |
| zone morte de surface 15 % | 9,0·10⁻³ / 0,025 / 0,12 | 4,8 % / 0,69 % |
| zone morte de surface 30 % | 8,6·10⁻³ / 3,7·10⁻⁴ / 1,8·10⁻⁵ | 5,2 % / 5,2 % |
| hystérésis 20 % → 5 % | 0,014 / 2,1·10⁻³ / 4,8·10⁻⁴ (niveau 18,6 cm) | 4,9 % / 0,41 % |
| hystérésis 30 % → 5 % | 8,9·10⁻³ / 4,1·10⁻⁴ / 3,4·10⁻⁵ | 5,2 % / 5,2 % |
| correction coupée (`density=0`) | 8,6·10⁻³ / 8,5·10⁻⁴ / 6,8·10⁻⁴ | 35,3 % |

- L'ordre des passes et la sous-relaxation ne changent presque rien. **La pompe est dans la couche de surface** : sans
  correction là, le free-slip retombe aussi bas que le produit actuel.
- Mais c'est cette couche qui empêche le tassement : sans elle, 25 % de hauteur perdue sous fortes poussées.
- Le meilleur compromis mesuré est une zone morte de 30 % dans la couche de surface : free-slip au repos en 20 s
  (1,8·10⁻⁵ J à 30 s), mais 5,2 % de hauteur perdue sous poussées fortes ou moyennes, soit environ deux mailles de surface
  tassées de 30 % (9 mm). L'hystérésis n'y change rien, les mailles restent juste sous le seuil. À 15 ou 20 %, le bac
  repart après 18 à 24 s.
- Avec cette zone morte, Lobovský à 262 k et 1/480 s en free-slip garde ses pics dans la bande (2,57 / 1,95 / 1,36 /
  1,09 au lieu de 2,57 / 1,95 / 1,38 / 1,01). Martin & Moyce reste à 18,1 % en free-slip (12,7 % sans), ce qui tient au
  free-slip, pas à la densité.

Bilan : le free-slip n'est pas activable tel quel. Il faudrait accepter environ 5 % de tassement sous agitation (S4
visait moins de 1 %), et il reste Martin & Moyce et les feuilles de thé. Une correction de surface qui ne pompe pas,
avec une référence de densité suivant la surface libre comme `wallDensity` suit les parois, reste à essayer ; non commencée.
Par défaut, la suite liquide rend les mêmes 313 valeurs (`suite-v7.json`).

## Référence qui suit la surface libre (même soir) : mieux mesuré, pas encore stable

Comme `wallDensity` pour les parois, `surfaceRef=1` (`densitySurfaceReference`, désactivé par défaut) donne à chaque
face la part `splineMass(décalage − φ)` d'un paquet de particules qui s'arrête à φ = décalage, φ de la face pris comme
la moyenne de ses deux mailles. La couche de surface est alors corrigée dans les deux sens (hors parois, corps et boîtes
fixes, qui gardent leur règle). Calibrage au repos par `decay&profile=1&stir=0` (mailles à plus de deux mailles des
parois latérales, rangées par φ) :

| φ de la maille (mailles) | Rapport à 6 × 8 | Décalage −0,5 | **−0,25** | 0 | +0,25 |
| --- | --- | --- | --- | --- | --- |
| entre −0,25 et 0 | 0,435 | 1,60 | **1,02** | 0,73 | 0,58 |
| entre −1,25 et −1 | 0,938 | 1,09 | **1,00** | 0,96 | 0,94 |

Le paquet s'arrête à φ ≈ −0,25 maille, pris par défaut. Constat au passage : avec la normalisation actuelle, la maille
de surface lit 0,44 au repos et 0,74 après brassage, alors qu'elle est alors tassée de 17 % (rapport à la référence
1,17). La correction du produit ne la touche donc jamais et n'agit que sur la deuxième maille, en poussant vers le haut.

Mesures (65 k, GTX 1070, `output/lobovsky/v8-*.json`) :

| Réglage | `decay` parois freinantes, énergie à 30 / 60 s (J) | `decay` free-slip, énergie à 30 / 60 s (J) | `compaction` 0,9 m/s : mailles occupées (8 854 au départ) |
| --- | --- | --- | --- |
| produit | 1,4·10⁻⁴ / 3,7·10⁻⁴ (bouffée de 5,7·10⁻³ à 40 s) | 0,18 / — | 8 497 (−4,0 %) |
| `surfaceRef`, décalage −0,25 | 5,5·10⁻³ / 1,5·10⁻³ (en baisse régulière) | 2,9·10⁻³ / 1,1·10⁻² | 8 833 (−0,2 %) |
| décalage 0 | 4,2·10⁻⁴ / — | 1,1 / — | 8 608 |
| décalage +0,25 | 4,2·10⁻⁴ / — | 0,42 / — | 8 350 |
| −0,25, zone morte de surface 10 % | | — / 0,25 | 8 805 |
| −0,25, zone morte de surface 15 % | | — / 1,9·10⁻³ (bouffée à 50 s) | 8 642 |

- La référence est juste (1,01 et 0,99 dans les deux mailles de surface après brassage) et le tassement disparaît : le
  volume occupé se conserve à 0,2 % près, contre 4 % perdus aujourd'hui.
- Le free-slip est 15 à 60 fois plus calme qu'avec la correction actuelle, mais il ne revient pas au repos : l'énergie
  se maintient vers 10⁻² J sur 60 s. Les réglages voisins se contredisent (zone morte de 10 % : diverge ; 15 % : presque
  calme) : le système est à la limite, et un seul essai par réglage ne suffit pas à trancher.
- Avec parois freinantes, le bac retombe plus lentement qu'aujourd'hui (10 fois plus d'énergie à 30 s), mais sans la
  bouffée qu'a le produit vers 40 s.
- **Flottaison (suite liquide avec `surfaceRef=1`)** : le niveau d'eau monte de 17,7 à 18,5–18,6 cm autour des corps, soit
  environ 5 % de gonflement, et l'erreur de flottaison du corps à 600 kg/m³ passe de 1,1 à 16 % (les deux autres passent
  de 3,2 à 0,4 %). Le repos sans corps ne bouge pas (dérive 0,005 %). Cause supposée ce soir-là, les mailles voisines
  d'un corps : réfutée dans la section suivante.

Bilan : ni le free-slip ni `surfaceRef` ne sont activables. `surfaceRef` corrige un vrai défaut de mesure en surface et
supprime le tassement. Par défaut, la suite liquide rend les mêmes 313 valeurs (`suite-v8.json`).

## Le gonflement ne vient pas des corps mais de l'agitation (même soir)

Une sphère de 3 cm de rayon ne déplace que 1,1·10⁻⁴ m³, soit 0,5 mm de niveau dans ce bac : les 8 à 9 mm de plus
viennent de l'eau. Essai direct : près d'un corps ou d'une boîte fixe, reprendre la référence du produit (réglage
essayé puis retiré, sans effet). Banc `buoyancy` (65 k, corps lâchés de 26 cm sauf presque neutres), niveau de surface
loin du corps et erreur de fraction immergée, `output/lobovsky/v9-*.json` :

| Réglage | 300 kg/m³ | 600 kg/m³ | 900 kg/m³ | 2 700 kg/m³ (coule) |
| --- | --- | --- | --- | --- |
| produit | 17,68 cm ; 3,2 % | 17,68 cm ; 1,1 % | 17,68 cm ; 3,2 % | 17,70 cm |
| `surfaceRef` | 18,55 cm ; 0,4 % | 18,55 cm ; 16,3 % | 18,54 cm ; 0,4 % | 18,60 cm |
| `surfaceRef`, référence du produit près des corps | 18,55 cm ; 0,2 % | 18,55 cm ; 18,5 % | 18,47 cm ; 0,1 % | 18,60 cm |
| `surfaceRef` + `wallDensity` | 18,85 cm ; 0,4 % | 18,86 cm ; 0,4 % | 18,88 cm ; 0,3 % | 18,91 cm |

- Les corps ne sont pas en cause : sans eux, au repos sans brassage, `surfaceRef` tient le niveau (17,94 cm contre
  17,92 cm pour le produit après 10 s). L'eau monte quand on l'agite (chute du corps, brassage de `decay`,
  poussées de `compaction`) et ne redescend pas. Le niveau juste est vers 17,93 cm : le produit finit 2,5 mm trop bas
  (tassement), `surfaceRef` 6 mm trop haut.
- Le profil après brassage de `surfaceRef` montre une densité juste au cœur et dans la couche de surface, mais 0,87 à
  0,97 dans les deux mailles qui longent les parois, où la correction reste à sens unique : des vides jamais refermés.
  Avec `wallDensity` en plus, ces mailles remontent à 0,93–1,00 et les quatre erreurs de flottaison tombent à 0,4 % ou
  moins (fraction immergée mesurée contre la surface réelle). `compaction` conserve son volume (8 854 → 8 841 mailles
  occupées). Mais l'eau finit 9 mm au-dessus de son repos, le bac à parois freinantes retombe trois fois moins vite que
  le produit (4,6·10⁻⁴ J à 30 s) et le free-slip reste agité (0,06 à 0,13 J sur 60 s).

Où loge ce volume de trop n'est pas trouvé : le profil ne couvre pas les mailles de surface le long des parois, ni les
gouttes isolées qui retombent après une éclaboussure. C'est la prochaine mesure à faire avant tout réglage. Rien n'est
activé.

## Recensement du volume : des vides au fond et le long des parois (même soir)

`decay&profile=1` rend aussi `census` : mailles liquides (φ < 0) contre particules / 8, réparties exactement par zone
(couche de surface φ > −2, deux mailles le long d'une paroi latérale, deux mailles au-dessus du fond, cœur), particules
hors de l'eau, hauteur de surface par colonne selon la distance à la paroi, et φ moyen par couche au centre du bac.
65 k, 30 s après le brassage sauf le repos (`output/lobovsky/v10-*.json`) :

| Cas | Hauteur de surface (mailles) | Vide au fond | Vide le long des parois | Vide au cœur | Énergie à 30 s (J) |
| --- | --- | --- | --- | --- | --- |
| repos, sans brassage | 10,64 | 0 % | 0 % | 0 % | — |
| produit | 10,19 | 1,5 % | 7,2 % | 13,0 % (couche de surface trop pleine de 56 %) | 1,4·10⁻⁴ |
| `surfaceRef` | 10,84 | 2,6 % | 5,8 % | −0,5 % | 5,5·10⁻³ |
| `surfaceRef` + `wallDensity` | 10,84 | 1,2 % (7,7 % sous la surface) | −0,6 % | 0,5 % | 4,6·10⁻⁴ |
| `surfaceRef` + `wallDensity` + `wallAware` | 10,59–10,73 | 0,9 % | −1,1 % | −0,1 % | 1,6·10⁻² |

- Avec `surfaceRef`, le vide total est le même qu'au repos (466 mailles contre 467) : il a seulement changé de place.
  Des vides se forment au fond et le long des parois, où la correction ne retire qu'un excès et ne referme jamais un
  vide ; les particules qui en partent remplissent la maille du haut, et la surface monte de 0,2 maille (3,4 mm).
- φ prend les parois pour une surface libre : derrière une paroi il n'y a pas de particules, et au centre du bac φ vaut
  −0,08 dans la maille fantôme sous le fond, −1,08 dans la première maille, −2,08 dans la deuxième. Son zéro passe
  0,58 maille sous le fond. Avec `wallDensity`, la paroi est donc comptée deux fois dans la référence (part de paroi et
  part de « surface »). `wallAware=1` ne prend la part de surface que si φ dépasse de 0,25 ce que les parois seules
  donnent, −(distance à la paroi + 0,58). Sans effet sur `surfaceRef` seul ; avec `wallDensity`, la surface retrouve sa
  hauteur de repos et les vides disparaissent.
- Cette correction bilatérale partout garde le volume (`compaction` : −0,13 %), mais le bac ne revient plus au repos,
  même à parois freinantes (0,03 à 0,06 J pendant 60 s), le free-slip diverge (0,16 J à 60 s), et les corps flottants
  mesurent encore une eau à 18,6 cm, parce qu'elle bouge encore au moment de la mesure (erreurs 1,0 / 2,2 / 3,2 %).

Bilan : le volume en trop est trouvé et compris, et on sait le corriger, mais une correction de densité par
déplacement de particules qui agit dans les deux sens partout pompe de l'énergie, comme `wallDensity` seul plus haut.
Mieux mesurer ne suffit pas : il faudrait une correction qui ne crée pas d'énergie. Par défaut, la suite liquide rend
les mêmes 313 valeurs (`suite-v10.json`).

## Correction portée par la pression (même soir)

`pressureDensity=<taux>` (`pressureDensityRate`, s⁻¹, 0 par défaut) : à chaque sous-pas, `densityRhs` passe avant le
solve de pression, et `addDensityDivergence` (`apic3d.wgsl`) retranche du second membre une divergence cible
taux × excès. La pression crée ainsi une vitesse d'expansion là où l'eau est tassée, que les projections suivantes
reprennent. Plus de second gradient conjugué ni de déplacement de particules. Les règles de `densityRhs` (à sens unique
près de la surface et des parois, ou les références des sections précédentes) sont inchangées. Le taux est par seconde,
indépendant du sous-pas (un premier essai par sous-pas aurait corrigé quatre fois plus vite à 1/480 s).

**Un bac brassé est chaotique.** Le même réglage, à l'arrondi près (gain par sous-pas 0,03 contre taux 7,2 s⁻¹), a donné
3,7·10⁻⁴ J puis 0,048 J à 60 s en free-slip. Les conclusions des sections précédentes reposent chacune sur un seul
brassage ; elles restent indicatives. `decay&stirSeed=0…3` déplace un peu le brassage
(`output/lobovsky/ensemble.sh`, `ens.py`) ; médiane de l'énergie entre 40 et 60 s pour chacun des quatre brassages
(65 k, FLIP 0,7/0,5, `output/lobovsky/e1-*.json`) :

| Réglage | Parois | Énergie médiane 40–60 s, quatre brassages (J) | Pire |
| --- | --- | --- | --- |
| produit | freinantes | 2,2·10⁻³ / 1,4·10⁻³ / **0,059** / 2,4·10⁻⁵ | 0,059 |
| produit | free-slip | 1,6 / 0,19 / 0,85 / 0,20 | 1,6 |
| pression 3 s⁻¹ | freinantes | 1,4·10⁻⁴ / 7,3·10⁻⁴ / 1,7·10⁻⁴ / 1,0·10⁻⁴ | 7,3·10⁻⁴ |
| pression 7,2 s⁻¹ | freinantes | 9,4·10⁻⁴ / 1,9·10⁻⁴ / 3,9·10⁻³ / 5,0·10⁻⁴ | 3,9·10⁻³ |
| **pression 3 s⁻¹** | **free-slip** | 7,5·10⁻⁵ / 1,2·10⁻⁴ / 4,4·10⁻⁴ / 3,9·10⁻⁵ | **4,4·10⁻⁴** |
| **pression 5 s⁻¹** | **free-slip** | 7,5·10⁻⁵ / 6,6·10⁻⁴ / 7,7·10⁻⁵ / 4,4·10⁻⁵ | **6,6·10⁻⁴** |
| pression 7,2 s⁻¹ | free-slip | 0,048 / 0,041 / 0,063 / 0,066 | 0,066 |
| pression 20 s⁻¹ | free-slip | 0,045 / 0,056 / 0,053 / 0,035 | 0,056 |
| pression 5 s⁻¹, `surfaceRef` + `wallDensity` + `wallAware` | free-slip | 0,045 / 0,044 / 0,050 / 0,051 | 0,051 |
| pression 5 s⁻¹, mêmes références | freinantes | 0,016 / 0,047 / 0,024 / 0,026 | 0,047 |

Tassement (`compaction`, un seul essai chacun ; perte de hauteur sous poussées de 0,9 / 0,4 m/s) :

| Réglage | 0,9 m/s | 0,4 m/s | Temps par quantum sous agitation (GTX 1070) |
| --- | --- | --- | --- |
| produit | 0,42 % | 0,02 % | 4,75 ms |
| pression 3 s⁻¹ | 4,85 % (free-slip 3,64 %) | 3,97 % | 3,75 ms |
| pression 5 s⁻¹ | 4,46 % | | 3,81 ms |
| pression 7,2 s⁻¹ | 3,23 % | 0,51 % | 3,83 ms |
| pression 5 s⁻¹ + références | 0,38 % | 0,53 % | 3,52 ms |
| correction coupée | 35,3 % | | 3,74 ms |

- **Le produit actuel n'est pas toujours calme** : un brassage sur quatre le laisse à 0,059 J après 40 s.
- **Portée par la pression à 3–5 s⁻¹, avec les règles actuelles, la correction calme le free-slip sur les quatre
  brassages**, mieux que le produit à parois freinantes. Au-dessus de 7 s⁻¹, l'eau s'agite (0,04 à 0,07 J), comme un
  oscillateur dont le gain est trop fort. Le calcul est aussi 20 % plus rapide par quantum (plus de second solve).
- **Mais à ce taux le tassement revient** : environ 4,5 % de hauteur perdue sous agitation, contre 0,4 % aujourd'hui.
  C'est la couche de surface, mal mesurée par les règles actuelles, qui reste tassée.
- Avec les références justes (corrigée dans les deux sens partout), le tassement disparaît (0,38 %) mais l'eau s'agite
  de nouveau, free-slip ou non. Dans les deux sens, la correction pompe quel que soit son mécanisme.
- Haute à 262 k (FLIP 0,2/0,15, 1/60 s) en free-slip à 7,2 s⁻¹, un seul essai : 0,006 à 0,009 J sur 60 s, contre
  1,4 J avec la correction actuelle. Martin & Moyce en free-slip reste à 18,1 % (12,7 % sans) : le free-slip lui-même.
  Flottaison à 7,2 s⁻¹ : erreurs 4,0 / 2,5 / 0,9 % (3,2 / 1,1 / 3,2 % aujourd'hui), niveau 17,7 cm.

Bilan : on sait maintenant calmer le free-slip (pression, 3 à 5 s⁻¹), au prix d'environ 4,5 % de tassement sous forte
agitation ; on sait supprimer le tassement (références justes, dans les deux sens), au prix du calme. Aucun réglage ne
donne les deux. Le free-slip reste de toute façon bloqué par Martin & Moyce et les feuilles de thé. Rien n'est activé ;
par défaut, la suite liquide rend les mêmes 313 valeurs (`suite-v12.json`).

## Exécution

Portly n'est pas installé sur cette machine Linux : le banc a tourné sur un Vite temporaire du worktree (port 4391),
arrêté ensuite, sous le verrou GPU, dans Chromium sans fenêtre (Vulkan, pas d'adaptateur de secours). Il a fallu installer
le `chromium-headless-shell` de Playwright 1.65.1 (révision 1255) : `scripts/liquid-spike.mjs` restait bloqué sans lui.
Sorties : `output/lobovsky/v2-*.json` (non versionnées).
