# Ouverture plus rapide et vagues espacées de la crique · 29 décembre 2026

Branche `feat/crique-suite`, lot 3 du [point du 27 décembre](../../../ROADMAP.md#point-du-27-décembre-2026--ordre-des-travaux).
Fusionné sur `modernisation/2026-12` le 29 décembre, pas encore en ligne.

## L'ouverture, dans toutes les scènes

On cherchait le coût de la roche ; le profil a montré plus gros ailleurs. Rien ne change dans l'image ni dans l'eau.

| Cause | Avant | Après |
| --- | --- | --- |
| Conversion de la photo d'ambiance en demi-flottants (`toHalf`) : deux tableaux créés pour chacune de 6 millions de valeurs | 3 s environ, à chaque ouverture | 0,04 s |
| Dessin : 30 programmes du GPU demandés seulement une fois ceux du solveur finis | prêts à 8,3 s | prêts à 3,1 s |
| Matière, matériaux, pompe : programmes demandés un par un | 0,5 s de file | demandés ensemble (`compileTogether.ts`) |
| Roche : distances, volume, mailles coupées | 1,1 s en Standard, 2,9 s en Haute | 0,5 s en Standard |
| Formes des objets (`shapeQuadrature`), boîtes fixes (`boxDistance`, `fixedFractions`) | — | moitié moins de temps ou mieux |

Durée jusqu'à la première image, GTX 1070, Standard, serveur de développement, ancien et nouveau code à tour de rôle sur une
machine **chargée par une autre session** : crique 11,2 et 10,9 s → 6,7 et 6,1 s ; moulin 16,7 → 11,0 s (une ouverture chacun).
La cible de 5 s n'est pas prouvée : à remesurer machine libre, sur le paquet construit.

**Ce qui reste** : les 187 programmes du solveur, 4 à 5 s. Beaucoup sont des variantes (champs, bac mobile, sel, réservoir) dont la
scène ne se sert pas. Les compiler après la première image est la prochaine piste ; il faut alors attendre la variante avant le
geste qui la demande, sans fausser le retour arrière.

**Preuves d'identité** : empreintes égales entre `e582cfba` et la branche pour la roche, les mailles coupées, le volume et le
nombre de particules (crique, plage, vases, Torricelli, moulin, écluse, cuve ronde, en Standard et en Haute), pour la quadrature
des objets et pour la photo.

Eau de la crique après 2 à 12 s de vagues : mêmes bits que la version en ligne, six empreintes sur six. Les 46 expériences
s'ouvrent sur la GTX 1070 (serveur de développement, qualité automatique) sans erreur ni avertissement du GPU. M4 et Safari non essayés.

**Règle** : dans `create` et `compile`, on demande tous les programmes avant d'en attendre un. La vérification du source
(`getCompilationInfo`) s'attend après, jamais avant : elle passe derrière tout ce que le navigateur a déjà en file.

## Vagues hautes et espacées

Menu Forces, « Machine à vagues », dans la crique : « Régulières » (celles d'avant, par défaut) ou « Hautes, espacées ». Le menu
Forces n'y était pas : il remplace le bouton « Vagues », comme sur la plage (`pistonOnly` : ni gravité ni jet), et « Un coup de
batteur » s'y trouve aussi. Dans tous les menus Forces, l'option choisie ne pâlit plus sous la souris.

Le batteur pousse toute sa course (6 cm) en 0,4 s puis recule en 1,6 s : `WaveMakerSpec.pushSeconds`, facultatif, journalisé comme
le reste. Sans lui la formule d'avant est inchangée.

| Vagues, Standard | Eau au plus haut sur la rive | Entre deux vagues | Vasque |
| --- | --- | --- | --- |
| Régulières, 1,25 s | 760 à 1 040 particules | 290 à 340 | 450 à 600 |
| Hautes, espacées, 2 s | 2 000 à 2 200 | 130 à 290 | 430 à 780, regarnie à chaque vague |

Essayé autour : une poussée de 0,25 à 0,3 s blanchit l'eau contre la plaque ; une vague toutes les 2,2 s rencontre le reflux et porte
moitié moins ; 2,5 à 3,6 s donne une vague isolée, moins blanche.

## Contrôle

`node scripts/cove-check.mjs` gagne `spaced` (chaque vague monte, se retire et regarnit la vasque), et le retour arrière passe
maintenant par un changement de vagues.

## Reste du lot 3

Une seconde roche, si la première plaît.
