import { spawn } from 'node:child_process';
import { createAudioResource, StreamType } from '@discordjs/voice';
import ffmpegPath from 'ffmpeg-static';

export function cleanSpeechText(text, maxLen = 340) {
  const cleaned = String(text ?? '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`~#>|]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen);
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
      throw new Error(`TTS HTTP ${res.status}`);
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
    { stdio: ['pipe', 'pipe', 'ignore'] },
  );

  ffmpeg.stdin.on('error', () => {
    // Ignore EPIPE if stream terminates early
  });
  ffmpeg.stdin.end(combined);

  return createAudioResource(ffmpeg.stdout, {
    inputType: StreamType.Raw,
    metadata: { ffmpegPid: ffmpeg.pid },
  });
}

export async function synthesizeVoiceResource(text) {
  const buffers = await fetchTtsMp3Buffers(text);
  if (buffers.length === 0) {
    throw new Error('Testo vuoto per TTS.');
  }
  return createMp3AudioResource(buffers);
}
