# C1 — contrat produit et interface v1

8 septembre 2026. Propriétaire : Codex, modèle recommandé `gpt-6-astra`, effort `high`. Ce contrat prépare G0–G6 ; il ne délègue aucune équation ni modification du solveur. C3 implémente la séparation de qualité avant H1. C6 traitera le format de scène complet.

## Expérience et parcours

Water2D est un atelier aquatique. La scène occupe l'espace central. Trois contextes, sans trois nouveaux moteurs : **Jouer** utilise les commandes communes ; **Composer** ouvre Ajouter et l'inspecteur ; **Laboratoire** expose les paramètres. Les deux choix persistés restent `simple` / `expert` avec les textes « Simple » / « Laboratoire ». Composer est un contexte temporaire de sélection, pas un troisième onglet enregistré.

L'accueil est une page de choix, pas un dialogue superposé à une simulation active. Titre « Jouez avec l'eau ». Texte « Agitez la surface, ajoutez un objet et observez ce qui se passe. » Cartes : « Bassin 3D » / « Un bac à explorer, au-dessus et sous l'eau, avec un canard. » (recommandé, avec aperçu JPEG local), « Eau 2D » / « Une coupe du bac pour jouer avec les courants, de profil. », « Eau + objets » / « L'eau pousse et porte les objets que vous posez. » Les méthodes PBF/SSFR restent dans « Détails techniques ». Les trois expériences guidées sont un niveau secondaire. Bouton de carte : « Ouvrir le bassin », « Ouvrir la 2D », « Ouvrir Eau + objets ». Aucun device ni shader avant le choix explicite. Conserver les routes 2d, 3d/pbf, flex et leurs aliases.

Parcours de première minute : lancer Bassin 3D → glisser dans l'eau avec Agiter → Ajouter → poser un objet → Pause → Recentrer → Reprendre. Au premier niveau : Agiter, Ajouter, Pause, Recentrer (Sélectionner reste avec les outils). Robinet, modes et fichiers sont secondaires ; sous 1100 px / 500 px de haut ils passent par Scène. Le panneau de réglages n'est requis à aucune étape. L'état sélectionné est textuel et visuel, pas communiqué uniquement par couleur.

Après lancement réussi, focus sur le canvas nommé « Bassin aquatique interactif », tabindex 0. Pendant le chargement, conserver le focus dans le contexte de lancement ; si celui-ci disparaît, le transférer au statut. Ne pas voler le focus à chaque frame. Après fermeture d'Ajouter, des réglages ou de l'aide, retour au déclencheur ; Échap ferme la surface locale avant de désélectionner la scène. Le clavier dans un champ reste consacré au champ.

## Propriétaires d'état

| Domaine | Contenu | Persistance et mutations |
| --- | --- | --- |
| `ExperiencePreset` | Mode, population initiale, paramètres physiques, bac, objets, caméra et rendu de départ | Une commande explicite « Charger une expérience » peut réinitialiser la simulation ; ce n'est pas une qualité d'image |
| `SimulationSettings` | Capacité/population cible, sous-pas, gravité, cohésion, vorticité, rigidité, dimensions/niveau du bac, robinet, émission secondaire | Mutations physiques explicites. Le niveau d'eau actuel est une réinitialisation de distribution, pas un réglage décoratif |
| `RenderSettings` | Renderer, optique, absorption, lumière, reconstruction, filtres, visualisation | Modifie l'image ; ne change ni positions/vitesses des particules, ni temps simulé, ni population |
| `QualityIntent` | Qualité visuelle choisie, résolution demandée, limite DPR, CF, blur, auto et cible 30/60 | Préférence utilisateur ; seul un geste utilisateur/reset explicite la modifie |
| `EffectiveQuality` | Résolution et filtres réellement appliqués, limitation adaptateur, raison d'adaptation | Lecture seule, temporaire ; jamais réinjecté dans les contrôles de préférence ni sauvegardé comme préférence |
| `ViewState` | Caméra, niveau UI, panneaux, outil, sélection | Caméra/niveau UI sauvegardables ; outil, sélection, pause et robinet actif restent temporaires |
| `SceneObject` | Corps, rocher, lampe, transform et paramètres propres | Inspecteur. Les IDs stables/quaternions du document complet attendent C6 |
| `RuntimeStatus` | Accueil, chargement, fonctionnement, pause volontaire, erreur, transition renderer | Temporaire. Une erreur ne devient jamais « Reprendre » |

La source physique est le simulateur ; les contrôles sont des adaptateurs de commandes. Ne pas créer une seconde copie autoritaire de particules dans l'UI. La qualité effective provient du renderer. Les champs JSON ci-dessus sont des frontières de responsabilité, pas une exigence de sérialiser immédiatement toute la scène.

## Qualité et compatibilité, à implémenter en C3

