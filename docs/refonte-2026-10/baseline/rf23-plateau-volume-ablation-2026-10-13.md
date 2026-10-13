# RF-20/23 — ablation du volume à l'impact sur le plateau

13 octobre 2026. Le [harnais Metal RF-23](../../../scripts/rf23-exterior-box-gpu.mjs)
dispose d'un seuil de dérive relative optionnel, d'une trace scalaire à chaque
sous-pas et d'un contrôle qui déplace le plateau hors de la trajectoire. Le
seuil de 1 % échoue sur le trajet réel à huit particules au pas 500
(`tmp_8f5209a8`, +30,84 %) et sur le cas réduit à une particule au pas 515
(`tmp_4ffc609f`, −39,29 %). Ces échecs sont attendus : ce sont des
reproductions du défaut, pas des validations du solveur.

| Cas Metal, une particule | Premier pas avec >1 % d'écart | `ΣV₀J/V₀` min–max | Réaction verticale totale |
| --- | ---: | ---: | ---: |
| Bac et plateau, 10 kPa (`tmp_6c6f782f`) | 444 | 0,5567–1,5286 | 1,0841 kg·m/s |
| Bac et plateau, 25 kPa (`tmp_ebff4de6`) | 701 | 0,7641–1,1928 | 1,0719 kg·m/s |
| Bac éloigné, plateau présent (`tmp_44c27d6f`) | 444 | 0,5575–1,5280 | 1,0827 kg·m/s |
| Bac éloigné, plateau écarté, 500 pas (`tmp_451715ab`) | aucun | 0,9997–1,0003 | 0 |

Dans le cas 10 kPa, la première réaction nodale du plateau arrive au pas 441
et le volume franchit 1 % au pas 444. La trace de l'affine passe d'environ
`−0,04 s⁻¹` au pas 440 à `−31,17 s⁻¹` au pas 450, puis `+52,22 s⁻¹` au pas
475. La masse reste constante ; aucune collision particulaire directe n'est
comptée dans cette phase. Éloigner le bac conserve l'oscillation, tandis
qu'écarter le plateau la supprime. Cela localise le défaut à la réponse
nodale pression–paroi au voisinage du plateau, sans prouver qu'un composant
unique (projection, loi volumétrique ou transfert APIC) en est seul responsable.
Augmenter la rigidité atténue l'erreur mais ne la résout pas.

Les bruts ignorés sont `output/refonte-w1/rf23-volume-step-trace-1.json`,
`rf23-volume-step-trace-1-k25.json`,
`rf23-volume-detached-step-trace-1.json` et
`rf23-volume-no-plateau-step-trace-1.json`. L'ablation sans plateau sort du
domaine valide du stencil après le pas 518 ; elle est arrêtée au pas 500,
avant ce refus. Prochaine sortie RF-23 : projeter la vitesse et le gradient
sur les mêmes degrés de liberté et la face géométrique du plateau, vérifier
le bilan d'impulsion et `ΣV₀J` sur les deux cas rouges, puis refaire la
convergence en résolution et Metal. Aucune normalisation de `J` ni retouche
du seuil de surface ne constituerait une correction physique.

L0 final `tmp_840ddbbe`, code 0 : lint, typage, 1 986 tests/265 fichiers,
build et 2 961 liens vérifiés sans nouvelle rupture. Les campagnes Metal
ci-dessus sont séquentielles ; aucune erreur GPU/page n'a été observée dans
les quatre exécutions de comparaison retenues.
