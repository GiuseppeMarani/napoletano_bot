import { SITDOWN_CONFIG } from '../data/robrunData.js';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WEEK_MS = 7 * DAY_MS;

export function formatRomeDateTime(date, timezone = 'Europe/Rome') {
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: timezone,
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function toDiscordTimestamp(date, style = 'R') {
  const unix = Math.floor(date.getTime() / 1000);
  return `<t:${unix}:${style}>`;
}

function buildUtcKey(prefix, date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${prefix}:${y}-${m}-${d}T${hh}:${mm}Z`;
}

export function getBusinessSitDownStatus(now = new Date()) {
  const durationMs = SITDOWN_CONFIG.businessDurationMinutes * MINUTE_MS;
  const nowMs = now.getTime();
  const baseDayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const windows = [];
  for (const dayOffset of [-1, 0, 1]) {
    for (const hour of SITDOWN_CONFIG.businessHoursUtc) {
      const startMs = baseDayUtc + dayOffset * DAY_MS + hour * 60 * MINUTE_MS;
      const endMs = startMs + durationMs;
      windows.push({ startMs, endMs });
    }
  }
  windows.sort((a, b) => a.startMs - b.startMs);

  const active = windows.find((w) => nowMs >= w.startMs && nowMs < w.endMs) ?? null;
  const next = windows.find((w) => w.startMs > nowMs) ?? null;

  if (active) {
    const start = new Date(active.startMs);
    const end = new Date(active.endMs);
    const nextStart = next ? new Date(next.startMs) : null;
    return {
      isActive: true,
      activeStart: start,
      activeEnd: end,
      nextStart,
      msUntilNext: nextStart ? nextStart.getTime() - nowMs : null,
      alertKey: nextStart ? buildUtcKey('business', nextStart) : null,
    };
  }

  const nextStart = new Date(next.startMs);
  return {
    isActive: false,
    activeStart: null,
    activeEnd: null,
    nextStart,
    msUntilNext: nextStart.getTime() - nowMs,
    alertKey: buildUtcKey('business', nextStart),
  };
}

export function getNextDistrictSitDown(region = 'EU', now = new Date()) {
  const normalized = region === 'NA' ? 'NA' : 'EU';
  const targetHour = SITDOWN_CONFIG.districtHoursUtc[normalized];
  const nowMs = now.getTime();

  let candidateMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), targetHour, 0, 0, 0);
  if (candidateMs <= nowMs) {
    candidateMs += DAY_MS;
  }

  const date = new Date(candidateMs);
  return {
    region: normalized,
    date,
    unix: Math.floor(candidateMs / 1000),
    msRemaining: candidateMs - nowMs,
    alertKey: buildUtcKey(`district-${normalized}`, date),
  };
}

export function getNextWipe(weekday, hourUtc, minuteUtc = 0, now = new Date()) {
  if (weekday === null || weekday === undefined || hourUtc === null || hourUtc === undefined) {
    return null;
  }

  const targetDay = Number(weekday);
  const targetHour = Number(hourUtc);
  const targetMinute = Number(minuteUtc ?? 0);
  const nowMs = now.getTime();

  const currentDay = now.getUTCDay();
  const daysUntil = (targetDay - currentDay + 7) % 7;

  let candidateMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + daysUntil,
    targetHour,
    targetMinute,
    0,
    0,
  );

  if (candidateMs <= nowMs) {
    candidateMs += WEEK_MS;
  }

  const date = new Date(candidateMs);
  return {
    date,
    unix: Math.floor(candidateMs / 1000),
    msRemaining: candidateMs - nowMs,
    alertKey: buildUtcKey('wipe', date),
  };
}
