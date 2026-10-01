# AQ25-7c — Redimensionnement transactionnel des cibles 3D

27 septembre 2026. Contrat Astra élevé, réalisation Sol élevée, message/protocole Grok faible. Prolonge [7b](gpu-session-aq25-7b.md). Le lot global allocations/budgets reste partiel.

## Défaut et périmètre

Avant correction, `Render3D.resize` publie dimensions et taille canvas, puis détruit les treize textures précédentes avant création du nouveau jeu. Heightfield et Billboard suivent le même ordre. Une exception intermédiaire laisse un renderer partiellement remplacé. Un `createTexture` peut aussi retourner un objet invalide et signaler une erreur plus tard : un simple `try/catch` synchrone est insuffisant. [Référence WebGPU officielle](https://gpuweb.github.io/gpuweb/explainer/#error-scopes).

Ce sous-lot couvre les **cibles redimensionnables d’un renderer 3D**, leurs vues et bindgroups dépendants, leur publication et leur budget estimé. Les paramètres physiques et les préférences demandées ne changent pas.

## Transaction

1. Déduire dimensions effectives depuis les limites existantes, sans nouveau mécanisme de réduction implicite. Même taille : aucun remplacement ni reset temporel ; mettre à jour les métadonnées CSS nécessaires seulement.
2. Vérifier le budget avant toute allocation candidate. Préparer textures, vues et bindgroups séparément de l’état publié ; suivre chaque texture immédiatement pour pouvoir toutes les détruire.
3. Entourer la préparation de scopes `validation` et `out-of-memory`. Les deux scopes sont dépilés synchroniquement avant d’attendre les deux résultats, même si une création a levé une exception. Aucun scope ouvert à travers une attente.
4. Après résolution et contrôle d’annulation, publier handles, dimensions, canvas et reset temporel ; libérer ensuite les anciennes cibles. Le host conserve la réservation GPU pendant toutes les attentes. Tous les appelants de `resize` attendent sa fin.
5. Échec ou abandon : détruire les candidates, ne pas publier les dimensions ou handles et ne pas effacer l’historique précédent. Une session morte ne reçoit aucun état ni message tardif.

Une erreur d’allocation typée est récupérable pendant un resize si le renderer a déjà un jeu valide et si la session reste vivante. Afficher une erreur dédiée, conserver le rendu précédent et les intentions, relâcher la réservation ; une réussite ultérieure efface l’erreur. Pas de boucle de réessai automatique de la même allocation refusée. Une erreur initiale sans jeu valide reste une erreur de chargement. Erreur inconnue et perte de device suivent le traitement terminal existant.

## Budget descriptif

Plafonds de politique : **384 Mio candidat**, **768 Mio ancien + candidat** pour le même renderer (1 Mio = 1 048 576 octets). Tests possibles avec plafonds injectés plus petits. Aucun sondage ou estimation de VRAM disponible.

| Renderer | Estimation des cibles redimensionnables |
| --- | --- |
| SSFR / Hybride | `60 × fw × fh + 24 × bw × bh + 16 × bloomW × bloomH` |
| Heightfield | `12 × bw × bh` |
| Billboard | `4 × bw × bh` |

Ajouter `4 × bw × bh` si la cible hors écran fait partie du jeu redimensionné. Les sept champs/historiques profondeur RGBA16F et le depth24plus comptent pour 60 octets par pixel de champ ; scene et deux historiques couleur comptent pour 24 octets par pixel écran. Depth24plus est estimé à quatre octets, son stockage physique reste dépendant de l’implémentation. Le format canvas courant BGRA8/RGBA8 compte pour quatre octets.

Les plafonds préservent le cas usuel à 8 Mpx avec champs à demi-résolution. Le passage demi/pleine résolution présente une discontinuité de coût : aucune recherche automatique d’une résolution sous budget n’est ajoutée dans ce sous-lot.

**Exclus :** textures fixes, buffers physiques, ressources de pipelines/assets, swapchain, surcoûts pilote, allocation distincte de `setHeadless`, mémoire retenue entre deux renderers pendant remplacement, photons et volumes futurs. Ce budget local ne borne pas la mémoire totale de l’application. Ces éléments restent dans le lot 1 ou les contrats des moteurs futurs.

## Validation attendue

Tester avec les vraies méthodes et des doubles GPU : échec sur texture intermédiaire, vue et bindgroup ; OOM/validation différés ; abandon pendant scopes ; budget refusé avant allocation ; nettoyage complet des candidates et conservation de l’ancien jeu ; publication après validation et destruction après commit ; resize identique sans allocation ; attente exclusive du host. Pas de saturation volontaire du GPU réel.

Puis lint/build/suite via Portly, CPU avant navigateur nominal : resize, capture et reprise, changement de renderer, changement de mode. Les messages d’erreur forcés sont qualifiés par logiciel ; le parcours nominal ne démontre ni OOM matériel ni performance isolée.
