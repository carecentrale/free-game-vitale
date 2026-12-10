// The one list of pictures of the game (SPEC-057). Each row says which scene of the game to take, its caption, its words
// for screen readers and which sets it is made for. The store pictures (scripts/store-shots.mjs) are made from this list,
// and the website's pictures can use the same rows later (owner, 1 Dec 2026): a new feature adds a row, not a new script.
//   id:      file name (phone-01-dig.png ...)
//   scene:   the scene in scripts/store-shots.mjs that sets up the game for this picture
//   caption: the store caption, word for word from SPEC-057 (no call to action, no price or ranking words)
//   alt:     a short description for screen readers (140 characters at most)
//   sets:    'phone' (1920 by 1080) and/or 'tablet' (2560 by 1440)
//   needs:   a feature that must be in the game for the picture to be taken (else the row is left out)
export const PICTURES = [
  { id: '01-dig', scene: 'land', caption: 'Dig, build and explore', sets: ['phone', 'tablet'],
    alt: 'A hero stands in green open land with hills around and a castle in the distance.' },
  { id: '02-castle', scene: 'castle', caption: 'Find castles, markets and missions', sets: ['phone', 'tablet'],
    alt: "A hero in a castle courtyard with a vendor's market panel open." },
  { id: '03-dragons', scene: 'dragon', caption: 'Meet dragons, birds and friendly guides', sets: ['phone'],
    alt: 'A dragon flies overhead while Vital the elephant stands beside the hero.' },
  { id: '04-learn', scene: 'quiz', caption: 'Learn maths and words as you play', sets: ['phone', 'tablet'],
    alt: 'A quiz friend asks the hero a maths question, with answers to tap.' },
  { id: '05-hero', scene: 'hero', caption: 'Make your own hero', sets: ['phone'],
    alt: 'The hero maker: pick your avatar from twelve heroes and choose a people and a class.' },
  { id: '06-together', scene: 'together', caption: 'Play together in private worlds', sets: ['phone'],
    alt: 'Two heroes stand together beside a wall they built.' },
  { id: '07-parents', scene: 'parents', caption: 'Parents are in control', sets: ['phone', 'tablet'],
    alt: "The parent area's Limits and safety screen: playing together, trading, gem limits and what the game shows." },
  { id: '08-adventure', scene: 'adventure', caption: 'Your first adventure, step by step', sets: ['phone'], needs: 'tut',
    alt: "Vital the elephant beside the hero, with the first adventure's step bar at the top of the screen." },
];

// The feature graphic: the game's name over a wide view of the land, no caption
export const FEATURE = { id: 'feature-graphic', scene: 'feature', width: 1024, height: 500,
  alt: 'The Adventurers of Drenerics name over a wide view of the block land, with the hero, Vital and a castle.' };

// Sizes in pixels (Google Play: phone 16:9 sideways, tablet 2560 by 1440, feature graphic 1024 by 500)
export const SETS = {
  phone: { width: 1920, height: 1080, view: { width: 960, height: 540 }, scale: 2 },
  tablet: { width: 2560, height: 1440, view: { width: 1280, height: 720 }, scale: 2 },
};

// The caption band: less than one fifth of the picture's height, warm menu colours
export const BAND = { share: 0.15, bg: '#f6e3c6', border: '#9a6a3c', text: '#5a3714' };

