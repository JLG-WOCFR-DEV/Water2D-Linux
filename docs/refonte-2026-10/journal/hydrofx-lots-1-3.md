# Lots 1 à 3 inspirés d'HydroFX et d'Houdini (8 décembre 2026)

Demande de l'utilisateur le 8 décembre : comparer notre fluide à Storm HydroFX (https://storm-vfx.com/) et à Houdini, puis
« vas-y, fais un plan (pas d'océan fft, on en a déjà un) » et « ok, vas-y » sur le plan en cinq lots. La règle « aucune
nouvelle couche visuelle avant le verdict d'O1 » est levée par l'utilisateur pour ce plan. Branche
`sim/lot1-vorticite`, worktree `Water2D-wt-sim`. Mesures sur GTX 1070 (Vulkan, headless), GPU partagé : les cadences
sont indicatives.

## Lot 1 : dynamique fine du solveur

- **Confinement de vorticité** (Fedkiw, Stam et Jensen 2001) : trois passes (`vorticity.wgsl`, `VorticityConfinement.ts`)
  entre `faces` et `cells`, comme la force capillaire. Rotationnel au centre des mailles, force ε h (N × ω) remise sur
  les faces entièrement ouvertes. Coupée à moins d'une demi-maille de la surface (pleine à 1,5 maille), sans
  différence à travers une face fermée (paroi, obstacle, objet), sans effet dans l'intérieur tenu de la bande étroite.
  `ApicTier.vorticityConfinement`, ε = 1 dans les trois paliers.
- **Seuil** : rien sous 0,25 /s. Un premier seuil à 2 /s coupait la force au bout d'une seconde (le pic de
  vorticité retombe sous 2 /s).
- **Banc `?scenario=vortex`** (`apicCheck`) : deux jets opposés de 0,6 m/s dans le bac produit, 65 k particules.

  | ε | énergie à 4 s (mJ) | ω p99 à 4 s (1/s) |
  |---|---|---|
  | 0 | 2,1 | 0,8 |
  | 0,5 | 2,7 | 1,2 |
  | 1 | 2,9 | 1,6 |
  | 2 | 2,1 | 1,7 |

  À ε = 2 l'énergie retombe (bruit à l'échelle de la maille) : ε = 1 retenu.
- **Non-régression** : repos identique au bit près (niveau, vitesses résiduelles, déterminisme SHA-256), flottaison des
  cinq densités inchangée, rupture de barrage 12,72 % d'erreur (12,69 % sans, tolérance 15 %), masse conservée. Coût
  dans le bruit de mesure (3,8 à 4,0 ms par quantum avec ou sans).
- **Campagne des défis** (`?scenario=challenges`, 23 défis) : avec le confinement partout, le seau de Newton perdait
  les deux tiers de son paraboloïde (0,137 → 0,042 m, 2 étoiles) et le courant de densité 12 % de sa course (2,16 →
  1,91 m, 2 étoiles) ; leur grand cisaillement régulier est la physique mesurée, pas un tourbillon à raviver. Le
  confinement est donc coupé dans les bacs en rotation et les eaux salées (`ApicSim3d.create`). Résultat : 23 défis
  sur 23 à 3 étoiles (la plage, à 2 étoiles sans confinement, en gagne une).
- **Reseeding : non fait, mesure à l'appui.** Banc `?scenario=holes` sur la rupture de barrage : au pire moment 4 % des
  mailles d'eau profonde (φ < −1,5) ont au plus 2 particules sur 8, moins de 1 % aucune, puis environ 1 %. La correction
  de densité (S4) comble déjà les vides.

## Lot 2 : whitewater

- **Compaction** : `updateDiffuse` liste les emplacements vivants et compte l'instance d'un `drawIndexedIndirect` ; les
  trois passes (écume, nuage, éclats) ne dessinent plus que ceux-là. Anneau porté de 32 768 à 131 072 emplacements
  (4 Mo). Vérifié : 3 668 dessinés pour 3 668 vivants dans le même instantané.
- **Brume** (genre 4) : un embrun rapide (0,8 à 1,8 m/s) dans l'air s'effiloche en bouffées de 1 à 3 cm, freinées par
  l'air en un cinquième de seconde, qui retombent à 1 cm/s et s'éteignent en 2 s ; éclairage diffus de l'écume, plus la
  diffusion vers l'avant du soleil. Opacité 5 % par bouffée : un premier réglage (12 %, lumière de l'environnement)
  faisait des nuages blancs opaques.
- **Bulles de tourbillon** : sous la surface (à moins de deux voxels), là où le rotationnel de l'écoulement flouté passe
  12 /s (plein à 30 /s).
- Non fait : le motif cellulaire de l'écume existe déjà (`foamPatch`, dentelle à deux échelles).

## Lot 3 : mouillage

- **Cartes de mouillage** (`13-wetness.wgsl`) : 32 × 16 directions du repère de chaque objet, 1 au contact de l'eau,
  puis séchage exponentiel en 9 s hors de l'eau (temps simulé). `shadeBody` les lit à la place du seul test « dans
  l'eau » : les matériaux poreux restent sombres et brillants après être sortis. Vérifié sur Bois et pierre, Canard et
  Lâcher de balle (cartes partiellement sèches qui évoluent, aucune erreur GPU). Le rendu reste à juger à l'œil.
- **Sillage** : déjà là. Les rides R1 reçoivent l'eau déplacée par le déplacement des objets (`rippleSources`) ; un vrai
  sillage de Kelvin demanderait des rides dispersives. Non fait.

## Cadence

Même scène, ancien rendu (`modernisation/2026-12`) contre nouveau, headless GTX 1070, plafond à 60 i/s : Grand
splash, Bois et pierre, Piscine de nuit à 60 dans les deux cas ; Fontaines croisées 40,2 contre 40,8 i/s.

## Correctifs après relecture (8 décembre)

1. **Confinement coupé à l'exécution** aussi : un bac qu'on fait tourner, ou une eau qu'on sale, après le chargement
   n'est plus confiné (`motion.omega`, `matter.salinity`), en plus du retrait à la création.
2. **Film et imbibition séparés** : le film d'eau rend luisant tout objet sorti de l'eau (canard, plastique, métal) ;
   seule la porosité assombrit. La rugosité ne monte jamais au-dessus de celle du matériau.
3. **Anneau immobile sans éclaboussures** : `updateDiffuse` ne tourne plus quand les éclaboussures sont coupées
   (l'émission garde les rides).
4. **Deux listes vivantes** : l'écume d'un côté, embruns, bulles et brume de l'autre, avec deux tirages indirects
   (décalages 0 et 20). La couche d'écume ne parcourt plus que l'écume, le nuage de bulles plus que le reste ; les
   sprites tirent le reste, et l'écume seulement quand elle n'a pas sa couche. Pas de `firstInstance` (fonction
   optionnelle de WebGPU).

Vérification : `npm run verify` vert ; sonde headless (GTX 1070) sur Canard, Bois et pierre, Fontaines croisées et
Grand splash : les deux listes comptent exactement les vivants de chaque espèce (par exemple Canard 1 582 écume,
2 484 = 2 478 bulles + 6 brume), cartes de mouillage qui sèchent, aucune erreur GPU, 60 i/s (Fontaines croisées
43,3, contre 40,8 avant). À l'œil : le canard luit sans foncer, la boule de bois fonce et luit.

## Reste du plan

Lot 4 (obstacles cinématiques de forme quelconque) et lot 5 (viscosité non newtonienne et thermique) : non commencés.
