# N1 — revue statique avant logiciel

3 octobre 2026. Revue Astra des nouvelles sources N1, du hook Render3D, des tests d'ownership, de l'oracle et des lanceurs. Aucune commande de test, compilation, navigateur ou campagne GPU exécutée par le reviewer. **Avis statique favorable à la validation logicielle, puis à la campagne bornée uniquement si cette validation est verte.** Aucun succès global logiciel ni résultat matériel N1 n'est attribué par ce document ; le premier essai logiciel rouge et son correctif borné sont consignés ci-dessous.

## Périmètre de l'avis

Le profil est `native-observed-front-point-v1`. La vraie passe front utilise le nouveau pipeline, sa profondeur LESS/write, son BG/draw et un MRT entier `hit.xyz + pi16/slot16`. Le pipeline compilé est distinct du legacy. La comparaison intégrale du target0, même exacte, ne transforme pas ce point en winner de l'ancien pipeline et ne certifie aucun rayon, branche interne, back MAX, segment, G ou O. Le noyau h28 et les références historiques restent inchangés.

L'instrumentation est une addition de sorties restaurable byte-exacte vers `ellipsoidProgram`. Le sentinel de faute affecte le tag seulement. La capacité fragment est un override spécialisé, sans exposer un binding vertex-only à un nouveau stage. Les limites effectives demandées sont deux attachments et 24 B/sample ; aucun nouveau device n'est requis. Le chemin OFF n'instancie pas l'owner N1.

## Produit et cycle de vie relus

`create` et `prepare` préparent ressources/pipeline/group sous les scopes existants, puis revalident lease, source et génération après attente. Le préflight n'alloue rien et précède les uploads du renderer ; il contrôle les targets réelles, leurs formats/usages/dimensions, les buffers/plages préparés et les limites mémoire. La publication distingue le pipeline frontal réellement employé du packet legacy. Son courant dépend du renderer, du guide, de la source, des targets et de l'owner N1.

Le hook marque la publication soumise après le vrai `queue.submit`. Une lecture ne peut donc livrer un simple `begin` dont l'encoder n'a pas été soumis. Les callbacks sont protégés contre la réentrée renderer ; une erreur post-submit n'est pas un rollback annoncé. Le diagnostic distingue acquisition complète et neutralité `equal/different`, cette dernière restant une assertion séparée du harnais.

Les deux maps d'une lecture de queries appartiennent à une seule réservation busy. Les gardes source/publication/génération/fermeture précèdent `getMappedRange`. La fermeture retient les ressources en vol jusqu'au nettoyage ; une perte de device ferme l'owner indépendamment de la gate. Le latch de faute GPU n'est jamais effacé par une publication ou un ancien diagnostic nul. Ces propriétés sont préparées par douze tests avec mocks ; ils ne calculent ni WGSL, ni raster, ni profondeur matérielle.

## Recette et oracle relus

Quatre couples 600/12 000 × SSFR/hybride, rayons15/32 séparés, clear puis véritable injection sans pas physique intercalaire. Les huit quotas sont décidés à partir des inputs et projetés avant lecture des tags/A/B. Les doublons, absences et pixels hors viewport ne sont pas remplacés. Seule la sous-liste copiable est envoyée à l'owner ; l'oracle conserve le dénominateur complet avec une correspondance bijective.

Les corrections demandées pendant cette revue sont présentes dans le browser relu : objets `{pixel,label}` conformes à l'API ; branche explicitement non acquise si aucune query copiable ; archive binaire des320 B d'uploads hôte Sph/ENV/R ; comparaison de ces trois ensembles de bits entre préparatoire et natif ; descripteurs exhaustifs comparés à la publication native courante ; non-vacuïté fondée sur une comparaison complète des huit coins ; nettoyage inconditionnel même si l'archivage des shaders échoue. Les maps des coins reprennent un borrow field courant avant accès aux octets, ce qui rejette une fermeture que le seul numéro de révision ne détecterait pas.

Tous les points natifs qualifiés produisent leurs huit coins avant A/B. L'oracle compare les nœuds à tous les porteurs vivants de CAP, sans utiliser l'index du champ ni fabriquer un objet F historique. Interpolation rationnelle des texels f32 stockés et champ mathématique f64/outward restent deux modèles distincts. Seuil inclusif, identité8, fieldRevision, census anti-omission, ordre des coins et réserve512 restent contrôlés. Une divergence des modèles ou un point hors domaine est non acquis, sans hausse de h. `solids=[]` conserve son attribution sans occultation, sans certification des opaques réellement affichés.

Les quarante mires pures déclarées ont passé le premier essai parent consigné ci-dessous. Elles couvrent notamment packing unsigned, -0/subnormaux, invalides, identité/draw/slot/alive, quotas, copie sparse, tous les points, ratio de sommes, seuil et tail32769. Elles n'attribuent pas de raster matériel. Le succès d'exécution d'une recette peut coexister avec une qualification partielle ; chaque couple revendiqué exige au moins un point natif et une comparaison utile des huit coins.

