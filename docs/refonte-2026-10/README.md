# Water2D — bilan et refonte état de l'art

Rédigé le **4 octobre 2026**. Lecture statique du dépôt (code, README, ROADMAP, AGENTS, captures du 30 septembre, veille du 2 octobre) et recherche web ciblée. **Rien n'a été exécuté** pour ce document : ni tests, ni GPU, ni mesure. Les chiffres de performance cités viennent des rapports du dépôt ou de sources publiques et sont des ordres de grandeur, pas des mesures de cette session.

Le plan exécutable pour Codex est dans [`PLAN-CODEX.md`](PLAN-CODEX.md).

---

## 1. Verdict en cinq lignes

1. **Le socle technique est sérieux** (WebGPU natif, PBF 2D/3D complet, rendu SSFR, objets, scènes, undo, bibliothèque, tests, garde-fous GPU transactionnels). Il ne faut pas le jeter : il fournit les oracles, l'infrastructure de preuve et plusieurs briques réutilisables.
2. **Le produit visible n'est pas à l'état de l'art**, et l'écart se creuse : population 3D par défaut de 6 000 particules, eau qui reste pâle et « floue » en 3D, contours instables en 2D, interface à deux rangées de ~25 boutons qui consomme 17 % de l'écran.
3. **Le voisinage PBF est un candidat au plafond de population ; RF-03/RF-20 doivent mesurer les coûts réels.** Les démos MLS-MPM annoncent ~100 000 particules sur GPU intégré et ~300 000 sur d'autres GPU, sous leurs propres réglages. Nos 6 000 particules initiales et CAP 12 000 sont des défauts, avec croissance jusqu'à 100 000. Les 22,2 ms p95 historiques GTX concernent quatre itérations ; le produit en utilise trois.
4. **L'optique est fragmentée** : SSFR, heightfield, billboards, un renderer 2D séparé, et un prototype monde (R31) très bien prouvé mais jamais intégré. Des semaines de correctifs de franges et de contours (B25-2/3, R30) le montrent : on corrige des symptômes d'une représentation mono-couche.
5. **Le processus a dérivé.** Les derniers jours ont produit des centaines d'artefacts de qualification (M4, M5-P, G1, N1, RT3…) pour une encre 3D qui reste « discrète », sans gain de fluidité ni nouveau panache visible. La preuve est devenue le produit.

**Recommandation :** refonte par étranglement progressif (« strangler »), pas de big bang. Nouveau moteur derrière `?engine=next`, ancien moteur intact jusqu'à une porte de bascule mesurée.

| Axe | Direction |
| --- | --- |
| Solveur | **MLS-MPM / APIC** candidat multi-matériaux, 2D et 3D depuis un cœur commun, sommes entières atomiques avec bornes et déterminisme à démontrer, couplage solide bidirectionnel par la grille. PBF conservé jusqu'à décision mesurée. |
| Rendu | **Surface en espace monde** (champ signé borné + traceur de rayons à N interfaces), verre/eau/objets/caustiques/volumétrie dans un seul modèle, TAA + sortie HDR. SSFR conservé comme palier rapide. |
| Interaction | Entrées unifiées (souris/tactile/stylet), outils comme plugins, **temps rejouable** (pause, ralenti, pas, retour), saisie physique des objets, pinceaux de matière/colorant. |
| Interface | Canvas plein écran, dock de 6 outils, inspecteur contextuel, palette de commandes, registre de paramètres unique, design system, mobile d'abord. |
| Ingénierie | WGSL en fichiers, registre de paramètres, fin des fichiers-monstres, politique de preuve proportionnée, assainissement du dépôt. |

---

## 2. Bilan chiffré

### 2.1 Code et dépôt

