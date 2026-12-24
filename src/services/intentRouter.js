const ACTION_SIGNAL_REGEX = /\b(?:sposta\w*|porta\w*|metti\w*|togli\w*|leva\w*|dai|assegna\w*|ruol[oi]|canal[ei]|stanz[ae]|vocale|privato|dm|scrivi\w*|manda\w*|avvisa\w*|dici|di\s+a|chiedi\w*|chiudi\w*|blocca\w*|apri\w*|riapri\w*|sblocca\w*|stealth|silenzio|voce|lento|veloce|traduci\w*|inglese|spagnolo|francese|tedesco|russo|portoghese|magazzino|scorte|sbloccato|lenny|ricordati|ricordami|timer|sorteggia\w*|scegli\w*|testa\s+o\s+croce|dado|quiz|domanda|perso|riassumi\w*|briefing|verbale|avvistato|avvistati|nemici|debrief|lezione|errore|arbitro|decidi|litig\w*|imita\w*|come\s+farebbe|perla|tormentone|mappa|pin|segna\w*|sos|succede|stanno\s+facendo|id|codice|invit\w*|cifr\w*)\b/i;

const ALLOWED_ACTION_TYPES = new Set([
  'stealth_toggle',
  'voice_settings',
  'translate_voice',
  'voice_sos',
  'broadcast_voice',
  'send_dm',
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
]);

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
    case 'room_lock':
      return typeof obj.locked === 'boolean' ? { type, locked: obj.locked } : null;
    case 'move_relative':
      return obj.targetName && (obj.direction === 'above' || obj.direction === 'below')
        ? { type, targetName: String(obj.targetName).trim(), direction: obj.direction }
        : null;
    case 'move_to_user':
      return obj.targetName && obj.anchorName
        ? { type, targetName: String(obj.targetName).trim(), anchorName: String(obj.anchorName).trim() }
        : null;
    case 'move_to_channel':
      return obj.targetName && obj.channelName
        ? { type, targetName: String(obj.targetName).trim(), channelName: String(obj.channelName).trim() }
        : null;
    case 'role_add':
    case 'role_remove':
      return obj.targetName && obj.roleName
        ? { type, targetName: String(obj.targetName).trim(), roleName: String(obj.roleName).trim() }
        : null;
    case 'send_dm':
    case 'deliver_message':
      return obj.targetName && obj.messageText
        ? { type, targetName: String(obj.targetName).trim(), messageText: String(obj.messageText).trim() }
        : null;
    case 'broadcast_voice':
      return obj.messageText ? { type, messageText: String(obj.messageText).trim() } : null;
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
    default:
      return null;
  }
}

const ROUTER_SYSTEM_PROMPT = [
  'Classifica comandi vocali Discord del clan NAPL (gioco ROB RUN) in JSON puro senza testo extra.',
  'Se la frase è una domanda informativa sul gioco (es. dove trovare un oggetto, prezzi, guide) o chiacchiera normale, rispondi ESATTAMENTE: {"type":"none"}',
  'Azioni consentite (usa solo chiavi indicate):',
  '{"type":"move_relative","targetName":"nome o __self__","direction":"above|below"}',
  '{"type":"move_to_user","targetName":"nome o __self__","anchorName":"nome"}',
  '{"type":"move_to_channel","targetName":"nome o __self__","channelName":"nome"}',
  '{"type":"role_add|role_remove","targetName":"nome","roleName":"ruolo"}',
  '{"type":"send_dm|deliver_message","targetName":"nome","messageText":"testo"}',
  '{"type":"broadcast_voice","messageText":"testo"}',
  '{"type":"voice_sos","districtRaw":"distretto","plot":"plot opzionale"}',
  '{"type":"mass_move","roleName":null,"channelName":"nome o null","toHere":true}',
  '{"type":"intercom_ask","direction":"above|below|null","targetName":"canale o null","questionText":"domanda"}',
  '{"type":"stealth_toggle","enabled":true}',
  '{"type":"room_lock","locked":true}',
  '{"type":"channel_radar","channelName":"canale o null","direction":"above|below|null"}',
  '{"type":"briefing_control","op":"start|stop"}',
  '{"type":"arbiter_start"}',
  '{"type":"debrief_save","topicLabel":"luogo/evento","lessonText":"errore"}',
  '{"type":"quote_save","targetName":"nome","quoteText":"frase"}',
  '{"type":"imitate_member","targetName":"nome","prompt":"testo"}',
  '{"type":"map_pin_add","kind":"ally|enemy","label":"nome","district":"distretto","plot":"plot o null"}',
  '{"type":"map_show"}',
  '{"type":"enemy_sighting","clanName":"clan","district":"distretto"}',
  '{"type":"enemy_intel","clanName":"clan"}',
  '{"type":"read_game_id","targetName":"nome o null","channelName":"canale o null"}',
  '{"type":"chat_recap"}',
  '{"type":"quiz_start"}',
].join('\n');

export async function routeNaturalVoiceIntent(query, { config = {} } = {}) {
  if (!query || !hasPotentialActionSignal(query)) return null;
  if (!config.groqApiKey) return null;

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.groqApiKey}`,
      },
      body: JSON.stringify({
        model: 'qwen/qwen3.8-27b',
        messages: [
          { role: 'system', content: ROUTER_SYSTEM_PROMPT },
          { role: 'user', content: query },
        ],
        temperature: 0,
        max_tokens: 95,
      }),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content?.trim() || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);
    return validateRoutedAction(parsed);
  } catch {
    return null;
  }
}
