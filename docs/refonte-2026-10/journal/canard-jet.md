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

## Non fait

Cadence sur le M4, Safari, téléphone réel. La vignette a été prise sur la GTX 1070 (Linux, ffmpeg au lieu de `sips`),
à 1,6 s. Défi éventuel (« amener le canard dans un coin avec le jet ») : non commencé. Rendu et intérêt : à juger par
l'utilisateur.
