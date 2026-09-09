# Assessment B — détecteur et preuves navigateur

Date : 2026-09-08. Cible : `/Volumes/Dev/Code/Water2D-Linux/index.html`. Menu inspecté : `http://127.0.0.1:5194/`.

Cette évaluation a été réalisée indépendamment d’Assessment A. Aucun résultat A n’a été consulté. Les conclusions B sont retenues jusqu’à confirmation de la fin d’A.

## Détecteur déterministe

Commande : `node /Users/legoussejerome/.agents/skills/impeccable/scripts/detect.mjs --json index.html`.

Sortie conservée : `docs/reviews/2026-09-08-bilan/detector.json`. Code de sortie : 2, donc findings présents. Deux findings, tous deux `warning`, catégorie `slop`; aucune erreur critique dans cette sortie.

**Limite essentielle : scan en mode regex dégradé.** Les modules `htmlparser2`, `css-select`, `css-tree`, `domutils` sont indisponibles dans le runtime du détecteur. Le détecteur annonce explicitement que les custom properties, la correspondance des sélecteurs et le contraste calculé ne sont pas évalués. Ces deux résultats sont donc un sous-ensemble; ils ne prouvent pas l’absence d’autres problèmes. Le premier essai de redirection a échoué car le dossier de rapport n’existait pas encore; après sa création, le détecteur a bien été exécuté et sa sortie est valide.

| Règle | Nom | Localisation retournée | Signal | Interprétation B |
| --- | --- | --- | --- | --- |
| `em-dash-overuse` | Em-dash overuse | `index.html:0` (global, sans ligne précise) | « 10 em-dashes in body text », advisory | Faux positif éditorial. Les tirets servent surtout de séparateurs de libellés et de placeholders, pas de cadence de prose. Exemples : `— aucun objet —` ligne 191, `Qualité — preset` 286, `Lissage champ — passes` 305, `Écume — seuil/intensité` 352–353, `Rendu 3D — hybride…` 362, `Souris — rayon` 457, `— fps` 490. Le titre en ligne 6 en contient aussi un. |
| `dark-glow` | Glowing shadow accents | `index.html:22` | Halo jaune sans décalage sur le bouton ON de la lumière globale | Signal CSS réel, mais fausse alerte comme défaut de design prioritaire : le halo code précisément l’état lumineux actif. L’état a aussi un libellé ON et `aria-pressed`, donc ne dépend pas seulement de cette couleur. À juger avec le rendu global d’A; aucune raison de supprimer ce feedback pour satisfaire le détecteur seul. |

Ignore list : `.impeccable/critique/ignore.md` absent.

## Preuves navigateur, menu et clavier

Onglet in-app neuf créé en arrière-plan, identifiant 1, titre `Water2D — fluide WebGPU`. Il a été fermé explicitement à la fin. Aucune scène n’a été lancée; aucun bouton de lancement activé; les touches 2/3/4, Entrée et Espace n’ont pas été déclenchées afin de ne pas concurrencer le GPU d’A.

L’arbre AX expose un titre de niveau 1 « Water », le texte d’introduction, les trois boutons natifs avec leurs descriptions complètes et l’aide `Raccourcis : 2 · 3 · 4`. Les contrôles de simulation cachés ne sont pas présents dans cet arbre de menu.

Parcours observé :

1. Focus initial : `AXWebArea`, sans mise au point automatique sur un choix.
2. Tab 1 : bouton `boot2d`, nom accessible `2D PBF Macklin 2013. Bac, robinet, GI et caustiques.`.
3. Tab 2 : bouton `boot3d`, nom accessible `3D PBF Position-Based Fluids. Ellipsoïdes SSFR, vol, cutaway.`.
4. Tab 3 : bouton `bootflex`, nom accessible `3D PBF + solides PBF, contacts Coulomb et shape-matching par clusters.`.
5. Tab 4 : plus de focus de contenu annoncé; Tab suivant revient au bouton 2D.
6. Maj+Tab depuis le premier bouton sort également du contenu; le menu ne possède pas de piège de focus.
7. Après retour du focus sur `boot2d`, Échap ne modifie ni le menu ni le focus.

Les trois options sont donc atteignables au clavier dans l’ordre attendu. L’activation et le transfert de focus vers la simulation restent non testés dans B. La source de `src/boot.ts:40–45` supprime le dialogue sans focaliser un élément de l’app; elle ne montre pas de transfert explicite de focus. La source `src/boot.ts:152–170` confirme les raccourcis numériques et le fait qu’ils sont ignorés dans les champs input/select/textarea. Aucun raccourci de fermeture du menu n’y figure.

