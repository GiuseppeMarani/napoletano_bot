import {
  AudioPlayerStatus,
  createAudioPlayer,
  EndBehaviorType,
  entersState,
  joinVoiceChannel,
  VoiceConnectionStatus,
} from '@discordjs/voice';
import OpusScript from 'opusscript';
import { getStyle } from '../data/robrunData.js';
import { clearChannelSession, recordChannelTurn } from './channelSessionStore.js';
import { buildFollowUpContextTokens, evaluateFollowUpReply } from './followUpMatcher.js';
import { answerQuestion } from './knowledgeEngine.js';
import { detectNeapolitan } from './neapolitanService.js';
import { checkQuizAnswer, isQuizGiveUp } from './quizService.js';
import {
  computePcmRms,
  getActiveSttProvider,
  isNoiseTranscript,
  MIN_SPEECH_RMS,
  transcribePcmAudio,
  warmUpLocalStt,
} from './sttService.js';
import { DEFAULT_TTS_VOICE, synthesizeVoiceResource } from './ttsService.js';
import { executeVoiceAction, looksLikeVoiceAction, parseVoiceAction } from './voiceActions.js';
import { pickJoinGreeting } from './voiceGreetings.js';
import { getPrimaryGuild, getWorkersForGuild } from './voicePool.js';
import { extractWakewordCommand, isAffirmativeReply, isNegativeReply, isStopCommand } from './wakeword.js';
import { COLORS, createBaseEmbed, truncate } from '../utils/embeds.js';

// Strictly keyed by voiceChannelId so every voice channel has an isolated session
const sessions = new Map();
const lastGreetingByGuild = new Map();
const MIN_PCM_BYTES = Math.floor(48000 * 4 * 0.24);
const MAX_PCM_BYTES = Math.floor(48000 * 4 * 12);
const FOLLOW_UP_WINDOW_MS = 25_000;
const SPEAKING_FOLLOW_UP_GRACE_MS = 60_000;
const TRIGGER_COOLDOWN_MS = 1_200;

function getSessionVoice(session) {
  const settings = session.db.getGuildSettings(session.guildId);
  return settings.tts_voice || session.config.ttsVoice || DEFAULT_TTS_VOICE;
}

function getSessionRate(session) {
  const settings = session.db.getGuildSettings(session.guildId);
  return settings.tts_rate || session.config.ttsRate || '+0%';
}

function isStealthActive(session, now = Date.now()) {
  return Boolean(session && now < (session.stealthUntil || 0));
}

function deliverVoiceOrStealth(session, text, { voiceName = null, forceVoice = false, onDone = null } = {}) {
  if (!text || session.destroyed) return false;
  if (isStealthActive(session) && !forceVoice) {
    if (typeof onDone === 'function') {
      try {
        onDone();
      } catch {
        // ignore
      }
    }
    return false;
  }
  enqueueSpeech(session, text, voiceName, onDone);
  return true;
}

function getGuildSessions(guildId) {
  return [...sessions.values()].filter((s) => s.guildId === guildId && !s.destroyed);
}

