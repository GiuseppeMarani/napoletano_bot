import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { ALL_DISTRICTS_CHOICES } from '../data/robrunData.js';
import { buildSosMessagePayload } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('sos')
  .setDescription('Lancia un allarme raid SOS immediato al clan NAPL')
  .addStringOption((opt) =>
    opt
      .setName('distretto')
      .setDescription('Distretto in cui si trova la base sotto attacco')
      .setRequired(true)
      .addChoices(...ALL_DISTRICTS_CHOICES.map((d) => ({ name: d, value: d }))),
  )
  .addStringOption((opt) =>
    opt.setName('plot').setDescription('Numero plot, villa o riferimento rapido').setMaxLength(100),
  )
  .addStringOption((opt) =>
    opt.setName('dettagli').setDescription('Quanti nemici, equipaggiamento, pannello colpito...').setMaxLength(400),
  );

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const district = interaction.options.getString('distretto', true);
  const plot = interaction.options.getString('plot');
  const details = interaction.options.getString('dettagli');

  let targetChannel = interaction.channel;
  let routedElsewhere = false;

  if (settings.sos_channel_id && settings.sos_channel_id !== interaction.channelId) {
    try {
      const fetched = await interaction.client.channels.fetch(settings.sos_channel_id);
      if (fetched && fetched.isTextBased() && typeof fetched.send === 'function') {
        targetChannel = fetched;
        routedElsewhere = true;
      }
    } catch {
      targetChannel = interaction.channel;
    }
  }

  const alert = db.createSosAlert({
    guildId: interaction.guildId,
    channelId: targetChannel.id,
    authorId: interaction.user.id,
    district,
    plot,
    details,
  });

  const payload = buildSosMessagePayload(alert, settings.style, settings.clan_role_id);

  if (routedElsewhere) {
    const sent = await targetChannel.send(payload);
    db.setSosMessageId(alert.id, sent.id);
    await interaction.reply({
      content: `🚨 Allarme SOS inviato subito in <#${targetChannel.id}>!`,
      flags: MessageFlags.Ephemeral,
    });
  } else {
    const replyMsg = await interaction.reply({ ...payload, withResponse: true });
    const msgId = replyMsg?.resource?.message?.id;
    if (msgId) {
      db.setSosMessageId(alert.id, msgId);
    }
  }
}
