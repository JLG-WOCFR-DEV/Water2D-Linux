# M2 — avis final Astra dans le périmètre mesuré

2 octobre 2026. **Avis favorable à la livraison du consommateur d'encre passive M2 dans le renderer 2D réel, en opt-in de développement, sur le profil et l'appareil qualifiés.** Aucun blocage source ou preuve restant identifié dans ce périmètre. Cette conclusion remplace les attentes de validation des notes chronologiques de [revue source](astra-source-review.md) ; elle ne requalifie aucun rapport rouge historique.

La revue a lu les sources, les rapports sauvegardés, les assertions du harnais et cinq images GPU 12 000 natives/diagnostiques. Elle n'a lancé aucun runtime, test, serveur ou nouvelle campagne. Les jobs ont été exécutés séquentiellement par la coordination sous Portly, leurs codes de sortie ayant été confirmés.

## Chaîne de preuve finale

| Vérification | Résultat retenu |
| --- | --- |
| Lint, build, suite globale | `tmp_80135baa`, code 0, **1 056 tests / 142 fichiers** ; [journal](software-final-full.txt) |
| Copie Node 24 utilisée pour la validation | [Preuve](software-copy-proof.json) : **411 fichiers identiques**, aucun mismatch, `validationJob=tmp_80135baa` |
| Application produit CPU/GPU × populations réelles 3 200/12 000 | `tmp_250c9b97`, code 0, **4/4 cas**, **105 PNG**, sources inchangées, erreurs page/GPU vides ; [rapport](app-result.json) |
| Pixels natifs archivés puis kernels/cache WebGPU | `tmp_36844874`, code 0, **4 analyses pixels** puis **22/22 cas Apple Metal**, sources inchangées et zéro erreur ; [pixels](pixel-result.json), [GPU](gpu-result.json) |

Les empreintes des six sources relues correspondent à la preuve logicielle finale. Renderer : `7bdb3cedaac22501abb5775f76aad00877deddc02211597e0044b89168c7c47b` ; main : `e844b4be5ea8ad39818a48bd33bfa0167bf2d920027868be7e79b4f2e5631094`. Les empreintes complètes du champ, de l'optique, du shader et de la capture figurent dans le même manifeste. La copie exacte répond à l'erreur système de `process.cwd()` sur le volume ; aucun délai d'assertion ni tolérance numérique n'a été élargi pour obtenir ces résultats.

## Ce que le produit démontre

Le champ privé utilise tous les porteurs vivants des vrais backends et leurs positions finales. Il sépare index matière et index mécanique ; A/B partagent la même base avant division. Les tests matériels couvrent les populations denses, le seuil inclusif, le vide, plusieurs poches, les liens masqués par solides, les cloisons fines, le cercle et ses changements de visibilité. Les budgets nominaux/doublés et les fautes exécutées restent discriminants. Le cache par abscisse exacte du pixel, avec intégrale partielle dans la cellule, satisfait les comparaisons indépendantes du harnais.

Le profil conserve une tranche monde de 22 u, une maille de 5,5 u et un rayon de 26 u, indépendants du zoom et du DPR. La source admise est verticale monde, azimut 270° et élévation 0°. Le trajet caméra et le trajet source modulent l'intérieur en espace linéaire avant ACES. Les réflexions et les ajouts artistiques historiques restent hors de cette extinction ; La reste un résidu artistique déclaré, pas une solution globale d'éclairage. Les lampes, la GI, l'éclairage oblique et les silhouettes de corps non représentées produisent un refus explicite.

Dans chacun des quatre cas application, **c=0 donne zéro octet différent entre off et on sur le même snapshot**. Avec une quantité de colorant strictement positive, les paires natives on/off diffèrent, tout en conservant les empreintes matière et physique. Les refus par épuisement du budget source donnent également zéro octet différent avec le rendu eau complet désactivé, et persistent sur les frames suivantes. Le refus de budget mémoire et sa restauration sont exercés dans le cas GPU 3 200. Cette dernière preuve teste le préflight logiciel, pas un OOM matériel.

## Lecture visuelle et mesure des pixels

Les images GPU 12 000 relues sont la [paire encre activée](../../../output/playwright/ink-appearance/app-1790970005419-gpu-12000-colored-ink-on.png) / [eau historique](../../../output/playwright/ink-appearance/app-1790970005419-gpu-12000-colored-water-off.png), la [concentration](../../../output/playwright/ink-appearance/app-1790970005419-gpu-12000-rest-concentration.png), la [transmission source](../../../output/playwright/ink-appearance/app-1790970005419-gpu-12000-rest-tsource.png) et la [capture après agitation](../../../output/playwright/ink-appearance/app-1790970005419-gpu-12000-stir-native.png). Les diagnostics distinguent les deux régions injectées et leur prolongement optique vertical. L'effet natif est discret à cette dose ; il ne faut pas le présenter comme un panache fortement contrasté. La mousse après agitation reste visuellement dominante et n'est pas requalifiée par M2.

