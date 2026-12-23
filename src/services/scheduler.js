import { getStyle, LINKS } from '../data/robrunData.js';
import {
  formatRomeDateTime,
  getBusinessSitDownStatus,
  getNextDistrictSitDown,
  getNextWipe,
  toDiscordTimestamp,
} from './scheduleService.js';
import { fetchPatchNotes } from './steamService.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

const MINUTE_MS = 60 * 1000;

async function safeSendChannel(client, channelId, payload) {
  if (!channelId) return false;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
      return false;
    }
    await channel.send(payload);
    return true;
  } catch (err) {
    console.warn(`[scheduler] Impossibile inviare nel canale ${channelId}:`, err.message);
    return false;
  }
}

export function startScheduler(client, db, config) {
  let running = false;

  async function tick() {
    if (running) return;
    running = true;

    try {
      const guilds = db.listConfiguredGuilds();
      if (guilds.length === 0) return;

      const now = new Date();
      const needsPatch = guilds.some((g) => Boolean(g.patch_channel_id));
      let latestPatch = null;

      if (needsPatch) {
        try {
          const notes = await fetchPatchNotes(config.steamAppId, 1);
          latestPatch = notes[0] ?? null;
        } catch (err) {
          console.warn('[scheduler] Errore fetch patch notes Steam:', err.message);
        }
      }

      const business = getBusinessSitDownStatus(now);

      for (const settings of guilds) {
        const style = getStyle(settings.style);
        const roleMention = settings.clan_role_id ? `<@&${settings.clan_role_id}>` : '';
        const allowedMentions = settings.clan_role_id ? { roles: [settings.clan_role_id] } : { roles: [] };

        // 1. Steam patch notes check
        if (settings.patch_channel_id && latestPatch) {
          if (!settings.last_patch_gid) {
            // Seed silently on first run to avoid spamming old announcements
            db.upsertGuildSettings(settings.guild_id, { last_patch_gid: latestPatch.gid });
          } else if (settings.last_patch_gid !== latestPatch.gid) {
            const embed = createBaseEmbed(settings.style, COLORS.napl)
              .setTitle(`${style.patchAlertTitle}`)
              .setURL(latestPatch.url)
              .setDescription(
                `**${truncate(latestPatch.title, 200)}**\n\n${truncate(latestPatch.summary || 'Apri il link per le note complete.', 1200)}`,
              )
              .addFields(
                { name: 'Pubblicata', value: `<t:${latestPatch.dateUnix}:R>`, inline: true },
                { name: 'Autore', value: truncate(latestPatch.author, 100), inline: true },
                { name: 'Link', value: `[Leggi su Steam](${latestPatch.url}) • [Pagina Negozio](${LINKS.steam})`, inline: false },
              );

            const sent = await safeSendChannel(client, settings.patch_channel_id, {
              content: roleMention || undefined,
              embeds: [embed],
              allowedMentions,
            });
            if (sent) {
              db.upsertGuildSettings(settings.guild_id, { last_patch_gid: latestPatch.gid });
            }
          }
        }

        // 2. Sit-Down alerts (Business + District within 15 minutes before opening)
        if (settings.alerts_channel_id) {
          const district = getNextDistrictSitDown(settings.region, now);

          const dueAlerts = [];
          if (!business.isActive && business.msUntilNext > 0 && business.msUntilNext <= 15 * MINUTE_MS) {
            dueAlerts.push({
              key: business.alertKey,
              label: 'Sit-Down Business (Looty Bay)',
              date: business.nextStart,
              detail: '22 punti conquista in città. Finestra offerte: ~2h 30m.',
            });
          }
          if (district.msRemaining > 0 && district.msRemaining <= 15 * MINUTE_MS) {
            dueAlerts.push({
              key: district.alertKey,
              label: `Sit-Down Distretti (${district.region})`,
              date: district.date,
              detail: 'Finestra giornaliera per conquistare distretti e puntare a Highlands (Shadow Governor).',
            });
          }

          if (dueAlerts.length > 0) {
            const combinedKey = dueAlerts.map((a) => a.key).join('|');
            if (settings.last_sitdown_alert_key !== combinedKey) {
              const embed = createBaseEmbed(settings.style, COLORS.war)
                .setTitle(style.sitdownAlertTitle)
                .addFields(
                  dueAlerts.map((a) => ({
                    name: `⚔️ ${a.label}`,
                    value: `Apertura: ${toDiscordTimestamp(a.date, 'R')} (${formatRomeDateTime(a.date, config.timezone)} CET/CEST)\n${a.detail}`,
                  })),
                );

              const sent = await safeSendChannel(client, settings.alerts_channel_id, {
                content: roleMention || undefined,
                embeds: [embed],
                allowedMentions,
              });
              if (sent) {
                db.upsertGuildSettings(settings.guild_id, { last_sitdown_alert_key: combinedKey });
              }
            }
          }

          // 3. Weekly Wipe alert (within 60 minutes)
          const wipe = getNextWipe(settings.wipe_weekday, settings.wipe_hour_utc, settings.wipe_minute_utc, now);
          if (wipe && wipe.msRemaining > 0 && wipe.msRemaining <= 60 * MINUTE_MS) {
            if (settings.last_wipe_alert_key !== wipe.alertKey) {
              const embed = createBaseEmbed(settings.style, COLORS.sos)
                .setTitle(style.wipeAlertTitle)
                .setDescription(
                  `Il server **${settings.server_name || settings.region}** entra nel **Federal Raid** ${toDiscordTimestamp(wipe.date, 'R')} (${formatRomeDateTime(wipe.date, config.timezone)} ora italiana).\n\n` +
                  '• Riciclate tutto il denaro al **Laundering Desk** e depositate in banca.\n' +
                  '• Convertite o vendete il bottino residuo prima del reset.\n' +
                  '• Controllate gli **anni di prigione** (restano permanenti dopo il wipe).',
                );

              const sent = await safeSendChannel(client, settings.alerts_channel_id, {
                content: roleMention || undefined,
                embeds: [embed],
                allowedMentions,
              });
              if (sent) {
                db.upsertGuildSettings(settings.guild_id, { last_wipe_alert_key: wipe.alertKey });
              }
            }
          }
        }
      }
    } catch (err) {
      console.error('[scheduler] Errore imprevisto nel ciclo:', err);
    } finally {
      running = false;
    }
  }

  // Initial check shortly after startup, then on interval
  const kickoff = setTimeout(() => {
    void tick();
  }, 10_000);
  kickoff.unref?.();

  const interval = setInterval(() => {
    void tick();
  }, config.pollIntervalMs);
  interval.unref?.();

  return () => {
    clearTimeout(kickoff);
    clearInterval(interval);
  };
}
