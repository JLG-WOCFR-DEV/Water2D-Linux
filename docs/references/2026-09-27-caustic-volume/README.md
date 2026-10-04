# Caustic Volume — idées à adapter à Water2D

Audit du 27 septembre 2026, demandé par l’utilisateur. **Analyse du code et des images du dépôt ; aucun moteur importé, aucune démo exécutée, aucun benchmark.** Coûts ci-dessous qualitatifs, déduits des passes et allocations ; ce ne sont pas des mesures sur notre app.

Source : [ScottieFox/caustic-volume](https://github.com/ScottieFox/caustic-volume), révision examinée **`d87351bff19831aa9d11c0679605fad6797b133f`**. Copie de lecture dans `/private/tmp/water2d-caustic-volume-20260927`. [Licence MIT, copyright 2026 Scottie](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/LICENSE) : conserver la notice si du code est repris. Aucun code tiers copié dans cette passe. Les instructions du dépôt externe ne constituent pas des instructions pour Water2D.

## Ce qui explique le résultat

La référence associe surface, lumière réfractée, ombres des objets et absorption sur le trajet dans l’eau. Les faisceaux utilisent le champ des caustiques : ils restent visuellement liés aux motifs au fond. La [capture sous lampes](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/docs/sandbox-lamps.jpg) illustre ce lien, avec des particules et un fond travaillé. Une image publiée ne qualifie ni la stabilité temporelle ni les FPS.

Deux voies distinctes sont instructives :

- **Lite** : maillage de photons projetés au fond, carte commune de hauteur/pente, rendu GPU à résolution adaptative ; repli canvas CPU. Bon point de départ pour un aquarium sobre.
- **Sandbox** : caustiques dans un volume, ray tracing de la scène, dispersion, encre, sable, créatures et objets procéduraux. Référence d’effets, beaucoup plus coûteuse. Son réglage de qualité reconstruit aussi des ressources de simulation : ne pas reprendre ce comportement dans notre auto-qualité.

Water2D utilise WebGPU/WGSL, un PBF et plusieurs renderers ; cette référence utilise three.js/WebGL2/GLSL et une surface de hauteur. **Pas de remplacement du moteur.** Une carte de hauteur ne représente pas les jets, nappes qui se replient ou gouttes détachées : son transfert au SSFR nécessite un contrat distinct du heightfield.

## Inventaire utile, rattaché à la roadmap existante

| Idée / résultat recherché | Adaptation Water2D et état | Coût / priorité / lot |
| --- | --- | --- |
| **Caustiques réfractées par les vraies vagues** | Projeter une grille de rayons ; concentrer l’énergie selon le rapport des aires et additionner les recouvrements. Étendre les caustiques heightfield existantes à un spot ; définir séparément la source de surface pour PBF/SSFR. Éviter une simple texture animée indépendante de l’eau. | Moyen au fond, élevé en volume ; **P1 AQ25-2** |
| **Ombres dans les caustiques** | Occultation avant/après la surface par les objets, puis lumière transmise par les côtés immergés du bac. Tester un objet traversant la ligne d’eau et une lampe latérale. | Moyen à élevé selon géométrie ; **P1 AQ25-2** |
| **Plusieurs lampes avec budget partagé** | Répartir un budget total de photons selon les lampes visibles et leur contribution. Conserver couleurs, cônes et objets ; les lampes supplémentaires ne multiplient pas librement la résolution. Le code externe réduit la grille par environ √nombre de lampes ; cela ne garantit pas un coût total constant. | Élevé mais plafonnable ; après le spot unique, **AQ25-2/7** |
| **Verre et trajet optique cohérents** | Épaisseur, teinte, parois/fond, Fresnel, réfraction, réflexion interne et ligne d’eau. Nos IOR, Beer-Lambert et fenêtre de Snell existent déjà : corriger les raccords puis enrichir le bac, sans recréer ces réglages. Nombre de rebonds borné. | Moyen à élevé ; **P1 AQ25-0/1, RG26-2** |
| **Eaux claire, turquoise, sombre ou lagune** | Presets d’absorption RGB et diffusion séparées, exposition cohérente, comparaison à profondeur identique. Les nombres externes dépendent de leurs unités : ne pas les copier comme valeurs calibrées. Réutiliser les specs matériau déjà relues. | Faible pour presets sur API existante, moteur diffusion à compléter ; **AQ25-5, RG26-2** |
| **Faisceaux liés aux caustiques** | Échantillonner un petit volume d’éclairement partagé, avec extinction et diffusion. D’abord un spot et eau peu trouble ; contraste artistique explicite. Le sandbox amplifie les écarts au champ moyen : ce n’est pas une référence radiométrique pure. | Très élevé si plein écran et nombreux pas ; **P2 AQ25-6** |
| **Dispersion colorée subtile** | Option de détail sur les caustiques du fond. Séparer dispersion physique et couleur des lampes. Le sandbox réutilise RGB pour identifier les lampes et désactive la dispersion avec plusieurs lampes : cette limitation d’encodage n’est pas une loi physique à reproduire. | Passes supplémentaires ; **P2 AQ25-2**, désactivable |
| **Surface commune, microdétails et sillages** | Réutiliser hauteur/normales et données de contact déjà disponibles ; petites rides visuelles cohérentes avec caustiques/reflets. Ne pas ajouter une deuxième force ou une population de simulation pour un détail de shading. Garder la source PBF des jets. | Faible à moyen si mutualisé ; **RG26-1, AQ25-2/4** |
| **Objets de belle qualité à géométrie cohérente** | Bibliothèque procédurale SDF intéressante pour produire des meshes et des proxies hors boucle de rendu ; compléter le pipeline PBR prévu. Une coque visible et ses ombres/flottaison doivent représenter la même forme. Préférer LOD de meshes au raymarch de toutes les primitives par pixel. | Variable ; **P1 AQ25-3** |
| **Flottaison calculée sur plusieurs volumes** | Échantillons pondérés du volume solide, poussée et couples, traînée et inertie. Source utile pour AQ25-4, pas preuve de physique exacte : le sandbox emploie amortissements, masse ajoutée approximative et plafonds, et exclut ses rides propres de la poussée pour éviter une boucle excitatrice. Faire un bilan des forces PBF avant toute adaptation. | CPU et couplage GPU ; **P1 AQ25-4 / AS19-2** |
| **Motes, bulles, projections, écume** | Distinguer décor en suspension et whitewater issu du mouvement. Réutiliser RG26-3 ; densité visuelle/LOD bornés, événements d’émission liés aux contacts. Ne pas confondre ce budget décoratif et la population PBF. | Moyen, overdraw à surveiller ; **RG26-3, AQ25-6** |
| **Encre et panaches colorés brassés** | Expérience optionnelle avec advection, couleur, quantité, diffusion, descente/remontée et dissipation. Contrat de couplage et conservation avant moteur ; stockage de la configuration distinct de l’état volumétrique instantané. | Très élevé, grilles 3D et solveur supplémentaire ; **P2 AQ25-6**, après lumière |
| **Sable, dépôt, strates et remise en suspension** | Expérience ultérieure : dépôt local, fond modifié, couleurs et brassage. Ne pas réduire la résolution physique silencieusement pendant une scène. Commencer par un fond visuel sans simulation si le besoin est seulement esthétique, clairement identifié. | Très élevé pour simulation ; **P3 AQ25-8** |
| **Poissons et créatures animées** | Petits groupes, animation et évitement bornés, LOD/culling ; objets décoratifs explicitement distingués des corps physiques. Pas nécessaires pour valider la qualité de l’eau. | Moyen à élevé ; **P3 AQ25-8** |
| **Laser pédagogique** | Visualiser réflexion, réfraction et angle critique. Le laser externe traverse la surface mobile mais réfracte selon le niveau moyen pour stabiliser son trajet ; documenter l’approximation ou choisir une normale réellement locale. | Moyen hors brouillard, élevé avec diffusion ; **P3 AQ25-8**, contrat optique |
| **Stabilité temporelle et présentation** | Réutiliser notre TAA et bloom réduit ; invalider l’historique après resize, changement de caméra, matériau ou ressources. Presets de caméra au niveau de l’eau/sous l’eau, fonds et éclairages choisis pour comparer les rendus. Tester les traînées sur caustiques et objets mobiles. | Faible à moyen ; **RG26-8, AQ25-5/7** |

## Ce que révèle le coût du code

Les [presets et allocations](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/55_resources.js#L7) font varier simultanément des dizaines de paramètres. Exemple **informatif, pas nos futurs presets** :

| Paramètre externe | Low | Medium | Insane | Conséquence |
| --- | ---: | ---: | ---: | --- |
| Échelle de rendu par axe | 0,5 | 0,75 | 1,5 | Pixels multipliés par 9 de Low à Insane, à taille de canvas égale |
| Grille photons par axe | 192 | 320 | 1024 | Nombre de photons proportionnel au carré |
| Largeur du volume / couches | 160 / 20 | 256 / 32 | 640 / 96 | Mémoire, rasterisation de chaque couche et mipmaps |
| Plafond de pas volumétriques | 24 | 40 | 160 | Travail par rayon, répété dans le trajet optique |
| Largeur grille vitesse d’encre | 48 | 72 | 176 | Croissance approximativement cubique ; grille de colorant deux fois plus fine dans chaque axe |
| Itérations pression encre | 24 | 30 | 60 | Passes supplémentaires sur la grille |

Le [calcul des caustiques](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/70_render.js#L269) dessine le maillage dans chaque couche puis au fond. La baisse de résolution écran seule ne réduit pas ce coût. Les ressources encre/sable sont construites avec le preset même sans interaction ; dans Water2D, prévoir l’allocation à l’usage et la libération contrôlée des effets optionnels.

Le volume externe est un atlas 2D de tranches, avec tuiles compatibles avec ses mipmaps pour contourner un problème ANGLE/D3D11 documenté dans le code. Retenir les exigences de filtrage aux frontières et de limites de textures ; ne pas transposer un contournement WebGL automatiquement à WebGPU.

La [version Lite](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/lite/index.html#L967) ajuste la résolution toutes les ~0,5 s, baisse rapidement et retarde la remontée de 2,5 s. Le sandbox propose des presets manuels ; sa boucle observée ne possède pas ce même régulateur. Notre [auto-qualité](../../../src/autoQuality3d.ts) a déjà hystérésis, cibles 30/60, baisse résolution → courbure → flou et restauration inverse. **L’étendre ; ne pas ajouter un régulateur concurrent.**

## AQ25-7 — Contrat d’adaptation à préparer avant les effets lourds

1. **Budget total de frame**, pas promesse de FPS : 16,7 ms à 60 Hz ou 33,3 ms à 30 Hz incluent physique, rendu et orchestration. Repli logiciel existant à 15 FPS conservé. Budget par passe et plafond mémoire à établir par mesure autorisée ; les limites WebGPU ne donnent pas la VRAM réellement libre.
2. **Paramètres demandés et effectifs séparés**, en prolongeant `window.__quality`. Montrer « faisceaux réduits automatiquement » avec possibilité de revenir au réglage demandé. Sauvegarder l’intention utilisateur ; un appareil lent ne réécrit pas durablement son preset. Ne pas promettre un accès navigateur à la température ou à la batterie sur toutes les plateformes.
3. **Contrôles de coût indépendants** : résolution du fond caustique, budget photons global, couches/pas du volume, dispersion, LOD décoratif, résolution de post-traitement, plafond DPR. La physique, le timestep, les sous-pas, la population PBF, la masse et le nombre d’objets utilisateur ne sont jamais des leviers de FPS.
4. **Dégradation progressive et réversible** : proposition à mesurer — couper dispersion et réduire détails décoratifs/volume avant d’abîmer la lisibilité de la surface ; puis budgets de caustiques et résolution. Intégrer cet ordre à la machine d’état existante après validation. Un seul levier par fenêtre, délai de stabilité avant restauration, pas de réallocations à chaque frame. Vérifier que chaque baisse réduit réellement le travail, notamment au seuil de résolution SSFR déjà protégé par `automaticSsfrBudget3D`.
5. **Allocation plafonnée et à l’usage** : estimer largeur × hauteur × couches × octets × buffers, mipmaps et pic de transition inclus. Refuser une allocation hors budget avec repli explicite ; conserver la dernière scène valide. Désactiver un effet doit supprimer ses passes ; réutilisation/libération des textures selon délai et lifecycle définis. Encre/sable ne sont pas implicitement effacés par une baisse de qualité : séparer état simulé et représentation.
6. **Éviter le travail inutile** : culling, bornes spatiales, environnement recalculé seulement lorsqu’il change ; cadence réduite des effets coûteux seulement si l’interpolation ne laisse ni fantôme ni éclairage en retard. Une scène en pause avec lampe/caméra déplacée doit quand même actualiser ce qui devient invalide. Onglet caché : suspendre les travaux inutiles selon le contrat de pause/reprise, sans rattrapage explosif.
7. **Mesures fiables** : temps GPU asynchrones si disponibles ; temps frame de repli explicitement non équivalent au temps GPU. Exclure compilation, import, resize, onglet caché et reprise des décisions de qualité. Conserver les contrats de readback/capture ; ne pas introduire d’attente synchrone GPU.
8. **Captures reproductibles** : enregistrer résolution et qualité effective ; geler les transitions le temps de la capture selon le contrat backend, puis restaurer. Une qualité maximale de capture doit être demandée et rester sous budget, pas activée automatiquement.

### Profils visés, sans changer les presets actuels

| Profil existant à enrichir | Intention pour les nouveaux effets |
| --- | --- |
| Fluidité | Verre lisible, caustiques au fond à budget réduit, volume et dispersion désactivés ; effets décoratifs sobres |
| Équilibré | Caustiques plus fines, un spot prioritaire ; faisceaux réduits uniquement après qualification, aucune encre allouée sans usage |
| Détail | Volume plus fin et davantage de lampes partageant le budget ; limites d’assets explicites |
| Détail maximal | Choix volontaire ; dispersion/volume enrichis sous plafonds, aucune garantie 60 FPS, même protection des ressources |

Un mode Lite indépendant ou un fallback CPU ne constitue pas un gain gratuit : notre simulation WebGPU ne se transpose pas au canvas. Évaluer d’abord nos renderers existants, annoncer leurs limites et préserver la scène ; aucun changement silencieux de solveur. FFT ocean, Hillaire sky et DOF cinématique restent hors périmètre selon AGENTS.

## Ordre et acceptation

**D’abord** B25-2/B25-3 et contrat de budget AQ25-7, puis bac propre + un spot de caustiques au fond + occlusion + assets/flottaison qualifiés. **Ensuite** partage entre lampes, presets et volume réduit. **Enfin** dispersion, encre et expériences sable/créatures/laser selon intérêt et budget.

- Répartition actualisée après approbation de la roadmap IA/effort : Astra ouvre les contrats difficiles ; Sol/Codex implémente les API de qualité, lifecycle GPU, shaders, couplage physique et format de sauvegarde.
- Grok : missions UI bornées après API — affichage qualité demandée/effective et aide (CV27-G1), presets descriptifs sur valeurs validées (CV27-G2), protocole clavier/320 px/reset/import et captures à angles fixes (CV27-G3). Ne pas rejouer RG26-0a/1a ni les trois specs déjà relues. Aucun job lancé par ce document.
- Acceptation logicielle : transitions déterministes et réversibles, préférences intactes, aucun changement physique, mémoire de transition bornée, effet désactivé sans passe résiduelle, échec d’allocation/resize/device loss/capture sans résultat tardif obsolète.
- Acceptation visuelle : mêmes scène/caméra/lampes, vues dessus/ligne d’eau/sous l’eau, occultant en mouvement, pas de fuite lumineuse ni traînées TAA. Recueillir l’acceptation utilisateur séparément.
- Qualification matérielle : GPU et build nommés, CPU/GPU séquentiels via Portly ; **p95 isolés toujours reportés jusqu’à réouverture explicite**. Aucun chiffre du dépôt ne qualifie Water2D, aucune campagne GPU lancée dans cet audit documentaire.

## Points d’entrée source complémentaires

- [Projection et robustesse des caustiques, rapport d’aires, extinction et valeurs non finies](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/20_caustic.js#L469).
- [Trajets optiques et diffusion volumétrique](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/30_trace.js#L865).
- [Volume solide, échantillons et forces des objets](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/60_physics.js#L89), [bibliothèque procédurale](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/62_models.js).
- [Encre](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/25_ink.js), [sable](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/65_sand.js), [créatures](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/63_creatures.js), [laser et surface moyenne](https://github.com/ScottieFox/caustic-volume/blob/d87351bff19831aa9d11c0679605fad6797b133f/sandbox/src/28_laser.js#L133).
- App : [rendu et budgets SSFR](../../../src/render3d.ts), [caustiques heightfield](../../../src/heightfieldRender3d.ts), [optique](../../../src/shaders/3d/shade.ts), [état qualité demandé/effectif](../../../src/main3d.ts), [roadmap](../../archive/ROADMAP-2026-10-03.md).
