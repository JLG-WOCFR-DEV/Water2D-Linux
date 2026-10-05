# Paramètres — registre next

Généré par `npm run params:generate`. Vérification reproductible : `npm run params:check`.
Source unique : `src/next/params/index.ts` (métadonnées, validation, signals, URL, persistance, recherche et uniformes).
RF-11 est isolé : aucune de ces valeurs n'est envoyée au moteur historique.

90 déclarations : 80 réglages migrés et 8 valeurs internes de pipeline. Les 96 contrôles historiques sont couverts par 80 paramètres et 16 décisions de commande.
Les unités et bornes héritées sont des données de migration ; elles ne constituent pas une calibration SI du futur solveur (RF-15/RF-25). Un coefficient sans unité explicite reste sans unité. Les options/réglages historiques ne promettent pas leur présence dans le futur renderer.
La qualité automatique historique est verrouillée par capacité, désactivée par défaut ; elle n'autorise aucune adaptation de la physique aux FPS.

Les nombres finis sont bornés puis arrondis au pas depuis min. Une borne max hors pas donne le dernier pas admissible. Valeurs non finies, enums/bools/couleurs/vecteurs invalides : refus sans publication. Chaque application renvoie la valeur demandée, appliquée et un message FR/EN. Patch entier atomique ; mutation externe des vecteurs interdite.
Les couleurs sont #rrggbb, les vecteurs ont une longueur déclarée (2 à 16). Les types GPU dérivent des mêmes définitions ; les 8 champs RF-10 conservent ordre/type/disposition.

Persistance : clé `water2d.next.params`, paquet v1 `{version:1,values:{id:valeur}}` ; v0 `{version:0,values:{o_id:valeur}}` migre via la table ci-dessous. Versions futures, IDs inconnus, commandes ou valeurs internes : refus. Taille UTF-8 maximale 64 Kio. Aucun accès aux clés de bibliothèque/scènes historiques.
Les URLs utilisent `p.<id>` ; bools 0/1, vecteurs JSON. Doublons/paramètres inconnus sont refusés. Les flags non possédés (ex. mode, engine, scene) sont conservés ; les aliases migrés sont retirés lors de l'écriture canonique.

## Définitions

