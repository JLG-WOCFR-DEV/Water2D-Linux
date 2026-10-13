# RF-23 — deux pas MPM dans une soumission Metal

13 octobre 2026. Le [harnais RF-23](../../../scripts/rf23-initial-water-gpu.mjs) compare deux pas GPU séquentiels à deux pilotes distincts encodés dans un seul `GPUCommandEncoder`. Le premier candidat est copié sur GPU vers l'entrée du second avant sa passe ; les deux résultats utilisent le même ticket de soumission. Aucune lecture CPU ne sépare les pas.

Portly `tmp_68a93b9b`, code 0, Apple M4/Metal : huit particules, `dt = 0,0010000000475 s` sous la borne initiale `0,001863389965 s`, deux candidats de `1 152` octets **bit-identiques** au témoin séquentiel, statuts `0/0`, zéro erreur GPU, scope ou page. Après la fence, les deux candidats passent le format de checkpoint et leurs bornes de stabilité sont `0,001863389965 s` sur ce cas ; la borne intermédiaire autorise donc le second pas mesuré. Brut local ignoré : `output/rf23-two-step-batch-2026-10-13.json`.

Cette preuve établit l'ordre des passes et la capacité de chaînage, pas l'admissibilité générale de plusieurs sous-pas : le paquet et `dt` restent fixes ; la borne de stabilité, les commandes, les collisions et les invariants du candidat intermédiaire ne sont pas réévalués avant le second pas. Deux pilotes complets doublent les buffers de travail de ce prototype. Le prochain lot doit soit fournir une borne conservatrice valable pour toute la fenêtre, soit vérifier l'état intermédiaire sur GPU et refuser le lot entier sans publication lorsque la borne se resserre. Le chemin `SimBackendV2.encodeFrame`, les vagues et G-SOLVER restent ouverts.

L0 final `tmp_7898189d`, code 0 : 2 015 tests/269 fichiers, lint, typage et build. Liens `tmp_f4334209`, code 0 : 3 055 contrôlés, zéro rupture introduite. Roadmap 120 lignes ; `git diff --check` propre.
