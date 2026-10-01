# Correction ciblée de surface SSFR — suite du 30 septembre

Sol, contrat et revue Astra : [surface-contract-followup.md](surface-contract-followup.md).
Les modifications applicatives antérieures sont conservées. Aucun solveur,
whitewater, allocation, preset ou UI modifié dans ce sous-lot.
Le premier état ci-dessous a été prolongé après la QA applicative ; la preuve
finale et le SHA courant sont dans « Complément lèvre et propriété au rayon ».

## Boucle rouge puis verte

Nouvelle sonde [probe-surface-r30.mjs](probe-surface-r30.mjs), GPU réel Apple
Metal non fallback, à travers les shaders applicatifs. Le fragment conserve
toutes les décisions de surface ; la scène opaque est une mire connue et la
sortie finale de diagnostic indique le matériau effectivement composé.
Les sorties masque et normales restent celles de production.

Portly **`tmp_fcd8046c`, code 1** :

- Quatre contacts solides près des coins, profondeur exactement représentable
  50 : final sans interface, mais masque blanc et normale de paroi dans les
  diagnostics. La sélection de matériau se faisait après les retours debug.
- Huit coins de nappe, angles obliques et rasants, sans candidat particulaire :
  nappe composée au final, absente du masque et des normales.
- Nappe affine `H(x)=100+0,2x`, œil `(-150,130,0)`, rayon
  `normalize(1,-0.1,0)` : résultat `(-50,120,0)`, résidu **30**, au lieu du
  hit analytique `(50,110,0)`. L'amorce sortait du domaine puis les trois
  itérations alternaient avec les valeurs HF clampées.
- Goutte et jet libres témoins conservés. Les cas de contact de cette première
  sonde injectent le propriétaire ; ils établissent le consommateur, pas
  encore la publication de ce propriétaire dans les passes de profondeur.

Preuve : [surface-r30-red.json](surface-r30-red.json). Le premier essai
`tmp_dbb5918a` utilisait une diagonale dont la profondeur half tronquée plaçait
le point hors bac ; sa géométrie a été remplacée par un clip de profondeur 50
exacte avant le rouge ci-dessus. Aucun verdict de contact n'est tiré de cet
essai mal calibré.

Contre-témoin sec ajouté avant sa garde : **`tmp_1b5d6fe6`, code 1**,
[surface-r30-dry-red.json](surface-r30-dry-red.json). Un guide à la hauteur du
fond fabriquait une surface d'eau sur ce fond. Le guide égal ou inférieur au
fond est maintenant invalide.

## Contrat implémenté

Dans `ssfrPass.ts`, le canal B déjà alloué publie le propriétaire solide
uniquement lorsqu'un hit de noyau est effectivement déplacé par le clip vers
une face latérale ou le fond. Le haut ouvert et l'extension du robinet restent
libres. Aucune nouvelle texture, aucun nouveau buffer ou bind group applicatif.

Narrow range et curvature flow conservent ce propriétaire discret via
`textureLoad`, gardent la profondeur des contacts et excluent les voisins de
propriétaire incompatible. L'upsample `sampleSurfaceField` choisit un texel
propriétaire, puis interpole uniquement les profondeurs de cette catégorie.
Un contact solide ne se mélange ainsi plus à une interface eau-air.

`resolveSurface` choisit profondeur, point, validité/occlusion, propriétaire,
source HF/SSFR et poids brut/lissé avant les diagnostics. Un cap solide ne
devient pas une interface libre. S'il masque la vraie surface plus loin sur
le rayon, un hit HF borné peut la retrouver, y compris en SSFR pur. Les jets
et gouttes libres conservent le chemin SSFR. La normale brute utilise réellement
`texRaw` pour ses voisins, et le poids brut/lissé de la normale suit celui de
la profondeur ; un propriétaire incompatible force la source brute.

La sortie immergée passe par cette même sélection. Le chemin final séparé et
son repli AABB avec tolérance verticale de 8 unités ont été retirés. Le
matériau guide seul/immergé conserve sa formule historique : transmission et
réflexion, Fresnel, spéculaire, puis **une** intégration du trajet incident.
Il ne reçoit pas l'épaisseur SSFR, le mélange proche d'un opaque, l'albedo de
crête ou la mousse du matériau particulaire. Les paramètres historiques SSR
et l'offset de réflexion immergé 0,4 sont conservés pour ce matériau.

