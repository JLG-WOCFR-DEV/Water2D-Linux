# Suite surface/contact — contrat borné R30-1/R30-3

Lecture statique du 30 septembre après les corrections de `fix-3d.md`.
Aucun test, build, serveur ou job GPU exécuté par cet agent. Les défauts
de code et le contre-exemple analytique ci-dessous ne sont pas une
qualification matérielle, ni une attribution exhaustive des captures.
Les changements applicatifs antérieurs sont préservés.

## Constats déterminants

1. `ssfrPass.ts`, `clipTank` et fragment ellipsoïde : si le premier hit
   du noyau est hors du bac, le code le remplace par le hit de la boîte
   du bac, à condition que cette position appartienne encore au noyau.
   Ce point est la frontière imposée par le solide, pas une preuve de
   surface eau-air. Le depth pass écrit pourtant dans les deux cas
   `(tHit, isolation, 0, 1)`. La propriété géométrique est donc perdue.
2. `shade.ts`, `boundaryUse` : revenir vers `depthRaw` ne rétablit pas
   cette propriété. Ce `depthRaw` est lui-même le résultat d'un
   rééchantillonnage bilatéral 2×2, donc pas nécessairement la profondeur
   d'un seul rayon. Mélanger des distances de parois différentes au coin
   peut produire un point qui n'appartient à aucune des deux parois.
3. La position choisie et la normale ne suivent pas le même champ :
   `surfaceDepth` mélange filtré/brut ; `nWater` dérive `depthSm` ; même
   `depthNormal(uv, depthRaw, rd)` utilise toujours les voisins de
   `texSm`. Ce dernier appel n'est donc pas une normale brute : seul son
   point central est brut. Un rattrapage de position ne suffit pas.
4. `punchWall` dépend du ménisque et de la normale écran. Ce n'est pas
   un classement géométrique de frontière. De plus, les vues isolées
   retournent avant le rejet `punchWall`, et ignorent l'occlusion quand
   `S.view != 0`. Le fallback HF existe uniquement pour `S.view == 0`.
   Le masque/normales et la vue finale peuvent ainsi montrer des surfaces
   différentes même dans une scène figée.
5. En mode SSFR pur, le guide HF est disponible mais ne remplace pas la
   géométrie ; il modifie la normale selon un poids dépendant de l'écume
   et de `wallSheet`. Une extinction d'écume peut donc changer l'optique
   malgré une géométrie identique. Ce couplage doit être distingué de la
   suppression de faux contacts solides.

## Contrat de surface proposé

Trois résultats indépendants : candidat reconstruit, interface visible,
segment volumique. Le propriétaire d'une interface ne se déduit ni de sa
couleur, ni de la mousse, ni de sa normale orientée face à la caméra.

Le candidat porte au minimum sa profondeur, sa validité, son isolation
et sa provenance `free` / `solid-contact`. Si plusieurs faces de la boîte
peuvent se rencontrer, conserver aussi l'identité de face ou son masque.
Cette provenance vient du clip exact du depth pass. Les champs actuels
sont `rgba16float` (`render3d.ts`, `FIELD_FORMAT`) : B est actuellement
inutilisé, donc un tag peut être ajouté sans texture ni octet supplémentaire.
Un code discret reste discret ; ne pas l'interpoler avec un sampler linéaire.

Les filtres ne mélangent pas des propriétaires incompatibles. Un contact
solide conserve la profondeur exacte de sa frontière ; une normale libre
ne peut pas être dérivée de voisins appartenant au solide. Au coin, le hit
sur le rayon destination est calculé sur la boîte, plutôt que moyenner les
distances des rayons voisins. La provenance doit être propagée par les
passes de profondeur et reconnue lors de la remontée en résolution.

Un contact solide **mouillé et sous la surface locale** ne déclenche pas
le matériau eau-air. Il laisse le volume contribuer et le verre/solide
suivre leur chemin existant. Un candidat supprimé ne supprime donc jamais
l'absorption œil→opaque, et n'empêche pas de sélectionner une vraie surface
libre plus loin sur ce même rayon. La coupe de visualisation n'est pas
une nouvelle surface physique eau-air.

Un vrai hit de noyau non clippé conserve sa géométrie : aucune suppression
globale de toutes les particules proches d'une paroi ou au-dessus du guide.
Les jets et gouttes aériens restent des interfaces libres, y compris quand
leur projection touche le coin du bac. Le guide HF n'est pas une preuve
de connectivité d'une goutte : si celle-ci devient ambiguë, conserver la
provenance du noyau plutôt qu'inventer une suppression par hauteur.

