# Optique bac — adaptations marklundin/water

15 septembre 2026. Suite visuelle **après Q1**. Référence : [Water — studies in light & motion](https://marklundin.github.io/water/). Analyse : canvas de veille et [contrats R5a / caustiques HF / SSFR / lampes](docs/reviews/2026-09-07-snell-tir-contract.md).

Ce n’est **pas** C8, pas G14, pas bibliothèque/capture, pas un océan FFT. Un seul lot actif. CPU Portly puis GPU Apple séquentiel. Pas de hausse de timeouts. Distinguer logiciel, GPU nommé, visuel, humain.

## Ce qu’on adapte (liste courte)

Le bac a déjà Wallace (heightfield), splat/laplacien SSFR, lampes RGB (R8a), GGX sur les **meshes**, Snell/TIR (R5a), paillettes 2D hash×lumière. Lundin n’apporte que trois écarts **visibles dans le bac**.

| # | Écart observé | Adaptation | Déjà là, donc hors lot |
| --- | --- | --- | --- |
| **1** | Caustiques Lundin = jacobien d’aire × lumière incidente, nappe plane = 1, fade soleil, 0 = identité | Fermer la **parité L5** : mêmes règles sur fond, parois, canard mouillé ; `o_caustics=0` → facteur 1 ; Nuit (12°, clé 0,2) sans rubans de midi | Passe HF Wallace ; `lampCaustics` RGB ; slider `o_caustics` |
| **2** | « Glitter path » = GGX solaire, soleil rasant, roughness des pentes — pas un bruit | Speculaire **nappe** (Eau calme Phong 96 ; SSFR `spec2`) calé sur le même soleil/`keyI` que L5 ; chemin lisible à Nuit depuis la ligne d’eau | GGX déjà sur canard/cadre ; paillettes 2D déjà `× li` |
| **3** | Beneath / Focused light = une **question de cadrage** | En nage immergée, un cadrage qui montre la fenêtre de Snell et le fond caustiqué | Trajets R5a câblés ; bouton Nager ; tests de rayon L4 |

Rien d’autre. Si ça ne se voit pas dans un bac 440×300×440, ce n’est pas dans cette roadmap.

## Hors périmètre (ne pas transposer)

FFT / vent / houle / cascades ; LUT Hillaire et atlas 4096 ; SSR océan ; DOF / grade cinématique ; écume jacobienne ; `addReceiver` PlayCanvas ; texture de caustiques animée ; côte 523 k triangles ; IBL HDR (déjà dans [VISUAL.md](VISUAL.md), autre chantier) ; godrays monde ; paillettes 2D.

C8, G14, annulations bibliothèque/capture restent des files **séparées**.

## Ordre de livraison

| Lot | Priorité | Livrable borné | Modèle | Charge | Dépendance |
| --- | --- | --- | --- | --- | --- |
| **O1 — Caustiques du bac** | P0, **livré** ([preuves](docs/reviews/2026-09-15-lundin-optics/README.md)) | Contrat : nappe plane → 1 ; foyer borné (comme HF `[0,38 ; 2,6]` / lampes `[0,55 ; 3,2]` par canal, **sans élargir**) ; `o_caustics=0` identité ; fade `sunEl`/`keyI` (midi inchangé) ; rubans corrélés à la nappe live sur carrelage, parois, canard. SSFR : plus de laplacien qui bouge tout seul. Hybrid et Eau calme, pause L1. Vue debug caustiques existante si présente, sinon capture A/B 0 vs 1. | **Sol / high** | 0 j restant | L5, R5a HF/SSFR, R8a lampes |
| **O2 — Speculaire solaire de nappe** | P1, **livré** ([preuves](docs/reviews/2026-09-15-lundin-optics/o2.md)) | Eau calme + surface SSFR/Hybride : lobe solaire énergétique × `keyI`, roughness liée aux pentes (HF) / normales filtrées (SSFR), pas de hash. Midi 59° : reflet compact, pas un chemin océan. Nuit 12° : trait brisé lisible depuis un œil près de la surface. Pas de nouveau slider si `o_spec` / clé suffisent. | **Sol / high** | 0 j restant | O1 (même soleil) ; L5 |
| **O3 — Cadrage nage / fenêtre** | P1, **livré** ([preuves](docs/reviews/2026-09-15-lundin-optics/o3.md)) | Pas de nouveau kernel. En **Nager** sous la nappe : poser un look qui lit la fenêtre (ciel au centre, TIR autour) et le fond. Recentrer / F inchangés hors de l’eau. Parcours UI L4 nage : infobulle et résumé honnêtes. | **Terra / medium** | 0 j restant | R5a ; O1 pour le fond ; L4 nage |

O1, O2 et O3 livrés localement ([O1](docs/reviews/2026-09-15-lundin-optics/README.md), [O2](docs/reviews/2026-09-15-lundin-optics/o2.md), [O3](docs/reviews/2026-09-15-lundin-optics/o3.md)). Plus de lot visuel Lundin. Ne pas importer FFT, Hillaire, SSR océan ni DOF cinématique.

## Contrats et preuves par lot

### O1 — Caustiques du bac

**Cause.** L5 a assombri ciel/sol. Les caustiques et faisceaux n’ont pas suivi : parité ouverte. SSFR mélange encore un laplacien de depth (`projectedCaustics`) ; HF a le rapport d’aires Wallace mais pas le fade nuit. Lundin : `focus − 1` module l’irradiance déjà présente, `sunUp` coupe le motif, plane → 1.

**Correctif.** Un facteur scalaire (et RGB lampes inchangé) appliqué **en multipliant** le lit du hit. Interdire un additif solaire « par-dessus » le matériau. Réutiliser `sheetCaustics` / passe `fsCaustic` ; resserrer SSFR sur la nappe (hybrid) plutôt que le depth écran. Fade : `smoothstep` sur `sunEl`/`keyI`, midi (59°, 1) = facteur actuel, nuit ≈ proportionnel à la clé, **0 caustiques à clé 0**.

**Acceptation.** Banc GPU Apple, bloom 0 : (1) nappe plane, `o_caustics>0`, motif quasi uniforme (pas de taches qui derivent) ; (2) creux HF / vague, foyer plus clair que les bords ; (3) slider 0 = capture identique à sans terme ; (4) midi vs nuit, même géométrie : le motif nuit plus sombre, pas des rubans de jour ; (5) canard mouillé et carrelage suivent le même facteur ; (6) lampes R8a toujours teintées. CPU : oracle identité / clamp, tests existants Wallace et lampes verts. Pas de p95, pas d’autre GPU.

### O2 — Speculaire solaire de nappe

**Cause.** Les solides ont `ggxD`/`ggxG`. La nappe HF est `pow(..., 96)` blanc ; SSFR `spec2` n’est pas le même lobe que le soleil L5.

**Correctif.** Un lobe solaire sur la **surface d’eau seulement**, × `keyI`, roughness bornée (eau calme plus lisse que mer FFT). Aucun `hash21`. Aucun nouveau contrôle tant que Midi/Nuit + `o_spec` suffisent.

**Acceptation.** Pause L1, même œil : Midi = tache spéculaire localisée ; Nuit 12° depuis la ligne d’eau = trait brisé vers le disque, sans scintillement de hash. Intensité 0 de lampe : le chemin solaire reste (c’est le soleil, pas une lampe). `o_spec=0` éteint le lobe. Assertions numériques existantes (Fresnel, IOR) inchangées.

### O3 — Cadrage nage

**Cause.** R5a dessine déjà la fenêtre. Lundin la **montre** (caméra sous l’eau, regard vers la surface, sable proche). En atelier, Nager n’oriente pas vers cette lecture.

**Correctif.** Heuristique bornée : si l’œil est sous la nappe au passage Orbite → Nager (ou Recentrer immergé), yaw/pitch vers la sous-face + un peu de fond, sans téléporter (contrats R1 / L4). Texte d’aide : une ligne. Pas de preset océan.

**Acceptation.** UI 1280×720 Apple : plonger, Nager, fenêtre lisible (ciel au centre), fond visible. Sortie nage / Recentrer hors de l’eau inchangés. Tests `navigation3d` / nager verts. Pas de tactile matériel.

## Discipline

Un lot à la fois. Contrats numériques Codex (caustiques HF/SSFR, lampes, Snell) : **ne pas élargir les bornes** pour faire du ruban. Un nouveau rouge bloquant arrête le lot. Portly, `--maxWorkers=1`. Preuves dans `docs/reviews/2026-09-15-lundin-optics/`. Pas de commit sauf demande.

Prochaine action unique : hors plan Lundin. **O1–O3 livrés**. C8, G14, bibliothèque/capture et l’humain 4/5 restent ouverts.
