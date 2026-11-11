# Fontaine à vasques et pompe de recirculation

Date : 11 novembre 2026. Claude (Fable 5.2), branche `claude/fontaine-vasques` partie de `refonte/v2` à `a49daa5`.
Décision de l'utilisateur : « Oui, lance-la » (la fontaine à vasques, bonde de recirculation comprise, D2 du
[plan du 10 novembre](../plan-2026-11-10.md)). Idée : la fontaine murale rejouée par la démo Alembic de mjurczyk
(X, 11 novembre 2026), ici simulée en direct. Apple M4 / Metal, Chromium de Playwright ; machine chargée par d'autres
projets : **aucune cadence mesurée**.

## Ce qui est livré

- **Expérience « Fontaine à vasques »** (groupe Écoulements, 34ᵉ) : bac de 30,2 × 25,9 × 22,3 cm, un bec sur la paroi
  du fond verse 0,1 L/s (le pas « Fort » du menu Forces) dans une vasque haute (7,2 × 5,8 cm), qui déborde par sa lèvre
  dans une vasque basse (10,1 × 12,2 cm), qui déborde dans le bassin (3,84 cm d'eau). Une bonde au fond du bassin
  alimente le bec. Menu Forces : débit du bec, jusqu'à trois autres buses, toutes alimentées par la bonde.
- **Pompe de recirculation** ([`pump.wgsl`](../../../src/next/liquid/apic/pump.wgsl)) : dans une scène qui déclare une
  bonde (`drains`, champ déjà présent dans le format de scène v4, sans usage jusqu'ici), les buses ne puisent plus dans
  la réserve. À chaque tick, les premières particules trouvées dans la bonde (dans l'ordre des particules, à hauteur du
  débit quantifié de chaque buse) repartent du bec. **Aucune particule n'est créée ni garée** : la population est
  constante, il n'y a plus de réserve à vider.
  - Déterminisme : le choix est un rang, construit par un balayage à ordre fixe (par paquet de 64 particules, puis une
    seule invocation sur les paquets). Ni atomique, ni réduction flottante ; chaque particule n'est écrite que par son
    paquet (invariant 4).
  - Une bonde qui manque d'eau donne moins : la pompe se désamorce, rien n'est rattrapé plus tard.
  - Les scènes sans bonde gardent la réserve et le code d'avant.
- **Huit boîtes fixes** au lieu de quatre (solveur et rendu) : les deux vasques en demandent quatre chacune (un fond, deux
  côtés, une lèvre ; la paroi du bac ferme l'arrière).

## Trois choses qu'il a fallu pour que l'eau garde son volume

Premier essai, réglages du produit et géométrie posée au centimètre : le nombre de particules restait constant mais
**l'eau perdait son volume**. À 20 s, la vasque haute contenait 2,34 L de particules pour une cavité de 0,154 L, le
bassin était vide et la pompe à sec.

1. **APIC pur** (`flipRatio` 0, décidé dans `ApicSim3d.create` pour toute scène à bonde) : avec la part FLIP du produit
   (0,7), une particule du jet garde sa vitesse en entrant dans la vasque et s'y enfonce au lieu de suivre le champ à
   divergence nulle de la grille.
2. **Correction de l'excès de densité près des boîtes** (`CORRECT_DENSITY_AT_FIXED`, constante de spécialisation, à 1
   seulement pour une scène à bonde) : la correction de densité (S4) s'arrêtait à deux mailles de toute boîte fixe
   (P18), donc presque partout dans des vasques de dix mailles. Près d'une boîte, seul l'excès est corrigé.
3. **Géométrie calée sur la grille.** Avec 1 et 2 il restait une « bosse » : la vasque basse gonflait de 0,35 à 0,68 L
   puis se vidait d'un coup, toutes les dix secondes. Le recensement par maille a montré un piège ponctuel : **une
   seule maille contenait jusqu'à 6 259 particules** (8 au repos), dans un coin au ras du fond. Ce fond tombait à
   2 mm sous un plan de grille : la maille coupée n'était ouverte qu'à 29 %, les particules y entraient et n'en
   sortaient plus. La scène est donc dessinée sur la grille du palier 65 k : maille de 7,2 mm (la profondeur du bassin
   est le paramètre qui donne exactement ce pas), chaque face de boîte à 0,2 mm au-delà d'un plan de maille, parois et
   fonds de deux mailles. Après : au plus 28 particules par maille, plus de bosse.

**Ablation sur la géométrie calée** (sonde de 36 s) : sans APIC pur, le bassin perd 0,2 L et l'eau « ailleurs » monte
de 0,21 à 0,36 L ; sans la correction près des boîtes, le bassin perd 0,15 L et des mailles montent à 280 particules ;
sans les deux, le bassin est vide à 26 s et la pompe à sec. Les deux réglages sont donc gardés.

Essai écarté : normaliser la somme du noyau par la part ouverte des mailles voisines (l'accumulation a doublé — la
réflexion des particules sur les boîtes compense déjà la troncature).

Plage et Île (boîtes fixes, sans bonde) gardent les comportements d'origine.

## Contrôle de la pompe

`apicCheck.html?scenario=pump` ([`pumpCheck.ts`](../../../src/next/dev/pumpCheck.ts)), 65 k (66 301 particules,
dx = 7,2 mm), 40 s simulées : **réussi**.

| Critère | Résultat |
| --- | --- |
| Population | 66 301 du début à la fin ; aucune particule hors du bac, non finie ou à plus de 2 mm dans une boîte |
| Pompe | jamais à sec : 42 866 particules demandées à 20 s, 42 866 déplacées |
| Déterminisme | deux exécutions (lots de 10 et de 7 quanta) : mêmes empreintes après 600 ticks |
| Rembobinage | 5 s en arrière puis rejeu : état identique au bit près (tampon de particules complet compris) |
| Régime établi, 20 s → 40 s | bassin 2,387 → 2,381 L (−0,25 %) ; vasque basse 0,487 → 0,487 L (+0,01 %) ; vasque haute 0,163 → 0,162 L (−0,34 %) |
| Remplissage des cavités à 40 s | haute 0,90 ; basse 0,91 (2 = seuil d'échec) |

Au repos initial : bassin 2,619 L, vasques 0,355 et 0,119 L ; en marche, environ 0,06 L est en vol.

## Scènes existantes : identité

`refonte/v2` à `a49daa5` contre cette branche, mêmes machine et navigateur :

- `npm run liquid:suite` : mêmes empreintes de déterminisme (`a833ec79…` sans objet, avec objets aussi), **aucune valeur
  différente** hors temps par quantum.
- `fixed-equivalence` (solveur archivé de `refonte/v2` à côté de l'actuel, `scripts/reference-source.mjs`) : **identique
  au bit près** sur les sept tampons (`full` `a124815e…`).
- Première image (`load-bench --capture`, build de production) d'Île, Plage, Le bac au repos et Le canard : mêmes
  SHA-256 avant et après (le rendu passe de 4 à 8 boîtes dans son uniforme).

Un défaut trouvé par ces contrôles et corrigé avant la fin : la table des boîtes, passée de 336 à 656 octets, ne
tenait plus dans le tampon de substitution des scènes sans boîte (512 octets) ; leurs groupes de liaison étaient
refusés et la suite échouait. Elles ont maintenant un tampon de substitution de la bonne taille.

## Limites, dites telles quelles

- **Finesse** : sur chaque lèvre la lame fait moins d'une maille (5 à 6 mm pour 7,2) ; elle est épaisse et se défait en
  paquets, loin de la lame lisse de la démo précalculée.
- **Géométrie liée au palier** : la scène n'est juste que sur la grille de 65 k. Une boîte déplacée hors des plans de
  maille peut recréer le piège du point 3 ; le solveur n'a pas de garde contre les mailles coupées presque pleines.
- **Formes** : des boîtes, donc des vasques carrées en bois (le rendu des boîtes fixes d'Île). Une vasque ronde
  demanderait des obstacles de forme libre (P18 : 2 à 4 jours de moteur).
- **Qualité légère** : refusée pour cette expérience (parois de 1,48 cm : deux mailles à 65 k, pas à 32 k).
- **Débit** : essayé aussi à 0,15 L/s (même tenue) ; 0,1 L/s retenu parce que c'est le pas « Fort » du menu.
- **B6** : Fontaine de Colladon et Fontaines croisées n'ont pas de bonde et s'arrêtent toujours quand leur réserve est
  vide (bulle « Réservoir vide » d'A5). Les passer à la pompe demande de l'eau au départ et de refaire leurs bancs
  (portée du jet, rencontre au centre) et le défi de Fontaines croisées : non fait ici.
- **Cadence** : non mesurée (GPU occupé). Lu sous charge : 41 s simulées en 89 s. Ce sera une scène lente de plus.
- Les compteurs de la pompe (`readPump`) sont des diagnostics hors état : un rejeu les compte deux fois.

## Vérifications

- `npm run verify` via Portly : vert (102 fichiers, **795 tests**, build sans avertissement). Nouveau
  `tests/nextFontaine.test.ts` (rangs de la pompe, réserve intacte, huit boîtes, eau hors des boîtes, palier 65 k).
- `liquid-smoke` : Fontaine à vasques, Île, Plage, Fontaines croisées, Colladon, Le bac au repos : 6 / 6 OK.
- Captures regardées à 3, 12 et 30 s simulées : bec, deux vasques qui débordent, nappe sur le bassin, pas de bosse.
- Vignette capturée à 8 s ; vue de départ presque de face (`views.ts`).
- Acceptation visuelle : à l'utilisateur.
