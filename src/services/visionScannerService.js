import { parseRobRunItemStats } from './monitorService.js';
import { calculateRaid } from './raidCalculator.js';
import { stripHtml } from './researchService.js';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const USER_AGENT = 'NapoletanoBot/1.0 (Clan NAPL ROB RUN)';

export function parseVisionJson(rawText) {
  const txt = String(rawText ?? '').trim();
  if (!txt) return null;
  const match = txt.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

async function fetchImageAsDataUrl(imageUrl) {
  const res = await fetch(imageUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Impossibile scaricare immagine (HTTP ${res.status})`);
  const contentType = res.headers.get('content-type') || 'image/png';
  if (!contentType.startsWith('image/')) {
    throw new Error('Il file allegato non è un\'immagine valida.');
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_IMAGE_BYTES) {
    throw new Error('Immagine troppo grande (max 8 MB).');
  }
  return `data:${contentType.split(';')[0]};base64,${buf.toString('base64')}`;
}

async function callVisionModel(dataUrl, prompt, config = {}) {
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
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
        temperature: 0.05,
        max_tokens: 320,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return text;
    }
  }
  if (config.openaiApiKey) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openaiApiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
        temperature: 0.05,
        max_tokens: 320,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return text;
    }
  }
  throw new Error('Nessun modello Vision AI disponibile (verifica GROQ_API_KEY o OPENAI_API_KEY).');
}

async function lookupItemValuePerSlot(itemName) {
  const slug = String(itemName ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) return null;
  try {
    const res = await fetch(`https://www.robrundatabase.com/items/${slug}`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const stats = parseRobRunItemStats(stripHtml(await res.text()));
    if (!stats.fenceValue) return null;
    const slots = Math.max(1, stats.slots || 1);
    return {
      name: itemName,
      fenceValue: stats.fenceValue,
      slots,
      perSlot: Math.round(stats.fenceValue / slots),
      url: `https://www.robrundatabase.com/items/${slug}`,
    };
  } catch {
    return null;
  }
}

export async function scanGameScreenshot({ imageUrl, mode = 'auto', config = {} }) {
  const dataUrl = await fetchImageAsDataUrl(imageUrl);

  const modeHint = mode === 'fusibili'
    ? 'Analizza il pannello fusibili di ROB RUN.'
    : (mode === 'zaino' ? 'Analizza lo zaino/loot di ROB RUN.' : 'Riconosci se è un pannello fusibili o uno zaino/loot di ROB RUN.');

  const prompt = [
    modeHint,
    'Rispondi ESCLUSIVAMENTE con JSON puro:',
    '- Se pannello fusibili: {"kind":"fuses","building":"small_house|mansion|chem_lab|car_garage|large_garage|trailer|workshop|grow_room|warehouse","uncommon":0,"epic":0,"legendary":0,"exotic":0,"notes":"breve nota"}',
    '- Se zaino/loot: {"kind":"loot","items":["Mini Drill","Jammer"],"notes":"breve nota"}',
    '- Se non riconoscibile: {"kind":"unknown","notes":"descrizione breve"}',
    'Conta solo quello che vedi chiaramente nell\'immagine.',
  ].join('\n');

  const raw = await callVisionModel(dataUrl, prompt, config);
  const parsed = parseVisionJson(raw);
  if (!parsed || parsed.kind === 'unknown') {
    return {
      kind: 'unknown',
      title: '📷 Scanner Screenshot',
      description: parsed?.notes || 'Non sono riuscito a leggere chiaramente fusibili o oggetti ROB RUN in questo screenshot.',
    };
  }

  if (parsed.kind === 'fuses') {
    const validIds = new Set(['small_house', 'mansion', 'chem_lab', 'car_garage', 'large_garage', 'trailer', 'workshop', 'grow_room', 'warehouse']);
    const buildingId = validIds.has(parsed.building) ? parsed.building : 'small_house';
    const uncommon = Math.max(0, Math.trunc(Number(parsed.uncommon) || 0));
    const epic = Math.max(0, Math.trunc(Number(parsed.epic) || 0));
    const legendary = Math.max(0, Math.trunc(Number(parsed.legendary) || 0));
    const exotic = Math.max(0, Math.trunc(Number(parsed.exotic) || 0));

    let calcText = '';
    try {
      const calc = calculateRaid({ buildingId, uncommon, epic, legendary, exotic });
      calcText =
        `**Difesa totale stimata:** ${calc.totalDefense} pt\n` +
        `• Verdi (1 pt): **${calc.decoders.uncommon.count}** (${calc.decoders.uncommon.duration})\n` +
        `• Viola (3 pt): **${calc.decoders.epic.count}** (${calc.decoders.epic.duration})\n` +
        `• Oro (5 pt): **${calc.decoders.legendary.count}** (${calc.decoders.legendary.duration})`;
    } catch (err) {
      calcText = `⚠️ ${err.message}`;
    }

    return {
      kind: 'fuses',
      title: '📷 Scanner Fusibili — Conto Decoder',
      description:
        `**Struttura stimata:** \`${buildingId}\`\n` +
        `**Fusibili rilevati:** 🟢 ${uncommon} • 🟣 ${epic} • 🟡 ${legendary} • 🔴 ${exotic}\n\n` +
        `${calcText}` +
        (parsed.notes ? `\n\n*Nota AI:* ${parsed.notes}` : ''),
    };
  }

  const items = Array.isArray(parsed.items) ? parsed.items.slice(0, 8) : [];
  const priced = (await Promise.all(items.map(lookupItemValuePerSlot))).filter(Boolean)
    .sort((a, b) => b.perSlot - a.perSlot);

  if (priced.length === 0) {
    return {
      kind: 'loot',
      title: '📷 Scanner Zaino — Oggetti Rilevati',
      description: items.length > 0
        ? `Ho visto: **${items.join(', ')}**.\n*(Nessun prezzo Fence trovato su robrundatabase.com per questi nomi.)*`
        : (parsed.notes || 'Nessun oggetto riconosciuto chiaramente.'),
    };
  }

  const lines = priced.map((p, idx) => {
    const tag = idx < Math.ceil(priced.length / 2) ? '✅ TIENI' : '⚠️ VALUTA/BUTTA';
    return `${tag} — **[${p.name}](${p.url})**: **$${p.perSlot.toLocaleString('it-IT')}/slot** ($${p.fenceValue.toLocaleString('it-IT')} / ${p.slots} slot)`;
  });

  return {
    kind: 'loot',
    title: '📷 Scanner Zaino — Classifica $/Slot (ROB RUN)',
    description: `${lines.join('\n')}${parsed.notes ? `\n\n*Nota AI:* ${parsed.notes}` : ''}`,
  };
}
