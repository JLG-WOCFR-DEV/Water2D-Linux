# M3 — diffusion conservative de l'encre aqueuse 2D

2 octobre 2026. **Contrat avant réalisation et qualification.** Il complète le [contrat matière historique](fluid-material-ink-2026-10-02.md), §7/9/10/11, sans le réécrire. M1 transporte déjà le colorant et M2 le rend dans la coupe produit ; aucun de ces acquis ne constitue une diffusion. Le [plan de réalisation](../reviews/2026-10-02-ink-diffusion/implementation-ready.md) sépare code, preuves logicielles, matériel et application.

## 1. Résultat et périmètre

Livrer D>0 dans les vrais `Sim` CPU et `SimGPU` 2D, aux populations 3 200 et 12 000, avec conservation de Q, échanges réciproques, sous-cycles explicites et refus observables. Le rendu M2 consomme ensuite les concentrations finales ; il ne les lisse ni ne les réinjecte. Une sonde sur graphe figé complète le produit, sans le remplacer.

La phase mécanique reste l'eau actuelle. Aucun shader physique, constante PBF, voisinage physique, timestep, population ou solveur n'est modifié. D n'influence ni pression, ni viscosité, ni densité, ni trajectoires. Pas de 3D, immiscibilité, huile, sang actif, diffusion continue convergée, gain FPS, p95, OOM matériel ou qualification d'autres GPU. Les gates historiques de trajectoires GPU libres et de drainage naturel restent ouverts. R30/R31 et leurs harnais restent isolés et figés.

L'activation est explicite, initialement de développement. **Amendement ciblé de l'immuabilité M1 : seul D devient configurable par une opération M3 explicite et transactionnelle.** Species/reference/sigma restent immuables, y compris à Q=0 et après reset. `configureInkDiffusion(D, budgetContext?, signal?)` publie une nouvelle copie du profil après admission/allocation réussie, sans changer IDs, concentrations, Q ni epoch. Une version de configuration distincte et une révision matière cohérente identifient ce changement ; aucun lecteur ne reçoit un ancien profil avec les nouveaux attributs ou inversement. Refus/abort conserve ancien D, owner et état. Une option de démarrage peut configurer D dès la création. Changer sigma exige toujours une nouvelle instance.

## 2. Unités et opérateur

Longueur u = unité de simulation ; temps = seconde simulée ; D en u²/s. Profil nominal : `S=11 u`, `h=26 u`. Zoom, DPR, résolution du champ et auto-qualité ne changent ni D, ni h, ni S. Un resize physique conserve Q et les c(id), transforme les positions comme aujourd'hui, puis reconstruit le graphe au sous-pas suivant ; il ne recalcule pas une autre calibration de D.

La calibration est un **réseau carré centré** de positions `(mS,nS)`, avec m,n entiers et `0<r<h`. Elle n'utilise ni la somme RHO0 mécanique actuelle, calculée à partir de −26 par incréments de 11, ni le spawn décalé/jitteré. En dimension 2 :

```text
w(r) = (1-r²/h²)³ si r<h ; 0 sinon
M2repos = Σréseau w(r) r² / 4
         = 121(555/676)³ + 242(434/676)³
           + 484(192/676)³ + 1210(71/676)³   [u²]
aij = D w(|xi-xj|) visibleSolide(i,j) / M2repos   [s⁻¹]
rate_i = Σj≠i aij
c_i' = c_i + δt Σj≠i aij(c_j-c_i)
```

La formule rationnelle est l'autorité ; publier aussi sa valeur f64 et les moments tensoriels dans la preuve. `Σw rx²/(2 M2repos)=Σw ry²/(2 M2repos)=1`, terme croisé nul. Cette isotropie au repos n'est pas une propriété universelle d'un nuage déformé.

Tous les porteurs ont la même masse M1. Aucune normalisation indépendante par ligne, clamp correctif, renormalisation de Q, décroissance ou diffusion artistique supplémentaire. Les voisins et solides sont figés pendant tous les sous-cycles d'un sous-pas. Un vide entre deux porteurs distants de moins de h n'est pas une interface matérielle : ce modèle utilise un graphe local de porteurs, pas le seuil liquide B de M2.

