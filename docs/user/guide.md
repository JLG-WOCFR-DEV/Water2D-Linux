# Jouer avec l’eau — guide T1

Lecture : environ trois minutes. État du 16 octobre 2026. [English](guide.en.md)

## Ouvrir l’application

Ouvrez [l’atelier](http://localhost:4186/?engine=next#/play) dans Chrome, le navigateur du parcours vérifié. Cette adresse fonctionne sur l’ordinateur qui héberge l’application. Gardez l’onglet visible et attendez la fin de la préparation.

Si le navigateur indique que la fonction est indisponible, mettez-le à jour. Après un arrêt de la simulation, choisissez **Réessayer**. **Ancienne version** permet de revenir au bassin précédent. Si l’adresse ne répond pas, le serveur local doit être démarré.

## L’accueil

Choisissez une carte dans **Expériences disponibles**, puis **Jouer**. Commencez par **Le bac au repos**, puis essayez **Lâcher une balle** ou **Bois et pierre**. **Voir l’explication scientifique** ouvre les explications et leurs **Sources**. Les cartes **Bientôt** ne sont pas encore jouables.

## Les outils

Les boutons proposés changent selon l’expérience. Une courte aide accompagne l’outil choisi.

**Agiter** : glissez sur l’eau pour la mettre en mouvement.

**Saisir** : attrapez une balle, déplacez-la et relâchez pour la lancer. Un clic sur la balle ouvre aussi ses détails.

**Vue** : glissez pour tourner autour du bac. À la souris, le bouton droit permet aussi de tourner ; la molette rapproche ou éloigne la vue.

**Balle** : ajoutez une balle en pin. Ses détails s’ouvrent après l’ajout. Le bac accepte huit objets au maximum.

**Vagues** : lancez une vague depuis le bord gauche. Vous pouvez recommencer pour observer leur rencontre.

**Gravité** : choisissez **Terre**, **Lune**, **Apesanteur** ou **Inversée** pour changer la façon dont l’eau et les objets tombent.

## Les objets et l’inspecteur

Dans **Détails de l’objet**, utilisez **Objets dans le bac** pour changer de sélection. Au clavier, `O` ouvre les détails d’une balle ; `[` et `]` passent de l’une à l’autre.

Choisissez une **Matière**, ou saisissez une **Densité** en kg/m³ puis **Appliquer**. La **Masse** et la **Taille** sont affichées. **Flotte**, **Coule** et **Entre deux eaux** sont des prédictions fondées sur la densité, pas une mesure de la position actuelle.

**Remonter à la surface** replace l’objet sélectionné en haut du bac. **Retirer** le supprime ; **Ajouter** crée une autre balle. `Échap` ferme les détails.

## Le temps

La barre de temps affiche le temps simulé. **Pause** immobilise l’expérience ; **Reprendre** la relance. **Un pas** avance d’un petit pas seulement en pause. Sur le bac, `Espace` met en pause ou reprend et `.` avance d’un pas.

Choisissez directement ×1, ×½, ×¼ ou ×⅒ pour ralentir le mouvement. Les flèches gauche/droite changent la vitesse dans le sélecteur ; sur le bac, `-` ralentit et `+` (ou `=`) accélère.

Quand le moteur permet de revenir en arrière, **Un pas en arrière** et une frise apparaissent pour les dix dernières secondes disponibles. Glisser met en pause ; relâcher applique le retour indiqué, puis l’expérience reste en pause. `,` revient d’un pas. Sur le moteur actuel, ces contrôles sont absents. Les raccourcis du temps ne s’appliquent pas dans un champ, un bouton ou une fenêtre de dialogue.

## Raccourcis clavier

Utilisez `Tab` pour atteindre les commandes et `Entrée` pour activer un bouton. Pour Espace, `.` et `W`, atteignez d’abord le bac avec `Tab`. Les raccourcis ci-dessous ne s’appliquent pas pendant une saisie dans un champ.

| Touche | Action |
| --- | --- |
| Espace | Pause ou reprise |
| `.` | Un pas, en pause |
| `W` | Une vague, si l’outil est disponible |
| `B` | Une balle, si l’outil est disponible |
| `[` / `]` | Objet précédent / suivant |
| `O` | Détails de l’objet sélectionné, ou du premier objet |
| Suppr / Retour arrière | Retirer l’objet sélectionné |
| Échap | Fermer les détails |

## Sur téléphone

Touchez un outil puis glissez d’un doigt sur le bac. Les détails d’une balle s’ouvrent en bas de l’écran. Le pincement pour zoomer et la rotation à deux doigts ne sont pas encore disponibles.

## Ce qui n’est pas encore là

La hauteur de flottaison reste approximative et les vagues s’atténuent encore trop vite. Les objets sont des balles sans rotation : le canard aussi. L’eau peut sembler granuleuse. Les ombres, les motifs de lumière au fond, la vue sous l’eau et le retour en arrière manquent encore. **Planète d’eau** utilise l’aperçu précédent. Les essais matériels couvrent seulement un Mac avec puce M4.

## Revenir à l’ancienne version

Choisissez **Ancienne version** depuis l’accueil, ou ouvrez [le bassin précédent](http://localhost:4186/?mode=3d).
