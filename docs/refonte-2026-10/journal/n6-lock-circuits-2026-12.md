# N6 · Écluse et circuits constructibles — validateur commun et mesure de débit (14 décembre 2026)

## Périmètre et contrat livré à Opus (P7)

Premier prototype sur deux compartiments reliés par une ouverture fixe (`docs/refonte-2026-10/guide-neon-v27.md` § N6, étapes 1 à 3 ; la vanne mobile constitue l'étape 2).

### Module livré : `src/next/liquid/apic/circuit.ts`

1. **Construction et recalage sur plans de grille (`buildLockDraft`, `validateCircuitDraft`, `validateCircuitScene`, `validateCircuitDraftAcrossTiers`)** :
   - Part du gabarit `vases-communicants.json`, limité aux boîtes alignées sur les axes (`<= 8` boîtes, `friction = 0`, épaisseur complète `>= 2 dx` par axe).
   - Recale chaque face sur les plans de grille `originMetres[a] + k * dx` et réitère `apicLayout` avec le volume libre exact hors solides calculé par `fixedFluidVolume` (`fixedObstacles.ts`).
   - Détecte toute oscillation de plans (`keyA → keyB → keyA`) et refuse en retournant les **deux dimensions incompatibles** (`oscillation.first` / `oscillation.second`).
   - Valide le document produit avec `validateSceneDoc4` et `fixedGeometry(..., true)`, vérifie la connectivité d'un passage résolu (BFS 6-voisins sur mailles ouvertes entre compartiments) ainsi que le dégagement des buses et bondes éventuelles.
   - Retourne à P7 : coordonnées réellement retenues en mètres (`boundsMetres`), dimensions en cellules (`cellMin`, `cellMax`, `sizeCells`), liste structurée des refus par pièce (`refusals`), volume initial hors solides et nombre de mailles ouvertes par compartiment (`compartments`).
   - Même contrôle réutilisé à l'import via `validateCircuitScene` et revalidable à chaque qualité via `validateCircuitDraftAcrossTiers`.
2. **Mesure du débit de transfert sans injection (`measureOpeningTransfer`)** :
   - Associe les particules par index entre deux instantanés canoniques (`20` flottants), compte les traversées dans les deux sens (`forwardCount`, `backwardCount`), vérifie l'intersection du segment avec la fenêtre d'ouverture (`opening.bounds`), classe les segments hors fenêtre dans une catégorie séparée (`ambiguousForwardCount`, `ambiguousBackwardCount`) et isole les téléportations de pompe (`recirculationForwardCount`, `recirculationBackwardCount`, seuil `max(0,08 m, 8 dx, 3,5 m/s × dt)`).
   - Calcule le débit net `L/s = (aller − retour) × litres_par_particule / durée` et croise avec la variation de volume du compartiment (`volumeCheckDiscrepancyLitres`).

## Vérifications

- **Tests unitaires** : `tests/nextCircuit.test.ts` (4 tests : recalage grille + round-trip `SceneDoc4` + import, détection d'oscillation 2-cycle avec retour des deux dimensions incompatibles, refus par pièce mur fin / `> 8` boîtes / passage bouché / buse obstruée / différence Standard vs Haute, mesure de débit avec séparation des traversées ambiguës et téléportations de pompe).
- **Tests GPU réel** — Linux headless Vulkan, **NVIDIA GTX 1070** (`vendor: nvidia`, `architecture: pascal`, `isFallbackAdapter: false`), palier Standard (`65 k`), écluse issue de `buildLockDraft` (cloison `16 mm`, ouverture `32 × 48 mm`, `48` mailles ouvertes), `36` fenêtres de `5` quanta (`41,7 ms`, durée totale `1,5 s`). **Qualification Apple M4 / Metal encore à faire.**

| Cas (`gauche / droite`) | Layout identique au validateur | Débit net moyen (L/s) | Pic (L/s) | Traversées aller / retour (amb. / recirc.) | Volume transféré vs ΔV compartiment (L) | Écart conservation (L) |
| --- | :---: | ---: | ---: | ---: | ---: | ---: |
| Niveaux égaux (`0,11 / 0,11 m`) | Oui (`8,069 mm`, `46×36×22`) | **`+0,0008`** | `+0,0079` | `28 / 10` (`0` / `0`) | `+0,0012` vs `+0,0012` | `0` |
| Gauche > Droite (`0,16 / 0,06 m`) | Oui (`8,082 mm`, `46×36×22`) | **`+0,6076`** | `+1,0753` (`0,125 s`) | `13 812 / 0` (`48` / `0`) | `+0,9114` vs `+0,9145` (`99,7 %`) | `0` |
| Droite > Gauche (`0,06 / 0,16 m`) | Oui (`8,059 mm`, `46×36×22`) | **`−0,6046`** | `−1,0585` (`0,125 s`) | `0 / 13 858` (`62` / `0`) | `−0,9068` vs `−0,9109` (`99,6 %`) | `0` |

- **Symétrie à l'inversion des niveaux** : `+0,6076 L/s` vs `−0,6046 L/s` (écart `0,5 %`), débit nul à niveaux égaux (`+0,0008 L/s`), `0` téléportation, `< 0,5 %` de segments rasants ambigus isolés.
- **Export → import → revalidation → simulation** (`leftToRight`) : empreinte finale `d1f311a7` **identique au bit près** (`importRoundTripExact: true`).
