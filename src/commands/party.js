import { SlashCommandBuilder } from 'discord.js';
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
  );

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const activity = interaction.options.getString('attivita', true);
  const scheduled = interaction.options.getString('orario');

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
}
