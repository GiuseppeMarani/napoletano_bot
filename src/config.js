import 'dotenv/config';

const parsedPollSeconds = Number.parseInt(process.env.POLL_INTERVAL_SECONDS ?? '60', 10);
const pollSeconds = Number.isFinite(parsedPollSeconds) && parsedPollSeconds >= 15 ? parsedPollSeconds : 60;

export const config = {
  discordToken: process.env.DISCORD_TOKEN?.trim() ?? '',
  discordClientId: process.env.DISCORD_CLIENT_ID?.trim() ?? '',
  discordGuildId: process.env.DISCORD_GUILD_ID?.trim() ?? '',
  steamAppId: process.env.STEAM_APP_ID?.trim() || '4262460',
  dbPath: process.env.DB_PATH?.trim() || './data/napl-bot.sqlite',
  pollIntervalMs: pollSeconds * 1000,
  timezone: 'Europe/Rome',
  voiceWakeword: (process.env.VOICE_WAKEWORD?.trim() || 'napoletano').toLowerCase(),
  ttsVoice: process.env.TTS_VOICE?.trim() || 'it-IT-GiuseppeMultilingualNeural',
  sttProvider: (process.env.STT_PROVIDER?.trim() || 'auto').toLowerCase(),
  groqApiKey: process.env.GROQ_API_KEY?.trim() ?? '',
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? '',
  openaiApiKey: process.env.OPENAI_API_KEY?.trim() ?? '',
  sttApiUrl: process.env.STT_API_URL?.trim() ?? '',
};
