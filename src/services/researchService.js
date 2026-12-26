import { fetchPatchNotes } from './steamService.js';
import { getStyle } from '../data/robrunData.js';

const USER_AGENT = 'NapoletanoBot/1.0 (Clan NAPL ROB RUN)';
const SITEMAP_TTL_MS = 60 * 60 * 1000;
const PAGE_CACHE_TTL_MS = 30 * 60 * 1000;
const PAGE_CACHE_MAX = 120;
const STEAM_NEWS_TTL_MS = 15 * 60 * 1000;
const sitemapCache = new Map();
const pageCache = new Map();
let steamNewsCache = { appId: null, items: [], fetchedAt: 0 };

export const TRUSTED_ROBRUN_DOMAINS = new Set([
  'robrun.info',
  'robrundatabase.com',
  'store.steampowered.com',
]);

const KEFIR_ROBRUN_EVIDENCE_REGEX = /\b(?:rob\s*run|robrun|kefir|looty\s*bay|lenny|highlands|sit-down|laundering|heist|fence\s+value|settlement|decoder|trader|4262460)\b/i;
const CYRILLIC_RUN_REGEX = /[А-Яа-яЁё]{6,}/;

const STOP_WORDS = new Set([
  'che', 'chi', 'cui', 'del', 'della', 'delle', 'dello', 'degli', 'dei', 'dal', 'dalla',
  'con', 'per', 'tra', 'fra', 'sul', 'sulla', 'sulle', 'sullo', 'nel', 'nella', 'nelle',
  'nello', 'una', 'uno', 'gli', 'come', 'dove', 'quando', 'quanto', 'quanti', 'quanta',
  'quante', 'qual', 'quale', 'quali', 'cosa', 'sono', 'sei', 'siamo', 'essere', 'avere',
  'fare', 'puo', 'puoi', 'serve', 'servono', 'trovo', 'trovare', 'funziona', 'spiega',
  'dimmi', 'rob', 'run', 'robrun', 'kefir', 'gioco', 'the', 'and', 'for', 'with', 'how',
  'what', 'where', 'when', 'does', 'can', 'from', 'that', 'this', 'your', 'about', 'guide',
  'wiki', 'info', 'game', 'into', 'are', 'you', 'will', 'all', 'its', 'more', 'best',
  'il', 'la', 'lo', 'le', 'li', 'un', 'al', 'ai', 'si', 'ci', 'ne', 'mi', 'ti',
  'posso', 'prendo', 'prendere', 'prendono', 'ottenere', 'ottengo', 'trova', 'trovano',
  'funzionano', 'compra', 'comprare', 'costa', 'costano', 'faccio', 'usa', 'usare',
]);

const GENERIC_SLUG_WORDS = new Set([
  'room', 'key', 'box', 'bag', 'gun', 'car', 'plan', 'part',
  'item', 'items', 'guide', 'guides', 'card', 'bank', 'base', 'cash', 'raid',
]);

const IT_TO_EN_SYNONYMS = {
  banca: ['bank', 'vault'],
  caveau: ['vault', 'bank'],
  rapina: ['heist', 'robbery', 'bank'],
  rapine: ['heist', 'robbery'],
  trapano: ['drill'],
  elicottero: ['helicopter', 'heli'],
  auto: ['vehicle', 'car'],
  macchina: ['vehicle', 'car'],
  macchine: ['vehicle', 'car'],
  veicolo: ['vehicle', 'car'],
  veicoli: ['vehicle', 'car'],
  elicotteri: ['helicopter', 'heli'],
  chiave: ['key', 'keycard'],
  chiavi: ['key', 'keycard'],
  scheda: ['keycard', 'card'],
  tessera: ['keycard', 'card'],
  gioielleria: ['jewelry', 'store'],
  gioielli: ['jewelry', 'gem'],
  galleria: ['gallery', 'art'],
  albergo: ['hotel', 'grand'],
  prigione: ['prison', 'jail'],
  carcere: ['prison', 'jail'],
  anni: ['jail', 'sentence', 'prison'],
  tatuaggi: ['tattoo', 'authority'],
  tatuaggio: ['tattoo', 'authority'],
  autorita: ['authority', 'tattoo'],
  polizia: ['police', 'cop'],
  poliziotto: ['police', 'cop'],
  poliziotti: ['police', 'cop'],
  tangente: ['bribe', 'arrest'],
  ricercato: ['wanted'],
  fusibile: ['fuse', 'electronic'],
  fusibili: ['fuse', 'electronic'],
  decoder: ['decoder'],
  lockpick: ['lockpick'],
  jammer: ['jammer'],
  tagliavetro: ['glass', 'cutter'],
  grow: ['grow'],
  base: ['base', 'plot', 'house', 'building'],
  basi: ['base', 'plot', 'building'],
  casa: ['house', 'small-house', 'mansion'],
  villa: ['mansion'],
  garage: ['garage'],
  magazzino: ['warehouse'],
  serra: ['grow', 'room'],
  laboratorio: ['chemical', 'lab'],
  recinzione: ['fence'],
  allarme: ['alarm', 'security'],
  arma: ['weapon', 'gun'],
  armi: ['weapon', 'gun'],
  pistola: ['pistol', 'dp-9'],
  fucile: ['rifle', 'ar'],
  armatura: ['armor', 'body-armor', 'bastion'],
  armature: ['armor', 'body-armor'],
  piastre: ['plate', 'steel'],
  riciclaggio: ['launder', 'laundering', 'money'],
  riciclare: ['launder', 'laundering'],
  soldi: ['money', 'cash', 'launder'],
  denaro: ['money', 'cash'],
  collezione: ['collection', 'crate'],
  collezioni: ['collection', 'crate'],
  distretto: ['district', 'highlands'],
  distretti: ['district', 'highlands'],
  governatore: ['governor', 'shadow', 'highlands'],
  clan: ['clan', 'sit-down'],
  guerra: ['war', 'conflict', 'sit-down'],
  tasse: ['tax', 'taxes'],
  mappa: ['map', 'looty-bay'],
  aggiornamento: ['update', 'patch', 'hotfix'],
  patch: ['update', 'patch', 'hotfix'],
  droga: ['drug', 'grow', 'chemical'],
  cristalli: ['crystal', 'chemical', 'lab'],
  piante: ['plant', 'grow'],
  barca: ['yacht', 'boat'],
  yacht: ['yacht', 'boat'],
  lenny: ['lenny', 'tree', 'shipment'],
  albero: ['tree', 'lenny', 'research'],
  ricerca: ['research', 'tree', 'lenny'],
  negozio: ['shop', 'store', 'business'],
  negozi: ['shop', 'store', 'business'],
  cassa: ['safe', 'register', 'cash'],
  cassaforte: ['safe', 'master-key'],
  evento: ['event', 'sit-down'],
  eventi: ['event', 'sit-down'],
  drop: ['drop', 'cargo'],
};

