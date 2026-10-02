# M2 — revue des sources et preuves numériques

2 octobre 2026. Relecture indépendante en lecture seule des sources produit, des tests et des harnais. Ce document **n'est pas une acceptation matérielle ou visuelle de M2**. Aucun runtime, test ou serveur lancé par cette revue ; contrat et harnais laissés inchangés. Référence : [contrat M2](../../contracts/ink-appearance-m2-2026-10-02.md).

## État des preuves au moment de cette revue

Le premier rapport matériel, Portly `tmp_7b746b5b`, est rouge : 21 des 22 cas passent ; `liquid-threshold-inclusive` perd 7,6999996 u de concentration intégrée, soit deux cellules de 5,5 u à c=0,7. Écart maximal T ≈0,092434, sans erreur page/GPU et avec sources inchangées. Les rouges ciblés du harnais discriminent leurs fautes. Ce rapport historique reste une preuve d'échec, pas un résultat à requalifier rétrospectivement.

Le correctif source remplace la somme des quatre poids par une interpolation bilinéaire en différences des mêmes A/B masqués. Elle préserve les constantes f32, notamment B=0,05, et les mêmes coefficients pour A/B. La référence CPU et les tolérances ne sont pas élargies pour rendre le GPU vert. Le nouveau [rapport GPU](gpu-result.json), Portly `tmp_02997a8b`, code 0, confirme **22/22 cas**, sources inchangées et aucune erreur page/GPU. Cette preuve numérique Apple Metal ne remplace pas l'exécution application CPU/GPU et ses captures natives.

La coordination confirme Portly `tmp_3dbb9d46`, code 0 : lint/build et **1 042 tests / 141 fichiers**, dont 31 ciblés M2, avant la dernière garde de capture désactivée. Après cette garde, `tmp_18c556a3`, code 0, valide lint/build et **32 tests ciblés** ; le total global n'est pas présenté comme rejoué. Node 24 a exécuté la validation dans une copie temporaire après l'erreur système `uv_cwd` sur le volume du projet. La preuve [software-copy-proof.json](software-copy-proof.json), renouvelée dans `tmp_02997a8b`, décrit l'égalité exacte de 410 fichiers, sans mismatch. Le SHA du renderer relu après la dernière garde correspond à cette preuve : `5ac4b8830f5dac73e21dce556f9075a0b1eb6b9a743320e2ae39170d1a4f07e3`. Cette revue n'assimile ni les doubles à une exécution GPU ni les dépassements de délai précédents à des défauts numériques.

## Producteur et optique

`Sim` fournit les porteurs réels par visite scalaire interne, `SimGPU` emprunte pv/alive/matière courants sous la réservation synchrone M1. `InkField2D` traite CAP et le masque vivant, construit une liste chaînée privée, et ne consomme ni renderPack ni index/statistiques physiques. La borne CAP détecte une corruption de liste ; aucune limite locale 40/64 ne sélectionne les porteurs.

Le champ monde A/B utilise h=26 et Δ=5,5 ; la tranche vaut 22 u par défaut. Les liens nœud/porteur puis point/coin sont rejetés à travers les solides. Le proxy B≥0,05 reste indépendant de c. Les écarts avec la géométrie écran sont diagnostiqués, sans extrapolation de concentration.

Le cache source est indexé par colonne pixel à son x monde exact et y nodaux, sans interpolation entre colonnes. Le fragment ajoute le segment partiel jusqu'à son y monde. La direction admise est azimut 270° et élévation 0° ; 90° pointerait vers la caméra et est refusé. Les intersections opaques sont analytiques. Les changements de visibilité des coins découpent le rapport affine A/B ; le double budget borne le parcours, il n'est pas une preuve de convergence de quadrature.

