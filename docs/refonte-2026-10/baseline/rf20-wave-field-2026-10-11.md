# RF-20 — période et bord du guide GPU avant correction

11 octobre 2026. [Harnais](../../../scripts/rf20-wave-field.mjs) exécuté sur le
serveur Water2D géré par Portly (`:4186`), avec `HeightfieldSurface3D` réel,
sans changer le moteur historique. [Brut local ignoré](../../../output/refonte-w1/rf20-wave-field/diagnostic.json),
SHA-256 `8841bfd035e1de9972ec74fe56e8d423d6e368b9b5b464e13f60a1f5385e5fd7` ;
Portly `tmp_fb462a14`, code 0. Apple Metal-3, zéro erreur GPU, page, console ou
réseau ; les empreintes du harnais et des sources sont dans le brut.

Le protocole injecte une hauteur initiale directement dans l'état du **guide**,
à vitesse initiale nulle. Pas d'eau particulaire, de piston, de corps ni de
force appliquée après l'initialisation. `dt = 1/120 s`, vitesse imposée
`42 unités héritées/s`, amortissement `0,85/s`, écrêtage de hauteur `±32`.
Les unités héritées ne sont pas calibrées en mètres. La profondeur et la
gravité ne sont pas des entrées de ce guide.

| Cas | Géométrie et échantillonnage | Résultat |
| --- | --- | --- |
| Mode propre du guide | Carré `[-44,44]²`, grille `128²`, hauteur initiale `sin(πu)sin(πv)`, 10 s, lecture tous les 0,1 s | Pics positifs au centre à 3,0 / 6,1 / 9,1 s ; périodes 3,1 et 3,0 s, moyenne 3,05 s. Référence continue amortie à bords de hauteur nulle : 3,0245 s, écart +0,84 %. |
| Retour du bord droit | Bosse gaussienne centrée en `(10,0)`, écart type 5 ; sonde `(25,0)` ; carré court `[-44,44]²` et témoin élargi `[-44,132]²`, même pas spatial `88/127` ; 2 s, lecture tous les 0,025 s | Avant 0,75 s, écart maximum court–témoin `3,93 × 10⁻⁵`. À 1,20 s, retour négatif de `−0,07326` ; trajet géométrique prévu par la vitesse du guide : 1,262 s. |
| Bord | Toutes les lectures des trois champs | Maximum absolu hauteur/vitesse au bord : 0, car les deux valeurs sont imposées à zéro par le shader. |

La référence de période décrit **l'équation du guide à bord fixe**, pas la
théorie d'une seiche en eau de profondeur donnée. Le retour inversé distingue
le bord de hauteur nulle d'une paroi imperméable à vitesse normale relative
nulle. La moyenne signée des hauteurs du mode passe de `0,39894` à
`−0,20949` puis tend vers zéro : c'est une observation du champ visuel,
**pas** une mesure du volume d'eau. Le témoin élargi conserve le même pas
spatial ; la comparaison s'arrête avant les retours de ses autres bords.

Ce relevé complète la [sonde PBF/immersion](rf20-preliminary-2026-10-11.md) et
la [sonde de commande du piston](../journal/W1.md#rf-20--commande-du-piston-observabilité-des-vagues-11-octobre-2026).
Il caractérise période et réflexion **du guide seulement**. RF-20 demande
encore les sept scènes complètes, profondeur/gravité, période du fluide,
réflexion à paroi physique, volume reconstruit, impulsions et travail du
piston, en unités et seuils figés. RF-23 devra faire émerger l'onde de l'état
physique retenu ; RF-31/33/34 devront en tirer la surface. `measurementStatus`
reste `preliminary`, `physicsVerdict` reste `not-assessed` ; aucune porte G0 ou
G-SOLVER n'est acquise.

Commande de reproduction, après `portly status` et sur une sortie neuve :

```sh
portly temp 'node scripts/rf20-wave-field.mjs --base http://127.0.0.1:4186 --output output/refonte-w1/rf20-wave-field/diagnostic-next.json' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```
