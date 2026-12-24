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
import { clearChannelSession } from './channelSessionStore.js';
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
import { getWorkersForGuild } from './voicePool.js';
import { extractWakewordCommand, isStopCommand } from './wakeword.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

// Strictly keyed by voiceChannelId so every voice channel has an isolated session
const sessions = new Map();
const MIN_PCM_BYTES = Math.floor(48000 * 4 * 0.45);
const MAX_PCM_BYTES = Math.floor(48000 * 4 * 14);
const FOLLOW_UP_WINDOW_MS = 12_000;
const TRIGGER_COOLDOWN_MS = 2_500;

function getSessionVoice(session) {
  const settings = session.db.getGuildSettings(session.guildId);
  return settings.tts_voice || session.config.ttsVoice || DEFAULT_TTS_VOICE;
}

function getGuildSessions(guildId) {
  return [...sessions.values()].filter((s) => s.guildId === guildId && !s.destroyed);
}

function enqueueSpeech(session, text, voiceName = null) {
  if (!text || session.destroyed) return;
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
    console.warn(`[voice:${session.voiceChannelId}] Errore TTS:`, err.message);
  } finally {
    if (!session.destroyed && session.ttsQueue.length > 0) {
      void drainTtsQueue(session);
    } else {
      session.speakingNow = false;
    }
  }
}

