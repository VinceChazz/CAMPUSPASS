/** @type {import('next').NextConfig} */

// The browser only ever talks to relative URLs on this Next server; requests are
// proxied to the NestJS API. This keeps the app working behind any host/proxy
// (localhost, LAN, or a sandbox preview) without hard-coding backend origins
// into client code.
const API_TARGET = process.env.API_PROXY_URL || 'http://127.0.0.1:4000';
const isDev = process.env.NODE_ENV !== 'production';

// Next.js App Router injects inline bootstrap scripts and styles, so 'unsafe-inline' is
// kept for script-src and style-src. A nonce-based policy would need a middleware; that is
// tracked for a later hardening pass. Everything else is locked down.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // Dev needs websockets for hot reload.
  `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ...(isDev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]),
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Default is .next (production builds and `next start`). NEXT_DIST_DIR lets a verification run use a
  // separate build directory so it never overwrites an existing build.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  async rewrites() {
    return [
      // Poster files served by the API's local storage
      { source: '/uploads/:path*', destination: `${API_TARGET}/uploads/:path*` },
      // REST API: /api/events -> <api>/events, /api/auth/login -> <api>/auth/login, …
      { source: '/api/:path*', destination: `${API_TARGET}/:path*` },
    ];
  },
};

export default nextConfig;
