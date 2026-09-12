# Water2D — Évaluation B indépendante (Impeccable)

Cible : `/Volumes/Dev/Code/Water2D-Linux/index.html` et modules UI de `src/`. Date : 2026-09-12. Évaluation B conservée indépendante de A ; aucun résultat A ni ancien rapport `.impeccable` consulté. Ignore-list absente selon le coordinateur. Audit seul : aucun code, dépendance ou test modifié/exécuté par B.

## Détecteur déterministe

Exécuté **une seule fois** via Portly, job `tmp_ef61e223` :

`node /Users/legoussejerome/.agents/skills/impeccable/scripts/detect.mjs --json index.html > /tmp/water2d-detector.json`

`portly wait tmp_ef61e223` a fourni le vrai code de sortie **2 = findings**. JSON intégral : `/tmp/water2d-detector.json`.

**Limite explicite du détecteur : mode regex dégradé.** Modules `htmlparser2`, `css-select`, `css-tree`, `domutils` indisponibles. Il annonce ne pas évaluer les propriétés personnalisées, correspondances sélecteurs ni contrastes calculés. Le faible nombre de signaux ne prouve donc pas une interface exempte de défauts.

| Règle | Compte brut | Niveau | Emplacement | Vérification |
|---|---:|---|---|---|
| `dark-glow` / Glowing shadow accents | 1 | warning, catégorie slop | `index.html:169`, `#lamp-handle`, halo `#8fe3ff` | Faux positif de jugement anti-slop : petit repère de manipulation d’une lampe dans le bassin ; le halo aide à détacher un outil cyan du rendu sombre. Il ne s’agit pas d’une série de cartes ou CTA décoratifs. Conserver éventuellement une zone de frappe plus grande ; ne pas supprimer mécaniquement ce repère utile. |

Total : **1 signal brut, 1 faux positif contextualisé, 0 anti-pattern anti-slop retenu par ce scan limité**. Le CSS contient des problèmes fonctionnels décrits ci-dessous, indépendants de ce détecteur.

## Preuves navigateur et limites

- Navigateur natif CUA, **nouvel onglet indépendant** à `http://127.0.0.1:4186/`, créé après libération du créneau A. Accueil inspecté visuellement à 1280×720, puis une seule tentative « Eau 2D ».
- Le lancement 2D reste sur « Chargement de la scène… Vous pouvez choisir un autre mode. » pendant la session ciblée. Le résumé de scène reste vide. Aucune erreur/warning dans les 12 dernières entrées demandées. **Pas de conclusion de qualification GPU** : pas de second lancement, pas de `force`, pas de campagne parallèle. Les bugs ci-dessous concernent le chrome utilisable pendant ce chargement ou sont identifiés précisément dans la source.
- L’API `tab.playwright.evaluate` est documentée **read-only** ; aucun mécanisme autorisé de mutation/injection de script n’est disponible. Préflight mutateur titre/script non exécuté, aucun overlay `impeccable` injecté, aucun live-server du détecteur démarré, aucun résultat console de scan navigateur revendiqué. Fallback : CLI + capture native + mesures DOM en lecture seule + interactions clavier natives.
- Visibilité navigateur conservée en arrière-plan ; pas de présentation `[Human]`. Captures natives vues dans le contexte B, pas de PNG persistant revendiqué.
- Viewport mobile testé à 320×568 puis 390×844 ; override **réinitialisé**. Onglet B **fermé** à la fin ; preview : serveur fourni et géré par le parent, B n’en a créé aucun.
- Saisie de Volume changée temporairement pour reproduction puis rétablie à 35. Pas de scène sauvée, supprimée ou importée.

## Audit technique : 12/20 — Acceptable, travail significatif nécessaire

| Dimension | /4 | Preuve principale |
|---|---:|---|
| Accessibilité | 2 | Vrais labels, focus visibles et annonces ponctuelles, mais le dialogue modal laisse le focus sortir ; contexte canvas perdu après remplacement. |
| Performance UI | 3 | DOM sobre, icônes ciblées, chargement des modes à la demande, peu de transitions ; performance simulation/GPU non qualifiée dans B. |
| Theming | 3 | Palette et tokens cohérents pour le chrome ; accueil et gizmos répliquent plusieurs couleurs en dur. Thème sombre fixe assumé, absence de mode clair non comptée comme bug. |
| Responsive | 1 | Breakpoints et panneaux bas existent, mais à 320×568 la barre mesure 572 px, dépasse l’écran et coupe des commandes. |
| Intégrité d’implémentation | 3 | Outil de simulation spécifique et cohérent, faux positif lumineux justifié ; quelques états de contrôle et promesses d’export divergent de l’implémentation. |
| **Total** | **12/20** | **Acceptable** |

Verdict d’intégrité : **système de produit cohérent**, pas de dérive anti-slop systémique démontrée. Le principal problème est fonctionnel : clavier, dimensions et fidélité entre valeur affichée et appliquée. Le détecteur brut ne doit pas ancrer cette conclusion.

