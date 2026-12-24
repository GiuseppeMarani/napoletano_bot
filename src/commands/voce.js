import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { getActiveSttProvider } from '../services/sttService.js';
import { DEFAULT_TTS_VOICE, ITALIAN_VOICES } from '../services/ttsService.js';
import { getGuildVoiceStatuses, joinGuildVoice, leaveVoiceChannel, speakInChannel } from '../services/voiceService.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('voce')
  .setDescription('Gestisci il bot in chat vocale (sessioni separate per canale)')
  .addSubcommand((sub) =>
    sub
      .setName('entra')
      .setDescription('Fai entrare il bot nel tuo canale vocale in ascolto wakeword "Napoletano"')
      .addBooleanOption((opt) =>
        opt
          .setName('sposta')
          .setDescription('Se tutti i worker sono occupati, sposta qui il bot più vecchio'),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('esci').setDescription('Fai uscire il bot dal tuo canale vocale'),
  )
  .addSubcommand((sub) =>
    sub.setName('stato').setDescription('Mostra tutte le sessioni vocali attive e i worker liberi'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('parla')
      .setDescription('Fai dire subito una frase al bot nel tuo canale vocale')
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
  )
  .addSubcommand((sub) =>
    sub
      .setName('auto')
      .setDescription('Attiva o disattiva ingresso/uscita automatica nei canali vocali (max 4)')
      .addBooleanOption((opt) =>
        opt
          .setName('attivo')
          .setDescription('True = entra da solo appena c\'è 1 persona, False = solo con /voce entra')
          .setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('saluto')
      .setDescription('Attiva o disattiva il saluto vocale appena il bot entra nel canale (default: disattivo)')
      .addBooleanOption((opt) =>
        opt
          .setName('attivo')
          .setDescription('True = saluta quando entra nel canale, False = entra in silenzio')
          .setRequired(true),
      ),
  );

export async function execute(interaction, { db, config }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const sub = interaction.options.getSubcommand();
  const callerVoiceChannel = interaction.member?.voice?.channel ?? null;

  if (sub === 'entra') {
    if (!callerVoiceChannel) {
      await interaction.reply({
        content: 'Entra prima in un canale vocale, poi rilancia `/voce entra`!',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const moveIfBusy = interaction.options.getBoolean('sposta') ?? false;
    await interaction.deferReply();
    try {
      const info = await joinGuildVoice({
        guildId: interaction.guildId,
        voiceChannelId: callerVoiceChannel.id,
        voiceChannelName: callerVoiceChannel.name,
        textChannel: interaction.channel,
        db,
        config,
        moveIfBusy,
      });

      const voiceLabel = ITALIAN_VOICES[info.ttsVoice]?.label ?? info.ttsVoice;
      const sttText = info.sttProvider === 'local'
        ? '🟢 Attivo (`local` — Whisper integrato, **0 chiavi API**; al primo avvio scarica il modello in `data/models`)'
        : info.sttProvider
          ? `🟢 Attivo (\`${info.sttProvider}\`)`
          : `🟡 Provider \`${config.sttProvider}\` non configurato — usa \`STT_PROVIDER=auto\` nel \`.env\`.`;

      const embed = createBaseEmbed(settings.style, info.sttProvider ? COLORS.success : COLORS.war)
        .setTitle(`🎙️ Napoletano in vocale: ${info.channelName}${info.alreadyActive ? ' (già attivo)' : ''}`)
        .setDescription(
          `Sessione **separata** per **${info.channelName}** gestita da \`${info.workerTag}\`.\n` +
          `Pronuncia **"${info.wakeword}"** + domanda. Per interrompere: **"${info.wakeword} stop"**.`,
        )
        .addFields(
          { name: 'Wakeword', value: `\`${info.wakeword}\``, inline: true },
          { name: 'Voce Neurale', value: voiceLabel, inline: true },
          { name: 'Worker', value: `\`${info.workerId}\``, inline: true },
          { name: 'Riconoscimento vocale (STT)', value: sttText, inline: false },
        );

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      await interaction.editReply({ content: `❌ ${err.message}` });
    }
    return;
  }

  if (sub === 'esci') {
    const res = leaveVoiceChannel({
      guildId: interaction.guildId,
      voiceChannelId: callerVoiceChannel?.id ?? null,
    });
    if (res.ok) {
      await interaction.reply({
        content: `👋 Sessione chiusa nel canale **${res.channelName}** (gli altri canali restano attivi).`,
        flags: MessageFlags.Ephemeral,
      });
    } else if (res.reason === 'multiple') {
      await interaction.reply({
        content: `Ci sono più sessioni attive (${res.sessions.join(', ')}). Entra nel canale che vuoi chiudere e rilancia \`/voce esci\`.`,
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await interaction.reply({
        content: 'ℹ️ Non c\'è nessuna sessione vocale attiva nel tuo canale.',
        flags: MessageFlags.Ephemeral,
      });
    }
    return;
  }

  if (sub === 'stato') {
    const { sessions, totalWorkers, freeWorkers } = getGuildVoiceStatuses(interaction.guildId);
    const activeProvider = getActiveSttProvider(config);
    const activeVoiceId = settings.tts_voice || config.ttsVoice || DEFAULT_TTS_VOICE;
    const activeVoiceLabel = ITALIAN_VOICES[activeVoiceId]?.label ?? activeVoiceId;

    const embed = createBaseEmbed(settings.style, sessions.length > 0 ? COLORS.success : COLORS.muted)
      .setTitle('🎙️ Stato Sessioni Vocali — Napoletano')
      .addFields(
        { name: 'Sessioni attive', value: `**${sessions.length}** / ${totalWorkers} worker`, inline: true },
        { name: 'Worker liberi', value: `**${freeWorkers}**`, inline: true },
        { name: 'Provider STT', value: activeProvider === 'local' ? '`local` (Whisper integrato)' : (activeProvider ? `\`${activeProvider}\`` : '*Non configurato*'), inline: true },
        { name: 'Auto-ingresso (max ' + (config.autoVoiceMaxChannels ?? 4) + ' canali)', value: settings.auto_voice === 0 ? '⚪ Disattivo (`/voce auto`)' : '🟢 Attivo (entra appena c\'è 1 persona)', inline: true },
        { name: 'Voce Neurale (TTS)', value: activeVoiceLabel, inline: false },
      );

    if (sessions.length > 0) {
      const list = sessions.map(
        (s) => `• **${s.channelName}** — \`${s.workerTag}\`${s.lastActivity ? ` (ultima: "${s.lastActivity.slice(0, 60)}")` : ''}`,
      );
      embed.addFields({ name: 'Canali connessi (sessioni separate)', value: list.join('\n'), inline: false });
    } else {
      embed.setDescription('Nessuna sessione vocale attiva in questo momento. Usa `/voce entra`.');
    }

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'parla') {
    const text = interaction.options.getString('testo', true);
    const ok = speakInChannel({
      guildId: interaction.guildId,
      voiceChannelId: callerVoiceChannel?.id ?? null,
      text,
    });
    if (!ok) {
      await interaction.reply({
        content: 'Non sono attivo nel tuo canale vocale. Usa prima `/voce entra`!',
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
    const spoke = speakInChannel({
      guildId: interaction.guildId,
      voiceChannelId: callerVoiceChannel?.id ?? null,
      text: 'Ciao uagliò! Da adesso uso questa nuova voce neurale italiana.',
      voiceName: selected.id,
    });

    await interaction.reply({
      content: `✅ Voce neurale salvata: **${selected.label}**${spoke ? ' (ti sto facendo subito un test audio nel tuo canale!).' : '.'}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'auto') {
    const isManager = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (!isManager) {
      await interaction.reply({
        content: 'Solo chi ha il permesso **Gestisci Server** può cambiare l\'auto-ingresso vocale.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const enabled = interaction.options.getBoolean('attivo', true);
    db.upsertGuildSettings(interaction.guildId, { auto_voice: enabled ? 1 : 0 });
    await interaction.reply({
      content: enabled
        ? `✅ **Auto-ingresso vocale ATTIVO:** appena entra almeno 1 persona in un canale vocale (fino a **${config.autoVoiceMaxChannels ?? 4}** canali insieme), un worker entra da solo e esce quando il canale si svuota.`
        : '⚪ **Auto-ingresso vocale DISATTIVO:** da ora i bot entrano solo con `/voce entra`.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'saluto') {
    const isManager = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (!isManager) {
      await interaction.reply({
        content: 'Solo chi ha il permesso **Gestisci Server** può cambiare il saluto vocale.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const enabled = interaction.options.getBoolean('attivo', true);
    db.upsertGuildSettings(interaction.guildId, { join_greeting: enabled ? 1 : 0 });
    await interaction.reply({
      content: enabled
        ? '✅ **Saluto vocale ATTIVO:** appena il bot entra in un canale pronuncerà una frase di saluto.'
        : '🔇 **Saluto vocale DISATTIVO:** da ora il bot entra sempre in silenzio.',
      flags: MessageFlags.Ephemeral,
    });
  }
}
