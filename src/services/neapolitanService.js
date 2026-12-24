export const NEAPOLITAN_CONFIDENCE_THRESHOLD = 3;

function cleanDialectText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.,!?;:"()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const UNAMBIGUOUS_PHRASES = [
  { label: 'comm stai/se fa', regex: /\bcomm\s+(?:stai|staj|staje|va|se\s+fa|se\s+piglia|se\s+trova|se\s+prende|funziona|e)\b/g },
  { label: 'addo sta/se trova', regex: /\baddo\s+(?:sta|stann|stai|se\s+trova|trovo|piglio|vado|stanno)\b/g },
  { label: 'ce vonn/vo', regex: /\bce\s+(?:vonn|vonno|vo)\b/g },
  { label: 'nun + verbo', regex: /\bnun\s+(?:saccio|sacc|agg|aggio|capisc|teng|tengo|pozz|posso|vogl|voglio|serve|funziona|ce\s+sta|sta|fa|c\s+e)\b/g },
  { label: 'tutt appost', regex: /\btutt\s+appost\b/g },
  { label: 'jamm bell/a', regex: /\bjamm\s+(?:bell|a|guagliu|uagliu|ja)\b/g },
  { label: 'e sord', regex: /\be\s+sord[ei]?\b/g },
  { label: 'o ver/overo', regex: /\bo\s+ver\b|\bovero\b|\boveramente\b/g },
  { label: 'agg/aggio + parola', regex: /\b(?:agg|aggio)\s+[a-z]{3,}\b/g },
  { label: 'nu poc/sacc', regex: /\bnu\s+(?:poc|poco|sacc|sacco|paj|paio)\b/g },
  { label: 'famm sape', regex: /\bfamm[e]?\s+sape\b/g },
  { label: 'lassa sta', regex: /\blassa\s+(?:sta|perdere)\b/g },
  { label: 'o sacc', regex: /\bo\s+sacc\b|\bsacc\s+gia\b/g },
];

const CONTEXT_PHRASES_WEIGHT_2 = [
  { label: 'na/nu + nome', regex: /\b(?:na|nu)\s+(?:mansion|villa|casa|rapina|banca|mano|chiave|scheda|decoder|trapano|fusibil|clan|raid|bottat)\w*\b/g },
  { label: 'o + nome', regex: /\bo\s+(?:ruolo|canale|trapano|jammer|grand\s+hotel|wipe|bottino|clan)\b/g },
  { label: 'a + nome', regex: /\ba\s+(?:banca|base|bas|villa|polizia|prigione|galleria|rapina)\b/g },
];

const STRONG_SINGLE_WORDS = new Set([
  'uaglio', 'uagliu', 'guaglio', 'guagliu', 'guaglione', 'guaglioni',
  'fratm', 'fratmo', 'fratema', 'cumpa', 'cumpare',
  'addo', 'addove', 'pecche', 'pcche', 'quann', 'quant',
  'abbasc', 'abbasce', 'abbasci', 'ncopp', 'ncoppa', 'ngopp', 'ngoppa',
  'arret', 'nnanz', 'cca',
  'chill', 'chillu', 'chillo', 'chell', 'chella',
  'chist', 'chistu', 'chisto', 'chest', 'chesta',
  'nisciun', 'nisciuno', 'nisciuna', 'cchiu', 'accussi',
  'nun', 'agg', 'aggio', 'sacc', 'saccio', 'teng', 'tien', 'vogl',
  'facimm', 'facimme', 'vulimm', 'putimm', 'sapimm', 'stamm',
  'jamm', 'jamme', 'pigliamm', 'dicimm',
  'ricc', 'ricce', 'dicc', 'dicce', 'miett', 'miette',
  'staj', 'staje', 'faje', 'vaje', 'sient', 'accatta',
  'aiza', 'aizamm', 'scetate', 'appiccia', 'stuta',
  'stann', 'fann', 'vann', 'hann', 'vonn', 'ponn',
  'famm', 'dimm', 'spost', 'custa',
]);

const WEAK_SINGLE_WORDS = new Set([
  'mo', 'tengo', 'piglia', 'mannaggia',
]);

/**
 * Detects whether the user unmistakably spoke Neapolitan dialect.
 * Returns { isSure: boolean, score: number, matches: string[] }.
 * Only returns isSure: true when score >= NEAPOLITAN_CONFIDENCE_THRESHOLD (3).
 */
