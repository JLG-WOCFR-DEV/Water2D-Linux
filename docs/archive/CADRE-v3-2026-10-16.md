# Cadre des agents — Claude et Codex

Version 3, 16 octobre 2026 (toutes les missions confiées à Codex, §1 ; version 2 du 14 octobre : Grok retiré ; version 1 du 13 octobre). S'applique à toute mission du [plan V2](../PLAN-V2.md).
Ce cadre **prévaut** sur les habitudes propres à chaque outil. Une mission qui
le contredit est refusée en revue, même si ses tests passent.

**Instruction utilisateur ultérieure du 16 octobre 2026 : « Oui, intégrer, pousser et continuer sans Claude ».**
Codex prend aussi en charge la revue, l'intégration dans `refonte/v2`, les commits et les push ordinaires, sans attendre
Claude. Cette instruction prévaut sur les réservations de revue/fusion et les attentes de Claude ci-dessous et dans la
roadmap. Les fiches existantes restent exécutables directement ; l'ordre, les périmètres et les seuils sont conservés.
La vérification des sources physiques revient également à Codex. Les verdicts de porte, le verdict visuel M5 et la
décision de bascule M29 restent réservés à l'utilisateur ; aucun push forcé, déploiement ou assouplissement de tolérance.

---

## 1. Rôles

| Agent | Rôle | Ce qu'il fait | Ce qu'il ne fait jamais |
| --- | --- | --- | --- |
| **Claude** (Opus, effort élevé) | Architecte, chemin critique, intégrateur | Solveur, couplage, surface, optique, caustiques, matériaux, contrats, ce cadre, rédaction des missions, **revue et fusion de tout** | Déléguer une décision physique ou un contrat ; fusionner sans L0 vert |
| **Codex** (**Sol / high** par défaut, **Astra / xhigh** pour les missions marquées difficiles ou après deux échecs de Sol) | Réalisateur sur API figée | UI, outils, persistance, temps/rejeu côté interface, audio, capture, scripts de mesure, passes de rendu **secondaires spécifiées**, textes FR/EN, scènes et défis en JSON, documentation utilisateur | Modifier un contrat, le solveur, la surface ou l'optique cœur ; changer une tolérance ; ajouter une dépendance |

L'utilisateur tranche les portes de tranche. Aucun agent ne se décerne une
acceptation visuelle.

**Décision de l'utilisateur, 16 octobre 2026 : Codex réalise désormais toutes les missions, y compris le chemin critique**
(solveur, corps, surface, optique, caustiques, matières, contrats et API). Claude écrit les fiches (la
[roadmap Codex](ROADMAP-CODEX.md)), revoit et fusionne ; il ne réalise plus de mission sauf reprise après deux tours de
corrections (§3). Conséquences :

- Les zones marquées « Claude » au §2 restent la propriété de **revue** de Claude ; Codex y écrit uniquement par les
  motifs `--allow` de sa fiche. `ownership.json` n'est pas modifié.
- Missions moteur, rendu cœur et API : **Astra / xhigh** ; Sol / high pour le reste, sauf mention contraire de la fiche.
- Valeurs physiques : Codex les propose **avec leur source** (page consultée, date) ; Claude vérifie à la revue, au moins
  cinq valeurs par lot. Aucune valeur sans source n'est fusionnée.
- Contrats et API : une évolution passe par une mission dédiée qui publie types, faux et test de contrat **avant** son
  implémentation GPU ; incompatibilité = version incrémentée et §5 de PLAN-CODEX mis à jour dans la même mission.
- La colonne « Ce qu'il ne fait jamais » du tableau ci-dessus ne s'applique plus à Codex pour ces zones ; elle reste vraie
  pour les tolérances : Codex ne change jamais une tolérance du plan V2 §6.

## 2. Carte de propriété des fichiers

Un fichier a **un seul** propriétaire en écriture. Les autres agents peuvent le
lire si la mission le liste. `scripts/check-ownership.mjs` (mission V2-02) vérifie
cette carte sur chaque branche avant revue.

