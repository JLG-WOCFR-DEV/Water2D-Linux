# M1 — revue d’architecture du plan de réalisation

2 octobre 2026. Revue du [plan Sol](implementation-plan.md), du [contrat matière/encre](../../contracts/fluid-material-ink-2026-10-02.md) et des chemins actuels `Sim`, `SimGPU`, `main.ts` et allocation. **Avis favorable à la réalisation M1 après libération du gel GPU**, avec les décisions ci-dessous à intégrer au code. Aucune matière n’est déclarée livrée. Aucun source ou fichier R31 modifié, aucun test/job exécuté par cette revue.

## Verdict et choix retenu

Le stockage 16 octets par particule, les kernels dédiés et la compaction commune sont adaptés au moteur actuel. La tenue du bilan nécessite des sources et sorties observées : reconstruire Q_live seulement ne suffit pas. Le journal borné proposé est justifié ; un anneau concurrent, plusieurs staging en vol ou une somme compensée systématique seraient prématurés pour M1.

Retenir : **journal GPU linéaire de 1024 entrées, une vidange à la fois, sommes par événement de trois quantités non négatives, ledger hôte f64 et historique récent borné**. L’index d’écriture est réservé côté host avant encodage, aucune allocation atomique concurrente du journal. Le module est activé explicitement ; le défaut reste sans owner/allocation/passe matière supplémentaire.

## 1. Réduction numérique simple et vérifiable

Conserver trois colonnes distinctes `injectedQ`, `emittedQ`, `removedQ`, toutes ≥ 0. Ne pas réduire un bilan signé `source - sortie` : sa cancellation complique inutilement les erreurs. Pour une injection, `newC` est le f32 effectivement écrit, et la contribution GPU est `f32(newC-oldC)` ; la référence lit oldC/newC comme nombres f32 puis effectue la différence en f64. Les deux ne sont pas proclamées exactement identiques, leur différence entre dans le budget d’arrondi. Pour naissance/sortie, la contribution est directement la valeur f32 du porteur.

Réduction recommandée, dès le premier code : arbre explicite WG64 (six additions maximum par contribution), puis arbre WG256 sur les 188 sommes de blocs, complété par des zéros (huit additions maximum). Chaque colonne suit donc au plus 14 additions, pas 188 additions séquentielles dans un thread. Les barrières et écritures intermédiaires doivent matérialiser cet arbre ; aucun append atomique float. Un dernier thread écrit directement le total du nouvel événement dans sa ligne de journal, sans l’ajouter à un total GPU de durée indéfinie.

Sous l’hypothèse usuelle d’arrondi f32 des additions, la borne relative de l’arbre positif est `γ14 = 14u/(1-14u) ≈ 8,35e-7`, avec `u = 2^-24`. En ajoutant l’arrondi d’une différence, on reste autour de `9e-7`, compatible avec le seuil `1e-6 × max(1,Q_budget_abs)` du contrat. C’est un choix numérique motivé à vérifier sur le matériel, pas une qualification automatique de tous les compilateurs/GPU. Il ne faut pas ajouter des réductions linéaires cachées ou arrondir encore une somme du journal en f32 côté hôte.

Tester les contributions hétérogènes (quelques grandes valeurs, nombreuses petites valeurs, voisinage de zéro et de un), pas seulement des concentrations binaires. Si la réduction réelle ne satisfait pas la tolérance, conserver l’échec et adopter une représentation à deux composantes ou compensation **justifiée par ce cas**, sans élargir le seuil. La compensation ne dispense pas d’une référence f64 indépendante.

Les buffers contributions doivent être remis à zéro avant chaque événement. Tous les slots inactifs écrivent zéro ou sont préalablement effacés ; une réduction CAP ne peut pas relire un vieux delta. Une injection est entièrement réduite/journalisée avant que la suivante réutilise le buffer. Le harnais peut copier les contributions brutes vers son staging après l’événement et avant réemploi ; un seul staging impose alors une lecture séquentielle, sans promesse de capturer 32 événements simultanément gratuitement.

**Piège compaction/émission :** un ancien slot mort et un slot de naissance compacté peuvent avoir le même indice. `materialCompactA` enregistre les sorties avant réécriture ; `materialPublish` ne doit pas écraser leur colonne en écrivant la colonne émission. Clear préalable, colonnes séparées et dispatches ordonnés suffisent. Une affectation vec4 entière dans la publication perdrait les sorties si elle n’en préserve pas la composante.

## 2. Journal borné et vidange sans double comptage

