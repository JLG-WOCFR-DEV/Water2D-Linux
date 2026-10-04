# Baseline W0 — relevé non qualifié

Apple M4 / Metal, Chromium 153.0.8010.12, 1280×800, DPR 1. Job `tmp_b4646652`, code 0.
Deux répétitions : 11 scènes × 600 frames de cadence + 600 frames contrôlées, zéro erreur GPU/page ; sources communes figées. Planche absente.

| Scène / PNG de référence | FPS r1/r2 | Particules hôte finales r1/r2 | Lot terminé ms p50/p95 r1 | Intervalle shade ms p50/p95 r1 | Résident logique Mio r1 |
| --- | --- | --- | --- | --- | --- |
| [2d-repos](images/2d-repos.png) | 55.59/53.92 | 3200/3200 | 11.10/11.70 | 6.54/6.87 | 21.91 |
| [2d-vague](images/2d-vague.png) | 54.42/54.17 | 3200/3200 | 9.90/10.50 | 6.81/7.02 | 21.91 |
| [2d-jet](images/2d-jet.png) | 54.59/53.37 | 5599/5599 | 12.50/14.20 | 7.83/9.08 | 21.91 |
| [2d-objets](images/2d-objets.png) | 44.08/41.92 | 3200/3200 | 12.70/16.50 | 8.31/11.00 | 21.91 |
| [3d-repos](images/3d-repos.png) | 29.10/28.96 | 6000/6000 | 17.80/19.90 | 9.91/11.33 | 71.38 |
| [3d-versement](images/3d-versement.png) | 28.48/28.66 | 8399/8400 | 17.50/19.80 | 9.23/11.19 | 71.38 |
| [3d-impact-canard](images/3d-impact-canard.png) | 26.88/27.45 | 6000/6000 | 25.00/27.80 | 18.64/20.49 | 71.38 |
| [3d-nage](images/3d-nage.png) | 20.00/20.03 | 6000/6000 | 33.10/35.00 | 24.49/24.77 | 71.38 |
| [3d-nuit](images/3d-nuit.png) | 28.52/28.78 | 6000/6000 | 17.30/20.00 | 9.84/11.35 | 71.38 |
| [3d-rasant](images/3d-rasant.png) | 28.72/28.62 | 6000/6000 | 17.90/20.10 | 10.68/11.80 | 71.38 |
| [flex-ballon](images/flex-ballon.png) | 28.61/28.59 | 6000/6000 | 17.80/20.00 | 9.78/11.15 | 71.38 |
| flex-planche | indisponible | — | — | — | — |

Lot contrôlé : frame de 1/60 s, deux sous-pas ; temps hôte jusqu’à complétion, avant lecture des profils. Les intervalles GPU ne sont pas additionnés.
La cadence 3D est plafonnée à 30 FPS ; ceci ne mesure pas une limite matérielle.
Toutes les passes, p50/p95, mémoire/pics, écarts des deux runs et empreintes sont dans [baseline.json](baseline.json).
Six [captures UI](ui/) sont sélectionnées ; les PNG sont des références du legacy sous charge, sans acceptation visuelle de refonte.

- RF-03 reste incomplet : onze scènes disponibles sur douze, machine non isolée, toutes les passes ne sont pas reproductibles à ±10 %.
- Deux observations (flex-ballon run 1 et 3d-versement run 2) incluent 22 passes de redraw non timestampées ; leurs limites sont conservées.
- Le harnais actuel garde la réservation 3D jusqu’à la fin des lectures. Deux smokes de 30 frames le vérifient ; les campagnes de 600 frames ne sont pas requalifiées par ces smokes.
- Cadence observée : application en lecture avec rAF/catch-up. Profilage : frame contrôlée de 1/60 s avec deux sous-pas, pas une mesure du nombre variable de ticks d’une frame rAF.
- Intervalles du profileur non additifs dans ces observations : exemple brut 3d-repos r1 frame 201, somme rendu ≈86 ms pour un lot terminé en 19,2 ms. Aucun coût GPU global ni coût exclusif par passe n’est déduit ; les intervalles restent diagnostiques.
- Copies/readbacks et intervalles entre passes ne sont pas profilés. Les zéros renvoyés par les timestamps restent distincts d’une passe non mesurée.
- Particules effectives : télémétrie hôte de l’application, pas un nouveau census GPU. Le versement 3D finit à 8 399/8 400 selon cette télémétrie.
- Mémoire : octets logiques des descripteurs, incluant les profileurs privés. Swapchain, pipelines, pilote et copies hôte exclus ; depth24plus estimé à 4 B/texel.
- Aucun nouveau moteur, rendu d’encre ou gain de performance livré. Autres GPU non qualifiés.

[Audit des bornes](timestamp-audit.md) : chevauchement observé sur trois frames natives ; aucune requalification du relevé ci-dessus.

Rejeu après isolation et audit du profileur : serveur Portly :4186 puis `node scripts/baseline-capture.mjs --base http://127.0.0.1:4186 --run 1 --isolation-confirmed`, et run 2 ; faire un nouveau dossier via `--output` pour préserver ce relevé.
[Journal W0](../journal/W0.md) · [Plan RF-03 et G0](../PLAN-CODEX.md).
