# Immersion et sable · 26 décembre 2026

Branche `feat/immersion` depuis `bbe1ed76`. À juger en local. La version à 45 expériences publiée sur Claude Artifacts le 26 décembre ne contient pas ce lot.

## Essayer

- **Fenêtre de Snell** — activer « Son de l'eau » dans Vue. Plonger, agiter l'eau, puis remonter. Les sons déjà présents perdent leurs aigus sous la surface. Une brève aspiration accompagne l'entrée, un son plus clair la sortie. L'activation du son sous l'eau reste silencieuse jusqu'au prochain événement. Les transitions sonores sont coupées en pause.
- **Traverser les vitres** — avancer la caméra dans le bac puis revenir. Le passage dépend de l'œil dans le repère du bac et de la hauteur locale relevée pour le pointeur. Une marge de 5 mm de chaque côté limite les bascules sur les rides. Les hauteurs ne décrivent pas une poche d'air sous une lame ou un jet isolé. Hors des scènes où les colonnes sont utilisables, seule la commande de plongée sert de repère.
- **Sortie de l'eau** — de petites gouttes dévient l'image après l'anticrénelage. Elles glissent et se résorbent en 2,4 secondes au plus sur l'horloge de la caméra, même en pause. Un nouveau plongeon les efface. Quand le système demande de réduire les animations, elles sont absentes.
- **Plage** — envoyer une forte impulsion du batteur. Après le reflux, chercher la ligne plus sombre qui reste sur le haut de la pente. La couche superficielle du sable garde sa couleur humide puis sèche progressivement.

## Conception

Les fréquences, les durées, la taille et la densité des gouttes sont des choix de rendu. La synthèse Web Audio reprend le bruit généré pour les écoulements, avec un filtre commun à tous les sons. Le post-traitement relit l'image HDR existante, sans texture supplémentaire.

Sur « Plage », la passe de mouillage étend son tampon de 8 Kio. Elle relève les contacts de l'eau avec la face haute de la boîte inclinée sur 256 × 8 points. Le film décroît exponentiellement avec un temps caractéristique de 7 secondes simulées. Il se fige en pause et repart à zéro au retour arrière, comme les autres traces visuelles du moteur. Seul le matériau sable l'affiche. Aucun échange d'eau avec un milieu poreux n'est simulé.

## Vérifications locales

- Le premier essai en pause a révélé un défaut. Avant le premier pas, la carte de hauteur contient partout la valeur « vide ». La détection utilise désormais les volumes d'eau initiaux à cet instant. Dès que la première hauteur calculée arrive, elle prend le relais.
- Sur la GTX 1070 sous Vulkan, `node scripts/immersion-check.mjs --base=http://127.0.0.1:4619` vérifie la plongée au démarrage en pause, le filtre audio et la traversée de la surface au zoom libre après un pas. À pose fixe, 916 pixels sur 576 000 changent de plus de quatre niveaux sur le canal rouge à 0,25 s et aucun à 2,4 s. Sur la plage, 230 points secs au départ gardent une humidité décroissante 2,8 s après la commande du batteur. La pause garde le film intact et sa remise à zéro le vide.
- `npm run liquid:suite` avant et après sur 66 034 particules donne les mêmes empreintes avec et sans objets, les mêmes résultats au repos, après impulsion, en apesanteur et pour les quatre masses volumiques. Dérive relative au repos de 0,00973 % à 10 s. Seule la durée du calcul varie. Aucun chiffre de cadence qualifié.
- `scripts/sound-check.mjs` et contrôle de démarrage de Fenêtre de Snell, Plage et Le bac au repos réussis. Pour ce dernier contrôle, adaptation locale de `liquid-smoke` avec Chromium sans fenêtre et lecture directe du rendu WebGPU. Aucune erreur de page, de console ou de GPU.
- Le test de conservation sur vitre prend parfois plus de 5 s sous charge. Dans un commit séparé, seul son délai passe à 15 s. Les 1 440 pas et toutes les assertions restent en place.

- Un essai complémentaire avec la réduction des animations activée confirme que la remontée laisse la lentille sèche.
- `npm run verify` réussi avec 1 167 tests et 35 modules WGSL. Vite signale la taille du paquet de shaders (692 ko minifié, 200 ko gzip).

Rendu et écoute à juger. M4 et Safari non vérifiés.
