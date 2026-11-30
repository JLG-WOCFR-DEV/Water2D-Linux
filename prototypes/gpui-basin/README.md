# Bassin Water2D en Rust

Le prototype simule 6 600 particules dans un bassin fermé autour du canard en vinyle de Water2D. **Agiter** applique une impulsion locale avec la force choisie. **Plonger** place la caméra sous le canard. En pause, **Un pas** avance de deux sous-pas physiques et **Réinitialiser** restaure les particules en conservant la caméra. Un clic sélectionne le maillage sur un rayon direct. Un reflet ou une silhouette décalée par réfraction peut apparaître ailleurs que la zone cliquable.

L’interface GPUI Kit, la simulation et le rendu partagent leurs sources entre Linux et le navigateur. L’entrée Portly `Water2D/bassin-rust` sert `web/` sur le port 4498. Depuis un PC connecté au même réseau Tailscale, ouvrir le [prototype en HTTPS](https://omarchy.taila3c455.ts.net:8443/).

## Bouteille inclinable

Ouvrir **Bouteille** et appuyer sur **−15°** ou **+15°** pour incliner le récipient ouvert jusqu’à 150° de chaque côté. À forte inclinaison, le jet traverse le goulot puis frappe le bac. **Redresser** remet la bouteille debout. **Remplir à nouveau** restaure les 588 particules dans la bouteille verticale.

Le mode emploie les mêmes passes GPU de prédiction, voisinage, pression PBF, viscosité et vorticité que le bassin. Les contraintes de contact suivent le récipient en rotation. Une particule qui franchit le disque du goulot continue sous la gravité dans le bac. Une réponse approximative à l’impact produit les rebonds. La couleur dépend de l’épaisseur projetée des particules. Les petites gouttes restent limitées par leur taille et la résolution de la grille.

Le test natif GPU `bottle_pour_and_impact` et la recette Chromium `verify-bottle.mjs` suivent les identifiants qui quittent la bouteille, touchent le fond et remontent. La recette de fenêtre native `BASIN_BOTTLE_QA=/tmp/water-bottle ./verify-native.sh` vérifie aussi la présence d’eau rendue dans le bac.

## Cuve oscillante

Le bouton **Cuve oscillante** ouvre un bassin sans obstacle. Le moteur lui impose trois cycles de roulis autour de l’axe au milieu du fond, à 0,3542 Hz, avec une enveloppe progressive de 2° maximum. Il immobilise la cuve à 8,47 s et suit le mouvement libre de l’eau jusqu’à 12 s. **Pause**, **Reprendre**, **Rejouer** et **Retour au bassin** contrôlent l’expérience.

Dans la cuve sans obstacle, chaque particule répartit son volume sur une petite zone horizontale. La somme donne la profondeur locale. La contrainte de volume du solveur continue d’utiliser son enveloppe de particules d’origine. Cette reconstruction de la surface visible conserve les vagues longues et évite de relier une particule isolée en altitude au fond du bassin. Les hauteurs au-dessus du rebord sont redistribuées sur la surface disponible selon l’aire des mailles.

Le solveur utilise la pesanteur dans le repère tournant, les accélérations d’Euler, centrifuge et de Coriolis à chaque sous-pas de 1/120 s. Le bassin tourne aussi dans le rendu. Les tiges turquoise et orange marquent les sondes virtuelles à x = −1,76 et +1,76, z = 0. Elles échantillonnent les nœuds de la surface rendue à 20 Hz, y compris lors du rattrapage de plusieurs pas en une image. Le panneau affiche la variation depuis le niveau initial. Le second tracé utilise les mesures d’un laboratoire à la même fréquence nominale, avec sa propre échelle vidéo. [Source et traitement des mesures](data/README.md)

Les deux exécutables embarquent la même table de 1 440 accélérations et vitesses de roulis calculées aux milieux des pas. Les requêtes de lecture GPU remontent les deux hauteurs de façon asynchrone, sans interrompre le solveur.

Pour reproduire l’essai, construire les deux cibles, démarrer l’entrée Portly du prototype, puis utiliser la fonction `job` de la section de construction.

```sh
job 'mkdir -p /tmp/bassin-qa && BASIN_EVIDENCE=/tmp/bassin-qa BASIN_SLOSH_QA=1 ./verify-native.sh'
job 'BASIN_EVIDENCE=/tmp/bassin-qa SLOSH_NATIVE=/tmp/bassin-qa/tank-native.json CHROMIUM=/usr/bin/chromium BASIN_URL=https://omarchy.taila3c455.ts.net:8443/ node verify-slosh.mjs'
```

[Hauteurs des sondes sur les deux plateformes (CSV)](evidence/slosh/sondes.csv) · [Résultats de la vérification](evidence/slosh/verification.json) · [Fenêtre Linux](evidence/slosh/linux.png) · [Fenêtre Chromium](evidence/slosh/chromium.png)

## Simulation et optique

- Rust construit la scène et enchaîne les passes wgpu. Les noyaux WGSL exécutent la prédiction, la recherche de voisins sur grille, trois itérations de contraintes PBF et la mise à jour des vitesses avec viscosité XSPH, vorticité et cohésion. Le pas physique vaut 1/120 s. Pour garder l’interface interactive après une longue attente, la boucle rattrape au plus huit sous-pas par image.
- La collision utilise les six ellipsoïdes du canard fixe. Le rendu utilise les triangles du GLB d’origine et un BVH. Une grille de 81 × 57 hauteurs reconstruit la surface depuis les particules. Sous le canard, les hauteurs voisines prolongent la ligne d’eau dans les colonnes occupées par le solide. Cela permet au rayon venant du dessous de toucher le ventre avant de rencontrer la surface.
- Le rendu calcule la réflexion de Fresnel, la réfraction de Snell, la réflexion totale interne et l’atténuation de Beer sur la distance parcourue dans l’eau. Le suivi est borné à deux rencontres avec la surface. Les caustiques et les ombres sont approximées. Un champ de hauteurs représente une seule nappe par colonne. Les gouttes détachées, le déferlement, les corps flottants mobiles, les émissions et les autres solveurs de Water2D sont hors du périmètre de ce port.
- Sous Linux, la vue Vulkan utilise une fenêtre enfant X11 et fonctionne sous XWayland. Sur le web, le module WASM dessine dans un canvas WebGPU. GPUI et la scène utilisent chacun leur appareil GPU logique. Les particules, la surface et les pixels restent sur le GPU pendant l’usage normal.

## Construire et vérifier

Depuis ce dossier, utiliser Portly pour obtenir le code de sortie de chaque travail.

```sh
portly status
job() {
  id=$(portly temp "$1" --path "$PWD" --timeout 30m) || return
  portly wait "$id"
}

job 'cargo build --locked'
job 'cargo run --locked'
```

La construction web utilise nightly-2026-10-31 avec la cible wasm32-unknown-unknown et le CLI wasm-bindgen 0.2.127. Le script accepte les variables CARGO_TARGET_DIR et WASM_BINDGEN. Les dépendances GPUI Kit 0.11.0 et wgpu 30.0.1 sont épinglées dans Cargo.lock.

```sh
job 'rustup toolchain install nightly-2026-10-31 --profile minimal --target wasm32-unknown-unknown'
job 'cargo install wasm-bindgen-cli --version 0.2.127 --locked'
job './build-web.sh'
```

La recette ci-dessous utilise un dossier temporaire commun, un Chromium avec WebGPU matériel, Playwright du dépôt et le serveur Portly du prototype. La recette de fenêtre native nécessite Xwayland, xauth, xdotool, ImageMagick et Tesseract. Le premier test produit les références binaires au calme et après remous. Le navigateur enregistre ensuite trois vues de référence. Le test natif attend que la fenêtre X11 affiche les pixels correspondant à chacune de ces vues.

```sh
job 'mkdir -p /tmp/bassin-qa && BASIN_PHYSICS_REFERENCE=/tmp/bassin-qa/native-8.bin cargo test --locked --lib -- --include-ignored --nocapture'
job 'CHROMIUM=/usr/bin/chromium CHROMIUM_ARGS="[\"--ozone-platform=wayland\"]" BASIN_URL=https://omarchy.taila3c455.ts.net:8443/ BASIN_EVIDENCE=/tmp/bassin-qa BASIN_PHYSICS_REFERENCE=/tmp/bassin-qa/native-8.bin node verify-web.mjs'
job 'BASIN_EVIDENCE=/tmp/bassin-qa BASIN_WEB_FRAMES=/tmp/bassin-qa ./verify-native.sh'
```

Le test natif compare les calculs GPU à une référence indépendante en double précision, suit la propagation d’une impulsion et vérifie la répétabilité. Le test web lit sur demande les positions et les hauteurs après une séquence contrôlée. Il vérifie la pause, l’avance manuelle, le reset, le remous, la sélection et les trajets optiques au repos et après agitation. La parité des positions porte sur huit sous-pas, sur le même GPU. Le PC Windows nécessite encore une vérification sur son propre pilote.

## Résultats sur la GeForce GTX 1070

Le test natif Vulkan et Chromium WebGPU suivent le bassin au calme et après un remous pendant 600 sous-pas, soit cinq secondes simulées. Le volume occupé est mesuré en intégrant la profondeur de la surface sur la grille 81 × 57, avec déduction des intervalles immergés du maillage du canard. Le centre de masse des 6 600 particules est vérifié séparément. Les tests acceptent 0,5 % de variation de volume et 0,005 unité de déplacement vertical du centre aux points de mesure.

| Volume en unités du bassin au cube | Reset | Pas 600 au calme | Pas 600 après remous |
| --- | ---: | ---: | ---: |
| Natif avant correction | 6,49689 | 5,33772 | 5,33760 |
| Natif corrigé | 6,49689 | 6,49264 | 6,49273 |
| Chromium corrigé | 6,49689 | 6,49281 | 6,49301 |

Le contrôle GPU ajuste la dilatation verticale des particules en fonction du volume manquant. Une deuxième correction rapproche leur centre de masse du centre du volume reconstruit, en préservant le petit écart de discrétisation mesuré au reset. Les corrections respectent les contacts et alimentent les vitesses. La contrainte de pression locale agit en compression, le gradient de pression utilise une seule normalisation par la distance et la couche inférieure garde un demi-espacement au fond.

Après 600 sous-pas, la descente du centre au calme passe de 0,0657 à environ 0,0012 unité. Les écarts de volume sont mesurés aux checkpoints archivés pour un bassin fermé et un canard fixe. À huit sous-pas, l’écart maximal de position entre les deux plateformes est inférieur à 0,000002 unité, même après remous. Les contrôles de réfraction, de sélection et de comparaison des pixels de la fenêtre native avec Chromium passent également.

[Détail des mesures de volume](evidence/volume.json) · [Mesures et provenance](evidence/verification.json) · [Vue native Linux](evidence/linux.png) · [Vue sous-marine dans Chromium](evidence/underwater-web.png) · [Licence de la police IBM Plex Sans](web/OFL.txt)
