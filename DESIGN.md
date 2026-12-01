# Water2D — direction de design

Proposition RF-04, 4 octobre 2026. Aucune UI neuve n'est implémentée ici ; G0 doit
valider cette direction et W1 montrera les composants en situation réelle.

## Direction

Un atelier précis et discret autour d'un bac vivant. La matière et les objets
font l'image ; le shell donne le contexte et les prises. Conserver l'accent
aquatique et la typographie système du produit actuel, remplacer l'accumulation
de pilules par six outils identifiables et un inspecteur contextuel.

La surface principale est **Operate** ; le canvas porte l'expérience. Densité
faible en Simple, plus élevée en Lab, sans transformer le jeu en tableau de bord.
Le thème du shell est indépendant de l'ambiance physique midi/nuit.

## Disposition

- Canvas plein écran ; aucun header permanent sur toute la largeur.
- Dock bas : Agiter, Verser, Ajouter, Saisir, Sélectionner, Matière.
- Titre de scène et lecture en haut à gauche ; menu Scène pour les opérations de fichier.
- Inspecteur à droite au bureau, feuille basse sur téléphone ; fermé sans sélection.
- Plateau d'objets à la demande ; palette ⌘K/Ctrl+K immédiate.
- La sélection ouvre ses propriétés utiles, pas les 96 contrôles historiques.
- « Bille » et « champ attractif/répulsif » sont deux objets distincts : la
  sélection expose masse/densité pour la première, portée/force/sens pour le
  second. Le type et la portée restent lisibles sans dépendre de la couleur.
- Le plateau extérieur appartient à la scène ; l'eau qui déborde reste visible
  et saisissable. Encre soluble et huile séparée ont des actions de matière
  distinctes, sans faire passer leur rendu pour une preuve physique.
- Chrome ≤12 % de la hauteur au bureau, ≤20 % en paysage mobile ; mesure en W1.

## Jetons proposés

Trois niveaux : valeurs primitives → rôles sémantiques → composants. Le registre
de paramètres reste distinct des jetons de design. Les valeurs finales seront
vérifiées sur les composants et contrastes calculés en W1.

| Rôle                | Clair                   | Sombre                  |
| ------------------- | ----------------------- | ----------------------- |
| Fond de chrome      | `oklch(0.97 0.007 225)` | `oklch(0.23 0.027 230)` |
| Surface d'outil     | `oklch(1 0 0)`          | `oklch(0.29 0.035 230)` |
| Texte               | `oklch(0.24 0.02 230)`  | `oklch(0.95 0.015 225)` |
| Texte secondaire    | `oklch(0.46 0.025 230)` | `oklch(0.78 0.025 225)` |
| Action/focus        | `oklch(0.46 0.085 225)` | `oklch(0.80 0.11 220)`  |
| Trait de séparation | `oklch(0.81 0.015 230)` | `oklch(0.48 0.035 230)` |
| Erreur              | `oklch(0.46 0.15 25)`   | `oklch(0.80 0.10 25)`   |

L'accent sert aux actions et au focus. Ni dégradés décoratifs, ni halo néon,
ni cartes répétées pour structurer les réglages. Le verre physique est un
matériau du bac ; les panneaux privilégient des fonds opaques lisibles.

- Texte : `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- Mesures : chiffres tabulaires ; monospace seulement pour diagnostics/copier des valeurs.
- Corps 14/20 px, propriétés 13/18, titres 16/22 à 600 ; aucune capitalisation forcée.
- Espacement : 4, 8, 12, 16, 24, 32 px ; espace supérieur au titre plus grand que dessous.
- Rayons : contrôle 6 px, inspecteur 10 px, dialogue 14 px, poignée mobile 999 px.
- Cibles : 44×44 px minimum, même quand le pictogramme mesure 20 px.
- Bureau : inspecteur 288–320 px ; téléphone : largeur utile complète, safe areas respectées.

## Mouvement et manipulation

Le geste de saisie suit le pointeur directement ; aucune interpolation de la
commande physique. Une inertie éventuelle concerne la caméra ou le chrome.
Les changements répétés au clavier sont instantanés. Une feuille déplacée au
doigt conserve sa vitesse au relâchement ; ressort borné, peu ou pas de rebond.
Transitions de chrome 120–200 ms, interrompables ; `transform` et `opacity`.
Focus, erreurs, confirmation d'enregistrement et ouverture de palette n'attendent
jamais une animation. Mouvement réduit : translation et inertie décoratives retirées.

## Contrats de composants

Bouton nommé et états pressed/disabled explicites ; curseur avec saisie exacte
et valeur réellement appliquée ; menus au clavier ; dialogues avec focus contenu
puis restitué au déclencheur ; toast annoncé une fois et lisible sans son.
Pas de raccourci du canvas dans un champ ou une modale. Bibliothèque vide,
stockage refusé, chargement, GPU perdu et capture annulée ont leurs états propres.

| Avant, dans le produit actuel                     | Après, proposé                               | Raison                             |
| ------------------------------------------------- | -------------------------------------------- | ---------------------------------- |
| Deux rangées de groupes de poids similaire        | Six outils + inspecteur contextuel           | Le geste principal reste visible   |
| Plusieurs pilules de messages et statut           | Un état de lecture, un message contextualisé | Éviter le recouvrement du bac      |
| Réglages moteur au premier niveau                 | Simple/Lab dérivés du registre               | Garder la précision sans encombrer |
| Ambiance du bac et shell sombre liés visuellement | Thème du shell distinct de midi/nuit         | Lisibilité stable autour du rendu  |

## Vérification prévue

Styleguide avec tous les états à 320, 390, 768, 1280 et 1920 px ; contraste AA,
clavier, mouvement réduit et FR/EN. Deux passes visuelles bornées lors de la
réalisation. Revue humaine sur l'incrément jouable, sans auto-acceptation visuelle.
Le [protocole utilisateur](docs/refonte-2026-10/user-test-protocol.md) vérifie la
première minute. Aucun score du produit futur n'est annoncé à ce stade.
