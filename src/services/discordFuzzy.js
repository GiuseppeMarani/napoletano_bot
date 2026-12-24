import { ChannelType } from 'discord.js';
import { levenshtein, phoneticFoldIt } from './wakeword.js';

const NUMBER_WORDS = [
  ['uno', '1'],
  ['due', '2'],
  ['tre', '3'],
  ['quattro', '4'],
  ['cinque', '5'],
  ['sei', '6'],
  ['sette', '7'],
  ['otto', '8'],
  ['nove', '9'],
  ['dieci', '10'],
];

const FILLER_CHANNEL_WORDS = /\b(?:il|la|lo|l'|del|della|nel|nella|canale|canali|vocale|vocal|voce|stanza|room|voice|ch|chat|numero|num|n|quello|quella|di|a|al|alla|su|sul|sulla)\b/g;

function phoneticFoldTag(word) {
  return String(word ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/gi(?=[aeiou])/g, 'i')
    .replace(/ch|ck|q|c/g, 'k')
    .replace(/h/g, '')
    .replace(/[jy]/g, 'i')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
    .replace(/d/g, 't')
    .replace(/b/g, 'p')
    .replace(/u/g, 'o')
    .replace(/(.)\1+/g, '$1');
}

export function normalizeSearch(text) {
  let out = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [word, digit] of NUMBER_WORDS) {
    out = out.replace(new RegExp(`\\b${word}\\b`, 'g'), digit);
  }
  return out;
}

export function scoreFuzzyMatch(rawQuery, rawCandidate) {
  const q = normalizeSearch(rawQuery);
  const c = normalizeSearch(rawCandidate);
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.startsWith(q)) return 92;

  const cTokens = c.split(' ').filter(Boolean);
  const qTokens = q.split(' ').filter(Boolean);
  if (cTokens.includes(q)) return 88;
  if (c.includes(q) && q.length >= 3) return 82;
  if (q.includes(c) && c.length >= 3) return 76;

  // Compact comparison (ignores spaces: "vocale 2" vs "vocale2")
  const qCompact = q.replace(/\s+/g, '');
  const cCompact = c.replace(/\s+/g, '');
  if (qCompact === cCompact) return 96;
  if (cCompact.startsWith(qCompact) && qCompact.length >= 3) return 90;
  if (cCompact.includes(qCompact) && qCompact.length >= 3) return 80;

  // Numeric-suffix stripping ("nost090909" -> "nost" matches "nostro", "Ciro99" -> "ciro")
  const cAlpha = cCompact.replace(/\d+$/g, '');
  if (cAlpha.length >= 3 && (qCompact.startsWith(cAlpha) || cAlpha.startsWith(qCompact))) {
    return 84;
  }

  // Phonetic + Levenshtein similarity across full string and individual tokens
  const qFold = phoneticFoldIt(qCompact);
  const cFold = phoneticFoldIt(cCompact);
  const qTag = qCompact.length >= 3 ? phoneticFoldTag(qCompact) : '';
  const cTag = cCompact.length >= 3 ? phoneticFoldTag(cCompact) : '';
  const maxLen = Math.max(qCompact.length, cCompact.length);
  const distRaw = levenshtein(qCompact, cCompact);
  const distFold = levenshtein(qFold, cFold);
  const distTag = qTag && cTag ? levenshtein(qTag, cTag) : distRaw;
  const bestDist = Math.min(distRaw, distFold, distTag);
  let bestScore = Math.round((1 - bestDist / maxLen) * 100);

  if (qTag && cTag && qTag === cTag) {
    bestScore = Math.max(bestScore, 92);
  }

  for (const tok of cTokens) {
    const tMax = Math.max(qCompact.length, tok.length);
    const tTag = tok.length >= 3 ? phoneticFoldTag(tok) : '';
    const tDist = Math.min(
      levenshtein(qCompact, tok),
      levenshtein(qFold, phoneticFoldIt(tok)),
      qTag && tTag ? levenshtein(qTag, tTag) : tMax,
    );
    const tScore = Math.round((1 - tDist / tMax) * 90);
    if (tScore > bestScore) bestScore = tScore;
    if (qTag && tTag && qTag === tTag) {
      bestScore = Math.max(bestScore, 88);
    }
  }

  // Multi-token overlap bonus (e.g., "canale 2" vs "squadra 2")
  if (qTokens.length > 0) {
    const overlap = qTokens.filter((qt) => cTokens.some((ct) => ct === qt || (qt.length >= 3 && ct.startsWith(qt)))).length;
    if (overlap > 0) {
      const overlapScore = Math.round((overlap / Math.max(qTokens.length, cTokens.length)) * 84);
      if (overlapScore > bestScore) bestScore = overlapScore;
    }
  }

  return bestScore;
}

