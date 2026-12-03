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