export function stopSpeakingInChannel(voiceChannelId) {
  const session = sessions.get(voiceChannelId);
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
    console.warn(`[voice:${session.voiceChannelId}] Errore STT:`, err.message);
    return;
  }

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

  if (isStopCommand(query)) {
    session.followUpUntil.delete(userId);
    stopSpeakingInChannel(session.voiceChannelId);
    return;
  }

  const lastAt = session.lastHandledAt.get(userId) ?? 0;
  if (now - lastAt < TRIGGER_COOLDOWN_MS) return;
  session.lastHandledAt.set(userId, now);

  if (!query || query.length < 3) {
    session.followUpUntil.set(userId, now + FOLLOW_UP_WINDOW_MS);
    const ack = style.id === 'napoletano' ? 'Dimmi uagliò.' : 'Ti ascolto.';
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
      sessionKey: session.sessionKey,
    });

    enqueueSpeech(session, result.speechText);

    if (session.textChannel) {
      const color = result.confidence === 'alta' ? COLORS.success : (result.confidence === 'media' ? COLORS.war : COLORS.sos);
      const embed = createBaseEmbed(settings.style, color)
        .setTitle(`🎙️ [${truncate(session.voiceChannelName, 40)}] ${truncate(result.title, 160)}`)
        .setDescription(truncate(result.answerText, 3500))
        .addFields(
          { name: 'Domanda vocale', value: `<@${userId}>: "${truncate(query, 240)}"`, inline: false },
          { name: 'Affidabilità', value: result.confidenceLabel, inline: true },
          { name: 'Sessione', value: `${session.workerTag} • \`${session.voiceChannelName}\``, inline: true },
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
    console.error(`[voice:${session.voiceChannelId}] Errore risposta vocale:`, err);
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
      console.error(`[voice:${session.voiceChannelId}] Errore decoder Opus:`, err.message);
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

export async function joinGuildVoice({
  guildId,
  voiceChannelId,
  voiceChannelName,
  textChannel,
  db,
  config,
  moveIfBusy = false,
}) {
  // Already active in this exact voice channel -> reuse cleanly
  const existing = sessions.get(voiceChannelId);
  if (existing && !existing.destroyed) {
    existing.textChannel = textChannel;
    return {
      alreadyActive: true,
      channelName: existing.voiceChannelName,
      workerTag: existing.workerTag,
      workerId: existing.workerId,
      sttProvider: getActiveSttProvider(config),
      wakeword: config.voiceWakeword,
      ttsVoice: getSessionVoice(existing),
    };
  }

  const availableWorkers = getWorkersForGuild(guildId);
  if (availableWorkers.length === 0) {
    throw new Error('Nessun bot worker disponibile in questo server Discord.');
  }

  const guildSessions = getGuildSessions(guildId);
  const busyWorkerIds = new Set(guildSessions.map((s) => s.workerId));
  let worker = availableWorkers.find((w) => !busyWorkerIds.has(w.id)) ?? null;

  if (!worker) {
    if (moveIfBusy && guildSessions.length > 0) {
      const oldest = guildSessions.sort((a, b) => a.joinedAt - b.joinedAt)[0];
      const freedWorkerId = oldest.workerId;
      destroySession(oldest.voiceChannelId);
      worker = availableWorkers.find((w) => w.id === freedWorkerId) ?? availableWorkers[0];
    } else {
      const busyList = guildSessions.map((s) => `**${s.voiceChannelName}** (${s.workerTag})`).join(', ');
      throw new Error(
        `Tutti i bot vocali disponibili (${availableWorkers.length}) sono già impegnati in: ${busyList}.\n` +
        'Discord permette 1 canale vocale per account bot.\n' +
        '• Per spostare il bot qui usa `/voce entra sposta:True`.\n' +
        '• Per parlare in **più canali contemporaneamente** nello stesso server, aggiungi altri token bot gratuiti in `VOICE_WORKER_TOKENS` nel `.env` e invitali nel server.',
      );
    }
  }

  const workerGuild = worker.client.guilds.cache.get(guildId);
  const connection = joinVoiceChannel({
    channelId: voiceChannelId,
    guildId,
    adapterCreator: workerGuild.voiceAdapterCreator,
    group: worker.id,
    selfDeaf: false,
    selfMute: false,
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
  } catch (err) {
    connection.destroy();
    throw new Error(`Impossibile collegarsi al canale vocale (${worker.client.user.tag}): ${err.message}`);
  }

  const player = createAudioPlayer();
  connection.subscribe(player);

  const session = {
    voiceChannelId,
    voiceChannelName,
    guildId,
    workerId: worker.id,
    workerTag: worker.client.user.tag,
    guild: workerGuild,
    textChannel,
    connection,
    player,
    db,
    config,
    sessionKey: `voice:${voiceChannelId}`,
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
      destroySession(voiceChannelId);
    }
  });

  sessions.set(voiceChannelId, session);
  attachReceiverListener(session);

  const settings = db.getGuildSettings(guildId);
  const style = getStyle(settings.style);
  const greeting = style.id === 'napoletano'
    ? 'Eccomi uagliù! Dite Napoletano quando vi serve qualcosa.'
    : 'Connesso alla vocale. Pronuncia Napoletano per farmi una domanda.';
  enqueueSpeech(session, greeting);

  return {
    alreadyActive: false,
    channelName: voiceChannelName,
    workerTag: session.workerTag,
    workerId: session.workerId,
    sttProvider: getActiveSttProvider(config),
    wakeword: config.voiceWakeword,
    ttsVoice: getSessionVoice(session),
  };
}

function destroySession(voiceChannelId) {
  const session = sessions.get(voiceChannelId);
  if (!session) return false;
  session.destroyed = true;
  session.ttsQueue.length = 0;
  try {
    session.player.stop(true);
    session.connection.destroy();
  } catch {
    // Already destroyed
  }
  sessions.delete(voiceChannelId);
  clearChannelSession(session.sessionKey);
  return true;
}

export function leaveVoiceChannel({ guildId, voiceChannelId = null }) {
  if (voiceChannelId && sessions.has(voiceChannelId)) {
    const target = sessions.get(voiceChannelId);
    if (target.guildId === guildId) {
      destroySession(voiceChannelId);
      return { ok: true, channelName: target.voiceChannelName };
    }
  }

  const guildSessions = getGuildSessions(guildId);
  if (guildSessions.length === 0) {
    return { ok: false, reason: 'none' };
  }
  if (guildSessions.length === 1 && !voiceChannelId) {
    const sole = guildSessions[0];
    destroySession(sole.voiceChannelId);
    return { ok: true, channelName: sole.voiceChannelName };
  }
  return { ok: false, reason: 'multiple', sessions: guildSessions.map((s) => s.voiceChannelName) };
}

export function speakInChannel({ guildId, voiceChannelId = null, text, voiceName = null }) {
  let target = voiceChannelId ? sessions.get(voiceChannelId) : null;
  if (!target || target.guildId !== guildId || target.destroyed) {
    const guildSessions = getGuildSessions(guildId);
    target = guildSessions.length === 1 ? guildSessions[0] : null;
  }
  if (!target || target.destroyed) return false;
  enqueueSpeech(target, text, voiceName);
  return true;
}

export function getGuildVoiceStatuses(guildId) {
  const totalWorkers = getWorkersForGuild(guildId).length;
  const guildSessions = getGuildSessions(guildId).map((s) => ({
    channelId: s.voiceChannelId,
    channelName: s.voiceChannelName,
    workerId: s.workerId,
    workerTag: s.workerTag,
    ttsVoice: getSessionVoice(s),
    joinedAt: s.joinedAt,
    lastActivity: s.lastActivity,
  }));
  return {
    sessions: guildSessions,
    totalWorkers,
    freeWorkers: Math.max(0, totalWorkers - guildSessions.length),
  };
}

export function disconnectAllVoice() {
  for (const voiceChannelId of [...sessions.keys()]) {
    destroySession(voiceChannelId);
  }
}
