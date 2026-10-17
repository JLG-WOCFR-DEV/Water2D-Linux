# Water2D — feuille de route

Mise à jour : 12 octobre 2026. La refonte avance par incréments derrière
`?engine=next`, avec maintien du produit actuel jusqu'à une bascule mesurée.

**13 octobre :** la file de travail unique est le [plan V2](docs/refonte-2026-10/PLAN-V2.md)
(tranches jouables T0→T5, missions Claude/Codex/Grok, [cadre des agents](docs/refonte-2026-10/agents/CADRE.md)).
Le [plan d'exécution précédent](docs/refonte-2026-10/PLAN-CODEX.md) garde ses contrats et règles ; les sections
ci-dessous décrivent l'état atteint avant le plan V2. Le [bilan et les décisions](docs/refonte-2026-10/README.md) donnent le
périmètre ; le [journal W0](docs/refonte-2026-10/journal/W0.md) donne les preuves
et les limites initiales ; le [journal W1](docs/refonte-2026-10/journal/W1.md)
consigne les fondations en cours.

| Vague | Livrable | État | Décision |
| --- | --- | --- | --- |
| W0 | Archivage, hygiène, verify, baseline, produit/design | Réserves RF-01/RF-03/RF-04 | G0 technique non acquis ; incrément visible accepté |
| W1 | Contrats complétés, shell, spikes MPM et surface/traceur | RF-10/RF-11/RF-15/RF-40 réalisés ; RF-41 livré pour revue ; prévisualisation eau GPU à couplage approché ; cache/pool RF-12, scène v4 et calibration spatiale/caméra XY v0/v1 RF-14, manifeste SI et diagnostics RF-20 (repos, rupture, impact, versement, colorant CPU 2D préliminaires), repos MPM GPU 2D sur 60 s mesuré mais non qualifié (maille repliée, surface effondrée), oracle MPM f64 2D/3D à parois planes et canaux de transfert séparés ; projection nodale f64 à parois fixes maintenant le repos symétrique 60 s, encore hors GPU/produit ; six snapshots RF-30, champ isotrope GPU `r16float`, témoins matériels 2D/3D et couverture antialiasée RF-31 préparatoire (aucune surface retenue) | Scénarios RF-20 complets, surface libre et mouvements prolongés à qualifier avant intégration de la pression, coins/transition de l'oracle, intégration RF-12/14, doigt physique, trois méthodes RF-31 complètes en 3D à résolution/coût comparables ; G0 sous réserves |
| W2 | Backend, couplage solide, rendu et outils intégrés | Prototypes préparatoires : contacts des billes avec masses/inertie/friction ; pression–bille 2D et contacts bille–nœuds sur impact, glissement et translation ; balayage GPU à un corps avec rejets bornés et publication conditionnelle, puis pont P2G→bille→G2P sur 12 pas à quantité de mouvement suivie ; intégration des statuts au backend à qualifier ; champs radiaux GPU bornés et conservés dans un document v4 local. Backend, couplage complet, scène v4 intégrale et monde extérieur à venir | G-SOLVER : MPM ou repli PBF qualifié |
| W3 | Matière, lumière, interactions, temps et exports | À venir | G-RENDER et G-UX |
| W4 | 2D, mobile, accessibilité, performance et migration | À venir | G-SWITCH : deux GPU et revue utilisateur |
| W5 | Retrait des chemins remplacés et documentation finale | À venir | Liste de sortie, sans déploiement |

Le [spike RF-21 du 12 octobre](docs/refonte-2026-10/baseline/rf21-rest-projection-2026-10-12.md)
maintient en f64 le repos 60 s et un ballottement 5 s (période provisoire
≈1,16 s) avec une projection nodale à parois fixes. Une
[matrice de cinq profondeurs/gravités](docs/refonte-2026-10/baseline/rf21-slosh-scaling-2026-10-12.md)
suit le repère linéaire, encore en CPU exploratoire. La [sonde PBF 2D](docs/refonte-2026-10/baseline/rf20-pbf-sloshing-si-2026-10-12.md) relève avant vague un tassement et 10,5–11,3 % d'aire candidate perdue au repos. Surface libre explicite,
dissipation, résolution, GPU et intégration restent à qualifier avant G-SOLVER.
Le [prototype de champ partagé](docs/refonte-2026-10/baseline/rf21-rf31-shared-field-2026-10-12.md)
relie en 2D CPU le masque de pression au même potentiel particulaire que
la surface candidate ; SDF, 3D et rendu produit restent ouverts.
L'[opérateur GPU RF-21](docs/refonte-2026-10/baseline/rf21-pressure-apply-gpu-2026-10-12.md)
applique une pression f64 de recherche sur la vraie grille P2G avec une
sortie candidate protégée. La [préparation GPU bornée](docs/refonte-2026-10/baseline/rf21-pressure-prepare-gpu-2026-10-12.md)
calcule aussi masque et RHS depuis les particules. La [chaîne CG GPU](docs/refonte-2026-10/baseline/rf21-pressure-solve-gpu-2026-10-12.md)
relie désormais résolution, publication et G2P sur cinq états 2D. Le
[run multipas](docs/refonte-2026-10/baseline/rf21-pressure-multistep-gpu-2026-10-12.md)
garde repos et vague 5 s sur Metal, sans refus ni inversion. L'[index spatial GPU](docs/refonte-2026-10/baseline/rf21-pressure-bins-gpu-2026-10-12.md)
prépare seul un champ de 100 k particules ; coût du pas complet, amas, corps,
débordement et 3D restent ouverts. Le [pas complet](docs/refonte-2026-10/baseline/rf21-pressure-large-step-gpu-2026-10-12.md)
réussit à 8 192, mais CG refuse 100 k ; le [prototype multi-niveau](docs/refonte-2026-10/baseline/rf21-pressure-multilevel-2026-10-12.md) converge en f64, mais sa [mesure Metal](docs/refonte-2026-10/baseline/rf21-pressure-multilevel-gpu-2026-10-12.md) écarte cette réalisation CSR à nombreux dispatchs comme gain de cadence. La [sonde PBF 100 k](docs/refonte-2026-10/baseline/rf25-pbf-scale-100k-2026-10-12.md) mesure le repli sans trancher G-SOLVER. La [face géométrique RF-23](docs/refonte-2026-10/baseline/rf23-geometric-tank-face-2026-10-12.md) ferme le flux de paroi en f64 ; le [raffinement 8→27→64 particules](docs/refonte-2026-10/baseline/rf23-refined-cloud-boundary-2026-10-12.md) isole un écart précoce lié au bac. Le [raccord au rebord revu](docs/refonte-2026-10/baseline/rf23-rim-channel-pressure-2026-10-12.md) conserve l'impulsion locale, mais APIC réintroduit une divergence cellulaire ; l'[alternance cellule/APIC](docs/refonte-2026-10/baseline/rf23-alternating-constraints-2026-10-12.md) demande 58 cycles. L'[oracle conjoint f64](docs/refonte-2026-10/baseline/rf23-joint-constraint-projection-2026-10-12.md) satisfait les deux contraintes en un passage ; le [champ commun hors paroi](docs/refonte-2026-10/baseline/rf23-common-free-space-2026-10-12.md) supprime l'écart dû au découpage artificiel. Le [transfert mixte au rebord](docs/refonte-2026-10/baseline/rf23-hybrid-rim-transfer-2026-10-12.md) confirme les bilans, mais laisse l'écart maximal inchangé ; une collision balayée détecte le franchissement auparavant manqué. Le [transfert à trois régions](docs/refonte-2026-10/baseline/rf23-three-region-transfer-2026-10-12.md) supprime une fuite P2G, mais refuse un coin non convexe et coupe un passage libre ; le [découpage en fragments](docs/refonte-2026-10/baseline/rf23-geometric-fragment-topology-2026-10-12.md) mesure les ouvertures mais saute au rebord. Le [transfert par régions convexes](docs/refonte-2026-10/baseline/rf23-convex-cover-transfer-2026-10-12.md) rend les poids continus sans canal traversant un solide ; l'[oracle à cellules disjointes](docs/refonte-2026-10/baseline/rf23-disjoint-world-pressure-2026-10-12.md) projette les flux sur le bac ouvert avec une occupation fixe. Le [raccord P2G–faces](docs/refonte-2026-10/baseline/rf23-visible-face-coupling-2026-10-12.md) montre qu'une projection des slots recrée du flux après PIC ; la projection particulaire le ferme à pose fixe. Le [prototype APIC](docs/refonte-2026-10/baseline/rf23-visible-face-apic-2026-10-12.md) étend la contrainte aux affines et garde le flux fermé après P2G ; masses géométriques, premier moment, [bilan matériel RF-23/31](docs/refonte-2026-10/baseline/rf23-rf31-material-volume-grid-2026-10-12.md), [normalisation discrète Metal](docs/refonte-2026-10/baseline/rf31-discrete-volume-gpu-2026-10-12.md) et [transport conservatif dans le monde](docs/refonte-2026-10/baseline/rf23-world-volume-transport-2026-10-12.md) préparatoires ; interface physique, réactions et multipas restent requis avant RF-23/G-SOLVER.

## IA / effort — refonte complète W0→W5

Le [plan d'exécution](docs/refonte-2026-10/PLAN-CODEX.md) détaille chaque RF et
reste l'unique file de travail. **Astra** (raisonnement très élevé) cadre les
diagnostics, contrats et prototypes physiques difficiles ; **Sol** (élevé)
réalise, intègre et valide le moteur. Sol (moyen) prend aussi les tâches UI et
documentaires après validation des API, conformément au choix du 11 octobre.
L'effort S/M/L/XL décrit la complexité, pas une durée ni un budget de tokens.

| Vague | Lots RF et sortie | IA / raisonnement | Effort | Preuve et porte |
| --- | --- | --- | --- | --- |
| W0 | RF-01/03/04 : dépôt, 12 scènes, baseline, produit/design | Astra très élevé : protocole/revue ; Sol élevé : exécution | S–M | Deux runs de 600 frames isolés, ±10 %, relecture PRODUCT/DESIGN ; **G0** |
| W1 | RF-12/13/14/20–22/30–32/40–42 : runtime, scènes, harnais, mesures et spikes | Astra très élevé : contrats/solveur/surface ; Sol élevé : code/GPU, moyen : UI | M–L | L0 par tâche, L1 GPU, comparaisons physiques avant correction ; G0 reste préalable à la qualification |
| W2 | RF-23–25/33–35/43–44 : backend, corps, vagues, surface, outils et champs radiaux | Astra très élevé : lots XL/revue ; Sol élevé : prototype/intégration | L–XL | Sept lots physiques ci-dessous, monde extérieur, billes et champs ; **G-SOLVER** MPM ou PBF qualifié |
| W3 | RF-26–28/36–39/45–49 : encre soluble, huile séparée, optique, gestes, temps et exports | Astra très élevé : couplage/optique ; Sol élevé : moteur, moyen : UI | M–XL | Bilan matière, stabilité et essais humains ; **G-RENDER** et **G-UX** (4/5 sans aide < 60 s) |
| W4 | RF-50–55 : 2D, mobile, a11y, performances, migration et références | Astra élevé : diagnostics ; Sol élevé : intégration/qualification | M–XL | Apple Metal et second GPU, L2 et revue ; **G-SWITCH** sur décision explicite de l'utilisateur |
| W5 | RF-60–62 : retrait des chemins remplacés, documentation et liste de sortie | Sol élevé ; revue Astra des risques | S–L | Seulement après G-SWITCH ; verify, compatibilité et liste de sortie |

Chaque XL commence par un prototype borné puis une revue. Les pistes
indépendantes peuvent avancer en parallèle ; les campagnes GPU restent
séquentielles. L0 est requis à chaque tâche, L1 à chaque changement GPU et L2
à chaque porte. Le goal couvre W0→W5 et RF-26 (encre/huile), hors extensions
X1–X7 et déploiement. Un lot achevé ne clôt pas le goal.

## IA / effort — cohérence physique

Synthèse de l'[ordre détaillé du plan](docs/refonte-2026-10/PLAN-CODEX.md#ia-effort-physique),
file de travail unique. L'audit du 11 octobre relève des défauts dans le code ;
leur ampleur reste à mesurer. L'incrément actuel est une **prévisualisation
fonctionnelle à couplage approché** ; les corrections ci-dessous sont ouvertes.

Répartition actuelle ci-dessus ; la [décision historique du 27 septembre](docs/archive/ROADMAP-2026-10-03.md#ordre-actif-ia--effort--validé-le-27-septembre)
reste archivée. Astra cadre les diagnostics difficiles, Sol réalise et valide.
Le raisonnement est distinct de la complexité : **S** borné, **M** plusieurs
composants, **L** moteur + intégration, **XL** recherche → prototype → réalisation.
Ces tailles ne sont ni des durées ni des budgets de tokens.

| Ordre | Lot / rattachement | IA et raisonnement | Taille | Preuve de sortie |
| --- | --- | --- | --- | --- |
| 0 | Mesurer les défauts — RF-20 | Astra très élevé : protocole ; Sol élevé : harnais | M | Avant correction : impulsion, immersion, période des vagues, volume |
| 1 | Collisions respectant les masses — RF-24 | Sol élevé ; revue Astra élevée | M | Masses égales/différentes ; quantité de mouvement conservée ; dissipation cohérente |
| 2 | Flottabilité cohérente — RF-24 | Astra très élevé, puis Sol élevé | L | Équilibre selon densité/volume immergé ; léger/neutre/lourd ; aucun double comptage |
| 3 | Échanges réciproques eau–corps — RF-24 | Astra très élevé, puis Sol élevé | XL | Impulsions opposées, forces externes comptabilisées ; impact et mouvement continu |
| 4 | Propagation et réflexion des vagues — RF-20/23 | Astra très élevé : modèle/frontières ; Sol élevé : réalisation | L | Période, profondeur/gravité, réflexion, travail du piston |
| 5 | Surface fidèle au fluide — RF-31/33/34 | Astra très élevé, puis Sol élevé | XL | Même état physique ; volume, contacts et mouvement cohérents |
| 6 | Grandes vagues et débordement — RF-20/23/31/34 | Astra très élevé : prototype ; Sol élevé : intégration | XL | Crêtes/nappes/gouttes sans écrêtage physique ; bilan dans/hors bac |

Chaque XL commence par un prototype borné et une revue. Les prérequis RF-12/14
et backend restent applicables ; **G-SOLVER** décide MPM ou repli PBF qualifié.
La cohérence physique précède l'enrichissement des caustiques, de l'écume et des
mélanges huile/encre. Les billes ont masse et contacts dans l'aperçu ; leur
flottabilité et leur couplage réciproque restent à intégrer et qualifier. Les
sphères attractives/répulsives persistantes exercent une force externe bornée,
avec portée et intensité réglables (RF-14/23/43/44). Une nouvelle version de
scène sépare bac et monde extérieur, sans casser le contrat v1 gelé ; son lecteur transitoire garde les v0/v1 historiques et refuse une projection v4→v3 avec perte. L'encre
soluble et l'huile immiscible relèvent de RF-26. G0 reste sous réserves ;
G-SWITCH exige toujours deux GPU et la décision utilisateur.

## Ce qui reste acquis

- PBF, scènes, undo, bibliothèque, ressources GPU défensives et oracles sont
  conservés. R30/R31, M1–M5, RT3, G1 et N1 restent historiques sous leurs SHA.
- L'encre 3D M4/M5/G1/N1 est gelée au tag `ink-3d-freeze`. RT3 demeure un
  correctif général du produit actuel. Aucune campagne historique n'est rejouée.
- La [feuille de route précédente](docs/archive/ROADMAP-2026-10-03.md) et les
  [statuts détaillés](docs/archive/agents-current-execution-2026-10-03.md) sont
  archivés. Les lots AQ25/RG26/AS19 sont rattachés aux RF dans le plan.

## Règles durables

Portly pour les serveurs et jobs ; CPU puis GPU, sans concurrence de campagnes ;
Vitest avec un worker. Aucun levier FPS sur la physique, aucune purge Git,
aucun déploiement ni GitHub Actions. Les autres projets et changements locaux
sont préservés. Apple Metal local est la première cible ; toute autre cible
reste non qualifiée jusqu'à sa propre preuve. Le second GPU est obligatoire
pour G-SWITCH.

Les portes utilisent un JSON et une page Markdown. Les bruts restent locaux,
avec références visuelles sélectionnées et journal par vague. La réduction du
nombre de fichiers ne justifie jamais la perte d'une preuve référencée.
