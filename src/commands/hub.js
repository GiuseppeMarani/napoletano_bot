import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { captureGuildSnapshot } from '../services/antiNukeService.js';
import { checkItemStatDiffs, fetchRobRunNewsAndVideos, getLatestPatchSummary } from '../services/monitorService.js';
import { parseSpokenReminder } from '../services/reminderParser.js';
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
  }
}
