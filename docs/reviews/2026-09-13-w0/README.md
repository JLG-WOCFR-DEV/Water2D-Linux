# W0 — Reproduction eau / objets 2D

**Diagnostic livré ; correctif W1 non accepté.** Le symptôme est reproduit sur le vrai solveur GPU : retirer une balle immergée laisse une enveloppe liquide persistante. Deux balles proches reproduisent la forme de la capture utilisateur. Les six placements statiques seuls ne révélaient pas ce défaut. La représentation physique et le rendu contribuent à des niveaux distincts.

![Deux balles retirées, rendu actuel](case-8-stage-3.png)

## Rejouer et vérifier

Ouvrir [le banc W0](http://localhost:4186/docs/reviews/2026-09-13-w0/index.html) sur le serveur Water2D/dev géré par Portly. La page exécute le solveur réel, produit les images et un rapport visible. Aucun accès à la scène utilisateur, aucune persistance ; le périphérique est détruit à la fin. Source : `src/diagnostics/waterContact2d.ts`, entrée distincte jamais importée par l’atelier.

Le rapport archivé est [baseline-final.json](baseline-final.json). La commande `node scripts/water-contact-gate.mjs docs/reviews/2026-09-13-w0/baseline-final.json reproduction` vérifie la reproduction. Sans l’argument `reproduction`, elle échoue sur le symptôme. **Cette commande vérifie une capture ; elle ne prétend pas relancer le GPU.** Pour une nouvelle preuve, rejouer la page puis exporter son rapport. Les liens « État physique » exposent les positions et vitesses ; [snapshot du retrait simple](lift-state.json).

Configuration : Apple / metal-3, WebGPU du navigateur intégré, 640×420, 900 particules, réseau initial sans jitter, 360 ticks de sédimentation à 1/120 s. Six cas : aucun objet, balle sèche, moitié immergée, immergée, deux balles, canard. Puis retrait simple immédiat, retrait simple après deux secondes et retrait double après deux secondes. Contact initial 240 ticks ; levée de 125 unités sur 120 ticks ; robinet, pointeur et émission whitewater désactivés. Corps tenus par le mécanisme de manipulation existant.

Chaque cas fige **un même buffer physique** pour : points physiques, champ brut, champ filtré, rendu final. Les images des champs montrent le masque `densité ≥ 1,05`, pas une nouvelle simulation. La lecture du champ inverse Y pour retrouver les coordonnées physiques. Les particules inactives sont exclues dans la version finale du banc ; le compte actif est mesuré, distinct du `sim.N` non repollé.

Les états GPU ne sont pas identiques bit à bit entre exécutions (ordre des accumulations GPU). Le verdict est reproductible : [premier retrait](lift-report.json), [rejeu](lift-repeat.json), [rapport final](baseline-final.json). Les anciens rapports restent historiques et ne remplacent pas la mesure finale du compte actif.

## Signal qui détecte le défaut

Couronne testée : au-dessus du centre de l’objet et du niveau mesuré loin de lui moins deux espacements particulaires (22 unités), à proximité horizontale du corps et en dehors de son disque plus 2 unités. Pour deux corps, l’aire est une union, sans double compte. Le niveau distant est la médiane du premier pixel liquide entre x=70 et x=169. Le cas immédiat est documenté mais exclu du verdict de persistance : une éclaboussure transitoire est légitime.

| Cas final | Pixels liquides bruts / filtrés dans la couronne | Particules physiques dans la couronne |
| --- | ---: | ---: |
| Six placements statiques | 0 / 0 | 0 |
| Retrait simple, après 2 s | 2 210 / 2 224 | 18 |
| Retrait double, après 2 s | 4 358 / 4 383 | 32 |

Toutes les scènes témoin conservent 900 particules actives, restent finies et sans pénétration du disque mesurée. Occupation des cellules ≤ 8 sur le cas témoin au repos, loin du plafond 64. Les diagnostics de densité utilisent la définition et le noyau C5 ; `N × 11²` est le volume de référence, pas une preuve d’incompressibilité.

## Variantes causales

Chaque variante remplace seulement un terme dans le banc, jamais dans le produit. Les variantes GPU sont fabriquées à partir des programmes de production et réutilisent leurs layouts. Les hypothèses sont conservées même lorsqu’elles sont réfutées comme cause suffisante.

| Variante, retrait simple après 2 s | Pixels filtrés | Conclusion bornée |
| --- | ---: | --- |
| [Sans friction tangentielle du contact final](no-friction.json) | 2 338 | Ne suffit pas |
| [Cohésion explicite nulle](no-cohesion.json) | 2 267 | Ne suffit pas |
| [Sans poussée par le nuage solide](no-cluster-contact.json) | 2 194 | Ne suffit pas |
| [Contrainte de densité non attractive](no-tension.json) | 0 | Contribution de la traction de densité établie ; pas une acceptation globale |

Les trois premières variantes ne changent pas le signe attractif de λ pour une densité inférieure au repos. La quatrième teste `C=max(ρ/ρ0−1,0)`, gradient, ε et pression artificielle conservés. Ce traitement unilatéral est décrit dans [Unified Particle Physics, Macklin et al. 2014](https://mmacklin.com/uppfrta_preprint.pdf). [PBF 2013, section 4](https://mmacklin.com/pbf_sig_preprint.pdf) explique l’instabilité de traction et le compromis de cohésion. Ces sources justifient l’expérience, pas une validation de ce dépôt.

Les variations de reconstruction utilisent exactement les mêmes 18 particules retenues : rayon 18 → 36, aire 1 469 → 2 944 pixels ; flou 0 → 4, aire 2 210 → 2 241 ; seuil 0,85 → 1,25, aire 2 354 → 2 111. Détails dans `variants` du rapport final. Le rayon amplifie le défaut ; réduire le flou ou changer le seuil ne libère aucune particule. Aucun plafonnement au niveau initial n’est proposé.

## Pourquoi le prototype reste refusé

Le [rejeu complet non attractif](no-tension-all.json) laisse **1 792 pixels** dans le cas de deux balles retirées. L’image montre une poche entre les corps, différente de l’enveloppe extérieure initiale ; sa part de liquide géométriquement retenu et d’épaisseur reconstruite reste à quantifier avant de changer l’oracle. Ne pas supprimer cette exigence pour obtenir du vert.

Le même prototype perd deux particules dans les placements moitié immergée et double, trois avec le canard. La densité intérieure au repos diminue d’environ 4,6 %, le volume occupé estimé augmente. Les placements initiaux contiennent une insertion dans le liquide : W1 doit aussi comparer une insertion progressive, puis couvrir le placement instantané de l’atelier. Une amélioration visuelle seule ne suffit pas.

**W1 doit traiter le solveur et le contact avant la finition de reconstruction** : contrat de pression/tension explicite, conservation du compte, densité occupée, cas du liquide retenu entre corps, puis intégration CPU/GPU 2D et régression des vagues/déplacements. Aucun shader produit n’a changé en W0. Les tolérances numériques finales de W1 restent à figer à partir de ces témoins et des contrats C5 ; elles ne sont pas déduites du seul prototype.

Les 36 images `case-0` à `case-8`, `stage-0` à `stage-3`, correspondent aux neuf cas et quatre étapes. Build/typecheck/lint et gates archivés dans [validation.md](validation.md). Pas de mesure p95, pas de qualification d’autres familles GPU, pas de clôture C8.
