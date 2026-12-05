import type { NextConfig } from "next";

// External hosts loaded in production (browser): tiles.openfreemap.org (style, tiles, sprites, glyphs, fonts),
// server.arcgisonline.com (satellite), va.vercel-scripts.com (Vercel Analytics). PMTiles and /api/* are same-origin.
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tiles.openfreemap.org https://server.arcgisonline.com",
  "font-src 'self' https://tiles.openfreemap.org",
  "connect-src 'self' https://tiles.openfreemap.org https://server.arcgisonline.com",
  "worker-src 'self' blob:",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
  },
];

/** Revalidate every load; ETags give cheap 304s. Avoids pinning unversioned paths like /data/layers/*.pmtiles for a year. */
const staticDataHeaders = [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      { source: "/data/:path*", headers: staticDataHeaders },
      { source: "/:path*", headers: securityHeaders },
    ];
  },
  // The old production host still serves this app. Match that host only, so preview
  // deployments and localhost are left alone.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "data-center-proximity.vercel.app" }],
        destination: "https://howclose.vercel.app/:path*",
        permanent: true,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;