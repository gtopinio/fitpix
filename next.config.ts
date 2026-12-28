import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  // Never let `next dev` modify the repository's AGENTS.md.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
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