La déclaration `role="dialog" aria-modal="true"` (`index.html:159`) mérite donc d’être alignée avec le comportement réel : choisir un simple écran d’accueil s’il ne s’agit pas d’un dialogue, ou gérer son focus s’il doit le rester. Priorité mineure ici : le fond est effectivement caché et le choix principal reste atteignable.

## Accessibilité structurelle, preuves de source

Points déjà solides :

- `lang="fr"` et un h1 clair (`index.html:2,162`).
- Boutons d’outils nommés avec `aria-label` et `aria-pressed` (`index.html:247–254`); boutons natifs pour les modes, la caméra et la lecture.
- Régions de statut `role="status" aria-live="polite"` pour le chargement (`index.html:179,275`). Leur annonce dans un lecteur d’écran réel n’a pas été testée.
- Groupes nommés pour solveur/caméra/lecture/outils/profondeur UI; panneau et inspecteur déclarent `aria-controls`/`aria-expanded` (`index.html:231–278,294–296`). `src/panel.ts:76–84,107–121,204–212,258–276` synchronise ces états.
- Les sliders sont généralement englobés dans des labels natifs; accordéons natifs `details/summary`; focus global défini en ligne 12; réduction de mouvement gérée par la media query ligne 155. La visibilité réelle du focus n’est pas validée par capture B.

Lacunes concrètes à intégrer à la synthèse si elles entrent dans les priorités :

1. **[P2] Deux contrôles n’ont pas de nom accessible explicite.** `select#o_qual` en `index.html:308` n’a ni label associé, ni aria-label/labelledby; les textes d’options indiquent leur valeur mais pas un nom de champ robuste. `input#o_tapOn` en ligne 337 est placé après le mot « Robinet » dans un summary, sans label associé ou aria-label. `src/panel.ts` ne répare pas ces noms. Ajouter un label de netteté et un nom « Activer le robinet ». Cette conclusion est structurelle : les contrôles ne sont pas visibles dans le menu inspecté.
2. **[P2] Les boutons de remise à zéro de section sont tous nommés pareil.** `src/panel.ts:301–317` injecte un bouton `aria-label="Réinitialiser cette section"` dans chaque summary. Dans la liste des boutons d’un lecteur d’écran, leur cible est ambiguë. Inclure le nom de section dans le nom accessible. Pas de preuve d’un défaut de clic des summaries; ne pas en déduire une régression d’interaction.
3. **[P2, portée à confirmer en simulation] Le canvas n’a aucune description de repli.** `index.html:182` contient un canvas vide, sans libellé ni contenu textuel. `src/panel.ts:223–231` recrée uniquement un canvas avec son id lors du changement de device. Cela ne fournit pas de représentation accessible de l’état de la scène. Les commandes voisines peuvent permettre certaines opérations; B ne démontre pas qu’elles couvrent toute manipulation spatiale. Prévoir une description de scène et vérifier les alternatives clavier aux manipulations de position/orientation.
4. **[P2, vérification visuelle requise] Densité et cibles petites dans les réglages.** Source : outils 36×36 (`index.html:113,149`), boutons ON/OFF 38×28 puis largeur 32 sur étroit (`20,144`), sliders hauteur 14 (`62,89`), poignée de lampe 22×22 (`98`), nombreuses aides 11 px et opacité 0.65 (`71,92`). Ce sont des dimensions CSS observées, pas une mesure de conformité : espacements, rendu réel et contraste n’ont pas été calculés.

## Limites et nettoyage

- Capture visuelle tentée avec `tab.getScreenshot()` : échec après environ 9 s, `Page.captureScreenshot` a expiré. Aucun PNG B n’a donc été produit. Le reste de l’inspection AX et clavier a fonctionné.
- Aucune injection mutable disponible dans le contrat utilisable : CUA expose les actions UI et un éventuel `evaluate` en lecture seule, pas une API autorisée pour modifier le titre et injecter un script. Préflight mutable et overlay donc non exécutés; aucun overlay utilisateur fiable ne peut être revendiqué.
- Pas de console de détecteur dans la page, puisque le détecteur n’y a pas été injecté.
- Aucun live-server d’overlay démarré. Serveur Portly existant laissé intact.
- Pas de réglage viewport ou de visibilité utilisateur modifié; onglet créé avec `visible:false`, puis fermé.
- Pas de test mobile, zoom 200 %, lecteur d’écran réel, contraste calculé, activation de scène ou clavier de simulation dans B.
- Fallback utilisé : JSON CLI regex + arbre AX + parcours clavier menu + lecture de sources.
- Aucun changement d’implémentation. Seuls `detector.json` et le présent rapport sont écrits. Aucun fichier temporaire à nettoyer.
