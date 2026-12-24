import {
  AudioPlayerStatus,
  createAudioPlayer,
  EndBehaviorType,
  entersState,
  joinVoiceChannel,
  VoiceConnectionStatus,
} from '@discordjs/voice';
import prism from 'prism-media';
import { getStyle } from '../data/robrunData.js';
import { answerQuestion } from './knowledgeEngine.js';
import {
  computePcmRms,
  getActiveSttProvider,
  isNoiseTranscript,
  MIN_SPEECH_RMS,
  pcm48kStereoToWav16kMono,
  transcribeAudioWav,
} from './sttService.js';
import { DEFAULT_TTS_VOICE, synthesizeVoiceResource } from './ttsService.js';
import { extractWakewordCommand, isStopCommand } from './wakeword.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

const sessions = new Map();
const MIN_PCM_BYTES = Math.floor(48000 * 4 * 0.45); // ~0.45s
const MAX_PCM_BYTES = Math.floor(48000 * 4 * 14); // ~14s
const FOLLOW_UP_WINDOW_MS = 12_000;
const TRIGGER_COOLDOWN_MS = 2_500;

function getSessionVoice(session) {
  const settings = session.db.getGuildSettings(session.guildId);
  return settings.tts_voice || session.config.ttsVoice || DEFAULT_TTS_VOICE;
}

function enqueueSpeech(session, text, voiceName = null) {
  if (!text) return;
  const resolvedVoice = voiceName || getSessionVoice(session);
  session.ttsQueue.push({ text, voiceName: resolvedVoice });
  if (!session.speakingNow) {
    void drainTtsQueue(session);
  }
}

async function drainTtsQueue(session) {
  if (session.destroyed || session.ttsQueue.length === 0) {
    session.speakingNow = false;
    return;
  }
  session.speakingNow = true;
  const { text, voiceName } = session.ttsQueue.shift();

  try {
    const resource = await synthesizeVoiceResource(text, voiceName);
    if (session.destroyed) return;
    session.player.play(resource);
    await new Promise((resolve) => {
      const done = () => {
        session.player.off(AudioPlayerStatus.Idle, done);
        session.player.off('error', done);
        resolve();
      };
      session.player.once(AudioPlayerStatus.Idle, done);
      session.player.once('error', done);
      setTimeout(done, 25_000).unref?.();
    });
  } catch (err) {
    console.warn(`[voice:${session.guildId}] Errore TTS:`, err.message);
  } finally {
    if (!session.destroyed && session.ttsQueue.length > 0) {
      void drainTtsQueue(session);
    } else {
      session.speakingNow = false;
    }
  }
}

export function stopSpeakingInGuild(guildId) {
  const session = sessions.get(guildId);
  if (!session) return false;
  session.ttsQueue.length = 0;
  session.speakingNow = false;
  try {
    session.player.stop(true);
  } catch {
    // ignore
  }
  return true;
}

async function processUserAudio(session, userId, pcmBuffer) {
  if (session.destroyed || pcmBuffer.length < MIN_PCM_BYTES) return;

  // Noise gate: skip silence/background hum locally (0 STT cost)
  if (computePcmRms(pcmBuffer) < MIN_SPEECH_RMS) return;

  const provider = getActiveSttProvider(session.config);
  if (!provider) {
    if (!session.warnedNoStt) {
      session.warnedNoStt = true;
      await session.textChannel?.send({
        content:
          '⚠️ Sono in vocale, ma per capire la wakeword **"Napoletano"** serve una chiave STT gratuita nel `.env` (`GROQ_API_KEY` consigliata oppure `GEMINI_API_KEY`). Intanto posso parlare con `/voce parla`!',
      }).catch(() => {});
    }
    return;
  }

  let transcript = '';
  try {
    const wav = pcm48kStereoToWav16kMono(pcmBuffer);
    transcript = await transcribeAudioWav(wav, session.config);
  } catch (err) {
    console.warn(`[voice:${session.guildId}] Errore STT:`, err.message);
    return;
  }

  // Filter Whisper silence hallucinations
  if (isNoiseTranscript(transcript)) return;

  const settings = session.db.getGuildSettings(session.guildId);
  const style = getStyle(settings.style);
  const parsed = extractWakewordCommand(transcript, session.config.voiceWakeword);
  const now = Date.now();
  const followUpExpires = session.followUpUntil.get(userId) ?? 0;
  const inFollowUp = now < followUpExpires;

  let query = '';
  if (parsed.matched) {
    query = parsed.query;
  } else if (inFollowUp) {
    query = transcript.trim();
  } else {
    return;
  }

  // Barge-in / Stop command ("Napoletano stop/basta/zitto/silenzio")
  if (isStopCommand(query)) {
    session.followUpUntil.delete(userId);
    stopSpeakingInGuild(session.guildId);
    return;
  }

  // Per-user cooldown to avoid crosstalk double-triggers
  const lastAt = session.lastHandledAt.get(userId) ?? 0;
  if (now - lastAt < TRIGGER_COOLDOWN_MS) return;
  session.lastHandledAt.set(userId, now);

  // Wakeword spoken alone ("Napoletano!") -> quick ack & open 12s follow-up window
  if (!query || query.length < 3) {
    session.followUpUntil.set(userId, now + FOLLOW_UP_WINDOW_MS);
    const ack = style.id === 'napoletano'
      ? 'Dimmi uagliò.'
      : 'Ti ascolto.';
    enqueueSpeech(session, ack);
    return;
  }

  session.followUpUntil.delete(userId);
  session.lastActivity = transcript;

  try {
    const result = await answerQuestion(query, {
      db: session.db,
      config: session.config,
      guildId: session.guildId,
    });

    enqueueSpeech(session, result.speechText);

    if (session.textChannel) {
      const color = result.confidence === 'alta' ? COLORS.success : (result.confidence === 'media' ? COLORS.war : COLORS.sos);
      const embed = createBaseEmbed(settings.style, color)
        .setTitle(`🎙️ ${truncate(result.title, 200)}`)
        .setDescription(truncate(result.answerText, 3500))
        .addFields(
          { name: 'Domanda vocale', value: `<@${userId}>: "${truncate(query, 240)}"`, inline: false },
          { name: 'Affidabilità', value: result.confidenceLabel, inline: true },
        );

      if (result.sources?.length > 0) {
        embed.addFields({
          name: `Fonti consultate (${result.sources.length})`,
          value: truncate(
            result.sources.map((s) => `• [${truncate(s.title, 70)}](${s.url}) (\`${s.domain}\`)`).join('\n'),
            1024,
          ),
          inline: false,
        });
      }

      await session.textChannel.send({ embeds: [embed] }).catch(() => {});
    }
  } catch (err) {
    console.error(`[voice:${session.guildId}] Errore risposta vocale:`, err);
    enqueueSpeech(session, 'Scusa, ho avuto un problema a recuperare questa informazione.');
  }
}

