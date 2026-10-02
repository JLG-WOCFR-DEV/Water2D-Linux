# M3 — plan de réalisation et revue préalable

2 octobre 2026. **Prêt pour réalisation sous le [contrat M3](../../contracts/ink-diffusion-m3-2026-10-02.md), aucune qualification nouvelle.** Astra ouvre le contrat et revoit ; Sol réalise ; root possède orchestration, oracle/recette et tous les jobs Portly. CPU/GPU séquentiels. Aucun ancien lot n'est rejoué pour le qualifier à nouveau.

## Décisions d'architecture

1. Graphe de porteurs au début t_n, après injections sur vivants existants, avant diffusion puis mécanique/naissances. Naissance diffuse au sous-pas suivant ; mort emporte sa c après diffusion. Ce découpage commun ne déplace aucune naissance physique CPU/GPU.
2. Calibration carrée **centrée** S11/h26, distincte de RHO0 et du spawn ; D en u²/s. Échanges symétriques, aucun normaliseur par ligne. Solides analytiques AABB/disques, endpoints ordonnés par ID stable.
3. Admission hôte majorée CAP−1 avant tout batch/effect ; marge0,89, seuil réel0,9. Kréel GPU décide des dispatches indirects parmi Kcap≤64, sans lecture par frame. D, dt et population ne changent pas.
4. Index hash privé exhaustif, 32 768 buckets+12 000 liens ; déduplication des neuf buckets interrogés, listes sans troncature. Aucun emprunt de `sidx`, voisins40 ou stats PBF.
5. Canonique matière modifié seulement après les scratchs/diagnostics M3 ; transport M1 et champ M2 consomment ensuite la même publication. Faute GPU terminale détectée après soumission n'est pas un rollback physique.
6. 326 000 B GPU additionnels, M1+M3=946 288 B, snapshot maximal compris=1 363 120 B à alignement256. Admission globale16/32Mio avec M2, owners retirés et capture, avant allocation. D0 ne prépare aucune ressource M3.
7. Amendement d'API décidé avec root : `configureInkDiffusion` peut changer **D seul** sans perdre l'encre ; sigma/species/reference restent immuables. Copie du profil/version de configuration et révision matière publiées atomiquement ; IDs/c/Q/epoch conservés. Refus garde l'ancien D et le jeu courant. D0 retire/libère les ressources après leases.

## Carte de réalisation Sol

| Zone | Modification bornée |
| --- | --- |
| Nouveau module diffusion CPU/référence numérique produit | Constantes/calibration, validation/admission, hash exhaustif, solides symétriques, taux/K et ping-pong ; aucune dépendance au renderer |
| Nouveau module/kernel diffusion GPU | Index privé, census/validation source, rates/max, préparation indirecte, Kcap dispatches conditionnels, validation/publication c et diagnostic persistant ; layout exact et scopes |
| `fluidMaterial.ts` | D>0 admis seulement si représentable ; D seul configurable par publication versionnée, autres propriétés immuables ; statut/refus explicites et admission sans effet ; pas de faux événement injection pour diffusion |
| `fluidMaterialGpu.ts` | Owner M3 candidat avec M1, encode avant la mécanique, source PV/alive/matière autoritaire, ledger résident total, diagnostic dans flush/snapshot/lectures existantes ; fermeture/abort/epoch |
| `sim.ts` | Préflight avant flush/emit ; diffusion des vivants t_n ; index indépendant voisins40 ; bilan des morts après diffusion ; ressources hôte comptées |
| `simGpu.ts` | Préflight avant `prepareStep`, tap.acc/N, writeBuffer/statistics ; encode injections puis M3 avant première passe physique ; obstacles GPU courants ; nouvelles fautes propagées |
| `main.ts` (root) | Configuration D sous réservation de frame et budgetlease renderer ; admission batch avant horloge/replay/splash/stir/piston/flush ; statut dev durable ; pause sans diffusion ; capture attend validation matière ; géométrie non supportée refusée |
| `renderer.ts` / ledger allocation (root) | `withInkMaterialConfiguration(sim,operation,signal)` tient `_inkLock` ; contexte courant M2 résident / courant+retired transition ; exclut PNGmap/resize ; `materialResidentBytes` réel courant+retired M3 ; aucun changement de loi Beer ni shader mécanique |

Fichiers physiques `wgslComp.ts` et shaders PBF/Flex restent inchangés. Si un changement de leurs bindings/logique apparaît nécessaire, arrêter cette branche de réalisation et revenir à la revue du contrat. Les kernels matière nouveaux peuvent lire les buffers physiques sous réservation, pas les réécrire.

## Ordre de réalisation

**A. Admission/API et référence CPU.** Figer coefficient effectif, types de statut, hash/clamp, ledger et API du préflight sans effet. Tests purs des frontièresK64/65, dt0 no-op, invalides/représentabilité, D configurable versus autres propriétés immuables, calibration ; paire/chaîne et cloisons avec oracle indépendant. Inspecter les effets de frame que le refus doit laisser inchangés, y compris horloge et RNG/contrôleurs concernés.

