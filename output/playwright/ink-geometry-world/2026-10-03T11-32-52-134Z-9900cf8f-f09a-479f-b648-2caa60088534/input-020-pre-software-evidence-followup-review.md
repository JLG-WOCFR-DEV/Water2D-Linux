# G1 — renforcement des contrôles avant relance logicielle

3 octobre 2026. Revue Astra en lecture seule des trois deltas par rapport aux inputs `.source` du job `tmp_c207f53c`. Aucun runtime du reviewer. Le premier rapport rouge et les deux avis précédents restent inchangés ; aucune campagne GPU G1 n’a encore été exécutée.

Les renforcements sont conformes au périmètre arrêté :

- `browser-geometry-world.mjs` confronte directement les sorties nominales complètes aux sorties à budgets doublés : même nombre de composantes, intersection des enclosures de chaque entrée/sortie et de la longueur. Les deux sorties restent également vérifiées séparément contre l’oracle indépendant. Cela ne remplace ni une enclosure par son midpoint ni un refus nominal par un succès doublé ; aucune monotonie artificielle de la largeur n’est exigée.
- `browser-geometry-growth.mjs` compare, après la croissance et avant le reset suivant, tous les octets de l’ancien préfixe CAP des buffers PV, présence, matière, positions de rendu, anisotropie et index, ainsi que Q et l’epoch. La vitesse n’est pas archivée et n’est pas qualifiée. L’utilité des requêtes tail est publiée distinctement du succès de transaction/census/index/tail ; elle peut rester fausse sans être annoncée acquise.
- `consolidate.mjs` reconstruit les champs DI depuis les bruts, les confronte au JSON, aux dimensions de l’index et à la révision exécutée. Il rapproche le paquet proxy original de sa copie G complète et vérifie les tokens source présents : CAP, epoch, révision matière, propriétaire, révisions physique/géométrie/producteur, serial et publication/guide du header. Le `sessionGeneration` et la garde `current` demeurent une attribution hôte historique sous lease, explicitement distincte d’une reconstruction GPU. Les artefacts et inputs sont vérifiés par taille et SHA avant la reprise CPU de l’oracle ; aucun GPU n’est relancé par ce consolidateur.

| Fichier corrigé | SHA-256 relu |
|---|---|
| `browser-geometry-world.mjs` | `49951f484746f0216e7e66c0d6a6e4df4763fb77c27f6aa2f474a547fda3e7f2` |
| `browser-geometry-growth.mjs` | `acf0ced3fdcb49a66085848281c437199bc73b445b895d15bf31d16186e3c322` |
| `consolidate.mjs` | `fda594903c913ef0199b8975c1d894649a2aa3c91bba5949c938e97ae2a39405` |

Leurs archives initiales sont respectivement `input-009-browser-geometry-world.mjs.source`, `input-008-browser-geometry-growth.mjs.source` et `input-010-consolidate.mjs.source` dans `output/playwright/ink-geometry-world/software-2026-10-03T10-57-00-965Z/`. Le diff relu ne change aucun noyau, produit, test logiciel, oracle, précision ou minimum nominal utile.

**Avis favorable à la relance logicielle parent 40 mires / 1 228 tests, puis aux scopes matériels seulement après succès et gel commun.** Aucun nouveau résultat n’est acquis par ces contrôles préparés. Les qualifications de liquide global, visibilité, optique, apparence et performance restent fausses.

Document GEL ; les anciens avis et contrats gelés ne sont pas réécrits.
