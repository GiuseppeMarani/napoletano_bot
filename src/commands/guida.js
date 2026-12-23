import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { ARMORS, GUIDES, HEISTS, LINKS, WEAPONS } from '../data/robrunData.js';
import { calculateJailTime } from '../services/raidCalculator.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('guida')
  .setDescription('Database e guide rapide su rapine, armi, armature, clan e prigione')
  .addSubcommand((sub) =>
    sub
      .setName('rapina')
      .setDescription('Requisiti, bottino e consigli per una rapina a Looty Bay')
      .addStringOption((opt) =>
        opt
          .setName('luogo')
          .setDescription('Scegli la rapina')
          .setRequired(true)
          .addChoices(
            { name: 'Looty Bay Bank (Downtown)', value: 'bank' },
            { name: 'Grand Hotel (Sunny Beach)', value: 'grand_hotel' },
            { name: 'Art Gallery (Palmside)', value: 'art_gallery' },
            { name: 'Gioiellerie & Negozi', value: 'jewelry' },
          ),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('armi')
      .setDescription('Elenco armi principali per categoria')
      .addStringOption((opt) =>
        opt
          .setName('categoria')
          .setDescription('Filtra per categoria')
          .addChoices(
            { name: 'Tutte', value: 'tutte' },
            { name: 'Pistole', value: 'pistole' },
            { name: 'SMG', value: 'smg' },
            { name: 'Fucili & DMR', value: 'fucili' },
            { name: 'Pesanti & Altro', value: 'pesanti' },
          ),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('armature').setDescription('Lista armature, segmenti e riparazione con Steel Plates'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('argomento')
      .setDescription('Guide sulle meccaniche principali di ROB RUN')
      .addStringOption((opt) =>
        opt
          .setName('tema')
          .setDescription('Scegli l\'argomento')
          .setRequired(true)
          .addChoices(
            { name: 'Clan, Sit-Down & Shadow Governor', value: 'clans' },
            { name: 'Economia, Riciclaggio & Collezioni', value: 'economy' },
            { name: 'Polizia, Wanted Level & Tangenti', value: 'police' },
            { name: 'Wipe (Federal Raid) & Prigione', value: 'prison' },
            { name: 'Albero di Lenny (Trade Laptop)', value: 'lenny' },
            { name: 'Mappa, Distretti & Link Utili', value: 'map' },
          ),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('prigione')
      .setDescription('Calcola gli anni di prigione stimati dal valore sequestrato')
      .addIntegerOption((opt) =>
        opt
          .setName('soldi')
          .setDescription('Valore in dollari sequestrati dai Federali (es. 5000000)')
          .setRequired(true)
          .setMinValue(0),
      ),
  );

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const sub = interaction.options.getSubcommand();

  if (sub === 'rapina') {
    const heist = HEISTS[interaction.options.getString('luogo', true)];
    const embed = createBaseEmbed(settings.style, COLORS.war)
      .setTitle(`${heist.emoji} Guida Rapina — ${heist.name}`)
      .addFields(
        { name: '📍 Posizione', value: heist.location, inline: false },
        { name: '🧰 Strumenti / Keycard richiesti', value: heist.requirements.map((r) => `• ${r}`).join('\n'), inline: false },
        { name: '💰 Bottino principale', value: heist.loot, inline: false },
        { name: '⚠️ Ostacoli', value: heist.obstacles, inline: false },
        { name: '💡 Consiglio NAPL', value: heist.tips, inline: false },
        { name: '🗺️ Mappe interattive', value: `[robrun.info](${LINKS.robrunInfo}) • [MetaForge](${LINKS.metaforge})`, inline: false },
      );

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'armi') {
    const cat = interaction.options.getString('categoria') ?? 'tutte';
    const filtered = cat === 'tutte' ? WEAPONS : WEAPONS.filter((w) => w.category === cat);

    const grouped = new Map();
    for (const w of filtered) {
      if (!grouped.has(w.categoryLabel)) grouped.set(w.categoryLabel, []);
      grouped.get(w.categoryLabel).push(`• **${w.name}** (\`${w.rarity}\`) — ${w.notes}`);
    }

    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle('🔫 Arsenale Principale — ROB RUN')
      .setDescription('Le armi principali progrediscono in tier (Mk1–Mk3) tramite l\'albero di Lenny.');

    for (const [label, items] of grouped.entries()) {
      embed.addFields({ name: label, value: items.join('\n'), inline: false });
    }

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'armature') {
    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle('🛡️ Armature — ROB RUN')
      .setDescription('Le armature **non si riparano** una volta rotte, ma possono essere ripristinate in campo usando **Steel Plates**.')
      .addFields(
        ARMORS.map((a) => ({
          name: `${a.name} (${a.rarity})`,
          value: `Protezione: **${a.segments}**\n${a.notes}`,
          inline: false,
        })),
      );

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'argomento') {
    const topic = GUIDES[interaction.options.getString('tema', true)];
    const embed = createBaseEmbed(settings.style, topic.color)
      .setTitle(`📘 ${topic.title}`)
      .setDescription(topic.description)
      .addFields(topic.fields);

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'prigione') {
    const dollars = interaction.options.getInteger('soldi', true);
    let calc;
    try {
      calc = calculateJailTime(dollars);
    } catch (err) {
      await interaction.reply({ content: `❌ ${err.message}`, flags: MessageFlags.Ephemeral });
      return;
    }

    const formattedDollars = new Intl.NumberFormat('it-IT').format(calc.dollars);
    const missingFormatted = new Intl.NumberFormat('it-IT').format(calc.nextYearMissing);

    const embed = createBaseEmbed(settings.style, COLORS.sos)
      .setTitle('⛓️ Calcolatore Anni di Prigione (Jail Time)')
      .addFields(
        { name: 'Valore sequestrato', value: `$${formattedDollars}`, inline: true },
        { name: 'Anni stimati', value: `**${calc.cappedYears} anni**${calc.isCapped ? ` (cap server/giorno raggiunto; grezzo: ${calc.rawYears})` : ''}`, inline: true },
        { name: 'Formula', value: '~1 anno ogni **$500.000** sequestrati (cap **40 anni** per server/giorno).', inline: false },
        {
          name: 'Prossimo anno',
          value: calc.isCapped
            ? 'Sei già oltre il cap di 40 anni per questo server/giorno.'
            : `Mancano **$${missingFormatted}** al prossimo anno di prigione.`,
          inline: false,
        },
      );

    await interaction.reply({ embeds: [embed] });
  }
}
