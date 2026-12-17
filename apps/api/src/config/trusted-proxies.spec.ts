import { isTrustedProxy, normaliseAddress, parseTrustedProxies } from './trusted-proxies';

describe('trusted proxy allowlist', () => {
  it('trusts only exact listed addresses by default', () => {
    const entries = parseTrustedProxies('127.0.0.1');
    expect(isTrustedProxy('127.0.0.1', entries)).toBe(true);
    expect(isTrustedProxy('127.0.0.2', entries)).toBe(false);
    expect(isTrustedProxy('203.0.113.7', entries)).toBe(false);
  });

  it('matches CIDR ranges at the boundaries', () => {
    const entries = parseTrustedProxies('10.0.0.0/24');
    expect(isTrustedProxy('10.0.0.0', entries)).toBe(true);
    expect(isTrustedProxy('10.0.0.255', entries)).toBe(true);
    expect(isTrustedProxy('10.0.1.0', entries)).toBe(false);
  });

  it('matches IPv6 addresses and ranges, including compressed forms', () => {
    const entries = parseTrustedProxies('::1,2001:db8::/32');
    expect(isTrustedProxy('::1', entries)).toBe(true);
    expect(isTrustedProxy('2001:db8:0:0:0:0:0:42', entries)).toBe(true);
    expect(isTrustedProxy('2001:db9::1', entries)).toBe(false);
  });

  it('treats IPv4-mapped IPv6 socket addresses as their IPv4 address', () => {
    const entries = parseTrustedProxies('127.0.0.1');
    expect(normaliseAddress('::ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(isTrustedProxy('::ffff:127.0.0.1', entries)).toBe(true);
    expect(isTrustedProxy('::ffff:198.51.100.4', entries)).toBe(false);
  });

  it('never trusts an address that cannot be parsed', () => {
    const entries = parseTrustedProxies('0.0.0.0/0');
    expect(isTrustedProxy('not-an-address', entries)).toBe(false);
    expect(isTrustedProxy('', entries)).toBe(false);
  });

  it('is empty (trust nothing) when unset', () => {
    expect(parseTrustedProxies(undefined)).toEqual([]);
    expect(parseTrustedProxies('  ')).toEqual([]);
  });

  it.each(['10.0.0.1/33', '999.1.1.1', 'example.com', '10.0.0.0/8/8', '::1::2', '2001:db8::/129'])(
    'rejects malformed entry %s so the API refuses to boot with an ambiguous policy',
    (entry) => {
      expect(() => parseTrustedProxies(entry)).toThrow(/TRUSTED_PROXIES entry/);
    },
  );
});
