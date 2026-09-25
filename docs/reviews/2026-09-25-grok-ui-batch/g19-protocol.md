## Protocole 1 — clôture clavier, Bassin 3D puis Eau + objets

Réutiliser telles quelles les preuves 2D déjà acquises (parcours bureau, bibliothèque, aide, zoom réel 200 %, 390×844, 320×568, B25-6 vert). Ne pas les rejouer.

Chrome, relevés du même type que `ui.json` : focus visible, dimensions, dialogues, éléments déjà exposés par l’app. Clavier réel uniquement. Horloge produit inchangée. Aucune injection de DOM ou d’état, aucun message simulé.

Pour **Bassin 3D**, puis le même enchaînement pour **Eau + objets** :

1. **390×844.** Tab, Maj+Tab, Entrée, Échap. Parcours encore ouvert : Ajouter, puis bibliothèque (ranger ou retrouver la scène, fermer, focus rendu au bouton d’origine).
2. **320×568.** Le même parcours. Le panneau défile jusqu’au dernier contrôle, sur le modèle déjà vu (Tab atteint Taille, Dupliquer et Supprimer ; Échap rend le HUD et le focus au bouton Objets).
3. **Zoom Chrome réel 200 %, DPR 2**, comme la preuve bibliothèque 2D. Le même parcours : contenu tenu dans l’écran, défilement, boucle de focus, fermeture. Restaurer ensuite 100 % et le viewport.

Ce protocole vise seulement cette clôture clavier. Il laisse le tactile et un lecteur d’écran réel non qualifiés.

## Protocole 2 — G19-1, succès puis import invalide avant 4000 ms

Une passe réelle. D’abord un succès produit visible (scène ajoutée à la bibliothèque, toast affiché par l’app). Aussitôt, au clavier, lancer l’import invalide par le contrôle réel, avec un fichier invalide déjà en place. Lire `sceneFileStatus`, `actionStatus` et `libraryStatus` pendant que le succès a moins de 4000 ms, puis une seconde fois après l’échéance du minuteur de succès.

Le cas est réussi seulement si l’erreur réelle est affichée avant 4000 ms et si elle est encore là après cette échéance. `ACTION_SUCCESS_MS` reste 4000. Pas d’autre horloge, pas d’écriture des nœuds, pas d’appel externe aux fonctions de statut.

### Ce qui reste impossible

Le sélecteur a déjà pris 27 s et 127 s. Tant que l’import invalide passe par ce sélecteur et que cette latence dépasse 4000 ms, le vrai parcours ne peut pas faire entrer l’erreur dans la fenêtre du succès. Aucun outil ne lève ça sans modifier l’horloge, injecter le DOM ou l’état, ou simuler un message. Les tests unitaires d’`actionStatus` ne clôturent pas G19-1. Le cas reste OPEN.