`hfRayHit` est borné par l'intervalle du bac. Il recherche le premier changement
de signe parmi 16 sous-intervalles puis effectue au plus huit raffinements
sécants bornés. Un hit exige un résidu vertical ≤0,02 ; échec → absence de
hit, jamais extension d'un plan hors du domaine. Les rayons horizontaux
peuvent croiser une nappe inclinée. Coût maximal : **25 évaluations HF**
(une initiale, 16 bornes, huit raffinements), contre trois itérations auparavant.
Ce coût est déclaré, pas qualifié par une campagne p95.

## Vérification finale de ce sous-lot

**Portly `tmp_5b7ddd2a`, code 0** exécute les deux sondes en séquence :

| Témoin | Résultat |
| --- | --- |
| 22 couvertures : quatre coins contact, huit coins HF, goutte/jet, parois sous/au-dessus guide, cap avant vraie surface, immersion, opaque, guide sec | Même propriétaire visible final/masque/normales |
| 12 vrais depth passes : sphere/ellipsoid × mur/coin/fond/dessus ouvert/libre/libre proche mur | Distances conformes et tag solide correct ; vrais vertex/fragment/intersections |
| Quatre vrais filtres : NR/curvature × centre libre/solide avec voisins incompatibles | Propriété conservée, profondeur centre 50 (erreur float32 <1e-5) |
| HF affine oblique | Erreur position/distance <2e-5 ; résidu -3,05e-6 |
| HF affine horizontal | Hit `(50,110,0)`, distance 200, résidu zéro |
| Radiance guide air/immergé, épaisseur 0 puis 200 et profondeur arrière 400 | Identité exacte des pixels |
| Mire immergée, Snell vertical, Fresnel indépendant et un trajet incident Beer 50 | Oracle JS indépendant, erreur 3,48e-8 ; épaisseur SSFR 200 présente |
| Régressions optiques antérieures | Beer candidat/vide et opaque, 20 interfaces Snell/TIR, six seuils caméra, trois premiers hits, 16 écumes de coupe restent verts |

Preuves : [surface-r30-green.json](surface-r30-green.json),
[optics-r30-green.json](optics-r30-green.json). SHA shader final :
`a406769660e81e2b2a15074557061894c87bf5be98eb1203b8998f74009659a4`.
Zéro erreur GPU, contextes Chromium fermés à la fin de chaque campagne.

Commandes de reprise, sous Portly et en séquence GPU exclusive :

```sh
portly temp 'node docs/reviews/2026-09-30-water-audit/probe-surface-r30.mjs http://127.0.0.1:4186 docs/reviews/2026-09-30-water-audit/surface-r30-green.json && node docs/reviews/2026-09-30-water-audit/probe-3d.mjs http://127.0.0.1:4186 docs/reviews/2026-09-30-water-audit/optics-r30-green.json' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```

Les témoins producteurs utilisent une caméra orthographique de diagnostic
pour fixer le rayon central ; ils conservent les vertex, fragments et la
profondeur GPU réels. Le témoin radiométrique neutralise seulement les
spéculaires/shafts/motes et fournit des mires ciel/fond ; le parcours de scène,
la réfraction, la réflexion et l'absorption restent les helpers réels. Le JS
calcule indépendamment Fresnel vertical et Beer sur le trajet incident.

Erreurs intermédiaires distinctes du rouge produit : `tmp_0fe7a1b2` a découvert
un identifiant WGSL réservé dans le patch (`smooth`, renommé) ;
`tmp_9fc7a690` avait une bind group de fixture de filtre incompatible avec son
layout auto (sampler inactif, retiré) ; `tmp_f4147b24` avait une comparaison
exacte de float32 sur NR (50,0000038), remplacée par tolérance 1e-5 explicite.
Les sorties sous-marines, producteurs et filtres ont été ajoutées après le
premier rouge ; aucun rouge historique dédié avant modification n'est inventé
pour ces extensions.

## Limites

