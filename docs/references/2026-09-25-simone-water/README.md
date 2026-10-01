# Simone Andreotti — jets et coulées interactifs

Référence proposée par l’utilisateur le 25 septembre, pour une possibilité future : [Water simulation](https://lab.simone-dev.com/water-simulation). **Extension demandée le 26 septembre : toutes les options manquantes et une qualité comparable.** Voir l’[inventaire complet, les écarts et les lots RG26](options-2026-09-26.md), désormais intégrés à A17-13 dans la roadmap. Aucun remplacement du solveur décidé. Les essais ci-dessous restent les observations datées du 25 septembre.

## Ce qui a été vérifié

La page ouverte dans Chrome affiche « MLS—MPM / WEBGPU », une simulation décrite comme une sphère d’eau, ainsi que des panneaux Interaction, Grab object, Floating object, Pour liquid, Surface rendering, Foam & bubbles et Material. Le panneau de coulée expose activation, position XYZ, rotation XYZ, pression et largeur du jet. Le rendu expose rayon des particules, « Velocity stretch », seuil de profondeur, lissage de profondeur et d’épaisseur ; le matériau expose absorption, transmission, IOR et Fresnel. La gravité affichée initialement est nulle.

**Première tentative dans Chrome :** la page est restée sur « REQUESTING GPU », 0 FPS, sans erreur console enregistrée. Le nombre affiché de 180 000 particules n’était pas une mesure d’exécution. Cette limite a ensuite été levée en utilisant l’onglet déjà fonctionnel de l’utilisateur dans le navigateur intégré à Codex, à sa demande. « MLS—MPM » reste l’indication de l’auteur dans l’interface ; l’implémentation n’a pas été auditée.

## Essai en direct dans Codex

Simulation observée en mouvement à **50 000 particules affichées**, avec un compteur généralement entre 16 et 20 FPS pendant les observations. Ce compteur ponctuel n’est ni un benchmark isolé ni une comparaison avec Water2D. Aucun changement du nombre de particules ou de la caméra.

- Activation de Pour liquid : une buse apparaît et l’eau évolue autour de la masse principale.
- Gravité testée à −1 puis +1 : déplacement du volume vers le haut puis chute et accumulation en bas du domaine. Ces valeurs sont celles de l’interface, sans attribution d’unités physiques. Certains changements reconstruisent le volume (« BUILDING FLUID VOLUME »).
- Hauteur demandée à 85, ramenée par l’interface à 74,25 ; rotation Z testée à 20 puis restaurée à 0. Le changement de direction n’est pas quantifié.
- **Velocity stretch 2 → 0 → 2** : les éléments détachés passent d’une silhouette allongée à des disques/gouttes plus ronds. L’allongement aide visuellement à former des filaments, mais le jet reste discontinu dans ce cas. [Étirement 2](captures/01-jet-stretch-2.png), [étirement 0](captures/02-jet-stretch-0.png).
- **Stream width 1,5 → 3** : la coulée devient visuellement plus dense et raccordée dans la capture obtenue ; sa hauteur est également ajustée par l’interface à 73,5. [Jet élargi](captures/03-jet-width-3.png). La simulation continue entre les images : ce n’est pas un A/B à état physique identique.

Les trois captures ont été inspectées. Points intéressants : silhouettes qui s’étirent, filaments, continuité locale entre jet et nappe, variations de transparence/réflexion. Limites visibles dans cette configuration : bords granuleux, éléments détachés qui ressemblent à des disques, reflets cyan/blanc très forts. Ne pas présenter la démo entière comme une référence de réalisme physique ni extrapoler ces défauts à tous ses réglages.

Réglages de test restaurés : gravité 0, buse désactivée, position Y 69, rotation Z 0, largeur 1,5, étirement 2, rayon de flou 12 ; population conservée à 50 000. L’état instantané de l’eau a évolué et n’est pas restauré. L’onglet utilisateur reste ouvert. [Valeurs relues](restored-settings.json), [état pendant le test](live-settings.txt).

## Correspondance avec Water2D

- L’outil Verser existe déjà : `main3d.ts` positionne `sim.pour`, `sim3d.ts` émet les particules selon le débit et la capacité. Le premier prototype doit améliorer ce chemin existant.
- Le SSFR et la reconstruction anisotrope existent déjà (`shaders/3d/ssfrPass.ts`, `shaders/3d/kernels.ts`). Tester une meilleure continuité du jet et des gouttes à partir de ce socle ; l’étirement selon la vitesse a montré un effet visuel dans la référence, mais son bénéfice pour Water2D reste à comparer à état physique égal. Il ne suffit pas à lui seul à assurer la continuité.
- Le produit utilise PBF. L’oracle APIC/PIC/FLIP de `APIC.md` est expérimental, CPU 2D et isolé du produit ; il ne fournit pas un moteur MLS-MPM 3D prêt à intégrer.
- Une surface décrite uniquement par une hauteur ne suffit pas à représenter les jets libres, surplombs et gouttes détachées : conserver leur représentation volumique/particulaire dans le prototype.

## Proposition initiale A17-13 — 25 septembre

Cette proposition initiale de prototype est complétée par les lots RG26 du 26 septembre. La priorité de délégation actuelle reste Grok pour l’UI bornée, Sol pour les moteurs et Astra en dernier recours.

1. **Astra — contrat et scène témoin.** Un jet vers un bac, puis vers un obstacle ; débit, section, direction/vitesse d’injection et gravité explicites. Suivre eau injectée, retenue et sortie ; borner la population sans disparition silencieuse. Fixer avant patch les critères de stabilité et de collision.
2. **Sol — physique et rendu.** Généraliser l’émetteur existant à une buse orientable ; comparer reconstruction actuelle et variante adaptée aux jets. Préserver la section apparente, les gouttes détachées, l’épaisseur et la réfraction, sans fusion visuelle à travers un obstacle. Ajouter ensuite projections et écume localisée à l’impact si les critères passent.
3. **Grok — expérience sur API validée.** Preset « Verser », déplacement/orientation de la buse, débit, pause, reset et contrôles clavier. Une sphère d’eau en faible gravité serait un autre preset expérimental, à décider après ce prototype.

**Premier résultat à accepter :** un jet continu lisible de profil et de face, impact et accumulation cohérents, commande arrêt/reprise sans saut, et comparaison de rendu à état physique égal. Présenter séparément fidélité visuelle, conservation, collisions et coût GPU. Un rendu agréable ne prouve pas la précision de la physique.

Cette piste complète AQ25 (matériaux/optique) et peut fournir des acquis à Shore break (nappes/projections). Elle ne remplace aucun de ces lots et ne déclenche ni nouveau solveur ni intégration du code tiers.
