import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { getStyle } from '../data/robrunData.js';
import { buildEventMessagePayload, buildSosMessagePayload } from '../utils/embeds.js';

export async function handleButtonInteraction(interaction, db) {
  const parts = interaction.customId.split(':');
  const [scope, action, rawId] = parts;
  const id = Number.parseInt(rawId, 10);

  if (!Number.isInteger(id) || id <= 0) {
    await interaction.reply({ content: 'Bottone non valido o scaduto.', flags: MessageFlags.Ephemeral });
    return;
  }

  const settings = db.getGuildSettings(interaction.guildId);
  const style = getStyle(settings.style);

  if (scope === 'sos') {
    if (action === 'join') {
      const outcome = db.toggleSosResponder(id, interaction.user.id);
      if (!outcome) {
        await interaction.reply({ content: 'Allarme SOS non trovato nel database.', flags: MessageFlags.Ephemeral });
        return;
      }
      if (outcome.action === 'closed') {
        await interaction.reply({ content: 'Questo allarme è già stato chiuso.', flags: MessageFlags.Ephemeral });
        return;
      }
      const payload = buildSosMessagePayload(outcome.alert, settings.style, settings.clan_role_id);
      await interaction.update(payload);
      return;
    }

    if (action === 'resolve') {
      const outcome = db.resolveSosAlert(id, interaction.user.id);
      if (!outcome) {
        await interaction.reply({ content: 'Allarme SOS non trovato nel database.', flags: MessageFlags.Ephemeral });
        return;
      }
      const payload = buildSosMessagePayload(outcome.alert, settings.style, settings.clan_role_id);
      await interaction.update(payload);
      return;
    }
  }

  if (scope === 'event') {
    if (action === 'close') {
      const event = db.getEvent(id);
      if (!event) {
        await interaction.reply({ content: 'Evento non trovato.', flags: MessageFlags.Ephemeral });
        return;
      }
      const isManager = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      if (interaction.user.id !== event.creator_id && !isManager) {
        await interaction.reply({
          content: 'Solo chi ha creato la lista o un amministratore del server può chiuderla.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const closed = db.closeEvent(id);
      await interaction.update(buildEventMessagePayload(closed, settings.style));
      return;
    }

    if (action === 'join' || action === 'reserve' || action === 'leave') {
      const outcome = db.updateEventParticipation(id, interaction.user.id, action);
      if (!outcome) {
        await interaction.reply({ content: 'Evento non trovato nel database.', flags: MessageFlags.Ephemeral });
        return;
      }
      if (outcome.result === 'closed') {
        await interaction.reply({ content: 'Le iscrizioni per questo evento sono chiuse.', flags: MessageFlags.Ephemeral });
        return;
      }

      if (outcome.result === 'already_joined') {
        await interaction.reply({ content: 'Sei già tra i titolari!', flags: MessageFlags.Ephemeral });
        return;
      }
      if (outcome.result === 'already_reserve' || outcome.result === 'full_already_reserve') {
        await interaction.reply({ content: 'Sei già in lista riserve!', flags: MessageFlags.Ephemeral });
        return;
      }
      if (outcome.result === 'not_in_event') {
        await interaction.reply({ content: 'Non risulti iscritto a questo evento.', flags: MessageFlags.Ephemeral });
        return;
      }

      await interaction.update(buildEventMessagePayload(outcome.event, settings.style));

      if (outcome.result === 'full_moved_to_reserve') {
        await interaction.followUp({
          content: `I posti titolari erano pieni: ${style.reserveSuccess}`,
          flags: MessageFlags.Ephemeral,
        });
      }
      return;
    }
  }

  await interaction.reply({ content: 'Azione non riconosciuta.', flags: MessageFlags.Ephemeral });
}
