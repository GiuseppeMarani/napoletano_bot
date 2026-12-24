/**
 * Extracts an exact 8-digit ROB RUN in-game invite ID from a Discord message.
 * Strips mentions, timestamps, custom emojis, and URLs first so Snowflake IDs
 * and links never produce false positives.
 */
export function extractGameInviteId(text) {
  const cleaned = String(text ?? '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<a?:\w+:\d+>/g, ' ')
    .replace(/<@[!&]?\d+>/g, ' ')
    .replace(/<#\d+>/g, ' ')
    .replace(/<t:\d+(?::[A-Za-z])?>/g, ' ');

  const direct = cleaned.match(/(?<!\d)(\d{8})(?!\d)/);
  if (direct) return direct[1];

  const split = cleaned.match(/(?<!\d)(\d{4})[\s-](\d{4})(?!\d)/);
  if (split) return `${split[1]}${split[2]}`;

  return null;
}

const DIGIT_WORDS_IT = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove'];

/**
 * Formats an 8-digit invite ID as slow, digit-by-digit Italian words for TTS
 * dictation (e.g. "48291037" -> "quattro, otto, due, nove, uno, zero, tre, sette").
 */
export function formatInviteIdForSpeech(gameId) {
  const digits = String(gameId ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits
    .split('')
    .map((d) => DIGIT_WORDS_IT[Number(d)] ?? d)
    .join(', ');
}

export async function findLatestGameInviteId({
  guild,
  db,
  preferredTextChannel = null,
  targetChannel = null,
  targetUserId = null,
}) {
  let best = null;

  const consider = (candidate) => {
    if (!candidate?.gameId) return;
    if (!best || (candidate.createdAt || 0) > (best.createdAt || 0)) {
      best = candidate;
    }
  };

  // 1. Check persisted SQLite cache (instant, catches messages even across restarts)
  if (db) {
    const saved = db.getLatestGameInviteId(guild.id, {
      channelId: targetChannel?.id ?? null,
      userId: targetUserId ?? null,
    });
    if (saved) {
      consider({
        gameId: saved.game_id,
        authorName: saved.author_name,
        userId: saved.user_id,
        channelId: saved.channel_id,
        createdAt: saved.created_at,
      });
    }
  }

  // 2. Live scan recent messages from targetChannel or preferred/configured text channels
  const channelsToScan = [];
  if (targetChannel) {
    channelsToScan.push(targetChannel);
  } else {
    if (preferredTextChannel) channelsToScan.push(preferredTextChannel);
    const settings = db ? db.getGuildSettings(guild.id) : {};
    for (const chId of [settings.alerts_channel_id, settings.sos_channel_id]) {
      if (!chId || channelsToScan.some((c) => c.id === chId)) continue;
      const ch = guild.channels?.cache?.get(chId) ?? await guild.channels?.fetch(chId).catch(() => null);
      if (ch?.isTextBased?.()) channelsToScan.push(ch);
    }
  }

  for (const ch of channelsToScan) {
    if (!ch?.messages?.fetch) continue;
    try {
      const msgs = await ch.messages.fetch({ limit: 30 });
      for (const msg of msgs.values()) {
        if (msg.author?.bot) continue;
        if (targetUserId && msg.author?.id !== targetUserId) continue;
        const gameId = extractGameInviteId(msg.content);
        if (!gameId) continue;
        consider({
          gameId,
          authorName: msg.member?.displayName || msg.author?.username || 'Giocatore',
          userId: msg.author?.id || '',
          channelId: ch.id,
          createdAt: msg.createdTimestamp || Date.now(),
        });
      }
    } catch {
      // Missing ReadMessageHistory or MessageContent intent — keep DB result if present
    }
  }

  return best;
}
