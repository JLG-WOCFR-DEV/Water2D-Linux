# RT3 — plan prêt pour implémentation

3 octobre 2026. Contrat associé : [contract.md](contract.md). Préparation source seulement ; aucun runtime par Astra. Parent autorise le code après lecture de ces deux documents, puis reste seul responsable des jobs Portly séquentiels.

## 1. Modification produit minimale

Sol possède `src/sim3d.ts` et les tests ciblés. Introduire un helper de publication de télémétrie de seed, appelé une fois à chacune des trois frontières finales `spawn`, `configureCanonicalScene`, `configureTractionScene`. Les gardes matière et les retours spécifiques, notamment le lattice traction, restent inchangés.

Le helper écrit les64 octets de stats (`[0]=[5]=N`, autres0), les1 024 octets de colonnes nulles, et remet l'état hôte dérivé conformément au contrat. Il ne touche ni corps/roches, ni `_pollPromise`, ni les réglages physiques. Les écritures physiques existantes et le reset matière restent à leur place. Éviter toute contamination du scratch zéro du pas.

Dans `_poll`, capturer avant l'encodage les autorisations indépendantes de copier corps et roches, puis les revalider avant publication hôte. Une copie ignorée ne peut pas être lue depuis l'ancien stage. Conserver la garde génération/fermeture/lease précédant l'accès mappé. Protéger l'adaptation avec le nombre réel d'échantillons de densité, sans changer ses seuils.

Aucun changement de WGSL ou de renderer attendu. Parent inspecte les appels UI/API existants ; une modification de `main3d.ts` ne se justifie que par un défaut d'intégration concret, signalé avant élargissement. Le but n'est pas de contourner `syncTelemetry` après reset.

## 2. Vérification CPU discriminante

Préparer une fixture de queue qui stocke les octets de `writeBuffer`, exécute les copies de l'encoder et permet de retenir `mapAsync`. Exécuter les vraies méthodes de seed et de poll, pas un substitut du helper.

- Ancien état GPU plein CAP, stats/surface/render counts empoisonnés ; seed réduit OFF puis ON ; poll immédiat conserve N/aliveN=census, stats0/5 exacts, autres diagnostics nuls et niveau inconnu. Les buffers PV/vel/alive doivent rester inchangés pendant le poll.
- Couvrir les trois wrappers : spawn réduit, canonical rotation et impact après overrides, traction par sa frontière de seed. Il s'agit de publication/sémantique initiale, pas d'une nouvelle qualification des trajectoires de ces scènes.
- Au moins41 polls sans pas avec `adaptiveIterations=true` ne réduisent pas `iters` et ne font pas progresser `_errStreak`. Une lecture avec échantillons de densité conserve la branche historique d'adaptation.
- Corps/roches déjà dirty au début : aucun octet ancien recopié vers l'état hôte. Sous-domaine devenu dirty pendant la map : aucune publication hôte tardive. Sous-domaine propre inchangé : la vraie télémétrie reste publiée normalement. Le corps canonical impact et sa vitesse initiale ne sont pas remplacés par un ancien slot GPU.
- Poll ancien retenu, seed exécuté, puis libération : pas d'accès `getMappedRange` ni de publication ancienne ; busy/promise/lease finalement libérés. La lecture courante suivante doit réussir.
- Snapshot ON retenu puis demande de reset : ancien succès interdit, nouvel epoch après acquisition, nouveau snapshot cohérent. Conserver les tests existants de source empruntée/fermeture.
- Compter les créations GPU autour du seed : delta nul. Vérifier qu'un pas suivant conserve le scratch zéro et produit normalement ses stats.

L'auteur gèle les nouveaux tests et indique leur nombre avant la validation parent. Ne pas remplacer ces contrôles de comportement par des assertions textuelles du source. Lint/build et suite appropriée sont exécutés par le parent, puis leurs résultats et hashes sont conservés avant GPU.

## 3. Campagne GPU minimale

