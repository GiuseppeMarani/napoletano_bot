const MAX_DM_BURST = 35;
const DM_SPACING_MS = 120;

export async function sendDirectMessage(userOrMember, payload) {
  if (!userOrMember || typeof userOrMember.send !== 'function') {
    return { ok: false, error: 'Impossibile inviare DM a questo utente.' };
  }
  try {
    const body = typeof payload === 'string' ? { content: payload } : payload;
    await userOrMember.send(body);
    return { ok: true, error: null };
  } catch (err) {
    const code = err?.code;
    if (code === 50007) {
      return { ok: false, error: 'DM chiusi nelle impostazioni privacy dell\'utente.' };
    }
    return { ok: false, error: err?.message || 'Errore invio DM.' };
  }
}

export async function notifyClanMembersByDm({
  guild,
  db,
  excludeUserId = null,
  content = null,
  embeds = null,
}) {
  if (!guild) return { sent: 0, failed: 0, total: 0 };

  const settings = db ? db.getGuildSettings(guild.id) : {};
  const recipientIds = new Set();

  if (db) {
    for (const member of db.listMembers(guild.id)) {
      if (member.user_id && member.user_id !== excludeUserId) {
        recipientIds.add(member.user_id);
      }
    }
  }

  if (settings.clan_role_id && guild.members?.cache) {
    for (const m of guild.members.cache.values()) {
      if (m.user?.bot || m.id === excludeUserId) continue;
      if (m.roles?.cache?.has(settings.clan_role_id)) {
        recipientIds.add(m.id);
      }
    }
  }

  const ids = [...recipientIds].slice(0, MAX_DM_BURST);
  const payload = {};
  if (content) payload.content = content;
  if (embeds) payload.embeds = embeds;

  let sent = 0;
  let failed = 0;

  for (const id of ids) {
    try {
      const target =
        guild.members?.cache?.get(id) ??
        await guild.members?.fetch(id).catch(() => null);
      if (!target || target.user?.bot) {
        failed += 1;
        continue;
      }
      const res = await sendDirectMessage(target, payload);
      if (res.ok) sent += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
    if (ids.length > 1) {
      await new Promise((r) => setTimeout(r, DM_SPACING_MS));
    }
  }

  return { sent, failed, total: ids.length };
}
