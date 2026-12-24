import { SlashCommandBuilder } from 'discord.js';
import { answerQuestion } from '../services/knowledgeEngine.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('chiedi')
  .setDescription('Chiedi qualsiasi cosa su ROB RUN (ricerca incrociata su 2-3 siti affidabili)')
  .addStringOption((opt) =>
    opt
      .setName('domanda')
      .setDescription('Es. quanti decoder per una mansion, come funziona la prigione, elicotteri...')
      .setRequired(true)
      .setMaxLength(300),
  );

export async function execute(interaction, { db, config }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const query = interaction.options.getString('domanda', true);
  await interaction.deferReply();

  const result = await answerQuestion(query, {
    db,
    config,
    guildId: interaction.guildId,
    sessionKey: `text:${interaction.channelId}`,
  });

  const color = result.confidence === 'alta'
    ? COLORS.success
    : (result.confidence === 'media' ? COLORS.war : COLORS.sos);

  const embed = createBaseEmbed(settings.style, color)
    .setTitle(`🧠 ${truncate(result.title, 200)}`)
    .setDescription(truncate(result.answerText, 3600))
    .addFields(
      { name: 'Affidabilità', value: result.confidenceLabel, inline: true },
      {
        name: 'Origine',
        value: result.sourceType === 'local'
          ? 'Risposta immediata (DB locale)'
          : `Ricerca incrociata web${result.usedLlm ? ' + sintesi AI' : ''}`,
        inline: true,
      },
    );

  if (result.sources?.length > 0) {
    embed.addFields({
      name: `Fonti consultate (${result.sources.length})`,
      value: truncate(
        result.sources.map((s) => `• [${truncate(s.title, 70)}](${s.url}) (\`${s.domain}\`)`).join('\n'),
        1024,
      ),
      inline: false,
    });
  }

  await interaction.editReply({ embeds: [embed] });
}
