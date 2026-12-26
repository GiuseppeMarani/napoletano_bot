import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { calculateJailTime, calculateRaid, formatDuration } from '../src/services/raidCalculator.js';
import { getBusinessSitDownStatus, getNextDistrictSitDown, getNextWipe } from '../src/services/scheduleService.js';
import { stripSteamMarkup } from '../src/services/steamService.js';
import { extractWakewordCommand, isAffirmativeReply, isNegativeReply, isStopCommand } from '../src/services/wakeword.js';
import { buildWhisperPrompt, computePcmRms, getActiveSttProvider, isNoiseTranscript, MIN_SPEECH_RMS, pcm48kStereoToFloat32_16kMono, pcm48kStereoToWav16kMono } from '../src/services/sttService.js';
import { DEFAULT_TTS_VOICE, ITALIAN_VOICES, splitTtsChunks } from '../src/services/ttsService.js';
import { clearChannelSession, getChannelContext, recordChannelTurn } from '../src/services/channelSessionStore.js';
import { countHumanMembers, shouldAutoJoinChannel } from '../src/services/voiceAutoManager.js';
import { pickFreeWorker } from '../src/services/voiceService.js';
import { FIRST_TIME_GREETINGS, pickJoinGreeting, RECENT_GREET_COOLDOWN_MS, RETURNING_GREETINGS } from '../src/services/voiceGreetings.js';
import { findBestMember, findBestVoiceChannel, findRelativeVoiceChannel, scoreFuzzyMatch } from '../src/services/discordFuzzy.js';
import { executeVoiceAction, formatAnnouncementSpeech, getVoiceActionRetryHint, isClanLeader, normalizeVoiceCommand, parseVoiceAction, looksLikeVoiceAction, transformMessageForRecipient } from '../src/services/voiceActions.js';
import { parseWorkerTokens } from '../src/config.js';
import { ChannelType } from 'discord.js';
import { CANNOT_ANSWER_REPLY, crossReferenceFindings, detectItemFollowUp, extractSitemapUrls, extractTrailingQuestion, formatStepsForSpeech, isAllowedLanguageUrl, normalizeUncertainSourceReply, stripHtml, UNTRUSTED_SOURCES_REPLY, verifyKefirRobRunSource } from '../src/services/researchService.js';
import { buildFollowUpContextTokens, buildQueryFromFollowUpPrompt, evaluateFollowUpReply } from '../src/services/followUpMatcher.js';
import { detectNeapolitan, normalizeNeapolitanToItalian } from '../src/services/neapolitanService.js';
import { isRobRunGameQuery, matchLocalKnowledge, normalizeItalianGamingSlang } from '../src/services/knowledgeEngine.js';
import { evaluateSpokenMath, resolveSpokenTimezone } from '../src/services/calcAndTimeService.js';
import { diffItemStats, parseRobRunItemStats } from '../src/services/monitorService.js';
import { checkQuizAnswer, isQuizGiveUp, pickQuizQuestion } from '../src/services/quizService.js';
import { parseSpokenReminder } from '../src/services/reminderParser.js';
import { resolveTargetLanguage } from '../src/services/translateService.js';
import { normalizeItalianNumbers, parseItalianNumberToken } from '../src/services/italianNumbers.js';
import { hasPotentialActionSignal, validateRoutedAction } from '../src/services/intentRouter.js';
import { evaluateRaidRoi } from '../src/services/raidRoiService.js';
import { analyzeEnemyIntel, recordEnemySighting } from '../src/services/enemyIntelService.js';
import { renderTacticalMapPng } from '../src/services/tacticalMapService.js';
import { parseVisionJson } from '../src/services/visionScannerService.js';
import { extractGameInviteId, formatInviteIdForSpeech } from '../src/services/gameIdService.js';
import { inviteMissingMembersToWhatsapp } from '../src/services/whatsappService.js';
import { createDatabase } from '../src/db/database.js';
import { commands } from '../src/commands/index.js';

test('raidCalculator: unfused Small House matches exact game math', () => {
  const res = calculateRaid({ buildingId: 'small_house' });
  assert.equal(res.hackable, true);
  assert.equal(res.totalDefense, 15);
  assert.equal(res.decoders.uncommon.count, 15);
  assert.equal(res.decoders.uncommon.seconds, 180);
  assert.equal(res.decoders.uncommon.duration, '3m 00s');
  assert.equal(res.decoders.epic.count, 5);
  assert.equal(res.decoders.epic.duration, '1m 00s');
  assert.equal(res.decoders.legendary.count, 3);
  assert.equal(res.decoders.legendary.duration, '36s');
});

test('raidCalculator: maxed Small House (all Legendary fuses)', () => {
  const res = calculateRaid({ buildingId: 'small_house', preset: 'max_legendary' });
  assert.equal(res.totalDefense, 150);
  assert.equal(res.fuses.legendary, 27);
  assert.equal(res.decoders.epic.count, 50);
  assert.equal(res.decoders.legendary.count, 30);
  assert.equal(res.decoders.legendary.seconds, 360);
  assert.equal(res.decoders.legendary.duration, '6m 00s');
});

test('raidCalculator: maxed Mansion (all Legendary fuses)', () => {
  const res = calculateRaid({ buildingId: 'mansion', preset: 'max_legendary' });
  assert.equal(res.totalDefense, 240);
  assert.equal(res.decoders.epic.count, 80);
  assert.equal(res.decoders.epic.seconds, 960);
  assert.equal(res.decoders.epic.duration, '16m 00s');
});

test('raidCalculator: Exotic fuse (+20), ceiling rounding, Farm Fence, and overflow guard', () => {
  const exoticRes = calculateRaid({ buildingId: 'chem_lab', exotic: 1 });
  assert.equal(exoticRes.totalDefense, 23);
  assert.equal(exoticRes.decoders.epic.count, 8);
  assert.equal(exoticRes.decoders.legendary.count, 5);

  const farm = calculateRaid({ buildingId: 'farm_fence' });
  assert.equal(farm.hackable, false);

  assert.throws(
    () => calculateRaid({ buildingId: 'mesh_fence', uncommon: 4 }),
    /Troppi fusibili/,
  );

  assert.equal(formatDuration(45), '45s');
  assert.equal(formatDuration(125), '2m 05s');
});

test('calculateJailTime: calculates years and enforces 40-year cap', () => {
  const normal = calculateJailTime(2_200_000);
  assert.equal(normal.rawYears, 4);
  assert.equal(normal.cappedYears, 4);
  assert.equal(normal.isCapped, false);
  assert.equal(normal.nextYearMissing, 300_000);

  const capped = calculateJailTime(25_000_000);
  assert.equal(capped.rawYears, 50);
  assert.equal(capped.cappedYears, 40);
  assert.equal(capped.isCapped, true);
});

test('scheduleService: Business Sit-Down active, inactive, and wraparound windows', () => {
  const active = getBusinessSitDownStatus(new Date('2026-01-10T01:30:00Z'));
  assert.equal(active.isActive, true);
  assert.equal(active.activeEnd.toISOString(), '2026-01-10T03:30:00.000Z');
  assert.equal(active.nextStart.toISOString(), '2026-01-10T05:00:00.000Z');

  const inactive = getBusinessSitDownStatus(new Date('2026-01-10T04:00:00Z'));
  assert.equal(inactive.isActive, false);
  assert.equal(inactive.nextStart.toISOString(), '2026-01-10T05:00:00.000Z');

  const late = getBusinessSitDownStatus(new Date('2026-01-10T23:00:00Z'));
  assert.equal(late.isActive, true);
  assert.equal(late.activeStart.toISOString(), '2026-01-10T21:00:00.000Z');
  assert.equal(late.nextStart.toISOString(), '2026-01-11T01:00:00.000Z');
});

test('scheduleService: District Sit-Down (EU/NA) and weekly Wipe', () => {
  const now = new Date('2026-01-06T10:00:00Z');
  const eu = getNextDistrictSitDown('EU', now);
  assert.equal(eu.date.toISOString(), '2026-01-07T07:00:00.000Z');

  const na = getNextDistrictSitDown('NA', now);
  assert.equal(na.date.toISOString(), '2026-01-06T15:00:00.000Z');

  const wipeSameDay = getNextWipe(2, 17, 0, now);
  assert.equal(wipeSameDay.date.toISOString(), '2026-01-06T17:00:00.000Z');

  const wipeNextWeek = getNextWipe(2, 9, 0, now);
  assert.equal(wipeNextWeek.date.toISOString(), '2026-01-13T09:00:00.000Z');

  assert.equal(getNextWipe(null, null, 0, now), null);
});

test('steamService: stripSteamMarkup removes BBCode, images, HTML and truncates', () => {
  const raw = '[img]https://cdn.example.com/a.png[/img][b]Patch 1.2[/b] <br/>[url=https://example.com]Dettagli[/url] [*]Fix bug [*]New car';
  const cleaned = stripSteamMarkup(raw, 200);
  assert.equal(cleaned.includes('[img]'), false);
  assert.equal(cleaned.includes('[b]'), false);
  assert.equal(cleaned.includes('<br/>'), false);
  assert.equal(cleaned.includes('Patch 1.2'), true);
  assert.equal(cleaned.includes('Dettagli'), true);
  assert.equal(cleaned.includes('• Fix bug'), true);

  const long = stripSteamMarkup('a'.repeat(500), 40);
  assert.equal(long.length, 40);
  assert.equal(long.endsWith('…'), true);
});

test('wakeword: matches "Napoletano" variants and extracts spoken command', () => {
  const exact = extractWakewordCommand('Napoletano, quanti decoder servono per una mansion?');
  assert.equal(exact.matched, true);
  assert.equal(exact.query, 'quanti decoder servono per una mansion');

  const prefixed = extractWakewordCommand('Ehi Napoletano dimmi il timer del wipe');
  assert.equal(prefixed.matched, true);
  assert.equal(prefixed.query, 'dimmi il timer del wipe');

  const variant = extractWakewordCommand('bro napulitano come si rapina la banca');
  assert.equal(variant.matched, true);
  assert.equal(variant.query, 'come si rapina la banca');

  const tinyVariant = extractWakewordCommand("Un'apolitano. Come stai?");
  assert.equal(tinyVariant.matched, true);
  assert.equal(tinyVariant.query, 'come stai');

  const splitWhisper = extractWakewordCommand('Napoli da no come stai.');
  assert.equal(splitWhisper.matched, true);
  assert.equal(splitWhisper.query, 'come stai');

  const napoliTano = extractWakewordCommand('Napoli tano quanti decoder per una mansion');
  assert.equal(napoliTano.matched, true);
  assert.equal(napoliTano.query, 'quanti decoder per una mansion');

  const noFalsePositive = extractWakewordCommand('Forza Napoli sempre!');
  assert.equal(noFalsePositive.matched, false);

  const onlyWake = extractWakewordCommand('Napoletano!');
  assert.equal(onlyWake.matched, true);
  assert.equal(onlyWake.query, '');

  const noMatch = extractWakewordCommand('ragazzi andiamo al ponte che ci sparano');
  assert.equal(noMatch.matched, false);
});

