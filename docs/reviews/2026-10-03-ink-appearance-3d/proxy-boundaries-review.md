# M5-P — revue finale bornée des frontières et huit coins GPU

3 octobre 2026 — Astra. Lecture des sources déjà revues, des rapports CPU/GPU, de la consolidation et du contrôle reset. Aucun runtime, nouveau calcul d'oracle ou campagne lancé par le reviewer. Seul ce nouvel avis est rédigé ; les anciens avis conservent leur état historique.

**Avis favorable à l'acquisition des résultats diagnostiques effectivement présents. La qualification générale des frontières M5-P reste partielle.** Les preuves établissent les comparaisons F80 et les huit coins A/B décrits ci-dessous ; elles ne livrent ni rayon/gagnant natif, ni géométrie G complète, ni optique O ou apparence d'encre produit.

## Preuves et attribution

| Validation parent | Résultat et périmètre |
| --- | --- |
| CPU `tmp_917f4005` | 40/40 nouvelles mires pures ; aucun produit exécuté |
| Base `tmp_9f6db158` | 12 sessions600/12 000×SSFR/hybride, profils prédéclarés |
| Émission corrigée `tmp_d3bf028f` | 4 sessions, 12 observations fixes0/12/24, 32 nouveaux IDs par session |
| Intégrité `tmp_00e5ff5e` | 178 bruts,88 207 396B ;246 métadonnées,11 303 344B ;10 archives WGSL,5 sources distinctes |
| Consolidation `tmp_ed933c80` | Recoupement des comptes, naissances et artefacts rouges conservés |

Les codes0 sont consignés par le parent ; les JSON lus sont verts, sources suivies inchangées et erreurs GPU/page nulles. Rapports : [CPU](proxy-boundaries-cpu-result.json), [base](proxy-boundaries-gpu-base-result.json), [émission](proxy-boundaries-gpu-emission-result.json), [intégrité](proxy-boundaries-evidence.json), [synthèse](proxy-boundaries-summary.json).

CPU/base gardent le browser historique SHA `7d095c565dbb998570ac6ea16d6464c86cb33fab887efbc884bd00f51f1d1dbb`, disponible dans `.history-1`. L'émission corrigée utilise `95c4de60cfd465204a158b61698efb18e6b33bcff4adb5b5d759f99043c0d72d`. Le changement est celui de la [revue reset](proxy-boundaries-reset-followup.md), pas un changement d'oracle, de shader ou de résultat attendu. La base et CPU n'ont pas été rejoués pour changer leur attribution.

La correction du consolidateur porte seulement sur sa mauvaise hypothèse de manifeste :311 sources/tests sont effectivement hashés avant/après ; `src/sceneAssets.json` est l'unique fichier hors de cette sélection TS/WGSL. Le JSON est contrôlé contre la référence parmi les312 entrées avant CPU, avant et après GPU, puis lors du contrôle courant. **Il n'existe pas de hash JSON après CPU dans ce manifeste.** La liste exacte et la preuve sont conservées dans [manifest-control](proxy-boundaries-manifest-control.json), avec le checker original `.history-1`. Ni rapport numérique ni tolérance n'a été retouché pour ce correctif de provenance.

## Résultats non vacus et catégories ouvertes

Les16 sessions produisent24 observations :14 poses admissibles et10 non admissibles. Sur600 F déclarés,128 sont invoqués :88 acceptés et40 discards concordants ;472 n'ont pas d'invocation. Cette dernière catégorie ne constitue aucune preuve de discard géométrique. Dix observations ont effectivement des points/nœuds utiles ; les quatre observations d'émission cp0 ont des discards mais aucun point accepté.

Tous les88 points F acceptés et qualifiés ont leurs huit coins comparés, avec602 nœuds au total des observations, dédupliqués dans chacune. Les sélections restent géométriques et antérieures aux lectures A/B, sans filtre par couleur ou support. Les identités8 et révisions du champ, censi complets, descripteurs et sources communes sont recoupés. Erreur nodale maximale rapportée : `1.8220461495133122e-7` ; rapport maximal erreur/limite : `0.007796145311106833`. L'erreur maximale de concentration comparée est `1.2706782723248544e-8`, sans modification de la tolérance2e−6.

