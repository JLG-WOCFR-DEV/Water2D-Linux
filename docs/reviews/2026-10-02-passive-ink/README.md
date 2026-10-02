# M1 — transport d'encre aqueuse passive 2D

2 octobre 2026. Suite autorisée du [bilan de veille](../2026-10-02-fluid-state-of-art/README.md), après la [qualification isolée R31-b](../2026-10-01-optical-world-integration/gpu-followup.md).

**Statut courant : transport de colorant passif 2D livré et qualifié dans le périmètre ci-dessous, avec revue Astra favorable.** Les preuves logicielles, GPU Apple Metal et application CPU/GPU sont vertes. L'égalité des trajectoires GPU libres et le drainage naturel par trou restent ouverts ; la parité mécanique positive est conditionnée au même ordre de voisins. Ce dossier suit les données de concentration, l'identité des porteurs, l'injection, l'émission, les sorties, les snapshots et le bilan dans les vrais `Sim` et `SimGPU` 2D. L'apparence de l'encre appartient à M2.

Le [contrat](../../contracts/fluid-material-ink-2026-10-02.md), le [plan avant réalisation](implementation-plan.md), la [revue de plan Astra](astra-plan-review.md) et les [notes d'implémentation](implementation-notes.md) fixent le modèle et les limites. Le colorant est passif, dilué, à diffusion nulle ; un ID et une concentration f32 suivent le même porteur physique. Les attributs sont optionnels, désactivés par défaut. L'activation de développement `?passiveInk=1` prépare les données sans changer leur apparence dans le renderer.

## Vérifications logicielles acquises

- Portly `tmp_40a57ba1`, code 0 : TypeScript et 50 tests ciblés, dont 12 sur le vrai `Sim` CPU et 38 de géométrie/transport optique.
- Portly `tmp_a2b3e102`, code 0 : TypeScript, lint ciblé et 20 tests M1 CPU/doubles GPU.
- Portly `tmp_800b7ad4`, code 0 : lint, build et **1 011 tests / 139 fichiers**, avec le neuvième test GPU de fermeture pendant allocation de staging. Les sources sont gelées depuis cette validation.

Les tests CPU comprennent 600 pas sur un nuage de 32 porteurs avec obstacle/brassage, cull multiple, émission, resize, bilan de quantités réellement stockées f32 et comparaison eau pure/activation zéro à seed identique. Les doubles GPU vérifient allocations, scopes, propriétaires, invalidation de lectures, fermeture et ACK du journal ; ils ne simulent pas les kernels de transport ou de réduction et ne qualifient pas le matériel.

## Preuves GPU et application

[Revue finale Astra](astra-gpu-review.md). Portly `tmp_da9bc6d9`, code 0 / [GPU `ok:true`](gpu-result.json) : sources et contrat inchangés, aucune erreur page/GPU, Apple `metal-3`. Les deux campagnes utilisent le scatter produit normal, un obstacle et du brassage, avec 600 pas à 1/120 s chacune.

| Population initiale réelle | Pas | Naissances réelles | Sorties réelles | Population finale | Q final = Σ c |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 3 200 | 600 | 1 200 | 3 | 4 397 | 385,0719037010 |
| 12 000 | 600 | 6 | 6 | 12 000 | 265,8207789321 |

L'oracle de [probe.mjs](probe.mjs) lie les quatre mots matière aux quatre mots physiques dans le vrai encoder avant/après compaction. Il contrôle les naissances selon les compteurs de la même soumission, les IDs uniques, les tails nuls et la concentration bit exacte de chaque survivant à D = 0. Il somme indépendamment les contributions brutes en f64. Les injections vérifient trois marqueurs isolés, le noyau à r = R/2 (incrément 0,2109375), la saturation et les quantités réellement stockées. La tolérance du journal reste `1e-6 × max(1,Q_budget_abs)` ; résidus finaux −4,5881e−6 et −7,6475e−6, sans élargissement.

Les sorties discriminantes sont déclenchées par des positions physiques hors des limites latérales au-dessus du bac, puis par le vrai cull produit. Aucun masque vivant ni attribut matière n'est édité pour créer ces morts. À CAP, une première sortie et un poll autoritaire libèrent des slots avant sorties et naissances dans la même soumission. Le polling est aussi absent pendant 50 soumissions successives. **Le drainage naturel par trou n'est pas qualifié** : le placement sous le fond du premier fixture était reprojeté par la garde terminale physique. Aucun correctif mécanique n'est inclus dans M1.

La faute rouge runtime omettant seulement le gather provoque 3 199 désaccords et un snapshot refusé ; la sortie attendue vaut 0,7099999785 contre zéro observé, sans erreur WebGPU. Le cas journal distinct produit 1 200 événements en 600 pas, force une vidange réelle, archive 176 événements, conserve l'historique 177…1 200 et confirme que la seconde lecture ne les recompte pas. Ces 1 200 événements portent des quantités nulles ; les deux campagnes dosées complètent la preuve du bilan.

Portly `tmp_f4d9f181`, code 0 / [application `ok:true`](app-result.json) : quatre cas CPU/GPU × 3 200/12 000, populations exactes, aucune erreur page/GPU, sources inchangées. [app-probe.mjs](app-probe.mjs) utilise les vrais contrôles : pause/injection, copies indépendantes, pas unique, reprise, reset UI, resize et 2D→3D→2D. Sur GPU, une vraie map déjà achevée est retenue pendant trois frames actives : les mutations sont refusées avant avance du host. Un reset pendant cette attente invalide l'ancienne lecture, publie une epoch propre et conserve les anciennes copies privées. Le retour 2D crée une instance pure distincte ; l'encre n'est pas transférée vers la 3D.

## Parité mécanique : périmètre précis

Le premier test libre off/c = 0 est rouge et reste archivé. Portly `tmp_2cfcb9cc`, code 0 / [diagnostic](gpu-diagnostic.json) : les répétitions off/off et on/on divergent elles aussi dès le premier pas, avec état initial et paramètres identiques mais ordre atomique `sidx` différent. La reproductibilité bit exacte du solveur GPU libre n'est donc pas démontrée.

Le [replay diagnostique](scatter-replay.mjs) rejoue uniquement l'ordre réel des voisins du baseline off avant `predict`, après capture des comptes/préfixes/ensembles natifs. Aucune position ni vitesse attendue n'est recopiée. Initialisation et 40 pas sont identiques bit à bit pour PV, vivant, paramètres et compteurs, avec 88 680 différences d'ordre natif et une occupation maximale de neuf. Ce vert conditionnel ne clôt pas le gate contractuel des trajectoires libres. Les campagnes 600 pas n'utilisent aucun replay.

Les premiers rapports rouges sont conservés dans `gpu-result-history-*.json`, `gpu-diagnostic-history-*.json` et `app-result-history-*.json`. Les erreurs de préparation corrigées concernaient le remplissage UI à 60 %, les droits COPY_SRC de l'instrumentation, les dimensions f64, le menu responsive, le nom de mode `3d-pbf` et le refus `AbortError` de l'owner fermé. Elles ne sont pas présentées comme des défauts moteur corrigés. Le rouge numérique d'omission du gather reste une preuve distincte.

## Ressources et figure diagnostique

À CAP 12 000 et alignement uniform 256 B : 620 288 B GPU résidents matière et 416 832 B de staging snapshot maximal, soit 1 037 120 B pour le module avec snapshot. L'oracle ajoute 1 056 192 B ; le pic conservateur module + snapshot + oracle vaut 2 093 312 B, sous 4 Mio. Ces estimations excluent solveur/renderer existants et pilote ; les plafonds renderer ne sont pas élargis. Les copies possédées d'un snapshot côté hôte représentent 528 000 B de tableaux, plus la copie mappée transitoire et les objets du journal.

Le replay est séparé : 350 884 B GPU diagnostiques et 12 418 244 B de tableaux hôte pour 41 états, plus un état courant et les transitoires de hash. Aucun de ces enregistrements de campagne n'est conservé par le produit. Les sources exactes et leurs SHA figurent dans les deux rapports JSON et la revue finale ; contrat figé `58b7b2e9132ee32f2ee93574a05e6e0348a158e950e0c24fb4bca590aecc4478`.

![Concentrations et bilan du transport GPU sauvegardé](concentration-diagnostic.png)

Cette figure est un tracé scientifique des positions/concentrations et contributions sauvegardées, **pas une capture du rendu d'encre produit**. [Script](plot-diagnostic.py), [données de synthèse et SHA des rapports](analysis-summary.json), [version vectorielle](concentration-diagnostic.svg). Aucun solveur n'est rejoué pour la produire. Portly `tmp_8c6497b6` puis `tmp_b6226056` (normalisation SVG), codes 0 ; Python 3.12 et Matplotlib 3.11.2 dans un environnement temporaire, sans dépendance produit ajoutée. Le bilan brut f64 tracé et le journal réduit f32 ont des erreurs distinctes ; la revue indique les résidus du journal.

## Limites conservées

M1 n'améliore pas encore l'image de l'encre et ne démontre aucun gain FPS. L'égalité mécanique à pas, seeds et voisinage contrôlés n'est pas une égalité des trajectoires libres ou au temps mural ni de cadence. L'absorption intérieure 2D est M2, la diffusion M3, les attributs 3D M4 et l'optique volumique 3D M5. L'huile non miscible et la rhéologie du sang nécessitent des contrats distincts. Aucun autre GPU, p95, OOM matériel, contrôle permanent, persistance dynamique ou déploiement n'est qualifié. Les acquis R30/R31-a ne sont pas rejoués et R31 reste isolé du renderer produit.