function enqueueSpeech(session, text, voiceName = null, onDone = null) {
  if (!text || session.destroyed) return;
  const resolvedVoice = voiceName || getSessionVoice(session);
  session.ttsQueue.push({ text, voiceName: resolvedVoice, onDone });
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
  const myEpoch = session.speechEpoch;
  const { text, voiceName, onDone } = session.ttsQueue.shift();
  let completedNormally = false;

  try {
    const resource = await synthesizeVoiceResource(text, voiceName, getSessionRate(session));
    // Abort stale audio if interrupted while synthesizing
    if (session.destroyed || session.speechEpoch !== myEpoch) {
      resource?.metadata?.kill?.();
      return;
    }
    session.currentResource = resource;
    session.player.play(resource);
    await new Promise((resolve) => {
      const done = () => {
        session.player.off(AudioPlayerStatus.Idle, done);
        session.player.off('error', done);
        resolve();
      };
      session.player.once(AudioPlayerStatus.Idle, done);
      session.player.once('error', done);
      setTimeout(done, 35_000).unref?.();
    });
    if (!session.destroyed && session.speechEpoch === myEpoch) {
      completedNormally = true;
    }
  } catch (err) {
    console.warn(`[voice:${session.voiceChannelId}] Errore TTS:`, err.message);
  } finally {
    if (session.currentResource && session.speechEpoch === myEpoch) {
      session.currentResource?.metadata?.kill?.();
      session.currentResource = null;
    }
    if (completedNormally && typeof onDone === 'function' && !session.destroyed && session.speechEpoch === myEpoch) {
      try {
        onDone();
      } catch {
        // ignore callback errors
      }
    }
    if (!session.destroyed && session.speechEpoch === myEpoch && session.ttsQueue.length > 0) {
      void drainTtsQueue(session);
    } else if (session.speechEpoch === myEpoch) {
      session.speakingNow = false;
    }
  }
}

export function stopSpeakingInChannel(voiceChannelId) {
  const session = sessions.get(voiceChannelId);
  if (!session) return false;
  session.speechEpoch += 1;
  session.ttsQueue.length = 0;
  session.speakingNow = false;
  try {
    session.currentResource?.metadata?.kill?.();
    session.currentResource = null;
    session.player.stop(true);
  } catch {
    // ignore
  }
  return true;
}

