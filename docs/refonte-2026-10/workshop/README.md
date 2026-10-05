# RF-41 — Atelier interactif sur CPU

6 octobre 2026. Incrément préparatoire W1, livré pour revue humaine sous les
réserves G0 existantes. `/?engine=next` ouvre maintenant un bassin manipulable.
Le produit historique reste la route par défaut.

Six outils, pause/reprise, plateau canard/cube/balle, sélection, déplacements
et matières, annuler/rétablir, enregistrement local et palette ⌘K/Ctrl+K.
L'inspecteur devient une feuille sur les petits écrans. Le registre fournit
les quatre réglages réellement pris en charge : niveau d'eau, qualité
visuelle, portée et intensité du geste. Les deux derniers sont propres au
prototype, en mètres et mètres/seconde, sans nouveaux uniformes GPU.
Les commandes futures, dont le partage RF-49, ne sont pas proposées.

## Périmètre du moteur factice

768 particules CPU, ressorts amortis et pas fixe f32 de 1/120 s. Le résidu
de temps et les impulsions non consommées reviennent au pilote ; la cadence
d'affichage ne modifie pas la physique. L'onglet masqué exclut son temps
mur de la démonstration. Une composition ouverte recommence à t=0.
Les objets sont éditables et leur dessin suit la surface factice ; aucun
couplage solide ni modèle de fluide PBF/MPM n'est qualifié.

**Adaptation explicite de RF-41 :** `SimBackend` v1 gelé par RF-15 exige des
vues GPU et les backends `mpm`/`pbf`. `CpuMockBackend` est donc un adaptateur
de présentation CPU hors de cette interface. Il réutilise ses métadonnées
de révision, leases, budgets de temps et commandes SI, sans faux `GPUBuffer`,
allocation GPU ni prétention de conformité matérielle. Le contrat v1 et
son §5 restent inchangés. L'intégration au backend GPU relève de RF-12/25.

Les compositions `water2d.ui-composition` v1 sont séparées de `SceneDoc3`
(RF-14), des instantanés exacts et du rejeu (RF-44/48). Seuls objets,
réglages, titre et graine sont enregistrés ; le mouvement de l'eau ne l'est
pas. La bibliothèque possède sa propre clé `water2d.next.rf41.library.v1`,
un plafond de 50 compositions/256 Kio UTF-8 et une validation complète.
Une donnée corrompue, un quota ou un stockage inaccessible ne sont jamais
remplacés silencieusement ni annoncés comme un enregistrement réussi.
Le changement de composition demande d'abandonner les modifications ouvertes.

## Preuves observées

- L0 final `tmp_4b9cc511`, code0/37 s, sur le dépôt d'origine avec PWD et
  cache/configurations npm locaux à la tâche : lint, typage, build avec
  manifeste, **1320 tests/169 fichiers**, documentation exacte de 90
  définitions/96 contrôles hérités. Le blocage de lancement observé à RF-40
  n'a pas réapparu sur ces jobs ; aucune copie physique utilisée pour RF-41.
- JS bootstrap + imports statiques next : **34135 octets gzip**, plafond
  60000. CSS/HTML hors budget JS ; axe et diagnostics CPU absents du build.
- Contrôle documentaire/intégrité `tmp_192b7320`, code0 : aucun nouveau
  lien cassé, 2972 fichiers historiques et 23 images exacts, archive exacte
  et six Markdown racine. G0 conserve son statut technique `fail` et ne
  déclare aucune nouvelle validation humaine.
- Build de production servi par un aperçu temporaire Portly 4196 : parcours
  bureau, bibliothèque après rechargement, palette et focus, feuille EN à
  390×844 ; versement par clic natif 70→75 %. Zéro erreur/warning console
  observé. [Résultat local](../../../output/refonte-w1/rf41/production.json).
- Onze tests nouveaux : partitions temporelles, impulsions sous-quantum,
  leases, ouverture/remise à zéro, schéma, historique atomique, qualité
  sans changement physique, valeurs réellement appliquées, sauvegarde et
  refus de stockage/overflow sans éviction. [Tests](../../../tests/nextWorkshop.test.ts).
- Parcours clavier complet sur bureau 1280×800 et mobile 390×844 ; retour
  à froid de la bibliothèque, saisie FR, refus des valeurs invalides et du
  nom vide, raccourci d'annulation dans un champ, boucle Tab de la feuille.
- Six variantes : 320×600 FR sombre, 390×844 EN sombre, 768×600 FR clair,
  1280×800 FR clair, 1920×1080 EN sombre, 844×390 EN clair. Axe 4.13.0 :
  zéro violation/incomplet ; aucun débordement, bouton hors écran ou cible
  inférieure à 44 px dans l'atelier fermé.
- Chrome mesuré par union verticale des rectangles de commandes et du
  libellé de prototype : 50 px/8,33 % au bureau compact, 96 px/12 % à
  1280×800, 96 px/8,89 % à 1920×1080, 50 px/12,82 % en paysage 844×390.
  Les panneaux contextuels ouverts sont distincts de ce chrome permanent.
- Mouvement réduit actif ; aucune qualification du mouvement ordinaire.
  Pointer Events natifs et commandes cliquées observés ; **doigt sur écran
  tactile physique non observé**. Ce critère RF-41 reste ouvert, tout comme
  la validation humaine de cet incrément. RF-42 couvrira multi-touch/stylet.

Une première sonde UI a lu l'attribut HTML `value`, absent sur les inputs
contrôlés. La propriété DOM courante et la valeur appliquée visible donnent
0,6 m après la saisie 0,62 ; le contrôle corrigé est conservé avec la sonde
erronée. Le premier test de partitions abandonnait lui-même l'impulsion
avant un quantum complet ; le pilote de test conserve désormais les
commandes jusqu'au compte rendu de consommation, comme le pilote produit.
Les attendus temporels et les comparaisons bit exactes sont conservés.

Références retenues : [bureau clair FR](light-fr-1280.jpg),
[feuille mobile sombre EN](dark-en-390.jpg), issues du build final.
Elles ne sont pas des goldens physiques ou optiques. Les déplacements par
glisser et l'annulation native d'un vrai geste tactile restent non observés.
Une sonde mobile a enchaîné les contrôles avant la fermeture du dialogue
natif ; attendre son état fermé puis sélectionner l'outil confirme la
feuille attendue. Les deux observations restent dans le brut de production.

Bruts locaux : [matrice](../../../output/refonte-w1/rf41/workshop-matrix.json),
[parcours](../../../output/refonte-w1/rf41/ui-result.json),
[L0](../../../output/refonte-w1/rf41/checkpoint-L0.log),
[budget](../../../output/refonte-w1/rf41/budget.json).
Voir le [journal W1](../journal/W1.md). Aucun gain GPU, décision G-SOLVER,
G0 ou G-SWITCH n'est déduit de cette preuve d'interface.
