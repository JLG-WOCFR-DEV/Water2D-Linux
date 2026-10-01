# G29-1 — Vérification du bundle après AQ25-7d

29 septembre 2026. **Parcours exécuté** sur le workspace local, code applicatif en lecture seule. [Protocole](protocole.md). Aucun correctif, aucun commit, G29-2 non lancé.

## Résultat

| Scénario | Statut | Observé |
| --- | --- | --- |
| 1 — Trois modes produit | **PASS** | Bassin 3D, Eau 2D, Eau + objets, chacun après retour à l’accueil. Rendu visible, Pause utilisable, console sans erreur. |
| 2 — Bascules de rendu en pause | **PASS** | Hybride → SSFR → heightfield → billboards → hybride. Caméra, canard, 3 000 particules, temps et trois réglages de reconstruction conservés. Reprise confirmée. |
| 3 — PNG, resize, 3D → 2D → 3D | **PASS** | PNG 1280×720 décodé et identique au téléchargement. Boîte CSS 980×660. Reprise, puis les deux changements de mode. |
| 4 — Population au-dessus de la capacité | **PASS** | Demande 12 100, libellé 12 100, capacité 12 000 → 12 288, eau réinitialisée par le contrôle. Reset graphique conserve ce compte. |
| 5 — Statut et focus | **PASS** | Après le premier tick, statut « Fluidité ». Tab depuis le sélecteur donne le focus à la case automatique, à 320×568 et à 1280×720. |
| `setHeadless` | **NOT RUN** | Hors du bouton Capturer. Aucune page diagnostic ouverte. |
| Refus de resize par saturation GPU | **NOT RUN** | Laissé aux tests logiciels. GPU non saturé. |

Aucun défaut UI retenu pour G29-3. Aucun défaut moteur reproduit à remettre à Astra/Sol.

## Validation CPU

Portly `tmp_7809a7dc`, exit 0, 30 s. `npm run lint && npm run build && npm test -- --maxWorkers=1`.

Lint sans erreur. Build Vite 8.3.0, 1966 modules, 167 ms. Avertissement préexistant : le chunk 3D dépasse 500 kB ; seuil inchangé. **937 tests / 129 fichiers**, 25,22 s, exit 0.

HEAD git au relevé : `5592d99860740316452a19cdb8c7a524a9b10ad6`. Le bundle servi est celui reconstruit ci-dessous, pas HEAD seul.

| Fichier | Octets | SHA-256 |
| --- | --- | --- |
| `dist/index.html` | 78 466 | `a864f8ce38bcf4becc202fccdbee8997bed654d7a277bc90bc4f1c273ac851e0` |
| `dist/assets/index-CBLDkeFm.js` | 69 219 | `c68f9bf350215705bbeb7da1b7c58ed5e364634ca0badf42762eec581146714e` |
| `dist/assets/main3d-bXqn-6ks.js` | 504 203 | `52208023e025bae033733b500b8a290bca0ceb7b14497c8eb2aca6828226b252` |
| `dist/assets/main-ColzcMIN.js` | 211 128 | `ae780e9fa26e124644babeac7f5bba83d852ce6a35d6a3dc68f796e270dc1a46` |
| `dist/assets/sceneLibraryBar-Dx6vvwrl.js` | 69 096 | `915d6354060334971d45b07267e45f9f16fbdaa4134b8864e36caa580e4fcf67` |

L’entrée HTML ne référence que `index-CBLDkeFm.js`. Les trois autres fichiers sont les chunks émis par ce build.

## Navigateur

Preview Portly `tmp_ad69e9c3`, `http://127.0.0.1:4319`, arrêté ensuite. Parcours `tmp_4e000880`, exit 0. Complément de statut et de resize `tmp_5ef646ae`, exit 0.

Chromium Playwright **153.0.8010.12**, fenêtré, `--enable-unsafe-webgpu`. Contextes neufs, stockage vide, une page à la fois, DPR 1.

Adaptateur lu via `__gpuAdapter.info` : vendor `apple`, architecture `metal-3`. `device` et `description` sont vides. Ce n’est pas une qualification d’une autre famille GPU.

`scripts/navigation-smoke.mjs` et `scripts/production-lifecycle-smoke.mjs` ont été lus. Ils ne couvrent pas cet ordre ni le PNG utilisateur. Le script de lifecycle détruit le device. Ils n’ont pas été lancés.

## Scénarios

### 1 — Modes produit

Menu d’accueil, puis `#boot3d`, Accueil, `#boot2d`, Accueil, `#bootflex`.

| Mode | Frames | Particules | Bitmap au 2e frame | Pause |
| --- | --- | --- | --- | --- |
| Bassin 3D, hybride | 2 | 6 000 | 640×360, CSS 1280×720 | clic → en pause |
| Eau 2D | 2 | 1 920 | 1280×720 | clic → en pause |
| Eau + objets, hybride | 2 | 6 000 | 640×360, CSS 1280×720 | clic → en pause |

Captures : [bassin](captures/s1-bassin-3d.png), [2D](captures/s1-eau-2d.png), [objets](captures/s1-eau-objets.png). Bac, eau et canard visibles en 3D ; coupe d’eau visible en 2D. Aucune erreur page, console ou requête.