**B. Owner GPU et mémoire.** Allocation transactionnelle, limites du device, scopes, buffers exacts ; activation coordonnée avec M2. Le staging diagnostic réservé est compté même inutilisé. Doubles lifecycle pour candidat refusé, owners retirés, capture simultanée, reset/device/abort, D0 zéro ressource. Le budget global doit être concret avant code d'activation publique : un commentaire « compter M3 » n'est pas une réservation.

**C. Opérateur complet.** Index de tous CAP vivants, rates/max, indirectKréel, scratchs et commit. Le dispatch de max suit la fin des rates ; les diagnostics globaux suivent la fin des producteurs avant commit. Un kernel ne doit pas supposer qu'un workgroup a déjà écrit son drapeau. Source finie, bornes, liste/rates/K sont validés ; aucun état partiellement candidat ne devient canonique. M1 reste responsable des IDs, compaction et événements.

Contrôler les layouts contre les limites réellement demandées au device. Une préparation du buffer solide depuis les obstacles GPU évite un neuvième storage dans l'échange (PV/alive/IDs/index/solides/cIn/cOut/diag comptent déjà huit). Ne pas demander implicitement seize bindings ni ajouter un buffer hors ledger.

**D. Vrais chemins produit.** Brancher CPU et GPU avec l'ordre t_n, profil D explicite dès démarrage, admission batch et statuts. Le préflight doit également couvrir les appels de développement/test qui avancent directement un pas, pas seulement RAF. Une injection explicitement demandée en pause reste indépendante de la diffusion et respecte M1. M2 après publication reste soumis à ses propres refus d'éclairage/support.

**E. Revue source avant gel.** Astra inspecte symétrie et exhaustion, coefficient/marge, ressources réellement liées, timing des copies/compactions, transitions et diagnostics. Root inspecte orchestration batch, captures, horloge, fixtures et oracle. Signaler les divergences au contrat avant campagne ; ne pas les effacer par assertion moins exigeante.

## Matrice de preuve à produire par root

Les tolérances sont fixées au §8 du contrat. Distinguer oracle f64 indépendant, helper produit, vrai GPU et application.

- Analytique : calibration/tensoriel, paire, chaîne trois, uniforme c0/c1/intermédiaire, graphe vide, variation spatiale non uniforme ; évolution Euler exacte selon Kréel.
- Exhaustivité : 65+ voisins, amas dense, CAP pleine, bucketcollision et coordonnées hors viewport ; rouge40/64, rouge absence dédup, rouge normalisation par ligne.
- Géométrie : cloison submaille, AABB, cercle, coin/tangence, ordre/IDs permutés, solide mobile GPU avec copie hôte volontairement périmée ; rouge masque omis.
- Admissibilité : dt/D invalides, effectiff32nul/nonfini, Kcap64/65, unsupportedbody ; état complet batch avant/après identique lors du refus attendu. Corruption GPU séparée : statut terminal et aucune livraison en succès, sans exiger un rollback mécanique inexistant.
- Conservation : 600 sous-pas, vraies populations3.2k/12k CPU/GPU, injection/émission/cull, Q par événement/snapshot ; variance uniquement graphes fermés figés, moment4Dt uniquement réseau adéquat.
- Deux échelles : même D/unités, S/h puis demiS/demih et moment propre ; distance aux frontières ou référence périodique déclarée. Aucun changement de solveur produit requis pour cette sonde.
- Lifecycle : pause/injection, resize physique, zoom/DPR, renduoff/diffusionon, reset pendant map, capture après faute, device/mode/destroy ; exactitude des identités et absence d'ancien succès.
- Mémoire : activation M3 avant/après M2, candidat refusé, owners retirés, snapshot et capture réels ; somme simultanée16/32Mio, M1+M3 sous2/4Mio ; D0 aucun owner/pipeline/pass M3.
- Produit visible : quatre cas CPU/GPU×3.2k/12k, images natives et concentrations sauvegardées au repos/brassage/émission, M2on/off ; différence attribuable aux c diffusées, aucune revendication FPS ou trajectoires libres nouvelles.

Les jobs CPU puis GPU sont lancés séquentiellement par root sous Portly, après gel et empreinte des sources. Conserver les rapports rouges avec leur diagnostic et des probes fault-injection isolées ; ne pas laisser un mode cassé produit. Une campagne verte de petites mires ne remplace pas les populations réelles. Aucun seuil temporel de performance ne conditionne ce lot.

## Réserves de revue à résoudre dans le code

Le contrat est favorable à une réalisation, sous quatre vérifications bloquantes avant qualification : (1) le préflight doit précéder les effets **de frame**, pas seulement l'encoder GPU ; (2) le budget doit être partagé avec les owners M2/capture réels ; (3) chaque diagnostic terminal doit atteindre les snapshots/captures et ne pas être effacé par une révision récente ; (4) le parcours hash/solides doit garantir la réciprocité indépendamment de l'ordre des listes. Les masses/canaux optiques ne corrigent aucun écart de diffusion.

Le profil majoré refuse volontairement certains nuages clairsemés admissibles au maximum exact. Cette limite est documentée et exposée ; sa suppression future demanderait une autre admission GPU/transaction, pas une réduction cachée de D. La source corrompue GPU n'est pas une condition normale d'admission et n'a pas de rollback physique dans M3.

Document préparé sans runtime, test, build, Portly, source modifiée ni changement des contrats/harnais acquis. Aucun avis matériel/app favorable n'est donné à ce stade.
