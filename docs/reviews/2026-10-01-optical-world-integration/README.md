# R31-b — comparaison native et consommateur optique monde

**Campagne GPU exécutée le 2 octobre 2026, favorable dans le périmètre isolé B1/B2.** Apple Metal, Portly `tmp_628198f8`, code 0 : 20 cas natifs SSFR/hybride, 10 vues du champ monde, 19 mires optiques, 18 cas de parité WGSL et 10 chemins avec oracle CPU indépendant. Sources figées, aucune erreur GPU/page. [Résultats, correctifs et lecture des captures](gpu-followup.md), [rapport numérique](gpu-result.json), [revue GPU Astra](astra-review-gpu.md).

Le [contrat](../../contracts/optical-world-integration-r31b.md) sépare deux résultats attendus : capturer les vrais renderers SSFR/hybride sur les mêmes snapshots figés, puis vérifier une composante transmise dont toutes les interfaces et tous les segments liquides viennent du champ monde. Snell, Fresnel déclaré, radiance liée à l'IOR, réflexions totales et Beer sont composés sur les trajets effectivement suivis.

Le prototype possède un champ immuable, borne ses requêtes et refuse les départs secondaires ambigus. Il reste isolé : pas d'import dans le renderer produit, pas de changement du solveur ni de bascule automatique de l'aquarium. Les reflets non-TIR, le verre, les caustiques, la diffusion, la population complète et la qualification temporelle restent ouverts. Sur 36 864 rayons d'images de transmission, 123 atteignent la limite de chemin et 22 refusent la continuation ; leur statut est affiché, sans fond inventé.

- [État d'implémentation et ressources](implementation-ready.md)
- [Revue indépendante avant GPU](astra-review.md)
- [Tests CPU et passages rouges/verts](cpu-contract-check.md)
- [Oracle indépendant des chemins](oracle.mjs)
- [Harnais natif et GPU](browser-probe.mjs)
- [Lanceur sous Portly](probe.mjs)

Le checkpoint préalable `91afbd7` a été poussé avant les campagnes. Deux sorties rouges ont été conservées ; les correctifs incluent le choix de cellule DDA près d'une face et une garde de résidu avant transport. Les sources R31-a historiques restent des preuves de leur SHA : la nouvelle source WGSL a ses propres [77 régressions sur snapshots figés](geometry-regression-result.json), Portly `tmp_520d28f6`, code 0, sans rejouer le solveur PBF ni écraser le rapport du 1er octobre.

La suite produit exige un propriétaire de géométrie accéléré à population réelle, les budgets et la qualification temporelle. Le [contrat de matière/encre](../../contracts/fluid-material-ink-2026-10-02.md) prépare les attributs ; R31-b ne livre pas encore une encre absorbante dans le renderer 3D.