D demandé est fini, positif ou nul. La conversion f32 du coefficient utilisé doit être publiée avec le profil effectif ; une valeur positive devenue zéro, non finie ou sous-normale non garantie par WebGPU est refusée `invalid`, jamais ramenée à zéro. La conversion numérique déclarée n'autorise aucune réduction de D pour faire entrer un budget. CPU et GPU utilisent la même calibration et le même coefficient effectif ; les sommes CPU peuvent rester f64. Les valeurs de référence et f32 figurent dans les JSON.

## 3. Amendement explicite de l'admission historique

Le §7 historique demandait le maximum **exact** avant toute mutation mécanique et un refus atomique si le support GPU était invalide. Dans le code actuel, un pas GPU réserve IDs/révisions, consomme le robinet, écrit des paramètres/statistiques et soumet la physique ; la boucle consomme aussi horloge, splash, brassage et piston. Ajouter une passe GPU conditionnelle de diffusion ne rend pas ces effets atomiques. Obtenir le maximum GPU sur l'hôte avant chaque pas imposerait un readback, ou une transaction générale du solveur hors périmètre.

M3 amende cette exigence de façon bornée : **admission conservative hôte avant tout effet attendu**, puis maximum réel GPU sans readback par frame. Comme `0≤w≤1` et au plus CAP−1 autres porteurs existent, une borne indépendante des positions couvre même un amas entièrement dense :

```text
Kcap = max(1, ceil(dt × betaAdmission × (CAP−1) / 0.89))
betaAdmission >= coefficient D/M2repos réellement utilisé
admis si Kcap <= 64 et toutes les admissions ci-dessous réussissent
Kréel = max(1, ceil(dtEffectif × max_i rate_i / 0.9))
δt = dtEffectif/Kréel ; invariant Kréel <= Kcap
```

Ces formules concernent dt>0 et D>0. dt=0 est un no-op, Kcap=Kréel=0, sans commande consommée ni avance ; dt négatif/non fini est refusé avant effet. D=0 conserve le chemin M1 sans diffusion. `betaAdmission` couvre le coefficient f64 CPU et le coefficient f32 GPU, `dt` couvre également leur représentation effective. Le calcul hôte est fini, vérifié avant conversion entière et conservateur aux frontières de ceil. La marge 0,89 est **un coût d'admission déclaré**, pas un changement de l'équation à seuil 0,9. Elle couvre l'arrondi de la somme f32 de 11 999 termes ; sa suffisance et les frontières K=64/65 font partie des preuves. Une implémentation qui découvre un dépassement Kréel>Kcap sur une source valide ne peut pas l'ignorer : c'est un défaut du majorant.

L'admission utilise CAP réelle 12 000, jamais `N` hôte potentiellement périmé, une sélection de rendu ou le degré tronqué. Cette règle peut refuser un nuage clairsemé dont Kréel aurait été admissible ; la raison expose Kcap/D/dt/CAP. Elle garantit l'absence de refus ordinaire tardif pour un amas dense. Le profil D=20 u²/s est prévu pour être utilisable à CAP12k aux sous-pas actuels de 1/60, 1/120 et 1/240 s ; ce n'est ni une valeur commerciale ni un objectif FPS.

Le GPU calcule rates, maximum et Kréel. Encoder **Kcap** dispatches indirects au maximum, chacun non nul seulement si son indice est inférieur à Kréel ; ne pas encoder arbitrairement 64 mises à jour lorsque Kcap est inférieur. CPU calcule son Kréel sur ses propres positions. Pas de readback pour choisir K, pas d'ajustement de dt, pas de réduction de D et pas de changement des dispatches physiques.

### Refus ordinaires avant mutation

Le préflight d'un batch entier précède toute consommation de tick/replay, commande matière en attente, IDs, journal, accumulateur robinet, splash, brassage, piston, temps simulé ou écriture/submit GPU. Il vérifie : profil/dt finis et représentables ; Kcap≤64 pour chaque sous-pas ; capacité/limites/index garantis ; géométrie supportée ; ressources préparées ; budgets communs ; disponibilité de l'owner ; marges des journaux/révisions/IDs M1. Si plusieurs ticks sont demandés, aucun premier tick ne part avant cette admission globale. Une commande de snapshot/flush explicitement indépendante d'un pas peut appliquer une injection en pause, comme M1.

Un accès concurrent réservé retourne le refus temporaire existant et se réessaie sans consommation d'effets. Un refus `invalid`, `unsupported` ou `budget` de diffusion est lisible et durable jusqu'à une reconfiguration explicite de la condition refusée ; une frame suivante ne le masque pas en avançant quand même. L'application ne doit pas brûler l'horloge en boucle ni présenter une simulation progressant avec D ignoré.

