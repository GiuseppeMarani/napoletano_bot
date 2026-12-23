import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { getStyle } from '../data/robrunData.js';

export const COLORS = {
  napl: 0x0088cc,
  sos: 0xe63946,
  war: 0xf4a261,
  success: 0x2a9d8f,
  muted: 0x6c757d,
};

export function truncate(text, max = 1024) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

export function createBaseEmbed(styleName, color = COLORS.napl) {
  const style = getStyle(styleName);
  return new EmbedBuilder()
    .setColor(color)
    .setFooter({ text: style.footer })
    .setTimestamp();
}

export function buildSosMessagePayload(alert, styleName, roleId = null) {
  const style = getStyle(styleName);
  const isResolved = alert.status === 'resolved';

  const embed = createBaseEmbed(styleName, isResolved ? COLORS.success : COLORS.sos)
    .setTitle(isResolved ? style.sosResolved : style.sosHeadline)
    .setDescription(
      isResolved
        ? `Allarme chiuso da <@${alert.resolved_by}> <t:${Math.floor((alert.resolved_at || Date.now()) / 1000)}:R>.`
        : style.sosSubtext,
    )
    .addFields(
      { name: '📍 Distretto', value: truncate(alert.district, 256), inline: true },
      { name: '🏠 Plot / Posizione', value: truncate(alert.plot || 'Non specificato', 256), inline: true },
      { name: '📣 Segnalato da', value: `<@${alert.author_id}>`, inline: true },
      { name: '📝 Dettagli', value: truncate(alert.details || 'Nessun dettaglio aggiuntivo.', 1024), inline: false },
      {
        name: `🛡️ Difensori in arrivo (${alert.responders.length})`,
        value: alert.responders.length > 0
          ? truncate(alert.responders.map((id) => `<@${id}>`).join(', '), 1024)
          : '*Nessuno ancora — premi il bottone qui sotto!*',
        inline: false,
      },
    );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`sos:join:${alert.id}`)
      .setLabel('Sto arrivando!')
      .setEmoji('🛡️')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(isResolved),
    new ButtonBuilder()
      .setCustomId(`sos:resolve:${alert.id}`)
      .setLabel('Cessato allarme')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
      .setDisabled(isResolved),
  );

  const payload = {
    embeds: [embed],
    components: [row],
  };

  if (!isResolved && roleId) {
    payload.content = `<@&${roleId}> — **RAID IN CORSO!**`;
    payload.allowedMentions = { roles: [roleId] };
  } else {
    payload.content = isResolved ? '' : '**RAID IN CORSO!**';
    payload.allowedMentions = { roles: [] };
  }

  return payload;
}

export function buildEventMessagePayload(event, styleName) {
  const style = getStyle(styleName);
  const isWar = event.type === 'war';
  const isClosed = event.status !== 'open';
  const header = isWar ? style.warLabel : style.partyLabel;
  const color = isClosed ? COLORS.muted : (isWar ? COLORS.war : COLORS.napl);

  const embed = createBaseEmbed(styleName, color)
    .setTitle(`${isWar ? '⚔️' : '🤝'} ${header} — ${truncate(event.title, 180)}`)
    .setDescription(
      isClosed
        ? '🔒 **Iscrizioni chiuse.**'
        : isWar
          ? 'Premi **Titolare** per entrare in formazione, **Riserva** per la panchina.'
          : 'Premi **Partecipa** per prendere uno dei 3 posti del Party.',
    )
    .addFields(
      { name: '🎯 Obiettivo / Attività', value: truncate(event.target || event.title, 256), inline: true },
      { name: '🕒 Orario', value: truncate(event.scheduled_text || 'Subito / Appena pieni', 256), inline: true },
      { name: '👤 Creato da', value: `<@${event.creator_id}>`, inline: true },
      {
        name: `✅ Titolari (${event.participants.length}/${event.max_slots})`,
        value: event.participants.length > 0
          ? truncate(event.participants.map((id, i) => `${i + 1}. <@${id}>`).join('\n'), 1024)
          : '*Nessun iscritto.*',
        inline: true,
      },
    );

  if (isWar || event.reserves.length > 0) {
    embed.addFields({
      name: `🪑 Riserve (${event.reserves.length})`,
      value: event.reserves.length > 0
        ? truncate(event.reserves.map((id, i) => `${i + 1}. <@${id}>`).join('\n'), 1024)
        : '*Nessuna riserva.*',
      inline: true,
    });
  }

  const buttons = [
    new ButtonBuilder()
      .setCustomId(`event:join:${event.id}`)
      .setLabel(isWar ? 'Titolare' : 'Partecipa')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
      .setDisabled(isClosed),
  ];

  if (isWar) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`event:reserve:${event.id}`)
        .setLabel('Riserva')
        .setEmoji('🪑')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(isClosed),
    );
  }

  buttons.push(
    new ButtonBuilder()
      .setCustomId(`event:leave:${event.id}`)
      .setLabel('Ritirati')
      .setEmoji('🚪')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(isClosed),
    new ButtonBuilder()
      .setCustomId(`event:close:${event.id}`)
      .setLabel('Chiudi')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(isClosed),
  );

  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(...buttons)],
  };
}
