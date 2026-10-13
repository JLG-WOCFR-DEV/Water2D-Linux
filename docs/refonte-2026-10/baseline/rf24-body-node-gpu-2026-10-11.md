# RF-24 — échange bille–nœuds, premier balayage GPU 2D

11 octobre 2026. Le [shader](../../../src/next/mpm/bodyNodeGpu.wgsl)
s'insère entre `updateGrid` et `g2p` du [pas MLS-MPM 2D](../../../src/next/mpm/p2g.wgsl).
Un balayage lit une même vitesse de corps et la masse de chaque nœud dans
le format entier P2G ; il calcule contact normal unilatéral et glissement
tangentiel, applique à la vitesse nodale l'impulsion opposée, puis additionne
les impulsions linéaires et angulaires du corps en entiers. Une seconde passe
résout sa nouvelle vitesse. La [préparation hôte](../../../src/next/mpm/bodyNodeGpu.ts)
refuse avant dispatch les valeurs non finies, la géométrie hors grille et
la capacité atomique dépassée. Le plafond est 256 contacts ; le harnais
utilise l'échelle d'impulsion `2¹⁸` et borne chaque composante à `8` dans
les unités correspondantes. La même impulsion **quantifiée** est appliquée
au nœud et sommée pour le corps.
Depuis l'essai de publication conditionnelle, `prepare` copie la vitesse
nodale dans un tampon candidat, `contact` n'écrit que ce candidat, puis
`publish` et `resolve` consultent le statut **après** le calcul. Un statut
non nul laisse la grille publiée et le corps à leurs vitesses d'entrée.

Le [smoke matériel](../../../scripts/rf24-body-node-gpu.mjs) tourne sur
**Apple Metal-3**, avec une grille synthétique conforme aux tampons du pas
MPM, et compare un calcul f64 indépendant à la sortie GPU. Chaque cas
valide est exécuté deux fois : vitesses, état du corps et sommes entières
ont les mêmes bits.

| Cas | Contacts | Écart max nœud / corps face au CPU | Résidu d'impulsion x / angulaire | Énergie cinétique |
| --- | ---: | ---: | ---: | ---: |
| Choc frontal, deux masses | 1 | `0 / 3,98×10⁻⁸` | `−1,20×10⁻⁷ kg·m/s / 0` | `6→3,600 J` |
| Glissement tangent et rotation | 1 | `0 / 3,98×10⁻⁸` | `−1,20×10⁻⁷ kg·m/s / 2,99×10⁻⁸ kg·m²/s` | `6→4,667 J` |
| Couronne autour d'une bille | 47 | `1,33×10⁻⁷ / 4,52×10⁻⁸` | `+3,09×10⁻⁷ kg·m/s / 1,41×10⁻¹⁷ kg·m²/s` | `11,259→9,999 J` |

Deux refus injectés sont observés : 47 contacts avec plafond `1` donnent
le statut `1` ; une borne d'impulsion `0,001` donne le statut `2`. Leur
état candidat est **rejeté**. Dans le premier cas, le candidat est
effectivement différent, mais les bits de toute la grille publiée et les
quatre valeurs de sortie du corps sont ceux de l'entrée. Dans le second,
la même identité publiée est vérifiée. Le [smoke](../../../scripts/rf24-body-node-gpu.mjs)
contrôle aussi que tout candidat accepté est identique à la grille publiée.
Le backend devra encore intégrer ce statut avec ceux de P2G/G2P avant
de publier l'état complet du pas.
Deux essais initiaux `tmp_61841ce2` et `tmp_b4c2849a` avaient 48 contacts
GPU contre 47 côté f64, compatibles avec une impulsion f32 inférieure à la
résolution entière. L'application de la même impulsion quantifiée au fluide
et au corps a supprimé cet écart dans les cas exécutés ; la politique de
frontière à précision mixte reste à définir pour toutes les géométries.

[Brut JSON local ignoré](../../../output/refonte-w1/rf24-body-node-gpu/smoke.json),
SHA-256 `574f233aebd6d9fb83e4a493d8e2c122bc2b20f8ac987fab74d3187dceacd6a1`
après publication conditionnelle, identique sur `tmp_f32b94b1` et
`tmp_5d11b2e4`, codes 0.
Tests d'admission/typage et catalogue Metal `tmp_3184f410`, code 0 :
24 compilations, zéro erreur, 2 972 fichiers protégés intacts ; catalogue
répété après quantification `tmp_24bc0867`, code 0. L1 final
`tmp_5d11b2e4`, code 0 : 24 compilations, zéro erreur GPU et 2 972
fichiers protégés intacts. L0 global
`tmp_d1d51784`, code 0 avant publication conditionnelle : lint, typage,
1 616 tests/207 fichiers, build, paramètres exacts, 2 262 liens sans
nouveau cassé et `git diff --check`.
L0 après publication conditionnelle `tmp_42f65f3f`, code 0 : lint,
typage, 1 616 tests/207 fichiers, build, paramètres exacts, 2 263 liens
sans nouveau cassé et `git diff --check`.

**Revue avant intégration.** Il s'agit d'un seul corps et d'un seul
balayage Jacobi. Les nœuds d'une même couronne lisent la vitesse initiale
du corps ; les trois cas ci-dessus dissipent l'énergie, mais cela ne prouve
pas la stabilité de toute scène à plusieurs corps ou balayages. Le test
utilise des masses/vitesses nodales synthétiques, sans pression issue du
solveur ni particules G2P ; il ne qualifie ni l'advection, ni le volume,
ni la flottabilité dynamique, ni le GPU secondaire. L'atelier et le
`SimBackend` produit restent inchangés. RF-23/24, G0 et G-SOLVER ouverts.
