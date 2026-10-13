# RF-23 — adaptateur `SimBackendV2` à slots fixes (13 octobre 2026)

`ExteriorMpmBackendV2` implémente la surface du contrat v2 sur la session MPM 3D existante : initialisation depuis `SceneDoc4`, frames `advance`/`single-step` à un sous-pas, particules candidates et publiées, ticket partagé, snapshot, reset/restore étagés et statistiques non bloquantes. La grille est déclarée `null` tant qu'aucune grille publiée n'existe ; cette lease garde la révision source. Le profil physique (espacement, grille, limites et shaders) est fourni explicitement. L'initialisation n'admet qu'un palier d'un sous-pas et une capacité exactement égale au semis ; `setCapacity` n'accepte que l'identité et refuse une croissance à chaud.

- Ciblé Portly `tmp_b378222e`, code 0 : 33 tests/2 fichiers, typage et lint. Un palier à deux sous-pas et une capacité incompatible sont refusés avant tout accès GPU.
- L0 Portly `tmp_790d8e7b`, code 0 : 2 044 tests/272 fichiers, lint, typage et build.
- L1 Apple Metal `tmp_8bc8071c`, code 0 ; brut local ignoré `output/rf23-backend-v2-contract-2026-10-13.json`. Huit porteurs : grille `null` sous lease bloquante, croissance refusée, frame sans sous-pas publiée en révision 1 après ticket partagé, pas physique au tick 1, reset puis restore en époque 2 avec 12 canaux identiques. Stats `pending` pendant la fence ; zéro erreur GPU, scope ou page.
- Liens et syntaxe du harnais `tmp_bab70e32`, code 0 : 3 096 liens contrôlés sans nouvelle rupture ; roadmap 120 lignes, diff propre.
- Ce raccord ne qualifie pas RF-23 : slots dynamiques, émetteurs/drains, corps couplés, grille publiée, multi-sous-pas par frame, budgets du pool et scènes longues restent ouverts. Le moteur historique et `?engine=next` restent séparés ; G0 et G-SOLVER demeurent sous réserves.
