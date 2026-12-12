# Cycle du 12 décembre · Claude, priorité 1 (fiches 9, 5 et 4)

Plan : [plan d’amélioration](../plan-amelioration-2026-12.md). Base `fedc84bb`, paquet construit par
`node scripts/build-artifact.mjs`, GTX 1070 sous Vulkan, Chromium sans fenêtre, serveur local sans réseau.

## Fiche 9 · Le paquet de l’artefact

Nouveau banc : `node scripts/artifact-check.mjs` (après `build-artifact.mjs`). Il sert `output/artifact/` sous un préfixe
de chemin, sans réécriture ni compression. Il vérifie que les 40 cartes de l’accueil mènent à une expérience du catalogue
et que leurs vignettes se décodent. Il ouvre l’atelier, puis chacune des 40 expériences par lien direct, et recharge
chaque page. Pour chaque page, il attend que l’horloge simulée avance. Il ouvre aussi un lien partagé contenant le gros
rocher (`scripts/artifact/share-code.ts`). Il signale les requêtes en échec, les erreurs de page et de console, et les
erreurs de validation WebGPU. Il écrit le manifeste (chemin, taille, sha256). L’option `--published` compare ce
manifeste avec la liste `list_files` de la version en ligne.

**Défaut trouvé et corrigé : les scènes à plusieurs liquides s’arrêtaient dès la première image depuis le
10 décembre.** Dans le paquet v26, « Tour de densité » affichait « La simulation s’est arrêtée ». La cause : le passage
« huile » du rendu (`oilCompositeFs`) ne dessine pas la vue de pression ajoutée le 10 décembre (`82228f5a`). Sa mise en
page automatique n’a donc pas de liaison 57, et le groupe commun la lui passait quand même : WebGPU rejetait le groupe,
puis toutes les images. Désormais la liaison 57 ne va qu’au passage ordinaire, et la liaison 24 qu’au passage huile
(`WaterRenderer.ts`). Un test (`nextWaterShader.test.ts`) parcourt les appels des deux points d’entrée. Il vérifie que
chaque liaison du groupe commun est atteinte par les deux. Il échoue sur l’ancien code.

Scènes porteuses d’un second liquide : Tour de densité, Vinaigrette, Miel, Courant de densité, Doigts de Rayleigh.
Seule Tour de densité a été vue en échec dans le paquet v26. Les quatre autres en ont la cause, sans avoir été
rejouées sur v26. Un bac où l’on verse du miel ou de l’huile au robinet est sans doute touché aussi (non vérifié).

**Après correction, les 40 expériences démarrent et leur horloge avance, au premier chargement comme au
rechargement.** Aucune erreur WebGPU ni requête en échec. Seule absence : `hero.jpg`, gardée de la version publiée.
L’atelier est prêt entre 6,2 et 8,0 s en local (6,4 à 6,9 s pour la plupart des scènes ; Aquarium qui déborde 8,0 s,
Fontaine à vasques 7,6 s).

Autres constats :

- La description de `app/index.html` annonçait 34 expériences : corrigée à 40. Le banc compare désormais ce nombre au
  catalogue.
- Le bouton Partager n’existe plus depuis `63b61da4` (« no share button »). L’atelier lit toujours un lien `?r=` : le
  rocher y revient, mais sous le nom « Galet 1 » et non « Gros rocher 1 ». Le code `?r=` est effacé de l’adresse
  après lecture : un rechargement rouvre l’expérience telle qu’elle a été conçue, sans les objets du lien.
- Pas encore fait : la lecture de l’artefact en ligne (claude.ai, derrière connexion) et l’essai sur appareil réel.

## Fiche 5 · La première minute, déroulée par script

`node scripts/first-minute-check.mjs [--touch --width 390 --height 844]`. Le script suit le parcours : accueil →
« Ouvrir l’atelier » → geste d’agitation → Ajouter → Gros rocher → retour arrière au clavier (curseur de temps, touche
Début) → rechargement. Le même parcours passe en 1280 × 800 et en 390 × 844 tactile.

| Étape | Temps écoulé | Ce qu’on obtient |
| --- | --- | --- |
| Accueil | 0,2 s | Un lien vers l’atelier libre (« Ouvrir l’atelier ») et 40 cartes |
| Atelier prêt | 6,3 s | Bac vide, horloge à 0 |
| Agiter | 8,5 s | L’eau bouge, horloge à 2,2 s |
| Gros rocher | 11,6 s | Objet présent. Sur ordinateur, sa fiche s’ouvre d’elle-même. Sur téléphone, non |
| Retour arrière (Début) | 14,1 s | Horloge à 0, rocher retiré. Sur ordinateur, la fiche reste ouverte et vide (« Sélectionnez un objet ») |
| Rechargement | 21,6 s | Bac neuf : tout est perdu, sans avertissement |

Obstacles pour le protocole :

1. **La consigne ne tient pas dans « Le bac au repos ».** Cette expérience ne propose qu’agiter et tourner ; le menu
   Ajouter n’y apparaît pas. Le gros rocher s’ajoute dans l’atelier libre ou dans une expérience qui propose de saisir
   ou de lancer. Il faut ouvrir le parcours depuis l’atelier libre, ou ajouter Ajouter à « Le bac au repos ».
2. **Retrouver sa composition n’a pas de chemin.** Il n’y a ni bibliothèque ni bouton Partager. Le retour arrière vit
   dans l’onglet, et un rechargement efface tout. La tâche « enregistrer et retrouver » du protocole est impossible
   aujourd’hui. C’est le premier candidat de la fiche 8 : remettre un lien, ou enregistrer sur l’appareil.
3. Le retour arrière par la touche Début ramène à 0 s, pas juste avant l’ajout. À la souris, il faut viser le bon
   instant sur le curseur. Seul l’essai avec des personnes dira si c’est un obstacle.
4. Après un retour arrière qui retire l’objet choisi, la fiche d’objet reste ouverte et vide (sur ordinateur).

Le script ne dit pas où une personne hésite. L’essai à cinq personnes reste à faire.

## Fiche 4 · Décisions O1

La revue du 10 décembre attend toujours le verdict. Les questions précises sont posées à l’utilisateur :
Faraday (bord de l’eau peu profonde), Tempête (vitre lisible), contact de l’eau sur le rocher, séparation des jets de
Torricelli. Les réponses iront dans le journal O1.