test('sttService: pcm48kStereoToWav16kMono writes valid 16kHz mono RIFF/WAVE', () => {
  // 48000 frames * 4 bytes = 1 second of 48kHz stereo S16LE
  const pcm = Buffer.alloc(48000 * 4);
  const wav = pcm48kStereoToWav16kMono(pcm);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt16LE(22), 1); // mono
  assert.equal(wav.readUInt32LE(24), 16000); // 16kHz
  assert.equal(wav.readUInt16LE(34), 16); // 16-bit
  assert.equal(wav.length, 44 + 16000 * 2);
});

test('ttsService: splitTtsChunks keeps chunks under maxLen and voice catalog is valid', () => {
  const longText = 'Parola '.repeat(80);
  const chunks = splitTtsChunks(longText, 180);
  assert.ok(chunks.length >= 2);
  for (const ch of chunks) {
    assert.ok(ch.length <= 180);
  }
  assert.ok(ITALIAN_VOICES[DEFAULT_TTS_VOICE]);
  assert.ok(Object.keys(ITALIAN_VOICES).length >= 4);
});

test('wakeword stop commands and STT noise gate / hallucination filters work', () => {
  assert.equal(isStopCommand('stop'), true);
  assert.equal(isStopCommand('STOP!'), true);
  assert.equal(isStopCommand('fermati'), true);
  assert.equal(isStopCommand('basta così'), true);
  assert.equal(isStopCommand('zitto'), true);
  assert.equal(isStopCommand('quanti decoder servono'), false);

  const silentPcm = Buffer.alloc(48000 * 2);
  assert.equal(computePcmRms(silentPcm), 0);

  const loudPcm = Buffer.alloc(4000);
  for (let i = 0; i < 2000; i++) loudPcm.writeInt16LE(1500, i * 2);
  assert.ok(computePcmRms(loudPcm) > MIN_SPEECH_RMS);

  assert.equal(isNoiseTranscript(''), true);
  assert.equal(isNoiseTranscript('Sottotitoli creati dalla comunità Amara.org'), true);
  assert.equal(isNoiseTranscript('Grazie per la visione!'), true);
  assert.equal(isNoiseTranscript('[Musica]'), true);
  assert.equal(isNoiseTranscript('Napoletano quanti decoder servono'), false);

  // Local Whisper fallback (0 API keys required)
  assert.equal(getActiveSttProvider({ sttProvider: 'auto' }), 'local');
  assert.equal(getActiveSttProvider({ sttProvider: 'local', groqApiKey: 'gsk_123' }), 'local');
  assert.equal(getActiveSttProvider({ sttProvider: 'auto', groqApiKey: 'gsk_123' }), 'groq');

  // Float32 16kHz mono downsampling (+150ms silence padding each side, peak normalized to 0.85)
  const f32 = pcm48kStereoToFloat32_16kMono(Buffer.alloc(48000 * 4));
  assert.equal(f32.length, 16000 + 4800);
  const loud48k = Buffer.alloc(4800 * 4);
  for (let i = 0; i < 4800 * 2; i++) loud48k.writeInt16LE(16384, i * 2);
  const loudF32 = pcm48kStereoToFloat32_16kMono(loud48k);
  assert.equal(loudF32.length, 1600 + 4800);
  assert.equal(loudF32[0], 0); // leading padding
  assert.ok(Math.abs(loudF32[2400] - 0.85) < 0.01); // peak normalized
});

test('researchService: sitemap parsing, HTML stripping, and 2-3 site cross-referencing', () => {
  const urls = extractSitemapUrls('<urlset><url><loc>https://robrun.info/bank/</loc></url><url><loc>https://robrun.info/heli/</loc></url></urlset>');
  assert.deepEqual(urls, ['https://robrun.info/bank/', 'https://robrun.info/heli/']);

  const text = stripHtml('<script>bad()</script><h1>Bank Guide</h1><p>Use drill &amp; keycard.</p>');
  assert.equal(text.includes('bad()'), false);
  assert.equal(text.includes('drill & keycard'), true);

  const high = crossReferenceFindings('bank drill', [
    { domain: 'robrun.info', title: 'Bank Heist', url: 'https://robrun.info/bank', snippet: 'The bank vault requires a drill and keycard.', score: 6 },
    { domain: 'igamemag.com', title: 'Looty Bay Bank Guide', url: 'https://igamemag.com/bank', snippet: 'To open the bank vault bring a drill and bank ID.', score: 5 },
    { domain: 'robrundatabase.com', title: 'Bank Vault', url: 'https://robrundatabase.com/bank', snippet: 'Bring a drill for the bank vault boxes.', score: 4 },
  ]);
  assert.equal(high.confidence, 'alta');
  assert.equal(high.sources.length, 3);
  assert.ok(high.sharedTerms.includes('bank') || high.sharedTerms.includes('drill'));

  const medium = crossReferenceFindings('yacht', [
    { domain: 'robrun.info', title: 'Yacht', url: 'https://robrun.info/yacht', snippet: 'Luxury yacht info.', score: 3 },
  ]);
  assert.equal(medium.confidence, 'media');

  const low = crossReferenceFindings('xyz123', []);
  assert.equal(low.confidence, 'bassa');
  assert.equal(low.summary, CANNOT_ANSWER_REPLY);
  assert.equal(CANNOT_ANSWER_REPLY, 'Non posso bro.');
  assert.equal(
    normalizeUncertainSourceReply('Le fonti fornite non contengono informazioni su questa domanda.'),
    UNTRUSTED_SOURCES_REPLY,
  );
  assert.equal(UNTRUSTED_SOURCES_REPLY, 'Non mi fido delle fonti che ho fratè.');
  assert.equal(
    normalizeUncertainSourceReply('Il Decoder si trova nei negozi e nei raid.'),
    'Il Decoder si trova nei negozi e nei raid.',
  );
});

test('knowledgeEngine: answers known local topics immediately', () => {
  const raidAns = matchLocalKnowledge('quanti decoder per una mansion full legendary?');
  assert.ok(raidAns);
  assert.equal(raidAns.sourceType, 'local');
  assert.equal(raidAns.confidence, 'alta');
  assert.ok(raidAns.answerText.includes('240'));

  const policeAns = matchLocalKnowledge('come funziona la tangente della polizia?');
  assert.ok(policeAns);
  assert.equal(policeAns.sourceType, 'local');

  const mancionAns = matchLocalKnowledge('quanti decoder per una mancion full legendary?');
  assert.ok(mancionAns);
  assert.ok(mancionAns.answerText.includes('240'));

  const chitchat = matchLocalKnowledge('come stai?');
  assert.ok(chitchat);
  assert.equal(chitchat.sourceType, 'local');
  assert.ok(chitchat.speechText.length > 5);

  const forzaNapoli = matchLocalKnowledge('forza napoli');
  assert.ok(forzaNapoli);
  assert.ok(forzaNapoli.speechText.toLowerCase().includes('napoli'));

  const ora = matchLocalKnowledge('che ore sono?');
  assert.ok(ora);
  assert.match(ora.speechText, /\d{2}:\d{2}/);

  const soldi = matchLocalKnowledge('come faccio soldi veloci?');
  assert.ok(soldi);
  assert.ok(soldi.speechText.toLowerCase().includes('laundering'));

  const doveBanca = matchLocalKnowledge('dove si trova la banca?');
  assert.ok(doveBanca);
  assert.ok(doveBanca.speechText.toLowerCase().includes('downtown'));

  assert.equal(MIN_SPEECH_RMS, 90);

  // Italian gaming slang normalization & instant step-by-step answers + follow-ups
  assert.ok(normalizeItalianGamingSlang('ci stanno acherando la base').includes('hackerare raid'));
  assert.ok(normalizeItalianGamingSlang('uno bottato ci ha ucciso').includes('cheater bottato'));
  assert.ok(normalizeItalianGamingSlang('voglio raidare una villa maxata').includes('full legendary'));
  assert.ok(normalizeItalianGamingSlang('scappo dagli sbirri').includes('polizia'));

  const bottatoAns = matchLocalKnowledge('uno bottato ci ha ucciso');
  assert.ok(bottatoAns);
  assert.ok(bottatoAns.speechText.includes('Primo:'));
  assert.ok(bottatoAns.followUp?.prompt);

  const hackerAns = matchLocalKnowledge('ci stanno acherando la base');
  assert.ok(hackerAns);
  assert.ok(hackerAns.speechText.includes('Primo:'));
  assert.ok(hackerAns.followUp?.prompt);

  const raidSlang = matchLocalKnowledge('voglio raidare una mansion maxata');
  assert.ok(raidSlang);
  assert.ok(raidSlang.answerText.includes('240'));
  assert.ok(raidSlang.followUp?.prompt);

  // Follow-up helpers & spoken step formatting
  assert.equal(isAffirmativeReply('sì'), true);
  assert.equal(isAffirmativeReply('dimmi come si prende'), true);
  assert.equal(isNegativeReply('no grazie'), true);
  assert.equal(isAffirmativeReply('quanti decoder servono'), false);

  const stepSpeech = formatStepsForSpeech(
    'robrun.info: Serve un trapano. Poi entra nel caveau.',
    'Vuoi sapere come ottenere il trapano?',
  );
  assert.equal(stepSpeech.includes('robrun.info'), false);
  assert.ok(stepSpeech.includes('Primo:'));
  assert.ok(stepSpeech.includes('Secondo:'));
  assert.ok(stepSpeech.endsWith('Vuoi sapere come ottenere il trapano?'));

  const followUpItem = detectItemFollowUp('You need a Drill and Bank ID Card');
  assert.ok(followUpItem);
  assert.ok(followUpItem.prompt.toLowerCase().includes('trapano'));

  const unknown = matchLocalKnowledge('quanto costa lo yacht d oro di Natale 2027');
  assert.equal(unknown, null);
});