Quatre cas PBF3D anisotropie, séquentiels :600 et12 000 vivants, chacun matière OFF/ON, CAP12 000. Devices et sources déclarés ; trois pas initiaux seulement pour fournir de vraies statistiques de l'ancien état. Pas de replay M5-A/F/base/émission.

Pour chaque cas :

1. Créer la boîte pour la population finale, produire l'ancien état et sa télémétrie. Capturer N/aliveN et le census GPU.
2. Vrai reset vers `(finalCount−32)/finalCount`. Archiver PV/alive pleine CAP, stats64B et colonnes1 024B ; ON utilise aussi le snapshot privé avec IDs/c/epoch. Garder le census attendu568/11 968.
3. Appeler explicitement `syncTelemetry` avant tout nouveau pas, puis une seconde fois sans simulation. Vérifier N/aliveN=snapshot/census, stats0/5=seed, diagnostics de seed, et identité physique/PV/vel/alive inchangée par les polls. Aucune écriture du harnais pour restaurer ces données.
4. Configurer le vrai émetteur (ON : c=1), tap.acc issu du reset0, rate3 840, dt1/120, un seul pas, puis tap.off et poll. Vérifier600/12 000 vivants et32 naissances. ON :32 IDs nouveaux, anciens c=0 et nouveaux c=1 ; OFF : delta census32, pas de claim IDs inexistant.

Dans le cas OFF12 000, ajouter le sous-cas de poll ancien dont la vraie map a fini mais dont la livraison est retenue : reset pendant cette rétention, libération, ancienne publication interdite, puis poll courant exact. Dans le cas ON12 000, retenir une vraie map snapshot, demander reset via l'API normale (invalidation avant attente), libérer : ancienne livraison rejetée puis nouvel epoch/census cohérent. Ces sous-cas ne forcent pas de données physiques et ne demandent pas de nouveaux shaders produit.

Les ressources diagnostiques sont privées et détruites, maps réellement libérées, device détruit en fin de cas. Tout rouge conserve source, rapport et bruts avant correction. Le résultat central doit rendre verte la séquence **avec** poll avant pas qui est rouge dans le contrôle historique, pas seulement répéter le contournement sans poll.

## 4. Recette application/API à pause

Deux parcours courts du vrai produit PBF3D, même renderer SSFR, population finale12 000 : matière OFF puis ON. Mettre en pause, utiliser le vrai réglage eau50% et le bouton reset. Attendre la fin du reset/rendu sans avance physique, puis invoquer la vraie télémétrie via l'API existante appropriée, par exemple `__ink3D.advance(0)` si ce chemin est admis OFF comme ON.

Vérifier N/aliveN/census6 000, temps physique inchangé et absence de pas, corps/roches du reset eau conservés, état rendu à pause prêt, zéro erreur GPU/page. ON : epoch nouveau et snapshot cohérent ; OFF : aucun owner matière créé pour cette recette. Les vérifications de naissance exactes restent dans la campagne API GPU ; pas de matrice de renderer ni de longue scène supplémentaire.

Parent vérifie d'abord que l'API choisie ne contourne pas le poll et ne déclenche pas de pas caché. Si elle ne permet pas cette recette, signaler la limitation avant de modifier le produit ou le harnais. Une capture facultative illustre l'état UI, elle ne remplace pas les censi/temps.

## 5. Gel et clôture

Ordre : revue source Astra → gel des sources/tests → logiciel parent → nouveau harnais ciblé relu/gelé → GPU API → application → intégrité des inputs/bruts et revue finale. Pas de CPU/GPU concurrents, pas d'augmentation de timeout ou de relâchement d'assertion.

Attribuer clairement l'avant au checkpoint15c6317 et au contrôle rouge existant, l'après aux nouvelles sources Sim3D. Conserver les WGSL/oracles numériques byte-exacts et les preuves M5 historiques. Clôturer uniquement la publication après seed/reset et ses courses testées ; G/O, support h28, panache, autres solveurs/GPU et performance restent ouverts.
