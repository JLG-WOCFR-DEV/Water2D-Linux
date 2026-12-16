# Roadmap « Water Realism » (R0 · R6–R14) — 15 décembre 2026

**Base de départ** : `modernisation/2026-12` à `cca425ae` (cycle Neon v27 N1–N6 terminé, 130 fichiers de tests / 958 tests, paquet artefact v27 vérifié sur 40/40 expériences).

**Objectif** : éliminer les signatures visuelles typiques d'une simulation particulaire APIC (surface gélatineuse, contours mercure, eau qui colle aux vitres, colliers de perles sur les jets, déchirure brutale des lames, scintillement temporel, sauts d'interface huile/eau) sans casser la physique qualifiée (24 défis, rembobinage bit-exact, budget 60 i/s à 65 k sur M4).

> **Suite (16 décembre)** : [deuxième partie, R15 à R24](roadmap-realisme-2-2026-12.md). Elle corrige plusieurs conclusions de la
> vague 3 et passe devant ce qui reste ici (R11-B devient R21, R14 dépend de R20 et R23).

---

## Principes directeurs

1. **Mesurer avant d'intégrer** : toute piste physique ou optique démarre derrière un interrupteur de banc (ou `?flag=1`), comparée au témoin par empreinte physique, métriques quantitatives et débit brut `throughput` GPU libre.
2. **Séparer solveur et rendu** : chaque phase précise clairement la responsabilité **Neon** (solveur APIC, bancs, métriques) et **Opus** (shaders `src/next/render/core/water/`, TAA, revue visuelle).
3. **Qualification matérielle** : les mesures rapides se font sur Linux / NVIDIA GTX 1070 (Vulkan headless) ; toute promotion en défaut produit requiert la passe de qualification **Apple M4 / Metal** et les 24 défis à trois étoiles.
4. **Zéro régression de cadence** : à 65 k Standard, maintenir ≥ 55–60 i/s sur `vagues` / `calme` et respecter le tableau `pace-table.mjs --compare`.

---

## Vue d'ensemble et ordre d'exécution

