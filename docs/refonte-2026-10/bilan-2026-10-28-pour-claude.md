# Bilan Water2D et bugs pour Claude au 28 octobre 2026

Destinataire : Claude, pour préparer les prochaines corrections. État examiné : branche `refonte/v2`, commit `e2dad8d395a6f04ff8a154b192a90ad7f3e5f012`, après R4. Aucun code produit modifié par cet audit. Des modifications concurrentes de `WaterRenderer.ts` et `water.wgsl` sont apparues en fin d’audit, à 10 h 23–10 h 24, après les contrôles : elles sont conservées et ne sont pas qualifiées ici.

L’application dispose maintenant d’un atelier riche, d’un moteur physique documenté et d’un rendu nettement enrichi depuis le 26 octobre. Les **753 tests passent**, la compilation réussit et les **huit scènes contrôlées** démarrent sans erreur JavaScript ni WebGPU. **Cinq bugs fonctionnels sont reproduits**, dont quatre dans le partage : un lien peut dupliquer les objets, changer leur densité, leur taille ou leur matière. Viennent ensuite les défauts de contact eau–objet et la qualification sur d’autres appareils.

## État de l’application

| Domaine | État actuel |
| --- | --- |
| Produit | Atelier ouvert sur l’eau, gestes de manipulation, catalogue de 33 scènes T1–T6, défis, aide initiale, textes FR/EN, thèmes clair et sombre. |
| Physique | APIC 3D sur grille MAC, pression MGPCG, couplage avec les objets, obstacles fixes, viscosité, tension de surface, huile, colorant, salinité, gravité locale, batteur, jets et bac en mouvement. API liquide v9. |
| Temps | Pause, ralenti, pas et rembobinage. Les preuves de rejeu exact sont dans les journaux du moteur ; le bilan ne relance pas toute la qualification physique. |
| Rendu récent | Rides fines, caustiques au fond, soleil réglable en direct, bois scanné pour la table, matières GGX, verre et glace sur les billes, cylindre d’acier, cube d’aluminium, surface des jets en profondeur d’écran. |
| Partage | Photo et clip disponibles ; liens de réglages présents, mais plusieurs erreurs de restitution confirmées ci-dessous. Photo et clip non retestés dans cette session. |
| Matériel | Qualification historique sur Apple M4/Metal. Le passage navigateur du jour utilise Chromium 153, adaptateur Apple/Metal, 1280 × 800, DPR 1. Safari, téléphone réel et autres GPU restent à qualifier. |

Sources : [scènes](../../src/next/content/scenes/index.ts), [API](../../src/next/liquid/api.ts), [feuille de route](../../ROADMAP.md), [R1–R3](journal/R1.md), [retours V1–V5](journal/R2.md), [matières M1–M5](journal/M1.md), [jets R4](journal/R4.md).

### Points déjà traités à ne pas remettre dans la liste des bugs ouverts

- Le bord droit de l’eau au repos a été corrigé par dépôt miroir ; la normale supérieure vient du niveau du solveur.
- L’écume est désormais masquée par l’eau située devant elle.
- La longueur de la buse de Colladon rejoint l’origine du jet.
- La lumière se règle en direct dans toutes les expériences.
- Les matières ne sont plus une simple couleur uniforme ; R4 remplace les anciennes traînées des jets par une surface réfractive.

Ces livraisons ne valent pas acceptation visuelle générale. Leurs limites restantes sont détaillées plus bas.

## Bugs fonctionnels à corriger en premier

Priorités proposées : **P1** pour une restitution de scène qui change son contenu ou sa physique ; **P2** pour une incohérence visible ou accessible ; **P3** pour la maintenance documentaire. Les symptômes marqués « reproduit » proviennent du navigateur, pas seulement d’une lecture du code.

### B1 P1 Le partage ajoute les objets de la scène une deuxième fois

**Reproduit.** Ouvrir `/#/play/canard`, choisir **Partager → Copier le lien**, puis ouvrir ce lien dans une page neuve. Un canard avant partage ; deux canards après ouverture.

La scène de départ crée déjà son canard. `shareSettings()` exporte tous les objets ; la restauration appelle ensuite `addObject()` pour chacun, sans remplacer les objets initiaux. Les deux canards ont chacun une densité de 350 kg/m³ et une masse d’environ 93,83 g : la physique de la scène partagée change réellement.

**Code :** [LiquidWorkshop.ts](../../src/next/ui/LiquidWorkshop.ts), lignes 478–509 ; [scène Canard](../../src/next/content/scenes/canard.json). Le même chemin implique que la suppression d’un objet initial ne peut pas être restituée par une simple liste d’ajouts ; cette variante reste à tester séparément.

