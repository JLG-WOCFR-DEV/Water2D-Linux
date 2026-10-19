import type { I18n } from '../../params/types';

/** Barre de temps (A5 / V2-27). */
export const timeCopy = {
  controls: { fr: 'Temps de l’expérience', en: 'Experience time' },
  pause: { fr: 'Pause', en: 'Pause' },
  resume: { fr: 'Reprendre', en: 'Resume' },
  step: { fr: 'Un pas', en: 'One step' },
  stepBack: { fr: 'Un pas en arrière', en: 'One step back' },
  speed: { fr: 'Vitesse', en: 'Speed' },
  normalSpeed: { fr: 'vitesse normale', en: 'normal speed' },
  halfSpeed: { fr: 'moitié de la vitesse', en: 'half speed' },
  quarterSpeed: { fr: 'quart de la vitesse', en: 'quarter speed' },
  tenthSpeed: { fr: 'dixième de la vitesse', en: 'one tenth speed' },
  elapsed: { fr: 'Temps simulé', en: 'Simulated time' },
  rewind: { fr: 'Revenir en arrière', en: 'Rewind' },
  rewindHint: { fr: 'Glissez puis relâchez pour revenir en arrière. L’expérience reste en pause.', en: 'Drag, then release to rewind. The experience stays paused.' },
  paused: { fr: 'En pause.', en: 'Paused.' },
  playing: { fr: 'Lecture.', en: 'Playing.' },
  rateAnnouncement: { fr: 'Vitesse : {rate}.', en: 'Speed: {rate}.' },
  rewindAnnouncement: { fr: 'Retour de {time}.', en: 'Rewound {time}.' },
  refusedHint: { fr: 'La commande est indisponible. L’état affiché reste celui de l’expérience.', en: 'This control is unavailable. The display keeps the current experience state.' },
} as const satisfies Record<string, I18n>;

/** Chargement (V2-16). Une étape par valeur de LoadStage, ton rassurant, pas de jargon technique. */
export const loadingCopy = {
  title: { fr: 'Préparation de l\'eau', en: 'Getting the water ready' }, // titre pendant la préparation
  stageAdapter: { fr: 'Recherche de la carte graphique', en: 'Looking for the graphics card' }, // recherche de la carte graphique
  stagePipelines: { fr: 'Préparation de l\'eau et de la lumière', en: 'Preparing the water and the light' }, // préparation des calculs de l'eau et de la lumière
  stageScene: { fr: 'Mise en place du bac et des objets', en: 'Setting up the tank and the objects' }, // mise en place du bac et des objets
  stageFirstFrame: { fr: 'Première image', en: 'First image' }, // première image
  stageReady: { fr: 'Prêt', en: 'Ready' }, // prêt
  progressLabel: { fr: 'Progression de la préparation', en: 'Preparation progress' }, // nom accessible de la barre de progression
  gpuUnavailableTitle: { fr: 'Votre navigateur n\'offre pas WebGPU', en: 'Your browser does not offer WebGPU' }, // le navigateur n'offre pas WebGPU
  gpuUnavailableBody: { fr: 'Utilisez un navigateur récent : Chrome, Edge ou Safari. Mettez-le à jour si la simulation ne démarre pas.', en: 'Use a recent browser: Chrome, Edge, or Safari. Update it if the simulation does not start.' }, // explique quoi faire (navigateur récent, Chrome/Edge/Safari récent)
  faultTitle: { fr: 'La simulation s\'est arrêtée', en: 'The simulation has stopped' }, // la simulation s'est arrêtée en cours de route
  faultBody: { fr: 'Un souci est survenu pendant la simulation. Vous pouvez réessayer.', en: 'Something went wrong during the simulation. You can try again.' },
  retry: { fr: 'Réessayer', en: 'Try again' },
  backToExperiences: { fr: 'Retour aux expériences', en: 'Back to experiences' },
} as const satisfies Record<string, I18n>;

