import { BUILDINGS_BY_ID, DECODERS, DECODER_INSTALL_SECONDS, FUSES } from '../data/robrunData.js';

export function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

function toNonNegativeInt(value, fieldName) {
  const num = Number(value ?? 0);
  if (!Number.isInteger(num) || num < 0) {
    throw new Error(`Il valore di "${fieldName}" deve essere un numero intero >= 0.`);
  }
  return num;
}

export function calculateRaid({
  buildingId,
  uncommon = 0,
  epic = 0,
  legendary = 0,
  exotic = 0,
  preset = null,
}) {
  const building = BUILDINGS_BY_ID[buildingId];
  if (!building) {
    throw new Error(`Struttura sconosciuta: ${buildingId}`);
  }

  if (!building.hackable) {
    return {
      building,
      hackable: false,
      fuses: { uncommon: 0, epic: 0, legendary: 0, exotic: 0, totalCount: 0, bonusDefense: 0 },
      totalDefense: 0,
      decoders: null,
      presetUsed: preset,
    };
  }

  let fUncommon = toNonNegativeInt(uncommon, 'fusibili_verdi');
  let fEpic = toNonNegativeInt(epic, 'fusibili_viola');
  let fLegendary = toNonNegativeInt(legendary, 'fusibili_oro');
  let fExotic = toNonNegativeInt(exotic, 'fusibili_rossi');

  if (preset === 'empty') {
    fUncommon = 0;
    fEpic = 0;
    fLegendary = 0;
    fExotic = 0;
  } else if (preset === 'max_legendary') {
    fUncommon = 0;
    fEpic = 0;
    fLegendary = building.fuseSlots;
    fExotic = 0;
  } else if (preset === 'max_exotic') {
    fUncommon = 0;
    fEpic = 0;
    fLegendary = 0;
    fExotic = building.fuseSlots;
  }

  const totalFuses = fUncommon + fEpic + fLegendary + fExotic;
  if (totalFuses > building.fuseSlots) {
    throw new Error(
      `Troppi fusibili per ${building.name}: inseriti ${totalFuses}, ma gli slot disponibili sono ${building.fuseSlots}.`,
    );
  }

  const bonusDefense =
    fUncommon * FUSES.uncommon.defense +
    fEpic * FUSES.epic.defense +
    fLegendary * FUSES.legendary.defense +
    fExotic * FUSES.exotic.defense;

  const totalDefense = building.baseDefense + bonusDefense;

  const decoders = {};
  for (const [key, spec] of Object.entries(DECODERS)) {
    const count = Math.ceil(totalDefense / spec.power);
    const seconds = count * DECODER_INSTALL_SECONDS;
    decoders[key] = {
      ...spec,
      count,
      seconds,
      duration: formatDuration(seconds),
    };
  }

  return {
    building,
    hackable: true,
    fuses: {
      uncommon: fUncommon,
      epic: fEpic,
      legendary: fLegendary,
      exotic: fExotic,
      totalCount: totalFuses,
      bonusDefense,
    },
    totalDefense,
    decoders,
    presetUsed: preset,
  };
}

export function calculateJailTime(dollars) {
  const numeric = Number(dollars);
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new Error('Inserisci una cifra valida (>= 0).');
  }
  const rawYears = Math.floor(numeric / 500_000);
  const cappedYears = Math.min(rawYears, 40);
  const remainder = numeric % 500_000;
  return {
    dollars: Math.floor(numeric),
    rawYears,
    cappedYears,
    isCapped: rawYears > 40,
    nextYearMissing: 500_000 - remainder,
  };
}
