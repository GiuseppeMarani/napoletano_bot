import { ARMORS, BUILDINGS, GUIDES, HEISTS, LINKS, WEAPONS } from '../data/robrunData.js';
import { calculateRaid } from './raidCalculator.js';
import { formatRomeDateTime, getBusinessSitDownStatus, getNextDistrictSitDown, getNextWipe } from './scheduleService.js';
import { fetchPlayerCount } from './steamService.js';
import { normalizeText, researchRobRunTopic } from './researchService.js';
import { cleanSpeechText } from './ttsService.js';

const BUILDING_KEYWORDS = [
  { id: 'small_house', keys: ['small house', 'casa piccola', 'casetta'] },
  { id: 'mansion', keys: ['mansion', 'villa'] },
  { id: 'chem_lab', keys: ['chemical lab', 'chemical laboratory', 'laboratorio chimico', 'laboratorio'] },
  { id: 'large_garage', keys: ['large garage', 'large car garage', 'garage grande'] },
  { id: 'car_garage', keys: ['car garage', 'garage'] },
  { id: 'grow_room', keys: ['grow room', 'serra'] },
  { id: 'warehouse', keys: ['warehouse', 'magazzino'] },
  { id: 'workshop', keys: ['workshop', 'officina'] },
  { id: 'trailer', keys: ['trailer', 'roulotte'] },
  { id: 'concrete_fence', keys: ['concrete fence', 'recinzione cemento', 'cemento'] },
  { id: 'metal_fence', keys: ['metal fence', 'recinzione metallica', 'metallica'] },
  { id: 'mesh_fence', keys: ['mesh fence', 'recinzione rete', 'rete'] },
  { id: 'farm_fence', keys: ['farm fence', 'recinzione agricola'] },
];