test('database: full SQLite CRUD lifecycle in memory', () => {
  const db = createDatabase(':memory:');
  try {
    const defaults = db.getGuildSettings('g1');
    assert.equal(defaults.style, 'napoletano');
    assert.equal(defaults.region, 'EU');
    assert.equal(defaults.tts_voice, DEFAULT_TTS_VOICE);
    assert.equal(defaults.auto_voice, 1);
    assert.equal(defaults.join_greeting, 0);

    const updated = db.upsertGuildSettings('g1', {
      style: 'serio',
      server_name: 'EU-07',
      wipe_weekday: 2,
      wipe_hour_utc: 17,
      alerts_channel_id: 'ch1',
      tts_voice: 'it-IT-DiegoNeural',
      auto_voice: 0,
      join_greeting: 1,
    });
    assert.equal(updated.style, 'serio');
    assert.equal(updated.server_name, 'EU-07');
    assert.equal(updated.tts_voice, 'it-IT-DiegoNeural');
    assert.equal(updated.auto_voice, 0);
    assert.equal(updated.join_greeting, 1);
    assert.equal(db.listConfiguredGuilds().length, 1);

    db.upsertMember({ guildId: 'g1', userId: 'u1', ign: 'Gennaro', rank: 'Leader', jailYears: 120, district: 'Highlands' });
    db.upsertMember({ guildId: 'g1', userId: 'u2', ign: 'Ciro', rank: 'Fighter', jailYears: 45, district: 'Fallrock' });
    const roster = db.listMembers('g1');
    assert.equal(roster.length, 2);
    assert.equal(roster[0].ign, 'Gennaro');
    assert.equal(db.listMembers('g1', 'Fighter').length, 1);
    assert.equal(db.removeMember('g1', 'u2'), true);
    assert.equal(db.listMembers('g1').length, 1);

    const sos = db.createSosAlert({ guildId: 'g1', channelId: 'ch1', authorId: 'u1', district: 'Highlands', plot: 'Plot 12' });
    assert.equal(sos.status, 'active');
    const joinedSos = db.toggleSosResponder(sos.id, 'u2');
    assert.equal(joinedSos.action, 'added');
    assert.deepEqual(joinedSos.alert.responders, ['u2']);
    const removedSos = db.toggleSosResponder(sos.id, 'u2');
    assert.equal(removedSos.action, 'removed');
    const resolvedSos = db.resolveSosAlert(sos.id, 'u1');
    assert.equal(resolvedSos.alert.status, 'resolved');
    assert.equal(db.toggleSosResponder(sos.id, 'u3').action, 'closed');

    const ev = db.createEvent({
      guildId: 'g1',
      channelId: 'ch1',
      creatorId: 'u1',
      type: 'party',
      title: 'Rapina Banca',
      maxSlots: 3,
      autoJoinCreator: true,
    });
    assert.deepEqual(ev.participants, ['u1']);
    assert.equal(db.updateEventParticipation(ev.id, 'u2', 'join').result, 'joined');
    assert.equal(db.updateEventParticipation(ev.id, 'u3', 'join').result, 'joined');
    const overflow = db.updateEventParticipation(ev.id, 'u4', 'join');
    assert.equal(overflow.result, 'full_moved_to_reserve');
    assert.deepEqual(overflow.event.reserves, ['u4']);
    assert.equal(db.updateEventParticipation(ev.id, 'u2', 'leave').result, 'left');
    assert.equal(db.closeEvent(ev.id).status, 'closed');
    assert.equal(db.updateEventParticipation(ev.id, 'u5', 'join').result, 'closed');
  } finally {
    db.close();
  }
});

test('channelSessionStore and parseWorkerTokens keep sessions isolated per channel', () => {
  clearChannelSession('voice:v1');
  clearChannelSession('voice:v2');
  clearChannelSession('text:t1');

  recordChannelTurn('voice:v1', 'domanda mansion', '240 difesa');
  recordChannelTurn('voice:v2', 'domanda banca', 'serve drill');
  recordChannelTurn('text:t1', 'domanda hotel', 'serve jammer');

  assert.ok(getChannelContext('voice:v1').includes('mansion'));
  assert.equal(getChannelContext('voice:v1').includes('banca'), false);
  assert.ok(getChannelContext('voice:v2').includes('banca'));
  assert.equal(getChannelContext('voice:v2').includes('mansion'), false);
  assert.ok(getChannelContext('text:t1').includes('jammer'));

  // Enforce max 4 turns (2 Q&A pairs)
  recordChannelTurn('voice:v1', 'q2', 'a2');
  recordChannelTurn('voice:v1', 'q3', 'a3');
  assert.equal(getChannelContext('voice:v1').includes('domanda mansion'), false);
  assert.ok(getChannelContext('voice:v1').includes('q3'));

  // Clearing one channel does not touch another
  clearChannelSession('voice:v1');
  assert.equal(getChannelContext('voice:v1'), '');
  assert.ok(getChannelContext('voice:v2').includes('banca'));

  // parseWorkerTokens trims, deduplicates, and excludes primary token
  assert.deepEqual(
    parseWorkerTokens(' primary , tok2 , tok3 , tok2 , , ', 'primary'),
    ['tok2', 'tok3'],
  );
  assert.deepEqual(parseWorkerTokens('', 'primary'), []);
});

test('voiceAutoManager: joins with >=1 human up to 4 channels, skips AFK/bots/Stage/overflow', () => {
  const mkChannel = (id, members, type = ChannelType.GuildVoice) => ({
    id,
    type,
    members: new Map(members.map((isBot, idx) => [`u${idx}`, { user: { bot: isBot } }])),
  });

  const oneHuman = mkChannel('c1', [false]);
  const oneBotOnly = mkChannel('c2', [true]);
  const stage = mkChannel('c3', [false], ChannelType.GuildStageVoice);
  const afk = mkChannel('afk', [false]);

  assert.equal(countHumanMembers(oneHuman), 1);
  assert.equal(countHumanMembers(oneBotOnly), 0);

  // Allowed for channels 1, 2, 3, 4 (activeCount + pendingCount = 0..3)
  for (let active = 0; active < 4; active++) {
    assert.equal(shouldAutoJoinChannel({ channel: oneHuman, activeCount: active, maxChannels: 4 }), true);
  }
  // Blocked for 5th channel
  assert.equal(shouldAutoJoinChannel({ channel: oneHuman, activeCount: 4, maxChannels: 4 }), false);
  assert.equal(shouldAutoJoinChannel({ channel: oneHuman, activeCount: 3, pendingCount: 1, maxChannels: 4 }), false);
  // Blocked for bots-only, Stage, AFK, disabled, already active/pending
  assert.equal(shouldAutoJoinChannel({ channel: oneBotOnly, maxChannels: 4 }), false);
  assert.equal(shouldAutoJoinChannel({ channel: stage, maxChannels: 4 }), false);
  assert.equal(shouldAutoJoinChannel({ channel: afk, guildAfkChannelId: 'afk', maxChannels: 4 }), false);
  assert.equal(shouldAutoJoinChannel({ channel: oneHuman, autoEnabled: false, maxChannels: 4 }), false);
  assert.equal(shouldAutoJoinChannel({ channel: oneHuman, alreadyActiveOrPending: true, maxChannels: 4 }), false);

  // Fallback to guild.voiceStates.cache when channel.members is stale/empty, excluding worker bots & deduplicating
  const staleChannel = {
    id: 'v1',
    type: ChannelType.GuildVoice,
    members: new Map([['u1', { id: 'u1', user: { bot: false } }]]),
    guild: {
      voiceStates: {
        cache: new Map([
          ['u1', { id: 'u1', channelId: 'v1', member: { user: { bot: false } } }],
          ['u2', { id: 'u2', channelId: 'v1', member: { user: { bot: false } } }],
          ['worker1', { id: 'worker1', channelId: 'v1', member: { user: { bot: true } } }],
          ['worker2', { id: 'worker2', channelId: 'v1', member: null }],
          ['musicBot', { id: 'musicBot', channelId: 'v1', member: null }],
          ['otherCh', { id: 'otherCh', channelId: 'v2', member: { user: { bot: false } } }],
        ]),
      },
      client: {
        users: {
          cache: new Map([['musicBot', { bot: true }]]),
        },
      },
    },
  };
  assert.equal(countHumanMembers(staleChannel, { extraBotIds: new Set(['worker2']) }), 2);

  // Atomic worker reservation prevents concurrent joins from colliding on worker-0
  const workers = [
    { id: 'worker-0' },
    { id: 'worker-1' },
    { id: 'worker-2' },
    { id: 'worker-3' },
  ];
  const reserved = new Set();
  const picked = [];
  for (let i = 0; i < 4; i++) {
    const w = pickFreeWorker(workers, [], reserved, 'g1');
    assert.ok(w);
    picked.push(w.id);
    reserved.add(`g1:${w.id}`);
  }
  assert.deepEqual(picked, ['worker-0', 'worker-1', 'worker-2', 'worker-3']);
  assert.equal(pickFreeWorker(workers, [], reserved, 'g1'), null);

  // Releasing worker-1 makes it immediately available again (first free)
  reserved.delete('g1:worker-1');
  assert.equal(pickFreeWorker(workers, [], reserved, 'g1')?.id, 'worker-1');
});

test('voiceGreetings and voice_seen_users avoid repeating wakeword intro and respect cooldown', () => {
  const db = createDatabase(':memory:');
  try {
    const now = 1_000_000_000;
    // First time user enters -> gets intro mentioning Napoletano
    const seenEmpty = db.getVoiceSeenUsers('g1', ['u1']);
    const first = pickJoinGreeting({ styleName: 'napoletano', humanIds: ['u1'], seenMap: seenEmpty, now, random: () => 0 });
    assert.ok(FIRST_TIME_GREETINGS.napoletano.includes(first));
    assert.ok(first.toLowerCase().includes('napoletano'));

    db.markVoiceUsersGreeted('g1', ['u1'], now);

    // Same user within 2-minute anti-spam cooldown -> null (silent!)
    const seenNow = db.getVoiceSeenUsers('g1', ['u1']);
    const cooldown = pickJoinGreeting({
      styleName: 'napoletano',
      humanIds: ['u1'],
      seenMap: seenNow,
      now: now + RECENT_GREET_COOLDOWN_MS - 1000,
    });
    assert.equal(cooldown, null);

    // Same user later -> short funny returning greeting (no wakeword instructions!)
    const later = pickJoinGreeting({
      styleName: 'napoletano',
      humanIds: ['u1'],
      seenMap: seenNow,
      lastPhrase: RETURNING_GREETINGS.napoletano[0],
      now: now + RECENT_GREET_COOLDOWN_MS + 5000,
      random: () => 0,
    });
    assert.ok(RETURNING_GREETINGS.napoletano.includes(later));
    assert.notEqual(later, RETURNING_GREETINGS.napoletano[0]);
    assert.equal(later.toLowerCase().includes('dite napoletano'), false);
    assert.equal(later.toLowerCase().includes('chiedetemi'), false);

    // If a brand new user u2 is present alongside u1 -> intro allowed once for u2
    const mixed = pickJoinGreeting({
      styleName: 'napoletano',
      humanIds: ['u1', 'u2'],
      seenMap: db.getVoiceSeenUsers('g1', ['u1', 'u2']),
      now: now + RECENT_GREET_COOLDOWN_MS + 5000,
      random: () => 0,
    });
    assert.ok(FIRST_TIME_GREETINGS.napoletano.includes(mixed));
  } finally {
    db.close();
  }
});

