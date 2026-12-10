// The player's language for live AI talks (SPEC-117 part G, EPIC-13): castle chats (staff-talk) and Teacher Mirelo
// (mirelo-talk) answer in the language the game shows (en, fr or es). The game sends only that code; anything else is
// English. The words-in-code check below works for each language: its letters, and its own list of words a child must not
// read (the second AI check runs too, told the language). Strict on purpose: a line that fails falls back to the game's
// own built-in lines, which a person has checked. Shared by both functions (deploy it with them as ../_shared/talk-lang.mjs).
export const TALK_LANGS = ['en', 'fr', 'es'];
export const talkLang = l => TALK_LANGS.includes(l) ? l : 'en';
// What the writer is told (French and Spanish for children use tu / tú, like the game's tables)
export const LANG_NAME = { en: 'English', fr: 'French', es: 'Spanish' };
export const writeIn = l => l === 'fr' ? 'Write every word the child reads in simple French for a child aged 6 to 12, using "tu".'
  : l === 'es' ? 'Write every word the child reads in simple Latin American Spanish for a child aged 6 to 12, using "tú".' : '';
// The letters a line may use
const OTHER = {
  en: /[^\x20-\x7E’‘“”—é]/,
  fr: /[^\x20-\x7E’‘“”—«» àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒÆ]/,
  es: /[^\x20-\x7E’‘“”—«»¿¡áéíóúüñÁÉÍÓÚÜÑ]/,
};
export const lettersOk = (t, l) => !OTHER[talkLang(l)].test(t);
// Words a child must not read, by language (a stem matches at the start of a word: "attaqu" catches attaque, attaquer)
const W = (list) => new RegExp('(?<!\\p{L})(?:' + list.join('|') + ')', 'iu');
export const BAD_BY_LANG = {
  fr: [
    W(['sang', 'saign', 'tuer', 'tué', 'meurt', 'mort', 'meurtr', 'assassin', 'bless', 'poignard', 'armes?(?!\\p{L})', 'épée', 'couteau', 'attaqu', 'guerre', 'bataill', 'combat', 'frapp', 'fantôme', 'squelette', 'zombie', 'démon', 'diable', 'enfer', 'horreur', 'cauchemar', 'effray', 'terrifi', 'poison', 'empoisonn', 'danger']),
    W(['stupide', 'idiot', 'imbécile', 'tais-toi', 'déteste', 'moche', 'nul(le)?(?!\\p{L})', 'gros(se)?(?!\\p{L})']),
    W(['achet', 'vend(?!redi)', 'prix', 'pa(y|i)(er|é|ée|ez|ons|e|es|ent)(?!\\p{L})', 'argent', "pièces? d'or", 'gemme', 'coût', 'boutique', 'magasin', 'dollar', 'euro', 'étincelle', 'abonn']),
    W(['ton nom', 'quel âge', 'où habites', 'ton école', 'ta maison', 'ton adresse', 'ta famille', 'tes parents', 'ta mère', 'ton père', 'ton téléphone', 'ton anniversaire', 'tes amis', 'ta ville', 'parle-moi de toi']),
    W(['bisou', 'embrass', 'amoureu', 'mariage', 'marié', 'copain', 'copine']),
    W(['dieu', 'église', 'prière', 'prier', 'paradis', 'bible', 'anges?(?!\\p{L})']),
    W(['site', 'internet', 'en ligne', 'télécharg', 'quitte le jeu', 'quitter le jeu', 'éteins', 'rencontr', 'envoie-moi', 'écris-moi', 'micro']),
  ],
  es: [
    W(['sangr', 'matar', 'mató', 'matan', 'asesin', 'muert', 'morir', 'muere', 'herid', 'cuchill', 'armas?(?!\\p{L})', 'espada', 'ataca', 'ataque', 'guerra', 'batalla', 'pelea', 'golpe', 'fantasma', 'esqueleto', 'zombi', 'demonio', 'diablo', 'infierno', 'grit', 'horror', 'pesadilla', 'aterr', 'veneno', 'peligr']),
    W(['estúpid', 'idiota', 'tont', 'cállate', 'odio', 'feos?(?!\\p{L})', 'feas?(?!\\p{L})', 'gord']),
    W(['compr(ar|o|ó|as|amos|an|aste|é)(?!\\p{L})', 'vend', 'precio', 'pag', 'dinero', 'moneda', 'gema', 'cuesta', 'costo', 'tienda', 'dólar', 'pesos?(?!\\p{L})', 'chispa', 'suscri']),
    W(['tu nombre', 'cuántos años', 'dónde vives', 'tu escuela', 'tu casa', 'tu dirección', 'tu familia', 'tus padres', 'tu mamá', 'tu papá', 'tu teléfono', 'tu cumpleaños', 'tus amigos', 'tu ciudad', 'háblame de ti']),
    W(['beso', 'besar', 'novi', 'casarse', 'casamiento', 'boda', 'enamor']),
    W(['dios', 'iglesia', 'rezar', 'reza', 'oración', 'biblia', 'ángel']),
    W(['sitio web', 'internet', 'en línea', 'descarg', 'sal del juego', 'salir del juego', 'apaga', 'encontrarnos', 'envíame', 'escríbeme', 'micrófono']),
  ],
};
// Names of real brands, games and web addresses are the same in every language
export const BAD_ANY = [
  /\b(minecraft|roblox|fortnite|disney|pokemon|pokémon|mario|lego|youtube|tiktok|google|apple|netflix|harry potter|batman|superman|elsa|marvel|nintendo|coca|pepsi|mcdonald\w*|chatgpt|openai)\b/i,
  /(https?:|www\.|\.com\b|\.org\b|@|#)/i,
];
// True when a line in French or Spanish passes the words-in-code check (English keeps each function's own list)
export const otherLangOk = (t, l) => !BAD_ANY.some(r => r.test(t)) && !(BAD_BY_LANG[talkLang(l)] || []).some(r => r.test(t));
