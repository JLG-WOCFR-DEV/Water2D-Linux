# Gouttes qui glissent sur la vitre et rejoignent la flaque (A5, 26 décembre 2026)

Branche `feat/vitre-gouttes`, seconde moitié du lot 5 de la [feuille de route](../../../ROADMAP.md#point-du-25-décembre-2026--ordre-des-travaux).
À juger par l'utilisateur. En ligne le 26 décembre.

## Ce qui entre sur la vitre et comment elle est découpée

`spill/glass.ts` et `apic/spillGlass.wgsl` vont ensemble, à l'unité entière près (1 024 unités par particule, comme la table).

- Les quatre faces verticales extérieures d'un aquarium rectangulaire (`world.glassColliderIds`, quatre parois) sont dépliées
  en une seule grille à la même maille que la table (3,6 mm en Standard, 232 × 31 = 7 192 cases dans « Le galet et
  l'aquarium »). Chaque face s'arrête à ses arêtes verticales ; le bord supérieur est fermé ; le rang bas (`v = 0`) pointe
  colonne par colonne vers une table `footCells` précalculée de cases ouvertes et disjointes de la table, juste au pied du
  verre.
- `glassCapture` (dans `SpillTransfer.commit()`, avant `spillTransfer`, 7 tampons de stockage au plus) retire une particule
  active lorsqu'elle touche une face verticale extérieure (`HIT_PANE / SIDE`) ou qu'elle frôle la vitre extérieure sous le
  rebord à faible vitesse normale sortante (`< 0,25 m/s`, bande de 1,5 maille), réserve sa capacité atomiquement, puis crédite
  `glassVolume`, la quantité de mouvement tangentielle et les compteurs (`counters[13]` stock vitre, `counters[15]` particules
  capturées). Les éclaboussures rapides continuent leur vol balistique sans être détournées.

## Loi de glissement et passage au pied de la vitre

- **Gravité tangentielle et accrochage** : une goutte isolée sous le seuil de rétention (`pin = 0,55 mm`, modulé de ±18 % par
  un grain déterministe de verre) reste immobile sur vitre sèche. Dès que la hauteur dépasse le seuil (ou que la case aval est
  déjà mouillée), la composante verticale de `gravity` (`gAccel` signé, mis à jour par `setGravity`) accélère l'excédent,
  freiné par la viscosité (`1e-6 m²/s`) et le frottement de ligne de contact (`45 s⁻¹`). Une gravité inversée fait remonter
  l'eau vers le bord supérieur ; une gravité nulle l'arrête.
- **Filets cohérents** : l'eau s'étale peu latéralement (seuil `0,9 mm`) et la queue d'une goutte en mouvement se vide dans la
  case aval mouillée (`ebb = 0,08 s`), ce qui garde des gouttes et filets compacts jusqu'au pied de la vitre au lieu d'étaler
  un voile mort à mi-hauteur.
- **Transition vitre → table sans perte** (`footToDesk`) : au rang `v = 0`, le flux descendant réserve atomiquement la place
  libre dans `deskVolume[footCells[col]]`, crédite une poussée sortante douce (`0,125 m/s`) dans `deskMom`, débite `counters[13]`
  et crédite `counters[1]` et `counters[14]` (`glassToTableUnits`) du même montant. Tout surplus refusé par une case table
  pleine reste sur la vitre.
- **Retour arrière** : `glassVolume`, `glassMom` et `glassShown` entrent dans `SpillTransfer.checkpointBuffers()`.
- **Trace humide et lueur** : `rememberGlass` (une fois par quantum) garde 15 bits de trace humide sur le verre (séchage en
  16 s) et 16 bits de lueur (`enableGlow`), jamais lus par la physique.

## Dessin sur la face extérieure seulement

- `water/14-desk-water.wgsl` (`glassFaceAt`, `glassWaterAt`) et `water/04-bodies.wgsl` (`throughGlassObstacle`) lisent
  directement `glassVolume` (`@binding(77)`) et `glassShown` (`@binding(78)`), sans aucune texture supplémentaire (le composite
  reste à 16 textures et 8 tampons de stockage, limite par défaut).
- Un point dessiné est ramené dans l'espace solveur par `solverAt(p)` pour s'aligner avec les impacts et la flaque au pied du
  verre ; `glassFaceAt` ne retient que les quatre plans extérieurs verticaux (ni face intérieure, ni tranche haute : pas de
  double mouillage).
- Le champ lissé déforme la normale d'entrée (vue de devant) et de sortie dans `glassExit` (vue de derrière à travers le bac),
  réfracte l'arrière-plan, capte les reflets de la fenêtre (`deskDaylight`) et la lumière des lampes dans le verre (`glassLit`).

## Contrôles (26 décembre, GTX 1070, Vulkan headless)

- **Naga** (`npm run verify:shaders`) : 35/35 modules valides, 251 points d'entrée (`spillGlass.wgsl` : 9).
- **Tests CPU** (`tests/nextSpillGlass.test.ts`, `nextSpillLedger.test.ts`, `nextSpillSpread.test.ts`) : tous verts
  (accrochage, déclenchement par ajout, glissement + vidange vers la table, gravité inversée et nulle, refus de case table
  pleine sans perte, rejeu identique après restauration).
- **`scripts/glass-water-check.mjs`** :
  - Parité GPU (`SpillGlass` sur périphérique 8 tampons par défaut) vs CPU (`glass.ts`) à l'unité près sur 360 pas en gravité
    terrestre (avec saturation d'une case pied de table) et 240 pas en gravité inversée ; mutant de signe de gravité attrapé.
  - Scène live `aquarium-table` (`?spill=transfer`) : à 4,5 s, 881 particules capturées sur la vitre, 898 592 unités passées
    dans la flaque de la table, 3 552 unités en petites gouttes accrochées sur 82 cases, **résidu 0** à chaque point de contrôle,
    rejeu bit à bit identique après retour arrière (`t = 4,5 → 2,0 → 4,5 s`).
  - Visuel vérifié devant (`35 406` pixels modifiés, écart max `187`) et vu de derrière à travers le bac (`2 178` pixels,
    écart max `119`) + inspection directe de 4 captures (`t = 1,75 s` et `2,4 s`).
  - Coût GPU de `SpillGlass.encodeStep` (2 sous-pas par image avec eau active sur la vitre) sur GTX 1070 : **0,131 ms/image**
    (budget ≤ 0,5 ms/image ; retour immédiat ligne 1 sur vitre sèche).
- **Non-régression** : `spill-transfer-check`, `desk-water-check`, `spill-flight-check`, `spill-spread-check`, `time-travel-check`,
  `oxlint`, `tsc --noEmit`, `vite build` tous verts.

## Reste

- Non mesuré sur Apple M4.
- En attente du verdict visuel de l'utilisateur avant fusion et publication.
