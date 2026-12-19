import type { NextConfig } from 'next';

// The API URL is inlined into the static bundle at build time. Fail the
// production build instead of silently shipping a bundle that calls localhost.
if (process.env.NODE_ENV === 'production' && !process.env.NEXT_PUBLIC_API_URL) {
  throw new Error('NEXT_PUBLIC_API_URL must be set for production builds');
}

const nextConfig: NextConfig = {
  // Fully static site (no Node server) so it can be hosted on Cloudflare Pages.
  output: 'export',
  // next/image optimisation needs a server; static export serves images as-is.
  images: { unoptimized: true },
  trailingSlash: true,
  reactStrictMode: true,
  poweredByHeader: false,
};

export default nextConfig;
