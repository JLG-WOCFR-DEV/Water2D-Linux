# C3 — qualité, coûts et état de H1

8 septembre 2026. **H1 autorisé pour G0–G6 à la demande de l’utilisateur.** Le 8 septembre, l’utilisateur a explicitement demandé de continuer et faire la passation, en reportant la qualification de performance isolée puisque plusieurs applications tournent sur le Mac. Codex garde cette vérification ultérieure. Les nombres ci-dessous sont des observations sous charge concurrente, pas une conclusion sur le budget propre de l’app. Modèle recommandé `gpt-6-astra`, effort `high` pour les contrats et `xhigh` pour le goulet d'intersection GPU. Le client n'expose pas ici une mesure fiable du modèle/effort effectivement configurés ; ces noms sont des recommandations de planification.

## Changements livrés

- Presets interactifs de rendu séparés des expériences historiques URL : aucun changement de population, de sous-pas ou de vorticité par un changement de qualité graphique.
- Qualité demandée conservée séparément de la résolution/CF/blur effectifs. Désactivation de l'auto réversible ; résolution réellement allouée et transition en attente exposées par `__quality()`.
- Contrôle explicite 30/60 en 3D, sans changement du tick physique. FPS 2D comptés sur images achevées. Temps rAF, lot GPU achevé, encodage CPU et attente de télémétrie séparés dans `__frameMetrics()`.
- Préférences préservées lors d'une visite avec paramètres URL prioritaires. Réinitialisation de l'eau 3D à la fraction courante. Un changement de qualité en pause redessine sans avancer la physique.
- Descente automatique de résolution : maintien du niveau de définition du champ SSFR pour éviter une promotion involontaire au franchissement de 500 000 pixels.

La première visite 3D utilise le profil visuel Fluidité à 50 %, 6000 particules et deux sous-pas, cible 30. L'hybride reste le renderer par défaut. **Une cible affichée n'est pas une cadence garantie.** Le profil par défaut reste ajustable et provisoire ; les mesures ci-dessous ne qualifient pas une cadence intrinsèque ni un défaut propre au produit.

## Preuves logicielles et fonctionnelles

Sur le candidat `main3d-CHRzRRSd.js` : **644/644 tests, 84 fichiers, 88,77 s**, Node 22.23.2, un worker ; lint sans diagnostic. Typecheck et build passent. Les délais de tests n'ont pas été augmentés. Un essai concurrent antérieur avait subi des délais dépassés ; validation CPU et campagne GPU sont désormais séquentielles sur cette machine partagée.

Smoke production 2D/3D : **20 changements de qualité par mode** ; positions, vitesses et autres buffers physiques disponibles inchangés octet pour octet en pause. Compte, temps, corps, sous-pas et vorticité sont conservés. L'auto réduit effectivement la résolution puis sa désactivation restaure les dimensions attendues. URL et préférences conservées. Le contrôle 30/60 et les transitions caméra/resize/SSFR/hybride gardent les empreintes physiques.

| Mode | Octets logiques avant/après | Buffers | Textures | Pic observé |
| --- | ---: | ---: | ---: | ---: |
| 3D | 53 459 620 / 53 459 620 | 75 | 17 | 70 931 620 |
| 2D | 10 506 720 / 10 506 720 | 43 | 8 | 21 315 552 |

Aucun format de texture inconnu dans cette mesure. Ces octets proviennent des descripteurs d'allocation et appels `destroy`, avec profondeur 24 bits estimée à 4 octets/texel. Driver, swapchain, pipelines et destruction physique différée sont exclus : cela ne mesure pas la mémoire GPU résidente réelle.

Les captures temporelles montrent un changement de caméra/renderer effectif sans déplacement physique en pause. Le TAA existant apporte encore un flou progressif sur le carrelage ; la séquence bornée ne permet pas de promettre une absence universelle de ghosting.

## Budget du premier candidat

Production Chromium 151 headed, Apple/Metal-3, 1280×720 DPR 1, scène nominale PBF 6000 avec canard, seed `0x20260904`. Après 120 ticks déterministes et 10 s de chauffe réelle, trois acquisitions nominales de 60 s. Le polling ajoute quelques secondes ; le rapport utilise la durée monotone réellement observée, environ 64 s. Aucun autre travail CPU/GPU de cette tâche pendant l'acquisition. D'autres projets de la machine n'ont pas été arrêtés.