**Correction attendue :** définir explicitement si le lien contient la liste complète des objets ou des modifications de la scène, puis appliquer ce contrat sans doublon. Traiter les refus d’ajout au lieu d’annoncer systématiquement que le lien a été appliqué.

**Critère :** même nombre, mêmes formes et mêmes propriétés après réouverture, y compris une scène sans objet, une scène avec objets initiaux, une suppression et une scène à huit objets.

### B2 P1 Le partage perd la densité personnalisée

**Reproduit.** Dans l’atelier, ajouter une balle, ouvrir les détails de l’objet, appliquer **1 234 kg/m³**, copier le lien puis le rouvrir. La densité devient **510 kg/m³** ; la masse passe d’environ **80,77 g à 33,38 g**. Un objet qui coule devient un objet qui flotte.

Le format `SharedObject` transporte un identifiant du plateau, une position et éventuellement une matière. Il ne transporte pas la densité précise. La restauration reconstruit donc les valeurs du catalogue.

**Code :** [share.ts](../../src/next/ui/share.ts), interface `SharedObject`, encodeur et `trayObjectOf()` ; [LiquidWorkshop.ts](../../src/next/ui/LiquidWorkshop.ts), lignes 465–486.

**Correction attendue :** sauvegarder la densité effective indépendamment de la matière d’apparence, la valider à la lecture et conserver la compatibilité des liens existants.

**Critère :** une balle de 1 234 kg/m³ revient à 1 234 kg/m³, avec la même taille et la même masse. Le test doit traverser l’interface et la recréation du runtime, pas uniquement `encodeShare()` / `decodeShare()`.

### B3 P1 Le partage change la taille après un changement de matière

**Reproduit.** Ajouter un **Cube d’aluminium**, choisir **Chêne** dans l’inspecteur, copier le lien et le rouvrir. Le rayon équivalent utilisé par le solveur passe de **2,5 cm à 3 cm**, et la masse de **47,12 g à 81,43 g**, soit **+72,8 %**. La densité reste à 720 kg/m³.

`trayObjectOf()` retrouve un modèle du plateau par forme et proximité de densité : il choisit alors le cube de chêne, plus gros que le cube d’aluminium d’origine. `SharedObject` ne mémorise pas la taille réelle ; `bodyPlacements()` ne l’expose pas non plus.

**Code :** [share.ts](../../src/next/ui/share.ts), `trayObjectOf()` ; [objectTray.ts](../../src/next/ui/objectTray.ts), tailles des deux cubes ; [runtime.ts](../../src/next/liquid/runtime.ts), lignes 505–508.

**Correction attendue :** séparer la forme, la taille et les propriétés physiques du choix d’un objet de catalogue.

**Critère :** un changement de matériau suivi d’un partage conserve la taille et la masse effectives, pour chaque forme du plateau.

### B4 P1 Une bille de verre revient en granit

**Reproduit.** Ajouter une **Balle**, choisir **Verre**, copier le lien et le rouvrir. Avant : `materialId=verre`, 2 500 kg/m³, rayon équivalent 2,5 cm. Après : `materialId=granite`, 2 700 kg/m³, rayon équivalent 3 cm. Le lien contient pourtant bien `verre`.

Le modèle du plateau choisi est `stone`. La restauration appelle `addObject()`, puis immédiatement `runtime.setBody(added, { materialId })`. Or `addBody()` lance une relecture asynchrone et `setBody()` exige que l’objet figure déjà dans `bodyStates` ; son refus est ignoré par l’interface. Le problème de taille est celui de B3, mais la perte de matière vient de ce second chemin.

**Code :** [LiquidWorkshop.ts](../../src/next/ui/LiquidWorkshop.ts), lignes 504–509 ; [runtime.ts](../../src/next/liquid/runtime.ts), lignes 779–816.

**Correction attendue :** créer l’objet avec ses propriétés finales dans une même commande, ou attendre sa disponibilité avant de le modifier ; vérifier les retours de commande. L’interface ne doit pas annoncer une restauration complète après un refus.

**Critère :** une bille de verre reste en verre, avec sa densité et sa taille exactes ; même contrôle pour la glace et un métal appliqué à une autre forme.

### B5 P2 Le cube d’aluminium est annoncé comme du granit

**Reproduit.** Ajouter un **Cube d’aluminium**. L’inspecteur indique bien `aluminium`, le runtime aussi, mais le nom accessible du bouton d’objet contient **« Granit · Coule »**.

`bodyListLabel()` cherche uniquement le premier matériau ayant la même densité. Granit et aluminium ont tous deux 2 700 kg/m³. L’inspecteur a déjà une résolution qui privilégie `materialId`, mais le libellé ne l’utilise pas.

**Code :** [BodyInspector.ts](../../src/next/ui/BodyInspector.ts), lignes 63–82 ; appel dans [LiquidWorkshop.ts](../../src/next/ui/LiquidWorkshop.ts), boutons `.liquid-object`.

