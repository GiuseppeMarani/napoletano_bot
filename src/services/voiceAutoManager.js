import { ChannelType, Events } from 'discord.js';
import { getAllWorkers, getWorkersForGuild } from './voicePool.js';
import {
  getGuildVoiceStatuses,
  joinGuildVoice,
  leaveVoiceChannel,
  pruneDeadSessions,
  setUnexpectedDisconnectHandler,
} from './voiceService.js';

const JOIN_DEBOUNCE_MS = 1_500;
const LEAVE_GRACE_MS = 15_000;
const WATCHDOG_INTERVAL_MS = 15_000;
const REJOIN_DELAY_MS = 2_500;

export function countHumanMembers(channel, { extraBotIds = null } = {}) {
  if (!channel) return 0;
  const humans = new Set();

  if (channel.members) {
    for (const [key, member] of channel.members.entries()) {
      const id = member?.id ?? key;
      if (!member?.user?.bot && !extraBotIds?.has(id)) {
        humans.add(id);
      }
    }
  }

  const voiceStates = channel.guild?.voiceStates?.cache;
  if (voiceStates) {
    const usersCache = channel.guild?.client?.users?.cache;
    for (const vs of voiceStates.values()) {
      if (vs.channelId !== channel.id) continue;
      if (vs.member?.user?.bot === true) continue;
      if (usersCache?.get(vs.id)?.bot === true) continue;
      if (extraBotIds?.has(vs.id)) continue;
      humans.add(vs.id);
    }
  }

  return humans.size;
}

export function shouldAutoJoinChannel({
  channel,
  guildAfkChannelId = null,
  activeCount = 0,
  pendingCount = 0,
  maxChannels = 4,
  autoEnabled = true,
  alreadyActiveOrPending = false,
  extraBotIds = null,
}) {
  if (!autoEnabled) return false;
  if (!channel) return false;
  if (channel.type !== ChannelType.GuildVoice) return false;
  if (guildAfkChannelId && channel.id === guildAfkChannelId) return false;
  if (alreadyActiveOrPending) return false;
  if (countHumanMembers(channel, { extraBotIds }) < 1) return false;
  if (activeCount + pendingCount >= maxChannels) return false;
  return true;
}

function resolveVoiceTextChannel(channel, settings) {
  // Prefer the voice channel's own integrated text chat so each channel stays completely isolated
  if (typeof channel.isTextBased === 'function' && channel.isTextBased() && typeof channel.send === 'function') {
    return channel;
  }
  if (settings?.alerts_channel_id) {
    return channel.guild?.channels?.cache?.get(settings.alerts_channel_id) ?? null;
  }
  return null;
}

