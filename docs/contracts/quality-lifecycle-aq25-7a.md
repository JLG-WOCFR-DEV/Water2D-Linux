# AQ25-7a / AS19-1 — Capture, resize et fenêtres d’auto-qualité

Contrat du 27 septembre 2026. Diagnostic Astra (raisonnement élevé), réalisation Sol (élevé), revue/intégration Codex. Sous-lot du premier chantier de la roadmap IA/effort ; ne clôt pas AS19-1, AQ25-7 ni RG26-8.

## Défauts établis avant correction

Dans le host 3D, le callback de capture `setPending(false)` libère le verrou sans relancer le resize différé. Si le timer de resize expire pendant le readback, `resizeDeferred` reste vrai ; `gpuIdle` interdit alors les prochaines frames. L’auto-qualité peut masquer ce blocage en demandant une nouvelle résolution, ce qui n’est pas une reprise correcte.

L’auto-qualité consomme par ailleurs la cadence brute du HUD, qui inclut les interruptions capture/resize/masquage. Une fenêtre pauvre précédant une interruption peut s’ajouter à une fenêtre polluée et déclencher une baisse injustifiée. Les seuils du régulateur pur ne sont pas en cause.

## Comportement requis

1. Libérer une capture, sur succès ou erreur récupérable, relance le dernier resize différé si la session est vivante et sans erreur GPU fatale. Les demandes successives se regroupent ; les valeurs les plus récentes gagnent. Pas de nouvelle allocation sous verrou.
2. Programmation et exécution du resize vérifient la vie de la session. Abort, démontage ou erreur fatale interdisent toute réallocation tardive et tout nouveau timer. `pending` décrit les travaux en attente et `effective` les dimensions réellement appliquées ; l’intention utilisateur n’est pas réécrite.
3. La fenêtre d’auto-qualité est indépendante du compteur du HUD. Capture, resize, bascule renderer, pause, masquage et changement explicite de qualité/cadence invalident fenêtre et hystérésis. Une interruption entre deux callbacks rAF doit aussi être prise en compte.
4. Après reprise, attendre 500 ms continus admissibles avant une première observation. Une génération associe chaque complétion de frame à sa fenêtre ; une ancienne complétion ne peut pas alimenter la nouvelle.
5. L’occupation GPU par une frame normale n’est pas une interruption : une frame lente doit toujours peser dans la mesure. Conserver les deux fenêtres pauvres, trois fenêtres bonnes, seuils, ordre des leviers et garde de résolution SSFR existants.
6. Aucun changement de population, timestep, forces, préférences, format exporté ou API d’effet futur. Aucun nouveau benchmark ni régulateur p95.

## Vérification

Contrôleur injectable utilisé par le host, avec tests de comportement : capture différée et resize multiples sur succès/rejet ; abort/fatal sans reprise ; intention inchangée ; fenêtre pauvre interrompue et complétions obsolètes ignorées ; deux fenêtres pauvres fraîches dégradent, trois bonnes restaurent ; GPU lent mesuré. Ajouter un parcours navigateur nominal capture/resize/reprise et auto off, sur origine isolée.

Ne pas présenter un readback retardé artificiel comme une preuve GPU réelle. La sérialisation capture/bascule renderer, device loss réel, transactions d’allocation complètes, plafonds mémoire des effets futurs, qualification multi-GPU et p95 restent ouverts. Une preuve de contrôleur logiciel ne ferme pas ces portes.
