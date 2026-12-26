import { ARMORS, BUILDINGS, GUIDES, HEISTS, LINKS, WEAPONS } from '../data/robrunData.js';
import { evaluateSpokenMath, resolveSpokenTimezone } from './calcAndTimeService.js';
import { getChannelContext, recordChannelTurn } from './channelSessionStore.js';
import { getLatestPatchSummary } from './monitorService.js';
import { detectNeapolitan, normalizeNeapolitanToItalian } from './neapolitanService.js';
import { calculateRaid } from './raidCalculator.js';
import { evaluateRaidRoi } from './raidRoiService.js';
import { formatRomeDateTime, getBusinessSitDownStatus, getNextDistrictSitDown, getNextWipe } from './scheduleService.js';
import { fetchPlayerCount } from './steamService.js';
import {
  answerGeneralWithLlm,
  CANNOT_ANSWER_REPLY,
  extractTrailingQuestion,
  normalizeText,
  researchRobRunTopic,
  UNTRUSTED_SOURCES_REPLY,
} from './researchService.js';
import { cleanSpeechText } from './ttsService.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 100;
const answerCache = new Map();

const BUILDING_KEYWORDS = [
  { id: 'small_house', keys: ['small house', 'small aus', 'casa piccola', 'casetta'] },
  { id: 'mansion', keys: ['mansion', 'mancion', 'menscion', 'manscion', 'villa'] },
  { id: 'chem_lab', keys: ['chemical lab', 'chemical laboratory', 'laboratorio chimico', 'laboratorio', 'chimic'] },
  { id: 'large_garage', keys: ['large garage', 'large car garage', 'garage grande'] },
  { id: 'car_garage', keys: ['car garage', 'garage', 'garag'] },
  { id: 'grow_room', keys: ['grow room', 'serra', 'grow'] },
  { id: 'warehouse', keys: ['warehouse', 'magazzino'] },
  { id: 'workshop', keys: ['workshop', 'officina'] },
  { id: 'trailer', keys: ['trailer', 'roulotte'] },
  { id: 'concrete_fence', keys: ['concrete fence', 'recinzione cemento', 'cemento'] },
  { id: 'metal_fence', keys: ['metal fence', 'recinzione metallica', 'metallica'] },
  { id: 'mesh_fence', keys: ['mesh fence', 'recinzione rete', 'rete'] },
  { id: 'farm_fence', keys: ['farm fence', 'recinzione agricola'] },
];

const SLANG_REPLACEMENTS = [
  [/\b(?:acherando|akkerando|accherando|hackerando|hakerando|acherare|hakerare|accherare|akkerare)\b/g, 'hackerare raid'],
  [/\b(?:raidare|reidare|raidando|reidando|reid|bucare|bucando|sfondare|sfondando)\b/g, 'raid'],
  [/\b(?:bottato|botato|bottati|botati|cheater|cheaters|citer|cheattando|aimbot|wallhack|maghi)\b/g, 'cheater bottato'],
  [/\b(?:luttare|lootare|luttando|lootando)\b/g, 'loot'],
  [/\b(?:farmare|farmando|grindare|grindando)\b/g, 'farm soldi'],
  [/\b(?:maxato|maxata|maxati|fullato|fullata|fullati|full max)\b/g, 'full legendary'],
  [/\b(?:sbirri|sbirro|pula|guardie|cops)\b/g, 'polizia'],
  [/\b(?:waip|uip|wipa|wippa)\b/g, 'wipe'],
  [/\b(?:sitdaun|sit daun)\b/g, 'sit-down'],
  [/\b(?:lavare|ripulire)\b/g, 'riciclare'],
  [/\btagliavetro\b/g, 'glass cutter'],
  [/\b(?:distintivo|distintivi)\b/g, 'badge polizia'],
  [/\b(?:piastra|piastre|placche)\b/g, 'steel plates'],
  [/\b(?:corazza|giubbotto)\b/g, 'armatura'],
  [/\blambo\b/g, 'buletti grand hotel'],
];

