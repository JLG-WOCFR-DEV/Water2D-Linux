# La cuve lumineuse : de l'eau qui s'allume quand elle bouge

Fiches K0 à K8, 23 décembre 2026. Proposition demandée par l'utilisateur. Rien n'est codé ni mesuré. Les seuils
marqués « cible » et les noms de modules nouveaux sont à confirmer. L'accueil et la version publiée ne changent pas.

**Résultat à montrer.** La nuit, une cuve de verre ronde est posée sur la paillasse, remplie d'une eau bleu sombre. On
passe le doigt : un sillage turquoise s'allume sous la surface, puis s'éteint. On appuie au centre : une colonne d'eau
jaillit, brillante, retombe et laisse un nuage de lumière. On appuie plus fort : l'eau passe le bord, coule sur le verre et
s'étale sur la table. Une fois calme, l'eau redevient noire.

**Référence.** Red Lotus Studio,
[Splashing Glowing Vortex : Interactive Fluid Simulation in UE5 3D Physics Lab](https://youtu.be/jJFPIuu9tuo),
YouTube, 11 décembre 2026, 25 s, vue image par image le 23 décembre. On en reprend le phénomène, pas l'interface, le nom
ni le décor. Tout reste en WebGPU dans le navigateur, avec le solveur APIC du projet.

## Ce que montre la vidéo, et où nous en sommes

| Dans la vidéo ou sa description | Déjà dans Water2D | Ce qui manque |
| --- | --- | --- |
| Eau sombre qui s'éclaire là où elle bouge, puis s'éteint | La vitesse de l'eau est déjà dans la texture lue par le rendu (`fluidVelocity`), avec l'absorption et le bloom | L'émission le long du rayon (K1) et sa durée (K2) |
| Pinceau : pousser, jaillir, tourbillonner, attirer | `applyImpulses`, 16 impulsions par quantum, journalisées pour le retour arrière. Une seule forme : une poussée uniforme | Trois formes de plus et leur commande (K3) |
| Cuve de verre ronde, ouverte, à fond épais | Boîtes fixes et bocal sphérique fermé. Le cylindre ouvert est décrit en E5, non commencé | La paroi et son optique (K4) |
| L'eau passe le bord, ruisselle et s'étale | Pilote `aquarium-table` : dépôt sur le plateau et vols jusqu'au bois faits (A1, A2). L'étalement est la suite (A3) | Le raccord à une paroi ronde (K5) |
| Tuiles creuses, multigrille, physique et image à des rythmes différents | Multigrille en place. Les tuiles sur `redistance` n'ont rien gagné au total (+1,6 à +6,2 % par quantum, [N5](journal/n5-compute-reduction-2026-12.md)) | Une optimisation choisie après mesure (K6) |
| Tubes, serpentins et jonctions en verre, absorption spectrale | Huit boîtes fixes au plus, absorption en trois couleurs | Cycle ultérieur (K8) |

La machine et le nombre de particules de la vidéo ne sont pas connus. Aucune comparaison de vitesse n'est donc possible.

## Deux décisions de conception

**Une raison physique à la lumière.** Certains planctons marins (dinoflagellés) émettent un éclair quand l'eau les
cisaille : c'est la mer phosphorescente. L'expérience s'appellerait « La mer qui s'allume » plutôt que « eau fluo ». Le
seuil mesuré va de 0,02 à 0,3 N/m² selon l'espèce (Latz, Nauen et Rohr,
[Bioluminescence response of four species of dinoflagellates to fully developed pipe flow](https://www.researchgate.net/publication/249282173_Bioluminescence_response_of_four_species_of_dinoflagellates_to_fully_developed_pipe_flow),
résultat lu dans un résumé de recherche le 23 décembre 2026 ; relire l'article avant d'écrire une constante).
Dans de l'eau, 0,3 N/m² demande un gradient d'environ 300 s⁻¹. Un écart de 0,3 m/s sur une maille de 6,3 mm n'en donne que
50. La grille ne voit donc pas le vrai cisaillement : notre déclencheur est un **réglage visuel**, et le texte de
l'expérience doit le dire.

**La lumière ne touche jamais l'eau.** L'excitation ne modifie ni force, ni masse, ni pression. Critère vérifiable à chaque
fiche : à geste égal, l'empreinte des positions et des vitesses est la même avec et sans lumière.

## Ordre de livraison

| Fiche | Livraison | Dépend de | Taille | Jugement de l'utilisateur |
| --- | --- | --- | --- | --- |
| K0 | Banc : trois gestes scriptés, cadrage de nuit, coût de départ | rien | petite | non |
| K1 | L'eau s'allume avec la vitesse, dans un bac existant | K0 | petite | **oui, premier verdict** |
| K2 | La lumière dure, suit l'eau et s'éteint | K1 accepté | moyenne | oui, avec K3 |
| K3 | Pinceau : pousser, jaillir, tourbillon, attirer | K0 | moyenne | **oui, le geste complet** |
| K4 | Cuve ronde ouverte (réalise le fût et le fond d'E5) | K0 | grande | oui, cuve immobile |
| K5 | Débordement sur la table | K4, A3 (étape 08 de l'[atelier](roadmap-atelier-2026-12.md)) | moyenne | oui |
| K6 | Cadence | K2 à K4 | moyenne | non, chiffres |
| K7 | Expérience au catalogue, textes FR et EN, vignette | K2, K3, K4, K6 | petite | **fait** le 24 décembre ([journal](journal/cuve-experience-2026-12.md)), pas en ligne |
| K8 | Verrerie : tubes, serpentins, jonctions | K7 | grande, cycle séparé | à décider plus tard |

**Chemin court : K0, K1, K3, K2.** Il donne l'essentiel de l'effet dans un bac rectangulaire, sans attendre ni la cuve ni
la flaque. Si K1 déplaît, on s'arrête avant le gros du travail. K4 peut avancer en parallèle dans un autre worktree :
K1 et K2 touchent surtout le rendu et la matière, K4 les parois. L'étape 08 (A3) garde sa priorité sur K5.

**Règle d'O1.** La lueur est une nouvelle couche visuelle. Cette demande vaut accord pour la **préparer**, derrière
`?glow=1` et dans une scène de développement. Son entrée au catalogue attend le verdict de K7.

## Fiches

### K0 · Le banc

Trois gestes à dates simulées fixes : un sillage (0,5 m/s sous la surface), un jaillissement au centre, un tourbillon de
2 s. Même caméra, ambiance de nuit existante (`roomMood`), Standard. Relever le débit sans profilage, la cadence, l'empreinte
de l'état à 2, 5 et 20 s, l'énergie cinétique. Verrou GPU et GPU libre. Témoins : `calme`, `bocal-rond` et
`piscine-nuit`.

**Sortie** : deux passages donnent les mêmes empreintes, et le coût de départ est écrit au journal.

### K1 · L'eau s'allume

1. Dans `06-shading.wgsl`, sur le trajet du rayon dans l'eau, ajouter une émission :
   `L += transmission(s) × couleur × intensité × smoothstep(v0, v1, |v|) × ds`. La vitesse vient de `fluidVelocity`,
   déjà liée : **aucune nouvelle ressource**. Garder l'absorption entre le point lumineux et l'œil : c'est elle qui donne le
   cœur blanc-turquoise et les bords bleus.
2. Assombrir l'eau par son absorption, sans toucher `F.absorb` des autres scènes.
3. Traiter à part ce que la grille ne contient pas : gouttes de R19, embruns, écume. Elles prennent la couleur selon leur
   propre vitesse, sinon la couronne brille et ses gouttes restent grises.
4. Tester le bloom actuel (seuil 1,4, force 0,05) avant de le modifier. Un réglage plus fort reste propre à la scène.

**Sortie** : eau au repos noire, sans scintillement pendant 20 s ; sillage lisible à 390 et 1 280 px ; image identique au
bit près avec la lueur coupée ; surcoût cible de 1 ms au plus sur la GTX 1070.
**Limite attendue** : la lumière s'éteint à l'instant où l'eau ralentit. C'est l'objet de K2.

### K2 · La lumière dure

1. Une excitation `e` par particule, de 0 à 1 : `e = max(e × exp(−dt/τ), déclencheur)`. Elle voyage avec l'eau, donc le
   nuage sous le jet reste en place et s'efface. Essayer τ = 0,4, 0,8 et 1,6 s.
2. Déclencheur : comparer la vitesse seule et le taux de déformation de la matrice APIC. Le second devrait éviter qu'une
   eau qui glisse en bloc s'allume.
3. **Stockage à essayer d'abord** : la quatrième voie de `MatterTransport` (le sel), quand la scène est en eau douce. Elle est
   déjà par particule, déjà projetée dans une texture lue par le rendu, déjà dans le retour arrière. Il faut y couper
   la diffusion du sel et son effet sur la densité, et refuser la lueur en eau salée. Repli : un tampon à part, en
   vérifiant la limite de tampons par étage (`gpu.ts`).
4. La cuve éclaire la table et le verre : une ou deux lumières placées au barycentre de l'excitation, dans les six
   emplacements de `waterLights`. Leur position vient d'une réduction entière, jamais d'une lecture qui bloque l'image.

**Sortie** : même empreinte physique qu'en K0 ; excitation retrouvée au bit près après retour arrière ; plus aucune
lumière visible 5τ après le dernier geste ; aucune lumière dans l'air.

### K3 · Le pinceau

**Fait le 24 décembre** ([journal](journal/pinceau-2026-12.md)), en force tenue plutôt qu'en forme d'`Impulse`. Verdict attendu.

1. Étendre `Impulse` : le quatrième nombre de `delta`, inutilisé, porte la forme. `pousser` (actuel, inchangé),
   `jaillir` (du centre vers l'extérieur, avec une part vers le haut), `tourbillon` (`axe × rayon`), `attirer`.
2. Journaliser la forme dans la commande `impulse`. Un ancien journal sans forme vaut `pousser`.
3. Borner la vitesse ajoutée. Un jet de 15 cm demande environ 1,7 m/s ; le geste actuel plafonne à 1,5. Vérifier au banc
   qu'aucune particule ne traverse une paroi à la nouvelle borne.
4. Commandes : un seul choix à quatre icônes et une taille de pinceau, atteignables au clavier et au doigt. Maintenir
   appuyé entretient la force. Le geste habituel reste `pousser` partout ailleurs.

**Sortie** : `pousser` identique au bit près à aujourd'hui ; un tourbillon creuse la surface et s'amortit seul ; un
jaillissement rejoué donne la même empreinte ; volume conservé hors débordement.

### K4 · La cuve ronde

**Fait le 24 décembre** ([journal](journal/cuve-ronde-2026-12.md)), en pilote de développement. La grille est l'intérieur de la
cuve, pas un anneau de verre dans une grille plus large : le débordement passe entièrement à K5, qui doit aussi monter la
grille au-dessus du bord (l'eau soulevée y est coupée à plat). Apparence acceptée le 24 décembre.

Reprendre les fiches [E5](roadmap-environnements-2026-12.md) (géométrie, verre) en plus large : diamètre intérieur 18 cm,
hauteur 10 cm, 8 cm d'eau, soit 2,04 L. Une seule description, deux récipients : le verre de 25 cl suivra.

| Estimation par calcul | Maille | Paroi de deux mailles | Grille pour un domaine de 32 × 26 × 32 cm |
| --- | ---: | ---: | ---: |
| Standard, 65 k | 6,3 mm | 12,6 mm | 57 × 48 × 57, 156 000 mailles |
| Haute, 262 k | 4,0 mm | 7,9 mm | 87 × 72 × 87, 545 000 mailles |

- En Standard, la paroi est épaisse pour du verre. Essayer deux mailles d'abord. N'affiner qu'avec des fractions de faces et
  un contact balayé adaptés, jamais au dessin seulement.
- Leçon du bocal : l'eau s'entassait contre la paroi courbe (43 939 particules dans une maille). Mesurer la maille la plus
  pleine après quatre gestes appuyés, dès le premier essai.
- La paroi est maintenant mouillée des deux côtés. `FIXED_CAVITY` suppose une cavité convexe et fermée : écrire une forme
  distincte, sans élargir ce drapeau.
- Rendu : suite des milieux air, verre, eau. Fond épais clair sous l'eau sombre, anneau de lumière à la lèvre.

**Sortie** : 60 s au repos sans fuite ; niveau à une maille près de `V / (π r²)` ; au plus 32 particules dans une maille après
les gestes (8 semées, 25 pour le bocal corrigé) ; bocal, fontaine et vases inchangés au banc.

### K5 · Le débordement

**Fait le 24 décembre** ([journal](journal/cuve-debordement-2026-12.md)), en pilote de développement : résidu 0, retour arrière
au bit près, en Standard et en Haute. Accepté et fusionné le 24 décembre.

Donner au transfert d'A1 et A2 la forme de la cuve : face extérieure cylindrique, pied rond, table alentour. Le bilan
dans la cuve, en vol, sur la table et sorti reste nul en unités entières. L'eau tombée garde son excitation le temps de
s'éteindre : la flaque luit puis noircit. Le ruissellement sur le verre attend A5. Tant que K5 manque, la scène plafonne le
jaillissement pour que l'eau reste dans la cuve, plutôt que de la faire disparaître au bord.

**Sortie** : résidu de 0 unité, retour arrière au bit près, aucune double image entre particules et flaque.

### K6 · La cadence

**Fait le 24 décembre sur la GTX 1070** ([journal](journal/cuve-cadence-2026-12.md)) : image finale avec lueur 20,5 → 12,9 ms ;
la qualité basse tient le temps réel, Standard 59 à 67 %. Le M4 reste à mesurer.

Cible proposée : 60 i/s en Standard sur le M4, au plus fort du geste. La GTX 1070 est une vieille carte : 60 i/s n'y est
pas exigé (décision de l'utilisateur, 23 décembre), on y note la cadence sans bloquer. Haute y est peu probable : `rupture-barrage` à 262 k coûte déjà 20,6 ms par quantum de 16,7 ms avec 356 000 mailles, et une scène à
paroi fixe peut y prendre 7 sous-pas. Mesurer dans cet ordre, une seule piste retenue à la fois :

1. domaine plus étroit ou plus bas, avec sortie des gouttes vers les vols balistiques d'A2 ;
2. rendu : pas du rayon dans l'eau et demi-résolution de la lueur ;
3. physique à un rythme plus lent que l'image, avec positions interpolées entre deux quanta ;
4. tuiles creuses sur la projection et les transferts, seulement si le profil montre que l'air domine. N5 a échoué
   sur une passe de 5 % ; ces deux familles pèsent près de 80 %.

### K7 · L'expérience

« La mer qui s'allume ». Trois phrases de science : le plancton, ce que la simulation montre, ce qu'elle ne calcule pas.
Ouverture sur l'eau noire, invitation à passer le doigt, puis le pinceau. Pas de clignotement rapide de tout l'écran ; variante
adoucie si le système demande moins d'animations. Sauvegarde, partage et retour arrière avec le mode de pinceau. Vérifier
le paquet avec `scripts/artifact-check.mjs`. Publication sur demande explicite seulement.

### K8 · La verrerie, plus tard

Assembler tubes, coudes, serpentins et jonctions qui s'accrochent. Cela demande un champ de distance fixe pour des
formes de verre quelconques à la place des huit boîtes, des tubes d'au moins quatre mailles de large et un éditeur. Premier
essai si le cycle est ouvert : un seul coude issu de Blender, traversé par un jet, comparé à une boîte percée.
L'absorption spectrale vient après : trois couleurs suffisent pour cette cuve.

## Quand arrêter

- K1 jugé décoratif ou peu lisible : garder la vue « Vitesse », fermer la piste.
- K4 instable ou entassé après deux approches : livrer l'expérience dans un bac rectangulaire.
- K6 sous 45 i/s en Standard sur le M4 : réduire la cuve avant d'accorder une exception à O2.

## Première mission à transmettre

> Lis le [cadre](agents/CADRE.md) et ce plan. Pars de `modernisation/2026-12` dans un worktree neuf. Fais K0 puis K1
> dans un bac existant, derrière `?glow=1`, sans nouvelle ressource GPU. Prouve que l'image et l'état physique sont
> identiques quand la lueur est coupée. Livre trois captures par geste (avant, pendant, 1 s après), le surcoût mesuré GPU
> libre et ce qui n'est pas vérifié. Arrête-toi là pour le verdict : ni accueil, ni catalogue, ni publication.
