import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { BUILDINGS } from '../data/robrunData.js';
import { calculateRaid } from '../services/raidCalculator.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('raid')
  .setDescription('Calcola Decoder e tempo necessario per raidare una struttura')
  .addStringOption((opt) =>
    opt
      .setName('struttura')
      .setDescription('Struttura o recinzione da hackerare')
      .setRequired(true)
      .addChoices(
        ...BUILDINGS.map((b) => ({
          name: b.hackable
            ? `${b.name} (base ${b.baseDefense}, ${b.fuseSlots} slot)`
            : `${b.name} (non hackerabile)`,
          value: b.id,
        })),
      ),
  )
  .addStringOption((opt) =>
    opt
      .setName('preset')
      .setDescription('Configurazione rapida dei fusibili (sovrascrive i conteggi manuali)')
      .addChoices(
        { name: 'Vuota (0 fusibili)', value: 'empty' },
        { name: 'Full Legendary (+5 per slot)', value: 'max_legendary' },
        { name: 'Full Exotic (+20 per slot)', value: 'max_exotic' },
      ),
  )
  .addIntegerOption((opt) =>
    opt.setName('fusibili_verdi').setDescription('Fusibili Uncommon (+1)').setMinValue(0).setMaxValue(42),
  )
  .addIntegerOption((opt) =>
    opt.setName('fusibili_viola').setDescription('Fusibili Epic (+3)').setMinValue(0).setMaxValue(42),
  )
  .addIntegerOption((opt) =>
    opt.setName('fusibili_oro').setDescription('Fusibili Legendary (+5)').setMinValue(0).setMaxValue(42),
  )
  .addIntegerOption((opt) =>
    opt.setName('fusibili_rossi').setDescription('Fusibili Exotic (+20, solo loot)').setMinValue(0).setMaxValue(42),
  );

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const buildingId = interaction.options.getString('struttura', true);
  const preset = interaction.options.getString('preset');
  const uncommon = interaction.options.getInteger('fusibili_verdi') ?? 0;
  const epic = interaction.options.getInteger('fusibili_viola') ?? 0;
  const legendary = interaction.options.getInteger('fusibili_oro') ?? 0;
  const exotic = interaction.options.getInteger('fusibili_rossi') ?? 0;

  let result;
  try {
    result = calculateRaid({ buildingId, uncommon, epic, legendary, exotic, preset });
  } catch (err) {
    await interaction.reply({ content: `❌ ${err.message}`, flags: MessageFlags.Ephemeral });
    return;
  }

  if (!result.hackable) {
    const embed = createBaseEmbed(settings.style, COLORS.muted)
      .setTitle(`🧱 ${result.building.name} (${result.building.labelIt})`)
      .setDescription('Questa struttura **non ha un pannello hackerabile** e non può essere raidata con i Decoder.');
    await interaction.reply({ embeds: [embed] });
    return;
  }

  const f = result.fuses;
  const fuseSummary = f.totalCount === 0
    ? 'Nessun fusibile (difesa base)'
    : `🟢 ${f.uncommon} • 🟣 ${f.epic} • 🟡 ${f.legendary} • 🔴 ${f.exotic} (**${f.totalCount}/${result.building.fuseSlots} slot**, +${f.bonusDefense} dif.)`;

  const embed = createBaseEmbed(settings.style, COLORS.war)
    .setTitle(`💣 Calcolatore Raid — ${result.building.name}`)
    .setDescription(`**${result.building.labelIt}** • Difesa base: **${result.building.baseDefense}** • Slot fusibili: **${result.building.fuseSlots}**`)
    .addFields(
      { name: 'Fusibili inseriti', value: fuseSummary, inline: false },
      { name: '🛡️ Difesa Totale', value: `**${result.totalDefense} punti**`, inline: true },
      { name: '⏱️ Tempo per Decoder', value: '**12 secondi**', inline: true },
      {
        name: '🔓 Decoder Necessari (arrotondati per eccesso)',
        value: [
          `${result.decoders.uncommon.emoji} **Uncommon (1 pt):** \`${result.decoders.uncommon.count}\` decoder → **${result.decoders.uncommon.duration}**`,
          `${result.decoders.epic.emoji} **Epic (3 pt):** \`${result.decoders.epic.count}\` decoder → **${result.decoders.epic.duration}**`,
          `${result.decoders.legendary.emoji} **Legendary (5 pt):** \`${result.decoders.legendary.count}\` decoder → **${result.decoders.legendary.duration}**`,
        ].join('\n'),
        inline: false,
      },
      {
        name: '⚠️ Promemoria',
        value: '• Ogni pannello si hackera separatamente (il surplus non passa ad altre strutture).\n• I Decoder aprono solo i pannelli esterni: per casseforti/armadietti interni serve la **Master Key**.',
        inline: false,
      },
    );

  await interaction.reply({ embeds: [embed] });
}
