const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_TURNS = 4; // 2 Q&A pairs per isolated channel session
const MAX_SESSIONS = 200;
const MAX_TURN_LEN = 120;

const sessions = new Map();

function pruneExpired(now = Date.now()) {
  for (const [key, entry] of sessions.entries()) {
    if (now - entry.updatedAt > SESSION_TTL_MS) {
      sessions.delete(key);
    }
  }
}

function compact(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TURN_LEN);
}

export function recordChannelTurn(sessionKey, userText, assistantText) {
  if (!sessionKey) return;
  const now = Date.now();
  pruneExpired(now);

  let entry = sessions.get(sessionKey);
  if (!entry) {
    if (sessions.size >= MAX_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      if (oldestKey) sessions.delete(oldestKey);
    }
    entry = { turns: [], updatedAt: now };
    sessions.set(sessionKey, entry);
  }

  const u = compact(userText);
  const a = compact(assistantText);
  if (u) entry.turns.push({ role: 'U', text: u });
  if (a) entry.turns.push({ role: 'B', text: a });

  if (entry.turns.length > MAX_TURNS) {
    entry.turns = entry.turns.slice(-MAX_TURNS);
  }
  entry.updatedAt = now;
}

export function getChannelContext(sessionKey) {
  if (!sessionKey) return '';
  const entry = sessions.get(sessionKey);
  if (!entry) return '';
  if (Date.now() - entry.updatedAt > SESSION_TTL_MS) {
    sessions.delete(sessionKey);
    return '';
  }
  if (entry.turns.length === 0) return '';
  return entry.turns.map((t) => `${t.role}: ${t.text}`).join('\n');
}

export function clearChannelSession(sessionKey) {
  if (!sessionKey) return false;
  return sessions.delete(sessionKey);
}

export function getActiveChannelSessionCount() {
  pruneExpired();
  return sessions.size;
}
