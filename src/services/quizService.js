import { normalizeItalianNumbers } from './italianNumbers.js';

export const QUIZ_QUESTIONS = [
  { id: 'dec_sec', q: 'Quanti secondi impiega un singolo decoder per essere installato?', a: '12 secondi', accepted: ['12', 'dodici'] },
  { id: 'exotic_fuse', q: 'Quanti punti difesa aggiunge un fusibile Exotic rosso per slot?', a: '+20 punti', accepted: ['20', 'venti'] },
  { id: 'leg_fuse', q: 'Quanti punti difesa aggiunge un fusibile Legendary oro?', a: '+5 punti', accepted: ['5', 'cinque'] },
  { id: 'epic_fuse', q: 'Quanti punti difesa aggiunge un fusibile Epic viola?', a: '+3 punti', accepted: ['3', 'tre'] },
  { id: 'sh_empty_gold', q: 'Quanti decoder oro servono per una Small House senza fusibili?', a: '3 decoder oro', accepted: ['3', 'tre'] },
  { id: 'sh_base_def', q: 'Quanta difesa base ha una Small House senza fusibili?', a: '15 punti', accepted: ['15', 'quindici'] },
  { id: 'mansion_slots', q: 'Quanti slot fusibili ha una Mansion?', a: '42 slot', accepted: ['42', 'quarantadue'] },
  { id: 'bank_loc', q: 'In quale quartiere di Looty Bay si trova la Banca?', a: 'Downtown', accepted: ['downtown', 'est', 'isola est'] },
  { id: 'hotel_loc', q: 'In quale quartiere si trova il Grand Hotel?', a: 'Sunny Beach', accepted: ['sunny beach', 'sunny', 'sud ovest'] },
  { id: 'gallery_loc', q: 'In quale isola centrale si trovano Galleria d\'Arte e Polizia?', a: 'Palmside', accepted: ['palmside'] },
  { id: 'hotel_tool', q: 'Quale gadget serve per disattivare la sicurezza dell\'auto Buletti al Grand Hotel?', a: 'Jammer', accepted: ['jammer', 'disturbatore'] },
  { id: 'art_tool', q: 'Quale strumento serve per aprire le teche dell\'Art Gallery?', a: 'Glass Cutter', accepted: ['glass cutter', 'tagliavetro'] },
  { id: 'npc_wanted', q: 'Quanti punti Wanted prendi se uccidi un NPC civile?', a: '+4 punti', accepted: ['4', 'quattro'] },
  { id: 'wanted_max', q: 'Qual è il livello massimo di Wanted (Most Wanted)?', a: '10', accepted: ['10', 'dieci'] },
  { id: 'bribe_max', q: 'Qual è la tangente massima in dollari per uscire dall\'arresto?', a: '200.000 dollari', accepted: ['200000', '200 mila', '200k', 'duecentomila'] },
  { id: 'party_max', q: 'Qual è il limite massimo di giocatori in un party su ROB RUN?', a: '3 giocatori', accepted: ['3', 'tre'] },
  { id: 'gov_dist', q: 'Quale distretto devi controllare per diventare Shadow Governor?', a: 'Highlands', accepted: ['highlands'] },
  { id: 'clan_cost', q: 'Quanti soldi puliti in banca servono per creare un clan?', a: '5.000', accepted: ['5000', '5 mila', '5k', 'cinquemila'] },
  { id: 'clan_tag', q: 'Da quanti caratteri è composto il tag obbligatorio del clan?', a: '4 caratteri', accepted: ['4', 'quattro'] },
  { id: 'clan_cd', q: 'Quante ore di cooldown hai quando esci da un clan?', a: '8 ore', accepted: ['8', 'otto'] },
  { id: 'jail_cap', q: 'Qual è il limite massimo di anni di prigione farmabili al giorno per server?', a: '40 anni', accepted: ['40', 'quaranta'] },
  { id: 'jail_unit', q: 'Ogni quanti dollari sequestrati dai Federali ottieni circa 1 anno di prigione?', a: '500.000 dollari', accepted: ['500000', '500 mila', '500k', 'mezzo milione'] },
  { id: 'red_armor', q: 'Come si chiama l\'armatura Exotic rossa trovabile solo nel loot?', a: 'Bastion Body Armor', accepted: ['bastion', 'rossa', 'red'] },
  { id: 'plate_item', q: 'Con quale oggetto ripristini i segmenti dell\'armatura in campo?', a: 'Steel Plates', accepted: ['steel plate', 'steel plates', 'piastre', 'placche'] },
  { id: 'safe_key', q: 'Quale chiave serve per aprire le casseforti interne dentro una base?', a: 'Master Key', accepted: ['master key', 'chiave master', 'chiave maestra'] },
  { id: 'wipe_days', q: 'Ogni quanti giorni avviene il wipe settimanale (Federal Raid)?', a: '7 giorni', accepted: ['7', 'sette'] },
  { id: 'business_count', q: 'Quanti Business conquistabili ci sono a Looty Bay?', a: '22', accepted: ['22', 'ventidue'] },
];

const SPOKEN_NUM_MAP = [
  [/\bquarantadue\b/g, '42'],
  [/\bventidue\b/g, '22'],
  [/\bcinquemila\b/g, '5000'],
  [/\bduecentomila\b/g, '200000'],
  [/\bmezzo milione\b/g, '500000'],
  [/\bquaranta\b/g, '40'],
  [/\bventi\b/g, '20'],
  [/\bquindici\b/g, '15'],
  [/\bdodici\b/g, '12'],
  [/\bdieci\b/g, '10'],
  [/\botto\b/g, '8'],
  [/\bsette\b/g, '7'],
  [/\bcinque\b/g, '5'],
  [/\bquattro\b/g, '4'],
  [/\btre\b/g, '3'],
  [/\b(\d+)\s*mila\b/g, '$1000'],
  [/\b(\d+)k\b/g, '$1000'],
];

function normalizeQuizText(text) {
  let out = normalizeItalianNumbers(String(text ?? ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [pattern, repl] of SPOKEN_NUM_MAP) {
    out = out.replace(pattern, repl);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function pickQuizQuestion(excludeIds = [], randomFn = Math.random) {
  const excluded = new Set(excludeIds);
  const pool = QUIZ_QUESTIONS.filter((q) => !excluded.has(q.id));
  const list = pool.length > 0 ? pool : QUIZ_QUESTIONS;
  const idx = Math.min(list.length - 1, Math.floor(randomFn() * list.length));
  return list[idx];
}

export function isQuizGiveUp(text) {
  const norm = normalizeQuizText(text);
  return /\b(non lo so|passo|arrendo|soluzione|dimmi la risposta|boh|salta)\b/.test(norm);
}

export function checkQuizAnswer(spokenAnswer, question) {
  if (!question) return false;
  const norm = normalizeQuizText(spokenAnswer);
  if (!norm) return false;
  const tokens = norm.split(' ');
  const compactNum = norm.replace(/\s+/g, '');

  for (const rawAcc of question.accepted) {
    const acc = normalizeQuizText(rawAcc);
    if (!acc) continue;
    if (norm === acc || norm.includes(acc) || compactNum === acc.replace(/\s+/g, '')) {
      return true;
    }
    if (acc.length >= 5) {
      for (const tok of tokens) {
        if (tok.length >= 4 && editDistance(tok, acc) <= 1) {
          return true;
        }
      }
    }
  }
  return false;
}
