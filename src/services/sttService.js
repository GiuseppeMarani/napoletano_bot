import path from 'node:path';

export const MIN_SPEECH_RMS = 90;
export const DEFAULT_LOCAL_WHISPER_MODEL = 'onnx-community/whisper-base';

const WHISPER_HALLUCINATIONS = [
  'sottotitoli creati',
  'grazie per la visione',
  'grazie mille per la visione',
  'iscriviti al canale',
  'amara.org',
  'traduzione a cura',
  'al prossimo video',
  'mettete mi piace',
  'sottotitoli',
  '[musica]',
  '(musica)',
  'musica',
];

let localPipelinePromise = null;
let localPipelineModel = null;
let localQueue = Promise.resolve();

export function getActiveSttProvider(config = {}) {
  const requested = (config.sttProvider || 'auto').toLowerCase();
  if (requested === 'local') return 'local';
  if (requested === 'groq' && config.groqApiKey) return 'groq';
  if (requested === 'gemini' && config.geminiApiKey) return 'gemini';
  if (requested === 'openai' && config.openaiApiKey) return 'openai';
  if (requested === 'custom' && config.sttApiUrl) return 'custom';
  if (requested !== 'auto') return null;

  if (config.groqApiKey) return 'groq';
  if (config.geminiApiKey) return 'gemini';
  if (config.openaiApiKey) return 'openai';
  if (config.sttApiUrl) return 'custom';
  // Built-in local Whisper fallback (0 API keys required!)
  return 'local';
}

/**
 * Computes RMS energy of S16LE PCM buffer to filter silence/background hum before calling STT.
 */
export function computePcmRms(pcmBuffer) {
  const samples = Math.floor(pcmBuffer.length / 2);
  if (samples === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples; i++) {
    const v = pcmBuffer.readInt16LE(i * 2);
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples);
}

/**
 * Filters empty strings and known Italian Whisper silence hallucinations.
 */
export function isNoiseTranscript(text) {
  const trimmed = String(text ?? '').trim().toLowerCase();
  if (trimmed.length < 2) return true;
  if (/^[\s.,!?…\-–—[\]()]+$/.test(trimmed)) return true;
  return WHISPER_HALLUCINATIONS.some((phrase) => trimmed === phrase || trimmed.startsWith(phrase));
}

/**
 * Downsamples Discord 48kHz stereo S16LE PCM to 16kHz mono Float32Array [-1, 1] for local Whisper,
 * adding 150ms silence padding on both ends and peak-normalizing to 0.85 so Whisper never clips the wakeword.
 */
