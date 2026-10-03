# RT3 — revue pré-GPU du harnais figé

3 octobre 2026, Astra. Lecture du contrat, du plan, du harnais navigateur, du lanceur et des seams UI. Aucun runtime exécuté par le reviewer ; aucun fichier produit, test ou harnais modifié.

**Avis favorable au lancement parent des quatre cas GPU RT3.** Aucun bloqueur concret identifié dans les inputs ci-dessous. Cet avis autorise la campagne bornée ; il ne vaut ni résultat matériel ni acceptation UI.

| Input relu et SHA256 vérifié | SHA256 |
| --- | --- |
| `browser-probe.mjs` | `33311cbbf5c4c10e04dc2026ecff2e6cbcb5f5deab4f356041a00ca74a364d4c` |
| `probe.html` | `148126a71d18997cfc72cb885b1c82b2f2cfae1d68c060864ed0ad0c14ee1cd4` |
| `run-gpu-probe.mjs` | `638109b1602f40dd608f3c2f31658229ddcbebecc28141ba7bb0c914b8ed380c` |

Le correctif produit et les tests ont leur [revue source séparée](source-review.md). Le parent a obtenu `tmp_6b6f6639`, code 0 : lint, typecheck, build et 1 198 tests / 155 fichiers. Le [manifeste logiciel](green-software-result.json) déclare exactement 312 fichiers sources/tests identiques avant/après et les quatre commandes réussies. La syntaxe des huit MJS est acquise par le parent sous `tmp_ad81a61c`, code 0. Ces preuves logicielles ne préjugent pas de WebGPU.

## Séquence discriminante

Le lanceur exige quatre couples distincts : populations 600 et 12 000, matière OFF et ON, chacun sur un device frais détruit en fin de cas. CAP réelle reste 12 000. Les trois pas initiaux servent à produire de vraies statistiques anciennes ; le census avant reset est lu et confronté à la population déclarée.

Le vrai reset demande 568 ou 11 968 porteurs. Deux appels à `syncTelemetry` précèdent tout nouveau pas physique. Les lectures privées copient PV, vitesses et alive pleine CAP, stats et colonnes dans un même encoder. Le harnais compare les hashes physiques avant/après les polls, le census binaire exhaustif, N/aliveN, les stats exactes, les diagnostics initiaux, les comptes de sélection et l'absence d'adaptation sans échantillons. Il exige aussi zéro passe compute supplémentaire pendant ces polls.

L'émission utilise ensuite le vrai robinet : accumulateur issu du reset nul, taux 3 840, dt 1/120, un seul pas. Aucune réparation de N/alive, aucun pas compensatoire et aucune écriture physique diagnostique ne sont introduits. OFF exige le delta réel de census 32 ; ON confronte deux vrais snapshots, 32 IDs nouveaux dans le même epoch, anciens c=0, nouveaux c=1 et Q=32. Les deux cas 12 000 déclarent un second reset pour leur course retenue ; ce n'est pas une tentative supplémentaire d'émission.

## Maps, identité et ressources

Le sous-cas OFF12k démarre un vrai poll, attend la résolution native de `mapAsync`, archive sa plage complète puis retient seulement la livraison de la promesse. Le reset change la génération avant libération. Le compteur instrumenté exige zéro nouvel accès produit à `getMappedRange` après cette invalidation ; busy/promise doivent finir, puis une lecture courante réussit.

Le sous-cas ON12k retient de la même façon le vrai staging complet d'un snapshot M4. Le reset normal invalide la lecture avant d'attendre sa lease. L'ancien snapshot doit rejeter avec raison stale/aborted, sans accès tardif à sa plage ; le reset publie ensuite un nouvel epoch et un snapshot courant cohérent. La lecture préalable du harnais servant à archiver la map terminée est explicitement séparée des accès produit contrôlés.

Les copies privées ordinaires vérifient lease, génération et epoch avant l'accès mappé. Le staging pleine CAP mesure 433 088 B ; les nouveaux stages MAP_READ, y compris ceux des snapshots M4, sont suivis et refusés avant création si leur somme simultanée dépasse 1 Mio. Le staging de poll produit préexistant est conservé comme ressource produit, hors ce plafond des nouveaux stages diagnostiques. Les 1 088 B de scratch hôte du correctif sont déclarés séparément.

Le reset est entouré d'un comptage des buffers créés et doit présenter un delta nul. Le cleanup s'exécute même si une assertion ou l'archivage échoue : unmap/destroy des buffers instrumentés, contrôle de leur état réel, réservations nulles, restauration des méthodes puis destruction du device. Cela prépare une preuve de libération bornée ; ce n'est pas une qualification OOM ou une mesure mémoire pilote globale.

## Provenance et erreurs

Avant lancement, le runner recoupe le manifeste logiciel complet avec les 312 fichiers réellement présents, JSON inclus. Il gèle sources, tests, harnais et documents avant/après, archive les inputs exacts, bruts, métadonnées et WGSL observés dans un répertoire de run unique avec créations exclusives. Le rapport précédent est conservé avant remplacement du rapport courant. Les callbacks bornent taille et noms des artefacts ; les erreurs page/GPU rendent le résultat rouge.

La couverture finale exige les quatre couples réussis et les quatre identités de device distinctes, fraîches et détruites. Les sources WGSL sont observées à `createShaderModule` puis archivées ; l'attribution finale devra conserver leurs hashes réellement exécutés. Aucun shader attendu, valeur physique attendue ou réparation de données n'est téléversé par le runner.

## Recette UI séparée

Les fichiers `ui-config.json`, `ui-command.mjs`, `ui-init.mjs` et `ui-record.mjs` ont été lus. L'initialisation des erreurs doit être installée avant navigation. La lecture du census acquiert la vraie gate de l'application, copie alive pleine CAP et revalide génération/lease avant `getMappedRange`. ON acquiert ensuite un vrai snapshot via l'API ; le relevé reste celui d'une session à pause stabilisée, pas un snapshot atomique commun à tous les champs UI.

Le parent doit encore effectuer les interactions réelles au slider eau 50 % et au bouton reset, à partir des références CLI observées, puis `__ink3D.advance(0)`. Le slider déclenche déjà un reset : attendre son règlement avant de fixer le baseline du bouton. Comparer les censi 6 000, les ticks/temps, l'epoch ON et les corps/roches conservés. OFF ne doit pas activer la matière. `privateStageDestroyed:true` du relevé UI décrit le chemin `finally` exécuté ; il ne constitue pas à lui seul une instrumentation indépendante de destruction.

La course snapshot est une exigence du harnais GPU. Une capture PNG sérialisée par la lease peut finir avant la publication du reset ; cet avis n'impose aucun nouveau rejet PNG. Les relevés UI et captures éventuelles restent à produire et à relire après le GPU.

## Gel et portée

Avis et nouveau document **GEL** après rédaction. Parent peut lancer les quatre cas GPU séquentiels sur les inputs annoncés, puis la recette UI séparée si la campagne réussit. Aucun replay M4/M5, qualification de trajectoires générales, G/O, support h28, apparence, autres solveurs/GPU, FPS ou OOM n'est acquis par cet avis.
