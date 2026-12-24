import { BUILDINGS } from '../data/robrunData.js';
import { normalizeItalianNumbers } from './italianNumbers.js';
import { calculateRaid } from './raidCalculator.js';

// Verified economic cost baselines from robrun.info & robrundatabase.com:
// T1 Uncommon Decoder: $1,000 Fence value (lootable)
// T2 Epic Decoder: barter = 3x T1 ($3,000) + $10,000 cash + 1x Action Camera (~$2,000 est.) ≈ $15,000
// T3 Legendary Decoder: rare loot only (~$25,000 opportunity est.)
export const DECODER_COST_ESTIMATES = {
  uncommon: 1_000,
  epic: 15_000,
  legendary: 25_000,
};

const BUILDING_ALIASES = [
  { id: 'small_house', keys: ['small house', 'casa piccola', 'casetta'] },
  { id: 'mansion', keys: ['mansion', 'mancion', 'villa'] },
  { id: 'chem_lab', keys: ['chemical lab', 'laboratorio chimico', 'laboratorio'] },
  { id: 'large_garage', keys: ['large garage', 'garage grande'] },
  { id: 'car_garage', keys: ['car garage', 'garage'] },
  { id: 'grow_room', keys: ['grow room', 'serra'] },
  { id: 'warehouse', keys: ['warehouse', 'magazzino'] },
  { id: 'workshop', keys: ['workshop', 'officina'] },
  { id: 'trailer', keys: ['trailer', 'roulotte'] },
  { id: 'concrete_fence', keys: ['concrete fence', 'recinzione cemento'] },
  { id: 'metal_fence', keys: ['metal fence', 'recinzione metallica'] },
  { id: 'mesh_fence', keys: ['mesh fence', 'recinzione rete'] },
];

export function evaluateRaidRoi(rawQuery, isNapl = false) {
  const norm = normalizeItalianNumbers(String(rawQuery ?? ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (!/(conviene|roi|costo raid|costa raid|vale la pena|quanto spendo|spesa raid|in perdita|break even)/.test(norm)) {
    return null;
  }

  const matched = BUILDING_ALIASES.find((b) => b.keys.some((k) => norm.includes(k)));
  if (!matched) return null;

  const building = BUILDINGS.find((b) => b.id === matched.id);
  if (!building || !building.hackable) return null;

  // Parse explicit fuse count if spoken (e.g. "con 15 fusibili oro")
  let uncommon = 0;
  let epic = 0;
  let legendary = 0;
  let exotic = 0;
  let preset = 'empty';

  const countMatch = norm.match(/(\d+)\s*fusibil\w*\s*(verd\w*|uncommon|viol\w*|epic|or[oa]|legendary|ross\w*|exotic)?/i);
  if (countMatch) {
    const qty = Math.min(building.fuseSlots, Math.max(0, Number.parseInt(countMatch[1], 10)));
    const color = (countMatch[2] || 'oro').toLowerCase();
    if (/verd|uncommon/.test(color)) uncommon = qty;
    else if (/viol|epic/.test(color)) epic = qty;
    else if (/ross|exotic/.test(color)) exotic = qty;
    else legendary = qty;
    preset = 'custom';
  } else if (/(max|full|pien|legendary|oro|massim)/.test(norm)) {
    preset = 'max_legendary';
  } else if (/(exotic|ross)/.test(norm)) {
    preset = 'max_exotic';
  }

  const calc = preset === 'custom'
    ? calculateRaid({ buildingId: building.id, uncommon, epic, legendary, exotic })
    : calculateRaid({ buildingId: building.id, preset });

  const costT1 = calc.decoders.uncommon.count * DECODER_COST_ESTIMATES.uncommon;
  const costT2 = calc.decoders.epic.count * DECODER_COST_ESTIMATES.epic;
  const costT3 = calc.decoders.legendary.count * DECODER_COST_ESTIMATES.legendary;
  const cheapest = Math.min(costT1, costT2, costT3);
  const bestOption = cheapest === costT1
    ? `${calc.decoders.uncommon.count} Decoder Verdi (T1)`
    : (cheapest === costT2 ? `${calc.decoders.epic.count} Decoder Viola (T2)` : `${calc.decoders.legendary.count} Decoder Oro (T3)`);

  const fmt = (n) => `$${new Intl.NumberFormat('it-IT').format(n)}`;
  const configDesc = preset === 'custom'
    ? `con ${uncommon + epic + legendary + exotic} fusibili inseriti`
    : (preset === 'max_legendary' ? 'full Legendary' : (preset === 'max_exotic' ? 'full Exotic' : 'senza fusibili'));

  const verdict = cheapest >= 150_000
    ? (isNapl ? 'Costa assaje: attacca solo se si\' sicuro ca teneno bottino grosso!' : 'Raid molto costoso: conviene solo se sei certo di un grosso bottino in base.')
    : (cheapest >= 45_000
        ? (isNapl ? 'Costo medio: te serve na base bella piena pe\' nun ce perdere.' : 'Costo medio: serve un bottino discreto per rientrare nella spesa.')
        : (isNapl ? 'Prezzo ottimo: pure nu bottino normale te fa guadagnà.' : 'Costo basso: conviene facilmente anche con un bottino normale.'));

  const answerText =
    `💰 **ROI Raid — ${building.name}** (${configDesc}, difesa **${calc.totalDefense}**)\n` +
    `• Verdi (T1, ~$1k opp.): **${calc.decoders.uncommon.count}** → **${fmt(costT1)}** (${calc.decoders.uncommon.duration})\n` +
    `• Viola (T2, baratto ~$15k): **${calc.decoders.epic.count}** → **${fmt(costT2)}** (${calc.decoders.epic.duration})\n` +
    `• Oro (T3, stima ~$25k): **${calc.decoders.legendary.count}** → **${fmt(costT3)}** (${calc.decoders.legendary.duration})\n\n` +
    `**Break-even minimo (stima):** **${fmt(cheapest)}** (${bestOption})\n` +
    `**Verdetto:** ${verdict}`;

  const speechText = isNapl
    ? `Pe' raidà ${building.labelIt} ${configDesc} ce vonn ${calc.totalDefense} punti: spesa minima stimata ${fmt(cheapest)} cu ${bestOption}. ${verdict}`
    : `Per raidare ${building.labelIt} ${configDesc} servono ${calc.totalDefense} punti: spesa minima stimata ${fmt(cheapest)} con ${bestOption}. ${verdict}`;

  return {
    title: `ROI Raid — ${building.name}`,
    answerText,
    speechText,
    cheapest,
    totalDefense: calc.totalDefense,
    bestOption,
  };
}
