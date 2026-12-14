# Neon · solveur APIC, mesures et rejeu

Base `ac9c443a` du 14 décembre 2026. [Ordre des lots](../../ROADMAP.md) · [Guide Opus](guide-opus-v27.md) · [Cadre de travail](agents/CADRE.md). Les chemins courts partent de `src/next/`. Les blocs de code décrivent les ajouts proposés. Les seuils de décision sont des objectifs d'ingénierie à comparer au témoin local. Chaque expérience numérique commence dans le banc.

**Première livraison indépendante** — N1, une mesure de pression dont Opus pourra tracer l'historique en P6. Ensuite isoler N2 sur un autre commit. Ne modifier qu'un mécanisme physique par essai. Noter dans chaque résultat le SHA, l'adaptateur, la scène et sa graine, le pas réel en secondes, les sous-pas effectifs, le nombre de particules, dx et les options du solveur. Toute constante physique nouvelle doit porter les références demandées par le cadre.

## N1 · Mesure de pression au bon instant

**Cas à reproduire.** Dans [runtime.ts](../../src/next/liquid/runtime.ts), `encodeProbe` copie huit texels, puis `readProbe` attend `mapAsync`. Entre les deux, l'utilisateur peut déplacer la sonde ou rembobiner. La comparaison actuelle du tampon protège sa destruction, mais une même allocation peut encore porter une ancienne lecture. `readSurface` possède déjà une garde par `timeEpoch`. Le test peut forcer cette course avec une promesse résolue manuellement.

1. Dans `setPressureProbe`, incrémenter une révision à chaque changement effectif du point ou retrait. Renvoyer depuis `encodeProbe` une copie du point, les poids, le tampon, la révision, `timeEpoch`, `sim.completedTicks` et `sim.quantumSeconds` au moment de la copie. Confirmer l'ordre d'encodage avec le dernier export de pression. Le tick est celui de l'état exporté.
2. À la résolution, rejeter si runtime détruit, tampon remplacé, époque ou révision périmée. Faire cette vérification avant toute mutation du lissage. Toujours libérer le mapping et remettre le bon tampon disponible dans `finally`, même si la lecture est rejetée. Un nouveau propriétaire du même emplacement ne doit jamais recevoir le résultat précédent.
3. Garder la lecture pondérée actuelle des parts liquides et la condition `liquid > 0.5`. Préserver `pressurePa` lissée pour l'étiquette. Ajouter au contrat de `LiquidStatus.probe` dans [api.ts](../../src/next/liquid/api.ts) les champs suivants, en mettant à jour les doublures et tous les producteurs.

```ts
// Champs proposés en plus du point, de inLiquid et des valeurs déjà affichées.
readonly sampleTick: number
readonly sampleSeconds: number   // sampleTick * quantumSeconds
readonly epoch: number
readonly pointRevision: number
readonly rawPa: number | null   // null à sec, zéro reste une pression valide
```

4. Sur retour arrière réussi, effacer l'étiquette obsolète, remettre le lissage à zéro, autoriser une nouvelle lecture dès que le tampon se libère. Garder la limite de lecture murale pour l'interface. L'export de pics de choc doit échantillonner le banc au rythme simulé, car l'interface lit au plus dix fois par seconde réelle. Si la surface utilisée pour calculer la profondeur date d'un autre tick, étiqueter la référence hydrostatique comme indicative. La désactiver dans les cas de gravité variable ou de stratification où la formule actuelle ne représente plus la colonne.
5. Tests ciblés sur départ A → déplacement B → arrivée de A, puis lecture à 120 → rembobinage à 30 → arrivée de 120, retrait en plein mapping, pause et retour en eau. Vérifier la libération du tampon et la prochaine lecture acceptée. À profondeur fixe en eau douce verticale au repos, comparer la médiane des valeurs brutes à ρgh, en consignant dx et l'écart de profondeur. Reprendre le témoin 8,5 cm du [journal O3](journal/O3.md). Livrer à Opus une séquence de trois exemples, immergé, sec et après rembobinage.

## N2 · Corriger le tassement dans la projection de pression

### N2a · Figer le témoin avant d'écrire le shader