/** Accueil par expériences (V2-17). */
export const playCopy = {
  homeTitle: { fr: 'Jouer avec l\'eau', en: 'Play with water' }, // titre court, ludique
  homeSubtitle: { fr: 'Choisissez une expérience et jouez avec l\'eau.', en: 'Choose an experience and play with the water.' }, // une phrase : choisir une expérience et jouer avec l'eau
  sectionAvailable: { fr: 'Expériences disponibles', en: 'Available experiences' }, // expériences jouables maintenant
  sectionSoon: { fr: 'Expériences à venir', en: 'Upcoming experiences' }, // expériences à venir
  playAction: { fr: 'Jouer', en: 'Play' }, // bouton d'une carte
  soonBadge: { fr: 'Bientôt', en: 'Soon' }, // badge d'une carte pas encore jouable
  soonExplanation: { fr: 'Cette expérience n\'est pas encore prête. Elle arrivera dans une prochaine version.', en: 'This experience is not ready yet. It will arrive in a future version.' }, // pourquoi ce n'est pas encore jouable (fonction pas encore prête)
  scienceToggle: { fr: 'Voir l\'explication scientifique', en: 'Show the scientific explanation' }, // afficher l'explication scientifique d'une carte
  sourcesLabel: { fr: 'Sources', en: 'Sources' }, // libellé de la liste des sources
  backToExperiences: { fr: 'Retour aux expériences', en: 'Back to experiences' },
  toolsLabel: { fr: 'Outils :', en: 'Tools:' }, // « Outils : » avant la liste
  toolStir: { fr: 'Agiter', en: 'Stir' },
  toolGrab: { fr: 'Saisir', en: 'Grab' },
  toolOrbit: { fr: 'Vue', en: 'View' },
  toolBall: { fr: 'Balle', en: 'Ball' },
  toolWaves: { fr: 'Vagues', en: 'Waves' },
  toolGravity: { fr: 'Gravité', en: 'Gravity' },
  toolLight: { fr: 'Lumière', en: 'Light' },
  toolDive: { fr: 'Plonger', en: 'Dive' },
  toolTime: { fr: 'Temps', en: 'Time' },
  toolShake: { fr: 'Secouer', en: 'Shake' },
  toolSpin: { fr: 'Tourner le bac', en: 'Spin the tank' },
  toolPour: { fr: 'Verser', en: 'Pour' },
  toolMatter: { fr: 'Matière', en: 'Matter' },
  toolLayers: { fr: 'Couches', en: 'Layers' },
  toolSound: { fr: 'Son', en: 'Sound' },
} as const satisfies Record<string, I18n>;

