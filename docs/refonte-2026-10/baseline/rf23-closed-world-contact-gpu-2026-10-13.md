# RF-23 — frontières du monde fermé sur Metal

13 octobre 2026. Suite du [trajet dense initial](rf23-rf31-dense-route-and-field-2026-10-13.md) : le refus à 64 particules après `0,7716 s` venait d'une position hors du monde fermé, avec stencil GPU pourtant valide sur la grille de garde 29³. Le pilote GPU projette maintenant les vitesses nodales sortantes sur les six faces du monde, ajoute ces réactions au même bilan d'impulsion que les parois du bac et du plateau, et inclut ces normales dans la projection volumique APIC. Un balayage final replace les centres ayant franchi plusieurs faces et comptabilise leurs impulsions ; sa marge de `10⁻⁴ dx` survit à l'arrondi f32 utilisé par l'admission CPU. Le [paquet de collider](../../../src/next/mpm/exteriorBox3d.ts) interne porte désormais les bornes du monde, sans modifier `SimBackend` v1 ni la scène v4.

Les [oracles CPU](../../../tests/nextExteriorBox3d.test.ts) couvrent les six normales, un coin à deux contacts et le refus d'un état initial hors monde. Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) compare explicitement une vitesse nodale au coin et un balayage de particule à leurs oracles : écarts maximaux respectifs `2,39×10⁻⁸ m/s`, `8,18×10⁻⁸ m` et `2,39×10⁻⁸ kg·m/s`. Une candidature fautive reste non publiée.

| Trajet opt-in Apple M4/Metal | 8 (`tmp_b48ec908`) | 27 (`tmp_724063c0`) | 64 (`tmp_844e1a57`) |
| --- | ---: | ---: | ---: |
| Sous-pas acceptés, rebord→plateau | 520 | 518 | 523 |
| Masse finale dans le monde | `0,512000024 kg` | `0,511999989 kg` | `0,512000024 kg` |
| Dérive max du volume matériel `ΣV₀J` | `2,53×10⁻⁹` | `1,32×10⁻⁸` | `2,53×10⁻⁹` |
| Résidu max d'impulsion sur x/y/z | `5,35/6,57/4,77×10⁻⁵` | `1,29/1,54/0,653×10⁻⁴` | `2,10/2,59/1,53×10⁻⁴ kg·m/s` |
| Erreur relative du champ volumique du candidat | `4,08×10⁻⁸` | `4,60×10⁻⁸` | `9,65×10⁻⁸` |
| Normale entrante finale | 0 | 0 | 0 |

Les [audits énergétiques](../../../scripts/rf23-projection-energy-audit.mjs) des trois traces (`tmp_d4862553`, code 0) ne trouvent aucun gain de paroi et bornent l'identité projection/retrait à `1,91×10⁻⁷ J` (arrondi f32) ; l'écart positif de projection à huit vaut au plus `5,64×10⁻⁸ J`, dans cette tolérance. Les deux traces 64 (`tmp_dd5585ab` et `tmp_844e1a57`) ont exactement le même état final, les mêmes traces de volume et d'énergie et les mêmes surfaces candidates ; seule la seconde expose en plus le résidu vectoriel. Les trois trajets ont zéro erreur GPU/page. Le nombre de balayages particulaires en contact durant les trajets vaut zéro : le contact du monde y est assuré par les nœuds ; le balayage multi-face est validé par le cas Metal isolé.

Le mode à huit particules utilise désormais, comme les tailles 27/64, le prototype de masque actif/CG : la projection dense Cholesky reste l'oracle pour 1 à 7 particules. Cette extension ferme le refus de cadence observé à huit avec la nouvelle frontière ; 60/120 Hz redonnent 57 sous-pas identiques sur `0,1 s`. L'ensemble reste une preuve de pilote à capacité fixe : le masque additif n'est pas une complémentarité complète, les quatre résolutions CG par pas n'ont pas de budget produit, et le bilan d'énergie n'inclut pas tout le travail G2P, des corps et des forces externes. Surface eau/air, vagues, billes, croissance, backend v2, second GPU et G-SOLVER/G-RENDER restent ouverts.

Bruts locaux ignorés par Git : `output/rf23-world-closed-grid{8-active,27-vector,64-vector}.json`. Aucune décision G0 ou G-SWITCH n'est déduite de ces essais.

L0 final `tmp_30c69016`, code 0 : lint, typage, 1 988 tests/265 fichiers et build ; liens `tmp_50a401be`, code 0, 2 994 contrôlés sans nouveau cassé ; paramètres `tmp_4cfb264f`, code 0. `ROADMAP.md` garde 120 lignes et `git diff --check` est propre.
