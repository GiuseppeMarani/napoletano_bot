import { AttachmentBuilder, ChannelType, PermissionFlagsBits } from 'discord.js';
import { ALL_DISTRICTS_CHOICES } from '../data/robrunData.js';
import { summarizeRecentGuildActivity } from './chatSummaryService.js';
import {
  findBestMember,
  findBestRole,
  findBestVoiceChannel,
  findRelativeVoiceChannel,
  scoreFuzzyMatch,
} from './discordFuzzy.js';
import { sendDirectMessage } from './dmService.js';
import { analyzeEnemyIntel, recordEnemySighting } from './enemyIntelService.js';
import { findLatestGameInviteId, formatInviteIdForSpeech } from './gameIdService.js';
import { normalizeItalianNumbers } from './italianNumbers.js';
import { normalizeNeapolitanToItalian } from './neapolitanService.js';
import { pickQuizQuestion } from './quizService.js';
import { parseSpokenReminder } from './reminderParser.js';
import { renderTacticalMapPng } from './tacticalMapService.js';
import { resolveTargetLanguage, translateText } from './translateService.js';
import { inviteMissingMembersToWhatsapp, sendWhatsappQrToMember } from './whatsappService.js';
import { buildSosMessagePayload } from '../utils/embeds.js';

const CLAN_LEADER_REGEX = /\b(?:davide|juky)\b/i;
const INFINITIVE_START_REGEX = /^(?:[a-zàèéìòù]{2,}(?:are|ere|ire|arsi|ersi|irsi))\b/i;
const NON_INFINITIVE_ARE_REGEX = /^(?:mare|cuore|padre|madre|altare|militare|cellulare|particolare|regolare|popolare|nucleare|solare|lunare|polare|miliardare|biliare)\b/i;

export function isClanLeader(member, { db = null, guildId = null } = {}) {
  const candidates = [
    member?.displayName,
    member?.user?.globalName,
    member?.user?.username,
  ].filter(Boolean);

  if (db && guildId && member?.id) {
    const clanRow = db.getMember?.(guildId, member.id);
    if (clanRow?.ign) candidates.push(clanRow.ign);
  }
  return candidates.some((c) => CLAN_LEADER_REGEX.test(String(c)));
}

export function formatSpeakerLabel(member, { db = null, guildId = null } = {}) {
  const name = member?.displayName || member?.user?.globalName || member?.user?.username || 'Qualcuno';
  return isClanLeader(member, { db, guildId }) ? `Il capo del clan ${name}` : name;
}

export function formatAnnouncementSpeech(member, rawMessage, { connector = null, db = null, guildId = null } = {}) {
  const cleanMsg = String(rawMessage ?? '').trim().replace(/[.!?]+$/g, '');
  const speaker = formatSpeakerLabel(member, { db, guildId });
  if (!cleanMsg) return `${speaker} vi sta chiamando`;

  const isInfinitive =
    connector === 'di' ||
    (INFINITIVE_START_REGEX.test(cleanMsg) && !NON_INFINITIVE_ARE_REGEX.test(cleanMsg));

  if (isInfinitive) {
    return `${speaker} dice di ${cleanMsg}.`;
  }
  if (connector === 'che') {
    const transformed = transformMessageForRecipient(cleanMsg);
    return `${speaker} dice che ${transformed}.`;
  }
  const transformed = transformMessageForRecipient(cleanMsg);
  return `${speaker} dice che ${transformed}.`;
}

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

const POLITE_OPENER_REGEX = /^(?:(?:ehi|hey|ei|oh|o|bro|fra|frate|uaglio|uagliu|guaglio|scusa|senti(?:\s+un\s+po)?|aspetta|allora|per\s+favore|per\s+cortesia|per\s+piacere|gentilmente|fammi\s+un\s+favore|fai\s+una\s+cosa|un\s+attimo)[,:\s]+)+/i;
const POLITE_SUFFIX_REGEX = /\s+(?:per\s+favore|per\s+cortesia|per\s+piacere|gentilmente|grazie)$/i;

const SELF_MOVE_DEST_PREFIX_REGEX = /^(?:nel|nella|in|su|sul|sulla|al|alla|da|con|dove|qui|qua|di\s+sotto|di\s+sopra|sotto|sopra|gi[uù]|su|prossimo|successivo|precedente)\b/i;

const POLITE_INFINITIVE_MAP = {
  leggermi: 'leggimi',
  leggere: 'leggi',
  dettarmi: 'dettami',
  dettare: 'detta',
  dirmi: 'dimmi',
  dire: 'dici',
  scrivere: 'scrivi',
  inviare: 'invia',
  darmi: 'dammi',
  dare: 'dai',
  assegnare: 'assegna',
  togliere: 'togli',
  rimuovere: 'rimuovi',
  levare: 'leva',
  chiudere: 'chiudi',
  bloccare: 'blocca',
  aprire: 'apri',
  riaprire: 'riapri',
  sbloccare: 'sblocca',
  tradurre: 'traduci',
  ricordarmi: 'ricordami',
  ricordare: 'ricordami',
  avvisarmi: 'avvisami',
  avvisare: 'avvisa',
  chiedere: 'chiedi',
  radunare: 'raduna',
  riunire: 'riunisci',
  riassumere: 'riassumi',
  sorteggiare: 'sorteggia',
  scegliere: 'scegli',
  estrarre: 'estrai',
  tirare: 'tira',
  lanciare: 'lancia',
  mostrare: 'mostra',
  imitare: 'imita',
  segnare: 'segna',
  salvare: 'salva',
  cambiare: 'cambia',
  usare: 'usa',
  registrare: 'registra',
  fermare: 'ferma',
  fare: 'fai',
  annunciare: 'annuncia',
  riferire: 'riferisci',
  comunicare: 'comunica',
  avvertire: 'avvisa',
  entrare: 'entra',
  andare: 'vai',
};

const MOVE_INF_TO_IMP = {
  spostarmi: { self: 'spostami', other: 'spostami' },
  spostare: { self: 'spostami', other: 'sposta' },
  portarmi: { self: 'portami', other: 'portami' },
  portare: { self: 'portami', other: 'porta' },
  mettermi: { self: 'mettimi', other: 'mettimi' },
  mettere: { self: 'mettimi', other: 'metti' },
  mandarmi: { self: 'mandami', other: 'mandami' },
  mandare: { self: 'mandami', other: 'manda' },
};

const MOVE_CLITIC_TO_IMP = {
  sposti: { self: 'spostami', other: 'sposta' },
  porti: { self: 'portami', other: 'porta' },
  metti: { self: 'mettimi', other: 'metti' },
  mandi: { self: 'mandami', other: 'manda' },
};

/**
 * Normalizes natural spoken Italian / Neapolitan / STT-glued voice commands
 * into clean imperative forms before deterministic regex matching and LLM routing.
 */
