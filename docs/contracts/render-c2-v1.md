# C2 — qualification eau et contact v1

8 septembre 2026, Codex / Astra / effort recommandé xhigh. Écrit à partir de la baseline C0 et avant correction C2.

Référence : production, Chromium headed, Apple/metal-3, 1280×720 DPR 1, `preset=med&pcount=6000`, seed xorshift `0x20260904`, selftest 120 après chauffe 60, un canard ou une balle distincts. Le mouvement injecte vx=80 unités/s puis avance 30 ticks via le hook produit. Les captures suivantes avancent exactement un tick ; aucune simulation pendant les vues complémentaires. Les sorties conservent pose GPU, temps et niveau de surface. La seed commune n'est pas à elle seule une preuve de replay bit-identique entre plateformes.

Comparaison SSFR/hybride ; heightfield reste témoin spécifique. Les vues nommées existantes close/far/outside/underwater conservent leur pose ; medium : yaw 0,56, pitch −0,23, distance 640, cible [0,105,−18] ; grazing : yaw 0,56, pitch −0,055, distance 600, même cible. Ces deux poses sont ajoutées en C2 sans modifier les anciennes. Close : yaw 0,56, pitch −0,23, distance 360, cible [0,105,−18]. Les angles ne doivent pas être renommés pour obtenir une case verte.

Deux preuves distinctes :

- **Continuité écran R4b existante** : luminance ≥0,18, couverture des colonnes ≥95 %, composante connectée principale ≥95 %, au moins 6 px de portée et 12 pixels. Chaque image native est évaluée, tout le canvas. Ce détecteur ne prouve ni rappel ni précision géométriques.
- **Oracle géométrique R4a** : rappel et précision ≥95 %, tube 1,5 pixel natif, mesh GLB/sphère indépendants, surface plane contrôlée et occultation explicitement fournie. Le contrat du 6 septembre reste inchangé. Il ne qualifie pas la surface SSFR non plane. Une comparaison au champ non plan doit définir sa propre référence avant toute déclaration de précision.

Critères visuels : pas de fragments décollés du contact, double nappe ou absorption double ; conservation des petites gouttes ; cohérence objet/eau/paroi depuis l'air et l'immersion. Observer final, profondeur brute/filtrée et sources du contact sur le même état. Pause/caméra/resize/switch ne doivent pas afficher un historique devenu incohérent. Zéro NaN/erreur GPU. Un résultat numérique de continuité vert ne remplace pas l'inspection finale.

Baseline close : 8 scènes × 8 images = 64 ; 8 images en échec, toutes canard initialement au repos (4 SSFR + 4 hybride). Capture finale et `bodyContactSources` montrent des fragments portés par le matériau du corps ; la composante principale de la première image vaut 94,89 %. Balle et canard après vitesse initiale passent cette campagne courte. Les 56 autres images ne constituent pas une qualification générale.

Hypothèses classées avant patch : (1) fallback plan de `bodyScreenContact` allumant une bande sans profondeur d'eau valide ; (2) franchissement fabriqué par un voisin hors domaine ou silhouette ; (3) différence mesh visible / proxy SDF. Tester une variable à la fois et conserver chaque essai négatif. Ne pas augmenter 1,5 px, réduire les seuils ou recadrer selon le candidat.

Archives locales : `benchmarks/2026-09-08-c2`. Les rapports retenus et limites doivent être copiés dans `docs/reviews` avant H1. C2 reste ouvert tant que la grille acceptée et les cas hors contrat ne sont pas explicitement publiés.

## Extension de l’instrument, avant lecture du candidat

Le retrait du fallback n’a changé aucun masque : hypothèse 1 rejetée, patch retiré. Des rayons CPU sur le GLB placent les fragments à y=100,9…103,2 autour de la surface médiane 102,27 ; une simple composante connexe n’est donc pas une preuve de contact erroné sur ce corps concave.

