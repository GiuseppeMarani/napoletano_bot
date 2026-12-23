import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { getStyle, STYLES, WEEKDAYS_IT } from '../data/robrunData.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Configura canali, wipe, regione e stile del bot NAPL')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) =>
    sub.setName('mostra').setDescription('Mostra la configurazione attuale del server'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('canali')
      .setDescription('Imposta i canali automatici e il ruolo clan da taggare')
      .addChannelOption((opt) =>
        opt
          .setName('notifiche')
          .setDescription('Canale per alert Sit-Down e Wipe')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addChannelOption((opt) =>
        opt
          .setName('sos')
          .setDescription('Canale dedicato agli allarmi raid SOS base')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addChannelOption((opt) =>
        opt
          .setName('patch')
          .setDescription('Canale per le Patch Notes automatiche da Steam')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addRoleOption((opt) =>
        opt.setName('ruolo_clan').setDescription('Ruolo Discord dei membri NAPL da pingare'),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('wipe')
      .setDescription('Imposta il giorno/ora UTC del wipe settimanale del vostro server')
      .addIntegerOption((opt) =>
        opt
          .setName('giorno')
          .setDescription('Giorno del wipe settimanale (in UTC)')
          .setRequired(true)
          .addChoices(
            { name: 'Domenica', value: 0 },
            { name: 'Lunedì', value: 1 },
            { name: 'Martedì', value: 2 },
            { name: 'Mercoledì', value: 3 },
            { name: 'Giovedì', value: 4 },
            { name: 'Venerdì', value: 5 },
            { name: 'Sabato', value: 6 },
          ),
      )
      .addIntegerOption((opt) =>
        opt
          .setName('ora_utc')
          .setDescription('Ora del wipe in UTC (0-23)')
          .setRequired(true)
          .setMinValue(0)
          .setMaxValue(23),
      )
      .addIntegerOption((opt) =>
        opt
          .setName('minuto_utc')
          .setDescription('Minuto del wipe (0-59, default 0)')
          .setMinValue(0)
          .setMaxValue(59),
      )
      .addStringOption((opt) =>
        opt.setName('server').setDescription('Nome del server/stato ROB RUN (es. EU-12)').setMaxLength(60),
      )
      .addStringOption((opt) =>
        opt
          .setName('regione')
          .setDescription('Regione del server per i timer Sit-Down distretti')
          .addChoices({ name: 'EU (07:00 UTC)', value: 'EU' }, { name: 'NA (15:00 UTC)', value: 'NA' }),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('stile')
      .setDescription('Scegli la personalità dei messaggi del bot')
      .addStringOption((opt) =>
        opt
          .setName('modalita')
          .setDescription('Stile linguistico dei messaggi')
          .setRequired(true)
          .addChoices(
            { name: 'Napoletano NAPL (divertente + tecnico)', value: 'napoletano' },
            { name: 'Italiano Serio / Tecnico', value: 'serio' },
          ),
      ),
  );

function formatSettingsEmbed(settings) {
  const styleInfo = getStyle(settings.style);
  const wipeText = settings.wipe_weekday !== null && settings.wipe_hour_utc !== null
    ? `${WEEKDAYS_IT[settings.wipe_weekday]} alle ${String(settings.wipe_hour_utc).padStart(2, '0')}:${String(settings.wipe_minute_utc ?? 0).padStart(2, '0')} UTC`
    : '*Non impostato (usa `/setup wipe`)*';

  return createBaseEmbed(settings.style, COLORS.napl)
    .setTitle('⚙️ Configurazione Bot Clan NAPL')
    .addFields(
      { name: 'Server / Stato', value: settings.server_name || '*Non impostato*', inline: true },
      { name: 'Regione', value: settings.region || 'EU', inline: true },
      { name: 'Stile', value: styleInfo.label, inline: true },
      { name: 'Wipe settimanale', value: wipeText, inline: false },
      { name: 'Canale Notifiche (Sit-Down / Wipe)', value: settings.alerts_channel_id ? `<#${settings.alerts_channel_id}>` : '*Non impostato*', inline: true },
      { name: 'Canale SOS Raid', value: settings.sos_channel_id ? `<#${settings.sos_channel_id}>` : '*Canale corrente*', inline: true },
      { name: 'Canale Patch Notes Steam', value: settings.patch_channel_id ? `<#${settings.patch_channel_id}>` : '*Non impostato*', inline: true },
      { name: 'Ruolo Clan da pingare', value: settings.clan_role_id ? `<@&${settings.clan_role_id}>` : '*Nessun ruolo*', inline: true },
    );
}

export async function execute(interaction, { db }) {
  const guildId = interaction.guildId;
  const sub = interaction.options.getSubcommand();

  if (sub === 'mostra') {
    const settings = db.getGuildSettings(guildId);
    await interaction.reply({ embeds: [formatSettingsEmbed(settings)], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'canali') {
    const updates = {};
    const alerts = interaction.options.getChannel('notifiche');
    const sos = interaction.options.getChannel('sos');
    const patch = interaction.options.getChannel('patch');
    const role = interaction.options.getRole('ruolo_clan');

    if (alerts) updates.alerts_channel_id = alerts.id;
    if (sos) updates.sos_channel_id = sos.id;
    if (patch) updates.patch_channel_id = patch.id;
    if (role) updates.clan_role_id = role.id;

    if (Object.keys(updates).length === 0) {
      await interaction.reply({
        content: 'Specifica almeno un canale o un ruolo da salvare.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const updated = db.upsertGuildSettings(guildId, updates);
    await interaction.reply({
      content: '✅ Canali/ruolo aggiornati!',
      embeds: [formatSettingsEmbed(updated)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'wipe') {
    const updates = {
      wipe_weekday: interaction.options.getInteger('giorno', true),
      wipe_hour_utc: interaction.options.getInteger('ora_utc', true),
      wipe_minute_utc: interaction.options.getInteger('minuto_utc') ?? 0,
      last_wipe_alert_key: null,
    };
    const serverName = interaction.options.getString('server');
    const region = interaction.options.getString('regione');
    if (serverName) updates.server_name = serverName;
    if (region) updates.region = region;

    const updated = db.upsertGuildSettings(guildId, updates);
    await interaction.reply({
      content: '✅ Timer del Wipe settimanale salvato!',
      embeds: [formatSettingsEmbed(updated)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'stile') {
    const mode = interaction.options.getString('modalita', true);
    if (!STYLES[mode]) {
      await interaction.reply({ content: 'Stile non valido.', flags: MessageFlags.Ephemeral });
      return;
    }
    const updated = db.upsertGuildSettings(guildId, { style: mode });
    await interaction.reply({
      content: `✅ Stile cambiato in **${STYLES[mode].label}**.`,
      embeds: [formatSettingsEmbed(updated)],
      flags: MessageFlags.Ephemeral,
    });
  }
}
