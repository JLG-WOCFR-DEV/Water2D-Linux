# Robinet ARC — mitigeur chromé

- `robinet_chrome.blend` : scène Blender 5.2, 17 pièces séparées, matériaux, caméra et éclairage.
- `robinet_chrome.glb` : modèle seul, en mètres, avec matériaux et noms des pièces.
- `robinet_chrome.png` : rendu de présentation de 1500 × 1500 pixels.
- `create_robinet.py` : script de construction initiale, à exécuter dans un processus Blender distinct.
- `verification.json` : contrôle du maillage. Aucune arête ouverte ou non-manifold détectée.

Hauteur : 363 mm. Portée du bec : 210 mm. Rosace : Ø54 mm.
Bec creux : Ø28 mm, paroi de 1,8 mm. Levier et mousseur détaillés.
Modèle visuel sans cartouche interne ni filetage de raccordement.

## Connexion MCP vérifiée le 5 septembre 2026

MCP officiel de Blender Lab : https://projects.blender.org/lab/blender_mcp
Version 1.0.0, commit `4309a39646e644261624bfcd2bca669b343b7621`.
SDK MCP fixé à la branche 1 (`1.29.1` installé), le SDK 2 étant incompatible.

L'extension `bl_ext.user_default.mcp` est installée et activée.
Le serveur est enregistré sous le nom `blender` dans la configuration utilisateur Codex.
Écoute locale : `127.0.0.1:9876`. Démarrage automatique désactivé.

Test effectué via le client du SDK MCP : initialisation, liste des 26 outils,
puis lecture effective de la scène du robinet dans Blender. Réponse `status: ok`.
Le modèle initial a été créé par script, puis ouvert et inspecté via MCP.

Pour une prochaine session Blender : Préférences → Extensions/Add-ons → MCP →
Start MCP Bridge Server. Redémarrer Codex pour charger les nouveaux outils.

Installation et sauvegardes des préférences :
`/home/legoussejerome/.local/share/blender-mcp-official/`.