Un événement transport écrit au plus une ligne après chaque pas soumis ; un événement injection écrit une ligne propre pour son reçu. Ligne 32 B proposée : quatre u32 (`epoch`, `eventSequence`, `commandRevision` ou zéro, `kind`) et quatre f32 (`injectedQ`, `emittedQ`, `removedQ`, `clippedDoseQ`). Le nombre vivant et les bornes du journal restent dans le bloc census/état ; nul besoin de surcharger la ligne de 32 B. `clippedDoseQ` est un indicateur de dose théorique plafonnée, distinct du bilan des valeurs stockées.

`eventSequence` est monotone dans l’epoch et ne wrappe pas ; refuser le dépassement avant mutation. La somme f64 du host conserve `initialQ`, `injectedQ`, `emittedQ`, `removedQ` ainsi que `lastConsumedSequence`. Le registre détaillé récent est borné à 1024 entrées maximum. Un snapshot précise `historyFromSequence`, `historyToSequence`, le nombre d’événements résumés et les agrégats couvrant toute l’epoch. Il ne prétend pas embarquer tous les événements depuis le lancement lorsqu’ils ont été résumés.

Vidange minimale, sous propriétaire unique :

1. Figer les bornes `[first,last]`, copier le journal et l’état dans un staging privé, puis soumettre ; aucune ligne n’est encore effacée.
2. Attendre/map, copier en mémoire host possédée, unmap ; vérifier signal, epoch, séquences et valeurs finies/non négatives.
3. Ajouter seulement les lignes dont la séquence dépasse `lastConsumedSequence`, puis publier ensemble totaux et watermark host. Cette partie est synchrone, sans `await` entre additions et watermark.
4. Réinitialiser l’index d’écriture GPU/host sous la même réservation, après la copie réussie. Un retry ne réadditionne jamais des lignes déjà intégrées ; une lecture échouée n’efface pas le journal.

Au reset, invalidation de l’epoch puis effacement cohérent de file/journal/ledger. Des agrégats d’une lecture tardive ne doivent pas entrer dans la nouvelle epoch. Le reset explicite peut jeter le bilan de l’ancienne simulation ; cette perte est distincte d’une vidange ratée en simulation active.

Un snapshot qui copie le journal doit passer par ce même chemin de consommation, ou traiter la copie comme strictement observationnelle. Deux consommateurs ajoutant chacun les mêmes lignes au ledger seraient une erreur. Une double vidange concurrente est interdite.

## 3. File de 32 et sémantique des révisions

Séparer l’**admission host** de la commande et sa **réservation GPU** : admission si profil/epoch/paramètres valides et moins de 32 commandes en attente ; attribuer sa révision acceptée. Au moment de préparer le batch, réserver `nombreCommandes + 1` lignes de journal pour commandes et transport. Si l’espace manque, vidanger avant encodage. Une commande déjà admise reste en attente durant la vidange ; elle ne devient pas rétroactivement une commande perdue ou refusée pour manque de journal.

Les 32 commandes sont copiées en une fois dans leur tableau immutable pour cette soumission. Le plan de slots uniform distincts/dynamic offsets est correct, dimensionné avec le vrai `minUniformBufferOffsetAlignment`. Réutiliser ce tableau à la soumission suivante est sûr si ses `queue.writeBuffer` restent ordonnés après la précédente soumission ; le réécrire avant le `submit` de l’encoder qui le référence ne l’est pas.

Trois notions à garder distinctes : `acceptedRevision` côté host ; `submittedRevision` lorsque l’encoder est soumis ; `appliedRevision` lu dans l’état GPU ou confirmé par achèvement de queue. `flushMaterialCommands` ne se résout pas sur un simple `submit`. Les reçus de quantité ne sont disponibles qu’après lecture de leurs lignes. Un compteur host incrémenté avant exécution ne prouve ni l’application ni la quantité injectée.

Un flush en pause applique les commandes, pas le robinet, la physique ni le temps. L’injection ne dépend pas de `this.N` pollé : masque vivant et borne CAP autoritaires. Le profil/émetteur accepté en JS est converti une seule fois en sa représentation GPU f32 ; les reçus utilisent celle qui a effectivement initialisé les naissances.

## 4. Propriétaire, census et snapshots

Le census du masque CAP à l’activation et au snapshot est une solution simple au problème `spawn` sans `stats[0]` publié. Il reste optionnel matière, pas une modification des compteurs physiques au défaut. Il vérifie également le préfixe vivant ; un état sparse inattendu est détecté, pas exporté comme un préfixe compact inventé.

Garder un seul propriétaire matière pour activation, flush/vidange, snapshot, reset et libération. Pendant un snapshot conservateur, le staging privé et le blocage des mutations jusqu’au `finally` sont acceptables pour M1. On pourra raccourcir la réservation après la copie GPU dans un lot ultérieur si nécessaire ; ne pas introduire dès maintenant un pool de copies/reçus. Les anciennes lectures `_stageA` n’accèdent pas au nouveau staging : ne pas refondre tout le backend de capture 2D sans conflit démontré. Coordonner en revanche les vraies mutations des buffers sources et leur destruction.