export function initAutoVoiceManager(primaryClient, db, config) {
  const pendingJoinTimers = new Map(); // voiceChannelId -> Timeout
  const pendingLeaveTimers = new Map(); // voiceChannelId -> Timeout
  const joiningNow = new Set(); // voiceChannelId

  function cancelTimer(map, channelId) {
    const timer = map.get(channelId);
    if (timer) {
      clearTimeout(timer);
      map.delete(channelId);
    }
  }

  function getWorkerBotIds() {
    const ids = new Set();
    for (const w of getAllWorkers()) {
      if (w.client?.user?.id) ids.add(w.client.user.id);
    }
    return ids;
  }

  function countPendingForGuild(guildId) {
    let count = 0;
    for (const [chId] of pendingJoinTimers) {
      const ch = primaryClient.channels.cache.get(chId);
      if (ch?.guildId === guildId) count += 1;
    }
    for (const chId of joiningNow) {
      if (pendingJoinTimers.has(chId)) continue;
      const ch = primaryClient.channels.cache.get(chId);
      if (ch?.guildId === guildId) count += 1;
    }
    return count;
  }

  function scheduleAutoJoin(channel, { silentJoin = false, delayMs = JOIN_DEBOUNCE_MS } = {}) {
    if (!channel?.guild) return;
    const guild = channel.guild;
    const settings = db.getGuildSettings(guild.id);
    const status = getGuildVoiceStatuses(guild.id);
    const workerCount = getWorkersForGuild(guild.id).length;
    const maxChannels = Math.min(config.autoVoiceMaxChannels ?? 4, workerCount);
    const extraBotIds = getWorkerBotIds(guild.id);

    cancelTimer(pendingLeaveTimers, channel.id);

    const isActive = status.sessions.some((s) => s.channelId === channel.id);
    const alreadyActiveOrPending = isActive || pendingJoinTimers.has(channel.id) || joiningNow.has(channel.id);

    const allowed = shouldAutoJoinChannel({
      channel,
      guildAfkChannelId: guild.afkChannelId ?? null,
      activeCount: status.sessions.length,
      pendingCount: countPendingForGuild(guild.id),
      maxChannels,
      autoEnabled: settings.auto_voice !== 0,
      alreadyActiveOrPending,
      extraBotIds,
    });

    if (!allowed) return;

    const timer = setTimeout(async () => {
      pendingJoinTimers.delete(channel.id);
      const freshChannel = guild.channels.cache.get(channel.id);
      if (!freshChannel) return;

      const freshSettings = db.getGuildSettings(guild.id);
      const freshStatus = getGuildVoiceStatuses(guild.id);
      const freshMax = Math.min(config.autoVoiceMaxChannels ?? 4, getWorkersForGuild(guild.id).length);
      const freshActive = freshStatus.sessions.some((s) => s.channelId === channel.id);
      const freshBotIds = getWorkerBotIds(guild.id);

      const stillAllowed = shouldAutoJoinChannel({
        channel: freshChannel,
        guildAfkChannelId: guild.afkChannelId ?? null,
        activeCount: freshStatus.sessions.length,
        pendingCount: countPendingForGuild(guild.id),
        maxChannels: freshMax,
        autoEnabled: freshSettings.auto_voice !== 0,
        alreadyActiveOrPending: freshActive || joiningNow.has(channel.id),
        extraBotIds: freshBotIds,
      });
      if (!stillAllowed) return;

      joiningNow.add(channel.id);
      try {
        const textChannel = resolveVoiceTextChannel(freshChannel, freshSettings);
        const info = await joinGuildVoice({
          guildId: guild.id,
          voiceChannelId: freshChannel.id,
          voiceChannelName: freshChannel.name,
          textChannel,
          db,
          config,
          moveIfBusy: false,
          silentJoin,
        });
        console.log(`[auto-voice] ✅ Entrato automaticamente in "${info.channelName}" con ${info.workerTag}${silentJoin ? ' (silenzioso)' : ''}`);
      } catch (err) {
        console.warn(`[auto-voice] ⚠️ Impossibile entrare in "${freshChannel.name}":`, err.message);
      } finally {
        joiningNow.delete(channel.id);
      }
    }, delayMs);

    timer.unref?.();
    pendingJoinTimers.set(channel.id, timer);
  }

  function scheduleAutoLeave(channel) {
    if (!channel?.guild) return;
    const guild = channel.guild;
    const extraBotIds = getWorkerBotIds(guild.id);
    cancelTimer(pendingJoinTimers, channel.id);

    if (countHumanMembers(channel, { extraBotIds }) > 0) return;

    const status = getGuildVoiceStatuses(guild.id);
    const isActive = status.sessions.some((s) => s.channelId === channel.id);
    if (!isActive || pendingLeaveTimers.has(channel.id)) return;

    const timer = setTimeout(() => {
      pendingLeaveTimers.delete(channel.id);
      const freshChannel = guild.channels.cache.get(channel.id);
      const freshBotIds = getWorkerBotIds(guild.id);
      if (freshChannel && countHumanMembers(freshChannel, { extraBotIds: freshBotIds }) > 0) return;

      const res = leaveVoiceChannel({ guildId: guild.id, voiceChannelId: channel.id });
      if (res.ok) {
        console.log(`[auto-voice] 👋 Uscito automaticamente da "${res.channelName}" (canale vuoto).`);
      }
    }, LEAVE_GRACE_MS);

    timer.unref?.();
    pendingLeaveTimers.set(channel.id, timer);
  }

  setUnexpectedDisconnectHandler(({ guildId, voiceChannelId, voiceChannelName, reason }) => {
    const guild = primaryClient.guilds.cache.get(guildId);
    const freshChannel = guild?.channels?.cache?.get(voiceChannelId);
    if (!freshChannel) return;
    const settings = db.getGuildSettings(guildId);
    if (settings.auto_voice === 0) return;
    const extraBotIds = getWorkerBotIds(guildId);
    if (countHumanMembers(freshChannel, { extraBotIds }) < 1) return;

    console.log(`[auto-voice] 🔄 Disconnessione imprevista da "${voiceChannelName}" (${reason}) con utenti ancora presenti: rientro silenzioso...`);
    scheduleAutoJoin(freshChannel, { silentJoin: true, delayMs: REJOIN_DELAY_MS });
  });

  function onVoiceStateUpdate(oldState, newState) {
    const member = newState.member ?? oldState.member;
    if (member?.user?.bot) return;
    if (oldState.channelId === newState.channelId) return;

    if (newState.channel) {
      scheduleAutoJoin(newState.channel);
    }
    if (oldState.channel) {
      scheduleAutoLeave(oldState.channel);
    }
  }

  primaryClient.on(Events.VoiceStateUpdate, onVoiceStateUpdate);

  function sweepOccupiedChannels({ silentJoin = false } = {}) {
    for (const guild of primaryClient.guilds.cache.values()) {
      const settings = db.getGuildSettings(guild.id);
      if (settings.auto_voice === 0) continue;

      pruneDeadSessions(guild);
      const extraBotIds = getWorkerBotIds(guild.id);
      const maxChannels = Math.min(config.autoVoiceMaxChannels ?? 4, getWorkersForGuild(guild.id).length);

      const occupied = [...guild.channels.cache.values()]
        .filter((ch) => ch.type === ChannelType.GuildVoice && ch.id !== guild.afkChannelId && countHumanMembers(ch, { extraBotIds }) >= 1)
        .sort((a, b) => countHumanMembers(b, { extraBotIds }) - countHumanMembers(a, { extraBotIds }))
        .slice(0, maxChannels);

      const currentStatus = getGuildVoiceStatuses(guild.id);
      const currentActiveIds = new Set(currentStatus.sessions.map((s) => s.channelId));
      const waitingOccupied = occupied.filter((ch) => !currentActiveIds.has(ch.id));

      for (const s of currentStatus.sessions) {
        const ch = guild.channels.cache.get(s.channelId);
        if (!ch || countHumanMembers(ch, { extraBotIds }) === 0) {
          if (waitingOccupied.length > 0 && currentStatus.freeWorkers === 0) {
            const res = leaveVoiceChannel({ guildId: guild.id, voiceChannelId: s.channelId });
            if (res.ok) {
              console.log(`[auto-voice] 🔁 Liberato worker da "${res.channelName}" (vuoto) per canale occupato.`);
            }
          } else if (ch) {
            scheduleAutoLeave(ch);
          }
        }
      }

      const freshActiveIds = new Set(getGuildVoiceStatuses(guild.id).sessions.map((s) => s.channelId));
      const unserved = occupied.filter((ch) => !freshActiveIds.has(ch.id));
      unserved.forEach((ch, idx) => {
        const baseDelay = silentJoin ? 400 : JOIN_DEBOUNCE_MS;
        scheduleAutoJoin(ch, { silentJoin, delayMs: baseDelay + idx * 450 });
      });
    }
  }

  const watchdogTimer = setInterval(() => {
    sweepOccupiedChannels({ silentJoin: true });
  }, WATCHDOG_INTERVAL_MS);
  watchdogTimer.unref?.();

  function stop() {
    clearInterval(watchdogTimer);
    setUnexpectedDisconnectHandler(null);
    primaryClient.off(Events.VoiceStateUpdate, onVoiceStateUpdate);
    for (const timer of pendingJoinTimers.values()) clearTimeout(timer);
    for (const timer of pendingLeaveTimers.values()) clearTimeout(timer);
    pendingJoinTimers.clear();
    pendingLeaveTimers.clear();
    joiningNow.clear();
  }

  return { sweepOccupiedChannels, stop };
}
