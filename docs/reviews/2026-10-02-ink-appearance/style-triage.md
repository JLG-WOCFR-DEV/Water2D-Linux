# Contrôle de styles — changement ciblé M2

Le seul changement HTML M2 ouvre l'élévation lumineuse jusqu'à 0° pour permettre la source verticale monde déclarée. Les styles existants sont conservés.

Le hook Impeccable a signalé quatre correspondances existantes : un halo de poignée de lampe et trois conteneurs avec débordement coupé. Le halo indique une source lumineuse ; html/body délimitent l'application canvas plein écran ; le nav utilise `overflow-x: clip` avec son débordement vertical visible. Les menus mobiles sont fixed et les aides natives utilisent la top layer. Ces correspondances sont des faux positifs dans ce périmètre.

Deux exceptions de valeur, limitées à `index.html`, ont été ajoutées à `.impeccable/config.json` sous Portly (`tmp_22e25267` et `tmp_25d33ac5`, codes 0). Aucun fichier entier ni règle globale n'est ignoré ; l'exception antérieure nested-cards est conservée. Les avis antérieurs sur bordures et ombres restent visibles, sans refonte UI demandée dans ce lot.

La recette finale `tmp_250c9b97` (code 0) utilise les menus d'ajout et l'inspecteur réels ; les captures du HUD de refus éclairage et budget ont été lues. Le message reste visible et les objets peuvent être supprimés/ajoutés dans les viewports de recette. Les contrôles d'angle autorisent effectivement 0°, sans changer l'angle initial. Ce contrôle ciblé ne requalifie pas tous les styles ni tous les viewports mobiles. L'acceptation des images M2 et ses limites figurent dans le README.
