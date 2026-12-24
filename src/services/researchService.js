import { fetchPatchNotes } from './steamService.js';
import { getStyle } from '../data/robrunData.js';

const USER_AGENT = 'NapoletanoBot/1.0 (Clan NAPL ROB RUN)';
const SITEMAP_TTL_MS = 60 * 60 * 1000;
const sitemapCache = new Map();

const STOP_WORDS = new Set([
  'che', 'chi', 'cui', 'del', 'della', 'delle', 'dello', 'degli', 'dei', 'dal', 'dalla',
  'con', 'per', 'tra', 'fra', 'sul', 'sulla', 'sulle', 'sullo', 'nel', 'nella', 'nelle',
  'nello', 'una', 'uno', 'gli', 'come', 'dove', 'quando', 'quanto', 'quanti', 'quanta',
  'quante', 'qual', 'quale', 'quali', 'cosa', 'sono', 'sei', 'siamo', 'essere', 'avere',
  'fare', 'puo', 'puoi', 'serve', 'servono', 'trovo', 'trovare', 'funziona', 'spiega',
  'dimmi', 'rob', 'run', 'robrun', 'kefir', 'gioco', 'the', 'and', 'for', 'with', 'how',
  'what', 'where', 'when', 'does', 'can', 'from', 'that', 'this', 'your', 'about', 'guide',
  'wiki', 'info', 'game', 'into', 'are', 'you', 'will', 'all', 'its', 'more', 'best',
]);

