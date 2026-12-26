import { normalizeVoiceCommand, parseChannelDest } from './voiceActions.js';

const ACTION_SIGNAL_REGEX = /\b(?:spost\w*|porta\w*|raggiung\w*|metti\w*|togli\w*|leva\w*|dai|assegna\w*|ruol[oi]|canal[ei]|stanz[ae]|vocale|privato|dm|scrivi\w*|manda\w*|avvis\w*|annunci\w*|ragazzi|tutti|gli\s+altri|agli\s+altri|a\s+gli\s+altri|altri\s+canali|altre\s+vocali|dici|digli|dirgli|dille|dirle|di['’]?\s+a\w*|d[iì]\s+a\w*|riferi\w*|comunic\w*|fai\s+sapere|far\s+sapere|vai\s+in|entra\s+in|vai\s+a\s+dire|broadcast|chiedi\w*|chiudi\w*|blocca\w*|apri\w*|riapri\w*|sblocca\w*|stealth|silenzio|zitto|muto|parla\w*|voce|lento|veloce|rallent\w*|acceler\w*|traduci\w*|inglese|spagnolo|francese|tedesco|russo|portoghese|magazzino|scorte|sbloccato|lenny|ricordati|ricordami|timer|sorteggia\w*|scegli\w*|estrai\w*|testa\s+o\s+croce|dado|tira\w*|lancia\w*|quiz|classifica|domanda|perso|riassumi\w*|briefing|verbale|registra\w*|ferma\w*|termina\w*|avvia\w*|inizia\w*|avvistato|avvistati|nemici|debrief|lezione|errore|arbitro|decidi|litig\w*|imita\w*|come\s+farebbe|perla|tormentone|mappa|pin|segna\w*|mostra\w*|sos|allarme|succede|stanno\s+facendo|sotto|sopra|raduna\w*|riunisci\w*|stuta|appiccia|abbasc|ncopp|ngopp|dicc\w*|ricc\w*|miett\w*|famm\w*|messaggio|chat|base|clan|quanti|quante|chi\s+ha|chi\s+fa|id|codice|numero|invit\w*|cifr\w*|detta\w*|leggi\w*|ripeti\w*|whatsapp|qr\s*code|qrcode)\b/i;

const ALLOWED_ACTION_TYPES = new Set([
  'stealth_toggle',
  'voice_settings',
  'translate_voice',
  'voice_sos',
  'broadcast_voice',
  'send_dm',
  'deliver_channel_message',
  'deliver_message',
  'intercom_ask',
  'room_lock',
  'clan_inventory',
  'lenny_tracker',
  'specialty_memory',
  'raffle_party',
  'quiz_start',
  'quiz_leaderboard',
  'chat_recap',
  'reminder_set',
  'mass_move',
  'move_relative',
  'move_to_user',
  'move_to_channel',
  'role_add',
  'role_remove',
  'channel_radar',
  'briefing_control',
  'arbiter_start',
  'debrief_save',
  'debrief_list',
  'quote_save',
  'imitate_member',
  'map_pin_add',
  'map_show',
  'enemy_sighting',
  'enemy_intel',
  'read_game_id',
  'whatsapp_invite',
]);

const VOICE_NAME_MAP = {
  femminile: 'it-IT-ElsaNeural',
  elsa: 'it-IT-ElsaNeural',
  isabella: 'it-IT-IsabellaNeural',
  maschile: 'it-IT-GiuseppeMultilingualNeural',
  giuseppe: 'it-IT-GiuseppeMultilingualNeural',
  diego: 'it-IT-DiegoNeural',
};

const RELATIVE_CHANNEL_REGEX = /^(?:(?:il|la|nel|nella)?\s*(?:canale|stanza|vocale)\s+)?(?:qui\s+|qua\s+|di\s+)?(sotto|prossimo|successivo|gi[uù]|sopra|precedente)$/i;
const SELF_ROOM_REGEX = /^(?:qui|qua|da\s+me|con\s+me|questo\s+canale|questa\s+stanza|mio\s+canale|mia\s+stanza)$/i;

function normalizeSelfToken(val) {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (/^(?:__self__|me|io|me\s+stesso|se\s+stesso|s[eè]\s+stesso|chiamante|caller)$/i.test(s)) {
    return '__self__';
  }
  return s;
}

function formatDurationLabelIt(seconds) {
  if (seconds >= 3600 && seconds % 3600 === 0) {
    const h = seconds / 3600;
    return h === 1 ? '1 ora' : `${h} ore`;
  }
  if (seconds >= 60 && seconds % 60 === 0) {
    const m = seconds / 60;
    return m === 1 ? '1 minuto' : `${m} minuti`;
  }
  if (seconds >= 60) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m} ${m === 1 ? 'minuto' : 'minuti'} e ${s} secondi`;
  }
  return seconds === 1 ? '1 secondo' : `${seconds} secondi`;
}

export function hasPotentialActionSignal(query) {
  return ACTION_SIGNAL_REGEX.test(String(query ?? ''));
}

export function validateRoutedAction(obj) {
  if (!obj || typeof obj !== 'object' || !obj.type || obj.type === 'none') {
    return null;
  }
  const type = String(obj.type);
  if (!ALLOWED_ACTION_TYPES.has(type)) return null;

  switch (type) {
    case 'stealth_toggle':
      return typeof obj.enabled === 'boolean' ? { type, enabled: obj.enabled } : null;
    case 'voice_settings': {
      const out = { type };
      if (obj.voiceId) {
        const vRaw = String(obj.voiceId).trim();
        const vLow = vRaw.toLowerCase();
        if (Object.hasOwn(VOICE_NAME_MAP, vLow)) {
          out.voiceId = VOICE_NAME_MAP[vLow];
        } else if (/^it-IT-[A-Za-z0-9]+Neural$/.test(vRaw)) {
          out.voiceId = vRaw;
        }
      }
      if (obj.rate) {
        const rLow = String(obj.rate).trim().toLowerCase();
        if (/^(?:lento|piano|lentamente|-12%)$/.test(rLow)) out.rate = '-12%';
        else if (/^(?:veloce|velocemente|rapido|\+12%)$/.test(rLow)) out.rate = '+12%';
        else if (/^(?:normale|0%|\+0%)$/.test(rLow)) out.rate = '+0%';
      }
      return out.voiceId || out.rate ? out : null;
    }
    case 'room_lock':
      return typeof obj.locked === 'boolean' ? { type, locked: obj.locked } : null;
    case 'move_relative': {
      const targetName = normalizeSelfToken(obj.targetName);
      return targetName && (obj.direction === 'above' || obj.direction === 'below')
        ? { type, targetName, direction: obj.direction }
        : null;
    }
    case 'move_to_user': {
      const targetName = normalizeSelfToken(obj.targetName);
      const anchorName = normalizeSelfToken(obj.anchorName);
      return targetName && anchorName
        ? { type, targetName, anchorName }
        : null;
    }
    case 'move_to_channel': {
      const targetName = normalizeSelfToken(obj.targetName);
      const channelName = String(obj.channelName ?? '').trim();
      if (!targetName || !channelName) return null;
      const relMatch = channelName.match(RELATIVE_CHANNEL_REGEX);
      if (relMatch) {
        return {
          type: 'move_relative',
          targetName,
          direction: /sopra|precedente/i.test(relMatch[1]) ? 'above' : 'below',
        };
      }
      if (SELF_ROOM_REGEX.test(channelName)) {
        return { type: 'move_to_user', targetName, anchorName: '__self__' };
      }
      return { type, targetName, channelName };
    }
    case 'role_add':
    case 'role_remove':
      return obj.targetName && obj.roleName
        ? { type, targetName: String(obj.targetName).trim(), roleName: String(obj.roleName).trim() }
        : null;
    case 'send_dm':
      return obj.targetName && obj.messageText
        ? { type, targetName: String(obj.targetName).trim(), messageText: String(obj.messageText).trim() }
        : null;
    case 'deliver_channel_message': {
      const messageText = String(obj.messageText ?? '').trim();
      if (!messageText) return null;
      const rawDir = obj.direction === 'above' || obj.direction === 'below' ? obj.direction : null;
      const rawCh = obj.channelName ? String(obj.channelName).trim() : '';
      if (rawCh) {
        const relMatch = rawCh.match(RELATIVE_CHANNEL_REGEX);
        if (relMatch) {
          return {
            type,
            channelName: null,
            direction: /sopra|precedente/i.test(relMatch[1]) ? 'above' : 'below',
            messageText,
          };
        }
        const parsedDest = parseChannelDest(rawCh);
        if (parsedDest.direction) {
          return { type, channelName: null, direction: parsedDest.direction, messageText };
        }
        return { type, channelName: parsedDest.channelName || rawCh, direction: null, messageText };
      }
      return rawDir ? { type, channelName: null, direction: rawDir, messageText } : null;
    }
    case 'deliver_message': {
      const targetName = String(obj.targetName ?? '').trim();
      const messageText = String(obj.messageText ?? '').trim();
      if (!targetName || !messageText) return null;
      if (/^(?:(?:a\s+)?gli\s+altri(?:\s+(?:canali|ragazzi))?|altri(?:\s+(?:canali|ragazzi))?|le\s+altre\s+(?:vocali|stanze)|altre\s+(?:vocali|stanze)|l['’]altro\s+canale)$/i.test(targetName)) {
        return { type: 'broadcast_voice', messageText, othersOnly: true };
      }
      if (/^(?:tutti|tutti\s+quanti|tutti\s+i\s+canali|tutti\s+i\s+ragazzi|tutto\s+il\s+clan)$/i.test(targetName)) {
        return { type: 'broadcast_voice', messageText };
      }
      if (
        /^(?:(?:i\s+)?ragazzi|quelli|tutti\s+quelli)\s+(?:di|della|del|in|nel|nella)\s+/i.test(targetName) ||
        /\b(?:vocale|canale|stanza)\b/i.test(targetName) ||
        RELATIVE_CHANNEL_REGEX.test(targetName)
      ) {
        const dest = parseChannelDest(targetName);
        if (dest.channelName || dest.direction) {
          return { type: 'deliver_channel_message', ...dest, messageText };
        }
      }
      return { type, targetName, messageText };
    }
    case 'broadcast_voice': {
      const messageText = String(obj.messageText ?? '').trim();
      if (!messageText) return null;
      return obj.othersOnly === true
        ? { type, messageText, othersOnly: true }
        : { type, messageText };
    }
    case 'voice_sos':
      return obj.districtRaw
        ? { type, districtRaw: String(obj.districtRaw).trim(), plot: obj.plot ? String(obj.plot).trim() : null }
        : null;
    case 'mass_move':
      return {
        type,
        roleName: obj.roleName ? String(obj.roleName).trim() : null,
        channelName: obj.channelName ? String(obj.channelName).trim() : null,
        toHere: Boolean(obj.toHere),
      };
    case 'intercom_ask':
      return obj.questionText && (obj.targetName || obj.direction)
        ? {
            type,
            direction: obj.direction === 'above' || obj.direction === 'below' ? obj.direction : null,
            targetName: obj.targetName ? String(obj.targetName).trim() : null,
            questionText: String(obj.questionText).trim(),
          }
        : null;
    case 'translate_voice':
      return obj.langName && obj.text
        ? { type, langName: String(obj.langName).trim(), text: String(obj.text).trim() }
        : null;
    case 'clan_inventory':
      if (!['set', 'adjust', 'get', 'list'].includes(obj.op)) return null;
      return {
        type,
        op: obj.op,
        itemName: obj.itemName ? String(obj.itemName).trim() : undefined,
        quantity: typeof obj.quantity === 'number' ? Math.max(0, Math.trunc(obj.quantity)) : undefined,
        delta: typeof obj.delta === 'number' ? Math.trunc(obj.delta) : undefined,
      };
    case 'lenny_tracker':
      return (obj.op === 'add' || obj.op === 'find') && obj.itemName
        ? { type, op: obj.op, itemName: String(obj.itemName).trim() }
        : null;
    case 'specialty_memory': {
      const op = obj.op === 'set' || obj.op === 'find' ? obj.op : null;
      const specialty = obj.specialty ? String(obj.specialty).trim() : '';
      if (!op || !specialty) return null;
      if (op === 'set') {
        const targetName = obj.targetName ? String(obj.targetName).trim() : '';
        if (!targetName) return null;
        return { type, op, targetName, specialty };
      }
      return { type, op, specialty };
    }
    case 'raffle_party': {
      const op = ['coin', 'dice', 'pick'].includes(obj.op) ? obj.op : null;
      if (!op) return null;
      if (op === 'pick') {
        const rawCount = typeof obj.count === 'number' && Number.isFinite(obj.count) ? Math.trunc(obj.count) : 1;
        return { type, op, count: Math.min(10, Math.max(1, rawCount)) };
      }
      return { type, op };
    }
    case 'reminder_set': {
      const text = obj.text ? String(obj.text).trim() : '';
      const rawDelay = Number(obj.delaySeconds);
      if (!text || !Number.isFinite(rawDelay) || rawDelay <= 0) return null;
      const delaySeconds = Math.min(86_400, Math.max(10, Math.trunc(rawDelay)));
      return {
        type,
        delaySeconds,
        text,
        remindAt: Date.now() + delaySeconds * 1000,
        label: formatDurationLabelIt(delaySeconds),
      };
    }
    case 'channel_radar':
      return {
        type,
        channelName: obj.channelName ? String(obj.channelName).trim() : null,
        direction: obj.direction === 'above' || obj.direction === 'below' ? obj.direction : null,
      };
    case 'briefing_control':
      return obj.op === 'start' || obj.op === 'stop' ? { type, op: obj.op } : null;
    case 'arbiter_start':
    case 'quiz_start':
    case 'quiz_leaderboard':
    case 'chat_recap':
    case 'map_show':
      return { type };
    case 'debrief_save':
      return obj.topicLabel && obj.lessonText
        ? { type, topicLabel: String(obj.topicLabel).trim(), lessonText: String(obj.lessonText).trim() }
        : null;
    case 'debrief_list':
      return { type, topicLabel: obj.topicLabel ? String(obj.topicLabel).trim() : '' };
    case 'quote_save':
      return obj.targetName && obj.quoteText
        ? { type, targetName: String(obj.targetName).trim(), quoteText: String(obj.quoteText).trim() }
        : null;
    case 'imitate_member':
      return obj.targetName
        ? { type, targetName: String(obj.targetName).trim(), prompt: obj.prompt ? String(obj.prompt).trim() : '' }
        : null;
    case 'map_pin_add':
      return obj.label && obj.district
        ? {
            type,
            kind: obj.kind === 'ally' ? 'ally' : 'enemy',
            label: String(obj.label).trim(),
            district: String(obj.district).trim(),
            plot: obj.plot ? String(obj.plot).trim() : null,
          }
        : null;
    case 'enemy_sighting':
      return obj.clanName && obj.district
        ? { type, clanName: String(obj.clanName).trim(), district: String(obj.district).trim(), notes: obj.notes ? String(obj.notes).trim() : null }
        : null;
    case 'enemy_intel':
      return obj.clanName ? { type, clanName: String(obj.clanName).trim() } : null;
    case 'read_game_id':
      return {
        type,
        targetName: obj.targetName ? String(obj.targetName).trim() : null,
        channelName: obj.channelName ? String(obj.channelName).trim() : null,
      };
    case 'whatsapp_invite': {
      const rawTarget = obj.targetName ? String(obj.targetName).trim() : '';
      const isBulk = !rawTarget || /^(?:tutti|tutti\s+quanti|chi\s+manca|nuovi|i\s+nuovi|null)$/i.test(rawTarget);
      return { type, targetName: isBulk ? null : rawTarget };
    }
    default:
      return null;
  }
}

const ROUTER_SYSTEM_PROMPT = [
  'Classifica comandi vocali Discord del clan NAPL (gioco ROB RUN) in JSON valido senza testo extra.',
  'Regole fondamentali:',
  '- Se la frase è una domanda informativa su ROB RUN (dove trovare oggetti, prezzi, guide, regole, crafting) o chiacchiera normale, rispondi ESATTAMENTE: {"type":"none"}',
  '- Correggi eventuali errori di trascrizione STT usando i nomi reali dal contesto live del server (es. "il nostro" -> "nost090909", "vocale tre" -> "Vocale #3").',
  '- Per "sotto/di sotto/stanza sotto/canale sotto/prossimo" usa SEMPRE move_relative con direction:"below" (e "sopra/precedente" -> direction:"above"), MAI move_to_channel.',
  '- Se chi parla si riferisce a sé stesso ("spostami", "mi sposti", "portami", "da me", "qui"), usa targetName:"__self__" o anchorName:"__self__".',
  '- Per leggere o dettare l\'ultimo ID / codice invito da 8 cifre dalla chat usa SEMPRE read_game_id.',
  '- "invita tutti su whatsapp / manda il qr code whatsapp / invita i nuovi su whatsapp" -> whatsapp_invite (targetName: null per invitare solo chi manca, oppure nome utente specifico).',
  '- "fai un avviso / manda un avviso / dici a tutti che ..." -> broadcast_voice; "dici agli altri / avvisa gli altri canali di/che ..." -> broadcast_voice con "othersOnly":true.',
  '- "dici ai ragazzi della vocale 3 che ... / vai in vocale 2 e digli che ... / avvisa il canale sotto che ..." -> deliver_channel_message.',
  '- "dici a Marco che ..." -> deliver_message.',
  'Azioni consentite (usa solo le chiavi indicate):',
  '{"type":"move_relative","targetName":"nome o __self__","direction":"above|below"}',
  '{"type":"move_to_user","targetName":"nome o __self__","anchorName":"nome o __self__"}',
  '{"type":"move_to_channel","targetName":"nome o __self__","channelName":"nome"}',
  '{"type":"mass_move","roleName":"ruolo o null","channelName":"nome o null","toHere":true}',
  '{"type":"role_add","targetName":"nome","roleName":"ruolo"}',
  '{"type":"role_remove","targetName":"nome","roleName":"ruolo"}',
  '{"type":"send_dm","targetName":"nome","messageText":"testo"}',
  '{"type":"deliver_channel_message","channelName":"nome canale o null","direction":"above|below|null","messageText":"testo"}',
  '{"type":"deliver_message","targetName":"nome","messageText":"testo"}',
  '{"type":"broadcast_voice","messageText":"testo","othersOnly":false}',
  '{"type":"voice_sos","districtRaw":"distretto","plot":"plot o null"}',
  '{"type":"intercom_ask","direction":"above|below|null","targetName":"canale o null","questionText":"domanda"}',
  '{"type":"stealth_toggle","enabled":true}',
  '{"type":"voice_settings","voiceId":"femminile|maschile|elsa|isabella|diego|giuseppe|null","rate":"lento|veloce|normale|null"}',
  '{"type":"translate_voice","langName":"lingua","text":"testo"}',
  '{"type":"room_lock","locked":true}',
  '{"type":"clan_inventory","op":"set|adjust|get|list","itemName":"oggetto","quantity":0,"delta":0}',
  '{"type":"lenny_tracker","op":"add|find","itemName":"oggetto"}',
  '{"type":"specialty_memory","op":"set|find","targetName":"nome","specialty":"ruolo in gioco"}',
  '{"type":"raffle_party","op":"coin|dice|pick","count":3}',
  '{"type":"quiz_start"}',
  '{"type":"quiz_leaderboard"}',
  '{"type":"chat_recap"}',
  '{"type":"reminder_set","delaySeconds":300,"text":"testo promemoria"}',
  '{"type":"channel_radar","channelName":"canale o null","direction":"above|below|null"}',
  '{"type":"briefing_control","op":"start|stop"}',
  '{"type":"arbiter_start"}',
  '{"type":"debrief_save","topicLabel":"luogo/evento","lessonText":"errore"}',
  '{"type":"debrief_list","topicLabel":""}',
  '{"type":"quote_save","targetName":"nome","quoteText":"frase"}',
  '{"type":"imitate_member","targetName":"nome","prompt":"testo"}',
  '{"type":"map_pin_add","kind":"ally|enemy","label":"nome","district":"distretto","plot":"plot o null"}',
  '{"type":"map_show"}',
  '{"type":"enemy_sighting","clanName":"clan","district":"distretto","notes":null}',
  '{"type":"enemy_intel","clanName":"clan"}',
  '{"type":"read_game_id","targetName":"nome o null","channelName":"canale o null"}',
  '{"type":"whatsapp_invite","targetName":"nome o null"}',
].join('\n');

function formatContextBlock(context) {
  if (!context || typeof context !== 'object') return '';
  const lines = [];
  if (context.currentChannelName) lines.push(`- Canale attuale: ${context.currentChannelName}`);
  if (context.callerName) lines.push(`- Chi parla: ${context.callerName}`);
  if (Array.isArray(context.voiceMembers) && context.voiceMembers.length > 0) {
    lines.push(`- Membri in vocale: ${context.voiceMembers.slice(0, 15).join(', ')}`);
  }
  if (Array.isArray(context.voiceChannels) && context.voiceChannels.length > 0) {
    lines.push(`- Canali vocali: ${context.voiceChannels.slice(0, 12).join(', ')}`);
  }
  if (Array.isArray(context.textChannels) && context.textChannels.length > 0) {
    lines.push(`- Canali testuali: ${context.textChannels.slice(0, 10).join(', ')}`);
  }
  if (Array.isArray(context.roles) && context.roles.length > 0) {
    lines.push(`- Ruoli: ${context.roles.slice(0, 15).join(', ')}`);
  }
  if (lines.length === 0) return '';
  return `\n\nContesto live del server:\n${lines.join('\n')}`;
}

export async function routeNaturalVoiceIntent(query, { config = {}, context = null } = {}) {
  if (!query) return null;
  const normalized = normalizeVoiceCommand(query);
  if (!hasPotentialActionSignal(query) && !hasPotentialActionSignal(normalized)) return null;
  if (!config.groqApiKey) return null;

  const systemContent = `${ROUTER_SYSTEM_PROMPT}${formatContextBlock(context)}`;
  const userContent = normalized && normalized.toLowerCase() !== String(query).trim().toLowerCase()
    ? `${query}\n(normalizzato: ${normalized})`
    : String(query).trim();

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.groqApiKey}`,
      },
      body: JSON.stringify({
        model: 'qwen/qwen3.8-27b',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemContent },
          { role: 'user', content: userContent },
        ],
        temperature: 0,
        max_tokens: 180,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.warn(`[intentRouter] Groq HTTP ${res.status}: ${errBody.slice(0, 140)}`);
      return null;
    }
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content?.trim() || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn(`[intentRouter] Risposta non JSON: ${raw.slice(0, 120)}`);
      return null;
    }
    const parsed = JSON.parse(jsonMatch[0]);
    return validateRoutedAction(parsed);
  } catch (err) {
    console.warn(`[intentRouter] Errore routing LLM: ${err.message}`);
    return null;
  }
}
