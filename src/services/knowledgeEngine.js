import { ARMORS, BUILDINGS, GUIDES, HEISTS, LINKS, WEAPONS } from '../data/robrunData.js';
import { getChannelContext, recordChannelTurn } from './channelSessionStore.js';
import { calculateRaid } from './raidCalculator.js';
import { formatRomeDateTime, getBusinessSitDownStatus, getNextDistrictSitDown, getNextWipe } from './scheduleService.js';
import { fetchPlayerCount } from './steamService.js';
import { answerGeneralWithLlm, normalizeText, researchRobRunTopic } from './researchService.js';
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

function buildQuickReply(title, text, styleName) {
  return {
    sourceType: 'local',
    title,
    answerText: text,
    speechText: cleanSpeechText(text),
    confidence: 'alta',
    confidenceLabel: `🟢 Alta (risposta istantanea${styleName === 'napoletano' ? ' NAPL' : ''})`,
    sources: [],
  };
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

export function matchLocalKnowledge(rawQuery, { db = null, config = {}, guildId = null } = {}) {
  const q = normalizeText(rawQuery);
  if (!q) return null;
  const styleName = db && guildId ? (db.getGuildSettings(guildId).style || 'napoletano') : 'napoletano';
  const isNapl = styleName === 'napoletano';

  // 0. Instant chitchat / greetings (0ms, 0 tokens, 0 web calls)
  if (/(come stai|come va|tutto bene|tutt appost|che si dice|come butta|come te la passi)/.test(q)) {
    const reply = isNapl
      ? "Tutt'appost uagliò! Carico per Looty Bay, dimmi che te serve!"
      : 'Tutto bene, pronto a darti una mano su ROB RUN. Dimmi pure!';
    return buildQuickReply('Napoletano', reply, styleName);
  }
  if (/^(ciao|bella|buongiorno|buonasera|salve|ue|we|ehila|ehi|hey|yo|salut)\b/.test(q) && q.split(/\s+/).length <= 4) {
    const reply = isNapl
      ? 'Ue uagliò! Dimmi tutto, che ti serve su Rob Run?'
      : 'Ciao! Dimmi come posso aiutarti su ROB RUN.';
    return buildQuickReply('Napoletano', reply, styleName);
  }
  if (/(forza napoli|forza napl|sempre napoli)/.test(q)) {
    return buildQuickReply('Forza Napoli!', "Sempre Forza Napoli uagliò! E forza clan NAPL!", styleName);
  }
  if (/(chi sei|cosa sai fare|che sai fare|aiutami)/.test(q)) {
    const reply = isNapl
      ? 'Sono Napoletano, il bot del clan NAPL! So calcoli raid, timer wipe e Sit-Down, rapine, armi, polizia, prigione e se non so qualcosa la cerco incrociando 3 siti affidabili.'
      : 'Sono il bot tattico del clan NAPL per ROB RUN: calcolo raid, timer, rapine, armi, polizia, prigione e ricerca incrociata su 2-3 fonti affidabili.';
    return buildQuickReply('Chi sono', reply, styleName);
  }
  if (/^(grazie|bella li|grande|bravo|sei forte|mitico|perfetto|top)\b/.test(q) && q.split(/\s+/).length <= 4) {
    const reply = isNapl
      ? 'Figurati uagliò, sempre a disposizione!'
      : 'Di nulla, sempre disponibile!';
    return buildQuickReply('Napoletano', reply, styleName);
  }
  if (/(che ore sono|che ora e|orario di adesso|dimmi l ora)/.test(q)) {
    const nowIt = new Intl.DateTimeFormat('it-IT', {
      timeZone: config.timezone || 'Europe/Rome',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
    const reply = isNapl ? `Sono le ${nowIt}, uagliò!` : `Sono le ${nowIt} (ora italiana).`;
    return buildQuickReply('Ora italiana', reply, styleName);
  }
  if (/(come faccio soldi|fare soldi|soldi veloci|guadagnare veloce|farm soldi)/.test(q)) {
    const reply = 'Per fare soldi veloci: rapina negozi e gioiellerie senza uccidere i commessi, completa set Collection Crates allo Smuggler (+400 mila dollari extra), poi ricicla tutto al Laundering Desk e deposita in banca.';
    return buildQuickReply('Soldi veloci — ROB RUN', reply, styleName);
  }
  if (/(dove si trova|dov e|dove sta).*(banca|bank)/.test(q)) {
    return buildQuickReply('Looty Bay Bank', 'La Banca di Looty Bay si trova a Downtown, sull\'isola est.', styleName);
  }
  if (/(dove si trova|dov e|dove sta).*(grand hotel|hotel)/.test(q)) {
    return buildQuickReply('Grand Hotel', 'Il Grand Hotel si trova a Sunny Beach, sull\'isola sud-ovest di Looty Bay.', styleName);
  }
  if (/(dove si trova|dov e|dove sta).*(art gallery|galleria|polizia|centrale)/.test(q)) {
    return buildQuickReply('Palmside', 'La Galleria d\'Arte e la Stazione di Polizia si trovano entrambe a Palmside, l\'isola centrale di Looty Bay.', styleName);
  }
  if (/(dove si trova|dov e|dove sta).*(highlands|shadow governor)/.test(q)) {
    return buildQuickReply('Highlands', 'Highlands è il distretto Livello 3 al centro della mappa del deserto.', styleName);
  }
  if (/(dove si trova|dov e|dove sta).*(lenny|motel)/.test(q)) {
    return buildQuickReply("Lenny's Motel", "Lenny's Motel è uno degli hub esterni accessibili direttamente dalla mappa globale.", styleName);
  }
  if (/(come difendere la base|difesa base|difendere base|proteggere la base)/.test(q)) {
    return buildQuickReply(
      'Difesa Base — ROB RUN',
      'Riempi gli slot di ogni pannello con i migliori fusibili, installa un Allarme di Clan, e ricicla e deposita sempre i soldi in banca prima di sloggare: non esiste protezione offline totale.',
      styleName,
    );
  }
  if (/(inizio wipe|appena iniziato|consigli principiante|consigli base)/.test(q)) {
    return buildQuickReply(
      'Consigli inizio wipe',
      'A inizio wipe: apri subito il conto in banca, gira negozi con DP-9 o KL-545 senza uccidere i commessi, affitta un lotto nel deserto e punta alle Collection Crates.',
      styleName,
    );
  }
  if (/(racconta una battuta|dimmi una battuta|fammi ridere)/.test(q)) {
    const reply = isNapl
      ? 'Sai qual è la differenza tra un raid a una villa e un caffè? Col caffè almeno dormi tranquillo!'
      : 'Un criminale entra in banca a Looty Bay senza trapano e chiede: accettate il bancomat?';
    return buildQuickReply('Napoletano', reply, styleName);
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
        const text = `${res.building.name} (${res.building.labelIt}) non è hackerabile: nessun decoder funziona.`;
        return {
          sourceType: 'local',
          title: `Calcolo Raid — ${res.building.name}`,
          answerText: text,
          speechText: cleanSpeechText(text),
          confidence: 'alta',
          confidenceLabel: '🟢 Alta (database locale verificato)',
          sources: [{ domain: 'Database locale NAPL', title: 'Tabelle Decoder & Fusibili', url: LINKS.robrunInfo, snippet: text }],
        };
      }

      const modeLabel = preset === 'max_exotic' ? 'full Exotic (+20/slot)' : (preset === 'max_legendary' ? 'full Legendary (+5/slot)' : 'vuota (0 fusibili)');
      const answerText =
        `**${res.building.name}** (${modeLabel}) → Difesa totale: **${res.totalDefense} punti**.\n` +
        `• Verdi (1 pt): **${res.decoders.uncommon.count}** (${res.decoders.uncommon.duration})\n` +
        `• Viola (3 pt): **${res.decoders.epic.count}** (${res.decoders.epic.duration})\n` +
        `• Oro (5 pt): **${res.decoders.legendary.count}** (${res.decoders.legendary.duration})`;
      const speechText = `${res.building.labelIt} ${modeLabel}: ${res.decoders.legendary.count} decoder oro in ${res.decoders.legendary.duration}, ${res.decoders.epic.count} viola, oppure ${res.decoders.uncommon.count} verdi.`;
      return {
        sourceType: 'local',
        title: `Calcolo Raid — ${res.building.name}`,
        answerText,
        speechText: cleanSpeechText(speechText),
        confidence: 'alta',
        confidenceLabel: '🟢 Alta (database locale verificato)',
        sources: [{ domain: 'Database locale NAPL', title: `Strutture (${BUILDINGS.length})`, url: LINKS.robrunInfo, snippet: answerText }],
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
      ? `Sit-Down Business attivo ora fino alle ${formatRomeDateTime(business.activeEnd, tz)}.`
      : `Prossimo Sit-Down Business alle ${formatRomeDateTime(business.nextStart, tz)}.`;
    const distText = `Distretti ${district.region} alle ${formatRomeDateTime(district.date, tz)}.`;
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
    };
  }

  // 3. Heists (concise headline-first speech)
  if (/(rapina banca|looty bay bank|\bbank\b|banca)/.test(q) && !/(conto|ricicl|tass)/.test(q)) {
    return buildHeistResult(HEISTS.bank);
  }
  if (/(grand hotel|hotel|buletti|jammer)/.test(q)) {
    return buildHeistResult(HEISTS.grand_hotel);
  }
  if (/(art gallery|galleria|glass cutter|teche)/.test(q)) {
    return buildHeistResult(HEISTS.art_gallery);
  }
  if (/(gioielleri|negozi|lockpick)/.test(q)) {
    return buildHeistResult(HEISTS.jewelry);
  }

  // 4. Local topic guides
  if (/(wanted|polizi|tangente|arrest|most wanted)/.test(q)) {
    return buildGuideResult(GUIDES.police, 'Polizia a Looty Bay: entra in centrale senza maschera. Uccidere un NPC civile dà più 4 Wanted, a 10 sei Most Wanted. Tangente massima 200 mila dollari dal conto.');
  }
  if (/(jail time|anni di prigione|prigione|tatuagg|autorita)/.test(q)) {
    return buildGuideResult(GUIDES.prison, 'Anni di prigione permanenti: circa 1 anno ogni 500 mila sequestrati dai Federali, massimo 40 al giorno per server. Sbloccano spedizioni di Lenny e 23 tatuaggi.');
  }
  if (/(ricicl|launder|soldi sporchi|collection crate|collezion)/.test(q)) {
    return buildGuideResult(GUIDES.economy, 'Ricicla i soldi al Laundering Desk e deposita in banca per proteggerli dai raid offline. I set unici Collection Crates rendono oltre 400 mila dollari in più.');
  }
  if (/(shadow governor|highlands|piramide del potere|creare un clan|costo clan|ranghi clan)/.test(q)) {
    return buildGuideResult(GUIDES.clans, 'Clan: costa 5 mila puliti in banca, tag da 4 caratteri, massimo 100 membri, party da 3. Chi controlla Highlands è Shadow Governor.');
  }
  if (/(albero di lenny|trade laptop|lenny)/.test(q) && /(albero|tree|ricerca|nodi|sbloccare)/.test(q)) {
    return buildGuideResult(GUIDES.lenny, 'Albero di Lenny: 172 oggetti in 8 categorie. Servono prezzo di ricerca, Vendor Tier della base e anni di prigione.');
  }
  if (/(armatur|bastion|steel plate|red armor|gold armor)/.test(q)) {
    const answerText = ARMORS.map((a) => `• **${a.name}** (${a.rarity}): ${a.segments} — ${a.notes}`).join('\n');
    return {
      sourceType: 'local',
      title: 'Armature — ROB RUN',
      answerText: `${answerText}\n\n*Nota: non si riparano una volta rotte, ma si ripristinano in campo con Steel Plates.*`,
      speechText: 'Armature: Light, Medium, Assault, Heavy Gold e Bastion Rossa da 100 punti con 25 percento di mitigazione extra. Si ripristinano con Steel Plates.',
      confidence: 'alta',
      confidenceLabel: '🟢 Alta (database locale verificato)',
      sources: [{ domain: 'Database locale NAPL', title: 'Armature ROB RUN', url: LINKS.robrunInfo, snippet: answerText }],
    };
  }
  if (/(migliori armi|lista armi|elenco armi|ap scalar|sr reaper|lm 249|kl-545|rc 5\.56)/.test(q)) {
    const answerText = WEAPONS.map((w) => `• **${w.name}** (${w.categoryLabel}, \`${w.rarity}\`) — ${w.notes}`).join('\n');
    return {
      sourceType: 'local',
      title: 'Armi principali — ROB RUN',
      answerText,
      speechText: 'Armi principali: DP-9, MC-10, CB45, KL-545, STAR-H, RC 5.56, DMR-14, AP Scalar fino a 1000 colpi al minuto, SR Reaper e LM 249 Mk2 da 200 colpi.',
      confidence: 'alta',
      confidenceLabel: '🟢 Alta (database locale verificato)',
      sources: [{ domain: 'Database locale NAPL', title: 'Armi ROB RUN', url: LINKS.robrunInfo, snippet: answerText }],
    };
  }

  return null;
}

function buildHeistResult(h) {
  const answerText =
    `📍 **${h.location}**\n` +
    `**Requisiti:**\n${h.requirements.map((r) => `• ${r}`).join('\n')}\n` +
    `**Bottino:** ${h.loot}\n` +
    `**Consiglio:** ${h.tips}`;
  const shortReqs = h.requirements.map((r) => r.split('(')[0].trim()).join(', ');
  const speechText = cleanSpeechText(`${h.name}, ${h.location}. Ti servono: ${shortReqs}. ${h.tips}`);
  return {
    sourceType: 'local',
    title: `${h.emoji} Rapina — ${h.name}`,
    answerText,
    speechText,
    confidence: 'alta',
    confidenceLabel: '🟢 Alta (database locale verificato)',
    sources: [{ domain: 'Database locale NAPL', title: h.name, url: LINKS.robrunInfo, snippet: h.loot }],
  };
}

function buildGuideResult(guide, speechText) {
  const answerText = guide.fields.map((f) => `**${f.name}**\n${f.value}`).join('\n\n');
  return {
    sourceType: 'local',
    title: guide.title,
    answerText,
    speechText: cleanSpeechText(speechText),
    confidence: 'alta',
    confidenceLabel: '🟢 Alta (database locale verificato)',
    sources: [{ domain: 'Database locale NAPL', title: guide.title, url: LINKS.robrunInfo, snippet: guide.description }],
  };
}

export async function answerQuestion(rawQuery, { db = null, config = {}, guildId = null, sessionKey = null } = {}) {
  const q = normalizeText(rawQuery);
  const settings = db && guildId ? db.getGuildSettings(guildId) : { style: 'napoletano', region: 'EU' };
  const styleName = settings.style || 'napoletano';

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
        speechText: `Adesso ci sono ${formatted} giocatori online su Rob Run.`,
        confidence: 'alta',
        confidenceLabel: '🟢 Alta (API ufficiale Steam live)',
        sources: [{ domain: 'store.steampowered.com', title: 'Steam Player Count', url: LINKS.steam, snippet: text }],
      };
      recordChannelTurn(sessionKey, rawQuery, result.speechText);
      return result;
    } catch {
      // Fall through to web research
    }
  }

  // 1. Instant local match (0 network / 0 tokens)
  const local = matchLocalKnowledge(rawQuery, { db, config, guildId });
  if (local) {
    recordChannelTurn(sessionKey, rawQuery, local.speechText);
    return local;
  }

  // 2. Per-channel isolated context (skip shared cache only on short follow-ups with active context)
  const recentContext = sessionKey ? getChannelContext(sessionKey) : '';
  const isShortFollowUp = Boolean(recentContext) && q.split(/\s+/).filter(Boolean).length < 5;

  const cacheKey = `${styleName}:${q}`;
  if (!isShortFollowUp) {
    const cached = getCached(cacheKey);
    if (cached) {
      recordChannelTurn(sessionKey, rawQuery, cached.speechText);
      return cached;
    }
  }

  // 3. Cross-referenced search across 2-3+ reliable sites
  const web = await researchRobRunTopic(rawQuery, { config, styleName, recentContext });

  // 4. Smart general LLM fallback when web cross-ref finds 0 sources and an LLM key exists
  if (web.sources.length === 0) {
    const llmReply = await answerGeneralWithLlm(rawQuery, { config, styleName, recentContext });
    if (llmReply) {
      const result = {
        sourceType: 'local',
        title: `Napoletano — "${rawQuery.slice(0, 60)}"`,
        answerText: llmReply,
        speechText: cleanSpeechText(llmReply),
        confidence: 'media',
        confidenceLabel: '🟡 Risposta AI generale (nessuna fonte ROB RUN diretta)',
        sources: [],
        usedLlm: true,
      };
      recordChannelTurn(sessionKey, rawQuery, result.speechText);
      return result;
    }
  }

  const result = {
    sourceType: 'web_crossref',
    title: `Ricerca incrociata — "${rawQuery.slice(0, 60)}"`,
    answerText: web.summary,
    speechText: cleanSpeechText(web.summary),
    confidence: web.confidence,
    confidenceLabel: web.confidenceLabel,
    sources: web.sources,
    usedLlm: web.usedLlm,
  };

  if (web.sources.length > 0 && !isShortFollowUp) {
    setCached(cacheKey, result);
  }
  recordChannelTurn(sessionKey, rawQuery, result.speechText);
  return result;
}
