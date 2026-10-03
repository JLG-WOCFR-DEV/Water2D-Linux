# M5 — plan d’implémentation soumis à revue

3 octobre 2026, base `4a0beb182b86448f203e3f37dde43f171a73e36c`. [Contrat exécutable](../../contracts/ink-appearance-m5-2026-10-03.md). Préparation source/documentaire seulement ; aucune exécution, image ni livraison M5. Astra contrat/revue, Sol modules/shaders produit, root intégration/API/recette, oracle références indépendantes. Les anciens contrats et harnais M1–M4/R30/R31 restent figés.

## Décisions déjà prises

- M5 final montre une concentration intérieure advectée dans les vrais SSFR et hybride PBF3D. D=0 ; aucune simple teinte de surface acceptée.
- `A=Σwc`, `B=Σw`, normalisateur cubique centré S16/h28, Δ8 monde ; tous les vivants de CAP finale, index privé, jamais surfaceSelect comme source colorée.
- M5-G est un nouveau propriétaire produit. Bulk Biso0,5 et raccord obligatoire des proxies ellipsoïdaux réellement affichés, fusion sans double compte. Les gouttes isolées empêchent de fermer le jalon sur le seul bulk.
- Hits/normales/couverture eau inchangés et indépendants de c ; absorption sur chemins historiques explicités. Pas de nouvelle réfraction aux seules interfaces G, pas d’épaisseur écran certifiée.
- Profil initial SSFR/hybride uniquement, opaque analytique conforme, éclairage directionnel déclaré ; autres combinaisons refusées. Aucune extinction automatique d’option utilisateur.
- 32/64 Mio pour M4+M5, M4 conserve8/16. Un seul storage fragment libre ; champ en texture3D et paquet privé groupant le reste, ou étapes séparées chiffrées.
- Statuts par composante puis image ; repli local=partial. Critères de couverture produit99% pixels/poids et99,9% intérieur panache interdisent une réussite constituée de fallback.

## M5-A — API source, admissions et plan d’octets

Ajouter l’emprunt readonly sous lease explicite à Sim3D/M4 ; exposer identité complète et buffers finaux seulement à l’owner interne. Distinguer révision physique, géométrique, producteur et matière soumise. Construire un `resourcePlan` exact avec layouts, alignements, limites du device, ensemble ancien/candidat/stages/retirés. Aucun shader physique modifié.

API A actuelle : `InkSourceIdentity3D`/`InkRenderSource3D` et `inkFieldResourcePlan3D` ; ce dernier ne compte que le champ : `8V+4H+4CAP+32Ns+320+alignUp(128,alignment)`. Les proxies/couleur/statuts pixel sont un plan suivant, jamais une capacité implicitement disponible. Représentabilité des bornes et du pas Δ en f32 exigée avant création, même si les coordonnées JS sont finies.

Ajouter API développement d’apparence distincte de `__ink3D` matière : configuration, activation/désactivation, état, validation/capture. Les noms peuvent suivre les conventions existantes ; responsabilités fixées par contrat. État requested/effective/reason et identité d’image. Croissance/regrid/renderer switch prennent le même gate et préparent tous leurs candidats avant commit commun. Sans demande, chemin froid intégral.

Sortie A : tests unitaires significatifs de budget, refus sans effets, lease explicite, stale source, activation froide, croissance et teardown. Astra relit l’inventaire de bindings et d’octets avant allocations produit.

## M5-G — géométrie monde et champ produit

Créer modules séparés (noms proposés `inkField3d`, `inkGeometry3d`, owner GPU) avec index final exhaustif, nodal AB, census et flags. Aucun module R31 diagnostic importé. L’extraction des proxies reprend les équations actuelles SSFR, leur centre/rayon/G/sc/clips/dropScale et provenance ; partager des fonctions pures avec le producteur si nécessaire, sans changer leur résultat historique. Une correspondance manquante est un défaut, pas un prétexte pour utiliser des sphères simplifiées.

Implémenter le parcours cellule et les segments bulk avec racines complètes ; raccorder les ellipsoïdes et les portions HF réellement impliquées. Le flux d’intervalles doit éviter allocations massives par pixel et double comptage. L’index proxy doit couvrir les grands ellipsoïdes selon leur support réel, même s’il diffère de h : têtes/liens supplémentaires comptés, aucune recherche27cellules supposée suffisante sans borne.

Solides : visibilité nœud/porteur puis point/coins, coupures analytiques et convention commune. Normalisation, seuils, coordonnées du domaine, bits paramètres et budgets écrits aux JSON. Diagnostic indépendant pour support absent, demi-cellules au bord, proxy hors domaine et mauvaise provenance. Faire les mires multipoche/gouttes/cloison dès G, pas après une démo uniforme.

Deux admissions à vérifier dès cette étape : (1) le domaine inclut réellement le robinet (`boxMax.y+7*scale+83,64`) et son support, pas seulement le bac+h ; (2) un proxy affiché peut dépasser le rayon canonique h28. Le padding ne résout pas le second cas. Publier la fraction de volume/proxy sans B, et ne pas poursuivre vers une fausse clôture si le profil courant manque les critères. Une éventuelle extension de noyau de composition demande un amendement explicite/versionné et son ledger, tout en gardant séparée la géométrie bulk ; pas de remplacement par c du porteur.

Sortie G : oracles CPU f64 puis vraie GPU fullpopulation et source après growth, sous jobs root séquentiels. Cette étape seule est **champ/géométrie préparés**, jamais M5 livré. Les preuves historiques M4 restent acquises.

