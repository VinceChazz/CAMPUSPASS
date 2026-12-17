/**
 * Trusted-proxy allowlist for forwarding headers.
 *
 * `X-Forwarded-For` is only read when the TCP peer (the socket address) is one of
 * these addresses. Anyone else connecting directly is keyed by its socket address,
 * so a client-supplied header cannot choose its own rate-limit identity.
 *
 * Configure with TRUSTED_PROXIES: comma-separated IPv4/IPv6 addresses or CIDR ranges,
 * for example "127.0.0.1,::1" when the web server runs on the same host.
 */

interface ParsedEntry {
  family: 4 | 6;
  value: bigint;
  prefix: number;
}

const IPV4_BITS = 32;
const IPV6_BITS = 128;

function parseIPv4(address: string): bigint | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8n) + BigInt(octet);
  }
  return value;
}

function parseIPv6(address: string): bigint | null {
  // Strip an IPv6 zone index (fe80::1%eth0); it does not affect matching.
  const withoutZone = address.split('%')[0];
  let head = withoutZone;
  let tail = '';
  const doubleColon = withoutZone.indexOf('::');
  if (doubleColon !== -1) {
    if (withoutZone.indexOf('::', doubleColon + 1) !== -1) return null;
    head = withoutZone.slice(0, doubleColon);
    tail = withoutZone.slice(doubleColon + 2);
  }
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  let groups: string[];
  if (doubleColon !== -1) {
    const missing = 8 - headGroups.length - tailGroups.length;
    if (missing < 1) return null;
    groups = [...headGroups, ...Array(missing).fill('0'), ...tailGroups];
  } else {
    groups = headGroups;
  }
  if (groups.length !== 8) return null;
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    value = (value << 16n) + BigInt(parseInt(group, 16));
  }
  return value;
}

/** Normalises a socket address: strips the IPv4-mapped IPv6 prefix ("::ffff:10.0.0.5" -> "10.0.0.5"). */
export function normaliseAddress(address: string): string {
  const trimmed = address.trim();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  return mapped ? mapped[1] : trimmed;
}

function parseAddress(address: string): { family: 4 | 6; value: bigint } | null {
  const normalised = normaliseAddress(address);
  const v4 = parseIPv4(normalised);
  if (v4 !== null) return { family: 4, value: v4 };
  const v6 = parseIPv6(normalised);
  if (v6 !== null) return { family: 6, value: v6 };
  return null;
}

function parseEntry(entry: string): ParsedEntry {
  const [addressPart, prefixPart, extra] = entry.split('/');
  if (extra !== undefined) throw new Error(`TRUSTED_PROXIES entry "${entry}" is not a valid address or CIDR`);
  const parsed = parseAddress(addressPart);
  if (!parsed) throw new Error(`TRUSTED_PROXIES entry "${entry}" is not a valid IPv4 or IPv6 address`);
  const maxBits = parsed.family === 4 ? IPV4_BITS : IPV6_BITS;
  let prefix = maxBits;
  if (prefixPart !== undefined) {
    if (!/^\d{1,3}$/.test(prefixPart) || Number(prefixPart) > maxBits) {
      throw new Error(`TRUSTED_PROXIES entry "${entry}" has an invalid prefix length`);
    }
    prefix = Number(prefixPart);
  }
  return { family: parsed.family, value: parsed.value, prefix };
}

function inRange(address: { family: 4 | 6; value: bigint }, entry: ParsedEntry): boolean {
  if (address.family !== entry.family) return false;
  const bits = entry.family === 4 ? IPV4_BITS : IPV6_BITS;
  const hostBits = BigInt(bits - entry.prefix);
  return address.value >> hostBits === entry.value >> hostBits;
}

/** Parses TRUSTED_PROXIES. Throws on malformed input so the API refuses to boot with an ambiguous trust policy. */
export function parseTrustedProxies(raw: string | undefined): ParsedEntry[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(parseEntry);
}

/** Returns true when the socket address belongs to the trusted list. */
export function isTrustedProxy(socketAddress: string, entries: ParsedEntry[]): boolean {
  const address = parseAddress(socketAddress);
  if (!address) return false;
  return entries.some((entry) => inRange(address, entry));
}
