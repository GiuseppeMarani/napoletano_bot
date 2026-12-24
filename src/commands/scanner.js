import { SlashCommandBuilder } from 'discord.js';
import { scanGameScreenshot } from '../services/visionScannerService.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('scanner')
  .setDescription('Scansiona uno screenshot di ROB RUN (pannello fusibili o zaino loot) con Vision AI')
  .addAttachmentOption((opt) =>
    opt.setName('immagine').setDescription('Screenshot del pannello fusibili o dello zaino').setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('modalita')
      .setDescription('Tipo di analisi')
      .addChoices(
        { name: 'Auto (rileva da solo)', value: 'auto' },
        { name: 'Pannello fusibili → conto decoder', value: 'fusibili' },
        { name: 'Zaino loot → $/slot (tieni/butta)', value: 'zaino' },
      ),
  );

export async function execute(interaction, { db, config }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const attachment = interaction.options.getAttachment('immagine', true);
  const mode = interaction.options.getString('modalita') || 'auto';

  await interaction.deferReply();

  try {
    const result = await scanGameScreenshot({
      imageUrl: attachment.url,
      mode,
      config,
    });
    const color = result.kind === 'fuses' ? COLORS.war : (result.kind === 'loot' ? COLORS.success : COLORS.info);
    const embed = createBaseEmbed(settings.style, color)
      .setTitle(result.title)
      .setDescription(truncate(result.description, 3500))
      .setThumbnail(attachment.url);

    await interaction.editReply({ embeds: [embed] });
  } catch (err) {
    await interaction.editReply({
      content: `❌ Errore scanner screenshot: ${err.message}`,
    });
  }
}
