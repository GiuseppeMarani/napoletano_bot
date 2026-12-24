const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

export async function summarizeRecentGuildActivity({
  guild,
  textChannel = null,
  db,
  config = {},
  replyInNeapolitan = false,
}) {
  const settings = db.getGuildSettings(guild.id);
  const cutoff = Date.now() - TWELVE_HOURS_MS;
  const lines = [];

  // 1. Recent SOS alerts & Clan events from SQLite
  const recentSos = db.listRecentSosAlerts(guild.id, 5).filter((s) => s.created_at >= cutoff);
  for (const s of recentSos) {
    lines.push(`SOS raid a ${s.district}${s.plot ? ` (${s.plot})` : ''} — stato: ${s.status}`);
  }

  const recentEvents = db.listRecentEvents(guild.id, 5).filter((e) => e.created_at >= cutoff);
  for (const ev of recentEvents) {
    lines.push(`${ev.type === 'war' ? 'Guerra' : 'Party'}: ${ev.title} (${ev.participants.length}/${ev.max_slots})`);
  }

  // 2. Recent messages from textChannel or alerts_channel_id / sos_channel_id
  let ch = textChannel;
  if (!ch && (settings.alerts_channel_id || settings.sos_channel_id)) {
    try {
      ch = await guild.channels.fetch(settings.alerts_channel_id || settings.sos_channel_id);
    } catch {
      ch = null;
    }
  }

  if (ch?.messages?.fetch) {
    try {
      const fetched = await ch.messages.fetch({ limit: 25 });
      const msgLines = [];
      for (const msg of [...fetched.values()].reverse()) {
        if (msg.createdTimestamp < cutoff) continue;
        const author = msg.member?.displayName || msg.author?.username || 'Utente';
        if (msg.content?.trim()) {
          msgLines.push(`${author}: ${msg.content.trim().slice(0, 120)}`);
        } else if (msg.embeds?.length > 0) {
          const emb = msg.embeds[0];
          const title = emb.title ? emb.title.slice(0, 70) : '';
          const desc = emb.description ? emb.description.replace(/\s+/g, ' ').slice(0, 90) : '';
          if (title || desc) {
            msgLines.push(`[Embed] ${title}${desc ? `: ${desc}` : ''}`);
          }
        }
      }
      lines.push(...msgLines.slice(-15));
    } catch {
      // Missing ReadMessageHistory or MessageContent intent — keep DB events
    }
  }

  if (lines.length === 0) {
    const empty = replyInNeapolitan
      ? "Uagliò, dint'a l'ultime 12 ore nun è successo niente 'e particolare in chat o cu ll'eventi."
      : 'Nelle ultime 12 ore non ci sono stati messaggi recenti o eventi rilevanti nel server.';
    return { summary: empty, itemCount: 0 };
  }

  const systemPrompt = replyInNeapolitan
    ? 'Riassumi in massimo 3 frasi brevi in dialetto napoletano comprensibile cosa è successo nel server Discord del clan NAPL (ROB RUN). Zero inventiva, usa solo i fatti forniti.'
    : 'Riassumi in massimo 3 frasi brevi e concrete in italiano cosa è successo nel server Discord del clan NAPL (ROB RUN). Usa solo i fatti forniti.';

  try {
    if (config.groqApiKey) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.groqApiKey}`,
        },
        body: JSON.stringify({
          model: 'qwen/qwen3.8-27b',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: lines.slice(-20).join('\n') },
          ],
          temperature: 0.1,
          max_tokens: 120,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return { summary: text, itemCount: lines.length };
      }
    }
  } catch {
    // Deterministic fallback below
  }

  const fallback = `Ultime 12 ore (${lines.length} voci): ${lines.slice(-4).join('. ')}.`;
  return { summary: fallback, itemCount: lines.length };
}