### Faute d'invariant ou matérielle après soumission

NaN/Inf GPU dans une source, attribut canonique invalide, liste corrompue, taux invalide, Kréel hors majorant ou erreur WebGPU/device sont des **fautes terminales**, distinctes des refus d'admission habituels. Sur CPU, les validations accessibles précèdent les mutations. Sur GPU, on ne prétend pas connaître ces fautes avant soumission sans lecture : les étapes physiques déjà soumises ne sont pas annulées.

Le diagnostic GPU persistant empêche la publication des concentrations candidates invalides et toute nouvelle diffusion. La faute ne s'efface ni au pas suivant, ni par un poll vert ancien. À sa découverte hôte, arrêter l'avance, refuser les snapshots/captures/API en succès et conserver une cause explicite. Une image ancienne peut rester visible comme état interrompu ; elle ne constitue pas une nouvelle capture valide. Reset/recréation explicite rétablit une nouvelle epoch et invalide toutes les lectures anciennes. Le code ne qualifie jamais cette situation de « refus avant physique » ni de pas conservatif réussi.

## 4. Graphe exhaustif et solides

Index privé indépendant des index/statistiques PBF, construit sur **tous les slots CAP vivants au début du sous-pas**. GPU : PV/alive/matière courants, avant mouvement et avant naissance ; CPU : tous `[0,N)`. Pas de réutilisation des voisins CPU40, d'une limite GPU64 ou d'un `sidx` périmé.

Architecture retenue : hash de cellules de côté h, 32 768 têtes pour CAP12k (`nextPow2(2 CAP)`), un lien par slot. Les coordonnées de cellule finies sont saturées dans une plage entière sûre **avant** conversion i32 et hash ; cette saturation regroupe des candidats, elle ne déplace pas les positions ni ne perd de porteur. La plage et le hash sont communs aux chemins de référence. Interroger les neuf cellules voisines et **dédupliquer leurs identifiants de bucket** : une collision de hash ne doit pas compter un voisin deux fois. Chaque bucket se parcourt jusqu'au sentinel ; CAP limite seulement la détection d'un cycle corrompu. Filtrer ensuite le vrai r<h, exclure soi-même. Tester d'abord les différences absolues contre h évite les carrés débordants de coordonnées finies lointaines. Aucun overflow de cellule ou compteur ne peut devenir une omission silencieuse.

Le jeu solide initial supporte AABB du bac/fond avec son ouverture réelle, disques des rochers et AABB/disques explicites de test, au maximum 32 primitives. Les corps déformables et toute primitive non représentée sont `unsupported` pour D>0. Le compte dépasse 32 : refus avant le batch, jamais troncature.

Intersection analytique segment/AABB ou segment/disque ; tangence et bord opaques, `epsilonWorld=1e-4 u`. Pour chaque paire, ordonner les extrémités selon **particleId stable croissant** avant tout calcul du prédicat : les deux lignes calculent le même segment dans le même sens, y compris près des coins et tangences f32. IDs uniques sont l'invariant M1. Un segment bloqué donne aij=aji=0.

La géométrie est celle de la frontière du sous-pas t_n et reste figée pendant la diffusion. Pour un rocher mobile GPU, lire le buffer GPU courant des obstacles, pas sa dernière copie hôte reçue par polling. La géométrie hôte du bac/piston doit être celle déclarée au sous-pas et validée lors de l'admission du batch. Aucun déplacement du solide pendant les sous-cycles ; le mouvement mécanique suivant reste celui du solveur existant. Cloisons plus minces que S/h et déplacements en pause sont des cas obligatoires.

Une passe préalable peut remplir le buffer solide M3 figé depuis les obstacles GPU et les paramètres du bac. Elle évite de lier à la fois obstacles physiques et solides auxiliaires dans chaque kernel d'échange. Vérifier les limites **effectivement demandées** au device, en particulier les huit buffers storage usuels par stage ; ne pas supposer seize disponibles. Index/rates/réduction/échange/commit ont des layouts distincts si nécessaire. Avec PV, alive, attributs IDs, index, solides figés, c entrée, c sortie et diagnostic, l'échange utilise déjà huit storage : toute ressource supplémentaire exige une réorganisation explicite et son ledger.

## 5. Ordre, stockage et publication

