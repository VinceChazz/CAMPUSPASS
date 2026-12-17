import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyClientIp, parseTrustedProxies, resolveClientIp, FORWARDING_HEADERS } from './client-ip.mjs';

const EDGE = parseTrustedProxies('10.0.0.2,127.0.0.1');
const NONE = parseTrustedProxies('');

test('an untrusted socket cannot choose its identity with X-Forwarded-For', () => {
  assert.equal(
    resolveClientIp({ socketAddress: '203.0.113.9', forwardedFor: '1.2.3.4', trustedProxies: EDGE }),
    '203.0.113.9',
  );
  assert.equal(
    resolveClientIp({ socketAddress: '203.0.113.9', forwardedFor: '1.2.3.4', trustedProxies: NONE }),
    '203.0.113.9',
  );
});

test('with no trusted edge configured, every header is ignored and the socket is used', () => {
  assert.equal(resolveClientIp({ socketAddress: '127.0.0.1', forwardedFor: '198.51.100.7', trustedProxies: NONE }), '127.0.0.1');
});

test('a trusted edge yields the client address it recorded', () => {
  assert.equal(
    resolveClientIp({ socketAddress: '10.0.0.2', forwardedFor: '198.51.100.7', trustedProxies: EDGE }),
    '198.51.100.7',
  );
});

test('the leftmost (client-written) entry is never used when an edge appends to a client-supplied chain', () => {
  assert.equal(
    resolveClientIp({ socketAddress: '10.0.0.2', forwardedFor: '6.6.6.6, 198.51.100.7', trustedProxies: EDGE }),
    '198.51.100.7',
  );
});

test('trusted intermediate hops are skipped while walking from the right', () => {
  assert.equal(
    resolveClientIp({ socketAddress: '10.0.0.2', forwardedFor: '198.51.100.7, 127.0.0.1', trustedProxies: EDGE }),
    '198.51.100.7',
  );
});

test('a malformed hop makes the header untrustworthy, so the socket is used', () => {
  assert.equal(
    resolveClientIp({ socketAddress: '10.0.0.2', forwardedFor: '198.51.100.7, not-an-ip', trustedProxies: EDGE }),
    '10.0.0.2',
  );
});

test('distinct legitimate clients keep distinct identities through the edge', () => {
  const first = resolveClientIp({ socketAddress: '10.0.0.2', forwardedFor: '198.51.100.20', trustedProxies: EDGE });
  const second = resolveClientIp({ socketAddress: '10.0.0.2', forwardedFor: '198.51.100.21', trustedProxies: EDGE });
  assert.notEqual(first, second);
  assert.equal(first, '198.51.100.20');
  assert.equal(second, '198.51.100.21');
});

test('IPv6 clients and IPv4-mapped socket addresses resolve consistently', () => {
  const edge = parseTrustedProxies('::1,127.0.0.1,2001:db8::/32');
  assert.equal(resolveClientIp({ socketAddress: '::ffff:127.0.0.1', forwardedFor: '2001:db8:0:0:0:0:0:99', trustedProxies: edge }), '2001:db8:0:0:0:0:0:99');
  assert.equal(resolveClientIp({ socketAddress: '2001:db9::5', forwardedFor: '198.51.100.7', trustedProxies: edge }), '2001:db9::5');
});

test('applyClientIp removes every client-supplied forwarding header and writes one validated value', () => {
  const req = {
    socket: { remoteAddress: '203.0.113.9' },
    headers: Object.fromEntries([...FORWARDING_HEADERS.map((name) => [name, 'spoofed']), ['host', 'campus.example']]),
  };
  const clientIp = applyClientIp(req, NONE);
  assert.equal(clientIp, '203.0.113.9');
  assert.equal(req.headers['x-forwarded-for'], '203.0.113.9');
  for (const name of FORWARDING_HEADERS.filter((name) => name !== 'x-forwarded-for')) {
    assert.equal(req.headers[name], undefined, `${name} must be removed`);
  }
  assert.equal(req.headers.host, 'campus.example');
});

test('applyClientIp accepts a multi-value header from a trusted edge as one chain', () => {
  const req = { socket: { remoteAddress: '10.0.0.2' }, headers: { 'x-forwarded-for': ['6.6.6.6', '198.51.100.7'] } };
  assert.equal(applyClientIp(req, EDGE), '198.51.100.7');
  assert.equal(req.headers['x-forwarded-for'], '198.51.100.7');
});

test('parseTrustedProxies refuses malformed configuration instead of ignoring it', () => {
  for (const bad of ['10.0.0.0/33', 'example.com', '10.0.0.1/8/8', '::1::2']) {
    assert.throws(() => parseTrustedProxies(bad), /WEB_TRUSTED_PROXIES entry/);
  }
  assert.deepEqual(parseTrustedProxies(undefined), []);
});
