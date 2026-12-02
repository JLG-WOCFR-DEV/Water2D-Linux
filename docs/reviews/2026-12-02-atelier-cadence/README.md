# Barre de l’atelier et cadence interactive

## Retour du lâcher A/B dans la boucle interactive

GTX 1070, Chromium headless avec Vulkan, SSFR 1280 × 800, 4 000 particules et qualité automatique désactivée. Le harnais remplace uniquement le code de traversée BVH dans le shader d’ombrage pour les passages « avant ». Chaque passage ouvre une page fraîche. Le bain passe 24 ticks en pause et la planche part à +25°, 37 unités au-dessus du niveau relevé, aux vitesses initiales verticale −160 et horizontale +138. Le harnais relance la boucle rAF et conserve les lots achevés jusqu’au franchissement du 36e tick. Ordre avant, après, après, avant. Le niveau d’eau après préparation varie entre sessions. La comparaison par état gelé est disponible dans la [note sur les intersections](../2026-12-02-profil-ssfr/intersections/README.md).

Avec la cible par défaut de **30 images/s**, les quatre passages achèvent 19 images pendant 37 ticks. La durée médiane du lot achevé est de 22,6 et 23,1 ms avant, puis de 19,8 ms dans les deux passages après. Les intervalles entre images achevées se situent autour de 33 ms en médiane avec cette cible. Le temps de télémétrie non nul varie de 3 à 4,5 ms en médiane selon le passage et inclut l’attente de travaux GPU antérieurs à la copie. [Mesures à 30 images/s](cadence-30.json)

## Pistes pour le rejeu et les interfaces

- **Premier scénario rejouable.** En faire une scène de démonstration explicite. Une nouvelle session restaure les compteurs d’adaptation et l’horloge. Une graine privée initialise exactement les particules, puis le même nombre de ticks prépare le bain. Caler le point de départ sur le niveau mesuré. Le lien du scénario contient un angle validé. Vérifier deux rejeux, le sens du premier contact pour les deux inclinaisons et la sortie pendant la phase de stabilisation. La bibliothèque de scène conserve des objets et réglages, tandis que le rejeu reconstruit l’eau par la graine et les commandes.
- **Pont NSH et GPUI.** Le prototype Rust a un précédent pour le reset et le rejeu de la cuve sur Linux et WebAssembly. Le premier contrat commun peut décrire une graine, les commandes par tick et un état de lecture. La prise en charge native de la planche dépend du portage des corps flottants et des émissions. Un petit adaptateur de commandes pour la barre et l’inspecteur peut précéder ce portage.
- **File GPU.** La télémétrie publie les corps et le niveau avant le guide. La fin de file conditionne la réutilisation des ressources du lot. Les attentes mesurées justifient un profilage séparé des soumissions et des lectures avant de déplacer le point de synchronisation.

## Cible de 60 images/s

Quatre nouveaux passages avec `fps=60`, vérifié via l’état de qualité, et les mêmes paramètres de départ. Le lot complet inclut le solveur, le rendu et l’attente de fin de file. L’intervalle entre deux lots achevés compte aussi le retour à la boucle d’animation.

| Mesure | Avant le BVH optimisé | Après le BVH optimisé |
|---|---:|---:|
| Médianes des durées de lot | 22,8 et 22,7 ms | 19,7 et 19,3 ms |
| Médianes des intervalles | 33,5 et 33,3 ms | 33,5 et 34,1 ms |
| p95 des intervalles | 38,4 et 38,6 ms | 37,9 et 38,5 ms |

Quatre passages à 19 images sur 37 ticks, en général deux ticks physiques par lot. La réduction du temps de travail laisse de la marge à la cadence observée. Le seuil de 16,7 ms reste ouvert. [Mesures à 60 images/s](cadence-60.json)

## Coût résiduel après l’optimisation du BVH

Diagnostic par retrait dans le shader sur 36 états gelés du lâcher à +25°. Le masque 1 retire le cadre, 2 le robinet, 4 le décor (estrade et studio), 8 le chemin du corps principal. Les masques 3, 5, 6 et 7 combinent les trois éléments statiques. Chaque retrait supprime l’intersection et la couleur correspondante. Il peut aussi changer la profondeur opaque et donc la couverture de l’eau. Les médianes de `complet − variante` valent 3,41 ms pour le cadre, 0,73 ms pour le robinet, 0,12 ms pour le décor et −1,62 ms pour le corps. Le signe du dernier écart illustre la dépendance au chemin résultant. Le cadre et le robinet réunis valent 4,62 ms. La suite envisagée est un masque de candidats conservatif pour le cadre avant le calcul habituel d’intersection, avec mesure du coût du masque et de la traversée. [Timestamps bruts](ombres-residuelles.json)

## Interface vérifiée dans Chromium

À 390 × 844, la barre compacte mesure 61 px au repos. Elle garde Agiter, Sélectionner, Ajouter et Pause à portée, ainsi que Pas en pause. Plus ouvre le ralenti, le recentrage, les commandes d’eau et les commandes de scène. Aide ouvre les raccourcis et l’interrupteur de conseils contextuels. Les contrôles ont vérifié l’état initial désactivé, le retour du focus par Échap, la préférence après rechargement, les réglages de poussée avec et sans conseil, l’accès depuis le bureau et l’ouverture volontaire d’une expérience guidée.

## Essai de réciproque dans la traversée

Sur chaque rayon, la variante calcule une réciproque, effectue les produits par boîte et revient aux divisions dans une marge autour de l’égalité. Sur 36 états du lâcher, elle prend 11,10 ms en médiane contre 10,64 ms pour le shader en place. Les deux sorties GPU et les sept captures finales concordent. La version en place est conservée. Le harnais de comparaison des intersections charge cette variante comme version 0 et le shader en place comme version 1. [Extrait WGSL](reciproque.wgsl) · [Mesures](reciproque.json)

## Reproduction

Après construction de `dist` avec Portly, lancer ces commandes depuis la racine du dépôt via des tâches Portly temporaires.

```sh
node docs/reviews/2026-12-02-atelier-cadence/cadence.mjs dist /tmp/cadence-60.json 60
node docs/reviews/2026-12-02-atelier-cadence/ombres-residuelles.mjs dist /tmp/ombres-residuelles.json
node docs/reviews/2026-12-02-atelier-cadence/interface.mjs dist /tmp/interface.json
```

## Faisabilité du masque écran du cadre

Projection CPU des boîtes du BVH réellement envoyé au GPU, sur des tuiles de 16 px. Les positions de caméra et les dimensions sont celles du renderer sur cinq poses. Une boîte qui croise le plan de la caméra marque toutes les tuiles. La projection ajoute deux pixels de marge autour des boîtes visibles pour cette estimation.

Sur le cadrage du lâcher, une boîte racine écarte 62,4 % des tuiles, contre 63,2 % avec 256 boîtes. De face et de côté, elles écartent toutes deux 74 %. En plongée rapprochée et sous l’eau, toutes les tuiles restent candidates. Ce découpage apporte donc peu de rejet supplémentaire par rapport à la boîte racine déjà testée par le shader. La couverture seule donne un plafond de rejet, sans mesure du temps GPU. [Couverture par caméra](couverture.json) · [Harnais](couverture.mjs)

Compilation, lint et 1 320 tests réussis, avec un test ignoré. Le contrôle Chromium du mobile et de la préférence d’aide est détaillé dans [interface.json](interface.json).
