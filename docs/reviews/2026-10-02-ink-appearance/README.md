# M2 — apparence d’encre passive dans le renderer 2D

2 octobre 2026. **M2 livré dans son périmètre d'absorption intérieure passive 2D, opt-in de développement ; avis final favorable borné.** Le transport M1 reste livré dans son périmètre antérieur. Ce lot ajoute sa consommation par le vrai renderer CPU/GPU, sans changer les kernels physiques. Références : [contrat M2](../../contracts/ink-appearance-m2-2026-10-02.md), [plan](implementation-plan.md), [protocole](protocol.md), [revue source Astra](astra-source-review.md), [revue finale des preuves et images](astra-final-review.md).

## Comportement et limites

Le champ A/B est reconstruit depuis tous les porteurs vivants à leurs positions finales et leurs attributs canoniques. Il ne lit pas le renderPack, l’index mécanique ou les compteurs CPU du solveur GPU. L’index privé n’a aucune troncature locale à 40/64 voisins. A et B utilisent les mêmes poids positifs ; leur rapport est calculé après reconstruction et masquage des liens à travers les solides.

Le proxy liquide B≥0,05, la maille 5,5 u, le rayon 26 u et la tranche 22 u sont indépendants de la concentration. Le trajet caméra traverse cette tranche ; le trajet directionnel accumule les poches de liquide depuis la borne monde jusqu’au point ou au premier opaque. Le cache source utilise chaque colonne pixel à son x monde exact, sans interpolation entre colonnes. Une intégrale du rapport affine est calculée entre les changements de visibilité analytiques.

Le profil actuellement admis exige une source directionnelle verticale monde : azimut 270° modulo 360, élévation 0°, lumière classique, sans lampe locale ni GI. Parois, fond, trou et rochers circulaires/AABB sont couverts. Les silhouettes de corps déformés sont refusées. L’activation conserve les choix de lumière et d’objets ; le HUD explique le refus et l’eau historique reste affichée. Un budget source épuisé ou un chemin non résolu refuse l’apparence, sans résultat partiel déclaré valide.

`?passiveInk=1` active les seules données M1. `?passiveInkRender=1` demande aussi M2. L’API de développement `window.__inkAppearance2D` fournit état, enable/disable, injection, diagnostics, vue et capture. `pending` indique une image encodée mais non encore certifiée par son diagnostic exact. Un diagnostic positif ancien ne peut pas certifier une nouvelle image ; un refus de cet owner persiste jusqu’à reconfiguration explicite. La capture attend la validation ou le rendu de fallback entier.

Ce lot ne livre pas encore diffusion, mélange immiscible eau–huile, viscosité/densité variable, sang mécanique ou matériau 3D. La parité de trajectoire GPU libre M1 et le drainage naturel restent ouverts. Aucun gain FPS/p95, autre GPU, OOM matériel ou déploiement n’est revendiqué.

## Composition intérieure réelle

L0 désigne l’intérieur eau historique avant reflets : fond transmis et diffusion eau existante. Avec alpha=g/(1+g), le produit prend Ld=alpha·Vsource·L0 et La=L0−Ld ; l’intérieur devient La·Tcam + Ld·Tsource·Tcam. La est un résidu artistique, pas une solution globale de transport lumineux. Vsource=0 annule le direct, sans promettre une image entièrement noire.

| Terme | Traitement |
| --- | --- |
| Intérieur L0 | Extinction caméra et source en espace linéaire |
| Reflet du ciel, spéculaire | Ajouts historiques après extinction intérieure |
| Bloom, glitter, rayons artistiques, écume | Expressions historiques conservées ; aucun transport coloré global qualifié |
| Fond hors eau, eau sans intégrale d’encre | Branche historique exacte |
| Opaque couvert par les primitives | Pas de couche d’encre ajoutée devant lui |
| Lampes, GI, silhouettes non couvertes | Apparence refusée |

L’absorption précède ACES. Les rouges GPU de composition exécutent un extrait arithmétique du shader produit ; ils ne qualifient pas seuls le fragment natif ou les captures 8 bits.

## Allocation et lifecycle

M2 est alloué à l’usage. Sans activation, aucun owner, pipeline ou passe M2 n’existe. Plafonds : M1+M2 résident 16 Mio et pic 32 Mio. Les budgets historiques de textures du renderer sont distincts ; ces plafonds ne bornent ni toute l’application ni les surcoûts du pilote.

Avec nx=ceil((W+52)/5,5)+1, ny=ceil((H+52)/5,5)+1, cx=ceil((W+52)/26)+1, cy=ceil((H+52)/26)+1 :

| Ressource M2 | Octets |
| --- | ---: |
| Champ A/B | 8·nx·ny |
| Têtes privées + liens, un buffer | 4·(cx·cy+CAP) |
| Cache source | 16·renderWidth·ny |
| Uniformes | 128 |
| 32 primitives solides | 1 024 |
| Diagnostics + staging | 64+64 |
| Upload CPU optionnel | 16·CAP |

