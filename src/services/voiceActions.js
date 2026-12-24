import { PermissionFlagsBits } from 'discord.js';
import { normalizeNeapolitanToItalian } from './neapolitanService.js';
import {
  findBestMember,
  findBestRole,
  findBestVoiceChannel,
  findRelativeVoiceChannel,
} from './discordFuzzy.js';

function cleanTarget(raw) {
  return String(raw ?? '')
    .replace(/^(?:il|la|lo|l'|utente|player|persona|membro)\s+/i, '')
    .replace(/[.,!?]+$/g, '')
    .trim();
}

export function transformMessageForRecipient(rawMsg) {
  let msg = String(rawMsg ?? '').trim().replace(/[.!?]+$/g, '');
  if (!msg) return '';

  const replacements = [
    [/\bgli voglio bene\b/gi, 'ti vuole bene'],
    [/\ble voglio bene\b/gi, 'ti vuole bene'],
    [/\bgli voglio tanto bene\b/gi, 'ti vuole tanto bene'],
    [/\ble voglio tanto bene\b/gi, 'ti vuole tanto bene'],
    [/\bgli devo parlare\b/gi, 'ti deve parlare'],
    [/\ble devo parlare\b/gi, 'ti deve parlare'],
    [/\blo aspetto\b/gi, 'ti aspetta'],
    [/\bla aspetto\b/gi, 'ti aspetta'],
    [/\blo cerco\b/gi, 'ti cerca'],
    [/\bla cerco\b/gi, 'ti cerca'],
    [/\bgli dico\b/gi, 'ti dice'],
    [/\ble dico\b/gi, 'ti dice'],
    [/\bdi dirgli\b/gi, 'di dirti'],
    [/\bdi dirle\b/gi, 'di dirti'],
    [/\bche gli\b/gi, 'che ti'],
    [/\bche le\b/gi, 'che ti'],
    [/\bche lo\b/gi, 'che ti'],
    [/\bche la\b/gi, 'che ti'],
    [/\bvoglio\b/gi, 'vuole'],
    [/\bdevo\b/gi, 'deve'],
    [/\bposso\b/gi, 'può'],
    [/\bsto\b/gi, 'sta'],
    [/\bsono\b/gi, 'è'],
    [/\bho\b/gi, 'ha'],
    [/\barrivo\b/gi, 'arriva'],
    [/\btorno\b/gi, 'torna'],
    [/\bvengo\b/gi, 'viene'],
    [/\baspetto\b/gi, 'aspetta'],
    [/\bchiamo\b/gi, 'chiama'],
    [/\bgli\b/gi, 'ti'],
    [/\ble\b/gi, 'ti'],
    [/\bcon lui\b/gi, 'con te'],
    [/\bcon lei\b/gi, 'con te'],
    [/\ba lui\b/gi, 'a te'],
    [/\ba lei\b/gi, 'a te'],
  ];

  for (const [pattern, replacement] of replacements) {
    msg = msg.replace(pattern, replacement);
  }
  return msg.replace(/\s+/g, ' ').trim();
}

function fixGluedVoiceWords(text) {
  return normalizeNeapolitanToItalian(String(text ?? ''))
    .replace(/\binvocale\b/gi, 'in vocale')
    .replace(/\bnelcanale\b/gi, 'nel canale')
    .replace(/\bnellavocale\b/gi, 'nella vocale')
    .replace(/\bnellastanza\b/gi, 'nella stanza')
    .replace(/\bincanale\b/gi, 'in canale')
    .replace(/\binstanza\b/gi, 'in stanza')
    .replace(/\bnelvocale\b/gi, 'nel vocale')
    .replace(/\bquisotto\b/gi, 'qui sotto')
    .replace(/\bquisopra\b/gi, 'qui sopra')
    .replace(/\bsottocanale\b/gi, 'sotto canale')
    .replace(/^(sposta|porta|metti|manda)\s+a\s+/i, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ACTION_INTENT_REGEX = /^(?:sposta|spostami|porta|portami|metti|mettimi|manda|mandami|dai\s+(?:il\s+)?ruolo|togli\s+(?:il\s+)?ruolo|rimuovi\s+(?:il\s+)?ruolo|leva\s+(?:il\s+)?ruolo|dici\s+(?:a|ad)|di\s+(?:a|ad)|dì\s+(?:a|ad)|vai\s+a\s+dire|manda\s+a\s+dire|avvisa|comunica|riferisci)\b/i;

export function looksLikeVoiceAction(rawQuery) {
  const q = fixGluedVoiceWords(String(rawQuery ?? '').trim());
  return ACTION_INTENT_REGEX.test(q);
}

export function parseVoiceAction(rawQuery) {
  const q = fixGluedVoiceWords(String(rawQuery ?? '').trim().replace(/[.!?]+$/g, ''));
  if (!q) return null;

  // 1. Deliver spoken message to another member in their voice channel
  const msgMatch = q.match(/^(?:dici|di|dì|vai a dire|manda a dire|avvisa|comunica|riferisci)(?:\s+a|\s+ad)?\s+(.+?)\s+(?:che|di)\s+(.+)$/i);
  if (msgMatch) {
    const targetName = cleanTarget(msgMatch[1]);
    const messageText = msgMatch[2].trim();
    if (targetName && messageText) {
      return { type: 'deliver_message', targetName, messageText };
    }
  }

  // 2. Move self relative ("spostami nel canale sotto / sopra")
  const selfRel = q.match(/^(?:spostami|portami|mettimi|mandami)\s+(?:nel\s+canale\s+|nella\s+vocale\s+|in\s+quello\s+|in\s+|qui\s+)?(sotto|sotto questo|sotto a noi|quello sotto|prossimo|sopra|sopra questo|quello sopra|precedente)$/i);
  if (selfRel) {
    const isAbove = /sopra|precedente/i.test(selfRel[1]);
    return { type: 'move_relative', targetName: '__self__', direction: isAbove ? 'above' : 'below' };
  }

  // 3. Move member relative ("sposta TIZIO nel canale sotto / qui sotto / sopra")
  const moveRel = q.match(/^(?:sposta|porta|metti|manda)\s+(.+?)\s+(?:nel\s+canale\s+|nella\s+vocale\s+|in\s+quello\s+|in\s+|qui\s+)?(sotto|sotto questo|sotto a noi|quello sotto|prossimo|sopra|sopra questo|quello sopra|precedente)$/i);
  if (moveRel) {
    const isAbove = /sopra|precedente/i.test(moveRel[2]);
    return {
      type: 'move_relative',
      targetName: cleanTarget(moveRel[1]),
      direction: isAbove ? 'above' : 'below',
    };
  }

  // 4. Move self to another member's channel ("spostami da CAIO")
  const selfToUser = q.match(/^(?:spostami|portami|mettimi|mandami)\s+(?:da|nel\s+canale\s+di|nella\s+vocale\s+di|dove\s+sta|con)\s+(.+)$/i);
  if (selfToUser) {
    return { type: 'move_to_user', targetName: '__self__', anchorName: cleanTarget(selfToUser[1]) };
  }

  // 5. Move member to another member's channel ("sposta TIZIO da CAIO")
  const moveToUser = q.match(/^(?:sposta|porta|metti|manda)\s+(.+?)\s+(?:da|nel\s+canale\s+di|nella\s+vocale\s+di|dove\s+sta|con)\s+(.+)$/i);
  if (moveToUser) {
    return {
      type: 'move_to_user',
      targetName: cleanTarget(moveToUser[1]),
      anchorName: cleanTarget(moveToUser[2]),
    };
  }

  // 6. Move self to named channel ("spostami in vocale due")
  const selfToCh = q.match(/^(?:spostami|portami|mettimi|mandami)\s+(?:nel\s+canale|nella\s+vocale|nella\s+stanza|in|nel|nella)\s+(.+)$/i);
  if (selfToCh) {
    return { type: 'move_to_channel', targetName: '__self__', channelName: selfToCh[1].trim() };
  }

  // 7. Move member to named channel ("sposta TIZIO in vocale due")
  const moveToCh = q.match(/^(?:sposta|porta|metti|manda)\s+(.+?)\s+(?:nel\s+canale|nella\s+vocale|nella\s+stanza|in|nel|nella)\s+(.+)$/i);
  if (moveToCh) {
    return {
      type: 'move_to_channel',
      targetName: cleanTarget(moveToCh[1]),
      channelName: moveToCh[2].trim(),
    };
  }

  // 8. Role add ("dai il ruolo X a Y" OR "dai a Y il ruolo X")
  const roleAddToUser = q.match(/^(?:dai|metti|assegna|aggiungi)\s+(?:a|ad)\s+(.+?)\s+(?:il\s+ruolo\s+di|il\s+ruolo|ruolo)\s+(.+)$/i);
  if (roleAddToUser) {
    return { type: 'role_add', targetName: cleanTarget(roleAddToUser[1]), roleName: roleAddToUser[2].trim() };
  }
  const roleAddRoleFirst = q.match(/^(?:dai|metti|assegna|aggiungi)\s+(?:il\s+ruolo\s+di|il\s+ruolo|ruolo)?\s*(.+?)\s+(?:a|ad)\s+(.+)$/i);
  if (roleAddRoleFirst) {
    return { type: 'role_add', roleName: roleAddRoleFirst[1].trim(), targetName: cleanTarget(roleAddRoleFirst[2]) };
  }

  // 9. Role remove ("togli il ruolo X a Y" OR "togli a Y il ruolo X")
  const roleRmFromUser = q.match(/^(?:togli|rimuovi|leva)\s+(?:a|ad)\s+(.+?)\s+(?:il\s+ruolo\s+di|il\s+ruolo|ruolo)\s+(.+)$/i);
  if (roleRmFromUser) {
    return { type: 'role_remove', targetName: cleanTarget(roleRmFromUser[1]), roleName: roleRmFromUser[2].trim() };
  }
  const roleRmRoleFirst = q.match(/^(?:togli|rimuovi|leva)\s+(?:il\s+ruolo\s+di|il\s+ruolo|ruolo)?\s*(.+?)\s+(?:a|ad|da)\s+(.+)$/i);
  if (roleRmRoleFirst) {
    return { type: 'role_remove', roleName: roleRmRoleFirst[1].trim(), targetName: cleanTarget(roleRmRoleFirst[2]) };
  }

  return null;
}

function hasMemberPermission(member, perm) {
  return Boolean(
    member?.permissions?.has(perm) ||
    member?.permissions?.has(PermissionFlagsBits.Administrator),
  );
}

export async function executeVoiceAction(
  action,
  { guild, callerMember, currentVoiceChannelId, db, config, deliverVoiceMessageFn, replyInNeapolitan = false },
) {
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);

  // Move actions
  if (action.type === 'move_relative' || action.type === 'move_to_user' || action.type === 'move_to_channel') {
    if (!hasMemberPermission(callerMember, PermissionFlagsBits.MoveMembers)) {
      return {
        ok: false,
        title: 'Permesso negato',
        message: 'Non hai il permesso Sposta Membri per spostare persone nei canali.',
      };
    }
    if (!hasMemberPermission(me, PermissionFlagsBits.MoveMembers)) {
      return {
        ok: false,
        title: 'Permesso bot mancante',
        message: 'Mi manca il permesso Sposta Membri nel server Discord.',
      };
    }

    const target = action.targetName === '__self__'
      ? callerMember
      : await findBestMember(guild, action.targetName, { db, preferVoice: true });

    if (!target) {
      return { ok: false, title: 'Utente non trovato', message: `Non trovo nessun utente simile a "${action.targetName}".` };
    }
    if (!target.voice?.channelId) {
      return { ok: false, title: 'Utente non in vocale', message: `${target.displayName} non è in nessun canale vocale adesso.` };
    }

    let destChannel = null;
    if (action.type === 'move_relative') {
      destChannel = findRelativeVoiceChannel(guild, currentVoiceChannelId, action.direction);
      if (!destChannel) {
        const edge = action.direction === 'above' ? 'sopra' : 'sotto';
        return { ok: false, title: 'Nessun canale trovato', message: `Non c'è nessun canale vocale ${edge} a questo.` };
      }
    } else if (action.type === 'move_to_user') {
      const anchor = await findBestMember(guild, action.anchorName, { db, preferVoice: true });
      if (!anchor) {
        return { ok: false, title: 'Utente destinazione non trovato', message: `Non trovo nessun utente simile a "${action.anchorName}".` };
      }
      if (!anchor.voice?.channel) {
        return { ok: false, title: 'Destinazione non in vocale', message: `${anchor.displayName} non è in nessun canale vocale.` };
      }
      destChannel = anchor.voice.channel;
    } else {
      destChannel = findBestVoiceChannel(guild, action.channelName);
      if (!destChannel) {
        return { ok: false, title: 'Canale non trovato', message: `Non trovo nessun canale vocale simile a "${action.channelName}".` };
      }
    }

    try {
      await target.voice.setChannel(destChannel);
      return {
        ok: true,
        title: 'Utente spostato',
        message: replyInNeapolitan
          ? `Fatt' uagliò! Aggio spostato ${target.displayName} in ${destChannel.name}.`
          : `Fatto! Ho spostato ${target.displayName} in ${destChannel.name}.`,
      };
    } catch (err) {
      return {
        ok: false,
        title: 'Errore spostamento',
        message: `Non sono riuscito a spostare ${target.displayName}: ${err.message}`,
      };
    }
  }

  // Role actions
  if (action.type === 'role_add' || action.type === 'role_remove') {
    if (!hasMemberPermission(callerMember, PermissionFlagsBits.ManageRoles)) {
      return {
        ok: false,
        title: 'Permesso negato',
        message: 'Non hai il permesso Gestisci Ruoli per modificare i ruoli.',
      };
    }
    if (!hasMemberPermission(me, PermissionFlagsBits.ManageRoles)) {
      return {
        ok: false,
        title: 'Permesso bot mancante',
        message: 'Mi manca il permesso Gestisci Ruoli nel server Discord.',
      };
    }

    const target = await findBestMember(guild, action.targetName, { db, preferVoice: true });
    if (!target) {
      return { ok: false, title: 'Utente non trovato', message: `Non trovo nessun utente simile a "${action.targetName}".` };
    }

    const role = findBestRole(guild, action.roleName);
    if (!role) {
      return { ok: false, title: 'Ruolo non trovato', message: `Non trovo nessun ruolo simile a "${action.roleName}".` };
    }

    const botHighest = me?.roles?.highest?.position ?? 0;
    if (role.position >= botHighest) {
      return {
        ok: false,
        title: 'Gerarchia ruoli',
        message: `Non posso gestire il ruolo ${role.name}: sposta il mio ruolo sopra ${role.name} nelle impostazioni del server.`,
      };
    }

    const callerHighest = callerMember?.roles?.highest?.position ?? 0;
    if (callerMember.id !== guild.ownerId && role.position >= callerHighest) {
      return {
        ok: false,
        title: 'Gerarchia ruoli',
        message: `Non puoi gestire un ruolo pari o superiore al tuo (${role.name}).`,
      };
    }

    try {
      if (action.type === 'role_add') {
        await target.roles.add(role);
        return {
          ok: true,
          title: 'Ruolo assegnato',
          message: replyInNeapolitan
            ? `Fatt'! Aggio dato 'o ruolo ${role.name} a ${target.displayName}.`
            : `Fatto! Ho dato il ruolo ${role.name} a ${target.displayName}.`,
        };
      }
      await target.roles.remove(role);
      return {
        ok: true,
        title: 'Ruolo rimosso',
        message: replyInNeapolitan
          ? `Fatt'! Aggio levato 'o ruolo ${role.name} a ${target.displayName}.`
          : `Fatto! Ho tolto il ruolo ${role.name} a ${target.displayName}.`,
      };
    } catch (err) {
      return {
        ok: false,
        title: 'Errore ruolo',
        message: `Impossibile aggiornare il ruolo ${role.name}: ${err.message}`,
      };
    }
  }

  // Deliver spoken message to another member in their voice channel
  if (action.type === 'deliver_message') {
    const target = await findBestMember(guild, action.targetName, { db, preferVoice: true });
    if (!target) {
      return { ok: false, title: 'Destinatario non trovato', message: `Non trovo nessun utente simile a "${action.targetName}".` };
    }
    if (!target.voice?.channel) {
      return { ok: false, title: 'Destinatario non in vocale', message: `${target.displayName} non è in nessun canale vocale adesso.` };
    }

    const transformed = transformMessageForRecipient(action.messageText);
    const senderName = callerMember?.displayName || 'Qualcuno';
    const spokenText = `${senderName} ha detto che ${transformed}, ${target.displayName}.`;

    try {
      await deliverVoiceMessageFn({
        guildId: guild.id,
        targetVoiceChannelId: target.voice.channel.id,
        targetVoiceChannelName: target.voice.channel.name,
        text: spokenText,
        db,
        config,
      });
      return {
        ok: true,
        title: 'Messaggio consegnato',
        message: replyInNeapolitan
          ? `Fatt'! Songo ghiuto da ${target.displayName} in ${target.voice.channel.name} e l'aggio ditto tutt' cosa.`
          : `Fatto! Sono andato da ${target.displayName} in ${target.voice.channel.name} e gli ho riferito il messaggio.`,
      };
    } catch (err) {
      return {
        ok: false,
        title: 'Errore consegna messaggio',
        message: `Non sono riuscito a entrare nel canale di ${target.displayName}: ${err.message}`,
      };
    }
  }

  return { ok: false, title: 'Azione non supportata', message: 'Non ho capito l\'azione richiesta.' };
}
