# RF-43/RF-44 — champs radiaux dans l'aperçu next (11 octobre 2026)

Statut : **incrément préparatoire jouable**, pas RF-43/44 livrés, ni
G-SOLVER/G0 acquis. Le code reste derrière `?engine=next`. La scène locale est
un document `SceneDoc4`/contrat v2 valide, mais l'aperçu GPU n'en restaure que
les champs de gravité ; aucun chargement complet de scène v4 n'est revendiqué.

## Loi, unités et journal externe

- La loi `softened-quadratic-v1` suit l'oracle CPU : attraction ou répulsion,
  zéro au centre et à la portée, maximum 20 m/s² **par champ**, atténuation
  près des parois pour un champ limité au bac. Les billes tenues sont exclues.
- L'adaptateur utilise **0,01 m par unité historique**, comme la
  `WATER_WORLD_RECIPE` préexistante. Largeur du bac : 4,4 m. La gravité du
  PBF historique vaut ainsi 14 m/s² dans cette conversion : elle n'est pas
  qualifiée comme modèle terrestre ou solveur SI. Un premier témoin à
  `1/440 m/unité` était incohérent avec cette recette ; son brut local est
  conservé, mais ses chiffres ne servent plus à qualifier le code actuel.
- Au plus 4 champs, 12 000 particules et 8 corps ; portée ≤ 1 m,
  adoucissement ≥ 0,005 m, pas ≤ 1/120 s. Masse nominale d'une particule :
  `1000 × (16 × 0,01)^3 = 4,096 kg` ; masse sphérique :
  `ratio × 1000 × 4π/3 × (rayon × 0,01)^3 kg`.
- L'impulsion et le travail prescrits sont accumulés sur 256 pas dans 188
  compartiments GPU par pas (un par workgroup de 64), puis sommés à la lecture
  explicite : pas d'entier atomique unique pour les 12 000 particules. La
  précision fixe est de 10⁻⁶ kg·m/s et 10⁻⁴ J **par contribution** ; les
  vitesses arbitrairement extrêmes ne sont pas qualifiées pour le journal du
  travail. Ces valeurs sont des forces **externes**, pas une conservation
  d'impulsion interne eau–corps ni un bilan d'énergie complet du solveur.

## Preuve Apple Metal-3 et atelier

Le [harnais GPU](../../../scripts/rf43-radial-gravity-gpu.mjs) compare le
shader à l'[oracle CPU](../../../src/next/scene-v2/gravity.ts), puis traverse
le runtime réel pendant 60 pas. Portly `tmp_e2285fcd`, code 0 ; brut local
ignoré `output/refonte-w1/rf43-radial-gravity-si-2026-10-11.json`, SHA-256
`7d60d417139a147d443fd4a9cfdd691c01862a6147ccada195f83f62df9ef56c`.

| Cas | Écart max de vitesse GPU/CPU | Impulsion externe x | Travail externe |
| --- | ---: | ---: | ---: |
| Répulseur, limité au bac | 4,35×10⁻⁷ unité/s | +1,954929 kg·m/s | +0,1920 J |
| Attracteur, actif hors bac | 4,54×10⁻⁷ unité/s | −2,308946 kg·m/s | −0,2195 J |

Le porteur au centre conserve 10 unités/s ; le porteur hors bac conserve
10 unités/s avec le champ limité au bac et passe à 6,4 unités/s lorsque
l'action extérieure est autorisée. La bille tenue conserve 5 unités/s.
Écart du journal face à la somme attendue ≤ 2,3×10⁻¹⁶ kg·m/s et nul à la
résolution du travail. Dans le bassin next, la sonde relève sur 60 pas
`[+8,387267 ; −42,470646 ; +0,485193] kg·m/s`, `+48,1229 J`, un déplacement
de bille `[+5,41 ; −60,37 ; +0,07]` unités et zéro erreur GPU/page. Ce
déplacement ne qualifie ni flottabilité ni échange réciproque eau–corps.

Le [parcours UI](../../../scripts/rf43-gravity-ui.mjs) en contexte isolé
vérifie création/édition, deux IDs distincts, suppression, rechargement du
`SceneDoc4`, repère de portée, lecture du journal après restauration, clavier
et toucher. Portly `tmp_86fe11ec`, code 0 ; brut local ignoré
`output/refonte-w1/rf43-gravity-ui-tabs-2026-10-11.json`, SHA-256
`d605be14d5da55a29213f5617b5bba1a45076ba4676f68a1ec8fea80827712a1`.
Portée projetée ~154 px sur bureau 1280×800 ; réglage tactile de 3,5 à
14 m/s² sur 390×844, sans débordement horizontal. Audit axe ciblé : zéro
violation WCAG A/AA ; zéro erreur page/console. [Capture bureau](../workshop/rf43-gravity-desktop-1280.png).

Le stockage utilise un document v4 validé avant écriture, avec échec explicite
si l'espace local est indisponible ou plein. Une scène illisible est conservée
jusqu'au choix « Remplacer la scène illisible » ; les modifications restent
utilisables en mémoire. Trois tests ciblés couvrent round-trip et refus sans
écriture. Les tests de projection, conversion et budget GPU sont également
automatisés. L0 final et L1 sont consignés dans le [journal W1](../journal/W1.md).

Restent ouverts : annulation/rétablissement, placement 3D direct et mesure de
latence geste→effet, sauvegarde/restauration du reste de la scène, import/export
et anciennes scènes, monde extérieur réellement simulé, forces internes et
bilan global. RF-14/20/23/43/44 et les portes G0/G-SOLVER restent ouverts.
