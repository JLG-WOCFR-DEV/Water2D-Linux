# RF-23 — transfert MPM 3D multipas et refus de candidat sur Metal

12 octobre 2026. Le [harnais multipas](../../../scripts/rf23-transfer3d-multistep-gpu.mjs) réutilise le [paquet SI](../../../src/next/mpm/transfer3d.ts), le [transfert GPU](../../../src/next/mpm/p2g3d.wgsl) et la [force radiale](../../../src/next/mpm/radialGridForce3d.wgsl). Deux buffers de particules alternent : le résultat d'un pas n'est choisi comme source suivante qu'après lecture du statut GPU. Un pas injecté avec un plafond d'occupation de 1 est refusé avant les douze pas normaux ; l'état publié initial reste identique élément par élément et les 0,005 s refusées sont comptées séparément. Ce harnais n'est pas encore le pilote temporel du backend v2.

Le premier essai multipas a trouvé un défaut de quantification : un poids strictement positif pouvait compter un nœud comme occupé alors que sa masse entière arrondie valait zéro. Le statut 32 survenait au deuxième pas normal. Le comptage et le P2G ignorent maintenant tous deux les contributions de masse sous une unité quantifiée ; le G2P reçoit alors une vitesse nulle pour ce support négligeable. La perte de masse reste incluse dans la borne de quantification du paquet et est mesurée sur la grille à chaque pas. Le test GPU d'un seul pas reste vert après cette correction.

Le run L1 final tmp_be9db60a utilise Chrome/Apple Metal metal-3 non fallback, 28 particules, 31 250 slots et douze pas de 0,005 s. Une particule est comprimée et possède un gradient APIC ; une autre est hors bac. L'[oracle f64](../../../tests/oracles/mpmReference.ts) n'enregistre aucun contact de paroi dans cette scène. Le pas fautif rend le statut 48 (occupation dépassée et masse nulle sur des nœuds refusés), puis les douze candidats valides rendent 0. Aucune erreur GPU/page ni aucun avertissement shader.

| Mesure maximale sur les 12 pas | Valeur |
| --- | ---: |
| Écart position / vitesse à l'oracle | 5,36×10⁻⁷ m / 1,07×10⁻⁵ m/s |
| Écart J / déformation F à l'oracle | 1,34×10⁻⁵ / 6,30×10⁻⁶ |
| Écart d'impulsion externe par pas à l'oracle | 3,56×10⁻⁸ kg·m/s |
| Résidu quantité de mouvement particules − impulsion externe par pas | 1,04×10⁻⁵ kg·m/s |
| Écart de masse sur grille à la masse de référence | 1,26×10⁻⁶ kg |
| Masse finale totale / hors bac | 6,048000157 / 0,216000006 kg |

Le JSON diagnostique local est output/refonte-w1/rf23-transfer3d/multistep.json, SHA-256 767b8b1dd00cde36edf90ffdb16efdd6101329f5af87ba6aae1d080312872ec6 ; la capture dans le même dossier a SHA-256 8752cc7e81dfaa87f3163768a84601efb0ac5b7a3600da0a033123e65bff3631. Les deux bruts restent ignorés. Le smoke d'un pas a repassé avec tmp_ed367280 ; le catalogue shader tmp_3d7a3b62 compile 60 modules, six cas, sans erreur et avec 2 972 fichiers historiques protégés inchangés. L0 : [journal W1](../journal/W1.md).

**Décision : corriger le support quantifié, conserver ce prototype comme preuve bornée.** Douze pas ne qualifient ni stabilité prolongée, pression réaliste, limites physiques de sous-pas, contacts, débordement dynamique, corps, surface, coût ni publication transactionnelle du backend. RF-23, G-SOLVER et G0 restent ouverts ; le moteur historique n'est pas modifié.
