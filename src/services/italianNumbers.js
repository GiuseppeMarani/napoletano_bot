const UNITS = {
  zero: 0,
  uno: 1,
  una: 1,
  un: 1,
  due: 2,
  tre: 3,
  quattro: 4,
  cinque: 5,
  sei: 6,
  sette: 7,
  otto: 8,
  nove: 9,
};

const TEENS = {
  dieci: 10,
  undici: 11,
  dodici: 12,
  tredici: 13,
  quattordici: 14,
  quindici: 15,
  sedici: 16,
  diciassette: 17,
  diciotto: 18,
  diciannove: 19,
};

const TENS = {
  venti: 20,
  vent: 20,
  trenta: 30,
  trent: 30,
  quaranta: 40,
  quarant: 40,
  cinquanta: 50,
  cinquant: 50,
  sessanta: 60,
  sessant: 60,
  settanta: 70,
  settant: 70,
  ottanta: 80,
  ottant: 80,
  novanta: 90,
  novant: 90,
};

const COMPOUND_UNIT_REGEX = /(uno|due|tre|quattro|cinque|sei|sette|otto|nove)$/;

function stripAccentsLower(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseUnder100(raw) {
  const s = stripAccentsLower(raw);
  if (!s) return null;
  if (Object.hasOwn(UNITS, s)) return UNITS[s];
  if (Object.hasOwn(TEENS, s)) return TEENS[s];
  if (Object.hasOwn(TENS, s) && !['vent', 'trent', 'quarant', 'cinquant', 'sessant', 'settant', 'ottant', 'novant'].includes(s)) {
    return TENS[s];
  }
  const m = s.match(/^(vent|trent|quarant|cinquant|sessant|settant|ottant|novant)([ai]?(?:uno|otto)|(?:[ai])(?:due|tre|quattro|cinque|sei|sette|nove))$/);
  if (m) {
    const ten = TENS[m[1]];
    const uMatch = m[2].match(COMPOUND_UNIT_REGEX);
    if (ten !== undefined && uMatch) {
      return ten + UNITS[uMatch[1]];
    }
  }
  return null;
}

function parseUnder1000(raw) {
  const s = stripAccentsLower(raw);
  if (!s) return null;
  const direct = parseUnder100(s);
  if (direct !== null) return direct;
  if (s === 'cento') return 100;

  const cm = s.match(/^(due|tre|quattro|cinque|sei|sette|otto|nove)?cento(.*)$/);
  if (cm) {
    const mult = cm[1] ? UNITS[cm[1]] : 1;
    const rest = cm[2];
    if (!rest) return mult * 100;
    const restVal = parseUnder100(rest);
    if (restVal !== null) return mult * 100 + restVal;
  }
  return null;
}

/**
 * Parses a single Italian number word (including compound words like "ventisette",
 * "quarantadue", "centocinquanta", "duemila", "mille", "centomila").
 * Returns integer or null if not a number word.
 */
export function parseItalianNumberToken(word) {
  const s = stripAccentsLower(word);
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number.parseInt(s, 10);
  if (s === 'mille') return 1000;
  if (s === 'milione') return 1_000_000;

  const under1k = parseUnder1000(s);
  if (under1k !== null) return under1k;

  const mm = s.match(/^(.+?)milion[ie]$/);
  if (mm) {
    const mult = parseUnder1000(mm[1]);
    if (mult !== null && mult > 0) return mult * 1_000_000;
  }

  const km = s.match(/^(.+?)mila(.*)$/);
  if (km) {
    const mult = parseUnder1000(km[1]);
    if (mult !== null && mult > 0) {
      if (!km[2]) return mult * 1000;
      const rest = parseUnder1000(km[2]);
      if (rest !== null) return mult * 1000 + rest;
    }
  }

  if (s.startsWith('mille')) {
    const rest = parseUnder1000(s.slice(5));
    if (rest !== null) return 1000 + rest;
  }

  return null;
}

const NUMERIC_CONTEXT_AFTER = /^(?:second[oi]|minut[oi]|min|or[ae]|h|giorn[oi]|decoder|fusibil\w*|jammer|drill|trapan[oi]|keycard|slot|punti|dollari|crediti|euro|mila|milion[ie]|di\s+noi|persone|membri|player|giocatori|raid|anni|per|piu|meno|diviso|\+|-|\*|\/|x)/i;

/**
 * Normalizes spoken Italian numbers and multipliers into ASCII digits while preserving
 * indefinite articles ("un"/"una") when not used in a numeric context.
 */
export function normalizeItalianNumbers(rawText) {
  let text = String(rawText ?? '');
  if (!text.trim()) return '';

  // Idiomatic phrases first
  text = text
    .replace(/\bmezzo\s+milione\b/gi, '500000')
    .replace(/\bun\s+paio(?:\s+di)?\b/gi, (m) => (/\bdi$/i.test(m) ? '2 di' : '2'))
    .replace(/\bmezza\s+dozzina(?:\s+di)?\b/gi, (m) => (/\bdi$/i.test(m) ? '6 di' : '6'))
    .replace(/\buna\s+dozzina(?:\s+di)?\b/gi, (m) => (/\bdi$/i.test(m) ? '12 di' : '12'))
    .replace(/\b(\d+(?:[.,]\d+)?)\s*milion[ie]\s+e\s+(\d+(?:[.,]\d+)?)\s*mila\b/gi, (_, m, k) => {
      return String(Math.round(parseFloat(m.replace(',', '.')) * 1_000_000 + parseFloat(k.replace(',', '.')) * 1000));
    })
    .replace(/\bun\s+milione\s+e\s+([a-z0-9]+(?:\s+mila)?)/gi, (_, rest) => {
      const cleanRest = rest.replace(/\s+mila$/i, 'mila');
      const val = parseItalianNumberToken(cleanRest);
      return val !== null ? String(1_000_000 + val) : `1000000 e ${rest}`;
    })
    .replace(/\bun\s+milione\b/gi, '1000000');

  // Split preserving whitespace separators so spacing stays natural
  const parts = text.split(/(\s+)/);
  const out = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part || /^\s+$/.test(part)) {
      out.push(part);
      continue;
    }

    const stripped = part.replace(/^([^a-zA-Z0-9À-ÿ]*)(.*?)([^a-zA-Z0-9À-ÿ]*)$/, '$2');
    const lead = part.slice(0, part.indexOf(stripped));
    const tail = part.slice(part.indexOf(stripped) + stripped.length);
    const low = stripAccentsLower(stripped);

    // Check ambiguous indefinite articles "un"/"una"/"uno" carefully
    if (low === 'un' || low === 'una' || low === 'uno') {
      const restAhead = parts.slice(i + 1).join('').trimStart();
      if (low !== 'uno' && !NUMERIC_CONTEXT_AFTER.test(restAhead)) {
        out.push(part);
        continue;
      }
      if (low === 'uno' && !NUMERIC_CONTEXT_AFTER.test(restAhead) && i > 0) {
        out.push(part);
        continue;
      }
      out.push(`${lead}1${tail}`);
      continue;
    }

    const parsed = parseItalianNumberToken(low);
    if (parsed !== null && !/^\d+$/.test(low)) {
      out.push(`${lead}${parsed}${tail}`);
    } else {
      out.push(part);
    }
  }

  let joined = out.join('');

  // Combine "1000 200" (from "mille duecento") -> "1200"
  joined = joined
    .replace(/\b(\d+)\s+milion[ie]\b/gi, (_, m) => String(Math.round(Number(m) * 1_000_000)))
    .replace(/\b(\d+(?:[.,]\d+)?)\s*mila\b/gi, (_, k) => String(Math.round(parseFloat(k.replace(',', '.')) * 1000)))
    .replace(/\b(\d000)\s+([1-9]\d{0,2})\b/g, (_, thousands, rest) => String(Number(thousands) + Number(rest)))
    .replace(/\b([1-9]\d{0,2}000)\s+([1-9]\d{0,2})\b/g, (_, thousands, rest) => String(Number(thousands) + Number(rest)));

  return joined;
}
