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

## Comparé à de vraies images (29 décembre, second passage)

Références regardées, aucune n'entre dans le dépôt :
[bulles dans une mare](https://commons.wikimedia.org/wiki/File:Bubbles_at_tide_pools_2.jpg),
[écume à Karekare](https://commons.wikimedia.org/wiki/File:Bubbles_in_sea_foam_on_Karekare_beach.jpg),
[écume de plancton](https://commons.wikimedia.org/wiki/File:Plankton_creates_sea_foam_3.jpg) ; vidéos :
[bord d'une nappe de mousse au ralenti](https://www.youtube.com/watch?v=iviJKYI4LMI),
[rochers vus de haut](https://www.youtube.com/watch?v=cBZK44a9NFM),
[ressac](https://www.youtube.com/watch?v=dynag8n3CSI),
[vague déferlante dans un canal vitré](https://www.youtube.com/watch?v=sGCoqRLrlZE).

| Ce que montrent les images | Avant | Maintenant |
|---|---|---|
| La mousse fine est d'un blanc uni | Traînées grises (relief, creux sombres) | Relief tenu entre 0,84 et 1,12, piqûres faibles |
| Le bord d'une nappe est fait de bulles | Bord en brume | Le seuil suit la hauteur des petites bulles quand on les voit |
| Bulles de toutes tailles, les grosses rares ; on voit l'eau au travers, la pièce s'y reflète, liseré blanc | Anneaux pâles d'une seule taille | Deux couches (la seconde à 0,36), rareté selon le rayon, reflet de la pièce ; une bulle est entière ou absente (`sampleDomeLayer` lit la mousse à son centre) |
| De loin, un réseau autour de trous | Deux réseaux additionnés : des paquets | Une phase à la fois hors du relais, trous plus marqués (`FOAM_HOLES_WEIGHT` 0,62) |
| Contre la vitre, une bande blanche à la ligne d'eau | Rien | `foamAtGlass` : 0,5 à 4 mm au-dessus, 1 à 10 mm au-dessous |
| Sous le choc, un panache blanc dense | Points épars | Bouffées plus denses et grenues, 90 % d'opacité au plus (`plumes`, `10-cloud.wgsl`) |

Cuve ronde : l'écume y était coupée, elle ne venait pas des flocons comme écrit d'abord ici. Paroi ronde ajoutée aux particules
et au champ ; elle ne sert pour l'instant qu'au pilote `cuve-ronde`. « La mer qui s'allume » reste sans écume (`foamless`,
`runtime.ts`) : elle y cachait les étincelles. Le bocal aussi.

Coût, 1440 × 900, GPU libre, une passe, `grand-splash` à 2,2 s : 18,1 ms de près (17,6 avant), 10,5 en vue large (10,1 avant),
13,4 contre la vitre (pas de mesure avant).

Contrôles repassés : les quatre ci-dessus et `glowing-sea-check`.

## Reste

- Verdict de l'utilisateur. M4 et Safari non mesurés.
- La mousse n'est pas aussi serrée que sur les photos de mousse vieillie : nos bulles se touchent peu.
- Par la vitre, un déferlement réel est plus blanc et plus épais que le nôtre.