export function pcm48kStereoToFloat32_16kMono(pcmBuffer) {
  const inputFrames = Math.floor(pcmBuffer.length / 4);
  const ratio = 3;
  const outputSamples = Math.floor(inputFrames / ratio);
  const padSamples = 2400; // 150ms @ 16kHz
  const out = new Float32Array(outputSamples + padSamples * 2);

  let peak = 0;
  for (let i = 0; i < outputSamples; i++) {
    let sum = 0;
    const baseFrame = i * ratio;
    for (let k = 0; k < ratio; k++) {
      const offset = (baseFrame + k) * 4;
      const left = pcmBuffer.readInt16LE(offset);
      const right = pcmBuffer.readInt16LE(offset + 2);
      sum += (left + right) * 0.5;
    }
    const sample = Math.max(-1, Math.min(1, (sum / ratio) / 32768));
    out[padSamples + i] = sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  if (peak > 0.01) {
    const gain = 0.85 / peak;
    for (let i = padSamples; i < padSamples + outputSamples; i++) {
      out[i] = Math.max(-1, Math.min(1, out[i] * gain));
    }
  }

  return out;
}

/**
 * Downsamples Discord 48kHz stereo S16LE PCM to 16kHz mono S16LE WAV (44-byte RIFF header).
 * When trimSilence is true, trims leading/trailing dead silence while keeping 90ms padding
 * so cloud STT uploads are smaller and faster.
 */
export function pcm48kStereoToWav16kMono(pcmBuffer, { trimSilence = false } = {}) {
  const inputFrames = Math.floor(pcmBuffer.length / 4);
  const ratio = 3;
  const outputSamples = Math.floor(inputFrames / ratio);
  const mono = new Int16Array(outputSamples);

  for (let i = 0; i < outputSamples; i++) {
    let sum = 0;
    const baseFrame = i * ratio;
    for (let k = 0; k < ratio; k++) {
      const offset = (baseFrame + k) * 4;
      const left = pcmBuffer.readInt16LE(offset);
      const right = pcmBuffer.readInt16LE(offset + 2);
      sum += (left + right) * 0.5;
    }
    mono[i] = Math.max(-32768, Math.min(32767, Math.round(sum / ratio)));
  }

  let start = 0;
  let end = outputSamples;
  if (trimSilence && outputSamples > 4800) {
    const threshold = 220;
    const pad = 1440; // 90ms @ 16kHz
    let firstActive = -1;
    let lastActive = -1;
    for (let i = 0; i < outputSamples; i++) {
      if (Math.abs(mono[i]) >= threshold) {
        if (firstActive === -1) firstActive = i;
        lastActive = i;
      }
    }
    if (firstActive !== -1 && lastActive >= firstActive) {
      const s = Math.max(0, firstActive - pad);
      const e = Math.min(outputSamples, lastActive + 1 + pad);
      if (e - s >= 4800) {
        start = s;
        end = e;
      }
    }
  }

  const count = end - start;
  const dataSize = count * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(16000 * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < count; i++) {
    wav.writeInt16LE(mono[start + i], 44 + i * 2);
  }

  return wav;
}

async function getLocalWhisperPipeline(config = {}) {
  const model = config.localWhisperModel || DEFAULT_LOCAL_WHISPER_MODEL;
  if (localPipelinePromise && localPipelineModel === model) {
    return localPipelinePromise;
  }

  localPipelineModel = model;
  localPipelinePromise = (async () => {
    const start = Date.now();
    const { pipeline, env } = await import('@huggingface/transformers');
    const dbDir = path.dirname(path.resolve(config.dbPath || './data/napl-bot.sqlite'));
    env.cacheDir = path.join(dbDir, 'models');
    console.log(`[stt-local] Caricamento Whisper locale "${model}" q8 (cache: ${env.cacheDir})...`);

    const asr = await pipeline('automatic-speech-recognition', model, {
      dtype: 'q8',
      device: 'cpu',
    });
    console.log(`[stt-local] ✅ Whisper locale "${model}" pronto in ${Date.now() - start}ms (0 chiavi API).`);
    return asr;
  })().catch((err) => {
    localPipelinePromise = null;
    localPipelineModel = null;
    throw err;
  });

  return localPipelinePromise;
}

export function warmUpLocalStt(config = {}) {
  if (getActiveSttProvider(config) !== 'local') return;
  void getLocalWhisperPipeline(config).catch((err) => {
    console.warn('[stt-local] Pre-warm fallito:', err.message);
  });
}

async function transcribeWithLocalWhisper(pcmBuffer, config = {}) {
  const audio = pcm48kStereoToFloat32_16kMono(pcmBuffer);
  const run = async () => {
    const asr = await getLocalWhisperPipeline(config);
    const result = await asr(audio, {
      language: 'italian',
      task: 'transcribe',
    });
    return String(result?.text ?? '').trim();
  };

  // Serialize CPU transcriptions so parallel voice channels don't spike RAM/CPU
  const task = localQueue.then(run, run);
  localQueue = task.then(() => undefined, () => undefined);
  return task;
}

const BASE_WHISPER_PROMPT = 'Napoletano, sposta, avviso, avvisa, annuncio, ragazzi, tutti, digli, WhatsApp, QR code, vocale, canale, stanza, ruolo, dettami, ultimo ID, codice invito, sotto, sopra, chiudi, apri, stealth, briefing, debrief, arbitro, magazzino, ricordami, Rob Run, Looty Bay, Highlands, Sit-Down, Decoder, Fusibili, Lenny.';

function sanitizeHintItem(raw) {
  return String(raw ?? '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '')
    .replace(/[^\p{L}\p{N}\s#._-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

/**
 * Builds a compact Whisper prompt enriched with active voice member and channel
 * names so STT transcribes gamer tags and channel labels accurately.
 */
export function buildWhisperPrompt(hints = {}) {
  const extras = [];
  const seen = new Set();

  const addList = (items, limit) => {
    if (!Array.isArray(items)) return;
    let added = 0;
    for (const raw of items) {
      if (added >= limit) break;
      const cleaned = sanitizeHintItem(raw);
      if (cleaned.length < 2) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      extras.push(cleaned);
      added += 1;
    }
  };

  addList(hints?.memberNames, 8);
  addList(hints?.channelNames, 4);

  if (extras.length === 0) return BASE_WHISPER_PROMPT;
  let prompt = BASE_WHISPER_PROMPT;
  for (const item of extras) {
    const candidate = `${prompt}, ${item}`;
    if (candidate.length > 420) break;
    prompt = candidate;
  }
  return prompt;
}

async function transcribeWithOpenAiCompat(url, apiKey, model, wavBuffer, prompt = BASE_WHISPER_PROMPT) {
  const form = new FormData();
  form.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'audio.wav');
  form.append('model', model);
  form.append('language', 'it');
  form.append('temperature', '0');
  form.append('prompt', prompt);

  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`STT HTTP ${res.status}: ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  return String(data?.text ?? '').trim();
}

async function transcribeWithGemini(apiKey, wavBuffer, prompt = BASE_WHISPER_PROMPT) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [
      {
        parts: [
          {
            text: `Trascrivi fedelmente in italiano o dialetto napoletano solo le parole pronunciate nell'audio (contesto: videogioco Rob Run; termini possibili: ${prompt}). Restituisci solo il testo trascritto, senza commenti. Se è silenzio o rumore, restituisci stringa vuota.`,
          },
          {
            inline_data: {
              mime_type: 'audio/wav',
              data: wavBuffer.toString('base64'),
            },
          },
        ],
      },
    ],
    generationConfig: { temperature: 0 },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini STT HTTP ${res.status}: ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  return String(data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim();
}

async function transcribeWithCustom(apiUrl, wavBuffer) {
  const form = new FormData();
  form.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'audio.wav');
  form.append('language', 'it');

  const res = await fetch(apiUrl, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`Custom STT HTTP ${res.status}`);
  }
  const data = await res.json();
  return String(data?.text ?? data?.transcript ?? '').trim();
}

