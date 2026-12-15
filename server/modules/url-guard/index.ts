import dns from 'node:dns/promises';
import net from 'node:net';
import type { UrlValidationResult } from '../../../shared/types.ts';

export interface DnsLookupAdapter {
  lookupAll(hostname: string): Promise<string[]>;
}

const DNS_CACHE_TTL_MS = 30_000;
const DNS_TIMEOUT_MS = 1200;
const dnsCache = new Map<string, { addresses: string[]; expiresAt: number }>();

export const nodeDnsLookupAdapter: DnsLookupAdapter = {
  async lookupAll(hostname: string): Promise<string[]> {
    const cached = dnsCache.get(hostname);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.addresses;
    }

    const addresses = await new Promise<string[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DNS lookup timed out')), DNS_TIMEOUT_MS);
      dns.lookup(hostname, { all: true, verbatim: true }).then(
        (records) => {
          clearTimeout(timer);
          resolve(records.map((r) => r.address));
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });

    if (addresses.length > 0 && addresses.every((a) => !isBlockedIpAddress(a))) {
      if (dnsCache.size > 500) dnsCache.clear();
      dnsCache.set(hostname, { addresses, expiresAt: Date.now() + DNS_CACHE_TTL_MS });
    }
    return addresses;
  },
};

export function normalizeHttpsInput(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !trimmed.startsWith('//')) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'broadcasthost',
  'metadata.google.internal',
  'metadata',
]);

const BLOCKED_TLDS = ['.localhost', '.local', '.internal', '.arpa', '.home', '.lan'];

/**
 * Convert an IPv4 dotted-quad string to a 32-bit unsigned integer.
 * Returns null if invalid.
 */
export function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = (value * 256 + num) >>> 0;
  }
  return value;
}

function inCidr4(ipNum: number, base: string, prefixLen: number): boolean {
  const baseNum = ipv4ToUint32(base);
  if (baseNum === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipNum & mask) === (baseNum & mask);
}

/**
 * Checks whether an IPv4 address is private, loopback, link-local, CGNAT, or reserved.
 * Ensures zero false positives on legitimate public IPv4 ranges (e.g., 172.15.x.x, 172.32.x.x, 192.169.x.x).
 */
export function isPrivateOrReservedIpv4(ip: string): boolean {
  const ipNum = ipv4ToUint32(ip);
  if (ipNum === null) return true; // Fail closed on malformed IPv4

  return (
    inCidr4(ipNum, '0.0.0.0', 8) || // "This" network / unspecified
    inCidr4(ipNum, '10.0.0.0', 8) || // RFC 1918
    inCidr4(ipNum, '100.64.0.0', 10) || // RFC 6598 CGNAT
    inCidr4(ipNum, '127.0.0.0', 8) || // Loopback
    inCidr4(ipNum, '169.254.0.0', 16) || // Link-local & cloud metadata
    inCidr4(ipNum, '172.16.0.0', 12) || // RFC 1918 (172.16.0.0 - 172.31.255.255)
    inCidr4(ipNum, '192.0.0.0', 24) || // IETF protocol assignments
    inCidr4(ipNum, '192.0.2.0', 24) || // TEST-NET-1
    inCidr4(ipNum, '192.88.99.0', 24) || // Deprecated 6to4 relay anycast
    inCidr4(ipNum, '192.168.0.0', 16) || // RFC 1918
    inCidr4(ipNum, '198.18.0.0', 15) || // Benchmarking
    inCidr4(ipNum, '198.51.100.0', 24) || // TEST-NET-2
    inCidr4(ipNum, '203.0.113.0', 24) || // TEST-NET-3
    inCidr4(ipNum, '224.0.0.0', 4) || // Multicast
    inCidr4(ipNum, '240.0.0.0', 4) // Reserved / Broadcast
  );
}

/**
 * Checks whether an IPv6 address (including IPv4-mapped ::ffff:a.b.c.d) is private, loopback, or link-local.
 */
