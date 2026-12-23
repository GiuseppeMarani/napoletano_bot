const STEAM_API_BASE = 'https://api.steampowered.com';

export function stripSteamMarkup(input = '', maxLength = 350) {
  if (!input || typeof input !== 'string') return '';

  let text = input
    // Remove image/preview blocks completely
    .replace(/\[img\][\s\S]*?\[\/img\]/gi, '')
    .replace(/\[previewyoutube=[^\]]*\][\s\S]*?\[\/previewyoutube\]/gi, '')
    .replace(/\{STEAM_CLAN_IMAGE\}\/[^\s]+/gi, '')
    // Unwrap URL tags keeping link text
    .replace(/\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi, '$1')
    // Replace list items with bullet
    .replace(/\[\*\]/g, '• ')
    // Remove remaining BBCode tags
    .replace(/\[\/?[a-z0-9*=_":#.-]+\]/gi, '')
    // Remove HTML tags
    .replace(/<[^>]+>/g, ' ')
    // Decode basic HTML entities
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    // Normalize whitespace
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (text.length > maxLength) {
    text = `${text.slice(0, maxLength - 1).trimEnd()}…`;
  }
  return text;
}

export async function fetchPlayerCount(appId = '4262460') {
  const url = `${STEAM_API_BASE}/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${encodeURIComponent(appId)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Steam API HTTP ${res.status} (giocatori online)`);
  }
  const data = await res.json();
  const count = data?.response?.player_count;
  if (typeof count !== 'number') {
    throw new Error('Risposta Steam API non valida per il conteggio giocatori.');
  }
  return count;
}

export async function fetchPatchNotes(appId = '4262460', count = 5) {
  const url = `${STEAM_API_BASE}/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appId)}&count=${encodeURIComponent(count)}&maxlength=600&feeds=steam_community_announcements`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Steam API HTTP ${res.status} (patch notes)`);
  }
  const data = await res.json();
  const items = data?.appnews?.newsitems;
  if (!Array.isArray(items)) {
    return [];
  }
  return items.map((item) => ({
    gid: String(item.gid),
    title: stripSteamMarkup(item.title || 'Aggiornamento', 120) || 'Aggiornamento',
    url: item.url || `https://store.steampowered.com/app/${appId}/`,
    author: item.author || 'Kefir',
    dateUnix: Number(item.date) || Math.floor(Date.now() / 1000),
    summary: stripSteamMarkup(item.contents || '', 320),
  }));
}
