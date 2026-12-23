import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateJailTime, calculateRaid, formatDuration } from '../src/services/raidCalculator.js';
import { getBusinessSitDownStatus, getNextDistrictSitDown, getNextWipe } from '../src/services/scheduleService.js';
import { stripSteamMarkup } from '../src/services/steamService.js';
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
  assert.equal(exoticRes.totalDefense, 23); // 3 base + 20 exotic
  assert.equal(exoticRes.decoders.epic.count, 8); // ceil(23 / 3)
  assert.equal(exoticRes.decoders.legendary.count, 5); // ceil(23 / 5)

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
  // 2026-01-10T01:30:00Z -> active (01:00 -> 03:30 UTC)
  const active = getBusinessSitDownStatus(new Date('2026-01-10T01:30:00Z'));
  assert.equal(active.isActive, true);
  assert.equal(active.activeEnd.toISOString(), '2026-01-10T03:30:00.000Z');
  assert.equal(active.nextStart.toISOString(), '2026-01-10T05:00:00.000Z');

  // 2026-01-10T04:00:00Z -> inactive, next 05:00 UTC
  const inactive = getBusinessSitDownStatus(new Date('2026-01-10T04:00:00Z'));
  assert.equal(inactive.isActive, false);
  assert.equal(inactive.nextStart.toISOString(), '2026-01-10T05:00:00.000Z');

  // 2026-01-10T23:00:00Z -> active (21:00 -> 23:30 UTC), next is next day 01:00 UTC
  const late = getBusinessSitDownStatus(new Date('2026-01-10T23:00:00Z'));
  assert.equal(late.isActive, true);
  assert.equal(late.activeStart.toISOString(), '2026-01-10T21:00:00.000Z');
  assert.equal(late.nextStart.toISOString(), '2026-01-11T01:00:00.000Z');
});

test('scheduleService: District Sit-Down (EU/NA) and weekly Wipe', () => {
  const now = new Date('2026-01-06T10:00:00Z'); // Tuesday
  const eu = getNextDistrictSitDown('EU', now);
  assert.equal(eu.date.toISOString(), '2026-01-07T07:00:00.000Z');

  const na = getNextDistrictSitDown('NA', now);
  assert.equal(na.date.toISOString(), '2026-01-06T15:00:00.000Z');

  // Wipe Tuesday (2) at 17:00 UTC -> same day
  const wipeSameDay = getNextWipe(2, 17, 0, now);
  assert.equal(wipeSameDay.date.toISOString(), '2026-01-06T17:00:00.000Z');

  // Wipe Tuesday (2) at 09:00 UTC -> already passed, next week
  const wipeNextWeek = getNextWipe(2, 9, 0, now);
  assert.equal(wipeNextWeek.date.toISOString(), '2026-01-13T09:00:00.000Z');

  // Unconfigured wipe -> null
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

test('database: full SQLite CRUD lifecycle in memory', () => {
  const db = createDatabase(':memory:');
  try {
    // Guild settings
    const defaults = db.getGuildSettings('g1');
    assert.equal(defaults.style, 'napoletano');
    assert.equal(defaults.region, 'EU');

    const updated = db.upsertGuildSettings('g1', {
      style: 'serio',
      server_name: 'EU-07',
      wipe_weekday: 2,
      wipe_hour_utc: 17,
      alerts_channel_id: 'ch1',
    });
    assert.equal(updated.style, 'serio');
    assert.equal(updated.server_name, 'EU-07');
    assert.equal(db.listConfiguredGuilds().length, 1);

    // Clan members
    db.upsertMember({ guildId: 'g1', userId: 'u1', ign: 'Gennaro', rank: 'Leader', jailYears: 120, district: 'Highlands' });
    db.upsertMember({ guildId: 'g1', userId: 'u2', ign: 'Ciro', rank: 'Fighter', jailYears: 45, district: 'Fallrock' });
    const roster = db.listMembers('g1');
    assert.equal(roster.length, 2);
    assert.equal(roster[0].ign, 'Gennaro');
    assert.equal(db.listMembers('g1', 'Fighter').length, 1);
    assert.equal(db.removeMember('g1', 'u2'), true);
    assert.equal(db.listMembers('g1').length, 1);

    // SOS alert lifecycle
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

    // Party event (max 3 slots) + overflow to reserve + close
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

test('commands: all slash commands are valid and satisfy Discord limits', () => {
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

  assert.equal(commands.length, 10);
});
