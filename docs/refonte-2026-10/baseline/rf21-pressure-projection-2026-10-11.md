# RF-21 — opérateur de pression à surface libre, prototype CPU (11 octobre 2026)

**Statut : contrat numérique validé sur grille 2D indépendante, pas une correction intégrée au MPM ou au produit.** RF-21, les sept scènes RF-20 et G-SOLVER restent ouverts.

## Modèle et limites fixés avant la mesure

Le prototype f64 `tests/oracles/macPressureProjection.ts` utilise la pression aux centres des cellules et les vitesses sur leurs faces. L'entrée classe explicitement chaque cellule en fluide, air ou solide ; une cellule d'air a une pression de référence nulle, une face solide une vitesse normale nulle. Pour un pas `dt`, il résout une équation de Poisson sur les cellules fluides afin que la divergence des vitesses corrigées égale le champ cible. Chaque composante fluide doit toucher l'air ; une composante entièrement fermée est rejetée tant que sa jauge et la compatibilité du flux ne sont pas traitées. Un flux initial non nul à travers une face solide est rejeté au lieu d'être effacé sans bilan.

Cette grille MAC séparée suit le principe de projection et la distinction air/solide de [Zhang et al., *Incompressible material point method for free surface flow*](https://hub.hku.hk/bitstream/10722/242215/1/Content.pdf). Elle **n'implémente pas** leur discrétisation MPM semi-décalée, le level set, la condition d'interface ghost-fluid, le contrôle des modes parasites ni le couplage aux corps. Sa surface est placée au milieu des centres fluide/air par l'entrée ; aucun champ signé n'est calculé ici.

Sept cas ciblés couvrent : translation sans divergence, expansion d'une cellule comprimée et égalité flux–cible, séparation par paroi, communication au-dessus d'un rebord ouvert sans fuite sous celui-ci, champ de pression manufacturé sur 22×22 cellules fluides, rejet d'une composante fermée, rejet d'une source hors fluide ou d'un flux solide caché. Le résidu du système est recalculé depuis la pression finale ; la routine ne se fie pas seulement à la récurrence du gradient conjugué. Tests et typage ciblés Portly `tmp_8b53bd20`, code 0.

## Mesure bornée, un pas

Le script `scripts/rf21-pressure-prototype.ts` emploie `32×24` cellules de `0,1 m`, dont 252 fluides, `dt=0,001 s` et `ρ=1000 kg/m³`. Dans un cœur de neuf cellules, la divergence demandée vaut `0,1×(1,1725−1)/dt = 17,25 s⁻¹` : elle reprend **seulement le rapport de densité** mesuré dans le [prototype précédent](rf21-density-feedback-2026-10-11.md), sans prétendre que les deux domaines ou masses sont identiques. Pression et vitesses partent de zéro.

| Mesure | Résultat |
| --- | ---: |
| Itérations / résidu relatif vrai | 69 / `7,19×10⁻¹¹` |
| Erreur maximale de divergence | `6,29×10⁻¹⁰ s⁻¹` |
| Flux libre / débit volumique cible, pour 1 m de profondeur | `1,5525000000 / 1,5525000000 m²/s` |
| Variation d'aire cible sur ce pas | `0,0015525 m²` |
| Pression maximale / vitesse de face maximale | `544,9 kPa / 1,439 m/s` |
| Courant maximal / répétition binaire CPU | `0,0144 / oui` |

[Brut local ignoré](../../../output/refonte-w1/rf21-pressure/prototype.json), SHA-256 `578c07f1fc58399bac05154a619998ab4b0ad677221f12316ef9ee36ddbf87d6` ; Portly `tmp_9a29dad9`, code 0. La forte pression vient du retour demandé en 1 ms ; elle n'est pas un réglage validé pour l'eau de l'application. Le flux est une identité discrète à **géométrie fixée pendant un seul pas**, pas une preuve de conservation du volume d'une surface advectée sur 60 s.

## Raccordement restant

Construire la classification air/fluide/solide depuis **le même snapshot MPM** que la surface et normaliser la densité près du bord libre ; transférer les vitesses APIC nodales vers les faces et les corrections vers les particules sans perdre le bilan d'impulsion ; inclure réaction des parois et corps, frontière mobile, extérieur du bac et composantes fermées. Ensuite seulement comparer, sur les sept scènes RF-20, volume reconstruit, dérive temporelle, bruit de pression, débit de débordement et coût GPU. Ce prototype ne sélectionne ni MPM ni le repli PBF.
