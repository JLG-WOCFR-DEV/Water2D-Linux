# U2 — résumé de scène au froid v1

16 septembre 2026. Reliquat Q1 : `#sceneSummary` disait « aucun objet » jusqu’à Pause, alors que le canard par défaut est déjà dans le bac. Pas C8, pas d’Actions.

## Règle

Après `shouldSeedDefaultDuck3D` + `dropBody`, republier le résumé et la liste d’objets. Le compte suit `sim.bodies` (plus rochers et lampes), pas un rafraîchissement de pause. Pas à chaque frame.

Sans scène URL ni JSON persisté : « Bassin 3D, 1 objet. » Pause ajoute « , en pause » sans changer le compte.

## Preuves

Logiciel : `tests/sceneVisible3d.test.ts`, `tests/hudCopy.test.ts`. UI Apple : [revue du 16 septembre](../reviews/2026-09-16-u2-summary/README.md).
