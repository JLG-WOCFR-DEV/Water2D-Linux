# G29-1 — Protocole de vérification après AQ25-7d

29 septembre 2026. Ce protocole décrit le parcours réellement lancé quand Portly et un navigateur sont disponibles. Il ne remplace pas les runners existants et n’étend aucun harness produit.

## Runners consultés, non rejoués

- `scripts/navigation-smoke.mjs` : trois URL de scène, picking et santé GPU. Il n’ouvre pas les trois boutons du menu, ne suit pas l’ordre Hybride → SSFR → heightfield → billboards → Hybride, et ne vérifie ni le PNG utilisateur, ni la population, ni le focus qualité.
- `scripts/production-lifecycle-smoke.mjs` : `--case=modes-and-renderers` met en pause puis passe par heightfield, hybride et SSFR, avec une vue diagnostic et des bascules de mode. L’ordre et les preuves demandés diffèrent. Le script complet détruit le device. Il n’est pas lancé.

Le parcours ci-dessous utilise les commandes visibles et les diagnostics déjà publiés (`__gpuHealth`, `__simRef`, `__lastPngCapture`, `__gpuAdapter`). Aucun hook produit n’est ajouté.

## Origine

Preview de production reconstruit, `http://127.0.0.1:4319`, contexte Playwright neuf (stockage vide) par scénario, une seule page GPU à la fois. Viewport de départ 1280×720, DPR 1, sauf le scénario 5.

## Scénarios

1. Menu produit. Ouvrir Bassin 3D, puis Accueil, Eau 2D, puis Accueil, Eau + objets. Pour chacun : rendu visible, pause utilisable, erreurs page/console.
2. `/?mode=3d&preset=low`. Pause d’une scène stable. En Laboratoire, porter le lissage d’épaisseur de 1 à 2. Enchaîner SSFR, heightfield, billboards, puis Hybride. Comparer caméra, objets, compte de particules, temps en pause et les trois réglages de reconstruction affichés. Reprendre et constater l’avance du temps.
3. Remettre en pause, capturer le PNG utilisateur, changer le viewport à 980×660, reprendre, puis 3D → 2D → 3D. Le fichier PNG est décodé ; le toast seul ne suffit pas.
4. Nouveau contexte `/?mode=3d&preset=low`. Lire la capacité exposée. Si le curseur Particules peut la dépasser, demander la plus petite valeur UI au-dessus (capacité + 100). Comparer demandé, effectif et libellé. Reprendre, puis Réinit. graphique. La copie interne des buffers n’est pas mesurée.
5. Nouveau contexte, 320×568 puis 1280×720. Ouvrir Réglages. Lire le statut qualité. Focus sur le sélecteur, puis Tab. Aucune saturation GPU pour provoquer un refus.

`setHeadless` reste hors de ce parcours : la capture utilisateur passe par `o_capturePng`, pas par ce chemin. Les pages diagnostics qui l’appellent ne sont pas lancées.

## Fin de chaque scénario

PASS, FAIL, BLOCKED ou NOT RUN, avec étapes, attendu, observé, empreintes du bundle, navigateur, adaptateur, captures et erreurs. Aucun correctif moteur ou UI dans cette mission.
