import { normalizeNeapolitanToItalian } from './neapolitanService.js';
import { normalizeText, tokenizeQuery } from './researchService.js';
import { isAffirmativeReply, isNegativeReply } from './wakeword.js';

const FILLER_WORDS = new Set([
  'si', 'sii', 'certo', 'vai', 'dai', 'daje', 'magari', 'dimmi', 'dimmelo',
  'ok', 'okay', 'va', 'bene', 'spiega', 'spiegami', 'spiegamelo', 'dillo',
  'per', 'favore', 'grazie', 'pure', 'uaglio', 'bro', 'esatto', 'ovvio',
  'volontieri', 'assolutamente', 'mostra', 'racconta', 'anche', 'subito',
]);

const SUBJECT_STOP_WORDS = new Set([
  'vuoi', 'sapere', 'vedere', 'conoscere', 'come', 'ottenere', 'trovare',
  'avere', 'prendere', 'funziona', 'funzionano', 'serve', 'servono', 'altri',
  'altro', 'dettagli', 'meglio', 'spiego', 'spieghi', 'dico', 'dica', 'interessa',
  'anche', 'evitare', 'perdere', 'aprire', 'difende', 'ogni', 'tipo', 'sono',
  'quanti', 'quanto', 'quanta', 'quante', 'dove', 'quale', 'quali', 'cosa',
  'per', 'con', 'del', 'della', 'delle', 'dello', 'degli', 'dei', 'nel', 'nella',
  'alla', 'alle', 'allo', 'una', 'uno', 'gli', 'che', 'non', 'piu', 'poi',
]);

const OFFER_PREFIX_REGEX = /^(?:vuoi\s+(?:sapere|vedere|conoscere|che\s+ti\s+(?:spiego|spieghi|dico|dica))|ti\s+(?:serve|interessa)\s+(?:sapere\s+)?|ti\s+(?:dico|spiego))\s+/i;

const GAME_DOMAIN_REGEX = /\b(?:decoder|fusibil|fuse|trapano|drill|keycard|bank id|jammer|glass cutter|tagliavetro|master key|lenny|highlands|looty|smuggler|laundering|ricicl|collection crate|sit-down|sit down|wipe|wanted|tangente|prigione|jail|tatuagg|badge|distintiv|steel plate|piastre|bastion|armatura|mansion|villa|small house|garage|warehouse|magazzino|grow room|serra|chem lab|laboratorio|trailer|roulotte|recinzione|fence|banca|caveau|grand hotel|buletti|art gallery|galleria|gioielleri|cassaforte|casseforti|rapina|raid|raidare|hackerare|acherando|bottato|cheater|polizia|sbirri|elicotter|yacht|clan|distrett|governatore|trade laptop|usb|allarme|arma|armi|fucile|pistola|scalar|reaper|kl-545)\b/i;

const DIRECT_FOLLOWUP_REGEX = /\b(?:come\s+(?:si\s+(?:prende|ottiene|trova|fa|usa|crafta|sblocca|apre)|prenderlo|ottenerlo|trovarlo|farlo|usarlo|averlo|sbloccarlo|funziona)|dove\s+(?:si\s+(?:trova|prende|compra|ottiene)|(?:lo|la|li|le)\s+trovo|posso\s+trovar)|quanto\s+(?:costa|dura|tempo|vale|difende|paga|rende)|quanti\s+(?:ne\s+)?(?:servono|ci\s+vogliono|ce\s+ne\s+vogliono|sono)|che\s+(?:livello|tier|arma|chiave|strumento|oggetto|fusibil)|serve\s+altro|cos\s+altro|spiegami|spiega\s+meglio|dimmi\s+(?:di\s+piu|meglio|come|dove|quanto|anche|invece|solo)|parlami|ripeti|non\s+ho\s+capito|piu\s+dettagli|altri\s+dettagli|in\s+che\s+senso|si\s+puo\s+(?:trovare|comprare|craftare|fare|usare|aprire))\b/i;

