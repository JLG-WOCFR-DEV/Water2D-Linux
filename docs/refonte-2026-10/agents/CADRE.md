# Cadre des agents — Claude, Codex, Grok

Version 1, 13 octobre 2026. S'applique à toute mission du [plan V2](../PLAN-V2.md).
Ce cadre **prévaut** sur les habitudes propres à chaque outil. Une mission qui
le contredit est refusée en revue, même si ses tests passent.

---

## 1. Rôles

| Agent | Rôle | Ce qu'il fait | Ce qu'il ne fait jamais |
| --- | --- | --- | --- |
| **Claude** (Opus, effort élevé) | Architecte, chemin critique, intégrateur | Solveur, couplage, surface, optique, caustiques, matériaux, contrats, ce cadre, rédaction des missions, **revue et fusion de tout** | Déléguer une décision physique ou un contrat ; fusionner sans L0 vert |
| **Codex** (Terra moyen par défaut, Sol élevé si indiqué) | Réalisateur sur API figée | UI, outils, persistance, temps/rejeu côté interface, audio, capture, scripts de mesure, passes de rendu **secondaires spécifiées** | Modifier un contrat, le solveur, la surface ou l'optique cœur ; changer une tolérance ; ajouter une dépendance |
| **Grok** (modèle déclaré par le CLI) | Contenu et documentation | Textes FR/EN, scènes et défis en JSON, données de matériaux sourcées, documentation utilisateur, fiches d'expériences | Écrire du TypeScript ou du WGSL hors `src/next/content/**` ; lire au-delà du paquet fourni |

L'utilisateur tranche les portes de tranche. Aucun agent ne se décerne une
acceptation visuelle.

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
| `src/next/ui/**` sauf `ui/copy/**` | Codex | |
| `src/next/ui/copy/**`, `src/next/content/**` | Grok | Données et textes seulement ; schémas validés par des tests Claude |
| `src/next/tools/**`, `src/next/audio/**`, `src/next/capture/**`, `src/next/play/**` (nouveaux) | Codex | |
| `src/next/params/registry*.ts` (déclarations) | Codex | Codec, validation, uniformes : Claude |
| `scripts/*.mjs` nouveaux listés par une mission | Codex | Scripts de porte existants : lecture seule |
| `tests/*.test.ts` | Propriétaire de la zone testée | Convention plate `tests/next<Zone><Sujet>.test.ts` ; jamais supprimer, assouplir, `.skip` ou `.only` un test d'un autre |
| Moteur historique `src/*.ts`, `index.html` | Personne | Seul Claude, pour un bug bloquant, sur mission dédiée |
| `docs/refonte-2026-10/{PLAN-V2.md,agents/**}`, `AGENTS.md`, `ROADMAP.md` | Claude | |
| `docs/refonte-2026-10/journal/T*.md` | Chaque agent ajoute **sa** section | Dix lignes maximum par mission |
| `docs/user/**` (nouveau) | Grok | |
| `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js` | Claude | Une mission peut demander un ajout précis ; l'agent ne l'improvise pas |

`--allow` (script `check-ownership.mjs`) : les motifs viennent **uniquement** de la fiche de mission ; un motif listé y vaut exception explicite à la carte (par exemple une mission Codex qui écrit un fichier de la zone Claude). Un agent n'ajoute jamais de motif lui-même.

Exception unique : Claude peut écrire un **raccord d'au plus trois lignes** dans
une zone Codex (injection d'un runtime, d'une route), noté dans le journal.
Codex est prévenu dans sa fiche suivante.

## 3. Cycle d'une mission

```mermaid
flowchart LR
  A[Fiche écrite par Claude] --> B[Exécution Codex ou Grok]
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
   `codex/v2-xx-<mot>` créée depuis `refonte/v2`. Grok ne touche pas au dépôt
   par défaut (§5).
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

- Modèle par défaut **Terra / medium** ; la fiche indique **Sol / high** quand la
  mission touche le GPU, l'audio temps réel ou la capture vidéo.
- Lit `AGENTS.md`, ce cadre, sa fiche, puis seulement les fichiers listés.
- Taille de diff indicative : **≤ 800 lignes** hors tests et données générées.
  Au-delà, s'arrêter et proposer un découpage.
- Avant le rapport : `npm run verify` via Portly sur son worktree, plus les
  commandes de la fiche. Joindre les identifiants de job.
- Escalade : après **deux tentatives** échouant sur le même critère sans nouvelle
  information, s'arrêter et écrire le diagnostic (symptôme, hypothèses éliminées,
  sortie exacte). Ne jamais assouplir un test pour passer.

### Grok

- **Mode par défaut : paquet fermé.** Claude prépare un dossier hors dépôt
  `output/grok-packets/V2-xx/` contenant la fiche, le schéma ou les types à
  respecter, les exemples et les seuls fichiers utiles. Grok est lancé via
  Portly avec `--prompt-file`, `--max-turns`, `--output-format json`,
  `--no-subagents`, sans `--continue` implicite ([procédure historique](../../grok-cli-handoff.md)).
- Grok rend **des fichiers complets** dans `output/grok-packets/V2-xx/out/`.
  Claude les copie dans le dépôt, lance L0 et la validation de schéma, puis
  fusionne ou renvoie.
- **Mode dépôt** (worktree `grok/v2-xx-<mot>`) seulement sur autorisation
  explicite de l'utilisateur pour une mission donnée, et uniquement dans
  `src/next/content/**`, `src/next/ui/copy/**`, `docs/user/**`.
- Toute valeur physique fournie (densité, viscosité, indice, tension) porte une
  **source** (titre, éditeur, année, lien). Une valeur sans source est refusée.
- Taille indicative : **≤ 400 lignes** de texte ou de données par mission.
- Lecture hors paquet déclarée dans le rapport = mission refusée et relancée
  dans une session neuve.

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
| 8 | Données Grok | Schéma invalide ; valeur physique sans source |
| 9 | Rapport | Limites absentes ; état « accepté » auto-déclaré |
| 10 | Visuel | Capture d'écran absente pour un changement visible |

Verdict noté dans le journal : **fusionné**, **corrections** (liste précise),
ou **repris par Claude** (raison).

## 7. Modèle de fiche de mission

```text
V2-xx · <titre> — taille S|M|L|XL — agent <Claude|Codex|Grok> (<modèle/effort>)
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

## 9. Modèle de prompt de paquet Grok

```text
Tu travailles sur Water2D, mission V2-xx. Tu n'as accès qu'aux fichiers de ce
paquet. N'en lis aucun autre et n'appelle aucun outil réseau.
Objectif : <...>
Format de sortie : fichiers complets dans out/, chacun valide selon schema.ts.
Règles : textes FR et EN ; valeurs physiques avec source ; aucune invention de
clé, d'identifiant ou de champ absent du schéma ; si une information manque,
écris-la dans out/QUESTIONS.md au lieu de la deviner.
Critères : <liste>.
Rends aussi out/RAPPORT.md (modèle §8).
```