| Mesure | Valeur | Lecture |
| --- | --- | --- |
| Code `src/` | ≈ 42 500 lignes, 161 fichiers | Raisonnable en volume |
| Plus gros fichiers | `main3d.ts` 3 984, `main.ts` 2 973, `sim3d.ts` 2 272, `render3d.ts` 1 796, `wgslComp.ts` 1 416, `heightfieldRender3d.ts` 1 362, `wgsl.ts` 1 329 | Fichiers-monstres ; `main3d.ts` est une seule fermeture géante |
| WGSL | ≈ 8 300 lignes dans des chaînes TypeScript | Pas de coloration, de validation ni d'inclusion |
| Tests | 160 fichiers, ≈ 18 600 lignes, ~1 228 tests annoncés | Point fort réel |
| `index.html` | 935 lignes, **96 contrôles `o_*`**, 82 boutons | Panneau d'options en fourre-tout |
| Éléments mesurés | `getElementById`/`$()` : ~250 occurrences dans `main3d.ts`, `main.ts`, `panel.ts` | DOM impératif, pas de composants |
| Fichiers suivis par Git | **6 426**, dont `docs` 2 683, **`output` 2 652**, `benchmarks` 603, `src` 160, `tests` 160 | 80 % du dépôt n'est pas du produit |
| `.git` | 528 Mo | Alourdi par les preuves versionnées |
| Racine | 33 fichiers `.md` (BILAN, HANDOFF, PLAN, AUDIT…) | Plusieurs « sources de vérité » |
| `AGENTS.md` | ~15 paragraphes « Current execution » de 200 à 400 mots chacun | Illisible pour un humain, coûteux pour un agent |

### 2.2 Ce qui est bon (à préserver)

- **Infrastructure GPU défensive** : scopes de ressources, allocations transactionnelles, capture/readback sûrs, perte de device, `fixedStepClock`, profileur par passe, auto-qualité de rendu qui ne touche pas la physique. C'est rare et précieux.
- **Culture d'oracles** : CPU Float64 pour PBF/IPBF/APIC, harnais de scènes, tests de flottaison, de contact, de caméra, de WGSL.
- **Géométrie optique monde R31** : champ nodal, milieux, Snell/Fresnel/Beer par segments, preuves GPU. C'est le meilleur actif pour la refonte du rendu.
- **Produit d'atelier** : bibliothèque, undo/redo, export/import, scènes guidées, son, accessibilité travaillée (focus, tailles de cibles), identité en français.
- **Discipline** : pas de levier FPS sur la physique, qualité demandée vs effective, budgets mémoire.

### 2.3 Ce qui limite le produit

**Moteur.**

- PBF avec recherche de voisins : le coût de voisinage plafonne la population (c'est précisément la raison pour laquelle l'auteur de WebGPU-Ocean est passé de SPH à MLS-MPM : 30 000 particules au mieux sur GPU intégré en SPH, 100 000 en MLS-MPM).
- Trois itérations fixes, dissipation connue, rejet de IPBF, APIC jamais porté sur GPU.
- Corps flottants par *shape-matching* de 12 particules (3D) ou 8 (2D) : ce n'est ni un solveur unifié ni un couplage physique. La poussée d'Archimède est un sous-produit approché, d'où les lots AQ25-3/4 « sans double comptage ».
- Réordonnancement physique des particules par cellule → tout attribut doit suivre la permutation (notamment M4). Les difficultés M5/G1/N1 portent aussi sur le support du champ, les racines, la visibilité et la composition optique ; changer de solveur ne les résout pas automatiquement.
- Deux modes 3D (PBF, « Solides ») + IPBF expérimental + 2D distincte + oracle APIC : cinq chemins de simulation à maintenir.

**Rendu.**

- SSFR est monocouche : une seule profondeur visible. Les défauts récurrents (franges, lèvres festonnées, contours aux coins, tangences, racines multiples HF) viennent de là, pas d'un mauvais réglage.
- Trois renderers 3D + un renderer 2D qui n'ont pas le même modèle de verre, d'absorption ni de lumière.
- IBL : latlong procédural 128×64, ombres de lampes par disques, godrays à 2 × 5 échantillons, caustiques d'objets approchées.
- Pas de TAA documentée comme stable, pas de sortie HDR, pas de résolution temporelle.
- Les captures du 30 septembre le montrent : en 3D, l'eau à 6 000 particules est une nappe pâle, tachée de flocons blancs, dans un cadre blanc lourd ; en 2D, le contour de surface montre encore des « pièces de puzzle ».

**Interaction.**

- Agiter, orbiter, voler, placer des lampes, objets, verser : bien. Mais pas de saisie physique des objets, pas de pinceaux de matière, pas de retour dans le temps, pas de stylet/pression, tactile limité, pas de partage de scène, pas d'export vidéo ou maillage.
- L'eau n'est pas conservée dans une scène sauvegardée (« composition, pas état instantané »).

