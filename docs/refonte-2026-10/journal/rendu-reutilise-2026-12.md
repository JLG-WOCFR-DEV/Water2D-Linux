# Le rendu garde ce qui ne change pas · 30 décembre 2026

Branche `perf/rendu-reutilise`, depuis `312a55c9`. Lots 1 à 3 de l'audit du 30 décembre.

## Trois défauts corrigés

- **Bloom coupé** : ses sept filtres tournaient encore. Ils ne tournent plus ; l'image finale lit une texture noire.
- **Antialiasing coupé** : l'image passait seule à 100 % alors que le panneau disait 65 %. Il dit maintenant 100 %, grise les autres
  choix et explique pourquoi. Le choix revient avec l'antialiasing.
- **Antialiasing remis** : il mélangeait l'image avec une autre, vieille de plusieurs secondes. Il repart de zéro (`forgetHistory`).

## Ce qui est gardé d'une image à l'autre

- `render/core/reuse.ts` : une vue par texture (`viewOf`), un groupe par programme et par ressources (`BindGroups`). La texture du
  canevas change à chaque image : sa vue n'en vient jamais.
- Les réglages du bloom s'écrivent en une fois. Deux lissages de densité en double sont retirés. Une couche vide (jets, écume,
  bulles) est effacée une fois, pas à chaque image.
- **L'eau en pause n'est plus refaite quand seule la vue tourne** : densité, flous, normales et caustiques restent
  (`sameWater`). Elle est refaite dès qu'un réglage envoyé à la carte ou une ressource change : retour arrière, objet, bac, surface fine,
  instant du ralenti. Soleil et lampes tournés en pause : la lumière est toujours refaite.

| Par image, « Le bac au repos » | Avant | Après |
| --- | --- | --- |
| Vues créées | 123 à 140 | 1 |
| Groupes créés | 45 à 49 | 0 |
| Écritures de réglages | 15 ou 16 | 8 ou 9 |
| Calculs lancés, en pause, la vue tourne | 7 | 1 |
| Processeur, eau en mouvement | 1,4 ms | 0,9 ms |
| Processeur, en pause, la vue tourne | 0,6 à 0,7 ms | 0,3 à 0,4 ms |

Images avant et après identiques au pixel sur « Le bac au repos », « La plage » et « La crique » ; sur « Le moulin », même écart
qu'entre deux passages de l'ancienne version.

**Durée d'une image**, GTX 1070 libre, 1280 × 800, qualité par défaut (médianes, avant puis après) :

| Scène | Eau en mouvement (`compare-builds.mjs`) | En pause, la vue tourne |
| --- | --- | --- |
| Le bac au repos | 8,7 → 8,4 ms | 3,9 → 3,2 ms (−19 %) |
| La crique | 15,4 → 15,4 ms | 7,2 → 6,5 ms (−11 %) |
| Le moulin à eau | 32,9 → 32,9 ms | 11,1 → 9,4 ms (−16 %) |
| La mer qui s'allume | 19,5 → 19,2 ms | 7,7 → 6,8 ms (−11 %) |
| La plage | 16,5 → 16,3 ms | 4,6 → 3,6 ms (−22 %) |
| Le canal d'essai | 10,3 → 10,5 ms | |
| Grand splash | 11,9 → 11,5 ms | |

Quand l'eau bouge, l'écart (de −4 à +2 %) reste sous le seuil de 5 % où une seule mesure compte : pas de gain à annoncer. Le temps est
dans le solveur. Au moulin, les mesures par passe donnent environ la moitié du temps à la pression et à la densité (multigrille) : c'est le lot 4.

**Règles**

- Une vue de texture se prend par `viewOf`, un groupe du rendu par `this.bindGroups.get`.
- Dans `runtime.ts`, `redrawPaused()` pour ce qui ne touche que la vue ; `invalidatePausedFrame()` pour tout le reste.
- Un nouveau réglage de l'image qui change l'eau passe par l'uniforme de l'image ou par une ressource liée : `sameWater` le voit seul.
  Sinon, il faut le lui dire.

## Vues et mesures

Menu Vue, dessinées sur une coupe qu'on déplace, lues dans les mailles du solveur (`pressureExport.wgsl`, `17-inspect.wgsl`) :

- **Cases actives** (6) : mailles d'eau, mailles contre l'air, solides.
- **Divergence** (7) : ce que le calcul de pression laisse, en s⁻¹.
- **Erreur de densité** (8) : mailles trop ou pas assez remplies, loin de l'air.
- **Flèches de vitesse** (9).
- **Historique de l'image** : ce que l'antialiasing garde ou rejette.

Mode expert (`ui/EngineMeasures.ts`) : temps entre deux images, du processeur et de la carte, médiane et 95 % ; coût des passes par
famille, à la demande car il ralentit l'eau ; **compte de l'eau**. Rien de tout cela ne coûte quand on ne regarde pas.

Le compte trouve les particules une par une (`apic/waterCount.wgsl`), sans se fier aux compteurs du solveur ; une première version
comparait un compteur à lui-même et ne pouvait rien voir. Sur onze scènes, rien ne manque, y compris quand la vague du galet passe
par-dessus le verre (2,939 L dedans, 0,128 L sortis, gouttes en vol comprises). Une particule abîmée exprès est signalée.

**Pas fait** : les vues « trajets optiques » et « part de chaque lumière ». Elles touchent le programme de l'image finale et iront avec
les lots 5 et 6, qui le modifient.

## Contrôles

- `scripts/render-reuse-check.mjs --parallel 6` : eau gardée contre eau refaite, bloom, résolution, historique.
- `scripts/engineer-views-check.mjs` : chaque vue, les chiffres des mailles, le compte de l'eau, les passes.
