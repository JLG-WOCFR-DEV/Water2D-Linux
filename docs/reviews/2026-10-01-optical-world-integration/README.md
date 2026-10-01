# R31-b — comparaison native et consommateur optique monde

Checkpoint préparatoire du 2 octobre 2026. **Le code et le harnais sont prêts ; la campagne GPU R31-b n'a pas encore été exécutée.** Les preuves matérielles de R31-a restent celles du [prototype géométrique](../2026-10-01-optical-world-geometry/README.md), pas des preuves de ce nouveau consommateur.

Le [contrat](../../contracts/optical-world-integration-r31b.md) sépare deux résultats attendus : capturer les vrais renderers SSFR/hybride sur les mêmes snapshots figés, puis vérifier une composante transmise dont toutes les interfaces et tous les segments liquides viennent du champ monde. Snell, Fresnel déclaré, radiance liée à l'IOR, réflexions totales et Beer sont composés sur les trajets effectivement suivis.

Le prototype possède un champ immuable, borne ses requêtes et refuse les départs secondaires ambigus. Il reste isolé : pas d'import dans le renderer produit, pas de changement du solveur ni de bascule automatique de l'aquarium. Les reflets non-TIR, le verre, les caustiques, la diffusion, la population complète et la qualification temporelle ne sont pas livrés dans ce checkpoint.

- [État d'implémentation et ressources](implementation-ready.md)
- [Revue indépendante avant GPU](astra-review.md)
- [Tests CPU et passages rouges/verts](cpu-contract-check.md)
- [Oracle indépendant des chemins](oracle.mjs)
- [Harnais natif et GPU](browser-probe.mjs)
- [Lanceur sous Portly](probe.mjs)

La suite après le commit/push demandé par l'utilisateur est la première campagne matérielle, la lecture des captures et des statuts, puis les corrections et la revue finale. Aucune image ni métrique R31-b matérielle n'est revendiquée à cet état.
