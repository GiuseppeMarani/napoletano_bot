export const RECENT_GREET_COOLDOWN_MS = 120_000; // 2 minutes anti-spam cooldown

export const FIRST_TIME_GREETINGS = {
  napoletano: [
    'Eccomi uagliù! Dite Napoletano e chiedetemi quello che vi serve.',
    'Ue belli, arrivato! Chiamatemi Napoletano quando vi serve una mano.',
    'Pronto in vocale! Basta dire Napoletano e vi rispondo al volo.',
  ],
  serio: [
    'Connesso alla vocale. Pronuncia Napoletano seguito dalla tua domanda.',
    'Online e in ascolto. Dì Napoletano quando ti serve supporto.',
  ],
};

export const RETURNING_GREETINGS = {
  napoletano: [
    'Di nuovo qui eh?!',
    'Ue uagliù, eccoci qua!',
    'Ancora voi? E vabbè, ci penso io!',
    "Rieccoci! Aizamm 'o bottino!",
    'Uè, si riparte! Tutto pronto.',
    'Eccomi qua, che combiniamo oggi?',
    'Presente uagliù, spacchiamo tutto!',
    'Ue belli, io ci sono!',
    'Arieccomi, già vi mancavo?',
    'Pronto e carico per Looty Bay!',
  ],
  serio: [
    'Di nuovo online.',
    'Rieccoci in vocale, pronto.',
    'Presente e operativo.',
    'Connesso, a disposizione.',
    'Eccomi di nuovo.',
  ],
};

function chooseAvoidingLast(list, lastPhrase, randomFn) {
  if (!list || list.length === 0) return null;
  if (list.length === 1) return list[0];
  const filtered = lastPhrase ? list.filter((p) => p !== lastPhrase) : list;
  const pool = filtered.length > 0 ? filtered : list;
  const idx = Math.floor(randomFn() * pool.length);
  return pool[Math.min(Math.max(idx, 0), pool.length - 1)];
}

/**
 * Picks a randomized join greeting based on which human users are in the channel:
 * - Returns null if all present users were already greeted within RECENT_GREET_COOLDOWN_MS (prevents spam on restarts).
 * - Picks from FIRST_TIME_GREETINGS if any present user hasn't heard the wakeword intro yet (or if humanIds is empty).
 * - Picks from RETURNING_GREETINGS (short, funny, no wakeword instructions!) if everyone present already heard it.
 */
export function pickJoinGreeting({
  styleName = 'napoletano',
  humanIds = [],
  seenMap = new Map(),
  lastPhrase = null,
  now = Date.now(),
  random = Math.random,
}) {
  const styleKey = styleName === 'serio' ? 'serio' : 'napoletano';

  if (humanIds.length > 0) {
    const allRecentlyGreeted = humanIds.every((id) => {
      const rec = seenMap.get(id);
      return rec && rec.last_greeted_at && (now - rec.last_greeted_at) < RECENT_GREET_COOLDOWN_MS;
    });
    if (allRecentlyGreeted) {
      return null;
    }

    const allAlreadyIntroduced = humanIds.every((id) => {
      const rec = seenMap.get(id);
      return rec && rec.greet_count > 0;
    });
    if (allAlreadyIntroduced) {
      return chooseAvoidingLast(RETURNING_GREETINGS[styleKey], lastPhrase, random);
    }
  }

  return chooseAvoidingLast(FIRST_TIME_GREETINGS[styleKey], lastPhrase, random);
}
