import { extractSitemapUrls, stripHtml, translateToItalian } from './researchService.js';
import { stripSteamMarkup } from './steamService.js';

const USER_AGENT = 'NapoletanoBot/1.0 (Clan NAPL ROB RUN)';

export const MONITORED_ROBRUN_ITEMS = [
  { slug: 'mini-drill', name: 'Mini Drill' },
  { slug: 'drill', name: 'Drill' },
  { slug: 'jammer', name: 'Jammer' },
  { slug: 'glass-cutter', name: 'Glass Cutter' },
  { slug: 'lockpick', name: 'Lockpick' },
  { slug: 'master-key', name: 'Master Key' },
  { slug: 'steel-plates', name: 'Steel Plates' },
  { slug: 'bastion-body-armor', name: 'Bastion Body Armor' },
];

const STAT_LABELS = {
  buyPrice: 'Prezzo acquisto',
  fenceValue: 'Valore Fence',
  researchCost: 'Costo ricerca',
  settlementLevel: 'Livello Settlement',
  slots: 'Slot zaino',
};

function parseUsd(str) {
  if (!str) return null;
  const num = Number.parseInt(String(str).replace(/[^\d]/g, ''), 10);
  return Number.isFinite(num) ? num : null;
}

export function parseRobRunItemStats(cleanText) {
  const text = String(cleanText ?? '');
  const buyMatch = text.match(/Buy price\s*\$\s*([\d,]+)/i);
  const fenceMatch = text.match(/Fence value\s*\$\s*([\d,]+)/i);
  const researchMatch = text.match(/Research\s*\$\s*([\d,]+)/i);
  const levelMatch = text.match(/Settlement\s+Lvl\s+(I{1,3}|[123])/i);
  const slotsMatch = text.match(/(\d+)\s*slots?\b/i);

  const stats = {};
  const buyPrice = parseUsd(buyMatch?.[1]);
  const fenceValue = parseUsd(fenceMatch?.[1]);
  const researchCost = parseUsd(researchMatch?.[1]);
  const slots = slotsMatch ? Number.parseInt(slotsMatch[1], 10) : null;
  const settlementLevel = levelMatch ? levelMatch[1].toUpperCase() : null;

  if (buyPrice !== null) stats.buyPrice = buyPrice;
  if (fenceValue !== null) stats.fenceValue = fenceValue;
  if (researchCost !== null) stats.researchCost = researchCost;
  if (settlementLevel !== null) stats.settlementLevel = settlementLevel;
  if (slots !== null) stats.slots = slots;

  return stats;
}

export function diffItemStats(prevStats = {}, nextStats = {}) {
  const diffs = [];
  for (const field of Object.keys(STAT_LABELS)) {
    const before = prevStats?.[field];
    const after = nextStats?.[field];
    if (before === undefined || after === undefined) continue;
    if (before !== after) {
      diffs.push({
        field,
        label: STAT_LABELS[field],
        before,
        after,
      });
    }
  }
  return diffs;
}

export async function checkItemStatDiffs(db) {
  const results = await Promise.allSettled(
    MONITORED_ROBRUN_ITEMS.map(async (item) => {
      const url = `https://www.robrundatabase.com/items/${item.slug}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return null;
      const html = await res.text();
      const text = stripHtml(html);
      if (!/rob\s*run|fence value|settlement|buy price/i.test(text)) return null;
      const stats = parseRobRunItemStats(text);
      if (Object.keys(stats).length === 0) return null;
      return { ...item, url, stats };
    }),
  );

  const changes = [];
  for (const r of results) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    const { slug, name, url, stats } = r.value;
    const prev = db.getItemStatSnapshot(slug);
    if (!prev) {
      // Seed silently on first run
      db.upsertItemStatSnapshot(slug, name, stats);
      continue;
    }
    const diffs = diffItemStats(prev.stats, stats);
    if (diffs.length > 0) {
      db.upsertItemStatSnapshot(slug, name, stats);
      changes.push({ slug, name, url, diffs });
    }
  }
  return changes;
}

export async function fetchSteamAllNews(appId = '4262460', count = 8) {
  const url = `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appId)}&count=${encodeURIComponent(count)}&maxlength=1200`;
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return [];
  const data = await res.json();
  const items = data?.appnews?.newsitems;
  if (!Array.isArray(items)) return [];

  return items.map((item) => ({
    gid: String(item.gid),
    title: stripSteamMarkup(item.title || 'Aggiornamento', 120) || 'Aggiornamento',
    url: item.url || `https://store.steampowered.com/app/${appId}/`,
    author: item.author || 'Kefir',
    feedlabel: item.feedlabel || 'Steam',
    dateUnix: Number(item.date) || Math.floor(Date.now() / 1000),
    summary: stripSteamMarkup(item.contents || '', 750),
  }));
}

