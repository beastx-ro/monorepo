const EMAIL = /[^\s@/?#&=]+@[^\s@/?#&=]+\.[^\s@/?#&=]+/;

function decoded(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

/**
 * The address as it may be stored and requested: without user name and password, without query parameters that hold
 * an email address, and cut before a path segment or fragment that holds one.
 */
export function cleanAddress(address: string): string {
  const url = new URL(address);
  url.username = '';
  url.password = '';
  const segments = url.pathname.split('/');
  const bad = segments.findIndex((segment) => EMAIL.test(decoded(segment)));
  if (bad >= 0) url.pathname = segments.slice(0, bad).join('/') + '/';
  const kept = [...url.searchParams].filter(
    ([name, value]) => !EMAIL.test(name) && !EMAIL.test(value),
  );
  if (kept.length !== [...url.searchParams].length) {
    const params = new URLSearchParams();
    for (const [name, value] of kept) params.append(name, value);
    url.search = params.toString();
  }
  if (EMAIL.test(decoded(url.hash))) url.hash = '';
  return url.href;
}

/** Whether two hosts are the same site: equal, or equal but for a leading `www.`. */
export function sameSite(a: string, b: string): boolean {
  const strip = (host: string) => host.toLowerCase().replace(/^www\./, '');
  return strip(a) === strip(b);
}
