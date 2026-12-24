import { spawn } from 'node:child_process';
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

export function cleanSpeechText(text, maxLen = 480) {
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

export async function synthesizeEdgeMp3Buffer(text, voiceName = DEFAULT_TTS_VOICE, rate = '+0%') {
  const clean = cleanSpeechText(text, 560);
  if (!clean) throw new Error('Testo vuoto per TTS neurale.');

  const resolvedVoice = ITALIAN_VOICES[voiceName]?.id || DEFAULT_TTS_VOICE;
  const resolvedRate = /^[+-]\d{1,2}%$/.test(String(rate ?? '')) ? String(rate) : '+0%';
  const cacheKey = `${resolvedVoice}:${resolvedRate}:${clean}`;
  const cached = ttsMp3Cache.get(cacheKey);
  if (cached) return cached;

  const tts = new MsEdgeTTS();

  try {
    await tts.setMetadata(resolvedVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(clean, { rate: resolvedRate });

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
    if (ttsMp3Cache.size >= TTS_CACHE_MAX) {
      const oldestKey = ttsMp3Cache.keys().next().value;
      if (oldestKey) ttsMp3Cache.delete(oldestKey);
    }
    ttsMp3Cache.set(cacheKey, buffer);
    return buffer;
  } finally {
    try {
      tts.close?.();
    } catch {
      // ignore close errors
    }
  }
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

export function createMp3AudioResource(mp3Buffers) {
  if (!ffmpegPath) {
    throw new Error('ffmpeg-static non disponibile per la conversione audio.');
  }
  const combined = Buffer.concat(mp3Buffers);
  const ffmpeg = spawn(
    ffmpegPath,
    [
      '-loglevel', 'quiet',
      '-i', 'pipe:0',
      '-f', 's16le',
      '-ar', '48000',
      '-ac', '2',
      'pipe:1',
    ],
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
  ffmpeg.stdin.end(combined);

  return createAudioResource(ffmpeg.stdout, {
    inputType: StreamType.Raw,
    metadata: { ffmpegPid: ffmpeg.pid, kill: killFfmpeg },
  });
}

export async function synthesizeVoiceResource(text, voiceName = DEFAULT_TTS_VOICE, rate = '+0%') {
  try {
    const edgeMp3 = await synthesizeEdgeMp3Buffer(text, voiceName, rate);
    return createMp3AudioResource([edgeMp3]);
  } catch (err) {
    console.warn(`[tts] Edge Neural TTS non disponibile (${err.message}), passo al fallback Google TTS.`);
    const fallbackBuffers = await fetchTtsMp3Buffers(text);
    if (fallbackBuffers.length === 0) {
      throw new Error('Testo vuoto per TTS.');
    }
    return createMp3AudioResource(fallbackBuffers);
  }
}