| ID | FR / EN | Type | Unité | Défaut appliqué | Domaine | Niveau | Owner | URL | Capacité |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| emitter.tapOn | Activer le robinet / Enable tap | bool | — | false | bool | simple | emitter | p.emitter.tapOn | — |
| quality.preset | Qualité visuelle / Visual quality | enum | — | "med" | low, med, high, ultra | simple | quality | p.quality.preset | — |
| quality.auto | Adapter automatiquement / Adapt automatically | bool | — | false | bool | debug | quality | p.quality.auto | legacy-quality-adaptation |
| quality.fps | Cadence cible / Target frame rate | enum | — | "30" | 30, 60 | debug | quality | p.quality.fps | — |
| lighting.ambiance3 | Ambiance / Ambiance | enum | — | "midi" | midi, nuit | simple | lighting | p.lighting.ambiance3 | — |
| audio.audioVol | Volume / Volume | number | % | 35 | 0…100; pas 5 | simple | audio | p.audio.audioVol | — |
| tank.water | Niveau d'eau / Water level | number | % | 100 | 10…100; pas 5 | simple | tank | p.tank.water | — |
| tank.box3 | Taille du bac 3D / 3D tank size | number | % | 100 | 70…220; pas 1 | lab | tank | p.tank.box3 | — |
| tank.tankW | Largeur / Width | number | % | 94 | 25…98; pas 1 | lab | tank | p.tank.tankW | — |
| tank.tankH | Hauteur / Height | number | % | 62 | 15…85; pas 1 | lab | tank | p.tank.tankH | — |
| tank.tankX | Centre X / Center X | number | % | 50 | 10…90; pas 1 | lab | tank | p.tank.tankX | — |
| tank.holeW | Largeur / Drain width | number | — | 0 | 0…260; pas 10 | lab | tank | p.tank.holeW | — |
| tank.holeX | Position / Drain position | number | % | 50 | 5…95; pas 1 | lab | tank | p.tank.holeX | — |
| render.liquidSurface | Surface continue (anti-boules) / Continuous surface | bool | — | true | bool | lab | render | p.render.liquidSurface | — |
| render.blur | Lissage champ — passes / Field smoothing passes | number | — | 4 | 0…6; pas 1 | lab | render | p.render.blur | — |
| debug.cf | Curvature flow / Curvature flow | number | — | 3 | 0…4; pas 1 | debug | debug | p.debug.cf | — |
| quality.res | Résolution interne / Internal resolution | number | % | 100 | 50…200; pas 10 | lab | quality | p.quality.res | — |
| quality.qual | Netteté / Sharpness | enum | — | "1.5" | 0.6, 1, 1.5, 2 | lab | quality | p.quality.qual | — |
| emitter.tapR | Débit / Flow rate | number | — | 240 | 20…800; pas 20 | lab | emitter | p.emitter.tapR | — |
| emitter.tapX | Position / Position | number | % | 30 | 5…95; pas 1 | lab | emitter | p.emitter.tapX | — |
| emitter.tapZ | Profondeur Z / Depth Z | number | % | 50 | 5…95; pas 1 | lab | emitter | p.emitter.tapZ | — |
| render.caustics | Caustiques / Caustics | number | — | 1 | 0…3; pas 0.1 | lab | render | p.render.caustics | — |
| render.bloom | Bloom / Bloom | number | — | 0.6 | 0…3; pas 0.1 | lab | render | p.render.bloom | — |
| render.refr | Réfraction / Refraction | number | — | 16 | 0…40; pas 1 | lab | render | p.render.refr | — |
| render.foamT | Écume — seuil / Foam threshold | number | — | 140 | 40…400; pas 10 | lab | render | p.render.foamT | — |
| render.foamG | Écume — intensité / Foam intensity | number | — | 0.85 | 0…1.5; pas 0.05 | lab | render | p.render.foamG | — |
| render.foamD | Écume en profondeur / Foam at depth | number | — | 0 | 0…1; pas 0.05 | lab | render | p.render.foamD | — |
| render.ww | Whitewater (spray/bulles) / Spray and bubbles | number | — | 1 | 0…2; pas 0.05 | lab | render | p.render.ww | — |
| render.scatt | GI 2D (rebond) / 2D indirect light | number | — | 1 | 0…2; pas 0.05 | lab | render | p.render.scatt | — |
| render.depthAbs | Absorption en profondeur / Depth absorption | number | — | 0.014 | 0…0.04; pas 0.001 | lab | render | p.render.depthAbs | — |
| render.renderer3d | Renderer / Renderer | enum | — | "hybrid" | hybrid, ssfr, billboard, heightfield | lab | render | p.render.renderer3d | — |
| render.ssfrSpec | Spéculaire / Specular | number | — | 1 | 0…3; pas 0.05 | lab | render | p.render.ssfrSpec | — |
| render.ssfrF | Reflets selon l’angle / Reflections by angle | number | — | 1 | 0…3; pas 0.05 | lab | render | p.render.ssfrF | — |
| render.ssfrBeer | Atténuation avec l’épaisseur / Attenuation by thickness | number | — | 1 | 0…3; pas 0.05 | lab | render | p.render.ssfrBeer | — |
| render.ssfrRefr | Réfraction / Refraction | number | — | 1 | 0…3; pas 0.05 | lab | render | p.render.ssfrRefr | — |
| render.ssfrAbs | Couleur du volume / Volume color | number | — | 1 | 0…3; pas 0.05 | lab | render | p.render.ssfrAbs | — |
| render.ssfrFoam | Écume de surface / Surface foam | number | — | 0.45 | 0…3; pas 0.05 | lab | render | p.render.ssfrFoam | — |
| render.ssfrTh | Épaisseur optique / Optical thickness | number | — | 1 | 0…3; pas 0.05 | lab | render | p.render.ssfrTh | — |
| render.ssfrSigR | Absorption — rouge / Red absorption | number | — | 0.008 | 0…0.08; pas 0.001 | lab | render | p.render.ssfrSigR | — |
| render.ssfrSigG | Absorption — vert / Green absorption | number | — | 0.004 | 0…0.08; pas 0.001 | lab | render | p.render.ssfrSigG | — |
| render.ssfrSigB | Absorption — bleu / Blue absorption | number | — | 0.002 | 0…0.08; pas 0.001 | lab | render | p.render.ssfrSigB | — |
| render.ssfrIor | Indice de réfraction / Index of refraction | number | — | 1.33 | 1.05…1.8; pas 0.01 | lab | render | p.render.ssfrIor | — |
| render.ssfrRadius | Rayon visuel de surface / Visual surface radius | number | — | 15 | 10…28; pas 0.5 | lab | render | p.render.ssfrRadius | — |
| render.ssfrRange | Tolérance de profondeur / Depth tolerance | number | — | 40 | 4…80; pas 1 | lab | render | p.render.ssfrRange | — |
| render.depthRadiusScale | Rayon du lissage de profondeur / Depth smoothing radius | number | — | 1 | 0.5…1; pas 0.05 | lab | render | p.render.depthRadiusScale | — |
| render.depthMaxRadiusPx | Rayon maximal du lissage / Maximum smoothing radius | number | px | 16 | 2…16; pas 1 | lab | render | p.render.depthMaxRadiusPx | — |
| render.thicknessBlur | Lissage de l’épaisseur / Thickness smoothing | number | — | 1 | 0…3; pas 1 | lab | render | p.render.thicknessBlur | — |
| render.taa3 | Stabilité temporelle / Temporal stability | number | — | 0.68 | 0…0.82; pas 0.02 | lab | render | p.render.taa3 | — |
| render.ssfrWall | Raccord eau/paroi / Water to wall connection | number | — | 0.45 | 0…1; pas 0.05 | lab | render | p.render.ssfrWall | — |
| lighting.sunAz3 | Azimut soleil / Sun azimuth | number | ° | 130 | 0…360; pas 5 | lab | lighting | p.lighting.sunAz3 | — |
| lighting.sunEl3 | Élévation soleil / Sun elevation | number | ° | 59 | 8…80; pas 1 | lab | lighting | p.lighting.sunEl3 | — |
| lighting.keyI3 | Clé (soleil) / Sun intensity | number | — | 1 | 0…2.5; pas 0.05 | lab | lighting | p.lighting.keyI3 | — |
| lighting.fillI3 | Fill studio / Studio fill | number | — | 0.4 | 0…2; pas 0.05 | lab | lighting | p.lighting.fillI3 | — |
| tank.cutaway | Bac fermé (sans cutaway) / Closed tank | bool | — | true | bool | lab | tank | p.tank.cutaway | — |
| lighting.lightModel | Modèle / Lighting model | enum | — | "classic" | classic, gi | lab | lighting | p.lighting.lightModel | — |
| lighting.giQual | Qualité GI / Indirect light quality | enum | — | "1" | 0, 1, 2 | lab | lighting | p.lighting.giQual | — |
| lighting.spec | Speculaire / Specular | number | — | 0.8 | 0…2; pas 0.05 | lab | lighting | p.lighting.spec | — |
| lighting.sun | Disque solaire / Sun disk | number | — | 0.6 | 0…2; pas 0.05 | lab | lighting | p.lighting.sun | — |
| lighting.glitter | Paillettes / Glitter | number | — | 0.25 | 0…2; pas 0.05 | lab | lighting | p.lighting.glitter | — |
| lighting.lightI | Soleil direct / Direct sunlight | number | — | 1 | 0…2.5; pas 0.05 | lab | lighting | p.lighting.lightI | — |
| lighting.skyI | Lumière du ciel / GI / Sky and indirect light | number | — | 1 | 0…3; pas 0.05 | lab | lighting | p.lighting.skyI | — |
| lighting.skyDay | Ambiance nuit ↔ jour / Night to day | number | — | 1 | 0…1; pas 0.05 | lab | lighting | p.lighting.skyDay | — |
| lighting.skyWarm | Température ciel / Sky warmth | number | — | 0 | -1…1; pas 0.05 | lab | lighting | p.lighting.skyWarm | — |
| lighting.spotI | Intensité lampes / Lamp intensity | number | — | 1 | 0…3; pas 0.05 | lab | lighting | p.lighting.spotI | — |
| lighting.lightAz | Azimut / Azimuth | number | ° | 240 | 0…360; pas 5 | lab | lighting | p.lighting.lightAz | — |
| lighting.lightEl | Élévation / Elevation | number | ° | 46 | 0…80; pas 1 | lab | lighting | p.lighting.lightEl | — |
| lighting.lightKind | Type / Light type | enum | — | "dir" | dir, point, spot | lab | lighting | p.lighting.lightKind | — |
| lighting.lightSolo | Seule source / Only light source | bool | — | false | bool | lab | lighting | p.lighting.lightSolo | — |
| lighting.spotCone | Ouverture du cône / Cone opening | number | ° | 32 | 10…75; pas 1 | debug | lighting | p.lighting.spotCone | — |
| render.iso | Seuil surface / Surface threshold | number | — | 1.05 | 0.6…2.4; pas 0.05 | lab | render | p.render.iso | — |
| render.ptR | Rayon du contour 2D / 2D outline radius | number | — | 18 | 14…40; pas 1 | lab | render | p.render.ptR | — |
| render.smth | Lissage bilatéral / Bilateral smoothing | number | — | 2 | 0.4…8; pas 0.2 | lab | render | p.render.smth | — |
| simulation.pcount | Particules / Particles | number | particles | 6000 | 400…100000; pas 200 | simple | simulation | p.simulation.pcount | — |
| simulation.sub | Sous-pas physique / Physics substeps | number | — | 2 | 1…4; pas 1 | lab | simulation | p.simulation.sub | — |
| simulation.coh | Cohésion / Cohesion | number | — | 45 | 0…120; pas 5 | lab | simulation | p.simulation.coh | — |
| simulation.grav | Gravité / Gravity | number | — | 1500 | 300…3000; pas 50 | lab | simulation | p.simulation.grav | — |
| tools.mR | Poussée — rayon / Push radius | number | — | 60 | 25…160; pas 5 | lab | tools | p.tools.mR | — |
| simulation.shapeK | Rigidité solide / Solid stiffness | number | — | 0.88 | 0.15…1; pas 0.01 | debug | simulation | p.simulation.shapeK | — |
| debug.solidPts | Sprites du cluster / Cluster sprites | bool | — | false | bool | debug | debug | p.debug.solidPts | — |
| debug.view | Vue debug / Debug view | enum | — | "liq" | liq, part, spd, press, vort, nbr | debug | debug | p.debug.view | — |
| scan.count | scan.count / scan.count | number | — | 0 | 0…4294967295; pas 1 | debug | gpu | interne | — |
| probe.scalar | probe.scalar / probe.scalar | number | — | 0 | -1000000…1000000; pas 1 | debug | gpu | interne | — |
| probe.pair | probe.pair / probe.pair | vec | — | [0,0] | -1000000…1000000; pas 1 | debug | gpu | interne | — |
| probe.triple | probe.triple / probe.triple | vec | — | [0,0,0] | -1000000…1000000; pas 1 | debug | gpu | interne | — |
| probe.integer | probe.integer / probe.integer | number | — | 0 | -2147483648…2147483647; pas 1 | debug | gpu | interne | — |
| probe.color | probe.color / probe.color | vec | — | [0,0,0,0] | -1000000…1000000; pas 1 | debug | gpu | interne | — |
| probe.matrix | probe.matrix / probe.matrix | vec | — | [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0] | -1000000…1000000; pas 1 | debug | gpu | interne | — |
| probe.count | probe.count / probe.count | number | — | 0 | 0…4294967295; pas 1 | debug | gpu | interne | — |
| prototype.brushRadius | Portée du geste / Gesture radius | number | m | 0.45 | 0.15…1.25; pas 0.05 | simple | ui-prototype | p.prototype.brushRadius | — |
| prototype.impulse | Intensité du geste / Gesture strength | number | m/s | 1 | 0.1…3; pas 0.1 | simple | ui-prototype | p.prototype.impulse | — |

