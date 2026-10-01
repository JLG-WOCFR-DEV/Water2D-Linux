# AQ25-7a — Premier lot de la roadmap IA / effort

27 septembre 2026. **Roadmap IA/effort intégrée ; sous-lot capture/resize et fenêtres d’auto-qualité livré et vérifié.** Le socle GPU/budgets complet reste partiel ; les autres moteurs de la roadmap ne sont pas livrés par cette passe.

## Répartition réellement exécutée

- **Astra, raisonnement élevé** (`astra_gpu_contract`) : diagnostic en lecture seule, contrat borné et relecture du correctif. A trouvé la libération de capture sans reprise du resize différé et la contamination des fenêtres de qualité. Revue finale sans défaut bloquant ; couverture complétée pour timer après invalidation de session et fenêtre inadmissible.
- **Sol, raisonnement élevé** (`sol_quality_lifecycle`) : contrôleurs et intégration 3D, tests. Le parent a coordonné puis exécuté la validation et le navigateur.
- **Grok, raisonnement faible** : protocole QA nominal/cas de harness, via `tmp_1d923ba6`, exit 0, 41 s. [Protocole relu](grok-qa-reviewed.md), [brief](grok-qa-prompt.txt), [réponse brute](grok-qa-response.json), [métadonnées filtrées](grok-qa-metadata.json). Aucun fichier source joint ; aucune QA navigateur réalisée par Grok. Collecte `tmp_c7894a6f`, exit 0.

## Changement livré

[Contrat](../../contracts/quality-lifecycle-aq25-7a.md). `DeferredResize3D` regroupe les demandes et vérifie la vie de la session avant programmation/exécution. La libération de capture relance le dernier resize différé, y compris sur rejet récupérable ; la fin d’une ancienne session ne crée pas de nouveau timer.

`AutoQualityWindow3D` sépare les observations de qualité du compteur du HUD. Elle attend une fenêtre admissible de 500 ms et invalide hystérésis et complétions antérieures lors des interruptions. Le host invalide explicitement capture, resize, renderer, visibilité, pause et changements de réglages qualité. Les frames GPU ordinaires restent mesurées ; seuils, leviers et garde SSFR sont conservés.

Les réglages demandés, préférences et paramètres physiques ne changent pas. Pas de nouvelle API de caustiques/volume, migration ou défaut de preset. Les trois bindings RG26-1a non commités sont préservés.

## Vérifications

1. `tmp_b185aead` : lint réussi, premier build en échec TypeScript TS18047 sur deux usages de `resizeController` dans `loop`. Corrigé par une référence locale et une garde d’initialisation ; tests non exécutés après cet échec de build.
2. `tmp_4b9ab9c0` : `npm run lint && npm run build && npm test -- --maxWorkers=1`, **exit 0, 902 tests / 126 fichiers**. CPU terminé avant ouverture du preview. Le nombre augmente de six par rapport au socle 896 : sept cas de comportement ajoutés et un ancien test de recherche textuelle retiré.
3. `git diff --check` réussi. Aucun changement d’assertion numérique, timeout, worker ou seuil pour faire passer la validation.

Les tests couvrent readback différé sur succès/rejet, demandes de resize multiples avec dernière valeur gagnante, abort/fatal/dispose, invalidation avant échéance du timer, interruption d’une fenêtre pauvre, anciennes complétions, deux fenêtres pauvres fraîches et trois bonnes, et mesure d’un GPU lent au niveau contrôleur.

### Parcours navigateur

Preview temporaire Portly `tmp_8c110a5e`, `http://127.0.0.1:4299/?mode=3d`, navigateur intégré Codex, onglet créé pour le test. Origine isolée : bibliothèque initialement vide, aucune bibliothèque personnelle touchée.

- Bassin hybride chargé, 6 000 particules et un objet. Pause à `t=9,62 s`, auto désactivé, résolution visible `640×360`.
- « Ajouter une copie » crée **AQ27 — capture et reprise**, une entrée sur douze ; confirmation « Scène ajoutée à la bibliothèque ». Retour au bassin réussi.
- Resize du viewport à `980×660` en pause ; rendu appliqué `490×330`. Reprise puis pause : temps simulé `14,93 s`.
- Auto activé, resize en pause à `800×600`, puis auto désactivé et lecture reprise : rendu `400×300`, temps simulé `20,60 s`, objet conservé.
- Capture d’écran affichée et inspectée dans la conversation : bac rendu, commandes et état d’auto visibles. Pas d’image enregistrée dans ce dossier. Console warn/error : liste vide.
- Onglet fermé, viewport réinitialisé, preview arrêté volontairement et statut final récupéré par `portly wait`. Aucun autre serveur arrêté.

Cette preuve se fonde sur les commandes, le HUD et la progression visible. L’accès à `window.__quality` par le scope d’évaluation du navigateur n’a pas fourni le diagnostic ; aucune vérification browser de `pending` ou des champs internes n’est revendiquée. Pas de readback GPU artificiellement ralenti, de masquage réel attesté ni de bascule pendant capture dans ce parcours ; ces garanties restent distinctes des tests logiciels.

## Empreintes et suite

SHA-256 :

| Fichier | Empreinte |
| --- | --- |
| `dist/index.html` | `feeaad8996deabc51e00502f56d13057f6c01d52f1398e8367b5195bf2136bed` |
| `src/main3d.ts` | `7327f807a23318617b91ba0021437fb320aed4eabe9b55683fac98113444c657` |
| `src/autoQuality3d.ts` | `705625c5965ab020014714e2004bbdce134166197aebaac54c15efa2fb840ec3` |
| `src/deferredResize3d.ts` | `199db1fdc210ae78afd7e573385ec0ca267e56734ab79c9d2480a0ea94093b49` |

**Prochaine étape du lot 1 :** sérialisation capture/bascule renderer (le readback n’est pas inclus dans `frameWork`), abandon/ancienne opération et device loss ; puis transactions d’allocation et budgets mémoire. Le défaut de sérialisation adjacent n’est pas fermé par ce correctif. Avant un nouveau patch, Astra établit le contrat et Sol réalise le sous-lot borné.

Les budgets photons/volume attendent les moteurs correspondants ; aucune allocation fictive introduite pour les représenter. AS19-1, AQ25-7, RG26-8, p95 isolés, autres GPU et validation visuelle globale restent ouverts. Aucun job Grok ni sous-agent encore actif pour cette passe ; pas de commit/push ou déploiement réalisé.
