# K7 · « La mer qui s'allume » (24 décembre 2026)

![L'eau noire, le doigt, la suite proposée, le tourbillon](cuve-experience/parcours.jpg)

**La cuve lumineuse est la 42ᵉ expérience du catalogue, textes en français et en anglais, avec sa vignette.** En ligne
depuis le 25 décembre, avec l'accord de l'utilisateur.

## Le parcours

1. L'expérience s'ouvre sur l'eau noire : « L'eau dort dans le noir. Passez le doigt dedans. »
2. Le geste allume l'eau, qui revient au noir en quelques secondes.
3. Un second message propose le tourbillon. Un bouton le met en main ; il n'est montré qu'une fois par visite, et jamais à qui
   a déjà choisi un geste.

La scène porte elle-même la lueur (`world.glow: 'plankton'`), sans `?glow=1`. Si l'on remet le jour au menu Lumière, l'eau
redevient ordinaire ; « Nuit » la rallume. La cuve de jour (`cuve-ronde`) reste un pilote de développement.

## La qualité à l'ouverture

Règle de l'utilisateur : Légère quand la carte ne tient pas Standard, Standard sinon. Au chargement, le moteur chronomètre
seize quanta. Si l'eau ne peut pas tenir le temps réel, seule l'eau est refaite en Légère, pas l'image. Une qualité choisie
par le visiteur ou par l'adresse est toujours gardée, et la mesure n'est jamais enregistrée comme préférence.
Sur la GTX 1070, l'expérience s'ouvre en Légère.

Coût, sans cache du navigateur et sur une machine occupée : 11,7 s d'ouverture au lieu de 8,0 s en Légère directe.
« Recommencer » ne refait pas la mesure.

## Clignotement

Mesuré dans la qualité Légère en secouant l'eau deux fois par seconde (`scripts/flashes.mjs`, règle WCAG 2.3.1 : pas plus de
trois flashs par seconde sur un quart d'un champ de 341 × 256 pixels).

| | Tout l'écran | Champ de la norme |
| --- | ---: | ---: |
| Lueur ordinaire | 0 | 3 à 6,5 selon les passages |
| Variante adoucie | 0 | 0,5 |

La fiche interdit le clignotement de tout l'écran : il n'y en a pas. La norme, plus stricte, est dépassée par la lueur
ordinaire quand on secoue l'eau très fort. L'eau, elle, reste allumée ; ce qui change vite, c'est la vague claire qui passe
devant le fond noir. La variante adoucie est servie quand le système demande moins d'animations : lumière plus faible, qui
monte et descend lentement, sans étincelles.

**Essai écarté : la fatigue du plancton.** L'eau agitée longtemps pâlissait, puis se reposait. Même avec 80 % de lumière en
moins au bout d'une demi-seconde à une seconde, elle reste très claire : 3 à 3,5 flashs mesurés, contre 5 sans fatigue dans la
même série. Le gain ne vaut pas un changement d'aspect ; rien n'est gardé.

## Contrôles

`node scripts/glowing-sea-check.mjs --base=…` (environ une minute) : ouverture, invitation, geste, tourbillon, jour, qualité
gardée, clignotement, et lumière identique au bit près après un retour arrière en plein tourbillon.

Aussi verts : 1 086 tests, retour arrière, interface, pinceau, lumière, et les 42 expériences du paquet ouvertes et
rechargées par `artifact-check`. Seul `nextContracts.prop.test.ts` ne démarre pas : il lui manque `fast-check`, comme avant.

## Reste

- M4, téléphone et Safari non mesurés.
- « Verser » n'est pas proposé dans la cuve. L'eau ne ruisselle pas sur le verre (A5).
- Une composition n'a plus de lien de partage depuis le retrait du bouton : la fiche en parlait, il n'y a rien à faire.