## Mémoire et preuves à obtenir

N1 réserve `28P+2S8+320+U+256Q`, soit13 519 424 B à640×480/Q8/U256. M4, proxy, champ AB, copies pleine CAP output+stage, coins131072 B, fullfront2S8 et captures finales sont additionnés selon leur coexistence sous32/64 Mio ; profondeur4 B/texel reste logique. Le harnais headless évite une lecture tardive de swapchain. Les captures finales clear sont distinctes de la comparaison préfiltre du target0 ; elles ne qualifient aucune apparence d'encre.

Les lanceurs conservent des rapports neufs, les bruts avant assertions, les inputs exacts et leurs hashes avant/après ; les JSON produit sont inclus dans l'inventaire. Le parent doit obtenir logiciel vert avant toute campagne GPU, puis contrôler les preuves matérielles, les limites effectives archivées, le nettoyage instrumenté et les qualifications non vides. L'absence de gain FPS, de qualification OOM, d'autre GPU, de back ou de livraison M5 demeure explicite.

Les derniers raccords ont été relus : `--phase=cpu` est transmis au nouveau runner pur ; les limites effectives N1 sont archivées depuis le device courant ; le browser vérifie le pipeline instrumenté distinct du legacy, son BG réel et sa publication soumise. Aucun blocage statique restant n'a été identifié sur cet état. Aucun ancien document, source physique ou oracle historique n'a été modifié par cette revue.

## État relu et gel

Le premier logiciel parent `tmp_780385e1`, code1, a passé les six contrôles de syntaxe, les40 mires pures et le lint, puis s'est arrêté au typecheck TS2322 : `bgSph` pouvait être `undefined` dans le type du nouvel objet `nativeTargets`. Le rapport `software-result-1791018902866.json` conserve `sourcesUnchanged=true` et `inputsUnchanged=true`. Ni build/suite globale ni GPU n'étaient acquis par cet essai.

Le renderer rouge exact est conservé dans `render3d-before-typefix.ts.history-1`, SHA `7bc6cffcd16edef6fbc4a32f35956a23dccca78dcc79449f9e8410b64a1a47c7`. Le diff relu ajoute uniquement `if(!bg) throw new MaterialError('unsupported')` après capture du BG et utilise cette constante validée dans `nativeTargets`. Cette garde reste avant les callbacks et avant `frameUnreserved`, donc avant les uploads et effets de frame. Les lois, WGSL, allocations, tests et oracle n'ont pas été modifiés par ce correctif. Les SHA owner/tests/oracle ont été recoupés inchangés. Avis favorable à la relance logicielle sur le renderer corrigé ; le résultat de cette relance reste à obtenir.

| Fichier | SHA256 |
| --- | --- |
| `src/inkNativeFrontGpu3d.ts` | `ec546ab6c349d7299eb3857d4786294cb0b4c722089a55d40d266cc5b0876a6c` |
| `src/render3d.ts` | `ec5ca0a8261c3c2f85d22ca74efd225c1ec28c13cf29dbb4169022db3ab63769` |
| `tests/inkNativeFrontGpu3d.test.ts` | `73a3848fc211e809409aac1712413f67e071a6065a14f65e0652fdea829447ab` |
| `proxy-native-front-oracle.mjs` | `91ad30f7cbd5091956846a40e43e6b2e0115ef2995a9047b4c91700b60b2e9a8` |
| `run-cpu-native-front-oracle.mjs` | `4c8d40dfbc06f7deb113f773efd9114e9c8e70f7a0cfe947152302db9f124c0e` |
| `browser-native-front.mjs` | `cc8b523fdbb23f4e67d21a244e868589473305d5c70f281b9ecec8932b5c1c43` |
| `software.mjs` | `b45cc1ba7d6e168065367496921333abf918c59c9c46896a629329227059ef00` |
| `gpu.mjs` | `3cf8c7a145d146788455b8e40460d60954456f988634083bc12b8e35c8397f6d` |
| `inventory.mjs` | `5f7a40c8ba240639a5a28606f0f9dfce0595cb0a1b3a8890bfb8985bbb6302ae` |
| `protocol.md` | `1576aa5ed07fd302c03db6c507174eb0af7405b3f2fbf9e0d22cd2207e12893d` |

**Revue GEL pour les exécutions parent.** L'avis porte sur cette préparation et ses limites ; les futurs résultats devront distinguer logiciel, matériel, sous-profils utiles ou non acquis, neutralité du canal préfiltre, neutralité finale clear et support ponctuel. Il n'autorise aucune attribution à back, aux rayons, aux segments ou à l'apparence volumique M5.
