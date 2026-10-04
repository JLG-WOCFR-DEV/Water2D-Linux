# RF-03 — bornes des intervalles GPU

4 octobre 2026. Audit du harnais uniquement ; RF-03 et G0 restent incomplets.

Le relevé historique `tmp_b4646652` gardait les durées sans leurs bornes : la
somme du rendu atteignait ≈86 ms pour un lot terminé en 19,2 ms (3d-repos r1,
frame 201). Il est conservé sans recalcul ni qualification rétrospective.

Le harnais copie désormais les timestamps absolus avant le `unmap` du
profileur existant. Les entiers sont conservés en chaînes décimales ; aucune
map, soumission ou ressource GPU supplémentaire n'est introduite par cette
copie. Les sources produit, dont `src/gpuProfiler.ts`, restent inchangées.
Les bornes des deux profileurs ne sont combinées que sur le même GPUDevice.

L1 Portly `tmp_00c287c3`, code 0 : Apple M4/Metal, Chromium 153.0.8010.12,
3d-repos, trois frames contrôlées (six sous-pas), sous charge concurrente.
Chaque frame conserve 72 intervalles simulation et 22 rendu ; zéro passe
sans timestamp, zéro erreur GPU/page et zéro changement de source pendant
le job. La lecture native et le chevauchement des intervalles sont observés.

| Frame | Lot terminé hôte ms | Enveloppe ms | Union ms | Somme ms | Somme − union ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 14,7 | 13,356587 | 12,148818 | 76,364173 | 64,215355 |
| 2 | 14,0 | 12,588641 | 11,390912 | 72,214986 | 60,824074 |
| 3 | 16,0 | 14,621901 | 12,112222 | 78,619874 | 66,507652 |

L'enveloppe inclut les trous ; l'union compte une fois les portions couvertes
par les intervalles. Aucune n'est un coût exclusif des shaders ou une mesure
de l'utilisation GPU. Trois frames ne donnent aucune qualification FPS/p95.
Les motifs « échantillons incomplets » du smoke signifient moins de 600
échantillons requis, alors que ses passes et bornes sont toutes présentes.

Une explication plausible vient du chemin stage-boundary consulté dans
[Dawn chromium/7862](https://dawn.googlesource.com/dawn/+/refs/heads/chromium/7862/src/dawn/native/metal/CommandBufferMTL.mm) : début vertex et fin fragment aux lignes 108–121.
[Apple décrit le chevauchement permis entre étapes de rendu](https://developer.apple.com/documentation/metal/mtlrenderstages).
Cette inférence ne prouve pas le chemin choisi par Chromium 153.0.8010.12 :
le code consulté n'est pas sa révision exacte. Aucun bug produit n'est établi.

Les [bruts locaux](../../../output/refonte-w0/baseline/endpoint-smoke/3d-repos-raw.json)
et le [manifeste exact du job](../../../output/refonte-w0/baseline/endpoint-smoke/run.json)
restent ignorés par Git. SHA-256 :

- brut : `f70a40020ea0004512563c7bb7aa79055aaa27bc683e3c93b357c49809673784` ;
- manifeste : `3f0f90b0d5fb21034d4e3d3b34c0430d0f72607e17e23245f6cec37fdcc7bcb6` ;
- capture exécutée : `63956db46dd53b9ba017224a53c57bc1ca130832d833f2223d811dcfef1eb37d` ;
- observateur exécuté : `dc6b637b3ff70a5058ba258324c82c8d0a62b982818f9d22546d1e26af2a526d`.

Le texte de méthode du smoke mentionne encore 600 frames ; son champ `frames`
et ses trois paquets font foi. Le harnais final décrit maintenant le nombre
réel de frames, sans réécrire ce manifeste historique.

[Baseline historique](README.md) · [Journal et validations](../journal/W0.md).
