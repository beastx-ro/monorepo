const SEPARATORS = /[\s/?#&=]+/;

/**
 * Whether the text holds something like `name@host.tld`. It does the same as the pattern
 * `[^\s@/?#&=]+@[^\s@/?#&=]+\.[^\s@/?#&=]+`, but takes time in proportion to the length of the text, where the pattern
 * takes quadratic time on a long text without an `@`.
 */
function looksLikeEmail(text: string): boolean {
  if (!text.includes('@')) return false;
  for (const token of text.split(SEPARATORS)) {
    const parts = token.split('@');
    for (let i = 0; i + 1 < parts.length; i++) {
      if (parts[i] === '') continue;
      const host = parts[i + 1];
      const dot = host.indexOf('.', 1);
      if (dot > 0 && dot < host.length - 1) return true;
    }
  }
  return false;
}

const LOGIN_WORDS = new Set([
  'user',
  'username',
  'login',
  'pass',
  'passwd',
  'password',
  'pwd',
  'token',
  'secret',
  'auth',
  'credential',
  'credentials',
  'apikey',
]);

const DEPTH = 5;

/**
 * How much text may be looked at for one query parameter, in proportion to its length. Addresses nested in addresses are
 * looked at again at every level, and any website can choose how they are nested.
 */
let budget = 0;

function spend(text: string): boolean {
  budget -= text.length;
  return budget >= 0;
}

function decodeOnce(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The text as written and decoded again and again, each also with `+` as a space. */
function variants(value: string): string[] {
  const found = new Set<string>();
  let layer = value;
  for (let depth = 0; depth < DEPTH; depth++) {
    found.add(layer);
    found.add(layer.replaceAll('+', ' '));
    const next = decodeOnce(layer);
    if (next === layer) break;
    layer = next;
  }
  return [...found];
}

function holdsEmail(value: string): boolean {
  return variants(value).some((text) => looksLikeEmail(text));
}

/** A name holds login details when one of its words is a login word, or it has the words api key or access key. */
function isLoginName(name: string): boolean {
  return variants(name).some((text) => {
    const words = text
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z\d]+/)
      .filter(Boolean);
    return words.some(
      (word, index) =>
        LOGIN_WORDS.has(word) ||
        (words[index + 1] === 'key' && (word === 'api' || word === 'access')),
    );
  });
}

/** Splits `a=b&c=d` into the pairs as written. */
function pairsOf(text: string): { name: string; value: string; raw: string }[] {
  return text
    .split('&')
    .filter((raw) => raw !== '')
    .map((raw) => {
      const at = raw.indexOf('=');
      return at < 0
        ? { name: raw, value: '', raw }
        : { name: raw.slice(0, at), value: raw.slice(at + 1), raw };
    });
}

/** Whether a value is itself an address, or a part of one, that holds login details. */
function holdsLoginAddress(value: string): boolean {
  return variants(value).some((text) => {
    if (!/[?#]|:\/\//.test(text)) return false;
    // Too deeply nested to check: removed.
    if (!spend(text)) return true;
    let url: URL;
    try {
      url = new URL(text, 'https://placeholder.invalid/');
    } catch {
      return false;
    }
    if (url.password) return true;
    return [url.search.slice(1), url.hash.slice(1)].some((part) =>
      pairsOf(part).some((pair) => dropsParameter(pair.name, pair.value)),
    );
  });
}

function dropsParameter(name: string, value: string): boolean {
  if (!spend(name) || !spend(value)) return true;
  return (
    isLoginName(name) ||
    holdsEmail(name) ||
    holdsEmail(value) ||
    holdsLoginAddress(value)
  );
}

function keepParameters(text: string): string {
  return pairsOf(text)
    .filter((pair) => {
      budget = 20 * pair.raw.length + 2000;
      return !dropsParameter(pair.name, pair.value);
    })
    .map((pair) => pair.raw)
    .join('&');
}

/**
 * The address as it may be stored and requested: without user name and password, without query parameters that hold
 * an email address or login details, and cut before a path segment or fragment that holds an email address.
 */
export function cleanAddress(address: string): string {
  const url = new URL(address);
  url.username = '';
  url.password = '';
  const segments = url.pathname.split('/');
  const bad = segments.findIndex((segment) => holdsEmail(segment));
  if (bad >= 0) url.pathname = segments.slice(0, bad).join('/') + '/';
  const query = url.search.slice(1);
  const keptQuery = keepParameters(query);
  if (keptQuery !== query) url.search = keptQuery;
  const fragment = url.hash.slice(1);
  if (fragment.includes('=')) {
    const kept = keepParameters(fragment);
    if (kept !== fragment) url.hash = kept;
  } else if (holdsEmail(fragment)) url.hash = '';
  return url.href;
}

/** Whether two hosts are the same site: equal, or equal but for a leading `www.`. */
export function sameSite(a: string, b: string): boolean {
  const strip = (host: string) => host.toLowerCase().replace(/^www\./, '');
  return strip(a) === strip(b);
}
