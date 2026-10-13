# RF-01 — Inventaire complémentaire, 11 octobre 2026

**Zéro candidat sûr au retrait. RF-01 reste ouvert : la baisse attendue du
nombre de fichiers suivis n'est pas acquise.** Aucun fichier déindexé ou
supprimé, aucun historique réécrit, aucune preuve historique modifiée.

Index observé à `4d283f0e7532fd79c812691c8fd5ba049e456003` : 6 570 fichiers
suivis, dont 2 652 sous `output/`, comme dans l'inventaire W0. Les changements
locaux préexistants ont été conservés. Cet audit ajoute seulement cette page
et son [inventaire détaillé](rf01-inventory-2026-10-11.json).

| Périmètre | Résultat |
| --- | --- |
| Bruts `output/`, sélecteur W0 | 111 fichiers ; 82 360 122 octets ; 51 PNG, 48 F32, 12 BIN |
| Références positives des 111 | 93 chemins relatifs/exacts ; 18 chemins absolus normalisés |
| Empreintes historiques des 111 | 111 SHA-256 identiques au manifeste W0 ; zéro écart |
| Même sélecteur hors `output/` | 1 948 fichiers, comprenant assets produit et références/campagnes ; tous ont une référence exacte |
| Candidats sûrs | 0 fichier, 0 octet |

Méthode : inspection de l'index (`git ls-files`) et des fichiers de travail
suivis ou non ignorés ; même sélecteur d'extensions que
`scripts/output-hygiene.mjs`. Recherche des chemins dans Markdown, JSON,
manifests, scripts, sources et copies d'inputs exacts ; résolution des liens
Markdown relatifs et conservation prudente des noms/dossiers. Les deux
fichiers du présent audit sont exclus de ses sources de références pour
éviter de fabriquer une justification circulaire. 4 098 fichiers ont été
lus sur 4 099 sélectionnés ; le rapport historique GPU
`docs/reviews/2026-10-02-passive-ink/gpu-result.json` dépasse la limite W0 de
8 Mio. Chaque fichier inventorié possède déjà une référence positive ailleurs.

Les 18 captures `output/playwright/passive-ink/` retenues par nom dans le
script W0 sont reliées par des chemins absolus dans les rapports
`app-result*.json` de `docs/reviews/2026-10-02-passive-ink/`. Exemple :
`app-result.json:7494` référence exactement
`output/playwright/passive-ink/gpu-12000-pause-injection.png` après retrait du
préfixe absolu du dépôt. Leur conservation ne repose donc pas sur une
collision de noms.

Le fichier `src/inkProxyGpu3d.ts.history-1` reste une source historique
référencée par la revue proxy M5 et par les inputs exacts ; il n'est pas un
candidat. Les campagnes `benchmarks/grok-r*`, les métadonnées JSON et les
références visuelles restent conservées. Les règles d'ignorance ont été
confirmées sur des chemins fictifs `output/`, `.u32` et `.history-*`, sans
création de fichiers. Aucun job, serveur ni campagne GPU n'a été lancé.

Suite proposée pour la revue G0 : soumettre explicitement l'écart entre
**zéro retrait compatible avec la conservation des preuves** et le critère
de baisse nette RF-01. Cet inventaire ne modifie ni la cible ni le verdict
[G0 existant](G0.md), et ne permet pas de déclarer RF-01 acquis.