**Correction attendue :** partager la logique de reconnaissance de matière entre le libellé et l’inspecteur. Garder un libellé personnalisé quand la densité a été modifiée.

**Critère :** aluminium et granit restent distincts en FR et EN, dans l’inspecteur comme dans les noms accessibles.

## Rendu et limites encore ouvertes

| Point | Évidence et statut | Suite utile |
| --- | --- | --- |
| Halo ou disque autour des objets flottants | Visible dans les captures du jour de Canard, Bois et pierre et Piscine. M1 documente un creux du champ de densité autour des corps. | Priorité visuelle P2 : isoler reconstruction de surface, interface et ombre. Comparer à caméra et temps simulé fixes ; ne pas modifier la flottaison pour masquer le défaut. |
| Matériau verre ou glace sur une forme non sphérique | Limite explicitement livrée dans M1 ; le shader exige `bodyVisual(...) == 0u` pour la transmission. Le menu de matières permet pourtant ces choix sur les autres objets. Pas de nouvelle reproduction visuelle dans ce bilan. | Rendre le comportement cohérent avec le choix proposé : transmission des formes ou indication claire de la limite. Vérifier canard, cube, galet et cylindre. |
| Jets et TAA | R4 documente que le TAA ne connaît pas la profondeur des jets. Réfraction limitée à l’image et à 3 cm de parcours dévié. | Rechercher des traînées pendant l’orbite et lors des jets rapides ; ces limites techniques ne prouvent pas à elles seules un artefact visible. |
| Points sombres aux arêtes | Dette P16 ; 77 pixels sur 82 expliqués par une origine de rayon sous le fond, cinq non expliqués. Les arêtes ont changé avec M1. | Reproduire de nouveau sur HEAD avant de reprendre les anciens nombres. Ne pas déclarer les 82 pixels encore présents sur la base du seul journal. |
| Caustiques | Au fond seulement ; pas sur les objets, la table ni les parois. Rides désactivées hors pesanteur terrestre. | Écart connu au plan initial ; préciser le périmètre avant de déclarer R2 entièrement conforme à ce plan. |
| Vignettes | R1 signale que les anciennes vignettes précèdent le soleil par défaut ; les matières ont encore changé ensuite. | Régénérer après validation de l’éclairage et des matériaux. |

Captures du jour : [Canard](revue/bilan-2026-10-28/canard.png), [Bois et pierre](revue/bilan-2026-10-28/bois-pierre.png), [Piscine](revue/bilan-2026-10-28/piscine.png), [Fontaines croisées](revue/bilan-2026-10-28/fontaines-croisees.png). Les vues à trois secondes murales après chargement servent à repérer les défauts ; elles ne sont pas des comparaisons à tick identique.

## Performance et physique

Les chiffres suivants viennent des campagnes enregistrées, **pas d’une nouvelle mesure de cadence**. Plusieurs autres projets tournent sur la machine aujourd’hui ; le passage de démarrage ne sert donc pas à conclure sur la performance.

| Cas | Dernière preuve utile | Implication |
| --- | --- | --- |
| Vagues, 65 k | R4 : 59,9 i/s à DPR 1 ; 58,3 à DPR 2 avec les jets activés. | Le scénario de référence reste proche de 60 i/s dans cette mesure. Ne pas généraliser à toutes les scènes. |
| Quatre fontaines, 65 k | R4 : 42,24 → 43,10 ms par image à échelle fixe 0,45 / DPR 2, soit environ 23,2 i/s après R4. | Le coût ajouté du rendu est inférieur à 1 ms, mais la scène complète reste sous 30 i/s. |
| Bois et pierre, 65 k | M4 : 58,7 / 53,2 i/s à DPR 1 / 2. | Les objets et le rendu Retina restent une charge sensible. |
| Palier 262 k | P12 : environ ×0,47 du temps réel. Cible temps réel abandonnée par décision du 21 octobre. | Limite connue, pas une régression nouvelle à remettre en chantier sans nouvelle décision. |
| Palier léger 32 k | Qualification partielle. `FULL_QUALITY_EXPERIENCES` maintient désormais **15 expériences** à 65 k quand le matériel le permet. | « Légère » ne signifie pas que toutes les expériences tournent effectivement à 32 k. |
| Film au rivage | P18 : 71,05 mm/s au bord mouillé/sec pour un seuil de 5 mm/s ; masse conservée, pas de pénétration. | Le repos sur pente immergée ne valide pas le film fin ni le mouillage. |
| Références après M4 | Le passage de trois à quatre tranches dans la texture des formes change certains arrondis ; les flottaisons mesurées restent dans leur tolérance. | Mettre à jour les références justifiées. Un changement d’empreinte entre versions ne prouve pas une perte de déterminisme au sein de la nouvelle version. |