| Zone (glob) | Écrit par | Remarques |
| --- | --- | --- |
| `src/next/contracts/**`, `src/next/scene-v2/{backend,types,codec}.ts` | Claude | Toute évolution est versionnée au §5 de [PLAN-CODEX](../PLAN-CODEX.md) |
| `src/next/liquid/**` (nouveau, backend produit) | Claude | |
| `src/next/mpm/**`, `src/next/rf20/**` | Claude | Recherche et oracles, en lecture seule pour les autres |
| `src/next/render/core/**` (nouveau : surface, optique, caustiques, absorption) | Claude | |
| `src/next/render/fx/**` (nouveau : particules diffuses, vues debug, post) | Codex | Sur spécification écrite par Claude dans la mission |
| `src/next/runtime/**`, `src/next/water/**` | Claude | `water/` est remplacé en T1 |
| `src/next/ui/**` | Codex | |
| `src/next/ui/copy/**`, `src/next/content/**` | Codex | Données et textes ; schémas validés par des tests Claude. **Valeurs physiques sourcées : Claude** (vérification des sources sur le web) |
| `src/next/tools/**`, `src/next/audio/**`, `src/next/capture/**`, `src/next/play/**` (nouveaux) | Codex | |
| `src/next/params/registry*.ts` (déclarations) | Codex | Codec, validation, uniformes : Claude |
| `scripts/*.mjs` nouveaux listés par une mission | Codex | Scripts de porte existants : lecture seule |
| `tests/*.test.ts` | Propriétaire de la zone testée | Convention plate `tests/next<Zone><Sujet>.test.ts` ; jamais supprimer, assouplir, `.skip` ou `.only` un test d'un autre |
| Moteur historique `src/*.ts`, `index.html` | Personne | Seul Claude, pour un bug bloquant, sur mission dédiée |
| `docs/refonte-2026-10/{PLAN-V2.md,agents/**}`, `AGENTS.md`, `ROADMAP.md` | Claude | |
| `docs/refonte-2026-10/journal/T*.md` | Chaque agent ajoute **sa** section | Dix lignes maximum par mission |
| `docs/user/**` (nouveau) | Codex | |
| `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js` | Claude | Une mission peut demander un ajout précis ; l'agent ne l'improvise pas |

`--allow` (script `check-ownership.mjs`) : les motifs viennent **uniquement** de la fiche de mission ; un motif listé y vaut exception explicite à la carte (par exemple une mission Codex qui écrit un fichier de la zone Claude). Un agent n'ajoute jamais de motif lui-même.

Exception unique : Claude peut écrire un **raccord d'au plus trois lignes** dans
une zone Codex (injection d'un runtime, d'une route), noté dans le journal.
Codex est prévenu dans sa fiche suivante.

## 3. Cycle d'une mission

```mermaid
flowchart LR
  A[Fiche écrite par Claude] --> B[Exécution Codex]
  B --> C[Rapport de mission]
  C --> D{Revue Claude}
  D -- accepté --> E[Fusion dans refonte/v2]
  D -- corrections, 2 tours max --> B
  D -- refus --> F[Reprise par Claude]
```

1. **Fiche.** Claude écrit la fiche (modèle §7) dans le plan ou dans
   `docs/refonte-2026-10/missions/V2-xx.md`. Elle nomme l'API exacte à consommer,
   les globs autorisés, les critères d'acceptation et les commandes.
2. **Branche.** Codex travaille dans un worktree dédié, branche
   `codex/v2-xx-<mot>` créée depuis `refonte/v2`.
3. **Exécution.** L'agent ne lit que les fichiers listés, plus ceux qu'il découvre
   par import direct depuis ces fichiers. Toute autre lecture est déclarée dans le
   rapport.
4. **Rapport** (modèle §8) dans le journal de la tranche.
5. **Revue** par Claude (checklist §6). Deux allers-retours maximum ; au troisième,
   Claude reprend la mission.
6. **Fusion** par Claude dans `refonte/v2`, commit ordinaire, sans push forcé.

## 4. Règles communes non négociables

- **Portly** pour tout serveur et tout job borné :
  `portly temp '<commande>' --path <worktree> --timeout 30m`, puis `portly wait <id>`.
  Jamais de serveur lancé directement. Ne jamais arrêter un autre projet.
- **Verrou GPU** : une seule campagne GPU à la fois, tous agents confondus.
  `node scripts/gpu-lock.mjs acquire <mission>` avant, `release` après (V2-02).
  Sans verrou, pas de job GPU.
- **Vitest** `--maxWorkers=1`.
- **Physique indépendante des FPS** : aucun pas, population, masse, itération ou
  force ne dépend de la cadence d'affichage, de `Date.now()` ou de
  `performance.now()`. Le rendu seul s'adapte.
- **Contrats figés** : aucune signature de `src/next/contracts/**` ni de
  `scene-v2/backend.ts` ne change hors mission Claude.
- **Aucune dépendance npm** ajoutée ou mise à jour sans mention explicite dans la fiche.
- **Aucune** GitHub Action, aucun déploiement, aucune purge Git, aucun push forcé.
- **Ne pas toucher** `.impeccable/critique/` ni aucun changement local sans rapport.
- **Honnêteté** : « tests verts », « intégré », « qualifié GPU » et « accepté
  visuellement » sont quatre états distincts. Un critère non vérifié est écrit
  « non vérifié », jamais déduit.