Lire la [campagne précédente](journal/lobovsky.md) et le [journal de convergence](journal/convergence-2026-12.md). L'essai historique gagnait environ 20 % par quantum en supprimant une seconde résolution, au prix d'environ 4,5 % de tassement. Les modifications de contact de décembre imposent de refaire le témoin. Le tag `lobovsky-experiments` fournit `addDensityDivergence`. Lire cette fonction avec `git show` et reprendre sa convention de signe sur les sources actuelles. Conserver les conditions de paroi du produit.

Dans [apicCheck.ts](../../src/next/dev/apicCheck.ts), `measurementTier(count)` part de `DEFAULT_TIER`. Changer seulement `counts` fait varier la résolution, tout en conservant plusieurs réglages Standard. Ajouter au banc un sélecteur explicite de profil produit, initialisé depuis les mêmes `TIERS` que le runtime. Préserver par défaut le profil des anciens appels. Exposer le profil et les remplacements dans le JSON. Dans `compaction`, convertir les attentes de 240, 120 et 720 ticks en 2, 1 et 6 secondes avec le quantum effectif. Utiliser le nombre réel de quanta brassés au dénominateur du coût, actuellement 2400. Contrôler que Standard reproduit le résultat antérieur.

### N2b · Variante pression seule

Entrées principales dans [ApicSim3d.ts](../../src/next/liquid/apic/ApicSim3d.ts) avec `encodeBatch`, `encodePcg`, les variantes de pipelines et les groupes. Voir [apic3d.wgsl](../../src/next/liquid/apic/apic3d.wgsl) avec `cells`, `cellDensity`, `densityRhs`, `densityShift`, `applyShift` et [pressureMg.wgsl](../../src/next/liquid/apic/pressureMg.wgsl) avec `rhsOf`. Le solveur utilise les cellules comme unité de longueur. La pression exportée en Pa est une conversion en aval.

1. Définir pour le banc un mode de création `baseline | pressure | residual` et un taux fini en s⁻¹, par défaut `baseline`. Essayer d'abord une seule eau, MGPCG, sans corps, sans calme artificiel. Refuser explicitement les combinaisons non implémentées dans le banc. Garder le chemin produit et les anciens réglages disponibles pour le témoin.
2. Identifier après le **dernier** `cells` du sous-pas la divergence géométrique divisée par `P.sim.x`. Le premier `cells` éventuel sert à la viscosité. Conserver le RHS de pression et le RHS de densité dans leurs buffers distincts. Vérifier les associations de ressources par groupe, car le symbole WGSL `rhs` sert aux deux résolutions. Les types des cellules voisines doivent tous être écrits avant d'évaluer leur densité.
3. Ajouter une passe séparée après classification et avant le premier PCG. Partir de la logique actuelle de `cellDensity` et de la tolérance de `densityRhs`. Pour le premier essai, réutiliser le groupe de densité qui écrit la cible signée, puis lire cette cible dans la passe d'addition. S'assurer que ce groupe est disponible à chaque sous-pas. Inspecter le dernier binding disponible et les limites du périphérique avant d'en créer un. Donner à chaque invocation la propriété d'une cellule.

```text
dt = P.sim.x                              # secondes par sous-pas
e = excès relatif après tolérance et bornage existants
target = -e                               # positif pour combler un vide autorisé
rhsPressure[i] += ratePerSecond * target[i] / dt
```

Le terme ajouté est négatif dans une cellule surcomprimée. `rhsOf` assure déjà le changement de signe du solveur linéaire. Vérifier à la main avec e = 0,10, taux = 3 et dt = 1/240 que la variation de RHS vaut −72 s⁻². Une zone invalide ou non liquide reçoit une correction nulle. Garder le sens unique près de l'air et des parois. Le `gain` lié aux objets dans `densityRhs` est une relaxation du déplacement. Lors de l'extension aux solides, isoler l'excès avant ce gain et valider séparément son traitement.

