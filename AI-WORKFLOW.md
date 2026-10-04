# Modèles et effort IA — Water2D

Application active au 13 septembre : [corrections eau, lumière et ergonomie](docs/archive/PLAN-CORRECTIONS-2026-09-13.md), avec modèle/effort, dépendances et preuves attendues par lot. Cette recommandation ne change pas le modèle de la session courante.

Politique proposée le 5 septembre 2026 pour exécuter [ROADMAP.md](docs/archive/ROADMAP-2026-10-03.md). **Terra/medium est le point de départ d’un ticket d’implémentation courant.** Le nom du modèle désigne une capacité, pas un propriétaire permanent du rendu ou du solveur. Aucun agent supplémentaire n’est lancé par ce document.

## Routage par sous-ticket

| Modèle exact | Effort de départ | Travail adapté dans Water2D | Limite / escalade |
| --- | --- | --- | --- |
| `gpt-5.6-luna` | `low` ; `medium` pour plusieurs cas bornés | Docs après décision, libellés, manifestes, fixtures et branchements répétitifs à contrat fixé | Pas de conception d’optique, synchronisation GPU ou décision de tolérance ; passer à Terra si l’interface reste à concevoir |
| `gpt-5.6-terra` | `medium` ; `low` pour une correction localisée | Implémentation courante, types, UI, persistance, runners, chargement d’assets, intégration d’un diagnostic spécifié | `high` pour un problème local difficile ; Sol si plusieurs contrats/algorithmes interagissent |
| `gpt-5.6-sol` | `high` pour diagnostic ; `medium` pour intégration déjà décidée | Géométrie/oracle, scheduler, couplage physique, passes WebGPU et optique à risque | Retour à Terra dès que contrat et preuve sont fixés ; Astra si deux hypothèses testées échouent sans explication ou si l’arbitrage architectural reste ouvert |
| `gpt-6-astra` | `high` ; `xhigh` exceptionnel | Bug multicausal persistant, choix de représentation, revue indépendante d’un changement numérique/GPU majeur | Livrer diagnostic, contre-exemple, décision et contrat de patch ; pas de revue systématique de chaque petit diff |

