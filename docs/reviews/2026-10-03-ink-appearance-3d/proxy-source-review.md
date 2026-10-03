# M5-P — revue source Astra avant validation

3 octobre 2026. Relecture statique du nouveau `inkProxyGpu3d.ts`, des adaptations host `render3d.ts`, `inkProxyProducer3d.ts`, `inkRenderSource3d.ts`, `sim3d.ts`, `heightfieldSurface3d.ts`, et des tests `inkProxy3d.test.ts`. Référence : [proxy-contract.md](proxy-contract.md), ouvert après le checkpoint A/champ `9df71673d664f4cb6ef1a3bf2b1604c5aa9e7f8c`. Aucun runtime, build, test ou GPU lancé par le reviewer. Aucun résultat matériel M5-P n'est disponible à cette revue.

## État de la revue

**Avis source favorable borné pour passer à la validation logicielle, puis à la campagne M5-P.** Les réserves concrètes de cette relecture sont corrigées dans les sources relues : garde des tokens/dimensions avant effets, gate après callbacks, vrais bindings, staging avant diagnostic et séparation des borrows/préparation. Aucun blocage source restant identifié. Les tests présents sont des tests logiciels avec buffers et maps simulés ; ils n'évaluent ni le nouveau WGSL, ni les géométries, ni le support h28. Cet avis ne qualifie pas leur exécution.

## Frontière de publication

`Render3D` conserve les entrées effectivement utilisées pour créer `bgSph`. Le snapshot préparatoire est construit depuis ce témoin, avec les sept références et plages ; il vérifie aussi leur concordance avec les champs courants et les sources du Sim. Cela évite de certifier des champs nouveaux alors qu'un ancien bindgroup reste publié. Le profil compute initial refuse explicitement les plages partielles/non nulles, au lieu de changer silencieusement le domaine bindé.

Les trois branches de draw restent distinctes : direct, indirect particules, indirect surface. Le compute lit le vrai count indirect, vérifie sa capacité, puis écrit tous les slots C ; ni N hôte ni les comptes de LOD affichés ne remplacent ce recensement. Les types de draw1/2 ont été corrigés pour correspondre au contrat. Les guards source avant borrow, le témoin du bindgroup et les comparaisons pipelines/options/comptes/guide limitent la publication à l'état réellement emprunté.

`withInkProxyInputs` et le borrow Sim/guide sont synchrones. Acquisition et frame opt-in exigent `source.isBorrowed()` : conserver seulement l'objet source après son callback ne protège pas les mutations du Sim. Dans le sens inverse, `canPrepare` exige l'absence de borrow Sim, renderer **et guide**, y compris un callback guide indépendant sur une publication antérieure. Cela interdit de lancer des allocations asynchrones avant le rejet tardif d'une Promise par le callback. Après leur retour, la lease reste détenue par l'appelant : `owner.prepare` crée et valide les groupes sous scopes, puis revérifie source/renderer/guide avant de publier. `preflight` est readonly et `encode` n'alloue ni groupe ni pipeline. Une identité de contenu nouvelle peut réutiliser les mêmes groupes si les ressources et plages demeurent identiques ; il faut toujours les nouveaux inputs courants pour cette frame.

Le préflight obligatoire précède `_maxPass`, numéro de publication, paramètres temporels, uploads et encode. Les callbacks sont gardés contre les mutations/réentrées ; les contrôles du gate après préflight, après encode et avant submit ont été ajoutés. La garde de caméra construit le R f32 sur un objet de préparation pour éviter de modifier les caches de matrices du renderer avant admission. Guide, ptR et paramètres effectifs non finis sont refusés avant les écritures. ENV inconnu après upload OFF donne `source-unavailable` ; les shadows uniformes sont hôte et opt-in seulement.

Le guide a sa propre génération/fermeture et ses révisions de niveau, domaine, reset et pas publié. La fraîcheur ne dépend plus de stepCount seul. `InkRenderSource3D.isCurrent` vérifie le propriétaire M4 réel, fermeture/faute connue, huit tokens et références pertinentes ; l'option dérivés contrôle smooth/G/sélection. Elle reste utilisable après le callback pour empêcher une livraison ancienne après step/reset/dispose sans nouvelle frame renderer. Ces adaptations host ont leur propre provenance ; les anciens résultats A/champ ne sont pas réattribués au nouveau SHA.

