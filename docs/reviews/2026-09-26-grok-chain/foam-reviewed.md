# RG26-3 — Écume et bulles, proposition relue

Préparation reçue de Grok, corrigée par Codex. **API à définir ; aucune des treize nouvelles commandes n’est implémentée.** Ce document prévaut sur les règles de `03-response.json`.

## Corrections de relecture

- Pas de panneau de commandes inertes en attente du moteur, ni d’activation mémorisée d’un effet absent. Le `withheld` proposé par Grok signifie ici **non livré à l’utilisateur**, pas « visible désactivé ».
- Ne pas transformer le whitewater existant en quatrième population indépendante par simple vocabulaire. Le moteur peut réutiliser ses populations ; il doit distinguer les capacités d’écume reconstruite, d’écume particulaire et de bulles sans double comptage.
- Les libellés fournis en anglais sont traduits ci-dessous. Les clés proposées sont des noms de spécification, pas des IDs ou champs de sauvegarde déjà validés.
- La conservation des clés inconnues à l’import est une décision de schéma/validation réservée au backend ; elle n’est pas autorisée par cette proposition UI.
- Désactiver un effet exige un contrat explicite : couper l’émission, cacher les particules existantes ou les laisser mourir sont trois comportements différents. Aucun n’est supposé à partir du seul bouton.

## Couverture des options

| Groupe | Libellé FR | Sens à garantir par l’API |
| --- | --- | --- |
| Écume de surface | Activer l’écume | État effectif et sort des particules existantes ; distinction de l’écume reconstruite |
| Écume de surface | Couleur | Couleur optique, avec espace colorimétrique défini |
| Écume de surface | Opacité | Couverture optique, pas densité de liquide |
| Écume de surface | Seuil d’apparition | Condition d’émission, distincte d’une intensité visuelle |
| Écume de surface | Durée de vie | Temps de simulation, pause comprise selon contrat |
| Écume de surface | Taille des particules | Unité et rayon/diamètre explicites |
| Écume de surface | Maintien à la surface | Attraction appliquée à l’écume, pas force supplémentaire au liquide |
| Bulles immergées | Activer les bulles | Activation effective et comportement à désactivation |
| Bulles immergées | Couleur | Couleur optique avec occultation/atténuation cohérentes |
| Bulles immergées | Opacité | Opacité des bulles |
| Bulles immergées | Durée de vie | Vie des bulles et extinction à la sortie de l’eau |
| Bulles immergées | Taille des bulles | Unité définie par le moteur |
| Bulles immergées | Remontée | Vitesse ou force de remontée selon API ; ne pas présenter arbitrairement un multiplicateur comme une densité |

Unités, bornes, défauts et budget ne sont pas définis par Grok. Préserver les valeurs de paramètres lorsqu’on désactive un effet ; l’état transitoire d’émission, lui, dépend du contrat. Sur un backend incompatible, conserver les préférences sans annoncer que l’effet tourne. En capacité limitée, afficher la limite et l’état effectif retournés par le moteur. L’absence d’écume dans une eau calme n’est pas automatiquement un bug.

## Livrable UI après API

Deux groupes distincts, activation, paramètres étiquetés et aide visible reliée aux champs. Reset par groupe vers des défauts validés ; aucune modification collatérale des paramètres du liquide. Valeurs locales et export de scène sont deux contrats différents, à coordonner avec RG26-8.

## Acceptation future

Isoler chaque effet, provoquer un impact puis revenir au calme ; vérifier émission, évolution, extinction, remontée et occultation. Tester off/on, pause/reprise, changement de backend, limite de capacité, reset d’un seul groupe et restauration locale. Vérifier Tab/Entrée/Espace/flèches, champs numériques et largeur 320 px. Les tests moteur et humains restent à exécuter ; aucun de ces scénarios n’est livré comme preuve par cette mission.
