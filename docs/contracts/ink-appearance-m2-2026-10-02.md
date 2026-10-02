# M2 — apparence de l'encre dans la coupe 2D produit

2 octobre 2026. Contrat de réalisation, **pas une livraison ni une qualification GPU**. Il complète, sans le modifier, le [contrat matière M1–M5](fluid-material-ink-2026-10-02.md), notamment ses §8–11, et s'appuie sur la [revue M1](../reviews/2026-10-02-passive-ink/astra-gpu-review.md). Le [plan exécutable](../reviews/2026-10-02-ink-appearance/implementation-plan.md) distingue admission, réalisation et preuves.

## 1. Résultat et frontières

La vraie application 2D CPU **et** GPU affiche la concentration intérieure advectée par les porteurs M1, dans une tranche d'épaisseur monde déclarée, avec absorption du trajet caméra et d'une source directionnelle verticale. Repos, brassage et émission active doivent être visibles. Une page de mire, un tracé de particules ou un snapshot isolé ne livrent pas ce résultat.

Le colorant reste passif, dilué, D=0 ; aucune concentration reconstruite ne retourne aux particules. Aucun shader mécanique, paramètre physique, IOR, solveur, R30 ou module R31 n'est modifié pour M2. M1 garde ses gates ouverts : trajectoires GPU libres et drainage naturel. Pas de diffusion M3, matière/optique 3D, huile, sang, performance/p95, OOM matériel, autre GPU ou déploiement revendiqués.

L'activation initiale est explicite et de développement. Pas d'activation UI générale avant validation des combinaisons réellement proposées. Le rendu peut être désactivé tout en conservant et transportant la matière M1. Le retour 3D→2D crée une nouvelle instance selon le lifecycle actuel ; ce n'est pas un transfert de colorant.

## 2. Source et identité d'une image

Une source rendable porte `(ownerGeneration, materialEpoch, materialRevision, physicalRevision, geometryRevision)`, CAP, profil immuable et domaine monde. `materialRevision` seule ne suffit pas : déplacement physique, obstacle déplacé en pause ou resize peuvent invalider le champ sans injection.

- GPU : emprunter en lecture seule les positions **finales** `pv`, le masque `alive` et les attributs courants M1. Encoder après le dernier `compactB` et `encodePublish`, puis avant leur prochaine mutation, sur la même queue et sous une admission qui empêche reset/destroy/rebind concurrents. Toute la CAP est examinée ; le masque vivant fait autorité. `N` hôte peut être périmé.
- CPU : produire une vue/copie cohérente x/y/c/vivant de tous les indices `[0,N)` après le pas et les commandes matière. Upload de staging réutilisable autorisé ; pas d'appel asynchrone au snapshot/journal à chaque frame. Les mêmes kernels de reconstruction GPU peuvent consommer cette source CPU.
- Ne pas utiliser `renderPack`, les particules sélectionnées pour la surface, `sidx`, les préfixes ou statistiques du solveur. Le champ possède son index final privé. Aucun tri ni écriture des buffers empruntés.
- Réordonner les mêmes porteurs ne change que l'arrondi annoncé des sommes f32 ; aucune borne fixe de 40/64 voisins, aucun échantillonnage des porteurs ou de la population maximale.

Les accesseurs de source sont internes. Ils ne donnent pas un buffer GPU mutable au code UI ; préférer un callback synchrone sous réservation, ou un descripteur interne dont la validité s'achève à la fin de l'encodage. Le journal/snapshot privé M1 conserve ses règles et son owner.

## 3. Champ monde et géométrie déclarée

Les unités u sont celles du solveur (`S=11`, rayon de support `h=26`). Profil initial : pas nodal `Δ=5,5 u` (S/2), `slabDepthUnits=22 u` (2S), index de cellules de côté h. Ces paramètres sont explicites et indépendants de zoom, DPR, résolution écran et auto-qualité. Une autre tranche positive est admise explicitement ; changer la tranche ne change ni le champ ni Q.