Les18 points à numérateur A positif sont tous dans l'émission cp12 :4/4/6/4 pour SSFR600, hybride600, SSFR12 000, hybride12 000. La base n'acquiert aucun A coloré. Ces valeurs prouvent des comparaisons ponctuelles sous la même source, pas une couverture de panache ou une image colorée.

Les catégories effectivement observées restent limitées : un owner1 front dans bulkSSFR12 000 ; deux owner2 front dans bulkSSFR12 000 et quatre dans bulkhybride12 000 ; reach sur les quatre couples dans le profil32 ; isolation haute dans les cas indiqués et isolation basse sur quatre F front de l'émission hybride600 cp12. Ce sont des références indépendantes corrélées à admission/provenance/owner, pas des traces de branches GPU.

Les quatre profils wall ne trouvent aucune pose admissible. Bulk600 et les quatre poses lip cp24 restent non admissibles. Inside n'est pas acquis : les cp0 n'ont aucun back accepté. Near/lip/résidu1.08 restent non acquis comme signes f32 de branches. L'émission hybride12 000 n'a que quatre back acceptés et aucun front accepté ; le minimum deux phases/session reste donc faux. Les flags de session/observation ne doivent pas être remplacés par le seul `ok=true` d'exécution.

## Témoin réel de manque de support h28

Dans base SSFR12 000, reach32, query5 back, le point F diagnostique est `[-225.86668395996094,136.35423278808594,120.32923126220703]`. Les huit vrais texels du champ produisent, par interpolation dyadique exacte, `B=3.942052383197976e-5`. L'enclosure mathématique fullalive donne `upperB=3.942056721878989e-5`. Les deux sont strictement sous le seuil f32 `9.999999747378752e-5`. Les comparaisons des coins passent ; ce témoin est dans le domaine, et n'est pas un refus lié à un domaine tronqué.

Ce résultat confirme un manque de support h28 **au point F diagnostique qualifié**, dans le modèle sans occultation `solids=[]`. A=0 à ce point. Il ne certifie ni un gagnant natif, ni un rayon natif, ni un défaut visible coloré. Le témoin est conservé dans la synthèse avec ses références et valeurs brutes. Il interdit de supposer que h28 couvre tous les proxies ; il n'autorise pas une extension opportuniste de hComposition. Toute évolution de support doit ouvrir son propre contrat, conserver ce témoin et ses sources, puis qualifier le nouveau modèle.

## Mémoire, naissances et défaut produit restant

Le maximum déclaré des ressources comptées est13 078 692B résidents et15 274 292B simultanés, sous32/64Mio communs. Les scopes additionnent matière, proxy, champ, F, copies et stages coexistants ; cleanup recoupe allocations détruites, maps libérées et ledger privé revenu à zéro. Les octets de depth restent une estimation logique ; aucun OOM ou pic du driver n'est mesuré.

Les quatre émissions passent la garde N=aliveN=census snapshot=568/11 968 avec acc0, puis obtiennent32 IDs nouveaux et600/12 000 vivants. Les étapes0/12/24 restent fixes et leurs censi contrôlés ; aucune réparation de N/PV/alive/c n'est utilisée.

Le rouge émission initial et le contrôle minimal restent acquis comme **preuve d'un bug produit reset→poll reproductible et non corrigé** : un poll neuf après reset peut republier l'ancien census de `statsBuf`, remplir artificiellement N à CAP et supprimer les naissances du pas suivant. La recette corrigée évite cet appel précis ; elle ne répare pas l'API générale. Le contrôle `tmp_1005d07b`, ses deux devices et son script exact sont préservés. Le rouge et le contrôle représentent124 artefacts vérifiés, dont24 883 888B bruts. Ce défaut doit être isolé et traité avant une intégration G/O qui dépend de ces publications.

## Portée de l'avis

Les acquisitions ponctuelles et leur composition de provenance sont acceptables dans ce périmètre. Restent ouverts : catégories absentes, visibilité des opaques réels, support des proxies hors des points testés, rayon/gagnant et couverture natifs, union/index G, Beer/éclairage O, apparence produit, capture native, autres GPU, performances/FPS et OOM. Aucun nouveau solveur, diffusion3D ou résultat multiphase n'est qualifié.

Document GEL après rédaction. Aucune campagne supplémentaire n'est requise pour attribuer ces résultats bornés ; les deux réserves de suite sont le bug reset→poll et le modèle de support insuffisant au témoin conservé.
