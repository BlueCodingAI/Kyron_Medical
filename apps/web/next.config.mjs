/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Transpile the shared workspace package (TS source -> consumed directly).
  transpilePackages: ['@scribe/shared'],
  // In development the web app and API run on separate ports. Proxy /api to the
  // backend so the browser sees a single same-origin host (mirrors nginx in
  // prod) — keeps auth cookies same-origin. In production nginx routes /api
  // before Next is reached, so these rewrites are a no-op there.
  async rewrites() {
    if (process.env.NODE_ENV === 'production') return [];
    const target = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000';
    return [{ source: '/api/:path*', destination: `${target}/api/:path*` }];
  },
};

export default nextConfig;
