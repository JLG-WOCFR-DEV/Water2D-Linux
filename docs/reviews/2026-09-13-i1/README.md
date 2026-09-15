# I1 — diagnostics, particules et Splash

13 septembre 2026. **La barre demandée est accessible dans les trois expériences. Le Splash agit sur les vitesses des particules existantes.** Le [piston](piston.md) est également livré localement. La [poussée directe](stir.md) est aussi corrigée et vérifiée localement ; [Q1](../2026-09-13-q1/README.md) les a rejoués sur Apple. Le tactile matériel reste ouvert. Comparaison : [référence TSL et contrat](../2026-09-13-water-ux-audit/reference-tsl.md).

## Livraison locale

- Icônes Eau, Particules et Splash, avec noms accessibles et infobulles. Sélecteur Surface / Normales / Profondeur / Épaisseur en 3D. Les diagnostics supplémentaires du laboratoire restent disponibles et synchronisés.
- En coupe 2D, les intitulés décrivent les données calculées : normales du champ, profondeur sous surface, densité du champ. La densité 2D n’est pas présentée comme une épaisseur volumique 3D.
- La vue Particules utilise des points distincts. Le rayon réglé pour la reconstruction de l’eau est conservé. Les billboards 3D n’affichent pas les objets opaques ; leurs données restent dans la scène et le retour Eau retrouve leur rendu.
- Le retour Eau restaure le moteur de surface précédent. Un diagnostic volumique depuis le moteur heightfield passe à Hybride, car le premier ne fournit pas ces termes. Le choix de moteur visible suit cette transition.
- Splash : une demande consommée au prochain pas physique, sans ajout de particules ni réinitialisation. Noyau radial continu, vitesse bornée, centre proche de la surface et impulsion vers le haut. CPU 2D et GPU 2D/3D partagent le même profil analytique. Le guide heightfield reçoit aussi une perturbation ; cela ne remplace pas l’impulsion particulaire.
- Splash désactivé en pause, pendant une transition et au chargement. Les changements de vue restent utilisables en pause. Les boutons retrouvent le focus après leur opération ; les commandes sont désactivées à l’annulation de la scène ou à l’erreur fatale présentée par le boot.

## Preuves

Le banc [splash.html](splash.html), servi par Vite, exécute le **kernel de production** sur les buffers GPU puis expose son rapport dans le DOM. [Résultat](splash-gpu.json) : Apple / metal-3, aucune erreur, écart maximal CPU/GPU nul dans les cas 2D et 3D. Deux impulsions successives ; centre, demi-rayon, bord, particule inactive et slot hors compte actif. Les positions physiques, flags d’activité et composantes non concernées sont conservés. Ce petit banc vérifie le kernel, pas à lui seul le placement dans toute scène ni le timing de chaque clic applicatif.

Vérification applicative avec le navigateur Codex, sur le serveur Portly :

| Parcours | Observation |
| --- | --- |
| 2D | Splash produit une vague réelle ; particules et champs visibles. [Splash](splash-2d.png), [particules](particles-2d.png) |
| Bassin PBF | Les quatre vues sont accessibles sur une scène figée. [Normales](normals-3d.png), [profondeur](depth-3d.png), [épaisseur](thickness-3d.png) |
| PBF, Splash calibré | Gouttes visibles au-dessus du nuage. [Capture finale](splash-particles-3d-final.png). Aller-retour Particules → Eau en pause : 6 000 particules et t=8,98 s conservés dans le HUD |
| Eau + objets | Splash garde le focus ; en pause, Splash désactivé. Aller-retour : 6 000 particules, un objet et t=18,12 s conservés ; aucun avertissement/erreur dans les logs lus. [Particules](flex-particles.png), [eau](flex-water.png) |
| Mobile 360×800 | Barre sans débordement horizontal, boutons 44×44. [Capture](mobile-2d.png) ; elle précède le passage du retour « Splash » en annonce accessible seule |

Les captures `particles-3d.png` et `splash-particles-3d.png` conservent les premiers essais : points trop grands et impulsion trop profonde. Les variantes `*-final.png` portent les corrections. Les captures de développement ne sont pas des captures du bundle de production.

## Validation logicielle et limites

- Suite complète avant les derniers ajustements de focus, de libellé et de calibration : **800 tests / 112 fichiers**, build et lint verts, Portly `tmp_72e7fb5c`.
- Après ces ajustements : **build, lint et 26 tests ciblés verts**, Portly `tmp_4c3437b6` (Splash, boot, panel). Bundle : `main-BVFRQMZp.js`, `main3d-BtENoJ5g.js`, `index-Dci9LLpL.js`.
- Une collision d’identifiant 2D/3D détectée par le test panel a été corrigée avec des identifiants 2D distincts. Une erreur de compilation WGSL due au nom réservé `meta` a été corrigée avant l’exécution GPU verte. Aucune assertion existante n’a été affaiblie.

La poussée directe avec l’outil Agiter a depuis reçu ses réglages et sa [validation dédiée](stir.md). Ces premières captures ne la qualifient pas à elles seules. **Piston livré depuis cette première passe** : voir son [rapport dédié](piston.md) pour les preuves GPU de conservation et le build courant. Les gestes continus, annulations et cadences ont depuis été traités dans le [rapport de poussée](stir.md). Prochaine étape applicative : finition W1. Restent aussi la finition W1, les lampes L3–L5, l’ergonomie U1 et Q1. Aucun chiffre de FPS sous la charge partagée ne vaut qualification p95 ou C8.
