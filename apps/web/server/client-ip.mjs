/**
 * Client-IP resolution at the web boundary.
 *
 * The Next.js server forwards `/api/*` and `/uploads/*` to the API with Next's rewrite
 * proxy, which does not add X-Forwarded-For. Before Next sees a request, server.mjs calls
 * applyClientIp(): every client-supplied forwarding header is removed, and a single
 * server-validated `X-Forwarded-For` is written. The API then trusts that header only
 * because the web server's socket is on its own TRUSTED_PROXIES list.
 *
 * X-Forwarded-For is read from a hop only when the socket peer is in WEB_TRUSTED_PROXIES
 * (for example, an edge load balancer that you control). Walking the chain from the
 * right, the first address that is not a trusted proxy is the client. The leftmost value
 * is never used, because a client can write that one.
 */

/** Headers that a client (or an untrusted hop) could use to choose its own identity. */
export const FORWARDING_HEADERS = [
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
  'x-forwarded-server',
  'x-real-ip',
  'x-client-ip',
  'true-client-ip',
  'cf-connecting-ip',
];

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

function parseIPv4(address) {
  if (!IPV4.test(address)) return null;
  const octets = address.split('.').map(Number);
  if (octets.some((octet) => octet > 255)) return null;
  return octets.reduce((value, octet) => (value << 8n) + BigInt(octet), 0n);
}

function parseIPv6(address) {
  const zoneless = address.split('%')[0];
  if (!/^[0-9a-fA-F:.]+$/.test(zoneless) || !zoneless.includes(':')) return null;
  let head = zoneless;
  let tail = '';
  const doubleColon = zoneless.indexOf('::');
  if (doubleColon !== -1) {
    if (zoneless.indexOf('::', doubleColon + 1) !== -1) return null;
    head = zoneless.slice(0, doubleColon);
    tail = zoneless.slice(doubleColon + 2);
  }
  const split = (part) => (part ? part.split(':') : []);
  let groups = [...split(head), ...split(tail)];
  // A trailing dotted IPv4 quad counts as two 16-bit groups.
  const last = groups[groups.length - 1];
  if (last && last.includes('.')) {
    const v4 = parseIPv4(last);
    if (v4 === null) return null;
    groups = [...groups.slice(0, -1), Number((v4 >> 16n) & 0xffffn).toString(16), Number(v4 & 0xffffn).toString(16)];
  }
  if (doubleColon !== -1) {
    const missing = 8 - groups.length;
    if (missing < 1) return null;
    groups = [...split(head), ...Array(missing).fill('0'), ...split(tail)];
    if (groups.length !== 8) return null;
  }
  if (groups.length !== 8) return null;
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    value = (value << 16n) + BigInt(parseInt(group, 16));
  }
  return value;
}

/** Strips the IPv4-mapped IPv6 prefix and surrounding whitespace. */
export function normaliseAddress(value) {
  const trimmed = String(value ?? '').trim();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  return mapped ? mapped[1] : trimmed;
}

function parseAddress(value) {
  const normalised = normaliseAddress(value);
  const v4 = parseIPv4(normalised);
  if (v4 !== null) return { family: 4, value: v4 };
  const v6 = parseIPv6(normalised);
  if (v6 !== null) return { family: 6, value: v6 };
  return null;
}

/** Parses WEB_TRUSTED_PROXIES. Throws on malformed input so the server refuses to start. */
export function parseTrustedProxies(raw) {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [addressPart, prefixPart, extra] = entry.split('/');
      const parsed = extra === undefined ? parseAddress(addressPart) : null;
      if (!parsed) throw new Error(`WEB_TRUSTED_PROXIES entry "${entry}" is not a valid IPv4 or IPv6 address or CIDR`);
      const maxBits = parsed.family === 4 ? 32 : 128;
      let prefix = maxBits;
      if (prefixPart !== undefined) {
        if (!/^\d{1,3}$/.test(prefixPart) || Number(prefixPart) > maxBits) {
          throw new Error(`WEB_TRUSTED_PROXIES entry "${entry}" has an invalid prefix length`);
        }
        prefix = Number(prefixPart);
      }
      return { ...parsed, prefix };
    });
}

export function isTrustedProxy(address, entries) {
  const parsed = parseAddress(address);
  if (!parsed) return false;
  return entries.some((entry) => {
    if (entry.family !== parsed.family) return false;
    const hostBits = BigInt((parsed.family === 4 ? 32 : 128) - entry.prefix);
    return parsed.value >> hostBits === entry.value >> hostBits;
  });
}

/**
 * Returns the address to report to the API.
 * - Socket not a trusted proxy: the socket address. Any forwarding header is ignored.
 * - Socket a trusted proxy: the rightmost chain entry that is not a trusted proxy.
 *   A malformed entry anywhere in the chain makes the header untrustworthy, so the socket is used.
 */
export function resolveClientIp({ socketAddress, forwardedFor, trustedProxies }) {
  const socket = normaliseAddress(socketAddress);
  if (!socket || !parseAddress(socket)) return '';
  if (!isTrustedProxy(socket, trustedProxies) || !forwardedFor) return socket;
  const hops = forwardedFor.split(',').map(normaliseAddress).filter(Boolean);
  if (hops.some((hop) => !parseAddress(hop))) return socket;
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    if (!isTrustedProxy(hops[index], trustedProxies)) return hops[index];
  }
  return hops[0] ?? socket;
}

/** Removes every client-supplied forwarding header and sets the server-resolved X-Forwarded-For. */
export function applyClientIp(req, trustedProxies) {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = resolveClientIp({
    socketAddress: req.socket?.remoteAddress,
    forwardedFor: Array.isArray(forwarded) ? forwarded.join(',') : forwarded,
    trustedProxies,
  });
  for (const name of FORWARDING_HEADERS) delete req.headers[name];
  if (clientIp) req.headers['x-forwarded-for'] = clientIp;
  return clientIp;
}