L'oracle est séparé des helpers produit : gather exhaustif f64, intersections et coupes propres, intégration Simpson adaptative du rapport, sources réellement arrondies f32 uploadées. Les mires analytiques remplacent A/B pour isoler l'optique, jamais I ou T. Les contrôles cache incluent des abscisses non nodales et des profondeurs partielles. Les fautes de composition sont un extrait arithmétique GPU annoncé comme tel ; elles ne remplacent pas les captures du fragment produit.

## Table des contributions relues

| Contribution dans shadeProgram | Traitement M2 |
| --- | --- |
| `underC*trans` et diffusion eau historique, somme intérieure L0 | `Tcam*(1−alpha*Vsource+alpha*Vsource*Tsource)`, alpha=g/(1+g) |
| Réflexion du ciel et spéculaire externes | Expressions historiques conservées après absorption intérieure |
| Bloom, rayons artistiques, glitter | Ajouts historiques conservés, aucun trajet coloré global qualifié |
| Écume et whitewater | Expressions historiques conservées, aucun facteur caméra fictif |
| Fond hors eau | Branche historique conservée |
| Opaque de la tranche | Branche objet sans couche d'encre, uniquement si champ admissible ; branche eau exacte quand c=0 partout |
| Lampes locales, GI, silhouettes des corps non représentées | Combinaisons M2 refusées |

Le résidu La reste artistique : Vsource=0 annule Ld, mais ne promet pas une ombre noire sur tout L0. La mire isole la contribution directe ; le produit ne revendique pas une radiométrie globale corrigée. La branche d'absorption se trouve avant reflets et ACES. À intégrales nulles, elle est sautée, sans réassociation du calcul eau historique. L'identité native off/on sur le même snapshot reste à vérifier dans la campagne application.

## Défauts de statut/cache corrigés dans les sources relues

- La largeur du cache est comparée au framebuffer avant emprunt/encodage M2. Une ancienne largeur après refus de resize n'est plus réutilisée. Les W/H/CAP physiques ont leur garde distincte ; le refus garde sa cause et rend l'eau complète.
- Chaque nouvelle image M2 devient pending ; une image n'est active qu'après diagnostic de son identité exacte. L'identité du staging effectivement copié évite qu'un appel coalescé certifie une image plus récente.
- Les refus support/unresolved sont persistants. Une ancienne lecture négative du même owner/epoch peut encore refuser ; une ancienne lecture positive ne peut pas réactiver une image remplacée. Le défaut n'est plus effacé par une nouvelle frame.
- Le fragment consulte les erreurs globales avant les branches d'encre et d'opaque. Les colonnes d'air hors domaine ne sont pas confondues avec une source liquide invalide ; les fautes fragment sont validées ensuite côté hôte.
- `settleInkFrame` attend le diagnostic pertinent et, si nécessaire, soumet le rendu eau complet avant capture/API. Le readback ne livre ni pending ni image encore en attente de fallback. La boucle rend dirty le refus tardif même en pause.
- Les captures gardent leur owner et invalident la livraison au disable/destroy ; le test de fermeture précède la tentative de réemprunter un Sim fermé.

Les tests ajoutés couvrent les transitions négatives, le cache de largeur périmée, l'identité exacte/coalescée, le retour au pipeline eau et l'invalidation de capture. Ce sont des preuves logicielles de lifecycle, pas une perte matérielle de device ni un OOM exercé.

## Ledger de capture : réserve levée

Le défaut relevé initialement est corrigé pour une capture avec apparence demandée : `withInkCapture` additionne désormais le résident M1 issu du token source initial, le champ courant et **tous les owners retirés encore vivants**, puis le staging PNG et la réserve snapshot calculée depuis la capacité de ce token. Un enable M2 initial refusé ne peut donc plus masquer le résident M1 derrière un état de renderer à zéro.

Les deux nouveaux tests refusent l'allocation du readback avant d'appeler la capture lorsque le cumul dépasse 32 Mio : owner retiré avec map diagnostique vivante, puis M1 après échec initial sans owner M2. La map n'est pas détruite pour forcer l'admission.

