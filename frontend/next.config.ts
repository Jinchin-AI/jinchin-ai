import type { NextConfig } from "next";

// The browser calls /api/*; src/app/api/[...path]/route.ts forwards it to the FastAPI backend
// (JINCHIN_API_URL, default the Modal deployment) and adds the shared secret JINCHIN_API_KEY.

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  // Development only: keep the round "N" button off the menu.
  devIndicators: { position: "bottom-right" },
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