export function detectNeapolitan(rawText) {
  let text = cleanDialectText(rawText);
  if (!text) return { isSure: false, score: 0, matches: [] };

  let score = 0;
  const matches = [];

  const blankSpan = (m) => ' '.repeat(m.length);

  // 1. Unambiguous multi-word Neapolitan phrases (weight 3 each -> immediately sure)
  for (const item of UNAMBIGUOUS_PHRASES) {
    item.regex.lastIndex = 0;
    if (item.regex.test(text)) {
      item.regex.lastIndex = 0;
      score += 3;
      matches.push(item.label);
      text = text.replace(item.regex, blankSpan);
    }
  }

  // 2. Contextual Neapolitan article + noun constructions (weight 2 each)
  for (const item of CONTEXT_PHRASES_WEIGHT_2) {
    item.regex.lastIndex = 0;
    if (item.regex.test(text)) {
      item.regex.lastIndex = 0;
      score += 2;
      matches.push(item.label);
      text = text.replace(item.regex, blankSpan);
    }
  }

  // 3. Weak contextual prepositions/conjunctions (weight 1 each)
  const peRegex = /\bpe\s+(?:na|nu|fa|o|a|e|la|il|una|un)\b/g;
  if (peRegex.test(text)) {
    score += 1;
    matches.push('pe+art');
    text = text.replace(peRegex, blankSpan);
  }
  const caRegex = /\bca\s+(?:le|gli|te|me|ti|mi|ci|se|si|nun|non|ha|sta)\b/g;
  if (caRegex.test(text)) {
    score += 1;
    matches.push('ca+pron');
    text = text.replace(caRegex, blankSpan);
  }

  // 4. Strong single Neapolitan words (weight 2 each, unique hits)
  const tokens = text.split(/\s+/).filter(Boolean);
  const seenStrong = new Set();
  const seenWeak = new Set();

  for (const tok of tokens) {
    if (STRONG_SINGLE_WORDS.has(tok) && !seenStrong.has(tok)) {
      seenStrong.add(tok);
      score += 2;
      matches.push(tok);
    } else if (WEAK_SINGLE_WORDS.has(tok) && !seenWeak.has(tok)) {
      seenWeak.add(tok);
      score += 1;
      matches.push(tok);
    }
  }

  return {
    isSure: score >= NEAPOLITAN_CONFIDENCE_THRESHOLD,
    score,
    matches,
  };
}

