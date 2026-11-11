# Interface : débordements, messages, onglets Libre / Défi (11 novembre 2026)

Demande de l'utilisateur, capture à l'appui : « l'interface est buggée (ça déborde de l'interface) et agressive parfois »,
puis « sépare bien le mode libre des challenge par un onglet ». Branche `claude/ui-debordements`.

## Ce qui débordait, et pourquoi

Audit automatique (script de session, Playwright) : 14 états de l'atelier et des expériences à 6 puis 8 largeurs, de
360 à 1280 px. Il relève un panneau hors de l'écran, un contenu plus large que son panneau, deux panneaux qui se
recouvrent. Avant : **49 états en défaut sur 78**.

| Défaut | Cause | Correction |
| --- | --- | --- |
| Réglages de l'objet plus larges que leur bulle | la grille `.body-inspector` n'avait pas de colonne déclarée : la ligne des densités, insécable, fixait sa largeur | colonne `minmax(0, 1fr)` ; verdict et densités sur deux lignes |
| Barre d'outils coupée à gauche (capture de l'utilisateur) | `overflow: hidden` laisse défiler par programme : le focus sur un réglage qui dépassait décalait tout l'atelier | plus rien ne dépasse, et `overflow: clip` sur l'atelier |
| Message posé sur la barre, jusqu'à ce qu'on le ferme | toast fixe à 24 px du bas, sans durée | au-dessus de la barre et de la bulle ; il part seul (4 à 9 s selon la longueur, en attente sous le pointeur ou le focus) |
| Panneau des forces sur le bandeau et sur la carte de défi | hauteur maximale indépendante de la barre ; rien ne gérait la rencontre | hauteur sous le bandeau ; la carte s'efface tant qu'un panneau la couvrirait ; un panneau près d'un bord est recalé dans l'écran |
| Bulle d'objet sur la barre, la carte, la bulle du premier lancement | bande réservée fixe (88 px) alors que la barre fait deux ou trois rangs | bande mesurée (barre, bulle, ligne des messages) ; la carte est contournée ; sans place au-dessus ni au-dessous, la bulle va à côté de l'objet, jamais dessus ; dépliée sur un écran court, elle défile |
| Carte de défi pliée sous le bandeau (téléphone, 6 px) | `top: 64px` | `top: 76px` |

## Ce qui était agressif

- **Porter un objet ouvrait ses réglages**, à chaque fois, sur le bac ; sur téléphone, c'était une feuille modale sur la
  moitié basse de l'écran. Maintenant un clic ou un toucher sans glisser les ouvre ; porter ne les ouvre pas, et les
  cache le temps du déplacement s'ils étaient ouverts. Sur téléphone, poser un objet n'ouvre plus la feuille (sur grand
  écran, la bulle s'ouvre toujours à côté de l'objet qu'on vient de poser : c'est là qu'on choisit la matière).
- **Les messages restaient** sur les outils. Voir plus haut.
- **Un refus des forces affichait l'aide du menu** (« Faites bouger l'eau : gravité, vagues, jet. ») : c'est maintenant
  « Réglage refusé : rien n'a changé. »
- **L'offre de qualité légère** revenait à chaque expérience après un « Non merci » ; la note « Qualité normale gardée »
  aussi. Une fois par visite.
- **« Bravo ! » en jeu libre** : la carte de défi mesurait et félicitait dès l'ouverture de l'atelier. Voir les onglets.

## Onglets « Libre | Défi »

Dans le bandeau, après le titre, quand l'expérience a un défi (les autres n'ont pas d'onglets). « Libre » : aucune
carte, aucune mesure (la carte n'est pas montée, donc pas d'abonnement à l'objectif), aucune félicitation. « Défi » : la
carte, sa jauge, ses étoiles, la zone marquée. Ils remplacent le bouton ✕ de la carte et le bouton « Défi » de la barre.

- Mode par défaut : **Libre**. Le choix est gardé (`localStorage`, clé `water2d.mode`) ; `?mode=defi` ou `?mode=libre`
  l'emporte pour une visite (les scripts de contrôle des défis ouvrent avec `?mode=defi`).
- Sur téléphone, le mot « Expériences » du bouton laisse sa place aux onglets ; le symbole et le nom accessible restent.
- Clavier : `role="tablist"`, flèches gauche et droite, Début, Fin.

Décision prise sans l'utilisateur, à confirmer : le défaut « Libre » partout, y compris sur une expérience ouverte
depuis le catalogue. L'inverse (Défi par défaut hors de l'atelier) tient en une ligne dans `state.ts`.

## Preuves

- **Mesuré dans le navigateur** (Chromium, M4) : audit final, 17 états (les 14, plus Libre et Défi) à 8 largeurs,
  **136 états, 0 en défaut** (49 sur 78 avant) ; essai des gestes (porter, toucher, message qui part, pas de
  défilement) réussi sur ordinateur et téléphone émulé ; `a11y-check` : 11 écrans, dont Calme en Libre et en Défi,
  aucune violation ; `challenge-ui-check` : mesure, trois étoiles, retour arrière, passage Libre puis Défi (carte
  absente, puis revenue), sans erreur.
- **Tests verts** : `npm run verify` (102 fichiers, 799 tests, build) ; `tests/nextObjectCallout.test.ts` couvre le
  placement à côté, le contournement d'un panneau, le recalage d'un panneau et la durée d'un message.
- **Non fait** : Safari, Firefox, téléphone réel (l'essai « téléphone » est une émulation Chromium à la souris).
- **Reste connu** : aucun des 23 défis n'a été rejoué à la main avec les onglets ; `challenge-ui-check` couvre
  l'ouverture, la mesure, le retour arrière et le passage Libre / Défi sur Calme et Vagues.
- **Acceptation visuelle** : à l'utilisateur.