Ordre commun CPU/GPU : admission batch → commandes d'injection acceptées sur les vivants t_n → construction du graphe et diffusion t_n → mécanique/émission/cull/compaction M1 → publication finale → champ M2 final. Une naissance est initialisée selon l'émetteur et ne diffuse qu'au sous-pas suivant. Ce choix réconcilie CPU `emitTap` avant mécanique et GPU naissance lors de la publication sans modifier les shaders physiques. Une particule qui meurt emporte sa concentration **après diffusion**, comptée par M1 avant son écrasement.

Deux buffers scalaires cA/cB reçoivent les sous-cycles ; aucun kernel n'écrit le buffer qu'il lit. Préparer les concentrations candidates, vérifier leurs diagnostics, puis copier seulement la composante c finale dans l'attribut canonique courant. IDs/materialId/reserved et tails gardent leurs invariants. Une barrière entre dispatches rend la décision globale de publication visible ; une faute dans une invocation ne peut pas laisser d'autres invocations publier partiellement le même sous-cycle dans le canonique. Ne pas se servir du buffer matière travail au moment où le gather M1 en a besoin.

La révision finale du sous-pas couvre la diffusion, le déplacement et le transport M1. Le renderer reçoit les concentrations de cette même révision, après compact/publication. Le bilan n'enregistre pas la diffusion comme injection ou retrait ; il mesure son résidu de conservation. Un snapshot possède encore ses données, valide tous les attributs et reporte la révision réellement appliquée. Les tolérances de mesure n'autorisent pas d'élargir silencieusement le domaine canonique M1 [0,1].

Pause : injection/flush et reconstruction M2 autorisés, **aucune diffusion** ni avance du temps. Rendu encre désactivé : la diffusion continue si D>0, aucun champ M2 ne travaille. D=0 initial : aucune allocation, pipeline, passe, index, staging ou diagnostic **de diffusion** ; M1/M2 gardent leurs coûts propres. Lors d'un retour explicite D>0→0, retirer les owners M3 après leurs dernières réservations/soumissions, compter leur mémoire jusqu'à destruction réelle, puis retrouver ce coût nul. Pas de mise à jour du graphe « pour préparer » D>0 sur une instance D=0.

## 6. API, statut et lifecycle

Noms indicatifs, obligations d'intégration impératives :

```ts
type InkDiffusionStatus = {
  requestedD: number; effectiveCoefficient: number;
  state: 'off' | 'ready' | 'submitted' | 'validated' | 'refused' | 'faulted';
  epoch: number; configurationRevision: number;
  submittedRevision: number; validatedRevision: number;
  kCap: number; kActual?: number; maxRate?: number;
  reason?: 'invalid' | 'unsupported' | 'budget' | 'allocation'
    | 'aborted' | 'stale' | 'source-invalid' | 'invariant' | 'device';
  residentBytes: number;
};
type InkDiffusionPreflight =
  | { ok: true; dt: number; kCap: number; configurationRevision: number }
  | { ok: false; reason: 'invalid' | 'unsupported' | 'budget' | 'busy' | 'faulted';
      detail: 'parameter' | 'geometry' | 'cycles' | 'resources' | 'journal' | 'terminal';
      kCap?: number; limit?: 64 };
// preflightMaterialBatch(dt, count, geometry): résultat sans effet.
// configureInkDiffusion(D, budgetContext?, signal?): publication atomique.
// prepare/encode diffusion internes au même owner M1.
// validateMaterialSubmission/read snapshot : diagnostic identifié puis livraison.
```

`submitted` ne signifie pas validé. `validatedRevision` n'avance qu'avec un résultat exact de la bonne epoch/owner ; kActual/maxRate anciens portent leur révision, jamais celle d'une nouvelle frame. Les diagnostics piggybackent les lectures M1/poll déjà admises, flush, snapshot ou capture explicite ; aucun nouveau readback obligatoire par frame. Une capture/lecture attend le diagnostic de sa soumission avant livraison. Une erreur d'une révision antérieure de la même epoch reste terminale ; une lecture d'owner détruit ne publie rien.

