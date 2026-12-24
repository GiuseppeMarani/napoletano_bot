import { SlashCommandBuilder } from 'discord.js';
import { notifyClanMembersByDm } from '../services/dmService.js';
import { buildEventMessagePayload } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('guerra')
  .setDescription('Crea il roster per una guerra clan o Sit-Down (3v3, 6v6, 12v12)')
  .addStringOption((opt) =>
    opt
      .setName('formato')
      .setDescription('Numero di titolari richiesti per lo scontro')
      .setRequired(true)
      .addChoices(
        { name: '3v3 (3 titolari)', value: '3' },
        { name: '6v6 (6 titolari)', value: '6' },
        { name: '12v12 (12 titolari - Highlands)', value: '12' },
      ),
  )
  .addStringOption((opt) =>
    opt
      .setName('obiettivo')
      .setDescription('Distretto o business (es. Highlands, Fallrock, Bank Business)')
      .setRequired(true)
      .setMaxLength(100),
  )
  .addStringOption((opt) =>
    opt.setName('orario').setDescription('Es. Stasera 21:00, Domani 09:00 UTC').setMaxLength(60),
  )
  .addBooleanOption((opt) =>
    opt.setName('notifica_dm').setDescription('Invia anche un messaggio privato ai membri del clan (default: True)'),
  );

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const maxSlots = Number.parseInt(interaction.options.getString('formato', true), 10);
  const target = interaction.options.getString('obiettivo', true);
  const scheduled = interaction.options.getString('orario');
  const notifyDm = interaction.options.getBoolean('notifica_dm') ?? true;

  const event = db.createEvent({
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    creatorId: interaction.user.id,
    type: 'war',
    title: `${maxSlots}v${maxSlots} — ${target}`,
    target,
    maxSlots,
    scheduledText: scheduled || 'Da confermare',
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
      content: `⚔️ **CLAN WAR ${maxSlots}v${maxSlots} — ${target}** (${scheduled || 'Da confermare'})\nIscriviti in <#${interaction.channelId}>!`,
    }).catch(() => {});
  }
}
