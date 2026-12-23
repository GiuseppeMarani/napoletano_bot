import { SlashCommandBuilder } from 'discord.js';
import { LINKS } from '../data/robrunData.js';
import { fetchPatchNotes, fetchPlayerCount } from '../services/steamService.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('stato')
  .setDescription('Mostra giocatori online su Steam e ultime patch notes ufficiali di ROB RUN');

export async function execute(interaction, { db, config }) {
  const settings = db.getGuildSettings(interaction.guildId);
  await interaction.deferReply();

  const [playersResult, newsResult] = await Promise.allSettled([
    fetchPlayerCount(config.steamAppId),
    fetchPatchNotes(config.steamAppId, 3),
  ]);

  const embed = createBaseEmbed(settings.style, COLORS.napl)
    .setTitle('📊 Stato Live — ROB RUN (Steam)')
    .setURL(LINKS.steam);

  if (playersResult.status === 'fulfilled') {
    const formatted = new Intl.NumberFormat('it-IT').format(playersResult.value);
    embed.addFields({ name: '👥 Giocatori online ora', value: `**${formatted}**`, inline: true });
  } else {
    embed.addFields({ name: '👥 Giocatori online ora', value: '*Al momento non disponibile.*', inline: true });
  }

  embed.addFields({
    name: '🔗 Link rapidi',
    value: `[Steam](${LINKS.steam}) • [robrun.info](${LINKS.robrunInfo}) • [MetaForge](${LINKS.metaforge})`,
    inline: true,
  });

  if (newsResult.status === 'fulfilled' && newsResult.value.length > 0) {
    const newsLines = newsResult.value.map(
      (n) => `• **[${truncate(n.title, 80)}](${n.url})** (<t:${n.dateUnix}:R>)\n${truncate(n.summary || 'Apri per i dettagli.', 160)}`,
    );
    embed.addFields({ name: '📰 Ultime Patch Notes / News', value: truncate(newsLines.join('\n\n'), 1024), inline: false });
  } else {
    embed.addFields({ name: '📰 Ultime Patch Notes / News', value: '*Impossibile recuperare le news da Steam in questo momento.*', inline: false });
  }

  await interaction.editReply({ embeds: [embed] });
}
