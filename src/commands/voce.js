import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getActiveSttProvider } from '../services/sttService.js';
import { DEFAULT_TTS_VOICE, ITALIAN_VOICES } from '../services/ttsService.js';
import { getVoiceStatus, joinGuildVoice, leaveGuildVoice, speakInGuild } from '../services/voiceService.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('voce')
  .setDescription('Gestisci il bot in chat vocale con wakeword "Napoletano" e voce neurale')
  .addSubcommand((sub) =>
    sub.setName('entra').setDescription('Fai entrare il bot nel tuo canale vocale in ascolto wakeword'),
  )
  .addSubcommand((sub) =>
    sub.setName('esci').setDescription('Fai uscire il bot dal canale vocale'),
  )
  .addSubcommand((sub) =>
    sub.setName('stato').setDescription('Mostra stato vocale, voce neurale, wakeword e provider STT'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('parla')
      .setDescription('Fai dire subito una frase al bot nel canale vocale (test voce neurale)')
      .addStringOption((opt) =>
        opt.setName('testo').setDescription('Frase da pronunciare in italiano').setRequired(true).setMaxLength(300),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('timbro')
      .setDescription('Scegli la voce neurale italiana del bot (Microsoft Edge Neural TTS)')
      .addStringOption((opt) =>
        opt
          .setName('voce')
          .setDescription('Timbro vocale italiano')
          .setRequired(true)
          .addChoices(
            ...Object.values(ITALIAN_VOICES).map((v) => ({ name: v.label, value: v.id })),
          ),
      ),
  );

export async function execute(interaction, { db, config }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const sub = interaction.options.getSubcommand();

  if (sub === 'entra') {
    const member = interaction.member;
    const voiceChannel = member?.voice?.channel;
    if (!voiceChannel) {
      await interaction.reply({
        content: 'Entra prima in un canale vocale, poi rilancia `/voce entra`!',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();
    try {
      const info = await joinGuildVoice({
        guild: interaction.guild,
        voiceChannel,
        textChannel: interaction.channel,
        db,
        config,
      });

      const voiceLabel = ITALIAN_VOICES[info.ttsVoice]?.label ?? info.ttsVoice;
      const sttText = info.sttProvider
        ? `🟢 Attivo (\`${info.sttProvider}\`)`
        : '🟡 Non configurato — imposta `GROQ_API_KEY` (gratis) o `GEMINI_API_KEY` nel `.env` per attivare il riconoscimento vocale della wakeword.';

      const embed = createBaseEmbed(settings.style, info.sttProvider ? COLORS.success : COLORS.war)
        .setTitle(`🎙️ Napoletano in vocale: ${info.channelName}`)
        .setDescription(
          `Pronuncia **"${info.wakeword}"** seguito dalla domanda (es. *"Napoletano, quanti decoder per una mansion?"*).\n` +
          'Per interrompermi mentre parlo di\' **"Napoletano stop"** (o *basta* / *zitto*).\n' +
          'Per cambiare timbro usa `/voce timbro`.',
        )
        .addFields(
          { name: 'Wakeword', value: `\`${info.wakeword}\``, inline: true },
          { name: 'Voce Neurale', value: voiceLabel, inline: true },
          { name: 'Riconoscimento vocale (STT)', value: sttText, inline: false },
        );

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      await interaction.editReply({
        content: `❌ ${err.message}\nControlla che il bot abbia i permessi **Connetti** e **Parla** nel canale vocale.`,
      });
    }
    return;
  }

  if (sub === 'esci') {
    const left = leaveGuildVoice(interaction.guildId);
    await interaction.reply({
      content: left ? '👋 Sono uscito dal canale vocale.' : 'ℹ️ Non sono collegato a nessun canale vocale.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'stato') {
    const status = getVoiceStatus(interaction.guildId);
    const activeProvider = getActiveSttProvider(config);
    const activeVoiceId = settings.tts_voice || config.ttsVoice || DEFAULT_TTS_VOICE;
    const activeVoiceLabel = ITALIAN_VOICES[activeVoiceId]?.label ?? activeVoiceId;

    const embed = createBaseEmbed(settings.style, status ? COLORS.success : COLORS.muted)
      .setTitle('🎙️ Stato Vocale — Napoletano')
      .addFields(
        { name: 'Stato connessione', value: status ? `🟢 In **${status.channelName}**` : '⚪ Non connesso', inline: true },
        { name: 'Wakeword', value: `\`${config.voiceWakeword}\``, inline: true },
        { name: 'Provider STT', value: activeProvider ? `\`${activeProvider}\`` : '*Non configurato*', inline: true },
        { name: 'Voce Neurale (TTS)', value: activeVoiceLabel, inline: false },
      );

    if (status?.lastActivity) {
      embed.addFields({ name: 'Ultima frase ascoltata', value: status.lastActivity, inline: false });
    }

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'parla') {
    const text = interaction.options.getString('testo', true);
    const ok = speakInGuild(interaction.guildId, text);
    if (!ok) {
      await interaction.reply({
        content: 'Non sono in nessun canale vocale. Usa prima `/voce entra`!',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.reply({ content: `🔊 Sto dicendo: "${text}"`, flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'timbro') {
    const voiceId = interaction.options.getString('voce', true);
    const selected = ITALIAN_VOICES[voiceId];
    if (!selected) {
      await interaction.reply({ content: 'Voce non valida.', flags: MessageFlags.Ephemeral });
      return;
    }

    db.upsertGuildSettings(interaction.guildId, { tts_voice: selected.id });
    const spoke = speakInGuild(
      interaction.guildId,
      'Ciao uagliò! Da adesso uso questa nuova voce neurale italiana.',
      selected.id,
    );

    await interaction.reply({
      content: `✅ Voce neurale salvata: **${selected.label}**${spoke ? ' (ti sto facendo subito un test audio in vocale!).' : '.'}`,
      flags: MessageFlags.Ephemeral,
    });
  }
}