## Défauts normalisés

Valeur source conservée dans l'inventaire. Le moteur historique reste inchangé.

| ID | Demandé dans index.html | Appliqué par next |
| --- | --- | --- |
| lighting.sunAz3 | 129 | 130 |
| lighting.fillI3 | 0.42 | 0.4 |
| tools.mR | 62 | 60 |

## Correspondance exhaustive des contrôles

Les commandes sont retirées du registre de paramètres persistants, puis reprises comme actions dans les lots indiqués. Elles restent fonctionnelles dans l'ancien moteur.

| Contrôle | Libellé historique | Décision | Cible / raison |
| --- | --- | --- | --- |
| o_pause | Pause | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_slow | Ralenti | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_step | Pas | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_tapOn | Activer le robinet | parameter | emitter.tapOn |
| o_resetWater | Réinitialiser l'eau | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_undo | Annuler | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_redo | Rétablir | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_exportScene | Exporter | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_importScene | Importer | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_library | Bibliothèque | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_capturePng | Capturer | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_resetAll | Réinitialiser les réglages graphiques | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_preset | Qualité visuelle | parameter | quality.preset |
| o_auto | Adapter automatiquement | parameter | quality.auto |
| o_fps | Cadence cible | parameter | quality.fps |
| o_ambiance3 | Ambiance | parameter | lighting.ambiance3 |
| o_audioVol | Volume | parameter | audio.audioVol |
| o_water | Niveau d'eau | parameter | tank.water |
| o_box3 | Taille du bac 3D | parameter | tank.box3 |
| o_tankW | Largeur | parameter | tank.tankW |
| o_tankH | Hauteur | parameter | tank.tankH |
| o_tankX | Centre X | parameter | tank.tankX |
| o_holeW | Largeur | parameter | tank.holeW |
| o_holeX | Position | parameter | tank.holeX |
| o_liquidSurface | Surface continue (anti-boules) | parameter | render.liquidSurface |
| o_blur | Lissage champ — passes | parameter | render.blur |
| o_cf | Curvature flow | parameter | debug.cf |
| o_res | Résolution interne | parameter | quality.res |
| o_qual | Netteté | parameter | quality.qual |
| o_tapR | Débit | parameter | emitter.tapR |
| o_tapX | Position | parameter | emitter.tapX |
| o_tapZ | Profondeur Z | parameter | emitter.tapZ |
| o_caustics | Caustiques | parameter | render.caustics |
| o_bloom | Bloom | parameter | render.bloom |
| o_refr | Réfraction | parameter | render.refr |
| o_foamT | Écume — seuil | parameter | render.foamT |
| o_foamG | Écume — intensité | parameter | render.foamG |
| o_foamD | Écume en profondeur | parameter | render.foamD |
| o_ww | Whitewater (spray/bulles) | parameter | render.ww |
| o_scatt | GI 2D (rebond) | parameter | render.scatt |
| o_depthAbs | Absorption en profondeur | parameter | render.depthAbs |
| o_renderer3d | Renderer | parameter | render.renderer3d |
| o_ssfrSpec | Spéculaire | parameter | render.ssfrSpec |
| o_ssfrF | Reflets selon l’angle | parameter | render.ssfrF |
| o_ssfrBeer | Atténuation avec l’épaisseur | parameter | render.ssfrBeer |
| o_ssfrRefr | Réfraction | parameter | render.ssfrRefr |
| o_ssfrAbs | Couleur du volume | parameter | render.ssfrAbs |
| o_ssfrFoam | Écume de surface | parameter | render.ssfrFoam |
| o_ssfrTh | Épaisseur optique | parameter | render.ssfrTh |
| o_ssfrSigR | Absorption — rouge | parameter | render.ssfrSigR |
| o_ssfrSigG | Absorption — vert | parameter | render.ssfrSigG |
| o_ssfrSigB | Absorption — bleu | parameter | render.ssfrSigB |
| o_ssfrIor | Indice de réfraction | parameter | render.ssfrIor |
| o_ssfrRadius | Rayon visuel de surface | parameter | render.ssfrRadius |
| o_ssfrRange | Tolérance de profondeur | parameter | render.ssfrRange |
| o_depthRadiusScale | Rayon du lissage de profondeur | parameter | render.depthRadiusScale |
| o_depthMaxRadiusPx | Rayon maximal du lissage | parameter | render.depthMaxRadiusPx |
| o_thicknessBlur | Lissage de l’épaisseur | parameter | render.thicknessBlur |
| o_taa3 | Stabilité temporelle | parameter | render.taa3 |
| o_ssfrWall | Raccord eau/paroi | parameter | render.ssfrWall |
| o_sunAz3 | Azimut soleil | parameter | lighting.sunAz3 |
| o_sunEl3 | Élévation soleil | parameter | lighting.sunEl3 |
| o_keyI3 | Clé (soleil) | parameter | lighting.keyI3 |
| o_fillI3 | Fill studio | parameter | lighting.fillI3 |
| o_cutaway | Bac fermé (sans cutaway) | parameter | tank.cutaway |
| o_lightModel | Modèle | parameter | lighting.lightModel |
| o_giQual | Qualité GI | parameter | lighting.giQual |
| o_spec | Speculaire | parameter | lighting.spec |
| o_sun | Disque solaire | parameter | lighting.sun |
| o_glitter | Paillettes | parameter | lighting.glitter |
| o_lightI | Soleil direct | parameter | lighting.lightI |
| o_skyI | Lumière du ciel / GI | parameter | lighting.skyI |
| o_skyDay | Ambiance nuit ↔ jour | parameter | lighting.skyDay |
| o_skyWarm | Température ciel | parameter | lighting.skyWarm |
| o_spotI | Intensité lampes | parameter | lighting.spotI |
| o_lightAz | Azimut | parameter | lighting.lightAz |
| o_lightEl | Élévation | parameter | lighting.lightEl |
| o_lightKind | Type | parameter | lighting.lightKind |
| o_lightSolo | Seule source | parameter | lighting.lightSolo |
| o_spotCone | Ouverture du cône | parameter | lighting.spotCone |
| o_iso | Seuil surface | parameter | render.iso |
| o_ptR | Rayon du contour 2D | parameter | render.ptR |
| o_smth | Lissage bilatéral | parameter | render.smth |
| o_pcount | Particules | parameter | simulation.pcount |
| o_sub | Sous-pas physique | parameter | simulation.sub |
| o_coh | Cohésion | parameter | simulation.coh |
| o_grav | Gravité | parameter | simulation.grav |
| o_mR | Poussée — rayon | parameter | tools.mR |
| o_shapeK | Rigidité solide | parameter | simulation.shapeK |
| o_solidPts | Sprites du cluster | parameter | debug.solidPts |
| o_view | Vue debug | parameter | debug.view |
| o_duck | Canard (D) | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_ball | Balle (B) | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_rocks | Rochers (O) | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_clearRocks | Effacer (C) | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |
| o_drain | Vidange (V) | command | Action, not persistent parameter; RF-42/RF-44/RF-49. |