Sources : [R4](journal/R4.md), [M1](journal/M1.md), [P12](journal/P12.md), [P15](journal/P15.md), [P18](journal/P18.md), [minimum de qualité](../../src/next/play/quality.ts).

## Vérifications du 28 octobre

| Contrôle | Résultat |
| --- | --- |
| `npm run verify` | **Réussi, code 0** : lint, TypeScript, 94 fichiers de tests / **753 tests**, puis build. Avertissement non bloquant sur le module `LiquidWorkshop` de 580,87 ko minifié / 172,47 ko gzip. |
| Démarrage de huit scènes | **8/8 réussis**, trois secondes d’observation après disponibilité, zéro erreur page/console/WebGPU. Calme, Piscine, Canard, Bois et pierre, Colladon, Fontaines croisées, Vinaigrette, Planète d’eau. |
| Partage et matières | **Cinq bugs reproduits**, zéro erreur page dans les deux sondes finales ; job `tmp_5d769635`, code 0. Ce code indique que les parcours ont été exécutés, pas que le produit est correct. |
| `npm run docs:check` | **Échec, code 1** : 2 347 liens vérifiés initialement, puis 2 384 avec le bilan ; toujours 36 liens cassés hors dette de référence et 1 024 dans la dette historique. Le bilan n’ajoute aucun lien cassé. « Hors dette » ne signifie pas « introduits par le dernier commit ». |
| Suite physique exhaustive, Safari, vrais téléphones | Non vérifiés dans cette session. |

Preuves conservées avec le bilan : [rapport des huit scènes](revue/bilan-2026-10-28/smoke.json), [quatre reproductions](revue/bilan-2026-10-28/probe.json), [reproduction du verre](revue/bilan-2026-10-28/material-probe.json), [canard doublé](revue/bilan-2026-10-28/share-duck-duplicate.png), [verre devenu granit](revue/bilan-2026-10-28/share-glass-becomes-granite.png), [validation](revue/bilan-2026-10-28/verify.txt), [liens cassés](revue/bilan-2026-10-28/docs-check.txt). Les scripts ponctuels sont dans `output/bilan-claude-2026-10-28/`. Deux essais préliminaires du banc ont été corrigés pour isoler les pages et stabiliser les commandes en pause ; leurs délais dépassés ne sont pas comptés comme des bugs de l’app.

## Documentation et maintenance

**P3 — liens cassés.** Le contrôle documentaire échoue notamment sur l’ancienne roadmap déplacée dans `docs/archive/` et sur des captures ou rapports `output/` de P10–P12 absents du checkout. Corriger les chemins erronés et conserver les preuves utiles dans la documentation, sans intégrer les nouvelles erreurs à la dette historique pour rendre le contrôle vert.

**P3 — indications de reprise contradictoires.** `AGENTS.md` annonce encore « Planète d’eau bientôt jusqu’à S6 », alors que S6 et la scène sont livrés et que la scène passe le contrôle du jour. Le README renvoie d’abord au bilan du 17 octobre. Donner au prochain agent un lien d’état actuel et distinguer les décisions historiques de ce qui reste à faire.

Les principaux fichiers concentrent beaucoup de responsabilités : `LiquidWorkshop.ts` 818 lignes, `runtime.ts` 912, `ApicSim3d.ts` 1 548 et `water.wgsl` 2 237. C’est une contrainte pour les corrections et les revues ; ce bilan ne justifie pas une réécriture générale. Extraire le contrat de partage et sa restauration constitue un premier découpage directement motivé par les bugs.

## Ordre de reprise proposé à Claude

1. Corriger la restitution des objets dans les liens : liste complète ou modifications, densité réelle, matière, taille et refus de commandes. Ajouter des parcours qui ouvrent réellement le lien sur une scène neuve.
2. Corriger le libellé aluminium/granit, puis clarifier le comportement du verre sur les formes non sphériques.
3. Traiter le halo eau–objet avec des captures à tick fixe ; requalifier les arêtes et le TAA des jets sur la version actuelle.
4. Réparer les liens documentaires et actualiser le point d’entrée de la documentation.
5. Qualifier Safari, un iPhone et un Android réels avant de conclure sur la diffusion grand public. La mise en ligne reste une décision séparée, interdite par le cadre actuel sans changement explicite de consigne.

Respecter [AGENTS.md](../../AGENTS.md) et le [cadre v4](agents/CADRE.md) : Portly, une seule campagne GPU, 65 k par défaut, temps physique indépendant de l’affichage, pas de nouvelle dépendance sans accord. Après correction, `npm run verify` ; si l’interface ou le rendu change, smoke et captures ; si le solveur change, suite liquide avant/après. Les fichiers locaux `.impeccable/` préexistants n’ont pas été modifiés pour ce bilan.
