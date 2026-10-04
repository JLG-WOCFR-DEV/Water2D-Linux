# Checkpoint Cursor / Grok — 13 septembre 2026

Lire d'abord [le handoff détaillé](../../archive/HANDOFF-CURSOR-GROK-2026-09-13.md). Arrêt demandé par Jérôme : Codex termine la remise, sans commencer le patch L4. Les corrections U0/L1/L2/W1/I1/L3 sont présentes dans le workspace non commité.

## Contenu

- `checkpoint-manifest.json` : HEAD de base, empreintes du code modifié, nouveaux fichiers et preuves, build, archives ; résultat de reconstruction depuis la base.
- `checkpoint.patch.gz` : diff Git suivi, incluant toutes les modifications locales suivies de la remise.
- `checkpoint-new-files.tar.gz` : nouveaux fichiers de code/tests/docs/preuves de cette passe, hors `.impeccable/` préexistant et hors ce dossier de checkpoint.
- `checkpoint-dist.tar.gz` : build local avec les chemins `dist/...`.
- `git-status.txt` : état observé à la création du checkpoint.
- `build-checkpoint.py` : procédé de création et reconstruction, fourni pour audit, pas à relancer pour masquer des différences.
- `verify-checkpoint.mjs` : contrôle local en lecture seule.

Dans ce workspace, tout est déjà appliqué. Vérifier avant modification :

```sh
portly temp 'node docs/reviews/2026-09-13-cursor-handoff/verify-checkpoint.mjs' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait IDENTIFIANT_RETOURNE
```

Sur un autre checkout de `a99d9d3af02e540289b559d9b0d5f3f1728dad86`, copier ce dossier de checkpoint puis vérifier les SHA-256 des archives depuis le manifeste. Décompresser le patch et appliquer avec `git apply`, extraire `checkpoint-new-files.tar.gz` à la racine et `checkpoint-dist.tar.gz` à la racine. Faire ces travaux bornés via Portly. Ne pas appliquer sur un checkout portant d'autres modifications. Installer les dépendances selon le lockfile si nécessaire, également via Portly ; les archives ne contiennent pas `node_modules`.

Le générateur teste le patch sur les versions des fichiers suivis extraites du HEAD, ajoute les nouveaux fichiers et le build dans un dossier temporaire, puis compare tous les fichiers remis. Il ne prétend pas rejouer toute l'application dans cet autre dossier ni produire une qualification Linux/GPU.

Après un changement Cursor, le vérificateur de remise est historique : ses différences sont attendues. Ne pas réécrire le manifeste ni restaurer le code uniquement pour obtenir un vert. Créer un nouveau dossier de preuve pour L4.

## Validation applicative déjà disponible

L3 : suite complète 805 tests / 113 fichiers, build et lint verts (`tmp_85af4c46`), dernier build + lint + 28 tests ciblés verts (`tmp_fbb37eff`), GPU final `../2026-09-13-l3/after-release.json`, quatre contrôles verts. Détails et limites dans le handoff et le README L3. Cette remise documentaire ne modifie pas le code applicatif après ces preuves.
