# Le canard sous le jet (8 décembre 2026)

Demande de l'utilisateur, après une démo de liquide sous Unity (un tuyau qu'on oriente sur un décor) : « essaie la petite
buse orientable avec le canard ». 38ᵉ expérience, tranche T6.

## Ce qui existait déjà

La buse orientable est celle du menu Forces (phase 10) : posée sur une paroi, visée en tirant depuis elle ou aux
flèches, trois débits (0,02, 0,05 et 0,1 L/s), sortie à 1,5 m/s. Une bonde au fond fait recirculer l'eau (pompe de la
fontaine, `pump.wgsl`) : le niveau ne monte pas et le jet ne s'arrête jamais. Il manquait une scène qui réunisse le
canard et le jet ; aucun code du moteur ni de l'interface n'a changé.

## La scène

- **Bac** : 32 × 24 × 20 cm, 7 cm d'eau (4,5 L), maille de 8,2 mm à 65 k. Le premier essai reprenait le bac du canard
  (60 × 40 cm, 43 L d'eau) : maille de 1,7 cm, une particule de 0,66 cm³, donc 75 particules par seconde à 0,05 L/s, un
  pointillé invisible. À 8,2 mm, le même débit fait 725 particules par seconde : un filet continu.
- **Canard** : celui de « Le canard » (sphère de 4 cm de rayon, 350 kg/m³, forme cuite), lâché à 2 cm à gauche du
  centre.
- **Buse** : sur la paroi gauche, 1 cm à l'intérieur du verre, à 15 cm de haut, au débit moyen. Inclinée de 9,6° vers le
  bas pour que la parabole à 1,5 m/s touche le canard (calcul dans le test). Elle se vise comme toute buse du menu Forces.
- **Bonde** : 3 × 3 cm au fond, à droite, à 5 cm des parois.
- **Matériau** : l'eau de la scène s'appelle `eau`. Avec l'identifiant `water` de la scène du canard, le solveur refuse
  le jet (« Unknown APIC material ») et la simulation s'arrête au chargement.

## Mesuré (GTX 1070, Vulkan, sans fenêtre, 65 k)

- 52 à 55 i/s pendant que le jet coule, aucune erreur de page.
- Le jet frappe le dos du canard dès la première seconde et le pousse d'environ 6 cm, puis le canard ressort du jet et
  dérive lentement dans le courant qu'il crée. Particules constantes (65 068) : la bonde rend bien ce que la buse verse.
- Viser en tirant depuis la buse fonctionne : le jet change de direction et continue de couler.
- Poussée attendue au débit moyen : ρQv = 998 × 5·10⁻⁵ × 1,5 ≈ 0,075 N (0,15 N au débit fort), pour un poids de 0,92 N.

## Le défi du coin (même jour)

« Le canard dans le coin » (`canard-jet-coin`) : le centre du canard dans le coin avant droit (x ≥ 7 cm, z ≥ 3 cm),
contour tiret sur l'eau en mode Défi (`RegionMark`, qui savait tracer la face d'une zone, trace aussi son dessus).
Objectif `body-in-region`, prévu par le moteur mais jamais servi : réussi ou pas, les trois étoiles d'un coup. Le test du
catalogue l'interdisait (« ne représente pas une difficulté progressive ») ; il est permis pour ce défi seul, demandé tel
quel. L'outil « saisir » est retiré de l'expérience : sinon on porte le canard dans le coin.

Qualifié sur la GTX 1070 (`scenario=challenges&scene=canard-jet`) : le protocole (buse déplacée au fond de la paroi
gauche, à 19 cm, débit fort, re-visée sur le canard toutes les 0,5 s) gagne à 1,5 s ; la scène seule, le débit fort
sans viser, le repos et l'ouverture ne gagnent pas.

Qualifié aussi sur le M4 (`c39394c6`, GPU au repos strict) : `full` gagne au tick 174 (1,45 s), deux fois au même
tick ; `natural`, `minimal`, `rest` et `opening` à zéro.

## No clip (même jour, toutes les expériences)

Demande de l'utilisateur : « passer au travers de l'aquarium et arriver dans l'eau ». Interrupteur « Traverser les
vitres (no clip) » du menu Vue (`ViewSpec.noclip`). La caméra garde son orbite, sans sol ni limite d'inclinaison ;
zoomer en deçà de 2 cm fait avancer la cible avec l'œil (3 cm par cran de molette), on traverse donc le verre puis la
surface. Le rendu sous l'eau est celui de la plongée (P6), qui ne dépend que de la position de l'œil. Couper l'option
ramène l'orbite quittée. Rien ne retient l'œil sous la table : c'est le principe.

## Non fait

Safari, téléphone réel. Cadence sur le M4 mesurée le 9 décembre ([O2](O2.md)) : 36,7 puis 30,9 i/s à DPR 1, 31,3 à
DPR 2, sous le budget de 50 i/s ; exception décidée par l'utilisateur le 9 décembre. La vignette a été prise sur la GTX 1070 (Linux, ffmpeg au lieu de `sips`),
à 1,6 s. Le no clip n'avance qu'au zoom (molette, pincement), pas au clavier. Rendu et intérêt : à juger par
l'utilisateur.
