import { SlashCommandBuilder } from 'discord.js';
import {
  formatRomeDateTime,
  getBusinessSitDownStatus,
  getNextDistrictSitDown,
  getNextWipe,
  toDiscordTimestamp,
} from '../services/scheduleService.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('timer')
  .setDescription('Mostra countdown live per Wipe settimanale e Sit-Down (Business e Distretti)');

export async function execute(interaction, { db, config }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const now = new Date();
  const business = getBusinessSitDownStatus(now);
  const district = getNextDistrictSitDown(settings.region, now);
  const wipe = getNextWipe(settings.wipe_weekday, settings.wipe_hour_utc, settings.wipe_minute_utc, now);

  const wipeValue = wipe
    ? `${toDiscordTimestamp(wipe.date, 'R')} — **${formatRomeDateTime(wipe.date, config.timezone)}** (ora italiana)\nServer: **${settings.server_name || 'Non specificato'}**`
    : '*Wipe non ancora configurato. Un admin può impostarlo con `/setup wipe`.*';

  const businessValue = business.isActive
    ? `🟢 **ATTIVO ADESSO!** Chiude ${toDiscordTimestamp(business.activeEnd, 'R')} (${formatRomeDateTime(business.activeEnd, config.timezone)})\nProssimo: ${toDiscordTimestamp(business.nextStart, 'R')} (${formatRomeDateTime(business.nextStart, config.timezone)})`
    : `🔴 Chiuso • Prossima apertura ${toDiscordTimestamp(business.nextStart, 'R')} (**${formatRomeDateTime(business.nextStart, config.timezone)}** ora italiana)`;

  const districtValue = `Regione **${district.region}** • Prossima apertura ${toDiscordTimestamp(district.date, 'R')} (**${formatRomeDateTime(district.date, config.timezone)}** ora italiana)`;

  const embed = createBaseEmbed(settings.style, COLORS.napl)
    .setTitle('⏰ Timer Live — ROB RUN (Ora Italiana)')
    .addFields(
      { name: '🚨 Wipe Settimanale (Federal Raid)', value: wipeValue, inline: false },
      { name: '🏢 Sit-Down Business (Looty Bay — ogni 4h)', value: businessValue, inline: false },
      { name: '🗺️ Sit-Down Distretti (Giornaliero)', value: districtValue, inline: false },
      {
        name: 'ℹ️ Orari fissi UTC di riferimento',
        value: '• Business: `01:00, 05:00, 09:00, 13:00, 17:00, 21:00 UTC` (durata ~2h 30m)\n• Distretti: `07:00 UTC` (EU) / `15:00 UTC` (NA)',
        inline: false,
      },
    );

  await interaction.reply({ embeds: [embed] });
}
