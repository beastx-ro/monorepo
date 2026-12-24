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

const UID_PATTERN = /\bCHE[\s.-]?(\d{3})[\s.-]?(\d{3})[\s.-]?(\d{3})\b/gi;

/** Every Swiss UID in the text, written 'CHE123456789'. */
export function findUids(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text.matchAll(UID_PATTERN))
    found.add(`CHE${match[1]}${match[2]}${match[3]}`);
  return found;
}
