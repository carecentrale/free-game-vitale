// The one list of pictures of the game (SPEC-057, SPEC-153). Each row says which scene of the game to take, its caption, its
// words for screen readers and which sets it is made for. The store pictures (scripts/store-shots.mjs) are made from this list,
// in this order (the store's upload order): a new feature adds a row, not a new script.
//   id:      file name (phone-01-castle.png ...)
//   scene:   the scene in scripts/store-shots.mjs that sets up the game for this picture
//   caption: the store caption, word for word from SPEC-153 (no call to action, no price or ranking words). The French and
//            Spanish captions are ps. lines (scripts/store-lang.mjs), approved by a person before their pictures are made
//   alt:     a short description for screen readers (140 characters at most)
//   sets:    'phone' (1920 by 1080) and/or 'tablet' (2560 by 1440)
//   kind:    SPEC-153's picture check: 'world' (the 3D hero in the game world, at least 20% of the picture's height and turned
//            toward the camera), 'maker' (the 3D hero in Make your hero) or 'panel' (a card or screen; no hero needed)
//   min3d:   3D heroes that must be on screen (picture 7: two)
export const PICTURES = [
  { id: '01-castle', scene: 'castle', kind: 'world', caption: 'Find castles, markets and missions', sets: ['phone', 'tablet'],
    alt: 'A 3D hero stands in front of a castle, facing you, with the castle walls and towers behind.' },
  { id: '02-catapult', scene: 'catapult', kind: 'world', caption: 'Aim the catapult and see how things fly', sets: ['phone', 'tablet'],
    alt: "A 3D hero at a castle's catapult range, with the Catapult card open to set the angle and the pull." },
  { id: '03-fireball', scene: 'fireball', kind: 'world', caption: 'Cast spells and guard the castle', sets: ['phone'],
    alt: 'A 3D hero casts a fireball from a raised hand near a castle.' },
  { id: '04-blacksmith', scene: 'blacksmith', kind: 'panel', caption: 'Trade and upgrade at the Blacksmith', sets: ['phone'],
    alt: "The Blacksmith's card: repair and upgrade the pickaxe and sword with gems and stone." },
  { id: '05-learn', scene: 'quiz', kind: 'panel', caption: 'Learn maths and words as you play', sets: ['phone', 'tablet'],
    alt: 'A quiz friend asks the hero a maths question, with answers to tap.' },
  { id: '06-hero', scene: 'hero', kind: 'maker', caption: 'Make your own hero', sets: ['phone'],
    alt: 'Make your hero: a 3D hero turns slowly beside the choices of people, class and look.' },
  { id: '07-together', scene: 'together', kind: 'world', min3d: 2, caption: 'Play together in private worlds', sets: ['phone'],
    alt: 'Two 3D heroes stand together beside a wall they built.' },
  { id: '08-parents', scene: 'parents', kind: 'panel', caption: 'Parents are in control', sets: ['phone', 'tablet'],
    alt: "The parent area's Limits and safety screen: daily play time, bedtime and the other limits a grown-up sets." },
];

// The feature graphic (SPEC-153): the wand hero of the app icon (SPEC-112, www/app-icon/source/icon-foreground.png) on the
// left over a softly blurred game scene, the game's name and one line on the right. No caption band, no price or ranking words
export const FEATURE = { id: 'feature-graphic', scene: 'feature', width: 1024, height: 500, art: 'www/app-icon/source/icon-foreground.png',
  name: 'Adventurers of Drenerics', line: 'Explore, build and learn in a world of blocks',
  alt: 'A hero raising a glowing wand beside the words Adventurers of Drenerics, over a soft view of the block world.' };

// The pictures SPEC-153 replaced (made by SPEC-057 with the old box hero): store-shots.mjs removes them, nothing sends them
export const PICTURES_OLD = ['phone-01-dig.png', 'phone-02-castle.png', 'phone-03-dragons.png', 'phone-04-learn.png', 'phone-05-hero.png',
  'phone-06-together.png', 'phone-07-parents.png', 'phone-08-adventure.png', 'tablet-01-dig.png', 'tablet-02-castle.png', 'tablet-04-learn.png', 'tablet-07-parents.png'];