export function normalizeItalianGamingSlang(text) {
  let out = normalizeText(normalizeNeapolitanToItalian(text));
  for (const [pattern, replacement] of SLANG_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function buildQuickReply(title, text, isNapl, followUp = null) {
  return {
    sourceType: 'local',
    title,
    answerText: followUp ? `${text}\n\n💡 *${followUp.prompt}*` : text,
    speechText: cleanSpeechText(followUp ? `${text} ${followUp.prompt}` : text),
    confidence: 'alta',
    confidenceLabel: `🟢 Alta (risposta istantanea${isNapl ? ' NAPL' : ''})`,
    sources: [],
    followUp,
    replyInNeapolitan: Boolean(isNapl),
  };
}

const ROB_RUN_QUERY_REGEX = /\b(?:rob\s*run|robrun|kefir|looty|highlands|lenny|sit-down|sit down|wipe|raid\w*|decoder\w*|fusibil\w*|fuse\w*|trapano|drill\w*|keycard\w*|jammer\w*|glass cutter|tagliavetro|master key|smuggler|laundering|ricicl\w*|collection\w*|wanted|tangente|prigione|jail|tatuagg\w*|badge\w*|distintiv\w*|armatur\w*|steel plate\w*|bastion|mansion|villa|small house|garage|warehouse|magazzino|grow room|serra|chem lab|laboratorio|trailer|roulotte|recinzione|fence|banca|caveau|grand hotel|buletti|art gallery|galleria|gioielleri\w*|cassaforte|casseforti|rapin\w*|polizi\w*|sbirr\w*|clan|distrett\w*|governatore|trade laptop|usb|allarme|arma|armi|fucil\w*|pistol\w*|granat\w*|auto|macchina|veicol\w*|elicotter\w*|yacht|loot\w*|bottino|base|lotto|settlement|vendor|trader|shipment\w*|spedizion\w*|roulette|craft\w*|sblocc\w*|npc|boss|mappa|server|patch|update|bottat\w*|cheater\w*|hackerar\w*|spada|item\w*|oggett\w*|scheda|chiave)\b/i;

export function isRobRunGameQuery(rawQuery, recentContext = '') {
  const norm = normalizeItalianGamingSlang(`${rawQuery ?? ''} ${recentContext ?? ''}`);
  return ROB_RUN_QUERY_REGEX.test(norm);
}

function getCached(key) {
  const entry = answerCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    answerCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  if (answerCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = answerCache.keys().next().value;
    if (oldestKey) answerCache.delete(oldestKey);
  }
  answerCache.set(key, { value, ts: Date.now() });
}

export function matchLocalKnowledge(rawQuery, { db = null, config = {}, guildId = null, replyInNeapolitan } = {}) {
  const q = normalizeItalianGamingSlang(rawQuery);
  if (!q) return null;
  const isNapl = typeof replyInNeapolitan === 'boolean'
    ? replyInNeapolitan
    : detectNeapolitan(rawQuery).isSure;

  // 0. Instant chitchat / greetings (0ms, 0 tokens, 0 web calls)
  if (/(come stai|come va|tutto bene|tutt appost|che si dice|come butta|come te la passi)/.test(q)) {
    const reply = isNapl
      ? "Tutt'appost uagliò! Carico pe' Looty Bay, dimm' che te serve!"
      : 'Tutto bene, pronto a darti una mano su ROB RUN. Dimmi pure!';
    return buildQuickReply('Napoletano', reply, isNapl);
  }
  if (/^(ciao|bella|buongiorno|buonasera|salve|ue|we|ehila|ehi|hey|yo|salut)\b/.test(q) && q.split(/\s+/).length <= 4) {
    const reply = isNapl
      ? 'Ue uagliò! Dimm\' tutto, che te serve ncopp\'a Rob Run?'
      : 'Ciao! Dimmi come posso aiutarti su ROB RUN.';
    return buildQuickReply('Napoletano', reply, isNapl);
  }
  if (/(forza napoli|forza napl|sempre napoli)/.test(q)) {
    const reply = isNapl
      ? 'Sempe Forza Napoli uagliò! E forza clan NAPL!'
      : 'Sempre Forza Napoli! E forza clan NAPL!';
    return buildQuickReply('Forza Napoli!', reply, isNapl);
  }
  if (/(chi sei|cosa sai fare|che sai fare|aiutami)/.test(q)) {
    const reply = isNapl
      ? "Songo Napoletano, 'o bot d''o clan NAPL! Saccio 'e calcoli raid, timer wipe e Sit-Down, rapine, armi, polizia, prigione e se nun saccio na cosa 'a cerco ncopp'a 3 siti affidabili."
      : 'Sono il bot tattico del clan NAPL per ROB RUN: calcolo raid, timer, rapine, armi, polizia, prigione e ricerca incrociata su 2-3 fonti affidabili.';
    return buildQuickReply('Chi sono', reply, isNapl);
  }
  if (/^(grazie|bella li|grande|bravo|sei forte|mitico|perfetto|top)\b/.test(q) && q.split(/\s+/).length <= 4) {
    const reply = isNapl
      ? 'E che fa uagliò, sempe a disposizione!'
      : 'Di nulla, sempre disponibile!';
    return buildQuickReply('Napoletano', reply, isNapl);
  }
  if (/(che ore sono|che ora e|orario di adesso|dimmi l ora)/.test(q)) {
    const tzMatch = resolveSpokenTimezone(rawQuery);
    if (tzMatch) {
      return buildQuickReply(`Orario — ${tzMatch.label}`, tzMatch.speechText, isNapl);
    }
    const nowIt = new Intl.DateTimeFormat('it-IT', {
      timeZone: config.timezone || 'Europe/Rome',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
    const reply = isNapl ? `Songo 'e ${nowIt}, uagliò!` : `Sono le ${nowIt} (ora italiana).`;
    return buildQuickReply('Ora italiana', reply, isNapl);
  }
  const tzQuick = resolveSpokenTimezone(rawQuery);
  if (tzQuick) {
    return buildQuickReply(`Orario — ${tzQuick.label}`, tzQuick.speechText, isNapl);
  }
  const mathQuick = evaluateSpokenMath(rawQuery);
  if (mathQuick) {
    return buildQuickReply('Calcolatrice', `\`${mathQuick.expression}\` = **${mathQuick.formatted}**`, isNapl);
  }
  if (/(come faccio soldi|fare soldi|soldi veloci|guadagnare veloce|farm soldi)/.test(q)) {
    const reply = isNapl
      ? "Pe' fa' 'e sord' veloci: rapina negozi e gioiellerie senza accidere 'e commessi, completa 'e Collection Crates allo Smuggler (+400 mila dollari extra), po' ricicla tutto al Laundering Desk e deposita in banca."
      : 'Per fare soldi veloci: rapina negozi e gioiellerie senza uccidere i commessi, completa set Collection Crates allo Smuggler (+400 mila dollari extra), poi ricicla tutto al Laundering Desk e deposita in banca.';
    return buildQuickReply('Soldi veloci — ROB RUN', reply, isNapl);
  }
  if (/(dove si trova|dov e|dove sta).*(banca|bank)/.test(q)) {
    const reply = isNapl
      ? "'A Banca 'e Looty Bay sta a Downtown, ncopp'a l'isola est."
      : "La Banca di Looty Bay si trova a Downtown, sull'isola est.";
    return buildQuickReply('Looty Bay Bank', reply, isNapl);
  }
  if (/(dove si trova|dov e|dove sta).*(grand hotel|hotel)/.test(q)) {
    const reply = isNapl
      ? "'O Grand Hotel sta a Sunny Beach, ncopp'a l'isola sud-ovest 'e Looty Bay."
      : "Il Grand Hotel si trova a Sunny Beach, sull'isola sud-ovest di Looty Bay.";
    return buildQuickReply('Grand Hotel', reply, isNapl);
  }
  if (/(dove si trova|dov e|dove sta).*(art gallery|galleria|polizia|centrale)/.test(q)) {
    const reply = isNapl
      ? "'A Galleria d'Arte e 'a Stazione 'e Polizia stann' tutte e ddoje a Palmside, l'isola centrale 'e Looty Bay."
      : "La Galleria d'Arte e la Stazione di Polizia si trovano entrambe a Palmside, l'isola centrale di Looty Bay.";
    return buildQuickReply('Palmside', reply, isNapl);
  }
  if (/(dove si trova|dov e|dove sta).*(highlands|shadow governor)/.test(q)) {
    const reply = isNapl
      ? "Highlands è 'o distretto Livello 3 ô centro d''a mappa d''o deserto."
      : 'Highlands è il distretto Livello 3 al centro della mappa del deserto.';
    return buildQuickReply('Highlands', reply, isNapl);
  }
  if (/(dove si trova|dov e|dove sta).*(lenny|motel)/.test(q)) {
    const reply = isNapl
      ? "Lenny's Motel è uno de' hub esterni ca può raggiungì direttamente d''a mappa globale."
      : "Lenny's Motel è uno degli hub esterni accessibili direttamente dalla mappa globale.";
    return buildQuickReply("Lenny's Motel", reply, isNapl);
  }
  if (/(come difendere la base|difesa base|difendere base|proteggere la base)/.test(q)) {
    const reply = isNapl
      ? "Miett' 'e meglio fusibili dint'a ogni pannello, piazza n'Allarme 'e Clan, e ricicla e deposita sempe 'e sord' in banca primma 'e scennere: nun ce sta protezione offline totale."
      : 'Riempi gli slot di ogni pannello con i migliori fusibili, installa un Allarme di Clan, e ricicla e deposita sempre i soldi in banca prima di sloggare: non esiste protezione offline totale.';
    return buildQuickReply('Difesa Base — ROB RUN', reply, isNapl);
  }
  if (/(inizio wipe|appena iniziato|consigli principiante|consigli base)/.test(q)) {
    const reply = isNapl
      ? "A inizio wipe: arape subbito 'o conto in banca, gira negozi cu DP-9 o KL-545 senza accidere 'e commessi, affitta nu lotto dint''o deserto e punta ê Collection Crates."
      : 'A inizio wipe: apri subito il conto in banca, gira negozi con DP-9 o KL-545 senza uccidere i commessi, affitta un lotto nel deserto e punta alle Collection Crates.';
    return buildQuickReply('Consigli inizio wipe', reply, isNapl);
  }
  if (/(racconta una battuta|dimmi una battuta|fammi ridere)/.test(q)) {
    const reply = isNapl
      ? "Saje qual è 'a differenza tra nu raid a na villa e nu cafè? C''o cafè almeno duorme tranquillo!"
      : 'Un criminale entra in banca a Looty Bay senza trapano e chiede: accettate il bancomat?';
    return buildQuickReply('Napoletano', reply, isNapl);
  }
  if (/(cheater bottato|bottato)/.test(q)) {
    const text = isNapl
      ? "Primma: salva subbito na clip e signate 'o nickname esatto. Sicondo: segnalalo in-game e arape nu ticket ncopp'a Kefir Helpshift o ô Discord ufficiale. Terzo: miett' 'e sord' puliti in banca o cagna zona."
      : 'Primo: salva subito una clip e segnati il nickname esatto del player. Secondo: segnalalo in-game e apri un ticket su Kefir Helpshift o nel Discord ufficiale. Terzo: metti in banca i soldi puliti o cambia zona per non perdere il loot.';
    const followUp = isNapl
      ? {
          prompt: "Vuo' sapè comm evitare 'e perdere 'e sord' se t'accidono?",
          title: 'Proteggere i soldi dai cheater e dai raid',
          answerText: '1. Ricicla sempre i contanti al **Laundering Desk**.\n2. Deposita i soldi puliti sul conto in **banca** (sono al sicuro anche se muori o ti raidano).\n3. In caso di arresto puoi pagare una tangente dal conto (max $200.000).',
          speechText: "Primma: ricicla 'e sord' al Laundering Desk. Sicondo: deposita tutto in banca, accussì restano al sicuro pure se t'accidono o te raidano.",
        }
      : {
          prompt: 'Vuoi sapere come evitare di perdere i soldi se ti uccidono?',
          title: 'Proteggere i soldi dai cheater e dai raid',
          answerText: '1. Ricicla sempre i contanti al **Laundering Desk**.\n2. Deposita i soldi puliti sul conto in **banca** (sono al sicuro anche se muori o ti raidano).\n3. In caso di arresto puoi pagare una tangente dal conto (max $200.000).',
          speechText: 'Primo: ricicla i soldi al Laundering Desk. Secondo: deposita tutto in banca, così restano al sicuro anche se ti uccidono o ti raidano.',
        };
    return buildQuickReply('Player sospetto / Cheater (Bottato)', text, isNapl, followUp);
  }
  if (/(hackerare raid|ci stanno.*raid|stanno.*raid|sotto attacco|difesa pannello)/.test(q) && !BUILDING_KEYWORDS.some((b) => b.keys.some((k) => q.includes(k)))) {
    const text = isNapl
      ? "Primma: vaje subbito ô pannello esterno, ogni decoder mette 12 secondi e lascia scoperto chi attacca. Sicondo: lancia barra sos ncopp'a Discord pe' chiammà 'o clan. Terzo: se state messi male, riciclate e mettite tutto in banca."
      : 'Primo: vai subito al pannello esterno, ogni decoder impiega 12 secondi e lascia esposto chi attacca. Secondo: lancia barra sos su Discord per chiamare il clan. Terzo: se siete messi male, riciclate e mettete in banca tutto il possibile.';
    const followUp = isNapl
      ? {
          prompt: "Vuo' sapè quant difende ogni fusibile?",
          title: 'Valore Fusibili Elettronici',
          answerText: '• **Uncommon (Verde):** +1\n• **Epic (Viola):** +3\n• **Legendary (Oro):** +5\n• **Exotic (Rosso, solo loot):** +20',
          speechText: "Fusibili verdi più 1, viola più 3, oro più 5, rossi esotici solo loot più 20 punti difesa pe' slot.",
        }
      : {
          prompt: 'Vuoi sapere quanto difende ogni tipo di fusibile?',
          title: 'Valore Fusibili Elettronici',
          answerText: '• **Uncommon (Verde):** +1\n• **Epic (Viola):** +3\n• **Legendary (Oro):** +5\n• **Exotic (Rosso, solo loot):** +20',
          speechText: 'Fusibili verdi più 1, viola più 3, oro più 5, rossi esotici solo loot più 20 punti difesa per slot.',
        };
    return buildQuickReply('Base sotto attacco / Hackeraggio pannello', text, isNapl, followUp);
  }

  // 0b. Raid ROI calculator ("conviene raidare una Small House con 15 fusibili oro?")
  const roi = evaluateRaidRoi(rawQuery, isNapl);
  if (roi) {
    return {
      sourceType: 'local',
      title: roi.title,
      answerText: roi.answerText,
      speechText: cleanSpeechText(roi.speechText),
      confidence: 'alta',
      confidenceLabel: '🟢 Alta (matematica decoder + stime baratti)',
      sources: [{ domain: 'Database locale NAPL', title: 'ROI Raid & Baratti', url: LINKS.robrunInfo, snippet: roi.bestOption }],
      replyInNeapolitan: isNapl,
    };
  }

  // 1. Raid calculation lookup (headline-first speech)
  if (/(decoder|raid|fusibil|difes|hacker|sfond)/.test(q)) {
    const matched = BUILDING_KEYWORDS.find((entry) => entry.keys.some((k) => q.includes(k)));
    if (matched) {
      const wantsMax = /(max|full|pien|legendary|oro|massim)/.test(q);
      const wantsExotic = /(exotic|ross)/.test(q);
      const preset = wantsExotic ? 'max_exotic' : (wantsMax ? 'max_legendary' : 'empty');
      const res = calculateRaid({ buildingId: matched.id, preset });

      if (!res.hackable) {
        const text = isNapl
          ? `${res.building.name} (${res.building.labelIt}) nun se po' hackerà: nisciun decoder funziona.`
          : `${res.building.name} (${res.building.labelIt}) non è hackerabile: nessun decoder funziona.`;
        return {
          sourceType: 'local',
          title: `Calcolo Raid — ${res.building.name}`,
          answerText: text,
          speechText: cleanSpeechText(text),
          confidence: 'alta',
          confidenceLabel: '🟢 Alta (database locale verificato)',
          sources: [{ domain: 'Database locale NAPL', title: 'Tabelle Decoder & Fusibili', url: LINKS.robrunInfo, snippet: text }],
          replyInNeapolitan: isNapl,
        };
      }

      const modeLabel = preset === 'max_exotic' ? 'full Exotic (+20/slot)' : (preset === 'max_legendary' ? 'full Legendary (+5/slot)' : 'vuota (0 fusibili)');
      const answerText =
        `**${res.building.name}** (${modeLabel}) → Difesa totale: **${res.totalDefense} punti**.\n` +
        `• Verdi (1 pt): **${res.decoders.uncommon.count}** (${res.decoders.uncommon.duration})\n` +
        `• Viola (3 pt): **${res.decoders.epic.count}** (${res.decoders.epic.duration})\n` +
        `• Oro (5 pt): **${res.decoders.legendary.count}** (${res.decoders.legendary.duration})`;
      const followUp = isNapl
        ? {
            prompt: "Vuo' sapè comm s'arapeno pure 'e casseforti interne?",
            title: 'Master Key per casseforti interne',
            answerText: '1. I **Decoder** aprono solo il pannello esterno della struttura.\n2. Per casseforti e armadietti blindati dentro la base ti serve la **Master Key**, trovabile nel loot raro o tramite progressione.',
            speechText: "'E decoder arapeno solo 'o pannello esterno. Pe' casseforti e armadietti dinto â base te serve 'a Master Key, ca truove dint'ô loot raro o cu 'a progressione.",
          }
        : {
            prompt: 'Vuoi sapere come aprire anche le casseforti interne?',
            title: 'Master Key per casseforti interne',
            answerText: '1. I **Decoder** aprono solo il pannello esterno della struttura.\n2. Per casseforti e armadietti blindati dentro la base ti serve la **Master Key**, trovabile nel loot raro o tramite progressione.',
            speechText: 'I decoder aprono solo il pannello esterno. Per aprire casseforti e armadietti dentro la base serve la Master Key, che trovi nel loot raro o tramite progressione.',
          };
      const speechText = isNapl
        ? `Uagliò, pe' na ${res.building.labelIt} ${modeLabel} ce vonn: ${res.decoders.legendary.count} decoder oro in ${res.decoders.legendary.duration}, oppure ${res.decoders.epic.count} viola in ${res.decoders.epic.duration}, oppure ${res.decoders.uncommon.count} verdi. ${followUp.prompt}`
        : `Per una ${res.building.labelIt} ${modeLabel} servono: ${res.decoders.legendary.count} decoder oro in ${res.decoders.legendary.duration}, oppure ${res.decoders.epic.count} viola in ${res.decoders.epic.duration}, oppure ${res.decoders.uncommon.count} verdi. ${followUp.prompt}`;
      return {
        sourceType: 'local',
        title: `Calcolo Raid — ${res.building.name}`,
        answerText: `${answerText}\n\n💡 *${followUp.prompt}*`,
        speechText: cleanSpeechText(speechText),
        confidence: 'alta',
        confidenceLabel: '🟢 Alta (database locale verificato)',
        sources: [{ domain: 'Database locale NAPL', title: `Strutture (${BUILDINGS.length})`, url: LINKS.robrunInfo, snippet: answerText }],
        followUp,
        replyInNeapolitan: isNapl,
      };
    }
  }

  // 2. Live Wipe / Sit-Down timers
  if (/(wipe|federal raid|sit down|sit-down|sitdown|quando apre)/.test(q)) {
    const settings = db && guildId ? db.getGuildSettings(guildId) : { region: 'EU' };
    const now = new Date();
    const business = getBusinessSitDownStatus(now);
    const district = getNextDistrictSitDown(settings.region, now);
    const wipe = getNextWipe(settings.wipe_weekday, settings.wipe_hour_utc, settings.wipe_minute_utc, now);
    const tz = config.timezone || 'Europe/Rome';

    const bizText = business.isActive
      ? (isNapl
          ? `Sit-Down Business aperto mo' fino ê ${formatRomeDateTime(business.activeEnd, tz)}.`
          : `Sit-Down Business attivo ora fino alle ${formatRomeDateTime(business.activeEnd, tz)}.`)
      : (isNapl
          ? `Prossimo Sit-Down Business ê ${formatRomeDateTime(business.nextStart, tz)}.`
          : `Prossimo Sit-Down Business alle ${formatRomeDateTime(business.nextStart, tz)}.`);
    const distText = isNapl
      ? `Distretti ${district.region} ê ${formatRomeDateTime(district.date, tz)}.`
      : `Distretti ${district.region} alle ${formatRomeDateTime(district.date, tz)}.`;
    const wipeText = wipe
      ? `Wipe: ${formatRomeDateTime(wipe.date, tz)}.`
      : 'Wipe non impostato: usa barra setup wipe.';

    return {
      sourceType: 'local',
      title: 'Timer Wipe & Sit-Down',
      answerText: `• ${wipeText}\n• ${bizText}\n• ${distText}`,
      speechText: cleanSpeechText(`${bizText} ${distText} ${wipeText}`),
      confidence: 'alta',
      confidenceLabel: '🟢 Alta (orari ufficiali + config server)',
      sources: [{ domain: 'Timer NAPL', title: 'Schedule ROB RUN', url: LINKS.metaforge, snippet: `${bizText} ${distText}` }],
      replyInNeapolitan: isNapl,
    };
  }

function isSpecificItemLookup(q) {
  return /\b(?:dove\s+(?:trovo|posso\s+trovare|si\s+trova|prendo|si\s+prende)|come\s+(?:ottenere|prendere|trovare|si\s+prende|si\s+ottiene|si\s+trova|avere|craftare|comprare)|quanto\s+costa|prezzo|baratto)\b/.test(q);
}

  // 3. Heists (concise headline-first speech) — never hijack specific item lookups
  const withLesson = (result, topicKey) => {
    if (!db || !guildId || !result) return result;
    try {
      const lessons = db.listTacticalLessons(guildId, topicKey, 1);
      if (lessons.length > 0) {
        const note = lessons[0].lesson_text;
        return {
          ...result,
          answerText: `${result.answerText}\n\n📝 **Debrief NAPL passato:** ${note}`,
          speechText: cleanSpeechText(`${result.speechText} Occhio al debrief passato: ${note}`, 480),
        };
      }
    } catch {
      // ignore
    }
    return result;
  };

  if (/(rapina banca|looty bay bank|\bbank\b|banca)/.test(q) && !/(conto|ricicl|tass|id card|keycard|tessera|scheda|access card|cash bag|drill|trapano)/.test(q)) {
    return withLesson(buildHeistResult(HEISTS.bank, isNapl), 'banca');
  }
  if (/(grand hotel|hotel|buletti)/.test(q) && !isSpecificItemLookup(q)) {
    return withLesson(buildHeistResult(HEISTS.grand_hotel, isNapl), 'grand hotel');
  }
  if (/(art gallery|galleria|teche)/.test(q) && !isSpecificItemLookup(q)) {
    return withLesson(buildHeistResult(HEISTS.art_gallery, isNapl), 'art gallery');
  }
  if (/(gioielleri|negozi)/.test(q) && !isSpecificItemLookup(q)) {
    return withLesson(buildHeistResult(HEISTS.jewelry, isNapl), 'gioielleria');
  }

  // 4. Local topic guides
  if (/(wanted|polizi|tangente|arrest|most wanted)/.test(q)) {
    return buildGuideResult(
      GUIDES.police,
      isNapl
        ? "Polizia a Looty Bay: trasa in centrale senza maschera. Accidere nu NPC civile dà più 4 Wanted, a 10 staje Most Wanted. Tangente massima 200 mila dollari d''o conto."
        : 'Polizia a Looty Bay: entra in centrale senza maschera. Uccidere un NPC civile dà più 4 Wanted, a 10 sei Most Wanted. Tangente massima 200 mila dollari dal conto.',
      isNapl,
    );
  }
  if (/(jail time|anni di prigione|prigione|tatuagg|autorita)/.test(q)) {
    return buildGuideResult(
      GUIDES.prison,
      isNapl
        ? "Anni 'e prigione permanenti: circa 1 anno ogni 500 mila sequestrati dai Federali, massimo 40 ô juorno pe' server. Sbloccano spedizioni 'e Lenny e 23 tatuaggi."
        : 'Anni di prigione permanenti: circa 1 anno ogni 500 mila sequestrati dai Federali, massimo 40 al giorno per server. Sbloccano spedizioni di Lenny e 23 tatuaggi.',
      isNapl,
    );
  }
  if (/(ricicl|launder|soldi sporchi|collection crate|collezion)/.test(q)) {
    return buildGuideResult(
      GUIDES.economy,
      isNapl
        ? "Ricicla 'e sord' al Laundering Desk e deposita in banca pe' pruteggere tutto dai raid offline. 'E set unici Collection Crates dann' cchiù 'e 400 mila dollari in più."
        : 'Ricicla i soldi al Laundering Desk e deposita in banca per proteggerli dai raid offline. I set unici Collection Crates rendono oltre 400 mila dollari in più.',
      isNapl,
    );
  }
  if (/(shadow governor|highlands|piramide del potere|creare un clan|costo clan|ranghi clan)/.test(q)) {
    return buildGuideResult(
      GUIDES.clans,
      isNapl
        ? "Clan: custa 5 mila puliti in banca, tag 'e 4 caratteri, massimo 100 membri, party da 3. Chi controlla Highlands è Shadow Governor."
        : 'Clan: costa 5 mila puliti in banca, tag da 4 caratteri, massimo 100 membri, party da 3. Chi controlla Highlands è Shadow Governor.',
      isNapl,
    );
  }
  if (/(albero di lenny|trade laptop|lenny)/.test(q) && /(albero|tree|ricerca|nodi|sbloccare)/.test(q)) {
    return buildGuideResult(
      GUIDES.lenny,
      isNapl
        ? "Albero 'e Lenny: 172 oggetti in 8 categorie. Ce vonn prezzo 'e ricerca, Vendor Tier d''a base e anni 'e prigione."
        : 'Albero di Lenny: 172 oggetti in 8 categorie. Servono prezzo di ricerca, Vendor Tier della base e anni di prigione.',
      isNapl,
    );
  }
  if (/(armatur|bastion|steel plate|red armor|gold armor)/.test(q)) {
    const answerText = ARMORS.map((a) => `• **${a.name}** (${a.rarity}): ${a.segments} — ${a.notes}`).join('\n');
    return {
      sourceType: 'local',
      title: 'Armature — ROB RUN',
      answerText: `${answerText}\n\n*Nota: non si riparano una volta rotte, ma si ripristinano in campo con Steel Plates.*`,
      speechText: isNapl
        ? "Armature: Light, Medium, Assault, Heavy Gold e Bastion Rossa da 100 punti cu 25 percento 'e mitigazione extra. Se ripigliano cu 'e Steel Plates."
        : 'Armature: Light, Medium, Assault, Heavy Gold e Bastion Rossa da 100 punti con 25 percento di mitigazione extra. Si ripristinano con Steel Plates.',
      confidence: 'alta',
      confidenceLabel: '🟢 Alta (database locale verificato)',
      sources: [{ domain: 'Database locale NAPL', title: 'Armature ROB RUN', url: LINKS.robrunInfo, snippet: answerText }],
      replyInNeapolitan: isNapl,
    };
  }
  if (/(migliori armi|lista armi|elenco armi|ap scalar|sr reaper|lm 249|kl-545|rc 5\.56)/.test(q)) {
    const answerText = WEAPONS.map((w) => `• **${w.name}** (${w.categoryLabel}, \`${w.rarity}\`) — ${w.notes}`).join('\n');
    return {
      sourceType: 'local',
      title: 'Armi principali — ROB RUN',
      answerText,
      speechText: isNapl
        ? "Armi principali uagliò: DP-9, MC-10, CB45, KL-545, STAR-H, RC 5.56, DMR-14, AP Scalar fino a 1000 colpi ô minuto, SR Reaper e LM 249 Mk2 da 200 colpi."
        : 'Armi principali: DP-9, MC-10, CB45, KL-545, STAR-H, RC 5.56, DMR-14, AP Scalar fino a 1000 colpi al minuto, SR Reaper e LM 249 Mk2 da 200 colpi.',
      confidence: 'alta',
      confidenceLabel: '🟢 Alta (database locale verificato)',
      sources: [{ domain: 'Database locale NAPL', title: 'Armi ROB RUN', url: LINKS.robrunInfo, snippet: answerText }],
      replyInNeapolitan: isNapl,
    };
  }

  return null;
}

function buildHeistResult(h, isNapl = false) {
  const followUpsByHeist = isNapl
    ? {
        bank: {
          prompt: "Vuo' sapè comm se pigliano 'o trapano o 'a Bank ID Card?",
          title: 'Come ottenere Drill e Bank ID Card',
          answerText: '1. Controlla l\'albero di **Lenny** sul Trade Laptop (richiede tier base e soldi).\n2. Scambia o acquista componenti al mercato nero di **Lenny\'s Motel** (anche tramite USB Hacking Tools).\n3. Puoi trovarli anche come loot raro nelle casseforti di alto livello.',
          speechText: "Primma: sblocca 'o trapano dint'a l'albero 'e Lenny ncopp'ô Trade Laptop. Sicondo: pe' 'a Bank ID Card controlla 'e baratti cu Lenny usando USB Hacking Tools oppure cerca dint'ê casseforti 'e valore a Looty Bay.",
        },
        grand_hotel: {
          prompt: "Vuo' sapè comm se pigliano 'a Gold Keycard o 'o Jammer?",
          title: 'Come ottenere Gold Keycard e Jammer',
          answerText: '1. Il **Jammer** si sblocca nella categoria Gadget dell\'**Albero di Lenny**.\n2. La **Grand Hotel Gold Keycard** si trova nel loot raro o tramite scambi/mercato nero.',
          speechText: "Primma: sblocca 'o Jammer dint'a sezione Gadget de' l'albero 'e Lenny. Sicondo: pe' 'a Gold Keycard controlla loot raro e scambi ô mercato nero.",
        },
        art_gallery: {
          prompt: "Vuo' sapè comm s'avé 'a Keycard o 'o Glass Cutter?",
          title: 'Come ottenere Keycard e Glass Cutter',
          answerText: '1. Il **Glass Cutter** si ottiene dall\'**Albero di Lenny** o dal mercato nero.\n2. La **Art Gallery Keycard** si recupera tramite progressione/baratti o casse rare a Looty Bay.',
          speechText: "Primma: pigliate 'o Glass Cutter d''o l'albero 'e Lenny o d''o mercato nero. Sicondo: cerca 'a Keycard dint'ê baratti e dint'ê casse 'e livello alto.",
        },
        jewelry: {
          prompt: "Vuo' sapè comm nun piglià Wanted 10 mentre rapine?",
          title: 'Evitare il Most Wanted (10/10)',
          answerText: '1. Tieni sotto tiro i commessi **senza ucciderli**.\n2. Ogni civile NPC ucciso vale **+4 punti Wanted**: con 3 uccisioni arrivi a 10/10 e tutti ti vedono sulla mappa.',
          speechText: "Primma: punta l'arma ê commessi senza l'accidere. Sicondo: ogni civile acciso dà più 4 Wanted e a 10 te vede tutta 'a città.",
        },
      }
    : {
        bank: {
          prompt: 'Vuoi sapere come ottenere il trapano o la Bank ID Card?',
          title: 'Come ottenere Drill e Bank ID Card',
          answerText: '1. Controlla l\'albero di **Lenny** sul Trade Laptop (richiede tier base e soldi).\n2. Scambia o acquista componenti al mercato nero di **Lenny\'s Motel** (anche tramite USB Hacking Tools).\n3. Puoi trovarli anche come loot raro nelle casseforti di alto livello.',
          speechText: 'Primo: sblocca il trapano nell\'albero di Lenny sul Trade Laptop. Secondo: per la Bank ID Card controlla i baratti con Lenny usando USB Hacking Tools oppure cerca nelle casseforti di valore a Looty Bay.',
        },
        grand_hotel: {
          prompt: 'Vuoi sapere come ottenere la Gold Keycard o il Jammer?',
          title: 'Come ottenere Gold Keycard e Jammer',
          answerText: '1. Il **Jammer** si sblocca nella categoria Gadget dell\'**Albero di Lenny**.\n2. La **Grand Hotel Gold Keycard** si trova nel loot raro o tramite scambi/mercato nero.',
          speechText: 'Primo: sblocca il Jammer nella sezione Gadget dell\'albero di Lenny. Secondo: per la Gold Keycard controlla loot raro e scambi al mercato nero.',
        },
        art_gallery: {
          prompt: 'Vuoi sapere come avere la Keycard o il Glass Cutter?',
          title: 'Come ottenere Keycard e Glass Cutter',
          answerText: '1. Il **Glass Cutter** si ottiene dall\'**Albero di Lenny** o dal mercato nero.\n2. La **Art Gallery Keycard** si recupera tramite progressione/baratti o casse rare a Looty Bay.',
          speechText: 'Primo: procurati il Glass Cutter dall\'albero di Lenny o dal mercato nero. Secondo: cerca la Keycard nei baratti e nelle casse di alto livello.',
        },
        jewelry: {
          prompt: 'Vuoi sapere come non prendere Wanted 10 durante le rapine?',
          title: 'Evitare il Most Wanted (10/10)',
          answerText: '1. Tieni sotto tiro i commessi **senza ucciderli**.\n2. Ogni civile NPC ucciso vale **+4 punti Wanted**: con 3 uccisioni arrivi a 10/10 e tutti ti vedono sulla mappa.',
          speechText: 'Primo: punta l\'arma ai commessi senza ucciderli. Secondo: ogni civile ucciso dà più 4 Wanted e a 10 ti vede tutta la città.',
        },
      };

  const followUp = followUpsByHeist[h.id] ?? null;
  const answerText =
    `📍 **${h.location}**\n` +
    `**Requisiti:**\n${h.requirements.map((r) => `• ${r}`).join('\n')}\n` +
    `**Bottino:** ${h.loot}\n` +
    `**Consiglio:** ${h.tips}` +
    (followUp ? `\n\n💡 *${followUp.prompt}*` : '');
  const shortReqs = h.requirements.map((r) => r.split('(')[0].trim()).join(', ');
  const speechText = cleanSpeechText(
    (isNapl
      ? `Pe' ${h.name} a ${h.location}. Primma cosa: pigliate ${shortReqs}. Sicondo passo: ${h.tips}`
      : `Per ${h.name} a ${h.location}. Primo passo: procurati ${shortReqs}. Secondo passo: ${h.tips}`) +
    (followUp ? ` ${followUp.prompt}` : ''),
  );
  return {
    sourceType: 'local',
    title: `${h.emoji} Rapina — ${h.name}`,
    answerText,
    speechText,
    confidence: 'alta',
    confidenceLabel: '🟢 Alta (database locale verificato)',
    sources: [{ domain: 'Database locale NAPL', title: h.name, url: LINKS.robrunInfo, snippet: h.loot }],
    followUp,
    replyInNeapolitan: isNapl,
  };
}

function buildGuideResult(guide, speechText, isNapl = false) {
  const answerText = guide.fields.map((f) => `**${f.name}**\n${f.value}`).join('\n\n');
  return {
    sourceType: 'local',
    title: guide.title,
    answerText,
    speechText: cleanSpeechText(speechText),
    confidence: 'alta',
    confidenceLabel: '🟢 Alta (database locale verificato)',
    sources: [{ domain: 'Database locale NAPL', title: guide.title, url: LINKS.robrunInfo, snippet: guide.description }],
    replyInNeapolitan: isNapl,
  };
}

export async function answerQuestion(rawQuery, { db = null, config = {}, guildId = null, sessionKey = null, replyInNeapolitan } = {}) {
  const q = normalizeItalianGamingSlang(rawQuery);
  const settings = db && guildId ? db.getGuildSettings(guildId) : { style: 'napoletano', region: 'EU' };
  const styleName = settings.style || 'napoletano';
  const useNeapolitan = typeof replyInNeapolitan === 'boolean'
    ? replyInNeapolitan
    : detectNeapolitan(rawQuery).isSure;

  // Live Steam player count check (never cached)
  if (/(quanti giocatori|player online|giocatori online|stato steam)/.test(q)) {
    try {
      const count = await fetchPlayerCount(config.steamAppId);
      const formatted = new Intl.NumberFormat('it-IT').format(count);
      const text = `Su Steam ci sono **${formatted}** giocatori online su ROB RUN in questo momento.`;
      const result = {
        sourceType: 'local',
        title: 'Giocatori Online — Steam',
        answerText: text,
        speechText: useNeapolitan
          ? `Mo' ce stann ${formatted} giocatori online ncopp'a Rob Run.`
          : `Adesso ci sono ${formatted} giocatori online su Rob Run.`,
        confidence: 'alta',
        confidenceLabel: '🟢 Alta (API ufficiale Steam live)',
        sources: [{ domain: 'store.steampowered.com', title: 'Steam Player Count', url: LINKS.steam, snippet: text }],
        replyInNeapolitan: useNeapolitan,
      };
      recordChannelTurn(sessionKey, rawQuery, result.speechText);
      return result;
    } catch {
      // Fall through to web research
    }
  }

  // Latest Steam patch / hotfix summary (live, Italian tactical summary)
  if (/(ultima patch|ultimo aggiornamento|nuova patch|cosa e cambiato|hotfix|ultimo build)/.test(q)) {
    try {
      const patchData = await getLatestPatchSummary(config.steamAppId, config);
      if (patchData?.latest) {
        const { latest, summaryIt } = patchData;
        const result = {
          sourceType: 'web_crossref',
          title: `Patch Steam — ${latest.title}`,
          answerText: `${summaryIt}\n\n[Leggi su Steam](${latest.url})`,
          speechText: cleanSpeechText(`Ultima patch: ${latest.title}. ${summaryIt}`),
          confidence: 'alta',
          confidenceLabel: '🟢 Alta (API ufficiale Steam 4262460)',
          sources: [{ domain: 'store.steampowered.com', title: latest.title, url: latest.url, snippet: latest.summary }],
          replyInNeapolitan: useNeapolitan,
        };
        recordChannelTurn(sessionKey, rawQuery, result.speechText);
        return result;
      }
    } catch {
      // Fall through cleanly
    }
  }

  // 1. Instant local match (0 network / 0 tokens)
  const local = matchLocalKnowledge(rawQuery, { db, config, guildId, replyInNeapolitan: useNeapolitan });
  if (local) {
    if (local.followUp) {
      local.followUp.mode ||= 'canned';
      local.followUp.topicQuery ||= rawQuery;
    }
    recordChannelTurn(sessionKey, rawQuery, local.speechText);
    return local;
  }

  // 2. Per-channel isolated context (skip shared cache only on short follow-ups with active context)
  const recentContext = sessionKey ? getChannelContext(sessionKey) : '';
  const isShortFollowUp = Boolean(recentContext) && q.split(/\s+/).filter(Boolean).length < 5;

  const cacheKey = `${styleName}:${useNeapolitan ? 'nap' : 'it'}:${q}`;
  if (!isShortFollowUp) {
    const cached = getCached(cacheKey);
    if (cached) {
      recordChannelTurn(sessionKey, rawQuery, cached.speechText);
      return cached;
    }
  }

  // 3. Non-ROB-RUN questions go straight to the general AI assistant (fast, natural, zero false source refusals!)
  const isGameQuery = isRobRunGameQuery(rawQuery, recentContext);
  if (!isGameQuery) {
    const llmReply = await answerGeneralWithLlm(rawQuery, {
      config,
      styleName,
      recentContext,
      replyInNeapolitan: useNeapolitan,
    });
    const finalText = llmReply || CANNOT_ANSWER_REPLY;
    const trailingQuestion = llmReply ? extractTrailingQuestion(llmReply) : null;
    const isShortFallback = finalText === CANNOT_ANSWER_REPLY || finalText === UNTRUSTED_SOURCES_REPLY;
    const result = {
      sourceType: 'local',
      title: isShortFallback ? 'Napoletano' : `Napoletano — "${rawQuery.slice(0, 60)}"`,
      answerText: finalText,
      speechText: cleanSpeechText(finalText),
      confidence: llmReply ? (isShortFallback ? 'bassa' : 'media') : 'bassa',
      confidenceLabel: llmReply
        ? (isShortFallback ? '🔴 Risposta non disponibile' : '🟡 Risposta AI generale')
        : '🔴 Risposta non disponibile',
      sources: [],
      followUp: trailingQuestion && !isShortFallback
        ? { mode: 'open', prompt: trailingQuestion, topicQuery: rawQuery }
        : null,
      usedLlm: Boolean(llmReply),
      replyInNeapolitan: useNeapolitan,
    };
    if (llmReply && !isShortFallback && !isShortFollowUp) {
      setCached(cacheKey, result);
    }
    recordChannelTurn(sessionKey, rawQuery, result.speechText);
    return result;
  }

  // 4. ROB RUN cross-referenced search across trusted Kefir sites
  const web = await researchRobRunTopic(q || rawQuery, {
    config,
    styleName,
    recentContext,
    replyInNeapolitan: useNeapolitan,
  });

  // 5. Anti-hallucination gate: short exact fallback when no verified ROB RUN sources exist
  if (web.sources.length === 0) {
    const result = {
      sourceType: 'web_crossref',
      title: 'Napoletano',
      answerText: CANNOT_ANSWER_REPLY,
      speechText: cleanSpeechText(CANNOT_ANSWER_REPLY),
      confidence: 'bassa',
      confidenceLabel: '🔴 Nessuna fonte ROB RUN verificata',
      sources: [],
      followUp: null,
      usedLlm: false,
      replyInNeapolitan: useNeapolitan,
    };
    recordChannelTurn(sessionKey, rawQuery, result.speechText);
    return result;
  }

  const normalizedFollowUp = web.followUp
    ? {
        ...web.followUp,
        mode: web.followUp.mode || (web.followUp.speechText ? 'canned' : 'open'),
        topicQuery: web.followUp.topicQuery || rawQuery,
      }
    : null;

  const result = {
    sourceType: 'web_crossref',
    title: `Ricerca incrociata — "${rawQuery.slice(0, 60)}"`,
    answerText: web.summary,
    speechText: cleanSpeechText(web.speechText || web.summary),
    confidence: web.confidence,
    confidenceLabel: web.confidenceLabel,
    sources: web.sources,
    followUp: normalizedFollowUp,
    usedLlm: web.usedLlm,
    replyInNeapolitan: useNeapolitan,
  };

  if (web.sources.length > 0 && !isShortFollowUp) {
    setCached(cacheKey, result);
  }
  recordChannelTurn(sessionKey, rawQuery, result.speechText);
  return result;
}