Le domaine est une boîte monde liée au domaine physique, avec bordure de support h ; il couvre toutes les positions vivantes utilisées par l'image. Un porteur vivant hors domaine n'est ni clampé au bord ni perdu : domaine candidat ou refus explicite avant publication. Les maxima de dimensions, de dispatch et de mémoire sont vérifiés. Un resize modifiant réellement les coordonnées physiques invalide la géométrie ; un changement de DPR/zoom seul n'en modifie pas les unités.

Pour chaque nœud x, parcourir tous les candidats des cellules intersectant le disque h :

```text
w_i(x) = max(0, 1 - |x-x_i|²/h²)³
A(x) = Σ vivant_i × visibleSolide(x,x_i) × w_i(x) × c_i
B(x) = Σ vivant_i × visibleSolide(x,x_i) × w_i(x)
```

Stockage nodal `vec2<f32>(A,B)`, buffer ou texture `rg32float` avec `textureLoad` et interpolation explicite ; pas de filtrage f32 supposé disponible. Les nœuds dans un solide portent `(0,0)`. Les contrôles de support utilisent `Bsupport=1e-4`. Interpoler A et B avec les **mêmes** coefficients non négatifs, puis diviser. Ne jamais interpoler directement les c nodales, effectuer des filtres différents, extrapoler depuis un voisin lointain, ou renormaliser Q à partir du champ.

Index initial retenu avec Sol : liste chaînée atomique privée par cellule, une tête par cellule, un lien par porteur, sentinel explicite. Parcourir jusqu'au sentinel sans troncature locale ; CAP sert seulement à détecter un cycle corrompu. Le census et le nombre de visites vérifient l'exhaustivité. Une variante count/scan/scatter privée est également conforme si son ledger est mis à jour.

Un lien nœud→porteur traversant un solide est exclu. À l'interpolation, un coin séparé du point par un solide est exclu de **A et B avec la même base** ; si la base restante ne fournit plus le support minimal, retourner `unsupported`. Cette règle empêche une cloison plus mince que Δ de contaminer l'autre côté, ce qu'un simple masque au centre du voxel ne garantit pas.

Le renderer historique possède une frontière écran D/iso. Elle continue de composer le contour visible, indépendamment de c. Elle ne sert pas de longueur source monde. M2 déclare un proxy géométrique monde indépendant de c : liquide si B interpolé ≥ `Bliquid=0,05` et hors solides ; air autrement. C'est un modèle de couverture des porteurs, pas une nouvelle preuve de surface continue ni une convergence du solveur. Les écarts avec le masque écran sont diagnostiqués, notamment les franges visuelles sans support monde ; ces franges ne reçoivent pas une concentration extrapolée. Modifier c ou sigma ne modifie jamais ce proxy.

Les valeurs Bsupport/Bliquid, Δ/h et la convention aux seuils sont figées dans les JSON de preuve. Les cas constants/linéaires analytiques peuvent fournir directement des nœuds A/B et une couverture analytique, afin de ne pas confondre erreur de reconstruction des particules et erreur Beer.

## 4. Solides et opaque

Le même jeu de primitives monde alimente visibilité nœud/porteur, interpolation, segments source et masque caméra. Au premier profil : disques des rochers, parois/fond du bac en AABB avec ouverture réelle du trou, et mires opaques explicites. Les intersections segment/disque et segment/AABB sont analytiques, incluant les départs à la frontière et `epsilonWorld=1e-4 u` commun CPU/GPU ; tangence et bord appartiennent à l'opaque pour la visibilité. Une marche échantillonnée qui saute une cloison mince n'est pas suffisante.

Un opaque occupe toute la tranche : son pixel reste celui de l'objet, sans couche colorée par-dessus ; son premier hit arrête le trajet source et interdit la contribution directe provenant d'au-delà. Deux poches séparées par de l'air additionnent leurs intégrales ; un opaque entre les poches bloque la source, sans effacer le diagnostic de longueur déjà parcourue.

