# R7a — contrat d’horloge v1.1

Critères v1 fixés avant patch le 6 septembre 2026. Précisions de fixtures
v1.1 avant leur nouvelle qualification ; seuils inchangés, v1 et essais
antérieurs conservés dans les preuves.

Un tick physique vaut 1/60 s. Les sous-pas PBF choisis par le preset divisent
ce tick ; le guide intègre exactement la même durée, subdivisée si sa
stabilité spatiale l’exige. Une frame d’affichage consomme zéro à quatre
ticks, puis rend une image. Le plafond de FPS ne change pas leur durée.

Un accumulateur conserve les fractions de tick. La réserve est bornée à
quatre ticks (66,67 ms), même quand le GPU est occupé. Le surplus est
abandonné et publié. Un seul lot GPU est actif, y compris ses readbacks.
Le temps mural actif est égal au temps réservé aux lots + réserve restante
+ temps abandonné, à 1e-6 s près. Les lots déjà réservés peuvent finir après
un clic Pause ; une fois la queue inactive, aucun pas supplémentaire ne part.

Pause et masquage sont horodatés à l’événement : la réserve est abandonnée,
les intervalles inactifs exclus, la reprise commence avec une réserve vide.
Le mouvement/rendu de caméra en pause ne touche ni PBF ni le guide. Un
changement de renderer ou de capacité attend la fin du lot physique courant.
Le teardown interrompt le travail CPU avant toute nouvelle soumission.

La télémétrie qui alimente le niveau d’eau et les corps est synchronisée
tous les quatre ticks physiques, avant le tick suivant, indépendamment du
nombre d’images. Les diagnostics supplémentaires sont explicitement des
lectures contrôlées ; ils ne remplacent pas cette cadence de fonctionnement.

Validation CPU : 10 s à 15/30/60/120 callbacks/s, irrégularité, frame de
1 s, GPU occupé, pause/reprise, masquage sans callbacks et temps invalides.
Même temps PBF/guide à 1e-6 s ; quatre ticks au plus par lot ; bilan mural
exact, sans temps inactif rattrapé. Vérifier l’ordre et l’attente de télémétrie
avec une orchestration différée, pas seulement le compteur de ticks.

Validation GPU sur le bundle : repos, impact de nappe et corps flottant,
10 s simulées, mêmes seeds/presets, à 15/30/60 callbacks/s contrôlés.
Le fluide est stabilisé durant 181 ticks identiques avant t0. L’impact ou
le lâcher intervient à t0, après cette stabilisation. Les premières tentatives
à partir du spawn ont montré un bruit d’énergie supérieur au seuil même
entre deux répétitions 60 Hz ; elles ne qualifient pas ce transitoire initial.
Comparaison à la trajectoire 60 Hz aux secondes entières : même compte,
aucun NaN ni sortie du domaine ; déplacement du centre du fluide ≤2 unités,
centre du corps ≤3 unités, énergie cinétique moyenne dans ±10 % ou ±2 unités
(plancher absolu), erreur RMS de nappe ≤10 % ou 0,05 unité (plancher).
Ces tolérances macroscopiques ne promettent pas de déterminisme bit à bit.
La RMS de trajectoire utilise 32×32 sondes uniformes du champ ; tous les
texels sont contrôlés pour les valeurs finies. Une répétition 60 Hz distingue le bruit GPU d’un effet de regroupement.

Le pas stable est en outre contrôlé par le guide : mode sin(πx) sin(πz),
compatible avec les bords fixés à zéro, de faible
amplitude et impact, énergie bornée et comparaison 1/60 à 1/120 sur 10 s.
Énergie des checkpoints ≤1,05 fois l’énergie initiale. Tolérance RMS
10 % ou 0,05 unité ; cette référence plus fine ne qualifie pas
la flottabilité complète R6b. Une campagne interactive vérifie pause/caméra,
masquage et surcharge. Le backend Chromium local n’émet pas la notification
native de visibilité lors des changements d’onglet automatisés : le listener
applicatif est donc éprouvé avec un signal de visibilité contrôlé, et le cas
sans callbacks par le test CPU. La notification native reste à vérifier sur
les navigateurs de R13b. Les temps soumis/achevés restent distincts.

La répétition avec corps flottant a identifié une seconde cause indépendante
du scheduler : l’ordre atomique du scatter change les sommes flottantes des
voisins. Un essai avec ordre imposé annule les écarts observés. Le solveur
ordonne désormais les indices dans chaque cellule avant les gathers et
lectures de voisins, sans changer le voisinage ni les seuils ci-dessus.
Cette dépendance numérique du contrat est incluse dans R7a ; son coût par
passe reste à mesurer en R7b.

R6a (gestes), R7b (profils/auto-qualité), R4b (contact) restent des lots séparés.
Sol/high est recommandé pour contrat/revue, Terra/medium pour intégration ;
aucune bascule de modèle ni délégation n’est effectuée par cette consigne.