La dernière variante est corrigée : le retour direct après disable exige désormais à la fois `!requested`, aucun champ courant et une liste `_inkRetired` vide. Si un owner M2 survit, la capture passe par le token initial, la réservation et le ledger existants. Le nouveau test maintient un owner retiré de 21 Mio pendant sa map et demande un PNG de 12 Mio : le dépassement est refusé avant le callback de capture, sans détruire la map pour forcer l'admission. La garde et le test sont cohérents ; la réserve source est levée. Cette vérification logicielle du budget ne constitue pas une preuve d'OOM matériel.

## Avis borné

Les corrections de seuil, de largeur, de statut et du ledger, y compris après disable, sont cohérentes avec les défauts identifiés et le contrat. **Avis favorable sur les sources ; aucune réserve source bloquante restante identifiée après les relectures complémentaires ci-dessous.** Les preuves numériques GPU citées plus haut restent bornées à leurs sources exécutées ; le SHA du renderer cité est historique depuis les correctifs de capture et de report du resize. L'acceptation produit M2 exige encore la validation des dernières sources, la campagne application CPU/GPU et la lecture des captures natives. Les trajectoires GPU libres M1, le drainage naturel, les autres GPU, la diffusion, la 3D, les effets d'éclairage non qualifiés et la performance restent hors de cet avis.

## Complément : capture de texture native expirée

La campagne application `tmp_7d672ae1` a exposé une lecture de texture swapchain expirée après les attentes de validation. Ce rouge matériel n'est pas effacé par les preuves numériques précédentes. Le correctif relu introduit `captureFrameRgba` et `readGpuFrameRgba` : le staging prévu au ledger est alloué avant l'acquisition d'une texture fraîche ; seule la passe finale est redessinée, puis copiée dans le même encoder et soumise avant le premier `await`. Aucune texture résidente ni reconstruction du champ n'est ajoutée.

Le snapshot de la dernière shade retient son pipeline, ses bind groups, son owner et sa révision de champ, ses dimensions, les générations d'allocation/configuration et son numéro de soumission. Les contrôles avant encodage et après map refusent une identité remplacée, pending ou attendant le fallback. Une frame partielle ultérieure invalide également l'ancienne shade. Les deux chemins de capture produit passent par cette API après `settleInkFrame`. Les sept nouveaux tests sont discriminants sur la texture expirée, l'encre validée sans reconstruction, les invalidations et la frame partielle. Avis statique favorable ; ces doubles ne qualifient pas à eux seuls la durée de vie native.

## Complément : resize pendant le snapshot matière

La campagne application suivante `tmp_ad603c12` a passé les cas CPU 3 200/12 000 et l'identité eau c=0 du GPU 3 200, puis rencontré un état d'image périmé après injection. La cause confirmée est un resize différé qui emprunte M1 pendant son snapshot : `MaterialBusyError` était transformée en refus d'allocation persistant. Aucune erreur GPU/page n'était rapportée. Ce résultat partiel ne vaut pas acceptation de la matrice application.

Le correctif relu vérifie `gpuFramePending`, `sim.materialBusy` et `materialFlushPending` avant les mutations de dimensions. La boucle appelle `flushDeferredResize` même en pause ; cette fonction efface le report avant de programmer le timer, ce qui évite de le repousser à chaque rAF. Les drapeaux matière sont initialisés avant le scheduler. Un busy temporaire relance le report sans définir d'erreur fatale.

Dans `prepareInkAppearance`, l'emprunt source intervient après acquisition de la lease renderer et avant toute incrémentation de génération. Un `MaterialBusyError` confirmé par `materialBusy` remonte au scheduler sans allouer de candidat, changer l'admission ou retirer l'owner. Les deux tests ajoutés couvrent l'occupation initiale et celle survenue pendant l'attente de la lease. Si le resize physique a déjà réussi avant un busy rencontré dans cette préparation, `viewportDirty` est consommé : le retry reprend le renderer sans appliquer deux fois l'échelle physique. Les gardes dimensions/révision d'allocation interdisent la capture ou l'encodage avec un cache devenu incompatible entre-temps.

