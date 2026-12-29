# Trois mousses : robinet, mer, bain moussant (29 décembre 2026)

Branche `exp/overclock-foam`. Demande de l'utilisateur : bien distinguer les trois, à partir de recherches, la durée d'abord.
Menu « Aspect », partie Écume. Sans choix, l'eau de l'expérience : mer pour la crique, la plage, l'île, les marées, ou avec l'aspect
« Mer » ; robinet partout ailleurs. Dessin seul, l'eau reste identique au bit près. Le choix entre dans `ui/composition.ts`.

## Ce que dit la recherche, ce qu'on en a fait

| | Robinet | Mer | Bain moussant |
|---|---|---|---|
| Pourquoi | Deux bulles qui se touchent fusionnent | Le sel l'empêche dès 0,175 mol/L [1] | Un tensioactif tient les films |
| Bulles entraînées (rayon) | 0,45 à 2,6 mm, peu nombreuses | 0,25 à 2 mm, 2,7 fois plus pour le même air [2, 3] | 0,25 à 1,6 mm |
| Aspect | Grosses bulles claires, peu de blanc | Fine, blanche, nuage laiteux dessous | Des monts de plusieurs centimètres |
| Durée | Divisée par e en **2,54 s** [4] | en **3,85 s** [4] | Hauteur (1 + t/60 s)^−0,115 : **−12 %** à 5 min, **−21 %** à 15, **−27 %** à 30, par rapport à 1 min [5] |
| Avec l'âge | S'ouvre | S'ouvre | Rayon en √(1 + t/140 s), doublé en 7 min [6] ; liquide de 12 à 1 %, on voit dedans [7] |

La loi du bain est ajustée sur la moyenne des six compositions mesurées de bout en bout dans le brevet [5] (88,7, 79,2, 68,8 et
64,5 mm après 1, 5, 15 et 30 min). Un autre brevet [8] note la mousse de bons bains moussants 4,0 à 4,6 sur 5 après 20 min.
L'opacité vient du chemin que fait la lumière avant de changer de sens, (3,0 + 0,28/ε)·R [7].

Choix visuels, faute de mesure trouvée : rayon de départ des bulles du bain (0,45 mm), épaisseur des monts (cinq centimètres au
plus), les bornes exactes des tailles de bulles, part de liquide au départ.

## Le défaut trouvé en mesurant

`scripts/foam-kinds-check.mjs` relit le champ une fois les sources coupées. L'écume livrée le matin ne suivait pas la durée annoncée :
les flocons vivants la nourrissaient sans cesse, son total ne baissait presque pas en 5 s. Un flocon ne fait plus qu'apporter son
écume (moins d'une seconde), le champ seul s'efface. L'arrondi des demi-flottants l'usait aussi trop vite, et aurait faussé le bain :
il est tiré au sort (`halfRound`). Mesuré ensuite : 2,52 s, 3,88 s, et pour le bain 0,741 de la hauteur pour 0,742 attendu sur une
demi-heure (horloge accélérée), 0,87 pour 0,94 sur une minute au rythme réel : les monts s'affaissent un peu en plus de vieillir.
L'écume du robinet et de la mer part donc plus vite qu'avant.

L'empreinte de l'eau dans `aspect-check` portait sur zéro octet (`.slice().buffer` d'un `ArrayBuffer`) : corrigée, le contrôle passe.

## Le bain moussant

`bathMounds` (`09-foam.wgsl`) : le rayon marche au-dessus du champ d'épaisseur relevé en monts (couche 4 de `foamBake`), jusqu'à y
entrer ; coupe nette contre la vitre. Les bulles sont un pavage de cellules serrées (couche 3). Sur les photos regardées, la mousse
jeune scintille d'un éclat par bulle et la vieille est un réseau d'arêtes sur plusieurs profondeurs : repris. Elle ne suit pas l'eau
très lente ni l'eau calmée. Son champ est gardé chaque seconde pour le retour arrière (`keepFoam`).

## Limites

- L'œil dans l'eau voit la mousse collée sous la surface, dans les trois sortes : bulles et voile, éclairés à travers son
  épaisseur (`fromBelow`, `foamShadeFs`). Pas de monts de ce côté : ils sont au-dessus. À travers une vitre, l'œil dehors sous le
  niveau de l'eau, le dessous de la mousse n'est pas dessiné.
- Le produit ne change pas l'eau elle-même : ni tension de surface, ni vagues amorties.
- Sous un jet, les monts continuent d'avancer avec l'eau qui les porte (avant, ils y restaient figés, d'où une marche droite). Il
  reste un sillon courbe devant le canard.
- GTX 1070, 1440 × 900 : 11 ms en robinet ou en mer, 13 à 16 ms en bain moussant, vue large ; 20 à 24 de près. Ni M4, ni Safari.

## Sources

1. Lessard et Zieminski 1971, cités par [2].
2. Harb et Foroutan 2019, <https://agupubs.onlinelibrary.wiley.com/doi/abs/10.1029/2019JC015337>
3. Harb et Foroutan 2022, <https://acp.copernicus.org/articles/22/11759/2022/>
4. Monahan et Zietlow 1969, <https://agupubs.onlinelibrary.wiley.com/doi/abs/10.1029/JC074i028p06961>
5. Brevet US 5 336 446, tableau I (4 × 10⁻⁴ de matière active)
6. <https://arxiv.org/pdf/2310.05081> (viscosité divisée par deux en 6 à 10 min, −60 % en 10 min : grossissement des bulles)
7. Vera, Saint-Jalmes et Durian 2001, <https://perso.univ-rennes1.fr/arnaud.saint-jalmes/FoamOpt.pdf>
8. Brevet US 5 773 397