export function normalizeVoiceCommand(rawQuery) {
  let text = normalizeItalianNumbers(normalizeNeapolitanToItalian(String(rawQuery ?? '')))
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';

  // Fix glued / ASR-split Italian voice words
  text = text
    .replace(/\binvocale\b|\binvo\s+cale\b/gi, 'in vocale')
    .replace(/\bnelcanale\b/gi, 'nel canale')
    .replace(/\bnellavocale\b/gi, 'nella vocale')
    .replace(/\bnellastanza\b/gi, 'nella stanza')
    .replace(/\bincanale\b/gi, 'in canale')
    .replace(/\binstanza\b/gi, 'in stanza')
    .replace(/\bnelvocale\b/gi, 'nel vocale')
    .replace(/\bquisotto\b/gi, 'qui sotto')
    .replace(/\bquisopra\b/gi, 'qui sopra')
    .replace(/\bdisotto\b/gi, 'di sotto')
    .replace(/\bdisopra\b/gi, 'di sopra')
    .replace(/\bsottocanale\b/gi, 'sotto canale')
    .replace(/\bcanalesotto\b/gi, 'canale sotto')
    .replace(/\bcanalesopra\b/gi, 'canale sopra')
    .replace(/\ba\s+gli\s+altri\b/gi, 'agli altri')
    .replace(/\b(?:whats\s+app|what['’]s\s+app|wazap|wazzap|uozzap|uozzapp)\b/gi, 'whatsapp')
    .replace(/\b(?:qr\s*code|qrcode|codice\s+qr)\b/gi, 'qr code');

  // Strip leading politeness / discourse openers iteratively
  for (let i = 0; i < 3; i++) {
    const next = text.replace(POLITE_OPENER_REGEX, '').trim();
    if (next === text) break;
    text = next;
  }

  // Strip trailing safe politeness suffixes
  for (let i = 0; i < 2; i++) {
    const next = text.replace(POLITE_SUFFIX_REGEX, '').trim();
    if (next === text) break;
    text = next;
  }

  // Normalize spoken obligation / request openers ("voglio che...", "che deve fare un avviso...")
  text = text
    .replace(/^(?:voglio\s+che|vorrei\s+che|ti\s+chiedo\s+di|che\s+deve|che\s+devi)\s+/i, '');

  // Normalize polite multi-word modal idioms
  text = text
    .replace(/^(?:mi\s+)?(?:puoi|potresti|riesci\s+a|riusciresti\s+a|devi|deve|dovresti)\s+(?:gentilmente\s+|un\s+attimo\s+)?andare\s+a\s+dire\b/i, 'dici')
    .replace(/^(?:mi\s+)?(?:puoi|potresti|riesci\s+a|riusciresti\s+a)\s+(?:gentilmente\s+|un\s+attimo\s+)?far(?:e)?\s+vedere\b/i, 'mostra');

  // Normalize polite / obligation modal + infinitive constructions
  const modalMatch = text.match(/^(?:(mi|ci)\s+)?(?:puoi|potresti|riesci\s+a|riusciresti\s+a|vuoi|vorresti|prova\s+a|devi|deve|dovresti|dovrai|bisogna|vai\s+a)\s+(?:gentilmente\s+|un\s+attimo\s+)?([a-zàèéìòù]+)(.*)$/i);
  if (modalMatch) {
    const clitic = (modalMatch[1] || '').toLowerCase();
    const verb = modalMatch[2].toLowerCase();
    const restRaw = (modalMatch[3] || '').trim();
    if (Object.hasOwn(MOVE_INF_TO_IMP, verb)) {
      const mapping = MOVE_INF_TO_IMP[verb];
      if (clitic === 'ci') {
        text = `sposta tutti ${restRaw}`.trim();
      } else if (clitic === 'mi' && (!restRaw || SELF_MOVE_DEST_PREFIX_REGEX.test(restRaw))) {
        text = `${mapping.self} ${restRaw}`.trim();
      } else if (verb.endsWith('mi')) {
        text = `${mapping.self} ${restRaw}`.trim();
      } else {
        text = `${mapping.other} ${restRaw}`.trim();
      }
    } else if (Object.hasOwn(POLITE_INFINITIVE_MAP, verb)) {
      const imp = POLITE_INFINITIVE_MAP[verb];
      if (clitic === 'mi' && imp === 'leggi') {
        text = `leggimi ${restRaw}`.trim();
      } else if (clitic === 'mi' && imp === 'detta') {
        text = `dettami ${restRaw}`.trim();
      } else if (clitic === 'mi' && imp === 'dai') {
        text = `dammi ${restRaw}`.trim();
      } else if (clitic === 'mi' && imp === 'dici') {
        text = `dimmi ${restRaw}`.trim();
      } else {
        text = `${imp} ${restRaw}`.trim();
      }
    }
  }

  // Normalize spoken Italian clitic forms at start
  const miMoveMatch = text.match(/^mi\s+(sposti|porti|metti|mandi)\s+(.+)$/i);
  if (miMoveMatch) {
    const verb = miMoveMatch[1].toLowerCase();
    const rest = miMoveMatch[2].trim();
    const mapping = MOVE_CLITIC_TO_IMP[verb];
    if (mapping) {
      text = SELF_MOVE_DEST_PREFIX_REGEX.test(rest)
        ? `${mapping.self} ${rest}`
        : `${mapping.other} ${rest}`;
    }
  } else {
    text = text
      .replace(/^mi\s+leggi\b/i, 'leggimi')
      .replace(/^mi\s+detti\b/i, 'dettami')
      .replace(/^mi\s+dai\b/i, 'dammi')
      .replace(/^mi\s+dici\b/i, 'dimmi')
      .replace(/^mi\s+ripeti\b/i, 'ripetimi')
      .replace(/^mi\s+ricordi\b/i, 'ricordami')
      .replace(/^mi\s+avvisi\b/i, 'avvisami')
      .replace(/^mi\s+traduci\b/i, 'traduci')
      .replace(/^mi\s+riassumi\b/i, 'riassumi')
      .replace(/^mi\s+mostri\b/i, 'mostra')
      .replace(/^mi\s+fai\s+vedere\b/i, 'mostra')
      .replace(/^mi\s+fai\s+una\s+domanda\b/i, 'fammi una domanda')
      .replace(/^ci\s+(?:sposti|porti|metti|raduni|riunisci)(?:\s+tutti)?\b/i, 'sposta tutti');
  }

  // Normalize spoken imperative variants of "dire" before prepositions/pronouns
  text = text.replace(
    /^(?:di['’]|d[iì]|digli|dirgli|dille|dirle)\s+(?=(?:a|ad|ai|agli|alle|al|alla|nel|nella|nello|in|su|sul|sulla|tutti)\b)/i,
    'dici ',
  );

  // Remove redundant "a" after move verbs (keep "metti a <user> il ruolo <role>" intact!)
  if (/^(?:sposta|porta|manda)\s+a\s+/i.test(text)) {
    text = text.replace(/^(sposta|porta|manda)\s+a\s+/i, '$1 ');
  } else if (/^metti\s+a\s+/i.test(text) && !/\bruolo\b/i.test(text)) {
    text = text.replace(/^(metti)\s+a\s+/i, '$1 ');
  }

  return text.replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
}

const SMALL_NUM_WORDS = {
  un: 1,
  uno: 1,
  una: 1,
  due: 2,
  tre: 3,
  quattro: 4,
  cinque: 5,
  sei: 6,
  sette: 7,
  otto: 8,
  nove: 9,
  dieci: 10,
  undici: 11,
  dodici: 12,
  quindici: 15,
  venti: 20,
  trenta: 30,
};

function parseQty(raw) {
  const s = String(raw ?? '').toLowerCase().trim();
  if (/^\d+$/.test(s)) return Number.parseInt(s, 10);
  return SMALL_NUM_WORDS[s] ?? null;
}

function findBestTextChannel(guild, rawName) {
  if (!guild?.channels?.cache || !rawName) return null;
  const target = String(rawName).trim();
  let best = null;
  let bestScore = 0;
  for (const ch of guild.channels.cache.values()) {
    if (ch.type !== ChannelType.GuildText) continue;
    const score = scoreFuzzyMatch(target, ch.name);
    if (score > bestScore) {
      bestScore = score;
      best = ch;
    }
  }
  return bestScore >= 55 ? best : null;
}

const ACTION_INTENT_REGEX = /^(?:sposta|spostami|porta|portami|metti|mettimi|manda|mandami|raduna|riunisci|sorteggia|scegli|estrai|dai\s+(?:il\s+)?ruolo|togli\s+(?:il\s+)?ruolo|rimuovi\s+(?:il\s+)?ruolo|leva\s+(?:il\s+)?ruolo|dici\s+(?:a|ad|ai|agli|alle|al|alla|nel|nella|in|tutti)|di['’]?\s+(?:a|ad|ai|agli|alle|al|alla|nel|nella|in|tutti)|d[iì]\s+(?:a|ad|ai|agli|alle|al|alla|nel|nella|in|tutti)|digli|dirgli|dille|dirle|vai\s+a\s+dire|manda\s+a\s+dire|vai\s+(?:in|nel|nella)\s+(?:vocale|canale|stanza)|entra\s+(?:in|nel|nella)\s+(?:vocale|canale|stanza)|fai\s+(?:un\s+)?(?:avviso|annuncio)|manda\s+(?:un\s+)?(?:avviso|annuncio)|lancia\s+(?:un\s+)?(?:avviso|annuncio)|annuncia|avviso|annuncio|fai\s+sapere|avvisa|avverti|comunica|riferisci|scrivi\s+in\s+privato|manda\s+un\s+dm|invita\w*.*whatsapp|(?:manda|invia)\s+(?:il\s+)?qr|chiedi\s+(?:a|ad|in|nel|nella)|chiudi\s+(?:la|il|quest[ao]|qui)|blocca\s+(?:la|il|quest[ao]|qui)|riapri\s+(?:la|il|quest[ao]|qui)|sblocca\s+(?:la|il|quest[ao]|qui)|traduci\s+in|ricordami|avvisami|metti\s+(?:un\s+)?timer|rallenta|accelera|registra\s+(?:il\s+)?briefing|inizia\s+(?:il\s+)?briefing|fine\s+briefing|stampa\s+(?:il\s+)?verbale|debrief|salva\s+(?:la\s+|questa\s+)?perla|imita|rispondi\s+come\s+farebbe|ascolta\s+tutti\s+e\s+(?:due|2)|fai\s+da\s+arbitro|segna\s+base|mostra\s+(?:la\s+)?mappa|abbiamo\s+avvistato|abbiamo\s+\d+|ho\s+sbloccato|leggi\s+l'?(?:ultimo\s+)?id|leggimi\s+l'?(?:ultimo\s+)?id|detta|dettami|ultimo\s+id|codice\s+invito)\b/i;

export function parseChannelDest(rawDest) {
  let cleaned = String(rawDest ?? '')
    .replace(/^(?:(?:a|ad|ai|agli|alle)\s+)?(?:i\s+ragazzi|ragazzi|quelli|tutti\s+quelli|la\s+gente|il\s+gruppo|la\s+squadra|il\s+team|chi\s+sta|chi\s+[eè])\s+(?:di|della|del|dello|dell['’]|in|nel|nella|nello|su|sul|sulla|al|alla)\s+/i, '')
    .replace(/^(?:il|la|lo|l'|nel|nella|al|alla|in|di|della|del|dello|dell['’])\s+/i, '')
    .replace(/[.,!?]+$/g, '')
    .trim();

  const relMatch = cleaned.match(/^(?:(?:canale|stanza|vocale)\s+)?(?:di\s+|qui\s+|qua\s+)?(sotto|prossimo|successivo|gi[uù]|sopra|precedente)$/i);
  if (relMatch) {
    return {
      channelName: null,
      direction: /sopra|precedente/i.test(relMatch[1]) ? 'above' : 'below',
    };
  }
  return { channelName: cleaned || null, direction: null };
}

export function looksLikeVoiceAction(rawQuery) {
  const q = normalizeVoiceCommand(rawQuery);
  return ACTION_INTENT_REGEX.test(q);
}

export function getVoiceActionRetryHint(rawQuery) {
  const q = normalizeVoiceCommand(rawQuery);
  if (/\b(?:whatsapp|qr)\b/i.test(q)) {
    return 'Dimmi ad esempio: invita tutti su WhatsApp, oppure manda il QR code WhatsApp a Marco.';
  }
  if (/\b(?:avvis|annunci|broadcast)\b/i.test(q)) {
    return 'Dimmi pure cosa devo annunciare e a chi: ad esempio "avvisa tutti che partiamo" oppure "dici in vocale 3 che arriviamo".';
  }
  if (/\bruol[oi]\b/i.test(q)) {
    return 'Non ho capito bene il ruolo o il nome. Dimmi ad esempio: dai il ruolo Raider a Marco.';
  }
  if (/^(?:sposta|spostami|porta|portami|metti|mettimi|manda|mandami|raduna|riunisci)\b/i.test(q)) {
    return 'Non ho capito bene chi spostare o in quale canale. Ripetimi nome e canale.';
  }
  if (/\b(?:dm|privato|scrivi|dici|riferisci|avvisa|comunica)\b/i.test(q)) {
    return 'Non ho capito a chi scrivere o cosa dire. Ripetimi destinatario e messaggio.';
  }
  if (/\b(?:id|codice|cifre|invit)\b/i.test(q)) {
    return 'Non ho capito di chi leggere l\'ID. Dimmi ad esempio: leggi l\'ultimo ID di Marco.';
  }
  return 'Non ho capito bene il comando, ripetimelo più chiaro.';
}

export function parseVoiceAction(rawQuery) {
  const q = normalizeVoiceCommand(rawQuery);
  if (!q) return null;

  // 0. Read latest 8-digit in-game invite ID from text channels
  const idMatch = q.match(/^(?:(?:leggi|leggimi|detta|dettami|dimmi|dammi|ripeti|ripetimi|passami|qual\s+[eè]|quale\s+[eè]|trova)\s+(?:l[' ]?\s*)?)?(?:ultimo\s+(?:id|codice)(?:\s+(?:per\s+invitare|da\s+invitare|invito))?|id\s+(?:per\s+invitare|da\s+invitare|invito|gioco|in\s+game|mandato|inviato|in\s+chat|(?:da\s+|di\s+)?8\s+cifre)|codice\s+(?:per\s+invitare|da\s+invitare|invito)|numero\s+per\s+invitare|id)(?:\s+(?:di|mandato\s+da|inviato\s+da)\s+([a-z0-9_.-]+))?(?:\s+(?:in|nel\s+canale|su)\s+([a-z0-9_ -]+))?(?:\s+(?:che\s+(?:hanno|ha)\s+(?:mandato|inviato)|in\s+chat|nel\s+canale\s+testuale|in\s+game|nel\s+gioco))?$/i);
  if (idMatch) {
    const rawUser = idMatch[1]?.trim() || null;
    const rawCh = idMatch[2]?.trim() || null;
    const ignoreCh = rawCh && /^(?:chat|testo|canale\s+testuale|game|gioco)$/i.test(rawCh);
    return {
      type: 'read_game_id',
      targetName: rawUser && !/^(?:8\s+cifre|gioco|chat|invitare|invito)$/i.test(rawUser) ? cleanTarget(rawUser) : null,
      channelName: ignoreCh ? null : rawCh,
    };
  }

  // W. WhatsApp QR Invite (missing-only broadcast or single user)
  const waMissingRegex = /^(?:invita(?:\s+(?:tutti|tutti\s+quanti|i\s+nuovi|quelli\s+nuovi|tutti\s+quelli\s+nuovi|chi\s+manca|quelli\s+che\s+mancano|tutti\s+quelli\s+che\s+mancano|il\s+clan|il\s+server|i\s+membri))?\s+(?:su|nel\s+gruppo(?:\s+di)?|al\s+gruppo(?:\s+di)?)\s+whatsapp|(?:manda|invia)\s+(?:il\s+)?(?:qr(?:\s+code)?|invito)\s+(?:di\s+)?whatsapp(?:\s+(?:a\s+tutti|a\s+chi\s+manca|ai\s+nuovi|in\s+privato))?|(?:manda|invia)\s+(?:il\s+)?qr(?:\s+code)?\s+(?:a\s+tutti|a\s+chi\s+manca|ai\s+nuovi))$/i;
  if (waMissingRegex.test(q)) {
    return { type: 'whatsapp_invite', targetName: null };
  }
  const waTargetMatch = q.match(/^(?:invita|manda(?:\s+il)?\s+qr(?:\s+code)?(?:\s+(?:di\s+)?whatsapp)?\s+(?:a|ad)|invia(?:\s+il)?\s+qr(?:\s+code)?(?:\s+(?:di\s+)?whatsapp)?\s+(?:a|ad))\s+(.+?)\s+(?:su|nel\s+gruppo(?:\s+di)?|al\s+gruppo(?:\s+di)?)\s+whatsapp$/i)
    || q.match(/^(?:manda|invia)\s+(?:il\s+)?qr(?:\s+code)?(?:\s+(?:di\s+)?whatsapp)?\s+(?:a|ad)\s+(.+)$/i);
  if (waTargetMatch) {
    const rawTarget = cleanTarget(waTargetMatch[1]);
    const isAllOrMissing = /^(?:tutti|tutti\s+quanti|i\s+nuovi|quelli\s+nuovi|chi\s+manca|quelli\s+che\s+mancano|tutti\s+quelli\s+che\s+mancano|il\s+clan|il\s+server|i\s+membri)$/i.test(rawTarget);
    return { type: 'whatsapp_invite', targetName: isAllOrMissing ? null : rawTarget };
  }

  // A. Stealth mode toggle
  if (/\b(?:modalit[aà]\s+stealth|solo\s+in\s+chat|rispondi(?:mi)?\s+solo\s+in\s+chat|attiva\s+stealth|stai\s+in\s+silenzio)\b/i.test(q)) {
    return { type: 'stealth_toggle', enabled: true };
  }
  if (/\b(?:disattiva\s+stealth|togli\s+stealth|esci\s+da(?:lla)?\s+stealth|torna\s+a\s+parlare|parla\s+a\s+voce)\b/i.test(q)) {
    return { type: 'stealth_toggle', enabled: false };
  }

  // B. Voice selection & speech rate
  const voiceChange = q.match(/\b(?:usa|metti|cambia)(?:\s+la)?\s+voce\s+(femminile|maschile|elsa|isabella|diego|giuseppe)\b/i);
  if (voiceChange) {
    const pick = voiceChange[1].toLowerCase();
    const voiceMap = {
      femminile: 'it-IT-ElsaNeural',
      elsa: 'it-IT-ElsaNeural',
      isabella: 'it-IT-IsabellaNeural',
      maschile: 'it-IT-GiuseppeMultilingualNeural',
      giuseppe: 'it-IT-GiuseppeMultilingualNeural',
      diego: 'it-IT-DiegoNeural',
    };
    return { type: 'voice_settings', voiceId: voiceMap[pick] };
  }
  if (/\b(?:parla\s+(?:pi[uù]\s+)?(?:lento|piano|lentamente)|rallenta|vai\s+pi[uù]\s+(?:piano|lento))\b/i.test(q)) {
    return { type: 'voice_settings', rate: '-12%' };
  }
  if (/\b(?:parla\s+(?:pi[uù]\s+)?(?:veloce|velocemente|rapido)|accelera|vai\s+pi[uù]\s+(?:veloce|rapido))\b/i.test(q)) {
    return { type: 'voice_settings', rate: '+12%' };
  }
  if (/\b(?:velocit[aà]\s+normale|torna\s+a\s+velocit[aà]\s+normale)\b/i.test(q)) {
    return { type: 'voice_settings', rate: '+0%' };
  }

  // C. Instant voice translator
  const trMatch = q.match(/^(?:traduci|come\s+si\s+dice)\s+in\s+([a-zàèéìòù]+)[:\s]+(.+)$/i);
  if (trMatch) {
    return { type: 'translate_voice', langName: trMatch[1].trim(), text: trMatch[2].trim() };
  }

  // D. Voice SOS hand-free
  const sosMatch = q.match(/^(?:lancia\s+(?:un\s+)?)?(?:sos|allarme\s+raid)\s+(?:a|in|nel|nella|su)?\s*([a-z0-9' -]+?)(?:\s+plot\s*([a-z0-9-]+))?$/i);
  if (sosMatch && sosMatch[1]) {
    return {
      type: 'voice_sos',
      districtRaw: sosMatch[1].trim(),
      plot: sosMatch[2]?.trim() || null,
    };
  }

  // E0. Channel-targeted announcement / message (BEFORE generic broadcast & deliver_message!)
  const chMsgGroup = q.match(/^(?:dici|di['’]?|d[iì]|digli|avvisa|avverti|comunica|riferisci|fai\s+sapere|fai\s+un\s+(?:avviso|annuncio)|manda\s+un\s+(?:avviso|annuncio)|lancia\s+un\s+(?:avviso|annuncio))\s+(?:(?:a|ad|ai|agli|alle)\s+)?(?:i\s+ragazzi|ragazzi|quelli|tutti\s+quelli|la\s+gente|il\s+gruppo|la\s+squadra|il\s+team|chi\s+sta|chi\s+[eè])\s+(?:di|della|del|dello|dell['’]|in|nel|nella|nello|su|sul|sulla|al|alla)\s+(.+?)\s+(?:che|di|:)\s+(.+)$/i);
  if (chMsgGroup) {
    const dest = parseChannelDest(chMsgGroup[1]);
    const messageText = chMsgGroup[2].trim();
    if (messageText && (dest.channelName || dest.direction)) {
      return { type: 'deliver_channel_message', ...dest, messageText };
    }
  }
  const chMsgDirect = q.match(/^(?:dici|di['’]?|d[iì]|digli|avvisa|avverti|comunica|riferisci|fai\s+sapere|fai\s+un\s+(?:avviso|annuncio)|manda\s+un\s+(?:avviso|annuncio)|lancia\s+un\s+(?:avviso|annuncio))\s+(?:in|nel|nella|nello|al|alla|su|sul|sulla)\s+((?:(?:canale|vocale|stanza|room)\s+[^:]+?)|(?:(?:quello|quella)\s+)?(?:di\s+|qui\s+)?(?:sotto|sopra))\s+(?:che|di|:)\s+(.+)$/i);
  if (chMsgDirect) {
    const dest = parseChannelDest(chMsgDirect[1]);
    const messageText = chMsgDirect[2].trim();
    if (messageText && (dest.channelName || dest.direction)) {
      return { type: 'deliver_channel_message', ...dest, messageText };
    }
  }
  const chMsgGo = q.match(/^(?:vai|entra|passa|salta)\s+(?:in|nel|nella|nello|al|alla|su|sul|sulla|di)\s+(.+?)\s+(?:e|a)\s+(?:dici|di['’]?|d[iì]|digli|dirgli|dille|avvisa|avvisali|avvisarli|avverti|avvertili|comunica|riferisci|fai\s+sapere|fai\s+un\s+(?:avviso|annuncio)|di\s+loro)\s*(?:che|di|:)?\s+(.+)$/i);
  if (chMsgGo) {
    const dest = parseChannelDest(chMsgGo[1]);
    const messageText = chMsgGo[2].trim();
    if (messageText && (dest.channelName || dest.direction)) {
      return { type: 'deliver_channel_message', ...dest, messageText };
    }
  }

  // E. Broadcast across OTHER active voice channels ("dici agli altri di venire a casa")
  const bcOthers = q.match(/^(?:avvisa|avverti|comunica|dici|di['’]?|d[iì]|digli|riferisci|fai\s+sapere|annuncia|broadcast|fai\s+un\s+(?:avviso|annuncio)|manda\s+un\s+(?:avviso|annuncio))\s+(?:(?:a|ad|agli|negli|nelle|in|su)\s+)?(?:gli\s+altri(?:\s+(?:canali(?:\s+vocali)?|ragazzi|giocatori|membri))?|altri(?:\s+(?:canali(?:\s+vocali)?|ragazzi|giocatori|membri))?|le\s+altre\s+(?:vocali|stanze)|altre\s+(?:vocali|stanze)|l['’]altro\s+canale|l['’]altra\s+(?:vocale|stanza))(?:\s+(che|di|:))?\s+(.+)$/i);
  if (bcOthers) {
    return {
      type: 'broadcast_voice',
      messageText: bcOthers[2].trim(),
      othersOnly: true,
    };
  }

  // E. Broadcast across all active voice channels
  const bcMatch = q.match(/^(?:avvisa|avverti|comunica|dici|di['’]?|d[iì]|digli|riferisci|fai\s+sapere|annuncia|broadcast)\s+(?:a\s+|ad\s+)?(?:tutti\s+i\s+canali(?:\s+vocali)?|tutti\s+i\s+ragazzi|tutti\s+in\s+vocale|tutto\s+il\s+clan|tutti\s+quanti|tutti\s+quanto|tutti)(?:\s+(?:che|di|:))?\s+(.+)$/i);
  if (bcMatch) {
    return { type: 'broadcast_voice', messageText: bcMatch[1].trim() };
  }
  const bcAnnounce = q.match(/^(?:(?:fai|manda|invia|lancia)\s+(?:un\s+)?(?:avviso|annuncio)|annuncia)(?:\s+(?:generale|vocale|a\s+tutti(?:\s+i\s+canali|\s+i\s+ragazzi|\s+quanti)?|in\s+tutti\s+i\s+canali|al\s+clan))?(?:\s+(?:che|di|:))?\s+(.+)$/i);
  if (bcAnnounce) {
    return { type: 'broadcast_voice', messageText: bcAnnounce[1].trim() };
  }

  // F. Direct Message (DM) via voice
  const dmMatch = q.match(/^(?:scrivi|manda(?:\s+un)?\s+(?:dm|messaggio\s+privato)|invia(?:\s+un)?\s+dm)\s+(?:in\s+privato\s+)?(?:a|ad)\s+(.+?)\s+(?:che|di|:)\s+(.+)$/i);
  if (dmMatch) {
    return { type: 'send_dm', targetName: cleanTarget(dmMatch[1]), messageText: dmMatch[2].trim() };
  }

  // G. Intercom bridge between channels ("chiedi a Vocale 2 se sono pronti")
  const intercomRel = q.match(/^chiedi\s+(?:al|nel|nella|in)\s+(?:canale|stanza|vocale)\s+(?:di\s+)?(sotto|sopra)\s+(?:se|di|quanto|quando|che|dove|come)\s+(.+)$/i)
    || q.match(/^chiedi\s+(?:di\s+|qui\s+)?(sotto|sopra)\s+(?:se|di|quanto|quando|che|dove|come)\s+(.+)$/i);
  if (intercomRel) {
    return {
      type: 'intercom_ask',
      direction: intercomRel[1].toLowerCase() === 'sopra' ? 'above' : 'below',
      targetName: null,
      questionText: q.slice(q.indexOf(intercomRel[2]) - 3).trim(),
    };
  }
  const intercomMatch = q.match(/^chiedi\s+(?:a|ad|in|nel|nella)\s+(.+?)\s+(se|di|quando|quanto|dove|come|chi|che)\s+(.+)$/i);
  if (intercomMatch) {
    return {
      type: 'intercom_ask',
      direction: null,
      targetName: cleanTarget(intercomMatch[1]),
      questionText: `${intercomMatch[2]} ${intercomMatch[3]}`.trim(),
    };
  }

  // H. Lock / Unlock voice room
  if (/^(?:chiudi|blocca)(?:\s+un\s+attimo)?\s+(?:la\s+stanza|il\s+canale|questa\s+stanza|questo\s+canale|la\s+vocale|questa\s+vocale|questo\s+vocale|la\s+room|qui)(?:\s+(?:che|cos[iì]|perch[eé]|un\s+attimo).*)?$/i.test(q)) {
    return { type: 'room_lock', locked: true };
  }
  if (/^(?:riapri|apri|sblocca)(?:\s+un\s+attimo)?\s+(?:la\s+stanza|il\s+canale|questa\s+stanza|questo\s+canale|la\s+vocale|questa\s+vocale|questo\s+vocale|la\s+room|qui)(?:\s+(?:che|cos[iì]|perch[eé]|un\s+attimo).*)?$/i.test(q)) {
    return { type: 'room_lock', locked: false };
  }

  // I. Shared Clan Inventory
  const invSet = q.match(/^abbiamo\s+(\d+|un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|quindici|venti|trenta)\s+(.+?)(?:\s+in\s+(?:base|magazzino))?$/i);
  if (invSet) {
    const qty = parseQty(invSet[1]);
    if (qty !== null) {
      return { type: 'clan_inventory', op: 'set', quantity: qty, itemName: invSet[2].trim() };
    }
  }
  const invAdj = q.match(/^(aggiungi|togli|leva|usa|consuma)\s+(\d+|un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|quindici|venti)\s+(.+?)(?:\s+(?:al|in|dal)\s+(?:base|magazzino))?$/i);
  if (invAdj && !/\bruolo\b/i.test(q)) {
    const qty = parseQty(invAdj[2]);
    if (qty !== null) {
      const sign = /aggiungi/i.test(invAdj[1]) ? 1 : -1;
      return { type: 'clan_inventory', op: 'adjust', delta: sign * qty, itemName: invAdj[3].trim() };
    }
  }
  if (/\b(?:cosa\s+abbiamo\s+in\s+magazzino|stato\s+magazzino|elenca\s+(?:il\s+)?magazzino|scorte\s+del\s+clan)\b/i.test(q)) {
    return { type: 'clan_inventory', op: 'list' };
  }
  const invGet = q.match(/^quant[ie]\s+(.+?)\s+(?:abbiamo|ci\s+sono)(?:\s+in\s+(?:base|magazzino))?$/i);
  if (invGet && !/\b(?:servono|online|giocatori|decoder\s+servono)\b/i.test(q)) {
    return { type: 'clan_inventory', op: 'get', itemName: invGet[1].trim() };
  }

  // J. Lenny Tree Clan Tracker
  const lennyAdd = q.match(/^(?:segna\s+che\s+)?ho\s+sbloccato\s+(.+?)(?:\s+(?:da|su|nell'albero\s+di)\s+lenny)?$/i);
  if (lennyAdd) {
    return { type: 'lenny_tracker', op: 'add', itemName: lennyAdd[1].trim() };
  }
  const lennyFind = q.match(/^chi(?:\s+del\s+clan)?\s+(?:ha\s+sbloccato|pu[oò]\s+(?:prendere|craftare|fare)|ha)\s+(?:il|la|lo|l'|un|una)?\s*(.+?)(?:\s+da\s+lenny)?$/i);
  if (lennyFind && !/\b(?:e\s+online|fa\s+|c'e)\b/i.test(q)) {
    return { type: 'lenny_tracker', op: 'find', itemName: lennyFind[1].trim() };
  }

  // K. Member Specialty Memory
  const specSet = q.match(/^ricordati\s+che\s+(.+?)\s+(?:[eè]|fa|usa|gioca\s+da)\s+(?:il\s+|la\s+|un\s+|una\s+)?(.+)$/i);
  if (specSet) {
    return { type: 'specialty_memory', op: 'set', targetName: cleanTarget(specSet[1]), specialty: specSet[2].trim() };
  }
  const specFind = q.match(/^chi\s+(?:fa(?:\s+il|\s+la|\s+i)?|è\s+(?:il|la))\s+([a-zàèéìòù ]+)$/i);
  if (specFind && !/\b(?:sei|è\s+online|sta|shadow\s+governor)\b/i.test(q)) {
    return { type: 'specialty_memory', op: 'find', specialty: specFind[1].trim() };
  }

  // L. Raffle / Coin Flip / Random Party of 3
  if (/\btesta\s+o\s+croce\b/i.test(q)) {
    return { type: 'raffle_party', op: 'coin' };
  }
  if (/\b(?:tira|lancia)\s+(?:un\s+)?dado\b/i.test(q)) {
    return { type: 'raffle_party', op: 'dice' };
  }
  const rafflePick = q.match(/^(?:sorteggia|scegli|estrai)\s+(\d+|un|uno|una|due|tre|quattro)\s+(?:di\s+noi|persone|membri|player)?.*$/i);
  if (rafflePick) {
    const count = parseQty(rafflePick[1]) ?? 1;
    return { type: 'raffle_party', op: 'pick', count: Math.min(10, Math.max(1, count)) };
  }

  // M. Quiz ROB RUN
  if (/\b(?:fammi\s+una\s+domanda|quiz\s+rob\s*run|avvia\s+(?:il\s+)?quiz|inizia\s+(?:il\s+)?quiz)\b/i.test(q)) {
    return { type: 'quiz_start' };
  }
  if (/\bclassifica\s+quiz\b/i.test(q)) {
    return { type: 'quiz_leaderboard' };
  }

  // N. Chat Recap ("Cosa mi sono perso?")
  if (/\b(?:cosa\s+mi\s+sono\s+perso|cosa\s+[eè]\s+successo\s+(?:oggi\s+)?in\s+chat|riassumi\s+la\s+chat|riassunto\s+chat)\b/i.test(q)) {
    return { type: 'chat_recap' };
  }

  // O. Personal Reminders & Voice Timers
  if (/^(?:ricordami|avvisami|metti\s+(?:un\s+)?timer|timer)\b/i.test(q)) {
    const parsedRem = parseSpokenReminder(q);
    if (parsedRem) {
      return { type: 'reminder_set', ...parsedRem };
    }
  }

  // P0. Cross-channel situational awareness (#2)
  const radarRel = q.match(/^(?:che|cosa)\s+(?:stanno\s+facendo|succede|dicono)\s+(?:nel|nella|in|al)\s+(?:canale|stanza|vocale)\s+(?:di\s+)?(sotto|sopra)$/i)
    || q.match(/^(?:che|cosa)\s+(?:stanno\s+facendo|succede|dicono)\s+(?:di\s+|qui\s+)?(sotto|sopra)$/i);
  if (radarRel) {
    return { type: 'channel_radar', channelName: null, direction: radarRel[1].toLowerCase() === 'sopra' ? 'above' : 'below' };
  }
  const radarCh = q.match(/^(?:che|cosa)\s+(?:stanno\s+facendo|succede|dicono)\s+(?:in|nel|nella)\s+(.+)$/i);
  if (radarCh) {
    return { type: 'channel_radar', channelName: radarCh[1].trim(), direction: null };
  }

  // P1. Briefing Secretary (#4)
  if (/\b(?:inizia|avvia|registra)\s+(?:il\s+)?briefing\b/i.test(q)) {
    return { type: 'briefing_control', op: 'start' };
  }
  if (/\b(?:fine|ferma|chiudi|termina)\s+(?:il\s+)?briefing\b|\bstampa\s+(?:il\s+)?verbale\b/i.test(q)) {
    return { type: 'briefing_control', op: 'stop' };
  }

  // P2. AI Dispute Arbiter (#10)
  if (/\b(?:ascolta\s+tutti\s+e\s+(?:due|2)|fai\s+da\s+arbitro|arbitra|decidi\s+chi\s+ha\s+ragione|chi\s+merita\s+il\s+loot)\b/i.test(q)) {
    return { type: 'arbiter_start' };
  }

  // P3. Tactical Debrief / Living Error Memory (#11)
  const debriefSave = q.match(/^debrief\s+([^:]+?)[:\s-]+(.+)$/i);
  if (debriefSave) {
    return { type: 'debrief_save', topicLabel: debriefSave[1].trim(), lessonText: debriefSave[2].trim() };
  }
  if (/\b(?:quali\s+sono\s+i\s+debrief|leggi\s+i\s+debrief|errori\s+passati)\b/i.test(q)) {
    return { type: 'debrief_list', topicLabel: '' };
  }

  // P4. Member Quotes & Imitation (#12)
  const quoteSave = q.match(/^(?:salva\s+(?:la|questa)\s+(?:perla|frase|citazione)\s+di|segna\s+la\s+frase\s+di)\s+([^:]+?)[:\s]+(.+)$/i);
  if (quoteSave) {
    return { type: 'quote_save', targetName: cleanTarget(quoteSave[1]), quoteText: quoteSave[2].trim() };
  }
  const imitateMatch = q.match(/^(?:rispondi\s+come\s+farebbe|parla\s+come|imita)\s+([^:]+?)(?:[:\s]+(.+))?$/i);
  if (imitateMatch) {
    return { type: 'imitate_member', targetName: cleanTarget(imitateMatch[1]), prompt: (imitateMatch[2] || '').trim() };
  }

  // P5. Dynamic Tactical Map Pins & Show (#6)
  const pinMatch = q.match(/^segna\s+(?:la\s+)?base\s+(nemica|alleata|nostra|napl)(?:\s+dei|\s+di)?\s+(.+?)\s+(?:a|in)\s+([a-z0-9' ]+?)(?:\s+plot\s*([a-z0-9-]+))?$/i);
  if (pinMatch) {
    const isAlly = /alleata|nostra|napl/i.test(pinMatch[1]);
    return {
      type: 'map_pin_add',
      kind: isAlly ? 'ally' : 'enemy',
      label: pinMatch[2].trim(),
      district: pinMatch[3].trim(),
      plot: pinMatch[4]?.trim() || null,
    };
  }
  if (/\b(?:mostra|apri|genera|fai\s+vedere)\s+(?:la\s+)?mappa(?:\s+tattica)?\b/i.test(q)) {
    return { type: 'map_show' };
  }

  // P6. Enemy Clan Sightings & Intel (#8)
  const sightMatch = q.match(/^(?:abbiamo\s+avvistato|avvistato|avvistati|visti|ho\s+visto)\s+(?:il\s+clan\s+|i\s+|gli\s+|le\s+)?(.+?)\s+(?:a|in)\s+([a-z0-9' ]+)$/i);
  if (sightMatch) {
    return { type: 'enemy_sighting', clanName: sightMatch[1].trim(), district: sightMatch[2].trim(), notes: null };
  }
  const intelMatch = q.match(/^(?:a\s+che\s+ora\s+(?:giocano|stanno\s+online|attaccano)|orari\s+(?:del\s+clan|dei|di)|quando\s+sono\s+offline)\s+(?:il\s+clan\s+|i\s+|gli\s+|le\s+)?([a-z0-9' ]+)$/i);
  if (intelMatch) {
    return { type: 'enemy_intel', clanName: intelMatch[1].trim() };
  }

  // P. Mass Move / Squad Rally
  const massMove = q.match(/^(?:porta|riunisci|raduna|sposta)\s+tutti(?:\s+i\s+([a-z0-9]+))?\s+(qui|nel\s+canale\s+.+|in\s+.+)$/i);
  if (massMove) {
    const destRaw = massMove[2].trim();
    const isHere = /^qui$/i.test(destRaw);
    const channelName = isHere ? null : destRaw.replace(/^(?:nel\s+canale|nella\s+vocale|in)\s+/i, '').trim();
    return { type: 'mass_move', roleName: massMove[1]?.trim() || null, channelName, toHere: isHere };
  }

  // 1. Deliver spoken message to another member in their voice channel
  const msgMatch = q.match(/^(?:dici|di|dì|vai a dire|manda a dire|avvisa|comunica|riferisci)(?:\s+a|\s+ad)?\s+(.+?)\s+(?:che|di)\s+(.+)$/i);
  if (msgMatch) {
    const targetName = cleanTarget(msgMatch[1]);
    const messageText = msgMatch[2].trim();
    if (targetName && messageText) {
      return { type: 'deliver_message', targetName, messageText };
    }
  }

  // 2. Move self relative ("spostami nel canale sotto / stanza di sotto / sopra")
  const selfRel = q.match(/^(?:spostami|portami|mettimi|mandami)\s+(?:(?:nel\s+canale|nella\s+vocale|nella\s+stanza|in\s+quello|in\s+quella|in|qui|qua|di)\s+)?(?:di\s+)?(sotto|sotto questo|sotto a noi|quello sotto|quella sotto|prossimo|successivo|gi[uù]|sopra|sopra questo|quello sopra|quella sopra|precedente)$/i);
  if (selfRel) {
    const isAbove = /sopra|precedente/i.test(selfRel[1]);
    return { type: 'move_relative', targetName: '__self__', direction: isAbove ? 'above' : 'below' };
  }

  // 3. Move member relative ("sposta TIZIO nel canale sotto / stanza di sotto / qui sotto / sopra")
  const moveRel = q.match(/^(?:sposta|porta|metti|manda)\s+(.+?)\s+(?:(?:nel\s+canale|nella\s+vocale|nella\s+stanza|in\s+quello|in\s+quella|in|qui|qua|di)\s+)?(?:di\s+)?(sotto|sotto questo|sotto a noi|quello sotto|quella sotto|prossimo|successivo|gi[uù]|sopra|sopra questo|quello sopra|quella sopra|precedente)$/i);
  if (moveRel) {
    const isAbove = /sopra|precedente/i.test(moveRel[2]);
    return {
      type: 'move_relative',
      targetName: cleanTarget(moveRel[1]),
      direction: isAbove ? 'above' : 'below',
    };
  }

  // 3b. Move member to caller's current channel ("porta Marco qui / da me / con me")
  const moveToSelf = q.match(/^(?:sposta|porta|metti|manda)\s+(.+?)\s+(?:qui|qua|da\s+me|con\s+me|nel\s+mio\s+canale|nella\s+mia\s+stanza|nella\s+mia\s+vocale)$/i);
  if (moveToSelf) {
    return {
      type: 'move_to_user',
      targetName: cleanTarget(moveToSelf[1]),
      anchorName: '__self__',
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

  // 6. Move self to named channel ("spostami in vocale due" / "al canale 3")
  const selfToCh = q.match(/^(?:spostami|portami|mettimi|mandami)\s+(?:nel\s+canale|nella\s+vocale|nella\s+stanza|al\s+canale|alla\s+vocale|su\s+vocale|sul\s+canale|sulla\s+vocale|in|nel|nella|su|sul|sulla|al|alla)\s+(.+)$/i);
  if (selfToCh) {
    return { type: 'move_to_channel', targetName: '__self__', channelName: selfToCh[1].trim() };
  }

  // 7. Move member to named channel ("sposta TIZIO in vocale due")
  const moveToCh = q.match(/^(?:sposta|porta|metti|manda)\s+(.+?)\s+(?:nel\s+canale|nella\s+vocale|nella\s+stanza|al\s+canale|alla\s+vocale|su\s+vocale|sul\s+canale|sulla\s+vocale|in|nel|nella|su|sul|sulla|al|alla)\s+(.+)$/i);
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
  {
    guild,
    callerMember,
    currentVoiceChannelId,
    textChannel = null,
    db,
    config,
    deliverVoiceMessageFn,
    broadcastVoiceFn = null,
    startIntercomFn = null,
    summarizeChannelFn = null,
    replyInNeapolitan = false,
  },
) {
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const settings = db.getGuildSettings(guild.id);

  // 0. Read latest 8-digit in-game invite ID from text channels
  if (action.type === 'read_game_id') {
    let targetUserId = null;
    if (action.targetName) {
      const targetMember = await findBestMember(guild, action.targetName, { db, preferVoice: true, preferredChannelId: currentVoiceChannelId });
      if (!targetMember) {
        return { ok: false, title: 'Utente non trovato', message: `Non trovo nessun utente simile a "${action.targetName}".` };
      }
      targetUserId = targetMember.id;
    }

    const targetChannel = action.channelName ? findBestTextChannel(guild, action.channelName) : null;
    const found = await findLatestGameInviteId({
      guild,
      db,
      preferredTextChannel: textChannel,
      targetChannel,
      targetUserId,
    });

    if (!found) {
      return {
        ok: false,
        title: 'Nessun ID trovato',
        message: 'Non ho trovato nessun ID da 8 cifre nei messaggi recenti. Assicurati che sia stato scritto in chat e che Message Content Intent sia attivo.',
      };
    }

    const spokenDigits = formatInviteIdForSpeech(found.gameId);
    return {
      ok: true,
      title: `🎮 ID Invito — ${found.gameId}`,
      message: `Ti detto l'ultimo ID inviato da ${found.authorName}: ${spokenDigits}. Ripeto: ${spokenDigits}.`,
      embedDescription: `ID invito in-game di **${found.authorName}**: \`${found.gameId}\` (in <#${found.channelId}>)`,
      rateOverride: '-15%',
    };
  }

  // W. WhatsApp QR Code Invite (only missing members, or single target)
  if (action.type === 'whatsapp_invite') {
    const canInvite =
      hasMemberPermission(callerMember, PermissionFlagsBits.ManageGuild) ||
      isClanLeader(callerMember, { db, guildId: guild.id });
    if (!canInvite) {
      return {
        ok: false,
        title: 'Permesso negato',
        message: 'Solo gli admin o i capi del clan possono inviare il QR code WhatsApp.',
      };
    }

    if (action.targetName) {
      const target = await findBestMember(guild, action.targetName, { db, preferVoice: false });
      if (!target) {
        return { ok: false, title: 'Utente non trovato', message: `Non trovo nessun utente simile a "${action.targetName}".` };
      }
      const res = await sendWhatsappQrToMember({
        guild,
        member: target,
        db,
        styleName: settings.style,
      });
      if (!res.ok) {
        return { ok: false, title: 'Invio QR fallito', message: `Non riesco a inviare il QR a ${target.displayName}: ${res.error}` };
      }
      return {
        ok: true,
        title: 'QR WhatsApp inviato',
        message: `Fatto! Ho mandato il QR code WhatsApp in privato a ${target.displayName}.`,
      };
    }

    const res = await inviteMissingMembersToWhatsapp({ guild, db });
    if (!res.ok) {
      return {
        ok: false,
        title: 'QR WhatsApp non configurato',
        message: 'Non hai ancora configurato il QR code WhatsApp. Usa prima il comando /whatsapp configura in chat!',
      };
    }
    if (res.missingTotal === 0) {
      return {
        ok: true,
        title: 'WhatsApp — Tutti già invitati',
        message: `Hanno già ricevuto tutti il QR code WhatsApp! Sono già stati invitati in ${res.alreadySent}, non manca nessuno.`,
      };
    }
    const listPreview = res.sentNames.length > 0
      ? `\n\n**Inviato ora a:** ${res.sentNames.slice(0, 20).join(', ')}`
      : '';
    return {
      ok: true,
      title: 'Inviti WhatsApp inviati',
      message: `Fatto! Ho inviato il QR code WhatsApp in privato a ${res.sent} ${res.sent === 1 ? 'persona nuova' : 'persone nuove'}.${res.failed > 0 ? ` Non consegnati a ${res.failed} per DM chiusi.` : ''} ${res.alreadySent} lo avevano già ricevuto e li ho saltati.`,
      embedDescription: `• **Inviati ora:** ${res.sent}\n• **Già inviati (saltati):** ${res.alreadySent}\n• **Falliti / DM chiusi:** ${res.failed}${listPreview}`,
    };
  }

  // A. Stealth mode toggle
  if (action.type === 'stealth_toggle') {
    return {
      ok: true,
      title: action.enabled ? 'Modalità Stealth Attiva' : 'Modalità Vocale Ripristinata',
      message: action.enabled
        ? 'Modalità stealth attiva per 10 minuti: ti rispondo solo in chat finché non mi dici di tornare a parlare.'
        : 'Perfetto, torno a risponderti a voce!',
      setStealth: action.enabled,
      stealthOnly: action.enabled,
    };
  }

  // B. Voice & speed settings
  if (action.type === 'voice_settings') {
    if (action.voiceId) {
      db.upsertGuildSettings(guild.id, { tts_voice: action.voiceId });
      return {
        ok: true,
        title: 'Voce aggiornata',
        message: 'Fatto! Ho cambiato la mia voce.',
        voiceNameOverride: action.voiceId,
      };
    }
    if (action.rate) {
      db.upsertGuildSettings(guild.id, { tts_rate: action.rate });
      return {
        ok: true,
        title: 'Velocità voce aggiornata',
        message: action.rate === '-12%' ? 'Va bene, ora parlo più lento.' : (action.rate === '+12%' ? 'Va bene, ora parlo più veloce.' : 'Velocità riportata a normale.'),
      };
    }
  }

  // C. Instant voice translator
  if (action.type === 'translate_voice') {
    const lang = resolveTargetLanguage(action.langName);
    if (!lang) {
      return { ok: false, title: 'Lingua non supportata', message: `Non conosco la lingua "${action.langName}". Prova inglese, spagnolo, francese, tedesco o russo.` };
    }
    const translated = await translateText(action.text, lang.code);
    return {
      ok: true,
      title: `Traduzione (${lang.label})`,
      message: translated,
      voiceNameOverride: lang.voice,
    };
  }

  // D. Hands-free voice SOS
  if (action.type === 'voice_sos') {
    const rawDist = action.districtRaw.toLowerCase();
    const matchedDistrict = ALL_DISTRICTS_CHOICES.find((d) => d.toLowerCase().includes(rawDist) || rawDist.includes(d.toLowerCase())) || action.districtRaw;
    const targetChId = settings.sos_channel_id || textChannel?.id || null;
    const alert = db.createSosAlert({
      guildId: guild.id,
      channelId: targetChId || currentVoiceChannelId,
      authorId: callerMember?.id || 'voice',
      district: matchedDistrict,
      plot: action.plot,
      details: 'SOS lanciato a voce!',
    });

    if (targetChId) {
      try {
        const ch = await guild.client.channels.fetch(targetChId);
        if (ch?.isTextBased?.()) {
          const sent = await ch.send(buildSosMessagePayload(alert, settings.style, settings.clan_role_id));
          db.setSosMessageId(alert.id, sent.id);
        }
      } catch {
        // ignore
      }
    }

    const spokenAlarm = `Allarme raid a ${matchedDistrict}${action.plot ? `, plot ${action.plot}` : ''}! Tutti online corrano in difesa!`;
    if (typeof broadcastVoiceFn === 'function') {
      broadcastVoiceFn({ guildId: guild.id, text: spokenAlarm, forceVoice: true, effect: 'radio' });
    }
    return {
      ok: true,
      title: `🚨 SOS Raid — ${matchedDistrict}`,
      message: `SOS lanciato a ${matchedDistrict}${action.plot ? ` (${action.plot})` : ''} e segnalato in tutti i canali vocali!`,
      forceVoice: true,
      effect: 'radio',
    };
  }

  // E. Broadcast across all (or only OTHER) active voice channels
  if (action.type === 'broadcast_voice') {
    const text = formatAnnouncementSpeech(callerMember, action.messageText, { db, guildId: guild.id });
    let count = typeof broadcastVoiceFn === 'function'
      ? broadcastVoiceFn({ guildId: guild.id, text, excludeChannelId: currentVoiceChannelId, forceVoice: true, effect: 'radio' })
      : 0;

    // Fallback: if no bot worker was already sitting in other occupied voice channels, visit them!
    if (count === 0 && typeof deliverVoiceMessageFn === 'function' && guild.channels?.cache) {
      const otherOccupied = [...guild.channels.cache.values()]
        .filter((ch) => (
          ch.type === ChannelType.GuildVoice &&
          ch.id !== currentVoiceChannelId &&
          ch.members?.some?.((m) => !m.user?.bot)
        ))
        .slice(0, 3);
      for (const ch of otherOccupied) {
        try {
          await deliverVoiceMessageFn({
            guildId: guild.id,
            targetVoiceChannelId: ch.id,
            targetVoiceChannelName: ch.name,
            text,
            db,
            config,
          });
          count += 1;
        } catch {
          // continue trying remaining occupied channels
        }
      }
    }

    if (count > 0) {
      return {
        ok: true,
        title: 'Broadcast vocale',
        message: count === 1
          ? 'Fatto! Ho avvisato l\'altro canale vocale.'
          : `Fatto! Ho trasmesso l'avviso in altri ${count} canali vocali.`,
        embedDescription: `📢 **Avviso trasmesso (${count} canali):** ${text}`,
      };
    }
    if (action.othersOnly) {
      return {
        ok: true,
        title: 'Nessun altro canale attivo',
        message: 'Non ci sono persone in altri canali vocali in questo momento.',
      };
    }
    return {
      ok: true,
      title: 'Avviso vocale',
      message: `Attenzione ragazzi! ${text}`,
      forceVoice: true,
      effect: 'radio',
    };
  }

  // F. Direct Message via voice
  if (action.type === 'send_dm') {
    const target = await findBestMember(guild, action.targetName, { db, preferVoice: false });
    if (!target) {
      return { ok: false, title: 'Utente non trovato', message: `Non trovo nessun utente simile a "${action.targetName}".` };
    }
    const sender = callerMember?.displayName || 'Qualcuno';
    const msg = `📩 **Messaggio privato da ${sender} (clan NAPL):**\n${action.messageText}`;
    const dmRes = await sendDirectMessage(target, msg);
    if (!dmRes.ok) {
      return { ok: false, title: 'DM non inviato', message: `Non sono riuscito a scrivere in privato a ${target.displayName}: ${dmRes.error}` };
    }
    return { ok: true, title: 'DM inviato', message: `Fatto! Ho scritto in privato a ${target.displayName}.` };
  }

  // G. Intercom bridge between channels
  if (action.type === 'intercom_ask') {
    let destChannel = null;
    if (action.direction) {
      destChannel = findRelativeVoiceChannel(guild, currentVoiceChannelId, action.direction);
    } else {
      destChannel = findBestVoiceChannel(guild, action.targetName);
      if (!destChannel) {
        const user = await findBestMember(guild, action.targetName, { db, preferVoice: true });
        destChannel = user?.voice?.channel ?? null;
      }
    }
    if (!destChannel) {
      return { ok: false, title: 'Destinazione intercom non trovata', message: 'Non trovo il canale vocale o l\'utente richiesto.' };
    }
    if (destChannel.id === currentVoiceChannelId) {
      return { ok: false, title: 'Stesso canale', message: 'Siete già nello stesso canale!' };
    }
    if (typeof startIntercomFn !== 'function') {
      return { ok: false, title: 'Intercom non disponibile', message: 'Funzione intercom non inizializzata.' };
    }
    try {
      await startIntercomFn({
        guildId: guild.id,
        sourceVoiceChannelId: currentVoiceChannelId,
        targetVoiceChannelId: destChannel.id,
        targetVoiceChannelName: destChannel.name,
        senderName: callerMember?.displayName || 'Qualcuno',
        questionText: action.questionText,
        db,
        config,
      });
      return {
        ok: true,
        title: `Intercom → ${destChannel.name}`,
        message: `Sto chiedendo in ${destChannel.name}. Appena rispondono ti riporto tutto qui!`,
      };
    } catch (err) {
      return { ok: false, title: 'Errore intercom', message: `Non riesco a entrare in ${destChannel.name}: ${err.message}` };
    }
  }

  // H. Lock / Unlock voice room
  if (action.type === 'room_lock') {
    if (!hasMemberPermission(callerMember, PermissionFlagsBits.ManageChannels)) {
      return { ok: false, title: 'Permesso negato', message: 'Serve il permesso Gestisci Canali per bloccare la stanza.' };
    }
    const ch = guild.channels.cache.get(currentVoiceChannelId);
    if (!ch || typeof ch.setUserLimit !== 'function') {
      return { ok: false, title: 'Errore canale', message: 'Non riesco ad accedere a questo canale vocale.' };
    }
    try {
      const limit = action.locked ? Math.max(1, ch.members.size) : 0;
      await ch.setUserLimit(limit);
      return {
        ok: true,
        title: action.locked ? 'Stanza bloccata' : 'Stanza riaperta',
        message: action.locked
          ? `Stanza chiusa a ${limit} posti: nessun altro può entrare.`
          : 'Stanza riaperta: limite posti rimosso.',
      };
    } catch (err) {
      return { ok: false, title: 'Permesso bot mancante', message: `Impossibile modificare il limite del canale: ${err.message}` };
    }
  }

  // I. Shared Clan Inventory
  if (action.type === 'clan_inventory') {
    if (action.op === 'list') {
      const items = db.listInventory(guild.id);
      if (items.length === 0) {
        return { ok: true, title: 'Magazzino vuoto', message: 'Il magazzino del clan è ancora vuoto.' };
      }
      const summary = items.slice(0, 6).map((i) => `${i.quantity} ${i.item_name}`).join(', ');
      return { ok: true, title: 'Magazzino Clan NAPL', message: `In magazzino abbiamo: ${summary}.` };
    }
    if (action.op === 'get') {
      const item = db.getInventoryItem(guild.id, action.itemName);
      return {
        ok: true,
        title: 'Scorta magazzino',
        message: item
          ? `Abbiamo ${item.quantity} ${item.item_name} in magazzino.`
          : `Non ho registrato scorte di ${action.itemName}.`,
      };
    }
    if (action.op === 'set') {
      const saved = db.setInventoryItem(guild.id, action.itemName, action.itemName, action.quantity, callerMember?.id || null);
      return { ok: true, title: 'Magazzino aggiornato', message: `Segnato: ${saved.quantity} ${saved.item_name} in base.` };
    }
    if (action.op === 'adjust') {
      const saved = db.adjustInventoryItem(guild.id, action.itemName, action.itemName, action.delta, callerMember?.id || null);
      return { ok: true, title: 'Magazzino aggiornato', message: `Ora abbiamo ${saved.quantity} ${saved.item_name} in base.` };
    }
  }

  // J. Lenny Tree tracker
  if (action.type === 'lenny_tracker') {
    if (action.op === 'add') {
      db.setLennyUnlock(guild.id, callerMember?.id || 'unknown', action.itemName, action.itemName);
      return { ok: true, title: 'Albero di Lenny', message: `Ottimo! Ho segnato che ${callerMember?.displayName || 'tu'} hai sbloccato ${action.itemName}.` };
    }
    const holders = db.findLennyHolders(guild.id, action.itemName);
    if (holders.length === 0) {
      return { ok: true, title: 'Albero di Lenny', message: `Nessuno del clan ha ancora segnato ${action.itemName}.` };
    }
    const names = holders.map((h) => guild.members.cache.get(h.user_id)?.displayName || 'membro').join(', ');
    return { ok: true, title: `Albero di Lenny — ${action.itemName}`, message: `Ce l'hanno sbloccato: ${names}.` };
  }

  // K. Member Specialty Memory
  if (action.type === 'specialty_memory') {
    if (action.op === 'set') {
      const target = action.targetName === 'io'
        ? callerMember
        : await findBestMember(guild, action.targetName, { db, preferVoice: true, preferredChannelId: currentVoiceChannelId });
      if (!target) {
        return { ok: false, title: 'Utente non trovato', message: `Non trovo nessuno simile a "${action.targetName}".` };
      }
      db.setMemberSpecialty(guild.id, target.id, action.specialty);
      return { ok: true, title: 'Specialità salvata', message: `Segnato! ${target.displayName} è ${action.specialty}.` };
    }
    const matches = db.findMembersBySpecialty(guild.id, action.specialty);
    if (matches.length === 0) {
      return { ok: true, title: 'Specialità clan', message: `Non ho nessuno registrato come ${action.specialty}.` };
    }
    const names = matches.map((m) => guild.members.cache.get(m.user_id)?.displayName || 'membro').join(', ');
    return { ok: true, title: `Specialità: ${action.specialty}`, message: `Ecco chi fa ${action.specialty}: ${names}.` };
  }

  // L. Raffle / Coin / Dice
  if (action.type === 'raffle_party') {
    if (action.op === 'coin') {
      const res = Math.random() < 0.5 ? 'Testa' : 'Croce';
      return { ok: true, title: 'Testa o Croce', message: `È uscito ${res}!` };
    }
    if (action.op === 'dice') {
      const n = 1 + Math.floor(Math.random() * 6);
      return { ok: true, title: 'Dado', message: `È uscito ${n}!` };
    }
    const ch = guild.channels.cache.get(currentVoiceChannelId);
    const humans = [...(ch?.members?.values?.() ?? [])].filter((m) => !m.user?.bot);
    if (humans.length === 0) {
      return { ok: false, title: 'Nessun giocatore', message: 'Non ci sono giocatori nel canale.' };
    }
    const shuffled = [...humans].sort(() => Math.random() - 0.5);
    const picked = shuffled.slice(0, Math.min(action.count, humans.length));
    return {
      ok: true,
      title: 'Sorteggio Clan',
      message: `Scelti: ${picked.map((m) => m.displayName).join(', ')}!`,
    };
  }

  // M. Quiz ROB RUN
  if (action.type === 'quiz_start') {
    const question = pickQuizQuestion();
    return {
      ok: true,
      title: 'Quiz ROB RUN',
      message: `Domanda quiz: ${question.q}`,
      startQuiz: question,
    };
  }
  if (action.type === 'quiz_leaderboard') {
    const board = db.getQuizLeaderboard(guild.id, 5);
    if (board.length === 0) {
      return { ok: true, title: 'Classifica Quiz', message: 'Nessuno ha ancora punti nel quiz!' };
    }
    const text = board.map((r, i) => `${i + 1}° ${guild.members.cache.get(r.user_id)?.displayName || 'Membro'} con ${r.score} punti`).join(', ');
    return { ok: true, title: 'Classifica Quiz ROB RUN', message: text };
  }

  // N. Chat Recap
  if (action.type === 'chat_recap') {
    const { summary } = await summarizeRecentGuildActivity({
      guild,
      textChannel,
      db,
      config,
      replyInNeapolitan,
    });
    return { ok: true, title: 'Cosa ti sei perso', message: summary };
  }

  // O. Personal Reminder / Timer
  if (action.type === 'reminder_set') {
    db.createReminder({
      guildId: guild.id,
      userId: callerMember?.id || 'unknown',
      channelId: textChannel?.id || null,
      voiceChannelId: currentVoiceChannelId,
      text: action.text,
      remindAt: action.remindAt,
    });
    return {
      ok: true,
      title: 'Promemoria salvato',
      message: `Perfetto! Ti ricordo tra ${action.label}: ${action.text}.`,
    };
  }

  // P0. Cross-channel situational awareness (#2)
  if (action.type === 'channel_radar') {
    let destChannel = null;
    if (action.direction) {
      destChannel = findRelativeVoiceChannel(guild, currentVoiceChannelId, action.direction);
    } else if (action.channelName) {
      destChannel = findBestVoiceChannel(guild, action.channelName);
    }
    if (!destChannel) {
      return { ok: false, title: 'Canale non trovato', message: 'Non trovo quel canale vocale.' };
    }
    if (typeof summarizeChannelFn !== 'function') {
      return { ok: false, title: 'Radar non disponibile', message: 'Radar cross-channel non attivo.' };
    }
    const recap = await summarizeChannelFn({ guildId: guild.id, targetVoiceChannelId: destChannel.id, config });
    return { ok: true, title: `Radar — ${destChannel.name}`, message: recap };
  }

  // P1. Briefing Secretary (#4)
  if (action.type === 'briefing_control') {
    return {
      ok: true,
      title: action.op === 'start' ? 'Verbale Briefing Avviato' : 'Verbale Briefing Chiuso',
      message: action.op === 'start'
        ? 'Sto registrando il briefing! Quando avete finito di\' "Napoletano, fine briefing" e pubblico il piano d\'azione.'
        : 'Elaboro il piano d\'azione dal briefing registrato!',
      briefingOp: action.op,
    };
  }

  // P2. AI Dispute Arbiter (#10)
  if (action.type === 'arbiter_start') {
    return {
      ok: true,
      title: 'Arbitro NAPL Attivo',
      message: 'Ok, faccio da arbitro! Parli il primo giocatore, poi il secondo: tra 35 secondi emetto il verdetto.',
      startArbiter: true,
    };
  }

  // P3. Tactical Debrief (#11)
  if (action.type === 'debrief_save') {
    db.addTacticalLesson({
      guildId: guild.id,
      topicKey: action.topicLabel.toLowerCase(),
      topicLabel: action.topicLabel,
      lessonText: action.lessonText,
      createdBy: callerMember?.id || null,
    });
    return { ok: true, title: `Debrief salvato — ${action.topicLabel}`, message: `Segnato nel manuale NAPL per ${action.topicLabel}: ${action.lessonText}.` };
  }
  if (action.type === 'debrief_list') {
    const list = db.listTacticalLessons(guild.id, action.topicLabel ? action.topicLabel.toLowerCase() : null, 5);
    if (list.length === 0) return { ok: true, title: 'Debrief NAPL', message: 'Non ho ancora debrief salvati.' };
    return { ok: true, title: 'Debrief NAPL', message: list.map((l) => `${l.topic_label}: ${l.lesson_text}`).join('. ') };
  }

  // P4. Quotes & Style Imitation (#12)
  if (action.type === 'quote_save') {
    const target = await findBestMember(guild, action.targetName, { db, preferVoice: true, preferredChannelId: currentVoiceChannelId });
    if (!target) return { ok: false, title: 'Membro non trovato', message: `Non trovo nessuno simile a "${action.targetName}".` };
    db.addMemberQuote({ guildId: guild.id, userId: target.id, quoteText: action.quoteText, createdBy: callerMember?.id || null });
    return { ok: true, title: 'Perla salvata', message: `Perla di ${target.displayName} salvata nella bacheca NAPL!` };
  }
  if (action.type === 'imitate_member') {
    const target = await findBestMember(guild, action.targetName, { db, preferVoice: true, preferredChannelId: currentVoiceChannelId });
    if (!target) return { ok: false, title: 'Membro non trovato', message: `Non trovo nessuno simile a "${action.targetName}".` };
    const quotes = db.listMemberQuotes(guild.id, target.id, 8).map((q) => q.quote_text);
    if (quotes.length === 0) {
      return { ok: true, title: `Imitazione ${target.displayName}`, message: `Non ho ancora frasi salvate di ${target.displayName}. Di' "salva questa perla di ${target.displayName}:"!` };
    }
    if (config?.groqApiKey && action.prompt) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.groqApiKey}` },
          body: JSON.stringify({
            model: 'qwen/qwen3.8-27b',
            messages: [
              { role: 'system', content: `Imita in modo simpatico e breve (max 2 frasi) lo stile di ${target.displayName}, basandoti su queste sue frasi tipiche: ${quotes.map((x) => `"${x}"`).join(' | ')}.` },
              { role: 'user', content: action.prompt },
            ],
            temperature: 0.7,
            max_tokens: 95,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.choices?.[0]?.message?.content?.trim();
          if (text) return { ok: true, title: `Come farebbe ${target.displayName}`, message: text };
        }
      } catch {
        // Fallback below
      }
    }
    return { ok: true, title: `Perla di ${target.displayName}`, message: `Come dice sempre ${target.displayName}: ${quotes[0]}.` };
  }

  // P5. Dynamic Tactical Map (#6)
  if (action.type === 'map_pin_add') {
    const matchedDist = ALL_DISTRICTS_CHOICES.find((d) => d.toLowerCase().includes(action.district.toLowerCase())) || action.district;
    db.addMapPin({
      guildId: guild.id,
      kind: action.kind,
      label: action.label,
      district: matchedDist,
      plot: action.plot,
      createdBy: callerMember?.id || null,
    });
    const png = renderTacticalMapPng({ db, guildId: guild.id });
    const attachment = new AttachmentBuilder(png, { name: 'napl-tactical-map.png' });
    return {
      ok: true,
      title: `Mappa Tattica — Pin Aggiunto`,
      message: `Segnata base ${action.kind === 'ally' ? 'NAPL' : 'nemica'} ${action.label} a ${matchedDist}${action.plot ? `, plot ${action.plot}` : ''}. Mappa aggiornata in chat!`,
      files: [attachment],
    };
  }
  if (action.type === 'map_show') {
    const png = renderTacticalMapPng({ db, guildId: guild.id });
    const pins = db.listMapPins(guild.id);
    const attachment = new AttachmentBuilder(png, { name: 'napl-tactical-map.png' });
    return {
      ok: true,
      title: 'Mappa Tattica Clan NAPL',
      message: `Ecco la mappa in chat: ${pins.length} pin totali (${pins.filter((p) => p.kind === 'enemy').length} nemici, ${pins.filter((p) => p.kind === 'ally').length} NAPL).`,
      files: [attachment],
    };
  }

  // P6. Enemy Clan Intelligence (#8)
  if (action.type === 'enemy_sighting') {
    const matchedDist = ALL_DISTRICTS_CHOICES.find((d) => d.toLowerCase().includes(action.district.toLowerCase())) || action.district;
    recordEnemySighting({
      db,
      guildId: guild.id,
      clanName: action.clanName,
      district: matchedDist,
      notes: action.notes,
      reportedBy: callerMember?.id || null,
      timeZone: config?.timezone || 'Europe/Rome',
    });
    return { ok: true, title: 'Avvistamento registrato', message: `Segnato avvistamento di ${action.clanName} a ${matchedDist} con orario attuale.` };
  }
  if (action.type === 'enemy_intel') {
    const intel = analyzeEnemyIntel({ db, guildId: guild.id, clanName: action.clanName });
    return { ok: true, title: `Intelligence — ${action.clanName}`, message: intel.summary };
  }

  // P. Mass Move / Squad Rally
  if (action.type === 'mass_move') {
    if (!hasMemberPermission(callerMember, PermissionFlagsBits.MoveMembers)) {
      return { ok: false, title: 'Permesso negato', message: 'Non hai il permesso Sposta Membri.' };
    }
    if (!hasMemberPermission(me, PermissionFlagsBits.MoveMembers)) {
      return { ok: false, title: 'Permesso bot mancante', message: 'Mi manca il permesso Sposta Membri.' };
    }
    const destChannel = action.toHere
      ? guild.channels.cache.get(currentVoiceChannelId)
      : findBestVoiceChannel(guild, action.channelName);
    if (!destChannel) {
      return { ok: false, title: 'Canale non trovato', message: `Non trovo il canale "${action.channelName}".` };
    }
    const roleFilter = action.roleName ? findBestRole(guild, action.roleName) : null;
    const candidates = [...guild.members.cache.values()].filter((m) => {
      if (m.user?.bot || !m.voice?.channelId || m.voice.channelId === destChannel.id) return false;
      if (roleFilter && !m.roles?.cache?.has(roleFilter.id)) return false;
      return true;
    });
    let moved = 0;
    for (const m of candidates) {
      try {
        await m.voice.setChannel(destChannel);
        moved += 1;
      } catch {
        // ignore individual failures
      }
    }
    return {
      ok: true,
      title: 'Raduno squadra',
      message: `Fatto! Ho spostato ${moved} giocatori in ${destChannel.name}.`,
    };
  }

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
      : await findBestMember(guild, action.targetName, { db, preferVoice: true, preferredChannelId: currentVoiceChannelId });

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
      const anchor = action.anchorName === '__self__'
        ? callerMember
        : await findBestMember(guild, action.anchorName, { db, preferVoice: true, preferredChannelId: currentVoiceChannelId });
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

    const target = await findBestMember(guild, action.targetName, { db, preferVoice: true, preferredChannelId: currentVoiceChannelId });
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

  // Deliver spoken announcement/message to a specific voice channel
  if (action.type === 'deliver_channel_message') {
    const destChannel = action.direction
      ? findRelativeVoiceChannel(guild, currentVoiceChannelId, action.direction)
      : findBestVoiceChannel(guild, action.channelName);

    if (!destChannel) {
      return {
        ok: false,
        title: 'Canale vocale non trovato',
        message: action.direction
          ? `Non c'è nessun canale vocale ${action.direction === 'above' ? 'sopra' : 'sotto'} a questo.`
          : `Non trovo nessun canale vocale simile a "${action.channelName}".`,
      };
    }

    const spokenText = formatAnnouncementSpeech(callerMember, action.messageText, { db, guildId: guild.id });

    try {
      await deliverVoiceMessageFn({
        guildId: guild.id,
        targetVoiceChannelId: destChannel.id,
        targetVoiceChannelName: destChannel.name,
        text: spokenText,
        db,
        config,
      });
      return {
        ok: true,
        title: `Messaggio inviato — ${destChannel.name}`,
        message: replyInNeapolitan
          ? `Fatt'! Aggio avvisato 'e guagliune in ${destChannel.name}.`
          : `Fatto! Ho riferito il messaggio in ${destChannel.name}.`,
        embedDescription: `📢 **In ${destChannel.name}:** ${spokenText}`,
      };
    } catch (err) {
      return {
        ok: false,
        title: 'Errore consegna messaggio',
        message: `Non sono riuscito a entrare in ${destChannel.name}: ${err.message}`,
      };
    }
  }

  // Deliver spoken message to another member in their voice channel
  if (action.type === 'deliver_message') {
    const target = await findBestMember(guild, action.targetName, { db, preferVoice: true });
    if (!target) {
      // Fallback: check if targetName actually refers to a voice channel (e.g. "i ragazzi della vocale 3")
      const fallbackDest = parseChannelDest(action.targetName);
      const destChannel = fallbackDest.direction
        ? findRelativeVoiceChannel(guild, currentVoiceChannelId, fallbackDest.direction)
        : (fallbackDest.channelName ? findBestVoiceChannel(guild, fallbackDest.channelName) : null);
      if (destChannel) {
        const spokenText = formatAnnouncementSpeech(callerMember, action.messageText, { db, guildId: guild.id });
        try {
          await deliverVoiceMessageFn({
            guildId: guild.id,
            targetVoiceChannelId: destChannel.id,
            targetVoiceChannelName: destChannel.name,
            text: spokenText,
            db,
            config,
          });
          return {
            ok: true,
            title: `Messaggio inviato — ${destChannel.name}`,
            message: replyInNeapolitan
              ? `Fatt'! Aggio avvisato 'e guagliune in ${destChannel.name}.`
              : `Fatto! Ho riferito il messaggio in ${destChannel.name}.`,
            embedDescription: `📢 **In ${destChannel.name}:** ${spokenText}`,
          };
        } catch (err) {
          return {
            ok: false,
            title: 'Errore consegna messaggio',
            message: `Non sono riuscito a entrare in ${destChannel.name}: ${err.message}`,
          };
        }
      }
      return { ok: false, title: 'Destinatario non trovato', message: `Non trovo nessun utente simile a "${action.targetName}".` };
    }
    if (!target.voice?.channel) {
      return { ok: false, title: 'Destinatario non in vocale', message: `${target.displayName} non è in nessun canale vocale adesso.` };
    }

    const transformed = transformMessageForRecipient(action.messageText);
    const speakerLabel = formatSpeakerLabel(callerMember, { db, guildId: guild.id });
    const spokenText = `${speakerLabel} ha detto che ${transformed}, ${target.displayName}.`;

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