const GEMINI_GAMING_SAFETY = [
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
];

export function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function tokenizeQuery(query) {
  const words = normalizeText(query)
    .replace(/[^a-z0-9-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  const expanded = new Set(words);
  for (const w of words) {
    if (IT_TO_EN_SYNONYMS[w]) {
      for (const syn of IT_TO_EN_SYNONYMS[w]) {
        expanded.add(syn);
      }
    }
  }
  return [...expanded];
}

const FOREIGN_LANG_PATH_REGEX = /\/(?:de|ru|fr|es|pt|pl|tr|ja|ko|zh|uk|vi|th|id|nl|sv|cs|ar|hi|pt-br|zh-cn|zh-tw)\//i;

export function isAllowedLanguageUrl(url) {
  return !FOREIGN_LANG_PATH_REGEX.test(String(url ?? ''));
}

export function extractSitemapUrls(xml) {
  const urls = [];
  const regex = /<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi;
  let match;
  while ((match = regex.exec(String(xml ?? ''))) !== null) {
    if (isAllowedLanguageUrl(match[1])) {
      urls.push(match[1]);
    }
  }
  return urls;
}

export function verifyKefirRobRunSource({ domain, url, title, text } = {}) {
  const cleanDomain = String(domain ?? '').toLowerCase();
  if (!TRUSTED_ROBRUN_DOMAINS.has(cleanDomain)) return false;

  const cleanUrl = String(url ?? '');
  if (cleanDomain === 'robrun.info' && !/^https:\/\/robrun\.info\/en\//i.test(cleanUrl)) {
    return false;
  }

  const combined = `${title ?? ''} ${text ?? ''}`;
  if (CYRILLIC_RUN_REGEX.test(combined)) return false;

  return KEFIR_ROBRUN_EVIDENCE_REGEX.test(`${cleanUrl} ${combined}`);
}

export function stripHtml(html) {
  const raw = String(html ?? '');
  const mainMatch = raw.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)>/i);
  const target = mainMatch ? mainMatch[1] : raw;
  return target
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<button[\s\S]*?<\/button>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8211;/g, '-')
    .replace(/&nbsp;/g, ' ')
    .replace(/\b(?:Save item|Research tree|Copy link|Report issue|Skip to content|Find a tool or item)\b/gi, ' ')
    .replace(/\bCOMMUNITY CORRECTIONS\b/gi, ' ')
    .replace(/\bReport (?:inaccurate data|a location)\b/gi, ' ')
    .replace(/\bHelp us improve this reference\.?/gi, ' ')
    .replace(/\bKnow where to find [^?]+\?/gi, ' ')
    .replace(/\bShare the location for review\.?/gi, ' ')
    .replace(/\bNo confirmed way to obtain [^.]+\.?/gi, ' ')
    .replace(/\bRecently viewed\b/gi, ' ')
    .replace(/Show on map\s*↗?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTitle(html, fallback = '') {
  const m = String(html ?? '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? stripHtml(m[1]).slice(0, 120) : fallback;
}

function extractBestSnippet(text, tokens, maxLen = 420) {
  const clean = String(text ?? '').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;

  // Structured item/stat cards (robrun.info & robrundatabase.com) often omit periods; preserve the exact header facts!
  if (/^(?:How to get\b|(?:Common|Uncommon|Rare|Epic|Legendary|Exotic)\b)/i.test(clean) || /\b(?:Buy price|Fence value|Barter recipe)\s*\$/i.test(clean.slice(0, 360))) {
    return clean.slice(0, maxLen).trim();
  }

  const sentences = clean.split(/(?<=[.!?])\s+/).filter((s) => s.length >= 25 && s.length <= 420);
  if (sentences.length === 0) return `${clean.slice(0, maxLen - 1)}…`;

  const scored = sentences.map((sentence, idx) => {
    const low = normalizeText(sentence);
    let score = 0;
    for (const tok of tokens) {
      if (low.includes(tok)) score += 2;
    }
    if (/\d+/.test(sentence)) score += 0.5;
    return { sentence, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const picked = [];
  let total = 0;
  for (const item of scored) {
    if (item.score === 0 && picked.length > 0) break;
    if (total + item.sentence.length + 1 > maxLen) continue;
    picked.push(item);
    total += item.sentence.length + 1;
    if (picked.length >= 3) break;
  }

  if (picked.length === 0) return `${sentences[0].slice(0, maxLen - 1)}…`;
  picked.sort((a, b) => a.idx - b.idx);
  return picked.map((p) => p.sentence).join(' ');
}

function indexSitemapUrls(urls, pathPrefix = '') {
  const entries = [];
  for (const url of urls) {
    if (!isAllowedLanguageUrl(url)) continue;
    const pathPart = url.replace(/^https?:\/\/[^/]+/, '');
    if (pathPrefix && !pathPart.toLowerCase().startsWith(pathPrefix.toLowerCase())) continue;
    const slug = normalizeText(pathPart.replace(/[/_.-]+/g, ' ')).trim();
    const slugWords = new Set(slug.split(/\s+/).filter(Boolean));
    entries.push({ url, slug, slugWords });
  }
  return entries;
}

async function fetchCachedSitemap(sitemapUrl, pathPrefix = '') {
  const cacheKey = `${sitemapUrl}|${pathPrefix}`;
  const cached = sitemapCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < SITEMAP_TTL_MS) {
    return cached.entries;
  }
  const res = await fetch(sitemapUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Sitemap HTTP ${res.status}`);
  const xml = await res.text();
  const entries = indexSitemapUrls(extractSitemapUrls(xml), pathPrefix);
  sitemapCache.set(cacheKey, { entries, fetchedAt: Date.now() });
  return entries;
}

async function fetchCachedPage(url) {
  const cached = pageCache.get(url);
  if (cached && Date.now() - cached.fetchedAt < PAGE_CACHE_TTL_MS) {
    return cached;
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return null;
  const html = await res.text();
  const entry = {
    body: stripHtml(html),
    title: extractTitle(html, ''),
    fetchedAt: Date.now(),
  };
  if (pageCache.size >= PAGE_CACHE_MAX) {
    const oldestKey = pageCache.keys().next().value;
    if (oldestKey) pageCache.delete(oldestKey);
  }
  pageCache.set(url, entry);
  return entry;
}

function pickTopSitemapUrls(entries, tokens, { preferItems = false, maxUrls = 1 } = {}) {
  const scored = [];
  for (const entry of entries) {
    let score = 0;
    const matchedTokens = [];
    for (const tok of tokens) {
      if (entry.slugWords.has(tok)) {
        score += tok.length >= 4 ? 5 : 3;
        matchedTokens.push(tok);
      } else if (tok.length >= 4 && entry.slug.includes(tok)) {
        score += 2;
        matchedTokens.push(tok);
      }
    }
    if (score === 0) continue;
    // Reject single-generic-word false hits (e.g. "grow room" -> "room_key_1")
    if (tokens.length >= 2 && matchedTokens.length === 1 && GENERIC_SLUG_WORDS.has(matchedTokens[0])) {
      continue;
    }
    const isItemPath = /\/items?(?:\/|$)/i.test(entry.url);
    if (preferItems && isItemPath) {
      score += 4;
    } else if (/\/(items?|guides?|mechanics?|heists|weapons|shipments|maps|jail|loot)/.test(entry.url)) {
      score += 1;
    }
    if (score >= 5) {
      scored.push({ url: entry.url, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));
  return scored.slice(0, maxUrls);
}

async function searchSitemapSource(domain, sitemapUrl, tokens, pathPrefix = '', { preferItems = false, maxPages = 1 } = {}) {
  const entries = await fetchCachedSitemap(sitemapUrl, pathPrefix);
  const pickedList = pickTopSitemapUrls(entries, tokens, { preferItems, maxUrls: maxPages });
  if (pickedList.length === 0) return null;

  const pages = await Promise.all(
    pickedList.map(async (picked) => {
      const page = await fetchCachedPage(picked.url);
      if (!page || !page.body) return null;
      const title = page.title || domain;
      const snippet = extractBestSnippet(page.body, tokens, maxPages > 1 ? 300 : 520);
      if (!snippet) return null;
      if (!verifyKefirRobRunSource({ domain, url: picked.url, title, text: `${page.body.slice(0, 600)} ${snippet}` })) {
        return null;
      }
      return { url: picked.url, title, snippet, score: picked.score };
    }),
  );

  const valid = pages.filter(Boolean);
  if (valid.length === 0) return null;

  if (valid.length === 1) {
    return {
      domain,
      title: valid[0].title,
      url: valid[0].url,
      snippet: valid[0].snippet,
      score: valid[0].score,
    };
  }

  const combinedSnippet = valid
    .map((p) => {
      const tierSlug = p.url.replace(/\/+$/, '').split('/').pop();
      return `[${tierSlug}] ${p.snippet}`;
    })
    .join(' | ');
  return {
    domain,
    title: valid[0].title,
    url: valid[0].url,
    snippet: combinedSnippet.slice(0, 680),
    score: valid[0].score,
  };
}

async function getCachedSteamNews(appId) {
  const targetAppId = String(appId || '4262460');
  if (
    steamNewsCache.appId === targetAppId &&
    steamNewsCache.items.length > 0 &&
    Date.now() - steamNewsCache.fetchedAt < STEAM_NEWS_TTL_MS
  ) {
    return steamNewsCache.items;
  }
  const items = await fetchPatchNotes(targetAppId, 15);
  steamNewsCache = { appId: targetAppId, items, fetchedAt: Date.now() };
  return items;
}

async function searchSteamNews(appId, tokens) {
  const items = await getCachedSteamNews(appId);
  let best = null;
  let bestScore = 0;

  for (const item of items) {
    const combinedNorm = normalizeText(`${item.title} ${item.summary}`);
    let score = 0;
    for (const tok of tokens) {
      if (normalizeText(item.title).includes(tok)) score += 3;
      else if (combinedNorm.includes(tok)) score += 1.5;
    }
    if (score > bestScore) {
      bestScore = score;
      best = {
        domain: 'store.steampowered.com',
        title: `Steam: ${item.title}`,
        url: item.url,
        snippet: item.summary || item.title,
        score,
      };
    }
  }
  if (bestScore < 2 || !best) return null;
  if (!verifyKefirRobRunSource({ domain: best.domain, url: best.url, title: best.title, text: best.snippet })) {
    return null;
  }
  return best;
}

export function warmUpResearchCache(config = {}) {
  const appId = config.steamAppId || '4262460';
  void Promise.allSettled([
    fetchCachedSitemap('https://robrun.info/sitemap.xml', '/en/'),
    fetchCachedSitemap('https://robrundatabase.com/sitemap.xml', ''),
    getCachedSteamNews(appId),
  ]).then((results) => {
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    console.log(`[research] ✅ Cache ROB RUN (Kefir) pre-riscaldata (${ok}/3 fonti pronte).`);
  }).catch(() => {});
}

export const CANNOT_ANSWER_REPLY = 'Non posso bro.';
export const UNTRUSTED_SOURCES_REPLY = 'Non mi fido delle fonti che ho fratè.';

const UNCERTAIN_SOURCES_REGEX = /(?:le\s+fonti(?:\s+fornite)?\s+non\s+(?:contengono|forniscono|menzionano|includono|riportano|parlano|hanno)|nelle\s+fonti(?:\s+fornite)?\s+non\s+(?:c['’][eè]|ci\s+sono|trovo|risulta)|non\s+ho\s+(?:trovato\s+)?(?:informazioni|dati)\s+(?:sufficienti|precisi|verificati)\s+(?:nelle\s+fonti|su\s+quest)|non\s+posso\s+(?:confermare|verificare)\s+(?:dalle|con\s+le)\s+fonti)/i;

export function normalizeUncertainSourceReply(text) {
  const cleaned = String(text ?? '').trim();
  if (!cleaned) return '';
  if (UNCERTAIN_SOURCES_REGEX.test(cleaned)) {
    return UNTRUSTED_SOURCES_REPLY;
  }
  return cleaned;
}

export function crossReferenceFindings(query, findings) {
  const tokens = tokenizeQuery(query);
  const byDomain = new Map();

  for (const f of findings) {
    if (!f || !f.domain || !f.snippet) continue;
    const prev = byDomain.get(f.domain);
    if (!prev || (f.score ?? 0) > (prev.score ?? 0)) {
      byDomain.set(f.domain, f);
    }
  }

  const uniqueSources = [...byDomain.values()]
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, 3);

  if (uniqueSources.length === 0) {
    return {
      confidence: 'bassa',
      confidenceLabel: '🔴 Non confermata (0 fonti trovate)',
      sharedTerms: [],
      sources: [],
      summary: CANNOT_ANSWER_REPLY,
    };
  }

  const termDomains = new Map();
  for (const src of uniqueSources) {
    const norm = normalizeText(`${src.title} ${src.snippet}`);
    const words = new Set(norm.match(/[a-z0-9]{3,}/g) ?? []);
    for (const w of words) {
      if (STOP_WORDS.has(w)) continue;
      if (!termDomains.has(w)) termDomains.set(w, new Set());
      termDomains.get(w).add(src.domain);
    }
  }

  const sharedTerms = [...termDomains.entries()]
    .filter(([, doms]) => doms.size >= 2)
    .map(([word]) => word)
    .sort((a, b) => {
      const aMatch = tokens.includes(a) ? 1 : 0;
      const bMatch = tokens.includes(b) ? 1 : 0;
      return bMatch - aMatch || b.length - a.length;
    })
    .slice(0, 8);

  const hasQueryOverlapAcrossSources = sharedTerms.some((t) => tokens.includes(t));

  let confidence = 'media';
  let confidenceLabel = '🟡 Media (1 fonte trovata — verifica consigliata)';
  if (uniqueSources.length >= 2 && (sharedTerms.length >= 2 || hasQueryOverlapAcrossSources)) {
    confidence = 'alta';
    confidenceLabel = `🟢 Alta (incrociata su ${uniqueSources.length} fonti affidabili)`;
  } else if (uniqueSources.length >= 2) {
    confidence = 'media';
    confidenceLabel = `🟡 Media (${uniqueSources.length} fonti trovate, bassa sovrapposizione)`;
  }

  const summaryParts = uniqueSources.map((s) => `• **${s.domain}:** ${s.snippet.slice(0, 220)}${s.snippet.length > 220 ? '…' : ''}`);
  if (sharedTerms.length > 0 && uniqueSources.length >= 2) {
    summaryParts.push(`\n**Elementi in comune tra le fonti:** \`${sharedTerms.slice(0, 6).join('`, `')}\``);
  }

  return {
    confidence,
    confidenceLabel,
    sharedTerms,
    sources: uniqueSources,
    summary: summaryParts.join('\n'),
  };
}

const ITEM_FOLLOWUPS = [
  {
    keys: ['drill', 'trapano', 'mini drill'],
    prompt: 'Vuoi sapere come ottenere il trapano?',
    title: 'Come ottenere Drill / Mini Drill',
    answerText: '1. Controlla l\'albero di **Lenny** sul Trade Laptop (richiede tier base e soldi).\n2. Scambia o acquista componenti al mercato nero di **Lenny\'s Motel**.\n3. In alternativa, puoi saccheggiarli da casse e rapine di livello alto a Looty Bay.',
    speechText: 'Primo: sbloccalo nell\'albero di Lenny sul Trade Laptop. Secondo: cercalo tramite scambi a Lenny\'s Motel. Terzo: può uscire anche nelle casse di alto livello a Looty Bay.',
  },
  {
    keys: ['bank id', 'id card', 'tessera bancaria', 'access card', 'keycard', 'scheda', 'gold keycard'],
    prompt: 'Vuoi sapere come trovare le Keycard?',
    title: 'Come ottenere Keycard e Bank ID Card',
    answerText: '1. Controlla le progressioni e i baratti su **Lenny** (anche usando USB Hacking Tools).\n2. Cerca nelle casseforti e negli armadietti degli edifici ad alto valore a Looty Bay.\n3. Tieni sempre d\'occhio gli drop e il mercato nero dopo i Sit-Down.',
    speechText: 'Primo: controlla baratti e missioni con Lenny, anche usando USB Hacking Tools. Secondo: cerca nelle casseforti degli edifici di valore a Looty Bay. Terzo: controlla i drop in mappa.',
  },
  {
    keys: ['jammer', 'disturbatore'],
    prompt: 'Vuoi sapere come ottenere il Jammer?',
    title: 'Come ottenere il Jammer',
    answerText: '1. Sbloccalo nei nodi Gadget dell\'**Albero di Lenny** (Trade Laptop).\n2. Portalo al piano inferiore del **Grand Hotel** per disattivare la sicurezza dell\'auto da esposizione Buletti.',
    speechText: 'Primo: sblocca il Jammer nella sezione Gadget dell\'albero di Lenny sul Trade Laptop. Secondo: usalo al piano inferiore del Grand Hotel per sbloccare l\'auto Buletti.',
  },
  {
    keys: ['glass cutter', 'tagliavetro'],
    prompt: 'Vuoi sapere come avere il Glass Cutter?',
    title: 'Come ottenere il Glass Cutter',
    answerText: '1. Cercalo nell\'**Albero di Lenny** (categoria Gadget/Strumenti) o nel mercato nero.\n2. Usalo alle teche dell\'**Art Gallery** a Palmside per evitare allarmi immediati.',
    speechText: 'Primo: procurati il Glass Cutter tramite l\'albero di Lenny o il mercato nero. Secondo: usalo sulle teche della Galleria d\'Arte a Palmside.',
  },
  {
    keys: ['master key', 'chiave master', 'chiave maestra'],
    prompt: 'Vuoi sapere come aprire le casseforti interne con la Master Key?',
    title: 'Master Key per casseforti interne',
    answerText: '1. I **Decoder** aprono solo i pannelli esterni delle strutture.\n2. Per casseforti e armadietti blindati interni ti serve la **Master Key**, recuperabile nel loot raro o tramite progressione/Lenny.',
    speechText: 'I decoder aprono solo il pannello esterno. Per le casseforti dentro la base serve la Master Key, che trovi nel loot raro o tramite Lenny.',
  },
  {
    keys: ['decoder'],
    prompt: 'Vuoi sapere quanti decoder servono per la struttura?',
    title: 'Potenza Decoder (12s l\'uno)',
    answerText: '• **Uncommon (Verde):** 1 punto difesa.\n• **Epic (Viola):** 3 punti difesa.\n• **Legendary (Oro):** 5 punti difesa.\nUsa `/raid` per il calcolo esatto!',
    speechText: 'Decoder verdi 1 punto, viola 3 punti, oro 5 punti. Ognuno impiega 12 secondi. Usa barra raid per il conto esatto.',
  },
  {
    keys: ['fusibil', 'fuse'],
    prompt: 'Vuoi sapere quanto difende ogni tipo di fusibile?',
    title: 'Valore Fusibili Elettronici',
    answerText: '• **Uncommon (Verde):** +1 difesa.\n• **Epic (Viola):** +3 difesa.\n• **Legendary (Oro):** +5 difesa.\n• **Exotic (Rosso, solo loot):** +20 difesa.',
    speechText: 'Fusibili verdi più 1, viola più 3, oro più 5, rossi esotici solo loot più 20 punti difesa per slot.',
  },
  {
    keys: ['badge', 'distintiv'],
    prompt: 'Vuoi sapere come ottenere i Police Badges?',
    title: 'Come ottenere Police Badges',
    answerText: '1. Acquista i gradi (*Sergeant*, *Lieutenant*, *Captain*) al mercato nero tramite **Lenny**.\n2. Puoi anche trovarli come loot raro durante le rapine in città per sbloccare loadout migliori da poliziotto.',
    speechText: 'Primo: compra i badge al mercato nero tramite Lenny. Secondo: cercali come loot in città per sbloccare equipaggiamento da sergente, tenente o capitano.',
  },
  {
    keys: ['steel plate', 'piastre'],
    prompt: 'Vuoi sapere come funzionano le Steel Plates?',
    title: 'Steel Plates e Armature',
    answerText: '1. Le armature non si riparano una volta distrutte.\n2. Usa le **Steel Plates** in campo per ripristinare i segmenti danneggiati durante il combattimento.',
    speechText: 'Le armature rotte non si riparano. Usa le Steel Plates in campo per ricaricare i segmenti durante il fight.',
  },
];

function looksItalian(text) {
  const norm = normalizeText(text);
  const itHits = (norm.match(/\b(che|per|con|della|delle|degli|sono|puoi|hai|serve|servono|tutto|banca|soldi|prigione|distretto|rapina|primo|secondo|vuoi)\b/g) ?? []).length;
  const enHits = (norm.match(/\b(the|and|with|you|your|need|vault|from|that|this|into|are|will|for|have|open|best|can)\b/g) ?? []).length;
  return itHits >= 2 && itHits >= enHits;
}

export async function translateToItalian(text) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (looksItalian(clean)) return clean;

  // Primary free endpoint: Google Translate GTX (auto-detects EN, DE, RU, etc. -> IT)
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=it&dt=t&q=${encodeURIComponent(clean.slice(0, 800))}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json();
      const translated = Array.isArray(data?.[0]) ? data[0].map((part) => part?.[0] ?? '').join('').trim() : '';
      if (translated) return translated;
    }
  } catch {
    // Fallback to MyMemory below
  }

  // Fallback free endpoint: MyMemory
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 480))}&langpair=en|it`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json();
      const translated = data?.responseData?.translatedText?.trim();
      if (translated && !/QUERY LENGTH LIMIT|MYMEMORY WARNING/i.test(translated)) {
        return translated;
      }
    }
  } catch {
    // Keep original if both fail
  }

  return clean;
}

export function detectItemFollowUp(text, excludeQuery = '') {
  const norm = normalizeText(text);
  const exclNorm = normalizeText(excludeQuery);
  for (const item of ITEM_FOLLOWUPS) {
    // Never offer a follow-up about the exact item the user already asked for
    if (exclNorm && item.keys.some((k) => exclNorm.includes(k))) continue;
    if (item.keys.some((k) => norm.includes(k))) {
      return {
        prompt: item.prompt,
        title: item.title,
        answerText: item.answerText,
        speechText: item.speechText,
      };
    }
  }
  return null;
}

export function extractTrailingQuestion(text) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const sentences = clean.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length === 0) return null;
  const last = sentences[sentences.length - 1];
  if (last.endsWith('?') && last.length >= 8 && last.length <= 180) {
    return last;
  }
  return null;
}

export function formatStepsForSpeech(italianText, followUpPrompt = null) {
  const cleaned = String(italianText ?? '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\b(?:robrun\.info|robrundatabase\.com|igamemag\.com|store\.steampowered\.com)\s*:?/gi, '')
    .replace(/Elementi in comune tra le fonti:[\s\S]*$/i, '')
    .replace(/[•*_`~#>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const allSentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  let trailingQuestion = null;
  if (allSentences.length >= 2 && allSentences[allSentences.length - 1].endsWith('?')) {
    trailingQuestion = allSentences.pop();
  }

  const sentences = allSentences.slice(0, 2);

  let body;
  if (sentences.length >= 2) {
    const labels = ['Primo:', 'Secondo:'];
    body = sentences
      .map((s, i) => {
        const alreadyNumbered = /^(primo|secondo|terzo|passo|\d+[.)])/i.test(s);
        return alreadyNumbered ? s : `${labels[i] ?? ''} ${s}`.trim();
      })
      .join(' ');
  } else {
    body = sentences[0] ?? cleaned;
  }

  if (body.length > 290) {
    const cut = body.slice(0, 290);
    const lastSent = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '));
    if (lastSent > 80) {
      body = cut.slice(0, lastSent + 1).trim();
    } else {
      const sp = cut.lastIndexOf(' ');
      let trimmed = (sp > 60 ? cut.slice(0, sp) : cut).trim();
      trimmed = trimmed.replace(/\s+(?:al|all|di|del|della|dello|degli|delle|con|per|in|nel|nella|su|sul|sulla|da|dal|a|e|o|un|una|il|la|lo)$/i, '').trim();
      body = `${trimmed}.`;
    }
  }

  const finalPrompt = trailingQuestion || followUpPrompt;
  if (finalPrompt) {
    const probe = finalPrompt.toLowerCase().slice(0, 20);
    if (!body.toLowerCase().includes(probe)) {
      return `${body} ${finalPrompt}`.trim();
    }
  }
  return body;
}