test('discordFuzzy and voiceActions: fuzzy names/channels, relative move, roles, and message delivery', () => {
  assert.ok(scoreFuzzyMatch('fire', 'firestrikegames') >= 80);
  assert.ok(scoreFuzzyMatch('nost', 'nost090909') >= 80);
  assert.ok(scoreFuzzyMatch('nostro', 'nost090909') >= 75);
  assert.ok(scoreFuzzyMatch('vocale due', 'Vocale 2') >= 80);

  const mockGuild = {
    channels: {
      cache: new Map([
        ['cat1', { id: 'cat1', type: ChannelType.GuildCategory, rawPosition: 0 }],
        ['v1', { id: 'v1', name: 'Vocale 1', type: ChannelType.GuildVoice, parentId: 'cat1', rawPosition: 0 }],
        ['v2', { id: 'v2', name: 'Vocale 2', type: ChannelType.GuildVoice, parentId: 'cat1', rawPosition: 1 }],
        ['v3', { id: 'v3', name: 'Raid Room', type: ChannelType.GuildVoice, parentId: 'cat1', rawPosition: 2 }],
      ]),
    },
  };

  assert.equal(findRelativeVoiceChannel(mockGuild, 'v1', 'below')?.id, 'v2');
  assert.equal(findRelativeVoiceChannel(mockGuild, 'v2', 'above')?.id, 'v1');
  assert.equal(findRelativeVoiceChannel(mockGuild, 'v3', 'below'), null);
  assert.equal(findBestVoiceChannel(mockGuild, 'canale due')?.id, 'v2');
  assert.equal(findBestVoiceChannel(mockGuild, 'raid')?.id, 'v3');

  assert.deepEqual(parseVoiceAction('sposta ciro nel canale sotto'), {
    type: 'move_relative',
    targetName: 'ciro',
    direction: 'below',
  });
  assert.deepEqual(parseVoiceAction('sposta marco qui sopra'), {
    type: 'move_relative',
    targetName: 'marco',
    direction: 'above',
  });
  assert.deepEqual(parseVoiceAction('sposta ciro da gennaro'), {
    type: 'move_to_user',
    targetName: 'ciro',
    anchorName: 'gennaro',
  });
  assert.deepEqual(parseVoiceAction('sposta ciro in vocale due'), {
    type: 'move_to_channel',
    targetName: 'ciro',
    channelName: 'vocale 2',
  });
  assert.deepEqual(parseVoiceAction('sposta il nostro invocale 3'), {
    type: 'move_to_channel',
    targetName: 'nostro',
    channelName: 'vocale 3',
  });
  assert.equal(looksLikeVoiceAction('sposta qualcuno boh'), true);
  assert.equal(looksLikeVoiceAction('come stai'), false);
  assert.equal(isAllowedLanguageUrl('https://robrun.info/de/guides/building-plan/'), false);
  assert.equal(isAllowedLanguageUrl('https://robrun.info/ru/items/'), false);
  assert.equal(isAllowedLanguageUrl('https://robrun.info/guides/building-plan/'), true);
  assert.deepEqual(parseVoiceAction('dai il ruolo fighter a ciro'), {
    type: 'role_add',
    roleName: 'fighter',
    targetName: 'ciro',
  });
  assert.deepEqual(parseVoiceAction('togli il ruolo officer a marco'), {
    type: 'role_remove',
    roleName: 'officer',
    targetName: 'marco',
  });
  assert.deepEqual(parseVoiceAction('dici a ciro che gli voglio bene'), {
    type: 'deliver_message',
    targetName: 'ciro',
    messageText: 'gli voglio bene',
  });

  assert.equal(transformMessageForRecipient('gli voglio bene'), 'ti vuole bene');
  assert.equal(transformMessageForRecipient('lo aspetto in base'), 'ti aspetta in base');
  assert.equal(parseVoiceAction('quanti decoder per una mansion'), null);
  assert.equal(parseVoiceAction('come stai'), null);
});

test('followUpMatcher: preserves trailing questions, accepts pertinent replies, ignores banter', () => {
  const llmText = 'Per la banca servono un trapano e la tessera. Entra dal retro quando la sicurezza è bassa. Vuoi sapere come ottenere le USB Hacking Tools?';
  assert.equal(extractTrailingQuestion(llmText), 'Vuoi sapere come ottenere le USB Hacking Tools?');
  assert.equal(extractTrailingQuestion('Nessuna domanda finale qui.'), null);

  const speechWithLlmQ = formatStepsForSpeech(llmText);
  assert.ok(speechWithLlmQ.includes('Primo:'));
  assert.ok(speechWithLlmQ.includes('Secondo:'));
  assert.ok(speechWithLlmQ.endsWith('Vuoi sapere come ottenere le USB Hacking Tools?'));

  const cannedPending = {
    mode: 'canned',
    prompt: 'Vuoi sapere come ottenere il trapano o la Bank ID Card?',
    topicQuery: 'come si rapina la banca',
    contextTokens: buildFollowUpContextTokens(['come si rapina la banca', 'trapano drill bank id card caveau banca']),
    speechText: 'Primo: sblocca il trapano nell\'albero di Lenny.',
  };

  // Short 2-char affirmative / negative
  assert.deepEqual(evaluateFollowUpReply('sì', cannedPending), { pertinent: true, kind: 'affirmative', resolvedQuery: null });
  assert.deepEqual(evaluateFollowUpReply('si', cannedPending), { pertinent: true, kind: 'affirmative', resolvedQuery: null });
  assert.deepEqual(evaluateFollowUpReply('ok', cannedPending), { pertinent: true, kind: 'affirmative', resolvedQuery: null });
  assert.deepEqual(evaluateFollowUpReply('certo dimmi', cannedPending), { pertinent: true, kind: 'affirmative', resolvedQuery: null });
  assert.deepEqual(evaluateFollowUpReply('no', cannedPending), { pertinent: true, kind: 'negative', resolvedQuery: null });
  assert.deepEqual(evaluateFollowUpReply('lo so già', cannedPending), { pertinent: true, kind: 'negative', resolvedQuery: null });

  // Open pending prompt converts "sì" into a follow-up query
  const openPending = {
    mode: 'open',
    prompt: 'Vuoi sapere come ottenere le USB Hacking Tools?',
    topicQuery: 'rapina banca',
    contextTokens: buildFollowUpContextTokens(['rapina banca', 'usb hacking tools']),
  };
  assert.equal(buildQueryFromFollowUpPrompt(openPending.prompt, openPending.topicQuery), 'come ottenere le USB Hacking Tools');
  const openYes = evaluateFollowUpReply('sì', openPending);
  assert.equal(openYes.pertinent, true);
  assert.equal(openYes.kind, 'affirmative');
  assert.equal(openYes.resolvedQuery, 'come ottenere le USB Hacking Tools');

  // Negative with redirect
  const redirect = evaluateFollowUpReply('no, dimmi invece dove trovo il jammer', cannedPending);
  assert.equal(redirect.pertinent, true);
  assert.equal(redirect.kind, 'related_question');
  assert.ok(redirect.resolvedQuery.toLowerCase().includes('jammer'));

  // Pertinent related / anaphoric / item pick questions
  const ctxQ = evaluateFollowUpReply('e quanto costa il trapano?', cannedPending);
  assert.equal(ctxQ.pertinent, true);
  assert.equal(ctxQ.kind, 'related_question');

  const anaphoricCost = evaluateFollowUpReply('quanto costa?', cannedPending);
  assert.equal(anaphoricCost.pertinent, true);
  assert.equal(anaphoricCost.kind, 'related_question');
  assert.ok(anaphoricCost.resolvedQuery.toLowerCase().includes('trapano'));

  const anaphoricWhere = evaluateFollowUpReply('dove lo trovo?', cannedPending);
  assert.equal(anaphoricWhere.pertinent, true);
  assert.equal(anaphoricWhere.kind, 'related_question');
  assert.ok(anaphoricWhere.resolvedQuery.toLowerCase().includes('trapano'));

  const directItem = evaluateFollowUpReply('il trapano', cannedPending);
  assert.equal(directItem.pertinent, true);
  assert.equal(directItem.kind, 'affirmative');

  const relatedGame = evaluateFollowUpReply('e per il grand hotel?', cannedPending);
  assert.equal(relatedGame.pertinent, true);
  assert.equal(relatedGame.kind, 'related_question');

  // Irrelevant teammate voice-chat chatter MUST be ignored
  const chatter = [
    'bro coprimi a destra',
    'aspetta che vado in bagno',
    'dove sei bro',
    'ragazzi andiamo al ponte',
    'oh cazzo mi hanno ucciso',
    'che lag assurdo',
    'hai visto quello',
  ];
  for (const line of chatter) {
    assert.equal(evaluateFollowUpReply(line, cannedPending).pertinent, false, `Dovrebbe ignorare: "${line}"`);
  }
});

test('neapolitanService: detects dialect strictly when sure, understands queries/actions/follow-ups', () => {
  // Standard Italian & borderline/ambiguous phrases MUST NOT trigger isSure
  const nonSureCases = [
    'come si fa la rapina in banca',
    'quanti decoder servono per una mansion',
    'sposta marco nel canale sotto',
    'dici a ciro che gli voglio bene',
    'mo vado in banca',
    'piglia il trapano',
    'uagliò come si fa la rapina in banca',
    'game over',
    'è sordo',
  ];
  for (const phrase of nonSureCases) {
    const det = detectNeapolitan(phrase);
    assert.equal(det.isSure, false, `Non dovrebbe essere sicuro per: "${phrase}" (score=${det.score}, matches=${det.matches.join(',')})`);
  }

  // Unmistakable Neapolitan MUST trigger isSure
  const sureCases = [
    'comm stai?',
    "uagliò tutt'appost?",
    'addò sta a banca?',
    'comm se fa a rapina a banca?',
    'quant decoder ce vonn pe na mansion?',
    'nun agg capito niente',
    'fratm jamm a fa e sord',
    'spost a ciro abbasc',
    'ricc a ciro ca le vogl ben',
  ];
  for (const phrase of sureCases) {
    const det = detectNeapolitan(phrase);
    assert.equal(det.isSure, true, `Dovrebbe essere sicuro per: "${phrase}" (score=${det.score}, matches=${det.matches.join(',')})`);
  }

  // Comprehension + language matching in knowledgeEngine
  assert.ok(normalizeNeapolitanToItalian('quant decoder ce vonn pe na mansion maxata?').includes('quanti decoder servono'));

  const napRaid = matchLocalKnowledge('quant decoder ce vonn pe na mansion maxata?');
  assert.ok(napRaid);
  assert.equal(napRaid.replyInNeapolitan, true);
  assert.ok(napRaid.answerText.includes('240'));
  assert.ok(napRaid.speechText.toLowerCase().includes('ce vonn'));

  const napBank = matchLocalKnowledge('addò sta a banca?');
  assert.ok(napBank);
  assert.equal(napBank.replyInNeapolitan, true);
  assert.ok(napBank.speechText.toLowerCase().includes('downtown'));

  const napChat = matchLocalKnowledge('comm stai?');
  assert.ok(napChat);
  assert.equal(napChat.replyInNeapolitan, true);
  assert.ok(napChat.speechText.toLowerCase().includes("tutt'appost"));

  const itChat = matchLocalKnowledge('come stai?');
  assert.ok(itChat);
  assert.equal(itChat.replyInNeapolitan, false);
  assert.equal(itChat.speechText.toLowerCase().includes('uagliò'), false);
  assert.equal(itChat.speechText.toLowerCase().includes("tutt'appost"), false);

  // Neapolitan voice actions
  assert.deepEqual(parseVoiceAction('spost a ciro abbasc'), {
    type: 'move_relative',
    targetName: 'ciro',
    direction: 'below',
  });
  assert.deepEqual(parseVoiceAction('spost a ciro ncopp'), {
    type: 'move_relative',
    targetName: 'ciro',
    direction: 'above',
  });
  assert.deepEqual(parseVoiceAction('miett o ruolo fighter a ciro'), {
    type: 'role_add',
    roleName: 'fighter',
    targetName: 'ciro',
  });
  const napMsg = parseVoiceAction('ricc a ciro ca le vogl ben');
  assert.equal(napMsg?.type, 'deliver_message');
  assert.equal(napMsg?.targetName, 'ciro');
  assert.ok(napMsg?.messageText.toLowerCase().includes('voglio bene'));

  // Neapolitan follow-ups
  const pending = {
    mode: 'canned',
    prompt: "Vuo' sapè comm se piglia 'o trapano?",
    topicQuery: 'rapina banca',
    contextTokens: buildFollowUpContextTokens(['rapina banca', 'trapano drill caveau']),
    speechText: "Primma: sblocca 'o trapano.",
  };
  assert.equal(evaluateFollowUpReply('e quant custa o trapano?', pending).pertinent, true);
  assert.equal(evaluateFollowUpReply('addò o trovo?', pending).pertinent, true);
  assert.deepEqual(evaluateFollowUpReply('nun serve grazie', pending), {
    pertinent: true,
    kind: 'negative',
    resolvedQuery: null,
  });
});

