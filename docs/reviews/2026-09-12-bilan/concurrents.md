# Comparaison des expériences de fluide — 12 septembre 2026

Périmètre : références de la même famille d’usage, avec différences de moteur explicites. Sources primaires consultées le 12 septembre. Cette comparaison porte sur les fonctions et les parcours documentés ; elle ne constitue ni un benchmark de vitesse ni un test utilisateur comparatif. Aucun ratio de particules ou de FPS entre des solveurs différents.

| Référence | Pourquoi elle compte | Écart/opportunité pour Water2D |
| --- | --- | --- |
| [Splash — matsuoka-601](https://github.com/matsuoka-601/Splash) | Démonstration 3D WebGPU centrée sur l’eau, interactions et surface lissée. MLS-MPM et rendu écran ; le filtre narrow-range est documenté. | La lisibilité et la continuité de l’eau doivent rester la première impression. Water2D possède déjà ce type de filtrage : ne pas proposer de le « rajouter ». Soigner les angles, les contacts et le premier geste avant d’exposer davantage de curseurs. |
| [Particles4All](https://github.com/matsuoka-601/Particles4All) | Concurrent direct pour eau + corps : contrainte commune aux particules de fluide et de solides, flottabilité, anisotropie et tension de surface. Les commandes documentées séparent taille de scène et résolution de rendu ; souris, pause et masquage UI sont explicites. | Water2D doit rendre perceptible sa richesse d’atelier tout en restant aussi facile à manipuler. Le mode actuel à clusters ne doit pas être présenté comme un solveur unifié équivalent. La continuité de la sélection et une vraie récupération après panne priment sur une course au nombre de particules. |
| [Fluid — Jean Timex](https://github.com/jeantimex/fluid) | Laboratoire WebGPU 2D/3D, SPH et PIC/FLIP, plusieurs rendus, obstacles manipulables et panneau responsive. Le tableau de bord conserve l’état lors des changements de renderer. | Référence pour le Laboratoire et les comparaisons contrôlées. Water2D dispose déjà de plusieurs rendus et de transitions : son avantage à construire est une interface française compréhensible sans vocabulaire de solveur, avec bibliothèque, historique et expériences cohérents. |
| [Fluid Simulation — Pavel Dobryakov](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) | Expérience WebGL de fluide coloré annoncée utilisable sur mobile ; interaction immédiate autour du pointeur. [Présentation de l’expérience](https://experiments.withgoogle.com/fluid-simulation). | Référence pour le plaisir du geste et la faible friction d’entrée, pas pour la fidélité d’un bassin 3D. Ne pas copier son effet néon : conserver le bac, le canard et les matériaux de Water2D, rendre simplement la scène dominante sur téléphone. |
| [Fluid Particles — David Li](https://github.com/dli/fluid/blob/master/index.html) | L’interface distingue composition et simulation. Les instructions changent avec la phase : dessiner/redimensionner les volumes, puis manipuler les particules ; peu de réglages sont visibles à la fois. Un contenu de repli est prévu si WebGL manque. | La différence Jouer/Composer/Laboratoire prévue dans Water2D gagnerait à devenir une vraie hiérarchie de tâches. Aujourd’hui Simple/Expert ne suffit plus à contenir l’empilement des nouvelles barres. Afficher une aide liée à l’action actuelle et un aperçu de la scène en cas d’incompatibilité. |
| [Algodoo](https://www.algodoo.com/what-is-it/) | Référence adjacente de bac à sable physique 2D : dessiner, déplacer, cloner, expérimenter avec les fluides et conserver/partager les scènes via Algobox. | Une scène mémorable se construit, se retrouve et se reprend. Water2D possède désormais sauvegarde, historique, bibliothèque et PNG : priorité à leur fiabilité et leur découverte. Un compte, un réseau social et un catalogue public ne sont pas nécessaires pour résoudre ces problèmes. |

## Direction recommandée

**Un atelier aquatique tangible et calme.** La scène porte l’identité : bac transparent, eau lisible, canard en vinyle, robinet. Les commandes sont sobres et donnent confiance. La comparaison ne justifie ni une landing page SaaS, ni des cartes décoratives supplémentaires, ni du glassmorphism sur le canevas.

1. **Jouer** : eau immédiatement visible ; agiter, ajouter, pause et recentrer à portée. Réglages secondaires regroupés.
2. **Composer** : sélection lisible, déplacement précis, annuler/rétablir, ouvrir/enregistrer au même endroit. Le vocabulaire décrit ce qui sera vraiment conservé.
3. **Laboratoire** : réglages complets, unités et dépendances explicites, recherche pertinente. L’utilisateur doit pouvoir revenir à une vue connue et à des réglages lisibles.

Ces trois contextes concernent l’exposition des commandes ; ils ne nécessitent pas trois nouveaux moteurs. La cible du prochain lot UX serait un parcours de moins de 60 secondes pour ouvrir, agiter, ajouter, annuler, enregistrer et retrouver une scène, à vérifier avec cinq personnes. C’est un critère proposé, pas une mesure actuelle.

## Ce qui reste à comparer expérimentalement

- Sensation du geste avec même souris/trackpad/téléphone, sans confondre les forces et les solveurs.
- Images natives et séquences à angles comparables, incluant contact d’objet, désocclusion et immersion.
- Temps jusqu’au premier geste réussi et capacité à retrouver la scène enregistrée sans aide.
- Accessibilité et qualité mobile sur appareils réels ; une taille de viewport simulée ne qualifie pas Safari/iOS.

Les affirmations de performance publiées par les concurrents restent leurs mesures ; aucune n’est utilisée pour déclarer Water2D plus rapide ou plus lent.