4. En mode `pressure`, couper ensemble la seconde résolution `.density`, `densityShift` et `applyShift`. Distinguer « produire la cible » et « déplacer les particules » dans la condition `correct`. Ne déplacer aucun corps dans cette nouvelle passe. Conserver l'ordre des contacts, de la projection, des forces sur les corps et de G2P. Vérifier qu'aucun tampon conservé d'un ancien sous-pas ne fournit une correction fantôme.
5. Tracer sur un petit bac la divergence avant et après projection, l'excès par classe de cellule, la pression au repos et l'énergie. Premier essai à 3 s⁻¹, deuxième à 5 s⁻¹, valeurs issues du journal. Un essai avec taux zéro et S4 éteint sert d'ablation. Pour revenir au témoin, remettre `baseline`, qui inclut S4. Pour une configuration identique, la branche témoin doit retrouver l'empreinte initiale sur le même GPU.

### N2c · Variante hybride si la pression seule perd encore de la hauteur

Réserver à la projection le traitement continu et confier à S4 une fraction de l'excès important restant. Sur le dernier sous-pas, utiliser une cible de déplacement qui annule la zone déjà traitée. L'erreur de P2G précède la projection. L'estimation suivante est une hypothèse numérique à confronter à la densité réellement mesurée au P2G suivant.

```text
ePred = e * max(0, 1 - ratePerSecond * dt)
residual = sign(ePred) * max(0, abs(ePred) - residualThreshold)
rhsShift = -gainS4 * residual
```

Essayer des seuils de 0,02 et 0,05 **après** la tolérance déjà déduite dans e. Conserver le bornage et les protections de contact. Mesurer d'abord cette variante avec le second PCG à chaque quantum. Si la physique passe, comparer ensuite une correction résiduelle tous les deux puis quatre quanta sur `completedTicks + indiceDansLeLot`, en vérifiant où `this.ticks` avance. Une branche dépendant des FPS ou d'une lecture CPU du GPU casserait le rejeu. Avec une cadence espacée, tester plusieurs tailles de lots et un retour arrière traversant la frontière de cadence.

| Série | Mesure et décision proposée |
| --- | --- |
| `compaction`, impulsions 0,4 puis 0,9 m/s | Perte absolue de hauteur ≤ 1 % de la profondeur et au plus 0,5 point de plus que le témoin. Vérifier population, densité et absence de valeurs non finies. |
| `decay`, `stirSeed=0…3`, 60 s | Médiane de l'énergie entre 40 et 60 s pour chaque graine. Comparer le pire cas et la médiane des quatre, conserver les quatre courbes. |
| `dam`, `lobovsky`, Plage | Comparer front, arrivée, montée connectée, pic primaire et retour. Garder la fenêtre temporelle et la résolution du capteur. Aucun seuil expérimental ajusté après lecture. |
| Corps et pression | Étendre seulement après les séries simples. Flottaison aux quatre densités de la suite, rocher, Eurêka, feuilles de thé et sonde statique. Contrôler la pression artificielle transmise aux objets et à la sonde. |
| `throughput`, puis atelier | Trois paires témoin/variante alternées, GPU libre, sans profilage. Viser ≥ 10 % de gain médian en ms/seconde simulée, supérieur à la dispersion. Vérifier à nouveau en Standard et Haute produit. |

Un échec de la sonde ou de la flottaison suffit à maintenir la variante au banc. Si l'hybride retrouve les niveaux et perd tout le gain de débit, documenter son seul bénéfice éventuel sur le calme. Tester ensuite l'activation du calme produit, le mode expert, les écoulements permanents et les niveaux de qualité avant toute proposition d'intégration.

## N3 · Savoir si la silhouette vient du solveur

Faire livrer les diagnostics avant chaque modification. Utiliser les événements déjà calculés dans [lobovskyCheck.ts](../../src/next/dev/lobovskyCheck.ts) et [plageMetrics.ts](../../src/next/dev/plageMetrics.ts). Donner à Opus les ticks, la pose, le profil et les coordonnées en mètres. Pour une comparaison à résolution variable, aligner en secondes simulées et indiquer l'écart d'arrondi.