// The share of a game-world picture's height the 3D hero must fill at least (SPEC-153)
export const HERO_SHARE_MIN = 0.2;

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
  { id: 'controls-phone', file: 'guide/controls-phone-stick.webp', width: 1200, height: 554, kb: 150, scene: 'controls-phone', pages: ['www/how-to-play.html', 'www/help/playing/index.html'],
    alt: { en: 'The game on a phone with its buttons named: thumb stick to walk and run, Jump, Lock on, hand buttons, Activity log, Travel, Powers, Map, Settings, Change view and Bag' } },
];

// The link preview picture on every page (og:image): the wand hero of the Play feature graphic, 1200 by 630. Made by the PM
// from the feature graphic, not by a script; a new one comes with a new file name so link-preview caches load it
export const SITE_PREVIEW = { file: 'preview-3d.jpg', width: 1200, height: 630, type: 'image/jpeg',
  alt: { en: 'A hero raising a glowing wand beside the words Adventurers of Drenerics',
    fr: 'Un héros levant une baguette lumineuse à côté des mots Adventurers of Drenerics',
    es: 'Un héroe que alza una varita brillante junto a las palabras Adventurers of Drenerics' } };

// The pictures SPEC-136 replaced: nothing may point at them again, and the files are gone
export const SITE_PICTURES_OLD = ['home/hero.webp', 'home/dig.webp', 'home/gems.webp', 'home/friends.webp', 'home/together.webp',
  'home/quiz.webp', 'home/report.webp', 'guide/controls-computer.webp', 'guide/controls-phone.webp', 'preview.png',
  'guide/controls-phone-travel.webp', 'guide/controls-phone-lock.webp'];   // 0.6.350: the phone picture without RUN is controls-phone-stick.webp