Les corps déformables/canards ont des silhouettes produit qui ne sont pas le simple disque de `insideSolid`. Leur présence rend le profil M2 indisponible tant qu'un masque monde cohérent avec leur géométrie affichée n'est pas réalisé et qualifié. Le refus doit être explicite ; aucun objet n'est supprimé, déplacé ou remplacé pour activer l'encre. Une scène de recette sans ces corps est autorisée et sa limite est déclarée. Ajouter une primitive non supportée invalide l'état effectif avant le prochain rendu coloré.

## 5. Optique et composition produit

`sigma = profile.absorptionPerUnitAtReference`, en u⁻¹, reste artistique/dilué. Pour un segment supporté : `I=∫ c ds`, `TInk=exp(-sigma×I)`, canal par canal, en radiance linéaire avant ACES/gamma. Ni halo, ni émission, ni changement d'IOR.

La vue caméra est orthographique, face à une tranche uniforme selon l'axe absent : `Icam=c(x,y)×slabDepthUnits` dans le liquide monde. La couverture écran historique compose ensuite le bord ; elle ne multiplie pas l'épaisseur monde. Les offsets de fond/réfraction artistiques existants ne sont pas une reconstruction de rayons 3D dans la tranche. Cette approximation est inscrite dans le diagnostic.

La source qualifiée arrive du haut, vers +y dans les coordonnées de simulation. Le shader définit `globalDir=(cos(el)cos(az),cos(el)sin(az),sin(el))` **vers la source** : le profil correct est donc `az=270° modulo 360`, `el=0°`, soit `(0,−1,0)`, et non el=90° qui éclaire depuis la caméra. Admission avec tolérance angulaire absolue 1e-4° ; les tests incluent 90° refusé. L'élévation nulle doit être accessible par commande explicite de développement ou par extension à 0 du minimum du contrôle existant, sans modifier sa valeur courante ni forcer les préférences utilisateur.

Intégrer depuis la borne supérieure monde jusqu'au point, en séparant air/liquide et premier opaque. Utiliser les mêmes A/B et solides que la caméra. Ne pas remplacer `hSurf` par `hSurf*c(hit)`, ne pas arrêter au premier espace d'air et ne pas dériver la distance du viewport.

L'intégration découpe les cellules monde et les interfaces du proxy Bliquid ; le long d'une verticale et à masque de coins constant, A/B est un rapport de fonctions affines. Retenir son intégrale analytique stable (branche série pour ΔB faible), découpée au seuil Bliquid. Pour garder cette propriété près d'un solide, calculer également les positions où change la visibilité entre le point de la verticale et chacun des quatre coins nodaux : rayons depuis ces coins vers les coins d'une AABB, tangentes à un cercle, intersections de la verticale source avec les solides. Évaluer le masque dans chaque intervalle ainsi découpé, puis intégrer son A/B affine. La géométrie des coupes et celle du prédicat de visibilité partagent la même convention epsilon/bord.

Le choix antérieur de deux règles de quadrature près des solides est remplacé par ce découpage analytique : deux règles peuvent manquer ensemble une mince portion et produire un faux accord. Les oracles couvrent tangences, coins, rayons verticaux dégénérés et cloisons Δ/10. Budget nominal 512 coupes par cellule, sonde doublée 1 024 ; épuisement ou ambiguïté non résolue retournent `unresolved`, jamais une intégrale qualifiée. Une déduplication numérique ne doit pas supprimer silencieusement un intervalle matériel.

Choix de cache arrêté avec root/Sol : pour **chaque colonne pixel du rendu**, prendre l'abscisse monde exacte du centre de pixel et calculer un préfixe aux y nodaux monde. Stockage `vec4<f32>(Inominal,Idouble,Vsource,status)`, soit `16×renderWidth×ny B`. Le double budget concerne désormais les bornes de parcours/coupes ; il ne constitue pas une seconde quadrature. Le fragment lit la colonne exacte, sans interpolation entre colonnes, puis ajoute l'intégrale partielle de sa cellule jusqu'au y monde exact. Il parcourt ainsi le même trajet que l'oracle direct, sans refaire tout le balayage dans chaque fragment.