test('anti-hallucination & latency: Kefir ROB RUN source filter, game query gate, WAV silence trim', () => {
  // Trusted Kefir ROB RUN sources pass
  assert.equal(verifyKefirRobRunSource({
    domain: 'robrun.info',
    url: 'https://robrun.info/en/guides/building-plan/',
    title: 'Building plan · ROB RUN Info',
    text: 'Safes and furniture in Lenny Tree.',
  }), true);
  assert.equal(verifyKefirRobRunSource({
    domain: 'robrundatabase.com',
    url: 'https://www.robrundatabase.com/items/mini-drill',
    title: 'Mini Drill — ROB RUN Database',
    text: 'Fence value $7,200. Settlement Lvl II.',
  }), true);
  assert.equal(verifyKefirRobRunSource({
    domain: 'store.steampowered.com',
    url: 'https://steamstore-a.akamaihd.net/news/externalpost/4262460',
    title: 'Update',
    text: 'Fixed decoder timing on ROB RUN.',
  }), true);

  // Russian root URLs, Cyrillic text, non-whitelisted domains, unrelated games MUST fail
  assert.equal(verifyKefirRobRunSource({
    domain: 'robrun.info',
    url: 'https://robrun.info/guides/building-plan/',
    title: 'План строения · ROB RUN Инфо',
    text: 'Сейфы и мебель в игре.',
  }), false);
  assert.equal(verifyKefirRobRunSource({
    domain: 'robrun.info',
    url: 'https://robrun.info/en/guides/test/',
    title: 'Test',
    text: 'План строения сейфы и мебель',
  }), false);
  assert.equal(verifyKefirRobRunSource({
    domain: 'igamemag.com',
    url: 'https://igamemag.com/slay-the-spire-2/',
    title: 'Slay the Spire 2',
    text: 'Malware in workshop mods.',
  }), false);
  assert.equal(verifyKefirRobRunSource({
    domain: 'robrundatabase.com',
    url: 'https://www.robrundatabase.com/about',
    title: 'About',
    text: 'Completely unrelated page with no keywords.',
  }), false);

  // Item lookups must route to verified web item research (never hijacked by heist overviews)
  assert.equal(matchLocalKnowledge('dove trovo il glass cutter?'), null);
  assert.equal(matchLocalKnowledge('come ottenere il jammer?'), null);
  assert.equal(matchLocalKnowledge('dove trovo il lockpick?'), null);
  assert.equal(matchLocalKnowledge('dove trovo la bank id card?'), null);

  // Crowd-correction UI noise must be stripped from robrundatabase.com pages
  const cleanedDb = stripHtml('<main><p>Fence value $5,000.</p><p>COMMUNITY CORRECTIONS Report inaccurate data Help us improve this reference. No confirmed way to obtain Decoder yet. Know where to find Decoder ? Share the location for review.</p></main>');
  assert.ok(cleanedDb.includes('Fence value $5,000'));
  assert.equal(cleanedDb.includes('No confirmed way to obtain'), false);
  assert.equal(cleanedDb.includes('COMMUNITY CORRECTIONS'), false);

  // Game query gate blocks ungrounded LLM memory on ROB RUN questions
  assert.equal(isRobRunGameQuery('quanto costa il mini drill?'), true);
  assert.equal(isRobRunGameQuery('come funziona il grow room su rob run?'), true);
  assert.equal(isRobRunGameQuery("dove trovo l'elicottero?"), true);
  assert.equal(isRobRunGameQuery('chi ha inventato la pizza?'), false);

  // WAV silence trimming reduces upload size when trimSilence: true while preserving default behavior
  const totalFrames = 48000 * 2; // 2s @ 48kHz stereo
  const paddedPcm = Buffer.alloc(totalFrames * 4);
  // Active tone only from 0.7s to 1.2s (0.5s speech inside 2.0s buffer)
  const startFrame = Math.floor(48000 * 0.7);
  const endFrame = Math.floor(48000 * 1.2);
  for (let i = startFrame; i < endFrame; i++) {
    const val = (i % 2 === 0 ? 1500 : -1500);
    paddedPcm.writeInt16LE(val, i * 4);
    paddedPcm.writeInt16LE(val, i * 4 + 2);
  }
  const fullWav = pcm48kStereoToWav16kMono(paddedPcm);
  const trimmedWav = pcm48kStereoToWav16kMono(paddedPcm, { trimSilence: true });
  assert.equal(fullWav.length, 44 + 32000 * 2);
  assert.ok(trimmedWav.length < fullWav.length * 0.6, `Expected trimmed WAV (${trimmedWav.length}) < 60% of full (${fullWav.length})`);
  assert.equal(trimmedWav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(trimmedWav.toString('ascii', 8, 12), 'WAVE');
});

test('new clan features: calc/tz, reminders, quiz, item diff, DB CRUD, and voice action parsers', () => {
  // 1. Spoken calculator & timezone
  assert.equal(evaluateSpokenMath('quanto fa 27 per 5 più 15?')?.value, 150);
  assert.equal(evaluateSpokenMath('18 mila per 4')?.value, 72000);
  assert.equal(evaluateSpokenMath('1 milione e 200 mila diviso 3')?.value, 400000);
  assert.equal(evaluateSpokenMath('ciao come stai'), null);
  assert.match(resolveSpokenTimezone('che ore sono in UTC?')?.time || '', /^\d{2}:\d{2}$/);
  assert.ok(resolveSpokenTimezone('che ore sono a New York?'));
  assert.ok(resolveSpokenTimezone('che ore sono a Tokyo?'));

  // 2. Spoken reminder parser
  const baseNow = Date.UTC(2026, 5, 10, 18, 0, 0);
  const r1 = parseSpokenReminder('ricordami tra 20 minuti di ritirare i cristalli', baseNow);
  assert.ok(r1);
  assert.equal(r1.delayMs, 20 * 60_000);
  assert.ok(r1.text.toLowerCase().includes('cristalli'));
  const r2 = parseSpokenReminder('timer 2 minuti per il drill', baseNow);
  assert.ok(r2);
  assert.equal(r2.delayMs, 2 * 60_000);
  const r3 = parseSpokenReminder('ricordami alle 21:30 di fare sit-down', baseNow, 'Europe/Rome');
  assert.ok(r3);
  assert.ok(r3.remindAt > baseNow);

  // 3. Quiz service
  const q = pickQuizQuestion(['dec_sec']);
  assert.ok(q && q.q && q.a);
  const decQ = { id: 'dec_sec', q: '...', a: '12 secondi', accepted: ['12', 'dodici'] };
  assert.equal(checkQuizAnswer('dodici secondi', decQ), true);
  assert.equal(checkQuizAnswer('25', decQ), false);
  assert.equal(isQuizGiveUp('non lo so passo'), true);

  // 4. Item stat parser & diff detector
  const statsA = parseRobRunItemStats('Mini Drill Buy price $18,000 Fence value $7,200 Research $100,000 Settlement Lvl II 4 slots');
  assert.deepEqual(statsA, { buyPrice: 18000, fenceValue: 7200, researchCost: 100000, settlementLevel: 'II', slots: 4 });
  const statsB = { ...statsA, buyPrice: 20000, researchCost: 120000 };
  const diffs = diffItemStats(statsA, statsB);
  assert.equal(diffs.length, 2);
  assert.equal(diffs[0].field, 'buyPrice');

  // 5. Translator language resolution
  assert.equal(resolveTargetLanguage('inglese')?.code, 'en');
  assert.equal(resolveTargetLanguage('spagnolo')?.code, 'es');
  assert.equal(resolveTargetLanguage('lingua_finta'), null);

  // 6. New SQLite CRUD tables
  const db = createDatabase(':memory:');
  try {
    db.upsertGuildSettings('g1', { tts_rate: '+12%' });
    assert.equal(db.getGuildSettings('g1').tts_rate, '+12%');

    db.setLennyUnlock('g1', 'u1', 'jammer', 'Jammer');
    assert.equal(db.findLennyHolders('g1', 'jammer').length, 1);
    assert.equal(db.removeLennyUnlock('g1', 'u1', 'jammer'), true);

    db.setInventoryItem('g1', 'decoder oro', 'Decoder Oro', 10, 'u1');
    db.adjustInventoryItem('g1', 'decoder oro', 'Decoder Oro', -3, 'u1');
    assert.equal(db.getInventoryItem('g1', 'decoder')?.quantity, 7);

    db.setMemberSpecialty('g1', 'u1', 'cecchino');
    assert.equal(db.findMembersBySpecialty('g1', 'cecch').length, 1);

    db.addQuizScore('g1', 'u1', 10, true);
    db.addQuizScore('g1', 'u1', 10, true);
    assert.equal(db.getQuizLeaderboard('g1')[0].score, 20);

    const rem = db.createReminder({ guildId: 'g1', userId: 'u1', text: 'Controlla base', remindAt: Date.now() - 1000 });
    assert.equal(db.getDueReminders().length, 1);
    db.markReminderDone(rem.id);
    assert.equal(db.getDueReminders().length, 0);

    db.upsertItemStatSnapshot('mini-drill', 'Mini Drill', statsA);
    assert.equal(db.getItemStatSnapshot('mini-drill')?.stats.buyPrice, 18000);

    db.markFeedItemSeen('steam:1', 'Patch 1', 'https://example.com');
    assert.equal(db.hasSeenFeedItem('steam:1'), true);

    db.saveGuildSnapshot('g1', { channelCount: 5, roleCount: 4 });
    assert.equal(db.getGuildSnapshot('g1')?.snapshot.channelCount, 5);
  } finally {
    db.close();
  }

  // 7. New voice action parsers
  assert.equal(parseVoiceAction('modalità stealth')?.type, 'stealth_toggle');
  assert.equal(parseVoiceAction('rispondi solo in chat')?.enabled, true);
  assert.equal(parseVoiceAction('torna a parlare')?.enabled, false);
  assert.equal(parseVoiceAction('usa voce femminile')?.voiceId, 'it-IT-ElsaNeural');
  assert.equal(parseVoiceAction('parla più lento')?.rate, '-12%');
  assert.deepEqual(parseVoiceAction('traduci in inglese ci vediamo al ponte'), {
    type: 'translate_voice',
    langName: 'inglese',
    text: 'ci vediamo al ponte',
  });
  assert.equal(parseVoiceAction('sos a highlands plot 12')?.type, 'voice_sos');
  assert.equal(parseVoiceAction('avvisa tutti i canali che tra 5 minuti sit-down')?.type, 'broadcast_voice');
  assert.equal(parseVoiceAction('scrivi in privato a marco che lo aspetto in base')?.type, 'send_dm');
  assert.equal(parseVoiceAction('chiedi a vocale 2 se sono pronti')?.type, 'intercom_ask');
  assert.equal(parseVoiceAction('chiudi la stanza')?.locked, true);
  assert.equal(parseVoiceAction('riapri la stanza')?.locked, false);
  assert.equal(parseVoiceAction('abbiamo 12 decoder oro in base')?.type, 'clan_inventory');
  assert.equal(parseVoiceAction('ho sbloccato jammer da lenny')?.type, 'lenny_tracker');
  assert.equal(parseVoiceAction('ricordati che ciro è il cecchino')?.type, 'specialty_memory');
  assert.equal(parseVoiceAction('testa o croce')?.op, 'coin');
  assert.equal(parseVoiceAction('scegli 3 di noi per la rapina')?.count, 3);
  assert.equal(parseVoiceAction('fammi una domanda su rob run')?.type, 'quiz_start');
  assert.equal(parseVoiceAction('cosa mi sono perso')?.type, 'chat_recap');
  assert.equal(parseVoiceAction('ricordami tra 15 minuti di lavare i soldi')?.type, 'reminder_set');
  assert.equal(parseVoiceAction('porta tutti qui')?.type, 'mass_move');
});

test('advanced AI & rare features: italianNumbers, intentRouter, raidROI, enemyIntel, mapPNG, vision, debrief recall', () => {
  // 1. Spoken Italian numbers (compound words + multipliers, preserving indefinite articles)
  assert.equal(parseItalianNumberToken('ventisette'), 27);
  assert.equal(parseItalianNumberToken('quarantadue'), 42);
  assert.equal(parseItalianNumberToken('centocinquanta'), 150);
  assert.equal(parseItalianNumberToken('duemila'), 2000);
  assert.equal(normalizeItalianNumbers('togli tre decoder e aggiungi ventisette fusibili'), 'togli 3 decoder e aggiungi 27 fusibili');
  assert.equal(normalizeItalianNumbers('un milione e duecentomila'), '1200000');
  assert.equal(normalizeItalianNumbers('mezzo milione'), '500000');
  assert.equal(normalizeItalianNumbers('conviene raidare una small house?'), 'conviene raidare una small house?');

  // 2. Natural-language intent router guards
  assert.equal(hasPotentialActionSignal('sposta marco giù nel canale sotto'), true);
  assert.equal(hasPotentialActionSignal('dove posso trovare i decoder?'), false);
  assert.deepEqual(
    validateRoutedAction({ type: 'map_pin_add', kind: 'enemy', label: 'XYZ', district: 'Rivertown', plot: '4' }),
    { type: 'map_pin_add', kind: 'enemy', label: 'XYZ', district: 'Rivertown', plot: '4' },
  );
  assert.equal(validateRoutedAction({ type: 'invented_hack' }), null);
  assert.equal(validateRoutedAction({ type: 'none' }), null);

  // 3. Raid ROI calculator with spoken Italian numbers
  const roi = evaluateRaidRoi('conviene raidare una small house con quindici fusibili oro?');
  assert.ok(roi);
  assert.equal(roi.totalDefense, 15 + 15 * 5); // 90
  assert.ok(roi.cheapest > 0);
  assert.ok(roi.answerText.includes('Break-even minimo'));
  assert.equal(evaluateRaidRoi('come stai?'), null);

  // 4. Enemy clan intel + tactical map PNG + new DB tables + debrief auto-recall
  const db = createDatabase(':memory:');
  try {
    db.addMapPin({ guildId: 'g1', kind: 'ally', label: 'NAPL HQ', district: 'Highlands', plot: '2' });
    db.addMapPin({ guildId: 'g1', kind: 'enemy', label: 'XYZ', district: 'Rivertown', plot: '4' });
    assert.equal(db.listMapPins('g1').length, 2);
    assert.equal(db.listMapPins('g1', 'enemy').length, 1);

    const png = renderTacticalMapPng({ db, guildId: 'g1' });
    assert.ok(Buffer.isBuffer(png));
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.ok(png.length > 2000);

    recordEnemySighting({ db, guildId: 'g1', clanName: 'XYZ', district: 'Rivertown', now: Date.UTC(2026, 5, 10, 19, 0, 0) });
    recordEnemySighting({ db, guildId: 'g1', clanName: 'XYZ', district: 'Rivertown', now: Date.UTC(2026, 5, 11, 20, 0, 0) });
    const intel = analyzeEnemyIntel({ db, guildId: 'g1', clanName: 'XYZ' });
    assert.equal(intel.total, 2);
    assert.equal(intel.topDistrict, 'Rivertown');
    assert.equal(intel.peakBlock.key, '20-24');

    // Tactical debrief auto-recall inside heist local answer
    db.addTacticalLesson({ guildId: 'g1', topicKey: 'banca', topicLabel: 'Banca', lessonText: 'ci hanno pushato sul drill' });
    const bankAns = matchLocalKnowledge('come si rapina la banca', { db, guildId: 'g1' });
    assert.ok(bankAns.answerText.includes('ci hanno pushato sul drill'));
    assert.ok(bankAns.speechText.includes('ci hanno pushato sul drill'));

    // Member quotes
    db.addMemberQuote({ guildId: 'g1', userId: 'u1', quoteText: 'Aizamm o bottino!' });
    assert.equal(db.listMemberQuotes('g1', 'u1').length, 1);
  } finally {
    db.close();
  }

  // 5. Vision JSON parser
  assert.deepEqual(
    parseVisionJson('Ecco il risultato: ```json\n{"kind":"fuses","uncommon":2,"epic":3}\n```'),
    { kind: 'fuses', uncommon: 2, epic: 3 },
  );
  assert.equal(parseVisionJson('nessun json'), null);

  // 6. New voice action parsers (with Italian spoken numbers!)
  assert.equal(parseVoiceAction('abbiamo ventisette fusibili oro in base')?.quantity, 27);
  assert.equal(parseVoiceAction('scegli tre di noi per il party')?.count, 3);
  assert.equal(parseVoiceAction('che stanno facendo in vocale 2')?.type, 'channel_radar');
  assert.equal(parseVoiceAction('registra il briefing')?.op, 'start');
  assert.equal(parseVoiceAction('fine briefing')?.op, 'stop');
  assert.equal(parseVoiceAction('ascolta tutti e due e decidi')?.type, 'arbiter_start');
  assert.equal(parseVoiceAction('debrief Banca: ci hanno pushato sul drill')?.type, 'debrief_save');
  assert.equal(parseVoiceAction('salva questa perla di ciro: Forza Napoli')?.type, 'quote_save');
  assert.equal(parseVoiceAction('rispondi come farebbe ciro: andiamo in banca')?.type, 'imitate_member');
  assert.deepEqual(parseVoiceAction('segna base nemica dei XYZ a Rivertown plot 4'), {
    type: 'map_pin_add',
    kind: 'enemy',
    label: 'XYZ',
    district: 'Rivertown',
    plot: '4',
  });
  assert.equal(parseVoiceAction('mostra la mappa tattica')?.type, 'map_show');
  assert.equal(parseVoiceAction('abbiamo avvistato i XYZ a Rivertown')?.type, 'enemy_sighting');
  assert.equal(parseVoiceAction('a che ora giocano i XYZ')?.type, 'enemy_intel');
});

test('gameIdService: extracts exact 8-digit invite IDs, formats for speech, persists & parses voice action', () => {
  assert.equal(extractGameInviteId('48291037'), '48291037');
  assert.equal(extractGameInviteId('il mio id è 1234 5678 invitatemi'), '12345678');
  assert.equal(extractGameInviteId('id: 9876-5432'), '98765432');
  assert.equal(extractGameInviteId('<@1585444524589842624> entra'), null);
  assert.equal(extractGameInviteId('https://example.com/12345678'), null);
  assert.equal(extractGameInviteId('1234567'), null);
  assert.equal(extractGameInviteId('123456789'), null);
  assert.equal(extractGameInviteId('<t:1766570000:R>'), null);

  assert.equal(formatInviteIdForSpeech('48291037'), 'quattro, otto, due, nove, uno, zero, tre, sette');

  const db = createDatabase(':memory:');
  try {
    db.saveGameInviteId({ guildId: 'g1', channelId: 'c1', userId: 'u1', authorName: 'Ciro', gameId: '11223344', createdAt: 1000 });
    db.saveGameInviteId({ guildId: 'g1', channelId: 'c2', userId: 'u2', authorName: 'Marco', gameId: '55667788', createdAt: 2000 });
    assert.equal(db.getLatestGameInviteId('g1')?.game_id, '55667788');
    assert.equal(db.getLatestGameInviteId('g1', { userId: 'u1' })?.game_id, '11223344');
    assert.equal(db.getLatestGameInviteId('g1', { channelId: 'c1' })?.game_id, '11223344');
  } finally {
    db.close();
  }

  assert.deepEqual(parseVoiceAction("leggi l'ultimo id"), {
    type: 'read_game_id',
    targetName: null,
    channelName: null,
  });
  assert.deepEqual(parseVoiceAction("dimmi l'ultimo id di Marco"), {
    type: 'read_game_id',
    targetName: 'Marco',
    channelName: null,
  });
  assert.deepEqual(parseVoiceAction("qual è l'id per invitare"), {
    type: 'read_game_id',
    targetName: null,
    channelName: null,
  });
  assert.deepEqual(parseVoiceAction('ultimo id in generale'), {
    type: 'read_game_id',
    targetName: null,
    channelName: 'generale',
  });
  assert.deepEqual(
    validateRoutedAction({ type: 'read_game_id', targetName: 'Marco', channelName: null }),
    { type: 'read_game_id', targetName: 'Marco', channelName: null },
  );
});

test('command understanding upgrade: polite normalization, natural actions, self-healing router, fuzzy tags, whisper prompt', async () => {
  // 1. Natural Italian & politeness preprocessor
  assert.equal(normalizeVoiceCommand('per favore puoi spostare Marco nella stanza di sotto?'), 'sposta Marco nella stanza di sotto');
  assert.equal(normalizeVoiceCommand('ehi bro mi leggi l\'ultimo id grazie'), 'leggimi l\'ultimo id');
  assert.equal(normalizeVoiceCommand('mi sposti di sotto'), 'spostami di sotto');
  assert.equal(normalizeVoiceCommand('mi detti l\'ultimo id'), 'dettami l\'ultimo id');
  assert.equal(normalizeVoiceCommand('ci sposti tutti qui'), 'sposta tutti qui');
  assert.equal(normalizeVoiceCommand('sposta il nostro invocale 3'), 'sposta il nostro in vocale 3');
  assert.equal(normalizeVoiceCommand('metti a Marco il ruolo Raider'), 'metti a Marco il ruolo Raider');

  // 2. Expanded deterministic voice action parsing
  assert.deepEqual(parseVoiceAction('per favore dettami l\'ultimo codice per invitare'), {
    type: 'read_game_id',
    targetName: null,
    channelName: null,
  });
  assert.deepEqual(parseVoiceAction('puoi gentilmente spostare marco nella stanza di sotto?'), {
    type: 'move_relative',
    targetName: 'marco',
    direction: 'below',
  });
  assert.deepEqual(parseVoiceAction('mi porti da firestrike?'), {
    type: 'move_to_user',
    targetName: '__self__',
    anchorName: 'firestrike',
  });
  assert.deepEqual(parseVoiceAction('porta marco qui'), {
    type: 'move_to_user',
    targetName: 'marco',
    anchorName: '__self__',
  });
  assert.deepEqual(parseVoiceAction('ehi metti il ruolo cecchino a marco'), {
    type: 'role_add',
    roleName: 'cecchino',
    targetName: 'marco',
  });
  assert.deepEqual(parseVoiceAction('senti chiudi un attimo questa stanza che non deve entrare nessuno'), {
    type: 'room_lock',
    locked: true,
  });
  assert.deepEqual(parseVoiceAction('rallenta'), {
    type: 'voice_settings',
    rate: '-12%',
  });
  const rem = parseVoiceAction('mi ricordi tra cinque minuti di guardare i fusibili?');
  assert.equal(rem?.type, 'reminder_set');
  assert.equal(rem?.text, 'guardare i fusibili');
  assert.deepEqual(parseVoiceAction('spostami al canale 3'), {
    type: 'move_to_channel',
    targetName: '__self__',
    channelName: '3',
  });

  // 3. Retry hints
  assert.match(getVoiceActionRetryHint('dai ruolo boh'), /ruolo/i);
  assert.match(getVoiceActionRetryHint('sposta boh'), /canale/i);
  assert.match(getVoiceActionRetryHint('scrivi boh'), /messaggio/i);

  // 4. Intent router validation & semantic self-healing
  assert.equal(hasPotentialActionSignal('dove posso trovare i decoder?'), false);
  assert.equal(hasPotentialActionSignal('rallenta un attimo'), true);
  assert.equal(hasPotentialActionSignal('per favore dettami il codice'), true);
  assert.deepEqual(
    validateRoutedAction({ type: 'move_to_channel', targetName: 'me', channelName: 'stanza di sotto' }),
    { type: 'move_relative', targetName: '__self__', direction: 'below' },
  );
  assert.deepEqual(
    validateRoutedAction({ type: 'move_to_channel', targetName: 'Marco', channelName: 'qui' }),
    { type: 'move_to_user', targetName: 'Marco', anchorName: '__self__' },
  );
  assert.deepEqual(
    validateRoutedAction({ type: 'voice_settings', voiceId: 'femminile', rate: 'lento' }),
    { type: 'voice_settings', voiceId: 'it-IT-ElsaNeural', rate: '-12%' },
  );
  const validatedRem = validateRoutedAction({ type: 'reminder_set', delaySeconds: 300, text: 'controlla fusibili' });
  assert.equal(validatedRem?.type, 'reminder_set');
  assert.equal(validatedRem?.label, '5 minuti');
  assert.equal(validatedRem?.delaySeconds, 300);
  assert.deepEqual(
    validateRoutedAction({ type: 'raffle_party', op: 'pick', count: 3 }),
    { type: 'raffle_party', op: 'pick', count: 3 },
  );
  assert.deepEqual(
    validateRoutedAction({ type: 'specialty_memory', op: 'set', targetName: 'Ciro', specialty: 'cecchino' }),
    { type: 'specialty_memory', op: 'set', targetName: 'Ciro', specialty: 'cecchino' },
  );

  // 5. Fuzzy gamer tags, numeric voice channels & preferredChannelId tiebreaker
  assert.ok(scoreFuzzyMatch('juki', 'Juky') >= 88);
  assert.ok(scoreFuzzyMatch('giuchi', 'Juky') >= 75);
  const guildMock = {
    channels: {
      cache: new Map([
        ['cat1', { id: 'cat1', type: ChannelType.GuildCategory, rawPosition: 0 }],
        ['v1', { id: 'v1', name: '📣・Vocale #1', type: ChannelType.GuildVoice, parentId: 'cat1', rawPosition: 0 }],
        ['v3', { id: 'v3', name: '📣・Vocale #3', type: ChannelType.GuildVoice, parentId: 'cat1', rawPosition: 2 }],
      ]),
    },
    members: {
      cache: new Map([
        ['u1', { id: 'u1', displayName: 'Marco', user: { bot: false, username: 'marco_a' }, voice: { channelId: 'v1' } }],
        ['u2', { id: 'u2', displayName: 'Marco', user: { bot: false, username: 'marco_b' }, voice: { channelId: 'v3' } }],
      ]),
    },
  };
  assert.equal(findBestVoiceChannel(guildMock, 'vocale numero 3')?.id, 'v3');
  assert.equal(findBestVoiceChannel(guildMock, 'la 3')?.id, 'v3');
  const preferred = await findBestMember(guildMock, 'Marco', { preferVoice: true, preferredChannelId: 'v3' });
  assert.equal(preferred?.id, 'u2');

  // 6. Dynamic Whisper prompt sanitization & length cap
  const prompt = buildWhisperPrompt({
    memberNames: ['🔥 Juky', 'nost090909', 'firestrikegames', 'Juky', 'A'],
    channelNames: ['📣・Vocale #1', '📣・Vocale #2', '📣・Vocale #3'],
  });
  assert.ok(prompt.includes('Juky'));
  assert.ok(prompt.includes('Vocale #3'));
  assert.ok(!prompt.includes('🔥'));
  assert.ok(prompt.length <= 420);
});

test('broadcast and channel-targeted voice announcements', async () => {
  // 1. Deterministic parsing
  assert.deepEqual(parseVoiceAction('devi fare un avviso a tutti che tra 5 minuti partiamo'), {
    type: 'broadcast_voice',
    messageText: 'tra 5 minuti partiamo',
  });
  assert.deepEqual(parseVoiceAction('fai un avviso che ci stanno raidando'), {
    type: 'broadcast_voice',
    messageText: 'ci stanno raidando',
  });
  assert.deepEqual(parseVoiceAction('dici a tutti che siamo pronti'), {
    type: 'broadcast_voice',
    messageText: 'siamo pronti',
  });
  assert.deepEqual(parseVoiceAction('dì a tutti che arriviamo'), {
    type: 'broadcast_voice',
    messageText: 'arriviamo',
  });
  assert.deepEqual(parseVoiceAction('dici ai ragazzi della vocale 3 che arriviamo subito'), {
    type: 'deliver_channel_message',
    channelName: 'vocale 3',
    direction: null,
    messageText: 'arriviamo subito',
  });
  assert.deepEqual(parseVoiceAction('avvisa quelli del canale sotto che ci serve aiuto'), {
    type: 'deliver_channel_message',
    channelName: null,
    direction: 'below',
    messageText: 'ci serve aiuto',
  });
  assert.deepEqual(parseVoiceAction('vai in vocale 2 e digli che partiamo'), {
    type: 'deliver_channel_message',
    channelName: 'vocale 2',
    direction: null,
    messageText: 'partiamo',
  });
  assert.deepEqual(parseVoiceAction('fai un avviso in vocale 3 che siamo pronti'), {
    type: 'deliver_channel_message',
    channelName: 'vocale 3',
    direction: null,
    messageText: 'siamo pronti',
  });

  // 2. Guards prevent web search leakage while keeping game queries clean
  assert.equal(looksLikeVoiceAction('devi fare un avviso'), true);
  assert.equal(looksLikeVoiceAction('fai un annuncio'), true);
  assert.equal(looksLikeVoiceAction('dici ai ragazzi della vocale 3'), true);
  assert.equal(hasPotentialActionSignal('fai un avviso generale'), true);
  assert.equal(hasPotentialActionSignal('dici ai ragazzi della vocale 3'), true);
  assert.equal(hasPotentialActionSignal('dove posso trovare i decoder?'), false);

  // 3. Semantic self-healing in validateRoutedAction
  assert.deepEqual(
    validateRoutedAction({ type: 'deliver_message', targetName: 'tutti', messageText: 'ciao' }),
    { type: 'broadcast_voice', messageText: 'ciao' },
  );
  assert.deepEqual(
    validateRoutedAction({ type: 'deliver_message', targetName: 'i ragazzi della vocale 3', messageText: 'arriviamo' }),
    { type: 'deliver_channel_message', channelName: 'vocale 3', direction: null, messageText: 'arriviamo' },
  );

  // 4. executeVoiceAction end-to-end with mock guild & callbacks
  const mockGuild = {
    id: 'g1',
    members: { me: null, cache: new Map(), fetchMe: async () => null },
    channels: {
      cache: new Map([
        ['cat1', { id: 'cat1', type: ChannelType.GuildCategory, rawPosition: 0 }],
        ['v1', { id: 'v1', name: '📣・Vocale #1', type: ChannelType.GuildVoice, parentId: 'cat1', rawPosition: 0 }],
        ['v3', { id: 'v3', name: '📣・Vocale #3', type: ChannelType.GuildVoice, parentId: 'cat1', rawPosition: 2 }],
      ]),
    },
  };
  const mockDb = { getGuildSettings: () => ({ style: 'napl' }) };
  const caller = { id: 'u1', displayName: 'Juky' };

  const deliveries = [];
  const chRes = await executeVoiceAction(
    { type: 'deliver_channel_message', channelName: 'vocale 3', direction: null, messageText: 'arriviamo subito' },
    {
      guild: mockGuild,
      callerMember: caller,
      currentVoiceChannelId: 'v1',
      db: mockDb,
      config: {},
      deliverVoiceMessageFn: async (payload) => {
        deliveries.push(payload);
      },
    },
  );
  assert.equal(chRes.ok, true);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].targetVoiceChannelId, 'v3');
  assert.equal(deliveries[0].targetVoiceChannelName, '📣・Vocale #3');
  assert.match(deliveries[0].text, /Juky/);
  assert.match(deliveries[0].text, /arriviamo subito/);

  const broadcasts = [];
  const bcRes = await executeVoiceAction(
    { type: 'broadcast_voice', messageText: 'partiamo ora' },
    {
      guild: mockGuild,
      callerMember: caller,
      currentVoiceChannelId: 'v1',
      db: mockDb,
      config: {},
      broadcastVoiceFn: (payload) => {
        broadcasts.push(payload);
        return 2;
      },
    },
  );
  assert.equal(bcRes.ok, true);
  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].excludeChannelId, 'v1');
  assert.equal(broadcasts[0].forceVoice, true);
  assert.equal(broadcasts[0].effect, 'radio');

  // 5. "dici a gli altri di venire a casa" + clan leader attribution (Davide & Juky)
  assert.equal(normalizeVoiceCommand('dici a gli altri di venire a casa'), 'dici agli altri di venire a casa');
  assert.deepEqual(parseVoiceAction('dici a gli altri di venire a casa'), {
    type: 'broadcast_voice',
    messageText: 'venire a casa',
    othersOnly: true,
  });
  assert.deepEqual(parseVoiceAction('avvisa gli altri canali di tornare a casa'), {
    type: 'broadcast_voice',
    messageText: 'tornare a casa',
    othersOnly: true,
  });
  assert.equal(isClanLeader({ displayName: 'Juky' }), true);
  assert.equal(isClanLeader({ displayName: 'Davide' }), true);
  assert.equal(isClanLeader({ displayName: 'Marco' }), false);
  assert.equal(formatAnnouncementSpeech({ displayName: 'Juky' }, 'venire a casa'), 'Il capo del clan Juky dice di venire a casa.');
  assert.equal(formatAnnouncementSpeech({ displayName: 'Davide' }, 'tornare a casa'), 'Il capo del clan Davide dice di tornare a casa.');
  assert.equal(formatAnnouncementSpeech({ displayName: 'Marco' }, 'venire a casa'), 'Marco dice di venire a casa.');
  assert.equal(formatAnnouncementSpeech({ displayName: 'Davide' }, 'tra 5 minuti partiamo'), 'Il capo del clan Davide dice che tra 5 minuti partiamo.');

  assert.deepEqual(
    validateRoutedAction({ type: 'deliver_message', targetName: 'gli altri', messageText: 'venire a casa' }),
    { type: 'broadcast_voice', messageText: 'venire a casa', othersOnly: true },
  );

  // executeVoiceAction with othersOnly excludes caller's channel and names the clan leader
  const leaderBroadcasts = [];
  await executeVoiceAction(
    { type: 'broadcast_voice', messageText: 'venire a casa', othersOnly: true },
    {
      guild: mockGuild,
      callerMember: { id: 'u1', displayName: 'Juky' },
      currentVoiceChannelId: 'v1',
      db: mockDb,
      config: {},
      broadcastVoiceFn: (p) => {
        leaderBroadcasts.push(p);
        return 1;
      },
    },
  );
  assert.equal(leaderBroadcasts[0].excludeChannelId, 'v1');
  assert.equal(leaderBroadcasts[0].text, 'Il capo del clan Juky dice di venire a casa.');

  const memberBroadcasts = [];
  await executeVoiceAction(
    { type: 'broadcast_voice', messageText: 'venire a casa', othersOnly: true },
    {
      guild: mockGuild,
      callerMember: { id: 'u2', displayName: 'Marco' },
      currentVoiceChannelId: 'v1',
      db: mockDb,
      config: {},
      broadcastVoiceFn: (p) => {
        memberBroadcasts.push(p);
        return 1;
      },
    },
  );
  assert.equal(memberBroadcasts[0].text, 'Marco dice di venire a casa.');

  // othersOnly with 0 other active/occupied channels does NOT speak back into caller's channel
  const emptyOthers = await executeVoiceAction(
    { type: 'broadcast_voice', messageText: 'venire a casa', othersOnly: true },
    {
      guild: mockGuild,
      callerMember: { id: 'u3', displayName: 'Davide' },
      currentVoiceChannelId: 'v1',
      db: mockDb,
      config: {},
      broadcastVoiceFn: () => 0,
    },
  );
  assert.equal(emptyOthers.ok, true);
  assert.equal(emptyOthers.forceVoice, undefined);
  assert.match(emptyOthers.message, /altri canali vocali/i);
});