Le contrôle existant `o_preset` devient **Qualité visuelle**. Valeurs conservées : `low` = Fluidité, `med` = Équilibré, `high` = Détail, `ultra` = Détail maximal (Laboratoire). Choix rendu seul : résolution, DPR, blur, CF et TAA. La couleur, l'ambiance, les coefficients physiques et le compte ne changent pas. Conserver la capacité actuelle lors du changement de qualité ; ne pas respawn pour simuler une optimisation graphique.

Les anciennes constantes `QUALITY_PRESETS_2D/3D` et le paramètre URL `preset` restent le **contrat d'expérience historique des benchmarks** avec leurs valeurs inchangées. Une URL `preset=low&pcount=4000` applique ce preset historique puis le compte explicite. Ne pas changer silencieusement la référence des rapports antérieurs. Le nouveau paramètre de qualité rendu, s'il est ajouté, porte un nom distinct `visualquality` et n'affecte jamais la physique.

Migration locale sans perte : conserver `water2d.settings`, `water2d.settings3d`, `water2d.settingsFlex`, `water2d.uiDepth`, clés caméra/scène existantes. Restaurer les valeurs explicites des contrôles dans l'ordre actuel ; le preset enregistré est désormais une préférence visuelle, et les anciens `o_pcount`, `o_sub`, `o_vort` enregistrés conservent leur effet physique. Ne pas réécrire une scène ni effacer les clés. Les paramètres URL continuent à prendre priorité sans contaminer les préférences. Le futur document versionné relève de C6/G8.

Affichage demandé : « Équilibré ». Si adaptation : « Équilibré · adapté automatiquement », détail « Résolution 70 % de la demande ; lissage 1/2 ». Les valeurs du slider demeurent demandées ; le résultat temporaire se lit dans un texte séparé. Désactiver Auto restaure la qualité demandée dès que le GPU est disponible. La cible 30/60 est une cible de débit, pas une modification du pas de simulation. Aucun chiffre GPU affiché si les timestamps ne sont pas disponibles.

## Composants remis à Grok

| Surface | Contenu et comportement | Lot |
| --- | --- | --- |
| Barre principale | Modes « 2D », « Bassin 3D », « Eau + objets » ; Agiter ; Ajouter ; Robinet ; Pause/Reprendre ; Recentrer ; Réglages | G1/G2 |
| Ajouter | Bouton aria-expanded ; liste de boutons Canard, Balle, Rocher, Lumière, Verser (3D). Choisir active un outil de placement, fermeture avec retour au canvas. Échap annule le placement | G2 |
| Sélection | Sélectionner accessible près d'Agiter ; le clic sur objet ouvre son inspecteur ; l'outil actif garde son nom visible. Effacer reste une action explicite secondaire | G2 |
| Inspecteur | Liste « Objets de la scène », type/nom puis paramètres pertinents. État vide « Sélectionnez un objet dans le bassin ou dans la liste. » Suppression « Supprimer l'objet ». Pas de paramètres globaux ici | G2/G4 |
| Réglages Simple | Qualité visuelle, Adaptation automatique, Ambiance ; groupe Son (volume, hors image) ; accès « Composer le bassin » pour niveau/bac ; lien Laboratoire. Cible et qualité effective sous Qualité | G2 |
| Laboratoire | Surface ; Couleur et absorption ; Reconstruction et stabilité ; Éclairage ; Physique ; Diagnostics. Unités/valeur numérique, resets par domaine | G3 |
| Aide | « Glissez sur l'eau pour l'agiter. » puis contexte sélection, placement, nage ou pause. Aide clavier ouverte explicitement ; aucune longue liste technique permanente | G2/G5 |
| Feedback | Une zone status, aria-live polite, réservée aux actions/transitions ; aucune annonce de fps chaque demi-seconde. Retour « Eau réinitialisée »/« Objet supprimé » | G6 |
| Erreur | « La simulation s'est arrêtée. » puis message compréhensible, Réessayer, Choisir une autre expérience, Détails techniques copiables. Bouton pause désactivé. Réessayer attend un nouveau device et une image achevée | G6 |

Conserver tous les IDs et `data-tool` existants comme points d'intégration, même lorsqu'un contrôle change de panneau. Un seul contrôle autoritaire pour une valeur ; un raccourci de barre et l'inspecteur du robinet reflètent le même état. Le texte de `renderer3d_summary` va dans un enfant dédié : ne jamais effacer son bouton reset via `summary.textContent`.

## Resets