## Paquet et nouveau compute

Le plan déclare exactement paquet `256+80*C`, uniforme aligné et staging diagnostic64 B, soit960 576 B à12k et2 888 256 B à36 096 avec alignement256. Les extents stockés restent les valeurs historiques observées ; aucun index ni bbox certifiée n'est publié. Le nouveau module concatène le programme ellipsoïde historique entier et les entrypoints d'extraction ; les snippets centre/extents et le préfixe du déterminant proviennent de ce programme. Le diff courant ne modifie pas les programmes physiques, front/back ou guide.

La passe clear conserve le mot de faute persistant ; clear/extract/finalize sont séparées et le census couvre C. Les instances hors draw, absentes, valides et invalides ne sont pas confondues avec la contribution raster. Les limites de code/source, les données non finies, alive et l'identité matière donnent des flags, jamais une troncature de candidats. La géométrie ne lit ni c ni A/B ; le slot source ne permet pas une concentration propriétaire.

Les layouts compute sont déclarés par entrypoint ; le binding du draw direct utilise le contrôle en lecture storage, les deux draws indirects leur vrai buffer. Aucun usage COPY_SRC des uniforms ou indirects historiques n'est ajouté. La compilation réelle et la validité des layouts restent à prouver : des mocks de createComputePipeline/getBindGroupLayout ne suffisent pas.

## Mémoire et livraison

Le budget compare M4 8/16 Mio et commun M4+M5 32/64 Mio, avec contexte externe et candidat. `readDescriptors` réserve le paquet de staging entier avant son premier diagnostic copy/submit, et le revérifie avant allocation et livraison. Le staging de64 B est déjà résident. L'appelant doit fournir tous les champs/owners retirés/stages externes dans le contexte ; aucun gestionnaire global de ces ressources n'est déduit de ce module isolé.

Une lecture garde `busy` pendant les scopes/maps ; preflight, autre lecture et borrow imbriqué sont refusés. Fermeture/device.lost invalidant une map ne détruit pas le stage en vol avant nettoyage, et la vérification de livraison précède l'accès aux octets mappés. Les flags host sont latched : un diagnostic ultérieur zéro ne les efface pas. La lecture de descripteurs refuse un diagnostic faulted. Le borrow brut `withDescriptors` est diagnostique seulement ; ses octets, éventuellement pending, ne constituent pas une publication géométrique ou d'image validée.

## Dernières corrections et preuves à produire

Dernière garde relue : `frame` borne serial/allocation safeInteger et publication suivante en u32 ; les quatre dimensions sont entières et dans1..u32. Le préflight owner borne les tokens source/guide ; les valeurs issues du LOD et la CAP sont elles aussi bornées avant packing. Le contrôle défensif dans `encode` n'est donc plus le premier refus attendu de ces valeurs. Les tests ajoutés discriminent exhaustion, dimension nulle/fractionnaire/hors u32/NaN, source retenue hors borrow et préparation depuis borrows Sim/guide ; leur exécution reste à produire. Les refus avant stage et les plages bindées ont été relus séparément.

Le getter `status` décrit le dernier paquet validé ; les livraisons effectives contrôlent aussi `packet.isCurrent`. Un futur consommateur ne doit pas déduire la fraîcheur d'une image ou d'une scène du seul mot `complete` de ce getter, sans identité/validation correspondante.

Les tests logiciels doivent être exécutés sous Portly par root avant la campagne. La campagne doit établir provenance, exhaustivité des descripteurs réels, trois branches de draw, oracle indépendant, clips/raster, support h28 mesuré, budgets et vrais maps retenues. Les témoins de support manquant restent rouges utiles ; ils ne doivent pas être éliminés en changeant population, rayon, seuil ou noyau. Les enclosures de la matrice effective sont distinctes d'une certification de tous les points acceptés par les fragments f32.

Aucun avis G/O, Beer, union de proxies, image d'encre, capture native, gain FPS, OOM ou autre famille GPU ne découle de cette revue.

**GEL documentaire de cet avis après relecture des dernières gardes.** Les résultats logiciels et matériels suivants feront l'objet d'une attribution explicite, sans réécrire les preuves A/champ historiques.
