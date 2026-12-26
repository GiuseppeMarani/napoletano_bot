import fs from 'node:fs';
import path from 'node:path';
import { AttachmentBuilder } from 'discord.js';
import { sendDirectMessage } from './dmService.js';
import { createBaseEmbed, COLORS } from '../utils/embeds.js';

const MAX_QR_BYTES = 8 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

export function getWhatsappQrDir(dbPath = './data/napl-bot.sqlite') {
  const dir = path.join(path.dirname(path.resolve(dbPath || './data/napl-bot.sqlite')), 'whatsapp-qr');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function resolveImageExt(attachment) {
  const name = String(attachment?.name || '').toLowerCase();
  const extFromName = path.extname(name).replace('.', '');
  if (ALLOWED_EXTENSIONS.has(extFromName)) {
    return extFromName === 'jpeg' ? 'jpg' : extFromName;
  }
  const ct = String(attachment?.contentType || '').toLowerCase();
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  return 'png';
}

export async function saveWhatsappQrFromAttachment({ guildId, attachment, dbPath = './data/napl-bot.sqlite' }) {
  if (!attachment?.url) {
    throw new Error('Allegato mancante.');
  }
  const name = String(attachment.name || '').toLowerCase();
  const ct = String(attachment.contentType || '').toLowerCase();
  const hasImageExt = /\.(?:png|jpe?g|webp|gif)$/i.test(name);
  if (!ct.startsWith('image/') && !hasImageExt) {
    throw new Error('Il file caricato deve essere un\'immagine (PNG, JPG, WEBP o GIF).');
  }
  if (typeof attachment.size === 'number' && attachment.size > MAX_QR_BYTES) {
    throw new Error('L\'immagine supera il limite massimo di 8 MB.');
  }

  const res = await fetch(attachment.url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    throw new Error(`Download immagine fallito (HTTP ${res.status}).`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_QR_BYTES) {
    throw new Error('Dimensione immagine non valida (vuota o > 8 MB).');
  }

  const ext = resolveImageExt(attachment);
  const qrDir = getWhatsappQrDir(dbPath);
  const qrPath = path.join(qrDir, `${guildId}.${ext}`);

  // Clean up any previous file for this guild with a different extension
  for (const oldExt of ALLOWED_EXTENSIONS) {
    const oldPath = path.join(qrDir, `${guildId}.${oldExt}`);
    if (oldPath !== qrPath && fs.existsSync(oldPath)) {
      try {
        fs.unlinkSync(oldPath);
      } catch {
        // ignore cleanup error
      }
    }
  }

  fs.writeFileSync(qrPath, buf);
  return { qrPath, qrFilename: `whatsapp-qr.${ext}`, bytes: buf.length };
}

export async function collectGuildHumanMembers(guild, db = null) {
  if (!guild) return { members: [], fetchedAll: false };

  let fetchedAll = false;
  const map = new Map();

  const addMember = (m) => {
    if (!m || !m.id || m.user?.bot) return;
    map.set(m.id, m);
  };

  if (typeof guild.members?.fetch === 'function') {
    try {
      const fetched = await guild.members.fetch({ time: 8000 });
      fetchedAll = true;
      for (const m of fetched.values()) addMember(m);
    } catch {
      // GuildMembers privileged intent not enabled or rate-limited — fallback to cache/DB
    }
  }

  if (guild.members?.cache) {
    for (const m of guild.members.cache.values()) addMember(m);
  }

  if (guild.voiceStates?.cache) {
    for (const vs of guild.voiceStates.cache.values()) {
      if (vs?.member) addMember(vs.member);
    }
  }

  if (db?.listMembers) {
    for (const row of db.listMembers(guild.id)) {
      if (!row?.user_id || map.has(row.user_id)) continue;
      const m =
        guild.members?.cache?.get(row.user_id) ??
        await guild.members?.fetch?.(row.user_id).catch(() => null);
      if (m) addMember(m);
    }
  }

  return { members: [...map.values()], fetchedAll };
}

export function buildWhatsappInviteDmPayload({ guildName, waConfig, styleName = 'napoletano' }) {
  if (!waConfig?.qr_path || !fs.existsSync(waConfig.qr_path)) {
    throw new Error('File QR code WhatsApp non trovato su disco. Riconfiguralo con /whatsapp configura.');
  }

  const filename = waConfig.qr_filename || 'whatsapp-qr.png';
  const fileBuf = fs.readFileSync(waConfig.qr_path);
  const attachment = new AttachmentBuilder(fileBuf, { name: filename });

  let description = waConfig.custom_message
    ? String(waConfig.custom_message).trim()
    : 'Ciao! Scansiona questo **QR code** per entrare nel gruppo WhatsApp ufficiale del clan NAPL!';

  if (waConfig.invite_link) {
    description += `\n\n🔗 **Link diretto:** ${waConfig.invite_link}`;
  }

  const embed = createBaseEmbed(styleName, COLORS.success)
    .setTitle(`📱 Gruppo WhatsApp — Clan NAPL (${guildName})`)
    .setDescription(description)
    .setImage(`attachment://${filename}`);

  return { embeds: [embed], files: [attachment] };
}

export async function sendWhatsappQrToMember({
  guild,
  member,
  db,
  waConfig = null,
  styleName = 'napoletano',
}) {
  const cfg = waConfig ?? db.getWhatsappConfig(guild.id);
  if (!cfg?.qr_path || !fs.existsSync(cfg.qr_path)) {
    return { ok: false, error: 'QR code WhatsApp non configurato.', member };
  }

  let payload;
  try {
    payload = buildWhatsappInviteDmPayload({
      guildName: guild.name || 'NAPL',
      waConfig: cfg,
      styleName,
    });
  } catch (err) {
    return { ok: false, error: err.message, member };
  }

  const res = await sendDirectMessage(member, payload);
  if (res.ok) {
    db.markWhatsappInviteSent({
      guildId: guild.id,
      userId: member.id,
      username: member.displayName || member.user?.username || 'Membro',
    });
  }
  return { ok: res.ok, error: res.error, member };
}

export async function inviteMissingMembersToWhatsapp({
  guild,
  db,
  spacingMs = 250,
  sendFn = null,
}) {
  if (!guild || !db) return { ok: false, reason: 'not_configured' };

  const waConfig = db.getWhatsappConfig(guild.id);
  if (!waConfig?.qr_path || !fs.existsSync(waConfig.qr_path)) {
    return { ok: false, reason: 'not_configured' };
  }

  const settings = db.getGuildSettings(guild.id);
  const { members, fetchedAll } = await collectGuildHumanMembers(guild, db);
  const alreadyInvited = db.getWhatsappInvitedUserIds(guild.id);

  let alreadySent = 0;
  const missing = [];
  for (const m of members) {
    if (alreadyInvited.has(m.id)) {
      alreadySent += 1;
    } else {
      missing.push(m);
    }
  }

  if (missing.length === 0) {
    return {
      ok: true,
      sent: 0,
      failed: 0,
      missingTotal: 0,
      alreadySent,
      totalHumans: members.length,
      fetchedAll,
      sentNames: [],
      failedNames: [],
    };
  }

  let sent = 0;
  let failed = 0;
  const sentNames = [];
  const failedNames = [];

  for (let i = 0; i < missing.length; i++) {
    const member = missing[i];
    const displayName = member.displayName || member.user?.username || member.id;
    let res;
    if (typeof sendFn === 'function') {
      res = await sendFn(member, waConfig);
      if (res?.ok) {
        db.markWhatsappInviteSent({
          guildId: guild.id,
          userId: member.id,
          username: displayName,
        });
      }
    } else {
      res = await sendWhatsappQrToMember({
        guild,
        member,
        db,
        waConfig,
        styleName: settings.style,
      });
    }

    if (res?.ok) {
      sent += 1;
      sentNames.push(displayName);
    } else {
      failed += 1;
      failedNames.push(displayName);
    }

    if (spacingMs > 0 && i < missing.length - 1) {
      await new Promise((r) => setTimeout(r, spacingMs));
    }
  }

  return {
    ok: true,
    sent,
    failed,
    missingTotal: missing.length,
    alreadySent,
    totalHumans: members.length,
    fetchedAll,
    sentNames,
    failedNames,
  };
}
