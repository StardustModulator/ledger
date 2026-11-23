import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Nonce-based CSP needs fully dynamic rendering (docs/DECISIONS.md D2).
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  devIndicators: false,
  serverExternalPackages: ["@electric-sql/pglite", "@node-rs/argon2"],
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
