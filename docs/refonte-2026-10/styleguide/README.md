# RF-40 — Composants et squelette

5 octobre 2026. Incrément préparatoire W1, sous les réserves G0 existantes.

État observé au commit RF-40 `664cd17`. Depuis le 6 octobre, l'atelier opt-in
est interactif : voir [RF-41](../workshop/README.md). Les preuves ci-dessous
conservent leur périmètre et leurs références RF-40.

`/?engine=next` ouvre le squelette ; `/#/styleguide` ou
`/?engine=next#/styleguide` ouvre les composants. L'URL sans option conserve
l'accueil historique. Le squelette utilise l'image existante du bassin et
affiche « Prototype d'interface · image fixe » ; aucun `SimBackend` n'est
encore branché. Le moteur factice et les parcours produit relèvent de RF-41.

Le langage visuel suit [DESIGN](../../../DESIGN.md) : système typographique
natif, accent aquatique, surfaces opaques, thèmes clair/sombre et FR/EN.
Le trait sous l'outil actif rend sa sélection visible sans dépendre de la
couleur. Le registre RF-11 fournit bornes, pas, labels et valeurs appliquées.

Boutons et icônes Lucide, curseur avec saisie précise, sélecteur, bascule,
onglets, barre de six outils, popover natif, dialogue, inspecteur, feuille
mobile et toast avec région live sont montrés avec leurs états. Preact et
signals restent les seules nouvelles dépendances runtime autorisées ;
axe-core 4.13.0 est réservé au diagnostic de développement (`?audit=1`).

| Preuve | Résultat observé |
| --- | --- |
| L0 final `tmp_2083fca9`, code0 | Lint, typage, build ; 1309 tests / 168 fichiers ; paramètres exacts ; 1989 liens, zéro nouveau cassé ; 2972 historiques et 23 images inchangés |
| Axe 4.13.0 | 20 variantes : 320/390/768/1280/1920 px × clair/sombre × FR/EN ; zéro violation, zéro incomplet, zéro débordement |
| Interactions réelles | 26 contrôles : saisie décimale/refus/bornage/pas, curseur, bascule, roving focus, onglets, popover, toast, focus modal, feuille et accès direct au contenu |
| Mouvement réduit actif | `prefers-reduced-motion: reduce` vrai ; dialogue : animation `none`, transition `0s` |
| Build | JS bootstrap + imports statiques next : 23355 octets gzip, plafond 60000 ; CSS, HTML historique et images hors de ce budget JS ; axe absent du manifeste de production |
| Routes du build | Shell desktop et feuille à 390×844, focus rendu à l'outil, aucun bouton hors écran ; accueil historique conservé ; zéro erreur console observée |

Un paragraphe du dialogue sombre est « incomplet » pour le contraste axe :
le diagnostic indique un chevauchement avec le contenu derrière le dialogue
natif. Revue visuelle et styles calculés : surface opaque OKLCH(0.29, 0.035,
230), texte OKLCH(0.95, 0.015, 225), opacité 1. Zéro violation sur les
superpositions ; ce contrôle manuel reste explicitement distinct de l'audit
automatique du styleguide. Le mouvement ordinaire n'a pas été observé avec
la préférence de réduction désactivée pendant cette session.

Les jobs natifs se sont bloqués dans `getcwd`, puis dans des accès fichiers
npm/de dépendances, avant les contrôles. Qualification sur une copie physique
locale des 6556 fichiers candidats, identiques par SHA-256, avec dépendances
copiées, `PWD` explicite et cache/configurations npm propres à la tâche.
Le dépôt source et les autres projets sont préservés. Cette solution ne
qualifie ni GPU, ni performance, ni environnement habituel de lancement.

Références retenues : [clair FR bureau](light-fr-1280.jpg),
[sombre EN mobile](dark-en-390.jpg). Les captures sont des références de cet
incrément, sans promotion en goldens ni décision utilisateur implicite.

Bruts locaux : [matrice](../../../output/refonte-w1/rf40/styleguide-matrix.json),
[L0 complet](../../../output/refonte-w1/rf40/checkpoint-L0.log),
[interactions](../../../output/refonte-w1/rf40/ui-result.json),
[build et routes](../../../output/refonte-w1/rf40/production.json),
[budget](../../../output/refonte-w1/rf40/budget.json),
[copie candidate](../../../output/refonte-w1/rf40/snapshot-manifest.json).
Voir aussi le [journal W1](../journal/W1.md).
