# RF-13 — comparaison d'images, incrément CPU

13 octobre 2026. [Outil](../../scripts/next-image-compare.mjs),
[calcul des métriques](../../scripts/next-image-compare-core.mjs) et
[manifeste historique](baseline/rf13-historical-image-goldens.json).

Chaque scène du manifeste nomme une référence PNG, son SHA-256, une clé
d'appareil et, si connue, la version exacte de Chromium utilisée pour décoder. Le candidat porte le même identifiant dans le dossier fourni.
Une scène peut déclarer un masque PNG et son SHA-256, un fond RGB pour la
composition alpha, puis ses tolérances propres. Toute image doit avoir les
mêmes dimensions ; il n'y a ni redimensionnement ni réalignement implicite.
Le masque retient les pixels blancs opaques. Un masque vide ou une référence
modifiée donne `unassessed`.

Le calcul CPU applique une SSIM locale par blocs de 8×8 sur la luminance
linéaire, puis une distance euclidienne en OKLab : moyenne, p95 et proportion
de pixels dépassant le seuil de changement. La SSIM et les distances ne
mesurent pas la conformité physique de l'eau ; le choix des masques et
tolérances doit être fixé **avant** la capture évaluée. Sans tolérance
approuvée, la scène et le rapport restent `unassessed`. `--gate` renvoie un
code non nul pour `fail` ou `unassessed` ; sans ce drapeau, le rapport est
informatif. Les goldens de deux appareils ne sont pas interchangeables.

```sh
node scripts/next-image-compare.mjs \
  --manifest docs/refonte-2026-10/baseline/rf13-historical-image-goldens.json \
  --candidates docs/refonte-2026-10/baseline/images \
  --device apple-m4-metal-rf03-historical \
  --output output/refonte-w1/rf13-historical-image-self-replay.json
```

Le rejeu Portly `tmp_f41a279a` lit les **11** captures disponibles de RF-03,
vérifie leurs empreintes et retrouve 11 distances moyennes nulles ; statut
`unassessed` faute de tolérances. Brut local ignoré SHA-256
`1790f1c150f791cd1a1249f4fb1a4c937113a25278d976fdeb55fabffc734501`.
Le même rejeu avec `--gate` (`tmp_e6fbf227`) sort 1, refus attendu.
Aucune référence historique n'a été changée. Ce test démontre le décodage
et le calcul, pas la répétabilité, la fidélité visuelle, la qualification
RF-03, G-RENDER ou G0.

RF-13 reste ouvert : le runner WGSL et l'export réel des profils RF-12
manquent ; la douzième scène et les tolérances par scène/appareil doivent
être décidées et évaluées contre de nouveaux candidats distincts.
