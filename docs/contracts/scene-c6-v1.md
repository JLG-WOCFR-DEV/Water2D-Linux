# C6 — contrat de scène versionnée v1

8 septembre 2026. Seuils et exemples gelés **avant** branchement UI (G8/G9). Aucun snapshot GPU ni replay. Le JSON de scène n’est pas une reprise de simulation.

## Couches d’état

| Couche | Contenu | Export de scène | Fichier / clé actuelle |
| --- | --- | --- | --- |
| Préférences utilisateur | Qualité visuelle, UI Simple/Laboratoire, auto-qualité, volume sonore futur | **Non** | `water2d.settings*`, `water2d.uiDepth` |
| Expérience | Mode, population cible, gravité, remplissage, ambiance nommée | Oui, bloc `simulation` / `ambiance` | URL `preset` historique ≠ ce document |
| Scène éditable | Bac, objets (IDs, poses, quaternions), lampes, caméra | **Oui** | `*.scene` et `*.cam` / `view2d` aujourd’hui, sans version |
| Snapshot dynamique | Particules, vitesses, KE, temps simulé, pause, robinet ouvert | **Non** | Mémoire GPU / CPU |
| Replay | Graine + journal de ticks et de gestes | **Jamais** via ce JSON | Absent ; spawn produit = `Math.random` |

Un export restaure la **description éditable** et la caméra. Il ne replace pas l’eau, n’annule pas la pause et ne rejoue pas un geste. Deux graines distinctes : `seed` (tests / futur spawn déterministe) et `visualSeed` optionnel (effets visuels). Tant que le spawn produit utilise `Math.random`, `seed: 0` signifie « non spécifié ».

## Document v1

```text
schema     = "water2d.scene"
version    = 1
units      = "world"          unités de simulation, pas le SI
mode       = "2d" | "3d" | "flex"
id         identifiant document /^[a-z][a-z0-9-]{0,47}$/
seed       entier 0 … 2³²−1
```

Objets : `ball` | `duck` | `rock` | `light`. IDs stables, uniques dans le document, même motif. Canard → asset catalogue `duck`. Balle, rocher et lampe sont procéduraux. Positions 2-vecteur en 2D, 3-vecteur en 3D/Flex. Quaternion 3D `[x,y,z,w]` unitaire, hémisphère `w ≥ 0` (double couverture). Angle 2D en radians. Plafonds : 8 corps, 24 rochers, 8 lampes (`renderSafety`).

Bac défaut : 2D `w=0,94 h=0,62 cx=0,50` ; 3D `[-220,0,-220]…[220,300,220]`.

Taille maximale du document : **256 Kio** UTF-8. Titre ≤ 80 caractères.

## Ce que l’import ne fait pas

- Fusionner une scène 2D dans un bac 3D (`mode-mismatch`).
- Accepter `version ≥ 2` (`future-version`) : G8 devra alors fournir un migrateur.
- Remplacer la scène active si parse/validation échoue.
- Charger les préférences ni l’état particulaire.

## Migration v0 → v1

JSON actuel `SceneState` (`bodies` / `rocks` / `lights`, sans `schema`) :

1. `mode` fourni par l’appelant (clé `water2d.settings*.scene`).
2. IDs `body-1…`, `rock-1…`, `light-1…` d’après l’ordre.
3. `type ≥ 0,5` → `duck` (asset `duck`), sinon `ball`.
4. Quaternion identité `[0,0,0,1]` ; angle 2D `0`.
5. Vitesses **non** restaurées (absentes du v0).
6. `seed = 0`, `id = legacy-{mode}`.
7. Caméra lue à part (`*.cam` / `view2d`) : G8 la joint au document ; le migrateur d’objets ne l’invente pas.

NaN / Inf → objet rejeté dans `clampScene` historique, **échec d’import** ici (`non-finite`) : un document v1 ne corrige pas en silence une pose corrompue. La lecture locale v0 de G8 migre puis joint la caméra ; `clampScene` reste la régression v0 dans `persist.ts`.

## Import transactionnel

Ordre : mesurer la taille → parser JSON → valider schéma/version/mode → normaliser quaternions → vérifier IDs, plafonds, assets → **puis** remplacer. Toute erreur renvoie le document **inchangé** et un code :

| Code | Cas |
| --- | --- |
| `too-large` | > 256 Kio |
| `truncated` | texte qui commence comme un objet/tableau et ne parse pas |
| `invalid-json` | JSON illisible autrement |
| `unknown-schema` | `schema` présent et ≠ `water2d.scene` |
| `future-version` | `version` entière > 1 |
| `mode-mismatch` | mode ≠ bac actif |
| `non-finite` | NaN / Inf dans une grandeur numérique |
| `too-many-objects` | plafonds corps/rochers/lampes |
| `duplicate-id` | collision d’ID |
| `invalid-id` | motif d’ID |
| `invalid-quaternion` | norme nulle après lecture (avant repli identité, qui n’est **pas** appliqué à l’import v1) |
| `missing-asset` | `duck` ou id catalogue inconnu |
| `quota` | écriture localStorage refusée (G8) |

Sélection : si l’ID sélectionné disparaît (suppression ou import), sélection = `null`. Après duplication, G9 sélectionne le nouvel ID.

## Commandes undoables

`add`, `remove`, `move`, `rotate`, `duplicate`, `modify`, `import`. Un glisser = **une** transaction : `from` = pose au pointerdown, `to` = pose au pointerup ; les `move` intermédiaires coalescent. Le temps physique, le robinet et Pause n’écrivent pas l’historique.

Historique borné : **100** entrées, **1,5 Mio** UTF-8 cumulés des commandes sérialisées. Au-delà, les plus anciennes tombent. Une seule commande plus grosse que le plafond évince le reste et reste seule.

## Déterminisme

Les scènes de test fixent `seed` (référence captures : `0x20260904`). `visualSeed` ne pilote pas le PBF. Le JSON v1 n’enregistre pas le flux d’agitation C4 : ce n’est pas un replay. G10 pourra figer seed + document pour une expérience, pas pour rejouer le GPU.

## Exemples

Valides / invalides : [examples/c6/](examples/c6/). Types et oracles : `src/sceneDocument.ts`, `src/sceneCommands.ts`, `src/editHistory.ts`.

## Frontière G8 / G9

G8 a branché serializer, boutons, clés locales, messages, quota. G9 a branché Undo/Redo UI, duplication visible, drag = une entrée. G10 fige seed + document pour trois expériences guidées 2D ; ce n’est pas un replay GPU.
