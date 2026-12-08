import type { NextConfig } from "next";

// FastAPI backend (backend/app.py). Browser calls /api/* and Next.js proxies them,
// so no CORS setup is needed in development.
const API_URL = process.env.JINCHIN_API_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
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
