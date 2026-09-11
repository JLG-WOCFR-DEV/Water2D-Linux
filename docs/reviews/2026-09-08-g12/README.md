# G12 — ambiances et son discret

11 septembre 2026. Ticket Grok, lot H2. **Code livré.** Pas de G13.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | medium |
| Effort réellement appliqué | **non exposé** |

## Code livré

- Midi / Nuit déjà câblés (R8b) : sélecteur `#ambiance3Switch` dans la barre 3D, synchronisé avec `o_ambiance3`. URL `?ambiance=nuit` inchangée.
- Son procédural dans `src/workshopAudio.ts` : bruit brun filtré, **aucun fichier**, **aucune URL**. Contexte créé seulement après le clic Son.
- Défaut : coupé. Volume mémorisé (`water2d.audio.v1`), pas via les réglages de scène. `o_audioVol` n’est pas persisté avec le panneau.
- Événements agrégés : robinet, drain (largeur de trou), splash d’agitation avec seuil et cooldown. Pas une voix par particule. 9 nœuds max, graphe fixe.
- Mute immédiat. Fondu 80 ms. Pause et onglet masqué suspendent le contexte. Relance = mêmes nœuds, pas de multiplication.
- L’audio ne retarde pas le boot GPU : `AudioContext` absent de `main.ts` / `main3d.ts`.

## Tests (logiciel)

Ciblés : `workshopAudio`, `lightingAmbiance3d`, `persist`, `scenes2d`, `hudCopy`, `panel` (46). `tsc --noEmit` et eslint des fichiers touchés. Job `tmp_1ca1bbcd`.

## Exécution GPU

Chromium 151 headed, `http://127.0.0.1:5298`, job `tmp_2f91d9d1`, 10/10. Coût : 0 contexte tant que Son est off ; après geste, 9 nœuds, `running` ; mute → `suspended`.

## Limites

- VoiceOver : non joué.
- Performance 30/60 toujours différée.
- Pas de samples enregistrés : synthèse locale volontaire (licence = code du dépôt).
- Pas de campagne GPU longue.

## Prochain ticket

**G13** — bibliothèque locale et capture partageable.
