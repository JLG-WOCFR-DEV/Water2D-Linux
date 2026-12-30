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
  rewindHint: {
    fr: 'Glissez puis relâchez pour revenir en arrière. L’expérience reste en pause.',
    en: 'Drag, then release to rewind. The experience stays paused.',
  },
  paused: { fr: 'En pause.', en: 'Paused.' },
  playing: { fr: 'Lecture.', en: 'Playing.' },
  rateAnnouncement: { fr: 'Vitesse : {rate}.', en: 'Speed: {rate}.' },
  rewindAnnouncement: { fr: 'Retour de {time}.', en: 'Rewound {time}.' },
  marks: { fr: 'Moments', en: 'Moments' },
  markRelease: { fr: 'Lâcher', en: 'Release' },
  markImpact: { fr: 'Impact', en: 'Impact' },
  markOverflow: { fr: 'Débordement', en: 'Overflow' },
  markBack: { fr: '{kind}, il y a {time} : y revenir', en: '{kind}, {time} ago: go back to it' },
  refusedHint: {
    fr: 'La commande est indisponible. L’état affiché reste celui de l’expérience.',
    en: 'This control is unavailable. The display keeps the current experience state.',
  },
} as const satisfies Record<string, I18n>;

/** Chargement (V2-16). Une étape par valeur de LoadStage, ton rassurant, pas de jargon technique. */
export const loadingCopy = {
  title: { fr: "Préparation de l'eau", en: 'Getting the water ready' }, // titre pendant la préparation
  stageAdapter: { fr: 'Recherche de la carte graphique', en: 'Looking for the graphics card' }, // recherche de la carte graphique
  stagePipelines: { fr: "Préparation de l'eau et de la lumière", en: 'Preparing the water and the light' }, // préparation des calculs de l'eau et de la lumière
  stageScene: { fr: 'Mise en place du bac et des objets', en: 'Setting up the tank and the objects' }, // mise en place du bac et des objets
  stageFirstFrame: { fr: 'Première image', en: 'First image' }, // première image
  stageReady: { fr: 'Prêt', en: 'Ready' }, // prêt
  progressLabel: { fr: 'Progression de la préparation', en: 'Preparation progress' }, // nom accessible de la barre de progression
  gpuUnavailableTitle: {
    fr: "Votre navigateur n'offre pas WebGPU",
    en: 'Your browser does not offer WebGPU',
  }, // le navigateur n'offre pas WebGPU
  gpuUnavailableBody: {
    fr: 'Utilisez un navigateur récent : Chrome, Edge ou Safari. Mettez-le à jour si la simulation ne démarre pas.',
    en: 'Use a recent browser: Chrome, Edge, or Safari. Update it if the simulation does not start.',
  }, // explique quoi faire (navigateur récent, Chrome/Edge/Safari récent)
  gpuRefusedTitle: { fr: 'La carte graphique n’a pas répondu', en: 'The graphics card did not answer' },
  gpuRefusedBody: {
    fr: 'Rechargez la page. Si cela continue, redémarrez le navigateur et vérifiez que l’accélération matérielle est activée.',
    en: 'Reload the page. If this goes on, restart the browser and check that hardware acceleration is on.',
  }, // le navigateur convient, la carte ou son pilote ont refusé
  reload: { fr: 'Recharger la page', en: 'Reload the page' },
  chunkTitle: { fr: 'L’atelier n’a pas pu être chargé', en: 'The workshop could not be loaded' },
  chunkBody: {
    fr: 'La connexion a été coupée, ou une nouvelle version vient d’être publiée. Rechargez la page.',
    en: 'The connection was lost, or a new version has just been published. Reload the page.',
  }, // code de l'interface introuvable
  faultTitle: { fr: "La simulation s'est arrêtée", en: 'The simulation has stopped' }, // la simulation s'est arrêtée en cours de route
  faultBody: {
    fr: 'Un souci est survenu pendant la simulation. Vous pouvez réessayer.',
    en: 'Something went wrong during the simulation. You can try again.',
  },
  startFaultTitle: { fr: "La simulation n'a pas pu démarrer", en: 'The simulation could not start' },
  startFaultBody: {
    fr: 'La carte graphique a signalé une erreur pendant la préparation. Vous pouvez réessayer.',
    en: 'The graphics card reported an error during the preparation. You can try again.',
  }, // échec avant la première image
  faultDetail: { fr: 'Détail technique', en: 'Technical detail' },
  stalledBody: {
    fr: 'C’est plus long que prévu. Vous pouvez attendre encore ou recharger la page.',
    en: 'This is taking longer than expected. You can keep waiting or reload the page.',
  }, // plus aucun progrès, sans erreur
  retry: { fr: 'Réessayer', en: 'Try again' },
  backToExperiences: { fr: 'Retour aux expériences', en: 'Back to experiences' },
} as const satisfies Record<string, I18n>;