const INFO_INTENT_REGEX = /\b(?:come|dove|quanto|quanti|quanta|quante|quale|quali|cosa|cos|serve|servono|costa|costano|dura|funziona|trovo|trova|prendo|prende|ottengo|ottiene|sblocco|sblocca|dimmi|spiega|invece|anche|meglio|solo|per)\b/i;

const TEAMMATE_BANTER_REGEX = /\b(?:coprimi|vieni\s+qua|vieni\s+qui|sto\s+arrivando|sto\s+morendo|mi\s+hanno\s+ucciso|mi\s+sparano|mi\s+stanno\s+sparando|dove\s+sei|dove\s+siete|aspetta\s+un|vado\s+in\s+bagno|che\s+lag|raga|ragazzi|passami|curami|revivami|guarda\s+a\s+destra|guarda\s+a\s+sinistra|a\s+destra|a\s+sinistra|dietro\s+di\s+te)\b/i;

const NEGATIVE_REDIRECT_TRIGGER = /^(?:no|niente|lascia stare|non serve)\b/i;
const NEGATIVE_REDIRECT_INTENT = /\b(?:invece|piuttosto|dimmi|spiega|quanto|quanti|dove|come|quale|quali|parlami|serve)\b/i;
const AFFIRMATIVE_REDIRECT_INTENT = /\b(?:quanto|quanti|dove|come|quale|serve|costa|dura|dimmi|spiega)\b/i;

