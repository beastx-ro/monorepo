import { containsPhrase, normalise } from '../web/text.ts';

export interface SourceLink {
  href: string;
  text: string;
  /** Position of the page the link was found on: home page first. */
  page: number;
  /** Position of the link on its page. */
  order: number;
}

const CAREER_WORDS = [
  'karriere',
  'arbeiten bei',
  'carrière',
  'carrières',
  'travailler chez',
  'rejoignez-nous',
  'carriera',
  'carriere',
  'lavora con noi',
  'careers',
  'career',
  'join us',
  'work with us',
];

const JOB_LIST_WORDS = [
  'jobs',
  'stellen',
  'stellenangebote',
  'offene stellen',
  'stellenmarkt',
  'jobangebote',
  'emplois',
  "offres d'emploi",
  'postes vacants',
  'recrutement',
  'offerte di lavoro',
  'posizioni aperte',
  'posti vacanti',
  'vacancies',
  'open positions',
];

const APPRENTICESHIP_WORDS = ['lehrstellen'];

const LEGAL_WORDS = [
  'impressum',
  'imprint',
  'legal notice',
  'mentions légales',
  'informations légales',
  'note legali',
  'colophon',
  'rechtliche hinweise',
];

/** Counts only when no link matches one of the other legal notice words: warranty terms can be under `/legal/` too. */
const WEAK_LEGAL_WORDS = ['legal'];

const CONTACT_WORDS = [
  'kontakt',
  'contact',
  'contatti',
  'contatto',
  'kontaktieren',
];

const TIERS = [CAREER_WORDS, JOB_LIST_WORDS, APPRENTICESHIP_WORDS].map(
  (words) => words.map(normalise),
);
const LEGAL = LEGAL_WORDS.map(normalise);
const WEAK_LEGAL = WEAK_LEGAL_WORDS.map(normalise);
const CONTACT = CONTACT_WORDS.map(normalise);

function pathOf(href: string): string {
  try {
    return normalise(decodeURIComponent(new URL(href).pathname));
  } catch {
    return '';
  }
}

function matches(words: string[], text: string, path: string) {
  return {
    text: words.some((word) => containsPhrase(text, word)),
    path: words.some((word) => containsPhrase(path, word)),
  };
}

/** Whether a link's text or path names a legal notice page. */
export function isLegalLink(link: { href: string; text: string }): boolean {
  return isStrongLegalLink(link) || isWeakLegalLink(link);
}

function isStrongLegalLink(link: { href: string; text: string }): boolean {
  const found = matches(LEGAL, normalise(link.text), pathOf(link.href));
  return found.text || found.path;
}

function isWeakLegalLink(link: { href: string; text: string }): boolean {
  const found = matches(WEAK_LEGAL, normalise(link.text), pathOf(link.href));
  return found.text || found.path;
}

/** The first link that names a legal notice page; links with only the bare word "legal" count when no other matches. */
export function findLegalLink<T extends { href: string; text: string }>(
  links: T[],
): T | undefined {
  return links.find(isStrongLegalLink) ?? links.find(isWeakLegalLink);
}

/** Whether a link's text or path names a contact page. */
export function isContactLink(link: { href: string; text: string }): boolean {
  const found = matches(CONTACT, normalise(link.text), pathOf(link.href));
  return found.text || found.path;
}

/**
 * The best career link: career words, then job list words, then apprenticeships; a match in the link text before one
 * only in its path; home page before legal notice before contact page; then the first on the page.
 */
export function bestCareerLink<T extends SourceLink>(links: T[]): T | null {
  let best: { link: T; key: number[] } | null = null;
  for (const link of links) {
    const text = normalise(link.text);
    const path = pathOf(link.href);
    let key: number[] | null = null;
    for (const [tier, words] of TIERS.entries()) {
      const found = matches(words, text, path);
      if (found.text || found.path) {
        key = [tier, found.text ? 0 : 1, link.page, link.order];
        break;
      }
    }
    if (!key) continue;
    if (!best || compare(key, best.key) < 0) best = { link, key };
  }
  return best?.link ?? null;
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