- **Pas de fichiers `.history-N`**, pas de dossier de revue par micro-étape,
  bruts dans `output/` (ignoré).
- **Langue** : code et identifiants en anglais, textes visibles en FR **et** EN,
  documentation en français.

## 5. Procédures propres à chaque agent

### Codex

- Modèle par défaut **gpt-5.6-sol / high**. La fiche indique **gpt-6-astra / xhigh** pour une mission
  difficile (rendu GPU, audio temps réel, capture vidéo) ; une mission Sol qui échoue deux fois sur un
  même critère est relancée en Astra avec le diagnostic. Aucun autre modèle (ni Terra, ni Luna).
- Lit `AGENTS.md`, ce cadre, sa fiche, puis seulement les fichiers listés.
- Taille de diff indicative : **≤ 800 lignes** hors tests et données générées.
  Au-delà, s'arrêter et proposer un découpage.
- Avant le rapport : `npm run verify` via Portly sur son worktree, plus les
  commandes de la fiche. Joindre les identifiants de job.
- Escalade : après **deux tentatives** échouant sur le même critère sans nouvelle
  information, s'arrêter et écrire le diagnostic (symptôme, hypothèses éliminées,
  sortie exacte). Ne jamais assouplir un test pour passer.

### Grok — retiré

Le 14 octobre 2026, l'utilisateur a retiré Grok du projet. Ses livraisons déjà fusionnées (V2-05, V2-1A, V2-1C)
restent en place : elles ont passé la revue. Ses missions restantes sont réattribuées à Codex ou à Claude
(plan V2, §2). Ne plus lancer le CLI Grok pour ce dépôt.

### Claude

- Écrit les fiches **avant** que l'agent commence, avec l'API déjà disponible
  (implémentation réelle ou factice typée et testée).
- Publie pour chaque API consommée par un autre agent : types, une
  implémentation factice (`*Fake`) et un test de contrat.
- Revoit chaque branche avec la checklist §6, puis fusionne.
- Tient le journal de tranche et prépare la porte.

## 6. Checklist de revue (Claude)

| # | Vérification | Refus si |
| --- | --- | --- |
| 1 | `node scripts/check-ownership.mjs --mission V2-xx` | Un fichier hors des globs de la fiche |
| 2 | Diff : taille, dépendances, lockfile, configs | Dépendance ou config non demandée |
| 3 | L0 `npm run verify` via Portly sur la branche | Rouge, ou job absent du rapport |
| 4 | L1 si GPU touché, sous verrou | Erreur GPU/page, capture absente |
| 5 | Tests | Comportement nouveau sans test ; test supprimé/assoupli ; `.skip`/`.only` |
| 6 | Contrats et horloge | Signature modifiée ; temps mural dans la simulation |
| 7 | UI | FR ou EN manquant ; cible < 44 px ; violation axe ; focus perdu |
| 8 | Données de contenu | Schéma invalide ; valeur physique sans source vérifiée par Claude |
| 9 | Rapport | Limites absentes ; état « accepté » auto-déclaré |
| 10 | Visuel | Capture d'écran absente pour un changement visible |

Verdict noté dans le journal : **fusionné**, **corrections** (liste précise),
ou **repris par Claude** (raison).

## 7. Modèle de fiche de mission

```text
V2-xx · <titre> — taille S|M|L|XL — agent <Claude|Codex> (<modèle/effort>)
Dépend de : <missions, API>
Objectif observable : <ce que l'utilisateur ou un test voit>
Écrit : <globs exacts>
Lit : <fichiers exacts>
Interdit : <globs ou actions>
API à consommer : <types/fonctions, fichier:ligne>
API à produire : <signature exacte>
Travail : <étapes numérotées>
Acceptation : <critères vérifiables, chacun avec sa commande>
Preuve : L0 | L1 | capture | mesure
Hors périmètre : <liste>
Pièges connus : <liste>
```

## 8. Modèle de rapport (journal de tranche)

```text
## V2-xx — <titre> (<agent>, <modèle/effort>)
- Changement : <comportement livré>.
- Preuve : <L0 tmp_…, code 0, N tests> ; <L1 tmp_… si GPU> ; <capture>.
- Lectures hors liste : <aucune | liste>.
- Échecs et corrections : <une ligne>.
- Limites : <ce qui n'est pas fait ou pas vérifié>.
- Revue : <fusionné | corrections | repris> par Claude, <date>.
```
