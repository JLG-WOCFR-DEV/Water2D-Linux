# L'écume en radeau de bulles (29 décembre 2026)

Branche `exp/overclock-foam`, au-dessus de `feat/crique`. Demande de l'utilisateur : « le plus réaliste possible ». Réglage par
défaut sur cette branche ; `?foam=classic` rend l'écume d'avant (quelques pixels d'écart sur 1,3 million).

## Le principe

L'écume qui flotte n'est plus une somme de taches portées par des particules, mais une épaisseur portée par l'eau : un champ vu de
dessus (`foamFieldStep`, 256 cases au plus grand côté), nourri par le déferlement, le brassage et les flocons, emporté par le
courant, et qui s'égoutte. Les flocons restent dessinés en l'air, vus de dessous, contre les vitres, et dans les bacs qui ne sont
pas rectangulaires. Le motif (dentelle, petites bulles, grosses bulles) est calculé une fois au départ (`foamBake.wgsl`).

Repris de Swash (Zicore) par Overclock.js (Cookiebubba), MIT tous les deux, mentions dans les fichiers.

## Ce qui a été corrigé depuis l'essai (`b41f7af6`)

| Défaut vu | Cause | Correction |
|---|---|---|
| Plâtre gris | Relief trop marqué, teinte mate | Lumière qui diffuse longtemps dans la mousse : blancheur en τ/(1+τ), ombrage doux |
| Perles blanches opaques | Grosses bulles couvertes à 58 % ou plus | Film clair, bord fin vers la lumière, image du soleil ; l'eau se voit au travers |
| Bords découpés | Seuil étroit | Épaisseur continue (`foamProfile`) : la mousse mince laisse voir l'eau |
| Rien à la naissance d'une vague | Le champ n'avait pas encore de matière | Les flocons portent l'écume jusqu'à ce que le champ la prenne |
| Ancienne écume de près | L'œil dans le bac, la profondeur de l'eau n'était pas écrite | Écrite en négatif, lue par la mousse seule (`waterDepthOut`, `waterMet`, `taa.wgsl`) |
| Plaque sans trous | Champ sans limite douce | Les sources s'éteignent entre 0,7 et 2,2 d'épaisseur |
| Mousse éparse en pétales (« Grand splash ») | La déformation qui casse les contours ronds allait trop loin (30 mm par unité de pente) : le champ se repliait et se découpait | Tourbillons plus larges, 14 mm : plus de repli ; le filet sombre le long du rocher de la crique disparaît aussi |
| Flocon en l'air qui trouait la nappe | Il la remplaçait | Il se pose dessus |

Les réglages du menu Aspect agissent aussi sur elle : quantité, opacité, taille, durée, regroupement.

## Mesures (GTX 1070, 960 × 600, GPU libre, une passe)

`grand-splash` à 2,2 s : 6,4 à 6,7 ms avec l'ancienne écume, 6,3 à 6,6 avec la nouvelle ; de près 9,0 contre 9,5 à 9,6.

## Contrôles

`foam-compare-check`, `aspect-check`, `cove-check`, `time-travel-check` ; l'eau n'est pas touchée. Dans `aspect-check`, le seuil de
visibilité passe de 0,05 à 0,03 : le curseur des rides y était déjà à 0,052 avant (bruit mesuré : 0).

## Reste

- Verdict de l'utilisateur. M4 et Safari non mesurés.
- À moins de 20 cm, les ouvertures de la mousse épaisse se lisent encore un peu comme des pastilles grises.
- Contre une vitre et dans les bacs ronds, la mousse vient encore des flocons.
