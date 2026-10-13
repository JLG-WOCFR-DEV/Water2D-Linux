# RF-24 — bille mobile et remappage des cellules coupées

12 octobre 2026. Le [solveur variationnel à pression prolongée](rf24-variational-ghost-2026-10-12.md) exécute désormais 24 sous-pas de `1/120 s` pour quatre trajectoires à `dx=1 cm`. Le [harnais](../../../scripts/rf24-variational-ghost.mjs) translate le disque de rayon `12 cm` après chaque projection et reconstruit les aires eau/solide exactes des volumes duaux MAC. La pression et la réaction au corps partagent toujours le même opérateur ; la gravité est appliquée une fois à chaque phase et les réactions des parois sont séparées. Le niveau libre reste fixé à `y=0,28 m` et les quatre trajectoires restent entièrement immergées.

| Trajectoire, densité corps/eau | Vitesse initiale `(x,y)` m/s | Vitesse finale `(x,y)` m/s | Déplacement final `(x,y)` m | Impulsion de remappage maximale par pas |
| --- | ---: | ---: | ---: | ---: |
| Neutre immobile, `1` | `(0, 0)` | `(≈0, −8,71×10⁻¹⁴)` | `(≈0, −9,04×10⁻¹⁵)` | `≈0` |
| Neutre mobile, `1` | `(0,06, 0,025)` | `(0,029798, 0,011696)` | `(0,005962, 0,002337)` | `0,000281` |
| Léger mobile, `0,5` | `(0,04, 0)` | `(0,012261, 0,573195)` | `(0,002626, 0,061323)` | `0,317388` |
| Lourd mobile, `2` | `(0,04, 0)` | `(0,024233, −0,600419)` | `(0,005169, −0,063987)` | `0,406135` |

Les impulsions sont rapportées pour un mètre d'épaisseur du modèle 2D. Le résidu de la **projection interne**, par pas et après soustraction des réactions de paroi, est `≤2,95×10⁻¹² N·s`. Le résidu relatif linéaire reste `<10⁻⁷`, l'énergie ne croît pas pendant la projection et l'aire fluide totale des faces varie d'au plus `1,17×10⁻¹⁵ m²` : la géométrie reconstruite conserve le volume du disque immergé. Le repos neutre tient sur les 24 pas ; les deux autres densités évoluent dans le sens attendu.

**Défaut découvert.** Le prototype conserve la vitesse eulérienne d'une face pendant que son aire fluide change. L'impulsion `ρ Σ_faces (A_n−A_{n−1})u_{n−1}` créée par ce remappage atteint `0,317 N·s` pour le léger et `0,406 N·s` pour le lourd sur un pas ; sa somme des normes sur 24 pas atteint respectivement `2,087` et `2,741 N·s`. Le bilan indépendant entre deux états, après gravité et réactions des parois, retrouve ces impulsions de remappage à `2,86×10⁻¹² N·s` près. Ces termes ne sont ni une force externe mesurée ni une réaction égale et opposée du corps. Le petit résidu de projection ne prouve donc **pas** la conservation de l'évolution complète. Il faut un transport/remappage conservatif des volumes duaux qui comptabilise les flux traversant les faces avant de qualifier RF-24 ; il faudra ensuite une surface libre transportée avec l'eau.

Portly `tmp_45411195` (premier diagnostic), `tmp_e03cc2a5`/`tmp_dccd8bed` (premières assertions) et `tmp_6bb81353`/`tmp_bebc8066` (bilan global et reproductibilité), codes 0. La sortie répétée est identique, SHA-256 `c504fb463fe411a85b926d2d481aa212eb32fc5e29e90ea00466cb5e825a5cca`. La campagne d'immersion partielle antérieure conserve exactement son JSON (`tmp_6338df9b`, code 0, SHA-256 `99b3236c673b46d824b4d51e0233412b18aa6cff5656fbc06e94e0ced192116a`). Bruts locaux dans `output/refonte-w1/`.

Le prochain prototype doit transporter quantité de mouvement et eau entre géométries successives, vérifier le bilan *avant et après remappage*, puis balayer pas de temps, résolution et franchissement de surface. Aucun transfert particulaire, rotation, contact, shader GPU ou backend produit n'est livré par cette étude ; RF-24, G-SOLVER et G0 restent ouverts.