La sélection rend un unique résultat `valid / depth / point / geometricNormal /
shadingNormal / source / owner`. `geometricNormal` garde le sens vers l'air ;
`shadingNormal` peut ensuite faire face au rayon. Une normale modifiée ne
reclasse pas le propriétaire ni le milieu. Final, masque et normales
consomment la même interface visible après occlusion. Les vues de profondeur
brute/filtrée peuvent rester des diagnostics de candidat, à condition de
ne pas être présentées comme masque de couverture final.

Ne pas remplacer tout SSFR par HF dans cette correction : cela changerait
le contrat du renderer. Un fallback HF ciblé après un contact solide rejeté
doit être explicite et vérifié ; la résolution générale R30-1 peut rester
partielle si ce lot ne déplace pas encore tous les consommateurs.

## Contre-exemple HF analytique R30-3

Bassin `x,z ∈ [-100,100]`, fond `y=0`, haut `y=200` ; guide `H(x,z)=100+0,2x`.
Caméra `ro=(-150,130,0)` ; rayon `rd=normalize(1,-0.1,0)`.

Sur ce rayon, `y=115-0,1x`. L'intersection exacte est donc
`x=50, y=110`, `t=200*sqrt(1,01) ≈ 200,997512`.

`hfRayHit` actuel amorce le plan `y=100`, soit `x=150`. Le clamp de
`hfHeightAt` à la bordure impose alors successivement :

| Étape | x échantillonné | Hauteur lue | x du point suivant |
| --- | ---: | ---: | ---: |
| 1 | 150 (clamp 100) | 120 | -50 |
| 2 | -50 | 90 | 250 |
| 3 | 250 (clamp 100) | 120 | -50 |

Le résultat publié est `(-50,120,0)`, `t≈100,498756`, alors que le guide
à `x=-50` vaut 90 : **résidu +30**. Ce point est dans le bac ; les gardes
`inTankXZ`/distance positive l'acceptent. Ce défaut ne nécessite ni bruit,
ni simulation agitée, ni hypothèse sur la qualité d'une capture.

Contrat : intervalle rayon/domaine borné, première racine positive avant
l'opaque, résidu de hauteur contrôlé, résultat invalide explicite si la
recherche n'est pas fiable. Aucun échantillon clampé hors domaine ne doit
fabriquer une racine. Une recherche uniquement à pas fixes avec changement
de signe peut manquer deux racines dans une cellule : pour une garantie
complète, parcourir les cellules dans l'ordre du rayon et résoudre le
polynôme au plus quadratique du patch bilinéaire dans chaque intervalle.
Un solveur borné plus simple peut traiter le défaut ci-dessus, mais doit
annoncer sa limite sur plusieurs racines/tangences ; ce n'est pas R30-3
complètement qualifié.

## Oracles à demander à l'orchestrateur

- Exécuter le vrai helper HF avec le plan affine ci-dessus : point exact,
  profondeur et résidu ; ajouter la symétrie des quatre coins, une surface
  plate, un rayon horizontal intersectant une pente, un rayon hors domaine,
  un opaque devant, deux racines et une tangence si la garantie est revendiquée.
  L'oracle du plan est la résolution algébrique, pas les itérations GPU
  recopiées en JavaScript.
- Vrai depth pass sphère **et** ellipsoïde : noyau libre à distance du mur,
  noyau coupé par chaque mur et par deux murs au coin, noyau au fond,
  goutte/jet libre au-dessus. Lire profondeur et propriétaire ; l'oracle
  utilise intersection sphère/quadrique et intervalle boîte indépendants.
- Vrai fragment avec contact solide sous le guide, écume désactivée :
  radiance identique à l'absence de faux candidat pour le même trajet Beer ;
  contre-témoin goutte libre toujours visible. Conserver les tests Snell/TIR
  du 30 septembre et le candidat occulté qui ne sèche pas le volume.
- Petite image figée couvrant un coin : propriétaires voisins distincts,
  passage par flou/remontée réels. Aucun pixel de surface libre créé par
  interpolation à travers le solide. Comparer les couvertures final/masque/
  normales après sélection et occlusion, pas seulement des captures colorées.