**Interface.**

- Notre propre critique du 12 septembre : design **23/40**, technique UI **12/20**, mobile 488 px de barre haute sur 844. Depuis, la barre est passée à deux rangées et une trentaine de contrôles.
- 96 réglages exposés, plus de 50 flags d'URL, trois modes (2D / Bassin 3D / Eau + objets) dont la différence est « opaque » (critique).
- Pas de design system : CSS inline dans `index.html`, DOM impératif (`getElementById` ~250 occurrences dans `main*.ts` et `panel.ts`).

**Processus.**

- 51 commits depuis le 1er septembre ; les quinze plus récents sont presque tous des lots d'encre ou de preuve. La période récente a livré principalement des **qualifications** (M1→M5, R31, RT3, G1, N1), pas de changement perceptible pour un utilisateur.
- Aucune mesure p95 isolée n'a été faite (reportée), donc aucun gain de fluidité n'est démontré.
- Les chaînes « rouge conservé / historique / SHA / history-N » multiplient les fichiers sans améliorer les décisions.

---

## 3. Où est l'état de l'art (octobre 2026)

| Domaine | Web (WebGPU) | Natif / production | Water2D aujourd'hui |
| --- | --- | --- | --- |
| Solveur | MLS-MPM sans voisinage : ~100 k/~300 k annoncés par WebGPU-Ocean, avec instabilités signalées ; MLS-MPM + SSFR narrow-range (Splash) | MPM/FLIP/APIC sur grilles creuses ; réglages et charges différents | PBF, CAP 12 k/6 k initiales ; croissance 100 k ; 22,2 ms p95 historiques à quatre itérations GTX, sans qualification du build courant |
| Multi-matériaux | MPM permet liquides, visqueux, granulaire par loi de matériau | Phases, viscosité par attribut, tension de surface | Un seul liquide ; mélanges en suspens |
| Couplage solide | Possible par SDF/impulsions sur grille | Bidirectionnel standard | Clusters shape-matching ; flottaison approchée |
| Surface | SSFR ; Jean Timex : marching cubes / raymarch | Maillage meshing anisotrope, rendu path-tracé | SSFR mono-couche + HF + billboards |
| Lumière | IBL HDR, ombres, caustiques projetées (Caustic Volume) | Transport complet | IBL procédural, caustiques approchées |
| Sortie | Canvas HDR/P3 (`toneMapping: extended`) | HDR10 | SDR |
| Déterminisme / rejeu | Rare | Caches, rewind | Non |
| Temporel | TAA, upscaling | DLSS/FSR | Non qualifié |
| Compat. navigateurs | Chrome/Edge ≥ 113, Safari 26 (WebGPU), Firefox 141/145+ selon plateforme ; **sous-groupes : Chrome/Edge 144+, absents de Safari et Firefox** ; immediates (push constants) arrivent en Chrome 149-150 | – | WebGPU requis ; sous-groupes en option |

Conséquences : les optimisations avancées (sous-groupes, immediates) doivent être **optionnelles avec repli portable**, Safari étant une cible réaliste.

Ce que ce tableau ne dit pas : qu'un MPM serait meilleur *pour notre cas*. Il est plus rapide et plus extensible, mais plus compressible et plus bruyant en surface libre. D'où une **porte de décision mesurée** (G-SOLVER) avant toute bascule, et un plan de repli.

---

## 4. Vision cible

> **Un atelier d'eau tangible, instantané et beau, qu'on manipule comme de la matière, qu'on observe comme un instrument, et qu'on partage en un lien.**

Principes produit (à valider dans `PRODUCT.md`, tâche RF-04) :

1. **L'eau d'abord** : l'interface s'efface, le fluide occupe l'écran.
2. **Réponse immédiate** : tout geste a un effet visible à la frame suivante.
3. **Une physique, un rendu, une optique** : pas de modes qui se contredisent.
4. **Simple par défaut, instrument à la demande** : mode Lab sans obstruer le jeu.
5. **Honnête** : ce qui est approximé est étiqueté ; la qualité est adaptée sans mentir sur la physique.
6. **Rejouable et partageable** : une scène, un lien, un replay.