Relecture source favorable sur ce correctif, sans blocage, double échelle ou absence de reprise identifié. Aucun runtime lancé par cette revue ; seules les présentes notes sont modifiées.

## Preuves historiques après les correctifs de capture et de resize

Le journal [software-material-busy.txt](software-material-busy.txt) confirme `tmp_086425fe`, code 0 : lint/build et **53 tests / 6 fichiers** (M2 et capture). La preuve de copie de cette étape couvre **411 fichiers sans différence**. Les empreintes alors relues correspondent : renderer `40820eecbaa7106742815438b0695cf6fb9c6a4fb52d28dd56f539f0572599a8`, main `e844b4be5ea8ad39818a48bd33bfa0167bf2d920027868be7e79b4f2e5631094`, frameCapture `10f23db6bdc13947c64f1d25f751b256ca5fe5924848d31b85952a4ffec5645b`. Ces empreintes ne décrivent pas le correctif ultérieur de fermeture pendant la capture. La suite globale de 1 042 tests reste la preuve antérieure, pas un nouveau résultat après ces correctifs.

Le rapport numérique de cette étape, `tmp_0132c483`, code 0, confirme les **22 cas passants**, y compris seuil inclusif, cloisons fines, visibilité cercle/coins et gather 3 200/12 000. Les fautes exécutées du harnais discriminent leurs erreurs ; `sourcesUnchanged=true`, erreurs page/GPU vides. L'appareil reste Apple Metal, et ces preuves couvrent les kernels/cache et les compositions annoncées, sans remplacer le fragment natif de l'application.

La sonde application `snapshotResizeBusy` retient la résolution d'une vraie `mapAsync` M1 déjà terminée, pendant au moins 200 ms, et appelle le handler de resize réel à 100 ms. Elle contrôle la réservation M1 et l'owner conservé pendant cette fenêtre. Une réserve a été signalée sur sa première assertion de reprise : `renderAppFrame` après libération n'attendait pas explicitement le resize différé ; `effective=true` pouvait encore décrire l'ancien owner. Le complément ci-dessous décrit la sonde renforcée.

## Complément : fermeture pendant une lecture native

La campagne `tmp_8e0af995`, code 1, a passé les deux cas CPU et poursuivi le GPU 3 200 jusqu'au changement de mode, après les annulations reset/disable réussies. La destruction du device a fait rejeter la lecture avant le contrôle d'identité en sortie ; l'erreur livrée n'était donc pas l'annulation attendue. Cette campagne demeure partielle.

Le correctif relu contrôle désormais signal et identité également dans le chemin d'exception de `captureFrameRgba`. `withInkCapture` convertit aussi une fermeture ou une génération remplacée en `AbortError` avant de relancer l'erreur. Une erreur réelle de lecture avec identité intacte conserve sa valeur d'origine. Les quatre tests supplémentaires couvrent ces deux issues en apparence activée et désactivée. Avis source favorable, sans blocage identifié ; le résultat de la validation `tmp_80135baa` et la nouvelle campagne application restent à intégrer.

Le harnais renforcé attend une génération d'owner différente après libération du snapshot, puis une image admise, ce qui ferme la réserve sur la preuve de reprise. Le snapshot retenu ayant été copié avant cette reprise, il ne constitue pas à lui seul un readback physique post-resize ; les cas de resize séparés conservent leur rôle. `coloredPair` exige un effet RGB natif non nul sur un état matière/physique identique et sauvegarde les deux images. Le gate de changement de mode compte l'appel réel à `device.destroy` et attend `device.lost.reason='destroyed'` : destruction volontaire, pas perte spontanée qualifiée. Le retour à l'accueil remplace le document ; sa preuve porte sur l'invalidation de l'ancien handle et l'absence de succès ancien observé, avec `captureOutcomeObserved` explicite. Aucune annulation API n'est inférée lorsque l'ancien contexte ne livre pas d'issue.