/** Accueil par expériences (V2-17). */
export const playCopy = {
  homeTitle: { fr: "Jouer avec l'eau", en: 'Play with water' }, // titre court, ludique
  homeSubtitle: {
    fr: "Choisissez une expérience et jouez avec l'eau.",
    en: 'Choose an experience and play with the water.',
  }, // une phrase : choisir une expérience et jouer avec l'eau
  sectionAvailable: { fr: 'Expériences disponibles', en: 'Available experiences' }, // expériences jouables maintenant
  sectionSoon: { fr: 'Expériences à venir', en: 'Upcoming experiences' }, // expériences à venir
  // A2: the six tranches as groups of the catalogue and the drawer; short names, to be read over by the user.
  trancheT1: { fr: 'Premiers gestes', en: 'First moves' }, // bac, balles, vagues, canard
  trancheT2: { fr: 'Gravité et lumière', en: 'Gravity and light' }, // planète, Lune, gravité inversée, Faraday, caustiques, Snell, piscine
  trancheT3: { fr: 'Mélanges', en: 'Mixtures' }, // encre, couches, huile, miel, écume, sel
  trancheT4: { fr: 'Grandes expériences', en: 'Classic experiments' }, // Archimède, Newton, Colladon, goutte en apesanteur
  trancheT5: { fr: 'Machines et forces', en: 'Machines and forces' }, // batteur, buses, attracteur
  trancheT6: { fr: 'Écoulements', en: 'Flows' }, // barrage, courants, marées, plage, île
  searchLabel: { fr: 'Chercher une expérience', en: 'Search the experiments' },
  searchHint: { fr: 'Miel, canard, marée…', en: 'Honey, duck, tide…' },
  searchGroups: { fr: 'Familles', en: 'Groups' },
  searchResults: { fr: 'Résultats', en: 'Results' },
  searchCount: { fr: '{n} résultats', en: '{n} results' },
  searchOne: { fr: '{n} résultat', en: '{n} result' },
  searchNone: { fr: 'Rien de ce nom. Essayez un autre mot.', en: 'Nothing by that name. Try another word.' },
  playAction: { fr: 'Jouer', en: 'Play' }, // bouton d'une carte
  soonBadge: { fr: 'Bientôt', en: 'Soon' }, // badge d'une carte pas encore jouable
  soonExplanation: {
    fr: "Cette expérience n'est pas encore prête. Elle arrivera dans une prochaine version.",
    en: 'This experience is not ready yet. It will arrive in a future version.',
  }, // pourquoi ce n'est pas encore jouable (fonction pas encore prête)
  scienceToggle: { fr: "Voir l'explication scientifique", en: 'Show the scientific explanation' }, // afficher l'explication scientifique d'une carte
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
  toolForces: { fr: 'Forces', en: 'Forces' },
  journeySection: { fr: 'Parcours guidé', en: 'Guided journey' },
  journeyStart: { fr: 'Commencer le parcours', en: 'Start journey' },
  journeyStepOf: { fr: 'Étape {step}/{total}', en: 'Step {step}/{total}' },
  journeyPredict: { fr: 'Prédire', en: 'Predict' },
  journeyTry: { fr: 'Essayer', en: 'Try' },
  journeyObserve: { fr: 'Observer', en: 'Observe' },
  journeyPrev: { fr: 'Précédent', en: 'Previous' },
  journeyNext: { fr: 'Étape suivante', en: 'Next step' },
  journeyFinish: { fr: 'Terminer le parcours', en: 'Finish the journey' },
  journeyExitFree: { fr: 'Quitter le parcours', en: 'Leave the journey' },
  journeyFold: { fr: 'Replier le guide', en: 'Collapse guide' },
  journeyNav: { fr: 'Navigation du parcours', en: 'Journey navigation' },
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
  slope: { fr: 'Pente douce', en: 'Gentle slope' }, // P17 courant de densité : gₓ = 3 m/s²
  steep: { fr: 'Forte pente', en: 'Steep slope' }, // gₓ = 6 m/s²
  moonHandle: { fr: 'Déplacer la lune', en: 'Move the moon' },
  moonHint: {
    fr: 'Glissez la lune ou utilisez les flèches ; Début la remet à sa place.',
    en: 'Drag the moon or use the arrow keys; Home puts it back.',
  },
  shake: { fr: 'Secouer', en: 'Shake' },
  shakeOff: { fr: 'Immobile', en: 'Still' },
  shakeVertical: { fr: 'De haut en bas', en: 'Up and down' }, // secousse verticale (ondes de Faraday)
  shakeHorizontal: { fr: 'De gauche à droite', en: 'Side to side' }, // secousse horizontale (ballottement)
  shakeHint: {
    fr: 'Secouez le bac de haut en bas : une onde deux fois plus lente que la secousse naît en une vingtaine de secondes.',
    en: 'Shake the tank up and down: a wave at half the shaking rate grows within about twenty seconds.',
  },
  spin: { fr: 'Tourner', en: 'Spin' },
  spinOff: { fr: 'Arrêté', en: 'Stopped' },
  spinSlow: { fr: 'Lentement', en: 'Slowly' },
  spinFast: { fr: 'Vite', en: 'Fast' },
  spinFaster: { fr: 'Très vite', en: 'Very fast' },
  teaStopHint: {
    fr: 'Arrêtez le bac maintenant et regardez l’encre du fond.',
    en: 'Stop the tank now and watch the ink on the floor.',
  },
  spinHint: {
    fr: 'Faites tourner le bac : l’eau se creuse au centre.',
    en: 'Spin the tank: the water dips in the middle.',
  },
  light: { fr: 'Lumière', en: 'Light' },
  lightRoom: { fr: 'Fenêtre de l’atelier', en: 'Studio window' }, // panorama seul, sans soleil mobile
  lightMorning: { fr: 'Soleil du matin', en: 'Morning sun' },
  lightNoon: { fr: 'Soleil de midi', en: 'Midday sun' },
  lightEvening: { fr: 'Soleil du soir', en: 'Evening sun' },
  lightLowSun: { fr: 'Soleil par la fenêtre', en: 'Sun through the window' },
  lightNight: { fr: 'Nuit · Lampe', en: 'Night · Lamp' },
  lightRoomLamp: { fr: 'Lampe de pièce', en: 'Room lamp' },
  lightWaterSection: { fr: 'Dans l’eau (néons & LEDs)', en: 'In water (neons & LEDs)' },
  lightLampSection: { fr: 'Lampe et eau trouble', en: 'Lamp and cloudy water' },
  lightLamp: { fr: 'Lampe au-dessus du bac', en: 'Lamp over the tank' },
  lightLampPlace: { fr: 'Place de la lampe', en: 'Place of the lamp' },
  lightLampWidth: { fr: 'Largeur du faisceau', en: 'Width of the beam' },
  lightLampPower: { fr: 'Puissance', en: 'Power' },
  lightLaser: { fr: 'Laser vert', en: 'Green laser' },
  lightLaserPlace: { fr: 'Place du laser', en: 'Place of the laser' },
  lightLaserAim: { fr: 'Visée', en: 'Aim' },
  lightLaserFan: { fr: 'Ouverture en nappe', en: 'Opening of the fan' },
  lightLaserPower: { fr: 'Puissance du laser', en: 'Power of the laser' },
  lightMilk: { fr: 'Lait dans l’eau', en: 'Milk in the water' },
  lightMilkUnit: { fr: 'ml pour 10 L', en: 'ml per 10 L' },
  lightAddNeon: { fr: '+ Néon', en: '+ Neon' },
  lightAddLed: { fr: '+ LED', en: '+ LED' },
  lightPoolPreset: { fr: 'Piscine LED', en: 'LED pool' },
  lightClearWater: { fr: 'Éteindre', en: 'Clear' },
  lightHint: {
    fr: 'Jouez avec le jour, la nuit, les néons et les LEDs dans l’eau.',
    en: 'Play with day, night, neons and LEDs in the water.',
  },
  lightPresets: { fr: 'Moments de la journée', en: 'Times of day' },
  lightCustom: { fr: 'Soleil réglé à la main', en: 'Sun set by hand' },
  lightDayCycle: { fr: 'Course du soleil', en: 'Moving sun' },
  atmosphere: { fr: 'Ambiance', en: 'Atmosphere' },
  atmosphereNone: { fr: 'Pièce calme', en: 'Quiet room' },
  atmosphereNoneHint: {
    fr: 'La lumière de l’expérience, sans pluie ni son du dehors',
    en: 'The experience’s own light, no rain, no sound from outside',
  },
  lightDayCycleHint: {
    fr: 'Le soleil se lève, traverse le ciel et se couche, en boucle.',
    en: 'The sun rises, crosses the sky and sets, over and over.',
  },
  lightDirection: { fr: 'Direction', en: 'Direction' },
  lightHeight: { fr: 'Hauteur', en: 'Height' },
  lightIntensity: { fr: 'Intensité', en: 'Strength' },
  lightColour: { fr: 'Couleur', en: 'Colour' },
  dive: { fr: 'Plonger', en: 'Dive' },
  surface: { fr: 'Remonter', en: 'Surface' },
  diveHint: {
    fr: 'Passez sous l’eau et regardez vers le haut : le dehors tient dans un disque.',
    en: 'Go under the water and look up: the outside fits in a disc.',
  },
  ink: { fr: 'Encre', en: 'Ink' },
  inkCyan: { fr: 'Cyan', en: 'Cyan' },
  inkMagenta: { fr: 'Magenta', en: 'Magenta' },
  inkYellow: { fr: 'Jaune', en: 'Yellow' },
  inkHint: {
    fr: 'Touchez l’eau pour y poser une goutte d’encre ; glissez pour agiter.',
    en: 'Tap the water to drop some ink; drag to stir.',
  },
  layersHeavyTop: { fr: 'Lourd dessus', en: 'Heavy on top' }, // eau salée au-dessus : instable
  layersHeavyBottom: { fr: 'Lourd dessous', en: 'Heavy below' }, // eau salée au-dessous : stable
  layersHint: {
    fr: 'Posez l’eau salée dessus ou dessous, puis regardez.',
    en: 'Put the salt water on top or below, then watch.',
  },
  summaryInk: { fr: 'Encre', en: 'Ink' },
  pourStart: { fr: 'Verser', en: 'Pour' },
  pourStop: { fr: 'Fermer', en: 'Close' }, // fermer le robinet
  pourHint: {
    fr: 'Ouvrez le robinet : il verse au-dessus du bac.',
    en: 'Open the tap: it pours over the tank.',
  },
  pourWater: { fr: 'Eau', en: 'Water' },
  pourSalt: { fr: 'Eau salée', en: 'Salt water' },
  pourOil: { fr: 'Huile', en: 'Oil' },
  pourHoney: { fr: 'Miel', en: 'Honey' },
  summaryPour: { fr: 'Robinet', en: 'Tap' },
  jetStart: { fr: 'Jet', en: 'Jet' }, // P8 Fontaine : la buse relance le jet
  jetStop: { fr: 'Couper', en: 'Cut' },
  jetHint: {
    fr: 'Lancez le jet : la lumière suit sa courbe.',
    en: 'Start the jet: the light follows its curve.',
  },
  summaryJet: { fr: 'Buse', en: 'Nozzle' },
  pourEmpty: { fr: 'réserve vide', en: 'reservoir empty' },
  reserveEmpty: { fr: 'Réservoir vide', en: 'Reservoir empty' }, // B6 : la réserve des buses et du robinet est épuisée
  reserveEmptyHint: {
    fr: 'L’eau versée ne retourne pas dans le réservoir.',
    en: 'Poured water does not flow back into the reservoir.',
  },
  overflowed: { fr: 'Débordé', en: 'Overflowed' }, // volume sorti du bac, en mL
  sound: { fr: 'Son', en: 'Sound' },
  soundHint: {
    fr: 'Écoutez les bulles : chacune sonne à sa fréquence de Minnaert, plus aiguë quand elle est petite.',
    en: 'Listen to the bubbles: each rings at its Minnaert frequency, higher when smaller.',
  },
  soundUnavailable: {
    fr: 'Le son n’est pas disponible dans ce navigateur.',
    en: 'Sound is not available in this browser.',
  },
  summaryLight: { fr: 'Lumière', en: 'Light' },
  summaryUnderwater: { fr: 'Sous l’eau', en: 'Under the water' },
  summaryShake: { fr: 'Secousse', en: 'Shake' },
  summarySpin: { fr: 'Rotation', en: 'Spin' },
  stirHint: { fr: 'Glissez sur l’eau pour l’agiter.', en: 'Drag across the water to stir it.' },
  brush: { fr: 'Geste', en: 'Gesture' },
  brushPush: { fr: 'Pousser', en: 'Push' },
  brushSpout: { fr: 'Jaillir', en: 'Spout' },
  brushSwirl: { fr: 'Tourbillon', en: 'Swirl' },
  brushAttract: { fr: 'Attirer', en: 'Attract' },
  brushPushHint: { fr: 'Glissez sur l’eau pour la pousser.', en: 'Drag across the water to push it.' },
  brushSpoutHint: { fr: 'Appuyez sur l’eau : elle jaillit.', en: 'Press on the water: it spouts up.' },
  brushSwirlHint: {
    fr: 'Appuyez et maintenez : un tourbillon se creuse.',
    en: 'Press and hold: a whirlpool forms.',
  },
  brushAttractHint: {
    fr: 'Appuyez et maintenez : l’eau monte vers le doigt.',
    en: 'Press and hold: the water rises to your finger.',
  },
  brushSize: { fr: 'Taille du geste', en: 'Gesture size' },
  brushRepeat: { fr: 'Répéter le dernier geste', en: 'Repeat the last gesture' },
  brushRepeatHint: {
    fr: 'Le geste se refait tout seul, au même endroit, jusqu’à l’arrêt.',
    en: 'The gesture is made again by itself, in the same place, until you stop it.',
  },
  brushRepeatFirst: {
    fr: 'Faites d’abord un geste dans l’eau.',
    en: 'Make a gesture in the water first.',
  },
  valve: { fr: 'Vanne', en: 'Gate' },
  gateUp: { fr: 'Porte amont', en: 'Upper gate' },
  gateDown: { fr: 'Porte aval', en: 'Lower gate' },
  valveShut: { fr: 'fermée', en: 'shut' },
  valveOpen: { fr: 'ouverte de {cm} cm', en: 'open {cm} cm' },
  valveHint: {
    fr: 'Tirez la vanne vers le haut pour l’ouvrir, vers le bas pour la fermer. Flèches : un cran.',
    en: 'Pull the gate up to open it, down to shut it. Arrow keys: one stop.',
  },
  compare: { fr: 'Comparer deux essais', en: 'Compare two tries' },
  compareHint: {
    fr: 'L’essai précédent se rejoue dans un coin, au même instant que le nouveau.',
    en: 'The previous try plays again in a corner, at the same instant as the new one.',
  },
  compareStartHint: {
    fr: 'Faites un essai, puis revenez en arrière ou recommencez : il se rejouera ici.',
    en: 'Make a try, then rewind or restart: it will play again here.',
  },
  comparePrevious: { fr: 'Image de l’essai précédent', en: 'Picture of the previous try' },
  compareDuring: { fr: 'Essai précédent, {time}', en: 'Previous try, {time}' },
  compareBefore: { fr: 'L’essai précédent commence à {time}', en: 'The previous try starts at {time}' },
  compareAfter: { fr: 'L’essai précédent s’arrête à {time}', en: 'The previous try stops at {time}' },
  compareStop: { fr: 'Ne plus comparer', en: 'Stop comparing' },
  grabHint: {
    fr: 'Saisissez une balle et relâchez pour la lancer.',
    en: 'Grab a ball and release to throw it.',
  },
  orbitHint: { fr: 'Glissez pour tourner autour du bac.', en: 'Drag to orbit around the tank.' },
  ballHint: { fr: 'Ajoutez une balle en pin dans le bac.', en: 'Add a Scots pine ball to the tank.' },
  waveHint: { fr: 'Lancez une vague depuis le bord gauche.', en: 'Send a wave from the left edge.' },
  gravityHint: {
    fr: 'Choisissez la direction et la force de la gravité.',
    en: 'Choose gravity’s direction and strength.',
  },
  pauseHint: { fr: 'Mettez l’eau en pause ou avancez d’un pas.', en: 'Pause the water or move it one step.' },
  speedHint: { fr: 'Ralentissez le temps de l’expérience.', en: 'Slow down the experience.' },
  summaryPlaying: { fr: 'Lecture', en: 'Playing' },
  summaryPaused: { fr: 'En pause', en: 'Paused' },
  summaryRate: { fr: 'Vitesse', en: 'Speed' },
  summaryGravity: { fr: 'Gravité', en: 'Gravity' },
  keyboardHint: {
    fr: 'Tab ou [ ] : choisir un objet · B : balle · Suppr : retirer',
    en: 'Tab or [ ]: pick an object · B: ball · Delete: remove',
  },
  keyboardLookHint: {
    fr: 'Flèches : tourner · Z, Maj + Z : zoomer',
    en: 'Arrows: turn · Z, Shift + Z: zoom',
  },
  keyboardStirHint: { fr: 'Maj + flèches : remuer l’eau', en: 'Shift + arrows: stir the water' },
  keyboardViewHint: { fr: 'H : masquer ou afficher l’interface', en: 'H: hide or show the interface' },
  add: { fr: 'Ajouter', en: 'Add' },
  trayTitle: { fr: 'Objets à poser dans l’eau', en: 'Objects to drop in the water' },
  dragHint: {
    fr: 'Cliquez pour poser, ou glissez jusqu’à l’endroit voulu.',
    en: 'Click to drop, or drag to the spot you want.',
  },
  restart: { fr: 'Recommencer', en: 'Restart' },
  experiences: { fr: 'Expériences', en: 'Experiments' },
  allExperiences: { fr: 'Toutes les expériences', en: 'All experiments' },
  workshopTitle: { fr: 'Atelier libre', en: 'Free workshop' },
  theme: { fr: 'Thème', en: 'Theme' },
  themeAuto: { fr: 'Système', en: 'System' },
  themeLight: { fr: 'Clair', en: 'Light' },
  themeDark: { fr: 'Sombre', en: 'Dark' },
  workshopSummary: {
    fr: 'Le bac au repos, tous les objets, les vagues et la gravité.',
    en: 'The tank at rest, every object, waves and gravity.',
  },
  gotIt: { fr: 'Compris', en: 'Got it' },
  tourTitle: { fr: 'Premiers pas', en: 'First steps' }, // P15 : parcours du premier lancement
  tourStir: { fr: 'Glissez dans l’eau pour l’agiter.', en: 'Drag in the water to stir it.' },
  tourObject: {
    fr: 'Ouvrez « Ajouter » et posez un objet dans l’eau.',
    en: 'Open « Add » and drop an object in the water.',
  },
  tourForce: { fr: 'Ouvrez « Forces » et changez la gravité.', en: 'Open « Forces » and change gravity.' },
  tourEndHint: {
    fr: 'Bravo ! « Expériences », en haut à gauche, propose bien d’autres phénomènes.',
    en: 'Well done! « Experiences », top left, offers many more phenomena.',
  },
  tourGo: { fr: 'C’est parti', en: 'Let’s go' },
  tourSkip: { fr: 'Passer', en: 'Skip' },
  gestureHint: {
    fr: 'Glissez dans l’eau pour l’agiter, saisissez un objet pour le lancer, glissez autour du bac pour tourner.',
    en: 'Drag in the water to stir it, grab an object to throw it, drag around the tank to turn.',
  },
  // E1b : le galet tenu au-dessus de l'aquarium pilote (play/held.ts).
  releasePebble: { fr: 'Lâcher le galet', en: 'Drop the pebble' },
  retakePebble: { fr: 'Reprendre le galet', en: 'Pick the pebble up again' },
  releaseHint: {
    fr: 'Saisissez le galet pour le placer, relâchez-le pour qu’il tombe. Ou « Lâcher le galet », touche L.',
    en: 'Grab the pebble to place it, let go and it falls. Or « Drop the pebble », key L.',
  },
  pinchHint: {
    fr: 'Deux doigts : écartez pour zoomer, déplacez pour tourner.',
    en: 'Two fingers: spread to zoom, move to turn.',
  },
  // P10 menu Forces de l'atelier libre : gravité libre, machine à vagues, jet d'eau.
  forces: { fr: 'Forces', en: 'Forces' },
  forcesHint: {
    fr: 'Faites bouger l’eau : gravité, vagues, jet.',
    en: 'Make the water move: gravity, waves, jet.',
  },
  freeGravity: { fr: 'Gravité libre', en: 'Free gravity' },
  freeGravityHint: {
    fr: 'Tournez le cadran : l’eau tombe vers la flèche. Au centre, elle se met en boule.',
    en: 'Turn the dial: the water falls towards the arrow. To the centre, it rolls into a ball.',
  },
  gravityDial: { fr: 'Direction de la gravité', en: 'Direction of gravity' },
  strengthTitle: { fr: 'Force', en: 'Strength' },
  strengthZero: { fr: 'Nulle', en: 'None' },
  strengthCentre: { fr: 'Au centre', en: 'To the centre' }, // gravité nulle + attracteur au centre du bac
  dirDown: { fr: 'vers le bas', en: 'down' },
  dirDownRight: { fr: 'en bas à droite', en: 'down and right' },
  dirRight: { fr: 'vers la droite', en: 'right' },
  dirUpRight: { fr: 'en haut à droite', en: 'up and right' },
  dirUp: { fr: 'vers le haut', en: 'up' },
  dirUpLeft: { fr: 'en haut à gauche', en: 'up and left' },
  dirLeft: { fr: 'vers la gauche', en: 'left' },
  dirDownLeft: { fr: 'en bas à gauche', en: 'down and left' },
  waveMachine: { fr: 'Machine à vagues', en: 'Wave machine' },
  waveMachineHint: {
    fr: 'Le bac va et vient : choisissez le rythme et la hauteur des vagues.',
    en: 'The tank rocks to and fro: choose the rhythm and the height of the waves.',
  },
  wavePistonHint: {
    fr: 'Le batteur pousse l’eau et la reprend : choisissez le rythme des vagues.',
    en: 'The piston pushes the water and draws it back: choose the rhythm of the waves.',
  }, // scènes qui ont leur propre batteur
  rhythm: { fr: 'Rythme', en: 'Rhythm' },
  rhythmSlow: { fr: 'Lent', en: 'Slow' },
  rhythmMedium: { fr: 'Moyen', en: 'Medium' },
  rhythmFast: { fr: 'Rapide', en: 'Fast' },
  rhythmResonance: { fr: 'Résonance', en: 'Resonance' }, // P11 : premier mode du bac, calculé par la scène
  rhythmOffbeat: { fr: 'Hors résonance', en: 'Off resonance' }, // même course à 0,2 Hz
  rhythmRegular: { fr: 'Régulières', en: 'Steady' }, // La crique
  rhythmSpaced: { fr: 'Hautes, espacées', en: 'High, spaced out' },
  waveHeight: { fr: 'Hauteur', en: 'Height' },
  heightGentle: { fr: 'Douce', en: 'Gentle' },
  heightMedium: { fr: 'Moyenne', en: 'Medium' },
  heightStrong: { fr: 'Forte', en: 'Strong' },
  heightStorm: { fr: 'Tempête', en: 'Storm' },
  overflow: { fr: 'Laisser déborder', en: 'Let it overflow' },
  overflowHint: {
    fr: 'L’eau qui passe par-dessus le bord quitte le bac ; le compteur dit combien.',
    en: 'Water going over the rim leaves the tank; the counter says how much.',
  },
  waterJet: { fr: 'Jet d’eau', en: 'Water jet' },
  paceHint: {
    fr: 'La simulation peine sur cet appareil : passer en qualité légère la rendra plus fluide, un peu moins précise.',
    en: 'The simulation struggles on this device: light quality makes it smoother, a little less precise.',
  }, // P15
  paceAccept: { fr: 'Qualité légère', en: 'Light quality' },
  paceDismiss: { fr: 'Non merci', en: 'No thanks' },
  qualityKept: {
    fr: 'Qualité Standard gardée ici pour rester juste.',
    en: 'Standard quality kept here to stay accurate.',
  },
  share: { fr: 'Partager', en: 'Share' }, // P14 : photo, clip, lien
  shareHint: {
    fr: 'Gardez une photo ou un clip, ou envoyez un lien qui rouvre l’expérience telle qu’elle est.',
    en: 'Keep a photo or a clip, or send a link that reopens the experience as it is.',
  },
  photo: { fr: 'Photo', en: 'Photo' },
  photoSaved: { fr: 'Photo enregistrée.', en: 'Photo saved.' },
  clip: { fr: 'Clip de 10 s', en: '10 s clip' },
  clipRecording: { fr: 'Clip', en: 'Clip' },
  clipStop: { fr: 'Arrêter le clip', en: 'Stop the clip' },
  clipSaved: { fr: 'Clip enregistré.', en: 'Clip saved.' },
  clipUnsupported: {
    fr: 'Ce navigateur ne sait pas filmer la scène.',
    en: 'This browser cannot record the scene.',
  },
  copyLink: { fr: 'Copier le lien', en: 'Copy the link' },
  linkCopied: {
    fr: 'Lien copié : il rouvre l’expérience telle quelle.',
    en: 'Link copied: it reopens the experience as it is.',
  },
  linkSelect: { fr: 'Le lien est prêt dans le menu Partager.', en: 'The link is ready in the Share menu.' },
  linkLabel: { fr: 'Lien de l’expérience', en: 'Experience link' },
  compositionKept: {
    fr: 'Vos objets et vos réglages sont gardés.',
    en: 'Your objects and settings are kept.',
  },
  picturePreparing: {
    fr: 'Première visite : l’image se prépare, quelques secondes.',
    en: 'First visit: getting the picture ready, a few seconds.',
  },
  compositionPartial: {
    fr: 'Réglages gardés, mais des objets n’ont pas pu être reposés.',
    en: 'Settings kept, but some objects could not be put back.',
  },
  compositionReset: { fr: 'Remettre d’origine', en: 'Reset to original' },
  linkApplied: {
    fr: 'Expérience rouverte avec les réglages du lien.',
    en: 'Experience reopened with the link’s settings.',
  },
  linkPartial: {
    fr: 'Lien rouvert, mais des objets n’ont pas pu être ajoutés.',
    en: 'Link reopened, but some objects could not be added.',
  },
  linkInvalid: {
    fr: 'Lien illisible : l’expérience s’ouvre telle quelle.',
    en: 'Unreadable link: the experience opens as is.',
  },
  shareFailed: { fr: 'Le partage n’a pas abouti, réessayez.', en: 'Sharing failed, try again.' },
  pulseTitle: { fr: 'Un coup de batteur', en: 'One piston stroke' }, // P11c : course unique puis maintien
  pulseHint: {
    fr: 'Le batteur pousse l’eau une seule fois en une demi-seconde, puis reste en place : une vague part seule.',
    en: 'The piston pushes the water once in half a second, then holds: a single wave sets off.',
  },
  pulseStroke: { fr: 'Course', en: 'Stroke' },
  pulseVariableHint: {
    fr: 'Le batteur pousse l’eau une seule fois, plus ou moins loin et vite, puis reste en place : une vague part seule.',
    en: 'The piston pushes the water once, further or faster, then holds: a single wave sets off.',
  },
  pulseReturningHint: {
    fr: 'Le batteur pousse l’eau une seule fois, puis revient de lui-même contre la paroi, prêt pour la vague suivante.',
    en: 'The piston pushes the water once, then goes back to the wall by itself, ready for the next wave.',
  },
  pushTitle: { fr: 'Poussée sur le barreau', en: 'Push on the bar' },
  pushPeak: { fr: 'Pic de la vague', en: 'Peak of the wave' },
  pushWaiting: { fr: 'En attente d’une vague', en: 'Waiting for a wave' },
  pulseGo: { fr: 'Un coup', en: 'One stroke' },
  pulseReturn: { fr: 'Ramener le batteur', en: 'Bring the piston back' },
  pulseBusy: {
    fr: 'Ramenez d’abord le batteur contre la paroi.',
    en: 'Bring the piston back to the wall first.',
  },
  forcesRefused: { fr: 'Réglage refusé : rien n’a changé.', en: 'Setting refused: nothing changed.' },
  waterJetHint: {
    fr: 'Glissez une buse sur une paroi (quatre au plus), puis tirez sa poignée pour viser.',
    en: 'Drag a nozzle onto a wall (four at most), then pull its handle to aim.',
  },
  nozzle: { fr: 'Buse', en: 'Nozzle' },
  aimNozzle: { fr: 'Viser avec la buse {n}', en: 'Aim nozzle {n}' },
  aimNozzleHint: {
    fr: 'Tirez depuis la buse vers où l’eau doit aller. Flèches : tourner la buse.',
    en: 'Pull from the nozzle towards where the water should go. Arrows: turn the nozzle.',
  },
  flow: { fr: 'Débit', en: 'Flow' },
  flowTrickle: { fr: 'Filet', en: 'Trickle' },
  flowMedium: { fr: 'Moyen', en: 'Medium' },
  flowStrong: { fr: 'Fort', en: 'Strong' },
  nozzleNumber: { fr: 'Buse {n}', en: 'Nozzle {n}' }, // P10 : jusqu'à quatre buses, numérotées sur leur poignée
  removeNozzle: { fr: 'Retirer la buse {n}', en: 'Remove nozzle {n}' },
  removeNozzleHint: {
    fr: 'Retirer la buse de la paroi : son jet s’arrête.',
    en: 'Takes the nozzle off the wall: its jet stops.',
  },
  nozzleStopped: { fr: 'à l’arrêt', en: 'stopped' }, // la réserve commune est vide : la buse ne coule plus
  nozzlesFull: {
    fr: 'Quatre buses au plus : retirez-en une d’abord.',
    en: 'Four nozzles at most: remove one first.',
  },
  reserve: { fr: 'Réserve d’eau', en: 'Water reserve' }, // réserve de particules partagée par les buses
  reserveHint: {
    fr: 'L’eau que les buses peuvent encore verser, toutes ensemble.',
    en: 'The water the nozzles can still pour, all together.',
  },
  attractorHint: {
    fr: 'Glissez dans le bac pour déplacer le centre : tant que « Au centre » est choisi, le glisser déplace l’attracteur au lieu d’agiter l’eau.',
    en: 'Drag in the tank to move the centre: while “To the centre” is on, dragging moves the attractor instead of stirring the water.',
  },
  attractorToast: {
    fr: 'Glissez dans le bac pour déplacer le centre.',
    en: 'Drag in the tank to move the centre.',
  },
  pulseWavesOn: {
    fr: 'Arrêtez la machine à vagues pour donner un coup de batteur.',
    en: 'Stop the wave machine to give a single stroke.',
  },
  recentre: { fr: 'Recentrer', en: 'Recentre' }, // ramène l'attracteur au centre du bac
  attractorMoved: { fr: 'centre déplacé', en: 'centre moved' },
  nozzleMissed: { fr: 'Lâchez la buse sur une paroi du bac.', en: 'Drop the nozzle on a wall of the tank.' },
  alsoForces: { fr: 'Aussi :', en: 'Also:' },
  alsoSpin: { fr: 'Tourner le bac', en: 'Spin the tank' },
  alsoShake: { fr: 'Secousse verticale', en: 'Up-and-down shake' },
  alsoInBar: { fr: 'dans la barre', en: 'in the bar' },
  workshops: { fr: 'Ateliers', en: 'Workshops' },
  presetBall: { fr: 'Boule d’eau', en: 'Water ball' },
  presetBallSummary: {
    fr: 'L’eau tombe vers le centre du bac et se met en boule.',
    en: 'Water falls to the tank’s centre and rolls into a ball.',
  },
  presetWaves: { fr: 'Machine à vagues', en: 'Wave machine' },
  presetWavesSummary: {
    fr: 'Le bac va et vient au rythme de ses vagues.',
    en: 'The tank rocks in time with its own waves.',
  },
  presetJet: { fr: 'Jet libre', en: 'Free jet' },
  presetJetSummary: {
    fr: 'Une buse sur la paroi, à poser et à diriger.',
    en: 'A nozzle on the wall, to place and to aim.',
  },
  summaryForces: { fr: 'Forces', en: 'Forces' },
} as const satisfies Record<string, I18n>;