1. **Réinitialiser l'eau** (`o_resetWater`) remet la distribution/état dynamique de l'eau selon les réglages courants. Ni caméra, ni rendu, ni paramètres d'objet remis à défaut. Conserver l'état pause courant. Si un backend ne sait pas conserver ces invariants, Codex corrige avant délégation.
2. **Réinitialiser les réglages graphiques** (`o_resetAll`, nouveau texte) touche uniquement le rendu et la qualité demandée du mode. Ni bac, ni population, ni sous-pas, ni gravité, ni objets, ni robinet. Le reset global ancien traversant tout `pbody` doit être remplacé par la liste de domaine, pas une sélection DOM aveugle.
3. **Réinitialiser [groupe]** (`.reset-btn`) applique les défauts du domaine et mode actif ; nom accessible unique. Le groupe Rendu 3D exclut toute commande physique. Ne pas prendre les défauts HTML 2D pour les valeurs 3D. Le reset Physique est explicite dans Laboratoire.
4. **Recentrer** remet une caméra connue et sort de Nager, sans simulation supplémentaire ni changement de rendu. Réinitialiser l'eau n'est jamais lié à Espace.
5. **Nouvelle expérience** peut remplacer la scène. La future protection des modifications non enregistrées dépend de C6/G8 ; ne pas afficher une promesse d'undo avant G9.

## Clavier, saisie et bornes

Conserver F = Orbite/Nager, H = Main, Espace maintenu = déplacer la vue, D = canard, B = balle, O = rocher, L = lumière, P = verser (3D), C = effacer les rochers, V = vidange, Suppr = objet sélectionné, Échap = fermer/annuler/désélectionner. En Nager, WASD et flèches appartiennent au mouvement ; D n'ajoute pas de canard. Ces raccourcis ne s'exécutent pas depuis input/select/textarea/contenteditable ; ne pas capturer les combinaisons système. G7 étend l'édition clavier (G agite, flèches déplacent/tournent, T cadre, Z recentre).

Les ranges utiles reçoivent une saisie numérique associée en G3 : même propriété, min/max/pas effectifs du mode. Valider à Entrée/blur ; pendant la saisie, accepter un champ vide temporaire, ne pas appliquer NaN ; entrée invalide = erreur locale « Saisissez une valeur entre … et … » avec aria-invalid, sans mutation. Échap restaure la dernière valeur. Ne pas ajouter des « mètres » ou « litres » : le monde emploie des unités de simulation, pas une échelle SI qualifiée. Les angles sont en degrés, résolution/eau/bac en %, densité relative sans unité ; les autres coefficients sont sans unité ou en unités monde selon le binding. Les bornes 3D écrasent certaines bornes HTML (vorticité/cohésion et population dynamique) ; utiliser les valeurs runtime.

## Direction graphique et responsive

Conserver fond sombre/cyan des commandes, bac transparent et assets. Panneaux opaques `#14242e`, surfaces secondaires `#1c3340`, texte principal `#e8f4f8`, secondaire `#b8cbd3`, accent `#67d7f3`, erreur `#ffb4ab`. Ce sont les points de départ à mesurer en G4 ; pas une affirmation de conformité déjà mesurée. Éviter l'alpha sur les zones de texte pour stabiliser les contrastes ; 4,5:1 pour texte courant, 3:1 pour contours/états utiles. Focus 2 px cyan avec décalage 2 px, visible sur clair et sombre.

Police système existante, 14 px texte/contrôles, 12 px métadonnées, 16 px titres de panneau, interligne 1,4. Espaces 4/8/12/16/24 px, rayon 8 px contrôles / 12 px panneaux. Une seule famille d'icônes Lucide existante. Labels usuels visibles ; pas de capitales espacées sur plusieurs lignes pour les commandes courantes. Animations 120–180 ms opacity/transform ; reduced-motion supprime le mouvement, pas le feedback. Aucun effet décoratif continu ni changement shader pour faire ressortir un panneau.

≥1200 px : barre sur une ligne si possible, inspecteur 240–280 px, réglages 280–320 px, canvas central libre. 720–1199 px : surfaces latérales repliables, jamais superposées entre elles. <720 px ou faible hauteur : barre compacte à labels visibles, Ajouter et réglages dans une seule feuille, fermeture accessible, hauteur max 70dvh, canvas restant manipulable. Une seule feuille ouverte. Vérifier 360×800, 768×1024, 1280×720, 1440×900 et zoom 200 %. Le bouton Recentrer reste atteignable quand le bassin est hors champ. Utiliser les vrais offsets de barre/visualViewport, pas une constante de hauteur.

Les écrans d'accueil/d'erreur sont navigables au clavier sans canvas. L'absence de GPU propose l'autre expérience seulement si ce chemin est réellement supporté ; ne pas promettre une 3D CPU. La 2D corrigée en C0 est qualifiée sur Apple/Metal, pas universellement.

## Inventaire exhaustif

Le tableau compagnon [ui-controls-v1.md](ui-controls-v1.md) associe chaque contrôle HTML actuel, les outils et les resets dynamiques à un domaine, un emplacement et un effet. Les contrôles masqués par mode sont conservés dans leur mode. Pas de suppression d'un réglage utile sous prétexte qu'il ne figure pas dans Simple.

C1 est documentaire : les écrans proposés attendent G0–G6. Les contrats d'état/qualité sont applicables à C3. Les critères C2/C3 et le signal H1 demeurent obligatoires.
