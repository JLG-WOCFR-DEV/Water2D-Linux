# Plan de rendu et d'interface — 30 septembre 2026

Objectif : un aquarium interactif cohérent de tous les côtés, pas une belle capture depuis un angle privilégié. Le [comparatif scientifique et concurrentiel](etat-art.md) fonde les choix ci-dessous. Ce plan est une déduction pour Water2D ; les techniques citées n'ont pas toutes été portées ni mesurées ici. Il prolonge AQ25/B25/RG26, conserve les contrats GPU du 27–28 septembre et ne rejoue aucun lot livré.

## Décision d'architecture

Le [complément de reconstruction 3D](RECONSTRUIRE-3D.md) précise la cible à long terme : conserver PBF comme référence pendant la migration, puis comparer une surface en espace monde au chemin SSFR/HF. Il détaille 27 domaines et les sources primaires pour la caméra, la sortie proche de l’eau, les interfaces, le verre et les secondaires. Le [prototype R31-a](../2026-10-01-optical-world-geometry/README.md) est maintenant livré dans un harnais isolé, avec preuve GPU de plusieurs intervalles liquides et snapshot PBF réel. Son intégration optique, la comparaison réelle SSFR/HF et l’extension à la population complète restent ouvertes ; garder les trois renderers pendant la stabilisation n’est pas la décision de reproduire leur montage actuel à l’identique.

Conserver PBF et les trois renderers durant la stabilisation. Un remplacement global par MPM, un ocean FFT ou un path tracer ne répond pas aux défauts reproduits. Réduire d'abord les divergences entre les chemins de rendu : un candidat de surface, une interface composée et un segment traversé dans l'eau sont trois données différentes.

Le monolithe `shade.ts` mélange aujourd'hui reconstruction, intersection, éclairage, optique, verre et écume. Extraire progressivement des modules WGSL partagés, avec une scène figée et un oracle indépendant avant chaque extraction. Ne pas déplacer tout le fichier en une seule fois : une extraction sans contrat reproduirait les mêmes incohérences ailleurs.

| Étape | Livrable concret | Critère de sortie | IA / rattachement |
| --- | --- | --- | --- |
| R30-1 | Résolution de surface commune : point, profondeur, normale géométrique orientée, source HF/SSFR/goutte, validité et propriétaire ; sélectionner avant les vues de diagnostic | Même couverture dans final/masque/normales ; quatre coins au repos et aux angles rasants ; aucune fusion à travers un solide | Astra contrat, Sol code ; B25-2/B25-3, RG26-1 |
| R30-2 | Segment volumique et interfaces séparés ; étendre le helper optique livré aux renderers HF/verre, inventorier toutes les scènes de transmission/réflexion | Snell/TIR pour caméra air/eau/externe sous la ligne, gouttes aériennes ; longueur Beer contrôlée, aucune double extinction ; mire et corps visibles au premier hit | Astra/Sol ; AQ25-0/1 |
| R30-3 | Intersections HF bornées : domaine, intervalle, première racine et résidu ; repli explicite si aucun hit fiable | Oracle géométrique CPU différent de l'algorithme GPU ; calme/agité/rasant ; pas d'étirement des profondeurs pour cacher une fissure | Astra/Sol ; RG26-1 |
| R30-4 | Matériau whitewater séparé : spray, mousse de surface, bulles ; éclairage, profondeur, âge et couverture définis ; prototype couche advectée subpixel + particules proches | Noir/blanc/soleil/ombre/nuit ; opacity bornée, émission liée au mouvement, mousse qui persiste et se dissipe ; bulles sous l'eau distinctes du spray | Astra contrat, Sol prototype ; AQ25-6/RG26-3/4 |
| R30-5 | Éclairage et caustiques consomment la surface choisie ; un spot avec occultation, énergie et exposition avant multi-lampes | Objet coupe réellement la caustique ; fond et objet reçoivent ; même scène gelée sans/avec lumière ; coûts fixes/écran/volume et pic d'allocation déclarés | Astra/Sol ; AQ25-2/RG26-2 |
| R30-6 | Interface de composition lumière et scène, branchée seulement aux API livrées | Parcours clavier, 320 px et zoom réel 200 % ; contrôle et conséquence visuelle compréhensibles ; sauvegarde et reset | Grok moyen, intégration Sol ; AQ25-5 |

**Suite R30 livrée le 30 septembre, périmètre ciblé :** sélection commune final/masque/normales, provenance de clip/support volumique conservée, normale brute issue du champ brut, proxies de courbure/écume sans mélange de propriétaires, rejet des calottes internes après entrée par paroi mouillée et vraie sortie HF. L'intersection HF est maintenant bornée et contrôlée par résidu ; aucun faux hit hors domaine ou sur guide sec. La lèvre inférieure festonnée et les raccords aux coins sont corrigés dans les captures finales 3D et Eau + objets (20 cas). Lint/build et 949 tests passent. [Contrat, sondes et limites](surface-fix-followup.md). R30-1 reste partiel pour contacts des corps et dérivée complète du champ résolu ; R30-3 reste partiel pour racines multiples/tangences et agitation étendue. Le modèle bulk/HF ne prouve pas une connectivité physique générale. R30-4 reste un chantier de matériau et de génération, malgré les corrections de composition/proxies.

