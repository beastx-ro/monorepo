import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';

function stripBrackets(address: string): string {
  return address.replace(/^\[|\]$/g, '');
}

/** True only for public unicast addresses (see research.md, "Private networks"). */
export function isPublicAddress(address: string): boolean {
  const literal = stripBrackets(address);
  if (isIP(literal) === 0) return false;
  try {
    let parsed = ipaddr.parse(literal);
    if (parsed.kind() === 'ipv6') {
      const v6 = parsed as ipaddr.IPv6;
      if (v6.isIPv4MappedAddress()) parsed = v6.toIPv4Address();
    }
    return parsed.range() === 'unicast';
  } catch {
    return false;
  }
}

/** The IP address a URL host name stands for, if it is a literal. */
export function ipLiteral(hostname: string): string | null {
  const literal = stripBrackets(hostname);
  return isIP(literal) === 0 ? null : literal;
}