export function getSortedVoiceChannels(guild) {
  if (!guild?.channels?.cache) return [];
  const all = [...guild.channels.cache.values()];
  const voiceChannels = all.filter((c) => c.type === ChannelType.GuildVoice);
  const categories = new Map(
    all.filter((c) => c.type === ChannelType.GuildCategory).map((c) => [c.id, c.rawPosition ?? 0]),
  );

  return voiceChannels.sort((a, b) => {
    const catA = a.parentId ? (categories.get(a.parentId) ?? 999) + 1 : 0;
    const catB = b.parentId ? (categories.get(b.parentId) ?? 999) + 1 : 0;
    if (catA !== catB) return catA - catB;
    return (a.rawPosition ?? 0) - (b.rawPosition ?? 0);
  });
}

export function findRelativeVoiceChannel(guild, currentChannelId, direction = 'below') {
  const ordered = getSortedVoiceChannels(guild);
  const idx = ordered.findIndex((c) => c.id === currentChannelId);
  if (idx === -1) return null;
  const targetIdx = direction === 'above' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= ordered.length) return null;
  return ordered[targetIdx];
}

export function findBestVoiceChannel(guild, rawName, minScore = 58) {
  const channels = getSortedVoiceChannels(guild);
  const strippedQuery = normalizeSearch(rawName).replace(FILLER_CHANNEL_WORDS, ' ').replace(/\s+/g, ' ').trim();
  const isPureNumber = /^\d+$/.test(strippedQuery);

  let best = null;
  let bestScore = 0;

  for (const ch of channels) {
    const s1 = scoreFuzzyMatch(rawName, ch.name);
    const chStripped = normalizeSearch(ch.name).replace(FILLER_CHANNEL_WORDS, ' ').replace(/\s+/g, ' ').trim();
    const s2 = strippedQuery && chStripped ? scoreFuzzyMatch(strippedQuery, chStripped) : 0;
    let score = Math.max(s1, s2);
    if (isPureNumber) {
      const chDigits = normalizeSearch(ch.name).match(/\b\d+\b/g) || [];
      if (chDigits.includes(strippedQuery)) {
        score = Math.max(score, 95);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }

  return bestScore >= minScore ? best : null;
}

export function findBestRole(guild, rawName, minScore = 60) {
  if (!guild?.roles?.cache) return null;
  const queryClean = normalizeSearch(rawName).replace(/\b(?:il|la|lo|ruolo|role)\b/g, ' ').replace(/\s+/g, ' ').trim();

  let best = null;
  let bestScore = 0;

  for (const role of guild.roles.cache.values()) {
    if (role.id === guild.id) continue; // skip @everyone
    if (role.managed) continue; // skip bot/integration managed roles
    const score = Math.max(scoreFuzzyMatch(rawName, role.name), queryClean ? scoreFuzzyMatch(queryClean, role.name) : 0);
    if (score > bestScore) {
      bestScore = score;
      best = role;
    }
  }

  return bestScore >= minScore ? best : null;
}

export async function findBestMember(
  guild,
  rawName,
  { db = null, preferVoice = true, preferredChannelId = null, minScore = 58 } = {},
) {
  if (!guild || !rawName) return null;
  const cleanQuery = normalizeSearch(rawName)
    .replace(/\b(?:a|ad|da|di|il|la|lo|mio|amico|compagno|ragazzo|tipo|quello|chiamato|utente|player|persona)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const q = cleanQuery || rawName;

  const scoreCandidate = (member) => {
    const names = [
      member.displayName,
      member.user?.globalName,
      member.user?.username,
    ].filter(Boolean);

    if (db) {
      const clanRow = db.getMember?.(guild.id, member.id);
      if (clanRow?.ign) names.push(clanRow.ign);
    }

    let max = 0;
    for (const n of names) {
      const s = scoreFuzzyMatch(q, n);
      if (s > max) max = s;
    }
    if (max >= minScore) {
      if (preferredChannelId && member.voice?.channelId === preferredChannelId) {
        max += 10;
      } else if (preferVoice && member.voice?.channelId) {
        max += 6;
      }
    }
    return max;
  };

  let best = null;
  let bestScore = 0;

  for (const member of guild.members.cache.values()) {
    if (member.user?.bot) continue;
    const score = scoreCandidate(member);
    if (score > bestScore) {
      bestScore = score;
      best = member;
    }
  }

  // Fallback to Discord REST member search if no strong cache match (works without GuildMembers privileged intent!)
  if (bestScore < 82 && typeof guild.members.search === 'function') {
    try {
      const searchToken = q.split(' ')[0]?.slice(0, 20);
      if (searchToken && searchToken.length >= 2) {
        const fetched = await guild.members.search({ query: searchToken, limit: 10 });
        for (const member of fetched.values()) {
          if (member.user?.bot) continue;
          const score = scoreCandidate(member);
          if (score > bestScore) {
            bestScore = score;
            best = member;
          }
        }
      }
    } catch {
      // Ignore search failures cleanly
    }
  }

  return bestScore >= minScore ? best : null;
}