Ce cache dépend de la vue, du DPR et de la largeur réellement rendue ; il est invalidé avec eux et avec les révisions source/géométrie. Son domaine vertical reste le monde entier, y compris hors viewport. Le champ A/B, Δ et la tranche ne dépendent jamais de ce cache. Pas de baisse cachée de sa largeur : si le ledger dépasse le plafond, refuser le candidat. Les oracles interrogent obligatoirement des x non nodaux et des y intérieurs aux cellules.

Budget de visite nominal : 1 024 cellules ; sonde doublée : 2 048. Toute la colonne jusqu'au point doit être visitée. Le domaine admis respecte le budget nominal ; une exhaustion rend `unresolved`, jamais I=0 ou transmittance noire certifiée. Les nombres de cellules réellement visitées et les cas non résolus figurent dans les résultats.

### Décomposition impérative du shader

Le code actuel assemble `underC*trans`, une diffusion eau artistique, reflets de ciel, spéculaire, bloom, rayons, écume et whitewater. Multiplier le résultat final par TInk est interdit. L'implémentation doit publier une table indiquant, pour chaque terme, son trajet et son facteur.

- Intérieur transmis : facteur caméra une seule fois.
- Part de l'intérieur éclairée par la directionnelle qualifiée : facteur source **puis** caméra, chacun une fois.
- Reflets de surface et spéculaire externes : aucune traversée caméra fictive ; conserver les expressions eau historiques.
- Contributions artistiques sans trajet qualifié : soit les laisser explicitement hors modèle dans un résidu historique, soit rendre la combinaison indisponible. Ne pas les appeler GI ou transport coloré validé.

L'eau actuelle ne dispose pas d'une décomposition radiométrique exhaustive, notamment pour `sceneBG` et sa directionnelle non occultée. La partition artistique conservant la référence est fixée : `g=max(globalAmt(),0)`, `alpha=g/(1+g)`, `Vsource∈{0,1}` selon la visibilité analytique, `Ld=alpha*Vsource*L0`, `La=L0-Ld`. Alors `Linside=La*Tcam+Ld*Tsource*Tcam`, réalisable en `L0*Tcam*(1-alpha*Vsource+alpha*Vsource*Tsource)`. L0 est uniquement la somme intérieure `underC*trans + diffusion_eau_historique*(1-trans)`, avant reflets, bloom, rayons et foam. Aucun ajout ultérieur n'entre dans Ld.

Cette partition ne prouve pas une ombre noire globale du renderer : le résidu historique peut rester éclairé. Quand Vsource=0, Ld=0 et La=L0 ; ce choix préserve l'eau historique, il ne certifie pas son éclairage résiduel. Les mires physiques isolent Ld avec La=0 pour prouver l'occultation et la loi source. La table des contributions reste à produire et relire avant gel ; les coefficients de la partition ne sont plus un choix libre d'implémentation.

**Neutralité :** au même snapshot, même profil de lumière et mêmes options, c=0 partout doit reprendre le calcul eau historique sans réassociation arithmétique ; Tcam=Tsource=1 exactement. Une branche locale peut reprendre L0 quand les deux intégrales pertinentes sont exactement nulles ; c=0 au seul pixel ne suffit pas si la colonne source contient de l'encre. Comparaison native off/on nulle et comparaison f32 des contributions ; aucune comparaison de trajectoires libres pour cette exigence d'image. Une absence de support ou un refus n'est pas assimilé à c=0.

Le profil qualifié exige direction verticale, aucune lampe locale, aucune GI. Le ciel diffus, les rayons/caustiques/bloom ou autres effets sans trajet déclaré ne sont pas qualifiés automatiquement : admission explicite selon la table publiée. L'application garde les intentions utilisateur et expose `requested`, `effective`, `reason` ; elle ne force pas silencieusement l'azimut, n'éteint pas une lampe et ne réécrit pas les paramètres pour obtenir un vert. Les combinaisons non supportées sont indisponibles avant UI générale.