export async function summarizePatchNotes(patch, config = {}) {
  const raw = String(patch?.summary || patch?.title || '').trim();
  if (!raw) return 'Apri il link Steam per i dettagli completi.';

  const systemPrompt =
    'Sei un analista tattico di ROB RUN (Kefir). Riassumi la patch Steam ESCLUSIVAMENTE in italiano in massimo 4 punti brevi (buff, nerf, nuovi oggetti/fix, impatto sul clan). Non inventare nulla non scritto nel testo.';
  const userMessage = `TITOLO: ${patch.title}\nTESTO:\n${raw.slice(0, 900)}`;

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
          max_tokens: 160,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      }
    }
  } catch {
    // Fallback cleanly to free translation
  }

  return translateToItalian(raw.slice(0, 380));
}

export async function getLatestPatchSummary(appId = '4262460', config = {}) {
  const items = await fetchSteamAllNews(appId, 3);
  if (items.length === 0) return null;
  const latest = items[0];
  const summaryIt = await summarizePatchNotes(latest, config);
  return { latest, summaryIt };
}

function parseYouTubeRssEntries(xml) {
  const entries = [];
  const blocks = String(xml ?? '').match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];
  for (const block of blocks.slice(0, 5)) {
    const id = (block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i) ?? [])[1]?.trim();
    const title = (block.match(/<title>([^<]+)<\/title>/i) ?? [])[1]?.trim();
    const link = (block.match(/<link[^>]+href="([^"]+)"/i) ?? [])[1]?.trim();
    if (!id || !title || !link) continue;
    if (!/\b(?:rob\s*run|robrun|kefir|looty\s*bay)\b/i.test(title)) continue;
    entries.push({
      key: `yt:${id}`,
      type: 'video',
      title,
      url: link,
      source: 'YouTube',
    });
  }
  return entries;
}

export async function fetchRobRunNewsAndVideos(db, config = {}) {
  const isFirstSeed = db.listRecentFeedItems(1).length === 0;
  const candidates = [];

  // 1. Steam all news (includes hotfixes & build announcements)
  try {
    const steamItems = await fetchSteamAllNews(config.steamAppId || '4262460', 6);
    for (const item of steamItems) {
      candidates.push({
        key: `steam:${item.gid}`,
        type: 'steam',
        title: item.title,
        url: item.url,
        source: `Steam (${item.feedlabel})`,
        summary: item.summary,
      });
    }
  } catch {
    // ignore transient errors
  }

  // 2. robrun.info /en/updates/ sitemap entries
  try {
    const res = await fetch('https://robrun.info/sitemap.xml', {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const xml = await res.text();
      const updateUrls = extractSitemapUrls(xml)
        .filter((u) => /^https:\/\/robrun\.info\/en\/updates\/.+/i.test(u))
        .slice(0, 8);
      for (const url of updateUrls) {
        const slug = url.replace(/\/+$/, '').split('/').pop() || 'update';
        const pretty = slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        candidates.push({
          key: `robrun-upd:${slug}`,
          type: 'update',
          title: `Aggiornamento: ${pretty}`,
          url,
          source: 'robrun.info',
        });
      }
    }
  } catch {
    // ignore transient errors
  }

  // 3. Optional YouTube RSS channels (comma-separated YOUTUBE_CHANNEL_IDS env var)
  const ytIds = String(process.env.YOUTUBE_CHANNEL_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const chId of ytIds.slice(0, 5)) {
    try {
      const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(chId)}`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const xml = await res.text();
        candidates.push(...parseYouTubeRssEntries(xml));
      }
    } catch {
      // ignore transient errors
    }
  }

  const newItems = [];
  for (const item of candidates) {
    if (db.hasSeenFeedItem(item.key)) continue;
    db.markFeedItemSeen(item.key, item.title, item.url);
    if (!isFirstSeed) {
      newItems.push(item);
    }
  }
  return newItems;
}