### 4.1 Architecture cible

```mermaid
flowchart TD
  UI[Shell UI Preact + signals] --> REG[Registre de paramètres]
  UI --> TOOLS[Outils et entrées]
  TOOLS --> CMD[Commandes undoables]
  CMD --> DOC[Document de scène v3]
  REG --> SIM
  DOC --> SIM[SimBackend]
  SIM --> MPM[MLS-MPM 2D/3D]
  SIM --> RIG[Corps rigides]
  SIM --> MAT[Matériaux et colorant]
  SIM --> SEC[Particules secondaires]
  MPM --> FIELD[SurfaceField SDF borné]
  MAT --> FIELD
  FIELD --> TRACE[Traceur eau, verre, objets]
  RIG --> TRACE
  SEC --> TRACE
  TRACE --> LIGHT[Lumière, ombres, caustiques]
  LIGHT --> POST[TAA, bloom, HDR]
  SIM --> REPLAY[Timeline et rejeu]
  DOC --> EXPORT[Partage, vidéo, maillage]
```

### 4.2 Arborescence cible

```
src/
  app/        shell, routage, modes, persistance
  ui/         design system, composants, palette de commandes
  params/     registre typé (source unique UI, URL, stockage, uniformes)
  gpu/        contexte, cache de pipelines, pool, graphe de frame, profileur
  sim/
    core/     interface SimBackend, colliders, émetteurs, snapshots
    mpm/      MLS-MPM 2D/3D (fichiers .wgsl)
    rigid/    corps rigides et couplage
    materials/ eau, huile, miel, sable, colorant
    secondary/ écume, embruns, bulles
    shallow/  heightfield (scène « piscine »)
    pbf/      moteur actuel, gelé (oracle et mode précis)
  render/
    surface/  champ signé et traceur
    ssfr/     palier rapide
    lighting/ IBL, ombres, caustiques, volumétrie
    post/     TAA, bloom, tone mapping, HDR
    scene/    glTF/PBR, verre, bac
  io/         document, rejeu, exports
  audio/
```

Pendant la migration, tout le code neuf vit sous `src/next/**` avec la même structure ; la bascule déplace, elle ne réécrit pas.

---

## 5. Les cinq paris, avec argument et repli

### Pari 1 — MLS-MPM comme moteur principal

*Pourquoi :* le transfert particules↔grille évite la recherche de voisins et peut permettre davantage de particules. Les attributs suivent directement les particules si aucun tri n'est choisi ; RF-22 peut toutefois tester un tri de localité. Le couplage solide et les lois constitutives sont extensibles. Les sommes entières rendent leur accumulation indépendante de l'ordre, mais le **déterminisme de l'état complet reste un critère à démontrer**, avec bornes d'accumulation, synchronisation et journal d'entrées.
*Risques :* compressibilité, perte de volume, bruit de surface libre, stabilité aux grands pas.
*Mitigation :* correction de volume par passe supplémentaire (technique publiée), rigidité réglable, métriques de volume/densité au repos et porte G-SOLVER **avant** d'investir dans la suite.
*Repli :* PBF actuel reste produit ; le travail de rendu/UI ne dépend pas du solveur (interface `SimBackend`).

### Pari 2 — surface en espace monde unique

*Pourquoi :* c'est la racine des défauts optiques ; R31 a déjà prouvé le transport (Snell, Fresnel, Beer par segments, intervalles multiples). Le même champ sert caméra, ombres, caustiques, brouillard et exports de maillage.
*Risques :* coût de rayon, petites gouttes perdues, scintillement.
*Mitigation :* champ borné + saut des zones vides, rendu à échelle réduite + TAA, SSFR conservé comme palier.
*Repli :* SSFR + corrections ciblées, déjà en place.

### Pari 3 — le temps est un objet

Pause, ralenti (sans toucher la stabilité), pas à pas, **retour en arrière** par instantanés, enregistrement d'entrées. C'est ce qui transforme un jouet en instrument et permet comparaisons A/B et partage.

### Pari 4 — registre de paramètres comme source unique

