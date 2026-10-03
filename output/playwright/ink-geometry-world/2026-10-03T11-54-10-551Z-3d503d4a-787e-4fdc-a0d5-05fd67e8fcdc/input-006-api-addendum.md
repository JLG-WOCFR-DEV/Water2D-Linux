# G1 — raccords d’API décidés avant exécution

3 octobre 2026. Addendum au [contrat gelé](contract.md), avant tout résultat logiciel/GPU G1. Les modèles, octets, budgets et précisions de ce contrat restent inchangés.

Les deux derniers mots du header query64 B, initialement réservés, portent désormais `queryRevision` (mot14) et `queryId` (mot15). Révision et ID sont écrits par le compute réellement exécuté et comparés à la requête courante avant livraison. La révision d’un nouvel encode, unique dans son owner, interdit de livrer un ancien batch si l’encoder nouveau n’a pas été soumis. Les mots d’identité du build obéissent au même principe. Une écriture hôte de nouveaux tokens dans une DI réutilisée ne constitue pas une preuve d’exécution.

`queryId` demeure l’ID déclaré de l’entrée64 B. Aucun nouveau buffer, champ d’intervalle, storage binding ou octet de stage n’est ajouté. Le decoder/oracle traite ces deux champs comme identifiants autoritaires et n’attend pas zéro. Les guards lease/source/packet/owner et révision sont repris après attente, avant accès mapped et avant retour ; une réponse non soumise ou périmée refuse au lieu de réutiliser le précédent succès.
## Soumission et uniformes partagés

Un owner garde un seul encoder non soumis. `encodeBuild` ouvre cette réservation ; ses queries peuvent utiliser ce même encoder. Un deuxième build ou encoder est refusé avant les uploads. Après la vraie `queue.submit`, le renderer appelle le hook `geometry.submitted(encoder)` ; les fixtures l’appellent après leur soumission explicite. Les lectures refusent une réservation pendante avant toute copie/map. Les tokens GPU restent requis : la notification hôte seule ne prouve pas le contenu des buffers. Aucun abandon permettant de réutiliser les buffers avec un encoder ancien encore soumissible n’est fourni.
## Croissance de capacité

Le callback réel de `Sim3D.growCapacity` expose le buffer de présence et le nouveau buffer d’état M4 du candidat. Le proxy prépare ses groupes depuis ces buffers réels sous les scopes englobants, sans fabriquer de source future. Le commit peut fournir `validate`, exécuté synchroniquement après les attentes et avant toute adoption physique/matière ; après cette validation, le commit n’alloue pas et ne revalide pas une source déjà adoptée. Le renderer, le proxy et l’owner G sont publiés ensemble, sans paquet ; la première frame suivante acquiert sa véritable identité. Les callbacks de croissance antérieurs restent compatibles.
## Quotas plus restrictifs

Chaque query peut déclarer quatre quotas entiers positifs (nœuds, feuilles, composantes, raffinements), inférieurs ou égaux aux plafonds de son plan ; les raffinements restent limités à48. Les defaults, le layout, les allocations et la précision restent inchangés. Quatre scénarios synthétiques distincts abaissent un seul quota à1 : nœuds et feuilles sur la sphère, raffinements sur la sphère, composantes sur deux poches. Les motifs attendus sont budget pour nœuds/feuilles/composantes, roots ou budget pour raffinements. Ces quatre scénarios s’ajoutent aux25fixtures gelées et ne modifient pas leur oracle. Toute sortie partielle demeure non consommable.