const DIALECT_TO_IT_RULES = [
  // Multi-word phrases first
  [/\btutt['’\s]+appost\b/gi, 'tutto bene'],
  [/\bcomm\s+(?:stai|staj|staje)\b/gi, 'come stai'],
  [/\bcomm\s+va\b/gi, 'come va'],
  [/\bcomm\s+se\s+fa\b/gi, 'come si fa'],
  [/\bcomm\s+se\s+piglia\b/gi, 'come si prende'],
  [/\bcomm\s+se\s+trova\b/gi, 'come si trova'],
  [/\bcomm\s+se\s+prende\b/gi, 'come si prende'],
  [/\badd[oò](?![a-z0-9])\s+se\s+trova\b/gi, 'dove si trova'],
  [/\badd[oò](?![a-z0-9])\s+(?:sta|stann)\b/gi, 'dove sta'],
  [/\bce\s+(?:vonn|vonno)\b/gi, 'servono'],
  [/\bce\s+v[oò](?![a-z0-9])/gi, 'serve'],
  [/\bse\s+p[oò](?![a-z0-9])|\bse\s+pu[oò](?![a-z0-9])/gi, 'si puo'],
  [/\bfamm[e]?\s+sap[eè](?![a-z0-9])/gi, 'dimmi'],
  [/\blassa\s+(?:sta|perdere)\b/gi, 'lascia stare'],
  [/['’]?\be\s+sord[ei]?\b/gi, 'soldi'],
  [/\bnu\s+poc[o]?\b/gi, 'un po'],
  [/\bjamm[e]?\s+bell[o]?\b/gi, 'andiamo'],
  [/['’]?\bo\s+ver\b|\bovero\b/gi, 'davvero'],
  [/\bpe['’]?\s+fa\b/gi, 'per fare'],
  [/\bvogl\s+ben\b/gi, 'voglio bene'],
  [/\bvoglio\s+ben\b/gi, 'voglio bene'],
  [/\bquant\s+(custa|costa|dura|vale|paga|rende)\b/gi, 'quanto $1'],

  // Articles before known nouns
  [/['’]?\ba\s+(banca|base|bas|villa|polizia|prigione|galleria|rapina)\b/gi, (_, noun) => `la ${noun.toLowerCase() === 'bas' ? 'base' : noun}`],
  [/['’]?\bo\s+(trapano|grand\s+hotel|jammer|wipe|ruolo|canale|bottino)\b/gi, 'il $1'],
  [/['’]?\be\s+sbirri\b/gi, 'la polizia'],
  [/['’]?\be\s+(fusibili|decoder|soldi)\b/gi, 'i $1'],

  // Single-word / contextual replacements
  [/\badd[oò](?![a-z0-9])|\baddove\b/gi, 'dove'],
  [/\bcomm\b/gi, 'come'],
  [/\bpecch[eéè](?![a-z0-9])|\bpcch[eéè](?![a-z0-9])/gi, 'perche'],
  [/\bquann\b/gi, 'quando'],
  [/\bquant\b/gi, 'quanti'],
  [/\bcusta\b/gi, 'costa'],
  [/\bnun\b/gi, 'non'],
  [/\bagg\b|\baggio\b/gi, 'ho'],
  [/\bsacc\b|\bsaccio\b/gi, 'so'],
  [/\bteng\b/gi, 'ho'],
  [/\btien\b/gi, 'hai'],
  [/\bvogl\b/gi, 'voglio'],
  [/\bstann\b/gi, 'stanno'],
  [/\bfann\b/gi, 'fanno'],
  [/\bvann\b/gi, 'vanno'],
  [/\bhann\b/gi, 'hanno'],
  [/\bvonn\b/gi, 'vogliono'],
  [/\bponn\b/gi, 'possono'],
  [/\bfacimm[e]?\b/gi, 'facciamo'],
  [/\bjamm[e]?\b/gi, 'andiamo'],
  [/\bpigliamm\b/gi, 'prendiamo'],
  [/\bpiglia\b/gi, 'prendi'],
  [/\baccatta\b/gi, 'compra'],
  [/\babbasc[ei]?\b/gi, 'sotto'],
  [/\b(?:ncopp[a]?|ngopp[a]?)\b/gi, 'sopra'],
  [/\b(?:ricc[e]?|dicc[e]?)\b/gi, 'dici'],
  [/\bmiett[e]?\b/gi, 'metti'],
  [/\bspost\b/gi, 'sposta'],
  [/\blev\b/gi, 'togli'],
  [/\bdimm\b/gi, 'dimmi'],
  [/\bfamm\b/gi, 'fammi'],
  [/\bstuta\b/gi, 'fermati'],
  [/\b(?:acherann|accherann|hakerann|hackerann)\b/gi, 'acherando'],
  [/\bbottat\b/gi, 'bottato'],
  [/\bca\s+(le|gli|te|me|ti|mi|ci|se|si|non|ha|sta)\b/gi, 'che $1'],
  [/\bpe['’]?\s+(na|nu|fa|o|a|e|la|il|una|un)\b/gi, 'per $1'],
  [/\bna\s+(mansion|villa|casa|rapina|banca|mano|chiave|scheda|decoder|trapano|fusibil\w*|clan|raid|bottat\w*)\b/gi, 'una $1'],
  [/\bnu\s+(decoder|trapano|fusibil\w*|clan|raid|bottat\w*|canale|ruolo|jammer)\b/gi, 'un $1'],
  [/\b(la|a)\s+bas\b/gi, '$1 base'],
  [/\b([ao])(?:\s+)(trovo|pigli|prend|vedo|uso|metti)\b/gi, (_, art, verb) => `${art === 'o' ? 'lo' : 'la'} ${verb}`],
];

/**
 * Translates common Neapolitan dialect phrases and words into Italian equivalents
 * for reliable comprehension (knowledge lookup, web search, follow-up matching, voice actions).
 */
export function normalizeNeapolitanToItalian(rawText) {
  let out = String(rawText ?? '');
  if (!out.trim()) return '';
  for (const [pattern, replacement] of DIALECT_TO_IT_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}
