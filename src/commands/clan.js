import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { ALL_DISTRICTS_CHOICES, CLAN_RANKS } from '../data/robrunData.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

const RANK_EMOJI = {
  Leader: '👑',
  Officer: '⭐',
  Fighter: '⚔️',
  Recruit: '🆕',
};

export const data = new SlashCommandBuilder()
  .setName('clan')
  .setDescription('Gestione schede e roster dei membri del clan NAPL')
  .addSubcommand((sub) =>
    sub
      .setName('registra')
      .setDescription('Registra o aggiorna la tua scheda membro nel clan NAPL')
      .addStringOption((opt) =>
        opt.setName('ign').setDescription('Il tuo nickname esatto in-game').setRequired(true).setMaxLength(40),
      )
      .addStringOption((opt) =>
        opt
          .setName('rango')
          .setDescription('Il tuo rango nel clan')
          .addChoices(...CLAN_RANKS.map((r) => ({ name: r, value: r }))),
      )
      .addIntegerOption((opt) =>
        opt.setName('anni_prigione').setDescription('Anni di prigione totali (Jail Time)').setMinValue(0).setMaxValue(10000),
      )
      .addStringOption((opt) =>
        opt
          .setName('distretto')
          .setDescription('Distretto dove hai la base/plot')
          .addChoices(...ALL_DISTRICTS_CHOICES.map((d) => ({ name: d, value: d }))),
      )
      .addStringOption((opt) =>
        opt.setName('plot').setDescription('Posizione/numero plot o note sulla base').setMaxLength(80),
      )
      .addStringOption((opt) =>
        opt.setName('note').setDescription('Specialità (es. pilota, raid, polizia, farm)').setMaxLength(160),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('profilo')
      .setDescription('Visualizza la scheda clan di un membro')
      .addUserOption((opt) => opt.setName('utente').setDescription('Membro da controllare (default: tu)')),
  )
  .addSubcommand((sub) =>
    sub
      .setName('roster')
      .setDescription('Mostra la lista dei membri registrati nel clan NAPL')
      .addStringOption((opt) =>
        opt
          .setName('rango')
          .setDescription('Filtra per rango')
          .addChoices(...CLAN_RANKS.map((r) => ({ name: r, value: r }))),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('rimuovi')
      .setDescription('Rimuovi la tua scheda (o quella di un altro membro se admin)')
      .addUserOption((opt) => opt.setName('utente').setDescription('Utente da rimuovere (default: tu)')),
  );

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const sub = interaction.options.getSubcommand();

  if (sub === 'registra') {
    const existing = db.getMember(interaction.guildId, interaction.user.id);
    const ign = interaction.options.getString('ign', true);
    const rank = interaction.options.getString('rango') ?? existing?.rank ?? 'Recruit';
    const jailYears = interaction.options.getInteger('anni_prigione') ?? existing?.jail_years ?? 0;
    const district = interaction.options.getString('distretto') ?? existing?.district ?? null;
    const plotInfo = interaction.options.getString('plot') ?? existing?.plot_info ?? null;
    const notes = interaction.options.getString('note') ?? existing?.notes ?? null;

    const member = db.upsertMember({
      guildId: interaction.guildId,
      userId: interaction.user.id,
      ign,
      rank,
      jailYears,
      district,
      plotInfo,
      notes,
    });

    const embed = createBaseEmbed(settings.style, COLORS.success)
      .setTitle(`✅ Scheda NAPL aggiornata — ${member.ign}`)
      .addFields(
        { name: 'Discord', value: `<@${member.user_id}>`, inline: true },
        { name: 'Rango', value: `${RANK_EMOJI[member.rank] ?? ''} ${member.rank}`, inline: true },
        { name: 'Anni di prigione', value: `${member.jail_years} anni`, inline: true },
        { name: 'Distretto', value: member.district || '*Non indicato*', inline: true },
        { name: 'Plot / Base', value: member.plot_info || '*Non indicato*', inline: true },
        { name: 'Note', value: truncate(member.notes || '*Nessuna nota*', 256), inline: false },
      );

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'profilo') {
    const target = interaction.options.getUser('utente') ?? interaction.user;
    const member = db.getMember(interaction.guildId, target.id);
    if (!member) {
      await interaction.reply({
        content: `<@${target.id}> non è ancora registrato. Usa \`/clan registra\` per creare la scheda!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle(`${RANK_EMOJI[member.rank] ?? '👤'} ${member.ign}`)
      .setThumbnail(target.displayAvatarURL())
      .addFields(
        { name: 'Discord', value: `<@${member.user_id}>`, inline: true },
        { name: 'Rango', value: member.rank, inline: true },
        { name: 'Anni di prigione', value: `${member.jail_years} anni`, inline: true },
        { name: 'Distretto', value: member.district || '*Non indicato*', inline: true },
        { name: 'Plot / Base', value: member.plot_info || '*Non indicato*', inline: true },
        { name: 'Note', value: truncate(member.notes || '*Nessuna nota*', 512), inline: false },
      );

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'roster') {
    const rankFilter = interaction.options.getString('rango');
    const members = db.listMembers(interaction.guildId, rankFilter);
    if (members.length === 0) {
      await interaction.reply({
        content: rankFilter
          ? `Nessun membro registrato con rango **${rankFilter}**.`
          : 'Nessun membro ancora registrato nel clan NAPL. Iniziate con `/clan registra`!',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const lines = members.slice(0, 30).map((m) => {
      const loc = m.district ? ` • ${m.district}${m.plot_info ? ` (${m.plot_info})` : ''}` : '';
      return `${RANK_EMOJI[m.rank] ?? '•'} **${m.ign}** (<@${m.user_id}>) — \`${m.rank}\` • ${m.jail_years}y${loc}`;
    });

    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle(`📋 Roster Clan NAPL${rankFilter ? ` — ${rankFilter}` : ''} (${members.length})`)
      .setDescription(truncate(lines.join('\n'), 4000));

    if (members.length > 30) {
      embed.addFields({ name: 'Nota', value: `Mostrati i primi 30 di ${members.length} membri registrati.` });
    }

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'rimuovi') {
    const target = interaction.options.getUser('utente') ?? interaction.user;
    const isManager = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (target.id !== interaction.user.id && !isManager) {
      await interaction.reply({
        content: 'Puoi rimuovere solo la tua scheda, a meno che tu non abbia il permesso Gestisci Server.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const removed = db.removeMember(interaction.guildId, target.id);
    await interaction.reply({
      content: removed
        ? `✅ Scheda di <@${target.id}> rimossa dal roster NAPL.`
        : `ℹ️ Nessuna scheda trovata per <@${target.id}>.`,
      flags: MessageFlags.Ephemeral,
    });
  }
}
