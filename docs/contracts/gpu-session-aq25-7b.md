# AQ25-7b / AS19-1 — Exclusivité des opérations GPU 3D

27 septembre 2026. Contrat Astra (effort élevé), réalisation Sol (élevé). Suite du [lot 7a](quality-lifecycle-aq25-7a.md), sans reprise de ses moteurs. Pas de modification de la physique ni du format de bibliothèque.

## Défauts à fermer

`frameWork` ne couvre pas le readback d’une capture. Le remplacement du renderer peut donc détruire ses textures pendant cette lecture. Inversement, le verrou de capture historique ne tient pas compte d’une bascule. Une attente sur booléen suivie d’un `await` avant acquisition laisse également deux appels acquérir simultanément. La croissance de capacité détruit/rebind des buffers et doit participer à la même exclusivité.

## Contrat de session

- Un contrôleur partagé par session 3D réserve synchroniquement un propriétaire identifiable. Les demandes asynchrones attendent dans l’ordre ; les frames et resize synchrones n’entrent que lorsque le contrôleur est libre, sans dépasser une demande déjà en attente.
- La propriété couvre frame et complétion GPU, capture et readback/nettoyage, remplacement et publication, croissance et rebind. Une libération est idempotente et liée à son propriétaire ; un ancien `finally` ne libère jamais un propriétaire ultérieur.
- La capture conserve le délai de 4 secondes pour **acquérir** le GPU. Son expiration retire la demande ; elle ne démarre pas tardivement et ne libère pas le propriétaire actif. Aucun timeout ne simule la fin d’un travail GPU sous-jacent.
- Une erreur récupérable libère le propriétaire et permet les opérations suivantes. Le dernier resize différé reprend si la session reste vivante, sans allocation sous verrou ni demande perdue.
- Abort, teardown, perte de device et timeout GPU ferment définitivement la session et rejettent les attentes. Un signal interne lié à l’externe et aux erreurs fatales protège également le travail actif. Le teardown reste immédiat ; une complétion tardive ne réactive ni frame, ni resize, ni UI.

## Frontières de mutation

- **Capture :** choisir renderer/device sous propriété ; vérifier la session après le rendu et avant le readback, puis après le readback avant retour des pixels. Nettoyage du buffer maintenu dans `finally`.
- **Bascule :** choisir le renderer précédent sous propriété, préparer le heightfield si nécessaire, puis obtenir les bindings valides. Vérifier l’annulation après les attentes avant publication. Dans `replaceFluidRenderer3D`, recontrôler le signal immédiatement après l’attente de queue, avant accès au canvas/création. Détruire le candidat abandonné ; ne pas restaurer le canvas d’une session morte.
- **Capacité :** protéger les frontières asynchrones internes de croissance avant allocation et avant publication. L’abandon nettoie le candidat, garde l’ancien état tant qu’aucune publication n’a eu lieu et interdit tout rebind/UI tardif. Conserver les appels existants grâce à une garde optionnelle ; pas de refonte générale de l’allocateur.
- **Frame :** recontrôler la session après l’avancement asynchrone de la physique, avant le rendu. Les erreurs terminales ne rouvrent pas le contrôleur après expiration du timeout.
- **Auto-qualité :** conserver les invalidations 7a, le temps d’attente d’une frame GPU ordinaire reste mesuré. Une transition ou capture est une interruption, pas une baisse des performances à compenser.

## Tests attendus

Contrôleur réellement intégré au host, doubles logiciels et promesses différées :

1. Capture puis remplacement/croissance : attente jusqu’au readback complet même si la queue GPU est résolue.
2. Remplacement/croissance puis capture : aucun accès au renderer avant acquisition.
3. Deux captures demandées dans le même microtour : un seul propriétaire actif.
4. Resize multiples et opération réussie/rejetée : dernière demande appliquée après libération.
5. Capture expirée en attente : aucun démarrage tardif, propriétaire actif intact.
6. Abort/fatal : attentes rejetées, aucun nouveau travail, aucune publication/UI/resize tardif.
7. Renderer/capacité candidat arrivant après annulation : nettoyage et état précédent non remplacé.
8. Ancien `finally` : incapable de déverrouiller un propriétaire suivant.

Validation Portly séquentielle, puis navigateur nominal captures et bascules réelles. Aucun compteur FPS partagé ne qualifie une performance. La preuve de courses forcées sur GPU réel, device loss matériel, transactions d’allocation générales et budgets mémoire restent distincts de ce lot logiciel.