L'ordre actif reste : socle GPU requis → surface/optique → caustiques → flottaison/assets → aquarium UI → effets/physique avancée. R30-4 peut commencer par un prototype de matériau borné, sans ouvrir simultanément une campagne physique. L'enrichissement final des effets suit cet ordre. Aucune campagne p95 n'est autorisée par ce plan ; le report existant reste en vigueur. Toutes les ressources nouvelles passent par les transactions d'allocation existantes, sans prétendre que les plafonds des cibles redimensionnables constituent une borne mémoire globale.

## Écume : correction et refactor distincts

Le correctif livré ici borne l'alpha des billboards : une densité optique devient `1-exp(-densité)`, et la couleur reste prémultipliée. Il ne crée ni génération physique nouvelle ni mousse de qualité cinéma.

Deux autres sources doivent être isolées avant remplacement : `abs(depthRaw-depthSm)` n'est pas une mesure d'aération ; la courbure écran n'est pas une crête physique. `cutPlaneFoam` peignait une bande sur toute la hauteur du mur ouvert : la sonde du 30 septembre confirme le défaut et le correctif limite maintenant cette bande à la surface locale. Ce terme reste une décoration de contact, sans émission dynamique. Conserver des vues séparées et une capture à état identique pour attribuer chaque liseré, puis faire consommer aux vrais secondaires les vitesses/contact déjà disponibles. Ne pas ajouter du bruit blanc pour masquer une mauvaise couverture.

Références de transfert : particules secondaires Ihmsen 2012 pour les catégories ; [documentation SideFX Whitewater](https://www.sidefx.com/docs/houdini/nodes/sop/whitewatersolver.html) pour classification/advection par rapport à la surface ; Path of Water 2023 et BPSDF 2025 pour l'apparence. BPSDF est un modèle de rendu de mousse avec transport multiple, pas une promesse de shader WebGPU temps réel. Les bulles immergées multi-échelles de 2025 sont un chantier de simulation supplémentaire.

## UX/UI et direction lumière

Audit fondé sur les captures utilisateur et l'atelier actuel, pas sur une étude auprès de personnes. L'application est un atelier de simulation : préserver les diagnostics et le contrôle expert, tout en donnant la priorité visuelle au bassin.

| Constat | Changement proposé | Vérification |
| --- | --- | --- |
| Deux barres longues donnent presque le même poids à chaque icône ; mode, outil et action sont peu différenciés | Grouper navigation/mode, outils de scène et transport ; action active identifiable ; libellés accessibles conservés | Comprendre mode/outils/pause au clavier et en compact sans tooltip indispensable |
| Le panneau Laboratoire expose une longue succession de sections ; réglages image/physique dispersés | Réglages globaux courts (qualité, ambiance, exposition), inspecteur de l'objet sélectionné, diagnostics avancés repliés | Trouver un contrôle lié à l'objet sans parcourir tout le panneau ; aucun contrôle déconnecté du moteur |
| L'inspecteur répétait l'explication de densité ; déplacement précis difficile | Doublon d'aide retiré dans cette passe. Suite : valeurs numériques accessibles position/taille/densité et reset local ; sélection claire | Ajustement précis clavier ; focus conservé lors d'une sélection ou fermeture |
| Le cadre très clair domine l'eau de jour ; la nuit rend eau, objets et structure difficilement séparables | Presets lumière avec key/fill lisibles, exposition maîtrisée ; matériau du cadre moins envahissant ; contre-jour sur surface et contours utiles | Comparaison même caméra/état/exposition ; objet immergé identifiable sans blanchir toute l'eau |
| Le placement des lumières est difficile à relier à son effet dans le bassin | Éditeur de lampe contextuel : source, direction/cône, puissance et couleur, aperçu de zone éclairée ; presets Jour doux, Spot, Nuit lisible | Lampe/ombre/caustique cohérentes ; manipulation depuis dessus et immersion |

Commencer par des presets composés à partir de contrôles existants ; les caustiques/lampe supplémentaires attendent R30-5. Ne pas présenter des sliders de moteur non livré. Grok peut préparer les libellés et le parcours, puis implémenter après validation d'API par Sol.

## Comparaison et preuves attendues

Une collection courte de scènes témoins : bassin calme et mire ; passage caméra air/eau ; flotteur à travers la fenêtre de Snell ; jet/impact contre obstacle ; quatre coins ; mousse éclairée/ombrée ; lampe occultée. Geler état physique, caméra et exposition avant comparaison. Rapporter séparément conformité optique, appréciation visuelle, stabilité temporelle et coût matériel. Une capture réussie ne qualifie ni la physique ni d'autres GPU.

La cible « état de l'art » exige ces preuves et des comparaisons reproductibles ; elle n'est pas acquise par les correctifs du 30 septembre. L'article et le concurrent les plus récents ne sont pas automatiquement les meilleurs pour un aquarium latéral, transparent et interactif.
