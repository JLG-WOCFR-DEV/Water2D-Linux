# Points frontaux natifs et support de composition

3 octobre 2026, après RT3 `d8b9a77`. Le périmètre `native-observed-front-point-v1` acquiert le point retenu par la vraie passe frontale de Render3D, puis compare son support de composition aux huit nœuds du champ GPU. Il constitue une étape vers le panache volumique intérieur ; l’apparence d’encre 3D et un gain de fluidité ne sont pas encore qualifiés.

Le nouvel owner privé [inkNativeFrontGpu3d.ts](../../../src/inkNativeFrontGpu3d.ts) est opt-in. Le pipeline instrumenté distinct publie le point local f32 et les IDs dans un MRT entier, avec le même attachement frontal et son test de profondeur. Le programme historique se retrouve byte exact après retrait des seuls hooks de sortie. Le chemin par défaut ne crée aucune ressource N1. Le tag observe le gagnant du nouveau pipeline ; la neutralité mesurée ne lui attribue pas un gagnant identifié de l’ancien pipeline.

Le [contrat gelé](../2026-10-03-ink-appearance-3d/proxy-support-next-contract.md), le [plan](../2026-10-03-ink-appearance-3d/proxy-native-implementation-next.md), le [protocole préalable](protocol.md), l’[avis prélogiciel](pre-software-review.md) et la [revue finale favorable bornée](final-review.md) fixent et délimitent cette acquisition. Les résultats détaillés sont dans le [rapport logiciel](software-result.json), le [rapport GPU](gpu-result.json) et la [consolidation](evidence.json).

## Validation et neutralité

Le premier job logiciel `tmp_780385e1`, code 1, a réussi les 40 références pures et le lint puis échoué au typecheck TS2322. Son renderer exact est conservé dans [render3d-before-typefix.ts.history-1](render3d-before-typefix.ts.history-1). Une garde hôte capture `bgSph` avant les uploads ; aucune formule, assertion ni tolérance n’a changé. Le job suivant `tmp_0710eedd`, code 0, valide les 40 références pures, lint, typecheck, build et **1 210 tests / 156 fichiers**, dont 12 nouveaux tests d’ownership N1.

La campagne séquentielle `tmp_f9001aaf`, code 0, utilise quatre devices frais Apple Metal 3, Chromium 153.0.8010.12 : vraies populations 600 et 12 000, SSFR et hybride, capacité source 12 000, rayons visuels 15/32, eau claire puis injection passive. Les 16 observations utiles qualifient **108 points natifs, 108 comparaisons complètes et 864 comparaisons de nœuds**. Les 864 nœuds sont cumulés entre observations, sans prétendre former un ensemble globalement unique. L’oracle considère toute la population vivante canonique, sans sélection par concentration ou support mesuré.

L’erreur nodale maximale est `1,348750818808142e−7` et celle de concentration `3,214266519613318e−8`, sous les tolérances conservées. **4 915 200 pixels frontaux** sont comparés intégralement, zéro mot différent. Les **huit paires d’images finales d’eau claire** sont bit exactes, zéro octet différent. Aucune erreur GPU ou page n’est rapportée. Il ne s’agit pas d’une acceptation visuelle d’encre ni d’une preuve du rayon ou du consommateur optique final.

L’injection donne Q > 0 dans les quatre cas. Cinq numérateurs colorés natifs sont comparés à 600 particules ; **aucun à 12 000** dans la sélection préalablement déclarée. Les huit paires claire/injectée conservent bit exacts PV, alive, positions lissées, G, index, guide wave et draw archivés, ainsi que les IDs vivants. Les vitesses ne sont pas archivées : cette preuve porte seulement sur les buffers listés. Les 320 octets Sph/ENV/R sont les copies hôte des uploads f32 réels, pas un readback des uniforms GPU.

## Trois manques et décision

Trois points distincts, chacun présent en eau claire et après injection, restent sous le seuil de composition `f32(1e−4) = 0,00009999999747378752`. Tous appartiennent au code **owner1 de clip bac/solide**, à 12 000 particules et rayon visuel 32.

| Cas / requête | Pixel | Instance = slot | B depuis les texels GPU | B mathématique, borne supérieure |
|---|---|---:|---:|---:|
| SSFR / 3 | 380, 192 | 11 407 | 0 | 0 |
| Hybride / 5 | 428, 159 | 9 847 | 7,726739235823204e−5 | 7,726720697440625e−5 |
| Hybride / 7 | 269, 151 | 11 402 | 1,2447696830891842e−5 | 1,244767942244782e−5 |

Les coordonnées f32, bits, cellules, huit coins, identités et SHA des bruts sont conservés dans `evidence.json`, sections `missing` et `distinctMissing`. Les six occurrences ont une reconstruction stockée et une borne mathématique strictement sous le seuil, dans le domaine et sous la même identité de champ/source.

**Décision du §7 du contrat : `composition-h28-v1` est explicitement incomplète à ces points natifs de clip owner1.** `Bgeom-v1`, h28, le seuil géométrique 0,5 et les tolérances restent inchangés. Aucun nouveau H, normaliseur, c du propriétaire ou baisse de seuil n’est choisi. Owner1 ne certifie ni une surface libre, ni un segment liquide, ni la visibilité complète des opaques ; l’audit utilise `solids=[]`. L’ancien manque Fback conserve sa propre attribution et reste ouvert.

Une éventuelle composition-v2 demande un contrat distinct fondé sur la géométrie exhaustive fullCAP et les bornes des vrais proxies, indépendant de la caméra, de c et des B constatés, avec normaliseur et financement déclarés. Couverture, convergence, visibilité solide et refus devront être prouvés avant d’en faire un modèle complet.

## Ressources et intégrité

Les pics consolidés du périmètre M4+M5 compté atteignent **20 394 852 octets résidents / 27 490 292 octets simultanés**, sous 32/64 Mio. Ils incluent les copies source et le stage final. La mémoire totale renderer, pilote et copies hôte reste séparée ; `depth24plus` conserve son coût logique déclaré. Le device fournit 32 octets par échantillon et huit attachements ; N1 en requiert 24 et deux, sans nouvelle limite demandée.

Chaque cas détruit effectivement **147 buffers privés et 16 textures privées**, avec réservations finales nulles. Ce nettoyage normal est acquis matériellement. Les tests logiciels de maps retenues, stale, close et loss ne constituent pas une nouvelle qualification matérielle N1 de ces chemins.

La consolidation `tmp_d7de4c72`, code 0, vérifie les **314 sources/tests** et **253 références d’archives** : 128 bruts / 165 493 504 octets, 100 métadonnées, six sources WGSL compilées et 19 entrées exactes. Le [lecteur](consolidate.mjs) ne réexécute aucun solveur, renderer ou GPU. Les bruts `.u32` restent locaux et ignorés par Git ; leurs tailles, SHA et métadonnées sont versionnés. Les entrées gelées et les historiques rouges sont conservés séparément.

La suite M5 doit déterminer les contributeurs et ties du back MAX, les rayons/segments, les rôles des clips et la visibilité monde G, puis arrêter le modèle de composition si nécessaire, avant Beer/radiométrie O et panache réel dans l’application. Couverture native exhaustive, catégories proches, matériel lifecycle N1, autres GPU, FPS, p95 et OOM restent ouverts. Le navigateur de campagne est fermé ; le serveur Portly :4186 et la critique locale sont préservés. Aucun lot antérieur n’a été rejoué, aucun déploiement effectué.