function attachReceiverListener(session) {
  const { connection, guild } = session;
  connection.receiver.speaking.on('start', (userId) => {
    if (session.destroyed) return;
    if (session.activeUsers.has(userId)) return;

    const member = guild.members.cache.get(userId);
    if (member?.user?.bot) return;

    session.activeUsers.add(userId);
    const opusStream = connection.receiver.subscribe(userId, {
      end: {
        behavior: EndBehaviorType.AfterSilence,
        duration: 850,
      },
    });

    let decoder;
    try {
      decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
    } catch (err) {
      console.error(`[voice:${session.guildId}] Errore decoder Opus:`, err.message);
      opusStream.destroy();
      session.activeUsers.delete(userId);
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let finished = false;

    const finalize = () => {
      if (finished) return;
      finished = true;
      session.activeUsers.delete(userId);
      decoder.destroy();
      opusStream.destroy();
      if (totalBytes >= MIN_PCM_BYTES) {
        void processUserAudio(session, userId, Buffer.concat(chunks));
      }
    };

    opusStream.on('error', finalize);
    decoder.on('error', finalize);
    decoder.on('data', (chunk) => {
      if (totalBytes + chunk.length > MAX_PCM_BYTES) {
        finalize();
        return;
      }
      chunks.push(chunk);
      totalBytes += chunk.length;
    });
    decoder.on('end', finalize);

    opusStream.pipe(decoder);
  });
}

export async function joinGuildVoice({ guild, voiceChannel, textChannel, db, config }) {
  if (sessions.has(guild.id)) {
    leaveGuildVoice(guild.id);
  }

  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false,
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
  } catch (err) {
    connection.destroy();
    throw new Error(`Impossibile collegarsi al canale vocale: ${err.message}`);
  }

  const player = createAudioPlayer();
  connection.subscribe(player);

  const session = {
    guildId: guild.id,
    guild,
    voiceChannelId: voiceChannel.id,
    voiceChannelName: voiceChannel.name,
    textChannel,
    connection,
    player,
    db,
    config,
    activeUsers: new Set(),
    followUpUntil: new Map(),
    lastHandledAt: new Map(),
    ttsQueue: [],
    speakingNow: false,
    destroyed: false,
    warnedNoStt: false,
    joinedAt: Date.now(),
    lastActivity: null,
  };

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      leaveGuildVoice(guild.id);
    }
  });

  sessions.set(guild.id, session);
  attachReceiverListener(session);

  const settings = db.getGuildSettings(guild.id);
  const style = getStyle(settings.style);
  const greeting = style.id === 'napoletano'
    ? 'Eccomi uagliù! Dite Napoletano quando vi serve qualcosa.'
    : 'Connesso alla vocale. Pronuncia Napoletano per farmi una domanda.';
  enqueueSpeech(session, greeting);

  return {
    channelName: voiceChannel.name,
    sttProvider: getActiveSttProvider(config),
    wakeword: config.voiceWakeword,
    ttsVoice: getSessionVoice(session),
  };
}

export function speakInGuild(guildId, text, voiceName = null) {
  const session = sessions.get(guildId);
  if (!session || session.destroyed) return false;
  enqueueSpeech(session, text, voiceName);
  return true;
}

export function getVoiceStatus(guildId) {
  const session = sessions.get(guildId);
  if (!session || session.destroyed) return null;
  return {
    channelId: session.voiceChannelId,
    channelName: session.voiceChannelName,
    sttProvider: getActiveSttProvider(session.config),
    wakeword: session.config.voiceWakeword,
    ttsVoice: getSessionVoice(session),
    joinedAt: session.joinedAt,
    lastActivity: session.lastActivity,
  };
}

export function leaveGuildVoice(guildId) {
  const session = sessions.get(guildId);
  if (!session) return false;
  session.destroyed = true;
  session.ttsQueue.length = 0;
  try {
    session.player.stop(true);
    session.connection.destroy();
  } catch {
    // Already destroyed
  }
  sessions.delete(guildId);
  return true;
}

export function disconnectAllVoice() {
  for (const guildId of [...sessions.keys()]) {
    leaveGuildVoice(guildId);
  }
}
