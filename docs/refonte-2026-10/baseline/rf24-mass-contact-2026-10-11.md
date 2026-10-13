# RF-24 — contacts entre billes avec masse et inertie dans l'aperçu next

11 octobre 2026. Le [contact next](../../../src/next/water/massAwareBodyCollision.ts)
remplace, pour chaque instance de la [prévisualisation eau](../../../src/next/water/runtime.ts),
la seule partie « corps entre eux » du kernel PBF 3D historique. Le moteur
historique et ses shaders restent inchangés ; le contrat `SimBackend` v1
reste gelé. Le shader refuse son installation si le point d'adaptation
historique change.

Pour les billes sphériques, la masse de référence est proportionnelle à
`ratio × rayon³` (`ratio` = densité relative à l'eau). Le facteur commun
de volume/densité s'annule dans les corrections de vitesse et de position.
Une bille saisie a une masse inverse nulle : la saisie est une contrainte
externe. L'impulsion normale utilise une restitution de `0,04`. Pour deux
sphères, la friction tangentielle est active dans l'aperçu indépendamment
du mode Flex ; `μ=0,42`, borné par `μ × impulsion normale`. L'inertie
sphérique vaut `I=2/5 m r²` ; les bras `r+1` partagent la marge de contact
de 2 unités. Le frottement transfère le glissement en rotation sans créer
de quantité de mouvement linéaire. Les autres formes gardent seulement
la réponse normale provisoire.
Le cas de centres exactement confondus choisit un axe déterministe.

| Contact GPU isolé, sans eau/gravité/paroi | Écart max GPU–CPU | Résidu impulsion linéaire | Résidu moment angulaire au contact | Énergie translation + rotation |
| --- | ---: | ---: | ---: | ---: |
| Masses 1:1, frontal | 3,82×10⁻⁸ | 2,98×10⁻⁸ | 0 | −49,92 % |
| Masses 1:10, frontal | 6,94×10⁻⁷ | 7,45×10⁻⁹ | 0 | −90,76 % |
| Une bille saisie | 1,67×10⁻⁸ | force externe | force externe | −99,84 % sur la bille mobile |
| Masses 1:2, oblique | 1,30×10⁻⁷ | 6,66×10⁻⁹ | 1,73×10⁻⁷ | −56,82 % |
| Deux billes pré-rotatives | 3,82×10⁻⁸ | 2,98×10⁻⁸ | 1,80×10⁻⁸ | −54,46 % |

Le [smoke matériel](../../../scripts/rf24-mass-contact-gpu.mjs) compile et
exécute le kernel sur **Apple Metal-3**, relit les positions, vitesses et
rotations GPU, les compare à la référence CPU et vérifie séparément les
bilans d'impulsion linéaire, de moment angulaire **à centres corrigés**
et d'énergie. La projection géométrique de pénétration n'est pas une
impulsion conservatrice et n'est pas incluse dans le bilan angulaire.
Le choc oblique produit `ωz=−0,02122/−0,01061` pour les deux billes.
Le smoke ouvre ensuite l'atelier `?engine=next` : à la pause, deux
billes de rayon 22, densités `0,45` et `2,8`, sont placées en `x=−65/−30`
à même hauteur, soit 11 unités de recouvrement. Après reprise, elles sont
en `x=−74,4769/−28,4769`, séparées de 46 unités ; le rapport des déplacements
est `6,22`, celui des masses `2,8/0,45`. Corps finis, zéro erreur GPU,
page ou console. Cette observation inclut les autres forces du PBF et ne
sert pas de bilan d'impulsion de la simulation complète.

[Brut local ignoré](../../../output/refonte-w1/rf24-mass-contact/gpu-and-preview-v7.json),
SHA-256 `33f512785d0f709870e27ca369ef6aabced9bdc29e93e9abf5846d80d39f8d10`.
Sept tests CPU ciblés, typage et lint `tmp_160dc123`, code 0 ; GPU et atelier
`tmp_9a3b2065`, code 0. L0 global `tmp_d5e7e0bd`, code 0 : 1 598
tests/202 fichiers, lint, typage, build, paramètres, 2 238 liens sans
nouveau cassé, `git diff --check` et isolation du build next (35 038 B
gzip JS pour l'atelier CPU, aucune importation UI next dans l'historique).
L1 catalogue `tmp_b7416c53`, code 0 : 18 modules, 10 758 préfixes,
28 mots uniformes, 2 972 fichiers protégés intacts, zéro erreur. Le
kernel adapté est vérifié directement par le smoke GPU ci-dessus.

**Sous-lot RF-24 partiel.** Les contacts sphère–sphère de l'aperçu respectent
la masse, l'inertie sphérique et le couple de friction dans les chocs isolés.
Les formes composées, les contacts multi-corps, les couples liés aux autres
formes et la preuve en unités SI restent ouverts. La flottabilité plane
et la traînée historiques demeurent
approchées ; la passe de vague ne rend pas sa contre-impulsion à l'eau.
L'acceptation RF-24, RF-20 et G-SOLVER dépend toujours d'un couplage complet,
du bilan des forces externes, des scènes qualifiées et de la revue Astra
prévue pour ce sous-lot dans le plan.