## Flags historiques

Périmètre audité : parseurs boot, main 2D/3D, flags3d et ambiance, plus les flags de scène/capacité listés ici. Les flags marqués « unused by next » sont candidats à suppression RF-54 après G-SWITCH ; ils sont encore utilisés par l'ancien moteur, donc pas supprimés maintenant. Les options de harnais restent dans leurs outils.
Aliases renderer : waves/water→heightfield, compose→hybrid, particles→billboard ; ambiance night→nuit, day→midi ; tap vide→true ; cutaway vide/closed→true, open/0→false. Autres valeurs inconnues refusées. Aucun fallback silencieux.

| Flag | Décision | Cible |
| --- | --- | --- |
| pcount | parameter | simulation.pcount |
| preset | parameter | quality.preset |
| fps | parameter | quality.fps |
| renderer | parameter | render.renderer3d |
| ambiance | parameter | lighting.ambiance3 |
| tap | parameter | emitter.tapOn |
| cutaway | parameter | tank.cutaway |
| mode | scene/command | RF-14/RF-41/RF-44/RF-54 |
| experience | scene/command | RF-14/RF-41/RF-44/RF-54 |
| scene | scene/command | RF-14/RF-41/RF-44/RF-54 |
| cameraangle | scene/command | RF-14/RF-41/RF-44/RF-54 |
| zoom | scene/command | RF-14/RF-41/RF-44/RF-54 |
| zx | scene/command | RF-14/RF-41/RF-44/RF-54 |
| zy | scene/command | RF-14/RF-41/RF-44/RF-54 |
| duck | scene/command | RF-14/RF-41/RF-44/RF-54 |
| ball | scene/command | RF-14/RF-41/RF-44/RF-54 |
| rock | scene/command | RF-14/RF-41/RF-44/RF-54 |
| drain | scene/command | RF-14/RF-41/RF-44/RF-54 |
| opencutaway | scene/command | RF-14/RF-41/RF-44/RF-54 |
| selftest | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| visualsequence | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| resize | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| gpulongrun | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| gputraction | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| rendererswitch | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| visible | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| heightfieldclose | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| ssfrview | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| bisect | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| steps | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| warmup | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| heightfieldlatebody | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| benchmark | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| prof | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| debug | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| debuggpu | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| force | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| cpu | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| subgroups | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| passiveInk | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| passiveInkRender | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| passiveInk3d | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| passiveInkRender3d | development/capability | RF-12/RF-13/RF-54; frozen legacy ink |
| renderstride | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| rhoscale | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| iterations | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| ipbf | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| ipbfinterior | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| ipbfnodamping | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| fast | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| ssfrfull | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| pingpongjacobi | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| legacyjacobiapply | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| adaptiveiters | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| heightfieldimpact | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| novort | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| nocoh | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| vort | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
| legacy2dpasses | unused by next | RF-54: remove after G-SWITCH; retained in legacy until then |