## M5-O — chemins et intégrales radiométriques

Refactorer les points de composition en conservant une branche eau inchangée : `sceneHitCol` doit exposer point/opaque/radiance avant sa Beer ; conserver la chaîne exacte à c=0. Décrire chaque terme du tableau contractuel par `producer + endpoint + contribution + segments camera/secondary/source`. Les constantes artistiques existantes restent dans leur composante, jamais promues en longueur monde.

Implémenter I/T avec la règle **§6a arrêtée** : Bernstein positifs des poids trilineaires, coefficients à intervalles f32 élargis, enveloppe des quatre ratios, DFS32 à8 192 nœuds par requête, sommes online pairwise, largeur T≤5e−4 et budget pixel131 072. Les tests prouvent enclosure des primitives puis des intégrales ; un accord nominal/doublé seul n’est pas accepté. Pour le terme distribué eau de `waterRadianceLinear`, intégrer l’effet de l’encre entre chaque source locale et l’œil ; un unique facteur appliqué après la composition eau est insuffisant.

La table **§6b est la décomposition de référence à coder** : receivers/SSR avec endpoint structuré, soleil et fill séparés, IBL/piédestaux en résidu local, trois chemins différents pour refraction/near-opaque/poke, sources localisées absorb/wrap/foam/crest, J eau distribué, dix sunShafts, six motes et une variation au pMid historique. Ces trois derniers effets ne sont pas refusés pour contourner la caméra immergée. Glass n’atténue pas une seconde fois colIn ; ses reflet/spec sont sources locales sur pane avec préfixe caméra limité à pane. Les caches ou records de chemin portent un identifiant pour empêcher le double compte entre préfixe et secondaire.

Admission initiale exécutable : vue finale SSFR/hybride, wCaustics0, lampN0, wwScale0 explicites et census WW aucun vivant potentiel, géométrie opaque conforme y compris les assets intégrés cadre/robinet via BVH. La whitewater post-tone actuelle ne peut être silencieusement ignorée ou multipliée par Beer en sRGB ; elle est refusée active avant son extension dédiée. Filmic/glow puis bloom écran restent leurs traitements historiques, oracle HDR séparé. Aucun setter de M5 ne change les préférences pour réussir l’admission. Relire les helpers et leur correspondance ligne à ligne avant gel O.

Ne pas absorber le ciel réfléchi externe ou la mousse avec une épaisseur fictive. L’intérieur en TIR a son trajet secondaire puis son trajet incident. Aucune profondeur optique perdue après hit rejeté. Pas de seconde Beer pour un segment déjà traité. Pour un trajet historique qui ne continue pas une interface nécessaire, statut unresolved explicite ; les seuils de couverture finale restent obligatoires.

Sortie O : constantes/affines, composition/réversibilité, source oblique, opaque/poche/ordre, immergé/réfracté/TIR et fautes rouges. Les oracles interrogent les mêmes fonctions shader que le renderer, par sorties f32 avant tone mapping. C=0 native bit exacte à état figé, plus petitc et invariance géométrique.

## M5-P — intégration dans l’application

Encoder après les positions et attributs finaux. Pauses/injections reconstituent une image sans temps mécanique ajouté ; camera seule n’invalide pas AB. Resize physique, objets, anisotropie/LOD et source matière invalident les dépendances correctes. Un changement de producteur est transactionnel. Le statut ne devient pas complet sur le simple submit.

Captures/API attendent le diagnostic de leur identité, réservent staging avec tout le ledger et réacquièrent une texture fraîche pour shade+copy synchrone. Pas de succès ancien après reset/map retenu/dispose/device.destroy, ni de rendu partiellement coloré annoncé complet. Les images partial/refused gardent leur statut ; la recette finale exige une couverture utile réelle.

Recette minimale : populations600/12k, SSFR/hybride, première couche claire et tache intérieure colorée, au moins deux positions de tache en profondeur à même quantité, deux poches dans les deux ordres, opaque entre/avant, source oblique, caméra externe/immergée, émission puis animation réelle. Capturer ensemble résultat couleur, support, composants/chemins et fractions de réussite. Source au-delà32k après croissance. Refus budget, configuration incompatible, resize, map retenu/reset, switch et fermeture. Pas de matrice élargie non demandée.

## Organisation des preuves et risques de clôture

Root seul lance Portly et les jobs, CPU/GPU séquentiels. Avant chaque gel : contrat, seuils, sources, harnais et manifeste d’allocations présents. Toute correction conserve son rouge et ses anciens hashes ; un complément ciblé ne réattribue pas une campagne longue. Aucune réduction de qualité/population/durée ou relaxation d’assertion destinée à masquer un coût ou une limite.

Les risques prioritaires sont : support de gouttes absent du bulk ; mismatch producer/proxy après LOD ou adhérence ; visibilité traversant un solide fin ; quadrature faussement convergée ; double Beer ; shaders dépassant huit storage ; accumulation des owners/stages pendant resize/capture ; diagnostic périmé donnant un faux complet. Les traiter avant embellissements.

**Avis prêt pour implémentation séquencée A puis G.** O possède désormais sa règle numérique et sa table concrète au §6a–b ; son branchement exige encore revue des helpers, du budget agrégé et des admissions/supports réels, puis P les preuves d’intégration. Cette frontière de revue n’autorise pas à réduire le résultat final : M5 reste ouvert tant que le panache volumique effectif des deux renderers, ses chemins qualifiés et son lifecycle ne sont pas démontrés dans les profils annoncés.
