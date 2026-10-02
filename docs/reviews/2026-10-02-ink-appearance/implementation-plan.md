# M2 — plan de réalisation et revue préalable

2 octobre 2026. Référence : [contrat M2](../../contracts/ink-appearance-m2-2026-10-02.md). État initial relu : HEAD annoncé `04782c5`, M1 livré dans son périmètre, renderer 2D encore sans consommation du colorant. Ce document ne rapporte aucun test ni lancement runtime.

## 1. Constats de code qui commandent le plan

- `SimGPU.step` publie M1 après `compactB`. Son `renderPack` consomme une représentation destinée au rendu et l'index mécanique peut précéder la position finale : ces deux entrées sont exclues pour le champ.
- `PassiveInkGpu.current` est privé et le module possède son owner/exclusion. Ajouter un accès interne emprunté sous admission, sans affaiblir les snapshots ni exposer un handle durable à l'UI.
- `main.renderCurrent` rend le CPU via `packInto` et le GPU via les buffers attachés ; l'intégration M2 doit ajouter une source physique complète propre, sans substituer le pack visuel à x/y/c.
- La texture `fieldA` et `surfDepth` sont en espace écran. `surfDepth*c(hit)` ne fournit ni intégrale monde ni invariance zoom/DPR.
- `shadeProgram` compose l'intérieur avant le reflet ciel et le spéculaire : c'est le point d'insertion. L'absorption après ACES ou après `drawBodies` colorerait respectivement en gamma ou par-dessus les opaques.
- Les lampes et la GI suivent d'autres chemins ; les silhouettes des canards/corps déformés ne coïncident pas avec le disque `insideSolid`. Il faut des admissions explicites.
- Le renderer utilise déjà cinq storage buffers dans shade ; les limites réelles doivent rester satisfaites avec le champ et les primitives nouveaux.
- La capture actuelle appelle `renderCurrent` puis lit la texture ; la protection de cette lecture doit être incluse dans le lifecycle M2, pas déduite du seul scheduling d'animation.

## 2. Ordre d'implémentation Sol

### A — producteur, sans modifier la mécanique

Créer `src/inkField2d.ts` (et WGSL séparé si nécessaire) : profil monde, validation, ledger mémoire exact, owner, index privé, gather A/B exhaustif, primitives/visibilité. Choix Sol : listes chaînées atomiques privées par cellule, une tête et un lien par porteur, parcours complet jusqu'au sentinel. Variante count/scan/scatter privée également conforme. Pas de writes dans les compteurs physiques ; le census et les indices visités doivent prouver tous les vivants. Cycle, saturation et porteurs hors domaine deviennent des erreurs explicites.

Ajouter à `Sim` et `SimGPU` une source finale interne de rendu, cohérente avec M1, et une identité physique/géométrique complète. Sur CPU, un staging réutilisable 16×CAP peut alimenter les mêmes kernels GPU. Sur GPU, lire directement pv/alive/current sous admission. Pas de snapshot avec readback par frame.

Fixer les paramètres contractuels dans le profil initial : h=26, Δ=5,5, tranche=22 u, Bsupport=1e-4, Bliquid=0,05. Préserver le monde lors du zoom/DPR. Si des mesures justifient une autre géométrie indépendante de c, la proposition doit être relue et le contrat amendé avant gel des sondes ; ce n'est pas un réglage silencieux de performance.

### B — chemins optiques et décision radiométrique

Construire les fonctions monde qui retournent support, concentration, liquide/air/opaque et état complet/refusé. Trajet source vers le haut jusqu'à la borne monde, toutes les poches, premier opaque ; trajet caméra dans la tranche. Choix arrêté : découpage analytique des changements de visibilité point→coins puis intégrale du rapport affine par intervalle, cache préfixe par colonne pixel au x monde exact et y nodaux, puis segment partiel au fragment. Aucun filtrage entre colonnes. Le cache 16×renderWidth×ny est compté, invalidé par vue/DPR et source ; monde A/B et unités restent indépendants de la vue. Oracles à x non nodal, y partiel, tangences et cloisons sous-maille indispensables. Le double budget 512/1 024 coupes et 1 024/2 048 cellules vérifie les bornes de parcours, pas une convergence de quadrature.

**Point de revue avant gel :** publier une table concrète pour les termes de `shadeProgram`. Le contrat fixe `alpha=g/(1+g)`, `Ld=alpha*Vsource*L0`, `La=L0-Ld` ; L0 intérieur avant reflets/bloom/rayons/foam. Vérifier la réalisation de cette partition artistique et sa visibilité. Les mires de source isolent Ld et La=0. Le produit ne doit pas être présenté comme radiométrie globale corrigée. Réutiliser la branche eau d'origine lorsque les intégrales pertinentes sont nulles afin de garantir l'image exacte.

Créer une variante de pipeline/bind group shade M2 seulement à l'activation. Y brancher le champ intérieur avant reflets externes et ACES. Aucun import du prototype R31 dans le renderer.

### C — vrai runtime et admission

Ajouter une API de développement `enable/disable/getState` avec requested/effective/reason et options monde. `?passiveInk=1` garde son sens M1 données seules ; un opt-in M2 distinct ou une commande explicite active l'apparence après admission. Pas de contrôle utilisateur permanent avant API validée.