/** Inspecteur d'objet (V2-19). */
export const inspectorCopy = {
  title: { fr: "Détails de l'objet", en: 'Object details' }, // titre de l'inspecteur d'un objet
  objectsTitle: { fr: 'Objets dans le bac', en: 'Objects in the tank' },
  ballNumber: { fr: 'Balle {number}', en: 'Ball {number}' },
  duckNumber: { fr: 'Canard {number}', en: 'Duck {number}' },
  cubeNumber: { fr: 'Cube {number}', en: 'Cube {number}' },
  pebbleNumber: { fr: 'Galet {number}', en: 'Pebble {number}' },
  cylinderNumber: { fr: 'Cylindre {number}', en: 'Cylinder {number}' },
  prismNumber: { fr: 'Prisme {number}', en: 'Prism {number}' },
  buoyNumber: { fr: 'Bouée {number}', en: 'Buoy {number}' },
  wheelNumber: { fr: 'Roue {number}', en: 'Wheel {number}' },
  hollowRubber: { fr: 'Caoutchouc creux', en: 'Hollow rubber' },
  ballastedHull: { fr: 'Coque lestée', en: 'Ballasted hull' },
  pinnedAxle: { fr: 'Sur axe fixe', en: 'Pinned on axle' },
  pinnedAxleDetail: { fr: 'Déplaçable avec Saisir', en: 'Move with Grab' },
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
  predictionHint: {
    fr: "Cette prédiction compare la densité de l'objet à celle du liquide.",
    en: 'This prediction compares the density of the object with that of the liquid.',
  }, // la prédiction compare la densité de l'objet à celle du liquide
  lift: { fr: 'Remonter à la surface', en: 'Lift to the surface' }, // remonter l'objet à la surface
  remove: { fr: 'Retirer', en: 'Remove' },
  add: { fr: 'Ajouter', en: 'Add' },
  limitReached: { fr: 'Limite de 8 objets atteinte.', en: 'Limit of 8 objects reached.' },
  empty: {
    fr: 'Sélectionnez un objet pour voir ses propriétés.',
    en: 'Select an object to see its properties.',
  },
  custom: { fr: 'Personnalisée', en: 'Custom' },
  exactDensity: { fr: 'Saisie précise de la densité', en: 'Precise density input' },
  apply: { fr: 'Appliquer', en: 'Apply' },
  applied: { fr: 'Valeur appliquée', en: 'Applied value' },
  refusedHint: {
    fr: 'La modification a été refusée. La valeur appliquée est conservée.',
    en: 'The change was refused. The applied value is unchanged.',
  }, // nombre maximal d'objets atteint (8)
  liftShort: { fr: 'Remonter', en: 'Lift up' }, // bouton court de la bulle : remonter l'objet à la surface
  more: { fr: 'Densité exacte, masse, taille', en: 'Exact density, mass, size' }, // section repliée de la bulle
  water: { fr: 'eau', en: 'water' }, // comparaison « 350 kg/m³ · eau 998 kg/m³ »
  close: { fr: 'Fermer', en: 'Close' },
  objectKeyHint: {
    fr: 'Tab passe d’un objet à l’autre, Entrée ouvre ses réglages, Échap ferme.',
    en: 'Tab moves between objects, Enter opens its settings, Escape closes.',
  },
} as const satisfies Record<string, I18n>;