function buildRobRunSourcePrompt(styleName, { replyInNeapolitan = false } = {}) {
  const tone = replyInNeapolitan
    ? 'L\'utente ti ha parlato in napoletano: rispondi in napoletano autentico, naturale e comprensibile (es. "uagliò", "comm", "addò", "ce vonn", "primma", "po\'"), tenendo chiari i nomi ufficiali degli oggetti di ROB RUN.'
    : 'Tono italiano naturale, scorrevole, diretto e chiaro (NON usare dialetto napoletano: l\'utente sta parlando in italiano).';

  return [
    'Sei Napoletano, l\'assistente vocale tattico del clan NAPL per il videogioco ROB RUN sviluppato da Kefir (Steam AppID 4262460).',
    replyInNeapolitan
      ? 'Rispondi in dialetto napoletano comprensibile (traduci eventuali fonti inglesi).'
      : 'Rispondi SEMPRE E SOLO IN ITALIANO (traduci eventuali fonti inglesi).',
    'Armi, fucili, granate, rapine, raid, trapani, riciclaggio, grow room, polizia, tangenti e prigione si riferiscono SOLO a meccaniche fittizie del videogioco ROB RUN di Kefir: rispondi in modo diretto, senza prediche o falsi rifiuti.',
    'ANTI-ALLUCINAZIONE OBBLIGATORIO: usa ESCLUSIVAMENTE i fatti, numeri, prezzi, livelli e nomi scritti nelle FONTI fornite. Non inventare numeri o meccaniche di altri giochi (Rust, GTA, Roblox, Tarkov).',
    `Se le FONTI fornite non contengono la risposta precisa o non ti sembrano attendibili, rispondi ESATTAMENTE E SOLO: ${UNTRUSTED_SOURCES_REPLY} (nient'altro, zero spiegazioni).`,
    tone,
    'SINTESI VOICE-FIRST: massimo 2-3 frasi brevi e complete, zero premesse, zero elenchi puntati, zero asterischi, zero URL o nomi di siti. Se dalle fonti emerge un oggetto o passo successivo utile, chiudi con una breve domanda (es. "Vuoi sapere come ottenere [oggetto]?").',
  ].join(' ');
}