Activation/configuration sous scopes validation/OOM/internal ; création de tous les buffers/pipelines/bind groups candidats avant publication. Refus/abort détruit le candidat seul. Le owner M1 sérialise pas, flush, snapshot, configuration, reset, resize et destruction. La publication du profil/version D incrémente la révision matière selon les mêmes frontières soumise/appliquée M1 ; elle n'anticipe aucune commande en attente. Les anciennes opérations portent leur configuration d'origine et ne peuvent la republier. Le préflight est une fonction sans effet ; l'application conserve séparément le diagnostic de refus. L'encodage synchrone conserve la réservation jusqu'au submit, sans attente `onSubmittedWorkDone` à chaque frame ; les readbacks la gardent jusqu'à la fin requise. Reset pendant lecture, abandon, device détruit, bascule mode et fermeture interdisent les publications tardives.

L'UI de développement affiche l'intention D, l'admission/refus, Kcap et le dernier Kréel validé avec son identité. D>0 indisponible ne se traduit jamais par une case « active » et D=0 effectif. La persistance générale/édition libre des autres propriétés n'entre pas dans ce lot ; une scène sans snapshot continue de recharger des paramètres et de l'eau neuve.

## 7. Ledger exact et coordination M2

Architecture GPU retenue, CAP=C, B=`nextPow2(2C)`, G=`ceil(C/64)` :

| Ressource M3 | Octets | CAP12k |
| --- | ---: | ---: |
| Têtes hash + next | 4(B+C) | 179 072 |
| cA + cB + rate | 12C | 144 000 |
| Maximum par groupe | 4G | 752 |
| Dispatches indirects, 64 triplets u32 | 64×12 | 768 |
| Paramètres | 256 | 256 |
| Solides, 32×32 B | 1 024 | 1 024 |
| Diagnostic GPU + staging réservé | 64+64 | 128 |
| **Total supplémentaire M3** | **4B+16C+4G+2 176** | **326 000** |

Tout buffer supplémentaire ou alignement réel doit modifier ce ledger **avant** allocation. Les maxblocks sont entiers représentant les floats positifs pour un maximum sans atomique flottante ; aucun journal de paires O(C²). Les pipelines/objets pilotes sans taille déclarable sont rapportés à part.

M1 à CAP12k reste 620 288 B avec alignement uniforme256 : matière+M3 = **946 288 B** ; avec snapshot maximal M1 416 832 B : **1 363 120 B**, incluant déjà le staging diagnostic M3. Les limites de données 2/4 Mio restent donc vérifiables. Si l'adaptateur demande un alignement différent, recalculer M1, ne pas recopier ces constantes.

Les plafonds **16 Mio résident / 32 Mio pic** s'appliquent désormais à M1+M3+champ/cache M2, pas à M2 seul. Inclure tous les owners retirés encore vivants, candidats, staging/capture et snapshots simultanés. Les plafonds renderer384/768 Mio restent distincts et ne financent pas M3.

La configuration M3 passe par `Renderer.withInkMaterialConfiguration(sim, operation, signal?)`, sous la réservation M2 utilisée par resize/configuration/capture. Son contexte distingue `externalResidentBytes` (champ M2 courant) et `externalTransitionBytes` (courant + **tous** les owners M2 retirés). Main tient aussi sa réservation de frame. `Sim` seul ignore ces ressources ; le contexte est obligatoire lorsqu'elles peuvent exister. Le callback configure M3 sous son owner M1 ; la capture/PNGmap et le resize M2 sont exclus jusqu'à publication/abandon.

Avant première allocation, calculer le résident après publication et le pic réel M1+ancienM3+candidatM3+ownersM3retirés+staging+externalTransitionBytes. `withInkRenderSource().residentBytes` expose ensuite les octets matière/M3 réellement vivants, y compris les retraités non détruits, pour les futurs resize/capture M2. Le renderer rafraîchit son état mémoire après publication sans reconstruire un champ dont positions/c/sigma n'ont pas changé ; D n'est pas utilisé par le shader M2. Sans coordination disponible, la configuration demande M3 avant M2 ou retourne un refus explicite ; aucun dépassement temporaire n'est permis. Refus conserve le profil et l'état précédents.

CPU : déclarer séparément les tableaux hôte privés réellement alloués (index, concentrations, taux, géométrie), leur candidat/ancien et les copies snapshots. Ils ne sont pas des buffers GPU gratuits à inclure fictivement dans `materialResidentBytes`. Le champ M2 CPU reste GPU et conserve son ledger réel. Le coût/index M3 doit être borné par CAP, pas par la taille du viewport ; resize/zoom ne crée pas une grille immense de diffusion.

## 8. Preuves et tolérances figées avant code