| Profil | Répétition | p50 lot achevé | p95 lot achevé | Cadence achevée | Surcharge abandonnée |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fluidité/30, 50 % | 1 | 32,6 ms | 43,2 ms | 24,33/s | 0,093 s |
| Fluidité/30, 50 % | 2 | 30,3 ms | 45,1 ms | 25,16/s | 0,190 s |
| Fluidité/30, 50 % | 3 | 31,9 ms | 45,4 ms | 24,50/s | 0,176 s |
| Équilibré/60 | 1 seulement | 49,4 ms | 116,2 ms | 14,54/s | Voir rapport brut |

**Les trois répétitions du profil 30 échouent au seuil inchangé de 33,3 ms.** Le profil 60 n'est pas qualifié : une acquisition mesurée, puis expiration de la capture après mesure ; la série de trois n'a pas été achevée. Les positions/vitesses/corps contrôlés sont finis, sans erreur GPU constatée pendant ces fenêtres. L'horloge réelle et les durées physiques restent publiées ; le ralentissement n'est pas masqué par un changement de dt.

## Expérimentations retirées avant passation

Le diagnostic rendu seul, 90 images mesurées et aucun tick physique pendant la fenêtre, donne médiane 27,8 ms avec canard et 13,2 ms sans corps. La tentative de réinitialisation suivante a été annulée ; aucune réussite des variantes suivantes n'est revendiquée.

Le candidat ajoute une borne issue de la boîte racine du BVH du mesh : seules les directions où toute intersection possible aurait le même signe de profondeur que le centre évitent le parcours détaillé. Un contact saturé à 1 termine aussi la recherche. Aucun rejet par plan tangent. La preuve algébrique et la marge conservatrice sont décrites dans [le contrat C3](../../contracts/quality-c3-v1.md).

Typecheck, neuf tests ciblés et build du candidat passent. Bundle `main3d-DjT8WGd-.js`. Même diagnostic court : médiane 22,6 ms avec canard, p95 28,5 ms ; sans corps, médiane 13,8 ms, p95 16,7 ms. **Ce diagnostic ne qualifie ni la cadence produit ni le contact.** Les acquisitions longues du candidat donnent **21,0 / 40,9 / 50,4 ms p95**, à **29,89 / 24,02 / 22,56 images achevées/s**. Une répétition passe, deux échouent : profil toujours non qualifié. La grille de contact du candidat détermine sa conservation. La variabilité ne permet pas d’attribuer les écarts à une cause externe précise ; la lecture autorisée de `pmset -g therm` n’indique aucun avertissement thermique ou de performance enregistré, mais ne mesure pas les fréquences GPU. Aucune cause thermique n’est affirmée. Le matériel est un Apple M4, 24 Gio, macOS 26.6.2 (25G83).

La comparaison Équilibré/60 du candidat est complète : **62,2 / 65,6 / 52,9 ms p95**, **17,47 / 17,57 / 21,98 images/s**. Les trois répétitions sont hors 16,7 ms. Le profil distinct Fluidité/30 avec auto est mesuré ensuite ; aucune répétition du profil manuel n’est supprimée.

## Candidat réellement remis et suite

Le candidat remis est revenu au bundle **`main3d-CHRzRRSd.js`**. Les essais de rejet BVH et de régulation pilotée par le p95 ont été retirés ; ils ne sont pas transmis comme correctifs qualifiés. Les quatre JS reconstruits sont comparés par SHA-256 aux ressources du smoke C3 réussi. Le shader de contact est comparé au manifeste C2. Le contrat et les smokes de qualité, ainsi que les 644 tests du candidat fonctionnel, restent les preuves retenues. La vérification finale de retour au candidat passe typecheck, 14 tests ciblés, lint et build.

Un essai logiciel de la régulation expérimentale a obtenu 641/647 tests, les six autres expirant dans quatre fichiers ; il est conservé dans les logs expérimentaux. Le code expérimental et ses trois tests ont été retirés. Ni ces expirations ni les résultats GPU sous charge ne sont effacés ou rebaptisés réussites.

L’utilisateur a levé le caractère bloquant de la qualification de performance pour **ce handoff UI seulement**. Grok prend G0–G6 avec `grok-4.6`, effort `medium` pour G0–G4 et `high` pour G5/G6. Codex reprend ensuite la revue et C4–C7 avant H2. Le coût GPU sur machine disponible, les grandes populations et les autres GPU restent à qualifier séparément.

Le [manifeste](handoff-manifest.json) identifie base Git, patch, assets et bundle. Le patch reconstruit les sources et contrats depuis HEAD ; les preuves `docs/reviews` et le bundle sont joints séparément. Voir [la fiche Grok](../../archive/HANDOFF-GROK-2026-09-08.md) pour le prompt et les zones de modification autorisées.