export function isPrivateOrReservedIpv6(ip: string): boolean {
  const cleaned = ip.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (!net.isIPv6(cleaned)) return true; // Fail closed

  // IPv4-mapped IPv6 in dotted form (e.g., ::ffff:127.0.0.1 or ::ffff:192.168.1.1)
  const v4MappedDotted = cleaned.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4MappedDotted) {
    return isPrivateOrReservedIpv4(v4MappedDotted[1]);
  }

  // Expand IPv6 into 8 16-bit hextets
  const hextets = expandIpv6(cleaned);
  if (!hextets) return true;

  // :: (unspecified) or ::1 (loopback)
  const isAllZeroExceptLast = hextets.slice(0, 7).every((h) => h === 0);
  if (isAllZeroExceptLast && (hextets[7] === 0 || hextets[7] === 1)) {
    return true;
  }

  // IPv4-mapped IPv6 in hex form (::ffff:xxxx:yyyy)
  if (
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0xffff
  ) {
    const a = (hextets[6] >> 8) & 0xff;
    const b = hextets[6] & 0xff;
    const c = (hextets[7] >> 8) & 0xff;
    const d = hextets[7] & 0xff;
    return isPrivateOrReservedIpv4(`${a}.${b}.${c}.${d}`);
  }

  const first = hextets[0];
  // fc00::/7 Unique Local Addresses (fc00:: - fdff::)
  if ((first & 0xfe00) === 0xfc00) return true;
  // fe80::/10 Link-local
  if ((first & 0xffc0) === 0xfe80) return true;
  // fec0::/10 Deprecated site-local
  if ((first & 0xffc0) === 0xfec0) return true;
  // ff00::/8 Multicast
  if ((first & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 Documentation
  if (first === 0x2001 && hextets[1] === 0x0db8) return true;

  return false;
}

function expandIpv6(ip: string): number[] | null {
  const parts = ip.split('::');
  if (parts.length > 2) return null;

  const left = parts[0] ? parts[0].split(':') : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (parts.length === 1 && missing !== 0) return null;
  if (parts.length === 2 && missing < 1) return null;

  const full = [
    ...left,
    ...Array.from({ length: missing }, () => '0'),
    ...right,
  ];
  if (full.length !== 8) return null;

  const nums: number[] = [];
  for (const h of full) {
    if (!/^[0-9a-f]{1,4}$/i.test(h)) return null;
    nums.push(parseInt(h, 16));
  }
  return nums;
}

export function isBlockedIpAddress(address: string): boolean {
  const trimmed = address.trim().replace(/^\[|\]$/g, '');
  const ipVersion = net.isIP(trimmed);
  if (ipVersion === 4) return isPrivateOrReservedIpv4(trimmed);
  if (ipVersion === 6) return isPrivateOrReservedIpv6(trimmed);
  return true;
}

/**
 * Syntactic validation ONLY (runs synchronously before any DNS or outbound socket).
 */
export function validateUrlSyntax(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      errorMessage: 'Please enter a website URL starting with https://',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      errorMessage: 'Enter a valid public URL (for example, https://yourapp.com).',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_PROTOCOL',
      errorMessage: 'Only public https:// URLs are supported.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      errorCode: 'CREDENTIALS_FORBIDDEN',
      errorMessage: 'URLs containing usernames or passwords are not permitted.',
    };
  }

  if (parsed.port && parsed.port !== '443') {
    return {
      ok: false,
      errorCode: 'NON_STANDARD_PORT',
      errorMessage: 'Only standard HTTPS port 443 URLs are allowed.',
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      errorMessage: 'URL must include a valid domain name.',
    };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    BLOCKED_TLDS.some((suffix) => hostname.endsWith(suffix))
  ) {
    return {
      ok: false,
      errorCode: 'LOCALHOST_BLOCKED',
      errorMessage: 'Localhost and internal network hostnames are blocked.',
    };
  }

  // Handle IP literals directly before DNS lookup
  const strippedHost = hostname.replace(/^\[|\]$/g, '');
  const ipKind = net.isIP(strippedHost);
  if (ipKind !== 0) {
    if (isBlockedIpAddress(strippedHost)) {
      return {
        ok: false,
        errorCode: 'PRIVATE_IP_BLOCKED',
        errorMessage: 'Private, loopback, and reserved IP ranges are blocked.',
      };
    }
  } else if (!hostname.includes('.')) {
    // Reject single-label hostnames (e.g. https://intranet/)
    return {
      ok: false,
      errorCode: 'LOCALHOST_BLOCKED',
      errorMessage: 'Single-label or internal hostnames are not allowed.',
    };
  }

  // Normalize away hash fragments and trailing default port
  parsed.hash = '';
  const origin = `https://${hostname}`;
  const normalizedUrl = parsed.pathname === '/' && !parsed.search ? `${origin}/` : parsed.toString();

  return {
    ok: true,
    normalizedUrl,
    hostname,
    origin,
  };
}

/**
 * Full guard: syntactic validation + DNS resolution check against private/internal IPs.
 * Must pass BEFORE any outbound HTTP request or crawler connection.
 */
export async function validatePublicHttpsUrl(
  rawUrl: string,
  options?: {
    dnsAdapter?: DnsLookupAdapter;
    skipDnsForDemoHost?: string;
  }
): Promise<UrlValidationResult> {
  const syntax = validateUrlSyntax(rawUrl);
  if (!syntax.ok || !syntax.hostname) {
    return syntax;
  }

  if (options?.skipDnsForDemoHost && syntax.hostname === options.skipDnsForDemoHost) {
    return {
      ...syntax,
      resolvedAddresses: ['93.184.216.34'],
    };
  }

  const strippedHost = syntax.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(strippedHost) !== 0) {
    return {
      ...syntax,
      resolvedAddresses: [strippedHost],
    };
  }

  const dnsAdapter = options?.dnsAdapter ?? nodeDnsLookupAdapter;
  let addresses: string[];
  try {
    addresses = await dnsAdapter.lookupAll(syntax.hostname);
  } catch {
    return {
      ok: false,
      hostname: syntax.hostname,
      origin: syntax.origin,
      errorCode: 'DNS_RESOLUTION_FAILED',
      errorMessage: `Could not resolve DNS records for ${syntax.hostname}.`,
    };
  }

  if (!addresses || addresses.length === 0) {
    return {
      ok: false,
      hostname: syntax.hostname,
      origin: syntax.origin,
      errorCode: 'DNS_RESOLUTION_FAILED',
      errorMessage: `No public IP addresses found for ${syntax.hostname}.`,
    };
  }

  for (const addr of addresses) {
    if (isBlockedIpAddress(addr)) {
      return {
        ok: false,
        hostname: syntax.hostname,
        origin: syntax.origin,
        resolvedAddresses: addresses,
        errorCode: 'DNS_PRIVATE_IP_BLOCKED',
        errorMessage: `Blocked: ${syntax.hostname} resolves to a private or internal IP address.`,
      };
    }
  }

  return {
    ...syntax,
    resolvedAddresses: addresses,
  };
}
