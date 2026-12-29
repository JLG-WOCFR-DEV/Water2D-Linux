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

**Ce qui restait** : les programmes du solveur, 4 à 5 s, dont beaucoup de variantes que la scène n'emploie pas. C'est l'objet de la
seconde partie, plus bas.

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

## Seconde partie : ne préparer que ce qui sert

Branche `feat/ouverture-variantes`, 29 décembre.

Le solveur existe en 202 à 206 programmes : champs, bac mobile, objets, sel, réservoir, bord ouvert, batteur. Une scène en emploie
une trentaine à la fois. Seuls ceux-là sont compilés avant la première image ; les autres suivent, quatre par quatre, derrière
l'eau qui bouge déjà, d'abord ceux qu'un premier geste demanderait (un objet, le batteur, un bac secoué).

- `apic/pipelineVariants.ts` : une seule règle nomme la variante qu'un pas exécute (`variantSuffix`) et prédit celles de
  l'ouverture (`openingPipelines`). Tout nouveau programme du solveur doit y entrer.
- `ApicSim3d.compileRest`, lancé par `runtime.ts` après « prêt ». Un solveur créé sans lui (les bancs) compile à la demande.
- Un pas qui demande un programme pas encore prêt le compile sur place et le note dans `lateCompiles`. L'ordre des pas ne change donc
  jamais, ni le retour arrière : au pire une image est retenue.

Durée jusqu'à la première image, GTX 1070, Standard, serveur de développement, ancien et nouveau code à tour de rôle (deux ouvertures
chacun, une première non comptée) :

| Scène | Avant (`1002ae4f`) | Après |
| --- | --- | --- |
| Crique | 5,77 et 5,69 s | 3,29 et 3,28 s |
| Moulin | 5,77 et 5,62 s | 3,34 et 3,25 s |
| Bac au repos | 5,40 et 5,50 s | 3,00 et 3,12 s |

La cible de 5 s est tenue ici, et en Haute aussi (crique 4,5 s, moulin 4,2 s, une ouverture chacun). Tout est prêt environ 4 s après la
première image ; pendant ce temps aucune image n'attend plus de 22 ms en Standard (35 ms dans « La mer qui s'allume » en Haute).

Un objet lâché à l'instant même de la première image la retient 0,28 s, une fois ; 0,3 s plus tard, rien ne se voit.

Vérifié : les 46 expériences s'ouvrent sans erreur ni programme en retard ; l'eau de la crique garde ses six empreintes ; retour arrière,
crique, objets contre les vitres, pinceau, vanne et composition passent. Non essayé : M4, Safari, paquet construit, toute première visite
(cache du pilote vide).

**Contrôle** : `node scripts/opening-check.mjs [--only …] [--tier …] [--parallel 2]` ouvre les expériences et échoue si un programme
manque à l'appel, si la page signale une erreur ou si la préparation ne finit pas. Sans `--parallel 1`, ses durées ne valent rien.

## Reste du lot 3

Une seconde roche : faite, [« Le souffleur »](souffleur-2026-12.md).