## 6. API et lifecycle exigés

Noms indicatifs, responsabilités obligatoires :

```ts
type InkAppearanceState = {
  requested: boolean; effective: boolean; pending: boolean;
  reason?: 'unsupported-lighting' | 'unsupported-geometry' | 'support'
    | 'unresolved' | 'budget' | 'allocation' | 'stale' | 'aborted';
  epoch: number; revision: number; fieldRevision: number;
  slabDepthUnits: number; nodeSpacingUnits: number;
  residentBytes: number; transitionBytes: number;
};
// Owner optionnel : prepare/configure, encode final source, bindings, disable, destroy.
// Le renderer ne possède pas les buffers matière/physique empruntés.
```

La commande d'activation prépare un candidat complet (buffers, pipelines, bind groups) sous scopes AQ25, vérifie budgets/limits, puis publie atomiquement. Échec/abort : seul le candidat est détruit, état précédent cohérent conservé. Pas d'image utilisant géométrie nouvelle et champ ancien. L'ancienne image complète peut être retenue pendant une transition, avec statut visible ; pas de mélange de révisions.

### Validation, refus persistant et retour intégral à l'eau

Précision après la première revue de réalisation : `effective` signifie **image M2 validée**, pas simplement commandes encodées. Les états autorisés sont :

| État | requested | pending | effective | Condition |
| --- | --- | --- | --- | --- |
| Désactivé | false | false | false | Aucun travail M2 |
| En attente | true | true | false | Candidat ou image soumis, diagnostic exact non livré |
| Actif | true | false | true | Diagnostic réussi pour l'image courante identifiée |
| Refusé | true | false | false | Cause explicite, image eau complète ou image précédente complète conservée |

Chaque encodage M2 admis met l'image en attente. Seul un diagnostic correspondant exactement à `(ownerGeneration, materialEpoch, fieldRevision)` peut la déclarer active. Un succès ancien est ignoré. Un diagnostic négatif d'une image antérieure du **même owner et de la même epoch** peut encore verrouiller cet owner : avancer l'animation ne doit pas faire disparaître une faute observée. Un résultat d'un owner fermé/remplacé ou d'une ancienne epoch ne publie rien.

`support` et `unresolved` sont des refus persistants de l'owner : un nouvel encodage, une frame réussie en apparence, un poll ou une capture ne les efface pas. Jusqu'à une reconfiguration explicite réussie ou un nouvel owner, aucune passe M2 n'est encodée et chaque nouvelle image utilise le shader eau complet. Une demande explicite enable/configure réarme seulement après publication du candidat réussi et validation de son image. Une allocation candidate refusée conserve la cause `budget`/`allocation` jusqu'au nouvel essai réussi ; l'ancien cache ne devient pas implicitement la configuration demandée. Les refus d'éclairage/géométrie sont réévaluables quand l'utilisateur corrige la combinaison, puis repassent par l'état en attente.

Avant tout encodage M2, vérifier aussi la largeur du cache contre **la largeur réelle du framebuffer**, en plus de W/H physiques et CAP. Un écart, notamment après DPR/resize avec candidat refusé, interdit l'utilisation du cache ancien. Il conserve la cause de préparation `budget`/`allocation` si elle existe ; sinon cause `stale`. Le renderer peut alors rendre l'eau entière à la nouvelle taille. Ce choix « aucune contribution M2 » est conforme ; il ne constitue ni une remise à zéro de la matière ni un changement de tranche. Il est interdit de rendre une moitié d'image avec les anciennes abscisses de cache ou d'annoncer effectif l'ancien réglage.

