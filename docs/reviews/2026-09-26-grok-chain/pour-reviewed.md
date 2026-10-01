# RG26-4 — Buse persistante, proposition relue

Préparation Grok relue par Codex. **API non livrée ; pas de nouveau panneau ni émetteur dans cette passe.** Cette relecture prévaut sur `04-response.json`.

## Corrections obligatoires

1. **Jamais d’arrêt supposé.** La règle Grok « sans confirmation, […] considère l’émetteur arrêté » est rejetée. Pendant un arrêt, afficher un état en attente ; en cas d’échec, conserver le dernier état confirmé et une erreur récupérable. Le propriétaire moteur de la session doit garantir la destruction/annulation au changement de mode. Masquer l’UI ne prouve pas que le GPU a cessé d’injecter. L’acquittement tardif d’une ancienne session ne peut réactiver une nouvelle session.
2. **Pressure n’impose pas un audit sémantique du moteur tiers.** Nous pouvons proposer une vitesse d’injection définie par notre propre API comme réponse au besoin d’un jet plus énergique. Elle doit porter ce nom et son unité. Ne pas la déclarer physiquement équivalente à la pression de la référence, ni appliquer une conversion non démontrée.
3. **Pause commune d’abord.** Réutiliser la pause de simulation de l’atelier ; un second bouton Pause de buse n’est pas décidé par cette spécification. Activation de buse et pause de l’atelier sont deux états indépendants : reprendre ne doit pas activer une buse auparavant désactivée.
4. **Persistant ne signifie pas attaché à l’outil de sélection.** Changer d’outil peut terminer le geste courant sans arrêter une buse explicitement activée. Le contrat définit séparément geste temporaire, activation de buse, changement de mode et fermeture de session. Les exigences « pas d’émetteur fantôme » ne doivent pas supprimer une activation voulue.
5. Les messages proposés par Grok parlent trop du moteur. Employer des messages produit courts, avec valeurs effectives et cause lisible quand disponibles ; ne pas exposer des détails d’API à l’utilisateur.

## Contrôles à réaliser après API

| Commande | Dépendance |
| --- | --- |
| Activer la buse | Création, activation effective, arrêt confirmé et cycle de vie |
| Position X / Y / Z | Repère, unité, domaine admissible selon largeur/orientation ; six axes de pose complets avec les rotations |
| Rotation X / Y / Z | Repère, conventions angulaires, direction réellement injectée |
| Largeur du jet | Choix explicite rayon ou diamètre, unité, section et contraintes de placement |
| Débit | Quantité par temps, débit appliqué et motif de limitation |
| Vitesse d’injection | Unité et cohérence avec débit/section ; aucun alias trompeur « pression » |
| Manipulation directe et clavier | Même validation pour geste et champs ; annulation cohérente et focus conservé |
| Valeurs appliquées et capacité | État moteur effectif, quantité injectée/retenue/sortie selon contrat, plafond et cause |

Les clés `nozzle.*` de la réponse sont proposées, pas une API validée. Aucun champ ne reçoit de plage chiffrée inventée. La sauvegarde de la pose et des réglages attend RG26-8 ; aucune émission transitoire ni eau instantanée ne sont implicitement restaurées.

## États et messages proposés

| État confirmé ou en attente | Message produit / comportement |
| --- | --- |
| Désactivée | « Buse désactivée. » Les réglages peuvent préparer le prochain démarrage |
| Activation en attente | « Activation… » Aucun succès prématuré |
| Active | « Buse active. » Montrer le débit appliqué |
| Atelier en pause | « Émission en pause. » Conserver l’intention d’activation précédente |
| Arrêt en attente | « Arrêt de la buse… » Garder ce statut jusqu’à confirmation |
| Capacité atteinte | « Capacité atteinte : émission limitée. » Indiquer limite et débit effectif fournis ; aucune disparition silencieuse |
| Hors domaine | « Position non disponible. » Associer cause et valeur appliquée aux champs concernés |
| Mode incompatible | « Buse indisponible dans ce mode. » Cycle de vie terminé par le moteur, pas par le seul masquage |
| Erreur | « La modification n’a pas été appliquée. » Dernier état confirmé visible ; action de récupération selon contrat |

Les formulations de capacité/erreur seront adaptées au résultat exact : débit limité ou nul, demande rejetée ou bornée ne sont pas interchangeables.

## Acceptation future

Placer/orienter par les six champs puis par geste, vérifier les valeurs appliquées ; démarrer/arrêter, pause/reprise ; injecter près des limites et d’un obstacle ; atteindre la capacité sans perte silencieuse. Annuler le geste, perdre le focus, changer d’outil puis de mode ; simuler acquittement tardif et échec d’arrêt. Vérifier clavier, aides/erreurs associées, largeur 320 px et retour de focus. Tactile réel et stabilité physique restent des qualifications distinctes, non exécutées par Grok.