/** Atelier APIC des expériences jouables (V2-14b). */
export const liquidWorkshopCopy = {
  canvasLabel: { fr: 'Bac d’eau interactif', en: 'Interactive water tank' },
  dockLabel: { fr: 'Outils de l’expérience', en: 'Experience tools' },
  stir: { fr: 'Agiter', en: 'Stir' },
  grab: { fr: 'Saisir', en: 'Grab' },
  orbit: { fr: 'Vue', en: 'View' },
  ball: { fr: 'Balle', en: 'Ball' },
  waves: { fr: 'Vagues', en: 'Waves' },
  gravity: { fr: 'Gravité', en: 'Gravity' },
  pause: { fr: 'Pause', en: 'Pause' },
  resume: { fr: 'Reprendre', en: 'Resume' },
  speed: { fr: 'Vitesse', en: 'Speed' },
  earth: { fr: 'Terre', en: 'Earth' },
  moon: { fr: 'Lune', en: 'Moon' },
  weightless: { fr: 'Apesanteur', en: 'Weightless' },
  inverted: { fr: 'Inversée', en: 'Inverted' },
  shake: { fr: 'Secouer', en: 'Shake' },
  shakeOff: { fr: 'Immobile', en: 'Still' },
  shakeVertical: { fr: 'De haut en bas', en: 'Up and down' }, // secousse verticale (ondes de Faraday)
  shakeHorizontal: { fr: 'De gauche à droite', en: 'Side to side' }, // secousse horizontale (ballottement)
  shakeHint: { fr: 'Secouez le bac de haut en bas : une onde deux fois plus lente que la secousse naît en une vingtaine de secondes.', en: 'Shake the tank up and down: a wave at half the shaking rate grows within about twenty seconds.' },
  spin: { fr: 'Tourner', en: 'Spin' },
  spinOff: { fr: 'Arrêté', en: 'Stopped' },
  spinSlow: { fr: 'Lentement', en: 'Slowly' },
  spinFast: { fr: 'Vite', en: 'Fast' },
  spinHint: { fr: 'Faites tourner le bac : l’eau se creuse au centre.', en: 'Spin the tank: the water dips in the middle.' },
  light: { fr: 'Lumière', en: 'Light' },
  lightRoom: { fr: 'Fenêtre de l’atelier', en: 'Studio window' }, // panorama seul, sans soleil mobile
  lightMorning: { fr: 'Soleil du matin', en: 'Morning sun' },
  lightNoon: { fr: 'Soleil de midi', en: 'Midday sun' },
  lightEvening: { fr: 'Soleil du soir', en: 'Evening sun' },
  lightHint: { fr: 'Déplacez le soleil : les nappes brillantes du fond suivent.', en: 'Move the sun: the bright patches on the floor follow.' },
  dive: { fr: 'Plonger', en: 'Dive' },
  surface: { fr: 'Remonter', en: 'Surface' },
  diveHint: { fr: 'Passez sous l’eau et regardez vers le haut : le dehors tient dans un disque.', en: 'Go under the water and look up: the outside fits in a disc.' },
  ink: { fr: 'Encre', en: 'Ink' },
  inkCyan: { fr: 'Cyan', en: 'Cyan' },
  inkMagenta: { fr: 'Magenta', en: 'Magenta' },
  inkYellow: { fr: 'Jaune', en: 'Yellow' },
  inkHint: { fr: 'Touchez l’eau pour y poser une goutte d’encre ; glissez pour agiter.', en: 'Tap the water to drop some ink; drag to stir.' },
  layersHeavyTop: { fr: 'Lourd dessus', en: 'Heavy on top' }, // eau salée au-dessus : instable
  layersHeavyBottom: { fr: 'Lourd dessous', en: 'Heavy below' }, // eau salée au-dessous : stable
  layersHint: { fr: 'Posez l’eau salée dessus ou dessous, puis regardez.', en: 'Put the salt water on top or below, then watch.' },
  summaryInk: { fr: 'Encre', en: 'Ink' },
  pourStart: { fr: 'Verser', en: 'Pour' },
  pourStop: { fr: 'Fermer', en: 'Close' }, // fermer le robinet
  pourHint: { fr: 'Ouvrez le robinet : il verse au-dessus du bac.', en: 'Open the tap: it pours over the tank.' },
  pourWater: { fr: 'Eau', en: 'Water' },
  pourSalt: { fr: 'Eau salée', en: 'Salt water' },
  pourOil: { fr: 'Huile', en: 'Oil' },
  pourHoney: { fr: 'Miel', en: 'Honey' },
  summaryPour: { fr: 'Robinet', en: 'Tap' },
  jetStart: { fr: 'Jet', en: 'Jet' }, // P8 Fontaine : la buse relance le jet
  jetStop: { fr: 'Couper', en: 'Cut' },
  jetHint: { fr: 'Lancez le jet : la lumière suit sa courbe.', en: 'Start the jet: the light follows its curve.' },
  summaryJet: { fr: 'Buse', en: 'Nozzle' },
  pourEmpty: { fr: 'réserve vide', en: 'reservoir empty' },
  overflowed: { fr: 'Débordé', en: 'Overflowed' }, // volume sorti du bac, en mL
  soundOn: { fr: 'Son', en: 'Sound' },
  soundOff: { fr: 'Muet', en: 'Muted' },
  soundHint: { fr: 'Écoutez les bulles : chacune sonne à sa fréquence de Minnaert, plus aiguë quand elle est petite.', en: 'Listen to the bubbles: each rings at its Minnaert frequency, higher when smaller.' },
  soundUnavailable: { fr: 'Le son n’est pas disponible dans ce navigateur.', en: 'Sound is not available in this browser.' },
  summaryLight: { fr: 'Lumière', en: 'Light' },
  summaryUnderwater: { fr: 'Sous l’eau', en: 'Under the water' },
  summaryShake: { fr: 'Secousse', en: 'Shake' },
  summarySpin: { fr: 'Rotation', en: 'Spin' },
  stirHint: { fr: 'Glissez sur l’eau pour l’agiter.', en: 'Drag across the water to stir it.' },
  grabHint: { fr: 'Saisissez une balle et relâchez pour la lancer.', en: 'Grab a ball and release to throw it.' },
  orbitHint: { fr: 'Glissez pour tourner autour du bac.', en: 'Drag to orbit around the tank.' },
  ballHint: { fr: 'Ajoutez une balle en pin dans le bac.', en: 'Add a Scots pine ball to the tank.' },
  waveHint: { fr: 'Lancez une vague depuis le bord gauche.', en: 'Send a wave from the left edge.' },
  gravityHint: { fr: 'Choisissez la direction et la force de la gravité.', en: 'Choose gravity’s direction and strength.' },
  pauseHint: { fr: 'Mettez l’eau en pause ou avancez d’un pas.', en: 'Pause the water or move it one step.' },
  speedHint: { fr: 'Ralentissez le temps de l’expérience.', en: 'Slow down the experience.' },
  summaryPlaying: { fr: 'Lecture', en: 'Playing' },
  summaryPaused: { fr: 'En pause', en: 'Paused' },
  summaryRate: { fr: 'Vitesse', en: 'Speed' },
  summaryGravity: { fr: 'Gravité', en: 'Gravity' },
  keyboardHint: { fr: 'Tab ou [ ] : choisir un objet · B : balle · Suppr : retirer', en: 'Tab or [ ]: pick an object · B: ball · Delete: remove' },
  add: { fr: 'Ajouter', en: 'Add' },
  trayTitle: { fr: 'Objets à poser dans l’eau', en: 'Objects to drop in the water' },
  dragHint: { fr: 'Cliquez pour poser, ou glissez jusqu’à l’endroit voulu.', en: 'Click to drop, or drag to the spot you want.' },
  restart: { fr: 'Recommencer', en: 'Restart' },
  experiences: { fr: 'Expériences', en: 'Experiments' },
  allExperiences: { fr: 'Toutes les expériences', en: 'All experiments' },
  workshopTitle: { fr: 'Atelier libre', en: 'Free workshop' },
  theme: { fr: 'Thème', en: 'Theme' },
  themeAuto: { fr: 'Système', en: 'System' },
  themeLight: { fr: 'Clair', en: 'Light' },
  themeDark: { fr: 'Sombre', en: 'Dark' },
  workshopSummary: { fr: 'Le bac au repos, tous les objets, les vagues et la gravité.', en: 'The tank at rest, every object, waves and gravity.' },
  gotIt: { fr: 'Compris', en: 'Got it' },
  gestureHint: { fr: 'Glissez dans l’eau pour l’agiter, saisissez un objet pour le lancer, glissez autour du bac pour tourner.',
    en: 'Drag in the water to stir it, grab an object to throw it, drag around the tank to turn.' },
  pinchHint: { fr: 'Deux doigts : écartez pour zoomer, déplacez pour tourner.', en: 'Two fingers: spread to zoom, move to turn.' },
} as const satisfies Record<string, I18n>;

