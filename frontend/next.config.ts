import type { NextConfig } from "next";

// The browser calls /api/*; src/app/api/[...path]/route.ts forwards it to the FastAPI backend
// (JINCHIN_API_URL, default the Modal deployment) and adds the shared secret JINCHIN_API_KEY.

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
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