Définir un profil qualifié directionnel vertical sans lampes ni GI : azimut 270° modulo 360, élévation 0°, tolérance 1e-4°. `globalDir` pointe vers la source et el=90° pointe vers la caméra, donc ce dernier profil est refusé. L'élévation 0 peut être rendue accessible par la commande explicite de développement ou le minimum du contrôle existant, sans changer sa valeur courante. Les intentions d'éclairage et d'objets de la scène ne sont pas modifiées pour satisfaire le profil. Un refus indique la combinaison manquante et conserve la matière. Couvrir les chemins artistiques utilisés ou les refuser selon la table B. Les premières scènes de recette peuvent n'avoir que rochers et bac, avec limite corps annoncée.

Brancher reconstruction après état final dans les vraies frames CPU et GPU ; injection en pause et géométrie déplacée déclenchent un rendu dirty. Transport continu, émissions et culls sont consommés sans polling hôte autoritaire. Éviter de bloquer le solveur pour chaque champ par un readback de validation.

Sérialiser activation/reconfiguration/disable, capture, snapshot M1, reset, resize et fermeture. Le rendu peut retenir l'image complète précédente pendant un candidat ; il ne compose jamais anciennes concentrations et nouvelles positions. Désactivation libère tous buffers/pipelines propres dès fin des réservations et n'encode plus de passes champ/optique ; M1 continue.

Précision de revue après première campagne : séparer `pending` et `effective`. L'encodage ne prouve pas la validité ; seul le diagnostic de l'identité exacte active l'image. Les refus support/unresolved persistent dans l'owner jusqu'à reconfiguration explicite/nouvel owner. Protéger avant encode le cas cache d'ancienne largeur après resize candidat refusé, en conservant la cause budget/allocation et en rendant l'eau entière. Le shader court-circuite toutes branches M2 dès erreur globale source ; un diagnostic fragment tardif force ensuite une image eau complète avant livraison capture/API. La boucle marque dirty même en pause. Le contrat §6 fixe les transitions, compteurs et réservations ; root intègre ces règles dans `main.ts`/globals et Sol dans renderer/owner/shader. Ajouter des cas discriminants de largeur refusée et de refus optique non effacé par une seconde frame.

### D — vérification logicielle puis campagne GPU

Root conserve un seul flux Portly et vérifie les jobs déjà actifs avant de lancer. Tests ciblés utiles : math A/B et segments, interdiction des liens à travers cloison, budgets avec ancien+candidat+staging, doubles d'abort/reset/capture, admission des lumières/objets, absence de travail M2 désactivé. Pas de doubles présentés comme kernels réellement exécutés.

Après typecheck/lint/tests ciblés, root lance lint/build/suite appropriée sous Portly et obtient le vrai code par `portly wait`. Figement des sources et SHA avant campagne. Les acquis R30/R31/M1 ne sont pas rejoués comme nouveaux lots ; la suite logicielle habituelle ne constitue pas une nouvelle campagne mécanique.

Première campagne GPU : mires snapshot analytiques et snapshots réels, oracles indépendants depuis buffers bruts. Conserver les rouges du contrat puis les verts sur le même fixture, avec source, options, device, dimensions, budgets, seuils, population/census et octets. Lire les buffers linéaires ; la capture 8 bits ne sert pas de tolérance numérique.

Deuxième campagne, après arrêt de la première : application CPU puis GPU, 3 200 puis 12 000 vivants réels. Repos, injection en pause, pas, brassage, robinet clair/coloré, disable/re-enable, zoom/DPR/resize, capture/reset et 2D→3D→2D. Une émission réelle peut être qualifiée sans déclarer drainage naturel acquis ; documenter le mécanisme exact des sorties lorsqu'elles sont exercées.

## 3. Livrables de preuve attendus

- README de statut, notes d'implémentation avec table radiométrique et ledger alloué, sources/hash du gel.
- JSON numériques rouge/vert conservés, protocole et oracle f64 distincts du shader, dimensions/units/revisions et limites.
- JSON application et captures natives au même état ; concentration et T séparées, opaque et deux poches, source et caméra isolées puis composées.
- Revue indépendante après lecture des sources finales, rapports et captures ; aucune conclusion fondée seulement sur le nombre de tests.

## 4. Avis préalable

**Favorable à la réalisation du producteur et du lifecycle selon ce contrat.** Le plan couvre le produit CPU/GPU, tous les vivants et positions finales, un champ monde propre, les solides, l'indépendance zoom/DPR, les réservations et budgets ; il ne se limite pas à une page oracle.

**Réserves concrètes avant gel optique et campagne :** produire et relire la table des contributions et l'implémentation du terme directionnel Ld fixé ; vérifier les changements de visibilité des coins près des solides avec l'oracle indépendant ; prouver la cohérence cache/colonne exacte lors de zoom, DPR et capture. Le shader existant n'est pas une décomposition radiométrique physique ; un facteur colorant global, une extinction nouvelle à c=0 ou un `surfDepth*c(hit)` ne satisferaient pas le contrat. Ces réserves n'empêchent pas le code champ/lifecycle et n'autorisent aucune déclaration M2 livré avant ses preuves.

Cette préparation a écrit uniquement le contrat M2 et le présent plan ; aucune source runtime, instruction M1 historique, serveur, test, campagne GPU ou commit modifié/lancé.
