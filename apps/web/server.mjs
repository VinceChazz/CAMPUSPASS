// Web server entry point. Wraps Next's request handler so that every request gets its
// client IP resolved from the real socket before any Next route or rewrite (including
// the /api proxy) sees it. See server/client-ip.mjs for the trust model.
//
// Usage: node server.mjs dev | start   (env: PORT, HOSTNAME, WEB_TRUSTED_PROXIES)
import { createServer } from 'node:http';
import next from 'next';
import { applyClientIp, parseTrustedProxies } from './server/client-ip.mjs';

const mode = process.argv[2] === 'start' ? 'start' : 'dev';
const dev = mode === 'dev';
const port = Number(process.env.PORT || 3000);
const hostname = process.env.HOSTNAME || '0.0.0.0';
// Throws on malformed input, so a typo cannot silently disable the edge trust boundary.
const trustedProxies = parseTrustedProxies(process.env.WEB_TRUSTED_PROXIES);

const app = next({ dev, hostname, port, dir: process.cwd() });
const handle = app.getRequestHandler();
await app.prepare();
// Only valid after prepare(): calling it earlier throws.
const handleUpgrade = app.getUpgradeHandler();

const server = createServer((req, res) => {
  applyClientIp(req, trustedProxies);
  handle(req, res);
});
// Dev-mode hot reload uses WebSocket upgrades. They go through the same sanitisation.
server.on('upgrade', (req, socket, head) => {
  applyClientIp(req, trustedProxies);
  handleUpgrade(req, socket, head);
});

server.listen(port, hostname, () => {
  const note = trustedProxies.length ? `${trustedProxies.length} trusted edge entr${trustedProxies.length === 1 ? 'y' : 'ies'}` : 'no trusted edge';
  console.log(`CAMPUSPASS web ${dev ? 'dev' : 'production'} server on http://${hostname}:${port} (${note})`);
});
