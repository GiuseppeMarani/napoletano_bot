import { SlashCommandBuilder } from 'discord.js';
import { notifyClanMembersByDm } from '../services/dmService.js';
import { buildEventMessagePayload } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('party')
  .setDescription('Crea un party rapido da 3 giocatori (limite di ROB RUN)')
  .addStringOption((opt) =>
    opt
      .setName('attivita')
      .setDescription('Es. Rapina Banca, Grand Hotel, Farm Looty Bay, Difesa Base')
      .setRequired(true)
      .setMaxLength(100),
  )
  .addStringOption((opt) =>
    opt.setName('orario').setDescription('Es. Subito, 21:30, Tra 15 minuti').setMaxLength(60),
  )
  .addBooleanOption((opt) =>
    opt.setName('notifica_dm').setDescription('Avvisa anche in privato i membri del clan (default: True)'),
  );

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const activity = interaction.options.getString('attivita', true);
  const scheduled = interaction.options.getString('orario');
  const notifyDm = interaction.options.getBoolean('notifica_dm') ?? true;

  const event = db.createEvent({
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    creatorId: interaction.user.id,
    type: 'party',
    title: activity,
    target: activity,
    maxSlots: 3,
    scheduledText: scheduled || 'Subito',
    autoJoinCreator: true,
  });

  const payload = buildEventMessagePayload(event, settings.style);
  const replyMsg = await interaction.reply({ ...payload, withResponse: true });
  const msgId = replyMsg?.resource?.message?.id;
  if (msgId) {
    db.setEventMessageId(event.id, msgId);
  }

  if (notifyDm) {
    void notifyClanMembersByDm({
      guild: interaction.guild,
      db,
      excludeUserId: interaction.user.id,
      content: `🎯 **Nuovo Party da 3 — ${activity}** (${scheduled || 'Subito'})\nUnisciti in <#${interaction.channelId}>!`,
    }).catch(() => {});
  }
}
