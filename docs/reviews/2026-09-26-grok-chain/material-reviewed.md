# RG26-2 — Interface matériau, proposition relue

Préparation reçue de Grok, puis corrigée par Codex. **Ce document prévaut sur les disponibilités proposées dans `02-response.json` ; aucune nouvelle API matériau n’est livrée par cette mission.**

## Corrections de relecture

- `baseColor` n’est **pas** disponible comme sélecteur de couleur : le moteur a un poids de contribution du corps de l’eau, ce qui ne constitue pas une API couleur RGB. L’étiquette `ship-now` de Grok est rejetée.
- Un sélecteur Réaliste/Artistique n’est pas du simple habillage : il dépend d’un contrat d’état et de rendu. Ne pas le livrer avant ce contrat. Réutiliser le niveau Simple/Laboratoire existant plutôt que créer un deuxième sélecteur.
- Ne pas confondre réflexion d’environnement, terme spéculaire et pondération Fresnel. La réflexion autonome demandée reste à définir avec le moteur ; son classement comme simple alias n’est pas accepté.
- L’absence d’un contrôle Transmission ne doit pas masquer la réfraction déjà fonctionnelle. Les capacités réelles du backend déterminent la visibilité.
- Les presets ne doivent pas imposer que toute eau turquoise soit une teinte artistique : l’absorption et la diffusion peuvent contribuer selon le contrat optique. Aucune valeur de preset n’a été validée.
- Réinitialiser un groupe restaure les paramètres de ce groupe ; cela se distingue du simple retour au mode réaliste, qui conserve les réglages artistiques pour un retour ultérieur.

## Carte de réalisation

| Option demandée | Décision après relecture |
| --- | --- |
| Couleur de base | API couleur à définir, distincte du poids actuel de couleur du volume |
| Absorption RGB | Réutiliser les coefficients existants ; aides par canal intégrées via RG26-0a |
| Opacité | Attendre définition couverture/transmission ; override artistique explicite si retenu |
| Rugosité | Nouvelle rugosité de base à exposer après contrat de shader |
| Transmission | Définition optique et relations avec épaisseur/IOR avant interface |
| IOR | Réutiliser le contrôle existant |
| F0 | Affichage calculé, en lecture seule dans le mode physique ; pas encore ajouté à l’UI |
| Spéculaire | Réutiliser la pondération existante |
| Réflexion | Définir la correspondance exacte, sans nouveau curseur homonyme approximatif |
| Réfraction | Réutiliser le terme existant ; aucune suppression liée à une API future absente |
| Environnement | Définir l’intensité d’environnement, conserver les commandes de lampes |
| Luminosité | Définir exposition/gain et son périmètre, sans changer silencieusement l’énergie des lampes |

Trois intentions de presets : **Eau claire** (fond lisible, faible teinte), **Turquoise** (bleu-vert sans saturation des reflets), **Sombre** (atténuation plus forte, silhouette et reflets lisibles). Le moteur fournit d’abord valeurs, espaces colorimétriques, limites et scènes témoins. Grok prépare ensuite les contrôles, l’aide, le reset et l’expérience de choix des presets.

Les réglages de cette interface future ne sont pas exportés par magie avec `SceneDocument` v1. Définir la sauvegarde avec RG26-8. Métal, clearcoat, émission et Toon restent RG26-7.

## Acceptation à exécuter après API

Tester modification et reset de chaque effet, lampe éteinte/allumée, vue aérienne/immergée, retour d’un autre renderer, puis sauvegarde selon le contrat réellement implémenté. Au clavier et à 320 px, valeurs et aides restent accessibles. Évaluer les presets en mouvement et à état de simulation égal pour un A/B ; cette mission documentaire n’exécute aucun de ces tests.