**N3.1 · Parois et sillages.** Sur le canal du barrage puis un unique corps tenu en translation, enregistrer la composante normale et la composante tangentielle de la vitesse relativement au solide, par bandes de distance 0–1, 1–2, 2–4 mailles. Relever les mêmes grandeurs juste après `project`, après `g2p` et après `applyShift` avec des copies de diagnostic aux seuls ticks choisis. Comparer des vitesses de faces interpolées à la position de la particule. Conserver les mêmes particules témoins, repérées par index canonique. Pour un corps en rotation, retrancher aussi la vitesse de rotation au point de contact. Si la perte apparaît au contact particulaire, essayer de limiter l'amortissement tangentiel aux particules qui approchent réellement la paroi. Garder la contrainte normale et les protections contre la traversée. Mesurer pénétrations, angle du sillage, effort sur le corps, flottaison et décroissance du mouvement. Abandonner si les feuilles de thé, le barrage ou le repos régressent.

**N3.2 · Capillarité.** Réutiliser [surfaceTension.ts](../../src/next/liquid/apic/surfaceTension.ts), `surfaceTension.wgsl` et `CapillaryForce.ts`. Sur une sphère immobile sans gravité, comparer la courbure GPU à l'oracle CPU pour plusieurs rapports rayon/dx. Mesurer le courant parasite maximal, le volume, la dérive du centre et l'écart de pression intérieur/extérieur. Ajouter une perturbation ellipsoïdale et suivre les trois axes dans le temps. Si le bruit apparaît à l'étape de courbure, tester un lissage des normales limité aux cellules voisines de l'interface, puis normaliser à nouveau. Garder le pas borné par `capillarySubsteps`. Comparer la goutte, un filet de buse et les rides du bac. Les gouttes plus petites que la maille relèvent du diagnostic de rendu P3.

**N3.3 · Air entraîné.** Première livraison au banc sur une coupe 3D du rouleau. Classer solide, liquide et vide selon les masques de la projection et le signe de phi. Sur CPU pour quelques ticks, propager la composante d'air extérieur depuis le haut libre via six voisins et les faces ouvertes. Dans un bac fermé, prendre comme référence la poche de ciel initiale suivie par recouvrement. Trier les composantes restantes par volume, associer par recouvrement au tick suivant, marquer les divisions et fusions ambiguës. Comparer 65 k et 262 k et rejeter les poches d'une seule cellule comme preuve physique. Pour le rendu, transmettre position, volume estimé et durée. Pour coupler l'air à la pression il faudra un modèle séparé de pression de poche, de conservation à la fusion et d'évent. Laisser cette étape en recherche jusqu'à validation d'un cas de compression et de réouverture sourcé.

**N3.4 · Plusieurs liquides.** Utiliser Tour de densité au repos, Vinaigrette agitée puis au repos, Miel versé. Dans `MaterialSystem.ts` suivre la viscosité et les poids de pression jusqu'à la restauration des poids géométriques après projection. Par matériau, recenser volume injecté, actif, retiré et débordé, puis mesurer l'épaisseur de transition entre 10 et 90 % de fraction sur plusieurs colonnes. Comparer sur les mêmes colonnes le profil particulaire, le champ de matière et le rendu huile. Si seul le rendu diffuse, transmettre la coupe à Opus. Si le transport diffuse, commencer par un essai à vitesse imposée uniforme pour isoler l'advection de l'effet de la pression.

## N4 · Annuler et rétablir un geste, même pendant la pause

**Sémantique proposée pour la première version.** Annuler revient en pause juste avant le dernier geste utilisateur encore restaurable. Rétablir rejoue ce geste et revient à la position temporelle de départ. Le temps simulé intermédiaire fait partie du retour. L'interface affiche la cible. Une édition après annulation ouvre une nouvelle branche. Les ouvertures automatiques de scènes et les changements de caméra sont exclus des gestes annulables.