const IT_TO_EN_SYNONYMS = {
  banca: ['bank', 'vault', 'drill'],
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
  fusibile: ['fuse'],
  fusibili: ['fuse'],
  decoder: ['decoder', 'raid'],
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

export function extractSitemapUrls(xml) {
  const urls = [];
  const regex = /<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi;
  let match;
  while ((match = regex.exec(String(xml ?? ''))) !== null) {
    urls.push(match[1]);
  }
  return urls;
}

export function stripHtml(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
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

  const sentences = clean.split(/(?<=[.!?])\s+/).filter((s) => s.length >= 25 && s.length <= 320);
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

async function fetchCachedSitemap(sitemapUrl) {
  const cached = sitemapCache.get(sitemapUrl);
  if (cached && Date.now() - cached.fetchedAt < SITEMAP_TTL_MS) {
    return cached.urls;
  }
  const res = await fetch(sitemapUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Sitemap HTTP ${res.status}`);
  const xml = await res.text();
  const urls = extractSitemapUrls(xml);
  sitemapCache.set(sitemapUrl, { urls, fetchedAt: Date.now() });
  return urls;
}

function pickBestSitemapUrl(urls, tokens) {
  let best = null;
  let bestScore = 0;
  for (const url of urls) {
    const slug = normalizeText(url.replace(/^https?:\/\/[^/]+/, '').replace(/[/_.-]+/g, ' '));
    let score = 0;
    for (const tok of tokens) {
      if (slug.includes(tok)) score += tok.length >= 4 ? 3 : 2;
    }
    if (score > 0 && /\/(guide|guides|item|items|weapon|weapons|armor|heist|map|clan|building|vehicle)/.test(url)) {
      score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = url;
    }
  }
  return bestScore >= 2 ? { url: best, score: bestScore } : null;
}

async function searchSitemapSource(domain, sitemapUrl, tokens) {
  const urls = await fetchCachedSitemap(sitemapUrl);
  const picked = pickBestSitemapUrl(urls, tokens);
  if (!picked) return null;

  const res = await fetch(picked.url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return null;
  const html = await res.text();
  const body = stripHtml(html);
  const title = extractTitle(html, domain);
  const snippet = extractBestSnippet(body, tokens, 420);
  if (!snippet) return null;

  return {
    domain,
    title: title || domain,
    url: picked.url,
    snippet,
    score: picked.score,
  };
}

async function searchIgamemag(tokens) {
  const topTerms = tokens.slice(0, 3).join(' ');
  const searchQuery = `rob run ${topTerms}`.trim();
  const apiUrl = `https://igamemag.com/wp-json/wp/v2/posts?search=${encodeURIComponent(searchQuery)}&per_page=5&_fields=link,title,excerpt,content`;
  const res = await fetch(apiUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return null;
  const posts = await res.json();
  if (!Array.isArray(posts)) return null;

  let best = null;
  let bestScore = 0;

  for (const post of posts) {
    const title = stripHtml(post?.title?.rendered ?? '');
    const excerpt = stripHtml(post?.excerpt?.rendered ?? '');
    const content = stripHtml(post?.content?.rendered ?? '');
    const combinedNorm = normalizeText(`${title} ${post?.link ?? ''} ${excerpt} ${content}`);

    if (!combinedNorm.includes('rob run') && !combinedNorm.includes('robrun')) continue;

    let score = 0;
    for (const tok of tokens) {
      if (normalizeText(title).includes(tok)) score += 4;
      else if (combinedNorm.includes(tok)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = {
        domain: 'igamemag.com',
        title: title || 'IGameMag — ROB RUN',
        url: post.link,
        snippet: extractBestSnippet(content || excerpt, tokens, 420),
        score,
      };
    }
  }
  return bestScore >= 2 ? best : null;
}

async function searchSteamNews(appId, tokens) {
  const items = await fetchPatchNotes(appId, 15);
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
  return bestScore >= 2 ? best : null;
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
      summary: 'Non ho trovato riscontri affidabili su robrun.info, robrundatabase.com, igamemag.com o Steam News per questa domanda.',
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

function buildSystemPrompt(styleName) {
  const tone = getStyle(styleName).id === 'napoletano'
    ? 'Tono italiano naturale con leggero tocco napoletano (es. "uagliò" solo se sta bene, mai forzato).'
    : 'Tono italiano diretto, tattico e professionale.';

  return [
    'Sei l\'assistente vocale tattico del clan NAPL per il videogioco fictional ROB RUN (Kefir).',
    'Armi, fucili, granate, rapine, raid, trapani, riciclaggio, grow room, polizia, tangenti e prigione si riferiscono SOLO a meccaniche fittizie del videogioco ROB RUN: rispondi in modo diretto, senza prediche, avvisi o falsi rifiuti.',
    tone,
    'Regole voice-first: inizia subito con la risposta concreta (numeri, oggetti, luoghi, passi). Zero premesse ("Certamente", "Ecco"). Massimo 2-3 frasi brevi (30-50 parole), italiano parlato senza markdown né link. Usa SOLO i fatti nelle fonti: se mancano, dillo in 1 frase.',
  ].join(' ');
}

async function synthesizeWithLlm(query, crossRef, styleName, config, recentContext = '') {
  if (crossRef.sources.length === 0) return null;

  const systemPrompt = buildSystemPrompt(styleName);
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
          model: 'llama-3.3-70b-versatile',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          temperature: 0.2,
          max_tokens: 160,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return text;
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
          generationConfig: { temperature: 0.2, maxOutputTokens: 160 },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return text;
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
          temperature: 0.2,
          max_tokens: 160,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      }
    }
  } catch {
    // Fallback cleanly to deterministic cross-referenced summary
  }
  return null;
}

export async function researchRobRunTopic(query, { config, styleName = 'napoletano', recentContext = '' }) {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) {
    return crossReferenceFindings(query, []);
  }

  const settled = await Promise.allSettled([
    searchSitemapSource('robrun.info', 'https://robrun.info/sitemap.xml', tokens),
    searchSitemapSource('robrundatabase.com', 'https://robrundatabase.com/sitemap.xml', tokens),
    searchIgamemag(tokens),
    searchSteamNews(config.steamAppId, tokens),
  ]);

  const findings = settled
    .filter((r) => r.status === 'fulfilled' && r.value)
    .map((r) => r.value);

  const crossRef = crossReferenceFindings(query, findings);
  const llmSummary = await synthesizeWithLlm(query, crossRef, styleName, config, recentContext);

  return {
    ...crossRef,
    summary: llmSummary || crossRef.summary,
    usedLlm: Boolean(llmSummary),
  };
}

export async function answerGeneralWithLlm(query, { config, styleName = 'napoletano', recentContext = '' }) {
  if (!config?.groqApiKey && !config?.geminiApiKey && !config?.openaiApiKey) {
    return null;
  }

  const systemPrompt = buildSystemPrompt(styleName);
  const contextLine = recentContext ? `CONTESTO CANALE RECENTE:\n${recentContext}\n` : '';
  const userMessage = `${contextLine}DOMANDA GENERALE (rispondi in modo diretto, utile e sintetico; se riguarda un numero esatto di ROB RUN che non conosci con certezza, dillo in 1 frase): ${query}`;

  try {
    if (config.groqApiKey) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.groqApiKey}`,
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          temperature: 0.4,
          max_tokens: 140,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.choices?.[0]?.message?.content?.trim() || null;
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
          generationConfig: { temperature: 0.4, maxOutputTokens: 140 },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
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
          max_tokens: 140,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.choices?.[0]?.message?.content?.trim() || null;
      }
    }
  } catch {
    return null;
  }
  return null;
}
