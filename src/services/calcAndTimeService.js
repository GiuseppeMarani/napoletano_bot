import { normalizeItalianNumbers } from './italianNumbers.js';

const WORD_NUMBERS = {
  zero: '0',
  un: '1',
  uno: '1',
  una: '1',
  due: '2',
  tre: '3',
  quattro: '4',
  cinque: '5',
  sei: '6',
  sette: '7',
  otto: '8',
  nove: '9',
  dieci: '10',
  undici: '11',
  dodici: '12',
  tredici: '13',
  quattordici: '14',
  quindici: '15',
  sedici: '16',
  diciassette: '17',
  diciotto: '18',
  diciannove: '19',
  venti: '20',
  trenta: '30',
  quaranta: '40',
  cinquanta: '50',
  sessanta: '60',
  settanta: '70',
  ottanta: '80',
  novanta: '90',
  cento: '100',
};

const TIMEZONE_ALIASES = [
  { match: /\b(?:utc|gmt|zulu)\b/i, label: 'UTC', timeZone: 'UTC' },
  { match: /\b(?:new york|est|edt|miami|na est|costa est)\b/i, label: 'New York (NA East)', timeZone: 'America/New_York' },
  { match: /\b(?:chicago|cst|cdt|central)\b/i, label: 'Chicago (NA Central)', timeZone: 'America/Chicago' },
  { match: /\b(?:los angeles|pst|pdt|california|na ovest|costa ovest|\bna\b)\b/i, label: 'Los Angeles (NA)', timeZone: 'America/Los_Angeles' },
  { match: /\b(?:londra|london|uk|inghilterra|regno unito|bst)\b/i, label: 'Londra (UK)', timeZone: 'Europe/London' },
  { match: /\b(?:parigi|paris|francia)\b/i, label: 'Parigi', timeZone: 'Europe/Paris' },
  { match: /\b(?:berlino|berlin|germania)\b/i, label: 'Berlino', timeZone: 'Europe/Berlin' },
  { match: /\b(?:madrid|spagna)\b/i, label: 'Madrid', timeZone: 'Europe/Madrid' },
  { match: /\b(?:roma|napoli|milano|italia|italy|cet|cest|\beu\b)\b/i, label: 'Italia (EU)', timeZone: 'Europe/Rome' },
  { match: /\b(?:atene|grecia)\b/i, label: 'Atene', timeZone: 'Europe/Athens' },
  { match: /\b(?:mosca|moscow|russia)\b/i, label: 'Mosca', timeZone: 'Europe/Moscow' },
  { match: /\b(?:istanbul|turchia)\b/i, label: 'Istanbul', timeZone: 'Europe/Istanbul' },
  { match: /\b(?:dubai|emirati)\b/i, label: 'Dubai', timeZone: 'Asia/Dubai' },
  { match: /\b(?:tokyo|giappone|japan)\b/i, label: 'Tokyo', timeZone: 'Asia/Tokyo' },
  { match: /\b(?:seoul|corea)\b/i, label: 'Seoul', timeZone: 'Asia/Seoul' },
  { match: /\b(?:pechino|cina|china|shanghai)\b/i, label: 'Pechino', timeZone: 'Asia/Shanghai' },
  { match: /\b(?:sydney|australia)\b/i, label: 'Sydney', timeZone: 'Australia/Sydney' },
  { match: /\b(?:brasile|brazil|san paolo|rio)\b/i, label: 'San Paolo (Brasile)', timeZone: 'America/Sao_Paulo' },
  { match: /\b(?:argentina|buenos aires)\b/i, label: 'Buenos Aires', timeZone: 'America/Argentina/Buenos_Aires' },
  { match: /\b(?:toronto|canada)\b/i, label: 'Toronto', timeZone: 'America/Toronto' },
];

