# C1 — correspondance des contrôles v1

Ajout C3 après l'inventaire initial des 119 contrôles : `o_fps`, « Cadence cible », domaine `QualityIntent`, groupe Performance puis Qualité dans G2, choix 30/60 en 3D seulement. La modification n'avance pas la physique en pause. Persistance existante et priorité URL `fps`. Présentation effective via `__quality()` ; voir [quality-c3-v1.md](quality-c3-v1.md). `qualityStatus` est un texte en lecture seule, sans annonce live des fps.

Inventaire de `index.html` au 8 septembre 2026. Bornes HTML indicatives : le binding runtime du mode et les limites de l’adaptateur sont autoritaires (notamment blur 3D 0–4, vorticité/cohésion 3D, capacité). Les libellés renommés ci-dessous sont définitifs ; les autres conservent leur texte actuel. Unités, migration et resets : [contrat UI](ui-settings-v1.md).

| ID / attribut conservé | Libellé | Propriétaire | Emplacement | Effet / bornes HTML |
| --- | --- | --- | --- | --- |
| `boot2d` | Ouvrir la 2D | `ExperiencePreset` | Accueil / barre Expérience | Lancement explicite du mode et cycle de vie GPU |
| `boot3d` | Ouvrir le bassin | `ExperiencePreset` | Accueil / barre Expérience | Lancement explicite du mode et cycle de vie GPU |
| `bootflex` | Ouvrir Eau + objets | `ExperiencePreset` | Accueil / barre Expérience | Lancement explicite du mode et cycle de vie GPU |
| `inspToggle` | Replier le menu Objets | `ViewState` | Inspecteur | Sélection ou repli, sans changer la scène |
| `insp_pick` | Objets de la scène | `ViewState` | Inspecteur | Sélection ou repli, sans changer la scène |
| `insp_kind` | Type | `SceneObject` | Inspecteur / Lumière | Modifie la lampe sélectionnée |
| `insp_int` | Intensité 1.00 | `SceneObject` | Inspecteur / Lumière | Modifie la lampe sélectionnée ; 0…3, pas 0.05 |
| `insp_col` | Couleur | `SceneObject` | Inspecteur / Lumière | Modifie la lampe sélectionnée |
| `insp_dir` | Direction 90° | `SceneObject` | Inspecteur / Lumière | Modifie la lampe sélectionnée ; 0…360, pas 1 |
| `insp_cone` | Ouverture 32° | `SceneObject` | Inspecteur / Lumière | Modifie la lampe sélectionnée ; 10…75, pas 1 |
| `insp_ratio` | Densité 0.68 | `SceneObject` | Inspecteur / Objet | Densité relative ; HTML 2D 0.35…1.15 ; 3D/flex min runtime 0,34 (canard nominal). Taille n’écrit pas ce champ. Voir [inspector-ratio-a17-1a-v1](inspector-ratio-a17-1a-v1.md) |
| `insp_size` | Taille 30 | `SceneObject` | Inspecteur / Objet | Densité relative ou taille, effet physique ; 10…56, pas 1 |
| `insp_tapOn` | Activer le robinet | `SimulationSettings temporaire` | Barre / Inspecteur Robinet | Même état ouvert, non persisté |
| `insp_del` | Supprimer (Suppr) | `SceneObject` | Inspecteur | Supprime la sélection et actualise la liste |
| `lamp-handle` | Orienter la lampe | `SceneObject` | Inspecteur / Lumière | Modifie la lampe sélectionnée |
| `mode2d` | 2D | `ExperiencePreset` | Accueil / barre Expérience | Lancement explicite du mode et cycle de vie GPU |
| `mode3d` | Bassin 3D | `ExperiencePreset` | Accueil / barre Expérience | Lancement explicite du mode et cycle de vie GPU |
| `modeflex` | Eau + objets | `ExperiencePreset` | Accueil / barre Expérience | Lancement explicite du mode et cycle de vie GPU |
| `camOrbit` | Orbite | `ViewState` | Barre / Caméra | Orbite/Nager préserve la pose hors de l’eau ; Recentrer cadre le bassin |
| `camSwim` | Nager | `ViewState` | Barre / Caméra | Sous la nappe : regard vers la fenêtre (O3) sans téléporter l’œil |
| `camRecenter` | Recentrer | `ViewState` | Barre / Caméra | Hors de l’eau : cadre le bac ; immergé : lit la fenêtre, reste en nage |
| `o_pause` | Pause | `RuntimeStatus` | Barre / Lecture | Pause/Reprendre ; désactivé après panne |
| `o_resetWater` | Réinitialiser l’eau | `SimulationSettings` | Barre / Lecture | Réinitialise l’eau, conserve pause/caméra/rendu |
| `data-tool=select` | Sélectionner ou inspecter | `ViewState` | Barre / Ajouter | Active l’outil de placement/action select |
| `data-tool=interact` | Agiter l'eau | `ViewState` | Barre / Ajouter | Active l’outil de placement/action interact |
| `data-tool=light` | Placer une lumière | `ViewState` | Barre / Ajouter | Active l’outil de placement/action light |
| `data-tool=pour` | Verser de l'eau | `ViewState` | Barre / Ajouter | Active l’outil de placement/action pour |
| `data-tool=rock` | Poser un rocher | `ViewState` | Barre / Ajouter | Active l’outil de placement/action rock |
| `data-tool=duck` | Poser un canard | `ViewState` | Barre / Ajouter | Active l’outil de placement/action duck |
| `data-tool=ball` | Poser une balle | `ViewState` | Barre / Ajouter | Active l’outil de placement/action ball |
| `data-tool=erase` | Effacer un objet | `ViewState` | Barre / Ajouter | Active l’outil de placement/action erase |
| `lightOn` | ON | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode |
| `lightOff` | OFF | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode |
| `retryLoad` | Réessayer | `RuntimeStatus` | Erreur | Nouveau device et première image achevée |
| `panelToggle` | Réglages | `ViewState` | Réglages | Ouvre, replie ou change l’exposition, zéro effet physique |
| `o_resetAll` | Réinitialiser les réglages graphiques | `RenderSettings + QualityIntent` | Réglages | Reset graphique uniquement, pas de traversée aveugle de pbody |
| `o_preset` | Qualité visuelle | `QualityIntent` | Simple Qualité / Laboratoire Reconstruction | Rendu seul via C3 ; demande distincte de qualité effective |
| `uiSimple` | Simple | `ViewState` | Réglages | Ouvre, replie ou change l’exposition, zéro effet physique |
| `uiExpert` | Laboratoire | `ViewState` | Réglages | Ouvre, replie ou change l’exposition, zéro effet physique |
| `o_pcount` | Particules | `SimulationSettings` | Laboratoire / Physique | Paramètres physiques, jamais pilotés par qualité visuelle ; 400…100000, pas 200 |
| `o_auto` | Adapter automatiquement | `QualityIntent` | Simple Qualité / Laboratoire Reconstruction | Rendu seul via C3 ; demande distincte de qualité effective |
| `o_sub` | Sous-pas physique | `SimulationSettings` | Laboratoire / Physique | Paramètres physiques, jamais pilotés par qualité visuelle ; 1…4, pas 1 |
| `o_blur` | Lissage champ — passes | `QualityIntent` | Simple Qualité / Laboratoire Reconstruction | Rendu seul via C3 ; demande distincte de qualité effective ; 0…6, pas 1 |
| `o_cf` | Curvature flow | `QualityIntent` | Simple Qualité / Laboratoire Reconstruction | Rendu seul via C3 ; demande distincte de qualité effective ; 0…4, pas 1 |
| `o_res` | Résolution interne | `QualityIntent` | Simple Qualité / Laboratoire Reconstruction | Rendu seul via C3 ; demande distincte de qualité effective ; 50…200, pas 10 |
| `o_qual` | Netteté | `QualityIntent` | Simple Qualité / Laboratoire Reconstruction | Rendu seul via C3 ; demande distincte de qualité effective |
| `o_water` | Niveau d'eau | `SimulationSettings` | Composer / Bassin | Modifie le bac ou recrée la distribution de l’eau ; 10…100, pas 5 |
| `o_box3` | Taille du bac 3D | `SimulationSettings` | Composer / Bassin | Modifie le bac ou recrée la distribution de l’eau ; 70…220, pas 1 |
| `o_tankW` | Largeur | `SimulationSettings` | Composer / Bassin | Modifie le bac ou recrée la distribution de l’eau ; 25…98, pas 1 |
| `o_tankH` | Hauteur | `SimulationSettings` | Composer / Bassin | Modifie le bac ou recrée la distribution de l’eau ; 15…85, pas 1 |
| `o_tankX` | Centre X | `SimulationSettings` | Composer / Bassin | Modifie le bac ou recrée la distribution de l’eau ; 10…90, pas 1 |
| `o_holeW` | Largeur | `SimulationSettings` | Composer / Vidange | Ouverture physique du bassin ; 0…260, pas 10 |
| `o_holeX` | Position | `SimulationSettings` | Composer / Vidange | Ouverture physique du bassin ; 5…95, pas 1 |
| `o_tapOn` | Activer le robinet | `SimulationSettings temporaire` | Barre / Inspecteur Robinet | Même état ouvert, non persisté |
| `o_tapR` | Débit | `SimulationSettings` | Composer / Robinet | Débit et position de l’émetteur ; 20…800, pas 20 |
| `o_tapX` | Position | `SimulationSettings` | Composer / Robinet | Débit et position de l’émetteur ; 5…95, pas 1 |
| `o_tapZ` | Profondeur Z | `SimulationSettings` | Composer / Robinet | Débit et position de l’émetteur ; 5…95, pas 1 |
| `o_liquidSurface` | Surface continue (anti-boules) | `RenderSettings` | Laboratoire / Reconstruction | Surface visible seulement, binding existant conservé |
| `o_caustics` | Caustiques | `RenderSettings` | Laboratoire / Surface, couleur et absorption | 2D FX et 3D foyer du bac ; 0 = identité ; 0…3, pas 0.1 |
| `o_bloom` | Bloom | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…3, pas 0.1 |
| `o_refr` | Réfraction | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…40, pas 1 |
| `o_foamT` | Écume — seuil | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 40…400, pas 10 |
| `o_foamG` | Écume — intensité | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…1.5, pas 0.05 |
| `o_foamD` | Écume en profondeur | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…1, pas 0.05 |
| `o_ww` | Émission de spray et de bulles | `SimulationSettings` | Laboratoire / Émission secondaire | Émission spray/bulles ; pas une simple opacité ; 0…2, pas 0.05 |
| `o_scatt` | GI 2D (rebond) | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…2, pas 0.05 |
| `o_depthAbs` | Absorption en profondeur | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…0.04, pas 0.001 |
| `o_renderer3d` | Méthode de rendu | `RenderSettings` | Laboratoire / Reconstruction | Transition atomique de renderer avec récupération |
| `o_ambiance3` | Ambiance | `RenderSettings` | Simple / Ambiance | Midi ou Nuit ; aucun changement physique |
| `o_ssfrF` | Fresnel | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…3, pas 0.05 |
| `o_ssfrBeer` | Absorption sur le trajet | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…3, pas 0.05 |
| `o_ssfrSpec` | Speculaire | `RenderSettings` | Laboratoire / Rendu 3D | Lobe solaire de nappe (HF/SSFR) ; 0 = éteint ; 0…3, pas 0.05 |
| `o_ssfrRefr` | Réfraction | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…3, pas 0.05 |
| `o_ssfrAbs` | Absorption dans le volume | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…3, pas 0.05 |
| `o_ssfrFoam` | Écume silhouette | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…3, pas 0.05 |
| `o_ssfrTh` | Épaisseur | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…3, pas 0.05 |
| `o_ssfrSigR` | σ rouge | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…0.08, pas 0.001 |
| `o_ssfrSigG` | σ vert | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…0.08, pas 0.001 |
| `o_ssfrSigB` | σ bleu | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 0…0.08, pas 0.001 |
| `o_ssfrIor` | Indice de réfraction | `RenderSettings` | Laboratoire / Surface, couleur et absorption | Effet optique ; préserver les limites C2 ; 1.05…1.8, pas 0.01 |
| `o_ssfrRadius` | Rayon reconstruction 3D | `RenderSettings` | Laboratoire / Reconstruction | Surface visible seulement, binding existant conservé ; 10…28, pas 0.5 |
| `o_ssfrRange` | Seuil de filtrage en profondeur | `RenderSettings` | Laboratoire / Reconstruction | Surface visible seulement, binding existant conservé ; 4…80, pas 1 |
| `o_taa3` | Stabilité temporelle | `QualityIntent` | Simple Qualité / Laboratoire Reconstruction | Rendu seul via C3 ; demande distincte de qualité effective ; 0…0.82, pas 0.02 |
| `o_ssfrWall` | Continuité visuelle aux parois | `RenderSettings` | Laboratoire / Reconstruction | Surface visible seulement, binding existant conservé ; 0…1, pas 0.05 |
| `o_sunAz3` | Azimut soleil | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…360, pas 5 |
| `o_sunEl3` | Élévation soleil | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 8…80, pas 1 |
| `o_keyI3` | Clé (soleil) | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…2.5, pas 0.05 |
| `o_fillI3` | Fill studio | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…2, pas 0.05 |
| `o_cutaway` | Afficher toutes les parois | `RenderSettings` | Laboratoire / Surface | Visibilité des parois, collisions conservées |
| `o_lightModel` | Modèle | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode |
| `o_giQual` | Qualité de l’éclairage indirect | `QualityIntent` | Simple Qualité / Laboratoire Reconstruction | Rendu seul via C3 ; demande distincte de qualité effective |
| `o_spec` | Speculaire | `RenderSettings` | Laboratoire / Éclairage | 2D FX ; en 3D alias de `o_ssfrSpec` / `wSpec` ; 0…2, pas 0.05 |
| `o_sun` | Disque solaire | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…2, pas 0.05 |
| `o_glitter` | Paillettes | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…2, pas 0.05 |
| `o_lightI` | Soleil direct | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…2.5, pas 0.05 |
| `o_skyI` | Lumière du ciel / GI | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…3, pas 0.05 |
| `o_skyDay` | Ambiance nuit ↔ jour | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…1, pas 0.05 |
| `o_skyWarm` | Température ciel | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; -1…1, pas 0.05 |
| `o_spotI` | Intensité lampes | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…3, pas 0.05 |
| `o_lightAz` | Azimut | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 0…360, pas 5 |
| `o_lightEl` | Élévation | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 8…80, pas 1 |
| `o_lightKind` | Type | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode |
| `o_lightSolo` | Seule source | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode |
| `o_spotCone` | Ouverture du cône | `RenderSettings` | Laboratoire / Éclairage | Éclairage global du mode ; 10…75, pas 1 |
| `o_iso` | Seuil surface | `RenderSettings` | Laboratoire / Reconstruction | Surface visible seulement, binding existant conservé ; 0.6…2.4, pas 0.05 |
| `o_ptR` | Rayon particules 2D | `RenderSettings` | Laboratoire / Reconstruction | Surface visible seulement, binding existant conservé ; 14…40, pas 1 |
| `o_smth` | Lissage bilatéral | `RenderSettings` | Laboratoire / Reconstruction | Surface visible seulement, binding existant conservé ; 0.4…8, pas 0.2 |
| `o_vort` | Vorticité | `SimulationSettings` | Laboratoire / Physique | Paramètres physiques, jamais pilotés par qualité visuelle ; 0…12, pas 0.5 |
| `o_coh` | Cohésion | `SimulationSettings` | Laboratoire / Physique | Paramètres physiques, jamais pilotés par qualité visuelle ; 0…120, pas 5 |
| `o_grav` | Gravité | `SimulationSettings` | Laboratoire / Physique | Paramètres physiques, jamais pilotés par qualité visuelle ; 300…3000, pas 50 |
| `o_mR` | Souris — rayon | `SimulationSettings` | Laboratoire / Interaction | Rayon monde de l’agitation ; 25…160, pas 5 |
| `o_shapeK` | Rigidité solide | `SimulationSettings` | Laboratoire / Physique | Paramètres physiques, jamais pilotés par qualité visuelle ; 0.15…1, pas 0.01 |
| `o_solidPts` | Sprites du cluster | `RenderSettings` | Laboratoire / Diagnostics | Vue seule, adaptée au mode |
| `o_view` | Vue debug | `RenderSettings` | Laboratoire / Diagnostics | Vue seule, adaptée au mode |
| `o_duck` | Canard (D) | `SceneObject` | Ajouter / Composer | Conserver les commandes : ajouter corps, outil rochers, effacer rochers |
| `o_ball` | Balle (B) | `SceneObject` | Ajouter / Composer | Conserver les commandes : ajouter corps, outil rochers, effacer rochers |
| `o_rocks` | Rochers (O) | `SceneObject` | Ajouter / Composer | Conserver les commandes : ajouter corps, outil rochers, effacer rochers |
| `o_clearRocks` | Effacer (C) | `SceneObject` | Ajouter / Composer | Conserver les commandes : ajouter corps, outil rochers, effacer rochers |
| `o_drain` | Vidange (V) | `SimulationSettings` | Composer / Vidange | Ouverture physique du bassin |

| Contrôle dynamique / surface | Propriétaire | Contrat |
| --- | --- | --- |
| `.reset-btn` de chaque section | Domaine de la section | Nom « Réinitialiser [groupe] », défauts du mode ; préserver le bouton dans summary |
| Boutons de `swimPad` | ViewState | Directions nommées ; appui/relâchement/annulation |
| Canvas `c` | ViewState / commandes simulation | Nom accessible et focus ; routage exclusif sélection/agitation/caméra |
| `pfps`, HUD et diagnostics | Lecture seule | Distinguer cadence rAF, images achevées et GPU ; pas d’annonce automatique de chaque mesure |
