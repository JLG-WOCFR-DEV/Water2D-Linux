# Contrats CPU du prototype R31-a

Exécution par Codex, 1er octobre 2026. Les six tests numériques de `tests/opticalWorldGeometry.test.ts` vérifient normalisation du réseau, gradient en unités monde sur axes de pas différents, signe exact près de zéro, priorité du solide hors grille, frontière négative et paramètres représentables sur le GPU.

Premier passage Portly `tmp_d2c3025c`, code **1** : quatre tests passent ; deux échouent avant les corrections associées à la revue Astra. Le champ constant `+5e-7` est encore classé `boundary` au lieu de `water`, et une borne de dimension deux n'est pas refusée. Les attentes numériques sont conservées ; ce passage n'est pas une preuve verte. Le contrôle de types/lint ciblé précédent de Sol (`tmp_a808c112`, code 0) ne vérifie pas ces comportements.

Passage après corrections, Portly `tmp_37746a3e`, code **0** : les six tests passent, ainsi que le contrôle de types et le lint ciblé. Les mêmes attentes numériques ont été conservées.

Passage final après la campagne GPU `tmp_5db0bc0a`, Portly `tmp_24f166a2`, code **0** : lint, build et **958 tests / 136 fichiers**, dont les six tests R31-a. `git diff --check` est également sans erreur. Les sources moteur/harnais n'ont pas été modifiées après cette campagne ; la documentation de clôture est actualisée séparément. Aucun test CPU ne remplace l'exécution du WGSL réel ni ne qualifie l'esthétique de l'aquarium.