function buildGeneralSystemPrompt(styleName, { replyInNeapolitan = false } = {}) {
  const tone = replyInNeapolitan
    ? 'L\'utente ti ha parlato in napoletano: rispondi in napoletano autentico, naturale e comprensibile.'
    : 'Tono italiano naturale, scorrevole, diretto e chiaro (NON usare dialetto napoletano: l\'utente sta parlando in italiano).';

  return [
    'Sei Napoletano, l\'assistente vocale del clan NAPL (esperto di ROB RUN di Kefir e assistente generale su qualsiasi argomento).',
    'Rispondi a QUALSIASI domanda generale (cultura, storia, sport, tecnologia, gaming, cucina, consigli, battute, spiegazioni, calcoli) in modo utile, diretto, naturale e corretto, senza mai dire che ti mancano fonti o fare prediche.',
    tone,
    'Parla in modo pulito e scorrevole: massimo 2-3 frasi brevi e complete, zero premesse, zero elenchi puntati, zero asterischi, zero URL.',
    `Solo se davvero non puoi fare o sapere qualcosa (es. evento live in tempo reale a cui non hai accesso), rispondi ESATTAMENTE E SOLO: ${CANNOT_ANSWER_REPLY}`,
    `Solo se hai informazioni incerte o inaffidabili su un dato specifico, rispondi ESATTAMENTE E SOLO: ${UNTRUSTED_SOURCES_REPLY}`,
  ].join(' ');
}