Les anciennes assertions et harnais M1/M2/R31 ne sont pas assouplis. Sondes M3 et oracle f64 nouveaux et indépendants ; aucun import du kernel produit dans l'oracle. Sources/hash, device, paramètres effectifs, CAP/vivants, unités, D, M2repos, dt, Kcap/Kréel, géométrie et révisions accompagnent chaque preuve. Root seul lance les jobs Portly, CPU/GPU séquentiels.

| Propriété | Critère |
| --- | --- |
| D=0 | c(id) bit exacte ; zéro allocation/passe/readback de diffusion ; acquis M1 inchangés |
| Bornes | Mesure c dans [−2e−6,1+2e−6], sans clamp ; données canoniques produites restent valides pour M1/M2 |
| Conservation 600 sous-pas | `abs(Qlive−Qbudget) ≤ 1e−5 max(1,Qbudget_abs)`, somme/audit f64, injections/émissions/retraits réels |
| Paire/chaîne analytique | Erreur c absolue ≤2e−6 après un sous-cycle, ≤2e−5 après 600 sous-pas ; oracle Euler, pas solution exponentielle continue |
| CPU/GPU graphe figé | Écart c absolu ≤2e−5 ; ce test ne compare pas des trajectoires physiques GPU libres |
| Variance sur graphe fermé fixe | Hausse par sous-cycle ≤2e−6 max(1,Vinitial), avec `V=Σ(c−moyenne)²` ; diminution non triviale exigée sur un motif non uniforme connecté |
| Calibration tensorielle f64 | Diagonales normalisées à1, terme croisé à0, erreur absolue ≤1e−12 |
| Tache au repos | Incrément du second moment radial attendu4Dt, erreur relative ≤1% sur fenêtre sans influence de frontière ; deux résolutions S/h et S/2,h/2, D et unités constants, chacune avec son moment recalculé |

Paire : a unique, contraste multiplié par `(1−2aδt)` à chaque sous-cycle. Chaîne de trois à espacement15 u, h26 : seuls voisins adjacents ; modes `(1−aδt)` et `(1−3aδt)`. Ces modes peuvent changer de signe tout en conservant bornes et variance décroissante ; aucune monotonie individuelle de c n'est exigée. Graphe dense obligatoire >40 et >64 voisins, puis pleine CAP ; faute rouge « ne garder que40/64 » doit être discriminée par conservation/opérateur, pas par un test textuel.

Le gate4Dt utilise un réseau isotrope suffisamment étendu avec support de la tache distant de plus de h×nombre de sous-cycles de la frontière, ou une référence périodique explicitement indépendante avec moment déroulé approprié ; jamais une boîte finie arbitraire où le moment peut saturer. Ce gate ne qualifie pas le spawn jitteré, la déformation ni une convergence continue. La famille de sonde S11/h26 puis S5,5/h13 réduit aussi le support monde et recalcule M2repos/4 : ce n'est pas une invariance du profil produit h26. La seconde résolution ne change pas la population/résolution du produit pour obtenir des FPS.

Exiger aussi : cloison mince, coin/tangence et disque avec ID/ordre permutés ; zéro échange à travers un solide ; hashcollision dédupliqué et coordonnées finies hors domaine ; source corrompue et faute indirect/Kmajorant rouges ; refus Kcap>64 avant *tous* les effets du batch ; seuil64/65 ; injection+émission+cull avec diffusion ; pause sans diffusion ; resize réel et zoom/DPR ; reset/disable rendu/capture/device/mode ; budgets avec M2 courant+retired+capture et activation candidate refusée.

Sortie produit : CPU/GPU ×3 200/12 000, 600 sous-pas contrôlés avec snapshots périodiques et bilan, puis images M2 natives au repos/brassage/émission. D=0 versus D>0 doit montrer une concentration matériellement étalée à positions comparables ou graphe figé, pas seulement une image floutée. Les limites d'éclairage M2 restent celles de son contrat. Les rouges discriminants sont conservés avec leurs causes ; logiciel, matériel et lecture visuelle gardent trois verdicts distincts.

## 9. Statut documentaire

Contrat préparé par lecture et coordination Astra/Sol/root, sans changement de source, ancien contrat ou oracle, sans runtime ni campagne. L'amendement §3 est une décision explicite d'admission : il conserve la diffusion réelle, Q, D/dt, pleine population et refus ordinaires avant physique, tout en documentant honnêtement les fautes terminales post-soumission. La réalisation et ses preuves restent à obtenir.
