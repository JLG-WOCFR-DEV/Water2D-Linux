# Phase 10 — Jouer avec les forces (brief)

19 octobre 2026 au soir. Demande de l'utilisateur : « des options où on peut jouer avec la gravité (type boule d'eau
avec gravité au centre), machine à vagues, jet d'eau, etc. ». Claude Opus code l'interface et le rendu ; Codex le
moteur quand une capacité manque ; Claude Fable orchestre, revoit et fusionne ; l'utilisateur tranche sur une page de
captures. Règles : [cadre v4](agents/CADRE.md), `AGENTS.md`.

## Ce qui existe déjà dans le moteur (API 8, `src/next/liquid/api.ts`)

| Force | Capacité | Appel | Limites |
| --- | --- | --- | --- |
| Gravité, n'importe quelle direction, y compris nulle | `gravity-vector` | `setGravity([x, y, z])` | ≤ 100 m/s² |
| Attracteur / répulseur (boule d'eau de « Planète d'eau ») | `gravity-fields` | `setFields([{ kind, centerMetres, rangeMetres, softeningMetres, maxAccelerationMPerSecond2, … }])` | 4 champs, portée 2–50 cm, 0–30 m/s² |
| Secousse du bac (vagues par ballottement, Faraday en vertical) | `shake` | `setShake({ axis: 'x' \| 'y', amplitudeMetres, frequencyHz })` | 0–2 cm, 0,2–20 Hz |
| Rotation du bac (seau de Newton) | `rotation` | `setRotation(rad/s)` | ± 2π rad/s |
| Jet dirigé (buse de Colladon) | `pour`, `overflow` | `pour({ materialId, positionMetres, rateLitresPerSecond, velocityMPerSecond })` | **un seul émetteur à la fois**, 0,01–0,5 L/s, vitesse ≤ 4 m/s, disque dans le bac |
| Impulsion locale (geste d'agitation) | — | `command({ kind: 'impulse', … })` | 16 par quantum |

Tout cela est journalisé par le rembobinage et se rejoue au bit près (P8).

## Ce que la phase ajoute

### Opus — interface et rendu (`src/next/ui/**`, `src/next/render/**`, textes)

Dans **l'atelier libre** (première entrée du tiroir, scène du bac de 44 cm) et, quand la scène s'y prête, dans les
expériences, un menu **« Forces »** dans la barre courte, sans mode : chaque force est un bouton bascule avec un
réglage visible quand elle est active. Pas de panneau de paramètres : deux réglages au plus par force, en unités lues
par un enfant (« fort / moyen / doux », degrés, litres par seconde).

1. **Gravité libre** : un cadran (disque) qui donne la direction de la gravité par glissement, trois forces (Terre,
   Lune, nulle), et l'option **« au centre »** : gravité nulle + un attracteur au centre du bac (`setFields`, portée
   le demi-bac, 9,81 m/s² au plus, adoucissement 3 cm) — l'eau se met en boule, les objets tombent vers elle. Le bac
   se dessine toujours dans son repère ; en gravité au centre, cacher la surface « haute » n'a pas de sens : le rendu
   trace le volume comme pour Planète d'eau. Raccourci : glisser le cadran en continu doit rester fluide (une commande
   par image au plus, dernière valeur gagnante).
2. **Machine à vagues** : un bouton « Vagues » avec fréquence (3 crans, calés sur les modes du bac : `sloshFrequencyHz`
   déjà exporté par `LiquidWorkshop.ts`) et amplitude (3 crans). Mise en œuvre immédiate sur `setShake` axe x ;
   quand Codex livre le **batteur** (ci-dessous), le même bouton le pilote et le batteur se dessine sur la paroi
   gauche (plaque en acrylique rastérisée comme le robinet, `render/core/tap/`).
3. **Jet d'eau** : un bouton « Jet » qui pose une buse sur la paroi par un glisser-déposer depuis le plateau (comme
   les objets), orientée par un second glisser (direction = de la buse vers le doigt), débit en 3 crans
   (0,02 / 0,05 / 0,1 L/s), liquide de la scène. Buse dessinée (petit cylindre chromé, même chaîne que le robinet) et
   lumière guidée déjà en place (P8). Tant que le moteur n'accepte qu'un émetteur, poser une deuxième buse remplace
   la première avec un message ; quand Codex livre les émetteurs multiples, jusqu'à quatre.
4. **Rotation** et **secousse verticale** restent dans leurs menus actuels ; le menu Forces les cite pour qu'on
   les trouve (un seul endroit pour « faire bouger l'eau »).
5. Trois **nouvelles vignettes d'atelier** dans le tiroir, sous « Toutes les expériences » : « Boule d'eau »,
   « Machine à vagues », « Jet libre » — des réglages de l'atelier libre, pas des scènes nouvelles (pas de JSON).
6. Textes FR/EN dans `ui/copy`, aide d'une ligne par force, tests Vitest des modèles purs (cadran → vecteur,
   crans → `ShakeSpec`, buse → `PourRequest`), captures regardées, page de revue `docs/refonte-2026-10/revue/`.

Contraintes : rien n'est lancé en direct (Portly, `portly temp`), aucun ajout npm, `npm run verify` vert, journal
`docs/refonte-2026-10/journal/P10.md`, commits en français, jamais de force push, `.impeccable/` jamais indexé.
Le GPU est partagé avec Codex (phase 9 en cours) : captures et smokes après un relevé d'occupation, verrou respecté.

### Codex — moteur (après la phase 9, ou en parallèle si Fable le décide)

- **Batteur de vagues** (`wave-maker`) : paroi gauche mobile (piston ou volet) en cellules coupées, sinusoïdal,
  amplitude ≤ 3 cm, 0,2–3 Hz, journalisé pour le rembobinage ; banc : hauteur de vague mesurée contre la théorie
  linéaire du batteur à piston (Dean & Dalrymple 1991, chap. 6) à ± 15 % pour kh < 1.
- **Émetteurs multiples** : jusqu'à quatre `pour` simultanés, `status().jets[]`, réserve partagée ; identité au bit
  près pour un seul émetteur.
- **Attracteur mobile** : un champ dont le centre suit le doigt (déjà possible par `setFields` répété ; vérifier le
  coût et la stabilité à 60 commandes par seconde, sinon une commande `moveField`).

## Critère de fin

Dans l'atelier libre, sans lire une notice : mettre l'eau en boule au centre et y lancer une balle ; faire une vague
réglable ; poser un jet et le diriger. Page de captures pour l'utilisateur ; rembobinage toujours au bit près.
