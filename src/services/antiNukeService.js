import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { sendDirectMessage } from './dmService.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

const WINDOW_MS = 60_000;
const DELETE_THRESHOLD = 2;
const ALERT_COOLDOWN_MS = 30_000;

const deletionWindows = new Map();
const lastAlertAt = new Map();

export function captureGuildSnapshot(guild, db) {
  if (!guild || !db) return null;
  const channels = [...(guild.channels?.cache?.values?.() ?? [])].map((ch) => ({
    id: ch.id,
    name: ch.name,
    type: ch.type,
    parentId: ch.parentId ?? null,
    position: ch.rawPosition ?? 0,
  }));
  const roles = [...(guild.roles?.cache?.values?.() ?? [])]
    .filter((r) => r.name !== '@everyone')
    .map((r) => ({
      id: r.id,
      name: r.name,
      color: r.hexColor,
      position: r.position,
      permissions: r.permissions?.bitfield?.toString?.() ?? '0',
    }));

  const snapshot = {
    guildId: guild.id,
    guildName: guild.name,
    capturedAt: Date.now(),
    channelCount: channels.length,
    roleCount: roles.length,
    channels,
    roles,
  };
  db.saveGuildSnapshot(guild.id, snapshot);
  return snapshot;
}

async function emitAntiNukeAlert(guild, db, title, description) {
  const now = Date.now();
  const key = `${guild.id}:${title}`;
  if (now - (lastAlertAt.get(key) ?? 0) < ALERT_COOLDOWN_MS) return;
  lastAlertAt.set(key, now);

  const settings = db.getGuildSettings(guild.id);
  const embed = createBaseEmbed(settings.style, COLORS.sos)
    .setTitle(`🚨 ANTI-NUKE — ${title}`)
    .setDescription(description);

  const targetChannelId = settings.alerts_channel_id || settings.sos_channel_id;
  if (targetChannelId) {
    try {
      const ch = await guild.client.channels.fetch(targetChannelId);
      if (ch?.isTextBased?.()) {
        await ch.send({ embeds: [embed] }).catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  try {
    const owner = await guild.fetchOwner();
    await sendDirectMessage(owner, { embeds: [embed] });
  } catch {
    // ignore
  }
}

async function lookupExecutor(guild, auditType) {
  try {
    const logs = await guild.fetchAuditLogs({ type: auditType, limit: 1 });
    const entry = logs.entries.first();
    if (entry && Date.now() - entry.createdTimestamp < 15_000) {
      return entry.executor ? `${entry.executor.tag} (\`${entry.executor.id}\`)` : 'Sconosciuto';
    }
  } catch {
    // Bot may not have ViewAuditLog
  }
  return 'Non disponibile (permesso Audit Log mancante)';
}

function recordDeletionAndCheckThreshold(guildId, label) {
  const now = Date.now();
  const arr = (deletionWindows.get(guildId) ?? []).filter((e) => now - e.ts < WINDOW_MS);
  arr.push({ ts: now, label });
  deletionWindows.set(guildId, arr);
  return arr;
}

export function initAntiNuke(client, db) {
  // Capture baseline snapshot for every connected guild
  for (const guild of client.guilds.cache.values()) {
    try {
      captureGuildSnapshot(guild, db);
    } catch {
      // ignore
    }
  }

  const snapshotTimer = setInterval(() => {
    for (const guild of client.guilds.cache.values()) {
      try {
        captureGuildSnapshot(guild, db);
      } catch {
        // ignore
      }
    }
  }, 6 * 60 * 60 * 1000);
  snapshotTimer.unref?.();

  client.on(Events.ChannelDelete, async (channel) => {
    const guild = channel?.guild;
    if (!guild) return;
    const hits = recordDeletionAndCheckThreshold(guild.id, `Canale #${channel.name}`);
    if (hits.length >= DELETE_THRESHOLD) {
      const executor = await lookupExecutor(guild, AuditLogEvent.ChannelDelete);
      const list = hits.map((h) => `• ${h.label}`).join('\n');
      await emitAntiNukeAlert(
        guild,
        db,
        'Eliminazioni multiple canali',
        `Rilevate **${hits.length} eliminazioni** in meno di 60 secondi!\n${list}\n\n**Esecutore:** ${executor}`,
      );
    }
  });

  client.on(Events.RoleDelete, async (role) => {
    const guild = role?.guild;
    if (!guild) return;
    const hits = recordDeletionAndCheckThreshold(guild.id, `Ruolo @${role.name}`);
    if (hits.length >= DELETE_THRESHOLD) {
      const executor = await lookupExecutor(guild, AuditLogEvent.RoleDelete);
      const list = hits.map((h) => `• ${h.label}`).join('\n');
      await emitAntiNukeAlert(
        guild,
        db,
        'Eliminazioni multiple ruoli',
        `Rilevate **${hits.length} eliminazioni** in meno di 60 secondi!\n${list}\n\n**Esecutore:** ${executor}`,
      );
    }
  });

  client.on(Events.GuildRoleUpdate, async (oldRole, newRole) => {
    const guild = newRole?.guild;
    if (!guild) return;
    const dangerousPerms = [
      { flag: PermissionFlagsBits.Administrator, name: 'Administrator' },
      { flag: PermissionFlagsBits.ManageGuild, name: 'ManageGuild' },
      { flag: PermissionFlagsBits.ManageRoles, name: 'ManageRoles' },
    ];
    const added = dangerousPerms.filter(
      (p) => !oldRole.permissions.has(p.flag) && newRole.permissions.has(p.flag),
    );
    if (added.length > 0) {
      const executor = await lookupExecutor(guild, AuditLogEvent.RoleUpdate);
      await emitAntiNukeAlert(
        guild,
        db,
        'Aumento permessi critici',
        `Al ruolo **${newRole.name}** sono stati appena aggiunti: **${added.map((a) => a.name).join(', ')}**.\n**Esecutore:** ${executor}`,
      );
    }
  });

  return () => {
    clearInterval(snapshotTimer);
  };
}
