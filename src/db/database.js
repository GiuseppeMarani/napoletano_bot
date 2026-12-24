import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_TTS_VOICE = 'it-IT-GiuseppeMultilingualNeural';

function ensureParentDir(dbPath) {
  if (dbPath === ':memory:') return;
  const dir = path.dirname(path.resolve(dbPath));
  fs.mkdirSync(dir, { recursive: true });
}

function parseJsonArray(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function createDatabase(dbPath = './data/napl-bot.sqlite') {
  ensureParentDir(dbPath);
  const db = new DatabaseSync(dbPath);

  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS guild_settings (
      guild_id TEXT PRIMARY KEY,
      style TEXT NOT NULL DEFAULT 'napoletano',
      region TEXT NOT NULL DEFAULT 'EU',
      server_name TEXT,
      wipe_weekday INTEGER,
      wipe_hour_utc INTEGER,
      wipe_minute_utc INTEGER NOT NULL DEFAULT 0,
      alerts_channel_id TEXT,
      sos_channel_id TEXT,
      patch_channel_id TEXT,
      clan_role_id TEXT,
      last_patch_gid TEXT,
      last_sitdown_alert_key TEXT,
      last_wipe_alert_key TEXT,
      tts_voice TEXT NOT NULL DEFAULT 'it-IT-GiuseppeMultilingualNeural',
      auto_voice INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS clan_members (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      ign TEXT NOT NULL,
      rank TEXT NOT NULL DEFAULT 'Recruit',
      jail_years INTEGER NOT NULL DEFAULT 0,
      district TEXT,
      plot_info TEXT,
      notes TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS sos_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT,
      author_id TEXT NOT NULL,
      district TEXT NOT NULL,
      plot TEXT,
      details TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      responders_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      resolved_by TEXT,
      resolved_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS clan_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT,
      creator_id TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      target TEXT,
      max_slots INTEGER NOT NULL,
      scheduled_text TEXT,
      participants_json TEXT NOT NULL DEFAULT '[]',
      reserves_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'open',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS voice_seen_users (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      greet_count INTEGER NOT NULL DEFAULT 0,
      last_greeted_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
  `);

  // Safe migrations for existing SQLite databases
  const cols = db.prepare('PRAGMA table_info(guild_settings)').all();
  if (!cols.some((c) => c.name === 'tts_voice')) {
    db.exec(`ALTER TABLE guild_settings ADD COLUMN tts_voice TEXT NOT NULL DEFAULT '${DEFAULT_TTS_VOICE}';`);
  }
  if (!cols.some((c) => c.name === 'auto_voice')) {
    db.exec('ALTER TABLE guild_settings ADD COLUMN auto_voice INTEGER NOT NULL DEFAULT 1;');
  }

  const DEFAULT_SETTINGS = (guildId) => ({
    guild_id: guildId,
    style: 'napoletano',
    region: 'EU',
    server_name: null,
    wipe_weekday: null,
    wipe_hour_utc: null,
    wipe_minute_utc: 0,
    alerts_channel_id: null,
    sos_channel_id: null,
    patch_channel_id: null,
    clan_role_id: null,
    last_patch_gid: null,
    last_sitdown_alert_key: null,
    last_wipe_alert_key: null,
    tts_voice: DEFAULT_TTS_VOICE,
    auto_voice: 1,
  });

  const ALLOWED_SETTINGS_KEYS = new Set([
    'style',
    'region',
    'server_name',
    'wipe_weekday',
    'wipe_hour_utc',
    'wipe_minute_utc',
    'alerts_channel_id',
    'sos_channel_id',
    'patch_channel_id',
    'clan_role_id',
    'last_patch_gid',
    'last_sitdown_alert_key',
    'last_wipe_alert_key',
    'tts_voice',
    'auto_voice',
  ]);

  const stmtGetSettings = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?');
  const stmtListGuilds = db.prepare('SELECT * FROM guild_settings');
  const stmtUpsertSettings = db.prepare(`
    INSERT INTO guild_settings (
      guild_id, style, region, server_name, wipe_weekday, wipe_hour_utc, wipe_minute_utc,
      alerts_channel_id, sos_channel_id, patch_channel_id, clan_role_id,
      last_patch_gid, last_sitdown_alert_key, last_wipe_alert_key, tts_voice, auto_voice
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      style = excluded.style,
      region = excluded.region,
      server_name = excluded.server_name,
      wipe_weekday = excluded.wipe_weekday,
      wipe_hour_utc = excluded.wipe_hour_utc,
      wipe_minute_utc = excluded.wipe_minute_utc,
      alerts_channel_id = excluded.alerts_channel_id,
      sos_channel_id = excluded.sos_channel_id,
      patch_channel_id = excluded.patch_channel_id,
      clan_role_id = excluded.clan_role_id,
      last_patch_gid = excluded.last_patch_gid,
      last_sitdown_alert_key = excluded.last_sitdown_alert_key,
      last_wipe_alert_key = excluded.last_wipe_alert_key,
      tts_voice = excluded.tts_voice,
      auto_voice = excluded.auto_voice
  `);

  const stmtUpsertMember = db.prepare(`
    INSERT INTO clan_members (guild_id, user_id, ign, rank, jail_years, district, plot_info, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      ign = excluded.ign,
      rank = excluded.rank,
      jail_years = excluded.jail_years,
      district = excluded.district,
      plot_info = excluded.plot_info,
      notes = excluded.notes,
      updated_at = excluded.updated_at
  `);
  const stmtGetMember = db.prepare('SELECT * FROM clan_members WHERE guild_id = ? AND user_id = ?');
  const stmtListMembers = db.prepare(`
    SELECT * FROM clan_members
    WHERE guild_id = ?
    ORDER BY
      CASE rank
        WHEN 'Leader' THEN 1
        WHEN 'Officer' THEN 2
        WHEN 'Fighter' THEN 3
        ELSE 4
      END,
      jail_years DESC,
      ign ASC
  `);
  const stmtListMembersByRank = db.prepare(`
    SELECT * FROM clan_members
    WHERE guild_id = ? AND rank = ?
    ORDER BY jail_years DESC, ign ASC
  `);
  const stmtRemoveMember = db.prepare('DELETE FROM clan_members WHERE guild_id = ? AND user_id = ?');

  const stmtCreateSos = db.prepare(`
    INSERT INTO sos_alerts (guild_id, channel_id, author_id, district, plot, details, status, responders_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', '[]', ?)
  `);
  const stmtSetSosMsg = db.prepare('UPDATE sos_alerts SET message_id = ? WHERE id = ?');
  const stmtGetSos = db.prepare('SELECT * FROM sos_alerts WHERE id = ?');
  const stmtUpdateSosResponders = db.prepare('UPDATE sos_alerts SET responders_json = ? WHERE id = ?');
  const stmtResolveSos = db.prepare(`
    UPDATE sos_alerts
    SET status = 'resolved', resolved_by = ?, resolved_at = ?
    WHERE id = ?
  `);

  const stmtCreateEvent = db.prepare(`
    INSERT INTO clan_events (
      guild_id, channel_id, creator_id, type, title, target, max_slots, scheduled_text,
      participants_json, reserves_json, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'open', ?)
  `);
  const stmtSetEventMsg = db.prepare('UPDATE clan_events SET message_id = ? WHERE id = ?');
  const stmtGetEvent = db.prepare('SELECT * FROM clan_events WHERE id = ?');
  const stmtUpdateEventLists = db.prepare('UPDATE clan_events SET participants_json = ?, reserves_json = ? WHERE id = ?');
  const stmtCloseEvent = db.prepare("UPDATE clan_events SET status = 'closed' WHERE id = ?");

  const stmtGetSeenUser = db.prepare('SELECT * FROM voice_seen_users WHERE guild_id = ? AND user_id = ?');
  const stmtUpsertSeenUser = db.prepare(`
    INSERT INTO voice_seen_users (guild_id, user_id, greet_count, last_greeted_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      greet_count = greet_count + 1,
      last_greeted_at = excluded.last_greeted_at
  `);

  function mapSos(row) {
    if (!row) return null;
    return {
      ...row,
      responders: parseJsonArray(row.responders_json),
    };
  }

  function mapEvent(row) {
    if (!row) return null;
    return {
      ...row,
      participants: parseJsonArray(row.participants_json),
      reserves: parseJsonArray(row.reserves_json),
    };
  }

  return {
    getGuildSettings(guildId) {
      const row = stmtGetSettings.get(guildId);
      return row
        ? { ...row, tts_voice: row.tts_voice || DEFAULT_TTS_VOICE, auto_voice: row.auto_voice === 0 ? 0 : 1 }
        : DEFAULT_SETTINGS(guildId);
    },

    upsertGuildSettings(guildId, partial = {}) {
      const current = this.getGuildSettings(guildId);
      const next = { ...current };
      for (const [key, value] of Object.entries(partial)) {
        if (ALLOWED_SETTINGS_KEYS.has(key)) {
          next[key] = value === undefined ? null : value;
        }
      }
      stmtUpsertSettings.run(
        guildId,
        next.style ?? 'napoletano',
        next.region ?? 'EU',
        next.server_name ?? null,
        next.wipe_weekday ?? null,
        next.wipe_hour_utc ?? null,
        next.wipe_minute_utc ?? 0,
        next.alerts_channel_id ?? null,
        next.sos_channel_id ?? null,
        next.patch_channel_id ?? null,
        next.clan_role_id ?? null,
        next.last_patch_gid ?? null,
        next.last_sitdown_alert_key ?? null,
        next.last_wipe_alert_key ?? null,
        next.tts_voice || DEFAULT_TTS_VOICE,
        next.auto_voice === 0 ? 0 : 1,
      );
      return this.getGuildSettings(guildId);
    },

    listConfiguredGuilds() {
      return stmtListGuilds.all().map((row) => ({ ...row }));
    },

    upsertMember({ guildId, userId, ign, rank = 'Recruit', jailYears = 0, district = null, plotInfo = null, notes = null }) {
      const now = Date.now();
      stmtUpsertMember.run(
        guildId,
        userId,
        ign,
        rank,
        Math.max(0, Math.trunc(jailYears || 0)),
        district || null,
        plotInfo || null,
        notes || null,
        now,
      );
      return this.getMember(guildId, userId);
    },

    getMember(guildId, userId) {
      const row = stmtGetMember.get(guildId, userId);
      return row ? { ...row } : null;
    },

    listMembers(guildId, rankFilter = null) {
      const rows = rankFilter
        ? stmtListMembersByRank.all(guildId, rankFilter)
        : stmtListMembers.all(guildId);
      return rows.map((row) => ({ ...row }));
    },

    removeMember(guildId, userId) {
      const res = stmtRemoveMember.run(guildId, userId);
      return res.changes > 0;
    },

    createSosAlert({ guildId, channelId, authorId, district, plot = null, details = null }) {
      const res = stmtCreateSos.run(guildId, channelId, authorId, district, plot || null, details || null, Date.now());
      return this.getSosAlert(Number(res.lastInsertRowid));
    },

    setSosMessageId(id, messageId) {
      stmtSetSosMsg.run(messageId, id);
      return this.getSosAlert(id);
    },

    getSosAlert(id) {
      return mapSos(stmtGetSos.get(id));
    },

    toggleSosResponder(id, userId) {
      const alert = this.getSosAlert(id);
      if (!alert) return null;
      if (alert.status !== 'active') return { alert, action: 'closed' };

      const exists = alert.responders.includes(userId);
      const next = exists
        ? alert.responders.filter((u) => u !== userId)
        : [...alert.responders, userId];
      stmtUpdateSosResponders.run(JSON.stringify(next), id);
      return { alert: this.getSosAlert(id), action: exists ? 'removed' : 'added' };
    },

    resolveSosAlert(id, resolvedBy) {
      const alert = this.getSosAlert(id);
      if (!alert) return null;
      if (alert.status === 'resolved') return { alert, alreadyResolved: true };
      stmtResolveSos.run(resolvedBy, Date.now(), id);
      return { alert: this.getSosAlert(id), alreadyResolved: false };
    },

    createEvent({ guildId, channelId, creatorId, type, title, target = null, maxSlots, scheduledText = null, autoJoinCreator = true }) {
      const initial = autoJoinCreator ? [creatorId] : [];
      const res = stmtCreateEvent.run(
        guildId,
        channelId,
        creatorId,
        type,
        title,
        target || null,
        maxSlots,
        scheduledText || null,
        JSON.stringify(initial),
        Date.now(),
      );
      return this.getEvent(Number(res.lastInsertRowid));
    },

    setEventMessageId(id, messageId) {
      stmtSetEventMsg.run(messageId, id);
      return this.getEvent(id);
    },

    getEvent(id) {
      return mapEvent(stmtGetEvent.get(id));
    },

    updateEventParticipation(id, userId, action) {
      const event = this.getEvent(id);
      if (!event) return null;
      if (event.status !== 'open') return { event, result: 'closed' };

      let participants = [...event.participants];
      let reserves = [...event.reserves];

      if (action === 'join') {
        if (participants.includes(userId)) {
          return { event, result: 'already_joined' };
        }
        if (participants.length >= event.max_slots) {
          if (!reserves.includes(userId)) {
            reserves.push(userId);
            stmtUpdateEventLists.run(JSON.stringify(participants), JSON.stringify(reserves), id);
            return { event: this.getEvent(id), result: 'full_moved_to_reserve' };
          }
          return { event, result: 'full_already_reserve' };
        }
        reserves = reserves.filter((u) => u !== userId);
        participants.push(userId);
        stmtUpdateEventLists.run(JSON.stringify(participants), JSON.stringify(reserves), id);
        return { event: this.getEvent(id), result: 'joined' };
      }

      if (action === 'reserve') {
        if (reserves.includes(userId)) {
          return { event, result: 'already_reserve' };
        }
        participants = participants.filter((u) => u !== userId);
        reserves.push(userId);
        stmtUpdateEventLists.run(JSON.stringify(participants), JSON.stringify(reserves), id);
        return { event: this.getEvent(id), result: 'reserved' };
      }

      if (action === 'leave') {
        const hadUser = participants.includes(userId) || reserves.includes(userId);
        if (!hadUser) {
          return { event, result: 'not_in_event' };
        }
        participants = participants.filter((u) => u !== userId);
        reserves = reserves.filter((u) => u !== userId);
        stmtUpdateEventLists.run(JSON.stringify(participants), JSON.stringify(reserves), id);
        return { event: this.getEvent(id), result: 'left' };
      }

      return { event, result: 'unknown_action' };
    },

    closeEvent(id) {
      const event = this.getEvent(id);
      if (!event) return null;
      stmtCloseEvent.run(id);
      return this.getEvent(id);
    },

    getVoiceSeenUsers(guildId, userIds = []) {
      const map = new Map();
      for (const userId of userIds) {
        if (!userId) continue;
        const row = stmtGetSeenUser.get(guildId, userId);
        if (row) map.set(userId, { ...row });
      }
      return map;
    },

    markVoiceUsersGreeted(guildId, userIds = [], now = Date.now()) {
      for (const userId of userIds) {
        if (!userId) continue;
        stmtUpsertSeenUser.run(guildId, userId, now);
      }
    },

    close() {
      db.close();
    },
  };
}
