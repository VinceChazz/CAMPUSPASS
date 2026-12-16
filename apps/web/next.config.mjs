/** @type {import('next').NextConfig} */

// The browser only ever talks to relative URLs on this Next server; requests are
// proxied to the NestJS API. This keeps the app working behind any host/proxy
// (localhost, LAN, or a sandbox preview) without hard-coding backend origins
// into client code.
const API_TARGET = process.env.API_PROXY_URL || 'http://127.0.0.1:4000';

const nextConfig = {
  reactStrictMode: true,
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
