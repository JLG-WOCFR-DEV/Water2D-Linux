# M5-P — revue statique avant la campagne frontières

Date : 3 octobre 2026. Astra, revue en lecture seule des cinq nouveaux modules, puis rédaction de ce seul avis. Référence produit : `7f17712a9a1d2b1c16a22ccece50181a76a7c575`. Aucun runtime, import exécuté, test, build, navigateur ou job GPU lancé par le reviewer.

**Avis favorable borné pour passer aux validations séquentielles du parent.** Aucun bloqueur concret restant identifié dans les sources relues. Cet avis ne vaut ni compilation réussie, ni succès des 40 mires nouvelles, ni acquisition matérielle. Les preuves antérieures restent attribuées à leurs campagnes et SHA propres.

## Sources de cet avis

| Nouveau fichier | SHA256 relu |
| --- | --- |
| `browser-proxy-boundaries.mjs` | `7d095c565dbb998570ac6ea16d6464c86cb33fab887efbc884bd00f51f1d1dbb` |
| `proxy-boundaries-oracle.mjs` | `583fff4215badb596ad414a776a537ef6c8b48bf57872111e22fff1f329aa81f` |
| `proxy-boundaries-probe.mjs` | `7c33212b3883b17b64e1cef5323c0d527184b4c56bb2972ae363abc5b63e9a6a` |
| `run-cpu-boundaries-oracle.mjs` | `c47729091e3aa56d908771e01c10af1b25d50b133dbca7d087b2065d3ffafd00` |
| `proxy-boundaries-evidence-check.mjs` | `764f59d46839f1d25a898fba7fab455e926338adf2ee76bedf17e7efd2029b26` |

Contrat et plan : [proxy-boundaries-contract.md](proxy-boundaries-contract.md), [proxy-boundaries-next.md](proxy-boundaries-next.md). Le browser et l'oracle ont reçu le GEL explicite de leurs auteurs. Cet avis est lui-même GEL après rédaction.

## Attribution et sélection

Le scope est **F-only F80**, sans nouvelle lecture R native, replay, bridge half ou trace128. La chaîne F80 acquise est importée sans modification ; son SHA effectivement observé à la compilation est recoupé avec l'export, avec autant de compilations que d'observations F encodées. Le champ réutilise de même la chaîne acquise, sans changement de noyau, support28, pas8 ou seuil.

La matrice contient douze sessions de base et quatre sessions d'émission, soit vingt-quatre observations au maximum. Le choix des quotas, de la pose et des pixels précède les sorties F/A/B. Isolation min/max porte sur le scalaire d'isolation, avec départage par pi. Le test de contact avec une face est fini, et ne confond pas le plan infini avec la face du bac. Les quotas sont dédupliqués sans remplissage opportuniste ; une pose absente reste explicitement non admissible.

Le pré-emprunt copie les entrées canoniques et les véritables entrées de dessin sans frame préparatoire cachée. Les paramètres géométriques prédictifs servent seulement à choisir la pose ; ils doivent ensuite correspondre bit pour bit aux copies hôte des vrais uploads. La vraie frame de pose encode champ, paquet proxy et copie de source commune. La comparaison exhaustive des descripteurs et celle des entrées avant/après frame restent requises avant F.

Pour l'émission, les trois pas de `makeContext` ont lieu **avant** le vrai reset. La suite est reset vers568/11 968, census exact, un pas d'émission de32 porteurs, puis checkpoints0/12/24. Il n'y a pas trois pas supplémentaires entre reset et émission. Aucun ajustement de N/alive/IDs/PV/c ne répare le résultat ; les populations attendues restent600/12 000 à chaque observation.

## Identité, calculs et refus

Les lectures gardent la lease commune ; source, guide, packet, ressources de dessin et révision du champ sont revalidés après les attentes et avant l'accès aux plages mappées du harnais. Les diagnostics des owners gardent leurs protections internes ; la source autoritaire est également contrôlée après leur livraison. La source copiée est pleine CAP, avec census vivant et identité8 recoupés.

Tous les F acceptés, uniques et qualifiés par le comparateur/provenance historiques participent à la sélection géométrique des huit coins, avant toute lecture A/B. L'audit recoupe à nouveau les records qualifiés avec les points sélectionnés : supprimer un point après sélection est une faute, couverte par une mire rouge. Une ambiguïté ou un refus de l'ancien comparateur n'est pas converti en succès par une nouvelle catégorie de frontière.

Les nœuds de référence utilisent tous les vivants. Les comparaisons nodales et de concentration conservent les tolérances acquises. Le support mathématique fullalive et l'interpolation dyadique exacte des huit texels f32 lus sont deux modèles explicitement séparés. Le secours rationnel est limité au cas constant exact où l'enclosure mathématique ordinaire croise le seuil ; ses nœuds et visites supplémentaires sont comptés. L'égalité au seuil reste inclusive. Un désaccord de modèles ou une sortie hors domaine ne devient pas un manque de support confirmé.

Le domaine inclut les vivants, la région réelle d'émission et les enveloppes de tous les proxies attendus exploitables, pas seulement les instances retenues pour les queries. Les enveloppes non résolues sont déclarées. Ce domaine élargi ne change pas h28 et ne certifie pas une enveloppe de rasterisation. `solids=[]` reste un modèle sans occultation ; le census des objets, assets, bac, robinet et guide empêche de lui attribuer la visibilité de la scène réelle.

## Mémoire et durée de vie

Le préflight additionne M4, proxy, champ, copies/stages de source et ressources F simultanées. F80 réserve `336Q+2U+20fwfh` octets résidents, `320Q` de staging, plus les131 072 octets du stage nodal, même si moins de512 nœuds sont finalement lus. Q≤48 et les dimensions effectives du packet font autorité. Les plafonds M4 8/16Mio et communs32/64Mio restent distincts ; le coût depth24plus est une estimation logique, pas une mesure du driver.

Le cleanup des observations recoupe les buffers/textures instrumentés et leur destruction, les états réels des stages mappés et le ledger revenu à zéro. Un échec de flush/provenance n'empêche plus le dispose/restore de session. Les mires511/513 concernent le validateur de budget ; elles ne prétendent pas que la campagne de48 F a réellement consommé ces nombres de nœuds distincts.

## Conditions de lecture des futurs rapports

Les lanceurs bornent les noms et tailles, utilisent des créations exclusives d'artefacts, conservent les rapports précédents et vérifient le gel avant/après ainsi que les312 sources/tests acquis. Le runner CPU exige le nombre exact **40**, déclaré avant exécution. Le consolidateur contrôle les combinaisons12/4/16 sessions, les checkpoints, les identités, les census/denominateurs, les références brutes également présentes dans les métadonnées, les destructions et les chaînes compilées. Il ne rejoue aucun oracle numérique.

Un job terminé sans erreur ne signifie pas que toutes les catégories sont acquises. La qualification utile exige les points et huit coins comparés effectivement présents ; la matrice publie les absences. Near/lip/q1.08 restent non acquis comme signes de branches GPU en l'absence de trace ou de certificat f32 adapté. Les éventuelles catégories de référence corrélées à admission/owner ne deviennent pas des branches directement observées.

Restent hors de cet avis : rayon ou gagnant natif, support natif, couverture raster complète, union/index G, Beer/O, panache produit, application/capture native, modification de hComposition, performances/FPS et OOM matériel. Les premiers résultats CPU puis GPU seront examinés séparément avant tout avis d'acquisition.
