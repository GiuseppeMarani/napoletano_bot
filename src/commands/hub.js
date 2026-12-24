import { AttachmentBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { ALL_DISTRICTS_CHOICES } from '../data/robrunData.js';
import { captureGuildSnapshot } from '../services/antiNukeService.js';
import { analyzeEnemyIntel, recordEnemySighting } from '../services/enemyIntelService.js';
import { checkItemStatDiffs, fetchRobRunNewsAndVideos, getLatestPatchSummary } from '../services/monitorService.js';
import { parseSpokenReminder } from '../services/reminderParser.js';
import { renderTacticalMapPng } from '../services/tacticalMapService.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('hub')
  .setDescription('Strumenti avanzati clan NAPL (magazzino, Lenny, specialità, promemoria, quiz, radar)')
  .addSubcommand((sub) =>
    sub
      .setName('magazzino')
      .setDescription('Visualizza o aggiorna le scorte condivise del clan')
      .addStringOption((opt) => opt.setName('oggetto').setDescription('Nome oggetto (es. decoder oro, jammer)'))
      .addIntegerOption((opt) => opt.setName('quantita').setDescription('Quantità esatta da salvare').setMinValue(0).setMaxValue(100000)),
  )
  .addSubcommand((sub) =>
    sub
      .setName('lenny')
      .setDescription('Segna uno sblocco dell\'Albero di Lenny o cerca chi ce l\'ha nel clan')
      .addStringOption((opt) => opt.setName('azione').setDescription('Cosa vuoi fare').setRequired(true).addChoices(
        { name: 'Ho sbloccato', value: 'add' },
        { name: 'Rimuovi', value: 'rm' },
        { name: 'Chi ce l\'ha?', value: 'find' },
      ))
      .addStringOption((opt) => opt.setName('oggetto').setDescription('Nome oggetto/nodo (es. Jammer, Drill, Glass Cutter)').setRequired(true)),
  )
  .addSubcommand((sub) =>
    sub
      .setName('specialita')
      .setDescription('Imposta o visualizza i ruoli/specialità dei membri (cecchino, drill, fuga...)')
      .addStringOption((opt) => opt.setName('ruolo').setDescription('La tua specialità (lascia vuoto per vedere la lista)'))
      .addUserOption((opt) => opt.setName('utente').setDescription('Membro (default: te stesso)')),
  )
  .addSubcommand((sub) =>
    sub
      .setName('promemoria')
      .setDescription('Imposta o visualizza i tuoi promemoria personali')
      .addStringOption((opt) => opt.setName('quando').setDescription('Es. tra 30 minuti, domani alle 18:00'))
      .addStringOption((opt) => opt.setName('testo').setDescription('Cosa ti devo ricordare?')),
  )
  .addSubcommand((sub) =>
    sub
      .setName('quiz')
      .setDescription('Mostra la classifica del quiz ROB RUN del clan'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('novita')
      .setDescription('Controlla subito ultima patch Steam, feed news/video e diff prezzi ROB RUN'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('snapshot')
      .setDescription('Salva uno snapshot di backup di canali e ruoli (Anti-Nuke)'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('mappa')
      .setDescription('Genera la mappa tattica PNG del clan (puoi aggiungere un pin)')
      .addStringOption((opt) => opt.setName('tipo').setDescription('Tipo pin').addChoices(
        { name: 'Base Nemica', value: 'enemy' },
        { name: 'Base NAPL', value: 'ally' },
      ))
      .addStringOption((opt) => opt.setName('nome').setDescription('Etichetta base / clan'))
      .addStringOption((opt) => opt.setName('distretto').setDescription('Distretto').addChoices(...ALL_DISTRICTS_CHOICES.map((d) => ({ name: d, value: d }))))
      .addStringOption((opt) => opt.setName('plot').setDescription('Numero plot opzionale')),
  )
  .addSubcommand((sub) =>
    sub
      .setName('nemici')
      .setDescription('Registra un avvistamento nemico o consulta orari di picco/offline')
      .addStringOption((opt) => opt.setName('clan').setDescription('Nome clan nemico').setRequired(true))
      .addStringOption((opt) => opt.setName('distretto').setDescription('Se fornito, registra un nuovo avvistamento in questo distretto').addChoices(...ALL_DISTRICTS_CHOICES.map((d) => ({ name: d, value: d })))),
  )
  .addSubcommand((sub) =>
    sub
      .setName('debrief')
      .setDescription('Salva o leggi le lezioni tattiche / errori passati del clan')
      .addStringOption((opt) => opt.setName('argomento').setDescription('Es. Banca, Grand Hotel, Highlands'))
      .addStringOption((opt) => opt.setName('lezione').setDescription('Errore da non ripetere (lascia vuoto per leggere)')),
  )
  .addSubcommand((sub) =>
    sub
      .setName('perle')
      .setDescription('Salva o leggi le citazioni storiche dei membri del clan')
      .addUserOption((opt) => opt.setName('utente').setDescription('Autore della frase'))
      .addStringOption((opt) => opt.setName('frase').setDescription('Tormentone o citazione da salvare')),
  );

export async function execute(interaction, { db, config }) {
  const settings = db.getGuildSettings(interaction.guildId);
  const sub = interaction.options.getSubcommand();

  if (sub === 'magazzino') {
    const item = interaction.options.getString('oggetto');
    const qty = interaction.options.getInteger('quantita');

    if (item && qty !== null) {
      const key = item.trim().toLowerCase();
      const saved = db.setInventoryItem(interaction.guildId, key, item.trim(), qty, interaction.user.id);
      await interaction.reply({
        content: `📦 Scorta aggiornata: **${saved.item_name}** = **${saved.quantity}**`,
      });
      return;
    }

    const list = db.listInventory(interaction.guildId);
    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle('📦 Magazzino Clan NAPL')
      .setDescription(
        list.length === 0
          ? 'Il magazzino è vuoto. Usa `/hub magazzino oggetto:"Decoder Oro" quantita:12` oppure dillo a voce!'
          : list.map((r) => `• **${r.item_name}**: \`${r.quantity}\``).join('\n'),
      );
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'lenny') {
    const action = interaction.options.getString('azione', true);
    const item = interaction.options.getString('oggetto', true).trim();
    const key = item.toLowerCase();

    if (action === 'add') {
      db.setLennyUnlock(interaction.guildId, interaction.user.id, key, item);
      await interaction.reply({ content: `🔓 Segnato: <@${interaction.user.id}> ha sbloccato **${item}** nell'Albero di Lenny!` });
      return;
    }
    if (action === 'rm') {
      const removed = db.removeLennyUnlock(interaction.guildId, interaction.user.id, key);
      await interaction.reply({
        content: removed ? `🗑️ Rimosso **${item}** dai tuoi sblocchi.` : `Non risultava **${item}** tra i tuoi sblocchi.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const holders = db.findLennyHolders(interaction.guildId, key);
    await interaction.reply({
      content: holders.length > 0
        ? `🔍 Chi ha sbloccato **${item}**: ${holders.map((h) => `<@${h.user_id}> (${h.item_name})`).join(', ')}`
        : `Nessuno del clan ha ancora segnato **${item}**.`,
    });
    return;
  }

  if (sub === 'specialita') {
    const role = interaction.options.getString('ruolo');
    const targetUser = interaction.options.getUser('utente') ?? interaction.user;

    if (role) {
      db.setMemberSpecialty(interaction.guildId, targetUser.id, role);
      await interaction.reply({ content: `🎯 Salvato: <@${targetUser.id}> → **${role}**` });
      return;
    }

    const list = db.listMemberSpecialties(interaction.guildId);
    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle('🎯 Specialità Clan NAPL')
      .setDescription(
        list.length === 0
          ? 'Nessuna specialità salvata ancora. Usa `/hub specialita ruolo:cecchino` oppure dillo a voce!'
          : list.map((r) => `• <@${r.user_id}> — **${r.specialty}**`).join('\n'),
      );
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'promemoria') {
    const quando = interaction.options.getString('quando');
    const testo = interaction.options.getString('testo');

    if (quando && testo) {
      const parsed = parseSpokenReminder(`ricordami ${quando} di ${testo}`, Date.now(), config.timezone);
      if (!parsed) {
        await interaction.reply({
          content: '❌ Non ho capito l\'orario. Prova es. `tra 20 minuti`, `tra 1 ora`, oppure `alle 21:30`.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const rem = db.createReminder({
        guildId: interaction.guildId,
        userId: interaction.user.id,
        channelId: interaction.channelId,
        voiceChannelId: interaction.member?.voice?.channelId ?? null,
        text: parsed.text,
        remindAt: parsed.remindAt,
      });
      await interaction.reply({
        content: `⏰ Promemoria #${rem.id} impostato per <t:${Math.floor(rem.remind_at / 1000)}:R>: **${rem.text}**`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const pending = db.listPendingReminders(interaction.guildId, interaction.user.id);
    await interaction.reply({
      content: pending.length === 0
        ? 'Non hai promemoria attivi.'
        : pending.map((r) => `• **#${r.id}** (<t:${Math.floor(r.remind_at / 1000)}:R>): ${r.text}`).join('\n'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'quiz') {
    const board = db.getQuizLeaderboard(interaction.guildId, 10);
    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle('🏆 Classifica Quiz ROB RUN')
      .setDescription(
        board.length === 0
          ? 'Nessuno ha ancora fatto punti. Di\' in vocale: *"Napoletano, fammi una domanda su Rob Run"*!'
          : board.map((r, i) => `**${i + 1}.** <@${r.user_id}> — **${r.score} pt** (${r.correct_count} corrette)`).join('\n'),
      );
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'novita') {
    await interaction.deferReply();
    const [patchRes, feedRes, diffRes] = await Promise.allSettled([
      getLatestPatchSummary(config.steamAppId, config),
      fetchRobRunNewsAndVideos(db, config),
      checkItemStatDiffs(db),
    ]);

    const embed = createBaseEmbed(settings.style, COLORS.info).setTitle('📡 Radar Aggiornamenti ROB RUN (Kefir)');
    if (patchRes.status === 'fulfilled' && patchRes.value?.latest) {
      embed.addFields({
        name: `Ultima Patch Steam — ${truncate(patchRes.value.latest.title, 80)}`,
        value: truncate(patchRes.value.summaryIt || patchRes.value.latest.summary, 1000),
      });
    }
    const newFeed = feedRes.status === 'fulfilled' ? feedRes.value : [];
    const diffs = diffRes.status === 'fulfilled' ? diffRes.value : [];
    embed.addFields(
      { name: 'Nuovi feed news/video', value: newFeed.length > 0 ? newFeed.map((i) => `• [${truncate(i.title, 60)}](${i.url})`).join('\n') : 'Nessuna novità rispetto all\'ultimo controllo.', inline: true },
      { name: 'Variazioni prezzi/stat', value: diffs.length > 0 ? diffs.map((d) => `• **${d.name}**: ${d.diffs.map((x) => `${x.label} ${x.before}→${x.after}`).join(', ')}`).join('\n') : 'Nessuna variazione rilevata (snapshot aggiornato).', inline: true },
    );
    await interaction.editReply({ embeds: [embed] });
    return;
  }

  if (sub === 'snapshot') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: '❌ Serve il permesso **Gestisci Server** o **Amministratore**.', flags: MessageFlags.Ephemeral });
      return;
    }
    const snap = captureGuildSnapshot(interaction.guild, db);
    await interaction.reply({
      content: `🛡️ Snapshot salvato: **${snap.channelCount}** canali e **${snap.roleCount}** ruoli registrati per Anti-Nuke.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'mappa') {
    const tipo = interaction.options.getString('tipo');
    const nome = interaction.options.getString('nome');
    const distretto = interaction.options.getString('distretto');
    const plot = interaction.options.getString('plot');

    if (tipo && nome && distretto) {
      db.addMapPin({
        guildId: interaction.guildId,
        kind: tipo,
        label: nome,
        district: distretto,
        plot,
        createdBy: interaction.user.id,
      });
    }

    const png = renderTacticalMapPng({ db, guildId: interaction.guildId });
    const attachment = new AttachmentBuilder(png, { name: 'napl-tactical-map.png' });
    const pins = db.listMapPins(interaction.guildId);
    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle('🗺️ Mappa Tattica Clan NAPL — ROB RUN')
      .setDescription(
        tipo && nome && distretto
          ? `✅ Pin aggiunto: **${nome}** (${tipo === 'ally' ? 'NAPL' : 'Nemica'}) a **${distretto}**${plot ? ` (${plot})` : ''}.`
          : `Pin registrati: **${pins.length}** (${pins.filter((p) => p.kind === 'enemy').length} nemici, ${pins.filter((p) => p.kind === 'ally').length} NAPL).`,
      )
      .setImage('attachment://napl-tactical-map.png');
    await interaction.reply({ embeds: [embed], files: [attachment] });
    return;
  }

  if (sub === 'nemici') {
    const clan = interaction.options.getString('clan', true);
    const distretto = interaction.options.getString('distretto');
    if (distretto) {
      recordEnemySighting({
        db,
        guildId: interaction.guildId,
        clanName: clan,
        district: distretto,
        reportedBy: interaction.user.id,
        timeZone: config.timezone,
      });
    }
    const intel = analyzeEnemyIntel({ db, guildId: interaction.guildId, clanName: clan });
    const embed = createBaseEmbed(settings.style, COLORS.war)
      .setTitle(`🕵️ Intelligence Clan — ${clan}`)
      .setDescription(intel.summary);
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'debrief') {
    const arg = interaction.options.getString('argomento');
    const lezione = interaction.options.getString('lezione');
    if (arg && lezione) {
      db.addTacticalLesson({
        guildId: interaction.guildId,
        topicKey: arg.toLowerCase(),
        topicLabel: arg,
        lessonText: lezione,
        createdBy: interaction.user.id,
      });
      await interaction.reply({ content: `📝 Debrief salvato su **${arg}**: ${lezione}` });
      return;
    }
    const list = db.listTacticalLessons(interaction.guildId, arg ? arg.toLowerCase() : null, 10);
    const embed = createBaseEmbed(settings.style, COLORS.info)
      .setTitle('📝 Manuale Tattico / Debrief Clan NAPL')
      .setDescription(
        list.length === 0
          ? 'Nessun debrief salvato ancora.'
          : list.map((l) => `• **${l.topic_label}:** ${l.lesson_text}`).join('\n'),
      );
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'perle') {
    const user = interaction.options.getUser('utente');
    const frase = interaction.options.getString('frase');
    if (user && frase) {
      db.addMemberQuote({
        guildId: interaction.guildId,
        userId: user.id,
        quoteText: frase,
        createdBy: interaction.user.id,
      });
      await interaction.reply({ content: `💬 Perla salvata di <@${user.id}>: *"${frase}"*` });
      return;
    }
    const list = db.listMemberQuotes(interaction.guildId, user?.id ?? null, 10);
    const embed = createBaseEmbed(settings.style, COLORS.napl)
      .setTitle('💬 Bacheca Perle & Tormentoni NAPL')
      .setDescription(
        list.length === 0
          ? 'Nessuna perla salvata ancora.'
          : list.map((q) => `• <@${q.user_id}>: *"${q.quote_text}"*`).join('\n'),
      );
    await interaction.reply({ embeds: [embed] });
  }
}
