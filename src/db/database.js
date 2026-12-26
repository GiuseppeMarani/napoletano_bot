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
      tts_rate TEXT NOT NULL DEFAULT '+0%',
      auto_voice INTEGER NOT NULL DEFAULT 1,
      join_greeting INTEGER NOT NULL DEFAULT 0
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

    CREATE TABLE IF NOT EXISTS lenny_unlocks (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      item_key TEXT NOT NULL,
      item_name TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id, item_key)
    );

    CREATE TABLE IF NOT EXISTS clan_inventory (
      guild_id TEXT NOT NULL,
      item_key TEXT NOT NULL,
      item_name TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, item_key)
    );

    CREATE TABLE IF NOT EXISTS member_specialties (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      specialty TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS quiz_scores (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      channel_id TEXT,
      voice_channel_id TEXT,
      text TEXT NOT NULL,
      remind_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS item_stat_snapshots (
      item_slug TEXT PRIMARY KEY,
      item_name TEXT NOT NULL,
      stats_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seen_feed_items (
      feed_key TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      url TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guild_snapshots (
      guild_id TEXT PRIMARY KEY,
      snapshot_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS map_pins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      district TEXT NOT NULL,
      plot TEXT,
      notes TEXT,
      created_by TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS enemy_sightings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      clan_name TEXT NOT NULL,
      district TEXT NOT NULL,
      notes TEXT,
      hour_rome INTEGER NOT NULL,
      reported_by TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tactical_lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      topic_key TEXT NOT NULL,
      topic_label TEXT NOT NULL,
      lesson_text TEXT NOT NULL,
      created_by TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS member_quotes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      quote_text TEXT NOT NULL,
      created_by TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS game_invite_ids (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      game_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS whatsapp_config (
      guild_id TEXT PRIMARY KEY,
      qr_path TEXT,
      qr_filename TEXT,
      invite_link TEXT,
      custom_message TEXT,
      updated_by TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS whatsapp_invites (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      username TEXT,
      sent_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
  `);

  // Safe migrations for existing SQLite databases
  const cols = db.prepare('PRAGMA table_info(guild_settings)').all();
  if (!cols.some((c) => c.name === 'tts_voice')) {
    db.exec(`ALTER TABLE guild_settings ADD COLUMN tts_voice TEXT NOT NULL DEFAULT '${DEFAULT_TTS_VOICE}';`);
  }
  if (!cols.some((c) => c.name === 'tts_rate')) {
    db.exec(`ALTER TABLE guild_settings ADD COLUMN tts_rate TEXT NOT NULL DEFAULT '+0%';`);
  }
  if (!cols.some((c) => c.name === 'auto_voice')) {
    db.exec('ALTER TABLE guild_settings ADD COLUMN auto_voice INTEGER NOT NULL DEFAULT 1;');
  }
  if (!cols.some((c) => c.name === 'join_greeting')) {
    db.exec('ALTER TABLE guild_settings ADD COLUMN join_greeting INTEGER NOT NULL DEFAULT 0;');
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
    tts_rate: '+0%',
    auto_voice: 1,
    join_greeting: 0,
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
    'tts_rate',
    'auto_voice',
    'join_greeting',
  ]);

  const stmtGetSettings = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?');
  const stmtListGuilds = db.prepare('SELECT * FROM guild_settings');
  const stmtUpsertSettings = db.prepare(`
    INSERT INTO guild_settings (
      guild_id, style, region, server_name, wipe_weekday, wipe_hour_utc, wipe_minute_utc,
      alerts_channel_id, sos_channel_id, patch_channel_id, clan_role_id,
      last_patch_gid, last_sitdown_alert_key, last_wipe_alert_key, tts_voice, tts_rate, auto_voice, join_greeting
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      tts_rate = excluded.tts_rate,
      auto_voice = excluded.auto_voice,
      join_greeting = excluded.join_greeting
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

  const stmtUpsertLenny = db.prepare(`
    INSERT INTO lenny_unlocks (guild_id, user_id, item_key, item_name, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id, item_key) DO UPDATE SET
      item_name = excluded.item_name,
      updated_at = excluded.updated_at
  `);
  const stmtDeleteLenny = db.prepare('DELETE FROM lenny_unlocks WHERE guild_id = ? AND user_id = ? AND item_key = ?');
  const stmtListLennyAll = db.prepare('SELECT * FROM lenny_unlocks WHERE guild_id = ? ORDER BY item_name ASC, updated_at DESC');
  const stmtListLennyUser = db.prepare('SELECT * FROM lenny_unlocks WHERE guild_id = ? AND user_id = ? ORDER BY item_name ASC');

  const stmtGetInv = db.prepare('SELECT * FROM clan_inventory WHERE guild_id = ? AND item_key = ?');
  const stmtListInv = db.prepare('SELECT * FROM clan_inventory WHERE guild_id = ? ORDER BY item_name ASC');
  const stmtUpsertInv = db.prepare(`
    INSERT INTO clan_inventory (guild_id, item_key, item_name, quantity, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, item_key) DO UPDATE SET
      item_name = excluded.item_name,
      quantity = excluded.quantity,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `);

  const stmtUpsertSpecialty = db.prepare(`
    INSERT INTO member_specialties (guild_id, user_id, specialty, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      specialty = excluded.specialty,
      updated_at = excluded.updated_at
  `);
  const stmtListSpecialties = db.prepare('SELECT * FROM member_specialties WHERE guild_id = ? ORDER BY updated_at DESC');

  const stmtAddQuizScore = db.prepare(`
    INSERT INTO quiz_scores (guild_id, user_id, score, correct_count, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      score = score + excluded.score,
      correct_count = correct_count + excluded.correct_count,
      updated_at = excluded.updated_at
  `);
  const stmtQuizLeaderboard = db.prepare('SELECT * FROM quiz_scores WHERE guild_id = ? ORDER BY score DESC, correct_count DESC LIMIT ?');

  const stmtCreateReminder = db.prepare(`
    INSERT INTO reminders (guild_id, user_id, channel_id, voice_channel_id, text, remind_at, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
  `);
  const stmtGetReminder = db.prepare('SELECT * FROM reminders WHERE id = ?');
  const stmtListPendingRemindersAll = db.prepare("SELECT * FROM reminders WHERE guild_id = ? AND status = 'pending' ORDER BY remind_at ASC");
  const stmtListPendingRemindersUser = db.prepare("SELECT * FROM reminders WHERE guild_id = ? AND user_id = ? AND status = 'pending' ORDER BY remind_at ASC");
  const stmtGetDueReminders = db.prepare("SELECT * FROM reminders WHERE status = 'pending' AND remind_at <= ? ORDER BY remind_at ASC");
  const stmtMarkReminderDone = db.prepare("UPDATE reminders SET status = 'done' WHERE id = ?");

  const stmtGetItemSnap = db.prepare('SELECT * FROM item_stat_snapshots WHERE item_slug = ?');
  const stmtListItemSnaps = db.prepare('SELECT * FROM item_stat_snapshots ORDER BY item_name ASC');
  const stmtUpsertItemSnap = db.prepare(`
    INSERT INTO item_stat_snapshots (item_slug, item_name, stats_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(item_slug) DO UPDATE SET
      item_name = excluded.item_name,
      stats_json = excluded.stats_json,
      updated_at = excluded.updated_at
  `);

  const stmtHasFeed = db.prepare('SELECT 1 FROM seen_feed_items WHERE feed_key = ?');
  const stmtInsertFeed = db.prepare(`
    INSERT OR IGNORE INTO seen_feed_items (feed_key, title, url, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const stmtListFeed = db.prepare('SELECT * FROM seen_feed_items ORDER BY created_at DESC LIMIT ?');

  const stmtSaveGuildSnap = db.prepare(`
    INSERT INTO guild_snapshots (guild_id, snapshot_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      snapshot_json = excluded.snapshot_json,
      updated_at = excluded.updated_at
  `);
  const stmtGetGuildSnap = db.prepare('SELECT * FROM guild_snapshots WHERE guild_id = ?');

  const stmtRecentSos = db.prepare('SELECT * FROM sos_alerts WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?');
  const stmtRecentEvents = db.prepare('SELECT * FROM clan_events WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?');

  const stmtAddPin = db.prepare(`
    INSERT INTO map_pins (guild_id, kind, label, district, plot, notes, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtListPinsAll = db.prepare('SELECT * FROM map_pins WHERE guild_id = ? ORDER BY created_at DESC');
  const stmtListPinsKind = db.prepare('SELECT * FROM map_pins WHERE guild_id = ? AND kind = ? ORDER BY created_at DESC');
  const stmtDeletePin = db.prepare('DELETE FROM map_pins WHERE guild_id = ? AND id = ?');

  const stmtAddSighting = db.prepare(`
    INSERT INTO enemy_sightings (guild_id, clan_name, district, notes, hour_rome, reported_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtListSightingsAll = db.prepare('SELECT * FROM enemy_sightings WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?');
  const stmtListSightingsClan = db.prepare('SELECT * FROM enemy_sightings WHERE guild_id = ? AND LOWER(clan_name) = LOWER(?) ORDER BY created_at DESC LIMIT ?');

  const stmtAddLesson = db.prepare(`
    INSERT INTO tactical_lessons (guild_id, topic_key, topic_label, lesson_text, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const stmtListLessonsAll = db.prepare('SELECT * FROM tactical_lessons WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?');
  const stmtListLessonsTopic = db.prepare('SELECT * FROM tactical_lessons WHERE guild_id = ? AND topic_key = ? ORDER BY created_at DESC LIMIT ?');

  const stmtAddQuote = db.prepare(`
    INSERT INTO member_quotes (guild_id, user_id, quote_text, created_by, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const stmtListQuotesAll = db.prepare('SELECT * FROM member_quotes WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?');
  const stmtListQuotesUser = db.prepare('SELECT * FROM member_quotes WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?');

  const stmtSaveGameId = db.prepare(`
    INSERT INTO game_invite_ids (guild_id, channel_id, user_id, author_name, game_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const stmtLatestGameIdAll = db.prepare(`
    SELECT * FROM game_invite_ids WHERE guild_id = ? ORDER BY created_at DESC, id DESC LIMIT 1
  `);
  const stmtLatestGameIdCh = db.prepare(`
    SELECT * FROM game_invite_ids WHERE guild_id = ? AND channel_id = ? ORDER BY created_at DESC, id DESC LIMIT 1
  `);
  const stmtLatestGameIdUser = db.prepare(`
    SELECT * FROM game_invite_ids WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1
  `);
  const stmtLatestGameIdChUser = db.prepare(`
    SELECT * FROM game_invite_ids WHERE guild_id = ? AND channel_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1
  `);

  const stmtGetWhatsappConfig = db.prepare('SELECT * FROM whatsapp_config WHERE guild_id = ?');
  const stmtUpsertWhatsappConfig = db.prepare(`
    INSERT INTO whatsapp_config (guild_id, qr_path, qr_filename, invite_link, custom_message, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      qr_path = excluded.qr_path,
      qr_filename = excluded.qr_filename,
      invite_link = excluded.invite_link,
      custom_message = excluded.custom_message,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `);
  const stmtMarkWhatsappInvite = db.prepare(`
    INSERT INTO whatsapp_invites (guild_id, user_id, username, sent_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      username = excluded.username,
      sent_at = excluded.sent_at
  `);
  const stmtListWhatsappInvites = db.prepare('SELECT * FROM whatsapp_invites WHERE guild_id = ? ORDER BY sent_at DESC');
  const stmtClearWhatsappInvitesAll = db.prepare('DELETE FROM whatsapp_invites WHERE guild_id = ?');
  const stmtClearWhatsappInviteOne = db.prepare('DELETE FROM whatsapp_invites WHERE guild_id = ? AND user_id = ?');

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
        ? {
            ...row,
            tts_voice: row.tts_voice || DEFAULT_TTS_VOICE,
            tts_rate: row.tts_rate || '+0%',
            auto_voice: row.auto_voice === 0 ? 0 : 1,
          }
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
        next.tts_rate || '+0%',
        next.auto_voice === 0 ? 0 : 1,
        next.join_greeting === 1 ? 1 : 0,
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

    setLennyUnlock(guildId, userId, itemKey, itemName) {
      const key = String(itemKey ?? '').trim().toLowerCase();
      stmtUpsertLenny.run(guildId, userId, key, String(itemName ?? key).trim(), Date.now());
      return { guild_id: guildId, user_id: userId, item_key: key, item_name: String(itemName ?? key).trim() };
    },

    removeLennyUnlock(guildId, userId, itemKey) {
      const res = stmtDeleteLenny.run(guildId, userId, String(itemKey ?? '').trim().toLowerCase());
      return res.changes > 0;
    },

    listLennyUnlocks(guildId, userId = null) {
      const rows = userId
        ? stmtListLennyUser.all(guildId, userId)
        : stmtListLennyAll.all(guildId);
      return rows.map((r) => ({ ...r }));
    },

    findLennyHolders(guildId, queryKey) {
      const q = String(queryKey ?? '').trim().toLowerCase();
      if (!q) return [];
      return this.listLennyUnlocks(guildId).filter(
        (r) => r.item_key.includes(q) || r.item_name.toLowerCase().includes(q) || q.includes(r.item_key),
      );
    },

    setInventoryItem(guildId, itemKey, itemName, quantity, userId = null) {
      const key = String(itemKey ?? '').trim().toLowerCase();
      const qty = Math.max(0, Math.trunc(Number(quantity) || 0));
      const name = String(itemName ?? key).trim();
      stmtUpsertInv.run(guildId, key, name, qty, userId, Date.now());
      return { ...stmtGetInv.get(guildId, key) };
    },

    adjustInventoryItem(guildId, itemKey, itemName, delta, userId = null) {
      const key = String(itemKey ?? '').trim().toLowerCase();
      const existing = stmtGetInv.get(guildId, key);
      const nextQty = Math.max(0, (existing?.quantity ?? 0) + Math.trunc(Number(delta) || 0));
      const name = String(itemName || existing?.item_name || key).trim();
      stmtUpsertInv.run(guildId, key, name, nextQty, userId, Date.now());
      return { ...stmtGetInv.get(guildId, key) };
    },

    getInventoryItem(guildId, queryKey) {
      const q = String(queryKey ?? '').trim().toLowerCase();
      if (!q) return null;
      const exact = stmtGetInv.get(guildId, q);
      if (exact) return { ...exact };
      const all = this.listInventory(guildId);
      return all.find((r) => r.item_key.includes(q) || r.item_name.toLowerCase().includes(q) || q.includes(r.item_key)) ?? null;
    },

    listInventory(guildId) {
      return stmtListInv.all(guildId).map((r) => ({ ...r }));
    },

    setMemberSpecialty(guildId, userId, specialty) {
      const clean = String(specialty ?? '').trim().slice(0, 80);
      stmtUpsertSpecialty.run(guildId, userId, clean, Date.now());
      return { guild_id: guildId, user_id: userId, specialty: clean };
    },

    listMemberSpecialties(guildId) {
      return stmtListSpecialties.all(guildId).map((r) => ({ ...r }));
    },

    findMembersBySpecialty(guildId, query) {
      const q = String(query ?? '').trim().toLowerCase();
      if (!q) return [];
      return this.listMemberSpecialties(guildId).filter((r) => r.specialty.toLowerCase().includes(q));
    },

    addQuizScore(guildId, userId, points = 10, isCorrect = true) {
      stmtAddQuizScore.run(guildId, userId, Math.trunc(points), isCorrect ? 1 : 0, Date.now());
      return this.getQuizLeaderboard(guildId, 20).find((r) => r.user_id === userId) ?? null;
    },

    getQuizLeaderboard(guildId, limit = 10) {
      return stmtQuizLeaderboard.all(guildId, Math.max(1, Math.trunc(limit))).map((r) => ({ ...r }));
    },

    createReminder({ guildId, userId, channelId = null, voiceChannelId = null, text, remindAt }) {
      const res = stmtCreateReminder.run(
        guildId,
        userId,
        channelId,
        voiceChannelId,
        String(text ?? '').trim().slice(0, 300),
        Math.trunc(remindAt),
        Date.now(),
      );
      return { ...stmtGetReminder.get(Number(res.lastInsertRowid)) };
    },

    listPendingReminders(guildId, userId = null) {
      const rows = userId
        ? stmtListPendingRemindersUser.all(guildId, userId)
        : stmtListPendingRemindersAll.all(guildId);
      return rows.map((r) => ({ ...r }));
    },

    getDueReminders(now = Date.now()) {
      return stmtGetDueReminders.all(Math.trunc(now)).map((r) => ({ ...r }));
    },

    markReminderDone(id) {
      stmtMarkReminderDone.run(id);
    },

    getItemStatSnapshot(slug) {
      const row = stmtGetItemSnap.get(slug);
      if (!row) return null;
      try {
        return { ...row, stats: JSON.parse(row.stats_json || '{}') };
      } catch {
        return { ...row, stats: {} };
      }
    },

    upsertItemStatSnapshot(slug, itemName, statsObj) {
      stmtUpsertItemSnap.run(slug, itemName, JSON.stringify(statsObj ?? {}), Date.now());
    },

    listItemStatSnapshots() {
      return stmtListItemSnaps.all().map((r) => {
        try {
          return { ...r, stats: JSON.parse(r.stats_json || '{}') };
        } catch {
          return { ...r, stats: {} };
        }
      });
    },

    hasSeenFeedItem(key) {
      return Boolean(stmtHasFeed.get(key));
    },

    markFeedItemSeen(key, title, url = null) {
      stmtInsertFeed.run(key, String(title ?? '').slice(0, 200), url, Date.now());
    },

    listRecentFeedItems(limit = 10) {
      return stmtListFeed.all(Math.max(1, Math.trunc(limit))).map((r) => ({ ...r }));
    },

    saveGuildSnapshot(guildId, snapshotObj) {
      stmtSaveGuildSnap.run(guildId, JSON.stringify(snapshotObj ?? {}), Date.now());
    },

    getGuildSnapshot(guildId) {
      const row = stmtGetGuildSnap.get(guildId);
      if (!row) return null;
      try {
        return { ...row, snapshot: JSON.parse(row.snapshot_json || '{}') };
      } catch {
        return null;
      }
    },

    listRecentSosAlerts(guildId, limit = 5) {
      return stmtRecentSos.all(guildId, Math.max(1, Math.trunc(limit))).map(mapSos);
    },

    listRecentEvents(guildId, limit = 5) {
      return stmtRecentEvents.all(guildId, Math.max(1, Math.trunc(limit))).map(mapEvent);
    },

    addMapPin({ guildId, kind = 'enemy', label, district, plot = null, notes = null, createdBy = null }) {
      const normalizedKind = kind === 'ally' ? 'ally' : 'enemy';
      const res = stmtAddPin.run(
        guildId,
        normalizedKind,
        String(label ?? '').trim().slice(0, 60),
        String(district ?? '').trim().slice(0, 40),
        plot ? String(plot).trim().slice(0, 40) : null,
        notes ? String(notes).trim().slice(0, 200) : null,
        createdBy,
        Date.now(),
      );
      return { id: Number(res.lastInsertRowid), guild_id: guildId, kind: normalizedKind, label, district, plot, notes };
    },

    listMapPins(guildId, kind = null) {
      const rows = kind ? stmtListPinsKind.all(guildId, kind) : stmtListPinsAll.all(guildId);
      return rows.map((r) => ({ ...r }));
    },

    removeMapPin(guildId, id) {
      return stmtDeletePin.run(guildId, Number(id)).changes > 0;
    },

    addEnemySighting({ guildId, clanName, district, notes = null, hourRome = 0, reportedBy = null }) {
      const res = stmtAddSighting.run(
        guildId,
        String(clanName ?? '').trim().slice(0, 40),
        String(district ?? '').trim().slice(0, 40),
        notes ? String(notes).trim().slice(0, 200) : null,
        Math.max(0, Math.min(23, Math.trunc(Number(hourRome) || 0))),
        reportedBy,
        Date.now(),
      );
      return { id: Number(res.lastInsertRowid), clan_name: clanName, district, hour_rome: hourRome };
    },

    listEnemySightings(guildId, clanName = null, limit = 100) {
      const rows = clanName
        ? stmtListSightingsClan.all(guildId, String(clanName).trim(), Math.max(1, Math.trunc(limit)))
        : stmtListSightingsAll.all(guildId, Math.max(1, Math.trunc(limit)));
      return rows.map((r) => ({ ...r }));
    },

    addTacticalLesson({ guildId, topicKey, topicLabel, lessonText, createdBy = null }) {
      const key = String(topicKey ?? '').trim().toLowerCase().slice(0, 40);
      const res = stmtAddLesson.run(
        guildId,
        key,
        String(topicLabel ?? key).trim().slice(0, 60),
        String(lessonText ?? '').trim().slice(0, 300),
        createdBy,
        Date.now(),
      );
      return { id: Number(res.lastInsertRowid), topic_key: key, topic_label: topicLabel, lesson_text: lessonText };
    },

    listTacticalLessons(guildId, topicKey = null, limit = 10) {
      const rows = topicKey
        ? stmtListLessonsTopic.all(guildId, String(topicKey).trim().toLowerCase(), Math.max(1, Math.trunc(limit)))
        : stmtListLessonsAll.all(guildId, Math.max(1, Math.trunc(limit)));
      return rows.map((r) => ({ ...r }));
    },

    addMemberQuote({ guildId, userId, quoteText, createdBy = null }) {
      const res = stmtAddQuote.run(
        guildId,
        userId,
        String(quoteText ?? '').trim().slice(0, 280),
        createdBy,
        Date.now(),
      );
      return { id: Number(res.lastInsertRowid), user_id: userId, quote_text: quoteText };
    },

    listMemberQuotes(guildId, userId = null, limit = 30) {
      const rows = userId
        ? stmtListQuotesUser.all(guildId, userId, Math.max(1, Math.trunc(limit)))
        : stmtListQuotesAll.all(guildId, Math.max(1, Math.trunc(limit)));
      return rows.map((r) => ({ ...r }));
    },

    saveGameInviteId({ guildId, channelId, userId, authorName, gameId, createdAt = Date.now() }) {
      const res = stmtSaveGameId.run(
        guildId,
        channelId,
        userId,
        String(authorName ?? 'Giocatore').trim().slice(0, 80),
        String(gameId ?? '').trim(),
        Math.trunc(createdAt),
      );
      return { id: Number(res.lastInsertRowid), guild_id: guildId, channel_id: channelId, user_id: userId, author_name: authorName, game_id: gameId, created_at: createdAt };
    },

    getLatestGameInviteId(guildId, { channelId = null, userId = null } = {}) {
      let row;
      if (channelId && userId) row = stmtLatestGameIdChUser.get(guildId, channelId, userId);
      else if (channelId) row = stmtLatestGameIdCh.get(guildId, channelId);
      else if (userId) row = stmtLatestGameIdUser.get(guildId, userId);
      else row = stmtLatestGameIdAll.get(guildId);
      return row ? { ...row } : null;
    },

    getWhatsappConfig(guildId) {
      const row = stmtGetWhatsappConfig.get(guildId);
      return row ? { ...row } : null;
    },

    upsertWhatsappConfig({ guildId, qrPath, qrFilename, inviteLink = null, customMessage = null, updatedBy = null }) {
      stmtUpsertWhatsappConfig.run(
        guildId,
        qrPath ?? null,
        qrFilename ?? 'whatsapp-qr.png',
        inviteLink ?? null,
        customMessage ?? null,
        updatedBy ?? null,
        Date.now(),
      );
      return this.getWhatsappConfig(guildId);
    },

    markWhatsappInviteSent({ guildId, userId, username = null, sentAt = Date.now() }) {
      stmtMarkWhatsappInvite.run(
        guildId,
        userId,
        username ? String(username).trim().slice(0, 80) : null,
        Math.trunc(sentAt),
      );
    },

    getWhatsappInvitedUserIds(guildId) {
      return new Set(stmtListWhatsappInvites.all(guildId).map((r) => r.user_id));
    },

    listWhatsappInvites(guildId) {
      return stmtListWhatsappInvites.all(guildId).map((r) => ({ ...r }));
    },

    clearWhatsappInvites(guildId, userId = null) {
      const res = userId
        ? stmtClearWhatsappInviteOne.run(guildId, userId)
        : stmtClearWhatsappInvitesAll.run(guildId);
      return Number(res.changes ?? 0);
    },

    close() {
      db.close();
    },
  };
}
