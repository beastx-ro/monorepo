import { normalise } from '../web/text.ts';

const SOCIAL_NETWORKS = [
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'x.com',
  'twitter.com',
  'youtube.com',
  'tiktok.com',
  'xing.com',
];

const BUSINESS_DIRECTORIES = [
  'zefix.ch',
  'zefix.admin.ch',
  'moneyhouse.ch',
  'local.ch',
  'search.ch',
  'help.ch',
  'easymonitoring.ch',
  'monetas.ch',
  'firmenwissen.ch',
  'companyhouse.ch',
  'northdata.com',
  'northdata.de',
];

const PARKING_SERVICES = [
  'sedo.com',
  'dan.com',
  'afternic.com',
  'hugedomains.com',
  'bodis.com',
  'parkingcrew.net',
  'above.com',
];

const EXCLUDED_HOSTS = [
  ...SOCIAL_NETWORKS,
  ...BUSINESS_DIRECTORIES,
  ...PARKING_SERVICES,
];

const PARKED_PHRASES = [
  'domain is for sale',
  'diese domain kann gekauft werden',
  'domain parking',
  'ce domaine est à vendre',
  'questo dominio è in vendita',
].map(normalise);

/** A social network, business directory or domain parking service. */
export function isExcludedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return EXCLUDED_HOSTS.some(
    (excluded) => host === excluded || host.endsWith(`.${excluded}`),
  );
}

/** A home page that says its domain is for sale or parked. `text` is the visible text. */
export function isParkedPage(text: string): boolean {
  const normalised = normalise(text);
  return PARKED_PHRASES.some((phrase) => normalised.includes(phrase));
}
