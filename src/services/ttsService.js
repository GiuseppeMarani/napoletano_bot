import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { createAudioResource, StreamType } from '@discordjs/voice';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import ffmpegPath from 'ffmpeg-static';

export const DEFAULT_TTS_VOICE = 'it-IT-GiuseppeMultilingualNeural';
const TTS_CACHE_MAX = 40;
const ttsMp3Cache = new Map();

export const ITALIAN_VOICES = {
  'it-IT-GiuseppeMultilingualNeural': {
    id: 'it-IT-GiuseppeMultilingualNeural',
    label: 'Giuseppe — naturale, caldo, espressivo',
  },
  'it-IT-DiegoNeural': {
    id: 'it-IT-DiegoNeural',
    label: 'Diego — deciso, tattico',
  },
  'it-IT-ElsaNeural': {
    id: 'it-IT-ElsaNeural',
    label: 'Elsa — femminile, nitida',
  },
  'it-IT-IsabellaNeural': {
    id: 'it-IT-IsabellaNeural',
    label: 'Isabella — femminile, morbida',
  },
};

export function cleanSpeechText(text, maxLen = 340) {
  const cleaned = String(text ?? '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`~#>|]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen);
  const lastSentence = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastSentence > 60) return slice.slice(0, lastSentence + 1).trim();
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trim()}...`;
}

export function splitTtsChunks(text, maxLen = 180) {
  const clean = cleanSpeechText(text, 800);
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const words = clean.split(' ');
  const chunks = [];
  let current = '';

  for (const word of words) {
    const safeWord = word.length > maxLen ? word.slice(0, maxLen) : word;
    if (!current) {
      current = safeWord;
    } else if (current.length + 1 + safeWord.length <= maxLen) {
      current += ` ${safeWord}`;
    } else {
      chunks.push(current);
      current = safeWord;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

const EDGE_POOL_MAX_PER_VOICE = 2;
const EDGE_POOL_IDLE_TTL_MS = 45_000;
const edgeClientPool = new Map();

function getVoicePool(voiceName) {
  let pool = edgeClientPool.get(voiceName);
  if (!pool) {
    pool = [];
    edgeClientPool.set(voiceName, pool);
  }
  return pool;
}

function closeEdgeClient(tts) {
  try {
    tts?.close?.();
  } catch {
    // ignore close errors
  }
}

async function createWarmEdgeClient(resolvedVoice) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(resolvedVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  return { tts, createdAt: Date.now() };
}

async function checkoutEdgeClient(resolvedVoice) {
  const pool = getVoicePool(resolvedVoice);
  const now = Date.now();
  while (pool.length > 0) {
    const entry = pool.pop();
    if (now - entry.createdAt < EDGE_POOL_IDLE_TTL_MS) {
      return { entry, reused: true };
    }
    closeEdgeClient(entry.tts);
  }
  const entry = await createWarmEdgeClient(resolvedVoice);
  return { entry, reused: false };
}

function releaseEdgeClient(resolvedVoice, entry) {
  if (!entry?.tts) return;
  if (Date.now() - entry.createdAt >= EDGE_POOL_IDLE_TTL_MS) {
    closeEdgeClient(entry.tts);
    return;
  }
  const pool = getVoicePool(resolvedVoice);
  if (pool.length >= EDGE_POOL_MAX_PER_VOICE) {
    closeEdgeClient(entry.tts);
    return;
  }
  pool.push(entry);
}

export function resolveEdgeVoice(voiceName) {
  if (ITALIAN_VOICES[voiceName]?.id) return ITALIAN_VOICES[voiceName].id;
  if (/^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+Neural$/.test(String(voiceName ?? ''))) {
    return String(voiceName);
  }
  return DEFAULT_TTS_VOICE;
}

export function warmUpTts(voiceName = DEFAULT_TTS_VOICE) {
  const resolvedVoice = resolveEdgeVoice(voiceName);
  const pool = getVoicePool(resolvedVoice);
  if (pool.some((e) => Date.now() - e.createdAt < EDGE_POOL_IDLE_TTL_MS)) return;
  void createWarmEdgeClient(resolvedVoice)
    .then((entry) => releaseEdgeClient(resolvedVoice, entry))
    .catch((err) => {
      console.warn(`[tts] Pre-warm Edge TTS non riuscito (${err.message})`);
    });
}

const RADIO_FILTER = 'highpass=f=350,lowpass=f=2800,acrusher=level_in=1:level_out=1:bits=10:mode=log:aa=1,compand=attacks=0:points=-80/-80|-20/-12|0/-6,volume=1.35';

function buildRadioBeepPcm(freq = 1150, durationMs = 55) {
  const sampleRate = 48000;
  const frames = Math.floor((sampleRate * durationMs) / 1000);
  const buf = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) {
    const env = Math.min(1, i / 120, (frames - i) / 120);
    const val = Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 7500 * env);
    buf.writeInt16LE(val, i * 4);
    buf.writeInt16LE(val, i * 4 + 2);
  }
  return buf;
}

const RADIO_BEEP_PCM = buildRadioBeepPcm();

function spawnFfmpegMp3Stream({ effect = 'normal' } = {}) {
  if (!ffmpegPath) {
    throw new Error('ffmpeg-static non disponibile per la conversione audio.');
  }
  const args = ['-loglevel', 'quiet', '-i', 'pipe:0'];
  if (effect === 'radio') {
    args.push('-af', RADIO_FILTER);
  }
  args.push('-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1');

  const ffmpeg = spawn(
    ffmpegPath,
    args,
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
  );

  const killFfmpeg = () => {
    try {
      if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
    } catch {
      // ignore
    }
  };

  ffmpeg.stdout.once('close', killFfmpeg);
  ffmpeg.stdin.on('error', () => {
    // Ignore EPIPE if stream terminates early
  });

  if (effect === 'radio') {
    const out = new PassThrough();
    out.write(RADIO_BEEP_PCM);
    ffmpeg.stdout.pipe(out);
    out.once('close', killFfmpeg);
    return { ffmpeg, outputStream: out, killFfmpeg };
  }

  return { ffmpeg, outputStream: ffmpeg.stdout, killFfmpeg };
}

function storeTtsCache(cacheKey, buffer) {
  if (buffer.length < 256) return;
  if (ttsMp3Cache.size >= TTS_CACHE_MAX) {
    const oldestKey = ttsMp3Cache.keys().next().value;
    if (oldestKey) ttsMp3Cache.delete(oldestKey);
  }
  ttsMp3Cache.set(cacheKey, buffer);
}

export async function synthesizeEdgeMp3Buffer(text, voiceName = DEFAULT_TTS_VOICE, rate = '+0%') {
  const clean = cleanSpeechText(text, 560);
  if (!clean) throw new Error('Testo vuoto per TTS neurale.');

  const resolvedVoice = resolveEdgeVoice(voiceName);
  const resolvedRate = /^[+-]\d{1,2}%$/.test(String(rate ?? '')) ? String(rate) : '+0%';
  const cacheKey = `${resolvedVoice}:${resolvedRate}:${clean}`;
  const cached = ttsMp3Cache.get(cacheKey);
  if (cached) return cached;

  const { entry } = await checkoutEdgeClient(resolvedVoice);
  let healthy = false;

  try {
    const { audioStream } = entry.tts.toStream(clean, { rate: resolvedRate });

    const buffer = await new Promise((resolve, reject) => {
      const chunks = [];
      const timer = setTimeout(() => {
        audioStream.destroy?.();
        reject(new Error('Timeout sintetizzazione vocale Edge TTS (8s)'));
      }, 8000);
      timer.unref?.();

      audioStream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      audioStream.on('end', () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
      audioStream.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    if (buffer.length < 256) {
      throw new Error('Audio Edge TTS vuoto o troppo corto.');
    }
    storeTtsCache(cacheKey, buffer);
    healthy = true;
    return buffer;
  } finally {
    if (healthy) {
      releaseEdgeClient(resolvedVoice, entry);
    } else {
      closeEdgeClient(entry.tts);
    }
  }
}

async function openEdgeStreamFirstChunk(resolvedVoice, clean, resolvedRate, forceFresh = false) {
  const checkedOut = forceFresh
    ? { entry: await createWarmEdgeClient(resolvedVoice), reused: false }
    : await checkoutEdgeClient(resolvedVoice);
  const { entry, reused } = checkedOut;

  let audioStream;
  try {
    ({ audioStream } = entry.tts.toStream(clean, { rate: resolvedRate }));
  } catch (err) {
    closeEdgeClient(entry.tts);
    if (reused) {
      return openEdgeStreamFirstChunk(resolvedVoice, clean, resolvedRate, true);
    }
    throw err;
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      audioStream.destroy?.();
      closeEdgeClient(entry.tts);
      if (reused) {
        openEdgeStreamFirstChunk(resolvedVoice, clean, resolvedRate, true).then(resolve, reject);
      } else {
        reject(new Error('Timeout primo byte Edge TTS (5.5s)'));
      }
    }, 5500);
    timer.unref?.();

    const onFirstData = (chunk) => {
      const buf = Buffer.from(chunk);
      if (buf.length === 0 || settled) return;
      settled = true;
      clearTimeout(timer);
      audioStream.off('error', onEarlyError);
      audioStream.off('end', onEarlyEnd);
      audioStream.off('data', onFirstData);
      resolve({ entry, audioStream, firstChunk: buf });
    };

    const onEarlyError = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audioStream.off('data', onFirstData);
      audioStream.off('end', onEarlyEnd);
      closeEdgeClient(entry.tts);
      if (reused) {
        openEdgeStreamFirstChunk(resolvedVoice, clean, resolvedRate, true).then(resolve, reject);
      } else {
        reject(err);
      }
    };

    const onEarlyEnd = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audioStream.off('data', onFirstData);
      audioStream.off('error', onEarlyError);
      closeEdgeClient(entry.tts);
      if (reused) {
        openEdgeStreamFirstChunk(resolvedVoice, clean, resolvedRate, true).then(resolve, reject);
      } else {
        reject(new Error('Stream Edge TTS vuoto.'));
      }
    };

    audioStream.on('data', onFirstData);
    audioStream.once('error', onEarlyError);
    audioStream.once('end', onEarlyEnd);
  });
}

export async function synthesizeEdgeStreamingResource(text, voiceName = DEFAULT_TTS_VOICE, rate = '+0%', { effect = 'normal' } = {}) {
  const clean = cleanSpeechText(text, 560);
  if (!clean) throw new Error('Testo vuoto per TTS neurale.');

  const resolvedVoice = resolveEdgeVoice(voiceName);
  const resolvedRate = /^[+-]\d{1,2}%$/.test(String(rate ?? '')) ? String(rate) : '+0%';
  const cacheKey = `${resolvedVoice}:${resolvedRate}:${clean}`;
  const cached = ttsMp3Cache.get(cacheKey);
  if (cached) {
    return createMp3AudioResource([cached], { effect });
  }

  const { entry, audioStream, firstChunk } = await openEdgeStreamFirstChunk(resolvedVoice, clean, resolvedRate);
  const { ffmpeg, outputStream, killFfmpeg } = spawnFfmpegMp3Stream({ effect });
  const chunks = [firstChunk];
  let closed = false;

  const finishStream = (healthy) => {
    if (closed) return;
    closed = true;
    try {
      if (!ffmpeg.stdin.writableEnded) ffmpeg.stdin.end();
    } catch {
      // ignore
    }
    if (healthy) {
      storeTtsCache(cacheKey, Buffer.concat(chunks));
      releaseEdgeClient(resolvedVoice, entry);
    } else {
      closeEdgeClient(entry.tts);
    }
  };

  if (!ffmpeg.stdin.destroyed && !ffmpeg.stdin.writableEnded) {
    ffmpeg.stdin.write(firstChunk);
  }

  audioStream.on('data', (chunk) => {
    if (closed) return;
    const buf = Buffer.from(chunk);
    if (buf.length === 0) return;
    chunks.push(buf);
    if (!ffmpeg.stdin.destroyed && !ffmpeg.stdin.writableEnded) {
      ffmpeg.stdin.write(buf);
    }
  });
  audioStream.once('end', () => finishStream(true));
  audioStream.once('error', () => finishStream(false));

  const killAll = () => {
    try {
      audioStream.destroy?.();
    } catch {
      // ignore
    }
    finishStream(false);
    killFfmpeg();
  };

  return createAudioResource(outputStream, {
    inputType: StreamType.Raw,
    metadata: { ffmpegPid: ffmpeg.pid, kill: killAll },
  });
}

export async function fetchTtsMp3Buffers(text) {
  const chunks = splitTtsChunks(text, 180);
  const buffers = [];

  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=it&client=tw-ob`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`TTS fallback HTTP ${res.status}`);
    }
    const arrayBuf = await res.arrayBuffer();
    buffers.push(Buffer.from(arrayBuf));
  }

  return buffers;
}

export function createMp3AudioResource(mp3Buffers, { effect = 'normal' } = {}) {
  const combined = Buffer.concat(mp3Buffers);
  const { ffmpeg, outputStream, killFfmpeg } = spawnFfmpegMp3Stream({ effect });
  ffmpeg.stdin.end(combined);

  return createAudioResource(outputStream, {
    inputType: StreamType.Raw,
    metadata: { ffmpegPid: ffmpeg.pid, kill: killFfmpeg },
  });
}

export async function synthesizeVoiceResource(text, voiceName = DEFAULT_TTS_VOICE, rate = '+0%', { effect = 'normal' } = {}) {
  try {
    return await synthesizeEdgeStreamingResource(text, voiceName, rate, { effect });
  } catch (err) {
    console.warn(`[tts] Edge Neural TTS non disponibile (${err.message}), passo al fallback Google TTS.`);
    const fallbackBuffers = await fetchTtsMp3Buffers(text);
    if (fallbackBuffers.length === 0) {
      throw new Error('Testo vuoto per TTS.');
    }
    return createMp3AudioResource(fallbackBuffers, { effect });
  }
}
