# G1 — raffinement par signes après la sonde de racine

3 octobre 2026. Revue Astra en lecture seule des sources et des preuves sauvegardées ; aucune exécution par le reviewer. Ce nouvel avis ne remplace aucun contrat, oracle, rapport rouge ou avis gelé.

## Rouge et diagnostic distinct

La seconde campagne de fixtures `tmp_483d8412`, runTag `2026-10-03T11-32-52-134Z-9900cf8f-f09a-479f-b648-2caa60088534`, reste rouge. Les sorties utiles de certains cas, dont les clips latéral et inférieur, ne qualifient pas la campagne ni ses minima. La version produit concernée de `src/inkGeometryWgsl3d.ts` est `12d0a93e9015949da6bbeaa66a86f86cb38df07b463702d18f5ee0fbf6ae7cd5`.

La sonde distincte `tmp_045aae1d` termine code 0. Son rapport `root-trace-result-2026-10-03T11-45-23-593Z-7178851c-867c-41a2-af1d-fc484ef50d4f.json` déclare `diagnosticOnly: true`, `qualification: false`, sources inchangées et zéro erreur GPU/page. Elle exécute une seule `igLeaf` pour la sphère déclarée, de p0=(-3,0,0) à p1=(3,0,0), λ∈[0,1]. Elle ne rejoue ni l’union ni une campagne nominale.

La concordance des deux fichiers de paquet a été vérifiée en lecture : le paquet du second rouge et sa copie d’entrée de sonde ont chacun 432 octets et le SHA `70e9550e9ee4cb905877896de40d84adbe20acf9e514e9f90fb406326c802e3d`. Le brut de trace compte 2 048 mots, soit 8 192 octets, SHA `ffc2c902cca0b29ad0b94fa959b920737bcd4f220bc6e771dc9b4ebc7863f22e`.

Les sources exactes de la sonde et du wrapper sont archivées respectivement aux SHA `b477be2d5e7dd81e6aa33160c9a7bf898c2e2ed759e009f475607bc578b6908a` et `17299c03588d84481803b14e21df5ab1b1d67e4443c22f4b25e9c8ae38a8af44`. Les hooks ajoutent des écritures aux anchors uniques ; leur suppression restitue byte exactement la loi partagée. Le programme instrumenté observé porte le SHA `0386ba294b526b7c698413b4611d7211bcfe3de2387a6fb8620c6fa7ca3131d9`. Cette restauration ne prouve pas une compilation identique : ses intermédiaires restent attribués au module instrumenté, et non au binaire historique.

La sortie reproduit status=3, reason=4, rootIterations=24 et hit=0. À la première itération gauche, la valeur encadre zéro dans [-3,57628e−6 ; 2,47955e−5] et la dérivée dans [-6,000072956 ; 1,14441e−5]. L’ancien chemin s’arrête alors sans contraction. L’entrée reste encadrée par [0,16666465997695923 ; 0,5000004768371582], donnant une largeur monde de 2,0000216960906982, au-delà du plafond déclaré 0,0010000000474974513. La droite converge puis stagne sur une enclosure étroite. Aucun arrêt `newton-disjoint` n’est observé. Le JSON `decoded-before-assert` conserve `ok:false` parce qu’il est archivé avant la conclusion d’exécution ; le rapport final `ok:true` qualifie uniquement l’exécution de cette sonde.

## Delta produit relu

La nouvelle source porte le SHA `58e523a4422676399e20a2e8693e3299f1074bab9ce1ee6b60b3e07a9374fc5f`. Le diff avec `software-2026-10-03T11-31-27-408Z/src-inkGeometryWgsl3d.ts.source` est limité à la branche de `igRoot` où le midpoint est ambigu et où la dérivée englobe zéro.

Deux sondes aux quarts sont matérialisées strictement à l’intérieur du bracket. Elles utilisent le même `igEval` outward. Un signe extérieur strict `lo > 0` ou intérieur strict `hi < 0` peut contracter une borne suivant l’orientation outside/inside de cette racine. Un intervalle ambigu ne déplace aucune borne ; le midpoint ambigu n’est jamais forcé d’un côté. Seule l’enclosure exactement [0,0] autorise un singleton. Les contrôles refusent une valeur invalide, une contraction inversée ou une absence de progression. Le contrôle final de largeur dans `igLeaf` reste applicable après une sortie sans progression.

Cette opération conserve la racine du bracket : l’initialisation établit une racine entre un témoin extérieur et un témoin intérieur d’une quadratique strictement convexe, et les contractions par signes gardent cette même racine. Elle ne change ni les coefficients locaux, ni l’autorité mathématique, ni le clip, ni les rôles des endpoints, ni l’union et ses règles de contact. Aucun epsilon, seuil, tolérance, formule physique ou allocation n’est ajouté ou modifié. Les hooks de diagnostic ne sont pas importés dans le produit.

Le budget reste de 48 rounds au maximum par racine. Chaque round effectue une évaluation au midpoint et au plus deux évaluations supplémentaires aux quarts, chacune comptée : plafond de 144 évaluations locales par racine. S’y ajoutent les sondes d’initialisation déjà bornées à une évaluation du véritable endpoint et 32 sondes de bracket par côté. Le compteur existant cumule ce travail, y compris lors des revisites ; il ne représente pas seulement les rounds. Une feuille qui cherche ses deux racines peut donc effectuer jusqu’à 354 évaluations de recherche, hors évaluations de préparation déjà existantes. Aucun gain de coût ou de fluidité n’est revendiqué.

## Avis et suite autorisée

**Avis statique favorable à la validation logicielle de cette version, puis aux fixtures produit non instrumentées après succès.** Les assertions, motifs d’épuisement et minima utiles restent ceux déclarés avant les sorties. L’oracle indépendant est inchangé, SHA `29d67061c892d8299165f58b1e8e9bf02ce054ebe32eab04ed837f5c099d8d37` ; les 40 mires déjà acquises restent réutilisables seulement avec les gardes de provenance du lanceur.

Ce document n’attribue encore aucune réussite logicielle ou matérielle au nouveau shader. Les rapports de la relance doivent conserver leur nom immuable et sélectionner explicitement le nouveau rapport logiciel ; les deux campagnes rouges et la sonde restent distinctes. G global, visibilité, bulk/HF, back natif, composition complète, optique, image et panache restent ouverts.

Document **GEL** sur le SHA produit indiqué. Aucun ancien fichier ni preuve n’a été modifié par le reviewer.
