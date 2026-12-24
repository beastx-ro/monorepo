import * as cheerio from 'cheerio';

export interface PageLink {
  /** Absolute http(s) address. */
  href: string;
  /** Visible text of the link. */
  text: string;
}

export interface ParsedPage {
  /** Visible text, without script, style, template and noscript content; spaces between blocks. */
  text: string;
  links: PageLink[];
  iframes: string[];
  scripts: string[];
  hasScript: boolean;
}

const BLOCKS =
  'p,div,br,li,td,th,tr,h1,h2,h3,h4,h5,h6,section,article,header,footer,nav,address,ul,ol,table,a,label,button,dt,dd,main,aside,form';

const HIDDEN_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!\s*important\s*)?(?:;|$)/i;

function charsetOf(label: string | undefined): string | null {
  const match = label?.match(/charset\s*=\s*["']?([\w:.-]+)/i);
  return match ? match[1] : null;
}

/** Decodes a response body with the charset of its Content-Type or `<meta>`; UTF-8 otherwise. */
export function decodeBody(
  body: Uint8Array,
  contentType: string | undefined,
): string {
  let charset = charsetOf(contentType);
  if (!charset) {
    const head = new TextDecoder('latin1').decode(body.subarray(0, 4096));
    charset =
      head.match(/<meta[^>]+charset\s*=\s*["']?([\w:.-]+)/i)?.[1] ?? null;
  }
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}

function resolve(value: string | undefined, base: string): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || /^(?:mailto|tel|javascript|data|sms):/i.test(trimmed))
    return null;
  try {
    const url = new URL(trimmed, base);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function parseHtml(html: string, pageAddress: string): ParsedPage {
  const $ = cheerio.load(html);
  $('template').remove();
  let base = pageAddress;
  const baseHref = $('base[href]').first().attr('href');
  if (baseHref) base = resolve(baseHref, pageAddress) ?? pageAddress;

  const links: PageLink[] = [];
  $('a[href]').each((_, element) => {
    const href = resolve($(element).attr('href'), base);
    if (href)
      links.push({ href, text: $(element).text().replace(/\s+/g, ' ').trim() });
  });
  const sources = (selector: string) =>
    $(selector)
      .toArray()
      .map((element) => resolve($(element).attr('src'), base))
      .filter((value): value is string => value !== null);
  const iframes = sources('iframe[src]');
  const scripts = sources('script[src]');
  const hasScript = $('script').length > 0;

  $('script,style,template,noscript,title').remove();
  $('[hidden]').remove();
  $('[style]')
    .filter((_, element) => HIDDEN_STYLE.test($(element).attr('style') ?? ''))
    .remove();
  $(BLOCKS).before(' ').after(' ');
  const text = $.root().text().replace(/\s+/g, ' ').trim();
  return { text, links, iframes, scripts, hasScript };
}
