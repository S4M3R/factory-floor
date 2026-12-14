import { withEve } from "eve/next";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@vercel/board", "@vercel/sandbox"],
  outputFileTracingIncludes: {
    "/api/worker": [
      "./agents/render.mjs",
      "./agents/reel.py",
      "./agents/session.mjs",
      "./agents/drive-tools.mjs",
    ],
  },
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default process.env.VERCEL || process.env.FACTORY_EVE_BUILD
  ? withEve(nextConfig, { eveRoot: "./cloud" })
  : nextConfig;
