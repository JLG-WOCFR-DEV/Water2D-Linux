# RF-24 — pression, bille et transfert hors solide dans un même pas 2D

Suivi : le [prototype de correction du premier moment](rf24-positive-first-moment-2026-10-12.md)
remplace le transfert mesuré ci-dessous ; cette page conserve ses mesures
initiales et leurs limites pour comparaison.

12 octobre 2026. Après la [mesure du défaut PBF](rf20-pbf-body-transfer-si-2026-10-12.md),
ce prototype f64 essaie un **raccord préparatoire**, sans changer l'aperçu
produit. Le [solveur conjoint](../../../src/next/mpm/jointBodyProjection2d.ts)
résout simultanément la divergence des cellules fluides et la vitesse normale
commune sur la couronne d'un disque mobile. La vitesse de la bille est une
inconnue du même opérateur pondéré par la masse ; chaque multiplicateur agit
sur la grille et, au bord, sur la bille avec une impulsion opposée. Une force
extérieure de bille est comptée une seule fois avant ce solveur. Il n'y a
**aucune seconde poussée d'Archimède analytique**.

La [sonde](../../../scripts/rf24-joint-projection.ts) compare trois entrées :
grille manufacturée 25×25 (`dx=0,05 m`, bille `r=0,15 m`, `m=2 kg`), même
grille sans cellules de pression, puis 132 particules/33 kg sur les stencils
quadratiques/APIC cinématiques de l'[oracle MPM](../../../tests/oracles/mpmReference.ts).
Le masque fluide de ce dernier cas vient du champ particulaire candidat et
exclut les centres de cellules dans le disque. La grille P2G standard dépose
encore **0,296875 kg** sur des nœuds intérieurs à la bille : fermer seulement
l'opérateur de pression ne suffit pas.

Le [transfert à découpe solide](../../../src/next/mpm/solidDiskTransfer2d.ts)
retire ces nœuds du stencil quadratique et renormalise ses poids positifs.
Le même stencil sert au retour PIC G2P. Cette méthode conserve la masse et
la quantité de mouvement linéaire et reproduit une vitesse uniforme. Elle
**ne reproduit pas le premier moment des positions** sur les stencils coupés :
le moment orbital ne peut donc pas être considéré comme conservé. Une
correction rotationnelle initiale masquait ce défaut, mais la revue Astra a
montré qu'elle dépendait de la vitesse absolue et créait de l'énergie dans
une translation uniforme ; elle a été retirée.

| Mesure en un pas | P2G MPM standard + pression/bille | P2G découpé + pression/bille + G2P |
| --- | ---: | ---: |
| Eau déposée dans le disque | `0,296875 kg` | `0 kg` |
| Masse nodale / initiale | `33 / 33 kg` | `33 / 33 kg` |
| Cellules fluides / nœuds de contact | `112 / 24` | `108 / 24` |
| Impulsion bille x / fluide x | `+0,352020 / −0,352020 kg·m/s` | `+0,352365 / −0,352365 kg·m/s` |
| Résidu maximal de quantité de mouvement interne | `1,67×10⁻¹⁶ kg·m/s` | `1,10×10⁻¹⁵ kg·m/s` |
| Erreur maximale divergence / glissement normal | `3,03×10⁻⁹ s⁻¹ / 3,06×10⁻¹⁰ m/s` | `4,45×10⁻⁹ s⁻¹ / 3,91×10⁻¹⁰ m/s` |
| Défaut maximal du premier moment P2G | non mesuré | `0,006203 m` |
| Défaut orbital d'une particule coupée isolée | non mesuré | `0,001551 kg·m²/s` |

Sur la grille manufacturée, la vitesse x de la bille est `0,248063 m/s`
avec pression et `0,214286 m/s` avec le contact seul : le champ de pression
influe réellement sur le corps dans la résolution commune. Les 160 cellules
et 24 contacts convergent en 41 itérations ; divergence et glissement sont
`≤6,72×10⁻⁹ s⁻¹` et `≤3,24×10⁻¹⁰ m/s`. Le cas avec impulsion extérieure
`[+0,4 ; −0,2] kg·m/s` vérifie son bilan indépendamment des diagnostics du
solveur. Les tests recalculent également contraintes et impulsions depuis
les vitesses finales.

La revue Astra a aussi reproduit une dépendance artificielle au repère :
les mêmes masses, vitesses et cellules donnaient 20 puis 18 contacts après
une simple translation de `1 m` de l'origine et de la bille. Une règle
numérique commune au rayon et à la couronne corrige cette classification :
**24 contacts dans les deux repères** et vitesses x finales séparées de
`9,0×10⁻¹⁴ m/s`. La chaîne P2G → projection → PIC, avec eau et bille à
`[1 ; 0] m/s` sans force, termine en **0 itération**, conserve `17,5 J`
et présente une erreur maximale de vitesse de `2,23×10⁻¹⁶ m/s`. Avant la
correction, elle faisait accélérer la bille à `1,002544 m/s` et créait
`0,000601 J`.

**Limites restantes.** Douze stencils sont coupés, avec au moins sept nœuds
restants. Dans l'état symétrique complet, les défauts orbitaux P2G et G2P
s'annulent presque, mais le cas isolé ci-dessus prouve que cette annulation
ne qualifie pas le transfert. Il faut un stencil reproduisant le premier
moment ou un transfert APIC/MLS avec état affine/sous-maille cohérent, puis
étudier énergie et stabilité multipas, contrainte de volume, pression
hydrostatique, gravité, déplacement du corps, contacts secs, parois, 3D et
GPU. Le champ particulaire est un candidat, pas un SDF certifié ; aucune
flottabilité dynamique ou scène RF-20 ne passe par cette seule mesure.
Aucun backend ni contrat v1 n'a été modifié.

[Brut local ignoré](../../../output/refonte-w1/rf24-joint-solid-p2g-reviewed-v4.json),
SHA-256 `6140de62bb3e111cd1f0360e726a599e847101b3e976abf2629980dbc118d835` ;
sonde Portly `tmp_f4e63492`, code 0 ; tests ciblés/typage `tmp_8df40fe7`,
code 0 ; revue Astra indépendante `tmp_e8a18b07` et `tmp_b7e85d6b`,
codes 0.
L0 `tmp_bb5e55fc`, code 0 : lint, typage, 1 634 tests/211 fichiers et
build. Répétition JSON octet identique, liens/paramètres/diff
`tmp_acec5fb0`, code 0 : 2 433 liens, zéro nouveau cassé, définitions exactes
et roadmap à 120 lignes.
Ce résultat clôt le **prototype borné et sa revue**, pas RF-24. RF-20/21/23/24,
G0 et G-SOLVER restent ouverts.
