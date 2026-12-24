import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { notifyClanMembersByDm, sendDirectMessage } from '../services/dmService.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('dm')
  .setDescription('Invia messaggi privati (DM) a un giocatore o a tutto il clan NAPL')
  .addSubcommand((sub) =>
    sub
      .setName('utente')
      .setDescription('Manda un messaggio privato a un membro specifico')
      .addUserOption((opt) => opt.setName('chi').setDescription('Giocatore destinatario').setRequired(true))
      .addStringOption((opt) => opt.setName('messaggio').setDescription('Testo del messaggio').setRequired(true).setMaxLength(1500)),
  )
  .addSubcommand((sub) =>
    sub
      .setName('clan')
      .setDescription('Avvisa in privato tutti i membri del clan (solo Officer/Admin)')
      .addStringOption((opt) => opt.setName('messaggio').setDescription('Annuncio da inviare in DM al clan').setRequired(true).setMaxLength(1500)),
  );

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const sub = interaction.options.getSubcommand();
  const message = interaction.options.getString('messaggio', true);

  if (sub === 'utente') {
    const targetUser = interaction.options.getUser('chi', true);
    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle(`📩 Messaggio dal clan NAPL (${interaction.guild.name})`)
      .setDescription(message)
      .addFields({ name: 'Inviato da', value: `${interaction.member?.displayName || interaction.user.username}`, inline: true });

    const res = await sendDirectMessage(targetUser, { embeds: [embed] });
    if (res.ok) {
      await interaction.reply({
        content: `✅ Messaggio privato inviato a <@${targetUser.id}>!`,
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await interaction.reply({
        content: `❌ Impossibile inviare il DM a <@${targetUser.id}>: ${res.error}`,
        flags: MessageFlags.Ephemeral,
      });
    }
    return;
  }

  if (
    !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) &&
    !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
  ) {
    await interaction.reply({
      content: '❌ Serve il permesso **Gestisci Server** o **Amministratore** per mandare DM a tutto il clan.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const embed = createBaseEmbed(settings.style, COLORS.war)
    .setTitle(`📣 Annuncio Clan NAPL — ${interaction.guild.name}`)
    .setDescription(message)
    .addFields({ name: 'Inviato da', value: `${interaction.member?.displayName || interaction.user.username}`, inline: true });

  const stats = await notifyClanMembersByDm({
    guild: interaction.guild,
    db,
    excludeUserId: interaction.user.id,
    embeds: [embed],
  });

  await interaction.editReply({
    content: `📩 DM clan inviati: **${stats.sent}/${stats.total}** riusciti (${stats.failed} non consegnati / DM chiusi).`,
  });
}