L'analyse des PNG vérifie leurs empreintes RGBA sauvegardées et l'identité des sources matière/physique entre paire et diagnostic. Elle sélectionne les pixels de concentration gris strictement positifs, excluant les opaques noirs, puis mesure :

| Backend / population | Pixels de concentration positive | Pixels sélectionnés modifiés | Écart maximal sur 255 |
| --- | ---: | ---: | ---: |
| CPU 3 200 | 26 115 | 19 188 | 19 |
| CPU 12 000 | 30 813 | 23 346 | 6 |
| GPU 3 200 | 26 119 | 9 708 | 19 |
| GPU 12 000 | 30 777 | 11 537 | 6 |

Aucun canal sélectionné n'augmente ; aucun pixel des 100 lignes supérieures d'air déclaré ne change. La mesure établit une absorption native intérieure non nulle, distincte de la différence visible des opaques entre les deux pipelines. Elle n'est pas un oracle du shader linéaire et ne promet pas l'identité de toutes les régions sans concentration locale : le trajet source peut traverser une région colorée en amont.

Les deux analyses pixels rouges antérieures sont conservées : indisponibilité WebCrypto dans le contexte initial, puis exigence injustifiée d'égalité exacte entre deux images colorées après reconstruction d'owner. La preuve finale impose l'identité des sources et des fichiers, sans exiger une égalité bit à bit du gather atomique coloré reconstruit. La neutralité c=0 reste, elle, testée bit exactement.

## Lifecycle et budgets

Les captures réutilisent la shade validée sur une texture de présentation fraîche, avec shade et copie soumis ensemble avant toute attente. Les gardes d'identité, le fallback entier et le ledger de capture ont été relus ; aucun champ ni cache n'est reconstruit pour cette copie, aucune texture permanente supplémentaire n'est introduite.

Les vraies maps GPU retenues pendant reset et disable produisent `AbortError`. Le changement de mode produit également `AbortError`, avec **un appel observé à `device.destroy`** et `device.lost.reason='destroyed'`. Cette preuve porte sur une destruction volontaire. Le retour 2D utilise un nouveau propriétaire sans matière héritée ; la fixture de retour établit explicitement une population UI de 600, après restauration du document, sans confondre l'ancienne query 512 avec les valeurs admises par le slider 400+200k. Le retour à l'accueil détruit le contexte JavaScript précédent : ancien handle invalide, aucun succès ancien observé, `captureOutcomeObserved=false`. Aucune réponse API d'annulation n'est revendiquée pour ce contexte disparu.

Pendant le snapshot matière GPU, les générations restent **4→4**, puis passent à **5** après libération pour 3 200 ; elles restent **7→7**, puis passent à **8** pour 12 000. La sonde finale attend ces changements, valide l'admission et lit un **nouveau snapshot après le retry**. Elle démontre ainsi la reprise du resize en pause, sans altération de matière ni déplacement physique pour ce resize de même taille. Les parcours distincts couvrent aussi zoom, DPR, resize physique, injection en pause, émission claire/colorée, cull et reprise de lecture.

Le contrat reste **16 Mio résidents M1+M2 / 32 Mio de pic**, avec ancien owner, candidat, tous les owners retirés encore vivants, staging RGBA paddé et réserve snapshot M1. Le chemin après disable garde ce ledger tant qu'un owner survit. Les formules exactes et les exclusions sont celles du [contrat](../../contracts/ink-appearance-m2-2026-10-02.md) et de la revue source ; ces plafonds ne sont pas une borne globale de toute l'application, des copies hôte ou du pilote. L'absence d'activation ne crée aucun buffer, pipeline ou passe M2.

## Limites maintenues

Acceptation limitée au renderer 2D produit, au profil d'éclairage explicite et à Apple Metal mesuré. Le proxy monde et la géométrie écran restent distincts et diagnostiqués ; l'optique globale, la perception d'un panache plus contrasté et la qualité temporelle ne sont pas closes par ces captures fixes. Aucune nouvelle physique, diffusion M3, matière/optique 3D, eau–huile, sang, gain FPS/p95, autre famille GPU, OOM matériel, perte spontanée de device ou déploiement n'est qualifié. Les trajectoires GPU libres M1 et le drainage naturel restent ouverts. R31 reste isolé et les acquis M1 historiques sont conservés.
