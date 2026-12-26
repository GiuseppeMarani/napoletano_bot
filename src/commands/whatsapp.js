import fs from 'node:fs';
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  buildWhatsappInviteDmPayload,
  collectGuildHumanMembers,
  inviteMissingMembersToWhatsapp,
  saveWhatsappQrFromAttachment,
  sendWhatsappQrToMember,
} from '../services/whatsappService.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

function hasManagePerm(interaction) {
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator),
  );
}

export const data = new SlashCommandBuilder()
  .setName('whatsapp')
  .setDescription('Configura e invia in privato il QR code del gruppo WhatsApp del clan')
  .addSubcommand((sub) =>
    sub
      .setName('configura')
      .setDescription('Salva il QR code WhatsApp del clan (e opzionalmente link e testo)')
      .addAttachmentOption((opt) =>
        opt
          .setName('qr')
          .setDescription('Immagine QR code del gruppo WhatsApp (PNG/JPG/WEBP)'),
      )
      .addStringOption((opt) =>
        opt
          .setName('link')
          .setDescription('Link invito WhatsApp opzionale (es. https://chat.whatsapp.com/...)')
          .setMaxLength(300),
      )
      .addStringOption((opt) =>
        opt
          .setName('messaggio')
          .setDescription('Testo personalizzato da mandare insieme al QR code in privato')
          .setMaxLength(800),
      )
      .addBooleanOption((opt) =>
        opt
          .setName('azzera_inviati')
          .setDescription('True = azzera la lista di chi ha già ricevuto il QR (nuovo gruppo)'),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('invita')
      .setDescription('Invia il QR code in privato solo a chi non lo ha ancora ricevuto')
      .addUserOption((opt) =>
        opt
          .setName('utente')
          .setDescription('Opzionale: invia/reinvia il QR solo a questo utente'),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('stato')
      .setDescription('Mostra anteprima QR WhatsApp, quanti già invitati e quanti mancano'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('reset')
      .setDescription('Azzera il tracciamento invii WhatsApp (tutti o un singolo utente)')
      .addUserOption((opt) =>
        opt
          .setName('utente')
          .setDescription('Opzionale: azzera solo questo utente (vuoto = tutti)'),
      ),
  );

export async function execute(interaction, { db, config }) {
  const sub = interaction.options.getSubcommand();
  const settings = db.getGuildSettings(interaction.guildId);

  if (sub === 'configura') {
    if (!hasManagePerm(interaction)) {
      await interaction.reply({
        content: '❌ Serve il permesso **Gestisci Server** o **Amministratore** per configurare il QR WhatsApp.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const attachment = interaction.options.getAttachment('qr');
    const link = interaction.options.getString('link');
    const customMsg = interaction.options.getString('messaggio');
    const resetSent = interaction.options.getBoolean('azzera_inviati') ?? false;
    const existing = db.getWhatsappConfig(interaction.guildId);

    if (!attachment && !existing?.qr_path) {
      await interaction.reply({
        content: '❌ Alla prima configurazione devi allegare l\'immagine del QR code nell\'opzione `qr`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let qrPath = existing?.qr_path ?? null;
    let qrFilename = existing?.qr_filename ?? 'whatsapp-qr.png';
    if (attachment) {
      try {
        const saved = await saveWhatsappQrFromAttachment({
          guildId: interaction.guildId,
          attachment,
          dbPath: config.dbPath,
        });
        qrPath = saved.qrPath;
        qrFilename = saved.qrFilename;
      } catch (err) {
        await interaction.editReply({ content: `❌ ${err.message}` });
        return;
      }
    }

    const updated = db.upsertWhatsappConfig({
      guildId: interaction.guildId,
      qrPath,
      qrFilename,
      inviteLink: link !== null ? link.trim() || null : existing?.invite_link ?? null,
      customMessage: customMsg !== null ? customMsg.trim() || null : existing?.custom_message ?? null,
      updatedBy: interaction.user.id,
    });

    let resetInfo = '';
    if (resetSent) {
      const removed = db.clearWhatsappInvites(interaction.guildId);
      resetInfo = `\n🧹 Lista già invitati azzerata (${removed} record rimossi).`;
    }

    const preview = buildWhatsappInviteDmPayload({
      guildName: interaction.guild.name,
      waConfig: updated,
      styleName: settings.style,
    });

    await interaction.editReply({
      content: `✅ **QR WhatsApp salvato!** Ecco l'anteprima esatta che riceveranno in privato.\nUsa \`/whatsapp invita\` oppure di' **"Napoletano, invita tutti su WhatsApp"** per inviarlo solo a chi manca.${resetInfo}`,
      embeds: preview.embeds,
      files: preview.files,
    });
    return;
  }

  if (sub === 'invita') {
    if (!hasManagePerm(interaction)) {
      await interaction.reply({
        content: '❌ Serve il permesso **Gestisci Server** o **Amministratore** per inviare inviti WhatsApp.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const singleUser = interaction.options.getUser('utente');
    if (singleUser) {
      const member =
        interaction.guild.members.cache.get(singleUser.id) ??
        await interaction.guild.members.fetch(singleUser.id).catch(() => singleUser);
      const res = await sendWhatsappQrToMember({
        guild: interaction.guild,
        member,
        db,
        styleName: settings.style,
      });
      if (res.ok) {
        await interaction.editReply({ content: `✅ QR code WhatsApp inviato in privato a <@${singleUser.id}>!` });
      } else {
        await interaction.editReply({ content: `❌ Impossibile inviare il QR a <@${singleUser.id}>: ${res.error}` });
      }
      return;
    }

    const stats = await inviteMissingMembersToWhatsapp({
      guild: interaction.guild,
      db,
    });
    if (!stats.ok) {
      await interaction.editReply({
        content: '❌ QR code WhatsApp non ancora configurato! Usa prima `/whatsapp configura` allegando l\'immagine del QR.',
      });
      return;
    }

    const lines = [
      `• **Inviati ora:** ${stats.sent}`,
      `• **Già inviati (saltati):** ${stats.alreadySent}`,
      `• **Falliti / DM chiusi:** ${stats.failed}`,
      `• **Membri umani visti:** ${stats.totalHumans}`,
    ];
    if (stats.sentNames.length > 0) {
      lines.push(`\n**Destinatari raggiunti:** ${truncate(stats.sentNames.join(', '), 800)}`);
    }
    if (stats.failedNames.length > 0) {
      lines.push(`**Non consegnati (DM chiusi):** ${truncate(stats.failedNames.join(', '), 400)}`);
    }
    if (!stats.fetchedAll) {
      lines.push('\n⚠️ *Suggerimento:* attiva **Server Members Intent** nel Discord Developer Portal (su Napoletano base) per vedere il 100% dei membri, inclusi quelli appena entrati.');
    }

    const embed = createBaseEmbed(settings.style, stats.missingTotal === 0 ? COLORS.info : COLORS.success)
      .setTitle(stats.missingTotal === 0 ? '📱 WhatsApp — Nessuno da invitare!' : '📱 Inviti WhatsApp completati')
      .setDescription(lines.join('\n'));

    await interaction.editReply({ embeds: [embed] });
    return;
  }

  if (sub === 'stato') {
    const waConfig = db.getWhatsappConfig(interaction.guildId);
    if (!waConfig?.qr_path || !fs.existsSync(waConfig.qr_path)) {
      await interaction.reply({
        content: '⚪ QR code WhatsApp **non configurato**. Usa `/whatsapp configura qr:<immagine>` per impostarlo.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { members, fetchedAll } = await collectGuildHumanMembers(interaction.guild, db);
    const alreadyIds = db.getWhatsappInvitedUserIds(interaction.guildId);
    const missingMembers = members.filter((m) => !alreadyIds.has(m.id));
    const preview = buildWhatsappInviteDmPayload({
      guildName: interaction.guild.name,
      waConfig,
      styleName: settings.style,
    });

    const missingText = missingMembers.length > 0
      ? truncate(missingMembers.map((m) => m.displayName || m.user?.username || m.id).join(', '), 600)
      : 'Nessuno! Tutti i membri visti hanno già ricevuto il QR.';

    const infoEmbed = createBaseEmbed(settings.style, COLORS.info)
      .setTitle('📊 Stato Inviti WhatsApp')
      .addFields(
        { name: 'Membri umani visti', value: `${members.length}${fetchedAll ? '' : ' (solo cache)'}`, inline: true },
        { name: 'Già invitati', value: `${alreadyIds.size}`, inline: true },
        { name: 'Mancanti', value: `${missingMembers.length}`, inline: true },
        { name: 'Chi manca', value: missingText, inline: false },
      );

    await interaction.editReply({ embeds: [infoEmbed, ...preview.embeds], files: preview.files });
    return;
  }

  if (sub === 'reset') {
    if (!hasManagePerm(interaction)) {
      await interaction.reply({
        content: '❌ Serve il permesso **Gestisci Server** o **Amministratore** per azzerare il tracciamento.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const user = interaction.options.getUser('utente');
    const removed = db.clearWhatsappInvites(interaction.guildId, user?.id ?? null);
    await interaction.reply({
      content: user
        ? `🧹 Record di <@${user.id}> azzerato (${removed} rimosso): riceverà di nuovo il QR al prossimo invito.`
        : `🧹 Lista inviti WhatsApp azzerata (${removed} membri rimossi).`,
      flags: MessageFlags.Ephemeral,
    });
  }
}
