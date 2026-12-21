# Opus · Du lâcher du galet à la dernière goutte

Plan d’exécution du 20 décembre 2026 · Water2D · E1b, E2, E3 et prolongements R17, R18, E5–E6. **Statut proposé, aucune nouvelle mesure.** Les seuils marqués « cible » servent à trancher une expérience. Ils restent à calibrer. Les noms de modules, de champs et de cas introduits dans ce plan sont des propositions.

**Résultat à montrer.** Au premier geste, une vague passe le bord. Une partie retombe dans le bac, une partie s’étale sur le bois, quelques gouttes restent sur la vitre. Lorsque la vague a disparu, un filet rejoint la flaque. On peut reprendre le même galet, retrouver jusqu’à la dernière goutte l’état d’avant le geste et recommencer ailleurs. Toute l’eau visible a une origine vérifiable.

**État au 20 décembre.** Lots 0, 1 et 2 faits ([journal](journal/opus-eau-surfaces.md)). Les marges de 5 et 2,3 mm fuient seules et sont écartées. Le solveur prenait le verre pour de l'air et poussait l'eau par-dessus le bord : corrigé (après l'impact, 162 mL dehors à +29 s au lieu de 229). Le lot 2 montre que 18 % de l'eau de l'impact passe par-dessus le rebord du plateau. Prochain : lot 3.

**Première mission à donner à Opus**

> Lis le cadre, vérifie quelle révision possède le galet tenu, puis exécute les lots 0 et 1. Livre un témoin reproductible et le test de 10 mL sur une grille CPU avec redistribution entière. Indique sur quel premier cas le calcul échoue si le total varie. Garde le pilote hors accueil et l’image actuelle intacte. Dès que les deux lots passent, branche l’observation des impacts du lot 2, sans enlever d’eau. Laisse dans le journal la commande exacte et le prochain test rouge. N’engage aucune publication.

Ce plan précise la [feuille E1–E8](roadmap-environnements-2026-12.md). Conserver le [cadre des agents](agents/CADRE.md), les [fiches R15–R24](roadmap-realisme-2-2026-12.md) et le [journal E1a](journal/E1a-mesures.md). Les règles de la machine priment pour les fenêtres et les captures. Les parties de simulation sont spécifiées ici pour qu’Opus puisse mener une tranche complète ou intégrer le travail de Neon. Si Neon intervient, lui confier les écritures physiques des lots 2 à 5 et 7 à 8. Opus garde l’oracle, la revue des contrats, le banc, le rendu et le geste. Désigner un seul auteur à la fois pour le solveur principal et pour le runtime.

## Chemin de livraison

| Ordre | Preuve attendue avant de passer à la suite | Dépendance et repli |
| --- | --- | --- |
| [0 · Témoin](#lot-0) | Même lâcher à la même date, chiffres et empreintes reproductibles | Si le galet tenu manque, avancer sur 1 et les tests synthétiques de 6 |
| [1 · Comptabilité](#lot-1) | 10 mL, 10 000 pas, aucune unité perdue | Aucun GPU requis |
| [2 · Géométrie](#lot-2) | Chaque impact a une cause et une destination, simulation témoin inchangée | Enregistrer les candidats uniquement |
| [3 · Transfert](#lot-3) | L’eau quitte APIC une fois, atteint sa cible et survit au rejeu | Désactiver tout le transfert si une destination manque |
| [4 · Transport](#lot-4) | Une flaque s’étale, s’arrête et respecte les obstacles | Garder les dépôts immobiles comme témoin |
| [5 · Reprise](#lot-5) | Même état après une pause, une bifurcation ou une reprise tardive | Réserver la mémoire du point de reprise dès le lot 1 |
| [6 · Bois](#lot-6) | Lecture cohérente au pied de la vitre et à travers le verre | Essais synthétiques dès 1, branchement après 3–5 |
| [7 · Verre](#lot-7) | Une goutte descend et alimente réellement le bureau | Film continu avant les gouttes isolées |
| [8 · Perles](#lot-8) | Fusion, immobilisation, redémarrage, résidu nul | Conserver le film quand on manque de places |
| [9 · Atelier](#lot-9) | Refaire, essuyer, remplir, utiliser le bac classique | Rester en développement jusqu’au verdict |
| [10 · Qualification](#lot-10) | Mesures par appareil et décision documentée | Conserver l’accueil existant si un critère manque |
| [11 · Suite](#lot-11) | Bulles, verre à boire et bouée évalués séparément | Aucun de ces essais ne bloque la flaque |

**Trois jalons de revue.** Après 3, montrer le bilan sur quelques ticks entourant la première sortie. Après 6, faire juger une prise complète du repos au repos dans le pilote, avec le bois visible. Après 9, faire essayer le même geste sans explication puis la reprise. Un défaut de conservation se corrige avant tout réglage optique. Les essais de rendu restent locaux et isolés tant que le verdict O1 est en attente.

## Ce que les articles changent dans le plan

Sources primaires consultées le 20 décembre 2026. La colonne de droite décrit les choix pour Water2D. Les articles ne garantissent ni le coût WebGPU ni la précision de ces adaptations.

| Lecture et résultat utile | Décision expérimentale pour Opus |
| --- | --- |
| Waseem et Hong, [Real-Time Two-Way Fluid–Rigid Body Interaction via SDF Coupling with GPU-Accelerated SPH and Volumetric Rendering](https://www.mdpi.com/2227-7390/14/11/1845), MDPI, *Mathematics*, 2026, notamment §4.5.2 et §6. Les pistes annoncées incluent une poussée intégrée par pression et des champs de distance précalculés. | Garder APIC, la pression et les formes existantes. Reprendre le tore comme épreuve de géométrie et de couple au lot 11. Ne pas importer leur coefficient de poussée ni extrapoler leurs images/s à notre matériel. |
| Wang, Mucha et Turk, [Water Drops on Surfaces](https://faculty.cc.gatech.edu/~turk/my_papers/droplet.pdf), ACM TOG, 2005, [DOI](https://doi.org/10.1145/1073204.1073284). Le champ de distance est prolongé dans le solide. Le modèle distingue recul, avance sur surface humide et avance sur surface sèche. | Aux lots 4 et 8, comparer trois seuils de mobilité avec un témoin sans mémoire. Ce modèle réduit ne calcule pas l’angle par surface virtuelle. Réserver l’essai sur champ de distance au verre E6. |
| Wang, Miller et Turk, [Solving General Shallow Wave Equations on Surfaces](https://sites.cc.gatech.edu/gvu/people/faculty/greg.turk/paper_pages/2007_shallow_waves/index.html), symposium ACM/Eurographics SCA, 2007. Une couche mince peut évoluer sur une surface, avec des schémas implicites pour les forces. | Commencer par une grille plane et des flux limités explicites. Comparer à un schéma plus coûteux uniquement si la stabilité oblige à multiplier les sous-pas. Une nappe qui décolle reste en 3D. |
| Wretborn, Flynn et Stomakhin, [Guided Bubbles and Wet Foam for Realistic Whitewater Simulation](https://doi.org/10.1145/3528223.3530059), ACM TOG, 2022, [article des auteurs](https://joel.wbn.se/files/Publication-Guided_Bubbles_And_Wet_Foam/Guided_Bubbles_And_Wet_Foam.pdf). Les bulles sont couplées à l’écoulement, puis la mousse suit la surface avec un traitement distinct. | Au lot 11, tester la continuité d’une bulle jusqu’à la mousse après avoir fiabilisé la détection d’air. Le guidage par resimulation locale et le SPH complet restent hors du premier essai. |

Pour chaque paramètre, écrire son unité, son origine et sa plage. Une valeur de matériau non mesurée porte la mention « réglage visuel » ou « hypothèse de banc ». Pour toute nouvelle constante physique, conserver titre, éditeur, année, URL et date de consultation avec la donnée. Distinguer une correspondance visuelle, une loi physique vérifiée et une tolérance numérique.

<a id="lot-0"></a>

## Lot 0 · Partir du bon galet

### Établir la base

1. Lire `git worktree list`, `git status -sb`, `git log -3 --oneline` et le diff du pilote. Lors de la rédaction, le dossier principal pointe sur `441aa62a` (sonde de pression), la branche `fix/water-realism` sur `f9facd34` (pilote) et le galet tenu se trouve dans des modifications locales de `Water2D-wt-realism`. Ces références peuvent évoluer. Ne pas fusionner ni écraser des travaux étrangers pour reconstruire le témoin.
2. Repérer ensemble `src/next/content/scenes/aquariumTableScene.ts`, `src/next/play/held.ts`, `tests/nextAquariumTable.test.ts`, `docs/refonte-2026-10/journal/E1b-pilote.md` et le cas `P-large-impact+3` de [realism-bench](../../scripts/realism-bench.mjs). Le dernier doit appeler `releaseBody` sur le corps existant. Si le banc crée un second objet, changer de base de travail. Utiliser un worktree propre à la session pour le code.
3. Relever le SHA et les modifications locales incluses dans chaque mesure. Consigner les paramètres et les empreintes de l’état initial. Garder les résultats dans des dossiers distincts. Aucune intervention sur le commit de la sonde, les prototypes ou la version en ligne.
4. Le témoin est le pilote **large**, en développement, route `#/play/aquarium-table`. Gravité verticale, eau douce, bureau horizontal, aucun robinet automatique. Conserver `debordement` à part comme témoin de robinet et de réserve. Le mode « Aquarium ouvert » de l’atelier qui comptabilise des sorties définitives garde sa sémantique.

### Repères pour détecter un mauvais protocole

- Ouverture nominale 216 × 144 mm, maille Standard 7,2 mm, bord à environ 108,2 mm, eau initiale à 99 mm, domaine haut de 288 mm. Lire les faces des boîtes et le niveau au repos pour calculer la marge réelle. Le jeu géométrique de 0,2 mm par face compte.
- Le galet de granite a un rayon nominal de 35 mm. Centre à (50, 200, 20) mm dans le repère du bac. Les 20 cm sont mesurés depuis le bureau. Le centre descend d’environ 10 cm avant d’atteindre le plan de l’eau. La forme touche l’eau plus tôt. Enregistrer séparément instant de lâcher, premier contact et première sortie.
- Le volume sphérique équivalent est de 179,6 mL. Un millimètre sur l’ouverture nominale vaut 31,104 mL. Une marge de 9 mm donne environ 280 mL, une marge de 5 mm environ 156 mL. Pour conclure sur le déplacement statique, mesurer le volume réellement immergé et vérifier une descente lente. Le rayon seul ne donne pas la géométrie de contact du galet précalculé.
- Le journal du 18 décembre rapporte, sur GTX 1070 en Standard, 20 s au sec puis, dans des essais distincts, environ 170 mL dehors à 3 s du lâcher, 186 et 187 mL aux coins et aucune traversée des vitres. Le lâcher est à 1 s, donc lire ces trois volumes à **4 s simulées**. Les 190 mL à 8 s de l’essai précédent concernent un galet ajouté. Refaire la série avec le galet tenu avant de comparer.
- La proximité maximale rapportée de 662 particules près des limites ne prouve pas 662 rebonds. Le banc compte une bande de 1,5 maille. L’ancienne mesure d’environ 30 mL contre la limite large justifie de distinguer proximité, franchissement et collision au lot 2.

### Expériences de contrôle

**Sans effet nouveau**, répéter repos, impact à +1, +3 et +8 s, coin droit et gauche. Ajouter au pilote un repos de 60 s, une impulsion centrale qui retombe, un lâcher lent et un geste contre le bord. Conserver les cas A0–A5 sur leur scène d’origine. Un cas sans lignes de résultat est un échec du banc. Pointer le premier tick divergent si les répétitions diffèrent.

**Marge.** Garder les vitres alignées. Tester séparément le plan voisin annoncé à environ 2,3 mm puis, si possible, une variante à 5 mm par remplissage contrôlé à maille imposée dans le banc. Laisser reposer avant déclenchement. Mesurer la médiane des hauteurs intérieures, loin des vitres. Consigner maille, masse et marge obtenues. Si le moteur recalcule la maille, classer le résultat comme changement de résolution. Rejeter une variante qui fuit seule. Ne jamais présenter le test à 2,3 mm comme celui à 5 mm.

**Sortie.** Le corps est tenu pendant tout le repos. Aucun dépôt, aucune fuite. Le lâcher fait sortir de l’eau trois fois de suite. Les cas miroir sont expliqués par face. Cible d’enquête si l’écart relatif dépasse 5 % de leur moyenne. Ne pas imposer une identité binaire entre les deux coins.

<a id="lot-1"></a>

## Lot 1 · Prouver la conservation avant de dessiner

### Contrat commun

Créer, par exemple, `src/next/liquid/spill/` pour les types purs, l’oracle et les conventions de stockage. Garder les ressources WebGPU dans l’adaptateur APIC et la vue en lecture seule côté rendu. Aucun import de l’interface dans les calculs. Prévoir un mode de développement par configuration de scène, par défaut désactivé. Les autres scènes gardent leurs allocations et leurs variantes de noyaux.

| Donnée proposée | Champs minimum | Propriétaire et durée |
| --- | --- | --- |
| `SpillSurface` | Identifiant stable, repère en mètres, normale, aire des cellules, dimensions, masque, voisinage aux bords | Construite une fois depuis la scène, partagée entre simulation, rendu et banc |
| `ImpactCandidate` | Tick, sous-pas, index canonique, fraction du trajet, type de contact, cible, point et vitesse avant projection | Tampon temporaire GPU, réinitialisé à chaque sous-pas |
| `SpillDeposit` | Identité du candidat, indices et parts entières, impulsion tangentielle, état de consommation | Transitoire si intégralement consommé avant le point de sauvegarde |
| `SurfaceState` | Volume entier, deux composantes de mouvement, état d’accrochage, mémoire d’humidité si elle affecte la mobilité | Double tampon pendant le calcul, une copie canonique dans l’historique |
| `SpillFlight` | Position, vitesse, volume, source, tick de départ et destination attendue si connue | Physique, du franchissement extérieur à l’atterrissage |
| `BeadState` | Identifiant, face, UV en mètres, vitesse tangentielle, volume, état collé/mobile | Physique à partir du lot 8 |
| `SpillLedger` | Volumes instantanés, ajouts, retraits, sorties, diagnostics, tick et révision de branche | État persistant. Les compteurs de diagnostic peuvent être reconstruits s’ils ne commandent rien |
| `SpillView` | Champs dérivés de hauteur, normale et couverture, tick et révision | Rendu uniquement, régénérable sans avancer le temps |

**Bilan en fin de tick.** Définir les ensembles de façon disjointe. Le vol ci-dessous ne contient que les gouttes déjà détachées du solveur. Un objet qui entre dans l’eau déplace le liquide sans en ajouter.

```text
source = initial + émis_effectivement
stock  = APIC_actif + attente + vol_transféré + table + films + perles + réserve_de_recyclage_remplie
résidu = source - stock - essuyé - sorti_définitivement
attendu = 0 unité
```

La réserve vierge ne compte jamais dans la source. Une pompe qui recycle fait un transfert interne. Un jet visuel, un reflet, la mousse décorative et une trace humide ont chacun un volume comptable nul. Le total « dehors » se décompose en APIC extérieur, stock transféré extérieur et éventuelles sorties selon la question posée. Fournir séparément le stock présent et le cumul exporté. Les compteurs de passages aller et retour ne sont jamais des stocks.

### Unité et bornes

1. Reprendre [particleLitres](../../src/next/liquid/apic/materials.ts). Une particule vaut 1 024 unités dans un essai à résolution fixe. À 7,2 mm, elle vaut 46,656 µL et une unité vaut 0,0455625 µL. Un dépôt de 10 mL arrondi une seule fois donne **219 479 unités**, soit 10,0000119375 mL. Recalculer avec la maille effective du cas. Un changement de qualité impose une reconstruction cohérente ou un nouveau départ explicite.
2. Stocker le volume en entier non signé, le mouvement dans des composantes distinctes. Vérifier au chargement la borne du volume concentré, celle des produits intermédiaires, des sommes de voisins et des compteurs de longue durée. Par exemple 524 288 particules × 1 024 tiennent dans un `u32`, mais leur produit par un poids de 65 536 déborde. Utiliser quotient et reste, fractionnement ou arithmétique étendue testée. Oracle CPU en `bigint` pour les extrêmes.
3. Définir l’impulsion spécifique stockée, par exemple volume × vitesse tangentielle. Additionner les arrivées en ordre fixe ou en entiers signés avec une borne démontrée. Rapporter l’erreur de quantification et l’impulsion dissipée au contact. Ne pas déduire une conservation de l’énergie du seul bilan en eau.
4. Si plusieurs cellules reçoivent une même arrivée, retirer les cellules interdites et renormaliser. Distribuer les parties entières puis les unités restantes aux plus grands restes, égalités départagées par indice stable. Exemple avec un stock de 7 et trois poids égaux, obtenir 3, 2, 2 dans l’ordre choisi. Aucune destination admissible implique un refus sans débit.
5. Pour tout tampon physique, écrire le nombre d’octets par élément, la capacité, le nombre de copies par instantané et le coût total avec l’anneau. Exemple à 16 octets par cellule, un état de table 128 × 96 coûte 192 Kio, 256 × 192 coûte 768 Kio. Les deux états de travail, les flux temporaires, le film et le vol s’ajoutent. Le budget de retour arrière concerne ses copies, pas toute la mémoire vive du moteur.

### Oracle CPU et vecteurs de test à réutiliser sur GPU

Proposer `tests/nextSpillLedger.test.ts` et `tests/nextSpillTransport.test.ts`. Sur 8 × 8, injecter les tableaux d’entrées, les masques et les flux demandés. Sauvegarder en cas d’erreur la graine, le premier pas, la cellule, ses voisins et le résidu. Fixer la graine des essais aléatoires.

| Cas | Opération | Résultat requis |
| --- | --- | --- |
| U0 | Grille sèche, 10 000 pas | Stocks nuls, vitesses finies, aucun départ |
| U1 | 10 mL au centre puis sur une intersection | Même somme de 219 479 à maille nominale, pas de dérive |
| U2 | Dépôt au bord de l’empreinte, puis entièrement sous le bac | Tout va aux voisins libres, puis refus complet |
| U3 | Deux arrivées opposées dans la même cellule, ordre inversé | Somme identique, quantité de mouvement compensée à la précision annoncée |
| U4 | 7 unités, quatre voisins demandent 8 chacun | Sorties cumulées de 7, aucun passage sous zéro |
| U5 | Mur fermé puis ouverture unique | Aucun flux à travers le mur, la sortie externe est comptée une fois |
| U6 | Deux lobes, étranglement d’une cellule, 10 000 pas | Aucune création à la fusion ni perte à l’assèchement |
| U7 | Ressource pleine, valeur limite, entrée déjà consommée | Refus ou transfert complet documenté, aucune écriture partielle |
| U8 | Arrêt, reprise à parité paire et impaire, répétition | Même tableau final et même total |

**Sortie.** Tous les vecteurs entiers passent exactement. Pour la hauteur, intégrer en double précision le champ physique brut par aire, avec un écart maximal d’une unité sur U1. Un filtre d’affichage ou une texture demi-précision ne sert jamais de preuve comptable.

<a id="lot-2"></a>

## Lot 2 · Distinguer une vraie arrivée d’un voisinage

**Question à résoudre.** Où est la première surface effectivement atteinte pendant ce sous-pas ? Le banc échantillonne une fois par quantum et appelle « table » la bande à moins de deux mailles du sol. Une particule qui remonte dans cette bande peut encore être en vol. Ne jamais convertir cette statistique en dépôt.

1. Générer la géométrie depuis `glassColliderIds`, les boîtes du plateau et leurs transformations. Définir l’intérieur, l’épaisseur de verre, l’extérieur sur le plateau, le dessus du rebord et le bois au-delà. Masquer le fond complet du bac, y compris les vitres, et les pieds des rebords. Tester les quatre coins avec coordonnées asymétriques. Si une cellule chevauche une boîte, commencer par un masque conservateur et mesurer la bande perdue.
2. Lire [g2pParticle et applyShift](../../src/next/liquid/apic/apic3d.wgsl), [fixedContact](../../src/next/liquid/apic/fixedObstacles.wgsl) et [l’ordre des passes](../../src/next/liquid/apic/ApicSim3d.ts). Garder le segment advecté avant `clampInside`, l’instant du premier obstacle valide et le point résolu après contact. Respecter les collisions de corps. Ne pas transformer la correction de densité en vitesse d’impact. Convertir les unités de grille en mètres et les vitesses en m/s une fois.
3. Prévoir une variante instrumentée sans écriture sur les particules. Couvrir `g2p` et `g2pSorted` avec l’index réel de particule. Vérifier les limites de l’adaptateur avant d’ajouter une liaison. Si la variante triée est pleine, isoler la collecte dans une passe dédiée avec données intermédiaires suffisantes ou tester explicitement une variante non triée avec son propre témoin. Une différence de physique introduite par l’instrumentation invalide la comparaison.
4. Tester les segments contre les plans et contre les étendues finies des solides. Départager par fraction croissante, puis priorité de contact physique, identifiant de surface et axe. Pour une égalité vitre/table au pied, affecter au bureau une seule fois. Un segment bloqué par le verre ne peut atteindre une table derrière lui. Un passage au-dessus du bord sans sortie latérale reste APIC.
5. Dépôt sur le plateau si contact extérieur descendant résolu sur le sol libre. Tester aussi le repos déjà au contact pour éviter une particule coincée par la projection. Une particule montante reste active. Quand la flaque a de l’épaisseur, comparer le contact au niveau local issu de l’état précédent. Définir une épaisseur maximale de validité par essai et signaler les amas où le modèle mince échoue.
6. Traiter le **second bord**, celui du plateau. Mesurer la traversée sortante d’un plan au-dessus de la lèvre, avant la limite numérique. Un impact sur le dessus plein est un contact avec le rebord. Une traversée libre alimente un vol extérieur. Une approche sans traversée reste en 3D. Ne jamais déplacer directement une goutte encore haute au pied du verre.
7. Étendre `crossings()` et `spill()`. L’instantané dépaqueté contient 20 flottants par particule, le stockage GPU compact a un autre format. Quand un index disparaît, consommer son événement de transfert au lieu de tracer un segment vers sa position de rangement. Séparer `nearSide`, `sideClamp`, `trayExit`, `tableHit`, `glassHit`, `underRim`, `throughWall` et `rejected`. Après retour arrière, réinitialiser le comparateur de segments.

**Preuve.** Une seule destination par identifiant (tick, sous-pas, index). Rejouer chaque coin, une goutte qui effleure le haut et retombe dedans, une sortie au-dessus du plateau et un impact simultané sur deux faces. En observation seule, retrouver les bits du témoin pour les particules et le galet à chaque point de contrôle. Les compteurs de proximité peuvent rester non nuls.

<a id="lot-3"></a>

## Lot 3 · Livrer une première flaque immobile de bout en bout

### Retirer une seule fois

Dans [MaterialSystem](../../src/next/liquid/apic/MaterialSystem.ts), la sélection initiale des chemins de population dépend des matériaux et du toit ouvert. Un pilote en eau douce avec vitres internes peut devoir activer explicitement la gestion des inactifs. Vérifier `USE_POPULATION` dans les chemins de pression, transport, reconstruction après restauration, rendu et tri. Une position garée seule ne suffit pas.

```text
pour chaque sous-pas
    préparer les candidats sans changer le stock
    résoudre les cibles et réserver les places dans un ordre stable
    pour chaque candidat accepté encore actif
        inscrire son dépôt ou son vol, jamais les deux
        désactiver son code et réduire le nombre actif une fois
        ranger sa particule conformément au contrat APIC
    réunir les contributions vers chaque cellule
    vérifier le bilan à la frontière de synchronisation
    traiter les sorties classiques encore actives selon leur sémantique
fin de quantum
    conserver l’émission existante puis les rassemblements nécessaires
    publier un état cohérent pour la vue, les mesures et la sauvegarde
```

- Placer la validation finale après la résolution des contacts et de `applyShift`, au voisinage de `materials.removeOverflow`. Les travaux dépendants utilisent des dispatchs séparés. Une barrière de groupe ne synchronise pas une grille entière.
- Dans [materials.wgsl](../../src/next/liquid/apic/materials.wgsl), `codes[i] == 0` indique l’inactivité. `overflow[4]` suit la population active. Les cases 0 à 3 comptent les sorties définitives par liquide. Un transfert interne décrémente la population sans incrémenter une perte. Conserver le rangement et les indicateurs cohérents. Vérifier aussi les compteurs côté CPU après lecture et restauration.
- Une case de candidat par particule est la première solution déterministe. Si une liste compacte est indispensable, préfixes par index et capacité connue avant de débiter. En saturation, garder l’eau en APIC, incrémenter le diagnostic et refuser la qualification du cas. Jamais de gagnants dépendants de l’ordre des groupes GPU.
- Préserver l’émission R19 en fin de quantum. Ne pas réutiliser implicitement les indices sortis comme réserve de robinet. Vérifier la dernière particule disponible, la réserve vide et un geste au tick de l’émission. Dans la première version, exclure explicitement sel, teinture, huile, miel, pompes et gravité inclinée du pilote si leurs constituants ou forces ne sont pas transportés.

### Eau qui dépasse le plateau

Créer une bande de table simulée au-delà du domaine 3D. Utiliser des limites explicites en mètres compatibles avec le bureau visible. Déposer sur le plateau et sur le bois périphérique avec le même repère. Un rebord solide sépare leurs cellules. Choisir la distance de la limite extérieure en mesurant les atterrissages des cas extrêmes. Une sortie du rectangle de calcul au milieu du bois est une erreur de couverture tant qu’aucun vrai bord ne la justifie.

Pour la première version balistique, reprendre position et vitesse au franchissement, intégrer la gravité sur la fraction de temps restante puis aux sous-pas fixes. Tester le premier contact avec table, lèvre et géométrie possible. À l’atterrissage, transférer le volume et l’impulsion tangentielle et retirer le vol. Prévoir un traitement explicite pour une goutte retombant sur le dessus du rebord, par exemple un récepteur étroit qui draine vers le côté atteint. Si un retour vers le bac est possible et non géré, restreindre le transfert aux trajectoires sortantes irréversibles dans le périmètre du pilote. Journaliser les autres et conserver leur état APIC.

**Preuve.** À chaque contrôle, compter aussi les volumes en vol et en attente. Zéro double débit, zéro traversée, zéro collision latérale artificielle sur les cas retenus. Inspecter le tout premier sous-pas après transfert, le premier quantum après transfert et la première restauration en pause. Un ancien champ de densité peut encore dessiner la goutte. Vérifier que le rendu ne l’affiche pas simultanément dans les deux systèmes. Le volume final dehors peut changer dès qu’on supprime un rebond artificiel. Comparer les trajectoires jusqu’au premier véritable transfert puis expliquer les écarts par poste.

<a id="lot-4"></a>

## Lot 4 · Faire avancer puis arrêter le contour

### Variante A · Transport minimal

Implémenter d’abord le même algorithme sur CPU et en WGSL, avec options fixes par expérience. Commencer sur le plateau à 128 × 96 puis 256 × 192 à étendue identique. Pour une extension du bureau, imprimer le pas réel en X et Z. Doubler l’étendue sans augmenter le nombre de cellules diminue la résolution. Comparer à pas constant avant de conclure.

1. Lire l’état précédent. Pour la cellule i, calculer `hᵢ = unitésᵢ × volumeUnitéM³ / aireᵢ`, `ηᵢ = altitudeDuSupportᵢ + hᵢ`. Une cellule vide donne une vitesse nulle. Conserver les volumes inférieurs au seuil de mobilité.
2. Sur chaque face libre, projeter la vitesse normale et accélérer selon la différence de niveau divisée par la distance des centres. Sur bureau horizontal, une estimation de départ est `u* = u - Δt × g × (ηdroite - ηgauche) / Δx`. Appliquer un frein borné qui augmente en faible épaisseur. Vérifier le signe en inversant les deux cellules.
3. Proposer le volume traversant la face avec la hauteur du donneur, la largeur de la face et la durée du sous-pas. Une seule proposition signée par face. Ne jamais calculer indépendamment ce que le voisin croit recevoir. Aux coins d’un solide, interdire les raccourcis diagonaux.
4. Regrouper les sorties demandées par donneur et les limiter ensemble à son stock. Quantifier et répartir les restes comme au lot 1. Transporter le mouvement avec la fraction réellement transférée. Réunir les contributions dans le tampon suivant, en ordre fixe. Consommer chaque arrivée APIC une seule fois.
5. Pour les faibles débits, tester une accumulation du reste sous-unitaire par face afin d’éviter des filets éternellement bloqués. Ces fractions sont un crédit de flux, sans volume réel ajouté. Les annuler lors d’un changement de signe, d’une fermeture ou d’un assèchement. Les inclure dans les instantanés si elles changent le pas suivant.
6. Dimensionner le nombre fixe de sous-pas avec la maille la plus petite et les bornes choisies de hauteur et vitesse. Suivre à titre de diagnostic `Δt × ((|u| + √(gh))/Δx + (|v| + √(gh))/Δz)` sur le bureau. Cible initiale ≤ 0,5 à vérifier expérimentalement. Ce nombre ne garantit pas la stabilité d’un terme capillaire explicite. Compter les dépassements, corriger la configuration et rejouer le cas entier. Aucun ajustement selon les images/s.

### Variante B · Hystérésis inspirée de Wang, Mucha et Turk

Sur une ligne de contact entre cellule occupée et cellule libre, tester un critère réduit de pente apparente ou de hauteur motrice. Choisir une seule grandeur avec des unités documentées. Définir trois seuils dans cette grandeur, `recul ≤ avanceHumide ≤ avanceSec`. Sous le seuil de recul, autoriser la rétraction vers une cellule déjà mouillée. Entre recul et avance, immobiliser la ligne. Au-dessus du seuil d’avance applicable, permettre l’expansion. Ne pas bloquer le transport intérieur d’une nappe. Une rétraction redistribue le reliquat, elle ne l’efface jamais.

Garder en état physique le temps depuis le dernier mouillage si le seuil en dépend. Tester trois modèles sur les mêmes dépôts, d’abord sans hystérésis, puis deux seuils, puis trois. Sur deux bandes identiques, préhumidifier une seule bande, verser la même dose au même endroit et vérifier que l’effet disparaît quand les seuils sont rendus égaux. Une perle à fort angle de contact ou avec surplomb sort du domaine d’une simple hauteur. La traiter au lot 8.

| Expérience | Mesure à sortir | Décision proposée |
| --- | --- | --- |
| 1, 10 et 50 mL, sans vitesse | Aire, hauteur maximale, centre de volume et contour à 0,1, 0,5, 1, 3, 8 et 20 s | Aucune goutte isolée créée sur du bois sec sans chemin de transport |
| Même dose, impulsion inversée | Déplacement du centre projeté sur l’axe du jet | Sens inversé, écart miroir à expliquer au-delà d’une cellule |
| Deux arrivées espacées puis simultanées | Instant de jonction, nombre de composantes à quatre voisins, volume | La flaque reste jointe après stabilisation si le col contient de l’eau |
| Grille doublée | Aire selon un seuil physique commun et distance des centres en mètres | Cibles à 8 s, écart d’aire ≤ 10 %, centre à une maille grossière près sur le test centré |
| Repos de 20 à 30 s sans apport | Variation de l’aire, nombre de cellules qui alternent sec/mouillé, vitesse maximale | Cible de variation ≤ 2 % de l’aire moyenne sur 10 s et aucune alternance persistante |

Pour une aire nulle, rapporter les valeurs absolues. Évaluer aussi l’aire à deux seuils voisins pour détecter les résultats dépendants du masque. Sélectionner la variante la plus simple qui passe. Si seule une diffusion importante empêche l’explosion, comparer un traitement semi-implicite sur le petit banc avant de complexifier le produit.

<a id="lot-5"></a>

## Lot 5 · Reprendre le galet sans redémarrage après dix secondes

C’est un correctif E1b indépendant que l’on peut commencer dès le témoin. Il doit ensuite être rejoué avec tous les stocks E2 et E3. Le journal rapporte un redémarrage de 17 s sur un essai Linux. Mesurer la médiane et le pire cas sur la base de travail.

1. Dans [runtime](../../src/next/liquid/runtime.ts), réunir la fin du geste pointeur et `releaseBody` autour d’une même opération de préparation du lâcher. Distinguer clic sans mouvement, vrai lâcher et annulation. Attendre la prise valide si nécessaire, sans introduire une relecture GPU bloquante. Ne remplacer le point de reprise qu’après succès du lâcher. Un autre objet lâché plus tard ne doit pas voler celui du galet.
2. Capturer l’état juste après le dernier déplacement accepté et **avant** la commande `release`, y compris si plusieurs commandes ont le même tick. Le curseur `(tick, nextSequence)` exclut la commande de lâcher. Tester en pause avec deux positions de prise successives. Préciser si l’on reprend la dernière position choisie ou le point initial. Ici, retrouver la dernière position tenue.
3. [rewindPlan](../../src/next/liquid/apic/rewind.ts) prévoit 256 Mio GPU et un budget distinct de 4 Mio pour le journal. Un appel à `captureRewindCheckpoint()` seul peut être évincé. Réserver une copie dédiée hors de l’anneau **dans le même budget GPU**, puis calculer le plan de l’anneau avec le reliquat. Garder la limite ordinaire de dix secondes. Si la copie ne tient pas, conserver la reprise ordinaire et annoncer le redémarrage tardif, sans dégrader l’historique des autres scènes.
4. Étendre `rewindSources()`, l’instantané CPU, la validation des tailles et versions et la restauration. Sauver les volumes, déplacements, humidité active, crédits de flux, vols, perles, compteur d’identifiants et bilan. Au point de capture, toutes les files transitoires doivent être vides ou sauvegardées. Copier le tampon vivant dans un ordre canonique et restaurer la bonne parité.
5. Dans la fenêtre, conserver `restoreCursor` puis `commitUndoBound`. Au-delà, restaurer le point autonome, réinitialiser anneau, commandes et historique des gestes à cette base. Ne jamais dépendre d’entrées déjà élaguées. Vérifier la révision de branche, la scène et la configuration. Invalider le point si une nouvelle branche a supprimé sa cause.
6. Incrémenter l’époque, ignorer les anciennes lectures asynchrones, reconstruire géométrie dérivée, champ de surface, vue de table et sonde. Vider les historiques TAA, embruns et cartes purement visuelles, republier l’état tenu par commande. Interdire toute avancée pendant l’affichage du résultat en pause. Détruire les copies au remplacement, à la fermeture ou à la perte de périphérique.

**Essais à ajouter** à [nextRewind](../../tests/nextRewind.test.ts) et [nextLiquidWorkshop](../../tests/nextLiquidWorkshop.test.ts). Reprendre après 0, 9,9, 10, 10,1, 30 et 120 s simulées. Comparer au curseur d’avant lâcher, puis relâcher au même tick. Refaire avec une flaque préexistante, une goutte en vol, une perle en cours de fusion, un échec de lâcher, un autre objet et une bifurcation à gauche. Un retour à sec n’est attendu que si la table était sèche au point mémorisé. Cible à chaud, premier état restauré visible en moins de 250 ms au p95 sur 20 reprises par appareil, sans recréation de périphérique ni compilation de pipeline. Consigner séparément le coût de la copie lors du lâcher.

<a id="lot-6"></a>

## Lot 6 · Rendre l’eau sur le bois au bon endroit

### Banc optique indépendant

Construire un champ synthétique sans solveur avec quatre repères asymétriques, une marche connue, un disque lisse de 10 mL, deux lobes, une cellule sèche et l’empreinte masquée du bac. Fournir des modes de diagnostic pour l’identifiant de surface, les UV, la hauteur en mm, les normales, la couverture et le rejet temporel. Disposer une mire de lignes sous la flaque. Faire tourner la caméra puis remettre exactement la vue initiale. Un repère doit rester attaché au matériau à une demi-cellule près en coordonnées de surface.

### Intégration dans le parcours des rayons

- Dans [WaterRenderer](../../src/next/render/core/WaterRenderer.ts) et [les liaisons](../../src/next/render/core/water/00-bindings.wgsl), inventorier les ressources par **étage actif** avant d’en ajouter. Vérifier les limites sur les deux appareils. Préférer une texture de lecture dérivée au partage des tampons en écriture. Si un nouveau pipeline est nécessaire, aligner types, déstructuration, création et groupes de liaisons. Tester les variantes huile, bocal et bureau. Ne pas ajouter de drapeau à `F.calmLevel.w`.
- Commencer dans [sampleTable et outside](../../src/next/render/core/water/06-shading.wgsl). La table est échantillonnée en repère monde. Les particules sont en repère de grille. Définir une transformation explicite bureau → surface, réutilisée par les rayons directs et les deux trajets de fond qui appellent `outside` lorsque `deskFloor()` est vrai. Vérifier la hauteur du dessus du bois par rapport au plan physique. Éviter le double décalage d’épaisseur du fond.
- Première passe, hauteur brute et contour. Deuxième passe, normales par différences de hauteurs divisées par les longueurs réelles X et Z. Utiliser une différence unilatérale contre un masque. Troisième passe, petite correction de l’intersection suivant la hauteur locale, bornée à incidence rasante. Si l’erreur de silhouette persiste, mesurer une intersection plus précise sur cette seule zone.
- Lire le bois sous l’eau avec une réfraction locale bornée. Tester l’échantillon déplacé contre le masque du bac. Hors domaine ou sous le verre, revenir au point valide le plus proche. Calculer le reflet de la pièce avec la normale locale, pondérer réflexion et transmission selon l’angle, conserver le veinage et les ombres. Éviter de sommer intégralement le vernis sec et le reflet de l’eau.
- Séparer eau épaisse, pellicule et trace. La trace agit sur la rugosité et éventuellement la couleur du bois, sans interface réfractive supplémentaire. À zéro eau et zéro trace, conserver le chemin sec. Si l’eau APIC est encore dessinée à cet endroit, déterminer le premier milieu réellement rencontré par le rayon.
- Vérifier [le TAA](../../src/next/render/core/taa.wgsl) avec R16 actif. Un changement de couverture sur la même table peut conserver profondeur et matériau. Comparer la couverture précédente, invalider localement les pixels nouvellement mouillés ou essuyés si nécessaire, préserver l’historique des arêtes stables. Tester un saut de temps et une caméra qui orbite.

**Sortie.** Mesurer par lecture GPU dans la page le contour, l’erreur des repères, les pixels changés hors zone et la persistance après essuyage. Échantillonner à vue générale, gros plan, ras du bois, à travers les deux vitres et en portrait. Comparer sec, sans reflet, avec réfraction, puis complet. Séparer le test sur état figé de celui avec eau vivante. La validation humaine porte sur le pied sec, le reflet qui se déplace avec la caméra, le bois déformé et le mouvement de la dernière vague.

<a id="lot-7"></a>

## Lot 7 · Faire descendre un filet sur la bonne vitre

### Construire le premier essai sur une seule face

1. Choisir la grande face avant. Construire depuis les boîtes de verre un repère local par face extérieure, origine au pied, axe V vers le haut et U horizontal orienté de façon stable. Vérifier la normale sortante avec un point test. Identifier la zone de recouvrement aux coins et l’attribuer à une seule face. Rejouer avec face arrière puis côtés. Le signe de la caméra n’intervient jamais dans la décision physique.
2. Préparer une injection synthétique de 1 mL en haut puis au milieu de la vitre. Enregistrer le volume quantifié. Au premier essai, fermer les côtés et ouvrir seulement le pied. Faire passer une deuxième dose sur la trace. Mesurer temps du premier départ, longueur à 0,25, 0,5, 1, 2 et 4 s, largeur médiane, instant d’arrivée et débit cumulé au pied. Une pastille purement dessinée ne doit modifier aucune de ces mesures.
3. Décomposer la gravité sur la face. Utiliser sa composante tangentielle pour accélérer la couche et sa composante normale pour la contribution hydrostatique éventuelle. Sur une vitre verticale, ne pas appliquer telle quelle la formule du bureau avec toute la gravité normale. Ajouter le frein du support, limiter les flux et tester la mémoire humide du lot 4. Au départ, conserver le filet attaché jusqu’au bas.
4. Prendre une particule APIC uniquement si son trajet est extérieur et atteint la face avec une vitesse normale dirigée vers elle ou un contact résolu. Mesurer les composantes normale et tangentielle. Comparer un seuil d’adhésion à deux témoins, adhésion nulle et adhésion systématique des contacts admissibles. Une projection qui s’éloigne sans toucher reste en vol. L’eau sous le niveau intérieur ne mouille pas automatiquement l’extérieur.
5. Au pied, convertir le point en coordonnées bureau et chercher la première cellule admissible du côté extérieur. Transférer intégralement le flux accepté. Si la destination est fermée, conserver le stock sur la vitre. Ajouter ensuite les coins, avec rotation de l’impulsion d’une base dans l’autre et un propriétaire unique par arête. Tester les contacts vitre/table simultanés et les deux sens d’approche.
6. Si un filet doit se détacher en cours de chute, passer par le volume en vol du lot 3. Garder ce perfectionnement séparé tant que le pied n’est pas juste. Les quatre vitres, le plateau, le rebord et la table doivent se partager une seule comptabilité.

### Éviter les deux vitres superposées

Le [runtime](../../src/next/liquid/runtime.ts) impose le diorama au bureau. [wetGlassOn](../../src/next/render/core/water/13-wetness.wgsl) exclut le diorama. Réactiver globalement cet effet mouillerait potentiellement la boîte de calcul. Regarder [throughGlassObstacle](../../src/next/render/core/water/04-bodies.wgsl) et ses deux appels dans [l’ombrage](../../src/next/render/core/water/06-shading.wgsl).

- Déterminer si la face extérieure est rencontrée à l’entrée ou à la sortie du verre, selon le trajet. Aux coins, le chemin actuel réunit les boîtes qui se chevauchent. Conserver l’identité de la **dernière** face traversée si la sortie se fait dans la boîte voisine.
- Utiliser la normale et la couverture issues du film une fois par interface extérieure. Comparer un rayon entrant depuis la pièce à un rayon repartant du bac vers la pièce. Aucun filet au verso, sur l’épaisseur supérieure ou sur le plateau sans transfert correspondant.
- Pour R17 sur le bac classique, privilégier les mêmes outils de lecture et les mêmes modèles de gouttes. Laisser le stock physique du pilote indépendant des cartes de mouillage décoratives. Ne jamais calculer une position initiale de goutte à partir du pixel courant.
- Tester la transition film → table avec un identifiant suivi. Vérifier en vue latérale que le pied ne présente ni trou lumineux ni double goutte. En pause, tourner la caméra sans déplacer le film. Au retour avant l’arrivée, reprendre la trace telle qu’elle était.

**Sortie.** Pour une seule dose, à tout instant, volume sur la face + volume arrivé sur la table + éventuel vol = dose initiale. À l’arrêt, le stock résiduel adhérent est autorisé et mesuré. Aucune perte absorbée par le séchage visuel. Le test d’adhésion nulle retrouve le témoin E2.

<a id="lot-8"></a>

## Lot 8 · Des perles qui changent réellement de taille

### D’abord une forme, ensuite une entité

**Essai de présentation.** Rendre une calotte sur un îlot peu étendu. Les cellules restent propriétaires et sont exclues de la seconde représentation visuelle. Pour rayon de base a et hauteur h, vérifier `V = πh(3a² + h²)/6`. Si on fixe un angle apparent θ à travers le liquide, utiliser `h/a = tan(θ/2)` et déduire la taille du volume. Employer une intersection de sphère tronquée pour une perle qui surplombe sa base. Ne pas forcer une hauteur monovaluée pour un angle supérieur à 90°. Ce modèle géométrique est un essai d’apparence.

**Vérifier l’échelle.** Une sphère de diamètre 2 mm représente environ 4,19 µL ou 92 unités à maille nominale. Une particule APIC représente 46,656 µL. Une petite perle peut donc découler d’une fraction du volume déposé. Elle ne justifie jamais la création gratuite d’une particule. Pour 0,5, 1, 2 et 4 mm, publier volume cible, volume quantifié et rayon obtenu. Si la taille minimale est trop grossière, garder le liquide dans le film ou revoir l’unité et toutes les bornes du lot 1.

**Passage aux perles physiques.**

1. Tester l’extraction d’une petite composante isolée. Marquer les cellules candidates, élire un identifiant stable, réserver la place puis soustraire leur volume. En l’absence de place, garder le film complet. Définir deux seuils distincts pour extraire et refondre dans la grille, afin d’éviter l’alternance à chaque pas.
2. Déterminer la mobilité à partir du volume, de l’inclinaison, de la vitesse et de la mémoire du support. Commencer sans bruit. Ajouter ensuite, si nécessaire, une faible variation fixée dans le repère matériel, même graine au rejeu. Ne pas coller une perle à un pixel de l’écran. Les perles au repos sur le bureau ne doivent pas dériver sans cause.
3. Indexer les empreintes par cases spatiales couvrant réellement leur rayon. Chercher les paires dont les bases se touchent. Proposer le voisin de distance minimale avec départage par identifiant. Accepter les choix mutuels, une fusion par perle et par sous-pas. Recalculer les voisins au pas suivant. Vérifier la présence de grandes perles chevauchant plusieurs cases.
4. Garder le plus petit identifiant. Additionner les volumes exactement, moyenner position et vitesse par volume dans le même repère. Projeter le centre en zone admissible si besoin. Recalculer la forme depuis le nouveau volume. Une paire de même volume et de même angle conserve sa forme à une échelle linéaire multipliée par la racine cubique de deux.
5. Au contact d’une nappe ou d’un bord bas, reverser une seule fois la perle dans le film ou la table. À un coin, commencer par imposer une face propriétaire. N’introduire des fusions entre deux faces qu’après validation des transitions simples.

| Cas à produire | Résultat falsifiable |
| --- | --- |
| Deux perles égales en contact puis deux perles très inégales | Une seule survivante, centre pondéré, volume identique à la somme et pas de saut de branche |
| Trois perles alignées et équidistantes | Une seule fusion au premier pas, mêmes identifiants survivants à chaque rejeu |
| Liste pleine puis place libérée | Aucun débit avant la réservation, une seule extraction ensuite |
| Perle juste sous le seuil, puis seconde dose | Immobile avant la dose, départ possible après fusion, arrêt à un seuil distinct |
| Perle avalée par une flaque au tick d’un retour arrière | Une représentation avant, une après, état restauré identique |
| Trace laissée 30 s puis 30 s en pause | La trace seule peut pâlir en temps simulé, aucun changement de stock ni de position en pause |

**Décision.** Si l’utilisateur ne distingue pas la simulation individuelle à distance normale, réserver son coût aux essais où les perles sont résolues. Le choix de modèle physique se fait au chargement. Le dessin peut simplifier une perle éloignée sans en changer la trajectoire, l’identité ou la masse.

<a id="lot-9"></a>

## Lot 9 · Transformer la preuve en expérience

| Action | Effet attendu | Cas limite à vérifier |
| --- | --- | --- |
| Lâcher le galet / Drop pebble | Bouton, L, glisser puis relâcher utilisent la même commande | Un clic garde le galet tenu, la touche ne vole pas la saisie dans un champ, pas de double déclenchement |
| Reprendre le galet / Take pebble back | Restaure le point avant lâcher et abandonne la suite | Même résultat à 3 et 30 s, aide adaptée, ancienne lecture ignorée |
| Essuyer la table / Wipe table | Retire le stock horizontal accessible et ses traces, crédite le compteur retiré | Une goutte encore sur la vitre ou en vol peut remouiller la table au prochain pas |
| Remplir / Refill | Ajoute la quantité disponible jusqu’à la consigne autorisée | Réserve absente ou épuisée, bouton explicite. Compter la quantité émise et prévenir un remplissage excessif avec le galet immergé |
| Recommencer / Restart | Restaure toute la scène initiale, compteurs, aide et point de départ | Différent d’une reprise si le galet a été déplacé ou la table déjà mouillée |
| Bac classique / Classic tank | Accès direct aux outils incompatibles avec le pilote | Préserver le lien profond, la langue, les préréglages et le retour au catalogue |

Dans [LiquidWorkshop](../../src/next/ui/LiquidWorkshop.ts), [les libellés](../../src/next/ui/copy/index.ts) et [le routage](../../src/next/ui/App.ts), réutiliser les contrôles existants. Laisser le volume détaillé en mode expert. Journaliser les gestes physiques avec tick et séquence. En pause, essuyer puis remplir, annuler seulement le second geste, puis le rétablir. Si la première version n’a aucune réserve utilisable, tester « Remplir » sur une variante de banc avant de l’exposer.

**Parcours de 60 s à faire essayer.** De 0 à 5 s, le galet attend et l’impact est dégagé. Avant 15 s, la personne le lâche et repère la sortie d’eau. Avant 30 s, elle reprend et vise un coin. Avant 45 s, elle essuie alors qu’un filet descend encore. Avant 60 s, elle recommence ou retrouve le bac classique. Ces temps guident l’observation utilisateur, jamais une commande physique automatique.

Vérifier 360 × 800, 390 × 844, 768 × 1024 et 1280 × 800, FR et EN, clavier seul, souris et tactile émulé. Lire les rectangles de l’aide, de la barre d’outils et de la projection du galet, du bord et du pied de vitre. Tester l’apparition d’un panneau, le changement d’orientation et une reprise tardive. Contrôler le focus et l’annonce du changement de bouton. Conserver les anciens parcours de [première minute](../../scripts/first-minute-check.mjs). L’émulation tactile ne qualifie pas un téléphone.

**Décision d’accueil.** Lister pour chaque outil son comportement réel, y compris gros rocher, boîte réglable, changement de gravité, batteur et mélanges. Si des outils importants deviennent impossibles, laisser « Aquarium sur table » en entrée séparée. Ne remplacer l’entrée libre qu’après qualification et décision utilisateur. Ne modifier ni les expériences scientifiques ni les liens existants.

<a id="lot-10"></a>

## Lot 10 · Mesurer et prendre une décision

### Protocole local

1. Commencer par `portly status`. Réutiliser le serveur sain du **bon worktree**. Inspecter le SHA et vérifier le cas pilote avant toute série. En l’absence de serveur, utiliser la gestion de serveur de Portly. Ne jamais lancer Vite directement ni arrêter un autre projet. Si Portly manque, consigner le blocage et ne pas annoncer un résultat de test.
2. Pour chaque tâche bornée, utiliser `portly temp '<commande>' --path <worktree> --timeout 30m`, puis `portly wait <id>` avec l’identifiant retourné. Scinder les cas longs, attribuer un dossier de sortie unique à chaque passage. CI locale exclusivement.
3. Un seul banc WebGPU à la fois. [realism-bench](../../scripts/realism-bench.mjs) prend déjà [le verrou GPU](../../scripts/gpu-lock.mjs). Vérifier que la file GPU de la machine est réellement libre pour la cadence. Attendre la fin du travail en cours. Ne pas supprimer un verrou d’une autre session.
4. Sous Linux, Playwright sans fenêtre, shell headless fourni, options Vulkan du banc et préchargement global intact. Lire l’adaptateur effectivement utilisé, `isFallbackAdapter` et le moteur de rendu. Écarter les mesures logicielles. Utiliser `page.evaluate`, compteurs, masques et copies de textures vers tampons en mode banc. Ne pas utiliser les chemins de capture d’écran. Consigner séparément les résultats GTX 1070/Vulkan et M4/Metal.

Exemples pour une session placée dans le worktree qui possède le pilote. Remplacer l’URL par celle vérifiée dans Portly. Remplacer `<id>` par l’identifiant du job et `<url>` par l’adresse du serveur, sans conserver les chevrons. Attendre la fin de chaque job avant de lancer le suivant.

```sh
portly status
portly temp 'npm run docs:check' --path "$PWD" --timeout 30m
portly wait <id>
portly temp 'npm run verify' --path "$PWD" --timeout 30m
portly wait <id>
```

**Commandes internes existantes** à envelopper de la même façon. Les noms `P-large-…` supposent le banc E1b. Pour un mode, les trois commandes doivent produire respectivement six, neuf et neuf résultats. Si la durée approche 30 minutes, exécuter un seul cas par job avec un autre chemin de sortie.

```sh
node scripts/realism-bench.mjs --base=<url> --preset=pilot --only=P-large-repos,P-large-impact+3 --exact --repeat=3 --out=output/opus/ref-central
node scripts/realism-bench.mjs --base=<url> --preset=pilot --only=P-large-impact+8,P-large-coin-droit,P-large-coin-gauche --exact --repeat=3 --out=output/opus/ref-coins
node scripts/realism-bench.mjs --base=<url> --preset=environments --only=A1-retour,A4-repos,A4-pause,A5-avant,A5-retour,A5-rejeu,A2-impact+3,A5-autre,A5-gauche --exact --out=output/opus/ref-historique
```

**Adaptations à faire avant les campagnes concernées.** À la rédaction, `--shots`, `--flicker` et `--ghost` de R15 font des captures. Les remplacer par des lectures internes pour les masques de table, verre et perles. [liquid-spike](../../scripts/liquid-spike.mjs), [liquid-pace](../../scripts/liquid-pace.mjs) et [liquid-smoke](../../scripts/liquid-smoke.mjs) comportent encore des chemins de lancement avec fenêtre ou de capture. Mettre les chemins utilisés en conformité avant exécution. Garder les contrôles physiques et visuels équivalents. Ne jamais contourner le préchargement de la machine.

- **Solveur** · `npm run liquid:suite` avant et après toute modification physique sur la même base. Refaire repos, Eurêka, pression, fontaine, vases, Torricelli et bocal selon les chemins modifiés. Contrôler aussi les sentinelles d’inactivité et la population sur scène sans réserve, avec réserve et avec bonde.
- **Rendu et interface** · `npm run liquid:smoke` sur chemin conforme. Tester les variantes à sec, hauteur seule, ombrage complet, film seul et perles. Quatre passages minimum par mode de rendu, avec les valeurs individuelles. Vérifier les erreurs WebGPU et les liaisons en Standard, Haute et Ultra là où la scène est admissible. Une scène non qualifiée reste indiquée comme telle.
- **Cadence** · préparer un geste de lâcher daté dans le banc de cadence. Son geste de brassage ne reproduit pas le galet. Mesurer aussi sans geste. Employer la garde `--gpu-idle <journal>` de [liquid-pace](../../scripts/liquid-pace.mjs) sur appareil compatible. Même scène, même caméra, même définition, même vitesse. Séparer DPR 1 et 2, démarrage froid et session chaude. Mesurer au moins 15 s après 3 s de chauffe, lâcher pendant la fenêtre observée. Sans lecture par quantum, sans profilage et sans `--flux`. Le preset pilote active le flux même si l’option est absente.
- **Paquet local** · `node scripts/build-artifact.mjs`, puis [artifact-check](../../scripts/artifact-check.mjs) et [first-minute-check](../../scripts/first-minute-check.mjs) sur la candidate. Vérifier le nombre de scènes réellement jouables et l’absence du pilote dans la version publique tant qu’il reste expérimental. Aucune mise en ligne dans ce plan.

### Tests complémentaires à créer

| Identifiant | Manipulation | Comparaison |
| --- | --- | --- |
| S0 | Désactivé, observation, transferts, transport, rendu complet | Physique identique dans les deux premiers modes. À simulation identique, dessin activé ou désactivé sans influence |
| S1 | Même journal sans dessiner, puis avec une et quatre images par quantum | Mêmes états physiques sur même appareil, même configuration |
| S2 | Immobiliser pendant 600 images au milieu du filet, puis reprendre | Aucun vieillissement pendant la pause, mêmes stocks au même tick final |
| S3 | Revenir avant le premier dépôt, puis rejouer et bifurquer | Rejeu exact, branche alternative identique à son exécution directe |
| S4 | Saturer candidats, vols, perles, compteur et budget de reprise séparément | Échec explicite, aucun volume silencieusement perdu, repli fonctionnel |
| S5 | Dix alternances pilote, huile, bocal et bac classique | Aucune ressource de l’ancienne scène encore détenue, aucune trace héritée |
| S6 | Essuyage au pied d’un filet, puis deuxième essuyage au même tick | Seul le premier retire de l’eau, le prochain apport reste légitime |
| S7 | Changer seulement l’angle, le DPR et la fréquence de dessin | Positions 3D et volumes inchangés, pas de perles attachées à l’écran |

L’empreinte existante de `spill()` porte sur les positions actives. Ajouter des empreintes séparées pour identités et vitesses, état des corps, codes, table, vitres, vols, perles et mémoires qui modifient la physique. Lire les tableaux canoniques en ignorant le remplissage non initialisé. En cas de divergence, chercher le premier tick puis comparer les octets et les cellules. Une empreinte identique est un indicateur. Pour établir une égalité bit à bit, comparer effectivement les données. Entre appareils, comparer bilans et grandeurs physiques avec tolérances, sans exiger des trajectoires turbulentes identiques.

### Décider avec les résultats

| Domaine | Seuil proposé | Si le seuil échoue |
| --- | --- | --- |
| Eau | Résidu entier nul à chaque contrôle, zéro fuite, dépôt intérieur, double attribution, saturation ou collision invisible sur le parcours retenu | Arrêter au premier défaut et conserver le dernier mode correct |
| Déterminisme | S1 à S3 exacts sur un appareil, aucun effet de la caméra | Inspecter ordre des réductions, état manquant et horloge utilisée |
| Temps réel | Trois passages libres par appareil en Standard, chacun ≥ 30 i/s de moyenne et temps simulé / temps réel ≥ 0,95. Viser 60 i/s | Distinguer coût par quantum et coût par image. Réduire les reflets secondaires avant de changer la physique |
| Fluidité | Publier p50, p95, pire image et temps de reprise, isoler la seconde autour du contact | Profiler à part les noyaux dominants, puis remesurer sans instrumentation |
| Usage | Reprise après 30 s, commandes visibles, ancien atelier accessible, pas de régression clavier/tactile | Garder le pilote séparé |
| Image | L’utilisateur juge la vague, le filet, la jonction au pied, la forme de flaque et le repos | Isoler l’effet contesté. Un test vert ne remplace jamais ce verdict |

### Trace à laisser après chaque lot

Créer un journal court, par exemple `docs/refonte-2026-10/journal/opus-eau-surfaces.md`. Une entrée par décision, données brutes dans `output/`. Renseigner les cases inconnues par « non vérifié ».

```text
Lot / hypothèse / variante désactivable / auteur
Base SHA / modifications locales / commande Portly / état de sortie
Scène / graine / caméra / appareil / navigateur / adaptateur / DPR / qualité
Maille / quantum / sous-pas / cellules / mémoire active et historique
Tick du lâcher / premier contact / première sortie / premier dépôt / dernier mouvement
Unités initiales / émises / APIC / vol / attente / table / films / perles / retirées / sorties
Résidu maximal / refus / collisions invisibles / première divergence / test de rejeu
Temps par quantum et par image / p50 / p95 / ratio temps réel / reprise
Verdict automatique / mesure GPU / avis utilisateur / limite connue
Décision de garder, reprendre ou retirer / prochain cas à exécuter
```

<a id="lot-11"></a>

## Lot 11 · Trois pistes indépendantes à garder après la flaque

### 11A · Des bulles à l’endroit où l’air a été emprisonné · R18

Partir du [diagnostic de poches](../../src/next/dev/airPocketsDiag.ts), de [ses tests](../../tests/nextAirPocketsDiag.test.ts) et de [l’émission diffuse](../../src/next/render/core/water/08-splashes.wgsl). Sur `rupture-barrage` à 0,9, 1,0, 1,1 et 1,5 s, séparer les cellules d’air reliées au ciel des composantes fermées. Reprendre le protocole R18 avant de changer l’apparence.

1. Associer les composantes entre deux pas par recouvrement et déplacement. Distinguer une poche déplacée, divisée, rouverte vers le ciel et réellement engloutie. La disparition d’une cellule seule ne démontre pas une capture d’air.
2. Comparer émission existante, fermeture confirmée seule, puis fermeture avec bulles suivies. Mesurer fausses émissions en eau calme, volume d’air associé, durée de remontée, fraction atteignant la surface et continuité de la conversion en mousse. Garder séparées les sources de crête et d’impact.
3. Tester un suivi de surface pour la mousse avec le courant tangent et une correction normale bornée. Comparer à [la mousse existante](../../src/next/render/core/water/09-foam.wgsl). Les particules purement graphiques restent sans masse d’eau. Vérifier le coût, la pause et l’identité de l’eau APIC avant et après. Arrêter si les bulles apparaissent sans événement correspondant ou si le gain est invisible à distance normale.

### 11B · Un verre qui distingue géométrie et mouillage · E5 et E6

Construire d’abord un cylindre ouvert immobile rempli d’une dose connue. Partager rayon intérieur, rayon extérieur, fond et lèvre entre collisions et optique. Vérifier l’absence de fuite, l’aire de section, la hauteur au repos et la double interface avant d’ajouter un ménisque. Refaire avec deux résolutions et deux rayons. Une ligne courbe dessinée seule se déclare comme effet optique.

Pour l’essai de Wang et al., isoler une goutte sur plan puis une paroi verticale. Observer le champ de distance avant et après prolongement virtuel dans le solide. Estimer l’angle dans une coupe normale à la ligne de contact. Ajouter et retirer la même petite dose sur un support sec puis préhumide. Mesurer angle apparent, dérive de volume, courants parasites et convergence. Relire [la tension superficielle](../../src/next/liquid/apic/surfaceTension.wgsl) et les contrôles R7 avant tout couplage. Garder le verre fixe si le résultat dépend davantage du pas spatial que du matériau. Le versement mobile E7 vient après.

### 11C · Une bouée comme test de forme concave

Essayer un tore en banc, d’abord immobile. Pour grand rayon R et rayon du tube r avec R > r, comparer le volume précalculé à `2π²Rr²`. Vérifier le signe du champ de distance au centre du trou, au cœur du tube et à l’extérieur. Tester le passage d’un jet sans bouchon numérique, puis la flottaison, l’inclinaison, le couple de rappel et le retour arrière. Comparer à une sphère de même masse et de même volume. Vérifier séparément contacts avec la vitre et avec un autre corps.

Inspecter [la géométrie](../../src/next/liquid/apic/bodyGeometry.ts), [la quadrature de traction](../../src/next/liquid/apic/shapeQuadrature.ts), les indices de [l’API](../../src/next/liquid/api.ts) et leur correspondance visuelle. Ne pas décaler les identifiants existants. Si le trou se referme à la résolution de dessin seulement, corriger la reconstruction avant le solveur. N’ajouter l’objet au catalogue qu’après validation de son intérêt et du coût.

**Point d’arrêt de la première livraison.** Le premier résultat utile pour la démonstration est le lot 6 avec un lâcher reproductible, une flaque alimentée par l’eau du bac, une table sèche avant l’impact et une reprise fiable. Les bulles, le verre et la bouée ont chacun une question scientifique distincte. Ils ne doivent pas retarder cette preuve.
