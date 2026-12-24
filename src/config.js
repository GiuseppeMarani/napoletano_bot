import 'dotenv/config';

const parsedPollSeconds = Number.parseInt(process.env.POLL_INTERVAL_SECONDS ?? '60', 10);
const pollSeconds = Number.isFinite(parsedPollSeconds) && parsedPollSeconds >= 15 ? parsedPollSeconds : 60;

export function parseWorkerTokens(raw = '', primaryToken = '') {
  if (!raw || typeof raw !== 'string') return [];
  const primary = String(primaryToken ?? '').trim();
  const seen = new Set();
  const result = [];
  for (const part of raw.split(',')) {
    const token = part.trim();
    if (!token || token === primary || seen.has(token)) continue;
    seen.add(token);
    result.push(token);
  }
  return result;
}

const parsedAutoMax = Number.parseInt(process.env.AUTO_VOICE_MAX_CHANNELS ?? '4', 10);
const autoVoiceMaxChannels = Number.isFinite(parsedAutoMax)
  ? Math.max(1, Math.min(10, parsedAutoMax))
  : 4;

const discordToken = process.env.DISCORD_TOKEN?.trim() ?? '';

export const config = {
  discordToken,
  discordClientId: process.env.DISCORD_CLIENT_ID?.trim() ?? '',
  discordGuildId: process.env.DISCORD_GUILD_ID?.trim() ?? '',
  steamAppId: process.env.STEAM_APP_ID?.trim() || '4262460',
  dbPath: process.env.DB_PATH?.trim() || './data/napl-bot.sqlite',
  pollIntervalMs: pollSeconds * 1000,
  timezone: 'Europe/Rome',
  voiceWakeword: (process.env.VOICE_WAKEWORD?.trim() || 'napoletano').toLowerCase(),
  ttsVoice: process.env.TTS_VOICE?.trim() || 'it-IT-GiuseppeMultilingualNeural',
  ttsRate: process.env.TTS_RATE?.trim() || '+0%',
  voiceWorkerTokens: parseWorkerTokens(process.env.VOICE_WORKER_TOKENS, discordToken),
  autoVoiceMaxChannels,
  sttProvider: (process.env.STT_PROVIDER?.trim() || 'auto').toLowerCase(),
  localWhisperModel: process.env.LOCAL_WHISPER_MODEL?.trim() || 'onnx-community/whisper-base',
  groqApiKey: process.env.GROQ_API_KEY?.trim() ?? '',
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? '',
  openaiApiKey: process.env.OPENAI_API_KEY?.trim() ?? '',
  sttApiUrl: process.env.STT_API_URL?.trim() ?? '',
};
