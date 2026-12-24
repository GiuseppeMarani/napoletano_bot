export function getActiveSttProvider(config) {
  const requested = (config.sttProvider || 'auto').toLowerCase();
  if (requested === 'groq' && config.groqApiKey) return 'groq';
  if (requested === 'gemini' && config.geminiApiKey) return 'gemini';
  if (requested === 'openai' && config.openaiApiKey) return 'openai';
  if (requested === 'custom' && config.sttApiUrl) return 'custom';
  if (requested !== 'auto') return null;

  if (config.groqApiKey) return 'groq';
  if (config.geminiApiKey) return 'gemini';
  if (config.openaiApiKey) return 'openai';
  if (config.sttApiUrl) return 'custom';
  return null;
}

/**
 * Downsamples Discord 48kHz stereo S16LE PCM to 16kHz mono S16LE WAV (44-byte RIFF header).
 */
export function pcm48kStereoToWav16kMono(pcmBuffer) {
  const inputFrames = Math.floor(pcmBuffer.length / 4); // 2 channels * 2 bytes
  const ratio = 3; // 48000 / 16000
  const outputSamples = Math.floor(inputFrames / ratio);
  const dataSize = outputSamples * 2;

  const wav = Buffer.alloc(44 + dataSize);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16); // PCM chunk size
  wav.writeUInt16LE(1, 20); // PCM format
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(16000, 24); // sample rate
  wav.writeUInt32LE(16000 * 2, 28); // byte rate
  wav.writeUInt16LE(2, 32); // block align
  wav.writeUInt16LE(16, 34); // bits per sample
  wav.write('data', 36);
  wav.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < outputSamples; i++) {
    let sum = 0;
    const baseFrame = i * ratio;
    for (let k = 0; k < ratio; k++) {
      const offset = (baseFrame + k) * 4;
      const left = pcmBuffer.readInt16LE(offset);
      const right = pcmBuffer.readInt16LE(offset + 2);
      sum += (left + right) * 0.5;
    }
    const sample = Math.max(-32768, Math.min(32767, Math.round(sum / ratio)));
    wav.writeInt16LE(sample, 44 + i * 2);
  }

  return wav;
}

const WHISPER_PROMPT = 'Napoletano, Rob Run, Looty Bay, Highlands, Sit-Down, Decoder, Fusibili, NAPL, Grand Hotel, Art Gallery, Lenny.';

async function transcribeWithOpenAiCompat(url, apiKey, model, wavBuffer) {
  const form = new FormData();
  form.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'audio.wav');
  form.append('model', model);
  form.append('language', 'it');
  form.append('prompt', WHISPER_PROMPT);

  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`STT HTTP ${res.status}: ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  return String(data?.text ?? '').trim();
}

async function transcribeWithGemini(apiKey, wavBuffer) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [
      {
        parts: [
          {
            text: `Trascrivi fedelmente in italiano solo le parole pronunciate nell'audio (termini possibili: ${WHISPER_PROMPT}). Restituisci solo il testo trascritto, senza commenti. Se è silenzio o rumore, restituisci stringa vuota.`,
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

export async function transcribeAudioWav(wavBuffer, config) {
  const provider = getActiveSttProvider(config);
  if (!provider) {
    throw new Error('Nessun provider STT configurato (imposta GROQ_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY o STT_API_URL).');
  }

  if (provider === 'groq') {
    return transcribeWithOpenAiCompat(
      'https://api.groq.com/openai/v1/audio/transcriptions',
      config.groqApiKey,
      'whisper-large-v3-turbo',
      wavBuffer,
    );
  }
  if (provider === 'openai') {
    return transcribeWithOpenAiCompat(
      'https://api.openai.com/v1/audio/transcriptions',
      config.openaiApiKey,
      'whisper-1',
      wavBuffer,
    );
  }
  if (provider === 'gemini') {
    return transcribeWithGemini(config.geminiApiKey, wavBuffer);
  }
  return transcribeWithCustom(config.sttApiUrl, wavBuffer);
}