1. Dans [rewind.ts](../../src/next/liquid/apic/rewind.ts), conserver `sequence` monotone. Définir un curseur `{tick, nextSequence}`. Au tick t, une entrée de séquence s est incluse si s < nextSequence. L'ordre est lexicographique sur le couple. Un point de reprise mémorise déjà ce couple sous `tick, sequence`. Ajouter une recherche du dernier point admissible et une lecture du journal à borne de fin exclusive. Conserver le comportement inclusif actuel de `rewind(seconds)` pour ses appelants.
2. Rattacher à l'action de l'interface le curseur avant la première commande acceptée et celui après la dernière. Un ajout produit un groupe. Une prise, les déplacements puis le lâcher produisent un groupe. Gérer `pointercancel`, perte de capture et destruction de la scène. Ignorer les groupes vides et les refus. Pendant un geste, interdire un second groupe concurrent ou le fusionner explicitement avec le premier. Un clic sur Pause reste une commande de lecture.
3. Factoriser la restauration utilisée par `rewind` et `replayTo`. Dans le cas d'une annulation, conserver une borne de lecture active même si `ticks === head`. Sans cette borne, `encodeQuanta` peut rejouer spontanément ce que l'utilisateur vient d'annuler. À une reprise de lecture volontaire ou à une édition, tronquer strictement à ce curseur, y compris les commandes du même tick et les checkpoints qui les contiennent. Tester la capacité du journal sur le préfixe conservé **avant** de détruire le futur. Si l'opération est refusée, garder le rétablissement possible.
4. Réutiliser le nettoyage de `LiquidRuntime.rewind` pour l'époque, les corps, la prise, la dette, les mesures et `resetTemporal`. Annuler les gestes devenus inaccessibles dès la purge du dernier prédécesseur. Les limites actuelles sont 256 Mio de copies GPU et 4 Mio de journal. Lire la disponibilité effective et le plafond de 10 s du runtime. Aucun snapshot supplémentaire par mouvement de souris.
5. Exposer à Preact via l'API du runtime et son faux moteur les opérations proposées `undoGesture()`, `redoGesture()` avec `Result<void>`, et deux états d'action comprenant le libellé et l'instant de destination ou `null`. Ne transmettre aucune référence GPU à l'interface.

**Contrat proposé à Opus.** Publier les disponibilités dans `LiquidStatus` pour profiter de `subscribe`. Employer une clé de traduction issue du geste utilisateur et non le nom du noyau ou une phrase en dur. Ajouter les méthodes au contrat et au faux runtime dans le même commit.

```ts
type GestureKind = 'add' | 'remove' | 'move' | 'edit' | 'stir' | 'pour'
type GestureTarget = { kind: GestureKind, seconds: number }
interface GestureAvailability {
  undo: GestureTarget | null
  redo: GestureTarget | null
}
interface GestureHistory {
  beginGesture(kind: GestureKind): Result<void>
  endGesture(): Result<void>
  undoGesture(): Result<void>
  redoGesture(): Result<void>
}
```

Le runtime capture le curseur à l'entrée de `beginGesture`. Il vérifie dans `endGesture` si une commande a été acceptée. En l'absence de capacité de retour arrière, laisser l'action ordinaire fonctionner avec les deux cibles à `null`. Pour un groupe qui déborde la fenêtre de stockage, abandonner la cible devenue inaccessible. Sur une annulation suivie d'une seconde annulation, empiler les curseurs de retour et les consommer dans l'ordre inverse. Invalider cette pile lorsque le curseur est déplacé manuellement dans la barre de temps.

**Test discriminant.** Pause à t=42 ticks, ajout A séquence 7, ajout B séquence 8. Annuler B restaure (42,8). Rétablir restaure (42,9). Annuler B puis ajouter C laisse A et C, y compris après un rembobinage suivi d'une reprise. Vérifier aussi un geste sur plusieurs ticks, un checkpoint juste après B, l'historique saturé et le même scénario en Haute. Comparer empreintes physiques et IDs des corps sur le même GPU, puis sélection, jauge et courbe dans l'atelier.

## N5 · Réduire les calculs qui ne changent rien

- **Mesurer avant de compacter.** Relever séparément transferts P2G/G2P, projection, correction S4 et rendu. Utiliser `throughput` pour le verdict de coût. Examiner le prototype [NarrowBand.ts](../../src/next/liquid/apic/NarrowBand.ts) accessible via `?band=1` en développement. Une bande proche de la surface et une liste de cellules occupées répondent à deux questions différentes.
- **Premier essai borné.** Choisir une passe locale coûteuse sans réduction globale. Construire un masque des tuiles occupées et ajouter le halo du stencil réellement lu. Compacter en ordre croissant d'index par sommes préfixes entières, générer les arguments indirects, effacer les sorties des tuiles qui se vident. Comparer à la passe dense sur remplissage, vidange, filet isolé et obstacle mobile. Garder la projection globale tant que sa connectivité et ses réductions ne sont pas démontrées équivalentes. Les niveaux grossiers du multigrille possèdent déjà des optimisations en mémoire de groupe.
- **Pause.** Mesurer les soumissions GPU au repos et en pause séparément. Éviter les images identiques en pause après stabilisation temporelle. Invalider au changement de caméra, redimensionnement, lumière, vue, sélection, export, pas manuel et lecture de sonde. Un état calmé continue à suivre son horloge. Contrôler l'empreinte après la reprise et l'absence de délai au premier geste.

