/** NFKC, lower-case, diacritics removed, every run of other characters turned into one space. */
export function normalise(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** True when the words of `phrase` appear as whole words in `text` (both already normalised). */
export function containsPhrase(text: string, phrase: string): boolean {
  return phrase !== '' && ` ${text} `.includes(` ${phrase} `);
}

/** Normalised text in which `str.`, `strasse` and `straße` are the same, also at the end of a word. */
export function normaliseStreets(text: string): string {
  return normalise(text.replaceAll('ß', 'ss').replaceAll('ẞ', 'SS')).replace(
    /str(?= |$)/g,
    'strasse',
  );
}

const LEGAL_FORMS = new Set([
  'ag',
  'sa',
  'gmbh',
  'sarl',
  'sagl',
  'klg',
  'kmg',
  'snc',
  'ltd',
  'limited',
  'llc',
]);

/** The normalised name without a legal form at its end, or null when there is none or nothing else remains. */
export function withoutLegalForm(name: string): string | null {
  const words = name.split(' ');
  if (words.length < 2 || !LEGAL_FORMS.has(words[words.length - 1]))
    return null;
  return words.slice(0, -1).join(' ');
}

const UID_PATTERN = /\bCHE[\s.-]?(\d{3})[\s.-]?(\d{3})[\s.-]?(\d{3})\b/gi;

/** Every Swiss UID in the text, written 'CHE123456789'. */
export function findUids(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text.matchAll(UID_PATTERN))
    found.add(`CHE${match[1]}${match[2]}${match[3]}`);
  return found;
}
