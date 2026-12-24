const TIME_BLOCKS = [
  { key: '00-04', label: '00:00–04:00', start: 0, end: 4 },
  { key: '04-08', label: '04:00–08:00', start: 4, end: 8 },
  { key: '08-12', label: '08:00–12:00', start: 8, end: 12 },
  { key: '12-16', label: '12:00–16:00', start: 12, end: 16 },
  { key: '16-20', label: '16:00–20:00', start: 16, end: 20 },
  { key: '20-24', label: '20:00–24:00', start: 20, end: 24 },
];

export function getRomeHour(ts = Date.now(), timeZone = 'Europe/Rome') {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hour12: false,
  }).format(new Date(ts));
  const h = Number.parseInt(hourStr, 10);
  return Number.isFinite(h) ? (h === 24 ? 0 : h) : 0;
}

export function recordEnemySighting({
  db,
  guildId,
  clanName,
  district,
  notes = null,
  reportedBy = null,
  timeZone = 'Europe/Rome',
  now = Date.now(),
}) {
  const hourRome = getRomeHour(now, timeZone);
  return db.addEnemySighting({
    guildId,
    clanName: String(clanName ?? '').trim(),
    district: String(district ?? '').trim(),
    notes,
    hourRome,
    reportedBy,
  });
}

export function analyzeEnemyIntel({ db, guildId, clanName }) {
  const sightings = db.listEnemySightings(guildId, clanName, 200);
  if (sightings.length === 0) {
    return {
      clanName,
      total: 0,
      peakBlock: null,
      quietBlock: null,
      topDistrict: null,
      summary: `Non ho ancora avvistamenti registrati per il clan ${clanName}.`,
    };
  }

  const blockCounts = new Map(TIME_BLOCKS.map((b) => [b.key, 0]));
  const districtCounts = new Map();

  for (const s of sightings) {
    const h = Number(s.hour_rome) || 0;
    const block = TIME_BLOCKS.find((b) => h >= b.start && h < b.end) ?? TIME_BLOCKS[0];
    blockCounts.set(block.key, (blockCounts.get(block.key) ?? 0) + 1);
    const dist = s.district || 'Ignoto';
    districtCounts.set(dist, (districtCounts.get(dist) ?? 0) + 1);
  }

  const sortedBlocks = TIME_BLOCKS.map((b) => ({ ...b, count: blockCounts.get(b.key) ?? 0 }))
    .sort((a, b) => b.count - a.count);
  const peakBlock = sortedBlocks[0];
  const quietBlock = [...sortedBlocks].reverse()[0];

  const sortedDistricts = [...districtCounts.entries()].sort((a, b) => b[1] - a[1]);
  const topDistrict = sortedDistricts[0]?.[0] ?? 'Ignoto';

  const summary =
    `Su ${sightings.length} avvistamenti di ${clanName}: zona più frequente ${topDistrict}. ` +
    `Picco attività tra ${peakBlock.label} (${peakBlock.count} volte). ` +
    `Fascia più tranquilla consigliata per raid: ${quietBlock.label}.`;

  return {
    clanName,
    total: sightings.length,
    peakBlock,
    quietBlock,
    topDistrict,
    blocks: sortedBlocks,
    summary,
  };
}