async function processUserAudio(session, userId, pcmBuffer) {
  if (session.destroyed) return;
  const durSec = (pcmBuffer.length / (48000 * 4)).toFixed(2);
  const rms = Math.round(computePcmRms(pcmBuffer));

  if (pcmBuffer.length < MIN_PCM_BYTES) {
    console.log(`[voice:${session.voiceChannelName}] ⏭️ Clip troppo corta da ${userId} (${durSec}s)`);
    return;
  }
  if (rms < MIN_SPEECH_RMS) {
    console.log(`[voice:${session.voiceChannelName}] ⏭️ Audio basso/silenzio da ${userId} (${durSec}s, RMS=${rms} < ${MIN_SPEECH_RMS})`);
    return;
  }

  console.log(`[voice:${session.voiceChannelName}] 🎤 Audio ricevuto da ${userId}: ${durSec}s, RMS=${rms}`);

  const provider = getActiveSttProvider(session.config);
  if (!provider) {
    if (!session.warnedNoStt) {
      session.warnedNoStt = true;
      await session.textChannel?.send({
        content:
          `⚠️ Il provider STT richiesto (\`${session.config.sttProvider}\`) non ha una chiave configurata. Imposta \`STT_PROVIDER=auto\` (o \`local\`) nel \`.env\` per usare Whisper locale integrato senza chiavi API.`,
      }).catch(() => {});
    }
    return;
  }

  let transcript = '';
  const sttStart = Date.now();
  try {
    transcript = await transcribePcmAudio(pcmBuffer, session.config);
    console.log(`[voice:${session.voiceChannelName}] 📝 STT (${provider}, ${Date.now() - sttStart}ms): "${transcript}"`);
  } catch (err) {
    console.warn(`[voice:${session.voiceChannelName}] ⚠️ Errore STT (${provider}):`, err.message);
    return;
  }

  if (isNoiseTranscript(transcript)) {
    console.log(`[voice:${session.voiceChannelName}] ⏭️ Scartato come rumore/allucinazione: "${transcript}"`);
    return;
  }

  const settings = session.db.getGuildSettings(session.guildId);
  const style = getStyle(settings.style);
  const parsed = extractWakewordCommand(transcript, session.config.voiceWakeword);
  const now = Date.now();
  const isBusySpeaking = session.speakingNow || session.ttsQueue.length > 0;

  // 0a. Intercom reply capture (forwards reply back to requesting channel!)
  if (session.intercomReturn && now < session.intercomReturn.expiresAt) {
    const bridge = session.intercomReturn;
    session.intercomReturn = null;
    const responder = session.guild.members.cache.get(userId)?.displayName || 'Qualcuno';
    const srcSession = sessions.get(bridge.sourceVoiceChannelId);
    if (srcSession && !srcSession.destroyed) {
      const forwarded = `Risposta da ${session.voiceChannelName}, ${responder} dice: ${transcript.trim()}.`;
      deliverVoiceOrStealth(srcSession, forwarded, { forceVoice: true });
      if (srcSession.textChannel) {
        const embed = createBaseEmbed(settings.style, COLORS.info)
          .setTitle(`📡 Intercom — Risposta da ${truncate(session.voiceChannelName, 40)}`)
          .setDescription(`**${responder}:** ${truncate(transcript.trim(), 500)}`);
        await srcSession.textChannel.send({ embeds: [embed] }).catch(() => {});
      }
    }
    deliverVoiceOrStealth(session, 'Perfetto, riferisco subito!');
    return;
  }

  // 0b. Auto-stealth trigger: same user says "audio" >= 2 times within 20s
  const audioHits = (transcript.match(/\baudio\b/gi) ?? []).length;
  if (audioHits > 0) {
    const prev = (session.audioTriggerHits.get(userId) ?? []).filter((ts) => now - ts < 20_000);
    for (let i = 0; i < audioHits; i++) prev.push(now);
    session.audioTriggerHits.set(userId, prev);
    if (prev.length >= 2) {
      session.audioTriggerHits.delete(userId);
      session.stealthUntil = now + 5 * 60_000;
      stopSpeakingInChannel(session.voiceChannelId);
      console.log(`[voice:${session.voiceChannelName}] 🤫 Stealth attivata automaticamente ("audio" x2 da ${userId})`);
      if (session.textChannel) {
        await session.textChannel.send({
          content: '🤫 **Modalità stealth attiva (5 min):** ho sentito *"audio"* più volte. Per ora ti rispondo solo in chat (di\' *"Napoletano, torna a parlare"* per riattivare la voce).',
        }).catch(() => {});
      }
      return;
    }
  }

  // 0c. Active Quiz ROB RUN answer capture
  if (!parsed.matched && session.pendingQuiz && now < session.pendingQuiz.expiresAt) {
    const activeQuiz = session.pendingQuiz;
    if (isStopCommand(transcript) || isQuizGiveUp(transcript)) {
      session.pendingQuiz = null;
      const reveal = `La risposta corretta era: ${activeQuiz.question.a}.`;
      deliverVoiceOrStealth(session, reveal);
      return;
    }
    if (checkQuizAnswer(transcript, activeQuiz.question)) {
      session.pendingQuiz = null;
      const stats = session.db.addQuizScore(session.guildId, userId, 10, true);
      const winner = session.guild.members.cache.get(userId)?.displayName || 'Campione';
      const msg = `Esatto ${winner}! Risposta giusta: ${activeQuiz.question.a}. Hai fatto più 10 punti, totale ${stats?.score ?? 10}!`;
      deliverVoiceOrStealth(session, msg);
      if (session.textChannel) {
        const embed = createBaseEmbed(settings.style, COLORS.success)
          .setTitle('🏆 Quiz ROB RUN — Risposta Corretta!')
          .setDescription(`<@${userId}> ha indovinato (**${activeQuiz.question.a}**) → **+10 pt** (totale: **${stats?.score ?? 10}** pt).`);
        await session.textChannel.send({ embeds: [embed] }).catch(() => {});
      }
      return;
    }
  }

  const pending = session.pendingFollowUp.get(userId);
  const hasActivePending = Boolean(pending && now < pending.expiresAt);
  const followUpExpires = session.followUpUntil.get(userId) ?? 0;
  const inFollowUp = now < followUpExpires;

  // Bare STOP while speaking (no wakeword needed!) -> cut audio immediately
  if (isBusySpeaking && isStopCommand(transcript)) {
    session.followUpUntil.delete(userId);
    session.pendingFollowUp.delete(userId);
    stopSpeakingInChannel(session.voiceChannelId);
    console.log(`[voice:${session.voiceChannelName}] 🛑 Interrotto subito da ${userId} ("${transcript}")`);
    return;
  }

  let query = '';
  let skipVoiceActions = false;
  let reqEpoch = session.speechEpoch;
  let replyInNeapolitan = false;

  const logIfNeapolitan = (nap) => {
    if (nap?.isSure) {
      console.log(`[voice:${session.voiceChannelName}] 🌋 Napoletano rilevato con certezza (score=${nap.score}: ${nap.matches.join(', ')})`);
    }
  };

  const handlePendingEvaluation = async (evaluation, sourceText) => {
    if (isBusySpeaking) {
      stopSpeakingInChannel(session.voiceChannelId);
    }
    session.pendingFollowUp.delete(userId);
    session.followUpUntil.delete(userId);
    session.lastHandledAt.set(userId, now);
    reqEpoch = session.speechEpoch;
    session.lastActivity = transcript;

    if (evaluation.kind === 'negative') {
      const reply = replyInNeapolitan ? "Va buò uagliò, quann vuo'!" : 'Va bene, quando vuoi!';
      enqueueSpeech(session, reply);
      return { handled: true };
    }

    if (evaluation.kind === 'affirmative' && pending.mode === 'canned' && pending.speechText) {
      console.log(`[voice:${session.voiceChannelName}] ✅ Follow-up accettato: "${pending.title}"`);
      recordChannelTurn(session.sessionKey, `${pending.prompt} -> ${sourceText}`, pending.speechText);
      enqueueSpeech(session, pending.speechText);
      if (session.textChannel) {
        const embed = createBaseEmbed(settings.style, COLORS.success)
          .setTitle(`🎙️ [${truncate(session.voiceChannelName, 40)}] ${truncate(pending.title, 160)}`)
          .setDescription(truncate(pending.answerText, 3500));
        await session.textChannel.send({ embeds: [embed] }).catch(() => {});
      }
      return { handled: true };
    }

    query = evaluation.resolvedQuery || sourceText.trim();
    skipVoiceActions = true;
    console.log(`[voice:${session.voiceChannelName}] 🎯 Follow-up pertinente (${evaluation.kind}): "${query}"`);
    return { handled: false };
  };

  if (!parsed.matched && hasActivePending) {
    if (isStopCommand(transcript)) {
      session.followUpUntil.delete(userId);
      session.pendingFollowUp.delete(userId);
      stopSpeakingInChannel(session.voiceChannelId);
      console.log(`[voice:${session.voiceChannelName}] 🛑 Fermato da ${userId} ("${transcript}")`);
      return;
    }

    const evaluation = evaluateFollowUpReply(transcript, pending);
    if (!evaluation.pertinent) {
      console.log(`[voice:${session.voiceChannelName}] ⏭️ Follow-up ignorato (non pertinente da ${userId}): "${transcript}"`);
      return;
    }

    const followUpNap = detectNeapolitan(transcript);
    logIfNeapolitan(followUpNap);
    const wordCount = transcript.trim().split(/\s+/).filter(Boolean).length;
    replyInNeapolitan = followUpNap.isSure
      ? true
      : (wordCount <= 3 ? Boolean(pending.replyInNeapolitan) : false);

    const outcome = await handlePendingEvaluation(evaluation, transcript);
    if (outcome.handled) return;
  } else {
    if (parsed.matched) {
      query = parsed.query;
      console.log(`[voice:${session.voiceChannelName}] 🎯 Wakeword rilevata! Query: "${query}"`);
    } else if (!hasActivePending && inFollowUp) {
      query = transcript.trim();
      console.log(`[voice:${session.voiceChannelName}] 🎯 Follow-up diretto! Query: "${query}"`);
    } else {
      return;
    }

    if (isStopCommand(query)) {
      session.followUpUntil.delete(userId);
      session.pendingFollowUp.delete(userId);
      stopSpeakingInChannel(session.voiceChannelId);
      console.log(`[voice:${session.voiceChannelName}] 🛑 Fermato da ${userId} ("${query}")`);
      return;
    }

    // Detect Neapolitan ONLY on the spoken query (never on the wakeword "Napoletano" itself!)
    const napDetect = detectNeapolitan(query);
    logIfNeapolitan(napDetect);
    replyInNeapolitan = napDetect.isSure;

    // Bypass query.length < 3 for "Napoletano sì" / "Napoletano no" when a follow-up question is active
    if (parsed.matched && hasActivePending && query && (isAffirmativeReply(query) || isNegativeReply(query))) {
      const evaluation = evaluateFollowUpReply(query, pending);
      if (evaluation.pertinent) {
        const wordCount = query.trim().split(/\s+/).filter(Boolean).length;
        if (!napDetect.isSure && wordCount <= 3) {
          replyInNeapolitan = Boolean(pending.replyInNeapolitan);
        }
        const outcome = await handlePendingEvaluation(evaluation, query);
        if (outcome.handled) return;
      }
    } else {
      // True barge-in: if user invokes wakeword while bot is talking, cut current speech immediately
      // and bypass trigger cooldown so interruptions are always instant.
      if (isBusySpeaking && parsed.matched) {
        stopSpeakingInChannel(session.voiceChannelId);
        console.log(`[voice:${session.voiceChannelName}] ⚡ Barge-in da ${userId}: audio interrotto per nuova richiesta`);
      } else {
        const lastAt = session.lastHandledAt.get(userId) ?? 0;
        if (now - lastAt < TRIGGER_COOLDOWN_MS) return;
      }
      session.lastHandledAt.set(userId, now);
      reqEpoch = session.speechEpoch;

      if (!query || query.length < 3) {
        session.followUpUntil.set(userId, now + SPEAKING_FOLLOW_UP_GRACE_MS);
        const ackEpoch = reqEpoch;
        enqueueSpeech(session, 'Dimmi pure.', null, () => {
          if (!session.destroyed && session.speechEpoch === ackEpoch) {
            session.followUpUntil.set(userId, Date.now() + FOLLOW_UP_WINDOW_MS);
          }
        });
        return;
      }

      session.followUpUntil.delete(userId);
      session.lastActivity = transcript;
    }
  }

  // Check Discord voice actions first (roles, move members, deliver spoken message to another channel)
  if (!skipVoiceActions) {
    const voiceAction = parseVoiceAction(query);
    if (voiceAction) {
      session.pendingFollowUp.delete(userId);
      console.log(`[voice:${session.voiceChannelName}] 🛠️ Azione vocale: ${voiceAction.type}`, voiceAction);
      try {
        // Always execute Discord actions (move/roles) via the primary bot so only Napoletano base needs extra permissions
        const actionGuild = getPrimaryGuild(session.guildId) ?? session.guild;
        const callerMember =
          actionGuild.members.cache.get(userId) ??
          await actionGuild.members.fetch(userId);
        const outcome = await executeVoiceAction(voiceAction, {
          guild: actionGuild,
          callerMember,
          currentVoiceChannelId: session.voiceChannelId,
          textChannel: session.textChannel,
          db: session.db,
          config: session.config,
          deliverVoiceMessageFn: deliverVoiceMessage,
          broadcastVoiceFn: broadcastInGuildVoice,
          startIntercomFn: startIntercomBridge,
          replyInNeapolitan,
        });

        if (outcome.setStealth === true) {
          session.stealthUntil = Date.now() + 10 * 60_000;
          stopSpeakingInChannel(session.voiceChannelId);
        } else if (outcome.setStealth === false) {
          session.stealthUntil = 0;
        }

        if (outcome.startQuiz) {
          session.pendingQuiz = {
            question: outcome.startQuiz,
            expiresAt: Date.now() + 60_000,
          };
        }

        if (!outcome.stealthOnly) {
          deliverVoiceOrStealth(session, outcome.message, {
            voiceName: outcome.voiceNameOverride || null,
            forceVoice: Boolean(outcome.forceVoice),
          });
        }
        if (session.textChannel) {
          const embed = createBaseEmbed(settings.style, outcome.ok ? COLORS.success : COLORS.war)
            .setTitle(`🛠️ ${outcome.title}`)
            .setDescription(outcome.message)
            .addFields({ name: 'Comando vocale', value: `<@${userId}>: "${truncate(query, 240)}"`, inline: false });
          await session.textChannel.send({ embeds: [embed] }).catch(() => {});
        }
      } catch (err) {
        console.error(`[voice:${session.voiceChannelName}] ⚠️ Errore azione vocale:`, err);
        enqueueSpeech(session, 'Scusa, non sono riuscito a eseguire questo comando.');
      }
      return;
    }

    // Never send malformed server commands ("sposta ...", "dai ruolo ...", "dici a ...") to web search!
    if (looksLikeVoiceAction(query)) {
      session.pendingFollowUp.delete(userId);
      console.log(`[voice:${session.voiceChannelName}] ⚠️ Comando vocale non riconosciuto completamente (bloccata ricerca web): "${query}"`);
      enqueueSpeech(session, 'Non ho capito bene il comando. Ripetimi il nome e il canale più chiaro.');
      return;
    }

    // Clear stale pending follow-up if user asks a completely new wakeword command
    session.pendingFollowUp.delete(userId);
  }

  try {
    const result = await answerQuestion(query, {
      db: session.db,
      config: session.config,
      guildId: session.guildId,
      sessionKey: session.sessionKey,
      replyInNeapolitan,
    });

    // Drop superseded answer if the user interrupted again while we were fetching it
    if (session.destroyed || session.speechEpoch !== reqEpoch) {
      console.log(`[voice:${session.voiceChannelName}] ⏭️ Risposta scartata (interrotta da nuova richiesta)`);
      return;
    }

    if (result.followUp) {
      const contextTokens = buildFollowUpContextTokens([
        query,
        result.title,
        result.speechText,
        result.followUp.prompt,
      ]);
      const graceExpires = Date.now() + SPEAKING_FOLLOW_UP_GRACE_MS;
      session.pendingFollowUp.set(userId, {
        ...result.followUp,
        mode: result.followUp.mode || (result.followUp.speechText ? 'canned' : 'open'),
        topicQuery: result.followUp.topicQuery || query,
        contextTokens,
        replyInNeapolitan: Boolean(result.replyInNeapolitan ?? replyInNeapolitan),
        epoch: reqEpoch,
        expiresAt: graceExpires,
      });
      session.followUpUntil.set(userId, graceExpires);

      deliverVoiceOrStealth(session, result.speechText, {
        onDone: () => {
          const active = session.pendingFollowUp.get(userId);
          if (active && active.epoch === reqEpoch && !session.destroyed && session.speechEpoch === reqEpoch) {
            const postSpeechExpires = Date.now() + FOLLOW_UP_WINDOW_MS;
            active.expiresAt = postSpeechExpires;
            session.followUpUntil.set(userId, postSpeechExpires);
            console.log(`[voice:${session.voiceChannelName}] 👂 In attesa risposta follow-up da ${userId} per 25s (senza wakeword): "${active.prompt}"`);
          }
        },
      });
    } else {
      deliverVoiceOrStealth(session, result.speechText);
    }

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
    console.log(`[voice:${session.voiceChannelName}] 🔊 Speaking START da ${member?.user?.username || userId}`);

    const opusStream = connection.receiver.subscribe(userId, {
      end: {
        behavior: EndBehaviorType.AfterSilence,
        duration: 380,
      },
    });

    let decoder;
    try {
      decoder = new OpusScript(48000, 2, OpusScript.Application.AUDIO);
    } catch (err) {
      console.error(`[voice:${session.voiceChannelName}] ⚠️ Errore init OpusScript:`, err.message);
      opusStream.destroy();
      session.activeUsers.delete(userId);
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let decodedPackets = 0;
    let skippedPackets = 0;
    let finished = false;

    const finalize = (err) => {
      if (err) {
        console.warn(`[voice:${session.voiceChannelName}] ⚠️ Errore stream Opus (${userId}):`, err.message ?? err);
      }
      if (finished) return;
      finished = true;
      session.activeUsers.delete(userId);
      try {
        decoder.delete();
      } catch {
        // ignore
      }
      try {
        opusStream.destroy();
      } catch {
        // ignore
      }
      if (skippedPackets > 0) {
        console.log(`[voice:${session.voiceChannelName}] 📦 Pacchetti Opus: ${decodedPackets} ok, ${skippedPackets} scartati`);
      }
      if (totalBytes > 0) {
        void processUserAudio(session, userId, Buffer.concat(chunks));
      } else {
        console.log(`[voice:${session.voiceChannelName}] ⏭️ Nessun frame audio valido ricevuto da ${userId}`);
      }
    };

    opusStream.on('data', (packet) => {
      if (finished || session.destroyed) return;
      if (!packet || packet.length === 0) return;
      // Ignore Discord DTX silence frames (<= 3 bytes)
      if (packet.length <= 3) return;
      try {
        const pcm = decoder.decode(packet);
        if (pcm && pcm.length > 0) {
          decodedPackets += 1;
          if (totalBytes + pcm.length > MAX_PCM_BYTES) {
            finalize();
            return;
          }
          chunks.push(Buffer.from(pcm));
          totalBytes += pcm.length;
        }
      } catch {
        // Skip single corrupt/DAVE-transition packet without breaking the stream!
        skippedPackets += 1;
      }
    });

    opusStream.on('error', (err) => finalize(err));
    opusStream.on('end', () => finalize());
    opusStream.on('close', () => finalize());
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
  silentJoin = false,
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
    pendingFollowUp: new Map(),
    lastHandledAt: new Map(),
    audioTriggerHits: new Map(),
    stealthUntil: 0,
    intercomReturn: null,
    pendingQuiz: null,
    ttsQueue: [],
    speakingNow: false,
    speechEpoch: 0,
    currentResource: null,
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
  warmUpLocalStt(config);

  const settings = db.getGuildSettings(guildId);
  const style = getStyle(settings.style);
  if (!silentJoin) {
    const channelObj = workerGuild.channels.cache.get(voiceChannelId);
    const humanIds = channelObj?.members
      ? [...channelObj.members.values()].filter((m) => !m?.user?.bot).map((m) => m.id)
      : [];
    const seenMap = db.getVoiceSeenUsers(guildId, humanIds);
    const lastPhrase = lastGreetingByGuild.get(guildId) ?? null;
    const greeting = pickJoinGreeting({
      styleName: style.id,
      humanIds,
      seenMap,
      lastPhrase,
    });

    if (greeting) {
      lastGreetingByGuild.set(guildId, greeting);
      db.markVoiceUsersGreeted(guildId, humanIds);
      console.log(`[voice:${voiceChannelName}] 💬 Saluto ingresso (${humanIds.length} presenti): "${greeting}"`);
      enqueueSpeech(session, greeting);
    } else {
      console.log(`[voice:${voiceChannelName}] 🤫 Ingresso silenzioso (utenti già salutati negli ultimi 2 minuti).`);
    }
  }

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
  session.speechEpoch += 1;
  session.ttsQueue.length = 0;
  try {
    session.currentResource?.metadata?.kill?.();
    session.currentResource = null;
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

export async function deliverVoiceMessage({
  guildId,
  targetVoiceChannelId,
  targetVoiceChannelName,
  text,
  db,
  config,
}) {
  // If a bot is already in the target voice channel, speak directly in that channel!
  const existing = sessions.get(targetVoiceChannelId);
  if (existing && existing.guildId === guildId && !existing.destroyed) {
    enqueueSpeech(existing, text);
    return { delivered: true, joinedTemp: false };
  }

  // Otherwise temporarily join with a free worker silently, deliver the message, then release if auto_voice is off
  const info = await joinGuildVoice({
    guildId,
    voiceChannelId: targetVoiceChannelId,
    voiceChannelName: targetVoiceChannelName,
    textChannel: null,
    db,
    config,
    moveIfBusy: false,
    silentJoin: true,
  });

  const session = sessions.get(targetVoiceChannelId);
  if (!session) {
    return { delivered: false, joinedTemp: false };
  }

  enqueueSpeech(session, text);

  const settings = db.getGuildSettings(guildId);
  const autoEnabled = settings.auto_voice !== 0;
  if (!autoEnabled) {
    // Wait until queued TTS finishes playing (max 15s), then leave cleanly
    const start = Date.now();
    while (!session.destroyed && (session.speakingNow || session.ttsQueue.length > 0) && Date.now() - start < 15_000) {
      await new Promise((r) => setTimeout(r, 300));
    }
    destroySession(targetVoiceChannelId);
  }

  return { delivered: true, joinedTemp: !info.alreadyActive };
}

export function broadcastInGuildVoice({ guildId, text, excludeChannelId = null, forceVoice = false }) {
  const guildSessions = getGuildSessions(guildId).filter((s) => s.voiceChannelId !== excludeChannelId);
  let delivered = 0;
  for (const s of guildSessions) {
    if (deliverVoiceOrStealth(s, text, { forceVoice })) {
      delivered += 1;
    }
  }
  return delivered;
}

export function speakToUserInGuild({ guildId, userId, text }) {
  for (const s of getGuildSessions(guildId)) {
    const ch = s.guild.channels.cache.get(s.voiceChannelId);
    if (ch?.members?.has?.(userId)) {
      return deliverVoiceOrStealth(s, text);
    }
  }
  return false;
}

export async function startIntercomBridge({
  guildId,
  sourceVoiceChannelId,
  targetVoiceChannelId,
  targetVoiceChannelName,
  senderName,
  questionText,
  db,
  config,
}) {
  let targetSession = sessions.get(targetVoiceChannelId);
  if (!targetSession || targetSession.guildId !== guildId || targetSession.destroyed) {
    await joinGuildVoice({
      guildId,
      voiceChannelId: targetVoiceChannelId,
      voiceChannelName: targetVoiceChannelName,
      textChannel: null,
      db,
      config,
      moveIfBusy: false,
      silentJoin: true,
    });
    targetSession = sessions.get(targetVoiceChannelId);
  }
  if (!targetSession) {
    throw new Error('Impossibile collegare il canale target per l\'intercom.');
  }

  const prompt = `Intercom da ${senderName}: ${questionText}? Rispondete pure tra poco.`;
  targetSession.intercomReturn = {
    sourceVoiceChannelId,
    expiresAt: Date.now() + SPEAKING_FOLLOW_UP_GRACE_MS,
  };
  enqueueSpeech(targetSession, prompt, null, () => {
    if (targetSession.intercomReturn?.sourceVoiceChannelId === sourceVoiceChannelId) {
      targetSession.intercomReturn.expiresAt = Date.now() + 18_000;
    }
  });
  return { ok: true };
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
