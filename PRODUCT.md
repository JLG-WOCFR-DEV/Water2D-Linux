# Water2D — produit

<!-- impeccable:product-schema 1 -->

Proposition RF-04, 4 octobre 2026. Fondée sur le plan accepté ; revue humaine
de G0 encore ouverte. Les cibles ci-dessous ne sont pas des résultats acquis.

## Platform

web

## Users

L'entrée principale proposée est la personne curieuse qui ouvre un bac et
essaie un geste, sur ordinateur ou téléphone. Le joueur construit ensuite une
composition ; l'utilisateur clavier ou lecteur d'écran doit disposer d'un
parcours compréhensible ; l'expert active Lab pour mesurer et régler précisément.

## Product Purpose

Un atelier d'eau que l'on manipule directement, observe et retrouve. La première
minute doit permettre ouvrir → agiter → ajouter → annuler → enregistrer → retrouver.
L'eau, le bac transparent, le robinet et les objets donnent le contexte physique.

## Positioning

Manipuler la matière dans un atelier conservable : gestes immédiats, scènes,
objets, temps contrôlé et diagnostic à la demande. Aucun record de population
ou de fidélité physique n'est revendiqué sans mesure du build courant.

## Operating Context

Application locale WebGPU, FR puis EN, sans compte ni service requis pour les
parcours de base. Souris, tactile, stylet et clavier ; manette prévue au plan.
La scène conserve aujourd'hui la composition, pas l'eau instantanée. Toute
sauvegarde future d'état approximative doit être distinguée du rejeu exact.

## Capabilities and Constraints

- Produit actuel conservé jusqu'à G-SWITCH ; nouveau moteur derrière `?engine=next`.
- MLS-MPM est un candidat soumis à G-SOLVER ; le repli PBF reste possible.
- Pause, pas et ralenti séparent temps simulé et affichage ; retour/rejeu à qualifier.
- Bibliothèque, undo/redo, scènes et export/import doivent rester fiables.
- Aucun réglage de physique selon les FPS. Le rendu seul peut adapter sa qualité.
- Pas de comptes, collaboration ou serveur de partage sur le chemin critique.
- Pas de FFT ocean, Hillaire, DOF cinématique ou déploiement dans cette refonte.
- Les hypothèses de performance seront calibrées par RF-03 puis RF-20.

## Brand Commitments

Nom Water2D, vocabulaire concret (« Agiter », « Verser », « Saisir »), atelier
aquatique et assets existants. Garder le canard, les objets et le robinet comme
sujets du jeu. L'interface explique une action ou un état, sans détails de kernels.

## Evidence on Hand

[Bilan et plan](docs/refonte-2026-10/README.md), [revues historiques](docs/reviews/),
code actuel et critique locale du 12 septembre, préservée sans modification.
Ces preuves ont des limites par build et matériel. La baseline W0, les tests
de cinq personnes et l'acceptation visuelle de la refonte ne sont pas encore acquis.

## Product Principles

1. L'eau occupe l'écran ; les outils sont liés au geste courant.
2. Un geste produit un retour immédiat ; aucun état manquant ne se cache par animation.
3. Simple d'abord, précision et mesures dans Lab ; un paramètre a une définition unique.
4. Enregistrer et retrouver est une promesse vérifiable ; la valeur affichée est appliquée.
5. Qualité demandée/effective, approximations et qualification restent explicites.

## Accessibility & Inclusion

Parcours clavier complet, focus modal restitué, résumé textuel de scène et
messages d'état non envahissants. Cibles tactiles d'au moins 44 px, contraste AA,
état indépendant de la couleur, mouvement réduit, FR/EN sans rechargement.
Les essais au lecteur d'écran et sur appareils tactiles réels sont distincts
des audits automatisés ; ils ne seront jamais déduits d'un score axe.

## Validation RF-04

[Protocole cinq personnes](docs/refonte-2026-10/user-test-protocol.md).
Décisions proposées à G0 : entrée curieuse/Simple, Lab à la demande, maintien
des assets et verbes, parcours conservable. La priorité mobile est proposée
d'après le plan ; la disponibilité de participants reste à organiser.