Un paramètre = une déclaration (id, unité, bornes, défaut, niveau Simple/Lab/Debug, propriétaire, emplacement uniforme). On en dérive l'interface, la palette de commandes, la persistance versionnée, les flags d'URL, l'aide, les tests et la disposition des uniformes GPU. C'est le levier unique contre les 96 contrôles et 60 flags.

### Pari 5 — preuve proportionnée

Trois niveaux (L0 logiciel, L1 GPU court, L2 campagne de porte), un journal d'une page par vague, des artefacts bruts hors Git, un incrément **visible et jouable** à chaque vague, validé par une personne. Voir `PLAN-CODEX.md` §2.

---

## 6. Ce qu'on garde, fige ou abandonne

| Élément | Décision |
| --- | --- |
| `resourceScope`, profileur, `fixedStepClock`, `autoQuality3d`, `sceneDocument`/`scenePersist`/`editHistory`/`sceneLibrary`, `assetLoading`, `glbMesh`, `workshopAudio`, `keyboardMap` | **Réutiliser**, déplacer dans `gpu/`, `io/`, `ui/` |
| `opticalWorldGeometry*`, `opticalWorldTransport` (R31) | **Porter** vers le traceur du nouveau rendu |
| PBF 2D/3D, SSFR, heightfield, billboards | **Conserver** jusqu'à G-SWITCH puis décider : PBF et SSFR restent options « précis/rapide » ; heightfield devient scène « Piscine » ; billboards en vue debug |
| IPBF, Flex/shape-matching, APIC CPU | **Figer** (tests et oracles uniquement) |
| Encre 2D M1–M3 | Remplacée par le colorant de MPM-2D ; les oracles de conservation sont **réutilisés** |
| Encre 3D M4, M5-P, G1, N1 | **Gelée**, tag `ink-3d-freeze`, non portée automatiquement. Oracles conservés. RT3 reste un correctif général du produit actuel. |
| Lots AQ25, RG26, AS19 | **Rattachés** aux tâches RF (table au §7 du plan) ; plus de seconde file |
| Mode « Eau + objets » | **Supprimé** à terme : un seul solveur couplé |

---

## 7. Décisions retenues pour W0

Le 4 octobre 2026, l'utilisateur a autorisé la poursuite (« ok, vas-y ») après la revue Codex. Les choix ci-dessous cadrent W0 ; G0 et la bascule finale restent des validations humaines séparées.

| # | Décision | Défaut proposé | Si refus |
| --- | --- | --- | --- |
| D1 | Prototyper MLS-MPM ; basculer seulement si G-SOLVER l'accepte | Oui | Amélioration PBF (voir plan, repli S) |
| D2 | Autoriser `preact` + `@preact/signals` (~10 kB) pour le shell UI, en rupture de « zéro dépendance runtime » | Oui, UI seulement | Web Components maison, plus de code |
| D3 | Geler la piste encre 3D (M4→N1) | Oui | Reprise séparée après G-RENDER |
| D4 | Autoriser Codex à réécrire la section « Current execution » d'`AGENTS.md` (archive conservée) | Oui | Coexistence avec pointeur en tête |
| D5 | Purge de l'historique Git (528 Mo) | **Non** (on arrête d'ajouter) | `git filter-repo` sur validation explicite |
| D6 | Langues d'interface | FR + EN | FR seul |
| D7 | Matériel de qualification | Apple Metal local pour démarrer ; autres GPU **non qualifiés** ; second GPU obligatoire avant G-SWITCH | G-SWITCH reste ouvert sans ce second appareil |

Sources primaires de la revue : [WebGPU-Ocean](https://github.com/matsuoka-601/WebGPU-Ocean#implementation-details-of-mls-mpm), [MLS-MPM/CPIC et couplage rigide](https://yuanming.taichi.graphics/publication/2018-mlsmpm/), [WGSL : atomiques et représentation numérique](https://www.w3.org/TR/WGSL/#atomic-builtin-functions). Les performances citées ne constituent pas une comparaison locale. Les capacités navigateur doivent être détectées et qualifiées, sans déduire leur disponibilité des versions de ce tableau.

Contraintes héritées et conservées : Portly pour tout serveur/job, CPU et GPU séquentiels, pas de GitHub Actions, pas de FFT ocean / Hillaire / DOF cinématique, aucune adaptation de la physique selon les FPS, pas de déploiement, changements locaux préservés.
