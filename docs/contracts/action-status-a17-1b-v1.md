# A17-1b — cycle de vie des messages opérationnels v1

18 septembre 2026. Contrat UI avant correctif. Ne pas réécrire le backend bibliothèque/capture.

## Surfaces

| ID | Rôle |
| --- | --- |
| `#sceneFileStatus` | Toast visible (copie, import, export, capture) |
| `#actionStatus` | Annonce lecteurs d’écran |
| `#libraryStatus` | État dans le dialogue bibliothèque |
| `#loadStatus` | Chargement / panne GPU — **pas** un toast de succès |

Le DOM est partagé entre modes. Un texte déjà affiché n’est pas, à lui seul, la preuve qu’une promesse obsolète a écrit après R2.

## Politique

| Kind | Comportement |
| --- | --- |
| `success` | Visible jusqu’à remplacement, invalidation, ou expiration documentée (`ACTION_SUCCESS_MS` = 4000) |
| `error` | Reste jusqu’à nouvelle action, acquittement, ou changement de mode |
| `progress` | Reste jusqu’à succès, erreur, ou invalidation. **N’expire pas en succès** |
| `clear` | Vide les surfaces opérationnelles, sans phrase « message effacé » |

Chaque publication incrémente une **révision**. Un minuteur n’efface que si sa révision visible est encore courante. Remplacement visible ou invalidation : annuler le minuteur.

Complément du 19 septembre : une annonce ponctuelle (`announceLiveAction`, par exemple Annuler/Recentrer) ne remplace que la région live. Elle ne change ni la nature du statut visible ni son échéance. À expiration du succès visible, préserver toute annonce live plus récente. Un ancien callback ne peut effacer un nouveau statut visible, même après une annonce live.

Au **changement de mode** (`startMode`, après `bootGen++` et abort du mode sortant, avant le chargement du suivant) : invalider toast, live et `#libraryStatus`. Conserver `bootGen` / `AbortSignal`. Ne pas inventer un second « mode vivant ».

`loadStatus` reste distinct.