export function matchLocalKnowledge(rawQuery, { db = null, config = {}, guildId = null } = {}) {
  const q = normalizeText(rawQuery);
  if (!q) return null;

  // 1. Raid calculation lookup
  if (/(decoder|raid|fusibil|difes|hacker|sfond)/.test(q)) {
    const matched = BUILDING_KEYWORDS.find((entry) => entry.keys.some((k) => q.includes(k)));
    if (matched) {
      const wantsMax = /(max|full|pien|legendary|oro|massim)/.test(q);
      const wantsExotic = /(exotic|ross)/.test(q);
      const preset = wantsExotic ? 'max_exotic' : (wantsMax ? 'max_legendary' : 'empty');
      const res = calculateRaid({ buildingId: matched.id, preset });

      if (!res.hackable) {
        const text = `${res.building.name} (${res.building.labelIt}) non ha pannelli hackerabili e non può essere raidata con i Decoder.`;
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
      const speechText = `Per una ${res.building.labelIt} ${modeLabel} servono ${res.decoders.legendary.count} decoder oro in ${res.decoders.legendary.duration}, oppure ${res.decoders.epic.count} decoder viola, oppure ${res.decoders.uncommon.count} decoder verdi.`;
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
      ? `Sit-Down Business ATTIVO adesso fino alle ${formatRomeDateTime(business.activeEnd, tz)}.`
      : `Prossimo Sit-Down Business alle ${formatRomeDateTime(business.nextStart, tz)} (ora italiana).`;
    const distText = `Prossimo Sit-Down Distretti (${district.region}) alle ${formatRomeDateTime(district.date, tz)}.`;
    const wipeText = wipe
      ? `Prossimo Wipe (Federal Raid): ${formatRomeDateTime(wipe.date, tz)}.`
      : 'Wipe del server non ancora configurato (usa /setup wipe).';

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

  // 3. Heists (Bank, Grand Hotel, Art Gallery, Jewelry)
  if (/(rapina banca|looty bay bank|\bbank\b|banca)/.test(q) && !/(conto|ricicl|tass)/.test(q)) {
    const h = HEISTS.bank;
    return buildHeistResult(h);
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

  // 4. Local topic guides (only match clearly known topics so unknown/niche questions go to 2-3 site research!)
  if (/(wanted|polizi|tangente|arrest|most wanted)/.test(q)) {
    return buildGuideResult(GUIDES.police, 'Per la polizia a Looty Bay: niente maschera in centrale. Uccidere un NPC civile dà più 4 Wanted, a 10 sei Most Wanted. Puoi pagare una tangente fino a 200 mila dollari dal conto.');
  }
  if (/(jail time|anni di prigione|prigione|tatuagg|autorita)/.test(q)) {
    return buildGuideResult(GUIDES.prison, 'Gli anni di prigione sono permanenti dopo il wipe: circa 1 anno ogni 500 mila dollari sequestrati dai Federali, massimo 40 anni per server al giorno. Sbloccano spedizioni di Lenny e 23 tatuaggi.');
  }
  if (/(ricicl|launder|soldi sporchi|collection crate|collezion)/.test(q)) {
    return buildGuideResult(GUIDES.economy, 'Il bottino si ricicla al Laundering Desk in base e si deposita in banca per proteggerlo dai raid offline. Le Collection Crates allo Smuggler rendono oltre 400 mila dollari in più.');
  }
  if (/(shadow governor|highlands|piramide del potere|creare un clan|costo clan|ranghi clan)/.test(q)) {
    return buildGuideResult(GUIDES.clans, 'Creare un clan costa 5 mila soldi puliti in banca, tag da 4 caratteri, massimo 100 membri, party da 3. Il clan che controlla Highlands ottiene il titolo di Shadow Governor.');
  }
  if (/(albero di lenny|trade laptop|lenny)/.test(q) && /(albero|tree|ricerca|nodi|sbloccare)/.test(q)) {
    return buildGuideResult(GUIDES.lenny, 'Albero di Lenny sul Trade Laptop: 172 oggetti in 8 categorie. Servono prezzo di ricerca, Vendor Tier della base e anni di prigione richiesti.');
  }
  if (/(armatur|bastion|steel plate|red armor|gold armor)/.test(q)) {
    const answerText = ARMORS.map((a) => `• **${a.name}** (${a.rarity}): ${a.segments} — ${a.notes}`).join('\n');
    return {
      sourceType: 'local',
      title: 'Armature — ROB RUN',
      answerText: `${answerText}\n\n*Nota: non si riparano una volta rotte, ma si ripristinano in campo con Steel Plates.*`,
      speechText: 'Le armature vanno da Light, Medium, Assault, Heavy Gold fino alla Bastion Rossa da 100 punti con 25 percento di mitigazione extra. Si ripristinano con Steel Plates.',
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
      speechText: 'Tra le armi principali ci sono DP-9, MC-10, CB45, KL-545, STAR-H, RC 5.56, DMR-14, AP Scalar fino a 1000 colpi al minuto, SR Reaper e la pesante LM 249 Mk2.',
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
  const speechText = cleanSpeechText(`${h.name} a ${h.location}. Servono: ${h.requirements.join(', ')}. ${h.tips}`);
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

export async function answerQuestion(rawQuery, { db = null, config = {}, guildId = null } = {}) {
  const q = normalizeText(rawQuery);
  const styleName = db && guildId ? db.getGuildSettings(guildId).style : 'napoletano';

  // Live Steam player count check
  if (/(quanti giocatori|player online|giocatori online|stato steam)/.test(q)) {
    try {
      const count = await fetchPlayerCount(config.steamAppId);
      const formatted = new Intl.NumberFormat('it-IT').format(count);
      const text = `Su Steam ci sono **${formatted}** giocatori online su ROB RUN in questo momento.`;
      return {
        sourceType: 'local',
        title: 'Giocatori Online — Steam',
        answerText: text,
        speechText: `Adesso ci sono ${formatted} giocatori online su Rob Run su Steam.`,
        confidence: 'alta',
        confidenceLabel: '🟢 Alta (API ufficiale Steam live)',
        sources: [{ domain: 'store.steampowered.com', title: 'Steam Player Count', url: LINKS.steam, snippet: text }],
      };
    } catch {
      // Fall through to web research
    }
  }

  // 1. Check local instant ROB RUN knowledge first
  const local = matchLocalKnowledge(rawQuery, { db, config, guildId });
  if (local) return local;

  // 2. Otherwise search 2-3+ reliable sites and cross-reference
  const web = await researchRobRunTopic(rawQuery, { config, styleName });
  return {
    sourceType: 'web_crossref',
    title: `Ricerca incrociata — "${rawQuery.slice(0, 60)}"`,
    answerText: web.summary,
    speechText: cleanSpeechText(web.summary),
    confidence: web.confidence,
    confidenceLabel: web.confidenceLabel,
    sources: web.sources,
    usedLlm: web.usedLlm,
  };
}