La recherche HF bornée ne garantit pas toutes les tangences ni la première
racine si plusieurs croisements se trouvent dans un sous-intervalle. Elle ne
clôt pas la qualification R30-3 de surfaces fortement agitées. Le mélange de
normales suit les sources de profondeur, mais n'est pas encore la dérivée
d'un champ résolu voisin intégral. Le contact écran des corps conserve son
parcours historique. Les effets temporels et tous les GPU restent à qualifier.

Les captures applicatives et la validation CPU finale appartiennent à
l'orchestrateur et sont consignées séparément. Aucun p95, OOM matériel,
commit, push ou déploiement revendiqué ici.

## Complément lèvre et propriété au rayon

La QA du premier état a révélé une vraie lèvre SSFR festonnée que les fixtures
initiales ne couvraient pas. Les captures sont conservées dans
[surface-r30-before-lip-captures](surface-r30-before-lip-captures) et
[qa-surface-r30-before-lip.json](qa-surface-r30-before-lip.json). Le mode
uniforme de cette scène de 6 000 particules ne passait pas par les codes de
sélection LOD. Un noyau mural de soutien volumique pouvait donc publier une
calotte non clippée comme une interface libre.

### Provenance de soutien et mesures compatibles

Le canal B distingue maintenant trois catégories : 0 libre, 1 clip exact sur
une face solide, 2 soutien mural dense certifié dans le bulk local. Le clip
exact reste prioritaire. Dans la passe de profondeur, un soutien LOD est
reconnu par le bit `0x40000000` dédié, jamais par le poids 4 seul ; en mode
uniforme, le signal est `nNbr > 20` dans la bande murale/fond de 8 unités.
Le centre source **du rendu, avant adhésion** doit être strictement entre fond
et surface HF locale, dans le bac. Ce centre peut provenir du buffer lissé ;
ce n'est pas une preuve de connectivité générale des particules ni le centre
physique exact utilisé par `kRenderSelect`.

Le guide est lu au vrai centre source, grâce aux ressources ENV et waveState
déjà allouées. Le helper HF est partagé entre producteurs et matériau.
`L_cam` reçoit deux bindings supplémentaires dans le scope transactionnel
existant ; les groupes Sph sont rebindés lors d'un changement de guide.
Body/Rock utilisent le buffer dummy stable, leur mode ne classe pas l'eau.
Aucune texture, aucun buffer ou octet GPU supplémentaire ; publication des
pipelines et durée de vie AQ25 conservées.

La catégorie 2 reste distincte jusqu'aux filtres, upsample et resolver. Un jet
dense au-dessus de la nappe, y compris près d'un mur et au-dessus d'une vague
locale, reste libre ; une goutte libre et le seuil `nNbr=20` restent libres.
Les mesures d'écume sont également propriétaires : le laplacien `termCrest`
exige un stencil entièrement compatible et `termFoam` ne mesure raw-sm que
si les deux propriétaires concordent. L'incompatibilité signifie absence de
mesure, sans atténuation arbitraire de la couleur.

Rouge producteurs : **`tmp_fd5ef7f1`, code 1**,
[surface-r30-lip-red.json](surface-r30-lip-red.json). Les quatre couvertures
sphere/ellipsoid de soutien mural étaient présentes à tort. Les erreurs de
distance de ses rayons presque tangents, dues au raster de fixture 1×1, ne
constituent pas une preuve produit ; les producteurs utilisent ensuite une
cible 129×129 avec lecture du pixel central, erreur <0,01.

Rouge mesures : **`tmp_3478bf7d`, code 1**,
[surface-r30-crest-red.json](surface-r30-crest-red.json). Le stencil voisin
owner2 donnait une crête 1 au lieu de 0 et la différence raw-sm entre owners
0/2 donnait 0,59727 au lieu de 0. Après correction, ces deux mesures sont
nulles tandis que la mesure de crête compatible reste 1.

L'état provenance/proxy seul, **`tmp_67b096c3`, code 0**, passait les sondes
mais la capture [after-lip](surface-r30-after-lip-captures) conservait le
feston inférieur. Il n'a donc pas été accepté comme correction complète de
la lèvre. Les isolations foamEdge sombre, réfraction bleue et SSR clair ont
attribué le blanc restant aux fausses interfaces et à leur normale optique.

### Propriété du bulk après entrée par une face mouillée