- App figée à Détail : même caméra/exposition, quatre coins, vue rasante,
  vue sous la nappe, gouttes et robinet. La réussite du contrat n'autorise
  pas à conclure à la disparition de tous les défauts B25-2/B25-3 sans
  cette observation produit.

Pas de nouveau clamp cosmétique de profondeur, d'écume ou de luminance ;
pas de modification de physique, budget, auto-qualité ou indice pour
masquer un prolongement. CPU et GPU restent séquentiels sous Portly.

## Revue intermédiaire du patch et de l'image réelle

Code relu en lecture seule ; résultats Sol lus, aucun job de cet agent.
`surface-r30-lip-green.json` et `optics-r30-lip-green.json` sont verts sur
Apple Metal non fallback, erreurs vides, shader
`d4eec91e7b6fd0f6bf1781739b91ec8c157664355da02cc35ddb6bd427bf0281`.

Le patch distingue désormais clip solide (1) et support dense de paroi
dont le centre source est dans le volume local HF (2). Les producteurs
sphère/ellipsoïde lisent le même helper HF que le fragment. Le mode
uniforme à 6 000 particules est couvert : il ne consommait pas le bit
`sampledWall`, réservé au sélecteur actif au-delà de 32 000 particules.
Les jets denses au-dessus du guide local, gouttes et cas de vague possèdent
des contre-témoins. Les stencils d'écume ne mélangent plus les propriétaires.

Les bindings supplémentaires utilisent les buffers ENV/HF déjà alloués.
`L_cam` et ses pipelines restent créés et publiés sous le scope existant
de `checkedRenderTargetAllocation3D`. Les bindgroups de particules suivent
le guide lors de `attachHeightfield` ; ceux des corps/rochers disposent du
buffer HF factice stable et court-circuitent ce classement en mode solide.
Aucun nouveau buffer/texture ni changement de plafond mémoire. Cette
lecture n'est pas une nouvelle preuve d'OOM ou de perte matérielle.

**Acceptation technique bornée, pas acceptation du symptôme utilisateur.**
Les images `surface-r30-after-lip-captures/grazing-ssfr-final.png`,
`grazing-ssfr-waterMask.png` et `grazing-ssfr-normals.png` montrent encore
une lèvre festonnée et une bande claire. Le masque lui-même est festonné :
la couleur n'est donc pas la seule composante restante. La réussite des
témoins ne permet pas d'annoncer la lèvre corrigée. Les captures avant/après
proviennent de sessions physiques distinctes ; elles ne mesurent pas une
différence pixel à pixel à état strictement identique.

Une limite de la classification par noyau explique pourquoi son extension
peut être insuffisante : même une particule correctement classée « surface
libre » possède une calotte latérale/inférieure qui appartient au volume.
Le nombre de voisins ne transforme pas toute sa sphère en interface eau-air.
De plus, les parois réduisent naturellement les voisins disponibles.

## Prochain témoin proposé : propriété de l'interface sur le rayon

Le domaine optique existant représente un volume rempli sous le guide.
Si un rayon entre d'abord dans ce volume par une **face solide immergée**
(mur ou fond), un hit de calotte particulaire situé ensuite dans ce volume
ne doit pas créer une nouvelle interface eau-air. Résoudre la vraie sortie
HF sur ce rayon, ou conserver le trajet Beer jusqu'à l'opaque si aucune
sortie libre n'est visible. Cette décision ne dépend ni d'une bande de
proximité arbitraire, ni du nombre de voisins, ni de l'écume.

Il faut distinguer entrée immergée par solide, entrée par le dessus ouvert,
entrée par un mur sec, et caméra déjà dans le domaine. Une entrée par mur
sec ne remplace pas globalement la reconstruction SSFR supérieure. Les
jets/gouttes aériens restent libres ; le guide seul n'est pas utilisé comme
preuve de connexion de toutes les particules. Ce contrat suit le modèle
volumique optique existant ; il ne prétend pas représenter des cavités d'air
internes ou une connectivité PBF générale absente de ce modèle.

Oracle rouge proposé, non exécuté par cet agent : bac
`(-100,0,-100)…(100,200,100)`, guide plat `H=100`,
`ro=(-150,120,0)`, `rd=normalize(1,-0.5,0)`.
Le rayon entre au mur `(-100,95,0)` déjà immergé. Un candidat libre
`raw=sm=55*sqrt(1.25)≈61.4919`, owner 0, se trouve en `(-95,92.5,0)`.
Le plan `y=100` a été traversé à `x=-110`, hors du bac : aucune surface
libre dans le domaine sur ce rayon. Le masque attendu est donc nul et la
radiance Beer identique au cas sans faux candidat.

