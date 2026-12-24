export type CandidateSource = 'wikidata' | 'guess';

export interface Candidate {
  address: string;
  source: CandidateSource;
}

/** What the guesses are made from. The places are removed from the name for the short guesses. */
export interface CompanyName {
  legalName: string;
  municipalityName: string;
  locality: string | null;
}

const MAX_GUESSES = 30;
const MAX_LABEL = 63;
const MIN_LABEL = 3;
const AMPERSAND_WORDS = ['und', 'et', 'e', 'and', ''] as const;

const FORM_WORDS = new Set([
  'ag',
  'sa',
  'gmbh',
  'sarl',
  'sagl',
  'ltd',
  'llc',
  'inc',
  'klg',
  'kg',
  'genossenschaft',
  'societecooperative',
  'stiftung',
  'fondation',
  'verein',
  'association',
  'einzelunternehmen',
]);

type Spelling = 'long' | 'plain';

function compact(token: string): string {
  return token
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^a-z0-9]+/g, '');
}

function transliterate(text: string, spelling: Spelling): string {
  let result = text.toLowerCase();
  result =
    spelling === 'long'
      ? result.replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue')
      : result.replaceAll('ä', 'a').replaceAll('ö', 'o').replaceAll('ü', 'u');
  return result
    .replaceAll('ß', 'ss')
    .replaceAll('æ', 'ae')
    .replaceAll('œ', 'oe')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '');
}

/** The name's words ('&' kept as a word) and the legal form words taken off its end. */
function splitName(legalName: string): { words: string[]; forms: string[] } {
  let name = legalName
    .replace(/\s+(?:in liquidation|en liquidation|in liquidazione)\b.*$/i, '')
    .split(/[,(]/, 1)[0];
  name = name.replace(/&/g, ' & ');
  const tokens = name.split(/\s+/).filter(Boolean);
  const forms: string[] = [];
  for (;;) {
    let removed = false;
    const last = compact(tokens.at(-1) ?? '');
    if (
      last === 'co' &&
      (tokens.at(-2) === '&' || compact(tokens.at(-2) ?? '') === '')
    ) {
      tokens.splice(-2);
      forms.unshift('co');
      continue;
    }
    for (const size of [3, 2, 1]) {
      if (tokens.length <= size) continue;
      const joined = tokens.slice(-size).map(compact).join('');
      if (FORM_WORDS.has(joined)) {
        tokens.splice(-size);
        forms.unshift(joined);
        removed = true;
        break;
      }
    }
    if (!removed) break;
  }
  while (tokens.at(-1) === '&') tokens.pop();
  return { words: tokens, forms };
}

function wordsOf(tokens: string[], spelling: Spelling, ampersand: string) {
  const words: string[] = [];
  for (const token of tokens) {
    if (token === '&') {
      if (ampersand) words.push(ampersand);
      continue;
    }
    for (const part of transliterate(token, spelling).split(/[^a-z0-9]+/))
      if (part) words.push(part);
  }
  return words;
}

function placeWords(place: string | null): string[] {
  if (!place) return [];
  return place
    .replace(/\([^)]*\)/g, ' ')
    .split(/\s+/)
    .map(compact)
    .filter(Boolean);
}

function withoutPhrase(tokens: string[], phrase: string[]): string[] {
  if (!phrase.length) return tokens;
  const plain = tokens.map(compact);
  for (let start = 0; start + phrase.length <= tokens.length; start++) {
    if (phrase.every((word, index) => plain[start + index] === word))
      return [
        ...tokens.slice(0, start),
        ...tokens.slice(start + phrase.length),
      ];
  }
  return tokens;
}

function trimAmpersands(tokens: string[]): string[] {
  const result = [...tokens];
  while (result.at(-1) === '&') result.pop();
  while (result[0] === '&') result.shift();
  return result;
}

/** At most 30 home page addresses guessed from the legal name, in the order of research.md. */
export function guessCandidates(company: CompanyName): string[] {
  const { words, forms } = splitName(company.legalName);
  if (!words.length) return [];

  const full: string[] = [];
  for (const word of AMPERSAND_WORDS) {
    const list = wordsOf(words, 'long', word);
    full.push(list.join(''), list.join('-'));
  }
  const withForm = wordsOf(words, 'long', 'und');
  full.push([...withForm, ...forms].join('-'));
  for (const word of AMPERSAND_WORDS) {
    const list = wordsOf(words, 'plain', word);
    full.push(list.join(''), list.join('-'));
  }

  const shortNames: string[][] = [];
  if (words.length > 1) {
    let reduced = words;
    for (const place of [company.municipalityName, company.locality])
      reduced = withoutPhrase(reduced, placeWords(place));
    reduced = trimAmpersands(reduced);
    if (reduced.length && reduced.length < words.length)
      shortNames.push(reduced);
    shortNames.push(trimAmpersands(words.slice(0, -1)));
  }
  const short: string[] = [];
  for (const tokens of shortNames) {
    if (!tokens.length) continue;
    for (const spelling of ['long', 'plain'] as const) {
      const list = wordsOf(tokens, spelling, 'und');
      short.push(list.join(''), list.join('-'));
    }
  }

  const valid = (label: string) =>
    label.length >= MIN_LABEL && label.length <= MAX_LABEL;
  const fullLabels = [...new Set(full)].filter(valid);
  const shortLabels = [...new Set(short)].filter(valid);

  const addresses = [
    ...fullLabels.map((label) => `${label}.ch`),
    ...fullLabels.slice(0, 3).map((label) => `${label}.swiss`),
    ...fullLabels.slice(0, 3).map((label) => `${label}.com`),
    ...shortLabels.map((label) => `${label}.ch`),
  ];
  return [...new Set(addresses)]
    .slice(0, MAX_GUESSES)
    .map((host) => `https://${host}/`);
}

function key(address: string): string | null {
  try {
    const url = new URL(address);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.hostname.toLowerCase()}${path}${url.search}`;
  } catch {
    return null;
  }
}

/** Wikidata's websites for the UID first, then guesses; duplicates (same host and path) removed. */
export function candidatesFor(
  company: CompanyName & { uid: string | null },
  websites: ReadonlyMap<string, readonly string[]>,
): Candidate[] {
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  const add = (address: string, source: CandidateSource) => {
    const id = key(address);
    if (id === null || seen.has(id)) return;
    seen.add(id);
    candidates.push({ address, source });
  };
  for (const address of (company.uid && websites.get(company.uid)) || [])
    add(address, 'wikidata');
  for (const address of guessCandidates(company)) add(address, 'guess');
  return candidates;
}