Dans le modèle volumique déjà utilisé par Beer, un rayon extérieur qui entre
dans le bac par une face latérale ou le fond mouillé, puis rencontre un cap
particulaire toujours immergé, a déjà changé de milieu. Ce cap ne peut créer
une seconde entrée air→eau, même owner0. `resolveSurface` exige ensemble :
entrée géométrique positive par face solide avant le candidat, entrée sous
HF locale, candidat toujours dans le bulk local et guide disponible. Le haut
ouvert et l'entrée par mur sec ne satisfont pas ce contrat. Le resolver
cherche alors une vraie sortie HF bornée avant l'opaque, ou conserve le
volume Beer sans interface. Aucune bande de rayon particulaire ni seuil de
luminosité n'est ajouté. Sans HF, SSFR autonome conserve son candidat.

Rouge avant correction : **`tmp_5888a7e0`, code 1**,
[surface-r30-boundary-red.json](surface-r30-boundary-red.json). Pour
`ro=(-150,120,0)`, `rd=normalize(1,-0.5,0)`, le mur est traversé à
`(-100,95,0)` sous H=100 ; le cap owner0 à `(-95,92.5,0)` restait une
interface visible alors que le rayon n'a aucune sortie HF dans le bac.
Le rayon montant depuis `(-150,50,0)` gardait à tort ce cap plutôt que la
sortie libre réelle `(-50,100,0)`. Les contrôles entrée sèche, première
surface supérieure et jet au-dessus passaient déjà.

Les essais radiométriques intermédiaires
`surface-r30-boundary-green*.json` sur cible isolée 1×1 ont montré une
continuation de diagnostic incohérente ; ils ne qualifient pas la radiance
ni un défaut Metal. Le voisinage fragment 129×129 avec lecture centrale
élimine cet artefact. Le garde debug est désormais indépendant du bloc
surface ; le matériau final rejeté conserve son parcours Beer.

### État final figé et acceptation ciblée

**Portly `tmp_83bc578d`, code 0** :
[surface-r30-final-green.json](surface-r30-final-green.json), puis QA 3D
[qa-surface-r30-after-final.json](qa-surface-r30-after-final.json).
**`tmp_0330ac0a`, code 0** : QA Eau + objets (Flex)
[qa-surface-r30-after-boundary-flex.json](qa-surface-r30-after-boundary-flex.json).
Le produit est figé pendant ces trois parcours finaux. Tous les contextes
Chromium sont fermés avant le signal FIN GPU à l'orchestrateur.

La sonde finale contient 50 contrôles de couverture final/masque/normales,
34 vrais producteurs, quatre filtres, les stencils et proxies compatibles,
HF affine oblique/horizontal, les contrôles sec/opaque/goutte/jet et SSFR
sans guide. Le cap rejeté et le candidat vide produisent exactement la même
radiance `(.08756114,.23469974,.30480036)` : différence **0**. La sortie libre
réelle choisit HF. L'invariance d'épaisseur guide seul et l'oracle indépendant
Fresnel/Beer restent verts, erreur maximale **3,48e-8**. Zéro erreur GPU.

Les deux QA couvrent chacune cinq angles (oblique, rasant, immergé, robinet,
rasant nocturne) × SSFR/hybride, trois vues par cas et quatre isolations
supplémentaires rasant SSFR. Pause, ticks physiques et caméra demeurent
identiques dans chacun des dix cas ; aucune erreur. Captures :
[3D finales](surface-r30-after-final-captures),
[Flex finales](surface-r30-after-boundary-flex-captures).
La comparaison avant/après est qualitative : les scènes ont été figées à
des temps physiques différents entre campagnes. L'arête inférieure du bulk
est maintenant continue et raccordée aux coins, et les calottes inférieures
festonnées ont disparu. Les reliefs et éclats supérieurs SSFR subsistent ;
la correction ciblée est acceptée, pas l'ensemble de B25-2/B25-3.

SHA shader final :
`0f1cb85ec881cd7291f53a25bcdb0e9773451207f434a4f19a6271330a256971`.
SHA producteurs/filtres :
`8ae9488488b459d0a79e74f2e3a34e1454b48af39f9028c15a7230625704bfb1`.
Les limites HF multi-racines/tangences, normale de champ voisin résolu,
GPU supplémentaires et p95 demeurent ouvertes. La validation CPU finale
est exécutée séparément par l'orchestrateur après FIN GPU.
