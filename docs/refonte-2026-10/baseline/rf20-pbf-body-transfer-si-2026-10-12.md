# RF-20/24 — impulsion eau–bille du PBF 2D historique

12 octobre 2026. La [sonde SI](../../../src/next/rf20/legacyBodyTransfer2d.ts)
appelle uniquement `Sim.stepBodies` sur le moteur CPU inchangé. Elle place
une bille de rayon `0,08 m`, densité relative `0,7` et masse **inférée** de
`14,07 kg` au centre du bac, entourée de 32 particules de `0,9765625 kg`
chacune. La bille et les particules ont un écart initial de `5,5` unités
historiques ; il excède la marge de contact de `2` unités. Le pas vaut
`1/120 s`, la gravité est nulle, la bille reste à au moins `0,24 m` des
parois. La profondeur extrudée de référence est `1 m`.

| Courant initial → bille initiale | Vitesse finale de la bille | Δp bille | Δp eau | Résidu interne |
| --- | ---: | ---: | ---: | ---: |
| `1 → 0 m/s` | `+0,0230632 m/s` | `+0,3245994 kg·m/s` | `0` | `+0,3245994 kg·m/s` |
| `0 → 1 m/s` | `+0,9769368 m/s` | `−0,3245994 kg·m/s` | `0` | `−0,3245994 kg·m/s` |

La traînée modifie la vitesse du corps sans contre-impulsion sur les
particules échantillonnées. Le signe s'inverse avec le sens de l'écoulement ;
la mesure ne provient donc pas d'un mur ou d'une force horizontale externe.
La masse du corps est un proxy `ρ πr² profondeur × ratio` : le type de corps
historique ne stocke pas de masse. Le résidu quantifié dépend de ce proxy,
mais l'impulsion de l'eau exactement nulle ne dépend pas de lui.

Le [harnais](../../../scripts/rf20-pbf-body-transfer-si.ts) écrit le
[brut local ignoré](../../../output/refonte-w1/rf20-pbf-body-transfer-si-2026-10-12.json),
SHA-256 `c1e39c7599ed3994638e9ece5751c2ec0fedfa2f0006bddd1966487a63118e1d`.
Un test reproduit les deux sens et vérifie le retour du réglage global de
gravité. Portly `tmp_20efdc5b`, code 0 ; deuxième exécution
`tmp_5d3a04de`, code 0 et JSON identique octet pour octet. L0
`tmp_cddef651`, code 0 : lint, typage, build et 1 626 tests/209 fichiers.
Documentation/paramètres/diff `tmp_5b16d0d1`, code 0 : 2 425 liens,
zéro nouveau cassé, paramètres exacts.

Cette sonde est **un sous-pas isolé**, sans transport PBF, gravité,
flottabilité, choc, équilibre ni GPU. Elle fournit une référence de défaut
pour RF-20 et le sous-lot d'échange réciproque RF-24 ; elle ne clôt ni l'un
ni l'autre. La pression RF-21 actuelle est calculée sans obstacle mobile :
son transfert direct au contour compterait l'eau intérieure au corps et
ajouterait une réaction à une grille déjà corrigée. Il faut d'abord
construire une frontière solide partagée par P2G, projection, G2P et corps,
puis mesurer les impulsions opposées sur un impact et un déplacement continu.
G-SOLVER reste ouvert.
