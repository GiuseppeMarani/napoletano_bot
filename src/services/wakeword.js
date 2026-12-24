const GREETINGS = '(?:ehi|hey|ei|o|oh|bro|uaglio|uagliu|ciao|scusa|senti|allora)';

const DEFAULT_VARIANTS = [
  'napoletano',
  'napoletan',
  'napulitano',
  'napoletani',
  'napoletana',
  'napolitano',
  'napole tano',
  'napoletanoo',
  'un apolitano',
  'apolitano',
  'apoletano',
  'napolettano',
];

const STOP_WORDS_SET = new Set([
  'stop',
  'basta',
  'zitto',
  'silenzio',
  'fermati',
  'ferma',
  'taci',
  'annulla',
  'stuta',
  'ferm',
]);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,!?;:"'()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function phoneticFoldIt(word) {
  return String(word ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/d/g, 't')
    .replace(/i/g, 'e')
    .replace(/u/g, 'o')
    .replace(/b/g, 'p')
    .replace(/(.)\1+/g, '$1');
}

export function levenshtein(a, b) {
  const s = String(a ?? '');
  const t = String(b ?? '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const prev = new Array(t.length + 1);
  const curr = new Array(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;

  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }
  return prev[t.length];
}

export function isStopCommand(query) {
  const norm = normalize(query);
  if (!norm) return false;
  const tokens = norm.split(' ');
  return tokens.length <= 2 && tokens.some((t) => STOP_WORDS_SET.has(t));
}

const AFFIRMATIVE_REGEX = /^(?:si|sii|sissignore|certo|vai|dai|daje|magari|dimmi|dimmelo|ok|okay|va bene|spiega|spiegami|spiegamelo|dillo|come si prende|come si ottiene|come si trova|come averlo|volontieri|esatto|per favore|assolutamente|ovvio|mostra|vai pure|racconta|famm sape|famme sape|jamm|overo|si uaglio|vai uaglio|dicc)\b/i;
const NEGATIVE_REGEX = /^(?:no|no grazie|no ok|no va bene|no basta|lascia stare|lassa sta|lassa perdere|niente|a posto|sono a posto|non serve|nun serve|nun fa niente|basta|basta cosi|tranquillo|fa niente|so gia|lo so gia|gia lo so|o sacc gia|gia o sacc|tutto chiaro|ho capito|va bene cosi|va buo|va buo cosi)\b/i;

export function isAffirmativeReply(text) {
  const norm = normalize(text);
  if (!norm) return false;
  return AFFIRMATIVE_REGEX.test(norm);
}

export function isNegativeReply(text) {
  const norm = normalize(text);
  if (!norm) return false;
  return NEGATIVE_REGEX.test(norm);
}

export function extractWakewordCommand(transcript, wakeword = 'napoletano') {
  const rawTranscript = String(transcript ?? '').trim();
  const normalized = normalize(rawTranscript);
  if (!normalized) {
    return { matched: false, query: '', rawTranscript };
  }

  const base = normalize(wakeword) || 'napoletano';
  const variants = new Set([base, ...DEFAULT_VARIANTS]);
  const pattern = [...variants].map(escapeRegex).join('|');

  // 1. Fast exact/variant regex at start (with optional greeting)
  const regex = new RegExp(`^(?:${GREETINGS}\\s+){0,2}(?:${pattern})(?:\\s+(.+))?$`, 'i');
  const directMatch = normalized.match(regex);
  if (directMatch) {
    return { matched: true, query: (directMatch[1] ?? '').trim(), rawTranscript };
  }

  // 2. Exact/variant anywhere in sentence
  const anywhereRegex = new RegExp(`\\b(?:${pattern})\\b\\s*(.*)$`, 'i');
  const midMatch = normalized.match(anywhereRegex);
  if (midMatch) {
    return { matched: true, query: (midMatch[1] ?? '').trim(), rawTranscript };
  }

  // 3. Sliding-window Italian phonetic + Levenshtein fuzzy matcher (catches "Napoli da no", "Napoli tano", etc.)
  // Picks the lowest-distance window (preferring longer match on ties) so trailing syllables aren't left in query.
  const tokens = normalized.split(' ').filter(Boolean);
  const targetClean = base.replace(/\s+/g, '');
  const targetFolded = phoneticFoldIt(targetClean);
  const minLen = Math.max(7, targetClean.length - 3);
  const maxLen = targetClean.length + 3;

  let best = null;
  for (let start = 0; start < tokens.length; start++) {
    for (let winSize = 1; winSize <= 3 && start + winSize <= tokens.length; winSize++) {
      const joined = tokens.slice(start, start + winSize).join('');
      if (joined.length < minLen || joined.length > maxLen) continue;
      const dist = Math.min(
        levenshtein(joined, targetClean),
        levenshtein(phoneticFoldIt(joined), targetFolded),
      );
      if (dist > 2) continue;
      if (!best || dist < best.dist || (dist === best.dist && winSize > best.winSize)) {
        best = { start, winSize, dist };
      }
    }
  }

  if (best) {
    const query = tokens.slice(best.start + best.winSize).join(' ').trim();
    return { matched: true, query, rawTranscript };
  }

  return { matched: false, query: '', rawTranscript };
}