Contre-témoins nécessaires : même direction depuis `(-150,150,0)`
(entrée au mur sec `(-100,125,0)`, vraie surface supérieure SSFR conservée) ;
jet dense et goutte près du mur au-dessus du guide ; entrée mouillée suivie
d'une vraie sortie, `ro=(-150,50,0)`, `rd=normalize(1,0.5,0)`, sortie HF
`(-50,100,0)` ; symétries aux quatre coins et opaque avant la sortie.
La correction doit ensuite être observée dans la vraie capture rasante,
avec isolations des termes au même état. À ce stade cette nouvelle étape
est une proposition, pas un correctif validé.

## Revue finale du correctif de frontière au hit

La proposition précédente est maintenant implémentée et vérifiée dans son
périmètre. `resolveSurface` reconnaît une entrée positive par une face
solide mouillée avant le candidat, puis rejette sa calotte encore interne
au volume. Un vrai hit HF reste sélectionnable après ce rejet. Une entrée
par mur sec, le dessus ouvert et les interfaces aériennes conservent leur
chemin libre. La nouvelle règle exige `hfAvailable()` : le SSFR autonome
sans guide conserve son comportement antérieur, au lieu de rejeter un hit
avec un niveau estimé sans pouvoir résoudre sa sortie.

Lecture du résultat final `surface-r30-final-green.json`, Portly Sol
`tmp_83bc578d`, code 0, Apple non fallback, erreurs vides :

- SHA shader : `0f1cb85ec881cd7291f53a25bcdb0e9773451207f434a4f19a6271330a256971`.
- SHA producteurs : `8ae9488488b459d0a79e74f2e3a34e1454b48af39f9028c15a7230625704bfb1`.
- Calotte interne rejetée et candidat vide : radiances Beer identiques,
  différence exactement nulle ; vraie sortie libre retrouvée et attribuée
  au HF. Les contrôles mur sec, jets/gouttes et SSFR sans guide passent.
- Producteurs, filtres et stencils passent ; HF affine oblique et horizontal
  conformes ; oracle indépendant du matériau simple, erreur maximale
  `3,48e-8` environ.

Le faux résultat radiométrique intermédiaire des cibles 1×1 est conservé
dans les fichiers historiques. Le harnais final utilise une cible 129×129
et lit son centre, avec voisinage de fragment défini ; le contrôle 128×128
concordait également. Ce résultat intermédiaire n'est pas présenté comme
un défaut du pilote Metal ni comme une correction produit séparée.

Les rapports `qa-surface-r30-after-final.json` et
`qa-surface-r30-after-boundary-flex.json` sont `ok=true`, erreurs vides.
J'ai inspecté les vues finale, masque et normales rasantes ainsi que la vue
oblique `after-boundary`, puis les images rasantes `after-final` : la lèvre
inférieure du volume est désormais régulière et raccordée au montant, les
calottes qui dépassaient vers le bas ne définissent plus le masque. Le
résultat produit ciblé est donc observable, au-delà des sondes synthétiques.

**Avis favorable pour cette correction de frontière.** Les ondulations et
éclats de la peau supérieure SSFR restent visibles ; aucune disparition
totale des irrégularités, qualification esthétique générale ou stabilité
temporelle n'est affirmée. La recherche HF bornée ne garantit toujours pas
toutes les racines multiples ou tangences. Le domaine optique HF ne décrit
pas des cavités d'air internes arbitraires. Les vues masque/normales
partagent désormais la sélection et l'occlusion ; certaines isolations
de termes de matériau peuvent encore afficher un terme calculé avant la
composition `simpleSheet`, ce qui ne constitue pas une preuve de sa
contribution finale. `contactWaterDepth` des corps reste un consommateur
historique à harmoniser dans le refactor complet.

Aucun job, test CPU/GPU ou changement applicatif exécuté par l'agent de
revue. Les résultats d'exécution cités sont ceux de Sol. Les limites p95,
autres GPU, pertes matérielles et OOM restent inchangées ; B25/R30 ne sont
pas clos dans toute leur étendue.