L’oracle écran additionnel trace le zéro projeté de `profondeur eau reconstruite − profondeur du premier mesh visible`. La profondeur de l’eau est une entrée du rendu, pas le masque candidat. Reconstruction bilatérale documentée du champ entrée, rayons CPU sur le GLB épinglé (sphère analytique pour la balle), grille 0,5 px puis racines bisectées ; longueurs écran pondérées et échantillons ≤0,3 px. Toute selle ambiguë reste indéterminée. L’évaluation du candidat conserve 95 % de rappel et précision, 1,5 px, canvas entier, sans ROI choisi par le masque. Les composantes visibles disjointes sont admises parce que la référence les définit. L’ancien score de connexité reste publié séparément et n’est pas abaissé.

Périmètre exact : contact projeté du mesh visible avec le champ de profondeur frontale du renderer, auto-occultation du corps. Cela ne prouve ni l’exactitude physique du champ d’eau, ni l’intersection monde d’une surface agitée, ni les occultations externes du bassin. Les terminaisons sur silhouette sont limitées aux arêtes où deux rayons touchent le corps. Avant candidat : deux cercles analytiques disjoints, longueurs connues, masques exact/vide/blanc/translaté/épais, cas ambigu et absent. Une réussite de ces témoins valide seulement l’instrument dans ce périmètre.

## Gate écran utilisé pour l'extension de grille

La référence analytique complète sphère/plan a révélé une troncature aux tangences : raffinement des cellules de silhouette jusqu'à 1/32 px, sans lecture du candidat. La précision utilise la distance exacte aux segments de référence pour éviter les trous entre disques d'échantillonnage ; le tube reste **1,5 pixel**, sans epsilon ajouté. La mesure R4a historique est inchangée. Les quatre tests de l'oracle passent, y compris la reconstruction depuis une profondeur plane quantifiée float16.

Le shader candidat remplace l'interpolation des amplitudes de profondeur par une localisation du franchissement en écran (six bissections), puis applique la même largeur de contact. Le rejet tangent, non conservateur près des silhouettes concaves, est supprimé au profit du premier hit mesh. Sur le témoin close canard : rappel 98,30 %, précision 98,86 %, aucun segment indéterminé. Le score connexe passe de 94,89 à 82,67 % : il n'est pas adapté à ce contour visible concave, ce que les portions séparées de la référence permettent de vérifier.

Pour les campagnes lancées explicitement avec `--screen-contact-oracle`, le verdict repose donc sur l'oracle écran, **pas sur une baisse du seuil de connexité**. Le score historique reste dans chaque image et dans `failedConnectivitySamples`. Les anciens runners sans cette option conservent leur ancien verdict. La grille suivante fixe 24 cas : SSFR/hybride × close/medium/grazing × canard/balle × repos/vx=80, trois images consécutives par cas. Une seule image hors 95 %/95 % garde le cas rouge. Les preuves de monde non plan, d'occultations externes et d'immersion restent distinctes.

## Cohérence hybride

La première grille de 72 images a 70 images qualifiées ; deux sont indéterminées dans une cellule de 0,5 px (balle mobile close, dans chaque renderer), avec rappel 99,98 % et précision 100 %. Ces cellules ne sont pas déclarées réussies. La version 1.1 de l'oracle raffine les cellules à quatre croisements en rééchantillonnant le champ réel, et conserve comme indéterminée une vraie selle de valeur zéro. Le témoin négatif de selle reste rouge.

Une seconde incohérence a été identifiée par lecture du chemin hybride : son matériau de corps utilisait la profondeur SSFR, alors que l'eau calme visible utilise la nappe. Le candidat `contactWaterDepth` adopte la même sélection nappe/gouttes aériennes que la composition. Pour ce candidat hybride, la référence évalue directement `y(mesh visible) − hauteur bilinéaire de la nappe` : elle ne recopie pas les trois itérations du raycast GPU pour calculer le contact calme. La profondeur SSFR reste le repli pour une goutte clairement aérienne. Le témoin sphère/plan impose une profondeur SSFR volontairement différente pour vérifier cette séparation. La première grille est donc une baseline du contact SSFR et de l'ancien contact hybride, pas une qualification de la nouvelle cohérence hybride.
