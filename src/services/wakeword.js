const GREETINGS = '(?:ehi|hey|ei|o|oh|bro|uaglio|uagliu|ciao|scusa|senti|allora)';

const DEFAULT_VARIANTS = [
  'napoletano',
  'napoletan',
  'napulitano',
  'napoletani',
  'napoletana',
];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,!?;:"'()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractWakewordCommand(transcript, wakeword = 'napoletano') {
  const rawTranscript = String(transcript ?? '').trim();
  const normalized = normalize(rawTranscript);
  if (!normalized) {
    return { matched: false, query: '', rawTranscript };
  }

  const base = normalize(wakeword) || 'napoletano';
  const variants = new Set([base, ...DEFAULT_VARIANTS]);
  const pattern = [...variants].map(escapeRegex).join('|');

  // Match optional greeting + wakeword anywhere in the first 3 words (or exact wakeword)
  const regex = new RegExp(`^(?:${GREETINGS}\\s+){0,2}(?:${pattern})(?:\\s+(.+))?$`, 'i');
  const directMatch = normalized.match(regex);
  if (directMatch) {
    const query = (directMatch[1] ?? '').trim();
    return { matched: true, query, rawTranscript };
  }

  // Fallback: wakeword mentioned mid-sentence (e.g. "dimmi napoletano quanto costa")
  const anywhereRegex = new RegExp(`\\b(?:${pattern})\\b\\s*(.*)$`, 'i');
  const midMatch = normalized.match(anywhereRegex);
  if (midMatch) {
    const query = (midMatch[1] ?? '').trim();
    return { matched: true, query, rawTranscript };
  }

  return { matched: false, query: '', rawTranscript };
}
