import { normalizeItalianNumbers } from './italianNumbers.js';

const IT_NUM_WORDS = {
  un: 1,
  uno: 1,
  una: 1,
  due: 2,
  tre: 3,
  quattro: 4,
  cinque: 5,
  sei: 6,
  sette: 7,
  otto: 8,
  nove: 9,
  dieci: 10,
  undici: 11,
  dodici: 12,
  quindici: 15,
  venti: 20,
  trenta: 30,
  quaranta: 40,
  quarantacinque: 45,
  cinquanta: 50,
  sessanta: 60,
};

const MIN_DELAY_MS = 5 * 1000;
const MAX_DELAY_MS = 7 * 24 * 60 * 60 * 1000;

function parseNum(token) {
  if (!token) return null;
  const clean = String(token).toLowerCase().trim();
  if (/^\d+$/.test(clean)) return Number.parseInt(clean, 10);
  return IT_NUM_WORDS[clean] ?? null;
}

function formatDelayLabel(delayMs) {
  const totalSec = Math.round(delayMs / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.round(totalSec / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function getZoneParts(ms, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour === '24' ? '0' : parts.hour),
    minute: Number(parts.minute),
  };
}

function zonedClockToEpoch(year, month, day, hour, minute, timeZone) {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const observed = getZoneParts(utcGuess, timeZone);
  const observedAsUtc = Date.UTC(observed.year, observed.month - 1, observed.day, observed.hour, observed.minute, 0, 0);
  const offset = observedAsUtc - utcGuess;
  return utcGuess - offset;
}

function cleanReminderText(raw) {
  return String(raw ?? '')
    .replace(/^(?:di|che|per|a|ad|il|la|lo|l')\s+/i, '')
    .replace(/[.!?]+$/g, '')
    .trim();
}

export function parseSpokenReminder(rawText, now = Date.now(), timeZone = 'Europe/Rome') {
  const cleaned = normalizeItalianNumbers(String(rawText ?? ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’]/g, "'")
    .trim();

  if (!cleaned) return null;

  // 1. "tra mezz'ora ..."
  const halfHour = cleaned.match(/(?:ricordami|avvisami|promemoria|metti\s+(?:un\s+)?timer(?:\s+di)?|timer(?:\s+di)?)\s+(?:tra|fra)\s+mezz[' ]?ora\s*(.*)$/i);
  if (halfHour) {
    const delayMs = 30 * 60 * 1000;
    const text = cleanReminderText(halfHour[1]) || 'Promemoria scaduto';
    return { remindAt: now + delayMs, delayMs, text, label: '30 min' };
  }

  // 2. "tra X ore e Y (minuti)? ..."
  const hmMatch = cleaned.match(/(?:ricordami|avvisami|promemoria|metti\s+(?:un\s+)?timer(?:\s+di)?|timer(?:\s+di)?)\s+(?:tra|fra|di)?\s*(\d+|un|uno|una|due|tre|quattro|cinque|sei)\s+or[ae](?:\s+e\s+(\d+|quindici|venti|trenta|quaranta|quarantacinque)(?:\s+minut[oi])?)?\s*(.*)$/i);
  if (hmMatch) {
    const hours = parseNum(hmMatch[1]) ?? 0;
    const mins = parseNum(hmMatch[2]) ?? 0;
    const delayMs = (hours * 60 + mins) * 60 * 1000;
    if (delayMs >= MIN_DELAY_MS && delayMs <= MAX_DELAY_MS) {
      const text = cleanReminderText(hmMatch[3]) || 'Timer scaduto';
      return { remindAt: now + delayMs, delayMs, text, label: formatDelayLabel(delayMs) };
    }
  }

  // 3. "tra/timer X minuti/secondi/ore ..."
  const relMatch = cleaned.match(/(?:ricordami|avvisami|promemoria|metti\s+(?:un\s+)?timer(?:\s+di)?|timer(?:\s+di)?)\s+(?:tra|fra|di)?\s*(\d+|un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|quindici|venti|trenta|quaranta|quarantacinque|cinquanta|sessanta)\s*(second[oi]|minut[oi]|min|or[ae]|h)\b\s*(.*)$/i);
  if (relMatch) {
    const qty = parseNum(relMatch[1]);
    const unit = relMatch[2].toLowerCase();
    if (qty && qty > 0) {
      const mult = unit.startsWith('s') ? 1000 : (unit.startsWith('m') ? 60_000 : 3_600_000);
      const delayMs = qty * mult;
      if (delayMs >= MIN_DELAY_MS && delayMs <= MAX_DELAY_MS) {
        const text = cleanReminderText(relMatch[3]) || (unit.startsWith('s') ? 'Timer scaduto' : 'Promemoria scaduto');
        return { remindAt: now + delayMs, delayMs, text, label: formatDelayLabel(delayMs) };
      }
    }
  }

  // 4. "ricordami domani alle 18(:30 / e 30) ..." or "ricordami alle 21:30 ..."
  const clockMatch = cleaned.match(/(?:ricordami|avvisami|promemoria)\s+(domani\s+)?all[' ]?e?\s*(\d{1,2})(?:[:e ]+(\d{1,2}))?\b\s*(.*)$/i);
  if (clockMatch) {
    const isTomorrow = Boolean(clockMatch[1]);
    const hour = Number.parseInt(clockMatch[2], 10);
    const minute = clockMatch[3] ? Number.parseInt(clockMatch[3], 10) : 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      const parts = getZoneParts(now, timeZone);
      let remindAt = zonedClockToEpoch(parts.year, parts.month, parts.day, hour, minute, timeZone);
      if (isTomorrow || remindAt <= now + 5000) {
        const tomorrowParts = getZoneParts(now + 24 * 60 * 60 * 1000, timeZone);
        remindAt = zonedClockToEpoch(tomorrowParts.year, tomorrowParts.month, tomorrowParts.day, hour, minute, timeZone);
      }
      const delayMs = remindAt - now;
      if (delayMs >= MIN_DELAY_MS && delayMs <= MAX_DELAY_MS) {
        const text = cleanReminderText(clockMatch[4]) || 'Promemoria';
        const hh = String(hour).padStart(2, '0');
        const mm = String(minute).padStart(2, '0');
        return { remindAt, delayMs, text, label: `${isTomorrow ? 'domani ' : ''}${hh}:${mm}` };
      }
    }
  }

  return null;
}