## Findings prioritaires

**2 P1, 5 P2 ; aucun P0 global ni P3 ajouté au décompte.** Les problèmes tactiles secondaires sont regroupés avec le responsive.

### B1 — P1 — Les dialogues annoncés modaux ne contiennent pas le focus ni les raccourcis

- Emplacements : `index.html:483` et `index.html:502` (`role=dialog aria-modal=true`) ; `src/panel.ts:528` (ouverture Aide), `src/sceneLibraryBar.ts:85` (Bibliothèque) ; raccourcis globaux `src/main.ts:1640`, `src/main3d.ts:1938`.
- **Reproduit navigateur** : ouvrir Aide place le focus sur « Fermer » ; presser Tab déplace le focus sur `#panelToggle`, tandis que `#helpDialog` reste visible et `aria-modal="true"`. Mesure DOM : `{activeId:'panelToggle',modal:'true',visible:true}`.
- Bibliothèque emploie le même mécanisme `hidden` + focus d’entrée sans confinement ni `inert`. Les raccourcis de scène filtrent seulement les champs de saisie ; sur les boutons d’un dialogue, une lettre comme D reste une commande de scène lorsque le runtime est prêt (constat source, pas reproduction de création d’objet pendant B).
- Impact : navigation clavier derrière un dialogue présenté comme exclusif, contexte lecteur d’écran contradictoire et modification possible du bassin en consultant l’aide.
- Référence : ordre du focus / interaction clavier et contrat ARIA modal (WCAG 2.4.3, 4.1.2).
- Recommandation : un mécanisme partagé de dialogue (`<dialog>.showModal()` ou équivalent), confinement et restitution du focus, arrière-plan inert, garde des raccourcis globaux lorsque le dialogue est actif. `$impeccable harden`.

### B2 — P1 — À 320×568, la barre d’atelier occupe plus que tout l’écran

- Emplacements : `index.html:39–41` (barre fixe et flex-wrap), `index.html:52` (groupes switch non repliables), `index.html:247` (breakpoints), `index.html:435` (`sceneIo`).
- **Reproduit navigateur** à 320×568, mode 2D/simple : `#modebar` **320×572**, `#sceneIo` x=8..364, `#o_capturePng` x=280..360. « Capturer » est coupé à droite ; le message de chargement commence à **y=588** hors écran ; le panneau ouvert ne conserve que **2 px** de hauteur (y=558..560), son bouton de titre finit à y=605.375.
- À 390×844, la barre reste haute de **412 px**, soit environ 49 % de la hauteur. Ce constat est celui du chrome durant le chargement, pas une assertion sur le rendu de l’eau.
- Impact : plusieurs actions et états ne sont plus accessibles visuellement, espace d’interaction du bassin supprimé sur petit écran. `overflow:hidden` du document empêche de récupérer le contenu par défilement normal.
- Défauts tactiles liés : Aide/Son restent **36 px** de haut sur mobile ; le bouton Objets mesure environ **30×32 px** malgré le conteneur de 44 px. Ne pas confondre cette recommandation 44 px avec une violation automatique du minimum WCAG 2.2 de 24 px.
- Recommandation : barre primaire compacte, opérations de fichier/édition repliées dans une commande secondaire, groupe fichier qui se replie réellement et plafond de hauteur avec défilement contrôlé. Vérifier 320×568, 390×844 et paysage avant publication. `$impeccable adapt`.

### B3 — P2 — La saisie numérique peut afficher une valeur différente de celle appliquée

- Emplacements : `src/panel.ts:430–431`, `src/panel.ts:440–461`, `src/numericField.ts:26`.
- **Reproduit navigateur** : Volume (pas 5), saisir **41**, presser Entrée : le champ reste **41**, le range devient **40**, `aria-invalid="false"`. Le navigateur a normalisé le range au pas ; `syncFromRange` refuse de synchroniser le nombre tant qu’il est actif.
- Impact : l’utilisateur croit valider exactement 41 alors que le contrôle source vaut 40. La même mécanique sert les réglages de laboratoire.
- Le message d’erreur numérique créé dans `panel.ts` ne reçoit pas d’ID ni `aria-describedby`/`aria-errormessage`, et n’est pas une zone live ; sa relation au champ est seulement visuelle (constat source).
- Recommandation : normaliser/refuser le pas avant application ou recopier explicitement la valeur réellement retenue après affectation du range ; relier le message d’erreur au champ et traiter les champs vides à la sortie. `$impeccable harden`.

### B4 — P2 — Le remplacement de canvas supprime sa description accessible

