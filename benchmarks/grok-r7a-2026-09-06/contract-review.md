# Revue distincte — R7a

Passe de revue après implémentation, dans la session courante, sans sous-agent
ni bascule de modèle. Contrat : [v1.1](../../docs/reviews/2026-09-06-clock-contract.md).
Cette revue distingue les arguments de code et les preuves GPU du rapport final.

## Points examinés

- **Durée intégrée.** Le scheduler réserve uniquement des multiples de 1/60 s.
  Chaque tick est divisé par le nombre de sous-pas PBF ; le guide reçoit sa
  durée complète. Sa subdivision CFL préserve cette durée aux résolutions
  256/512 utilisées, au lieu de tronquer le pas. Le stencil garde ses équations.
- **Accumulation et surcharge.** La réserve plafonne à quatre ticks, même
  lorsque le GPU ne peut pas accepter de travail. Fraction de tick et abandon
  sont publiés séparément. L’égalité du bilan inclut les fractions abandonnées
  à la pause. Aucun temps masqué n’est rattrapé à la reprise.
- **Retour physique.** La télémétrie du niveau et des corps est attendue tous
  les quatre ticks. Son ancienne dépendance au nombre d’images aurait faussé
  une comparaison de trajectoires malgré des compteurs de temps égaux.
  Les readbacks de diagnostic ne changent pas cette publication.
- **Sérialisation.** Le flag de lot couvre l’attente de télémétrie et le rendu.
  Renderer et croissance de capacité attendent ce lot. Après annulation,
  l’orchestrateur vérifie la scène avant toute reprise suivant un readback.
  Le timeout couvre le lot entier ; une soumission n’est comptée comme image
  achevée qu’après la fin de la queue. Les ticks publiés décrivent le travail
  intégré/soumis ; consulter `queuePending` avant d’en déduire sa disponibilité GPU.
- **Ordre des voisins.** Le scatter atomique produit une permutation correcte
  mais un ordre variable. L’essai isolé à ordre imposé reproduit exactement les
  checkpoints du canard, alors que quatre sous-pas PBF échouaient encore.
  Le heapsort livré possède une invocation par cellule disjointe, ne perd
  aucun indice et ne change pas les cellules. Son coût maximal par cellule
  est O(m log m), sans buffer supplémentaire ni plafond silencieux à 128.
  Il précède les deux usages du scatter ainsi que l’audit de densité.
- **Dispatch et maintenance.** Le nombre de cellules détermine le dispatch,
  sans limitation à la capacité des particules. Le kernel accepte deux axes
  de groupes ; les mêmes helpers fonctionnent dans les passes groupées. Le
  cache de bind groups existant est invalidé lors d’un changement de buffers.
  Des fixtures GPU comparent la sortie à un tri numérique indépendant,
  notamment 1 025 indices et une grille plus grande que la population.

## Limites conservées

- La preuve de cadence part d’un fluide stabilisé pendant 181 ticks puis
  applique l’impact ou le lâcher à t0. Elle ne qualifie ni le transitoire de
  spawn initial ni toutes les populations/presets ou familles GPU.
- L’impact de référence est une impulsion du guide. Le canard éprouve le
  couplage PBF/corps/guide ; la flottabilité quantitative complète reste R6b.
- La vérification de visibilité utilise un signal contrôlé dans le navigateur
  et un test CPU sans callbacks. Deux essais de notification native ont
  échoué à produire l’événement dans le backend automatisé ; ils sont archivés.
- Un device perdu dans le tout premier essai n’est pas expliqué. Le diagnostic
  ultérieur trace création/destruction/perte ; aucun résultat ultérieur ne
  transforme cet incident isolé en récupération GPU qualifiée. R13b reste ouvert.
- La première régression de navigation a terminé trois scènes avant une
  fermeture inattendue du navigateur. La campagne suivante passe les quatre
  scènes, sans modification applicative. L’incident reste archivé et inexpliqué.
- R6a doit encore normaliser les commandes de pointeur ; R7b doit mesurer
  le coût du tri et des readbacks, les frames produites et l’auto-qualité.
  Aucune promesse de 30/60 FPS ou de déterminisme entre matériels.