Le pic de création compte M1, ancien owner, candidat et tous les owners retirés encore vivants. Le préflight capture compte M1 réel, champ actif, tous les champs retirés, staging RGBA avec padding256 et snapshot M1 maximal 32·CAP+32 832 B. Il s’applique aussi après désactivation tant que des buffers M2 restent retenus par un map ou une réservation. Les compteurs off=0 décrivent le consommateur actif ; ils ne promettent pas une libération physique instantanée pendant une lecture. Les copies CPU/hôte, pipelines et coût pilote sont déclarés séparément.

Après validation du champ et de son fallback éventuel, la capture redessine seulement la passe finale sur une texture de présentation fraîche. Shade et copie vers le staging sont soumises dans un seul encoder, sans attente entre acquisition et copie. Cela évite de relire une texture swapchain expirée pendant le diagnostic. Aucun champ/cache n’est reconstruit, aucune texture permanente n’est ajoutée ; owner, révision, variante, dimensions et génération d’allocation restent vérifiés jusqu’à livraison.

## Preuves finales et historique

| Vérification | Portly / résultat |
| --- | --- |
| Oracle f64 indépendant, 17 mires et cinq formules fausses | `tmp_322a51cc`, code 0 ; [rapport](oracle-result.json), logiciel seulement |
| Lint/build/suite complète Node 24.19.0 | `tmp_3dbb9d46`, code 0 ; 1 042 tests / 141 fichiers, avant le dernier garde capture-off |
| Dernier garde capture-off, lint/build et 32 tests M2 | `tmp_18c556a3`, code 0 ; 9 optique + 23 lifecycle |
| Correction swapchain, lint/build et 51 tests de capture/encre | `tmp_589b2c3c`, code 0 ; 39 M2 et 12 captures historiques, six fichiers |
| Correctif busy M1, lint/build et 53 tests | `tmp_086425fe`, code 0 ; [journal](software-material-busy.txt), gel historique |
| **Gel final : lint/build et suite complète Node 24.19.0** | **`tmp_80135baa`, code 0 ; 1 056 tests / 142 fichiers**, [journal](software-final-full.txt) |
| Égalité byte à byte de la copie finale, 411 fichiers | Contrôle dans `tmp_214c7d69` : [empreintes finales](software-copy-proof.json), `validationJob=tmp_80135baa`, aucune différence ; gels précédents [1](software-copy-proof-history-1.json), [2](software-copy-proof-history-2.json), [3](software-copy-proof-history-3.json), [4](software-copy-proof-history-4.json) |
| **Application réelle CPU/GPU × 3 200/12 000 vivants** | **`tmp_250c9b97`, code 0, 4/4**, [rapport](app-result.json), 105 PNG produits, sources inchangées, zéro erreur page/GPU |
| Analyse des pixels natifs archivés | `tmp_36844874`, code 0, quatre cas ; [rapport](pixel-result.json) |
| **WebGPU Apple Metal, gel final, 22 cas** | **`tmp_36844874`, code 0**, [rapport](gpu-result.json), sources inchangées, zéro erreur page/GPU |

La validation logicielle utilise une copie temporaire exacte parce que Node `process.cwd()` sur le volume projet renvoyait EINTR avant npm dans les jobs Portly. Les empreintes incluent sources, tests, scripts, configs, public et workflows. La suite complète a aussi conservé deux passages avec délais dépassés dans des tests anciens ; aucun délai, assertion ou parallélisme n'a été assoupli. Le passage vert utilise une version Node déclarée compatible par le projet. Journaux historiques : [première suite complète](software-full.txt), [garde capture-off](software-capture-off.txt), [swapchain](software-final-targeted.txt). Le job groupé `tmp_214c7d69` a passé égalité et numérique, puis échoué sur une préparation de recette ; son code global reste 1. Les passages finaux ci-dessus ont chacun un vrai code 0. Les durées de ces contrôles ne sont pas une qualification de performance.

La première campagne GPU rouge (`tmp_7b746b5b`) perdait deux cellules au seuil B=0,05 à cause de la somme f32 des quatre poids. L’interpolation commune A/B en différences conserve les constantes ; oracles et tolérances restent inchangés. Les rapports historiques sont conservés. Les deux nouveaux passages passent les 17 mires, cinq reconstructions, permutations, et fautes discriminantes : c au hit, ratio nodal à travers vide, opaque omis, troncature40/64, reflet absorbé et absorption après gamma.

La première recette app (`tmp_484cb735`, code 1) s'est arrêtée avant activation sur un défaut de préparation : deux corps présents par défaut dans une mire exigeant un bac vide. La suppression par inspecteur doit le rouvrir après chaque objet (`tmp_30ebff7d`, code 1). `tmp_7d672ae1`, code 1, a ensuite reproduit une erreur réelle GPU : la texture swapchain expirait pendant l'attente du diagnostic avant la copie. Le chemin de capture décrit ci-dessus corrige cette durée de vie, sans assouplir le contrôle des erreurs GPU.