### 2 — Transitions

URL `/?mode=3d&preset=low`. Pause stable à 0,183 s, 3 000 particules, capacité 12 000, un canard, orbite. En Laboratoire, lissage d’épaisseur porté à 2. Rayon 1 et plafond 16 px inchangés.

Chaque bascule a `sameSimulation`, `sameParticleBuffer` et `countConserved`. Écarts de yaw, pitch, œil et position du canard : 0. Le temps reste 0,183 s. Retour hybride, puis reprise jusqu’à 0,267 s.

Captures : [SSFR](captures/s2-ssfr.png), [heightfield](captures/s2-heightfield.png), [billboards](captures/s2-billboard.png), [hybride](captures/s2-hybrid.png). Le sélecteur affiche le renderer demandé. Les billboards montrent le nuage de particules ; le heightfield montre la nappe et le canard.

### 3 — Capture et modes

Même session, remise en pause, clic sur Capturer.

- Statut : « Image PNG enregistrée. 1280×720. »
- Fichier décodé dans la page : 1280×720, 662 796 octets, 57 600 échantillons opaques, luminance 33 à 255.
- [PNG archivé](captures/s3-capture-utilisateur.png) et [téléchargement](captures/s3-telechargement.png) : même SHA-256 `911ae3786b9f45aafda6b221134230f910e5dba99b675ae3f9e7ee65fe55d41a`.
- Le toast n’est pas la preuve du contenu. L’image montre le bac, le robinet, l’eau et le canard, sans chrome.

Viewport passé à 980×660. Boîte CSS du canvas : 980×660. L’échantillon pris encore en pause voyait un bitmap 1024×576, taille Fluidité de la session 1280. Reprise : temps 0,300 s → 0,383 s. [Après reprise](captures/s3-apres-reprise.png).

Puis 2D ([capture](captures/s3-mode-2d.png), 720 particules, bitmap 352×237) et retour Bassin 3D ([capture](captures/s3-retour-3d.png), 3 000 particules, bitmap 784×528, CSS 980×660, simulation en cours).

Le complément `tmp_5ef646ae`, session en marche, confirme le bitmap : 1024×576 à 1280×720, puis 784×528 à 980×660. [Détail](complement.json).

### 4 — Population

Nouveau contexte, même URL. `__gpuHealth.capacity` vaut 12 000 ; le curseur monte plus haut. Demande UI : 12 100, soit la capacité plus un pas de 100.

| | Capacité | Particules | Preset |
| --- | --- | --- | --- |
| Avant | 12 000 | 3 000 | low |
| Après relâchement | 12 288 | 12 100 | low |
| Après Réinit. graphique | 12 288 | 12 100 | med |

Libellé du curseur : `12100`. HUD : « Capacité GPU 12 288 — état rebindi, eau réinitialisée à 12 100 ». Le temps avance ensuite. [Capture](captures/s4-population.png).

Le contrôle appelle la croissance puis un nouveau `spawn`. L’eau affichée est donc réinitialisée. La copie interne des buffers pendant `growCapacity` n’a pas été mesurée, et une capture ne la mesure pas. Le reset graphique ramène la qualité demandée à Équilibré et laisse la population.

### 5 — Qualité

Le premier relevé, fait dès l’ouverture, lisait encore la phrase initiale « Qualité demandée appliquée » : `publishQuality` est publié sur le tick d’environ 500 ms. Ce n’est pas l’état stabilisé.

Le complément, 1,2 s après le premier frame, lit **Fluidité**, détail masqué, preset `low`. Les deux captures du parcours montrent le sélecteur sur Fluidité et le focus sur la case :

- [320×568](captures/s5-320.png) : `activeElement` = `o_auto`
- [1280×720](captures/s5-1280.png) : même focus

`aria-describedby` des deux contrôles vaut `qualityHelp`. Aucune erreur console. La cadence cible est affichée en 3D parce que `main3d` retire `hidden` de `lab_fps` ; le mode 2D le laisse masqué. Comportement déjà dans le code, pas un écart de ce parcours.

## Limites

- `setHeadless` n’a pas été exercé. Le PNG utilisateur passe par `#o_capturePng`.
- Pas d’OOM matériel, pas de perte de device, pas de p95, pas de seconde famille GPU.
- Les plafonds 384/768 Mio ne sont pas mesurés depuis l’écran. Le scénario 4 observe le contrôle de population, pas la conservation des buffers.
- Les runners historiques n’ont pas été rejoués.
- Le bitmap 3D du scénario 1 est celui du deuxième frame, avant que la session Fluidité des scénarios suivants se stabilise à 1024×576.

## Fichiers de cette remise

`docs/reviews/2026-09-29-grok-g1/` : protocole, parcours, complément, résultats, captures. Aucun fichier applicatif modifié.

## Suite

G29-2 est le prochain lot débloqué par cette vérification. Il n’est pas lancé ici. G29-3 n’a pas de défaut confirmé. G29-4, G29-5 et G29-6 restent bloqués par leurs API.
