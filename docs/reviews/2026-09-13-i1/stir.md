# I1 — poussée directe et annulation

13 septembre 2026. **Le rayon et la force sont accessibles dans le menu par icône « Poussée et piston ».** La poussée 3D ne s’active plus au simple survol en mode objets. Les annulations abandonnent l’impulsion en attente.

## Correctifs

- `pointercancel`, perte inattendue de capture, blur et masquage annulent le reliquat 3D. Un `pointerup` normal conserve uniquement le dernier déplacement non encore consommé, appliqué au prochain tick, puis arrête la commande. L’événement de perte de capture qui suit un relâchement déjà traité est ignoré.
- La régression reproduisait une impulsion de 160 après annulation, au lieu de zéro (`tmp_2d9f27a2`, rouge). Le test est vert après correction et vérifie aussi la conservation du dernier déplacement lors d’un relâchement normal.
- Le point de départ 3D est pris au `pointerdown`, afin de ne pas inclure un ancien déplacement de survol. Un geste commencé en pause n’active pas la poussée lors d’une reprise. Pause, Échap, outil différent et passage à la main/caméra abandonnent le geste actif.
- En 2D, le second pointeur ne peut plus déplacer le centre d’un geste déjà capturé ; la perte inattendue de capture annule la commande.
- Rayon partagé avec le laboratoire (25–160 unités) ; force 25–200 %, appliquée à la commande physique et au guide de surface 3D. La force revient à 100 % à l’ouverture d’une scène ; ce nouveau réglage n’est pas persisté. Les valeurs par défaut conservent les gains précédents.
- Le panneau explique le geste en orbite et indique qu’en nage, glisser oriente la vue. Sa hauteur est bornée avec défilement sur écran court.

## Réponse physique à la cadence des événements

Le [banc](stir.html) utilise les accumulateurs et solveurs de production. Même état initial réinjecté pour les trois cadences, geste de 0,5 s, ticks de 1/60 s et deux sous-pas. 120 unités de trajet en 2D ; 120 pixels convertis par le gain 3D existant, soit une impulsion intégrée de 960. Il lit positions, vitesses et activité GPU.

Les seuils repris du contrat existant sont **±2 % d’impulsion, 4 unités pour le centre, 15 % d’énergie avec plancher 2** (`scripts/stir-smoke.mjs`, inchangé). Le banc contient le solveur flex mais aucun corps dans ce scénario numérique ; le parcours applicatif ci-dessous comporte un objet.

Le [résultat contenu](stir-contained.json) est vert sur Apple / metal-3 : neuf cas, 30/60/120 événements par seconde, 900 particules en 2D et 4 000 en PBF/flex. Aucune sortie, valeurs finies, aucune erreur GPU. L’impulsion intégrée est conservée ; l’écart maximal d’énergie par rapport à 60 Hz reste sous 6 %. La borne de 15 % n’a pas été ajustée aux résultats.

### Bac 2D ouvert : bilan de sortie explicite

Le [premier résultat](stir-open-first.json) est rouge au contrôle de compte actif. Lire les slots inactifs en fin de simulation ne permet pas d’identifier les particules disparues : la compaction réutilise leurs indices. Ce constat et le [relevé intermédiaire](stir-open-records.json) sont conservés.

Le traceur écrit donc une entrée séquentielle dans la branche de sortie du kernel, **avant compaction**, sans modifier son critère. Le [rapport tracé](stir-open-traced.json) observe dix sorties à chaque cadence : 890 actives + 10 sorties = 900 initiales. Chaque sortie franchit une frontière de suppression existante. Exemple à 60 Hz : position `(820,70 ; 21,38)`, vitesse `(1480,25 ; −643,89)` ; la limite droite du domaine est 820. Le liquide a dépassé le rebord puis quitté le domaine.

Le contrôle strict « compte actif constant » reste **rouge dans ce bac ouvert**. Le deuxième banc prolonge explicitement les parois latérales 2D à `y = −2000`, comme le banc W1 : il isole la conservation et la réponse à la cadence sans éjection hors domaine. Ce n’est pas un changement du bac de l’application. Les premières métriques 2D incluaient des slots inactifs ; les rapports tracés/contenus calculent centre et énergie sur les seuls actifs.

## Parcours applicatif

Navigateur Codex, serveur Portly, mode Eau + objets / Particules, rayon 90 et force 50 %. Le rayon visible et celui du laboratoire valent tous deux 90. [Réglages](stir-controls.png), [avant glissement](stir-before.png), [après glissement](stir-after.png) : le liquide forme une vague dirigée, la perspective visuelle du bac reste la même.

En pause, un autre glissement laisse la capture PNG complète **identique octet pour octet** : [contrôle](stir-paused-check.json), [image](stir-paused.png). Un premier essai de comparaison était contaminé par la disparition d’une infobulle ; il n’a pas été interprété comme un mouvement de l’eau. Le contrôle final part d’un canvas déjà focalisé sans infobulle. Aucun avertissement/erreur dans les logs lus.

[Panneau à 320×520](stir-controls-mobile.png) : réglages accessibles avec défilement, commandes principales conservées. Il s’agit d’un viewport étroit piloté à la souris/clavier, pas d’une validation matérielle tactile.

## Validation et limites

`tmp_892f0ab2` : typecheck et 37 tests de gestes/caméra verts. `tmp_23b28c05` : build, lint et **804 tests / 113 fichiers verts**. Les tests vérifient aussi le gain de force 3D et le guide ; un contrôle équivalent 2D a été ajouté ensuite.

État final : `tmp_5b689ea1`, build/lint et 37 tests ciblés verts. Bundles `main-F_4Rs8LO.js`, `main3d-uuFz-kqo.js`, `index-Cjss0hV1.js` ; [empreintes des sources](stir-source-sha256.txt). Les captures applicatives sont issues du serveur de développement.

Les gestes tactiles réels, les interruptions au milieu d’un frame GPU sur d’autres matériels et l’acceptation ergonomique humaine restent en Q1. Les benchmarks ne qualifient ni p95 sous charge ni les autres familles GPU. I1 livre ses commandes localement ; cela ne clôt pas W1, les lampes L3–L5 ou U1.