Les erreurs globales connues après la passe source doivent court-circuiter **toutes** les branches M2 du fragment, y compris le raccourci opaque, avant toute contribution d'encre. Utiliser les diagnostics déjà liés, sans buffer/binding supplémentaire. Dans le layout initial : sources invalides `[1]`, index corrompu `[2]`, budgets/partitions/source invalides `[8]`, `[9]`, `[10]` sont globaux. Une colonne hors domaine `[7]` seule peut correspondre à de l'air hors du monde visible ; elle n'invalide pas arbitrairement toute l'image. Si elle concerne du liquide affiché, le diagnostic fragment `[12]` le signale et provoque le refus de l'image. Le compteur des franges écran sans support `[11]` reste une mesure de l'écart des deux géométries déclaré en §3 ; ne pas le confondre avec un chemin source invalide.

Un diagnostic fragment arrive après l'image qui l'a produit. Celle-ci reste donc en attente : **capture et API n'en livrent pas les pixels comme résultat M2 validé**. Leur réservation couvre `rendre → attendre la soumission → lire les diagnostics → si refus, rendre l'eau complète → attendre`, puis seulement le readback de l'image retenue et sa livraison avec le statut. Si le refus arrive tard dans la boucle, marquer le rendu dirty, y compris en pause, pour remplacer l'image provisoire par l'eau entière. Les vues diagnostiques explicites peuvent afficher les erreurs pour la recette, mais ne deviennent jamais une image M2 qualifiée ni une capture produit implicitement réussie.

Le HUD distingue l'attente d'un refus ; l'absence de `reason` pendant `pending` n'est pas convertie en erreur `support`. La couleur éventuellement présentée avant le diagnostic est provisoire et n'autorise aucun statut « complet ». Aucune attente GPU n'est ajoutée à l'emprunt synchrone source de chaque frame ; les validations asynchrones et les captures gardent leurs propres réservations.

Une frame admise ordonne transport/injection → positions/attributs finaux → index privé → A/B → optique → rendu. La réservation synchrone couvre emprunt, encodage et submit ; elle est relâchée après submit, sans attendre `onSubmittedWorkDone` à chaque frame. L'ordre de la queue sépare ensuite lectures et mutations. Les allocations, readbacks et destructions asynchrones conservent leurs réservations propres et générations jusqu'à leur vraie fin. En pause, injection+flush déclenche une nouvelle reconstruction sans avance mécanique. Émission active et cull sont reflétés dès leur soumission finale. Géométrie modifiée en pause invalide les liens solides et l'intégrale même si les porteurs n'ont pas bougé.

Capture réserve une image complète identifiée jusqu'à fin du readback ; resize, disable, reset et destroy ne détruisent pas ses ressources en cours. Reset/mode/destroy invalident immédiatement la livraison d'anciennes révisions ; aucun callback tardif ne republie un owner fermé. Ne pas faire dépendre cette garantie du seul booléen `gpuFramePending` si une capture ou un snapshot existe hors boucle.

Le rendu désactivé n'encode aucune passe index/champ/optique et libère toutes ses ressources propres une fois les réservations terminées. M1 reste transporté. L'application eau sans activation ne crée aucun owner, buffer, pipeline ou passe M2 ; une variante shader/bind group séparée évite les allocations factices obligatoires sur le chemin eau.

## 7. Budget exact avant allocation

Plafonds **matière M1 + champ M2** : 16 777 216 B résidents, 33 554 432 B simultanés. Ils n'augmentent pas les plafonds renderer AQ25 de 384/768 Mio. Les ressources physiques/rendu préexistantes empruntées ne sont pas recomptées, mais les copies nouvelles le sont.

Le ledger additionne chaque `GPUBuffer.size` et chaque texture avec format, dimensions, couches/mips réellement créés. Profil de base réalisable sans texture supplémentaire :

| Ressource | Octets exacts |
| --- | ---: |
| M1 GPU à CAP 12 000 / alignement 256 | 620 288 |
| A/B nodal, G=nx×ny | 8G |
| Index chaîné : têtes des C cellules privées | 4C |
| Liens de tous les porteurs | 4CAP |
| Alternative index trié : comptes/préfixes/curseurs | 12C+4 au lieu de 4C ; indices 4CAP |
| Cache source par colonne exacte | 16×renderWidth×ny |
| Uniforms champ/optique | Somme des tailles réellement allouées, alignement compris |
| Compteurs état/diagnostic | Somme des tailles réellement allouées |
| Primitives privées, deux vec4 par primitive | 32M |
| Source CPU uploadée x/y/c/vivant si utilisée | 16CAP |
| Préintégration/flags/scratch/ping-pong éventuels | Ajouter les tailles exactes ; aucune réserve implicite |
| Snapshot M1 maximal actuel | 416 832, seulement au pic s'il est simultané |
| Staging champ/optique/capture | Tailles réellement allouées, padding de lignes compris |

Exemple arithmétique, **pas une dimension imposée ni une allocation observée** : G=257², C=55², CAP=12 000, uniforms=256, compteurs=64, M=28, renderWidth=1 024 et index chaîné : base M2 sans cache = `528392+12100+48000+256+64+896=589708 B` ; cache = `4 210 688 B` ; M1+M2 = `5 420 684 B`. Source CPU uploadée ajoute 192 000 B, les vrais tableaux M1 CPU étant comptés séparément. Toute implémentation différente met à jour son ledger avant création.

Pic = M1 courant + ancien M2 + candidat M2 + staging effectivement simultané + scratch/oracles présents. Une exclusion snapshot/growth peut réduire le pic seulement si une réservation l'impose réellement. Vérifier `maxBufferSize`, `maxStorageBufferBindingSize`, compte de bindings par stage, dimensions et dispatch. Le shader shade possède déjà cinq storage buffers ; compter ses nouveaux bindings au lieu de supposer une limite illimitée.

Les tableaux CPU, copies possédées, staging mappé et captures archivées ont un ledger hôte séparé. Pipelines/pilote sans estimation d'octets sont signalés, jamais présentés comme inclus dans une borne mémoire globale. Les sondes déclarent leurs allocations additionnelles et sont détruites entre campagnes.

## 8. Gates de sortie

1. Reconstruction indépendante : constante, deux taches, air, permutations, >64 candidats dans une cellule, totalité de 3 200 puis 12 000 vivants, index final après vraie compaction ; seuils/solides/bases A/B vérifiés. Référence f64 calculée depuis sources brutes, distincte des helpers produit.
2. Optique : constantes analytiques, champ affine A/B, deux poches dans deux ordres, opaque avant/entre/après, cloison sous-maille, tranche ×2, caméra et source isolées puis composées. T absolu ≤1e-4 pour constantes et ≤1e-3 pour interpolation/quadrature ; budgets nominaux/doublés, cas non résolus rapportés. Ne pas élargir après rouge.
3. Rouges discriminants conservés : c(hit) à la place de l'intégrale, interpolation de c à travers vide, index physique périmé ou population tronquée, masque solide omis, multiplication après gamma ou des reflets. La faute doit échouer numériquement sur le même fixture sans compter une erreur WebGPU comme substitut.
4. Produit CPU/GPU : 3 200 et 12 000 porteurs réels, pause/injection, pas unique, reprise/brassage, émission claire dans eau colorée puis colorée, disable/re-enable, resize/DPR/zoom, capture avec reset/mode/destroy. Les trajectoires libres M1 et le drainage naturel ne sont pas requalifiés par ces parcours.
5. Neutralité au même snapshot : off/c=0 image native identique, champ/rendu off sans passes/allocations M2, reflets isolés inchangés. Les diagnostics et les captures sont liés aux mêmes révisions, lumière, exposition, résolution et profil.
6. Acceptation visuelle : image native, concentration intérieure et T, repos/brassage/émission, tache au fond et sous surface, opaque, mire, zoom/DPR. Lire les captures, pas seulement leur existence. D=0 peut produire des filaments ; ne pas les décrire comme diffusion.

CPU/doubles GPU, exécution Apple Metal, image native et revue sont des preuves séparées. Root lance tous les jobs via Portly, CPU/GPU séquentiels, sources figées pendant la campagne, rapports rouges préservés. La revue ne transforme pas l'accord sur le plan en succès d'exécution.