**Point d’intégration obligatoire dans `main.ts` :** l’admission doit précéder `frameOnce`, donc la consommation de `splashPending`, `stirCommand.consume`, `physicsTickCount++`, `piston.advance`, `tap.acc` et `time += sdt`. Mettre une garde uniquement dans `SimGPU.step` laisserait le host avancer sans la simulation. Pour un batch de plusieurs ticks/substeps, réserver assez de journal/IDs pour tout le batch ou admettre chaque tick avant ses mutations ; aucune panne de place à mi-tick après consommation des commandes.

La simulation ne doit pas « rattraper » une attente de mapping avec un dt plus grand. Réutiliser l’interruption de scheduling déjà prévue. Les méthodes synchrones appelées directement pendant une opération async doivent échouer avant effet avec une raison explicite interne `busy` ; la boucle attend. Ne pas réinterpréter ce cas comme `unsupported` physique. Si `busy` est exposé via `MaterialResult`, documenter cette addition à l’union du contrat, sans nouveau circuit d’approbation utilisateur.

Snapshot : copier ensemble positions/vitesses empaquetées, attributs et état/census/journal de la même révision ; un seul encoder puis copies host possédées. `getPhysicalState` existant n’est ni réutilisé comme oracle matière, ni présenté comme snapshot complet. La demande de reset invalide immédiatement la lecture attendue, même si les écritures du reset attendent la frontière sûre. Un `finally` vérifie son token avant de libérer l’owner ; fermeture terminale/device loss interdit de publier.

## 5. Budgets M1

Les sommes annoncées par le plan sont cohérentes : **624 320 B résidents**, **416 832 B de snapshot**, **192 000 B de lecture brute oracle**, soit **1 233 152 B simultanés** dans ce scénario. Le budget 2 Mio résident / 4 Mio pic dispose d’une marge suffisante pour les petits blocs de contrôle identifiés, sans autoriser des allocations cachées.

La réduction finale WG256 peut lire les 188 blocs existants et réduire en mémoire workgroup ; pas besoin d’un second tableau CAP. Le staging de vidange simple doit être compté même quand aucun snapshot complet n’existe. Si la réservation interdit vidange et snapshot simultanés, le pic est un maximum, pas la somme des deux ; rendre cette exclusion vraie. Les ressources propres aux anciennes sondes et le driver demeurent hors de ces chiffres.

`checkRenderTargetBudget3D` accepte déjà des plafonds explicites : réemploi possible avec `{candidateBytes: 2*MiB, transitionBytes: 4*MiB}` ; conserver un libellé d’erreur matière clair au niveau API. `checkedRenderTargetAllocation3D` peut encapsuler les créations synchrones, mais ne prend pas automatiquement en charge une factory async de pipeline : attendre et gérer les candidats correctement, ne pas publier une Promise comme ressource validée.

Le budget host doit inclure le registre récent borné et les copies possédées ; ne pas conserver tous les snapshots du harnais dans le produit. Aucun allègement automatique de population/IDs/composition pour faire tenir le module. Eau désactivée : aucune allocation matière, même une texture/buffer factice de secours.

## 6. Risques à couvrir par les preuves prévues

- Journal à sa limite, batch de 32 injections, vidange réussie puis retry après map rejeté : pas de perte ni double ajout, pas d’avance partielle du tick.
- Ordre `mort ancien slot / nouveau porteur au même slot`, plusieurs morts CPU successifs, polling GPU retardé et première activation immédiatement après spawn.
- Commandes pendant pause/snapshot/reset, profil immutable et reçu ne proclamant pas « appliqué » au submit ; snapshots possédés non altérés par le pas suivant.
- Réduction hétérogène à CAP 12 000 ; comparaison f64 des contributions brutes et bilan global. Une campagne de 600 pas avec une seule ligne par pas ne remplit pas 1024 entrées : ajouter assez d’injections contrôlées pour forcer au moins une vraie vidange, plus tests de refus sur doubles.
- Comparaison mécanique défaut/c=0 à état et seed égaux. L’émission GPU utilise actuellement `performance.now` dans ses paramètres : le harnais doit contrôler cette source temporelle pour la comparaison, sans remplacer le RNG produit ni attribuer une divergence de seed à la matière.

Ces décisions sont suffisamment bornées pour commencer M1 à la libération du gel. La première revue code devra se concentrer sur le graphe réel compaction/journal et les frontières d’owner de `main.ts`, pas seulement sur les helpers purs. La validation matérielle et le statut de livraison restent à établir après réalisation.