test('whatsappService: persists QR config, sends ONLY to missing members, skips already-invited, handles new joiners & voice parsing', async () => {
  const tmpFile = path.join(os.tmpdir(), `napl-test-wa-qr-${Date.now()}.png`);
  fs.writeFileSync(tmpFile, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  const db = createDatabase(':memory:');
  try {
    // Missing config returns not_configured
    const uncfg = await inviteMissingMembersToWhatsapp({ guild: { id: 'g1' }, db });
    assert.equal(uncfg.ok, false);
    assert.equal(uncfg.reason, 'not_configured');

    db.upsertWhatsappConfig({
      guildId: 'g1',
      qrPath: tmpFile,
      qrFilename: 'whatsapp-qr.png',
      inviteLink: 'https://chat.whatsapp.com/test123',
      customMessage: 'Entra nel gruppo!',
    });

    const mkMember = (id, name, bot = false) => ({ id, displayName: name, user: { bot, username: name } });
    const membersMap = new Map([
      ['u1', mkMember('u1', 'Juky')],
      ['u2', mkMember('u2', 'Davide')],
      ['u3', mkMember('u3', 'Marco')],
      ['b1', mkMember('b1', 'Napoletano', true)],
    ]);
    const mockGuild = {
      id: 'g1',
      name: 'NAPL',
      members: {
        cache: membersMap,
        fetch: async () => membersMap,
      },
    };

    // Round 1: u1 & u2 succeed, u3 fails (closed DM), bot ignored
    const round1Targets = [];
    const r1 = await inviteMissingMembersToWhatsapp({
      guild: mockGuild,
      db,
      spacingMs: 0,
      sendFn: async (m) => {
        round1Targets.push(m.id);
        return m.id === 'u3' ? { ok: false, error: 'DM chiusi' } : { ok: true };
      },
    });
    assert.equal(r1.sent, 2);
    assert.equal(r1.failed, 1);
    assert.equal(r1.alreadySent, 0);
    assert.deepEqual(round1Targets.sort(), ['u1', 'u2', 'u3']);
    assert.deepEqual([...db.getWhatsappInvitedUserIds('g1')].sort(), ['u1', 'u2']);

    // Round 2: new member u4 joins, u3 opens DMs -> ONLY u3 & u4 receive QR!
    membersMap.set('u4', mkMember('u4', 'Ciro'));
    const round2Targets = [];
    const r2 = await inviteMissingMembersToWhatsapp({
      guild: mockGuild,
      db,
      spacingMs: 0,
      sendFn: async (m) => {
        round2Targets.push(m.id);
        return { ok: true };
      },
    });
    assert.equal(r2.sent, 2);
    assert.equal(r2.failed, 0);
    assert.equal(r2.missingTotal, 2);
    assert.equal(r2.alreadySent, 2);
    assert.deepEqual(round2Targets.sort(), ['u3', 'u4']);

    // Round 3: everyone already has it -> 0 DMs sent!
    const round3Targets = [];
    const r3 = await inviteMissingMembersToWhatsapp({
      guild: mockGuild,
      db,
      spacingMs: 0,
      sendFn: async (m) => {
        round3Targets.push(m.id);
        return { ok: true };
      },
    });
    assert.equal(r3.sent, 0);
    assert.equal(r3.missingTotal, 0);
    assert.equal(r3.alreadySent, 4);
    assert.equal(round3Targets.length, 0);

    // Clear one user vs all
    assert.equal(db.clearWhatsappInvites('g1', 'u1'), 1);
    assert.equal(db.getWhatsappInvitedUserIds('g1').has('u1'), false);
    assert.equal(db.getWhatsappInvitedUserIds('g1').size, 3);
    assert.equal(db.clearWhatsappInvites('g1'), 3);
    assert.equal(db.getWhatsappInvitedUserIds('g1').size, 0);
  } finally {
    db.close();
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }

  // Voice parsing & router guards
  assert.deepEqual(parseVoiceAction('invita tutti su whatsapp'), { type: 'whatsapp_invite', targetName: null });
  assert.deepEqual(parseVoiceAction('invita chi manca su whats app'), { type: 'whatsapp_invite', targetName: null });
  assert.deepEqual(parseVoiceAction('manda il qr code whatsapp'), { type: 'whatsapp_invite', targetName: null });
  assert.deepEqual(parseVoiceAction('invita Marco su whatsapp'), { type: 'whatsapp_invite', targetName: 'Marco' });
  assert.deepEqual(validateRoutedAction({ type: 'whatsapp_invite', targetName: 'tutti' }), { type: 'whatsapp_invite', targetName: null });
  assert.equal(hasPotentialActionSignal('invita tutti su whatsapp'), true);
});

test('commands: all 16 slash commands are valid and satisfy Discord limits', () => {
  const seen = new Set();
  const nameRegex = /^[\w-]{1,32}$/;

  for (const cmd of commands) {
    assert.equal(typeof cmd.execute, 'function');
    const json = cmd.data.toJSON();
    assert.match(json.name, nameRegex);
    assert.equal(json.name, json.name.toLowerCase());
    assert.equal(seen.has(json.name), false, `Nome comando duplicato: ${json.name}`);
    seen.add(json.name);
    assert.ok(json.description.length >= 1 && json.description.length <= 100, `Descrizione troppo lunga per ${json.name}`);

    const checkOptions = (options = []) => {
      assert.ok(options.length <= 25, `Troppe opzioni in ${json.name}`);
      for (const opt of options) {
        assert.ok(opt.description.length >= 1 && opt.description.length <= 100, `Descrizione opzione non valida: ${opt.name}`);
        if (opt.choices) {
          assert.ok(opt.choices.length <= 25, `Troppe choices in ${opt.name}`);
        }
        if (opt.options) {
          checkOptions(opt.options);
        }
      }
    };
    checkOptions(json.options);
  }

  assert.equal(commands.length, 16);
});