## N6 · Écluse et circuits constructibles

Premier prototype sur deux compartiments reliés par une ouverture fixe. Opus édite un brouillon en mètres. Neon fournit une validation commune à l'éditeur et au chargement.

1. Construire une scène candidate à partir des vases. Utiliser `validateSceneDoc4`, le calcul réel de layout et [fixedObstacles.ts](../../src/next/liquid/apic/fixedObstacles.ts). Première version limitée aux boîtes alignées sur les axes. Recaler les faces sur les plans de grille en tenant compte de `originMetres`. Au plus huit boîtes et épaisseur complète ≥ 2 dx par axe. Recalculer le layout après modification du volume initial disponible. En cas d'oscillation des plans, refuser avec les deux dimensions incompatibles. Revalider à chaque qualité.
2. Calculer le volume initial hors solides avec le code de découpe existant. Vérifier qu'il reste un passage résolu et que les buses et bondes éventuelles restent dégagées. Retourner à P7 les coordonnées réellement retenues, les dimensions en cellules, la liste des refus par pièce et le volume par compartiment. Refaire le contrôle sur import.
3. Pour mesurer le débit de transfert sans injection, compter par index les particules qui changent de côté entre deux états, dans les deux sens. Vérifier que le segment coupe l'ouverture. Garder les segments ambigus dans une catégorie séparée. Débit net en L/s = (nombre aller − nombre retour) × litres par particule / durée. Vérifier par variation du volume du compartiment. Une pompe téléporte des particules, donc isoler les transferts de recirculation. Tester débit nul à niveaux égaux et inversion quand on inverse les niveaux.
4. La vanne mobile constitue une deuxième étape. Il faudra une trajectoire en ticks, le déplacement de paroi dans le flux normal des faces, un contact balayé, une géométrie de rendu au même tick et l'état de vanne dans le journal. Fermer au repos puis en écoulement, rouvrir, rembobiner et vérifier les volumes. Une reconstruction complète de la scène convient à l'édition avant lancement.

## Exécuter les comparaisons

Appliquer le [protocole commun](guide-opus-v27.md#exécution-et-passage-de-relais). Dans un job Portly, utiliser les requêtes suivantes avec `scripts/liquid-spike.mjs` sur le serveur du worktree. Exemple pour le premier brassage, après vérification de l'exécution sans fenêtre et du port.

```bash
portly temp 'node scripts/liquid-spike.mjs --base http://127.0.0.1:4186 "scenario=decay&counts=65536&seconds=60&stirSeed=0" 1200 output/decay-standard-0.json' --path "$PWD" --timeout 30m
portly wait <id-du-job>
```

Reprendre les graines 1, 2, 3 et des fichiers de sortie distincts. Les autres requêtes existantes comprennent `scenario=compaction&counts=65536&kick=0.9`, `scenario=dam&counts=65536`, `scenario=lobovsky&counts=65536`, `scenario=pump&counts=65536` et `scenario=throughput&counts=65536`. Pour le débit ajouter `--gpu-idle output/idle.jsonl`. Le scénario pompe historique vise Fontaine à vasques. Pour Torricelli, distinguer la consigne cumulée et l'eau disponible. Dans `pump.wgsl`, pour chaque plage de rangs, le nombre servi vaut `min(count, max(0, available - first))` en arithmétique signée. Avec des u32, vérifier `available > first` avant la soustraction. La consigne des trois becs peut excéder le retour de la bonde. Vérifier le niveau et la somme des débits par bec sur une fenêtre stabilisée.