| Étape | Chantier | Responsable | Prérequis | Impact visuel | Risque / coût |
| --- | --- | --- | --- | --- | --- |
| **R0** | Banc de réalisme reproductible (12 séquences) | Neon + Opus | Aucun | Socle de preuve | Faible (outillage) |
| **R6** | Correction interface huile-eau (`buildOilColumns`) | Opus | N3.4 (fait) | Immédiat (vinaigrette) | Très faible |
| **R7** | Tension superficielle équilibrée (*balanced force*) | Neon | N3.2 (fait) | Très élevé (gouttes, bourrelets, jets) | Moyen (solveur) |
| **R8** | Reconstruction de surface anisotrope (Yu & Turk) | Opus + Neon | R0 | **Maximal** (fin de l'effet gelée/mercure) | Moyen-élevé (GPU) |
| **R9** | Reprojection TAA par vitesse du fluide | Opus | R0 | **Maximal** (fin du scintillement en mouvement) | Faible-moyen |
| **R10** | Glissement tangentiel partiel aux parois | Neon | N3.1 (fait), R0 | Élevé (fin de l'eau qui colle aux vitres) | Moyen (non-régressions) |
| **R11** | Préservation des lames fines (A : rendu, B : virtuel, C : R&D) | Opus → Neon | R8 | Très élevé (rupture de barrage, impacts) | Moyen (A/B) → Élevé (C) |
| **R12** | Poches d'air, fragmentation et microbulles | Neon + Opus | N3.3 (fait) | Élevé (rouleau, impacts) | Moyen |
| **R13** | Contact eau-verre : ménisque dynamique & vitres mouillées | Opus | R0, P3a | Élevé (réalisme aquarium) | Moyen |
| **R14** | Calibration globale (référence vidéo réelle + M4) | Neon + Opus | R6–R13 | Cohérence finale | Moyen |

**Séquence recommandée (parallélisme 2 agents)** :
- **Vague 1 (quick wins + socle)** : **R0** (banc 12 séquences) + **R6** (fix `buildOilColumns`, Opus) en parallèle de **R7** (tension superficielle, Neon).
- **Vague 2 (les 2 plus gros gains visuels)** : **R8** (noyaux anisotropes, Opus + Neon) + **R9** (TAA par vitesse fluide, Opus) + **R10** (glissement partiel aux parois, Neon).
- **Vague 3 (phénomènes fins & finition)** : **R11** (lames fines niveaux A/B) + **R12** (poches d'air GPU → bulles/écume) + **R13** (ménisque + film sur vitres).
  Fait le 15 décembre ([journal](journal/vague3-realisme-2026-12.md)) : R11-A essayé puis retiré (la lame se déchire faute de particules, pas au rendu) ; R12 (`airPockets`) et le film des vitres de R13 (`wetGlass`) en interrupteurs de banc ; ménisque dynamique et R11-B non faits.
- **Vague 4 (verdict & qualification)** : **R14** (calibration face à des vidéos réelles d'aquarium, passe complète Apple M4 / Metal, mise à jour artefact).

---

## Détail des phases

### R0 · Banc de réalisme visuel et physique (12 séquences)

**But** : juger chaque phase R6–R13 sur les mêmes 12 séquences reproductibles (caméra, lumière, gestes, instants simulés fixes), en vitesse réelle, ralenti `×0,25`, caméra fixe/mobile, Standard/Haute/Ultra, avec/sans TAA.

**Séquences de référence** :
1. `calme` 60 s (vibrations parasites, retour au repos).
2. Petite impulsion sur `calme` (finesse des ondes).
3. Chute d'une bille (`lacher-balle` : cavité et couronne).
4. Chute du gros rocher (`calme` + rocher 2,1 L : volume déplacé, contact sans halo).
5. `rupture-barrage` front + impact vitre (lame ascendante, fragmentation).
6. `rupture-barrage` retombée du rouleau à `t = 0,95–1,20 s` (poche d'air N3.3).
7. `plage` vague sur pente (amincissement, retrait).
8. `jets-torricelli` (continuité des 3 filets, absence de ponts).
9. `canard` remorqué (sillage, ligne de flottaison).
10. `vinaigrette` agitée puis décantée à `t = 16 s` (stabilité interface huile/eau).
11. `goutte-apesanteur` 6 s (courbure, pression Laplace, oscillations).
12. `vases-communicants` / écluse N6 (niveau, passage, débit).

**Critère de sortie** : script automatisé produisant les 12 paires avant/après + JSON de métriques (hauteur, vitesse RMS, volume, `ms/quantum` `throughput`), réutilisable dans une page de revue HTML.

---

### R6 · Correction de l'interface huile-eau (Opus — gain immédiat)

- **Défaut prouvé ([N3.4](journal/n34-multi-liquid-2026-12.md))** : sur `vinaigrette` décantée à `t = 16 s`, 50/805 colonnes (`6,2 %`) sautent de **+32,3 mm** dans `buildOilColumns` ([05-field.wgsl](../../src/next/render/core/water/05-field.wgsl#L66-L79)) car une maille vide dans la nappe d'huile déclenche un second franchissement `oil > 0,5`.
- **Action** :
  - Exposer un indicateur d'occupation/masse dans le canal alpha de la texture `materials` ([materials.wgsl](../../src/next/liquid/apic/materials.wgsl#L78-L84), actuellement `0.0`).
  - Dans `buildOilColumns`, ignorer les mailles vides (`mass == 0`) et retenir la base de la nappe principale continue (plutôt que d'écraser sur le dernier franchissement).
  - Vérifier la stabilité de `oilNormal` et `oilCrossing` sur `vinaigrette` et `tour-densite`.
- **Critère de sortie** : `0` saut `> 1 dx` sur `vinaigrette` `t = 16 s` (contre 50/805 avant), conservation inchangée, coût GPU ≤ +0,05 ms.

---

### R7 · Tension superficielle équilibrée (Neon)

- **Défaut prouvé ([N3.2](journal/n32-capillarity-2026-12.md))** : saut de pression de Laplace à **55 %** de `2σ/R` et période d'oscillation à **2,75 s** (vs **1,87 s** Rayleigh) car `colour(0) = 0,5` n'applique la force CSF que sur la demi-bande humide. Le lissage des normales (`surfaceTensionNormalSmoothing`) réduit déjà le RMSE courbure de −22 % à −42 % et la vitesse parasite de −26 %.
- **Action** ([CapillaryForce.ts](../../src/next/liquid/apic/CapillaryForce.ts), [surfaceTension.wgsl](../../src/next/liquid/apic/surfaceTension.wgsl), [apic3d.wgsl](../../src/next/liquid/apic/apic3d.wgsl)) :
  - Corriger le saut de fonction couleur aux faces humide/air (formulation *balanced force* compatible avec le gradient de pression de `project`, réf. Popinet 2009).
  - Promouvoir le lissage des normales d'interface (`|phi| ≤ 2,5`) après validation.
  - Garder derrière un interrupteur de banc jusqu'à validation complète.
- **Critères de sortie** :
  - Erreur `ΔP` Laplace `< 10 %` sur gouttes `R = 30–60 mm` (65 k et 262 k).
  - Erreur période d'oscillation Rayleigh `< 10 %` sur `goutte-apesanteur`.
  - Courants parasites en baisse vs témoin ; volume et centre de masse conservés ; `fontaine-colladon` et 24/24 défis intacts.

---

### R8 · Reconstruction de surface anisotrope (Opus + Neon — chantier graphique #1)

- **Défaut visé** : surface bosselée/gélatineuse, contours mercure, jets en « collier de perles » dus au flou binomial isotrope `5×5×5` dans [01-density.wgsl](../../src/next/render/core/water/01-density.wgsl).
- **Action** (réf. Yu & Turk 2013) :
  - Calculer le barycentre pondéré et la matrice de covariance locale `3×3` uniquement pour les particules proches de la surface libre (ou de la couche externe) — réutiliser le voisinage de grille déjà trié par blocs `4×4×4` (`binParticles` / `sortedIndex`).
  - Extraire les axes principaux (SVD/Jacobi `3×3` déterministe en WGSL), borner l'anisotropie maximale (démarrer à **`2,5:1`** en paramètre expérimental) et normaliser le volume du noyau.
  - Conserver un noyau sphérique si le voisinage est insuffisant (gouttes isolées).
  - Remplacer ou moduler le splat isotrope dans [01-density.wgsl](../../src/next/render/core/water/01-density.wgsl) par le splat ellipsoïdal orienté.
- **Critères de sortie** :
  - Continuité mesurée des 3 jets de `jets-torricelli` sans ponts entre filets.
  - Crêtes plus fines sur `vagues` et `rupture-barrage`, eau calme plate sans bosse.
  - Zéro modification de la physique APIC (rendu pur) ; surcoût GPU ≤ 1,5 ms à 65 k sur GTX 1070 / M4.

---

### R9 · Reprojection TAA par vitesse du fluide (Opus)

- **Défaut visé** : scintillement des reflets, traînées sur les jets et silhouettes floues en mouvement ([taa.wgsl](../../src/next/render/core/taa.wgsl), [WaterRenderer.ts](../../src/next/render/core/WaterRenderer.ts), poids fixe `TAA_BLEND = 0,85` avec reprojection caméra seule).
- **Action** :
  - Utiliser la vitesse locale déjà stockée dans le volume de rendu (`volume.gba`) au point d'impact surface pour estimer `p_prev = p - v_fluid * dt_sim`, puis projeter avec `prevViewProj`.
  - Moduler le poids d'historique selon la vitesse et la discontinuité (décor `0,90`, eau calme `0,85`, vague lente `0,60`, déferlement `0,25`, éclaboussure rapide `0,10`, nouvelle goutte `0`).
  - Rejeter l'historique sur saut de profondeur, de normale ou de milieu (air/eau/verre/objet).
  - Compatibilité totale avec le gel de soumissions en pause N5 (`PAUSE_TAA_STABLE_FRAMES`).
- **Critères de sortie** : baisse nette du scintillement temporel sur les séquences R0 en mouvement et au ralenti `×0,25`, sans ghosting sur `grand-splash` ni `jets-torricelli`, surcoût ≤ 0,3 ms.

---

### R10 · Glissement tangentiel partiel aux parois (Neon)

- **Défaut prouvé ([N3.1](journal/n31-walls-wake-2026-12.md))** : 100 % de la perte tangentielle près des parois (`−18,6 %` à `−27,2 %` dans `0–1 dx`) vient de l'échantillonnage B-spline `g2p` des faces solides fermées (`0 %` dû au contact particulaire). Le *free-slip* pur (`100 %`) avait cassé Martin & Moyce, les feuilles de thé et le retour au repos ([lobovsky.md](journal/lobovsky.md)).
- **Action** ([apic3d.wgsl](../../src/next/liquid/apic/apic3d.wgsl), banc `wallSlipFactor?: number`) :
  - Reconstruire la composante tangentielle des faces fermées depuis les faces fluides voisines avec un coefficient borné, testé sur le banc à **`0,10` / `0,20` / `0,35` / `0,50`**, en gardant l'imperméabilité normale stricte (`v_n = v_solid_n`).
  - Tester séparément parois fixes du bac vs objets mobiles.
- **Critères de sortie** :
  - Pics de pression `lobovsky` rapprochés de la bande expérimentale sans casser Martin & Moyce (±15 %), `feuilles-the` (≥ 10 % convergence), `plage` (Synolakis), `bocal-rond`, ni `decay` (`stirSeed=0..3` revient au calme).
  - 24/24 défis conservés. Si aucun coefficient ne passe toutes les non-régressions, garder en banc et documenter.

---

### R11 · Préservation des lames fines (Opus → Neon)

- **Défaut visé** : déchirure brutale et disparition des lames d'eau montantes contre les vitres (`rupture-barrage`, `vagues`, `plage`).
- **Approche progressive en 3 niveaux** :
  - **Niveau A (rendu pur, après R8)** : détecter les structures planes fines via les valeurs propres de covariance (`λ_min << λ_mid ≈ λ_max`) et étendre l'ellipsoïde dans le plan de la lame dans [01-density.wgsl](../../src/next/render/core/water/01-density.wgsl).
  - **Niveau B (particules virtuelles de rendu)** : insérer des contributions graphiques temporaires entre particules voisines coplanaires à vitesses cohérentes, budget GPU fixe, garde anti-pont (vérification de continuité de vitesse et d'absence de cavité d'air).
  - **Niveau C (R&D moteur, conditionnel)** : raffinement/fusion adaptative physique (réf. Ando et al. 2013) — uniquement si A+B ne suffisent pas, car cela impose la conservation exacte masse/impulsion/C et le déterminisme du rewind.
- **Critère de sortie (A+B)** : lame montante continue sur `rupture-barrage` (caméra vitre) et retrait continu sur `plage`, zéro pont artificiel sur `jets-torricelli`.

---

### R12 · Poches d'air, fragmentation et microbulles (Neon + Opus)

- **Socle acquis ([N3.3](journal/n33-entrained-air-2026-12.md))** : détection de poches d'air cohérentes sur `lobovsky-300` (`59 mL` / `48 mL` à `t = 1,0 s`) avec rejet des 72–79 % de bruit 1-maille et suivi par recouvrement.
- **Action** :
  - Porter le filtrage de poches (`volume ≥ 2` mailles) en passe GPU légère émettant des événements d'entraînement d'air (position, volume, énergie d'impact) vers [08-splashes.wgsl](../../src/next/render/core/water/08-splashes.wgsl).
  - Enrichir le rendu en 4 états cohérents : poche déformée sous le rouleau → fragmentation en bulles polydisperses → nuage de microbulles localisé sous l'impact → remontée alimentant progressivement l'écume (au lieu de bulles spontanées uniformes).
- **Critère de sortie** : zéro bulle parasite dans l'eau calme ; nuage de bulles corrélé à la retombée du rouleau sur `rupture-barrage` et `grand-splash` ; budget GPU tenu.

---

### R13 · Contact eau-verre : ménisque dynamique et vitres mouillées (Opus)

- **Défaut visé** : ligne de contact eau/verre trop rigide et vitres parfaitement sèches après une grosse vague.
- **Action** (en cohérence avec `guide-opus-v27.md` § P3a–P3b) :
  - **Ménisque dynamique** : perturbation de normale (puis essai silhouette si validé) au voisinage des vitres rectangulaires, modulée par la vitesse locale du fluide et annulée sur bocal/huile/vue pression tant que non qualifié.
  - **Film de mouillage & gouttes sur vitres** : petite texture 2D par face de vitre (épaisseur de film + drainage gravitaire en temps simulé + évaporation bornée, effacée au rewind/reset), modifiant rugosité, réflexion et réfraction locale du verre (en s'appuyant sur le modèle de `13-wetness.wgsl` déjà présent pour les objets).
- **Critère de sortie** : aucun anneau qui suit la caméra, zéro double contour dans les coins, graduation de niveau lisible et inchangée, zéro dégradation en vue immergée.

---

### R14 · Calibration physique et visuelle globale (Neon + Opus)

- **Action** :
  - Comparer les 12 séquences du banc **R0** avant (v27) et après (R6–R13), idéalement face à 3–4 courtes vidéos réelles d'un aquarium transparent filmé au ralenti (rupture, chute d'objet, vague contre vitre, jet).
  - Exécuter la campagne complète sur **Apple M4 / Metal** : `pace-table.mjs --compare`, 24/24 défis à 3 étoiles, `verify`, `artifact-check.mjs` sur les 40 expériences.
  - Produire la page de revue finale pour décision utilisateur avant toute mise en ligne de l'artefact.
