const USER_AGENT = 'NapoletanoBot/1.0 (Clan NAPL ROB RUN)';

export const TARGET_LANGUAGES = {
  inglese: { code: 'en', label: 'Inglese', voice: 'en-US-GuyNeural' },
  english: { code: 'en', label: 'Inglese', voice: 'en-US-GuyNeural' },
  americano: { code: 'en', label: 'Inglese', voice: 'en-US-GuyNeural' },
  spagnolo: { code: 'es', label: 'Spagnolo', voice: 'es-ES-AlvaroNeural' },
  spanish: { code: 'es', label: 'Spagnolo', voice: 'es-ES-AlvaroNeural' },
  francese: { code: 'fr', label: 'Francese', voice: 'fr-FR-HenriNeural' },
  french: { code: 'fr', label: 'Francese', voice: 'fr-FR-HenriNeural' },
  tedesco: { code: 'de', label: 'Tedesco', voice: 'de-DE-ConradNeural' },
  german: { code: 'de', label: 'Tedesco', voice: 'de-DE-ConradNeural' },
  portoghese: { code: 'pt', label: 'Portoghese', voice: 'pt-BR-AntonioNeural' },
  brasiliano: { code: 'pt', label: 'Portoghese', voice: 'pt-BR-AntonioNeural' },
  russo: { code: 'ru', label: 'Russo', voice: 'ru-RU-DmitryNeural' },
  russian: { code: 'ru', label: 'Russo', voice: 'ru-RU-DmitryNeural' },
  italiano: { code: 'it', label: 'Italiano', voice: 'it-IT-GiuseppeMultilingualNeural' },
  italian: { code: 'it', label: 'Italiano', voice: 'it-IT-GiuseppeMultilingualNeural' },
  polacco: { code: 'pl', label: 'Polacco', voice: 'pl-PL-MarekNeural' },
  turco: { code: 'tr', label: 'Turco', voice: 'tr-TR-AhmetNeural' },
};

export function resolveTargetLanguage(rawName) {
  const clean = String(rawName ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return TARGET_LANGUAGES[clean] ?? null;
}

export async function translateText(text, targetLangCode = 'en') {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  // Primary free endpoint: Google Translate GTX
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLangCode)}&dt=t&q=${encodeURIComponent(clean.slice(0, 600))}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json();
      const translated = Array.isArray(data?.[0])
        ? data[0].map((part) => part?.[0] ?? '').join('').trim()
        : '';
      if (translated) return translated;
    }
  } catch {
    // Fallback below
  }

  // Fallback free endpoint: MyMemory
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 450))}&langpair=it|${encodeURIComponent(targetLangCode)}`;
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
