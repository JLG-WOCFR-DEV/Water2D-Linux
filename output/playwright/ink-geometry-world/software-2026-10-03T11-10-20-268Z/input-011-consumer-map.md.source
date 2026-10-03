# G monde — inventaire de raccord vers le panache

3 octobre 2026, départ `df4cb84`. Lecture des sources courantes après N1 ; aucune nouvelle exécution ni qualification G/O. Cette carte accompagne le nouveau contrat G et ne modifie pas les contrats ou preuves historiques.

## Proxies publiés et sens des frontières

`InkProxyGpu3D` construit déjà, dans le même encoder que la frame réelle, un paquet de 256+80CAP octets. Chaque instance conserve centre f32 après smooth/adhérence, sc, G symétrique, isolation, extents issus de l’inverse historique, code/poids/flags et slot/pi. Les compteurs couvrent CAP entière : candidats, absents, invalides et hors draw. La matière reste issue de tous les porteurs vivants canoniques, distincts de cette sélection géométrique.

Le borrow `withDescriptors` fournit le buffer et la publication courante synchronement ; il interdit await, réentrée, destruction et encode simultanés. Il n’expose pas encore un volume liquide ni un query monde. L’identité, le latch de faute, les bind ranges, le draw et le guide doivent être repris par le futur owner et revalidés après chaque attente. Un succès diagnostique ancien ne suffit pas.

Le producteur ellipsoïdal intersecte q=|G·sc·(x−centre)|²=1. Le front exige une racine positive ≥0,002, puis peut substituer une face du bac lorsque la racine n’est pas dans la boîte ; ce cap accepte q≤1,08. Le back prend min(racine far, sortie boîte), avec le même test q≤1,08. La boîte est étendue en y de lip seulement si le centre est à distance XZ strictement inférieure à22 du robinet déclaré Sph.bmin.w/bmax.w.

**Ces deux programmes ne sont pas une définition unique de volume fermé.** Le cap q entre1 et1,08 et le support dense owner2 requièrent un rôle déclaré. Owner1 désigne un clip aux faces x/z/fond avec une bande0,01 ; owner0 peut aussi accompagner le clip supérieur ouvert. Le future composant de volumes q≤1 avec clips mathématiques ne doit donc pas être présenté comme une certification de tous les points front N1. Ces points sont ceux du nouveau pipeline observé, sans rayon historique ou provenance postfiltre acquise.

Le producteur historique `sphBox` remplace les petites directions par un inverse borné1e−6 avec sign(rd+1e−9). Un query mathématique doit déclarer son propre traitement des directions nulles et le raccord de convention ; il ne peut appeler cette approximation et annoncer une intersection exacte de toutes les directions. La couverture raster est en outre bornée par le billboard et le clip homogène : un volume monde publié n’est pas un census de fragments invoqués.

## Terminaison opaque et visibilité nécessaires

`shade.ts::sceneHitCol` compare bodies via `bodySurfaceWorld`, rochers sphériques, fond et quatre parois analytiques, puis `sceneAssetSurface`. Les corps et meshes non certifiés doivent conserver leur refus explicite. Le fond et les parois sont testés dans les branches `inWater` et possèdent leurs domaines y/xz réels : une boîte pleine opaque englobant tout le liquide serait une mauvaise substitution. `applyGlass` est un overlay transparent dont le domaine est exclu du liquide ; sa présence n’autorise pas un arrêt opaque universel.

Les assets intégrés robinet et cadre sont dans `SceneAsset3D` (`tapAsset3d.ts`). Le BVH visible emploie des nœuds32 B, triangles128 B, paramètres96 B. Robinet : rotation XZ et scale unique ; cadre : translation et scale par axe. Les plages exactes viennent de l’atlas packé. La traversée courante est stackless et les triangles sont traités double face ; les normales et matériaux interpolés n’interviennent pas dans le prédicat de visibilité.

Ces buffers sont privés, leurs usages ne comprennent pas COPY_SRC, et le layout visible expose les storage au fragment seulement. Une future visibilité compute doit obtenir un borrow readonly explicite, sa révision des transforms/plages, et préparer son propre layout compute. Aucune lecture du BG opaque ne découvre ces buffers, aucun readback hôte par frame ni ajout gratuit de COPY_SRC ne sont présumés. L’emprunt conserve les ressources de l’atlas dans leur périmètre historique ; chaque nouvel index ou paquet G reste compté.

Le helper de triangle visible utilise ses seuils artistiques et saute les intersections proches de t=0. Les liens nœud→porteur et point→coin de M5 ont la convention symétrique epsilonWorld=1e−4 et bord opaque : il faut un prédicat distinct certifié utilisant **les mêmes triangles/transforms**, sans réutiliser les seuils visibles comme certificat de toutes les cloisons minces. Le premier opaque termine le trajet et conserve l’intégrale accumulée avant lui.

Le champ actuel ne contient que des solides AABB/sphère déclarés dans son plan ; `solids=[]` ne certifie pas les actifs de la scène. Les deux masques nodal et point→coins doivent être raccordés à la visibilité monde avant une image complète. Une union de proxies seule, même exhaustive, ne résout ni ce masque ni les racines bulk Biso0,5/HF nécessaires.

## Interface vers O et responsabilités du prochain diff

G fournit un paquet privé et des helpers shader pour des origines/directions/tMax explicitement données : intervalles ordonnés disjoints, endpoints/provenance, statuts composant et raisons. Il doit conserver l’air entre proxies et ne pas compter deux fois leurs recouvrements. La construction GPU de l’index est exhaustive dans le draw actuel, indépendante de c ; aucune copie de descripteurs côté hôte par frame. Index de caméra/LOD et champ de concentration monde gardent leurs révisions distinctes.

Le consommateur O devra appeler ce query sur ses chemins historiques réellement produits et terminer chacun au receiver ou bord de domaine déclaré. Il ne déduira pas un rayon natif depuis le seul hit N1, ne prendra pas le MAX back comme liste de poches et ne fabriquera pas une nouvelle Snell aux interfaces de l’index. Les statuts du seul composant proxy restent séparés de bulk/HF/opaques/support et de l’image M5 finale.

Les preuves attendues de cette brique sont des comparaisons de vrai paquet courant et query GPU face à une référence exhaustive indépendante, avec gouttes séparées, recouvrements, clips, inside, tangences et refus de budgets. Les futurs branchements bulk/HF, visibilité monde, champ de composition et Beer restent des dépendances explicites, avant l’injection intérieure visible dans les deux renderers. Aucun autre scope, population ou campagne historique n’est réattribué à cette carte.