Deux autres défauts produit ont été reproduits puis corrigés : la réservation snapshot M1 transformée en refus d'allocation persistant (`tmp_ad603c12`), puis l'erreur brute de map lors de la destruction du device avant le contrôle post-map (`tmp_8e0af995`). Le resize reporte maintenant son travail pendant la réservation et reprend en pause ; la capture recontrôle fermeture/identité aussi lorsque la lecture rejette. Une erreur GPU avec identité intacte est toujours propagée. Le rouge suivant (`tmp_214c7d69`) était une préparation de retour : le document persisté restaurait l'ancienne population, et 512 n'est pas une valeur du slider 400+200k. La recette demande explicitement 600 dans l'UI pour sa petite scène de fermeture. Les assertions physiques/matière, erreurs GPU, tolérances et délais antérieurs sont conservés. Les rapports rouges restent archivés ; leurs PNG bruts restent locaux.

## Recette réelle et lecture des images

Les quatre cas constatent la totalité des vivants, injectent deux doses sans avancer la physique, exécutent Pas puis Agiter/reprise, et vérifient les nouveaux IDs/concentrations des émissions claire et colorée. Les culls déplacent seulement 32 positions physiques hors domaine pour exercer le vrai retrait ; ce fixture ne qualifie pas le drainage naturel. GI, source oblique, lampe et corps déformé refusent l'apparence sans changer matière ni intentions. Le rocher circulaire, zoom 0,75/1,7, DPR 2 à résolution 70 %, resize puis réactivation restent admis.

Sur GPU, une vraie map snapshot terminée est retenue pendant plus de 200 ms, au-delà du timer resize à 100 ms : owner conservé pendant le busy, puis nouvelles générations **4→5** et **7→8**, snapshot post-reprise inchangé, zéro pas en pause. Le resize 1800×6000 exerce le budget résident logiciel, avec fallback natif exactement égal au rendu off, puis restauration et réactivation ; aucune allocation OOM matérielle n'est revendiquée.

Les maps RGBA sont réellement achevées avant leur retard de trois rAF. Reset et disable donnent AbortError ; la bascule 2D→3D le donne aussi pendant la destruction effective de l'ancien device, dont `destroy()` est observé une fois et `device.lost.reason=destroyed`. Il s'agit d'une destruction volontaire, pas d'une perte GPU spontanée. Le retour 2D crée un Sim distinct et pur. Accueil remplace le document : l'ancien handle est invalide et aucun succès tardif n'est observé ; la promesse de cet ancien contexte n'est pas observée, donc aucun AbortError API n'est revendiqué pour cette navigation.

Les PNG natifs, concentration, Tcam/Tsource et direct, repos/brassage, émissions, opaque, zoom et DPR ont été lus. Le profil dilué produit une extinction **discrète**, particulièrement à 12 000 porteurs où le reflet et l'écume historiques dominent. L'acceptation est bornée à cette absorption intérieure ; les nappes blanches après brassage et le contraste général restent ceux du renderer historique, pas une nouvelle qualification de réalisme ou de temporalité.

L'analyse des paires native on/off au même état utilise les pixels de concentration gris strictement positifs, en excluant les opaques noirs. Elle sépare donc l'effet intérieur des changements de composition des parois :

| Backend / vivants | Pixels intérieurs colorés modifiés | Écart maximal 8 bits |
| --- | ---: | ---: |
| CPU / 3 200 | 19 188 | 19 |
| CPU / 12 000 | 23 346 | 6 |
| GPU / 3 200 | 9 708 | 19 |
| GPU / 12 000 | 11 537 | 6 |

Aucun canal intérieur n'augmente ; les 100 premières lignes d'air déclaré restent identiques. Les digests RGBA sont vérifiés après décodage PNG. Le diagnostic est lié aux mêmes hashes physiques/matière ; son owner a été recréé entre captures. La reconstruction atomique ne promet pas une image colorée bit exacte entre owners. L'identité native c=0 off/on reste exacte dans les quatre cas. Les deux premiers essais d'analyse sont conservés : WebCrypto indisponible dans about:blank, puis une identité de pixels colorés après reconfiguration exigée à tort ; ni oracle shader ni tolérance n'a été modifié.

À 1800×1500, CAP 12 000, M1+M2 GPU observé dans l'état = **9 634 516 B**, M2 CPU upload compris = **9 206 228 B** (M1 hôte séparé). La réserve comptable capture GPU est 9 634 516 + 11 136 000 staging RGBA padded + 416 832 snapshot = **21 187 348 B** ; c'est le ledger, pas une mesure globale du pilote. Les 10,8 MB de pixels possédés par capture, canvases/copies du harnais, upload CPU hôte 192 000 B et uniformes/primitives hôte 1 152 B restent hors résident GPU annoncé.

Les [paires et diagnostics versionnés](images-kept.txt) suffisent à reproduire `pixel-check.mjs`. **31 des 105 PNG finaux** sont versionnés ; les autres captures finales et historiques sont conservées localement dans `output/playwright/ink-appearance`, ignorées par une règle limitée à ce dossier. Tous les rapports JSON restent versionnés.

[Contrôle de styles et exceptions ciblées](style-triage.md). Le lot ne refond pas l’interface graphique.