function stripAccents(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function normalizeSpokenExpression(raw) {
  let expr = stripAccents(normalizeItalianNumbers(raw))
    .replace(/^(?:quanto\s+fa|calcola|quanto\s+e|dimmi\s+quanto\s+fa|fa\s+il\s+conto\s+di|fammi\s+il\s+conto\s+di)\s+/i, '')
    .replace(/[?!.,]+$/g, '')
    .replace(/\bmezzo\s+milione\b/g, '500000')
    .replace(/\bun\s+milione\b/g, '1 milione')
    .replace(/\bmille\b/g, '1000')
    .trim();

  // Replace word numbers (single words)
  expr = expr.replace(/\b([a-z]+)\b/g, (word) => WORD_NUMBERS[word] ?? word);

  // Convert "1 milione e 200 mila" -> "(1000000 + 200000)"
  expr = expr.replace(/(\d+(?:[.,]\d+)?)\s*milion[ie]\s+e\s+(\d+(?:[.,]\d+)?)\s*mila/g, (_, m, k) => {
    const mv = parseFloat(m.replace(',', '.')) * 1_000_000;
    const kv = parseFloat(k.replace(',', '.')) * 1_000;
    return String(mv + kv);
  });
  // Convert "1 milione e 500" -> "(1000000 + 500)"
  expr = expr.replace(/(\d+(?:[.,]\d+)?)\s*milion[ie]\s+e\s+(\d+(?:[.,]\d+)?)/g, (_, m, rest) => {
    const mv = parseFloat(m.replace(',', '.')) * 1_000_000;
    const rv = parseFloat(rest.replace(',', '.'));
    return String(mv + rv);
  });
  // Convert standalone "2 milioni" / "1.5 milioni"
  expr = expr.replace(/(\d+(?:[.,]\d+)?)\s*milion[ie]\b/g, (_, m) => String(parseFloat(m.replace(',', '.')) * 1_000_000));
  // Convert "18 mila" / "2.5 mila"
  expr = expr.replace(/(\d+(?:[.,]\d+)?)\s*mila\b/g, (_, k) => String(parseFloat(k.replace(',', '.')) * 1_000));

  // Convert Italian operators
  expr = expr
    .replace(/\bpiu\b/g, '+')
    .replace(/\bmeno\b/g, '-')
    .replace(/\bper\b|\bmoltiplicato\b|\bx\b|×/g, '*')
    .replace(/\bdiviso\b|÷|:/g, '/')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\s+/g, ' ')
    .trim();

  // Handle percentages like "20% di 5000" -> "(20/100)*5000"
  expr = expr.replace(/(\d+(?:\.\d+)?)\s*%\s*di\s*(\d+(?:\.\d+)?)/g, '(($1/100)*$2)');

  return expr;
}

function tokenizeMath(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === ' ') {
      i += 1;
      continue;
    }
    if ('+-*/()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i];
        i += 1;
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) return null;
      tokens.push({ type: 'num', value });
      continue;
    }
    // Unexpected character -> not a pure arithmetic expression
    return null;
  }
  return tokens;
}

function safeEvalArithmetic(expr) {
  const tokens = tokenizeMath(expr);
  if (!tokens || tokens.length === 0) return null;
  // Require at least one binary operator so plain numbers don't trigger math replies
  if (!tokens.some((t) => t.type === 'op' && '+-*/'.includes(t.value))) return null;

  let pos = 0;
  const peek = () => tokens[pos] ?? null;
  const consume = () => tokens[pos++];

  function parseExpression() {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parseFactor();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parseFactor();
      if (op === '/' && right === 0) {
        throw new Error('DIV_ZERO');
      }
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }

  function parseFactor() {
    const tok = peek();
    if (!tok) throw new Error('UNEXPECTED_END');
    if (tok.type === 'op' && tok.value === '+') {
      consume();
      return parseFactor();
    }
    if (tok.type === 'op' && tok.value === '-') {
      consume();
      return -parseFactor();
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const val = parseExpression();
      if (peek()?.type !== 'op' || peek().value !== ')') throw new Error('UNCLOSED_PAREN');
      consume();
      return val;
    }
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    throw new Error('BAD_TOKEN');
  }

  try {
    const value = parseExpression();
    if (pos !== tokens.length || !Number.isFinite(value)) return null;
    return value;
  } catch {
    return null;
  }
}

export function evaluateSpokenMath(rawQuery) {
  const norm = stripAccents(rawQuery);
  const hasMathCue = /^(?:quanto\s+fa|calcola|quanto\s+e|dimmi\s+quanto\s+fa)\b/.test(norm) ||
    /\d\s*(?:\+|-|\*|\/|x|piu|meno|per|diviso)\s*\d|\bmila\b|\bmilion[ie]\b/.test(norm);
  if (!hasMathCue) return null;

  const expr = normalizeSpokenExpression(rawQuery);
  const value = safeEvalArithmetic(expr);
  if (value === null) return null;

  const rounded = Math.abs(value - Math.round(value)) < 1e-9
    ? Math.round(value)
    : Number(value.toFixed(2));
  const formatted = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(rounded);

  return {
    expression: expr,
    value: rounded,
    formatted,
    speechText: `Fa ${formatted}.`,
  };
}

export function resolveSpokenTimezone(rawQuery, now = new Date()) {
  const norm = stripAccents(rawQuery);
  const isTimeQuery = /(che ore sono|che ora e|orario|ora esatta|ora attuale|fuso orario)/.test(norm);
  if (!isTimeQuery) return null;

  const zone = TIMEZONE_ALIASES.find((z) => z.match.test(norm));
  if (!zone) return null;

  const time = new Intl.DateTimeFormat('it-IT', {
    timeZone: zone.timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  return {
    label: zone.label,
    timeZone: zone.timeZone,
    time,
    speechText: `A ${zone.label} adesso sono le ${time}.`,
  };
}