// What is new (SPEC-161 part C): one picture from the game for every big version since 1 Nov 2026 (WN_PICS_FROM in
// scripts/site-pages.mjs), 1280 by 720 WebP, at most 80 KB, made by scripts/whats-new-shots.mjs (every missing picture, or
// the version numbers). A new big version adds a row here: the version, the scene in scripts/whats-new-shots.mjs that shows
// the new thing (with the 3D hero in view where the new thing is in the world, else its card), and the words for screen readers (140 characters at most; translated with the website's lines).
//   v: the version    scene: the scene (next: floors down, for the Underhum; ang: the camera's turn)    alt: words for screen readers (English)
export const wnPicFile = v => 'whats-new/pics/v' + v.replace(/\./g, '-') + '.webp';
export const WN_PICTURES = [
  { v: '0.6.360', scene: 'fire', alt: 'A wild tree burns with soft cartoon flames beside the hero, and the grass round it is scorched brown.' },
  { v: '0.6.356', scene: 'roads', alt: 'A road winds over the hills to a castle, and the hero walks along it.' },
  { v: '0.6.349', scene: 'lock', alt: 'The hero is locked on to a monster, with a ring around it.' },
  { v: '0.6.344', scene: 'heroSize', alt: 'The hero stands in front of a castle, just under two blocks tall.' },
  { v: '0.6.335', scene: 'nightCreatures', alt: 'The hero out at night by a castle wall, when the night creatures come out.' },
  { v: '0.6.334', scene: 'skyCard', alt: 'A Sky book card about something in the night sky, with a true fact.' },
  { v: '0.6.333', scene: 'sterrow', alt: 'Sterrow the Skyreader talks to the hero aboard an airship at night.' },
  { v: '0.6.332', scene: 'skyFar', alt: 'A starry night sky over the world, with moons and far lights.' },
  { v: '0.6.331', scene: 'skyUp', alt: 'The hero looks up at the stars at night.' },
  { v: '0.6.330', scene: 'sunset', alt: 'The sun sets behind a castle, and the sky turns orange.' },
  { v: '0.6.325', scene: 'moonJar', alt: 'The hero near a castle at night, under the moons.' },
  { v: '0.6.314', scene: 'moonFlowers', alt: 'The hero out at night, when moon flowers open in the grass.' },
  { v: '0.6.308', scene: 'scope', alt: 'The view through the lookout\'s brass telescope aboard an airship.' },
  { v: '0.6.306', scene: 'wanderersNight', alt: 'A wanderer rests by a campfire at night, near the hero.' },
  { v: '0.6.305', scene: 'crew', alt: 'The hero aboard a busy airship, with the crew at work on deck.' },
  { v: '0.6.304', scene: 'wanCard', alt: 'A wanderer\'s card with the Ask to come along button.' },
  { v: '0.6.302', scene: 'wanderers', alt: 'A wanderer walks across the land near the hero.' },
  { v: '0.6.301', scene: 'harbour', alt: 'The simpler sky harbour card, with where the airship goes next.' },
  { v: '0.6.300', scene: 'controller', alt: 'The Controls page in Settings, showing the buttons of a game controller.' },
  { v: '0.6.298', scene: 'run', alt: 'The hero runs fast along a stone road.' },
  { v: '0.6.293', scene: 'mireloCard', alt: 'Mirelo visits with a tip. With a grown-up\'s OK, he also opens his study desk for lessons.' },
  { v: '0.6.292', scene: 'teachMaths', alt: 'Mirelo the tutor asks the hero a question in a tutoring talk.' },
  { v: '0.6.289', scene: 'waymarks', alt: 'The Waymarks card, to mark a place and find the way back.' },
  { v: '0.6.288', scene: 'frenchQuiz', alt: 'A word quiz question in French from a quiz friend.' },
  { v: '0.6.285', scene: 'waystone', alt: 'The hero stands beside a waystone, a stone for travel between places.' },
  { v: '0.6.283', scene: 'dyer', alt: 'The Dyer\'s colours, which now show on the 3D hero too.' },
  { v: '0.6.282', scene: 'map', alt: 'The big map of the world, with castles, roads and the hero\'s place.' },
  { v: '0.6.277', scene: 'frenchNames', alt: 'A bird card that shows the bird\'s name in French too, with a speaker button to hear it.' },
  { v: '0.6.274', scene: 'subjects', alt: 'The grown-ups\' Learning controls, to choose what quiz friends teach.' },
  { v: '0.6.271', scene: 'teach', alt: 'Teacher Mirelo talks with the hero and answers questions.' },
  { v: '0.6.265', scene: 'quiz150', alt: 'A harder maths question from quiz level 150.' },
  { v: '0.6.258', scene: 'town', alt: 'A castle and its town by the water, seen from above.' },
  { v: '0.6.257', scene: 'chats', alt: 'A castle helper\'s card; with a grown-up\'s OK, a child can tap questions to chat with castle folk.' },
  { v: '0.6.256', scene: 'castleFolk', alt: 'Castle folk go about their day in the courtyard near the hero.' },
  { v: '0.6.255', scene: 'raft', alt: 'The hero floats on a raft on the water.' },
  { v: '0.6.254', scene: 'courtyard', alt: 'A busy castle courtyard with workplaces, animals and smoke from the chimney.' },
  { v: '0.6.253', scene: 'castleFolk', ang: 2.4, alt: 'Castle staff at work in a castle courtyard.' },
  { v: '0.6.252', scene: 'weather', alt: 'A gentle shower of rain falls over the land.' },
  { v: '0.6.243', scene: 'pet', alt: 'The hero walks with a pet in the open land.' },
  { v: '0.6.222', scene: 'catapult', alt: 'The hero at a catapult, aiming at the field with holes from earlier throws.' },
  { v: '0.6.220', scene: 'friends', alt: 'The Worlds tab, where friends show as Online or Offline.' },
  { v: '0.6.218', scene: 'worlds', alt: 'The Worlds and My World tabs, with worlds to visit.' },
  { v: '0.6.195', scene: 'catapult', alt: 'The hero at a castle\'s catapult range with the aiming panel.' },
  { v: '0.6.190', scene: 'doubleJump', alt: 'The hero jumps high in the air with a double jump.' },
  { v: '0.6.189', scene: 'winter', alt: 'The Winter Lights card, with the lantern of the day to find and a scarf to earn.' },
  { v: '0.6.187', scene: 'puzzle', next: 2, alt: 'The hero in a puzzle room deep in a dungeon.' },
  { v: '0.6.183', scene: 'puzzle', alt: 'The hero takes a first dive into the Underhum.' },
  { v: '0.6.175', scene: 'puzzle', next: 1, alt: 'A dungeon room in the Underhum, lit by lamps, with the hero.' },
  { v: '0.6.165', scene: 'puzzle', next: 3, alt: 'The hero inside a team dungeon in the Underhum.' },
  { v: '0.6.164', scene: 'quests', alt: 'The Quests tab, with dungeon points and quests to do.' },
  { v: '0.6.163', scene: 'humstone', alt: 'A humstone\'s card: the way into a dungeon below, with its floors and puzzles.' },
  { v: '0.6.161', scene: 'hero3d', alt: 'The hero in 3D, facing the camera in front of the hills.' },
  { v: '0.6.140', scene: 'airship', alt: 'An airship flies high over the land, seen from below.' },
  { v: '0.6.134', scene: 'treeCard', alt: 'A tree card with the tree\'s real name and a fact.' },
  { v: '0.6.133', scene: 'badges', alt: 'The Badges page, with badges earned and badges still to find.' },
  { v: '0.6.132', scene: 'bigTrees', alt: 'Tall trees of real kinds at their real sizes, on hills beside a lake.' },
  { v: '0.6.129', scene: 'vitalAdventure', alt: 'Vital the elephant leads the hero\'s first adventure, with a step card at the top.' },
  { v: '0.6.126', scene: 'story', alt: 'A card from the story of Drenerics, with a drawn picture.' },
  { v: '0.6.121', scene: 'post', alt: 'A trading post card, with things to trade.' },
  { v: '0.6.117', scene: 'courtyard', ang: 3.6, alt: 'A castle courtyard that heroes help rebuild, one step at a time.' },
  { v: '0.6.116', scene: 'tailor', alt: 'The Tailor\'s card, with clothes and looks for the hero.' },
  { v: '0.6.115', scene: 'myLooks', alt: 'The bag\'s My looks tab, to choose colours for the hero\'s clothes.' },
  { v: '0.6.114', scene: 'missions', alt: 'A castle helper\'s Mission page, with a job to do for gems.' },
  { v: '0.6.112', scene: 'blacksmith', alt: 'The Blacksmith\'s card, to repair and upgrade tools with gems.' },
  { v: '0.6.111', scene: 'stalls', alt: 'The Alchemist\'s stall in a castle, with power-ups like Quick Feet to buy with gems.' },
  { v: '0.6.110', scene: 'gemJar', alt: 'The bag, with the hero\'s gems and a See my gems link to the Gem Jar.' },
  { v: '0.6.99', scene: 'living', alt: 'The world comes alive: grass and leaves move in the wind near the hero.' },
  { v: '0.6.98', scene: 'birdFact', alt: 'A bird card with a true fact about the bird.' },
  { v: '0.6.97', scene: 'birds', alt: 'Birds fly over a snowy land near the hero.' },
  { v: '0.6.96', scene: 'monsters', alt: 'Monsters walk toward the hero across the land.' },
  { v: '0.6.95', scene: 'dragons', alt: 'A dragon flies over the hills, far off in the sky.' },
  { v: '0.6.94', scene: 'dragons', alt: 'A dragon flaps its wings high in the sky.' },
  { v: '0.6.93', scene: 'mirelo', alt: 'Mirelo, the wandering mage, comes to meet the hero.' },
  { v: '0.6.81', scene: 'heroCastle', alt: 'The hero in front of a grand castle on green hills.' },
  { v: '0.6.76', scene: 'firstPerson', alt: 'The world in first-person view, as the hero sees it.' },
  { v: '0.6.74', scene: 'fireball', alt: 'The hero casts a fireball near a castle.' },
  { v: '0.6.73', scene: 'vital', alt: 'Vital the elephant walks beside the hero.' },
  { v: '0.6.72', scene: 'quizWords', alt: 'A maths question from a quiz friend, at level 60 of 100.' },
  { v: '0.6.63', scene: 'friend', alt: 'A quiz friend walks up to the hero.' },
];