// The website's pictures of the game (SPEC-136, 10 Dec 2026). scripts/site-shots.mjs takes each row's scene again after a
// look change, at the row's size; the pages point at `file` with its width and height and the English words for screen
// readers (scripts/tests/site-pictures.test.mjs checks it). French and Spanish words are kept here for the website's
// languages (SPEC-119): the same pictures serve every language, only the words change.
//   file:  served path under www/      scene: the scene in scripts/site-shots.mjs      pages: the pages that show it
//   kb:    size limit for the WebP the script writes       alt: words for screen readers, en, fr and es
export const SITE_PICTURES = [
  { id: 'castle', file: 'home/castle.webp', width: 1200, height: 750, kb: 250, scene: 'castle', pages: ['www/index.html'], top: true,
    alt: { en: 'A hero in armour in front of a castle on green block hills',
      fr: 'Un héros en armure devant un château, sur des collines vertes en blocs',
      es: 'Un héroe con armadura frente a un castillo, sobre colinas verdes de bloques' } },
  { id: 'build', file: 'home/build.webp', width: 640, height: 400, kb: 150, scene: 'build', pages: ['www/index.html'],
    alt: { en: 'A wall of dirt and stone that the hero built on the grass, among trees',
      fr: "Un mur de terre et de pierre que le héros a construit sur l'herbe, parmi les arbres",
      es: 'Un muro de tierra y piedra que el héroe construyó sobre la hierba, entre los árboles' } },
  { id: 'blacksmith', file: 'home/blacksmith.webp', width: 640, height: 400, kb: 150, scene: 'blacksmith', pages: ['www/index.html'],
    alt: { en: 'The Blacksmith, where gems repair and upgrade the pickaxe and sword',
      fr: "Le forgeron, où les gemmes réparent et améliorent la pioche et l'épée",
      es: 'El herrero, donde las gemas reparan y mejoran el pico y la espada' } },
  { id: 'quiz-friend', file: 'home/quiz-friend.webp', width: 640, height: 400, kb: 150, scene: 'friend', pages: ['www/index.html'],
    alt: { en: 'A quiz friend has walked up to the hero, with a question mark over its head',
      fr: "Un ami du quiz s'est approché du héros, avec un point d'interrogation au-dessus de la tête",
      es: 'Un amigo del quiz se ha acercado al héroe, con un signo de interrogación sobre la cabeza' } },
  { id: 'map', file: 'home/map.webp', width: 640, height: 400, kb: 150, scene: 'map', pages: ['www/index.html'],
    alt: { en: 'The map of the land around the hero, seen from above',
      fr: "La carte du pays autour du héros, vue d'en haut",
      es: 'El mapa de la tierra alrededor del héroe, visto desde arriba' } },
  { id: 'quiz-question', file: 'home/quiz-question.webp', width: 900, height: 562, kb: 150, scene: 'quiz', pages: ['www/index.html'],
    alt: { en: 'A maths level 48 question in the game, with three big answer buttons',
      fr: 'Une question de maths de niveau 48 dans le jeu, avec trois grands boutons de réponse',
      es: 'Una pregunta de matemáticas de nivel 48 en el juego, con tres grandes botones de respuesta' } },
  { id: 'parent-portal', file: 'home/parent-portal.webp', width: 900, height: 562, kb: 150, scene: 'portal', pages: ['www/index.html'],
    alt: { en: "The parent portal home page with a child's maths and words levels, from a test account",
      fr: "La page d'accueil du portail parents avec les niveaux de maths et de mots d'un enfant, d'un compte de test",
      es: 'La página de inicio del portal para padres con los niveles de matemáticas y palabras de un niño, de una cuenta de prueba' } },
  // The controls pictures keep their English words (SPEC-136: same alt text as before); their translations come with SPEC-119
  { id: 'controls-computer', file: 'guide/controls-computer-travel.webp', width: 1200, height: 750, kb: 150, scene: 'controls-computer', pages: ['www/how-to-play.html', 'www/help/playing/index.html'],
    alt: { en: 'The game on a computer with its buttons named: quick bar, Activity log, Travel, Powers, Map, Settings, Change view and Bag' } },
  { id: 'controls-phone', file: 'guide/controls-phone-travel.webp', width: 1200, height: 554, kb: 150, scene: 'controls-phone', pages: ['www/how-to-play.html', 'www/help/playing/index.html'],
    alt: { en: 'The game on a phone with its buttons named: thumb stick to walk, Jump, hand buttons, Activity log, Travel, Powers, Map, Settings, Change view and Bag' } },
];

// The link preview picture on every page (og:image): the wand hero of the Play feature graphic, 1200 by 630. Made by the PM
// from the feature graphic, not by a script; a new one comes with a new file name so link-preview caches load it
export const SITE_PREVIEW = { file: 'preview-3d.jpg', width: 1200, height: 630, type: 'image/jpeg',
  alt: { en: 'A hero raising a glowing wand beside the words Adventurers of Drenerics',
    fr: 'Un héros levant une baguette lumineuse à côté des mots Adventurers of Drenerics',
    es: 'Un héroe que alza una varita brillante junto a las palabras Adventurers of Drenerics' } };

// The pictures SPEC-136 replaced: nothing may point at them again, and the files are gone
export const SITE_PICTURES_OLD = ['home/hero.webp', 'home/dig.webp', 'home/gems.webp', 'home/friends.webp', 'home/together.webp',
  'home/quiz.webp', 'home/report.webp', 'guide/controls-computer.webp', 'guide/controls-phone.webp', 'preview.png'];
