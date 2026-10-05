# Water2D — feuille de route

Mise à jour : 6 octobre 2026. La refonte avance par incréments derrière
`?engine=next`, avec maintien du produit actuel jusqu'à une bascule mesurée.

Le [plan d'exécution](docs/refonte-2026-10/PLAN-CODEX.md) est la file de travail
unique. Le [bilan et les décisions](docs/refonte-2026-10/README.md) donnent le
périmètre ; le [journal W0](docs/refonte-2026-10/journal/W0.md) donne les preuves
et les limites initiales ; le [journal W1](docs/refonte-2026-10/journal/W1.md)
consigne les fondations en cours.

| Vague | Livrable | État | Décision |
| --- | --- | --- | --- |
| W0 | Archivage, hygiène, verify, baseline, produit/design | Réserves RF-01/RF-03/RF-04 | G0 technique non acquis ; incrément visible accepté |
| W1 | Contrats complétés, shell, spikes MPM et surface/traceur | RF-10/RF-11/RF-15/RF-40 réalisés ; RF-41 livré pour revue | Doigt physique RF-41 à qualifier ; RF-12/14 et spikes restants ; G0 sous réserves |
| W2 | Backend, couplage solide, rendu et outils intégrés | À venir | G-SOLVER : MPM ou repli PBF qualifié |
| W3 | Matière, lumière, interactions, temps et exports | À venir | G-RENDER et G-UX |
| W4 | 2D, mobile, accessibilité, performance et migration | À venir | G-SWITCH : deux GPU et revue utilisateur |
| W5 | Retrait des chemins remplacés et documentation finale | À venir | Liste de sortie, sans déploiement |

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