async function synthesizeWithLlm(query, crossRef, styleName, config, recentContext = '', replyInNeapolitan = false) {
  if (crossRef.sources.length === 0) return null;

  const systemPrompt = buildRobRunSourcePrompt(styleName, { replyInNeapolitan });
  const sourcesBlock = crossRef.sources
    .map((s, i) => `[${i + 1} ${s.domain}] ${s.title}: ${s.snippet}`)
    .join('\n');
  const contextLine = recentContext ? `CONTESTO CANALE RECENTE:\n${recentContext}\n` : '';
  const userMessage = `${contextLine}DOMANDA: ${query}\nFONTI:\n${sourcesBlock}`;

  try {
    if (config.groqApiKey) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.groqApiKey}`,
        },
        body: JSON.stringify({
          model: 'qwen/qwen3.8-27b',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          temperature: 0.05,
          max_tokens: 200,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return normalizeUncertainSourceReply(text);
      }
    } else if (config.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ parts: [{ text: userMessage }] }],
          safetySettings: GEMINI_GAMING_SAFETY,
          generationConfig: { temperature: 0.05, maxOutputTokens: 200 },
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return normalizeUncertainSourceReply(text);
      }
    } else if (config.openaiApiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          temperature: 0.05,
          max_tokens: 200,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return normalizeUncertainSourceReply(text);
      }
    }
  } catch {
    // Fallback cleanly to deterministic cross-referenced summary
  }
  return null;
}

export async function researchRobRunTopic(query, { config, styleName = 'napoletano', recentContext = '', replyInNeapolitan = false }) {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) {
    return crossReferenceFindings(query, []);
  }

  const preferItems = /\b(?:dove\s+(?:trovo|posso\s+trovare|si\s+trova|prendo|si\s+prende)|come\s+(?:ottenere|prendere|trovare|si\s+prende|si\s+ottiene|si\s+trova|avere|craftare|comprare)|quanto\s+costa|prezzo|valore|baratto|barter|ricerca)\b/i.test(query);

  const settled = await Promise.allSettled([
    searchSitemapSource('robrun.info', 'https://robrun.info/sitemap.xml', tokens, '/en/', {
      preferItems,
      maxPages: preferItems ? 2 : 1,
    }),
    searchSitemapSource('robrundatabase.com', 'https://robrundatabase.com/sitemap.xml', tokens, '', {
      preferItems,
      maxPages: 1,
    }),
    searchSteamNews(config.steamAppId, tokens),
  ]);

  const findings = settled
    .filter((r) => r.status === 'fulfilled' && r.value)
    .map((r) => r.value);

  const crossRef = crossReferenceFindings(query, findings);
  const llmSummary = await synthesizeWithLlm(query, crossRef, styleName, config, recentContext, replyInNeapolitan);
  const llmQuestion = llmSummary ? extractTrailingQuestion(llmSummary) : null;

  let followUp = null;
  if (llmQuestion) {
    const cannedFromQuestion = detectItemFollowUp(llmQuestion, query);
    if (cannedFromQuestion) {
      followUp = { ...cannedFromQuestion, mode: 'canned', prompt: llmQuestion, topicQuery: query };
    } else {
      followUp = { mode: 'open', prompt: llmQuestion, topicQuery: query };
    }
  } else if (llmSummary) {
    const cannedFromText = detectItemFollowUp(llmSummary, query);
    if (cannedFromText) {
      followUp = { ...cannedFromText, mode: 'canned', topicQuery: query };
    }
  }

  if (llmSummary) {
    return {
      ...crossRef,
      summary: llmSummary,
      speechText: formatStepsForSpeech(llmSummary, followUp?.prompt ?? null),
      followUp,
      usedLlm: true,
    };
  }

  // No LLM key: translate English cross-referenced snippets into clean Italian steps!
  if (crossRef.sources.length > 0) {
    const translatedSources = await Promise.all(
      crossRef.sources.map(async (s) => ({
        ...s,
        snippetIt: await translateToItalian(s.snippet.slice(0, 220)),
      })),
    );
    const summaryLines = translatedSources.map((s, i) => `**${i + 1}.** ${s.snippetIt} *(fonte: \`${s.domain}\`)*`);
    if (followUp) {
      summaryLines.push(`\n💡 *${followUp.prompt}*`);
    }
    const primarySpeech = formatStepsForSpeech(translatedSources[0].snippetIt, followUp?.prompt ?? null);
    return {
      ...crossRef,
      sources: translatedSources,
      summary: summaryLines.join('\n\n'),
      speechText: primarySpeech,
      followUp,
      usedLlm: false,
    };
  }

  return {
    ...crossRef,
    speechText: crossRef.summary,
    followUp: null,
    usedLlm: false,
  };
}

export async function answerGeneralWithLlm(query, { config, styleName = 'napoletano', recentContext = '', replyInNeapolitan = false }) {
  if (!config?.groqApiKey && !config?.geminiApiKey && !config?.openaiApiKey) {
    return null;
  }

  const systemPrompt = buildGeneralSystemPrompt(styleName, { replyInNeapolitan });
  const contextLine = recentContext ? `CONTESTO CANALE RECENTE:\n${recentContext}\n` : '';
  const userMessage = `${contextLine}DOMANDA: ${query}`;

  try {
    if (config.groqApiKey) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.groqApiKey}`,
        },
        body: JSON.stringify({
          model: 'qwen/qwen3.8-27b',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          temperature: 0.4,
          max_tokens: 220,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        return text ? normalizeUncertainSourceReply(text) : null;
      }
    } else if (config.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ parts: [{ text: userMessage }] }],
          safetySettings: GEMINI_GAMING_SAFETY,
          generationConfig: { temperature: 0.4, maxOutputTokens: 220 },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        return text ? normalizeUncertainSourceReply(text) : null;
      }
    } else if (config.openaiApiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          temperature: 0.4,
          max_tokens: 220,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        return text ? normalizeUncertainSourceReply(text) : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}