export async function transcribeAudioWav(wavBuffer, config = {}, sttHints = {}) {
  const provider = getActiveSttProvider(config);
  if (!provider || provider === 'local') {
    throw new Error('transcribeAudioWav supporta solo provider cloud/custom; usa transcribePcmAudio per Whisper locale.');
  }

  const prompt = buildWhisperPrompt(sttHints);
  if (provider === 'groq') {
    return transcribeWithOpenAiCompat(
      'https://api.groq.com/openai/v1/audio/transcriptions',
      config.groqApiKey,
      'whisper-large-v3-turbo',
      wavBuffer,
      prompt,
    );
  }
  if (provider === 'openai') {
    return transcribeWithOpenAiCompat(
      'https://api.openai.com/v1/audio/transcriptions',
      config.openaiApiKey,
      'whisper-1',
      wavBuffer,
      prompt,
    );
  }
  if (provider === 'gemini') {
    return transcribeWithGemini(config.geminiApiKey, wavBuffer, prompt);
  }
  return transcribeWithCustom(config.sttApiUrl, wavBuffer);
}

export async function transcribePcmAudio(pcmBuffer, config = {}, sttHints = {}) {
  const provider = getActiveSttProvider(config);
  if (!provider) {
    throw new Error(`Provider STT richiesto ("${config.sttProvider}") non configurato.`);
  }
  if (provider === 'local') {
    return transcribeWithLocalWhisper(pcmBuffer, config);
  }
  const wav = pcm48kStereoToWav16kMono(pcmBuffer, { trimSilence: true });
  try {
    return await transcribeAudioWav(wav, config, sttHints);
  } catch (err) {
    if ((config.sttProvider || 'auto').toLowerCase() === 'auto') {
      console.warn(`[stt] ${provider} fallito (${err.message}), passo automaticamente a Whisper locale.`);
      return transcribeWithLocalWhisper(pcmBuffer, config);
    }
    throw err;
  }
}