- Emplacements : `index.html:327`, `src/panel.ts:70–76`, `src/panel.ts:386–392`, `src/boot.ts:144–150`.
- **Preuve source** : le canvas initial est lié à `sceneSummary` par `aria-describedby`. `copyCanvasIdentity()` ne copie que `aria-label` et `tabindex`, puis `replaceCanvas()` crée un nouveau canvas à chaque arrêt/changement de mode. La description n’est restaurée nulle part.
- Impact : après changement de mode ou reprise après erreur, un lecteur d’écran garde le nom du bassin mais perd le résumé (objets/sélection/pause) pourtant maintenu par `publishSceneDescription()`.
- Vérification browser limitée : le premier canvas a bien `aria-describedby='sceneSummary'` ; pas de deuxième lancement demandé pendant ce créneau.
- Recommandation : conserver explicitement le lien de description à chaque remplacement et tester le cycle premier lancement → mode différent → focus canvas. `$impeccable harden`.

### B5 — P2 — Le menu Ajouter expose un rôle menu sans navigation par flèches

- Emplacements : `index.html:393–399`, `src/panel.ts:540–548`, `src/panel.ts:559–601`, `src/keyboardMap.ts:68–74`.
- **Reproduit navigateur** : ouvrir Ajouter place le focus sur « Poser un canard » ; ArrowDown laisse le focus exactement sur ce premier menuitem. La seule touche gérée par le menu dans la source est Échap.
- Impact : comportement attendu d’un menu annoncé par les technologies d’assistance absent ; dans un runtime prêt, les flèches peuvent en plus atteindre les commandes globales de déplacement de caméra/objet (source).
- Recommandation : soit utiliser un simple groupe de boutons avec parcours Tab assumé, soit implémenter le modèle menu complet (flèches, Home/End, retour de focus, arrêt des raccourcis scène). `$impeccable harden`.

### B6 — P2 — Les commandes de bibliothèque sans sélection restent actives et muettes

- Emplacements : `index.html:509–512`, `src/sceneLibraryBar.ts:99–115`, `src/sceneLibraryBar.ts:208–209`, `src/sceneLibraryBar.ts:224–245`.
- **Preuve source** : Ouvrir/Dupliquer/Renommer/Supprimer sont toujours activés dans le HTML ; `paint()` ne synchronise aucun état disabled. Les handlers font seulement `if (!selectedId) return`. Une ouverture avec des scènes présentes ne choisit pas automatiquement la première (`selectedId` initial null).
- Impact : une bibliothèque vide — ou une liste sans sélection — propose quatre actions qui ne produisent aucun feedback. Le problème ne dépend ni du GPU ni de la performance.
- Recommandation : désactiver les commandes dépendant de la sélection et fournir un état « Sélectionnez une scène », en conservant Enregistrer comme action disponible. `$impeccable harden`.

### B7 — P2 — « Capturer + UI » ne capture pas l’interface montrée à l’écran

- Emplacements : `index.html:493`, `index.html:517`, `src/sceneLibraryBar.ts:184`, `src/frameCapture.ts:116–141`.
- **Preuve source** : `encodeCapturePng` reconstruit une barre de 52 px avec le texte « Water2D » et un badge HUD tronqué à 64 caractères. Les commandes, réglages et panneaux de l’interface ne sont jamais dessinés. Le libellé +UI et l’aide « avec ou sans barre » peuvent laisser attendre une capture de l’état visible de l’atelier.
- Impact : l’image exportée ne documente pas les réglages/actions visibles que l’utilisateur voulait partager.
- Recommandation : renommer précisément « Avec titre et légende » si cette sortie est voulue, ou capturer les éléments UI promis. `$impeccable clarify`.

## Points solides à conserver

- Libellés français concrets, boutons et inputs natifs, `aria-pressed`/`aria-expanded` largement présents ; commandes nommées à côté des icônes.
- Focus visible systématique et transitions brèves ; `prefers-reduced-motion` conserve les changements d’état sans animation. Pas de surcharge animée démontrée.
- Erreur GPU présentée avec titre compréhensible, récupération explicite et diagnostic technique séparé ; aucune extrapolation de B à la stabilité matérielle.
- Description concise de la scène prévue pour lecteurs d’écran, annonces ponctuelles et absence de rafale d’annonces de FPS.
- Choix Simple/Laboratoire, panneaux exclusifs aux tailles compactes, tailles de viewport/safe-area déjà traitées : une base exploitable, même si le volume de commandes excède la place sur 320 px.

## Actions proposées

1. P1 `$impeccable adapt` : compacter la barre et rendre les commandes accessibles à 320 px.
2. P1/P2 `$impeccable harden` : dialogues, routage clavier, menu, valeurs numériques et état bibliothèque.
3. P2 `$impeccable clarify` : préciser la promesse de la capture annotée.
4. `$impeccable polish` : harmoniser les cibles de frappe et remplacer les doublons de couleur de l’accueil par les tokens existants.

Ces recommandations n’autorisent aucune intervention sur G15 ; B n’a commencé aucun ticket G15.