Le routage ci-dessus est une **recommandation pour ce dépôt**, à valider sur les résultats. Le catalogue officiel positionne Luna sur le volume sensible au coût, Terra sur l’équilibre coût/capacité, Sol sur le travail complexe et Astra sur les tâches les plus difficiles. Sources : [Luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna), [Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra), [Sol](https://developers.openai.com/api/docs/models/gpt-5.6-sol), [Astra](https://developers.openai.com/api/docs/models/gpt-6-astra).

Les efforts `low`, `medium`, `high`, `xhigh`, `max` sont communs aux quatre pages API consultées ; Astra n’a pas `none`. Cette politique n’utilise ni `none` ni `ultra`, et réserve `max` à une réévaluation explicite après échec de `high`/`xhigh`. Un nom d’effort n’est pas un budget de tokens fixe. Utiliser seulement les options effectivement exposées par la session Codex ; ces fichiers ne changent ni le modèle courant ni la configuration globale.

## Coût : comparer les tickets acceptés

Repères API standard, texte, USD par million de tokens, consultés le 5 septembre 2026. Ces prix ne décrivent pas les quotas ou la facturation de l’abonnement Codex et doivent être revérifiés avant un budget payant.

| Modèle | Entrée non cachée | Entrée cachée | Sortie | Source |
| --- | ---: | ---: | ---: | --- |
| Luna | 0,20 $ | 0,02 $ | 1,20 $ | [Tarifs Luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna) |
| Terra | 2,00 $ | 0,20 $ | 12,00 $ | [Tarifs Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra) |
| Sol | 4,00 $ | 0,40 $ | 20,00 $ | [Tarifs Sol](https://developers.openai.com/api/docs/models/gpt-5.6-sol) |
| Astra | 10,00 $ | 1,00 $ | 50,00 $ | [Tarifs Astra](https://developers.openai.com/api/docs/models/gpt-6-astra) |

Hors outils, écritures de cache, longs contextes et modes de service particuliers. Les pages tarifaires appliquent des majorations au-delà de 272 k tokens d’entrée ; ne pas extrapoler ce tableau à ces requêtes. Sol est indiqué au tarif promotionnel au moins jusqu’au 21 novembre 2026. Aucun pourcentage d’économie n’est promis.

Exemple purement arithmétique : 20 k tokens d’entrée non cachée et 5 k tokens de sortie facturés coûtent 0,01 $ sur Luna, 0,10 $ sur Terra, 0,18 $ sur Sol ou 0,45 $ sur Astra, hors suppléments. Les modèles peuvent utiliser des nombres de tokens très différents. Trois tentatives Terra peuvent coûter plus qu’un diagnostic Sol concluant ; le plus petit modèle n’est donc pas toujours le plus économique.

## Règles d’exécution

1. **Un résultat par ticket.** Un défaut, un contrat, une preuve. Si le lot demande simultanément nouvelle optique, assets et scheduler, le découper avant de coder.
2. **Lecture minimale utile.** Ticket + interfaces + tests concernés + reproducteur + quelques images représentatives. Lire l’historique uniquement pour une décision précise. Utiliser `rg` et les symboles ; garder les logs complets dans les preuves.
3. **Un seul lot applicatif actif.** Les lectures/commandes indépendantes peuvent être groupées. Ne pas faire tourner deux benchmarks GPU ensemble. Pas de délégation ou de sous-agent sans demande explicite ; un simple changement de modèle suffit souvent.
4. **Escalade bornée.** Après deux tentatives qui échouent sur le même critère sans nouvelle preuve, transmettre symptôme, hypothèses éliminées, diff minimal et sortie exacte. Changer de méthode/modèle ; ne pas multiplier les tentatives identiques ni monter l’effort pour attendre un GPU absent.
5. **Redescente après décision.** Sol/Astra définit l’algorithme et les cas adversariaux ; Terra réalise l’intégration si le risque est désormais borné ; Luna peut finir la documentation. Éviter les transferts quand le contexte à reconstruire coûte plus que la petite tâche restante.
6. **Validation proportionnée.** Docs : liens/diff. Type/UI : tests ciblés puis build et smoke du parcours. Shader/scheduler : oracle numérique, compilation/runtime GPU et petite séquence avant matrice complète. Avant un A/B de cadence, répéter la référence avec la même seed et la même cadence : si elle dépasse déjà les tolérances, isoler cette variabilité avant d’élargir la matrice. R7a a ainsi distingué le scheduler de l’ordre atomique des voisins. Ne relancer une campagne longue qu’après correction, échec ou nouvelle incertitude pertinente.
7. **Revue à risque.** Pour un nouveau contrat de contact, une horloge ou des forces : revue distincte de l’implémentation, Sol/high ; Astra seulement si l’ambiguïté reste élevée. Une revue distincte peut être une passe ultérieure, sans sous-agent.
8. **Clôture explicite.** Joindre preuves, limites et prochain ticket. `tests verts`, `intégré`, `qualifié GPU` et `accepté visuellement` sont quatre informations différentes.

## Fiche de lancement compacte

```text
Ticket / résultat observable :
Modèle / effort et raison :
État de départ : HEAD + empreinte des modifications utiles, dépendances validées
Contexte : fichiers, symboles, contrats, reproducteur, preuves ciblées
Périmètre / exclusions :
Critères gelés avant modification :
Commandes nécessaires :
Livraison : diff + preuves + limites + mise à jour du ticket
Escalade : deux tentatives sans nouvelle preuve → diagnostic transmis
```

Pour les cinq à dix premiers tickets, relever si disponible : modèle/effort, tokens facturés (raisonnement compris lorsqu’ils sont exposés), durée d’exécution, attente GPU séparée, nombre de reprises, défauts de revue et coût total jusqu’à acceptation. Comparer des tâches de même classe ; un taux de succès global mélangeant libellés et optique serait trompeur. Ne pas ajouter de télémétrie produit ni de service LLM à l’application pour effectuer ce suivi.