/** Inspecteur d'objet (V2-19). */
export const inspectorCopy = {
  title: { fr: 'Détails de l\'objet', en: 'Object details' }, // titre de l'inspecteur d'un objet
  objectsTitle: { fr: 'Objets dans le bac', en: 'Objects in the tank' },
  ballNumber: { fr: 'Balle {number}', en: 'Ball {number}' },
  duckNumber: { fr: 'Canard {number}', en: 'Duck {number}' },
  cubeNumber: { fr: 'Cube {number}', en: 'Cube {number}' },
  pebbleNumber: { fr: 'Galet {number}', en: 'Pebble {number}' },
  hollowRubber: { fr: 'Caoutchouc creux', en: 'Hollow rubber' },
  selected: { fr: 'Objet {number} sélectionné', en: 'Object {number} selected' },
  adding: { fr: 'Ajout de l’objet…', en: 'Adding the object…' },
  removed: { fr: 'Objet retiré', en: 'Object removed' },
  material: { fr: 'Matière', en: 'Material' },
  density: { fr: 'Densité', en: 'Density' }, // libellé, unité affichée à part (kg/m³)
  mass: { fr: 'Masse', en: 'Mass' },
  size: { fr: 'Taille', en: 'Size' },
  floats: { fr: 'Flotte', en: 'Floats' }, // prédiction : flotte
  neutral: { fr: 'Entre deux eaux', en: 'Neither sinks nor floats' }, // prédiction : reste entre deux eaux
  sinks: { fr: 'Coule', en: 'Sinks' }, // prédiction : coule
  predictionHint: { fr: 'Cette prédiction compare la densité de l\'objet à celle du liquide.', en: 'This prediction compares the density of the object with that of the liquid.' }, // la prédiction compare la densité de l'objet à celle du liquide
  lift: { fr: 'Remonter à la surface', en: 'Lift to the surface' }, // remonter l'objet à la surface
  remove: { fr: 'Retirer', en: 'Remove' },
  add: { fr: 'Ajouter', en: 'Add' },
  limitReached: { fr: 'Limite de 8 objets atteinte.', en: 'Limit of 8 objects reached.' },
  empty: { fr: 'Sélectionnez un objet pour voir ses propriétés.', en: 'Select an object to see its properties.' },
  custom: { fr: 'Personnalisée', en: 'Custom' },
  exactDensity: { fr: 'Saisie précise de la densité', en: 'Precise density input' },
  apply: { fr: 'Appliquer', en: 'Apply' },
  applied: { fr: 'Valeur appliquée', en: 'Applied value' },
  refusedHint: { fr: 'La modification a été refusée. La valeur appliquée est conservée.', en: 'The change was refused. The applied value is unchanged.' }, // nombre maximal d'objets atteint (8)
  liftShort: { fr: 'Remonter', en: 'Lift up' }, // bouton court de la bulle : remonter l'objet à la surface
  more: { fr: 'Densité exacte, masse, taille', en: 'Exact density, mass, size' }, // section repliée de la bulle
  water: { fr: 'eau', en: 'water' }, // comparaison « 350 kg/m³ · eau 998 kg/m³ »
  close: { fr: 'Fermer', en: 'Close' },
  objectKeyHint: { fr: 'Tab passe d’un objet à l’autre, Entrée ouvre ses réglages, Échap ferme.', en: 'Tab moves between objects, Enter opens its settings, Escape closes.' },
} as const satisfies Record<string, I18n>;