function cleanForMatch(text) {
  return normalizeText(normalizeNeapolitanToItalian(text))
    .replace(/[.,!?;:"'()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildFollowUpContextTokens(parts = []) {
  const combined = parts.filter(Boolean).join(' ');
  return tokenizeQuery(combined);
}

export function buildQueryFromFollowUpPrompt(prompt, topicQuery = '') {
  const cleaned = String(prompt ?? '')
    .trim()
    .replace(OFFER_PREFIX_REGEX, '')
    .replace(/[.!?]+$/g, '')
    .trim();

  const norm = cleanForMatch(cleaned);
  const meaningfulWords = norm.split(' ').filter((w) => w.length >= 3);
  if (!cleaned || /^(?:altro|altri dettagli|di piu|meglio|tutto)$/.test(norm) || meaningfulWords.length < 2) {
    return `altri dettagli su ${topicQuery || prompt}`.trim();
  }
  return cleaned;
}

export function extractFollowUpSubject(pending) {
  const extract = (text) => cleanForMatch(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !SUBJECT_STOP_WORDS.has(w))
    .slice(0, 6)
    .join(' ');

  const fromPrompt = extract(pending?.prompt ?? '');
  if (fromPrompt) return fromPrompt;
  return extract(pending?.topicQuery ?? '');
}

function evaluateRelatedQuestion(rawTranscript, norm, words, pending) {
  const queryTokens = tokenizeQuery(norm);
  const contextSet = new Set(pending?.contextTokens ?? []);
  const promptTokens = tokenizeQuery(pending?.prompt ?? '');

  const hasContextOverlap = queryTokens.some((t) => contextSet.has(t));
  const hasPromptOverlap = queryTokens.some((t) => promptTokens.includes(t));
  const hasGameDomainTerm = GAME_DOMAIN_REGEX.test(norm);
  const hasDirectFollowUpPhrase = DIRECT_FOLLOWUP_REGEX.test(norm);
  const hasInfoIntent = INFO_INTENT_REGEX.test(norm);
  const isTeammateBanter = TEAMMATE_BANTER_REGEX.test(norm);

  if (isTeammateBanter && !hasDirectFollowUpPhrase && !hasPromptOverlap) {
    return { pertinent: false, kind: 'irrelevant', resolvedQuery: null };
  }

  if (hasDirectFollowUpPhrase) {
    let resolvedQuery = rawTranscript.trim();
    if (!hasContextOverlap && !hasGameDomainTerm) {
      const subject = extractFollowUpSubject(pending);
      if (subject) {
        resolvedQuery = `${resolvedQuery} ${subject}`.trim();
      }
    }
    return { pertinent: true, kind: 'related_question', resolvedQuery };
  }

  if (hasPromptOverlap && (words.length <= 5 || hasInfoIntent)) {
    if (
      pending?.mode === 'canned' &&
      words.length <= 4 &&
      !/\b(?:costa|dura|danno|danni|prezzo|dove|quanti)\b/.test(norm)
    ) {
      return { pertinent: true, kind: 'affirmative', resolvedQuery: null };
    }
    return { pertinent: true, kind: 'related_question', resolvedQuery: rawTranscript.trim() };
  }

  if ((hasContextOverlap || hasGameDomainTerm) && hasInfoIntent && words.length >= 2) {
    return { pertinent: true, kind: 'related_question', resolvedQuery: rawTranscript.trim() };
  }

  return { pertinent: false, kind: 'irrelevant', resolvedQuery: null };
}

export function evaluateFollowUpReply(transcript, pending) {
  const raw = String(transcript ?? '').trim();
  const norm = cleanForMatch(raw);
  if (!norm) {
    return { pertinent: false, kind: 'irrelevant', resolvedQuery: null };
  }

  const words = norm.split(' ').filter(Boolean);

  // Negative check (with optional redirect like "no, dimmi invece dove trovo il jammer")
  if (NEGATIVE_REDIRECT_TRIGGER.test(norm) && words.length >= 4 && NEGATIVE_REDIRECT_INTENT.test(norm)) {
    const remainderRaw = raw.replace(/^(?:no(?:\s+grazie)?[\s,]+(?:ma|invece|piuttosto)?[\s,]*|niente[\s,]+|lascia\s+stare[\s,]+|non\s+serve[\s,]+)/i, '').trim();
    const remNorm = cleanForMatch(remainderRaw);
    const remWords = remNorm.split(' ').filter(Boolean);
    if (remWords.length >= 2) {
      const subEval = evaluateRelatedQuestion(remainderRaw, remNorm, remWords, pending);
      if (subEval.pertinent) {
        return { pertinent: true, kind: 'related_question', resolvedQuery: subEval.resolvedQuery || remainderRaw };
      }
    }
  }

  if (isNegativeReply(norm) && words.length <= 6) {
    return { pertinent: true, kind: 'negative', resolvedQuery: null };
  }

  // Affirmative check (with optional redirect like "sì ma dimmi quanto costa il trapano")
  if (
    isAffirmativeReply(norm) &&
    words.length >= 5 &&
    /\b(?:ma|invece|piuttosto|anche|pero)\b/.test(norm) &&
    AFFIRMATIVE_REDIRECT_INTENT.test(norm)
  ) {
    const remainderRaw = raw.replace(/^(?:s[iì]+|certo|vai|dai|daje|magari|ok|okay|va\s+bene|dimmi|esatto)[\s,]+(?:ma|invece|piuttosto|anche|per[oò])?[\s,]*/i, '').trim();
    if (remainderRaw) {
      return { pertinent: true, kind: 'related_question', resolvedQuery: remainderRaw };
    }
  }

  if (isAffirmativeReply(norm) && words.length <= 7) {
    if (pending?.mode === 'open') {
      const baseQuery = buildQueryFromFollowUpPrompt(pending.prompt, pending.topicQuery);
      const hasExtraSpecifics = words.some((w) => w.length >= 3 && !FILLER_WORDS.has(w));
      const resolvedQuery = hasExtraSpecifics ? `${baseQuery} (${raw})` : baseQuery;
      return { pertinent: true, kind: 'affirmative', resolvedQuery };
    }
    return { pertinent: true, kind: 'affirmative', resolvedQuery: null };
  }

  return evaluateRelatedQuestion(raw, norm, words, pending);
}
